import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import { forfeitPlayerInState } from '../../src/engine/reducer.ts';
import { createInitialGameState } from '../../src/engine/state.ts';
import { runtimeBus } from '../../src/runtime/eventBus.ts';
import { DEFAULT_ROOM_CONFIG, type RoomJoinResult } from '../../src/runtime/roomProtocol.ts';
import type { WebSocketLike } from '../../src/runtime/webSocketTransport.ts';
import { useGameStore } from '../../src/state/gameStore.ts';
import { useUiStore } from '../../src/state/uiStore.ts';
import { gamePersistence } from '../../src/storage/persistence.ts';
import { isOk } from '../../src/types/result.ts';

class FakeSocket implements WebSocketLike {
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

  addEventListener(
    type: 'open' | 'message' | 'close' | 'error',
    listener: (ev: unknown) => void,
  ): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(
    type: 'open' | 'message' | 'close' | 'error',
    listener: (ev: unknown) => void,
  ): void {
    this.listeners.get(type)?.delete(listener);
  }

  open(): void {
    this.readyState = 1;
    this.emit('open', {});
  }

  emitServer(payload: unknown): void {
    this.emit('message', { data: JSON.stringify(payload) });
  }

  private emit(type: string, ev: unknown): void {
    for (const fn of this.listeners.get(type) ?? []) {
      fn(ev);
    }
  }
}

