import { COMMISSION_CHOICES, VOYAGE_MODES } from '../config/voyage.ts';
import { z } from '../utils/zod.ts';
import { AI_PROFILE_ORDER } from '../config/aiProfiles.ts';
import { DEFAULT_BALANCE_CONFIG } from '../config/balance.ts';
import {
  DEFAULT_MAP_ID,
  MAP_IDS,
  MAX_MAP_SEED_LENGTH,
  type MapId,
} from '../config/mapRegistry.ts';
import type { GameCommand } from '../engine/commands.ts';
import type { DomainEvent } from '../engine/events.ts';
import { GameStateSchema } from '../storage/schemas.ts';
import type { AtlasIconId } from '../types/icons.ts';
import {
  ITEM_IDS,
  MARKET_RESOURCES,
  type AiProfileId,
  type CashGoalPreset,
  type ItemId,
  type MarketResource,
  type PressureMode,
  type TalentId,
  type VictoryMode,
} from '../types/ids.ts';

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' as const;
export const ROOM_CODE_LENGTH = 6 as const;
export const MIN_ROOM_SEATS = 2 as const;
export const MAX_ROOM_SEATS = 6 as const;
export const MAX_ROOM_DISPLAY_NAME_LENGTH = 16 as const;
export const TURN_DURATION_PRESETS = [30, 35, 40, 45] as const;
export const MIN_TURN_DURATION_SEC = 30 as const;
export const MAX_TURN_DURATION_SEC = 45 as const;
/** 0 代表不限时（默认不做超时限制，永久等待玩家操作） */
export const DEFAULT_TURN_DURATION_SEC = 0 as const;

export const ROOM_EMOTE_COOLDOWN_MS = 4_000;
export const ROOM_EMOTE_IDS = [
  'hurry_up',
  'nice_move',
  'watch_out',
  'bridge_oops',
  'gg',
  'brb',
] as const;
export type RoomEmoteId = (typeof ROOM_EMOTE_IDS)[number];
export const RoomEmoteIdSchema = z.enum(ROOM_EMOTE_IDS);

export interface RoomEmoteDefinition {
  readonly id: RoomEmoteId;
  readonly label: string;
  readonly iconId: AtlasIconId;
}

export const ROOM_EMOTE_CATALOG: Record<RoomEmoteId, RoomEmoteDefinition> = Object.freeze({
  hurry_up: { id: 'hurry_up', label: '该你掷骰啦', iconId: 'item_double_dice' },
  nice_move: { id: 'nice_move', label: '好棋！', iconId: 'badge_star' },
  watch_out: { id: 'watch_out', label: '小心过路费', iconId: 'badge_danger_toll' },
  bridge_oops: { id: 'bridge_oops', label: '桥断啦！', iconId: 'item_bridge_decree' },
  gg: { id: 'gg', label: '承让承让', iconId: 'badge_vault' },
  brb: { id: 'brb', label: '稍等一下', iconId: 'badge_shield' },
});

const ROOM_CODE_REGEX = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

export function normalizeRoomCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s-]+/g, '');
}

export function isValidRoomCode(raw: string): boolean {
  return ROOM_CODE_REGEX.test(normalizeRoomCode(raw));
}

export function normalizeRoomDisplayName(raw: string, fallback: string = '领主'): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (trimmed.length === 0) {
    return fallback;
  }
  return Array.from(trimmed).slice(0, MAX_ROOM_DISPLAY_NAME_LENGTH).join('');
}

const AiProfileIdSchema = z.enum([...AI_PROFILE_ORDER] as [AiProfileId, ...AiProfileId[]]);
const ItemIdSchema = z.enum([...ITEM_IDS] as [ItemId, ...ItemId[]]);
const MarketResourceSchema = z.enum([...MARKET_RESOURCES] as [MarketResource, ...MarketResource[]]);
const TalentIdSchema = z.enum([
  'expedition_dividend',
  'synergy_network',
  'endless_granary',
  'wild_exploration',
  'black_market_vip',
  'island_sovereignty',
  'opportunist_hand',
  'iron_defense',
  'master_of_fate',
] satisfies readonly TalentId[]);

