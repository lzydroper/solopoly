import { validTide } from '../engine/voyage.ts';
import { COMMISSION_CHOICES, VOYAGE_MODES } from '../config/voyage.ts';
import { z } from '../utils/zod.ts';
import { SAVE_SCHEMA_VERSION } from '../config/constants.ts';
import { MAP_IDS, MAX_MAP_SEED_LENGTH, type MapId } from '../config/mapRegistry.ts';
import type { EvolutionBranch, GameState } from '../engine/state.ts';
import {
  ITEM_IDS,
  MYSTERY_EVENT_IDS,
  type BountyId,
  type EventId,
  type IslandId,
  type ItemId,
  type PressureMode,
  type RelicId,
  type RuleProfile,
  type TalentId,
  type TerrainId,
  type VictoryMode,
  type WeatherId,
} from '../types/ids.ts';

const IslandIdSchema = z.enum([
  'harbor',
  'glacier',
  'peninsula',
  'lava',
  'reef',
  'peak',
] satisfies readonly IslandId[]);

const TerrainIdSchema = z.enum([
  'start',
  'checkpoint',
  'gold',
  'timber',
  'crystal',
  'swamp',
  'compound',
  'supply',
  'relic',
  'market',
  'mystery',
  'portal',
  'hazard',
] satisfies readonly TerrainId[]);

const ItemIdSchema = z.enum([...ITEM_IDS] as [ItemId, ...ItemId[]]);

const RelicIdSchema = z.enum([
  'golden_abacus',
  'astral_prism',
  'junction_compass',
  'titan_wrench',
  'hoard_magnet',
  'emerald_seed',
  'lord_tax_seal',
  'dimension_satchel',
  'leyline_core',
  'fate_twin_dice',
] satisfies readonly RelicId[]);

const WeatherIdSchema = z.enum([
  'clear',
  'crystal_tide',
  'bountiful',
  'storm_market',
] satisfies readonly WeatherId[]);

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

const BountyIdSchema = z.enum([
  'bounty_synergy_start',
  'bounty_hostile_buyout',
  'bounty_terraform_or_bridge',
  'bounty_lv4_evolution',
  'bounty_eliminate_ai',
] satisfies readonly BountyId[]);

const EventIdSchema = z.enum([...MYSTERY_EVENT_IDS] as [EventId, ...EventId[]]);

const RuleProfileSchema = z.enum([
  'solo',
  'multiplayer-symmetric',
] satisfies readonly RuleProfile[]);

const PressureModeSchema = z.enum(['standard', 'relaxed'] satisfies readonly PressureMode[]);

const VictoryModeSchema = z.enum([
  'dual',
  'elimination',
  'sandbox',
] satisfies readonly VictoryMode[]);

const CashGoalPresetSchema = z.union([
  z.literal(10000),
  z.literal(15000),
  z.literal(25000),
]);

const MapIdSchema = z.enum([...MAP_IDS] as [MapId, ...MapId[]]);
const MapSeedSchema = z.string().max(MAX_MAP_SEED_LENGTH);

const TurnPhaseSchema = z.enum([
  'TURN_START_TAX_AND_WIN_CHECK',
  'PRE_ROLL_ACTION',
  'MOVING',
  'LANDING_SETTLEMENT',
  'POST_ROLL_ACTION',
  'GAME_OVER',
]);

const EvolutionBranchSchema = z.enum(['fortress', 'wonder'] satisfies readonly EvolutionBranch[]);

const BranchLookaheadSummarySchema = z.object({
  firstStepNodeId: z.string().min(1),
  maxDepth: z.number().int().min(0),
  reachableNodeIds: z.array(z.string().min(1)),
  checkpoints: z.array(z.string().min(1)),
  secrets: z.array(z.string().min(1)),
  buyableNodes: z.array(z.string().min(1)),
  facilities: z.array(z.string().min(1)),
  chokepoints: z.array(z.string().min(1)),
  portals: z.array(z.string().min(1)),
  hazards: z.array(z.string().min(1)),
});

const DebtResumeStepSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('AFTER_TOLL_BUYOUT'),
    nodeId: z.string().min(1),
    ownerId: z.string().min(1),
  }),
  z.object({
    kind: z.literal('AFTER_EXPEDITION_TAX'),
  }),
  z.object({
    kind: z.literal('AFTER_HAZARD'),
    nodeId: z.string().min(1),
  }),
  z.object({
    kind: z.literal('AFTER_BARRICADE_FINE'),
    nodeId: z.string().min(1),
    pendingFirstDiscovery: z.boolean(),
  }),
  z.object({
    kind: z.literal('AFTER_ROBOT_DUEL'),
    nodeId: z.string().min(1),
    remainingSteps: z.number().int().min(0),
    reversedFromNodeId: z.string().min(1).nullable(),
    robotReversalsThisMove: z.number().int().min(0),
    stoppedByBarricade: z.boolean().optional(),
    warpArrival: z.enum(['portal', 'harborSupply']).optional(),
  }),
]);

const PendingInteractionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('JUNCTION_CHOICE'),
    playerId: z.string().min(1),
    nodeId: z.string().min(1),
    remainingSteps: z.number().int().min(1),
    options: z.array(z.string().min(1)).min(1),
    lookaheads: z.record(z.string(), BranchLookaheadSummarySchema),
  }),
  z.object({
    kind: z.literal('SHIELD_CHOICE'),
    playerId: z.string().min(1),
    nodeId: z.string().min(1),
    rawToll: z.number().finite().min(0),
    shieldedToll: z.number().finite().min(0),
  }),
  z.object({
    kind: z.literal('PORTAL_CHOICE'),
    playerId: z.string().min(1),
    nodeId: z.string().min(1),
    targetNodeId: z.string().min(1),
  }),
  z.object({
    kind: z.literal('MYSTERY_CHOICE'),
    playerId: z.string().min(1),
    nodeId: z.string().min(1),
    eventId: EventIdSchema,
  }),
  z.object({
    kind: z.literal('BLACK_MARKET_STALL'),
    playerId: z.string().min(1),
    nodeId: z.string().min(1),
    offerItemIds: z.array(ItemIdSchema),
    blindBoxPrice: z.number().finite().min(0),
  }),
  z.object({
    kind: z.literal('FIRST_DISCOVERY_CHOICE'),
    playerId: z.string().min(1),
    nodeId: z.string().min(1),
  }),
  z.object({
    kind: z.literal('TERRAFORM_CHOICE'),
    playerId: z.string().min(1),
    nodeId: z.string().min(1),
  }),
  z.object({
    kind: z.literal('ROBOT_DUEL'),
    playerId: z.string().min(1),
    nodeId: z.string().min(1),
    fromNodeId: z.string().min(1),
    remainingSteps: z.number().int().min(0),
    stoppedByBarricade: z.boolean(),
    warpArrival: z.enum(['portal', 'harborSupply']).optional(),
  }),
  z.object({
    kind: z.literal('ITEM_OVERFLOW_CHOICE'),
    playerId: z.string().min(1),
    incomingItemId: ItemIdSchema,
    source: z.string(),
    resumePhase: TurnPhaseSchema,
  }),
  z.object({
    kind: z.literal('DEBT_LIQUIDATION'),
    playerId: z.string().min(1),
    creditorId: z.string().min(1).nullable(),
    amountDue: z.number().finite().min(0),
    resumeStep: DebtResumeStepSchema,
  }),
  z.object({
    kind: z.literal('TILE_ACTION'),
    playerId: z.string().min(1),
    nodeId: z.string().min(1),
    actions: z.array(z.enum(['BUY', 'HOSTILE_BUYOUT', 'FREE_UPGRADE', 'SKIP'])),
  }),
  z.object({
    kind: z.literal('LV4_EVOLUTION'),
    playerId: z.string().min(1),
    nodeId: z.string().min(1),
    isRemote: z.boolean(),
  }),
  z.object({
    kind: z.literal('VICTORY_PROMPT'),
    winnerId: z.string().min(1),
    reason: z.enum(['CASH_GOAL', 'ELIMINATION']),
  }),
]);

const PlayerStateSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  isHuman: z.boolean(),
  bankrupt: z.boolean(),
  position: z.string().min(1),
  lastNodeId: z.string().min(1).nullable(),
  cash: z.number().finite(),
  timber: z.number().finite().min(0),
  crystal: z.number().finite().min(0),
  stamps: z.array(IslandIdSchema),
  commissionReward: z.enum(COMMISSION_CHOICES).optional(),
  items: z.array(ItemIdSchema),
  relics: z.array(RelicIdSchema),
  talents: z.array(TalentIdSchema),
  completedBounties: z.array(BountyIdSchema),
  shieldStacks: z.number().int().min(0),
  vaultLevel: z.number().int().min(1),
  cumulativeSettledGold: z.number().finite().min(0),
  remoteUpgradeUsedThisTurn: z.boolean(),
  robotReversalsThisMove: z.number().int().min(0),
  activeMoveStepGoldBonus: z.number().finite().min(0),
  forcedNextNodeId: z.string().min(1).nullable(),
});

