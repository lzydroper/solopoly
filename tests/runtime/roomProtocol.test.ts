import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import { createInitialGameState } from '../../src/engine/state.ts';
import {
  ClientWsMessageSchema,
  CreateRoomRequestSchema,
  DEFAULT_ROOM_CONFIG,
  GameCommandSchema,
  isValidRoomCode,
  JoinRoomRequestSchema,
  normalizeRoomCode,
  RoomConfigSchema,
  RoomLobbySnapshotSchema,
  ServerWsMessageSchema,
} from '../../src/runtime/roomProtocol.ts';

describe('roomProtocol schemas & room code helpers', () => {
  it('normalizes and validates 6-char room codes excluding ambiguous 0/O/1/I', () => {
    expect(normalizeRoomCode(' ab-c2 3d ')).toBe('ABC23D');
    expect(isValidRoomCode('ABC23D')).toBe(true);
    expect(isValidRoomCode('hk9-w2m')).toBe(true);

    // Ambiguous characters 0/O/1/I and invalid lengths MUST be rejected
    expect(isValidRoomCode('ABC012')).toBe(false);
    expect(isValidRoomCode('ABCO23')).toBe(false);
    expect(isValidRoomCode('ABC123')).toBe(false);
    expect(isValidRoomCode('ABCI23')).toBe(false);
    expect(isValidRoomCode('ABC23')).toBe(false);
    expect(isValidRoomCode('ABC2345')).toBe(false);
  });

  it('validates RoomConfigSchema and rejects duplicate AI fill profiles', () => {
    expect(RoomConfigSchema.safeParse(DEFAULT_ROOM_CONFIG).success).toBe(true);

    const dup = RoomConfigSchema.safeParse({
      ...DEFAULT_ROOM_CONFIG,
      aiFillProfiles: ['crimson', 'crimson'],
    });
    expect(dup.success).toBe(false);

    const tooManyAi = RoomConfigSchema.safeParse({
      ...DEFAULT_ROOM_CONFIG,
      aiFillProfiles: ['crimson', 'astral', 'emerald', 'abyss', 'azure', 'crimson'],
    });
    expect(tooManyAi.success).toBe(false);
  });

  it('validates create/join requests and GameCommandSchema variants', () => {
    expect(
      CreateRoomRequestSchema.safeParse({
        displayName: '  阿明  ',
        config: DEFAULT_ROOM_CONFIG,
      }).success,
    ).toBe(true);
    expect(CreateRoomRequestSchema.safeParse({ displayName: '   ' }).success).toBe(false);
    expect(JoinRoomRequestSchema.safeParse({ displayName: '小美' }).success).toBe(true);

    expect(
      GameCommandSchema.safeParse({ type: 'ROLL_DICE', actorId: 'seat_1', clientSeq: 1 }).success,
    ).toBe(true);
    expect(
      GameCommandSchema.safeParse({
        type: 'USE_ITEM',
        actorId: 'seat_1',
        clientSeq: 2,
        itemId: 'remote_dice',
        diceValue: 6,
      }).success,
    ).toBe(true);
    expect(
      GameCommandSchema.safeParse({
        type: 'ROLL_DICE',
        actorId: 'seat_1',
        clientSeq: 0,
      }).success,
    ).toBe(false);
  });

  it('validates ClientWsMessageSchema and ServerWsMessageSchema envelopes', () => {
    const startMsg = ClientWsMessageSchema.safeParse({
      type: 'ROOM_START_GAME',
      sessionToken: 'tok_12345678',
    });
    expect(startMsg.success).toBe(true);

    const gameCmdMsg = ClientWsMessageSchema.safeParse({
      type: 'GAME_COMMAND',
      sessionToken: 'tok_12345678',
      command: { type: 'END_TURN', actorId: 'seat_1', clientSeq: 3 },
    });
    expect(gameCmdMsg.success).toBe(true);

    const state = createInitialGameState(
      {
        seed: 'proto-test',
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

    const snapshotParse = RoomLobbySnapshotSchema.safeParse({
      roomCode: 'HK9W2M',
      phase: 'PLAYING',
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
      stateVersion: 1,
      serverTimeMs: 1700000000000,
      gameState: state,
    });
    expect(snapshotParse.success).toBe(true);

    const serverEventsMsg = ServerWsMessageSchema.safeParse({
      type: 'GAME_EVENTS',
      roomCode: 'HK9W2M',
      stateVersion: 2,
      serverTimeMs: 1700000000500,
      actorId: 'seat_1',
      clientSeq: 1,
      events: [{ type: 'dice:rolled', playerId: 'seat_1', values: [4], total: 4 }],
      nextState: state,
    });
    expect(serverEventsMsg.success).toBe(true);
  });
});
