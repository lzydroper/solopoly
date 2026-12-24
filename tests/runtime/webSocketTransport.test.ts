import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import { createInitialGameState } from '../../src/engine/state.ts';
import { DEFAULT_ROOM_CONFIG } from '../../src/runtime/roomProtocol.ts';
import {
  WebSocketSessionTransport,
  type WebSocketLike,
} from '../../src/runtime/webSocketTransport.ts';
import { isErr, isOk } from '../../src/types/result.ts';

class MockWebSocket implements WebSocketLike {
  readyState = 0;
  readonly sent: string[] = [];
  private readonly listeners = new Map<string, Set<(ev: unknown) => void>>();

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = 3;
    this.emit('close', {});
  }

  addEventListener(type: 'open' | 'message' | 'close' | 'error', listener: (ev: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: 'open' | 'message' | 'close' | 'error', listener: (ev: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  open(): void {
    this.readyState = 1;
    this.emit('open', {});
  }

  emitServerMessage(payload: unknown): void {
    this.emit('message', { data: JSON.stringify(payload) });
  }

  private emit(type: string, ev: unknown): void {
    for (const fn of this.listeners.get(type) ?? []) {
      fn(ev);
    }
  }
}

describe('WebSocketSessionTransport', () => {
  it('dispatches authenticated commands over open socket, rejects actor spoofing, and routes inbound messages', () => {
    const socket = new MockWebSocket();
    const receivedSnapshots: string[] = [];
    const receivedEventActors: string[] = [];
    const rejectedCodes: string[] = [];
    const roomErrors: string[] = [];
    const statuses: string[] = [];

    const transport = new WebSocketSessionTransport({
      roomCode: 'HK9W2M',
      playerId: 'seat_1',
      sessionToken: 'secret_tok_1234',
      wsUrl: 'wss://example.test/ws/rooms/HK9W2M',
      createWebSocket: () => socket,
      onRoomSnapshot: (snap) => receivedSnapshots.push(snap.roomCode),
      onGameEvents: (actorId) => receivedEventActors.push(actorId),
      onCommandRejected: (error) => rejectedCodes.push(error.code),
      onRoomError: (code) => roomErrors.push(code),
      onConnectionStateChange: (status) => statuses.push(status),
    });

    // Dispatching before open returns error
    const preOpen = transport.dispatch({
      type: 'ROLL_DICE',
      actorId: 'seat_1',
      clientSeq: 1,
    });
    expect(isErr(preOpen)).toBe(true);

    transport.connect();
    socket.open();
    expect(statuses).toContain('open');

    // Spoofing another playerId is rejected client-side immediately
    const spoofed = transport.dispatch({
      type: 'ROLL_DICE',
      actorId: 'seat_2',
      clientSeq: 1,
    });
    expect(isErr(spoofed)).toBe(true);
    if (isErr(spoofed)) {
      expect(spoofed.error.code).toBe('INVALID_ACTOR');
    }

    // Valid command serializes with sessionToken
    const dispatched = transport.dispatch({
      type: 'ROLL_DICE',
      actorId: 'seat_1',
      clientSeq: 1,
    });
    expect(isOk(dispatched)).toBe(true);
    expect(socket.sent).toHaveLength(1);
    const parsedOutbound = JSON.parse(socket.sent[0]!) as {
      type: string;
      sessionToken: string;
      command: { type: string; actorId: string; clientSeq: number };
    };
    expect(parsedOutbound.type).toBe('GAME_COMMAND');
    expect(parsedOutbound.sessionToken).toBe('secret_tok_1234');
    expect(parsedOutbound.command.actorId).toBe('seat_1');

    // Room config & start helpers
    expect(isOk(transport.updateRoomConfig(DEFAULT_ROOM_CONFIG))).toBe(true);
    expect(isOk(transport.startRoomGame())).toBe(true);
    expect(socket.sent).toHaveLength(3);

    // Inbound server messages
    const state = createInitialGameState(
      {
        seed: 'ws-test',
        humanName: '甲',
        seats: [
          { id: 'seat_1', name: '甲', isHuman: true },
          { id: 'crimson', name: '赤焰霸主', isHuman: false },
        ],
        ruleProfile: 'multiplayer-symmetric',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
        bountiesEnabled: true,
      },
      { map: ARCHIPELAGO_V2_MAP, balance: DEFAULT_BALANCE_CONFIG },
    );

    socket.emitServerMessage({
      type: 'ROOM_SNAPSHOT',
      serverTimeMs: 1000,
      snapshot: {
        roomCode: 'HK9W2M',
        phase: 'WAITING',
        hostSeatId: 'seat_1',
        maxSeats: 6,
        seats: [
          {
            seatId: 'seat_1',
            playerId: 'seat_1',
            displayName: '甲',
            isAi: false,
            aiProfileId: null,
            connected: true,
            ready: true,
          },
          {
            seatId: 'ai_crimson',
            playerId: 'crimson',
            displayName: '赤焰霸主',
            isAi: true,
            aiProfileId: 'crimson',
            connected: true,
            ready: true,
          },
        ],
        config: { ...DEFAULT_ROOM_CONFIG, aiFillProfiles: ['crimson'] },
        stateVersion: 0,
        serverTimeMs: 1000,
        gameState: null,
      },
    });
    expect(receivedSnapshots).toEqual(['HK9W2M']);

    socket.emitServerMessage({
      type: 'GAME_EVENTS',
      roomCode: 'HK9W2M',
      stateVersion: 2,
      serverTimeMs: 1001,
      actorId: 'seat_1',
      clientSeq: 1,
      events: [{ type: 'dice:rolled', playerId: 'seat_1', values: [3], total: 3 }],
      nextState: state,
    });
    expect(receivedEventActors).toEqual(['seat_1']);

    socket.emitServerMessage({
      type: 'COMMAND_REJECTED',
      clientSeq: 2,
      serverTimeMs: 1002,
      error: { code: 'INVALID_PHASE', messageKey: 'INVALID_PHASE' },
    });
    expect(rejectedCodes).toEqual(['INVALID_PHASE']);

    socket.emitServerMessage({
      type: 'ROOM_ERROR',
      code: 'NOT_HOST',
      message: '仅房主可开始对局',
      serverTimeMs: 1003,
    });
    expect(roomErrors).toEqual(['NOT_HOST']);

    transport.dispose();
    expect(transport.getConnectionStatus()).toBe('closed');
    expect(isErr(transport.dispatch({ type: 'END_TURN', actorId: 'seat_1', clientSeq: 2 }))).toBe(true);
  });

  it('performs exponential-backoff auto-reconnect, supports reconnectNow(), skips permanent closes, and sends manual resume/emotes', () => {
    const sockets: MockWebSocket[] = [];
    const scheduled: Array<{ fn: () => void; delayMs: number }> = [];
    const attempts: Array<{ attempt: number; max: number; delayMs: number }> = [];
    const statuses: string[] = [];
    const emotes: string[] = [];

    const transport = new WebSocketSessionTransport({
      roomCode: 'HK9W2M',
      playerId: 'seat_1',
      sessionToken: 'tok_reconnect_1234',
      wsUrl: 'wss://example.test/ws/rooms/HK9W2M',
      createWebSocket: () => {
        const s = new MockWebSocket();
        sockets.push(s);
        return s;
      },
      baseReconnectDelayMs: 500,
      maxReconnectDelayMs: 8000,
      maxReconnectAttempts: 3,
      jitterRatio: 0,
      scheduleTimeout: (fn, delayMs) => {
        const entry = { fn, delayMs };
        scheduled.push(entry);
        return entry;
      },
      clearScheduledTimeout: () => {},
      onConnectionStateChange: (status) => statuses.push(status),
      onReconnectAttempt: (attempt, max, delayMs) => attempts.push({ attempt, max, delayMs }),
      onEmoteBroadcast: (payload) => emotes.push(`${payload.playerId}:${payload.emoteId}`),
    });

    transport.connect();
    expect(sockets).toHaveLength(1);
    sockets[0]!.open();

    // Send manual resume & emote while connected
    expect(isOk(transport.resumeManualControl())).toBe(true);
    expect(isOk(transport.sendEmote('hurry_up'))).toBe(true);
    expect(sockets[0]!.sent.some((raw) => raw.includes('"ROOM_RESUME_MANUAL"'))).toBe(true);
    expect(sockets[0]!.sent.some((raw) => raw.includes('"ROOM_EMOTE"'))).toBe(true);

    sockets[0]!.emitServerMessage({
      type: 'ROOM_EMOTE_BROADCAST',
      seatId: 'seat_2',
      playerId: 'seat_2',
      displayName: '好友',
      emoteId: 'nice_move',
      serverTimeMs: 2000,
    });
    expect(emotes).toEqual(['seat_2:nice_move']);

    // Unexpected transient disconnect triggers exponential backoff (500ms -> 1000ms)
    sockets[0]!.close();
    expect(transport.getConnectionStatus()).toBe('reconnecting');
    expect(attempts).toEqual([{ attempt: 1, max: 3, delayMs: 500 }]);

    // Run first scheduled reconnect -> fails again -> 1000ms backoff
    scheduled.shift()!.fn();
    expect(sockets).toHaveLength(2);
    sockets[1]!.close();
    expect(attempts[1]).toEqual({ attempt: 2, max: 3, delayMs: 1000 });

    // Manual reconnectNow() opens immediately and resets attempts upon open
    transport.reconnectNow();
    expect(sockets).toHaveLength(3);
    sockets[2]!.open();
    expect(transport.getConnectionStatus()).toBe('open');
    expect(transport.getReconnectAttempts()).toBe(0);

    // Permanent close code (4001 unauthorized) does NOT schedule reconnect
    const prevAttemptCount = attempts.length;
    sockets[2]!.readyState = 3;
    (sockets[2]! as unknown as { emit: (type: string, ev: unknown) => void }).emit('close', {
      code: 4001,
      reason: 'unauthorized',
    });
    expect(transport.getConnectionStatus()).toBe('closed');
    expect(attempts.length).toBe(prevAttemptCount);

    transport.dispose();
  });
});