const NodeRuntimeStateSchema = z.object({
  nodeId: z.string().min(1),
  terrain: TerrainIdSchema,
  ownerId: z.string().min(1).nullable(),
  level: z.number().int().min(0).max(4),
  evolution: EvolutionBranchSchema.nullable(),
  mortgaged: z.boolean(),
  cooldownRemaining: z.number().int().min(0),
  secretDiscovered: z.boolean(),
  barricadeOwnerId: z.string().min(1).nullable(),
  rpsRobotPool: z.number().finite().min(0).nullable(),
});

const MarketPricePairSchema = z.object({
  timber: z.number().finite().min(0),
  crystal: z.number().finite().min(0),
});

const MarketSoldCountersSchema = z.object({
  timber: z.number().int().min(0),
  crystal: z.number().int().min(0),
});

export const GameStateSchema = z
  .object({
    schemaVersion: z.number().int().min(1).max(SAVE_SCHEMA_VERSION),
    turn: z.number().int().min(1),
    phase: TurnPhaseSchema,
    logbook: z.object({
      rounds: z.array(z.object({ turn: z.number().int().positive(), cash: z.array(z.number().finite()).max(6) })).max(120),
      records: z.record(z.string(), z.object({
        best: z.number().nonnegative(), bestTurn: z.number().int().nonnegative(),
        full: z.number().int().nonnegative(), lands: z.number().int().nonnegative(),
        robots: z.number().int().nonnegative(), bridges: z.number().int().nonnegative(),
        sales: z.number().nonnegative(), toll: z.number().nonnegative(), tollTurn: z.number().int().nonnegative(),
        tollRecipient: z.string().optional(),
        prize: z.number().nonnegative().optional(),
        prizeTurn: z.number().int().positive().optional(),
        firstFullTurn: z.number().int().positive().optional(),
        commissions: z.number().int().nonnegative().optional(),
        contests: z.number().int().nonnegative().optional(),
        hunts: z.number().int().nonnegative().optional(),
      })),
    }).optional(),
    huntClaimedTurn: z.number().int().positive().optional(),
    weather: WeatherIdSchema,
    rngState: z.number().finite(),
    options: z.object({
      ruleProfile: RuleProfileSchema,
      pressureMode: PressureModeSchema,
      victoryMode: VictoryModeSchema,
      cashGoal: CashGoalPresetSchema,
      endlessMode: z.boolean(),
      bountiesEnabled: z.boolean().optional(),
      voyage: z.enum(VOYAGE_MODES).optional(),
      mapId: MapIdSchema.optional(),
      mapSeed: MapSeedSchema.optional(),
    }),
    playerOrder: z.array(z.string().min(1)).min(1),
    activePlayerIndex: z.number().int().min(0),
    activePlayerId: z.string().min(1),
    players: z.record(z.string(), PlayerStateSchema),
    nodes: z.record(z.string(), NodeRuntimeStateSchema),
    bridges: z.record(z.string(), z.boolean()),
    marketBasePrices: MarketPricePairSchema,
    marketPrices: MarketPricePairSchema,
    marketSurgeTurnsRemaining: z.number().int().min(0),
    marketSoldThisRoundByPlayer: z.record(z.string(), MarketSoldCountersSchema),
    pendingInteraction: PendingInteractionSchema.nullable(),
    lastSeqByPlayer: z.record(z.string(), z.number().int().min(0)),
  })
  .superRefine((state, ctx) => {
    if (!validTide(state.bridges, state.turn, state.options.voyage)) {
      ctx.addIssue({ code: 'custom', path: ['bridges'], message: 'Tide does not match turn and voyage mode' });
    }
    if (!Object.hasOwn(state.players, state.activePlayerId)) {
      ctx.addIssue({
        code: 'custom',
        path: ['activePlayerId'],
        message: 'activePlayerId must exist in players map',
      });
    }
    if (state.activePlayerIndex >= state.playerOrder.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['activePlayerIndex'],
        message: 'activePlayerIndex out of playerOrder bounds',
      });
    } else if (state.playerOrder[state.activePlayerIndex] !== state.activePlayerId) {
      ctx.addIssue({
        code: 'custom',
        path: ['activePlayerId'],
        message: 'activePlayerId must match playerOrder[activePlayerIndex]',
      });
    }

    if (state.huntClaimedTurn !== undefined && (
      state.huntClaimedTurn > state.turn || !state.options.voyage || state.options.voyage === 'classic'
    )) {
      ctx.addIssue({ code: 'custom', path: ['huntClaimedTurn'], message: 'Invalid bounty round' });
    }
    if (state.logbook) {
      for (const [id, record] of Object.entries(state.logbook.records)) {
        const turns = [record.bestTurn, record.tollTurn, record.firstFullTurn, record.prizeTurn];
        if (
          !state.playerOrder.includes(id) ||
          (record.tollRecipient !== undefined && !state.playerOrder.includes(record.tollRecipient)) ||
          turns.some(turn => turn !== undefined && turn > state.turn)
        ) {
          ctx.addIssue({ code: 'custom', path: ['logbook', 'records', id], message: 'Invalid player record' });
        }
      }
      let previousTurn = 0;
      for (const row of state.logbook.rounds) {
        if (row.turn <= previousTurn || row.turn >= state.turn || row.cash.length !== state.playerOrder.length) {
          ctx.addIssue({ code: 'custom', path: ['logbook', 'rounds'], message: 'Invalid round snapshot' });
          break;
        }
        previousTurn = row.turn;
      }
    }
    const seenOrder = new Set<string>();
    for (const pid of state.playerOrder) {
      if (seenOrder.has(pid)) {
        ctx.addIssue({
          code: 'custom',
          path: ['playerOrder'],
          message: `duplicate playerOrder member "${pid}"`,
        });
      }
      seenOrder.add(pid);
      if (!Object.hasOwn(state.players, pid)) {
        ctx.addIssue({
          code: 'custom',
          path: ['playerOrder'],
          message: `playerOrder member "${pid}" missing from players map`,
        });
      }
    }

    if (Object.keys(state.nodes).length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['nodes'],
        message: 'nodes map cannot be empty',
      });
      return;
    }

    for (const [pid, player] of Object.entries(state.players)) {
      if (!Object.hasOwn(state.nodes, player.position)) {
        ctx.addIssue({
          code: 'custom',
          path: ['players', pid, 'position'],
          message: `player "${pid}" position "${player.position}" missing from nodes map`,
        });
      }
      if (player.lastNodeId !== null && !Object.hasOwn(state.nodes, player.lastNodeId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['players', pid, 'lastNodeId'],
          message: `player "${pid}" lastNodeId "${player.lastNodeId}" missing from nodes map`,
        });
      }
    }

    const pending = state.pendingInteraction;
    const movingChoice = pending?.kind === 'JUNCTION_CHOICE' || pending?.kind === 'ROBOT_DUEL';
    const landingChoice =
      pending?.kind === 'SHIELD_CHOICE' || pending?.kind === 'PORTAL_CHOICE' ||
      pending?.kind === 'MYSTERY_CHOICE' || pending?.kind === 'BLACK_MARKET_STALL' ||
      pending?.kind === 'FIRST_DISCOVERY_CHOICE' || pending?.kind === 'DEBT_LIQUIDATION' ||
      pending?.kind === 'TILE_ACTION';
    // 只允许能在下一个命令中恢复的状态。淘汰胜者不一定是当前行动者。
    if (
      (state.phase === 'MOVING' && !movingChoice) ||
      (movingChoice && state.phase !== 'MOVING') ||
      (state.phase === 'LANDING_SETTLEMENT' && !pending) ||
      (landingChoice && state.phase !== 'LANDING_SETTLEMENT') ||
      (state.phase === 'GAME_OVER' && pending !== null) ||
      state.phase === 'TURN_START_TAX_AND_WIN_CHECK' ||
      (pending && pending.kind !== 'VICTORY_PROMPT' && pending.playerId !== state.activePlayerId)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['pendingInteraction'],
        message: 'Pending interaction cannot resume for this phase or actor',
      });
    }
    if (pending !== null) {
      if (pending.kind === 'VICTORY_PROMPT') {
        if (!Object.hasOwn(state.players, pending.winnerId)) {
          ctx.addIssue({
            code: 'custom',
            path: ['pendingInteraction', 'winnerId'],
            message: `pendingInteraction winnerId "${pending.winnerId}" missing from players map`,
          });
        }
      } else {
        if (!Object.hasOwn(state.players, pending.playerId)) {
          ctx.addIssue({
            code: 'custom',
            path: ['pendingInteraction', 'playerId'],
            message: `pendingInteraction playerId "${pending.playerId}" missing from players map`,
          });
        }
        if ('nodeId' in pending && !Object.hasOwn(state.nodes, pending.nodeId)) {
          ctx.addIssue({
            code: 'custom',
            path: ['pendingInteraction', 'nodeId'],
            message: `pendingInteraction nodeId "${pending.nodeId}" missing from nodes map`,
          });
        }
        if (pending.kind === 'PORTAL_CHOICE' && !Object.hasOwn(state.nodes, pending.targetNodeId)) {
          ctx.addIssue({
            code: 'custom',
            path: ['pendingInteraction', 'targetNodeId'],
            message: `PORTAL_CHOICE targetNodeId "${pending.targetNodeId}" missing from nodes map`,
          });
        }
        if (pending.kind === 'JUNCTION_CHOICE') {
          for (const opt of pending.options) {
            if (!Object.hasOwn(state.nodes, opt)) {
              ctx.addIssue({
                code: 'custom',
                path: ['pendingInteraction', 'options'],
                message: `JUNCTION_CHOICE option "${opt}" missing from nodes map`,
              });
            }
          }
        }
        if (pending.kind === 'DEBT_LIQUIDATION') {
          if (pending.creditorId !== null && !Object.hasOwn(state.players, pending.creditorId)) {
            ctx.addIssue({
              code: 'custom',
              path: ['pendingInteraction', 'creditorId'],
              message: `DEBT_LIQUIDATION creditorId "${pending.creditorId}" missing from players map`,
            });
          }
          if (
            'nodeId' in pending.resumeStep &&
            !Object.hasOwn(state.nodes, pending.resumeStep.nodeId)
          ) {
            ctx.addIssue({
              code: 'custom',
              path: ['pendingInteraction', 'resumeStep', 'nodeId'],
              message: `DEBT_LIQUIDATION resumeStep nodeId "${pending.resumeStep.nodeId}" missing from nodes map`,
            });
          }
        }
      }
    }
  });

