import { decideAiCommand } from '../src/ai/agent.ts';
import { getAiDisplayName } from '../src/config/aiProfiles.ts';
import { DEFAULT_BALANCE_CONFIG } from '../src/config/balance.ts';
import { ARCHIPELAGO_V2_MAP } from '../src/config/mapArchipelagoV2.ts';
import type { GameCommand } from '../src/engine/commands.ts';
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
  JoinRoomRequestSchema,
  MAX_ROOM_SEATS,
  MIN_ROOM_SEATS,
  normalizeRoomDisplayName,
  RoomConfigSchema,
  type RoomConfig,
  type RoomJoinResult,
  type RoomLobbySnapshot,
  type RoomPhase,
  type RoomSeat,
  type ServerWsMessage,
} from '../src/runtime/roomProtocol.ts';
import type { PlayerId } from '../src/types/ids.ts';

const GAME_CONFIG: GameConfig = {
  map: ARCHIPELAGO_V2_MAP,
  balance: DEFAULT_BALANCE_CONFIG,
};

const STORAGE_KEY = 'room_record_v1';
const MAX_AI_STEPS_PER_AI_TURN = 40;
const MAX_AI_STEPS_PER_INVOCATION = 200;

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
  setAlarm?: (scheduledTime: number | Date) => Promise<void>;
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
  const ctor = (globalThis as { WebSocketPair?: new () => { 0: WorkerWebSocketLike; 1: WorkerWebSocketLike } }).WebSocketPair;
  if (!ctor) {
    throw new Error('WebSocketPair is not available in this runtime');
  }
  const pair = new ctor();
  return { client: pair[0], server: pair[1] };
}

export interface RoomDurableObjectDeps {
  readonly createWebSocketPair?: () => WebSocketPairLike;
  readonly createUpgradeResponse?: (client: WorkerWebSocketLike) => Response;
  readonly now?: () => number;
  readonly generateSeed?: () => string;
  readonly maxAiStepsPerInvocation?: number;
}

/**
 * Cloudflare Durable Object 单房间权威协调器：
 * - 负责建房初始化、房间码加入、房主配置/AI 补位管理、WebSocket 身份鉴权与状态持久化；
 * - 复用纯规则引擎 executeCommand 与 decideAiCommand 执行权威状态转移与补位 AI 推进。
 */
export class RoomDurableObject {
  private readonly ctx: DurableObjectStateLike;
  private readonly createPair: () => WebSocketPairLike;
  private readonly createUpgradeResponse: (client: WorkerWebSocketLike) => Response;
  private readonly nowFn: () => number;
  private readonly generateSeedFn: () => string;
  private readonly maxAiStepsPerInvocation: number;
  private readonly activeSockets = new Map<WorkerWebSocketLike, SocketAttachment>();
  private mutex: Promise<void> = Promise.resolve();
  private record: PersistedRoomRecord | null = null;
  private loaded = false;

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

  private getConnectedSeats(excludeWs?: WorkerWebSocketLike): ReadonlySet<string> {
    const connected = new Set<string>();
    const isSocketOpen = (ws: WorkerWebSocketLike): boolean =>
      ws.readyState === undefined || ws.readyState === 1;

    if (typeof this.ctx.getWebSockets === 'function') {
      for (const ws of this.ctx.getWebSockets()) {
        if (ws === excludeWs || !isSocketOpen(ws)) continue;
        const meta = ws.deserializeAttachment?.() as SocketAttachment | undefined;
        if (meta?.seatId) {
          connected.add(meta.seatId);
        }
      }
    }
    for (const [ws, meta] of this.activeSockets.entries()) {
      if (ws === excludeWs || !isSocketOpen(ws)) continue;
      connected.add(meta.seatId);
    }
    return connected;
  }