const VictoryModeSchema = z.enum(['dual', 'elimination', 'sandbox'] satisfies readonly VictoryMode[]);
const PressureModeSchema = z.enum(['standard', 'relaxed'] satisfies readonly PressureMode[]);
const CashGoalPresetSchema = z.union([
  z.literal(10000),
  z.literal(15000),
  z.literal(25000),
]) satisfies z.ZodType<CashGoalPreset>;
const MapIdSchema = z.enum([...MAP_IDS] as [MapId, ...MapId[]]);
const TurnDurationSecSchema = z.union([
  z.literal(0),
  z.number().int().min(MIN_TURN_DURATION_SEC).max(MAX_TURN_DURATION_SEC),
]);

export const RoomConfigSchema = z
  .object({
    victoryMode: VictoryModeSchema,
    cashGoal: CashGoalPresetSchema,
    pressureMode: PressureModeSchema,
    bountiesEnabled: z.boolean(),
    voyage: z.enum(VOYAGE_MODES).optional(),
    turnDurationSec: TurnDurationSecSchema.default(DEFAULT_TURN_DURATION_SEC),
    mapId: MapIdSchema.default(DEFAULT_MAP_ID),
    mapSeed: z.string().trim().max(MAX_MAP_SEED_LENGTH).default(''),
    aiFillProfiles: z.array(AiProfileIdSchema).max(MAX_ROOM_SEATS - 1),
  })
  .superRefine((cfg, ctx) => {
    const seen = new Set<AiProfileId>();
    for (const id of cfg.aiFillProfiles) {
      if (seen.has(id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['aiFillProfiles'],
          message: `duplicate aiProfileId "${id}"`,
        });
      }
      seen.add(id);
    }
  });

export type RoomConfig = z.infer<typeof RoomConfigSchema>;

export const DEFAULT_ROOM_CONFIG: RoomConfig = Object.freeze<RoomConfig>({
  victoryMode: 'dual',
  cashGoal: DEFAULT_BALANCE_CONFIG.defaultCashGoal,
  pressureMode: 'standard',
  bountiesEnabled: true,
  turnDurationSec: DEFAULT_TURN_DURATION_SEC,
  mapId: DEFAULT_MAP_ID,
  mapSeed: '',
  aiFillProfiles: ['crimson', 'astral'],
});

function hasValidCodePointDisplayNameLength(value: string): boolean {
  return Array.from(value).length <= MAX_ROOM_DISPLAY_NAME_LENGTH;
}

const SeatDisplayNameSchema = z
  .string()
  .min(1)
  .refine(hasValidCodePointDisplayNameLength, {
    message: `displayName exceeds ${MAX_ROOM_DISPLAY_NAME_LENGTH} characters`,
  });

const RequestDisplayNameSchema = z
  .string()
  .trim()
  .min(1)
  .refine(hasValidCodePointDisplayNameLength, {
    message: `displayName exceeds ${MAX_ROOM_DISPLAY_NAME_LENGTH} characters`,
  });

export const RoomSeatSchema = z.object({
  seatId: z.string().min(1),
  playerId: z.string().min(1),
  displayName: SeatDisplayNameSchema,
  isAi: z.boolean(),
  aiProfileId: AiProfileIdSchema.nullable(),
  connected: z.boolean(),
  autopilot: z.boolean().default(false),
  ready: z.boolean(),
});

export type RoomSeat = z.infer<typeof RoomSeatSchema>;

export const RoomPhaseSchema = z.enum(['WAITING', 'PLAYING', 'CLOSED']);
export type RoomPhase = z.infer<typeof RoomPhaseSchema>;