// 编译期类型守卫：若 GameState 字段演进导致 Schema 漂移，tsc --noEmit 将立即报错
type DeepReadonly<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends readonly (infer U)[]
    ? readonly DeepReadonly<U>[]
    : T extends object
      ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
      : T;
type AssertAssignable<Expected, _Actual extends Expected> = true;
type _AssertGameStateSchemaAligns = AssertAssignable<GameState, z.infer<typeof GameStateSchema>>;
type _AssertGameStateCoversSchema = AssertAssignable<
  DeepReadonly<z.infer<typeof GameStateSchema>>,
  GameState
>;
const _schemaTypeGuardsOk: readonly [
  _AssertGameStateSchemaAligns,
  _AssertGameStateCoversSchema,
] = [true, true];
void _schemaTypeGuardsOk;

export const ActiveRunSummarySchema = z.object({
  turn: z.number().int().min(1),
  humanName: z.string().min(1),
  humanCash: z.number().finite(),
  stampsCount: z.number().int().min(0),
  aliveAiCount: z.number().int().min(0),
  totalAiCount: z.number().int().min(0),
  victoryMode: VictoryModeSchema,
  cashGoal: CashGoalPresetSchema,
  pressureMode: PressureModeSchema,
  endlessMode: z.boolean(),
  hasPendingInteraction: z.boolean(),
  voyage: z.enum(VOYAGE_MODES).optional(),
  mapId: MapIdSchema.optional(),
  mapSeed: MapSeedSchema.optional(),
});

