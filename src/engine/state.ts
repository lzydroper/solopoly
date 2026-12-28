import type { CommissionChoice, VoyageMode } from '../config/voyage.ts';
import type { Logbook } from './logbook.ts';
import { getAiDisplayName } from '../config/aiProfiles.ts';
import type { BalanceConfig } from '../config/balance.ts';
import { SAVE_SCHEMA_VERSION } from '../config/constants.ts';
import { createInitialBridgeStateMap } from '../config/entities.ts';
import type { MapDefinition } from '../config/mapArchipelagoV2.ts';
import {
  DEFAULT_MAP_ID,
  isMapId,
  normalizeMapSeed,
  type MapId,
} from '../config/mapRegistry.ts';
import { ITEM_IDS } from '../types/ids.ts';
import type {
  BountyId,
  BridgeId,
  CashGoalPreset,
  EventId,
  IslandId,
  ItemId,
  NodeId,
  PlayerId,
  PressureMode,
  RelicId,
  RuleProfile,
  TalentId,
  TerrainId,
  VictoryMode,
  WeatherId,
} from '../types/ids.ts';
import { hashSeed } from './rng.ts';
import { resolveWeatherForTurn } from './economy.ts';
import type { BranchLookaheadSummary } from './topology.ts';

export const ALL_ITEM_IDS = ITEM_IDS;

export const ALL_RELIC_IDS: readonly RelicId[] = [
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
] as const;

export type TurnPhase =
  | 'TURN_START_TAX_AND_WIN_CHECK'
  | 'PRE_ROLL_ACTION'
  | 'MOVING'
  | 'LANDING_SETTLEMENT'
  | 'POST_ROLL_ACTION'
  | 'GAME_OVER';

export type EvolutionBranch = 'fortress' | 'wonder';

export type WarpArrival = 'portal' | 'harborSupply';

export type DebtResumeStep =
  | { readonly kind: 'AFTER_TOLL_BUYOUT'; readonly nodeId: NodeId; readonly ownerId: PlayerId }
  | { readonly kind: 'AFTER_EXPEDITION_TAX' }
  | { readonly kind: 'AFTER_HAZARD'; readonly nodeId: NodeId }
  | {
      readonly kind: 'AFTER_BARRICADE_FINE';
      readonly nodeId: NodeId;
      readonly pendingFirstDiscovery: boolean;
    }
  | {
      readonly kind: 'AFTER_ROBOT_DUEL';
      readonly nodeId: NodeId;
      readonly remainingSteps: number;
      readonly reversedFromNodeId: NodeId | null;
      readonly robotReversalsThisMove: number;
      readonly stoppedByBarricade?: boolean;
      readonly warpArrival?: WarpArrival;
    };

export type PendingInteraction =
  | {
      readonly kind: 'JUNCTION_CHOICE';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly remainingSteps: number;
      readonly options: readonly NodeId[];
      readonly lookaheads: Readonly<Record<NodeId, BranchLookaheadSummary>>;
    }
  | {
      readonly kind: 'SHIELD_CHOICE';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly rawToll: number;
      readonly shieldedToll: number;
    }
  | {
      readonly kind: 'PORTAL_CHOICE';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly targetNodeId: NodeId;
    }
  | {
      readonly kind: 'MYSTERY_CHOICE';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly eventId: EventId;
    }
  | {
      readonly kind: 'BLACK_MARKET_STALL';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly offerItemIds: readonly ItemId[];
      readonly blindBoxPrice: number;
    }
  | {
      readonly kind: 'FIRST_DISCOVERY_CHOICE';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
    }
  | {
      readonly kind: 'TERRAFORM_CHOICE';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
    }
  | {
      readonly kind: 'ROBOT_DUEL';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly fromNodeId: NodeId;
      readonly remainingSteps: number;
      readonly stoppedByBarricade: boolean;
      readonly warpArrival?: WarpArrival;
    }
  | {
      readonly kind: 'ITEM_OVERFLOW_CHOICE';
      readonly playerId: PlayerId;
      readonly incomingItemId: ItemId;
      readonly source: string;
      readonly resumePhase: TurnPhase;
    }
  | {
      readonly kind: 'DEBT_LIQUIDATION';
      readonly playerId: PlayerId;
      readonly creditorId: PlayerId | null;
      readonly amountDue: number;
      readonly resumeStep: DebtResumeStep;
    }
  | {
      readonly kind: 'TILE_ACTION';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly actions: readonly ('BUY' | 'HOSTILE_BUYOUT' | 'FREE_UPGRADE' | 'SKIP')[];
    }
  | {
      readonly kind: 'LV4_EVOLUTION';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly isRemote: boolean;
    }
  | {
      readonly kind: 'VICTORY_PROMPT';
      readonly winnerId: PlayerId;
      readonly reason: 'CASH_GOAL' | 'ELIMINATION';
    };