export const RoomLobbySnapshotSchema = z.object({
  roomCode: z.string().regex(ROOM_CODE_REGEX),
  phase: RoomPhaseSchema,
  hostSeatId: z.string().min(1),
  maxSeats: z.number().int().min(MIN_ROOM_SEATS).max(MAX_ROOM_SEATS),
  seats: z.array(RoomSeatSchema).min(1).max(MAX_ROOM_SEATS),
  config: RoomConfigSchema,
  stateVersion: z.number().int().min(0),
  serverTimeMs: z.number().int().min(0),
  turnDeadlineMs: z.number().int().min(0).nullable().optional(),
  timerOwnerId: z.string().min(1).nullable().optional(),
  turnDurationSec: TurnDurationSecSchema.optional(),
  gameState: GameStateSchema.nullable(),
});

export type RoomLobbySnapshot = z.infer<typeof RoomLobbySnapshotSchema>;

export const CreateRoomRequestSchema = z.object({
  displayName: RequestDisplayNameSchema,
  config: RoomConfigSchema.optional(),
});
export type CreateRoomRequest = z.infer<typeof CreateRoomRequestSchema>;

export const JoinRoomRequestSchema = z.object({
  displayName: RequestDisplayNameSchema,
});
export type JoinRoomRequest = z.infer<typeof JoinRoomRequestSchema>;

export const ReconnectRoomRequestSchema = z.object({
  sessionToken: z.string().min(8).max(256),
});
export type ReconnectRoomRequest = z.infer<typeof ReconnectRoomRequestSchema>;

export const RoomJoinResultSchema = z.object({
  roomCode: z.string().regex(ROOM_CODE_REGEX),
  seatId: z.string().min(1),
  playerId: z.string().min(1),
  sessionToken: z.string().min(8),
  wsPath: z.string().min(1),
  invitePath: z.string().min(1),
  snapshot: RoomLobbySnapshotSchema,
});
export type RoomJoinResult = z.infer<typeof RoomJoinResultSchema>;

const CommandBaseShape = {
  actorId: z.string().min(1),
  clientSeq: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
};

const BlackMarketStallActionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('BUY_OFFER'), index: z.number().int().min(0) }),
  z.object({ kind: z.literal('BLIND_BOX') }),
  z.object({ kind: z.literal('SKIP') }),
]);