export type ActiveRunSummary = z.infer<typeof ActiveRunSummarySchema>;

export const ActiveRunRecordSchema = z.object({
  schemaVersion: z.literal(SAVE_SCHEMA_VERSION),
  savedAt: z.number().int().min(0),
  summary: ActiveRunSummarySchema,
  state: GameStateSchema,
});

export interface ActiveRunRecord {
  readonly schemaVersion: typeof SAVE_SCHEMA_VERSION;
  readonly savedAt: number;
  readonly summary: ActiveRunSummary;
  readonly state: GameState;
}

export const CareerStatsSchema = z.object({
  highestCash: z.number().finite().min(0),
  highestSingleSettlement: z.number().finite().min(0),
  fastestEliminationTurns: z.number().int().min(1).nullable(),
  totalWins: z.number().int().min(0),
  totalGamesPlayed: z.number().int().min(0),
});

export type CareerStats = z.infer<typeof CareerStatsSchema>;

export const MetaCompendiumRecordSchema = z.object({
  schemaVersion: z.literal(SAVE_SCHEMA_VERSION),
  updatedAt: z.number().int().min(0),
  unlockedItems: z.array(ItemIdSchema),
  unlockedRelics: z.array(RelicIdSchema),
  unlockedMysteries: z.array(EventIdSchema),
  unlockedEvolutions: z.array(EvolutionBranchSchema),
  unseenIds: z.array(z.string().min(1)),
  career: CareerStatsSchema,
});

export interface MetaCompendiumRecord {
  readonly schemaVersion: typeof SAVE_SCHEMA_VERSION;
  readonly updatedAt: number;
  readonly unlockedItems: readonly ItemId[];
  readonly unlockedRelics: readonly RelicId[];
  readonly unlockedMysteries: readonly EventId[];
  readonly unlockedEvolutions: readonly EvolutionBranch[];
  readonly unseenIds: readonly string[];
  readonly career: CareerStats;
}

