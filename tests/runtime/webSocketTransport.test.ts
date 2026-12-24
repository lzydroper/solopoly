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
});