export const GameCommandSchema = z.discriminatedUnion('type', [
  z.object({ ...CommandBaseShape, type: z.literal('SET_COMMISSION_REWARD'), reward: z.enum(COMMISSION_CHOICES) }),
  z.object({ ...CommandBaseShape, type: z.literal('ROLL_DICE') }),
  z.object({ ...CommandBaseShape, type: z.literal('CHOOSE_JUNCTION'), nextNodeId: z.string().min(1) }),
  z.object({
    ...CommandBaseShape,
    type: z.literal('RESOLVE_FIRST_DISCOVERY'),
    choice: z.enum(['GOLD', 'MATERIALS', 'ITEM']),
  }),
  z.object({ ...CommandBaseShape, type: z.literal('RESOLVE_PORTAL_CHOICE'), warp: z.boolean() }),
  z.object({
    ...CommandBaseShape,
    type: z.literal('RESOLVE_BLACK_MARKET_STALL'),
    action: BlackMarketStallActionSchema,
  }),
  z.object({
    ...CommandBaseShape,
    type: z.literal('RESOLVE_MYSTERY_CHOICE'),
    choice: z.enum(['SAFE', 'RISKY']),
  }),
  z.object({ ...CommandBaseShape, type: z.literal('BUY_PROPERTY'), nodeId: z.string().min(1) }),
  z.object({
    ...CommandBaseShape,
    type: z.literal('UPGRADE_PROPERTY'),
    nodeId: z.string().min(1),
    isRemote: z.boolean(),
  }),
  z.object({ ...CommandBaseShape, type: z.literal('RESOLVE_SHIELD_CHOICE'), useShield: z.boolean() }),
  z.object({ ...CommandBaseShape, type: z.literal('HOSTILE_BUYOUT'), nodeId: z.string().min(1) }),
  z.object({ ...CommandBaseShape, type: z.literal('MORTGAGE_PROPERTY'), nodeId: z.string().min(1) }),
  z.object({ ...CommandBaseShape, type: z.literal('SELL_PROPERTY'), nodeId: z.string().min(1) }),
  z.object({
    ...CommandBaseShape,
    type: z.literal('LIQUIDATE_RESOURCE'),
    resource: MarketResourceSchema,
    quantity: z.number().int().min(1),
  }),
  z.object({ ...CommandBaseShape, type: z.literal('REDEEM_PROPERTY'), nodeId: z.string().min(1) }),
  z.object({
    ...CommandBaseShape,
    type: z.literal('RESOLVE_DEBT'),
    sellTimber: z.number().int().min(0),
    sellCrystal: z.number().int().min(0),
    mortgageNodeIds: z.array(z.string().min(1)).max(72),
    sellNodeIds: z.array(z.string().min(1)).max(72).optional(),
    declareBankrupt: z.boolean().optional(),
  }),
  z.object({ ...CommandBaseShape, type: z.literal('RESOLVE_VICTORY_PROMPT'), enterEndless: z.boolean() }),
  z.object({ ...CommandBaseShape, type: z.literal('SKIP_TILE_ACTION') }),
  z.object({
    ...CommandBaseShape,
    type: z.literal('TRADE_MARKET'),
    resource: MarketResourceSchema,
    side: z.enum(['BUY', 'SELL']),
    quantity: z.number().int().min(1),
  }),
  z.object({ ...CommandBaseShape, type: z.literal('USE_MARKET_MANIPULATOR') }),
  z.object({
    ...CommandBaseShape,
    type: z.literal('USE_ITEM'),
    itemId: ItemIdSchema,
    targetNodeId: z.string().min(1).optional(),
    bridgeId: z.string().min(1).optional(),
    diceValue: z.number().int().min(1).max(6).optional(),
  }),
  z.object({
    ...CommandBaseShape,
    type: z.literal('RESOLVE_TERRAFORM_CHOICE'),
    terrain: z.enum(['gold', 'timber', 'crystal', 'swamp']),
  }),
  z.object({ ...CommandBaseShape, type: z.literal('RESOLVE_ROBOT_DUEL') }),
  z.object({
    ...CommandBaseShape,
    type: z.literal('RESOLVE_ITEM_OVERFLOW'),
    replaceIndex: z.number().int().min(0).nullable(),
  }),
  z.object({ ...CommandBaseShape, type: z.literal('UNLOCK_TALENT'), talentId: TalentIdSchema }),
  z.object({
    ...CommandBaseShape,
    type: z.literal('RESOLVE_LV4_EVOLUTION'),
    branch: z.enum(['fortress', 'wonder']).optional(),
    cancel: z.boolean().optional(),
  }),
  z.object({ ...CommandBaseShape, type: z.literal('END_TURN') }),
]);

type DeepReadonly<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends readonly (infer U)[]
    ? readonly DeepReadonly<U>[]
    : T extends object
      ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
      : T;
type AssertAssignable<Expected, _Actual extends Expected> = true;
type _AssertSchemaToEngine = AssertAssignable<GameCommand, z.infer<typeof GameCommandSchema>>;
type _AssertEngineToSchema = AssertAssignable<
  DeepReadonly<z.infer<typeof GameCommandSchema>>,
  GameCommand
>;
type _AssertGameCommandSchemaAligns = _AssertSchemaToEngine & _AssertEngineToSchema;
const _commandSchemaGuardOk: _AssertGameCommandSchemaAligns = true;
void _commandSchemaGuardOk;