export interface PlayerState {
  readonly id: PlayerId;
  readonly name: string;
  readonly isHuman: boolean;
  readonly bankrupt: boolean;
  readonly position: NodeId;
  readonly lastNodeId: NodeId | null;
  readonly cash: number;
  readonly timber: number;
  readonly crystal: number;
  readonly stamps: readonly IslandId[];
  readonly commissionReward?: CommissionChoice;
  readonly items: readonly ItemId[];
  readonly relics: readonly RelicId[];
  readonly talents: readonly TalentId[];
  readonly completedBounties: readonly BountyId[];
  readonly shieldStacks: number;
  readonly vaultLevel: number;
  readonly cumulativeSettledGold: number;
  readonly remoteUpgradeUsedThisTurn: boolean;
  readonly robotReversalsThisMove: number;
  readonly activeMoveStepGoldBonus: number;
  readonly forcedNextNodeId: NodeId | null;
}

export interface NodeRuntimeState {
  readonly nodeId: NodeId;
  readonly terrain: TerrainId;
  readonly ownerId: PlayerId | null;
  readonly level: number;
  readonly evolution: EvolutionBranch | null;
  readonly mortgaged: boolean;
  readonly cooldownRemaining: number;
  readonly secretDiscovered: boolean;
  readonly barricadeOwnerId: PlayerId | null;
  readonly rpsRobotPool: number | null;
}

export interface PlayerSeatConfig {
  readonly id: PlayerId;
  readonly name: string;
  readonly isHuman: boolean;
}

export interface GameOptions {
  readonly voyage?: VoyageMode;
  readonly seed: string | number;
  readonly humanName: string;
  readonly aiPlayerIds?: readonly PlayerId[];
  readonly seats?: readonly PlayerSeatConfig[];
  readonly ruleProfile: RuleProfile;
  readonly pressureMode: PressureMode;
  readonly victoryMode: VictoryMode;
  readonly cashGoal: CashGoalPreset;
  readonly bountiesEnabled?: boolean;
  readonly mapId?: MapId;
  readonly mapSeed?: string;
}

export interface GameConfig {
  readonly map: MapDefinition;
  readonly balance: BalanceConfig;
}

export interface MarketPricePair {
  readonly timber: number;
  readonly crystal: number;
}

export interface MarketSoldCounters {
  readonly timber: number;
  readonly crystal: number;
}