describe('useGameStore remote room guards (stateVersion monotonicity & surrender save protection)', () => {
  it('ignores stale/duplicate GAME_EVENTS frames and preserves solo active-run on remote surrender + leave', () => {
    const soloState = createInitialGameState(
      {
        seed: 'solo-save-keep',
        humanName: '单机玩家',
        aiPlayerIds: ['crimson'],
        ruleProfile: 'solo',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
      },
      { map: ARCHIPELAGO_V2_MAP, balance: DEFAULT_BALANCE_CONFIG },
    );
    gamePersistence.saveActiveRun({ ...soloState, turn: 9 });
    const initialSummary = gamePersistence.readActiveRunSummary();
    expect(isOk(initialSummary)).toBe(true);
    if (isOk(initialSummary)) {
      expect(initialSummary.value?.turn).toBe(9);
    }

    const remoteState = createInitialGameState(
      {
        seed: 'remote-room-seed',
        humanName: '联机甲',
        seats: [
          { id: 'seat_1', name: '联机甲', isHuman: true },
          { id: 'seat_2', name: '联机乙', isHuman: true },
        ],
        ruleProfile: 'multiplayer-symmetric',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
        bountiesEnabled: true,
      },
      { map: ARCHIPELAGO_V2_MAP, balance: DEFAULT_BALANCE_CONFIG },
    );

    const fakeSocket = new FakeSocket();
    const joinResult: RoomJoinResult = {
      roomCode: 'HK9W2M',
      seatId: 'seat_2',
      playerId: 'seat_2',
      sessionToken: 'tok_remote_seat_2',
      wsPath: '/ws/rooms/HK9W2M?token=tok_remote_seat_2',
      invitePath: '/?room=HK9W2M',
      snapshot: {
        roomCode: 'HK9W2M',
        phase: 'PLAYING',
        hostSeatId: 'seat_1',
        maxSeats: 6,
        seats: [
          {
            seatId: 'seat_1',
            playerId: 'seat_1',
            displayName: '联机甲',
            isAi: false,
            aiProfileId: null,
            connected: true,
            autopilot: false,
            ready: true,
          },
          {
            seatId: 'seat_2',
            playerId: 'seat_2',
            displayName: '联机乙',
            isAi: false,
            aiProfileId: null,
            connected: true,
            autopilot: false,
            ready: true,
          },
        ],
        config: { ...DEFAULT_ROOM_CONFIG, aiFillProfiles: [] },
        stateVersion: 5,
        serverTimeMs: 1000,
        gameState: remoteState as never,
      },
    };

    useGameStore.getState().connectRemoteRoom(joinResult, {
      createWebSocket: () => fakeSocket,
    });
    fakeSocket.open();

    // Stale GAME_EVENTS (stateVersion <= 5) must be ignored
    const regressedState = { ...remoteState, turn: 1 };
    const forwardState = { ...remoteState, turn: 3 };
    fakeSocket.emitServer({
      type: 'GAME_EVENTS',
      roomCode: 'HK9W2M',
      stateVersion: 5,
      serverTimeMs: 1010,
      actorId: 'seat_1',
      clientSeq: 1,
      events: [{ type: 'turn:started', turn: 1, playerId: 'seat_1', weather: 'clear' }],
      nextState: regressedState,
    });
    expect(useGameStore.getState().remoteRoom?.stateVersion).toBe(5);

    // Newer GAME_EVENTS (stateVersion 6) advances cleanly
    fakeSocket.emitServer({
      type: 'GAME_EVENTS',
      roomCode: 'HK9W2M',
      stateVersion: 6,
      serverTimeMs: 1020,
      actorId: 'seat_1',
      clientSeq: 2,
      events: [{ type: 'turn:started', turn: 3, playerId: 'seat_1', weather: 'clear' }],
      nextState: forwardState,
    });
    expect(useGameStore.getState().remoteRoom?.stateVersion).toBe(6);
    expect(useGameStore.getState().gameState.turn).toBe(3);

    // Surrender in remote room sends ROOM_LEAVE, marks runOrigin: 'remote', and preserves solo active-run
    fakeSocket.readyState = 3;
    expect(useGameStore.getState().recordSurrenderConclusion()).toBe(false);
    expect(useGameStore.getState().runEndSummary).toBeNull();
    expect(useGameStore.getState().remoteRoom?.sessionToken).toBe(joinResult.sessionToken);
    fakeSocket.open();
    expect(useGameStore.getState().recordSurrenderConclusion()).toBe(true);
    expect(useGameStore.getState().runEndSummary).toBeNull();
    fakeSocket.emitServer({ type: 'ROOM_LEFT', roomCode: joinResult.roomCode, seatId: 'seat_1' });
    expect(useGameStore.getState().runEndSummary).toBeNull();
    fakeSocket.emitServer({ type: 'ROOM_LEFT', roomCode: joinResult.roomCode, seatId: 'seat_2' });
    const storeAfterSurrender = useGameStore.getState();
    expect(storeAfterSurrender.transportMode).toBe('remote');
    expect(storeAfterSurrender.runEndSummary?.runOrigin).toBe('remote');
    expect(fakeSocket.sent.some((raw) => raw.includes('"ROOM_LEAVE"'))).toBe(true);
    const afterSurrenderSummary = gamePersistence.readActiveRunSummary();
    expect(isOk(afterSurrenderSummary)).toBe(true);
    if (isOk(afterSurrenderSummary)) {
      expect(afterSurrenderSummary.value?.turn).toBe(9);
    }

    // Returning to lobby resets localPlayerId & transportMode cleanly without wiping solo active-run
    storeAfterSurrender.disconnectRemoteRoom();
    const storeAfterLeave = useGameStore.getState();
    expect(storeAfterLeave.transportMode).toBe('local');
    expect(storeAfterLeave.localPlayerId).toBe('human');
    expect(storeAfterLeave.runEndSummary).toBeNull();
    const afterLeaveSummary = gamePersistence.readActiveRunSummary();
    expect(isOk(afterLeaveSummary)).toBe(true);
    if (isOk(afterLeaveSummary)) {
      expect(afterLeaveSummary.value?.turn).toBe(9);
    }
  });

  it('prevents presence-only ROOM_SNAPSHOT from shadowing GAME_EVENTS, keeps monotonic nextClientSeq across RTT, and surfaces endlessEntered toast/log', () => {
    const remoteState = createInitialGameState(
      {
        seed: 'remote-seq-seed',
        humanName: '联机甲',
        seats: [
          { id: 'seat_1', name: '联机甲', isHuman: true },
          { id: 'seat_2', name: '联机乙', isHuman: true },
        ],
        ruleProfile: 'multiplayer-symmetric',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
        bountiesEnabled: true,
      },
      { map: ARCHIPELAGO_V2_MAP, balance: DEFAULT_BALANCE_CONFIG },
    );

    const fakeSocket = new FakeSocket();
    const joinResult: RoomJoinResult = {
      roomCode: 'M9K4P2',
      seatId: 'seat_1',
      playerId: 'seat_1',
      sessionToken: 'tok_remote_seat_1',
      wsPath: '/ws/rooms/M9K4P2?token=tok_remote_seat_1',
      invitePath: '/?room=M9K4P2',
      snapshot: {
        roomCode: 'M9K4P2',
        phase: 'PLAYING',
        hostSeatId: 'seat_1',
        maxSeats: 6,
        seats: [
          {
            seatId: 'seat_1',
            playerId: 'seat_1',
            displayName: '联机甲',
            isAi: false,
            aiProfileId: null,
            connected: true,
            autopilot: false,
            ready: true,
          },
          {
            seatId: 'seat_2',
            playerId: 'seat_2',
            displayName: '联机乙',
            isAi: false,
            aiProfileId: null,
            connected: true,
            autopilot: false,
            ready: true,
          },
        ],
        config: { ...DEFAULT_ROOM_CONFIG, aiFillProfiles: [] },
        stateVersion: 5,
        serverTimeMs: 1000,
        gameState: remoteState as never,
      },
    };

    const toasts: Array<{ message: string; tone?: string }> = [];
    const unsubToast = runtimeBus.on('ui:showToast', (payload) => toasts.push(payload));

    vi.useFakeTimers();
    try {
      useGameStore.getState().connectRemoteRoom(joinResult, {
        createWebSocket: () => fakeSocket,
      });
      fakeSocket.open();

      // 1. Presence-only ROOM_SNAPSHOT (gameState: null) at stateVersion 6 must NOT bump remoteRoom.stateVersion
      fakeSocket.emitServer({
        type: 'ROOM_SNAPSHOT',
        snapshot: {
          ...joinResult.snapshot,
          stateVersion: 6,
          gameState: null,
        },
        serverTimeMs: 1010,
      });
      expect(useGameStore.getState().remoteRoom?.stateVersion).toBe(5);

      // Subsequent GAME_EVENTS(6) is NOT dropped
      const turn2State = { ...remoteState, turn: 2 };
      fakeSocket.emitServer({
        type: 'GAME_EVENTS',
        roomCode: 'M9K4P2',
        stateVersion: 6,
        serverTimeMs: 1020,
        actorId: 'seat_2',
        clientSeq: 1,
        events: [{ type: 'turn:started', turn: 2, playerId: 'seat_2', weather: 'clear' }],
        nextState: turn2State,
      });
      expect(useGameStore.getState().remoteRoom?.stateVersion).toBe(6);
      expect(useGameStore.getState().gameState.turn).toBe(2);

      // 2. Two rapid-fire commands before RTT echo keep nextClientSeq monotonic at 3 when seq:1 echoes
      const res1 = useGameStore.getState().dispatchCommand({
        type: 'UNLOCK_TALENT',
        actorId: 'seat_1',
        talentId: 'expedition_dividend',
      });
      const res2 = useGameStore.getState().dispatchCommand({
        type: 'TRADE_MARKET',
        actorId: 'seat_1',
        resource: 'timber',
        side: 'BUY',
        quantity: 1,
      });
      expect(res1.ok).toBe(true);
      expect(res2.ok).toBe(true);
      expect(useGameStore.getState().nextClientSeq.seat_1).toBe(3);

      // Echo for seq:1 arrives (server lastSeqByPlayer.seat_1 === 1) -> nextClientSeq.seat_1 must stay 3
      const afterSeq1State = {
        ...turn2State,
        lastSeqByPlayer: { ...turn2State.lastSeqByPlayer, seat_1: 1 },
      };
      fakeSocket.emitServer({
        type: 'GAME_EVENTS',
        roomCode: 'M9K4P2',
        stateVersion: 7,
        serverTimeMs: 1030,
        actorId: 'seat_1',
        clientSeq: 1,
        events: [{ type: 'talent:unlocked', playerId: 'seat_1', talentId: 'expedition_dividend' }],
        nextState: afterSeq1State,
      });
      expect(useGameStore.getState().nextClientSeq.seat_1).toBe(3);

      // If seq:2 is rejected and no higher pending seq remains, nextClientSeq resets cleanly to server seq (2)
      fakeSocket.emitServer({
        type: 'COMMAND_REJECTED',
        clientSeq: 2,
        error: { code: 'INSUFFICIENT_CASH', messageKey: 'INSUFFICIENT_CASH' },
        serverTimeMs: 1035,
      });
      expect(useGameStore.getState().nextClientSeq.seat_1).toBe(2);

      // 3. game:endlessEntered by seat_2 queues behind talent:unlocked (500ms) in FIFO order and triggers toast/log on arrival
      fakeSocket.emitServer({
        type: 'GAME_EVENTS',
        roomCode: 'M9K4P2',
        stateVersion: 8,
        serverTimeMs: 1040,
        actorId: 'seat_2',
        clientSeq: 2,
        events: [{ type: 'game:endlessEntered', turn: 2, playerId: 'seat_2' }],
        nextState: {
          ...afterSeq1State,
          options: { ...afterSeq1State.options, endlessMode: true },
          phase: 'PRE_ROLL_ACTION',
          pendingInteraction: null,
        },
      });
      vi.advanceTimersByTime(550);
      expect(toasts.some((t) => t.message.includes('联机乙') && t.message.includes('无尽'))).toBe(true);
      expect(
        useGameStore.getState().battleLogs.some((l) => l.message.includes('无尽模式')),
      ).toBe(true);
    } finally {
      unsubToast();
      useGameStore.getState().disconnectRemoteRoom();
      vi.useRealTimers();
    }
  });

  it('transitions from WAITING lobby into game on ROOM_SNAPSHOT(PLAYING, gameState: null) -> GAME_SYNC and keeps temporary disconnect separate from forfeiting', () => {
    const remoteState = createInitialGameState(
      {
        seed: 'waiting-to-playing-seed',
        humanName: '房主甲',
        seats: [
          { id: 'seat_1', name: '房主甲', isHuman: true },
          { id: 'seat_2', name: '好友乙', isHuman: true },
        ],
        ruleProfile: 'multiplayer-symmetric',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
        bountiesEnabled: true,
      },
      { map: ARCHIPELAGO_V2_MAP, balance: DEFAULT_BALANCE_CONFIG },
    );

    const fakeSocket = new FakeSocket();
    const joinResult: RoomJoinResult = {
      roomCode: 'W7N8P3',
      seatId: 'seat_2',
      playerId: 'seat_2',
      sessionToken: 'tok_waiting_seat_2',
      wsPath: '/ws/rooms/W7N8P3?token=tok_waiting_seat_2',
      invitePath: '/?room=W7N8P3',
      snapshot: {
        roomCode: 'W7N8P3',
        phase: 'WAITING',
        hostSeatId: 'seat_1',
        maxSeats: 6,
        seats: [
          {
            seatId: 'seat_1',
            playerId: 'seat_1',
            displayName: '房主甲',
            isAi: false,
            aiProfileId: null,
            connected: true,
            autopilot: false,
            ready: true,
          },
          {
            seatId: 'seat_2',
            playerId: 'seat_2',
            displayName: '好友乙',
            isAi: false,
            aiProfileId: null,
            connected: true,
            autopilot: false,
            ready: true,
          },
        ],
        config: { ...DEFAULT_ROOM_CONFIG, aiFillProfiles: [] },
        stateVersion: 0,
        serverTimeMs: 1000,
        gameState: null,
      },
    };

    let boardResetCount = 0;
    const unsubReset = runtimeBus.on('board:reset', () => {
      boardResetCount += 1;
    });

    try {
      useUiStore.getState().returnToLobby();
      expect(useUiStore.getState().activeScreen).toBe('lobby');

      useGameStore.getState().connectRemoteRoom(joinResult, {
        createWebSocket: () => fakeSocket,
      });
      fakeSocket.open();

      // 1. Server broadcasts ROOM_SNAPSHOT(PLAYING, gameState: null, stateVersion: 1) before GAME_SYNC(stateVersion: 1)
      fakeSocket.emitServer({
        type: 'ROOM_SNAPSHOT',
        snapshot: {
          ...joinResult.snapshot,
          phase: 'PLAYING',
          stateVersion: 1,
          gameState: null,
        },
        serverTimeMs: 1010,
      });
      expect(useUiStore.getState().activeScreen).toBe('lobby');

      // 2. GAME_SYNC(stateVersion: 1, state) arrives immediately after -> must enter game, sync state & emit board:reset
      fakeSocket.emitServer({
        type: 'GAME_SYNC',
        roomCode: 'W7N8P3',
        stateVersion: 1,
        serverTimeMs: 1015,
        state: remoteState,
      });
      expect(useUiStore.getState().activeScreen).toBe('game');
      expect(boardResetCount).toBe(1);
      expect(useGameStore.getState().remoteRoom?.stateVersion).toBe(1);
      expect(useGameStore.getState().remoteRoom?.snapshot?.gameState).not.toBeNull();
      expect(useGameStore.getState().gameState.playerOrder).toEqual(['seat_1', 'seat_2']);

      // Subsequent presence-only ROOM_SNAPSHOT preserves non-null snapshot.gameState
      fakeSocket.emitServer({
        type: 'ROOM_SNAPSHOT',
        snapshot: {
          ...joinResult.snapshot,
          phase: 'PLAYING',
          stateVersion: 1,
          gameState: null,
        },
        serverTimeMs: 1020,
      });
      expect(useGameStore.getState().remoteRoom?.snapshot?.gameState).not.toBeNull();

      useGameStore.getState().disconnectRemoteRoom();
      expect(fakeSocket.sent.some((s) => s.includes('ROOM_LEAVE'))).toBe(false);
      // Only explicit waiting-room leave requests release the seat.
      const soloSocket = new FakeSocket();
      useUiStore.getState().returnToLobby();
      useGameStore.getState().connectRemoteRoom(
        {
          ...joinResult,
          roomCode: 'Q4R5T6',
        },
        { createWebSocket: () => soloSocket },
      );
      soloSocket.open();
      expect(useGameStore.getState().leaveWaitingRoom()).toBe(true);
      expect(useGameStore.getState().remoteRoom).not.toBeNull();
      soloSocket.emitServer({ type: 'ROOM_LEFT', roomCode: 'Q4R5T6', seatId: joinResult.seatId });
      expect(soloSocket.sent.some((raw) => raw.includes('"ROOM_LEAVE"'))).toBe(true);
      expect(useGameStore.getState().transportMode).toBe('local');
      expect(useGameStore.getState().remoteRoom).toBeNull();
    } finally {
      unsubReset();
      useGameStore.getState().disconnectRemoteRoom();
      useUiStore.getState().returnToLobby();
    }
  });

  it('suppresses stale ROOM_ALREADY_STARTED once PLAYING and clears transient ROOM_ERROR via dismiss, GAME_SYNC, and GAME_EVENTS', () => {
    const remoteState = createInitialGameState(
      {
        seed: 'room-error-guard',
        humanName: '房主',
        seats: [
          { id: 'seat_1', name: '房主', isHuman: true },
          { id: 'seat_2', name: '好友', isHuman: true },
        ],
        ruleProfile: 'multiplayer-symmetric',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
        bountiesEnabled: false,
      },
      { map: ARCHIPELAGO_V2_MAP, balance: DEFAULT_BALANCE_CONFIG },
    );

    const fakeSocket = new FakeSocket();
    const joinResult: RoomJoinResult = {
      roomCode: 'ERR234',
      seatId: 'seat_1',
      playerId: 'seat_1',
      sessionToken: 'tok_err_guard',
      wsPath: '/ws/rooms/ERR234?token=tok_err_guard',
      invitePath: '/?room=ERR234',
      snapshot: {
        roomCode: 'ERR234',
        phase: 'PLAYING',
        hostSeatId: 'seat_1',
        maxSeats: 6,
        seats: [
          {
            seatId: 'seat_1',
            playerId: 'seat_1',
            displayName: '房主',
            isAi: false,
            aiProfileId: null,
            connected: true,
            autopilot: false,
            ready: true,
          },
          {
            seatId: 'seat_2',
            playerId: 'seat_2',
            displayName: '好友',
            isAi: false,
            aiProfileId: null,
            connected: true,
            autopilot: false,
            ready: true,
          },
        ],
        config: { ...DEFAULT_ROOM_CONFIG, aiFillProfiles: [] },
        stateVersion: 2,
        serverTimeMs: 1000,
        gameState: remoteState as never,
      },
    };

    try {
      useGameStore.getState().connectRemoteRoom(joinResult, {
        createWebSocket: () => fakeSocket,
      });
      fakeSocket.open();

      // Stale duplicate start click arriving after PLAYING must be suppressed
      fakeSocket.emitServer({
        type: 'ROOM_ERROR',
        code: 'ROOM_ALREADY_STARTED',
        message: '对局已经开始',
        serverTimeMs: 1005,
      });
      expect(useGameStore.getState().remoteRoom?.lastRoomError).toBeNull();

      // Genuine transient error is recorded and can be dismissed manually
      fakeSocket.emitServer({
        type: 'ROOM_ERROR',
        code: 'INVALID_PAYLOAD',
        message: '临时协议异常',
        serverTimeMs: 1010,
      });
      expect(useGameStore.getState().remoteRoom?.lastRoomError).toBe('临时协议异常');
      useGameStore.getState().clearRemoteRoomError();
      expect(useGameStore.getState().remoteRoom?.lastRoomError).toBeNull();

      // Transient error is also auto-cleared on subsequent valid GAME_EVENTS
      fakeSocket.emitServer({
        type: 'ROOM_ERROR',
        code: 'INVALID_PAYLOAD',
        message: '又一次临时异常',
        serverTimeMs: 1015,
      });
      expect(useGameStore.getState().remoteRoom?.lastRoomError).toBe('又一次临时异常');
      fakeSocket.emitServer({
        type: 'GAME_EVENTS',
        roomCode: 'ERR234',
        stateVersion: 3,
        serverTimeMs: 1020,
        actorId: 'seat_1',
        clientSeq: 1,
        events: [{ type: 'turn:started', turn: 2, playerId: 'seat_1', weather: 'clear' }],
        nextState: { ...remoteState, turn: 2 },
      });
      expect(useGameStore.getState().remoteRoom?.lastRoomError).toBeNull();

      // Transient error is also auto-cleared on authoritative GAME_SYNC
      fakeSocket.emitServer({
        type: 'ROOM_ERROR',
        code: 'INVALID_PAYLOAD',
        message: '同步前异常',
        serverTimeMs: 1025,
      });
      expect(useGameStore.getState().remoteRoom?.lastRoomError).toBe('同步前异常');
      fakeSocket.emitServer({
        type: 'GAME_SYNC',
        roomCode: 'ERR234',
        stateVersion: 4,
        serverTimeMs: 1030,
        state: { ...remoteState, turn: 3 },
      });
      expect(useGameStore.getState().remoteRoom?.lastRoomError).toBeNull();
    } finally {
      useGameStore.getState().disconnectRemoteRoom();
      useUiStore.getState().returnToLobby();
    }
  });

  it('calibrates serverOffsetMs, restores PendingInteraction on reconnect, handles emote broadcasts, and flags winnerForfeitedDuringPrompt', () => {
    const baseState = createInitialGameState(
      {
        seed: 'story62-store-seed',
        humanName: '领主甲',
        seats: [
          { id: 'seat_1', name: '领主甲', isHuman: true },
          { id: 'seat_2', name: '领主乙', isHuman: true },
        ],
        ruleProfile: 'multiplayer-symmetric',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
        bountiesEnabled: true,
      },
      { map: ARCHIPELAGO_V2_MAP, balance: DEFAULT_BALANCE_CONFIG },
    );

    const pendingPromptState = {
      ...baseState,
      phase: 'LANDING_SETTLEMENT' as const,
      pendingInteraction: {
        kind: 'VICTORY_PROMPT' as const,
        winnerId: 'seat_1',
        reason: 'CASH_GOAL' as const,
      },
    };

    const fakeSocket = new FakeSocket();
    const joinResult: RoomJoinResult = {
      roomCode: 'SYNC62',
      seatId: 'seat_2',
      playerId: 'seat_2',
      sessionToken: 'tok_sync62_seat_2',
      wsPath: '/ws/rooms/SYNC62?token=tok_sync62_seat_2',
      invitePath: '/?room=SYNC62',
      snapshot: {
        roomCode: 'SYNC62',
        phase: 'PLAYING',
        hostSeatId: 'seat_1',
        maxSeats: 6,
        seats: [
          {
            seatId: 'seat_1',
            playerId: 'seat_1',
            displayName: '领主甲',
            isAi: false,
            aiProfileId: null,
            connected: true,
            autopilot: false,
            ready: true,
          },
          {
            seatId: 'seat_2',
            playerId: 'seat_2',
            displayName: '领主乙',
            isAi: false,
            aiProfileId: null,
            connected: true,
            autopilot: false,
            ready: true,
          },
        ],
        config: { ...DEFAULT_ROOM_CONFIG, turnDurationSec: 35, aiFillProfiles: [] },
        stateVersion: 10,
        serverTimeMs: Date.now() + 5_000,
        turnDeadlineMs: Date.now() + 40_000,
        timerOwnerId: 'seat_1',
        turnDurationSec: 35,
        gameState: pendingPromptState as never,
      },
    };

    try {
      useGameStore.getState().connectRemoteRoom(joinResult, {
        createWebSocket: () => fakeSocket,
      });
      fakeSocket.open();

      const room = useGameStore.getState().remoteRoom;
      expect(room?.turnDurationSec).toBe(35);
      expect(room?.timerOwnerId).toBe('seat_1');
      expect(Math.abs((room?.serverOffsetMs ?? 0) - 5_000)).toBeLessThan(1_000);
      expect(useGameStore.getState().gameState.pendingInteraction?.kind).toBe('VICTORY_PROMPT');

      // Emote broadcast updates activeEmote
      fakeSocket.emitServer({
        type: 'ROOM_EMOTE_BROADCAST',
        seatId: 'seat_1',
        playerId: 'seat_1',
        displayName: '领主甲',
        emoteId: 'gg',
        serverTimeMs: Date.now() + 5_000,
      });
      expect(useGameStore.getState().remoteRoom?.activeEmote?.emoteId).toBe('gg');
      useGameStore.getState().clearActiveRemoteEmote();
      expect(useGameStore.getState().remoteRoom?.activeEmote).toBeNull();

      // 6.1-D5: Winner (seat_1) forfeits during VICTORY_PROMPT -> surviving seat_2 wins with winnerForfeitedDuringPrompt
      const outcome = forfeitPlayerInState(pendingPromptState, 'seat_1', {
        map: ARCHIPELAGO_V2_MAP, balance: DEFAULT_BALANCE_CONFIG,
      })!;
      fakeSocket.emitServer({
        type: 'GAME_EVENTS',
        roomCode: 'SYNC62',
        stateVersion: 11,
        serverTimeMs: Date.now() + 5_500,
        actorId: 'seat_1',
        clientSeq: 1,
        events: outcome.events,
        nextState: outcome.nextState,
      });
      const summary = useGameStore.getState().runEndSummary;
      expect(summary?.kind).toBe('ELIMINATION_WIN');
      expect(summary?.winnerId).toBe('seat_2');
      expect(summary?.winnerForfeitedDuringPrompt).toBe(true);
      expect(summary?.runOrigin).toBe('remote');
    } finally {
      useGameStore.getState().disconnectRemoteRoom();
      useUiStore.getState().returnToLobby();
    }
  });

  it('stages remote timerMeta handover and queues back-to-back timed GAME_EVENTS cleanly (M4 + Phase 4.3)', () => {
    vi.useFakeTimers();
    const baseState = createInitialGameState(
      {
        seed: 'remote-staged-timer',
        humanName: '领主甲',
        seats: [
          { id: 'seat_1', name: '领主甲', isHuman: true },
          { id: 'seat_2', name: '领主乙', isHuman: true },
        ],
        ruleProfile: 'multiplayer-symmetric',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
        bountiesEnabled: true,
      },
      { map: ARCHIPELAGO_V2_MAP, balance: DEFAULT_BALANCE_CONFIG },
    );

    const fakeSocket = new FakeSocket();
    const joinResult: RoomJoinResult = {
      roomCode: 'TMR429',
      seatId: 'seat_1',
      playerId: 'seat_1',
      sessionToken: 'tok_tmr429',
      wsPath: '/ws/rooms/TMR429?token=tok_tmr429',
      invitePath: '/?room=TMR429',
      snapshot: {
        roomCode: 'TMR429',
        phase: 'PLAYING',
        hostSeatId: 'seat_1',
        maxSeats: 6,
        seats: [
          {
            seatId: 'seat_1',
            playerId: 'seat_1',
            displayName: '领主甲',
            isAi: false,
            aiProfileId: null,
            connected: true,
            autopilot: false,
            ready: true,
          },
          {
            seatId: 'seat_2',
            playerId: 'seat_2',
            displayName: '领主乙',
            isAi: false,
            aiProfileId: null,
            connected: true,
            autopilot: false,
            ready: true,
          },
        ],
        config: { ...DEFAULT_ROOM_CONFIG, turnDurationSec: 30, aiFillProfiles: [] },
        stateVersion: 1,
        serverTimeMs: 10_000,
        turnDeadlineMs: 40_000,
        timerOwnerId: 'seat_1',
        turnDurationSec: 30,
        gameState: baseState as never,
      },
    };

    try {
      useGameStore.getState().connectRemoteRoom(joinResult, {
        createWebSocket: () => fakeSocket,
      });
      fakeSocket.open();

      const stateAfterBatch1 = {
        ...baseState,
        players: {
          ...baseState.players,
          seat_1: {
            ...baseState.players.seat_1!,
            talents: ['expedition_dividend' as const],
          },
        },
      };
      const stateAfterBatch2 = {
        ...stateAfterBatch1,
        activePlayerId: 'seat_2',
        activePlayerIndex: 1,
        nodes: {
          ...stateAfterBatch1.nodes,
          harbor_02: {
            ...stateAfterBatch1.nodes.harbor_02!,
            ownerId: 'seat_1',
            level: 1,
          },
        },
      };

      // Batch 1 (500ms talent:unlocked) carries next timer owner seat_2
      fakeSocket.emitServer({
        type: 'GAME_EVENTS',
        roomCode: 'TMR429',
        stateVersion: 2,
        serverTimeMs: 11_000,
        turnDeadlineMs: 41_000,
        timerOwnerId: 'seat_2',
        turnDurationSec: 30,
        actorId: 'seat_1',
        clientSeq: 1,
        events: [{ type: 'talent:unlocked', playerId: 'seat_1', talentId: 'expedition_dividend', crystalPaid: 1 }],
        nextState: stateAfterBatch1,
      });

      // Immediately after Batch 1 arrives: stateVersion updated, but timerOwnerId MUST NOT spoil seat_2 yet!
      expect(useGameStore.getState().remoteRoom?.stateVersion).toBe(2);
      expect(useGameStore.getState().remoteRoom?.timerOwnerId).toBe('seat_1');
      expect(useGameStore.getState().isPlaybackBusy).toBe(true);

      // Batch 2 (500ms property:bought) arrives mid-flight while Batch 1 is still playing
      fakeSocket.emitServer({
        type: 'GAME_EVENTS',
        roomCode: 'TMR429',
        stateVersion: 3,
        serverTimeMs: 11_200,
        turnDeadlineMs: 45_000,
        timerOwnerId: 'seat_2',
        turnDurationSec: 30,
        actorId: 'seat_1',
        clientSeq: 2,
        events: [{ type: 'property:bought', playerId: 'seat_1', nodeId: 'harbor_02', pricePaid: 200 }],
        nextState: stateAfterBatch2,
      });
      expect(useGameStore.getState().remoteRoom?.stateVersion).toBe(3);
      // Batch 2's harbor_02 purchase has not started yet
      expect(useGameStore.getState().gameState.nodes.harbor_02?.ownerId).toBeNull();

      // Advance 500ms -> Batch 1 finishes, Batch 2 starts and projects harbor_02 ownership
      vi.advanceTimersByTime(500);
      expect(useGameStore.getState().isPlaybackBusy).toBe(true);
      expect(useGameStore.getState().gameState.nodes.harbor_02?.ownerId).toBe('seat_1');

      // Advance another 500ms -> Batch 2 finishes, playback idle, final timerMeta & activePlayerId aligned
      vi.advanceTimersByTime(500);
      expect(useGameStore.getState().isPlaybackBusy).toBe(false);
      expect(useGameStore.getState().gameState.activePlayerId).toBe('seat_2');
      expect(useGameStore.getState().remoteRoom?.timerOwnerId).toBe('seat_2');
      expect(useGameStore.getState().remoteRoom?.turnDeadlineMs).toBe(45_000);

      // AI 事件先到，同版本的真人计时快照在播演收尾之前到达。
      fakeSocket.emitServer({
        type: 'GAME_EVENTS', roomCode: 'TMR429', stateVersion: 4, serverTimeMs: 12_000,
        turnDeadlineMs: null, timerOwnerId: null, turnDurationSec: 30,
        actorId: 'seat_2', clientSeq: 1, nextState: stateAfterBatch2,
        events: [{ type: 'dice:rolled', playerId: 'seat_2', values: [2], total: 2 }],
      });
      expect(useGameStore.getState().isPlaybackBusy).toBe(true);
      fakeSocket.emitServer({
        type: 'ROOM_SNAPSHOT', serverTimeMs: 12_001,
        snapshot: { ...joinResult.snapshot, stateVersion: 4, gameState: null,
          turnDeadlineMs: 42_001, timerOwnerId: 'seat_2' },
      });
      vi.advanceTimersByTime(500);
      expect(useGameStore.getState().isPlaybackBusy).toBe(false);
      expect(useGameStore.getState().remoteRoom?.timerOwnerId).toBe('seat_2');
      expect(useGameStore.getState().remoteRoom?.turnDeadlineMs).toBe(42_001);
    } finally {
      useGameStore.getState().disconnectRemoteRoom();
      useUiStore.getState().returnToLobby();
      vi.useRealTimers();
    }
  });
});
