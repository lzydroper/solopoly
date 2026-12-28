import { decideAiCommand } from '../src/ai/agent.ts';
import { getAiDisplayName } from '../src/config/aiProfiles.ts';
import { DEFAULT_BALANCE_CONFIG } from '../src/config/balance.ts';
import {
  DEFAULT_MAP_ID,
  resolveEffectiveProceduralSeed,
} from '../src/config/mapRegistry.ts';
import type { GameCommand } from '../src/engine/commands.ts';
import { resolveMapDefinition } from '../src/engine/mapGenerator.ts';
import { executeCommand, forfeitPlayerInState } from '../src/engine/reducer.ts';
import {
  createInitialGameState,
  type GameConfig,
  type GameState,
  type PlayerSeatConfig,
} from '../src/engine/state.ts';
import {
  ClientWsMessageSchema,
  CreateRoomRequestSchema,
  DEFAULT_ROOM_CONFIG,
  DEFAULT_TURN_DURATION_SEC,
  JoinRoomRequestSchema,
  MAX_ROOM_SEATS,
  MIN_ROOM_SEATS,
  ROOM_EMOTE_COOLDOWN_MS,
  normalizeRoomDisplayName,
  ReconnectRoomRequestSchema,
  RoomConfigSchema,
  type RoomConfig,
  type RoomJoinResult,
  type RoomLobbySnapshot,
  type RoomPhase,
  type RoomSeat,
  type ServerWsMessage,
} from '../src/runtime/roomProtocol.ts';
import type { PlayerId } from '../src/types/ids.ts';

const STORAGE_KEY = 'room_record_v1';
const MAX_AI_STEPS_PER_AI_TURN = 40;
const AI_MANDATORY_STEP_RESERVE = 32;
const MAX_AI_STEPS_PER_INVOCATION = 200;
const AI_CONTINUATION_ALARM_DELAY_MS = 50;
export const WAITING_ROOM_TTL_MS = 30 * 60 * 1000;
export const GAME_OVER_CLEANUP_TTL_MS = 10 * 60 * 1000;
export const AUTOPILOT_GRACE_MS = 3_000;
export const EMOTE_COOLDOWN_MS = ROOM_EMOTE_COOLDOWN_MS;

const UTF8_ENCODER = new TextEncoder();

export function constantTimeEqual(a: string, b: string): boolean {
  const bytesA = UTF8_ENCODER.encode(a);
  const bytesB = UTF8_ENCODER.encode(b);
  const maxLen = Math.max(bytesA.length, bytesB.length);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0);
  }
  return diff === 0;
}

export function resolveTurnResponsibility(state: GameState): {
  readonly actorId: PlayerId;
  readonly isHuman: boolean;
} | null {
  if (state.phase === 'GAME_OVER') {
    return null;
  }
  const pending = state.pendingInteraction;
  const actorId =
    pending === null
      ? state.activePlayerId
      : pending.kind === 'VICTORY_PROMPT'
        ? pending.winnerId
        : pending.playerId;
  const player = state.players[actorId];
  if (!player || (player.bankrupt && pending === null)) {
    return null;
  }
  return { actorId: player.id, isHuman: player.isHuman };
}

function buildAutopilotFallbackCommand(state: GameState, actorId: PlayerId): GameCommand | null {
  if (state.phase === 'GAME_OVER') {
    return null;
  }
  const clientSeq = (state.lastSeqByPlayer[actorId] ?? 0) + 1;
  const pending = state.pendingInteraction;
  if (pending !== null) {
    switch (pending.kind) {
      case 'VICTORY_PROMPT':
        return {
          type: 'RESOLVE_VICTORY_PROMPT',
          actorId,
          clientSeq,
          enterEndless: false,
        };
      case 'JUNCTION_CHOICE': {
        const firstOption = pending.options[0];
        if (!firstOption) return null;
        return {
          type: 'CHOOSE_JUNCTION',
          actorId,
          clientSeq,
          nextNodeId: firstOption,
        };
      }
      case 'SHIELD_CHOICE':
        return {
          type: 'RESOLVE_SHIELD_CHOICE',
          actorId,
          clientSeq,
          useShield: false,
        };
      case 'PORTAL_CHOICE':
        return {
          type: 'RESOLVE_PORTAL_CHOICE',
          actorId,
          clientSeq,
          warp: false,
        };
      case 'MYSTERY_CHOICE':
        return {
          type: 'RESOLVE_MYSTERY_CHOICE',
          actorId,
          clientSeq,
          choice: 'SAFE',
        };
      case 'BLACK_MARKET_STALL':
        return {
          type: 'RESOLVE_BLACK_MARKET_STALL',
          actorId,
          clientSeq,
          action: { kind: 'SKIP' },
        };
      case 'FIRST_DISCOVERY_CHOICE':
        return {
          type: 'RESOLVE_FIRST_DISCOVERY',
          actorId,
          clientSeq,
          choice: 'GOLD',
        };
      case 'TERRAFORM_CHOICE':
        return {
          type: 'RESOLVE_TERRAFORM_CHOICE',
          actorId,
          clientSeq,
          terrain: 'gold',
        };
      case 'ROBOT_DUEL':
        return {
          type: 'RESOLVE_ROBOT_DUEL',
          actorId,
          clientSeq,
        };
      case 'ITEM_OVERFLOW_CHOICE':
        return {
          type: 'RESOLVE_ITEM_OVERFLOW',
          actorId,
          clientSeq,
          replaceIndex: null,
        };
      case 'DEBT_LIQUIDATION':
        return {
          type: 'RESOLVE_DEBT',
          actorId,
          clientSeq,
          sellTimber: 0,
          sellCrystal: 0,
          mortgageNodeIds: [],
          declareBankrupt: true,
        };
      case 'TILE_ACTION':
        return {
          type: 'SKIP_TILE_ACTION',
          actorId,
          clientSeq,
        };
      case 'LV4_EVOLUTION':
        return {
          type: 'RESOLVE_LV4_EVOLUTION',
          actorId,
          clientSeq,
          cancel: true,
        };
    }
  }

  if (state.phase === 'PRE_ROLL_ACTION') {
    return {
      type: 'ROLL_DICE',
      actorId,
      clientSeq,
    };
  }
  if (state.phase === 'POST_ROLL_ACTION') {
    return {
      type: 'END_TURN',
      actorId,
      clientSeq,
    };
  }
  return null;
}

export interface WorkerWebSocketLike {
  readonly readyState?: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  accept?: () => void;
  serializeAttachment?: (value: unknown) => void;
  deserializeAttachment?: () => unknown;
  addEventListener?: (
    type: 'message' | 'close' | 'error',
    listener: (ev: unknown) => void,
  ) => void;
}

export interface WebSocketPairLike {
  readonly client: WorkerWebSocketLike;
  readonly server: WorkerWebSocketLike;
}

export interface DurableObjectStorageLike {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
  delete?: (key: string) => Promise<boolean | void>;
  deleteAll?: () => Promise<void>;
  setAlarm?: (scheduledTime: number | Date) => Promise<void>;
  deleteAlarm?: () => Promise<void>;
}

export interface DurableObjectStateLike {
  readonly storage: DurableObjectStorageLike;
  acceptWebSocket?: (ws: WorkerWebSocketLike, tags?: string[]) => void;
  getWebSockets?: (tag?: string) => WorkerWebSocketLike[];
  blockConcurrencyWhile?: <T>(fn: () => Promise<T>) => Promise<T>;
}

interface HumanSeatRecord {
  readonly seatId: string;
  readonly playerId: PlayerId;
  readonly displayName: string;
  readonly sessionToken: string;
  connected: boolean;
  autopilot?: boolean;
  consecutiveTimeouts?: number;
  lastEmoteAtMs?: number;
}

interface PersistedRoomRecord {
  roomCode: string;
  phase: RoomPhase;
  hostSeatId: string;
  maxSeats: number;
  nextSeatSeq?: number;
  humanSeats: HumanSeatRecord[];
  config: RoomConfig;
  stateVersion: number;
  gameState: GameState | null;
  createdAtMs: number;
  lastActivityMs?: number;
  waitingExpiresAtMs?: number | null;
  gameOverCleanupAtMs?: number | null;
  turnDeadlineMs?: number | null;
  timerOwnerId?: PlayerId | null;
}