export const UserSettingsRecordSchema = z.object({
  schemaVersion: z.literal(SAVE_SCHEMA_VERSION),
  updatedAt: z.number().int().min(0),
  bgmVolume: z.number().finite().min(0).max(1),
  sfxVolume: z.number().finite().min(0).max(1),
  muted: z.boolean(),
  bgmPaused: z.boolean(),
  bgmOrderMode: z.enum(['sequential', 'shuffle']),
  bgmTrackId: z.string().min(1).nullable(),
  reducedMotionOverride: z.boolean().nullable(),
  boardTheme: z.enum(['astral', 'parchment']),
  onboardingHintsDisabled: z.boolean(),
  dismissedHintIds: z.array(z.string().min(1)),
  hideRemoteEmotes: z.boolean().optional(),
  preferredPlayerName: z.string().trim().min(1).max(16).optional(),
});

export interface UserSettingsRecord {
  readonly schemaVersion: typeof SAVE_SCHEMA_VERSION;
  readonly updatedAt: number;
  readonly bgmVolume: number;
  readonly sfxVolume: number;
  readonly muted: boolean;
  readonly bgmPaused: boolean;
  readonly bgmOrderMode: 'sequential' | 'shuffle';
  readonly bgmTrackId: string | null;
  readonly reducedMotionOverride: boolean | null;
  readonly boardTheme: 'astral' | 'parchment';
  readonly onboardingHintsDisabled: boolean;
  readonly dismissedHintIds: readonly string[];
  readonly hideRemoteEmotes?: boolean;
  readonly preferredPlayerName?: string;
}

export function extractActiveRunSummary(state: GameState): ActiveRunSummary {
  const players = Object.values(state.players);
  const human = state.players.human ?? players.find((p) => p.isHuman) ?? players[0];
  let aliveAiCount = 0;
  let totalAiCount = 0;
  for (const p of players) {
    if (!p.isHuman) {
      totalAiCount += 1;
      if (!p.bankrupt) {
        aliveAiCount += 1;
      }
    }
  }
  return {
    turn: state.turn,
    humanName: human?.name ?? '领主',
    humanCash: human?.cash ?? 0,
    stampsCount: human?.stamps.length ?? 0,
    aliveAiCount,
    totalAiCount,
    victoryMode: state.options.victoryMode,
    cashGoal: state.options.cashGoal,
    pressureMode: state.options.pressureMode,
    endlessMode: state.options.endlessMode,
    hasPendingInteraction: state.pendingInteraction !== null,
    ...(state.options.voyage ? { voyage: state.options.voyage } : {}),
    ...(state.options.mapId ? { mapId: state.options.mapId } : {}),
    ...(state.options.mapSeed ? { mapSeed: state.options.mapSeed } : {}),
  };
}

export function createActiveRunRecord(
  state: GameState,
  now: number = Date.now(),
): ActiveRunRecord {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    savedAt: Math.max(0, Math.floor(now)),
    summary: extractActiveRunSummary(state),
    state,
  };
}

export function createDefaultMetaCompendium(now: number = Date.now()): MetaCompendiumRecord {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    updatedAt: Math.max(0, Math.floor(now)),
    unlockedItems: [],
    unlockedRelics: [],
    unlockedMysteries: [],
    unlockedEvolutions: [],
    unseenIds: [],
    career: {
      highestCash: 0,
      highestSingleSettlement: 0,
      fastestEliminationTurns: null,
      totalWins: 0,
      totalGamesPlayed: 0,
    },
  };
}