export interface GameState {
  readonly logbook?: Logbook;
  readonly huntClaimedTurn?: number;
  readonly schemaVersion: number;
  readonly turn: number;
  readonly phase: TurnPhase;
  readonly weather: WeatherId;
  readonly rngState: number;
  readonly options: {
    readonly voyage?: VoyageMode;
    readonly ruleProfile: RuleProfile;
    readonly pressureMode: PressureMode;
    readonly victoryMode: VictoryMode;
    readonly cashGoal: CashGoalPreset;
    readonly endlessMode: boolean;
    readonly bountiesEnabled?: boolean;
    readonly mapId?: MapId;
    readonly mapSeed?: string;
  };
  readonly playerOrder: readonly PlayerId[];
  readonly activePlayerIndex: number;
  readonly activePlayerId: PlayerId;
  readonly players: Readonly<Record<PlayerId, PlayerState>>;
  readonly nodes: Readonly<Record<NodeId, NodeRuntimeState>>;
  readonly bridges: Readonly<Record<BridgeId, boolean>>;
  readonly marketBasePrices: MarketPricePair;
  readonly marketPrices: MarketPricePair;
  readonly marketSurgeTurnsRemaining: number;
  readonly marketSoldThisRoundByPlayer: Readonly<Record<PlayerId, MarketSoldCounters>>;
  readonly pendingInteraction: PendingInteraction | null;
  readonly lastSeqByPlayer: Readonly<Record<PlayerId, number>>;
}

export function createInitialGameState(
  options: GameOptions,
  config: GameConfig,
): GameState {
  const startNode = config.map.nodes.find((n) => n.terrain === 'start');
  const startNodeId: NodeId = startNode ? startNode.id : (config.map.nodes[0]?.id ?? 'harbor_01');
  const resolvedSeats: PlayerSeatConfig[] = [];
  const seenPlayers = new Set<PlayerId>();
  if (options.seats && options.seats.length > 0) {
    for (const seat of options.seats) {
      if (!seenPlayers.has(seat.id)) {
        seenPlayers.add(seat.id);
        const trimmedName = seat.name.trim();
        resolvedSeats.push({
          id: seat.id,
          name:
            trimmedName.length > 0
              ? trimmedName
              : seat.isHuman
                ? '领主'
                : getAiDisplayName(seat.id),
          isHuman: seat.isHuman,
        });
      }
    }
  } else {
    seenPlayers.add('human');
    resolvedSeats.push({
      id: 'human',
      name: options.humanName,
      isHuman: true,
    });
    const rawAiIds = options.aiPlayerIds ?? [];
    for (const id of rawAiIds) {
      if (!seenPlayers.has(id)) {
        seenPlayers.add(id);
        resolvedSeats.push({
          id,
          name: getAiDisplayName(id),
          isHuman: false,
        });
      }
    }
  }

  const playerOrder: PlayerId[] = resolvedSeats.map((seat) => seat.id);
  const players: Record<PlayerId, PlayerState> = {};
  const lastSeqByPlayer: Record<PlayerId, number> = {};
  const marketSoldThisRoundByPlayer: Record<PlayerId, MarketSoldCounters> = {};

  for (const seat of resolvedSeats) {
    const playerId = seat.id;
    const isHuman = seat.isHuman;
    const startRes =
      options.ruleProfile === 'multiplayer-symmetric' || isHuman
        ? config.balance.humanStartingResources
        : config.balance.aiStartingResources;

    players[playerId] = {
      id: playerId,
      name: seat.name,
      isHuman,
      bankrupt: false,
      position: startNodeId,
      lastNodeId: null,
      cash: startRes.cash,
      timber: startRes.timber,
      crystal: startRes.crystal,
      stamps: [],
      items: [],
      relics: [],
      talents: [],
      completedBounties: [],
      shieldStacks: 0,
      vaultLevel: 1,
      cumulativeSettledGold: 0,
      remoteUpgradeUsedThisTurn: false,
      robotReversalsThisMove: 0,
      activeMoveStepGoldBonus: 0,
      forcedNextNodeId: null,
    };
    lastSeqByPlayer[playerId] = 0;
    marketSoldThisRoundByPlayer[playerId] = { timber: 0, crystal: 0 };
  }

  const nodes: Record<NodeId, NodeRuntimeState> = {};
  for (const node of config.map.nodes) {
    nodes[node.id] = {
      nodeId: node.id,
      terrain: node.terrain,
      ownerId: null,
      level: 0,
      evolution: null,
      mortgaged: false,
      cooldownRemaining: 0,
      secretDiscovered: !node.isSecret,
      barricadeOwnerId: null,
      rpsRobotPool: null,
    };
  }

  const inferredMapId: MapId = options.mapId
    ? options.mapId
    : config.map.id.startsWith('procedural:')
      ? 'procedural'
      : isMapId(config.map.id)
        ? config.map.id
        : DEFAULT_MAP_ID;
  const explicitMapSeed = normalizeMapSeed(options.mapSeed);
  const configMapSeed = config.map.id.startsWith('procedural:')
    ? normalizeMapSeed(config.map.id.slice('procedural:'.length))
    : '';
  const inferredMapSeed =
    inferredMapId === 'procedural' ? explicitMapSeed || configMapSeed : '';

  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    turn: 1,
    phase: 'PRE_ROLL_ACTION',
    weather: resolveWeatherForTurn(1, config),
    rngState: hashSeed(options.seed),
    options: {
      ruleProfile: options.ruleProfile,
      pressureMode: options.pressureMode,
      victoryMode: options.victoryMode,
      cashGoal: options.cashGoal,
      ...(options.voyage ? { voyage: options.voyage } : {}),
      endlessMode: options.victoryMode === 'sandbox',
      bountiesEnabled: options.bountiesEnabled ?? options.ruleProfile === 'solo',
      mapId: inferredMapId,
      ...(inferredMapSeed.length > 0 ? { mapSeed: inferredMapSeed } : {}),
    },
    playerOrder,
    activePlayerIndex: 0,
    activePlayerId: playerOrder[0] ?? 'human',
    players,
    nodes,
    bridges: { ...createInitialBridgeStateMap(config.map.bridges) },
    marketBasePrices: {
      timber: config.balance.market.timberInitial,
      crystal: config.balance.market.crystalInitial,
    },
    marketPrices: {
      timber: config.balance.market.timberInitial,
      crystal: config.balance.market.crystalInitial,
    },
    marketSurgeTurnsRemaining: 0,
    marketSoldThisRoundByPlayer,
    pendingInteraction: null,
    lastSeqByPlayer,
  };
}

