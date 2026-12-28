import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import { resolveMapDefinition } from '../../src/engine/mapGenerator.ts';
import { createInitialGameState } from '../../src/engine/state.ts';
import {
  DEFAULT_ROOM_CONFIG,
  isValidRoomCode,
  type RoomJoinResult,
  type ServerWsMessage,
} from '../../src/runtime/roomProtocol.ts';
import {
  RoomDurableObject,
  type DurableObjectStateLike,
  type WebSocketPairLike,
  type WorkerWebSocketLike,
} from '../../workers/RoomDurableObject.ts';
import worker, { type WorkerEnv } from '../../workers/worker.ts';

class InMemoryStorage {
  private readonly store = new Map<string, unknown>();
  readonly alarmCalls: number[] = [];
  putCount = 0;
  deleteCount = 0;
  deleteAlarmCount = 0;

  async get<T = unknown>(key: string): Promise<T | undefined> {
    return this.store.get(key) as T | undefined;
  }

  async put<T = unknown>(key: string, value: T): Promise<void> {
    this.putCount += 1;
    this.store.set(key, JSON.parse(JSON.stringify(value)));
  }

  async delete(key: string): Promise<boolean> {
    this.deleteCount += 1;
    return this.store.delete(key);
  }

  async setAlarm(scheduledTime: number | Date): Promise<void> {
    this.alarmCalls.push(
      typeof scheduledTime === 'number' ? scheduledTime : scheduledTime.getTime(),
    );
  }

  async deleteAlarm(): Promise<void> {
    this.deleteAlarmCount += 1;
  }
}

class MemoryWorkerSocket implements WorkerWebSocketLike {
  readonly outboundToClient: ServerWsMessage[] = [];
  private attachment: unknown;
  private readonly listeners = new Map<string, Set<(ev: unknown) => void>>();
  peer: MemoryWorkerSocket | null = null;

  send(data: string): void {
    if (this.peer) {
      this.peer.outboundToClient.push(JSON.parse(data) as ServerWsMessage);
    }
  }

  close(): void {
    for (const fn of this.listeners.get('close') ?? []) {
      fn({});
    }
  }

  accept(): void {}

  serializeAttachment(value: unknown): void {
    this.attachment = value;
  }

  deserializeAttachment(): unknown {
    return this.attachment;
  }

  addEventListener(
    type: 'message' | 'close' | 'error',
    listener: (ev: unknown) => void,
  ): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }
}

function createMemoryWebSocketPair(): WebSocketPairLike {
  const client = new MemoryWorkerSocket();
  const server = new MemoryWorkerSocket();
  client.peer = server;
  server.peer = client;
  return { client, server };
}

function createTestEnv(options?: {
  readonly includeGetWebSockets?: boolean;
  readonly generateSeed?: () => string;
  readonly maxAiStepsPerInvocation?: number;
}): {
  env: WorkerEnv;
  getRoomObject: (code: string) => RoomDurableObject;
  getStorage: (code: string) => InMemoryStorage;
} {
  const objects = new Map<string, RoomDurableObject>();
  const storages = new Map<string, InMemoryStorage>();
  let timeMs = 1700000000000;

  const getOrCreate = (code: string): RoomDurableObject => {
    let obj = objects.get(code);
    if (!obj) {
      const storage = new InMemoryStorage();
      storages.set(code, storage);
      const hibernatedSockets = new Set<WorkerWebSocketLike>();
      const state: DurableObjectStateLike = {
        storage,
        ...(options?.includeGetWebSockets
          ? {
              acceptWebSocket: (ws: WorkerWebSocketLike) => {
                hibernatedSockets.add(ws);
              },
              getWebSockets: () => [...hibernatedSockets],
            }
          : {}),
      };
      obj = new RoomDurableObject(state, undefined, {
        createWebSocketPair: createMemoryWebSocketPair,
        createUpgradeResponse: (client) =>
          ({ status: 101, webSocket: client }) as unknown as Response,
        now: () => {
          timeMs += 10;
          return timeMs;
        },
        ...(options?.generateSeed ? { generateSeed: options.generateSeed } : {}),
        ...(options?.maxAiStepsPerInvocation !== undefined
          ? { maxAiStepsPerInvocation: options.maxAiStepsPerInvocation }
          : {}),
      });
      objects.set(code, obj);
    }
    return obj;
  };

  const env: WorkerEnv = {
    ROOMS: {
      idFromName: (name: string) => name,
      get: (id: unknown) => {
        const obj = getOrCreate(String(id));
        return {
          fetch: (req: Request) => obj.fetch(req),
        };
      },
    },
  };

  return {
    env,
    getRoomObject: (code: string) => getOrCreate(code),
    getStorage: (code: string) => {
      getOrCreate(code);
      return storages.get(code)!;
    },
  };
}

function patchResponseWithSocket(res: Response): MemoryWorkerSocket | null {
  return ((res as unknown as { webSocket?: MemoryWorkerSocket }).webSocket ?? null);
}

