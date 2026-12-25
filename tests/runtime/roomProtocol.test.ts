import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import { createInitialGameState } from '../../src/engine/state.ts';
import {
  ClientWsMessageSchema,
  CreateRoomRequestSchema,
  DEFAULT_ROOM_CONFIG,
  DEFAULT_TURN_DURATION_SEC,
  GameCommandSchema,
  isValidRoomCode,
  JoinRoomRequestSchema,
  normalizeRoomCode,
  normalizeRoomDisplayName,
  ReconnectRoomRequestSchema,
  ROOM_EMOTE_IDS,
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

  it('validates Story 6.2 turnDurationSec bounds, Unicode code-point display names, upper bounds, and emote schemas', () => {
    // turnDurationSec defaults to 0 (unlimited) when omitted and allows 0 or 30..45 integer bounds
    const withoutTimer = RoomConfigSchema.safeParse({
      victoryMode: 'dual',
      cashGoal: 15000,
      pressureMode: 'standard',
      bountiesEnabled: true,
      aiFillProfiles: ['crimson'],
    });
    expect(withoutTimer.success).toBe(true);
    if (withoutTimer.success) {
      expect(withoutTimer.data.turnDurationSec).toBe(DEFAULT_TURN_DURATION_SEC);
      expect(withoutTimer.data.turnDurationSec).toBe(0);
    }
    expect(
      RoomConfigSchema.safeParse({ ...DEFAULT_ROOM_CONFIG, turnDurationSec: 0 }).success,
    ).toBe(true);
    expect(
      RoomConfigSchema.safeParse({ ...DEFAULT_ROOM_CONFIG, turnDurationSec: 1 }).success,
    ).toBe(false);
    expect(
      RoomConfigSchema.safeParse({ ...DEFAULT_ROOM_CONFIG, turnDurationSec: 29 }).success,
    ).toBe(false);
    expect(
      RoomConfigSchema.safeParse({ ...DEFAULT_ROOM_CONFIG, turnDurationSec: 46 }).success,
    ).toBe(false);
    expect(
      RoomConfigSchema.safeParse({ ...DEFAULT_ROOM_CONFIG, turnDurationSec: 35 }).success,
    ).toBe(true);

    // 6.1-D2: Unicode code-point display name length (16 non-BMP astral characters = 32 UTF-16 code units, 16 code points)
    const sixteenAstral = '𠀀'.repeat(16);
    const seventeenAstral = '𠀀'.repeat(17);
    expect(normalizeRoomDisplayName(seventeenAstral)).toBe(sixteenAstral);
    expect(JoinRoomRequestSchema.safeParse({ displayName: sixteenAstral }).success).toBe(true);
    expect(JoinRoomRequestSchema.safeParse({ displayName: seventeenAstral }).success).toBe(false);

    // 6.1-D2: RESOLVE_DEBT node array max(72) & clientSeq max(MAX_SAFE_INTEGER)
    expect(
      GameCommandSchema.safeParse({
        type: 'RESOLVE_DEBT',
        actorId: 'seat_1',
        clientSeq: 1,
        sellTimber: 0,
        sellCrystal: 0,
        mortgageNodeIds: Array.from({ length: 73 }, (_, i) => `n_${i}`),
      }).success,
    ).toBe(false);
    expect(
      GameCommandSchema.safeParse({
        type: 'ROLL_DICE',
        actorId: 'seat_1',
        clientSeq: Number.MAX_SAFE_INTEGER + 1,
      }).success,
    ).toBe(false);

    // Story 6.2 reconnect, manual resume & fixed emote whitelist
    expect(ReconnectRoomRequestSchema.safeParse({ sessionToken: 'tok_12345678' }).success).toBe(true);
    expect(ClientWsMessageSchema.safeParse({ type: 'ROOM_RESUME_MANUAL' }).success).toBe(true);
    expect(
      ClientWsMessageSchema.safeParse({ type: 'ROOM_EMOTE', emoteId: ROOM_EMOTE_IDS[0] }).success,
    ).toBe(true);
    expect(
      ClientWsMessageSchema.safeParse({ type: 'ROOM_EMOTE', emoteId: 'free_text_hack' }).success,
    ).toBe(false);
    expect(
      ServerWsMessageSchema.safeParse({
        type: 'ROOM_EMOTE_BROADCAST',
        seatId: 'seat_1',
        playerId: 'seat_1',
        displayName: '领主',
        emoteId: 'nice_move',
        serverTimeMs: 1700000001000,
      }).success,
    ).toBe(true);
  });

  it('validates Story 6.3 RoomConfigSchema multi-theme mapId and procedural mapSeed constraints', () => {
    // Legacy config without mapId/mapSeed defaults safely to archipelago_v2 + ''
    const parsedLegacy = RoomConfigSchema.parse({
      victoryMode: 'dual',
      cashGoal: 15000,
      pressureMode: 'standard',
      bountiesEnabled: true,
      aiFillProfiles: ['crimson'],
    });
    expect(parsedLegacy.mapId).toBe('archipelago_v2');
    expect(parsedLegacy.mapSeed).toBe('');

    // Preset maps and trimmed procedural seed pass
    for (const preset of ['archipelago_v2', 'twin_rings_v1', 'crescent_rift_v1'] as const) {
      expect(
        RoomConfigSchema.safeParse({ ...DEFAULT_ROOM_CONFIG, mapId: preset, mapSeed: '' }).success,
      ).toBe(true);
    }
    const trimmedProc = RoomConfigSchema.parse({
      ...DEFAULT_ROOM_CONFIG,
      mapId: 'procedural',
      mapSeed: '  star-rift-63  ',
    });
    expect(trimmedProc.mapId).toBe('procedural');
    expect(trimmedProc.mapSeed).toBe('star-rift-63');

    // Unknown mapId and oversized mapSeed (> 32 characters) are rejected
    expect(
      RoomConfigSchema.safeParse({ ...DEFAULT_ROOM_CONFIG, mapId: 'unknown_map' }).success,
    ).toBe(false);
    expect(
      RoomConfigSchema.safeParse({
        ...DEFAULT_ROOM_CONFIG,
        mapId: 'procedural',
        mapSeed: 'a'.repeat(33),
      }).success,
    ).toBe(false);
    expect(
      RoomConfigSchema.safeParse({
        ...DEFAULT_ROOM_CONFIG,
        mapId: 'procedural',
        mapSeed: '𠀀'.repeat(33),
      }).success,
    ).toBe(false);
  });
});