  private getAllSockets(excludeWs?: WorkerWebSocketLike): WorkerWebSocketLike[] {
    const set = new Set<WorkerWebSocketLike>();
    for (const ws of this.activeSockets.keys()) {
      if (ws !== excludeWs) set.add(ws);
    }
    if (typeof this.ctx.getWebSockets === 'function') {
      for (const ws of this.ctx.getWebSockets()) {
        if (ws !== excludeWs) set.add(ws);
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

  private broadcast(msg: ServerWsMessage, excludeWs?: WorkerWebSocketLike): void {
    const serialized = JSON.stringify(msg);
    for (const ws of this.getAllSockets(excludeWs)) {
      try {
        ws.send(serialized);
      } catch {
        this.activeSockets.delete(ws);
      }
    }
  }

  private buildSnapshot(
    record: PersistedRoomRecord,
    options?: { readonly includeGameState?: boolean; readonly excludeWs?: WorkerWebSocketLike },
  ): RoomLobbySnapshot {
    const connectedSeats = this.getConnectedSeats(options?.excludeWs);
    const includeGameState = options?.includeGameState ?? true;
    const seats: RoomSeat[] = record.humanSeats.map((s) => ({
      seatId: s.seatId,
      playerId: s.playerId,
      displayName: s.displayName,
      isAi: false,
      aiProfileId: null,
      connected: connectedSeats.has(s.seatId),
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
        ready: true,
      });
    }

    return {
      roomCode: record.roomCode,
      phase: record.phase,
      hostSeatId: record.hostSeatId,
      maxSeats: record.maxSeats,
      seats,
      config: {
        ...record.config,
        aiFillProfiles: aiProfiles,
      },
      stateVersion: record.stateVersion,
      serverTimeMs: this.nowFn(),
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
    const hostSeat: HumanSeatRecord = {
      seatId: 'seat_1',
      playerId: 'seat_1',
      displayName: normalizeRoomDisplayName(parsed.data.displayName),
      sessionToken: generateSessionToken(),
      connected: false,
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
        aiFillProfiles: trimmedAi,
      },
      stateVersion: 0,
      gameState: null,
      createdAtMs: this.nowFn(),
    };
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
    };

    this.record.humanSeats.push(newSeat);
    const maxAiAllowed = Math.max(0, this.record.maxSeats - this.record.humanSeats.length);
    if (this.record.config.aiFillProfiles.length > maxAiAllowed) {
      this.record.config = {
        ...this.record.config,
        aiFillProfiles: this.record.config.aiFillProfiles.slice(0, maxAiAllowed),
      };
    }

    await this.saveRecord();

    const snapshot = this.buildSnapshot(this.record, { includeGameState: false });
    this.broadcast({
      type: 'ROOM_SNAPSHOT',
      snapshot,
      serverTimeMs: this.nowFn(),
    });

    return jsonResponse(this.buildJoinResult(this.record, newSeat), 200);
  }

  private async handleWebSocketUpgrade(_request: Request, url: URL): Promise<Response> {
    if (!this.record || this.record.phase === 'CLOSED') {
      return jsonResponse({ code: 'ROOM_NOT_FOUND', message: '房间不存在' }, 404);
    }
    const token = url.searchParams.get('token') ?? '';
    const seat = this.record.humanSeats.find((s) => s.sessionToken === token);
    if (!seat) {
      return jsonResponse({ code: 'UNAUTHORIZED', message: '房间凭证无效' }, 401);
    }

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

    this.activeSockets.set(server, attachment);
    seat.connected = true;
    await this.saveRecord();

    const snapshot = this.buildSnapshot(this.record, { includeGameState: false });
    this.broadcast({
      type: 'ROOM_SNAPSHOT',
      snapshot,
      serverTimeMs: this.nowFn(),
    });
    if (this.record.phase === 'PLAYING' && this.record.gameState !== null) {
      this.sendToSocket(server, {
        type: 'GAME_SYNC',
        roomCode: this.record.roomCode,
        stateVersion: this.record.stateVersion,
        serverTimeMs: this.nowFn(),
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
    if (msg.sessionToken !== undefined && msg.sessionToken !== seat.sessionToken) {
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
        this.record.config = cfgCheck.data;
        await this.saveRecord();
        this.broadcast({
          type: 'ROOM_SNAPSHOT',
          snapshot: this.buildSnapshot(this.record, { includeGameState: false }),
          serverTimeMs: this.nowFn(),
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
          },
          GAME_CONFIG,
        );

        this.record.phase = 'PLAYING';
        this.record.stateVersion += 1;
        this.record.gameState = gameState;
        await this.saveRecord();

        const nowMs = this.nowFn();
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
        const outcome = executeCommand(this.record.gameState, command, GAME_CONFIG);
        if (!outcome.ok) {
          this.sendToSocket(ws, {
            type: 'COMMAND_REJECTED',
            clientSeq: msg.command.clientSeq,
            error: outcome.error,
            serverTimeMs: this.nowFn(),
          });
          return;
        }

        this.record.gameState = outcome.value.nextState;
        this.record.stateVersion += 1;
        await this.saveRecord();

        this.broadcast({
          type: 'GAME_EVENTS',
          roomCode: this.record.roomCode,
          stateVersion: this.record.stateVersion,
          serverTimeMs: this.nowFn(),
          actorId: command.actorId,
          clientSeq: command.clientSeq,
          events: outcome.value.events as unknown as Array<Record<string, unknown> & { type: string }>,
          nextState: outcome.value.nextState as RoomLobbySnapshot['gameState'] & object,
        });

        await this.runAiFillTurnsIfNeeded();
        return;
      }

      case 'ROOM_LEAVE': {
        await this.handleLeaveRoom(ws, seat);
        return;
      }
    }
  }

  async alarm(): Promise<void> {
    return this.runSerialized(async () => {
      await this.ensureLoaded();
      await this.runAiFillTurnsIfNeeded();
    });
  }

  private resolveAiActorId(state: GameState): PlayerId | null {
    if (state.phase === 'GAME_OVER') {
      return null;
    }
    if (state.pendingInteraction?.kind === 'VICTORY_PROMPT') {
      const winner = state.players[state.pendingInteraction.winnerId];
      return winner && !winner.isHuman ? winner.id : null;
    }
    const active = state.players[state.activePlayerId];
    return active && !active.isHuman && !active.bankrupt ? active.id : null;
  }

  private async runAiFillTurnsIfNeeded(): Promise<void> {
    if (!this.record || this.record.phase !== 'PLAYING' || !this.record.gameState) {
      return;
    }

    let lastAiActorId: PlayerId | null = null;
    let stepsForCurrentAi = 0;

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

      if (stepsForCurrentAi > MAX_AI_STEPS_PER_AI_TURN) {
        this.broadcast({
          type: 'ROOM_ERROR',
          code: 'AI_TURN_STALLED',
          message: '补位 AI 单回合步数异常，房间已暂停推进',
          serverTimeMs: this.nowFn(),
        });
        return;
      }

      const aiCommand = decideAiCommand(state, aiActorId, GAME_CONFIG);
      if (!aiCommand) {
        this.broadcast({
          type: 'ROOM_ERROR',
          code: 'AI_TURN_STALLED',
          message: '补位 AI 无法决策下一步动作，房间已暂停推进',
          serverTimeMs: this.nowFn(),
        });
        return;
      }

      const outcome = executeCommand(state, aiCommand, GAME_CONFIG);
      if (!outcome.ok) {
        this.broadcast({
          type: 'ROOM_ERROR',
          code: 'AI_TURN_STALLED',
          message: `补位 AI 指令异常（${outcome.error.code}），房间已暂停推进`,
          serverTimeMs: this.nowFn(),
        });
        return;
      }

      this.record.gameState = outcome.value.nextState;
      this.record.stateVersion += 1;
      await this.saveRecord();

      this.broadcast({
        type: 'GAME_EVENTS',
        roomCode: this.record.roomCode,
        stateVersion: this.record.stateVersion,
        serverTimeMs: this.nowFn(),
        actorId: aiActorId,
        clientSeq: aiCommand.clientSeq,
        events: outcome.value.events as unknown as Array<Record<string, unknown> & { type: string }>,
        nextState: outcome.value.nextState as RoomLobbySnapshot['gameState'] & object,
      });
    }

    // 若多 AI 连续回合或 AI 胜利弹窗在单次执行窗口内仍未轮回真人，使用 Durable Object Alarm 续跑或显式报错
    const remainingState = this.record.gameState;
    if (remainingState && this.resolveAiActorId(remainingState) !== null) {
      if (typeof this.ctx.storage.setAlarm === 'function') {
        await this.ctx.storage.setAlarm(this.nowFn() + 50);
      } else {
        this.broadcast({
          type: 'ROOM_ERROR',
          code: 'AI_TURN_BUDGET_EXCEEDED',
          message: 'AI 连续回合过长，请重新同步房间状态',
          serverTimeMs: this.nowFn(),
        });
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

  private closeSocketsForSeat(seatId: string, originWs: WorkerWebSocketLike): void {
    const sockets = this.getAllSockets();
    for (const sock of sockets) {
      const meta =
        this.activeSockets.get(sock) ??
        (sock.deserializeAttachment?.() as SocketAttachment | undefined);
      if (sock === originWs || meta?.seatId === seatId) {
        this.activeSockets.delete(sock);
        try {
          sock.close(1000, 'leave');
        } catch {
          // Ignore already-closed socket errors
        }
      }
    }
  }

  private async handleLeaveRoom(
    ws: WorkerWebSocketLike,
    seat: HumanSeatRecord,
  ): Promise<void> {
    if (!this.record) {
      return;
    }

    this.closeSocketsForSeat(seat.seatId, ws);

    if (this.record.phase === 'WAITING') {
      this.record.humanSeats = this.record.humanSeats.filter((s) => s.seatId !== seat.seatId);
      if (this.record.humanSeats.length === 0) {
        this.record.phase = 'CLOSED';
        await this.saveRecord();
        return;
      }
      if (this.record.hostSeatId === seat.seatId) {
        this.record.hostSeatId = this.record.humanSeats[0]!.seatId;
      }
      await this.saveRecord();
      this.broadcast({
        type: 'ROOM_SNAPSHOT',
        snapshot: this.buildSnapshot(this.record, { includeGameState: false }),
        serverTimeMs: this.nowFn(),
      });
      return;
    }

    seat.connected = false;
    if (this.record.phase === 'PLAYING' && this.record.gameState !== null) {
      const forfeitOutcome = forfeitPlayerInState(
        this.record.gameState,
        seat.playerId,
        GAME_CONFIG,
      );
      if (forfeitOutcome !== null) {
        this.record.gameState = forfeitOutcome.nextState;
        this.record.stateVersion += 1;
        await this.saveRecord();

        const nowMs = this.nowFn();
        this.broadcast({
          type: 'GAME_EVENTS',
          roomCode: this.record.roomCode,
          stateVersion: this.record.stateVersion,
          serverTimeMs: nowMs,
          actorId: seat.playerId,
          clientSeq: Math.max(1, forfeitOutcome.nextState.lastSeqByPlayer[seat.playerId] ?? 0),
          events: forfeitOutcome.events as unknown as Array<Record<string, unknown> & { type: string }>,
          nextState: forfeitOutcome.nextState as RoomLobbySnapshot['gameState'] & object,
        });
        this.broadcast({
          type: 'ROOM_SNAPSHOT',
          snapshot: this.buildSnapshot(this.record, { includeGameState: false }),
          serverTimeMs: nowMs,
        });
        await this.runAiFillTurnsIfNeeded();
        return;
      }
    }

    await this.saveRecord();
    this.broadcast({
      type: 'ROOM_SNAPSHOT',
      snapshot: this.buildSnapshot(this.record, { includeGameState: false }),
      serverTimeMs: this.nowFn(),
    });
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
      await this.saveRecord();
      this.broadcast(
        {
          type: 'ROOM_SNAPSHOT',
          snapshot: this.buildSnapshot(this.record, { includeGameState: false, excludeWs: ws }),
          serverTimeMs: this.nowFn(),
        },
        ws,
      );
    }
  }
}