describe('worker + RoomDurableObject authoritative friend room flow', () => {
  it('creates rooms, joins up to 6 human seats, rejects 7th human and unknown rooms', async () => {
    const { env } = createTestEnv();

    const missingRes = await worker.fetch(
      new Request('https://solopoly.test/api/rooms/HK9W2M'),
      env,
    );
    expect(missingRes.status).toBe(404);

    const createRes = await worker.fetch(
      new Request('https://solopoly.test/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: '房主阿明' }),
      }),
      env,
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as RoomJoinResult;
    expect(isValidRoomCode(created.roomCode)).toBe(true);
    expect(created.playerId).toBe('seat_1');
    expect(created.invitePath).toBe(`/?room=${created.roomCode}`);
    expect(created.snapshot.hostSeatId).toBe('seat_1');

    // Join 5 more human players (total 6)
    for (let idx = 2; idx <= 6; idx += 1) {
      const joinRes = await worker.fetch(
        new Request(`https://solopoly.test/api/rooms/${created.roomCode}/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ displayName: `好友${idx}` }),
        }),
        env,
      );
      expect(joinRes.status).toBe(200);
      const joined = (await joinRes.json()) as RoomJoinResult;
      expect(joined.playerId).toBe(`seat_${idx}`);
    }

    // 7th human must be rejected
    const seventhRes = await worker.fetch(
      new Request(`https://solopoly.test/api/rooms/${created.roomCode}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: '路人7' }),
      }),
      env,
    );
    expect(seventhRes.status).toBe(409);
    const seventhErr = (await seventhRes.json()) as { code: string };
    expect(seventhErr.code).toBe('ROOM_FULL');
  });

  it('enforces host permissions, blocks late joiners after start, rejects spoofing & replay, and ignores client-supplied seed', async () => {
    const { env, getRoomObject } = createTestEnv();

    const createRes = await worker.fetch(
      new Request('https://solopoly.test/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: '房主',
          config: { ...DEFAULT_ROOM_CONFIG, aiFillProfiles: ['crimson'], bountiesEnabled: true },
        }),
      }),
      env,
    );
    const hostJoin = (await createRes.json()) as RoomJoinResult;
    const roomObj = getRoomObject(hostJoin.roomCode);

    const guestRes = await worker.fetch(
      new Request(`https://solopoly.test/api/rooms/${hostJoin.roomCode}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: '好友乙' }),
      }),
      env,
    );
    const guestJoin = (await guestRes.json()) as RoomJoinResult;

    // Invalid WS token rejected with 401
    const badWsRes = await roomObj.fetch(
      new Request(`https://room.internal/internal/ws?token=invalid_tok`),
    );
    expect(badWsRes.status).toBe(401);

    // Connect host and guest sockets via internal upgrade
    const hostWsRes = await roomObj.fetch(
      new Request(`https://room.internal/internal/ws?token=${hostJoin.sessionToken}`),
    );
    const guestWsRes = await roomObj.fetch(
      new Request(`https://room.internal/internal/ws?token=${guestJoin.sessionToken}`),
    );
    const hostClientSock = patchResponseWithSocket(hostWsRes);
    const guestClientSock = patchResponseWithSocket(guestWsRes);
    expect(hostClientSock).not.toBeNull();
    expect(guestClientSock).not.toBeNull();

    // Non-host cannot update config or start game
    const serverSockets = (roomObj as unknown as { activeSockets: Map<WorkerWebSocketLike, { seatId: string }> }).activeSockets;
    const hostServerSock = [...serverSockets.entries()].find(([, m]) => m.seatId === 'seat_1')![0];
    const guestServerSock = [...serverSockets.entries()].find(([, m]) => m.seatId === 'seat_2')![0];

    await roomObj.webSocketMessage(
      guestServerSock,
      JSON.stringify({
        type: 'ROOM_UPDATE_CONFIG',
        sessionToken: guestJoin.sessionToken,
        config: { ...DEFAULT_ROOM_CONFIG, aiFillProfiles: ['crimson'], bountiesEnabled: false },
      }),
    );
    const notHostMsg = guestClientSock!.outboundToClient.at(-1);
    expect(notHostMsg?.type).toBe('ROOM_ERROR');
    if (notHostMsg?.type === 'ROOM_ERROR') {
      expect(notHostMsg.code).toBe('NOT_HOST');
    }

    // Host starts game with 2 humans + 1 AI fill ('crimson'); any forged client seed is ignored in favor of CSPRNG seed
    await roomObj.webSocketMessage(
      hostServerSock,
      JSON.stringify({
        type: 'ROOM_START_GAME',
        sessionToken: hostJoin.sessionToken,
        seed: 'rigged-client-seed',
      }),
    );

    const syncMsg = hostClientSock!.outboundToClient.find((m) => m.type === 'GAME_SYNC');
    expect(syncMsg?.type).toBe('GAME_SYNC');
    if (syncMsg?.type === 'GAME_SYNC') {
      const riggedBaseline = createInitialGameState(
        {
          seed: 'rigged-client-seed',
          humanName: '房主',
          seats: [
            { id: 'seat_1', name: '房主', isHuman: true },
            { id: 'seat_2', name: '好友乙', isHuman: true },
            { id: 'crimson', name: '赤焰霸主', isHuman: false },
          ],
          ruleProfile: 'multiplayer-symmetric',
          pressureMode: DEFAULT_ROOM_CONFIG.pressureMode,
          victoryMode: DEFAULT_ROOM_CONFIG.victoryMode,
          cashGoal: DEFAULT_ROOM_CONFIG.cashGoal,
          bountiesEnabled: true,
        },
        { map: ARCHIPELAGO_V2_MAP, balance: DEFAULT_BALANCE_CONFIG },
      );
      expect(syncMsg.state.rngState).not.toBe(riggedBaseline.rngState);
      expect(syncMsg.state.playerOrder).toEqual(['seat_1', 'seat_2', 'crimson']);
      expect(syncMsg.state.options.ruleProfile).toBe('multiplayer-symmetric');
      expect(syncMsg.state.options.bountiesEnabled).toBe(true);
      expect(syncMsg.state.players.crimson?.cash).toBe(syncMsg.state.players.seat_1?.cash);
    }

    // Late join after start must be rejected
    const lateJoinRes = await worker.fetch(
      new Request(`https://solopoly.test/api/rooms/${hostJoin.roomCode}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: '迟到者' }),
      }),
      env,
    );
    expect(lateJoinRes.status).toBe(409);

    // Guest tries to spoof actorId = 'seat_1' -> COMMAND_REJECTED INVALID_ACTOR
    await roomObj.webSocketMessage(
      guestServerSock,
      JSON.stringify({
        type: 'GAME_COMMAND',
        sessionToken: guestJoin.sessionToken,
        command: { type: 'ROLL_DICE', actorId: 'seat_1', clientSeq: 1 },
      }),
    );
    const spoofRejected = guestClientSock!.outboundToClient.at(-1);
    expect(spoofRejected?.type).toBe('COMMAND_REJECTED');
    if (spoofRejected?.type === 'COMMAND_REJECTED') {
      expect(spoofRejected.error.code).toBe('INVALID_ACTOR');
    }

    // Host rolls dice with valid actorId & clientSeq=1
    await roomObj.webSocketMessage(
      hostServerSock,
      JSON.stringify({
        type: 'GAME_COMMAND',
        sessionToken: hostJoin.sessionToken,
        command: { type: 'ROLL_DICE', actorId: 'seat_1', clientSeq: 1 },
      }),
    );

    // Duplicate clientSeq=1 must be rejected idempotently
    await roomObj.webSocketMessage(
      hostServerSock,
      JSON.stringify({
        type: 'GAME_COMMAND',
        sessionToken: hostJoin.sessionToken,
        command: { type: 'ROLL_DICE', actorId: 'seat_1', clientSeq: 1 },
      }),
    );
    const dupRejected = hostClientSock!.outboundToClient.at(-1);
    expect(dupRejected?.type).toBe('COMMAND_REJECTED');
    if (dupRejected?.type === 'COMMAND_REJECTED') {
      expect(dupRejected.error.code).toBe('INVALID_COMMAND');
    }
  });

  it('automatically executes AI fill turns on the server after human finishes turn', async () => {
    const { env, getRoomObject } = createTestEnv({
      generateSeed: () => 'ai-auto-turn-seed',
    });

    const createRes = await worker.fetch(
      new Request('https://solopoly.test/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: '独行房主',
          config: { ...DEFAULT_ROOM_CONFIG, aiFillProfiles: ['crimson'], bountiesEnabled: true },
        }),
      }),
      env,
    );
    const hostJoin = (await createRes.json()) as RoomJoinResult;
    const roomObj = getRoomObject(hostJoin.roomCode);

    const hostWsRes = await roomObj.fetch(
      new Request(`https://room.internal/internal/ws?token=${hostJoin.sessionToken}`),
    );
    const hostClientSock = patchResponseWithSocket(hostWsRes)!;
    const serverSockets = (roomObj as unknown as { activeSockets: Map<WorkerWebSocketLike, { seatId: string }> }).activeSockets;
    const hostServerSock = [...serverSockets.entries()].find(([, m]) => m.seatId === 'seat_1')![0];

    await roomObj.webSocketMessage(
      hostServerSock,
      JSON.stringify({
        type: 'ROOM_START_GAME',
        sessionToken: hostJoin.sessionToken,
      }),
    );

    // Step host until it's crimson's turn (resolving any pending choice along the way)
    let seq = 1;
    for (let guard = 0; guard < 12; guard += 1) {
      const latestStateMsg = [...hostClientSock.outboundToClient]
        .reverse()
        .find((m) => m.type === 'GAME_EVENTS' || m.type === 'GAME_SYNC');
      const curState =
        latestStateMsg?.type === 'GAME_EVENTS'
          ? latestStateMsg.nextState
          : latestStateMsg?.type === 'GAME_SYNC'
            ? latestStateMsg.state
            : null;
      if (!curState || curState.activePlayerId !== 'seat_1' || curState.turn > 1) break;

      let cmd: Record<string, unknown>;
      if (curState.pendingInteraction?.kind === 'JUNCTION_CHOICE') {
        cmd = {
          type: 'CHOOSE_JUNCTION',
          actorId: 'seat_1',
          clientSeq: seq,
          nextNodeId: curState.pendingInteraction.options[0]!,
        };
      } else if (curState.pendingInteraction?.kind === 'TILE_ACTION') {
        cmd = { type: 'SKIP_TILE_ACTION', actorId: 'seat_1', clientSeq: seq };
      } else if (curState.pendingInteraction?.kind === 'FIRST_DISCOVERY_CHOICE') {
        cmd = { type: 'RESOLVE_FIRST_DISCOVERY', actorId: 'seat_1', clientSeq: seq, choice: 'GOLD' };
      } else if (curState.pendingInteraction?.kind === 'PORTAL_CHOICE') {
        cmd = { type: 'RESOLVE_PORTAL_CHOICE', actorId: 'seat_1', clientSeq: seq, warp: false };
      } else if (curState.pendingInteraction?.kind === 'MYSTERY_CHOICE') {
        cmd = { type: 'RESOLVE_MYSTERY_CHOICE', actorId: 'seat_1', clientSeq: seq, choice: 'SAFE' };
      } else if (curState.pendingInteraction?.kind === 'SHIELD_CHOICE') {
        cmd = { type: 'RESOLVE_SHIELD_CHOICE', actorId: 'seat_1', clientSeq: seq, useShield: false };
      } else if (curState.pendingInteraction?.kind === 'BLACK_MARKET_STALL') {
        cmd = {
          type: 'RESOLVE_BLACK_MARKET_STALL',
          actorId: 'seat_1',
          clientSeq: seq,
          action: { kind: 'SKIP' },
        };
      } else if (curState.phase === 'PRE_ROLL_ACTION') {
        cmd = { type: 'ROLL_DICE', actorId: 'seat_1', clientSeq: seq };
      } else {
        cmd = { type: 'END_TURN', actorId: 'seat_1', clientSeq: seq };
      }
      seq += 1;

      await roomObj.webSocketMessage(
        hostServerSock,
        JSON.stringify({
          type: 'GAME_COMMAND',
          sessionToken: hostJoin.sessionToken,
          command: cmd,
        }),
      );
    }

    const aiEvents = hostClientSock.outboundToClient.filter(
      (m) => m.type === 'GAME_EVENTS' && m.actorId === 'crimson',
    );
    expect(aiEvents.length).toBeGreaterThan(0);

    const lastMsg = [...hostClientSock.outboundToClient]
      .reverse()
      .find((m) => m.type === 'GAME_EVENTS');
    expect(lastMsg?.type).toBe('GAME_EVENTS');
    if (lastMsg?.type === 'GAME_EVENTS') {
      expect(lastMsg.nextState.activePlayerId).toBe('seat_1');
      expect(lastMsg.nextState.turn).toBe(2);
    }
  });

  it('returns 400 INVALID_ROOM_CODE on malformed percent-encoding and strips gameState from unauthenticated GET', async () => {
    const { env, getRoomObject } = createTestEnv();

    for (const url of [
      'https://solopoly.test/api/rooms/%FF',
      'https://solopoly.test/api/rooms/%E0%A4%A/join',
      'https://solopoly.test/ws/rooms/%ZZ',
    ]) {
      const method = url.endsWith('/join') ? 'POST' : 'GET';
      const res = await worker.fetch(new Request(url, { method }), env);
      expect(res.status).toBe(400);
      const errBody = (await res.json()) as { code: string };
      expect(errBody.code).toBe('INVALID_ROOM_CODE');
    }

    const createRes = await worker.fetch(
      new Request('https://solopoly.test/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: '房主',
          config: { ...DEFAULT_ROOM_CONFIG, aiFillProfiles: ['crimson'] },
        }),
      }),
      env,
    );
    const hostJoin = (await createRes.json()) as RoomJoinResult;
    const roomObj = getRoomObject(hostJoin.roomCode);
    await roomObj.fetch(
      new Request(`https://room.internal/internal/ws?token=${hostJoin.sessionToken}`),
    );
    const serverSockets = (roomObj as unknown as { activeSockets: Map<WorkerWebSocketLike, { seatId: string }> }).activeSockets;
    const hostServerSock = [...serverSockets.entries()].find(([, m]) => m.seatId === 'seat_1')![0];

    await roomObj.webSocketMessage(
      hostServerSock,
      JSON.stringify({
        type: 'ROOM_START_GAME',
        sessionToken: hostJoin.sessionToken,
      }),
    );

    const publicRes = await worker.fetch(
      new Request(`https://solopoly.test/api/rooms/${hostJoin.roomCode}`),
      env,
    );
    expect(publicRes.status).toBe(200);
    const publicJson = (await publicRes.json()) as { snapshot: { phase: string; gameState: unknown } };
    expect(publicJson.snapshot.phase).toBe('PLAYING');
    expect(publicJson.snapshot.gameState).toBeNull();
  });

  it('serializes concurrent joins at 5/6 seats and handles hibernation disconnect + 5-AI round without softlock', async () => {
    const { env, getRoomObject } = createTestEnv({ includeGetWebSockets: true });
    const createRes = await worker.fetch(
      new Request('https://solopoly.test/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: '房主' }),
      }),
      env,
    );
    const hostJoin = (await createRes.json()) as RoomJoinResult;

    for (let idx = 2; idx <= 5; idx += 1) {
      const res = await worker.fetch(
        new Request(`https://solopoly.test/api/rooms/${hostJoin.roomCode}/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ displayName: `好友${idx}` }),
        }),
        env,
      );
      expect(res.status).toBe(200);
    }

    // Concurrent 6th & 7th join racing at 5/6 seats
    const [raceA, raceB] = await Promise.all([
      worker.fetch(
        new Request(`https://solopoly.test/api/rooms/${hostJoin.roomCode}/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ displayName: '并发A' }),
        }),
        env,
      ),
      worker.fetch(
        new Request(`https://solopoly.test/api/rooms/${hostJoin.roomCode}/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ displayName: '并发B' }),
        }),
        env,
      ),
    ]);
    const statuses = [raceA.status, raceB.status].sort();
    expect(statuses).toEqual([200, 409]);

    // Hibernation getWebSockets disconnect marks seat offline even if runtime still lists closing socket
    const roomObj = getRoomObject(hostJoin.roomCode);
    const hostWsRes = await roomObj.fetch(
      new Request(`https://room.internal/internal/ws?token=${hostJoin.sessionToken}`),
    );
    const guestJoin = await (raceA.status === 200 ? raceA.json() : raceB.json()) as RoomJoinResult;
    await roomObj.fetch(
      new Request(`https://room.internal/internal/ws?token=${guestJoin.sessionToken}`),
    );
    const hostClientSock = patchResponseWithSocket(hostWsRes)!;
    const serverSockets = (roomObj as unknown as { activeSockets: Map<WorkerWebSocketLike, { seatId: string }> }).activeSockets;
    const guestServerSock = [...serverSockets.entries()].find(([, m]) => m.seatId === guestJoin.seatId)![0];
    await roomObj.webSocketClose(guestServerSock);
    const afterCloseSnap = [...hostClientSock.outboundToClient]
      .reverse()
      .find((m) => m.type === 'ROOM_SNAPSHOT');
    expect(afterCloseSnap?.type).toBe('ROOM_SNAPSHOT');
    if (afterCloseSnap?.type === 'ROOM_SNAPSHOT') {
      const closedSeat = afterCloseSnap.snapshot.seats.find((s) => s.seatId === guestJoin.seatId);
      expect(closedSeat?.connected).toBe(false);
    }

    // 1 human + 5 AI fill room completes full round cleanly without hitting 64-step cap
    const fiveAiRes = await worker.fetch(
      new Request('https://solopoly.test/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: '单挑五雄',
          config: {
            ...DEFAULT_ROOM_CONFIG,
            aiFillProfiles: ['crimson', 'astral', 'emerald', 'abyss', 'azure'],
          },
        }),
      }),
      env,
    );
    const fiveAiJoin = (await fiveAiRes.json()) as RoomJoinResult;
    const fiveRoom = getRoomObject(fiveAiJoin.roomCode);
    const fiveWsRes = await fiveRoom.fetch(
      new Request(`https://room.internal/internal/ws?token=${fiveAiJoin.sessionToken}`),
    );
    const fiveClient = patchResponseWithSocket(fiveWsRes)!;
    const fiveServerSockets = (fiveRoom as unknown as { activeSockets: Map<WorkerWebSocketLike, { seatId: string }> }).activeSockets;
    const fiveHostSock = [...fiveServerSockets.entries()].find(([, m]) => m.seatId === 'seat_1')![0];

    await fiveRoom.webSocketMessage(
      fiveHostSock,
      JSON.stringify({
        type: 'ROOM_START_GAME',
        sessionToken: fiveAiJoin.sessionToken,
      }),
    );

    let seq = 1;
    for (let guard = 0; guard < 15; guard += 1) {
      const latestMsg = [...fiveClient.outboundToClient]
        .reverse()
        .find((m) => m.type === 'GAME_EVENTS' || m.type === 'GAME_SYNC');
      const curState =
        latestMsg?.type === 'GAME_EVENTS'
          ? latestMsg.nextState
          : latestMsg?.type === 'GAME_SYNC'
            ? latestMsg.state
            : null;
      if (!curState || curState.activePlayerId !== 'seat_1' || curState.turn > 1) break;

      let cmd: Record<string, unknown>;
      if (curState.pendingInteraction?.kind === 'JUNCTION_CHOICE') {
        cmd = {
          type: 'CHOOSE_JUNCTION',
          actorId: 'seat_1',
          clientSeq: seq,
          nextNodeId: curState.pendingInteraction.options[0]!,
        };
      } else if (curState.pendingInteraction?.kind === 'TILE_ACTION') {
        cmd = { type: 'SKIP_TILE_ACTION', actorId: 'seat_1', clientSeq: seq };
      } else if (curState.pendingInteraction?.kind === 'FIRST_DISCOVERY_CHOICE') {
        cmd = { type: 'RESOLVE_FIRST_DISCOVERY', actorId: 'seat_1', clientSeq: seq, choice: 'GOLD' };
      } else if (curState.pendingInteraction?.kind === 'PORTAL_CHOICE') {
        cmd = { type: 'RESOLVE_PORTAL_CHOICE', actorId: 'seat_1', clientSeq: seq, warp: false };
      } else if (curState.pendingInteraction?.kind === 'MYSTERY_CHOICE') {
        cmd = { type: 'RESOLVE_MYSTERY_CHOICE', actorId: 'seat_1', clientSeq: seq, choice: 'SAFE' };
      } else if (curState.pendingInteraction?.kind === 'SHIELD_CHOICE') {
        cmd = { type: 'RESOLVE_SHIELD_CHOICE', actorId: 'seat_1', clientSeq: seq, useShield: false };
      } else if (curState.pendingInteraction?.kind === 'BLACK_MARKET_STALL') {
        cmd = {
          type: 'RESOLVE_BLACK_MARKET_STALL',
          actorId: 'seat_1',
          clientSeq: seq,
          action: { kind: 'SKIP' },
        };
      } else if (curState.phase === 'PRE_ROLL_ACTION') {
        cmd = { type: 'ROLL_DICE', actorId: 'seat_1', clientSeq: seq };
      } else {
        cmd = { type: 'END_TURN', actorId: 'seat_1', clientSeq: seq };
      }
      seq += 1;

      await fiveRoom.webSocketMessage(
        fiveHostSock,
        JSON.stringify({
          type: 'GAME_COMMAND',
          sessionToken: fiveAiJoin.sessionToken,
          command: cmd,
        }),
      );
    }

    const finalMsg = [...fiveClient.outboundToClient]
      .reverse()
      .find((m) => m.type === 'GAME_EVENTS');
    expect(finalMsg?.type).toBe('GAME_EVENTS');
    if (finalMsg?.type === 'GAME_EVENTS') {
      expect(finalMsg.nextState.activePlayerId).toBe('seat_1');
      expect(finalMsg.nextState.turn).toBe(2);
    }
  });

  it('handles explicit ROOM_LEAVE in WAITING: frees slot with monotonic seatId, promotes host, and closes empty room', async () => {
    const { env, getRoomObject } = createTestEnv();

    const createRes = await worker.fetch(
      new Request('https://solopoly.test/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: '原房主',
          config: { ...DEFAULT_ROOM_CONFIG, aiFillProfiles: [] },
        }),
      }),
      env,
    );
    const hostJoin = (await createRes.json()) as RoomJoinResult;
    const roomObj = getRoomObject(hostJoin.roomCode);

    // Join 5 guests to fill all 6 seats
    const guestJoins: RoomJoinResult[] = [];
    for (let idx = 2; idx <= 6; idx += 1) {
      const joinRes = await worker.fetch(
        new Request(`https://solopoly.test/api/rooms/${hostJoin.roomCode}/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ displayName: `玩家${idx}` }),
        }),
        env,
      );
      expect(joinRes.status).toBe(200);
      guestJoins.push((await joinRes.json()) as RoomJoinResult);
    }

    const hostWsRes = await roomObj.fetch(
      new Request(`https://room.internal/internal/ws?token=${hostJoin.sessionToken}`),
    );
    const guest2WsRes = await roomObj.fetch(
      new Request(`https://room.internal/internal/ws?token=${guestJoins[0]!.sessionToken}`),
    );
    const hostClientSock = patchResponseWithSocket(hostWsRes)!;
    const guest2ClientSock = patchResponseWithSocket(guest2WsRes)!;

    const serverSockets = (roomObj as unknown as { activeSockets: Map<WorkerWebSocketLike, { seatId: string }> }).activeSockets;
    const hostServerSock = [...serverSockets.entries()].find(([, m]) => m.seatId === 'seat_1')![0];
    const guest2ServerSock = [...serverSockets.entries()].find(([, m]) => m.seatId === 'seat_2')![0];

    // Guest 2 explicitly leaves via ROOM_LEAVE -> seat_2 removed, slot freed
    await roomObj.webSocketMessage(
      guest2ServerSock,
      JSON.stringify({
        type: 'ROOM_LEAVE',
        sessionToken: guestJoins[0]!.sessionToken,
      }),
    );

    const afterGuestLeaveSnap = [...hostClientSock.outboundToClient]
      .reverse()
      .find((m) => m.type === 'ROOM_SNAPSHOT');
    expect(afterGuestLeaveSnap?.type).toBe('ROOM_SNAPSHOT');
    if (afterGuestLeaveSnap?.type === 'ROOM_SNAPSHOT') {
      expect(afterGuestLeaveSnap.snapshot.seats.map((s) => s.seatId)).toEqual([
        'seat_1',
        'seat_3',
        'seat_4',
        'seat_5',
        'seat_6',
      ]);
    }

    // Rejoining gets monotonic seat_7 without colliding with seat_2..seat_6
    const rejoinRes = await worker.fetch(
      new Request(`https://solopoly.test/api/rooms/${hostJoin.roomCode}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: '新加入7' }),
      }),
      env,
    );
    expect(rejoinRes.status).toBe(200);
    const rejoinData = (await rejoinRes.json()) as RoomJoinResult;
    expect(rejoinData.seatId).toBe('seat_7');

    // Old guest2 token must no longer authenticate on WS
    const staleGuestWs = await roomObj.fetch(
      new Request(`https://room.internal/internal/ws?token=${guestJoins[0]!.sessionToken}`),
    );
    expect(staleGuestWs.status).toBe(401);

    // Host leaves in WAITING -> hostSeatId promotes to seat_3
    await roomObj.webSocketMessage(
      hostServerSock,
      JSON.stringify({
        type: 'ROOM_LEAVE',
        sessionToken: hostJoin.sessionToken,
      }),
    );

    // Connect new host (seat_3) & verify they can start game cleanly without departed seats
    const guest3Join = guestJoins[1]!;
    const guest3WsRes = await roomObj.fetch(
      new Request(`https://room.internal/internal/ws?token=${guest3Join.sessionToken}`),
    );
    const guest3ClientSock = patchResponseWithSocket(guest3WsRes)!;
    const guest3ServerSock = [...serverSockets.entries()].find(([, m]) => m.seatId === 'seat_3')![0];

    const promoSnap = [...guest3ClientSock.outboundToClient]
      .reverse()
      .find((m) => m.type === 'ROOM_SNAPSHOT');
    expect(promoSnap?.type).toBe('ROOM_SNAPSHOT');
    if (promoSnap?.type === 'ROOM_SNAPSHOT') {
      expect(promoSnap.snapshot.hostSeatId).toBe('seat_3');
      expect(promoSnap.snapshot.seats.some((s) => s.seatId === 'seat_1' || s.seatId === 'seat_2')).toBe(
        false,
      );
    }

    await roomObj.webSocketMessage(
      guest3ServerSock,
      JSON.stringify({
        type: 'ROOM_START_GAME',
        sessionToken: guest3Join.sessionToken,
      }),
    );

    const startSnap = [...guest3ClientSock.outboundToClient]
      .reverse()
      .find((m) => m.type === 'ROOM_SNAPSHOT');
    expect(startSnap?.type).toBe('ROOM_SNAPSHOT');
    if (startSnap?.type === 'ROOM_SNAPSHOT') {
      expect(startSnap.snapshot.phase).toBe('PLAYING');
      expect(startSnap.snapshot.gameState).toBeNull();
    }

    const syncMsg = guest3ClientSock.outboundToClient.find((m) => m.type === 'GAME_SYNC');
    expect(syncMsg?.type).toBe('GAME_SYNC');
    if (syncMsg?.type === 'GAME_SYNC') {
      expect(syncMsg.state.playerOrder).toEqual(['seat_3', 'seat_4', 'seat_5', 'seat_6', 'seat_7']);
      expect(syncMsg.state.activePlayerId).toBe('seat_3');
    }

    // Separate room: when last remaining member leaves WAITING, room closes (GET returns 404)
    const soloCreate = await worker.fetch(
      new Request('https://solopoly.test/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: '孤船长' }),
      }),
      env,
    );
    const soloJoin = (await soloCreate.json()) as RoomJoinResult;
    const soloRoom = getRoomObject(soloJoin.roomCode);
    await soloRoom.fetch(
      new Request(`https://room.internal/internal/ws?token=${soloJoin.sessionToken}`),
    );
    const soloSockets = (soloRoom as unknown as { activeSockets: Map<WorkerWebSocketLike, { seatId: string }> }).activeSockets;
    const soloServerSock = [...soloSockets.entries()].find(([, m]) => m.seatId === 'seat_1')![0];
    await soloRoom.webSocketMessage(
      soloServerSock,
      JSON.stringify({
        type: 'ROOM_LEAVE',
        sessionToken: soloJoin.sessionToken,
      }),
    );
    const closedRes = await worker.fetch(
      new Request(`https://solopoly.test/api/rooms/${soloJoin.roomCode}`),
      env,
    );
    expect(closedRes.status).toBe(404);
    expect(guest2ClientSock.outboundToClient.length).toBeGreaterThanOrEqual(0);
  });

  it('forfeits leaving active player during PLAYING and advances turn to AI / remaining humans without deadlock', async () => {
    const { env, getRoomObject } = createTestEnv();

    const createRes = await worker.fetch(
      new Request('https://solopoly.test/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: '房主甲',
          config: { ...DEFAULT_ROOM_CONFIG, aiFillProfiles: ['crimson'] },
        }),
      }),
      env,
    );
    const hostJoin = (await createRes.json()) as RoomJoinResult;
    const guestRes = await worker.fetch(
      new Request(`https://solopoly.test/api/rooms/${hostJoin.roomCode}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: '好友乙' }),
      }),
      env,
    );
    const guestJoin = (await guestRes.json()) as RoomJoinResult;
    const roomObj = getRoomObject(hostJoin.roomCode);

    await roomObj.fetch(
      new Request(`https://room.internal/internal/ws?token=${hostJoin.sessionToken}`),
    );
    const guestWsRes = await roomObj.fetch(
      new Request(`https://room.internal/internal/ws?token=${guestJoin.sessionToken}`),
    );
    const guestClientSock = patchResponseWithSocket(guestWsRes)!;
    const serverSockets = (roomObj as unknown as { activeSockets: Map<WorkerWebSocketLike, { seatId: string }> }).activeSockets;
    const hostServerSock = [...serverSockets.entries()].find(([, m]) => m.seatId === 'seat_1')![0];

    await roomObj.webSocketMessage(
      hostServerSock,
      JSON.stringify({
        type: 'ROOM_START_GAME',
        sessionToken: hostJoin.sessionToken,
      }),
    );

    // Active player seat_1 leaves explicitly in PLAYING -> bankrupts seat_1 & passes turn to seat_2
    await roomObj.webSocketMessage(
      hostServerSock,
      JSON.stringify({
        type: 'ROOM_LEAVE',
        sessionToken: hostJoin.sessionToken,
      }),
    );

    const latestEvents = [...guestClientSock.outboundToClient]
      .reverse()
      .find((m) => m.type === 'GAME_EVENTS');
    expect(latestEvents?.type).toBe('GAME_EVENTS');
    if (latestEvents?.type === 'GAME_EVENTS') {
      expect(latestEvents.nextState.players.seat_1?.bankrupt).toBe(true);
      expect(latestEvents.nextState.activePlayerId).toBe('seat_2');
      expect(latestEvents.events.some((e) => e.type === 'player:bankrupt')).toBe(true);
    }
  });

  it('schedules continuation alarm when AI holds VICTORY_PROMPT while activePlayerId is human and resolves it on alarm()', async () => {
    const { env, getRoomObject, getStorage } = createTestEnv({
      generateSeed: () => 'ai-victory-alarm-seed',
      maxAiStepsPerInvocation: 0,
    });

    const createRes = await worker.fetch(
      new Request('https://solopoly.test/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: '唯一人类',
          config: { ...DEFAULT_ROOM_CONFIG, aiFillProfiles: ['crimson'] },
        }),
      }),
      env,
    );
    const hostJoin = (await createRes.json()) as RoomJoinResult;
    const roomObj = getRoomObject(hostJoin.roomCode);
    const storage = getStorage(hostJoin.roomCode);

    const hostWsRes = await roomObj.fetch(
      new Request(`https://room.internal/internal/ws?token=${hostJoin.sessionToken}`),
    );
    const hostClientSock = patchResponseWithSocket(hostWsRes)!;
    const serverSockets = (roomObj as unknown as { activeSockets: Map<WorkerWebSocketLike, { seatId: string }> }).activeSockets;
    const hostServerSock = [...serverSockets.entries()].find(([, m]) => m.seatId === 'seat_1')![0];

    await roomObj.webSocketMessage(
      hostServerSock,
      JSON.stringify({
        type: 'ROOM_START_GAME',
        sessionToken: hostJoin.sessionToken,
      }),
    );

    // Inject state where activePlayerId is seat_1 (human) but AI 'crimson' holds VICTORY_PROMPT
    const syncMsg = hostClientSock.outboundToClient.find((m) => m.type === 'GAME_SYNC');
    expect(syncMsg?.type).toBe('GAME_SYNC');
    if (syncMsg?.type === 'GAME_SYNC') {
      const storedRecord = await storage.get<{
        gameState: typeof syncMsg.state;
        stateVersion: number;
      }>('room_record_v1');
      expect(storedRecord).toBeDefined();
      storedRecord!.gameState = {
        ...syncMsg.state,
        activePlayerId: 'seat_1',
        phase: 'LANDING_SETTLEMENT',
        pendingInteraction: {
          kind: 'VICTORY_PROMPT',
          winnerId: 'crimson',
          reason: 'ELIMINATION',
        },
        players: {
          ...syncMsg.state.players,
          seat_1: { ...syncMsg.state.players.seat_1!, bankrupt: true },
        },
      };
      await storage.put('room_record_v1', storedRecord);
      (roomObj as unknown as { loaded: boolean }).loaded = false;
    }

    // With maxAiStepsPerInvocation: 0, alarm() enters runAiFillTurnsIfNeeded, executes 0 steps,
    // and MUST schedule continuation alarm for AI VICTORY_PROMPT even though activePlayerId === 'seat_1'
    const alarmsBefore = storage.alarmCalls.length;
    await roomObj.alarm();
    expect(storage.alarmCalls.length).toBe(alarmsBefore + 1);

    // Restore normal step budget and fire alarm() to verify AI resolves VICTORY_PROMPT to GAME_OVER
    (roomObj as unknown as { maxAiStepsPerInvocation: number }).maxAiStepsPerInvocation = 200;
    await roomObj.alarm();

    const resolvedMsg = [...hostClientSock.outboundToClient]
      .reverse()
      .find((m) => m.type === 'GAME_EVENTS');
    expect(resolvedMsg?.type).toBe('GAME_EVENTS');
    if (resolvedMsg?.type === 'GAME_EVENTS') {
      expect(resolvedMsg.nextState.phase).toBe('GAME_OVER');
      expect(resolvedMsg.nextState.pendingInteraction).toBeNull();
    }
  });

  it('Story 6.2: enforces 16 KiB body limit, supports /reconnect auth, runs timeout autopilot + manual resume, rate-limits emotes, and expires idle WAITING rooms', async () => {
    let currentNowMs = 1_700_000_000_000;
    const storage = new InMemoryStorage();
    const hibernatedSockets = new Set<WorkerWebSocketLike>();
    const state: DurableObjectStateLike = {
      storage,
      acceptWebSocket: (ws) => hibernatedSockets.add(ws),
      getWebSockets: () => [...hibernatedSockets],
    };
    const roomObj = new RoomDurableObject(state, undefined, {
      createWebSocketPair: createMemoryWebSocketPair,
      createUpgradeResponse: (client) =>
        ({ status: 101, webSocket: client }) as unknown as Response,
      now: () => currentNowMs,
      generateSeed: () => 'story62-do-seed',
      waitingRoomTtlMs: 60_000,
      autopilotGraceMs: 3_000,
      emoteCooldownMs: 4_000,
    });
    const env: WorkerEnv = {
      ROOMS: {
        idFromName: (name) => name,
        get: () => roomObj,
      },
    };

    const hugeBody = JSON.stringify({ displayName: 'A'.repeat(17 * 1024) });
    const oversizedRes = await worker.fetch(
      new Request('https://solopoly.test/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: hugeBody,
      }),
      env,
    );
    expect(oversizedRes.status).toBe(413);

    const createRes = await worker.fetch(
      new Request('https://solopoly.test/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: '房主甲',
          config: { ...DEFAULT_ROOM_CONFIG, turnDurationSec: 35, aiFillProfiles: ['crimson'] },
        }),
      }),
      env,
    );
    expect(createRes.status).toBe(201);
    const hostJoin = (await createRes.json()) as RoomJoinResult;
    expect(hostJoin.snapshot.config.turnDurationSec).toBe(35);

    const badReconnect = await worker.fetch(
      new Request(`https://solopoly.test/api/rooms/${hostJoin.roomCode}/reconnect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionToken: 'tok_wrong_token_9999' }),
      }),
      env,
    );
    expect(badReconnect.status).toBe(401);

    const okReconnect = await worker.fetch(
      new Request(`https://solopoly.test/api/rooms/${hostJoin.roomCode}/reconnect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionToken: hostJoin.sessionToken }),
      }),
      env,
    );
    expect(okReconnect.status).toBe(200);

    const wsRes = await roomObj.fetch(
      new Request(`https://room.internal/internal/ws?token=${hostJoin.sessionToken}`),
    );
    const hostClientSock = patchResponseWithSocket(wsRes)!;
    const serverSockets = (
      roomObj as unknown as { activeSockets: Map<WorkerWebSocketLike, { seatId: string }> }
    ).activeSockets;
    const hostServerSock = [...serverSockets.entries()].find(([, m]) => m.seatId === 'seat_1')![0];

    await roomObj.webSocketMessage(
      hostServerSock,
      JSON.stringify({ type: 'ROOM_START_GAME', sessionToken: hostJoin.sessionToken }),
    );
    const syncMsg = hostClientSock.outboundToClient.find((m) => m.type === 'GAME_SYNC');
    expect(syncMsg?.type).toBe('GAME_SYNC');
    if (syncMsg?.type === 'GAME_SYNC') {
      expect(syncMsg.timerOwnerId).toBe('seat_1');
      expect(syncMsg.turnDurationSec).toBe(35);
      expect(syncMsg.turnDeadlineMs).toBe(currentNowMs + 35_000);
    }

    await roomObj.webSocketMessage(
      hostServerSock,
      JSON.stringify({ type: 'ROOM_EMOTE', sessionToken: hostJoin.sessionToken, emoteId: 'nice_move', nodeId: 'missing_node' }),
    );
    expect(hostClientSock.outboundToClient.some(m => m.type === 'ROOM_EMOTE_BROADCAST')).toBe(false);
    await roomObj.webSocketMessage(
      hostServerSock,
      JSON.stringify({ type: 'ROOM_EMOTE', sessionToken: hostJoin.sessionToken, emoteId: 'nice_move', nodeId: 'harbor_01' }),
    );
    expect(hostClientSock.outboundToClient.some((m) => m.type === 'ROOM_EMOTE_BROADCAST' && m.nodeId === 'harbor_01')).toBe(true);

    currentNowMs += 1_000;
    await roomObj.webSocketMessage(
      hostServerSock,
      JSON.stringify({ type: 'ROOM_EMOTE', sessionToken: hostJoin.sessionToken, emoteId: 'hurry_up' }),
    );
    expect(
      hostClientSock.outboundToClient.some(
        (m) => m.type === 'ROOM_ERROR' && m.code === 'EMOTE_COOLDOWN',
      ),
    ).toBe(true);

    currentNowMs += 36_000;
    await roomObj.alarm();
    const autoEvent = [...hostClientSock.outboundToClient]
      .reverse()
      .find((m) => m.type === 'GAME_EVENTS' && m.actorId === 'seat_1');
    expect(autoEvent?.type).toBe('GAME_EVENTS');
    if (autoEvent?.type === 'GAME_EVENTS') {
      expect(autoEvent.isAutopilot).toBe(true);
    }
    const autoSnap = [...hostClientSock.outboundToClient]
      .reverse()
      .find((m) => m.type === 'ROOM_SNAPSHOT');
    expect(autoSnap?.type).toBe('ROOM_SNAPSHOT');
    if (autoSnap?.type === 'ROOM_SNAPSHOT') {
      expect(autoSnap.snapshot.seats.find((s) => s.seatId === 'seat_1')?.autopilot).toBe(true);
    }

    await roomObj.webSocketMessage(
      hostServerSock,
      JSON.stringify({ type: 'ROOM_RESUME_MANUAL', sessionToken: hostJoin.sessionToken }),
    );
    const resumedSnap = [...hostClientSock.outboundToClient]
      .reverse()
      .find((m) => m.type === 'ROOM_SNAPSHOT');
    if (resumedSnap?.type === 'ROOM_SNAPSHOT') {
      expect(resumedSnap.snapshot.seats.find((s) => s.seatId === 'seat_1')?.autopilot).toBe(false);
    }

    let waitNow = 1_800_000_000_000;
    const waitStorage = new InMemoryStorage();
    const waitObj = new RoomDurableObject(
      { storage: waitStorage },
      undefined,
      {
        createWebSocketPair: createMemoryWebSocketPair,
        createUpgradeResponse: (client) =>
          ({ status: 101, webSocket: client }) as unknown as Response,
        now: () => waitNow,
        waitingRoomTtlMs: 30_000,
      },
    );
    const initWaitRes = await waitObj.fetch(
      new Request('https://room.internal/internal/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomCode: 'WAIT99', displayName: '等待者' }),
      }),
    );
    expect(initWaitRes.status).toBe(201);
    waitNow += 31_000;
    await waitObj.alarm();
    const stateAfterExpiry = await waitObj.fetch(new Request('https://room.internal/internal/state'));
    expect(stateAfterExpiry.status).toBe(404);
  });

  it('Story 6.2 guards: blocks non-autopilot timer reset, handles PendingInteraction autopilot + disconnect short grace, batches AI storage puts, excludes pending-close sockets, and rejects GAME_OVER reconnect', async () => {
    let currentNowMs = 1_710_000_000_000;
    const storage = new InMemoryStorage();
    const hibernatedSockets = new Set<WorkerWebSocketLike>();
    const state: DurableObjectStateLike = {
      storage,
      acceptWebSocket: (ws) => hibernatedSockets.add(ws),
      getWebSockets: () => [...hibernatedSockets],
    };
    const roomObj = new RoomDurableObject(state, undefined, {
      createWebSocketPair: createMemoryWebSocketPair,
      createUpgradeResponse: (client) =>
        ({ status: 101, webSocket: client }) as unknown as Response,
      now: () => currentNowMs,
      generateSeed: () => 'story62-guards-seed',
      autopilotGraceMs: 3_000,
    });
    const env: WorkerEnv = {
      ROOMS: {
        idFromName: (name) => name,
        get: () => roomObj,
      },
    };

    const createRes = await worker.fetch(
      new Request('https://solopoly.test/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: '房主',
          config: { ...DEFAULT_ROOM_CONFIG, turnDurationSec: 40, aiFillProfiles: ['crimson', 'astral'] },
        }),
      }),
      env,
    );
    const hostJoin = (await createRes.json()) as RoomJoinResult;
    const joinRes = await worker.fetch(
      new Request(`https://solopoly.test/api/rooms/${hostJoin.roomCode}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: '好友' }),
      }),
      env,
    );
    const guestJoin = (await joinRes.json()) as RoomJoinResult;

    const hostWsRes = await roomObj.fetch(
      new Request(`https://room.internal/internal/ws?token=${hostJoin.sessionToken}`),
    );
    patchResponseWithSocket(hostWsRes);
    const guestWsRes = await roomObj.fetch(
      new Request(`https://room.internal/internal/ws?token=${guestJoin.sessionToken}`),
    );
    const guestClient = patchResponseWithSocket(guestWsRes)!;
    const activeMap = (
      roomObj as unknown as { activeSockets: Map<WorkerWebSocketLike, { seatId: string }> }
    ).activeSockets;
    const hostServerSock = [...activeMap.entries()].find(([, m]) => m.seatId === 'seat_1')![0];
    const guestServerSock = [...activeMap.entries()].find(([, m]) => m.seatId === 'seat_2')![0];

    await roomObj.webSocketMessage(
      hostServerSock,
      JSON.stringify({ type: 'ROOM_START_GAME', sessionToken: hostJoin.sessionToken }),
    );

    const recordRef = (roomObj as unknown as {
      record: {
        turnDeadlineMs: number | null;
        timerOwnerId: string | null;
        gameState: ReturnType<typeof createInitialGameState> | null;
      };
    }).record;
    const initialDeadline = recordRef.turnDeadlineMs!;
    expect(recordRef.timerOwnerId).toBe('seat_1');

    // 1. Non-autopilot ROOM_RESUME_MANUAL must NOT reset turnDeadlineMs
    currentNowMs += 20_000;
    await roomObj.webSocketMessage(
      hostServerSock,
      JSON.stringify({ type: 'ROOM_RESUME_MANUAL', sessionToken: hostJoin.sessionToken }),
    );
    expect(recordRef.turnDeadlineMs).toBe(initialDeadline);

    // 2. Opening a second WS while already connected must NOT reset turnDeadlineMs
    const dupWsRes = await roomObj.fetch(
      new Request(`https://room.internal/internal/ws?token=${hostJoin.sessionToken}`),
    );
    patchResponseWithSocket(dupWsRes);
    expect(recordRef.turnDeadlineMs).toBe(initialDeadline);
    // Close duplicate socket so only original remains
    const hostSockets = [...activeMap.entries()]
      .filter(([, m]) => m.seatId === 'seat_1')
      .map(([sock]) => sock);
    if (hostSockets.length > 1) {
      await roomObj.webSocketClose(hostSockets[1]!);
      hibernatedSockets.delete(hostSockets[1]!);
    }

    // 3. Disconnecting active human shortens deadline to autopilotGraceMs (3_000ms)
    await roomObj.webSocketClose(hostServerSock);
    hibernatedSockets.delete(hostServerSock);
    expect(recordRef.turnDeadlineMs).toBe(currentNowMs + 3_000);

    // Reconnect host from disconnected state restores full turn timer
    const reconnectWsRes = await roomObj.fetch(
      new Request(`https://room.internal/internal/ws?token=${hostJoin.sessionToken}`),
    );
    const reconnectHostClient = patchResponseWithSocket(reconnectWsRes)!;
    expect(recordRef.turnDeadlineMs).toBe(currentNowMs + 40_000);

    // 4. PendingInteraction timeout autopilot: JUNCTION_CHOICE, DEBT_LIQUIDATION, VICTORY_PROMPT
    const baseGs = recordRef.gameState!;
    const junctionNode = ARCHIPELAGO_V2_MAP.nodes[0]!;
    const adjOptions = ARCHIPELAGO_V2_MAP.edges
      .filter((e) => e.from === junctionNode.id || e.to === junctionNode.id)
      .map((e) => (e.from === junctionNode.id ? e.to : e.from))
      .slice(0, 2);
    recordRef.gameState = {
      ...baseGs,
      activePlayerId: 'seat_1',
      phase: 'MOVING',
      players: {
        ...baseGs.players,
        seat_1: { ...baseGs.players.seat_1!, position: junctionNode.id },
      },
      pendingInteraction: {
        kind: 'JUNCTION_CHOICE',
        playerId: 'seat_1',
        nodeId: junctionNode.id,
        options: adjOptions,
        remainingSteps: 1,
        lookaheads: {},
      },
    };
    recordRef.timerOwnerId = 'seat_1';
    recordRef.turnDeadlineMs = currentNowMs;
    await roomObj.alarm();
    expect(recordRef.gameState?.pendingInteraction?.kind).not.toBe('JUNCTION_CHOICE');

    // DEBT_LIQUIDATION timeout autopilot
    recordRef.gameState = {
      ...baseGs,
      activePlayerId: 'seat_1',
      phase: 'LANDING_SETTLEMENT',
      pendingInteraction: {
        kind: 'DEBT_LIQUIDATION',
        playerId: 'seat_1',
        amountDue: 999_999,
        creditorId: 'seat_2',
        resumeStep: { kind: 'AFTER_EXPEDITION_TAX' },
      },
    };
    recordRef.timerOwnerId = 'seat_1';
    recordRef.turnDeadlineMs = currentNowMs;
    await roomObj.alarm();
    expect(recordRef.gameState?.pendingInteraction?.kind).not.toBe('DEBT_LIQUIDATION');

    // 5. Batch storage persistence during multi-step AI fill turn (6.1-D1)
    const aiFreshState = createInitialGameState(
      {
        seed: 'story62-ai-batch-seed',
        humanName: '房主',
        seats: [
          { id: 'seat_1', name: '房主', isHuman: true },
          { id: 'seat_2', name: '好友', isHuman: true },
          { id: 'crimson', name: '赤焰', isHuman: false },
          { id: 'astral', name: '星航', isHuman: false },
        ],
        ruleProfile: 'multiplayer-symmetric',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
        bountiesEnabled: true,
      },
      { map: ARCHIPELAGO_V2_MAP, balance: DEFAULT_BALANCE_CONFIG },
    );
    recordRef.gameState = { ...aiFreshState, activePlayerId: 'crimson' };
    const eventsBeforeAi = guestClient.outboundToClient.filter((m) => m.type === 'GAME_EVENTS').length;
    const putsBeforeAi = storage.putCount;
    await roomObj.alarm();
    const eventsAfterAi = guestClient.outboundToClient.filter((m) => m.type === 'GAME_EVENTS').length;
    const putsAfterAi = storage.putCount;
    expect(eventsAfterAi - eventsBeforeAi).toBeGreaterThanOrEqual(2);
    expect(putsAfterAi - putsBeforeAi).toBe(1);

    // A delayed waiting-room action must never turn into a forfeit after game start.
    await roomObj.webSocketMessage(guestServerSock, JSON.stringify({
      type: 'ROOM_LEAVE', sessionToken: guestJoin.sessionToken, waitingOnly: true,
    }));
    expect(guestClient.outboundToClient.at(-1)).toMatchObject({
      type: 'ROOM_ERROR', code: 'ROOM_ALREADY_STARTED',
    });

    // 6. Hibernation closeSocketsForSeat excludes pending-close sockets in ROOM_SNAPSHOT (6.1-D1)
    // Leave guestServerSock inside hibernatedSockets to simulate DO Hibernation pending-close
    await roomObj.webSocketMessage(
      guestServerSock,
      JSON.stringify({ type: 'ROOM_LEAVE', sessionToken: guestJoin.sessionToken }),
    );
    expect(guestClient.outboundToClient.at(-1)).toMatchObject({
      type: 'ROOM_LEFT', seatId: guestJoin.seatId,
    });
    const latestSnapForHost = [...reconnectHostClient.outboundToClient]
      .reverse()
      .find((m) => m.type === 'ROOM_SNAPSHOT');
    expect(latestSnapForHost?.type).toBe('ROOM_SNAPSHOT');
    if (latestSnapForHost?.type === 'ROOM_SNAPSHOT') {
      expect(latestSnapForHost.snapshot.seats.find((s) => s.seatId === 'seat_2')?.connected).toBe(
        false,
      );
    }

    // 7. VICTORY_PROMPT timeout autopilot resolves to GAME_OVER and /reconnect returns 404 ROOM_CLOSED
    recordRef.gameState = {
      ...aiFreshState,
      phase: 'LANDING_SETTLEMENT',
      pendingInteraction: {
        kind: 'VICTORY_PROMPT',
        winnerId: 'seat_1',
        reason: 'CASH_GOAL',
      },
    };
    recordRef.timerOwnerId = 'seat_1';
    recordRef.turnDeadlineMs = currentNowMs;
    await roomObj.alarm();
    expect(recordRef.gameState?.phase).toBe('GAME_OVER');

    const closedReconnect = await worker.fetch(
      new Request(`https://solopoly.test/api/rooms/${hostJoin.roomCode}/reconnect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionToken: hostJoin.sessionToken }),
      }),
      env,
    );
    expect(closedReconnect.status).toBe(404);
  });

  it('Story 6.3: supports ROOM_UPDATE_CONFIG map switching, authoritative procedural seed lock on ROOM_START_GAME, gameplay commands, and isolated per-room map caches', async () => {
    let seedCounter = 0;
    const { env, getRoomObject } = createTestEnv({
      generateSeed: () => {
        seedCounter += 1;
        return `srv-proc-${seedCounter}`;
      },
    });

    // Room A: host switches twin_rings_v1 -> procedural (empty seed) -> starts game
    const createResA = await worker.fetch(
      new Request('https://solopoly.test/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: '房主A',
          config: { ...DEFAULT_ROOM_CONFIG, aiFillProfiles: ['crimson'] },
        }),
      }),
      env,
    );
    expect(createResA.status).toBe(201);
    const hostA = (await createResA.json()) as RoomJoinResult;
    const roomA = getRoomObject(hostA.roomCode);

    const guestResA = await worker.fetch(
      new Request(`https://solopoly.test/api/rooms/${hostA.roomCode}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: '好友A' }),
      }),
      env,
    );
    const guestA = (await guestResA.json()) as RoomJoinResult;

    const hostWsA = patchResponseWithSocket(
      await roomA.fetch(new Request(`https://room.internal/internal/ws?token=${hostA.sessionToken}`)),
    )!;
    const guestWsA = patchResponseWithSocket(
      await roomA.fetch(new Request(`https://room.internal/internal/ws?token=${guestA.sessionToken}`)),
    )!;
    const serverSocketsA = (
      roomA as unknown as { activeSockets: Map<WorkerWebSocketLike, { seatId: string }> }
    ).activeSockets;
    const hostServerSockA = [...serverSocketsA.entries()].find(([, m]) => m.seatId === 'seat_1')![0];

    // 1. Switch to twin_rings_v1 and verify guest receives ROOM_SNAPSHOT
    await roomA.webSocketMessage(
      hostServerSockA,
      JSON.stringify({
        type: 'ROOM_UPDATE_CONFIG',
        sessionToken: hostA.sessionToken,
        config: {
          ...DEFAULT_ROOM_CONFIG,
          aiFillProfiles: ['crimson'],
          mapId: 'twin_rings_v1',
          mapSeed: '',
        },
      }),
    );
    const guestTwinSnap = guestWsA.outboundToClient.at(-1);
    expect(guestTwinSnap?.type).toBe('ROOM_SNAPSHOT');
    if (guestTwinSnap?.type === 'ROOM_SNAPSHOT') {
      expect(guestTwinSnap.snapshot.config.mapId).toBe('twin_rings_v1');
    }

    // 2. Switch to procedural with empty mapSeed; server locks deterministic seed on ROOM_START_GAME
    await roomA.webSocketMessage(
      hostServerSockA,
      JSON.stringify({
        type: 'ROOM_UPDATE_CONFIG',
        sessionToken: hostA.sessionToken,
        config: {
          ...DEFAULT_ROOM_CONFIG,
          aiFillProfiles: ['crimson'],
          mapId: 'procedural',
          mapSeed: '',
        },
      }),
    );
    await roomA.webSocketMessage(
      hostServerSockA,
      JSON.stringify({
        type: 'ROOM_START_GAME',
        sessionToken: hostA.sessionToken,
      }),
    );

    const startSyncHost = [...hostWsA.outboundToClient]
      .reverse()
      .find((m) => m.type === 'GAME_SYNC');
    const startSyncGuest = [...guestWsA.outboundToClient]
      .reverse()
      .find((m) => m.type === 'GAME_SYNC');
    expect(startSyncHost?.type).toBe('GAME_SYNC');
    expect(startSyncGuest?.type).toBe('GAME_SYNC');
    if (startSyncHost?.type === 'GAME_SYNC' && startSyncGuest?.type === 'GAME_SYNC') {
      expect(startSyncHost.state.options.mapId).toBe('procedural');
      expect(startSyncHost.state.options.mapSeed).toBe('srv-proc-1');
      expect(startSyncGuest.state.options.mapSeed).toBe('srv-proc-1');

      const expectedProcMap = resolveMapDefinition('procedural', 'srv-proc-1');
      expect(Object.keys(startSyncHost.state.nodes).sort()).toEqual(
        expectedProcMap.nodes.map((n) => n.id).sort(),
      );
      expect(Object.keys(startSyncHost.state.bridges).sort()).toEqual(
        expectedProcMap.bridges.map((b) => b.id).sort(),
      );
    }

    // 3. Concurrent Room B on crescent_rift_v1 verifies per-instance cache isolation
    const createResB = await worker.fetch(
      new Request('https://solopoly.test/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: '房主B',
          config: {
            ...DEFAULT_ROOM_CONFIG,
            aiFillProfiles: ['crimson'],
            mapId: 'crescent_rift_v1',
            mapSeed: '',
          },
        }),
      }),
      env,
    );
    const hostB = (await createResB.json()) as RoomJoinResult;
    const roomB = getRoomObject(hostB.roomCode);
    const hostWsB = patchResponseWithSocket(
      await roomB.fetch(new Request(`https://room.internal/internal/ws?token=${hostB.sessionToken}`)),
    )!;
    const serverSocketsB = (
      roomB as unknown as { activeSockets: Map<WorkerWebSocketLike, { seatId: string }> }
    ).activeSockets;
    const hostServerSockB = [...serverSocketsB.entries()].find(([, m]) => m.seatId === 'seat_1')![0];

    await roomB.webSocketMessage(
      hostServerSockB,
      JSON.stringify({ type: 'ROOM_START_GAME', sessionToken: hostB.sessionToken }),
    );
    const syncB = [...hostWsB.outboundToClient].reverse().find((m) => m.type === 'GAME_SYNC');
    expect(syncB?.type).toBe('GAME_SYNC');
    if (syncB?.type === 'GAME_SYNC') {
      expect(syncB.state.options.mapId).toBe('crescent_rift_v1');
      expect(Object.keys(syncB.state.nodes).length).toBe(70);
    }

    // 4. Execute ROLL_DICE in Room A after Room B started; Room A stays on its procedural map
    await roomA.webSocketMessage(
      hostServerSockA,
      JSON.stringify({
        type: 'GAME_COMMAND',
        sessionToken: hostA.sessionToken,
        command: { type: 'ROLL_DICE', actorId: 'seat_1', clientSeq: 1 },
      }),
    );
    const rollEventsA = [...hostWsA.outboundToClient]
      .reverse()
      .find((m) => m.type === 'GAME_EVENTS');
    expect(rollEventsA?.type).toBe('GAME_EVENTS');
    if (rollEventsA?.type === 'GAME_EVENTS') {
      expect(rollEventsA.nextState.options.mapId).toBe('procedural');
      expect(rollEventsA.nextState.options.mapSeed).toBe('srv-proc-1');
    }
  });

  it('defaults to unlimited turn time (turnDurationSec = 0) and waits permanently even after disconnect', async () => {
    const { env, getRoomObject } = createTestEnv();

    const createRes = await worker.fetch(
      new Request('https://solopoly.test/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: '房主不限时',
          config: { ...DEFAULT_ROOM_CONFIG, aiFillProfiles: ['crimson'] },
        }),
      }),
      env,
    );
    expect(createRes.status).toBe(201);
    const hostJoin = (await createRes.json()) as RoomJoinResult;
    expect(hostJoin.snapshot.config.turnDurationSec).toBe(0);

    const roomObj = getRoomObject(hostJoin.roomCode);
    const hostWs = patchResponseWithSocket(
      await roomObj.fetch(new Request(`https://room.internal/internal/ws?token=${hostJoin.sessionToken}`)),
    )!;
    const activeMap = (
      roomObj as unknown as { activeSockets: Map<WorkerWebSocketLike, { seatId: string }> }
    ).activeSockets;
    const hostServerSock = [...activeMap.entries()].find(([, m]) => m.seatId === 'seat_1')![0];

    await roomObj.webSocketMessage(
      hostServerSock,
      JSON.stringify({ type: 'ROOM_START_GAME', sessionToken: hostJoin.sessionToken }),
    );

    const syncMsg = [...hostWs.outboundToClient].reverse().find((m) => m.type === 'GAME_SYNC');
    expect(syncMsg?.type).toBe('GAME_SYNC');
    if (syncMsg?.type === 'GAME_SYNC') {
      expect(syncMsg.turnDurationSec).toBe(0);
      expect(syncMsg.turnDeadlineMs).toBeNull();
      expect(syncMsg.timerOwnerId).toBeNull();
    }

    // Even when the active human disconnects, unlimited mode waits permanently without autopilot takeover
    await roomObj.webSocketClose(hostServerSock);
    await roomObj.alarm();

    const recordRef = (roomObj as unknown as {
      record: {
        turnDeadlineMs: number | null;
        timerOwnerId: string | null;
        humanSeats: Array<{ seatId: string; autopilot?: boolean }>;
        gameState: { activePlayerId: string; turn: number } | null;
      };
    }).record;
    expect(recordRef.turnDeadlineMs).toBeNull();
    expect(recordRef.timerOwnerId).toBeNull();
    expect(recordRef.humanSeats[0]?.autopilot).toBe(false);
    expect(recordRef.gameState?.activePlayerId).toBe('seat_1');
    expect(recordRef.gameState?.turn).toBe(1);
  });

  it('schedules GAME_OVER storage cleanup alarm and purges DO storage after TTL (6.2-D1)', async () => {
    let nowMs = 1_720_000_000_000;
    const cleanupTtlMs = 10 * 60 * 1000;
    const storage = new InMemoryStorage();
    const roomObj = new RoomDurableObject(
      { storage },
      undefined,
      {
        createWebSocketPair: createMemoryWebSocketPair,
        createUpgradeResponse: (client) =>
          ({ status: 101, webSocket: client }) as unknown as Response,
        now: () => nowMs,
        generateSeed: () => 'gameover-ttl-seed',
        gameOverCleanupTtlMs: cleanupTtlMs,
      },
    );
    const env: WorkerEnv = {
      ROOMS: {
        idFromName: (name) => name,
        get: () => roomObj,
      },
    };

    const createRes = await worker.fetch(
      new Request('https://solopoly.test/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: '房主',
          config: { ...DEFAULT_ROOM_CONFIG, aiFillProfiles: [] },
        }),
      }),
      env,
    );
    const hostJoin = (await createRes.json()) as RoomJoinResult;

    const joinRes = await worker.fetch(
      new Request(`https://solopoly.test/api/rooms/${hostJoin.roomCode}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: '好友' }),
      }),
      env,
    );
    const guestJoin = (await joinRes.json()) as RoomJoinResult;

    patchResponseWithSocket(
      await roomObj.fetch(new Request(`https://room.internal/internal/ws?token=${hostJoin.sessionToken}`)),
    );
    patchResponseWithSocket(
      await roomObj.fetch(new Request(`https://room.internal/internal/ws?token=${guestJoin.sessionToken}`)),
    );

    const activeMap = (
      roomObj as unknown as { activeSockets: Map<WorkerWebSocketLike, { seatId: string }> }
    ).activeSockets;
    const hostServerSock = [...activeMap.entries()].find(([, m]) => m.seatId === 'seat_1')![0];
    const guestServerSock = [...activeMap.entries()].find(([, m]) => m.seatId === 'seat_2')![0];

    await roomObj.webSocketMessage(
      hostServerSock,
      JSON.stringify({ type: 'ROOM_START_GAME', sessionToken: hostJoin.sessionToken }),
    );

    // Guest leaves -> host receives VICTORY_PROMPT, then resolves it to enter GAME_OVER
    nowMs += 5_000;
    await roomObj.webSocketMessage(
      guestServerSock,
      JSON.stringify({ type: 'ROOM_LEAVE', sessionToken: guestJoin.sessionToken }),
    );
    nowMs += 1_000;
    const expectedCleanupAt = nowMs + cleanupTtlMs;
    await roomObj.webSocketMessage(
      hostServerSock,
      JSON.stringify({
        type: 'GAME_COMMAND',
        sessionToken: hostJoin.sessionToken,
        command: {
          type: 'RESOLVE_VICTORY_PROMPT',
          actorId: 'seat_1',
          clientSeq: 1,
          enterEndless: false,
        },
      }),
    );

    const storedBeforeCleanup = await storage.get<{
      phase: string;
      gameState: { phase: string } | null;
      gameOverCleanupAtMs: number | null;
    }>('room_record_v1');
    expect(storedBeforeCleanup?.gameState?.phase).toBe('GAME_OVER');
    expect(storedBeforeCleanup?.gameOverCleanupAtMs).toBe(expectedCleanupAt);
    expect(storage.alarmCalls[storage.alarmCalls.length - 1]).toBe(expectedCleanupAt);

    // Early alarm fire before TTL must NOT purge storage
    nowMs = expectedCleanupAt - 1_000;
    await roomObj.alarm();
    expect(await storage.get('room_record_v1')).toBeDefined();
    expect(storage.deleteCount).toBe(0);

    // Alarm at/after TTL closes remaining sockets and deletes DO storage
    nowMs = expectedCleanupAt;
    await roomObj.alarm();
    expect(storage.deleteCount).toBe(1);
    expect(await storage.get('room_record_v1')).toBeUndefined();
    expect(activeMap.size).toBe(0);

    const stateAfterPurge = await roomObj.fetch(new Request('https://room.internal/internal/state'));
    expect(stateAfterPurge.status).toBe(404);
  });
});