export const ClientWsMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('ROOM_UPDATE_CONFIG'),
    sessionToken: z.string().min(1).optional(),
    config: RoomConfigSchema,
  }),
  z.object({
    type: z.literal('ROOM_START_GAME'),
    sessionToken: z.string().min(1).optional(),
  }),
  z.object({
    type: z.literal('GAME_COMMAND'),
    sessionToken: z.string().min(1).optional(),
    command: GameCommandSchema,
  }),
  z.object({
    type: z.literal('ROOM_RESUME_MANUAL'),
    sessionToken: z.string().min(1).optional(),
  }),
  z.object({
    type: z.literal('ROOM_EMOTE'),
    sessionToken: z.string().min(1).optional(),
    nodeId: z.string().min(1).max(128).optional(),
    emoteId: RoomEmoteIdSchema,
  }),
  z.object({
    type: z.literal('ROOM_LEAVE'),
    waitingOnly: z.boolean().optional(),
    sessionToken: z.string().min(1).optional(),
  }),
]);

export type ClientWsMessage = z.infer<typeof ClientWsMessageSchema>;

export const ProtocolErrorSchema = z.object({
  code: z.string().min(1),
  messageKey: z.string().min(1),
  params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});

export const DomainEventPayloadSchema = z
  .object({
    type: z.string().min(1),
  })
  .passthrough();

export const ServerWsMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('ROOM_LEFT'),
    roomCode: z.string().regex(ROOM_CODE_REGEX),
    seatId: z.string().min(1),
  }),
  z.object({
    type: z.literal('ROOM_SNAPSHOT'),
    snapshot: RoomLobbySnapshotSchema,
    serverTimeMs: z.number().int().min(0),
  }),
  z.object({
    type: z.literal('GAME_SYNC'),
    roomCode: z.string().regex(ROOM_CODE_REGEX),
    stateVersion: z.number().int().min(0),
    serverTimeMs: z.number().int().min(0),
    turnDeadlineMs: z.number().int().min(0).nullable().optional(),
    timerOwnerId: z.string().min(1).nullable().optional(),
    turnDurationSec: TurnDurationSecSchema.optional(),
    state: GameStateSchema,
  }),
  z.object({
    type: z.literal('GAME_EVENTS'),
    roomCode: z.string().regex(ROOM_CODE_REGEX),
    stateVersion: z.number().int().min(0),
    serverTimeMs: z.number().int().min(0),
    actorId: z.string().min(1),
    clientSeq: z.number().int().min(1),
    isAutopilot: z.boolean().optional(),
    turnDeadlineMs: z.number().int().min(0).nullable().optional(),
    timerOwnerId: z.string().min(1).nullable().optional(),
    turnDurationSec: TurnDurationSecSchema.optional(),
    events: z.array(DomainEventPayloadSchema),
    nextState: GameStateSchema,
  }),
  z.object({
    type: z.literal('ROOM_EMOTE_BROADCAST'),
    seatId: z.string().min(1),
    playerId: z.string().min(1),
    displayName: z.string().min(1),
    nodeId: z.string().min(1).max(128).optional(),
    emoteId: RoomEmoteIdSchema,
    serverTimeMs: z.number().int().min(0),
  }),
  z.object({
    type: z.literal('COMMAND_REJECTED'),
    clientSeq: z.number().int().min(0).optional(),
    error: ProtocolErrorSchema,
    serverTimeMs: z.number().int().min(0),
  }),
  z.object({
    type: z.literal('ROOM_ERROR'),
    code: z.string().min(1),
    message: z.string().min(1),
    serverTimeMs: z.number().int().min(0),
  }),
]);

export type ServerWsMessage = z.infer<typeof ServerWsMessageSchema>;

export type RoomServerEventsPayload = {
  readonly roomCode: string;
  readonly stateVersion: number;
  readonly serverTimeMs: number;
  readonly actorId: string;
  readonly clientSeq: number;
  readonly isAutopilot?: boolean;
  readonly turnDeadlineMs?: number | null;
  readonly timerOwnerId?: string | null;
  readonly turnDurationSec?: number;
  readonly events: readonly DomainEvent[];
  readonly nextState: z.infer<typeof GameStateSchema>;
};