export function createDefaultUserSettings(now: number = Date.now()): UserSettingsRecord {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    updatedAt: Math.max(0, Math.floor(now)),
    bgmVolume: 0.45,
    sfxVolume: 0.7,
    muted: false,
    bgmPaused: false,
    bgmOrderMode: 'sequential',
    bgmTrackId: null,
    reducedMotionOverride: null,
    boardTheme: 'astral',
    onboardingHintsDisabled: false,
    dismissedHintIds: [],
    hideRemoteEmotes: false,
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 将历史版本（v0 或缺失包装层的早期快照）迁移升级到 SAVE_SCHEMA_VERSION (1)。
 * 若版本高于当前支持版本，保持原样交由 Zod 拒绝，防止错误覆盖未来版本存档。
 */
export function migrateActiveRunRaw(raw: unknown, now: number = Date.now()): unknown {
  if (!isPlainObject(raw)) {
    return raw;
  }
  const version = raw.schemaVersion;
  if (typeof version === 'number' && version > SAVE_SCHEMA_VERSION) {
    return raw;
  }

  // 兼容 v0 裸 GameState 快照（无外层 summary / savedAt 包装）
  if (!('state' in raw) && 'players' in raw && 'nodes' in raw) {
    const candidateState = {
      ...raw,
      schemaVersion: SAVE_SCHEMA_VERSION,
    };
    const parsedState = GameStateSchema.safeParse(candidateState);
    if (!parsedState.success) {
      return raw;
    }
    return createActiveRunRecord(parsedState.data as unknown as GameState, now);
  }

  // 兼容 v0 带 state 字段但缺 schemaVersion / summary / savedAt 的记录
  if ((version === undefined || version === 0) && isPlainObject(raw.state)) {
    const upgradedState = {
      ...raw.state,
      schemaVersion:
        raw.state.schemaVersion === undefined || raw.state.schemaVersion === 0
          ? SAVE_SCHEMA_VERSION
          : raw.state.schemaVersion,
    };
    const parsedState = GameStateSchema.safeParse(upgradedState);
    if (!parsedState.success) {
      return raw;
    }
    const savedAt =
      typeof raw.savedAt === 'number' && Number.isFinite(raw.savedAt) && raw.savedAt >= 0
        ? Math.floor(raw.savedAt)
        : Math.floor(now);
    return {
      schemaVersion: SAVE_SCHEMA_VERSION,
      savedAt,
      summary: extractActiveRunSummary(parsedState.data as unknown as GameState),
      state: parsedState.data,
    };
  }

  return raw;
}

const META_COMPENDIUM_KNOWN_KEYS = new Set([
  'schemaVersion',
  'updatedAt',
  'unlockedItems',
  'unlockedRelics',
  'unlockedMysteries',
  'unlockedEvolutions',
  'unseenIds',
  'career',
]);

const USER_SETTINGS_KNOWN_KEYS = new Set([
  'schemaVersion',
  'updatedAt',
  'bgmVolume',
  'sfxVolume',
  'muted',
  'bgmPaused',
  'bgmOrderMode',
  'bgmTrackId',
  'reducedMotionOverride',
  'boardTheme',
  'onboardingHintsDisabled',
  'dismissedHintIds',
  'hideRemoteEmotes',
  'preferredPlayerName',
]);

function hasAtLeastOneKnownKey(
  obj: Record<string, unknown>,
  knownKeys: ReadonlySet<string>,
): boolean {
  for (const key of Object.keys(obj)) {
    if (knownKeys.has(key)) {
      return true;
    }
  }
  return false;
}

export function migrateMetaCompendiumRaw(raw: unknown, now: number = Date.now()): unknown {
  if (!isPlainObject(raw)) {
    return raw;
  }
  const version = raw.schemaVersion;
  if (typeof version === 'number' && version > SAVE_SCHEMA_VERSION) {
    return raw;
  }
  if (version === undefined || version === 0) {
    // 无版本号的无关垃圾对象不得被静默吞掉，交由 Zod 严格拒收并归档坏档
    if (version === undefined && !hasAtLeastOneKnownKey(raw, META_COMPENDIUM_KNOWN_KEYS)) {
      return raw;
    }
    const defaults = createDefaultMetaCompendium(now);
    // 已提供但类型非法的 career（如字符串/数组）直接透传给 Zod 拒绝，仅对缺失字段补默认值
    const migratedCareer =
      raw.career === undefined
        ? defaults.career
        : isPlainObject(raw.career)
          ? {
              highestCash:
                raw.career.highestCash === undefined
                  ? defaults.career.highestCash
                  : raw.career.highestCash,
              highestSingleSettlement:
                raw.career.highestSingleSettlement === undefined
                  ? defaults.career.highestSingleSettlement
                  : raw.career.highestSingleSettlement,
              fastestEliminationTurns:
                raw.career.fastestEliminationTurns === undefined
                  ? defaults.career.fastestEliminationTurns
                  : raw.career.fastestEliminationTurns,
              totalWins:
                raw.career.totalWins === undefined
                  ? defaults.career.totalWins
                  : raw.career.totalWins,
              totalGamesPlayed:
                raw.career.totalGamesPlayed === undefined
                  ? defaults.career.totalGamesPlayed
                  : raw.career.totalGamesPlayed,
            }
          : raw.career;

    return {
      schemaVersion: SAVE_SCHEMA_VERSION,
      updatedAt:
        raw.updatedAt === undefined
          ? defaults.updatedAt
          : typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) && raw.updatedAt >= 0
            ? Math.floor(raw.updatedAt)
            : raw.updatedAt,
      unlockedItems: raw.unlockedItems === undefined ? defaults.unlockedItems : raw.unlockedItems,
      unlockedRelics:
        raw.unlockedRelics === undefined ? defaults.unlockedRelics : raw.unlockedRelics,
      unlockedMysteries:
        raw.unlockedMysteries === undefined ? defaults.unlockedMysteries : raw.unlockedMysteries,
      unlockedEvolutions:
        raw.unlockedEvolutions === undefined ? defaults.unlockedEvolutions : raw.unlockedEvolutions,
      unseenIds: raw.unseenIds === undefined ? defaults.unseenIds : raw.unseenIds,
      career: migratedCareer,
    };
  }
  return raw;
}

