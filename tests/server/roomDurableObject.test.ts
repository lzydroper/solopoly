import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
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

  async get<T = unknown>(key: string): Promise<T | undefined> {
    return this.store.get(key) as T | undefined;
  }

  async put<T = unknown>(key: string, value: T): Promise<void> {
    this.store.set(key, JSON.parse(JSON.stringify(value)));
  }

  async setAlarm(scheduledTime: number | Date): Promise<void> {
    this.alarmCalls.push(
      typeof scheduledTime === 'number' ? scheduledTime : scheduledTime.getTime(),
    );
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
    await roomObj.alarm();
    expect(storage.alarmCalls.length).toBe(1);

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
});