interface SocketAttachment {
  readonly seatId: string;
  readonly playerId: PlayerId;
}

function generateSessionToken(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  let out = 'tok_';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

function generateRoomSeed(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let out = 'seed_';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

function jsonResponse(body: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function createDefaultWebSocketPair(): WebSocketPairLike {
  const ctor = (
    globalThis as {
      WebSocketPair?: new () => { 0: WorkerWebSocketLike; 1: WorkerWebSocketLike };
    }
  ).WebSocketPair;
  if (!ctor) {
    throw new Error('WebSocketPair is not available in this runtime');
  }
  const pair = new ctor();
  return { client: pair[0], server: pair[1] };
}

function toExcludeSet(
  exclude?: WorkerWebSocketLike | ReadonlySet<WorkerWebSocketLike>,
): ReadonlySet<WorkerWebSocketLike> | undefined {
  if (!exclude) return undefined;
  if (exclude instanceof Set) {
    return exclude as ReadonlySet<WorkerWebSocketLike>;
  }
  return new Set([exclude as WorkerWebSocketLike]);
}

export interface RoomDurableObjectDeps {
  readonly createWebSocketPair?: () => WebSocketPairLike;
  readonly createUpgradeResponse?: (client: WorkerWebSocketLike) => Response;
  readonly now?: () => number;
  readonly generateSeed?: () => string;
  readonly maxAiStepsPerInvocation?: number;
  readonly waitingRoomTtlMs?: number;
  readonly gameOverCleanupTtlMs?: number;
  readonly autopilotGraceMs?: number;
  readonly emoteCooldownMs?: number;
}

/**
 * Cloudflare Durable Object 单房间权威协调器：
 * - 负责建房初始化、房间码加入/重连、房主配置/AI 补位管理、WebSocket 身份鉴权与状态持久化；
 * - 复用纯规则引擎 executeCommand 与 decideAiCommand 执行权威状态转移、回合倒计时超时托管与补位 AI 推进。
 */
export class RoomDurableObject {
  private readonly ctx: DurableObjectStateLike;
  private readonly createPair: () => WebSocketPairLike;
  private readonly createUpgradeResponse: (client: WorkerWebSocketLike) => Response;
  private readonly nowFn: () => number;
  private readonly generateSeedFn: () => string;
  private readonly maxAiStepsPerInvocation: number;
  private readonly waitingRoomTtlMs: number;
  private readonly gameOverCleanupTtlMs: number;
  private readonly autopilotGraceMs: number;
  private readonly emoteCooldownMs: number;
  private readonly activeSockets = new Map<WorkerWebSocketLike, SocketAttachment>();
  private readonly closingSockets = new WeakSet<WorkerWebSocketLike>();
  private mutex: Promise<void> = Promise.resolve();
  private record: PersistedRoomRecord | null = null;
  private loaded = false;
  private cachedRoomMapKey: string | null = null;
  private cachedRoomGameConfig: GameConfig | null = null;

  constructor(ctx: DurableObjectStateLike, _env?: unknown, deps?: RoomDurableObjectDeps) {
    this.ctx = ctx;
    this.createPair = deps?.createWebSocketPair ?? createDefaultWebSocketPair;
    this.createUpgradeResponse =
      deps?.createUpgradeResponse ??
      ((client) =>
        new Response(null, {
          status: 101,
          webSocket: client as unknown as WebSocket,
        } as ResponseInit & { webSocket?: WebSocket }));
    this.nowFn = deps?.now ?? (() => Date.now());
    this.generateSeedFn = deps?.generateSeed ?? generateRoomSeed;
    this.maxAiStepsPerInvocation =
      deps?.maxAiStepsPerInvocation ?? MAX_AI_STEPS_PER_INVOCATION;
    this.waitingRoomTtlMs = deps?.waitingRoomTtlMs ?? WAITING_ROOM_TTL_MS;
    this.gameOverCleanupTtlMs = deps?.gameOverCleanupTtlMs ?? GAME_OVER_CLEANUP_TTL_MS;
    this.autopilotGraceMs = deps?.autopilotGraceMs ?? AUTOPILOT_GRACE_MS;
    this.emoteCooldownMs = deps?.emoteCooldownMs ?? EMOTE_COOLDOWN_MS;
  }

  private resolveRoomGameConfig(
    roomConfig: RoomConfig,
    gameState?: GameState | null,
  ): GameConfig {
    const mapId = gameState?.options.mapId ?? roomConfig.mapId ?? DEFAULT_MAP_ID;
    const mapSeed =
      mapId === 'procedural'
        ? resolveEffectiveProceduralSeed(gameState?.options.mapSeed ?? roomConfig.mapSeed)
        : '';
    const key = `${mapId}:${mapSeed}`;
    if (this.cachedRoomGameConfig !== null && this.cachedRoomMapKey === key) {
      return this.cachedRoomGameConfig;
    }
    this.cachedRoomMapKey = key;
    this.cachedRoomGameConfig = {
      map: resolveMapDefinition(mapId, mapSeed),
      balance: DEFAULT_BALANCE_CONFIG,
    };
    return this.cachedRoomGameConfig;
  }

  private runSerialized<T>(fn: () => Promise<T>): Promise<T> {
    const task = this.mutex.then(fn, fn);
    this.mutex = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    if (typeof this.ctx.blockConcurrencyWhile === 'function') {
      await this.ctx.blockConcurrencyWhile(async () => {
        if (this.loaded) return;
        const stored = await this.ctx.storage.get<PersistedRoomRecord>(STORAGE_KEY);
        if (stored) {
          this.record = stored;
        }
        this.loaded = true;
      });
      return;
    }
    const stored = await this.ctx.storage.get<PersistedRoomRecord>(STORAGE_KEY);
    if (stored) {
      this.record = stored;
    }
    this.loaded = true;
  }

  private async saveRecord(): Promise<void> {
    if (!this.record) return;
    await this.ctx.storage.put(STORAGE_KEY, this.record);
  }

  private async clearAlarmIfSupported(): Promise<void> {
    if (typeof this.ctx.storage.deleteAlarm === 'function') {
      await this.ctx.storage.deleteAlarm();
    }
  }

  private async purgeStoredRecord(): Promise<void> {
    await this.clearAlarmIfSupported();
    if (typeof this.ctx.storage.delete === 'function') {
      await this.ctx.storage.delete(STORAGE_KEY);
    } else if (typeof this.ctx.storage.deleteAll === 'function') {
      await this.ctx.storage.deleteAll();
    } else if (this.record) {
      this.record.phase = 'CLOSED';
      this.record.gameState = null;
      this.record.turnDeadlineMs = null;
      this.record.timerOwnerId = null;
      this.record.waitingExpiresAtMs = null;
      this.record.gameOverCleanupAtMs = null;
      await this.saveRecord();
    }
    this.record = null;
    this.cachedRoomMapKey = null;
    this.cachedRoomGameConfig = null;
  }

  private getConnectedSeats(
    exclude?: WorkerWebSocketLike | ReadonlySet<WorkerWebSocketLike>,
  ): ReadonlySet<string> {
    const excludeSet = toExcludeSet(exclude);
    const connected = new Set<string>();
    const isSocketOpen = (ws: WorkerWebSocketLike): boolean =>
      ws.readyState === undefined || ws.readyState === 1;

    if (typeof this.ctx.getWebSockets === 'function') {
      for (const ws of this.ctx.getWebSockets()) {
        if (this.closingSockets.has(ws) || excludeSet?.has(ws) || !isSocketOpen(ws)) continue;
        const meta = ws.deserializeAttachment?.() as SocketAttachment | undefined;
        if (meta?.seatId) {
          connected.add(meta.seatId);
        }
      }
    }
    for (const [ws, meta] of this.activeSockets.entries()) {
      if (this.closingSockets.has(ws) || excludeSet?.has(ws) || !isSocketOpen(ws)) continue;
      connected.add(meta.seatId);
    }
    return connected;
  }

  private getAllSockets(
    exclude?: WorkerWebSocketLike | ReadonlySet<WorkerWebSocketLike>,
  ): WorkerWebSocketLike[] {
    const excludeSet = toExcludeSet(exclude);
    const set = new Set<WorkerWebSocketLike>();
    for (const ws of this.activeSockets.keys()) {
      if (!this.closingSockets.has(ws) && !excludeSet?.has(ws)) set.add(ws);
    }
    if (typeof this.ctx.getWebSockets === 'function') {
      for (const ws of this.ctx.getWebSockets()) {
        if (!this.closingSockets.has(ws) && !excludeSet?.has(ws)) set.add(ws);
      }
    }
    return [...set];
  }

  private sendToSocket(ws: WorkerWebSocketLike, msg: ServerWsMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      this.activeSockets.delete(ws);
    }
  }

  private broadcast(
    msg: ServerWsMessage,
    exclude?: WorkerWebSocketLike | ReadonlySet<WorkerWebSocketLike>,
  ): void {
    const serialized = JSON.stringify(msg);
    for (const ws of this.getAllSockets(exclude)) {
      try {
        ws.send(serialized);
      } catch {
        this.activeSockets.delete(ws);
      }
    }
  }

  private getTurnDurationSec(record: PersistedRoomRecord): number {
    return record.config.turnDurationSec ?? DEFAULT_TURN_DURATION_SEC;
  }

  private buildSnapshot(
    record: PersistedRoomRecord,
    options?: {
      readonly includeGameState?: boolean;
      readonly excludeSockets?: WorkerWebSocketLike | ReadonlySet<WorkerWebSocketLike>;
    },
  ): RoomLobbySnapshot {
    const connectedSeats = this.getConnectedSeats(options?.excludeSockets);
    const includeGameState = options?.includeGameState ?? true;
    const seats: RoomSeat[] = record.humanSeats.map((s) => ({
      seatId: s.seatId,
      playerId: s.playerId,
      displayName: s.displayName,
      isAi: false,
      aiProfileId: null,
      connected: connectedSeats.has(s.seatId),
      autopilot: Boolean(s.autopilot),
      ready: true,
    }));

    const availableAiSlots = Math.max(0, record.maxSeats - seats.length);
    const aiProfiles = record.config.aiFillProfiles.slice(0, availableAiSlots);
    for (const aiId of aiProfiles) {
      seats.push({
        seatId: `ai_${aiId}`,
        playerId: aiId,
        displayName: getAiDisplayName(aiId),
        isAi: true,
        aiProfileId: aiId,
        connected: true,
        autopilot: false,
        ready: true,
      });
    }

    const turnDurationSec = this.getTurnDurationSec(record);

    return {
      roomCode: record.roomCode,
      phase: record.phase,
      hostSeatId: record.hostSeatId,
      maxSeats: record.maxSeats,
      seats,
      config: {
        ...record.config,
        turnDurationSec,
        aiFillProfiles: aiProfiles,
      },
      stateVersion: record.stateVersion,
      serverTimeMs: this.nowFn(),
      turnDeadlineMs: record.turnDeadlineMs ?? null,
      timerOwnerId: record.timerOwnerId ?? null,
      turnDurationSec,
      gameState: includeGameState ? (record.gameState as RoomLobbySnapshot['gameState']) : null,
    };
  }

  private buildJoinResult(record: PersistedRoomRecord, seat: HumanSeatRecord): RoomJoinResult {
    return {
      roomCode: record.roomCode,
      seatId: seat.seatId,
      playerId: seat.playerId,
      sessionToken: seat.sessionToken,
      wsPath: `/ws/rooms/${record.roomCode}?token=${encodeURIComponent(seat.sessionToken)}`,
      invitePath: `/?room=${record.roomCode}`,
      snapshot: this.buildSnapshot(record, { includeGameState: true }),
    };
  }

  private async syncTurnTimerAndAlarm(options?: {
    readonly forceReset?: boolean;
    readonly excludeSockets?: WorkerWebSocketLike | ReadonlySet<WorkerWebSocketLike>;
  }): Promise<void> {
    if (!this.record) return;
    const nowMs = this.nowFn();

    if (this.record.phase === 'CLOSED') {
      this.record.turnDeadlineMs = null;
      this.record.timerOwnerId = null;
      this.record.gameOverCleanupAtMs = null;
      await this.clearAlarmIfSupported();
      return;
    }

    if (
      this.record.phase === 'PLAYING' &&
      (!this.record.gameState || this.record.gameState.phase === 'GAME_OVER')
    ) {
      this.record.turnDeadlineMs = null;
      this.record.timerOwnerId = null;
      if (
        this.record.gameOverCleanupAtMs === undefined ||
        this.record.gameOverCleanupAtMs === null
      ) {
        this.record.gameOverCleanupAtMs = nowMs + this.gameOverCleanupTtlMs;
      }
      if (typeof this.ctx.storage.setAlarm === 'function') {
        await this.ctx.storage.setAlarm(this.record.gameOverCleanupAtMs);
      }
      return;
    }

    this.record.gameOverCleanupAtMs = null;

    if (this.record.phase === 'WAITING') {
      this.record.turnDeadlineMs = null;
      this.record.timerOwnerId = null;
      if (this.record.waitingExpiresAtMs === undefined || this.record.waitingExpiresAtMs === null) {
        this.record.waitingExpiresAtMs = this.record.createdAtMs + this.waitingRoomTtlMs;
      }
      if (typeof this.ctx.storage.setAlarm === 'function') {
        await this.ctx.storage.setAlarm(this.record.waitingExpiresAtMs);
      }
      return;
    }

    const gameState = this.record.gameState;
    if (!gameState) {
      this.record.turnDeadlineMs = null;
      this.record.timerOwnerId = null;
      await this.clearAlarmIfSupported();
      return;
    }

    const resp = resolveTurnResponsibility(gameState);
    if (!resp) {
      this.record.turnDeadlineMs = null;
      this.record.timerOwnerId = null;
      await this.clearAlarmIfSupported();
      return;
    }

    if (!resp.isHuman) {
      this.record.turnDeadlineMs = null;
      this.record.timerOwnerId = null;
      return;
    }

    const turnDurationSec = this.getTurnDurationSec(this.record);
    if (turnDurationSec <= 0) {
      this.record.turnDeadlineMs = null;
      this.record.timerOwnerId = null;
      await this.clearAlarmIfSupported();
      return;
    }

    const seat = this.record.humanSeats.find((s) => s.playerId === resp.actorId);
    const connectedSeats = this.getConnectedSeats(options?.excludeSockets);
    const isConnected = seat ? connectedSeats.has(seat.seatId) : false;
    const isShortGrace = Boolean(seat?.autopilot) || !isConnected;
    const desiredDurationMs = isShortGrace ? this.autopilotGraceMs : turnDurationSec * 1000;

    if (
      options?.forceReset ||
      this.record.timerOwnerId !== resp.actorId ||
      this.record.turnDeadlineMs === undefined ||
      this.record.turnDeadlineMs === null
    ) {
      this.record.timerOwnerId = resp.actorId;
      this.record.turnDeadlineMs = nowMs + desiredDurationMs;
    } else if (isShortGrace && this.record.turnDeadlineMs > nowMs + this.autopilotGraceMs) {
      this.record.turnDeadlineMs = nowMs + this.autopilotGraceMs;
    }

    if (typeof this.ctx.storage.setAlarm === 'function' && this.record.turnDeadlineMs !== null) {
      await this.ctx.storage.setAlarm(this.record.turnDeadlineMs);
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'POST' && url.pathname === '/internal/init') {
      return this.runSerialized(async () => {
        await this.ensureLoaded();
        return this.handleInitRoom(request);
      });
    }
    if (request.method === 'GET' && url.pathname === '/internal/state') {
      return this.runSerialized(async () => {
        await this.ensureLoaded();
        return this.handleGetState();
      });
    }
    if (request.method === 'POST' && url.pathname === '/internal/join') {
      return this.runSerialized(async () => {
        await this.ensureLoaded();
        return this.handleJoinRoom(request);
      });
    }
    if (request.method === 'POST' && url.pathname === '/internal/reconnect') {
      return this.runSerialized(async () => {
        await this.ensureLoaded();
        return this.handleReconnectRoom(request);
      });
    }
    if (request.method === 'GET' && url.pathname === '/internal/ws') {
      return this.runSerialized(async () => {
        await this.ensureLoaded();
        return this.handleWebSocketUpgrade(request, url);
      });
    }

    return jsonResponse({ code: 'NOT_FOUND', message: '未知房间接口' }, 404);
  }

  private async handleInitRoom(request: Request): Promise<Response> {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ code: 'INVALID_JSON', message: '请求体 JSON 无效' }, 400);
    }

    if (this.record !== null) {
      return jsonResponse({ code: 'ROOM_EXISTS', message: '房间已存在' }, 409);
    }

    const roomCode =
      typeof body === 'object' && body !== null && 'roomCode' in body
        ? String((body as { roomCode?: unknown }).roomCode ?? '')
        : '';
    if (!roomCode) {
      return jsonResponse({ code: 'INVALID_ROOM_CODE', message: '缺少房间码' }, 400);
    }

    const parsed = CreateRoomRequestSchema.safeParse(body);
    if (!parsed.success) {
      return jsonResponse({ code: 'INVALID_PAYLOAD', message: '建房参数校验失败' }, 400);
    }

    const rawConfig = parsed.data.config ?? DEFAULT_ROOM_CONFIG;
    const trimmedAi = rawConfig.aiFillProfiles.slice(0, MAX_ROOM_SEATS - 1);
    const nowMs = this.nowFn();
    const hostSeat: HumanSeatRecord = {
      seatId: 'seat_1',
      playerId: 'seat_1',
      displayName: normalizeRoomDisplayName(parsed.data.displayName),
      sessionToken: generateSessionToken(),
      connected: false,
      autopilot: false,
      consecutiveTimeouts: 0,
      lastEmoteAtMs: 0,
    };

    this.record = {
      roomCode,
      phase: 'WAITING',
      hostSeatId: hostSeat.seatId,
      maxSeats: MAX_ROOM_SEATS,
      nextSeatSeq: 2,
      humanSeats: [hostSeat],
      config: {
        ...rawConfig,
        turnDurationSec: rawConfig.turnDurationSec ?? DEFAULT_TURN_DURATION_SEC,
        aiFillProfiles: trimmedAi,
      },
      stateVersion: 0,
      gameState: null,
      createdAtMs: nowMs,
      lastActivityMs: nowMs,
      waitingExpiresAtMs: nowMs + this.waitingRoomTtlMs,
      turnDeadlineMs: null,
      timerOwnerId: null,
    };
    await this.syncTurnTimerAndAlarm();
    await this.saveRecord();

    return jsonResponse(this.buildJoinResult(this.record, hostSeat), 201);
  }

  private handleGetState(): Response {
    if (!this.record || this.record.phase === 'CLOSED') {
      return jsonResponse({ code: 'ROOM_NOT_FOUND', message: '房间不存在或已关闭' }, 404);
    }
    return jsonResponse(
      { snapshot: this.buildSnapshot(this.record, { includeGameState: false }) },
      200,
    );
  }

  private async handleJoinRoom(request: Request): Promise<Response> {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ code: 'INVALID_JSON', message: '请求体 JSON 无效' }, 400);
    }

    if (!this.record || this.record.phase === 'CLOSED') {
      return jsonResponse({ code: 'ROOM_NOT_FOUND', message: '房间不存在或已关闭' }, 404);
    }
    if (this.record.phase !== 'WAITING') {
      return jsonResponse({ code: 'ROOM_ALREADY_STARTED', message: '对局已开始，无法中途加入' }, 409);
    }
    if (this.record.humanSeats.length >= this.record.maxSeats) {
      return jsonResponse({ code: 'ROOM_FULL', message: '房间席位已满（上限 6 人）' }, 409);
    }

    const parsed = JoinRoomRequestSchema.safeParse(body);
    if (!parsed.success) {
      return jsonResponse({ code: 'INVALID_PAYLOAD', message: '玩家昵称格式无效' }, 400);
    }

    const fallbackNext = Math.max(
      this.record.humanSeats.length + 1,
      ...this.record.humanSeats.map((s) => {
        const match = /^seat_(\d+)$/.exec(s.seatId);
        return match?.[1] ? Number(match[1]) + 1 : 1;
      }),
    );
    const nextIndex = this.record.nextSeatSeq ?? fallbackNext;
    this.record.nextSeatSeq = nextIndex + 1;
    const seatId = `seat_${nextIndex}`;
    const newSeat: HumanSeatRecord = {
      seatId,
      playerId: seatId,
      displayName: normalizeRoomDisplayName(parsed.data.displayName, `船员 ${nextIndex}`),
      sessionToken: generateSessionToken(),
      connected: false,
      autopilot: false,
      consecutiveTimeouts: 0,
      lastEmoteAtMs: 0,
    };

    const nowMs = this.nowFn();
    this.record.humanSeats.push(newSeat);
    this.record.lastActivityMs = nowMs;
    this.record.waitingExpiresAtMs = nowMs + this.waitingRoomTtlMs;
    const maxAiAllowed = Math.max(0, this.record.maxSeats - this.record.humanSeats.length);
    if (this.record.config.aiFillProfiles.length > maxAiAllowed) {
      this.record.config = {
        ...this.record.config,
        aiFillProfiles: this.record.config.aiFillProfiles.slice(0, maxAiAllowed),
      };
    }

    await this.syncTurnTimerAndAlarm();
    await this.saveRecord();

    const snapshot = this.buildSnapshot(this.record, { includeGameState: false });
    this.broadcast({
      type: 'ROOM_SNAPSHOT',
      snapshot,
      serverTimeMs: nowMs,
    });

    return jsonResponse(this.buildJoinResult(this.record, newSeat), 200);
  }

  private async handleReconnectRoom(request: Request): Promise<Response> {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ code: 'INVALID_JSON', message: '请求体 JSON 无效' }, 400);
    }

    const parsed = ReconnectRoomRequestSchema.safeParse(body);
    if (!parsed.success) {
      return jsonResponse({ code: 'INVALID_PAYLOAD', message: '重连凭证格式无效' }, 400);
    }

    if (!this.record || this.record.phase === 'CLOSED') {
      return jsonResponse({ code: 'ROOM_NOT_FOUND', message: '房间不存在或已关闭' }, 404);
    }
    if (this.record.gameState?.phase === 'GAME_OVER') {
      return jsonResponse({ code: 'ROOM_CLOSED', message: '该好友房间对局已结束' }, 404);
    }

    const seat = this.record.humanSeats.find((s) =>
      constantTimeEqual(s.sessionToken, parsed.data.sessionToken),
    );
    if (!seat) {
      return jsonResponse({ code: 'UNAUTHORIZED', message: '房间重连凭证无效或已失效' }, 401);
    }

    this.record.lastActivityMs = this.nowFn();
    return jsonResponse(this.buildJoinResult(this.record, seat), 200);
  }

  private async handleWebSocketUpgrade(_request: Request, url: URL): Promise<Response> {
    if (!this.record || this.record.phase === 'CLOSED') {
      return jsonResponse({ code: 'ROOM_NOT_FOUND', message: '房间不存在' }, 404);
    }
    const token = url.searchParams.get('token') ?? '';
    const seat = this.record.humanSeats.find((s) => constantTimeEqual(s.sessionToken, token));
    if (!seat) {
      return jsonResponse({ code: 'UNAUTHORIZED', message: '房间凭证无效' }, 401);
    }

    const wasConnected = this.getConnectedSeats().has(seat.seatId);
    const { client, server } = this.createPair();
    const attachment: SocketAttachment = { seatId: seat.seatId, playerId: seat.playerId };

    if (typeof this.ctx.acceptWebSocket === 'function') {
      this.ctx.acceptWebSocket(server, [seat.seatId]);
      server.serializeAttachment?.(attachment);
    } else {
      server.accept?.();
      server.addEventListener?.('message', (ev) => {
        const data =
          typeof ev === 'object' && ev !== null && 'data' in ev
            ? (ev as { data?: unknown }).data
            : ev;
        if (typeof data === 'string') {
          void this.webSocketMessage(server, data);
        }
      });
      server.addEventListener?.('close', () => {
        void this.webSocketClose(server);
      });
      server.addEventListener?.('error', () => {
        void this.webSocketError(server);
      });
    }

    const nowMs = this.nowFn();
    this.activeSockets.set(server, attachment);
    seat.connected = true;
    this.record.lastActivityMs = nowMs;
    if (
      !wasConnected &&
      this.record.phase === 'PLAYING' &&
      this.record.timerOwnerId === seat.playerId &&
      !seat.autopilot
    ) {
      await this.syncTurnTimerAndAlarm({ forceReset: true });
    }
    await this.saveRecord();

    const snapshot = this.buildSnapshot(this.record, { includeGameState: false });
    this.broadcast({
      type: 'ROOM_SNAPSHOT',
      snapshot,
      serverTimeMs: nowMs,
    });
    if (this.record.phase === 'PLAYING' && this.record.gameState !== null) {
      this.sendToSocket(server, {
        type: 'GAME_SYNC',
        roomCode: this.record.roomCode,
        stateVersion: this.record.stateVersion,
        serverTimeMs: nowMs,
        turnDeadlineMs: this.record.turnDeadlineMs ?? null,
        timerOwnerId: this.record.timerOwnerId ?? null,
        turnDurationSec: this.getTurnDurationSec(this.record),
        state: this.record.gameState as RoomLobbySnapshot['gameState'] & object,
      });
    }

    return this.createUpgradeResponse(client);
  }

  private resolveSocketSeat(ws: WorkerWebSocketLike): HumanSeatRecord | null {
    if (!this.record) return null;
    const attachment =
      this.activeSockets.get(ws) ??
      (ws.deserializeAttachment?.() as SocketAttachment | undefined);
    if (!attachment) return null;
    return this.record.humanSeats.find((s) => s.seatId === attachment.seatId) ?? null;
  }

  async webSocketMessage(ws: WorkerWebSocketLike, message: string | ArrayBuffer): Promise<void> {
    return this.runSerialized(async () => {
      await this.ensureLoaded();
      await this.handleWebSocketMessageSerialized(ws, message);
    });
  }

  private async handleWebSocketMessageSerialized(
    ws: WorkerWebSocketLike,
    message: string | ArrayBuffer,
  ): Promise<void> {
    if (!this.record) {
      this.sendToSocket(ws, {
        type: 'ROOM_ERROR',
        code: 'ROOM_NOT_FOUND',
        message: '房间不存在',
        serverTimeMs: this.nowFn(),
      });
      return;
    }

    const seat = this.resolveSocketSeat(ws);
    if (!seat) {
      this.sendToSocket(ws, {
        type: 'ROOM_ERROR',
        code: 'UNAUTHORIZED',
        message: '未认证连接',
        serverTimeMs: this.nowFn(),
      });
      return;
    }

    const rawText =
      typeof message === 'string'
        ? message
        : new TextDecoder().decode(message);

    let json: unknown;
    try {
      json = JSON.parse(rawText);
    } catch {
      this.sendToSocket(ws, {
        type: 'ROOM_ERROR',
        code: 'INVALID_JSON',
        message: '消息 JSON 格式错误',
        serverTimeMs: this.nowFn(),
      });
      return;
    }

    const parsed = ClientWsMessageSchema.safeParse(json);
    if (!parsed.success) {
      this.sendToSocket(ws, {
        type: 'ROOM_ERROR',
        code: 'INVALID_PAYLOAD',
        message: '消息载荷不符合协议',
        serverTimeMs: this.nowFn(),
      });
      return;
    }

    const msg = parsed.data;
    if (msg.sessionToken !== undefined && !constantTimeEqual(msg.sessionToken, seat.sessionToken)) {
      this.sendToSocket(ws, {
        type: 'ROOM_ERROR',
        code: 'UNAUTHORIZED',
        message: '会话令牌校验失败',
        serverTimeMs: this.nowFn(),
      });
      return;
    }

    switch (msg.type) {
      case 'ROOM_UPDATE_CONFIG': {
        if (seat.seatId !== this.record.hostSeatId) {
          this.sendToSocket(ws, {
            type: 'ROOM_ERROR',
            code: 'NOT_HOST',
            message: '仅房主可调整联机规则',
            serverTimeMs: this.nowFn(),
          });
          return;
        }
        if (this.record.phase !== 'WAITING') {
          this.sendToSocket(ws, {
            type: 'ROOM_ERROR',
            code: 'ROOM_ALREADY_STARTED',
            message: '开局后不可修改大厅配置',
            serverTimeMs: this.nowFn(),
          });
          return;
        }
        const cfgCheck = RoomConfigSchema.safeParse(msg.config);
        if (!cfgCheck.success) {
          this.sendToSocket(ws, {
            type: 'ROOM_ERROR',
            code: 'INVALID_CONFIG',
            message: '房间配置参数无效',
            serverTimeMs: this.nowFn(),
          });
          return;
        }
        const total = this.record.humanSeats.length + cfgCheck.data.aiFillProfiles.length;
        if (total > this.record.maxSeats) {
          this.sendToSocket(ws, {
            type: 'ROOM_ERROR',
            code: 'TOO_MANY_PLAYERS',
            message: '真人与补位 AI 总数不可超过 6 席',
            serverTimeMs: this.nowFn(),
          });
          return;
        }
        const nowMs = this.nowFn();
        this.record.config = cfgCheck.data;
        this.record.lastActivityMs = nowMs;
        this.record.waitingExpiresAtMs = nowMs + this.waitingRoomTtlMs;
        await this.syncTurnTimerAndAlarm();
        await this.saveRecord();
        this.broadcast({
          type: 'ROOM_SNAPSHOT',
          snapshot: this.buildSnapshot(this.record, { includeGameState: false }),
          serverTimeMs: nowMs,
        });
        return;
      }

      case 'ROOM_START_GAME': {
        if (seat.seatId !== this.record.hostSeatId) {
          this.sendToSocket(ws, {
            type: 'ROOM_ERROR',
            code: 'NOT_HOST',
            message: '仅房主可发起开局',
            serverTimeMs: this.nowFn(),
          });
          return;
        }
        if (this.record.phase !== 'WAITING') {
          this.sendToSocket(ws, {
            type: 'ROOM_ERROR',
            code: 'ROOM_ALREADY_STARTED',
            message: '对局已经开始',
            serverTimeMs: this.nowFn(),
          });
          return;
        }

        const aiSlots = Math.max(0, this.record.maxSeats - this.record.humanSeats.length);
        const aiIds = this.record.config.aiFillProfiles.slice(0, aiSlots);
        const totalPlayers = this.record.humanSeats.length + aiIds.length;
        if (totalPlayers < MIN_ROOM_SEATS || totalPlayers > MAX_ROOM_SEATS) {
          this.sendToSocket(ws, {
            type: 'ROOM_ERROR',
            code: 'INVALID_PLAYER_COUNT',
            message: '开局总人数（真人 + 补位 AI）须为 2–6 人',
            serverTimeMs: this.nowFn(),
          });
          return;
        }

        const seats: PlayerSeatConfig[] = [
          ...this.record.humanSeats.map((s) => ({
            id: s.playerId,
            name: s.displayName,
            isHuman: true,
          })),
          ...aiIds.map((aiId) => ({
            id: aiId,
            name: getAiDisplayName(aiId),
            isHuman: false,
          })),
        ];

        const host =
          this.record.humanSeats.find((s) => s.seatId === this.record!.hostSeatId) ??
          this.record.humanSeats[0]!;
        const effectiveMapId = this.record.config.mapId ?? DEFAULT_MAP_ID;
        const effectiveMapSeed =
          effectiveMapId === 'procedural'
            ? resolveEffectiveProceduralSeed(
                this.record.config.mapSeed || this.generateSeedFn(),
              )
            : '';
        if (effectiveMapId === 'procedural' && this.record.config.mapSeed !== effectiveMapSeed) {
          this.record.config = {
            ...this.record.config,
            mapSeed: effectiveMapSeed,
          };
        }
        const roomGameConfig = this.resolveRoomGameConfig(this.record.config);
        const gameState = createInitialGameState(
          {
            seed: this.generateSeedFn(),
            humanName: host.displayName,
            seats,
            ruleProfile: 'multiplayer-symmetric',
            pressureMode: this.record.config.pressureMode,
            victoryMode: this.record.config.victoryMode,
            cashGoal: this.record.config.cashGoal,
            bountiesEnabled: this.record.config.bountiesEnabled,
            voyage: this.record.config.voyage,
            mapId: effectiveMapId,
            ...(effectiveMapSeed.length > 0 ? { mapSeed: effectiveMapSeed } : {}),
          },
          roomGameConfig,
        );

        const nowMs = this.nowFn();
        this.record.phase = 'PLAYING';
        this.record.stateVersion += 1;
        this.record.gameState = gameState;
        this.record.lastActivityMs = nowMs;
        this.record.waitingExpiresAtMs = null;
        for (const humanSeat of this.record.humanSeats) {
          humanSeat.autopilot = false;
          humanSeat.consecutiveTimeouts = 0;
        }
        await this.syncTurnTimerAndAlarm({ forceReset: true });
        await this.saveRecord();

        this.broadcast({
          type: 'ROOM_SNAPSHOT',
          snapshot: this.buildSnapshot(this.record, { includeGameState: false }),
          serverTimeMs: nowMs,
        });
        this.broadcast({
          type: 'GAME_SYNC',
          roomCode: this.record.roomCode,
          stateVersion: this.record.stateVersion,
          serverTimeMs: nowMs,
          turnDeadlineMs: this.record.turnDeadlineMs ?? null,
          timerOwnerId: this.record.timerOwnerId ?? null,
          turnDurationSec: this.getTurnDurationSec(this.record),
          state: gameState as RoomLobbySnapshot['gameState'] & object,
        });
        await this.runAiFillTurnsIfNeeded();
        return;
      }

      case 'GAME_COMMAND': {
        if (this.record.phase !== 'PLAYING' || this.record.gameState === null) {
          this.sendToSocket(ws, {
            type: 'COMMAND_REJECTED',
            clientSeq: msg.command.clientSeq,
            error: { code: 'INVALID_PHASE', messageKey: 'INVALID_PHASE' },
            serverTimeMs: this.nowFn(),
          });
          return;
        }

        if (msg.command.actorId !== seat.playerId) {
          this.sendToSocket(ws, {
            type: 'COMMAND_REJECTED',
            clientSeq: msg.command.clientSeq,
            error: { code: 'INVALID_ACTOR', messageKey: 'INVALID_ACTOR' },
            serverTimeMs: this.nowFn(),
          });
          return;
        }

        const command = msg.command as unknown as GameCommand;
        const roomGameConfig = this.resolveRoomGameConfig(this.record.config, this.record.gameState);
        const outcome = executeCommand(this.record.gameState, command, roomGameConfig);
        if (!outcome.ok) {
          this.sendToSocket(ws, {
            type: 'COMMAND_REJECTED',
            clientSeq: msg.command.clientSeq,
            error: outcome.error,
            serverTimeMs: this.nowFn(),
          });
          return;
        }

        const nowMs = this.nowFn();
        const clearedAutopilot = Boolean(seat.autopilot) || (seat.consecutiveTimeouts ?? 0) > 0;
        seat.autopilot = false;
        seat.consecutiveTimeouts = 0;

        this.record.gameState = outcome.value.nextState;
        this.record.stateVersion += 1;
        this.record.lastActivityMs = nowMs;
        await this.syncTurnTimerAndAlarm({ forceReset: true });
        await this.saveRecord();

        this.broadcast({
          type: 'GAME_EVENTS',
          roomCode: this.record.roomCode,
          stateVersion: this.record.stateVersion,
          serverTimeMs: nowMs,
          actorId: command.actorId,
          clientSeq: command.clientSeq,
          isAutopilot: false,
          turnDeadlineMs: this.record.turnDeadlineMs ?? null,
          timerOwnerId: this.record.timerOwnerId ?? null,
          turnDurationSec: this.getTurnDurationSec(this.record),
          events: outcome.value.events as unknown as Array<Record<string, unknown> & { type: string }>,
          nextState: outcome.value.nextState as RoomLobbySnapshot['gameState'] & object,
        });

        if (clearedAutopilot) {
          this.broadcast({
            type: 'ROOM_SNAPSHOT',
            snapshot: this.buildSnapshot(this.record, { includeGameState: false }),
            serverTimeMs: nowMs,
          });
        }

        await this.runAiFillTurnsIfNeeded();
        return;
      }

      case 'ROOM_RESUME_MANUAL': {
        if (this.record.phase !== 'PLAYING') {
          return;
        }
        if (!seat.autopilot && (seat.consecutiveTimeouts ?? 0) === 0) {
          return;
        }
        const nowMs = this.nowFn();
        seat.autopilot = false;
        seat.consecutiveTimeouts = 0;
        this.record.lastActivityMs = nowMs;
        if (this.record.timerOwnerId === seat.playerId) {
          await this.syncTurnTimerAndAlarm({ forceReset: true });
        }
        await this.saveRecord();
        this.broadcast({
          type: 'ROOM_SNAPSHOT',
          snapshot: this.buildSnapshot(this.record, { includeGameState: false }),
          serverTimeMs: nowMs,
        });
        return;
      }

      case 'ROOM_EMOTE': {
        if (msg.nodeId && !Object.hasOwn(this.record.gameState?.nodes ?? {}, msg.nodeId)) {
          this.sendToSocket(ws, { type: 'ROOM_ERROR', code: 'INVALID_PHASE', message: '标记地块不存在', serverTimeMs: this.nowFn() });
          return;
        }
        if (this.record.phase !== 'PLAYING') {
          this.sendToSocket(ws, {
            type: 'ROOM_ERROR',
            code: 'INVALID_PHASE',
            message: '仅对局进行中可发送快捷表情',
            serverTimeMs: this.nowFn(),
          });
          return;
        }
        const nowMs = this.nowFn();
        const lastEmoteAtMs = seat.lastEmoteAtMs ?? 0;
        if (lastEmoteAtMs > 0 && nowMs - lastEmoteAtMs < this.emoteCooldownMs) {
          this.sendToSocket(ws, {
            type: 'ROOM_ERROR',
            code: 'EMOTE_COOLDOWN',
            message: '快捷表情冷却中，请稍后再试',
            serverTimeMs: nowMs,
          });
          return;
        }
        seat.lastEmoteAtMs = nowMs;
        this.broadcast({
          type: 'ROOM_EMOTE_BROADCAST',
          seatId: seat.seatId,
          playerId: seat.playerId,
          displayName: seat.displayName,
          emoteId: msg.emoteId,
          ...(msg.nodeId ? { nodeId: msg.nodeId } : {}),
          serverTimeMs: nowMs,
        });
        return;
      }

      case 'ROOM_LEAVE': {
        // 等待室点击离开与房主开局可能交错，不能把前者解释成认输。
        if (msg.waitingOnly && this.record.phase !== 'WAITING') {
          this.sendToSocket(ws, {
            type: 'ROOM_ERROR', code: 'ROOM_ALREADY_STARTED',
            message: '对局已经开始，请在局内选择暂离或认输', serverTimeMs: this.nowFn(),
          });
          return;
        }
        await this.handleLeaveRoom(ws, seat);
        return;
      }
    }
  }

  async alarm(): Promise<void> {
    return this.runSerialized(async () => {
      await this.ensureLoaded();
      if (!this.record || this.record.phase === 'CLOSED') {
        return;
      }

      const nowMs = this.nowFn();

      if (this.record.phase === 'WAITING') {
        const expiresAt =
          this.record.waitingExpiresAtMs ?? this.record.createdAtMs + this.waitingRoomTtlMs;
        if (nowMs >= expiresAt) {
          this.record.phase = 'CLOSED';
          this.record.turnDeadlineMs = null;
          this.record.timerOwnerId = null;
          this.record.waitingExpiresAtMs = null;
          await this.clearAlarmIfSupported();
          await this.saveRecord();

          this.broadcast({
            type: 'ROOM_ERROR',
            code: 'ROOM_EXPIRED',
            message: '等待室超时未开局，房间已自动关闭',
            serverTimeMs: nowMs,
          });
          this.broadcast({
            type: 'ROOM_SNAPSHOT',
            snapshot: this.buildSnapshot(this.record, { includeGameState: false }),
            serverTimeMs: nowMs,
          });
          for (const sock of this.getAllSockets()) {
            this.activeSockets.delete(sock);
            try {
              sock.close(1000, 'room_closed');
            } catch {
              // Ignore already-closed sockets
            }
          }
          return;
        }
        if (typeof this.ctx.storage.setAlarm === 'function') {
          await this.ctx.storage.setAlarm(expiresAt);
        }
        return;
      }

      if (this.record.phase === 'PLAYING') {
        if (!this.record.gameState || this.record.gameState.phase === 'GAME_OVER') {
          const cleanupAt =
            this.record.gameOverCleanupAtMs ??
            (this.record.lastActivityMs ?? this.record.createdAtMs) + this.gameOverCleanupTtlMs;
          if (nowMs >= cleanupAt) {
            for (const sock of this.getAllSockets()) {
              this.closingSockets.add(sock);
              this.activeSockets.delete(sock);
              try {
                sock.close(1000, 'room_closed');
              } catch {
                // Ignore already-closed sockets
              }
            }
            await this.purgeStoredRecord();
            return;
          }
          this.record.gameOverCleanupAtMs = cleanupAt;
          if (typeof this.ctx.storage.setAlarm === 'function') {
            await this.ctx.storage.setAlarm(cleanupAt);
          }
          await this.saveRecord();
          return;
        }

        if (this.resolveAiActorId(this.record.gameState) !== null) {
          await this.runAiFillTurnsIfNeeded();
          return;
        }

        const resp = resolveTurnResponsibility(this.record.gameState);
        if (
          resp &&
          resp.isHuman &&
          this.record.timerOwnerId === resp.actorId &&
          this.record.turnDeadlineMs !== null &&
          this.record.turnDeadlineMs !== undefined &&
          nowMs >= this.record.turnDeadlineMs
        ) {
          await this.executeAutopilotStep(resp.actorId);
          return;
        }

        await this.syncTurnTimerAndAlarm();
        await this.saveRecord();
      }
    });
  }

  private async executeAutopilotStep(actorId: PlayerId): Promise<void> {
    if (!this.record || this.record.phase !== 'PLAYING' || !this.record.gameState) {
      return;
    }

    const state = this.record.gameState;
    const seat = this.record.humanSeats.find((s) => s.playerId === actorId);
    if (seat) {
      seat.autopilot = true;
      seat.consecutiveTimeouts = (seat.consecutiveTimeouts ?? 0) + 1;
    }

    const roomGameConfig = this.resolveRoomGameConfig(this.record.config, state);
    let command = decideAiCommand(state, actorId, roomGameConfig);
    let outcome = command ? executeCommand(state, command, roomGameConfig) : null;

    if (!command || !outcome || !outcome.ok) {
      const fallback = buildAutopilotFallbackCommand(state, actorId);
      if (fallback) {
        const fallbackOutcome = executeCommand(state, fallback, roomGameConfig);
        if (fallbackOutcome.ok) {
          command = fallback;
          outcome = fallbackOutcome;
        }
      }
    }

    if (!command || !outcome || !outcome.ok) {
      await this.syncTurnTimerAndAlarm({ forceReset: true });
      await this.saveRecord();
      this.broadcast({
        type: 'ROOM_ERROR',
        code: 'AUTOPILOT_STALLED',
        message: '超时托管无法自动决策当前步骤，请手动操作恢复',
        serverTimeMs: this.nowFn(),
      });
      return;
    }

    const nowMs = this.nowFn();
    this.record.gameState = outcome.value.nextState;
    this.record.stateVersion += 1;
    this.record.lastActivityMs = nowMs;
    await this.syncTurnTimerAndAlarm({ forceReset: true });
    await this.saveRecord();

    this.broadcast({
      type: 'GAME_EVENTS',
      roomCode: this.record.roomCode,
      stateVersion: this.record.stateVersion,
      serverTimeMs: nowMs,
      actorId,
      clientSeq: command.clientSeq,
      isAutopilot: true,
      turnDeadlineMs: this.record.turnDeadlineMs ?? null,
      timerOwnerId: this.record.timerOwnerId ?? null,
      turnDurationSec: this.getTurnDurationSec(this.record),
      events: outcome.value.events as unknown as Array<Record<string, unknown> & { type: string }>,
      nextState: outcome.value.nextState as RoomLobbySnapshot['gameState'] & object,
    });
    this.broadcast({
      type: 'ROOM_SNAPSHOT',
      snapshot: this.buildSnapshot(this.record, { includeGameState: false }),
      serverTimeMs: nowMs,
    });

    await this.runAiFillTurnsIfNeeded();
  }

  private resolveAiActorId(state: GameState): PlayerId | null {
    const resp = resolveTurnResponsibility(state);
    return resp && !resp.isHuman ? resp.actorId : null;
  }

  private async runAiFillTurnsIfNeeded(): Promise<void> {
    if (!this.record || this.record.phase !== 'PLAYING' || !this.record.gameState) {
      return;
    }

    let lastAiActorId: PlayerId | null = null;
    let stepsForCurrentAi = 0;
    let dirty = false;
    let stalled = false;
    const pendingBroadcasts: ServerWsMessage[] = [];
    let stallErrorMessage: ServerWsMessage | null = null;

    try {
      for (let step = 0; step < this.maxAiStepsPerInvocation; step += 1) {
        const state = this.record.gameState;
        if (!state) {
          return;
        }

        const aiActorId = this.resolveAiActorId(state);
        if (!aiActorId) {
          return;
        }

        if (aiActorId === lastAiActorId) {
          stepsForCurrentAi += 1;
        } else {
          lastAiActorId = aiActorId;
          stepsForCurrentAi = 1;
        }

        if (stepsForCurrentAi > MAX_AI_STEPS_PER_AI_TURN + AI_MANDATORY_STEP_RESERVE) {
          stalled = true;
          stallErrorMessage = {
            type: 'ROOM_ERROR',
            code: 'AI_TURN_STALLED',
            message: '补位 AI 单回合步数异常，房间已暂停推进',
            serverTimeMs: this.nowFn(),
          };
          return;
        }

        const roomGameConfig = this.resolveRoomGameConfig(this.record.config, state);
        const aiCommand = decideAiCommand(
          state, aiActorId, roomGameConfig, undefined, stepsForCurrentAi > MAX_AI_STEPS_PER_AI_TURN,
        );
        if (!aiCommand) {
          stalled = true;
          stallErrorMessage = {
            type: 'ROOM_ERROR',
            code: 'AI_TURN_STALLED',
            message: '补位 AI 无法决策下一步动作，房间已暂停推进',
            serverTimeMs: this.nowFn(),
          };
          return;
        }

        const outcome = executeCommand(state, aiCommand, roomGameConfig);
        if (!outcome.ok) {
          stalled = true;
          stallErrorMessage = {
            type: 'ROOM_ERROR',
            code: 'AI_TURN_STALLED',
            message: `补位 AI 指令异常（${outcome.error.code}），房间已暂停推进`,
            serverTimeMs: this.nowFn(),
          };
          return;
        }

        const nowMs = this.nowFn();
        this.record.gameState = outcome.value.nextState;
        this.record.stateVersion += 1;
        this.record.lastActivityMs = nowMs;
        dirty = true;

        pendingBroadcasts.push({
          type: 'GAME_EVENTS',
          roomCode: this.record.roomCode,
          stateVersion: this.record.stateVersion,
          serverTimeMs: nowMs,
          actorId: aiActorId,
          clientSeq: aiCommand.clientSeq,
          isAutopilot: false,
          turnDeadlineMs: null,
          timerOwnerId: null,
          turnDurationSec: this.getTurnDurationSec(this.record),
          events: outcome.value.events as unknown as Array<Record<string, unknown> & { type: string }>,
          nextState: outcome.value.nextState as RoomLobbySnapshot['gameState'] & object,
        });
      }
    } finally {
      let budgetExceededError: ServerWsMessage | null = null;
      if (this.record && this.record.phase === 'PLAYING' && this.record.gameState) {
        const remainingAi = this.resolveAiActorId(this.record.gameState);
        if (!stalled && remainingAi !== null) {
          if (typeof this.ctx.storage.setAlarm === 'function') {
            await this.ctx.storage.setAlarm(this.nowFn() + AI_CONTINUATION_ALARM_DELAY_MS);
          } else {
            budgetExceededError = {
              type: 'ROOM_ERROR',
              code: 'AI_TURN_BUDGET_EXCEEDED',
              message: 'AI 连续回合过长，请重新同步房间状态',
              serverTimeMs: this.nowFn(),
            };
          }
        } else if (dirty) {
          await this.syncTurnTimerAndAlarm({ forceReset: true });
        }
      }

      if (dirty) {
        await this.saveRecord();
        for (const msg of pendingBroadcasts) {
          this.broadcast(msg);
        }
        if (this.record && this.record.phase === 'PLAYING' && this.record.timerOwnerId !== null) {
          this.broadcast({
            type: 'ROOM_SNAPSHOT',
            snapshot: this.buildSnapshot(this.record, { includeGameState: false }),
            serverTimeMs: this.nowFn(),
          });
        }
      }
      if (stallErrorMessage) {
        this.broadcast(stallErrorMessage);
      }
      if (budgetExceededError) {
        this.broadcast(budgetExceededError);
      }
    }
  }

  async webSocketClose(ws: WorkerWebSocketLike): Promise<void> {
    return this.runSerialized(async () => {
      await this.ensureLoaded();
      await this.handleDisconnectInternal(ws, false);
    });
  }

  async webSocketError(ws: WorkerWebSocketLike): Promise<void> {
    return this.runSerialized(async () => {
      await this.ensureLoaded();
      await this.handleDisconnectInternal(ws, false);
    });
  }

  private collectSocketsForSeat(
    seatId: string,
    originWs: WorkerWebSocketLike,
  ): ReadonlySet<WorkerWebSocketLike> {
    const closed = new Set<WorkerWebSocketLike>();
    const sockets = this.getAllSockets();
    for (const sock of sockets) {
      const meta =
        this.activeSockets.get(sock) ??
        (sock.deserializeAttachment?.() as SocketAttachment | undefined);
      if (sock === originWs || meta?.seatId === seatId) {
        closed.add(sock);
      }
    }
    closed.add(originWs);
    return closed;
  }

  private async handleLeaveRoom(
    ws: WorkerWebSocketLike,
    seat: HumanSeatRecord,
  ): Promise<void> {
    if (!this.record) {
      return;
    }

    const closedSockets = this.collectSocketsForSeat(seat.seatId, ws);
    const roomCode = this.record.roomCode;
    // 所有离场路径都在持久化之后确认，未确认前客户端保留重连凭证。
    const commitLeave = async (): Promise<void> => {
      await this.saveRecord();
      for (const sock of closedSockets) {
        this.closingSockets.add(sock);
        this.activeSockets.delete(sock);
        this.sendToSocket(sock, { type: 'ROOM_LEFT', roomCode, seatId: seat.seatId });
        try {
          sock.close(1000, 'leave');
        } catch {
          // 发送确认期间对端可能已断开。
        }
      }
    };

    if (this.record.phase === 'WAITING') {
      this.record.humanSeats = this.record.humanSeats.filter((s) => s.seatId !== seat.seatId);
      if (this.record.humanSeats.length === 0) {
        this.record.phase = 'CLOSED';
        this.record.turnDeadlineMs = null;
        this.record.timerOwnerId = null;
        this.record.waitingExpiresAtMs = null;
        await this.clearAlarmIfSupported();
        await commitLeave();
        return;
      }
      if (this.record.hostSeatId === seat.seatId) {
        this.record.hostSeatId = this.record.humanSeats[0]!.seatId;
      }
      const nowMs = this.nowFn();
      this.record.lastActivityMs = nowMs;
      this.record.waitingExpiresAtMs = nowMs + this.waitingRoomTtlMs;
      await this.syncTurnTimerAndAlarm({ excludeSockets: closedSockets });
      await commitLeave();
      this.broadcast(
        {
          type: 'ROOM_SNAPSHOT',
          snapshot: this.buildSnapshot(this.record, {
            includeGameState: false,
            excludeSockets: closedSockets,
          }),
          serverTimeMs: nowMs,
        },
        closedSockets,
      );
      return;
    }

    seat.connected = false;
    seat.autopilot = false;
    if (this.record.phase === 'PLAYING' && this.record.gameState !== null) {
      const forfeitOutcome = forfeitPlayerInState(
        this.record.gameState,
        seat.playerId,
        this.resolveRoomGameConfig(this.record.config, this.record.gameState),
      );
      if (forfeitOutcome !== null) {
        const nowMs = this.nowFn();
        this.record.gameState = forfeitOutcome.nextState;
        this.record.stateVersion += 1;
        this.record.lastActivityMs = nowMs;
        await this.syncTurnTimerAndAlarm({ forceReset: true, excludeSockets: closedSockets });
        await commitLeave();

        this.broadcast(
          {
            type: 'GAME_EVENTS',
            roomCode: this.record.roomCode,
            stateVersion: this.record.stateVersion,
            serverTimeMs: nowMs,
            actorId: seat.playerId,
            clientSeq: Math.max(1, forfeitOutcome.nextState.lastSeqByPlayer[seat.playerId] ?? 0),
            isAutopilot: false,
            turnDeadlineMs: this.record.turnDeadlineMs ?? null,
            timerOwnerId: this.record.timerOwnerId ?? null,
            turnDurationSec: this.getTurnDurationSec(this.record),
            events: forfeitOutcome.events as unknown as Array<Record<string, unknown> & { type: string }>,
            nextState: forfeitOutcome.nextState as RoomLobbySnapshot['gameState'] & object,
          },
          closedSockets,
        );
        this.broadcast(
          {
            type: 'ROOM_SNAPSHOT',
            snapshot: this.buildSnapshot(this.record, {
              includeGameState: false,
              excludeSockets: closedSockets,
            }),
            serverTimeMs: nowMs,
          },
          closedSockets,
        );
        await this.runAiFillTurnsIfNeeded();
        return;
      }
    }

    await this.syncTurnTimerAndAlarm({ excludeSockets: closedSockets });
    await commitLeave();
    this.broadcast(
      {
        type: 'ROOM_SNAPSHOT',
        snapshot: this.buildSnapshot(this.record, {
          includeGameState: false,
          excludeSockets: closedSockets,
        }),
        serverTimeMs: this.nowFn(),
      },
      closedSockets,
    );
  }

  private async handleDisconnectInternal(
    ws: WorkerWebSocketLike,
    closeSocket: boolean,
  ): Promise<void> {
    const attachment =
      this.activeSockets.get(ws) ??
      (ws.deserializeAttachment?.() as SocketAttachment | undefined);
    this.activeSockets.delete(ws);
    if (closeSocket) {
      try {
        ws.close(1000, 'leave');
      } catch {
        // Ignore already-closed socket errors
      }
    }
    if (!this.record || !attachment) {
      return;
    }
    const stillConnected = this.getConnectedSeats(ws).has(attachment.seatId);
    const seat = this.record.humanSeats.find((s) => s.seatId === attachment.seatId);
    if (seat) {
      seat.connected = stillConnected;
      if (
        !stillConnected &&
        this.record.phase === 'PLAYING' &&
        this.record.timerOwnerId === seat.playerId
      ) {
        await this.syncTurnTimerAndAlarm({ excludeSockets: ws });
      }
      await this.saveRecord();
      this.broadcast(
        {
          type: 'ROOM_SNAPSHOT',
          snapshot: this.buildSnapshot(this.record, {
            includeGameState: false,
            excludeSockets: ws,
          }),
          serverTimeMs: this.nowFn(),
        },
        ws,
      );
    }
  }
}