/**
 * 常规落格决策期允许玩家自由进行黑市买卖、领地抵押/抛售/赎回、天赋解锁与不改位/不覆盖挂起态的即时道具；
 * 仅在特殊不可打断交互（岔路选路、护盾抵伤、机器人决斗、债务赎身、满包替换、地貌选择、Lv.4 进化、胜负提示）封锁旁路操作。
 */
export const SIDE_ACTION_ALLOWED_PENDING_KINDS: ReadonlySet<PendingInteraction['kind']> = new Set([
  'TILE_ACTION',
  'BLACK_MARKET_STALL',
  'FIRST_DISCOVERY_CHOICE',
  'MYSTERY_CHOICE',
  'PORTAL_CHOICE',
]);

export function canPerformSideAction(state: GameState, playerId: PlayerId): boolean {
  if (state.activePlayerId !== playerId) {
    return false;
  }
  const player = state.players[playerId];
  if (!player || player.bankrupt) {
    return false;
  }
  const pending = state.pendingInteraction;
  if (pending === null) {
    return state.phase === 'PRE_ROLL_ACTION' || state.phase === 'POST_ROLL_ACTION';
  }
  return (
    state.phase === 'LANDING_SETTLEMENT' &&
    'playerId' in pending &&
    pending.playerId === playerId &&
    SIDE_ACTION_ALLOWED_PENDING_KINDS.has(pending.kind)
  );
}

/**
 * 脚下正等待 TILE_ACTION（购买/升级/强买）的目标地块不可被顺手抵押或抛售，避免状态冲突。
 */
export function isNodeLockedByTileAction(state: GameState, nodeId: NodeId): boolean {
  return (
    state.pendingInteraction?.kind === 'TILE_ACTION' &&
    state.pendingInteraction.nodeId === nodeId
  );
}