export function migrateUserSettingsRaw(raw: unknown, now: number = Date.now()): unknown {
  if (!isPlainObject(raw)) {
    return raw;
  }
  const version = raw.schemaVersion;
  if (typeof version === 'number' && version > SAVE_SCHEMA_VERSION) {
    return raw;
  }
  if (version === undefined || version === 0) {
    if (version === undefined && !hasAtLeastOneKnownKey(raw, USER_SETTINGS_KNOWN_KEYS)) {
      return raw;
    }
    const defaults = createDefaultUserSettings(now);
    return {
      schemaVersion: SAVE_SCHEMA_VERSION,
      updatedAt:
        raw.updatedAt === undefined
          ? defaults.updatedAt
          : typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) && raw.updatedAt >= 0
            ? Math.floor(raw.updatedAt)
            : raw.updatedAt,
      bgmVolume: raw.bgmVolume === undefined ? defaults.bgmVolume : raw.bgmVolume,
      sfxVolume: raw.sfxVolume === undefined ? defaults.sfxVolume : raw.sfxVolume,
      muted: raw.muted === undefined ? defaults.muted : raw.muted,
      bgmPaused: raw.bgmPaused === undefined ? defaults.bgmPaused : raw.bgmPaused,
      bgmOrderMode: raw.bgmOrderMode === undefined ? defaults.bgmOrderMode : raw.bgmOrderMode,
      bgmTrackId: raw.bgmTrackId === undefined ? defaults.bgmTrackId : raw.bgmTrackId,
      reducedMotionOverride:
        raw.reducedMotionOverride === undefined
          ? defaults.reducedMotionOverride
          : raw.reducedMotionOverride,
      boardTheme: raw.boardTheme === undefined ? defaults.boardTheme : raw.boardTheme,
      onboardingHintsDisabled:
        raw.onboardingHintsDisabled === undefined
          ? defaults.onboardingHintsDisabled
          : raw.onboardingHintsDisabled,
      dismissedHintIds:
        raw.dismissedHintIds === undefined ? defaults.dismissedHintIds : raw.dismissedHintIds,
      hideRemoteEmotes:
        raw.hideRemoteEmotes === undefined ? defaults.hideRemoteEmotes : raw.hideRemoteEmotes,
      ...(raw.preferredPlayerName !== undefined
        ? { preferredPlayerName: raw.preferredPlayerName }
        : {}),
    };
  }
  return raw;
}

export function parseAndMigrateActiveRun(
  raw: unknown,
  now: number = Date.now(),
): { readonly ok: true; readonly data: ActiveRunRecord } | { readonly ok: false; readonly issues: string } {
  const migrated = migrateActiveRunRaw(raw, now);
  const parsed = ActiveRunRecordSchema.safeParse(migrated);
  if (!parsed.success) {
    return { ok: false, issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') };
  }
  const data: ActiveRunRecord = parsed.data;
  return { ok: true, data };
}

export function parseAndMigrateMetaCompendium(
  raw: unknown,
  now: number = Date.now(),
): { readonly ok: true; readonly data: MetaCompendiumRecord } | { readonly ok: false; readonly issues: string } {
  const migrated = migrateMetaCompendiumRaw(raw, now);
  const parsed = MetaCompendiumRecordSchema.safeParse(migrated);
  if (!parsed.success) {
    return { ok: false, issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') };
  }
  const data: MetaCompendiumRecord = parsed.data;
  return { ok: true, data };
}

export function parseAndMigrateSettings(
  raw: unknown,
  now: number = Date.now(),
): { readonly ok: true; readonly data: UserSettingsRecord } | { readonly ok: false; readonly issues: string } {
  const migrated = migrateUserSettingsRaw(raw, now);
  const parsed = UserSettingsRecordSchema.safeParse(migrated);
  if (!parsed.success) {
    return { ok: false, issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') };
  }
  const data: UserSettingsRecord = parsed.data;
  return { ok: true, data };
}
