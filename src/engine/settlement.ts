import { MAX_INVENTORY_SIZE, MAX_STAMPS } from '../config/constants.ts';
import { isBuyableTerrain, TERRAIN_DEFINITIONS } from '../config/entities.ts';
import { MYSTERY_EVENT_IDS } from '../types/ids.ts';
import type { IslandId, ItemId, NodeId, PlayerId, RelicId } from '../types/ids.ts';
import {
  calculateExpeditionTax,
  calculateInspectionSubsidy,
  calculateMortgageValue,
  calculateNodeToll,
  calculateNodeYield,
  calculatePropertySellValue,
  computeVaultLevel,
  countAdjacentSameOwner,
  getVaultSettlementBonusRatio,
} from './economy.ts';
import type { DomainEvent } from './events.ts';
import { checkAndAdvanceBounties } from './progression.ts';
import { nextFloat, nextInt, pickOne } from './rng.ts';
import {
  ALL_ITEM_IDS,
  ALL_RELIC_IDS,
  type DebtResumeStep,
  type GameConfig,
  type GameState,
  type NodeRuntimeState,
  type PlayerState,
  type TurnPhase,
  type WarpArrival,
} from './state.ts';
import {
  getBranchLookahead,
  getForwardNeighbors,
  getNeighbors,
  getNodeById,
  type BranchLookaheadSummary,
} from './topology.ts';

export const FIRST_DISCOVERY_GOLD = 120;
export const FIRST_DISCOVERY_TIMBER = 2;
export const FIRST_DISCOVERY_CRYSTAL = 1;
export const RELIC_OVERFLOW_GOLD = 350;
export const RELIC_OVERFLOW_CRYSTAL = 3;
export const FULL_INVENTORY_FALLBACK_GOLD = 80;

export interface SettlementStepResult {
  readonly state: GameState;
  readonly events: DomainEvent[];
}

export function withPlayer(
  state: GameState,
  playerId: PlayerId,
  updater: (p: PlayerState) => PlayerState,
): GameState {
  const player = state.players[playerId];
  if (!player) {
    return state;
  }
  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: updater(player),
    },
  };
}

export function withNode(
  state: GameState,
  nodeId: NodeId,
  updater: (n: NodeRuntimeState) => NodeRuntimeState,
): GameState {
  const node = state.nodes[nodeId];
  if (!node) {
    return state;
  }
  return {
    ...state,
    nodes: {
      ...state.nodes,
      [nodeId]: updater(node),
    },
  };
}

export function computeCrisisMultiplier(state: GameState, config: GameConfig): number {
  const pressure = config.balance.pressureModes[state.options.pressureMode];
  if (state.turn < pressure.crisisStartTurn) {
    return 1;
  }
  const steps =
    Math.floor((state.turn - pressure.crisisStartTurn) / pressure.crisisIntervalTurns) + 1;
  return Math.min(pressure.crisisMultiplierCap, 1 + steps * pressure.crisisStepBonus);
}

export interface GrantItemOptions {
  readonly promptOverflowForHuman?: boolean;
  readonly source?: string;
  readonly resumePhase?: TurnPhase;
}

export function grantRandomItem(
  state: GameState,
  playerId: PlayerId,
  events: DomainEvent[],
  options?: GrantItemOptions,
): GameState {
  const player = state.players[playerId];
  if (!player) {
    return state;
  }
  if (player.items.length >= MAX_INVENTORY_SIZE) {
    if (options?.promptOverflowForHuman && player.isHuman && state.pendingInteraction === null) {
      const { value: incomingItemId, nextState } = pickOne(state.rngState, ALL_ITEM_IDS);
      if (incomingItemId) {
        return {
          ...state,
          rngState: nextState,
          pendingInteraction: {
            kind: 'ITEM_OVERFLOW_CHOICE',
            playerId,
            incomingItemId,
            source: options.source ?? 'reward',
            resumePhase: options.resumePhase ?? 'POST_ROLL_ACTION',
          },
        };
      }
    }
    events.push({ type: 'reward:granted', playerId, gold: FULL_INVENTORY_FALLBACK_GOLD });
    return withPlayer(state, playerId, (p) => ({
      ...p,
      cash: p.cash + FULL_INVENTORY_FALLBACK_GOLD,
    }));
  }
  const { value: itemId, nextState } = pickOne(state.rngState, ALL_ITEM_IDS);
  let next: GameState = { ...state, rngState: nextState };
  if (itemId) {
    next = withPlayer(next, playerId, (p) => ({
      ...p,
      items: [...p.items, itemId],
    }));
    events.push({ type: 'reward:granted', playerId, itemId });
  }
  return next;
}

export function grantRandomRelic(
  state: GameState,
  playerId: PlayerId,
  events: DomainEvent[],
): GameState {
  const player = state.players[playerId];
  if (!player) {
    return state;
  }
  const owned = new Set<RelicId>(player.relics);
  const pool = ALL_RELIC_IDS.filter((id) => !owned.has(id));
  if (pool.length === 0) {
    events.push({
      type: 'reward:granted',
      playerId,
      gold: RELIC_OVERFLOW_GOLD,
      crystal: RELIC_OVERFLOW_CRYSTAL,
    });
    return withPlayer(state, playerId, (p) => ({
      ...p,
      cash: p.cash + RELIC_OVERFLOW_GOLD,
      crystal: p.crystal + RELIC_OVERFLOW_CRYSTAL,
    }));
  }

  const { value: relicId, nextState } = pickOne(state.rngState, pool);
  let next: GameState = { ...state, rngState: nextState };
  if (relicId) {
    next = withPlayer(next, playerId, (p) => ({
      ...p,
      relics: [...p.relics, relicId],
    }));
    events.push({ type: 'reward:granted', playerId, relicId });
  }
  return next;
}

/**
 * 完整 0–5 章起锚港爆发清算：清空印章、结算全部未抵押领地基准产出、发额外金/晶/道具/遗物并推进宝库阶数。
 */
export interface PlayerHarborSettlementPreview {
  readonly stampCount: number;
  readonly ownedUnmortgagedCount: number;
  readonly baseGold: number;
  readonly baseTimber: number;
  readonly baseCrystal: number;
  readonly goldEarned: number;
  readonly timberEarned: number;
  readonly crystalEarned: number;
  readonly bonusItems: number;
  readonly bonusRelics: number;
  readonly stampMultiplier: number;
  readonly settlementMultiplier: number;
}

/**
 * 精确预估玩家携指定印章数回港清算收益（settleHarbor 唯一事实源）。
 */
export function previewPlayerHarborSettlement(
  state: GameState,
  playerId: PlayerId,
  config: GameConfig,
  overrideStampCount?: number,
): PlayerHarborSettlementPreview {
  const player = state.players[playerId];
  if (!player) {
    return {
      stampCount: 0,
      ownedUnmortgagedCount: 0,
      baseGold: 0,
      baseTimber: 0,
      baseCrystal: 0,
      goldEarned: 0,
      timberEarned: 0,
      crystalEarned: 0,
      bonusItems: 0,
      bonusRelics: 0,
      stampMultiplier: 0,
      settlementMultiplier: 1,
    };
  }

  const rawStamps = overrideStampCount ?? player.stamps.length;
  const stampCount = Math.max(0, Math.min(rawStamps, MAX_STAMPS));
  const tier = config.balance.stampSettlementTiers[stampCount];
  if (!tier) {
    return {
      stampCount,
      ownedUnmortgagedCount: 0,
      baseGold: 0,
      baseTimber: 0,
      baseCrystal: 0,
      goldEarned: 0,
      timberEarned: 0,
      crystalEarned: 0,
      bonusItems: 0,
      bonusRelics: 0,
      stampMultiplier: 0,
      settlementMultiplier: 1,
    };
  }

  let totalBaseGold = 0;
  let totalTimber = 0;
  let totalBaseCrystal = 0;
  let ownedUnmortgagedCount = 0;

  for (const node of Object.values(state.nodes)) {
    if (node.ownerId === playerId && !node.mortgaged && isBuyableTerrain(node.terrain)) {
      ownedUnmortgagedCount += 1;
      const y = calculateNodeYield(state, node.nodeId, config);
      totalBaseGold += y.gold;
      totalTimber += y.timber;
      totalBaseCrystal += y.crystal;
    }
  }

  const vaultBonusRatio = getVaultSettlementBonusRatio(player.vaultLevel, config);
  const abacusBonus = player.relics.includes('golden_abacus') ? 0.25 : 0;
  const endlessGranaryBonus = player.talents.includes('endless_granary')
    ? config.balance.endlessGranarySettlementBonus
    : 0;
  const settlementMul = 1 + vaultBonusRatio + abacusBonus + endlessGranaryBonus;

  const goldFromYield = Math.round(totalBaseGold * tier.multiplier * settlementMul);
  const goldEarned = goldFromYield + tier.bonusGold;
  const timberEarned =
    stampCount === 0
      ? 0
      : totalTimber + (player.relics.includes('emerald_seed') ? stampCount : 0);
  const astralPrismCrystal =
    stampCount > 0 && player.relics.includes('astral_prism')
      ? Math.floor(ownedUnmortgagedCount / Math.max(1, config.balance.astralPrismLandsPerCrystal))
      : 0;
  const endlessGranaryCrystal =
    stampCount > 0 && player.talents.includes('endless_granary')
      ? config.balance.endlessGranaryBonusCrystal
      : 0;
  const crystalEarned =
    (stampCount === 0 ? 0 : totalBaseCrystal) +
    tier.bonusCrystal +
    astralPrismCrystal +
    endlessGranaryCrystal;

  return {
    stampCount,
    ownedUnmortgagedCount,
    baseGold: totalBaseGold,
    baseTimber: totalTimber,
    baseCrystal: totalBaseCrystal,
    goldEarned,
    timberEarned,
    crystalEarned,
    bonusItems: tier.bonusItems,
    bonusRelics: tier.bonusRelics,
    stampMultiplier: tier.multiplier,
    settlementMultiplier: settlementMul,
  };
}

export function settleHarbor(
  state: GameState,
  playerId: PlayerId,
  config: GameConfig,
  events: DomainEvent[],
  promptOverflowForHuman = false,
): GameState {
  const player = state.players[playerId];
  if (!player) {
    return state;
  }
  const preview = previewPlayerHarborSettlement(state, playerId, config);
  const { stampCount, goldEarned, timberEarned, crystalEarned, bonusItems, bonusRelics } = preview;
  const tier = config.balance.stampSettlementTiers[stampCount];
  if (!tier) {
    return state;
  }

  const rawNextCumulative = player.cumulativeSettledGold + goldEarned;
  const nextCumulative = Number.isFinite(rawNextCumulative) ? Math.max(0, rawNextCumulative) : Math.max(0, player.cumulativeSettledGold);
  const prevVaultLevel = player.vaultLevel;
  const newVaultLevel = Math.max(prevVaultLevel, computeVaultLevel(nextCumulative, config));

  let next = withPlayer(state, playerId, (p) => ({
    ...p,
    stamps: [],
    cash: p.cash + goldEarned,
    timber: p.timber + timberEarned,
    crystal: p.crystal + crystalEarned,
    cumulativeSettledGold: nextCumulative,
    vaultLevel: newVaultLevel,
  }));

  events.push({
    type: 'harbor:settled',
    playerId,
    stamps: stampCount,
    goldEarned,
    timberEarned,
    crystalEarned,
    newVaultLevel: newVaultLevel > prevVaultLevel ? newVaultLevel : undefined,
  });

  if (newVaultLevel > prevVaultLevel) {
    events.push({
      type: 'vault:promoted',
      playerId,
      fromLevel: prevVaultLevel,
      toLevel: newVaultLevel,
    });
  }

  for (let i = 0; i < bonusItems; i += 1) {
    next = grantRandomItem(next, playerId, events, {
      promptOverflowForHuman,
      source: 'harbor',
      resumePhase: 'POST_ROLL_ACTION',
    });
  }
  for (let i = 0; i < bonusRelics; i += 1) {
    next = grantRandomRelic(next, playerId, events);
  }

  return next;
}

/**
 * 发放秘境首登奖励（路过随机 3 选 1；停留由 FIRST_DISCOVERY_CHOICE 交互选择）。
 */
export function applyFirstDiscoveryReward(
  state: GameState,
  playerId: PlayerId,
  choice: 'GOLD' | 'MATERIALS' | 'ITEM',
  events: DomainEvent[],
  promptOverflowForHuman = false,
): GameState {
  if (choice === 'GOLD') {
    events.push({ type: 'reward:granted', playerId, gold: FIRST_DISCOVERY_GOLD });
    return withPlayer(state, playerId, (p) => ({
      ...p,
      cash: p.cash + FIRST_DISCOVERY_GOLD,
    }));
  }
  if (choice === 'MATERIALS') {
    events.push({
      type: 'reward:granted',
      playerId,
      timber: FIRST_DISCOVERY_TIMBER,
      crystal: FIRST_DISCOVERY_CRYSTAL,
    });
    return withPlayer(state, playerId, (p) => ({
      ...p,
      timber: p.timber + FIRST_DISCOVERY_TIMBER,
      crystal: p.crystal + FIRST_DISCOVERY_CRYSTAL,
    }));
  }
  return grantRandomItem(state, playerId, events, {
    promptOverflowForHuman,
    source: 'first_discovery',
    resumePhase: 'POST_ROLL_ACTION',
  });
}

/**
 * 执行从当前格出发的逐格防回头步进，遇岔路挂起 JUNCTION_CHOICE，
 * 路过检查点盖章、非本人路障强制停步、起锚港触发清算、首登秘境揭雾。
 */
function clearMoveTransient(state: GameState, playerId: PlayerId): GameState {
  return withPlayer(state, playerId, (p) => ({
    ...p,
    activeMoveStepGoldBonus: 0,
    forcedNextNodeId: null,
  }));
}

function applyBarricadeTrigger(
  initialState: GameState,
  playerId: PlayerId,
  nodeId: NodeId,
  config: GameConfig,
  events: DomainEvent[],
): { readonly state: GameState; readonly pausedForDebt: boolean } {
  const nodeState = initialState.nodes[nodeId];
  if (!nodeState || nodeState.barricadeOwnerId === null || nodeState.barricadeOwnerId === playerId) {
    return { state: initialState, pausedForDebt: false };
  }
  const ownerId = nodeState.barricadeOwnerId;
  let state = withNode(initialState, nodeId, (n) => ({ ...n, barricadeOwnerId: null }));
  events.push({ type: 'barricade:triggered', playerId, ownerId, nodeId });

  const owner = state.players[ownerId];
  const penalty = config.balance.ironDefenseBarricadePenalty;
  if (owner && !owner.bankrupt && owner.talents.includes('iron_defense') && penalty > 0) {
    events.push({
      type: 'barricade:fined',
      victimId: playerId,
      ownerId,
      nodeId,
      amount: penalty,
    });
    const victim = state.players[playerId];
    if (victim && victim.cash >= penalty) {
      state = withPlayer(state, playerId, (p) => ({ ...p, cash: p.cash - penalty }));
      state = withPlayer(state, ownerId, (o) => ({ ...o, cash: o.cash + penalty }));
    } else {
      const pendingFirstDiscovery =
        initialState.pendingInteraction?.kind === 'FIRST_DISCOVERY_CHOICE' &&
        initialState.pendingInteraction.nodeId === nodeId;
      state = settlePaymentOrDebt(
        state,
        playerId,
        ownerId,
        penalty,
        { kind: 'AFTER_BARRICADE_FINE', nodeId, pendingFirstDiscovery },
        config,
        events,
      );
      return { state, pausedForDebt: true };
    }
  }

  return { state, pausedForDebt: false };
}

// 传送回港不清算，跃迁到另一座星门不重复弹出星门选择。
function finishArrival(
  state: GameState, playerId: PlayerId, config: GameConfig, events: DomainEvent[],
  warpArrival?: WarpArrival,
): GameState {
  if (!warpArrival) return settleLanding(state, playerId, config, events);
  if (warpArrival === 'harborSupply') {
    const gold = config.balance.quantumTeleportHarborGold;
    const timber = config.balance.quantumTeleportHarborTimber;
    state = withPlayer(state, playerId, (p) => ({
      ...p, cash: p.cash + gold, timber: p.timber + timber,
    }));
    events.push({ type: 'reward:granted', playerId, gold, timber });
  }
  return { ...state, pendingInteraction: null, phase: 'POST_ROLL_ACTION' };
}

function encounterRobot(
  state: GameState, playerId: PlayerId, nodeId: NodeId, fromNodeId: NodeId,
  remainingSteps: number, stoppedByBarricade: boolean, config: GameConfig,
  events: DomainEvent[], warpArrival?: WarpArrival,
): GameState | null {
  const player = state.players[playerId];
  if (!player || player.bankrupt || state.nodes[nodeId]?.rpsRobotPool == null) return null;
  if (!player.isHuman) {
    return resolveRobotDuel(state, playerId, nodeId, fromNodeId, remainingSteps,
      stoppedByBarricade, config, events, warpArrival);
  }
  return {
    ...state,
    phase: 'MOVING',
    pendingInteraction: {
      kind: 'ROBOT_DUEL', playerId, nodeId, fromNodeId, remainingSteps, stoppedByBarricade,
      ...(warpArrival ? { warpArrival } : {}),
    },
  };
}

export function settleWarpArrival(
  state: GameState, playerId: PlayerId, fromNodeId: NodeId, nodeId: NodeId,
  config: GameConfig, events: DomainEvent[], warpArrival?: WarpArrival,
): GameState {
  return encounterRobot(state, playerId, nodeId, fromNodeId, 0, false, config, events, warpArrival)
    ?? finishArrival(state, playerId, config, events, warpArrival);
}

/**
 * 结算自动猜拳机器人比骰决斗（人类由 RESOLVE_ROBOT_DUEL 调用；AI 在 stepIntoNode 同步调用）。
 */
export function resolveRobotDuel(
  initialState: GameState,
  playerId: PlayerId,
  nodeId: NodeId,
  fromNodeId: NodeId,
  remainingSteps: number,
  stoppedByBarricade: boolean,
  config: GameConfig,
  events: DomainEvent[],
  warpArrival?: WarpArrival,
): GameState {
  let state: GameState = { ...initialState, pendingInteraction: null };
  const player = state.players[playerId];
  const node = state.nodes[nodeId];
  if (!player || player.bankrupt || !node || node.rpsRobotPool === null) {
    if (remainingSteps > 0 && !stoppedByBarricade) {
      return advanceMovement(state, playerId, remainingSteps, config, events);
    }
    return finishArrival(clearMoveTransient(state, playerId), playerId, config, events, warpArrival);
  }

  const cRoll = nextInt(state.rngState, 1, 6);
  const rRoll = nextInt(cRoll.nextState, 1, 6);
  state = { ...state, rngState: rRoll.nextState };

  const challengerRoll = cRoll.value;
  const robotRoll = rRoll.value;
  const won = challengerRoll > robotRoll; // 平局算机器人赢
  const currentPool = node.rpsRobotPool;

  if (won) {
    state = withNode(state, nodeId, (n) => ({ ...n, rpsRobotPool: null }));
    if (currentPool > 0) {
      state = withPlayer(state, playerId, (p) => ({ ...p, cash: p.cash + currentPool }));
    }
    events.push({
      type: 'robot:duelResolved',
      playerId,
      nodeId,
      challengerRoll,
      robotRoll,
      won: true,
      penaltyGold: 0,
      poolAfter: 0,
      reversed: false,
      pingPongStopped: false,
    });
    events.push({
      type: 'robot:destroyed',
      playerId,
      nodeId,
      poolWon: currentPool,
    });

    if (stoppedByBarricade) {
      const bar = applyBarricadeTrigger(state, playerId, nodeId, config, events);
      if (bar.pausedForDebt) {
        return clearMoveTransient(bar.state, playerId);
      }
      return settleLanding(clearMoveTransient(bar.state, playerId), playerId, config, events);
    }
    if (remainingSteps > 0) {
      const mapNode = getNodeById(config.map, nodeId);
      if (mapNode && mapNode.terrain === 'start') {
        state = settleHarbor(state, playerId, config, events, false);
      }
      return advanceMovement(state, playerId, remainingSteps, config, events);
    }
    return finishArrival(clearMoveTransient(state, playerId), playerId, config, events, warpArrival);
  }

  // 挑战者输（含平局）：缴 42 金币入池 + 强制反向（第 3 次防乒乓强停）
  const penalty = config.balance.rpsRobotPenaltyGold;
  const nextReversals = player.robotReversalsThisMove + 1;
  const pingPongStopped = nextReversals > config.balance.rpsRobotMaxReversalsPerMove;
  const nextRemaining = pingPongStopped || stoppedByBarricade ? 0 : remainingSteps;
  const reversed = !pingPongStopped && !stoppedByBarricade && remainingSteps > 0;
  const canPayNow = player.cash >= penalty;
  const poolAfter = canPayNow ? currentPool + penalty : currentPool;

  state = withPlayer(state, playerId, (p) => ({
    ...p,
    robotReversalsThisMove: nextReversals,
    forcedNextNodeId: reversed && nextRemaining > 0 ? fromNodeId : null,
  }));

  events.push({
    type: 'robot:duelResolved',
    playerId,
    nodeId,
    challengerRoll,
    robotRoll,
    won: false,
    penaltyGold: penalty,
    poolAfter,
    reversed,
    pingPongStopped,
  });

  if (canPayNow) {
    state = withPlayer(state, playerId, (p) => ({ ...p, cash: p.cash - penalty }));
    state = withNode(state, nodeId, (n) => ({
      ...n,
      rpsRobotPool: (n.rpsRobotPool ?? 0) + penalty,
    }));
    if (nextRemaining > 0) {
      const mapNode = getNodeById(config.map, nodeId);
      if (mapNode && mapNode.terrain === 'start') {
        state = settleHarbor(state, playerId, config, events, false);
      }
      return advanceMovement(state, playerId, nextRemaining, config, events);
    }
    if (stoppedByBarricade) {
      const bar = applyBarricadeTrigger(state, playerId, nodeId, config, events);
      if (bar.pausedForDebt) {
        return clearMoveTransient(bar.state, playerId);
      }
      state = bar.state;
    }
    return finishArrival(clearMoveTransient(state, playerId), playerId, config, events, warpArrival);
  }

  // 现金不足：挂起债务（人类 S14 / AI 自动变现），清偿后由 AFTER_ROBOT_DUEL 入池并原位恢复反向余步
  return settlePaymentOrDebt(
    state,
    playerId,
    null,
    penalty,
    {
      kind: 'AFTER_ROBOT_DUEL',
      nodeId,
      remainingSteps: nextRemaining,
      reversedFromNodeId: reversed ? fromNodeId : null,
      robotReversalsThisMove: nextReversals,
      stoppedByBarricade,
      ...(warpArrival ? { warpArrival } : {}),
    },
    config,
    events,
  );
}

export function advanceMovement(
  initialState: GameState,
  playerId: PlayerId,
  stepsToMove: number,
  config: GameConfig,
  events: DomainEvent[],
): GameState {
  let state: GameState = {
    ...initialState,
    phase: 'MOVING',
    pendingInteraction: null,
  };
  let remaining = Math.max(0, Math.trunc(stepsToMove));
  let movedAnyStep = false;

  while (remaining > 0) {
    const player = state.players[playerId];
    if (!player || player.bankrupt) {
      break;
    }

    let options: readonly NodeId[];
    if (player.forcedNextNodeId) {
      const allNeighbors = getNeighbors(config.map, player.position, state.bridges);
      if (allNeighbors.includes(player.forcedNextNodeId)) {
        options = [player.forcedNextNodeId];
      } else {
        state = withPlayer(state, playerId, (p) => ({ ...p, forcedNextNodeId: null }));
        options = getForwardNeighbors(
          config.map,
          player.position,
          player.lastNodeId,
          state.bridges,
        );
      }
    } else {
      options = getForwardNeighbors(
        config.map,
        player.position,
        player.lastNodeId,
        state.bridges,
      );
    }

    if (options.length === 0) {
      remaining = 0;
      if (!movedAnyStep) {
        return { ...clearMoveTransient(state, playerId), phase: 'POST_ROLL_ACTION', pendingInteraction: null };
      }
      break;
    }

    if (options.length >= 2) {
      const lookaheads: Record<NodeId, BranchLookaheadSummary> = {};
      for (const optionId of options) {
        lookaheads[optionId] = getBranchLookahead(
          config.map,
          player.position,
          optionId,
          state.bridges,
          6,
        );
      }
      events.push({
        type: 'junction:paused',
        playerId,
        nodeId: player.position,
        options,
        remainingSteps: remaining,
      });
      return {
        ...state,
        phase: 'MOVING',
        pendingInteraction: {
          kind: 'JUNCTION_CHOICE',
          playerId,
          nodeId: player.position,
          remainingSteps: remaining,
          options,
          lookaheads,
        },
      };
    }

    const nextNodeId = options[0];
    if (!nextNodeId) {
      break;
    }
    const stepOutcome = stepIntoNode(state, playerId, nextNodeId, remaining - 1, config, events);
    movedAnyStep = true;
    state = stepOutcome.state;
    remaining = stepOutcome.remainingSteps;
    if (stepOutcome.pausedForInteraction) {
      return state;
    }
    if (stepOutcome.stoppedByBarricade) {
      break;
    }
  }

  return settleLanding(clearMoveTransient(state, playerId), playerId, config, events);
}

/**
 * 单步踏入目标节点并执行全部“路过钩子”。
 */
export function stepIntoNode(
  initialState: GameState,
  playerId: PlayerId,
  toNodeId: NodeId,
  remainingAfterStep: number,
  config: GameConfig,
  events: DomainEvent[],
): {
  readonly state: GameState;
  readonly remainingSteps: number;
  readonly stoppedByBarricade: boolean;
  readonly pausedForInteraction?: boolean;
} {
  const player = initialState.players[playerId];
  const fromNodeId = player?.position ?? toNodeId;
  const stepGoldBonus = player?.activeMoveStepGoldBonus ?? 0;

  let state = withPlayer(initialState, playerId, (p) => ({
    ...p,
    lastNodeId: fromNodeId,
    position: toNodeId,
    forcedNextNodeId: null,
    cash: p.cash + stepGoldBonus,
  }));

  events.push({
    type: 'token:stepped',
    playerId,
    fromNodeId,
    toNodeId,
    remainingSteps: remainingAfterStep,
  });

  if (stepGoldBonus > 0) {
    events.push({
      type: 'reward:granted',
      playerId,
      gold: stepGoldBonus,
    });
  }

  const mapNode = getNodeById(config.map, toNodeId);
  const nodeState = state.nodes[toNodeId];

  // 0. 路过/停留遗物与天赋被动（岔路罗盘 / 荒野勘探 / 顺手牵羊）
  const activeSteppingPlayer = state.players[playerId];
  if (activeSteppingPlayer && !activeSteppingPlayer.bankrupt) {
    if (
      activeSteppingPlayer.relics.includes('junction_compass') &&
      getNeighbors(config.map, toNodeId, state.bridges).length >= 3
    ) {
      const compassGold = config.balance.junctionCompassGold;
      const compassTimber = config.balance.junctionCompassTimber;
      state = withPlayer(state, playerId, (p) => ({
        ...p,
        cash: p.cash + compassGold,
        timber: p.timber + compassTimber,
      }));
      events.push({
        type: 'relic:triggered',
        playerId,
        relicId: 'junction_compass',
        gold: compassGold,
        timber: compassTimber,
      });
      events.push({
        type: 'reward:granted',
        playerId,
        gold: compassGold,
        timber: compassTimber,
      });
    }

    if (
      activeSteppingPlayer.talents.includes('wild_exploration') &&
      nodeState &&
      isBuyableTerrain(nodeState.terrain) &&
      nodeState.ownerId === null
    ) {
      const exploreGold = config.balance.wildExplorationGold;
      const timberRoll = nextFloat(state.rngState);
      state = { ...state, rngState: timberRoll.nextState };
      const exploreTimber =
        timberRoll.value < config.balance.wildExplorationTimberChance ? 1 : 0;
      state = withPlayer(state, playerId, (p) => ({
        ...p,
        cash: p.cash + exploreGold,
        timber: p.timber + exploreTimber,
      }));
      events.push({
        type: 'reward:granted',
        playerId,
        gold: exploreGold,
        timber: exploreTimber > 0 ? exploreTimber : undefined,
      });
    }

    if (activeSteppingPlayer.talents.includes('opportunist_hand')) {
      const maxSteal = config.balance.opportunistHandStealGold;
      for (const otherId of state.playerOrder) {
        if (otherId === playerId) continue;
        const other = state.players[otherId];
        if (!other || other.bankrupt || other.position !== toNodeId) continue;
        const stolen = Math.min(other.cash, maxSteal);
        if (stolen > 0) {
          state = withPlayer(state, otherId, (o) => ({ ...o, cash: o.cash - stolen }));
          state = withPlayer(state, playerId, (p) => ({ ...p, cash: p.cash + stolen }));
          events.push({ type: 'reward:granted', playerId, gold: stolen });
        }
      }
    }
  }

  // 先判定是否会被非本人路障强制停步（防止秘境/起锚港误按“路过”处理导致双结算或丢 3 选 1）
  const willStopByBarricade =
    nodeState !== undefined &&
    nodeState.barricadeOwnerId !== null &&
    nodeState.barricadeOwnerId !== playerId;
  const effectiveRemaining = willStopByBarricade ? 0 : remainingAfterStep;

  // 1. 路过检查点自动盖章
  if (mapNode && mapNode.terrain === 'checkpoint') {
    const islandId: IslandId = mapNode.islandId;
    const current = state.players[playerId];
    if (current && !current.stamps.includes(islandId) && current.stamps.length < MAX_STAMPS) {
      const nextStamps = [...current.stamps, islandId];
      state = withPlayer(state, playerId, (p) => ({
        ...p,
        stamps: nextStamps,
      }));
      events.push({
        type: 'stamp:collected',
        playerId,
        islandId,
        totalStamps: nextStamps.length,
      });
    }
  }

  // 2. 路过起锚港（仍有有效余步且该格无机器人强停风险）自动触发回港清算；停留或有机器人时交由对应分支单次清算
  if (
    mapNode &&
    mapNode.terrain === 'start' &&
    effectiveRemaining > 0 &&
    nodeState?.rpsRobotPool === null
  ) {
    state = settleHarbor(state, playerId, config, events, false);
  }

  // 3. 路过首登未勘探秘境（仍有有效余步时随机发奖避免阻断步进；停留/被拦停则挂起 FIRST_DISCOVERY_CHOICE）
  if (mapNode && mapNode.isSecret && nodeState && !nodeState.secretDiscovered) {
    state = withNode(state, toNodeId, (n) => ({ ...n, secretDiscovered: true }));
    events.push({ type: 'secret:discovered', playerId, nodeId: toNodeId });

    if (effectiveRemaining > 0 || nodeState.rpsRobotPool !== null) {
      const roll = nextInt(state.rngState, 0, 2);
      state = { ...state, rngState: roll.nextState };
      const rewardKind = roll.value === 0 ? 'GOLD' : roll.value === 1 ? 'MATERIALS' : 'ITEM';
      state = applyFirstDiscoveryReward(state, playerId, rewardKind, events, false);
    } else {
      state = {
        ...state,
        pendingInteraction: {
          kind: 'FIRST_DISCOVERY_CHOICE',
          playerId,
          nodeId: toNodeId,
        },
      };
    }
  }

  // 4. 路过/停留「自动猜拳机器人」：全员（含放置者本人）均须比骰
  const duel = encounterRobot(state, playerId, toNodeId, fromNodeId,
    remainingAfterStep, willStopByBarricade, config, events);
  if (duel) {
    return { state: duel, remainingSteps: 0, stoppedByBarricade: false, pausedForInteraction: true };
  }

  // 5. 路过非本人放置路障强制停步（放置者本人经过不拦截；钢铁防线天赋额外罚敌 220 金币）
  if (willStopByBarricade && nodeState && nodeState.barricadeOwnerId !== null) {
    const bar = applyBarricadeTrigger(state, playerId, toNodeId, config, events);
    if (bar.pausedForDebt) {
      return {
        state: clearMoveTransient(bar.state, playerId),
        remainingSteps: 0,
        stoppedByBarricade: true,
        pausedForInteraction: true,
      };
    }
    return { state: bar.state, remainingSteps: 0, stoppedByBarricade: true };
  }

  return { state, remainingSteps: remainingAfterStep, stoppedByBarricade: false };
}

/**
 * 执行玩家破产清算：全部领地归零变无主，致死债主获 500 金币击杀赏金。
 */
export function declarePlayerBankruptcy(
  state: GameState,
  playerId: PlayerId,
  creditorId: PlayerId | null,
  config: GameConfig,
  events: DomainEvent[],
): GameState {
  let next = withPlayer(state, playerId, (p) => ({
    ...p,
    bankrupt: true,
    cash: 0,
    timber: 0,
    crystal: 0,
    stamps: [],
  }));

  const nextNodes: Record<NodeId, NodeRuntimeState> = {};
  for (const [nodeId, node] of Object.entries(next.nodes)) {
    const clearBarricade = node.barricadeOwnerId === playerId;
    if (node.ownerId === playerId) {
      nextNodes[nodeId] = {
        ...node,
        ownerId: null,
        level: 0,
        evolution: null,
        mortgaged: false,
        barricadeOwnerId: clearBarricade ? null : node.barricadeOwnerId,
      };
    } else if (clearBarricade) {
      nextNodes[nodeId] = {
        ...node,
        barricadeOwnerId: null,
      };
    } else {
      nextNodes[nodeId] = node;
    }
  }
  next = { ...next, nodes: nextNodes, pendingInteraction: null };

  let bountyPaid = 0;
  if (creditorId && creditorId !== playerId) {
    const creditor = next.players[creditorId];
    if (creditor && !creditor.bankrupt) {
      bountyPaid = config.balance.killBountyGold;
      next = withPlayer(next, creditorId, (c) => ({
        ...c,
        cash: c.cash + bountyPaid,
      }));
    }
  }

  events.push({ type: 'player:bankrupt', playerId, creditorId, bountyPaid });
  if (creditorId && creditorId !== playerId) {
    next = checkAndAdvanceBounties(next, creditorId, 'ELIMINATE_OPPONENT', config, events);
  }
  return next;
}

/**
 * 仅判定「场上仅存唯一存活玩家」的淘汰制胜利（用于回合中非当前玩家认输/离场时安全判胜，不绕过回合初远征税抢跑净现金胜利）。
 */
export function checkEliminationVictory(
  state: GameState,
  events: DomainEvent[],
): GameState {
  if (state.pendingInteraction !== null || state.phase === 'GAME_OVER') {
    return state;
  }

  const alivePlayers = state.playerOrder
    .map((id) => state.players[id])
    .filter((p): p is PlayerState => p !== undefined && !p.bankrupt);

  if (alivePlayers.length === 1 && state.playerOrder.length > 1) {
    const soleWinner = alivePlayers[0];
    if (soleWinner && state.options.victoryMode !== 'sandbox') {
      events.push({
        type: 'victory:triggered',
        winnerId: soleWinner.id,
        reason: 'ELIMINATION',
      });
      return {
        ...state,
        phase: 'LANDING_SETTLEMENT',
        pendingInteraction: {
          kind: 'VICTORY_PROMPT',
          winnerId: soleWinner.id,
          reason: 'ELIMINATION',
        },
      };
    }
  }

  return state;
}

/**
 * 回合初（完成远征税扣缴后）胜利条件判定。
 */
export function checkVictoryAtTurnStart(
  state: GameState,
  activePlayerId: PlayerId,
  events: DomainEvent[],
): GameState {
  if (state.pendingInteraction !== null || state.phase === 'GAME_OVER') {
    return state;
  }

  const afterElimination = checkEliminationVictory(state, events);
  if (afterElimination !== state) {
    return afterElimination;
  }

  if (state.options.victoryMode === 'dual' && !state.options.endlessMode) {
    const active = state.players[activePlayerId];
    if (active && !active.bankrupt && active.cash >= state.options.cashGoal) {
      events.push({
        type: 'victory:triggered',
        winnerId: active.id,
        reason: 'CASH_GOAL',
      });
      return {
        ...state,
        phase: 'LANDING_SETTLEMENT',
        pendingInteraction: {
          kind: 'VICTORY_PROMPT',
          winnerId: active.id,
          reason: 'CASH_GOAL',
        },
      };
    }
  }

  return state;
}

/**
 * 偿债后按 resumeStep 原位恢复后续结算流程（N1 挂起恢复式状态机）。
 */
export function resumeAfterDebt(
  state: GameState,
  playerId: PlayerId,
  resumeStep: DebtResumeStep,
  config: GameConfig,
  events: DomainEvent[] = [],
): GameState {
  switch (resumeStep.kind) {
    case 'AFTER_TOLL_BUYOUT': {
      const player = state.players[playerId];
      const node = state.nodes[resumeStep.nodeId];
      if (!player || player.bankrupt || !node || node.ownerId !== resumeStep.ownerId) {
        return { ...state, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
      }
      let next = state;
      // Lv.4 虹吸收税要塞被动：敌方踩中并存活后额外掠夺 1 秘晶（无秘晶则掠夺最多 2 建材）
      if (node.evolution === 'fortress') {
        const owner = next.players[resumeStep.ownerId];
        if (owner && !owner.bankrupt) {
          let crystalStolen = 0;
          let timberStolen = 0;
          if (player.crystal > 0) {
            crystalStolen = Math.min(player.crystal, config.balance.fortressSiphonCrystal);
          } else if (player.timber > 0) {
            timberStolen = Math.min(player.timber, config.balance.fortressSiphonTimberFallback);
          }
          if (crystalStolen > 0 || timberStolen > 0) {
            next = withPlayer(next, playerId, (p) => ({
              ...p,
              crystal: p.crystal - crystalStolen,
              timber: p.timber - timberStolen,
            }));
            next = withPlayer(next, resumeStep.ownerId, (o) => ({
              ...o,
              crystal: o.crystal + crystalStolen,
              timber: o.timber + timberStolen,
            }));
            events.push({
              type: 'fortress:siphoned',
              ownerId: resumeStep.ownerId,
              victimId: playerId,
              nodeId: resumeStep.nodeId,
              crystalStolen,
              timberStolen,
            });
          }
        }
      }
      return {
        ...next,
        phase: 'LANDING_SETTLEMENT',
        pendingInteraction: {
          kind: 'TILE_ACTION',
          playerId,
          nodeId: resumeStep.nodeId,
          actions: ['HOSTILE_BUYOUT', 'SKIP'],
        },
      };
    }
    case 'AFTER_EXPEDITION_TAX':
      return { ...state, phase: 'PRE_ROLL_ACTION', pendingInteraction: null };
    case 'AFTER_HAZARD':
      return { ...state, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
    case 'AFTER_BARRICADE_FINE': {
      const player = state.players[playerId];
      if (!player || player.bankrupt) {
        return {
          ...clearMoveTransient(state, playerId),
          phase: 'POST_ROLL_ACTION',
          pendingInteraction: null,
        };
      }
      if (resumeStep.pendingFirstDiscovery) {
        return {
          ...clearMoveTransient(state, playerId),
          phase: 'LANDING_SETTLEMENT',
          pendingInteraction: {
            kind: 'FIRST_DISCOVERY_CHOICE',
            playerId,
            nodeId: resumeStep.nodeId,
          },
        };
      }
      return settleLanding(
        clearMoveTransient({ ...state, pendingInteraction: null }, playerId),
        playerId,
        config,
        events,
      );
    }
    case 'AFTER_ROBOT_DUEL': {
      const player = state.players[playerId];
      if (!player || player.bankrupt) {
        return { ...clearMoveTransient(state, playerId), phase: 'POST_ROLL_ACTION', pendingInteraction: null };
      }
      // 偿债后将 42 金币罚金入机器人奖池并恢复反向状态与余步
      let next = withNode(state, resumeStep.nodeId, (n) =>
        n.rpsRobotPool !== null
          ? { ...n, rpsRobotPool: n.rpsRobotPool + config.balance.rpsRobotPenaltyGold }
          : n,
      );
      next = withPlayer(next, playerId, (p) => ({
        ...p,
        robotReversalsThisMove: resumeStep.robotReversalsThisMove,
        forcedNextNodeId:
          resumeStep.remainingSteps > 0 ? resumeStep.reversedFromNodeId : null,
      }));
      if (resumeStep.remainingSteps > 0) {
        const mapNode = getNodeById(config.map, resumeStep.nodeId);
        if (mapNode && mapNode.terrain === 'start') {
          next = settleHarbor(next, playerId, config, events, false);
        }
        return advanceMovement(
          { ...next, pendingInteraction: null },
          playerId,
          resumeStep.remainingSteps,
          config,
          events,
        );
      }
      if (resumeStep.stoppedByBarricade) {
        const bar = applyBarricadeTrigger(
          { ...next, pendingInteraction: null },
          playerId,
          resumeStep.nodeId,
          config,
          events,
        );
        if (bar.pausedForDebt) {
          return clearMoveTransient(bar.state, playerId);
        }
        next = bar.state;
      }
      return finishArrival(
        clearMoveTransient({ ...next, pendingInteraction: null }, playerId),
        playerId,
        config,
        events,
        resumeStep.warpArrival,
      );
    }
  }
}

/**
 * 统一支付/挂起债务入口：人类余额不足挂起 DEBT_LIQUIDATION，AI 按价值由低到高自动变现求生。
 */
export function settlePaymentOrDebt(
  state: GameState,
  payerId: PlayerId,
  creditorId: PlayerId | null,
  amountDue: number,
  resumeStep: DebtResumeStep,
  config: GameConfig,
  events: DomainEvent[],
): GameState {
  const payer = state.players[payerId];
  if (!payer || payer.bankrupt) {
    return resumeAfterDebt(state, payerId, resumeStep, config, events);
  }
  const safeDue = Math.max(0, Math.round(amountDue));
  if (payer.cash >= safeDue) {
    let next = withPlayer(state, payerId, (p) => ({ ...p, cash: p.cash - safeDue }));
    if (creditorId && creditorId !== payerId) {
      next = withPlayer(next, creditorId, (c) => ({ ...c, cash: c.cash + safeDue }));
    }
    return resumeAfterDebt(next, payerId, resumeStep, config, events);
  }

  // 人类玩家：挂起债务进入交互式 S14 赎身面板
  if (payer.isHuman) {
    events.push({ type: 'debt:triggered', playerId: payerId, creditorId, amountDue: safeDue });
    return {
      ...state,
      phase: 'LANDING_SETTLEMENT',
      pendingInteraction: {
        kind: 'DEBT_LIQUIDATION',
        playerId: payerId,
        creditorId,
        amountDue: safeDue,
        resumeStep,
      },
    };
  }

  // AI 玩家：按建材 -> 秘晶 -> 低价值未抵押领地顺序自动变现求生
  let next = state;
  let cash = payer.cash;

  while (cash < safeDue && (next.players[payerId]?.timber ?? 0) > 0) {
    cash += next.marketPrices.timber;
    next = withPlayer(next, payerId, (p) => ({
      ...p,
      timber: p.timber - 1,
      cash: p.cash + next.marketPrices.timber,
    }));
  }
  while (cash < safeDue && (next.players[payerId]?.crystal ?? 0) > 0) {
    cash += next.marketPrices.crystal;
    next = withPlayer(next, payerId, (p) => ({
      ...p,
      crystal: p.crystal - 1,
      cash: p.cash + next.marketPrices.crystal,
    }));
  }

  if (cash < safeDue) {
    const mortgageCandidates = Object.values(next.nodes)
      .filter((n) => n.ownerId === payerId && !n.mortgaged && isBuyableTerrain(n.terrain))
      .map((n) => {
        const y = calculateNodeYield(next, n.nodeId, config);
        const yieldVal =
          y.gold +
          y.timber * next.marketPrices.timber +
          y.crystal * next.marketPrices.crystal;
        const tollVal = calculateNodeToll(next, n.nodeId, null, config).total * 0.45;
        const synergyVal = countAdjacentSameOwner(next, n.nodeId, config) * 160;
        const meta = getNodeById(config.map, n.nodeId);
        const chokeVal = meta?.isChokepoint ? 220 : 0;
        const evoVal = n.evolution ? 850 : 0;
        const levelVal = (Math.max(1, n.level) - 1) * 190;
        const terrainPenalty = n.terrain === 'swamp' ? -120 : 0;
        return {
          nodeId: n.nodeId,
          efficiency: yieldVal + tollVal + synergyVal + chokeVal + evoVal + levelVal + terrainPenalty,
          value: calculateMortgageValue(TERRAIN_DEFINITIONS[n.terrain].basePrice, n.level, config),
        };
      })
      .sort((a, b) => {
        if (a.efficiency !== b.efficiency) return a.efficiency - b.efficiency;
        if (a.value !== b.value) return a.value - b.value;
        return a.nodeId.localeCompare(b.nodeId);
      });

    for (const candidate of mortgageCandidates) {
      if (cash >= safeDue) break;
      cash += candidate.value;
      next = withNode(next, candidate.nodeId, (n) => ({ ...n, mortgaged: true }));
      next = withPlayer(next, payerId, (p) => ({ ...p, cash: p.cash + candidate.value }));
      events.push({
        type: 'property:mortgaged',
        playerId: payerId,
        nodeId: candidate.nodeId,
        goldReceived: candidate.value,
      });
    }
  }

  if (cash < safeDue) {
    const sellCandidates = Object.values(next.nodes)
      .filter((n) => n.ownerId === payerId && isBuyableTerrain(n.terrain))
      .map((n) => {
        const sellVal = calculatePropertySellValue(
          TERRAIN_DEFINITIONS[n.terrain].basePrice,
          n.level,
          n.mortgaged,
          config,
        );
        return {
          nodeId: n.nodeId,
          wasMortgaged: n.mortgaged,
          level: n.level,
          value: sellVal,
        };
      })
      .filter((c) => c.value > 0)
      .sort((a, b) => a.level - b.level || a.value - b.value || a.nodeId.localeCompare(b.nodeId));

    for (const candidate of sellCandidates) {
      if (cash >= safeDue) break;
      cash += candidate.value;
      next = withNode(next, candidate.nodeId, (n) => ({
        ...n,
        ownerId: null,
        level: 0,
        evolution: null,
        mortgaged: false,
      }));
      next = withPlayer(next, payerId, (p) => ({ ...p, cash: p.cash + candidate.value }));
      events.push({
        type: 'property:sold',
        playerId: payerId,
        nodeId: candidate.nodeId,
        wasMortgaged: candidate.wasMortgaged,
        goldReceived: candidate.value,
      });
    }
  }

  if (cash < safeDue) {
    return declarePlayerBankruptcy(next, payerId, creditorId, config, events);
  }

  next = withPlayer(next, payerId, (p) => ({ ...p, cash: p.cash - safeDue }));
  if (creditorId && creditorId !== payerId) {
    next = withPlayer(next, creditorId, (c) => ({ ...c, cash: c.cash + safeDue }));
  }
  events.push({ type: 'debt:resolved', playerId: payerId, amountPaid: safeDue });
  return resumeAfterDebt(next, payerId, resumeStep, config, events);
}

/**
 * 回合初征收野外远征税（停己方领地或起锚港免除）。
 */
export function collectExpeditionTaxAtTurnStart(
  state: GameState,
  playerId: PlayerId,
  config: GameConfig,
  events: DomainEvent[],
): GameState {
  const tax = calculateExpeditionTax(state, playerId, config);
  if (tax <= 0) {
    return { ...state, phase: 'PRE_ROLL_ACTION', pendingInteraction: null };
  }
  events.push({ type: 'tax:collected', playerId, turn: state.turn, amount: tax });
  return settlePaymentOrDebt(
    state,
    playerId,
    null,
    tax,
    { kind: 'AFTER_EXPEDITION_TAX' },
    config,
    events,
  );
}

/**
 * 完成敌方地块过路费支付（支持人类自选护盾 / AI 自动护盾 / 债务挂起恢复强买）。
 */
export function applyEnemyToll(
  state: GameState,
  payerId: PlayerId,
  nodeId: NodeId,
  amount: number,
  shieldUsed: boolean,
  config: GameConfig,
  events: DomainEvent[],
): GameState {
  const node = state.nodes[nodeId];
  const ownerId = node?.ownerId;
  if (!ownerId || ownerId === payerId) {
    return { ...state, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
  }
  const safeAmount = Math.max(0, Math.round(amount));
  let next = state;
  if (shieldUsed) {
    next = withPlayer(next, payerId, (p) => ({
      ...p,
      shieldStacks: Math.max(0, p.shieldStacks - 1),
    }));
  }
  events.push({
    type: 'toll:paid',
    payerId,
    ownerId,
    nodeId,
    amount: safeAmount,
    shieldUsed,
  });
  return settlePaymentOrDebt(
    next,
    payerId,
    ownerId,
    safeAmount,
    { kind: 'AFTER_TOLL_BUYOUT', nodeId, ownerId },
    config,
    events,
  );
}

/**
 * 落点结算：处理首登秘境停留、起锚港、12 类公共设施与冷却跳过。
 */
export function settleLanding(
  initialState: GameState,
  playerId: PlayerId,
  config: GameConfig,
  events: DomainEvent[],
): GameState {
  let state: GameState = { ...initialState, phase: 'LANDING_SETTLEMENT' };
  const player = state.players[playerId];
  if (!player) {
    return { ...state, phase: 'POST_ROLL_ACTION' };
  }

  // 若踏入终点为未勘探秘境，优先处理首登 3 选 1 弹窗
  if (
    state.pendingInteraction &&
    state.pendingInteraction.kind === 'FIRST_DISCOVERY_CHOICE' &&
    state.pendingInteraction.nodeId === player.position
  ) {
    return state;
  }

  const nodeState = state.nodes[player.position];
  const mapNode = getNodeById(config.map, player.position);
  if (!nodeState || !mapNode) {
    return { ...state, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
  }

  const terrain = nodeState.terrain;

  // 起锚港湾
  if (terrain === 'start') {
    state = settleHarbor(state, playerId, config, events, true);
    if (state.pendingInteraction?.kind === 'ITEM_OVERFLOW_CHOICE') {
      return { ...state, phase: 'LANDING_SETTLEMENT' };
    }
    return { ...state, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
  }

  // 区域检查点（已在路过阶段盖章）
  if (terrain === 'checkpoint') {
    return { ...state, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
  }

  // 公共设施冷却校验（冷却中不触发奖励也不弹空窗）
  if (nodeState.cooldownRemaining > 0) {
    events.push({
      type: 'facility:cooldownSkipped',
      playerId,
      nodeId: nodeState.nodeId,
      terrain,
      cooldownRemaining: nodeState.cooldownRemaining,
    });
    return { ...state, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
  }

  const terrainDef = TERRAIN_DEFINITIONS[terrain];

  switch (terrain) {
    case 'supply': {
      events.push({ type: 'facility:triggered', playerId, nodeId: nodeState.nodeId, terrain });
      state = withNode(state, nodeState.nodeId, (n) => ({
        ...n,
        cooldownRemaining: terrainDef.cooldownTurns,
      }));
      state = withPlayer(state, playerId, (p) => ({ ...p, timber: p.timber + 1 }));
      events.push({ type: 'reward:granted', playerId, timber: 1 });
      state = grantRandomItem(state, playerId, events, {
        promptOverflowForHuman: true,
        source: 'supply',
        resumePhase: 'POST_ROLL_ACTION',
      });
      if (state.pendingInteraction?.kind === 'ITEM_OVERFLOW_CHOICE') {
        return { ...state, phase: 'LANDING_SETTLEMENT' };
      }
      return { ...state, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
    }
    case 'relic': {
      events.push({ type: 'facility:triggered', playerId, nodeId: nodeState.nodeId, terrain });
      state = withNode(state, nodeState.nodeId, (n) => ({
        ...n,
        cooldownRemaining: terrainDef.cooldownTurns,
      }));
      state = grantRandomRelic(state, playerId, events);
      return { ...state, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
    }
    case 'market': {
      events.push({ type: 'facility:triggered', playerId, nodeId: nodeState.nodeId, terrain });
      state = withNode(state, nodeState.nodeId, (n) => ({
        ...n,
        cooldownRemaining: terrainDef.cooldownTurns,
      }));
      const offers: ItemId[] = [];
      const pool: ItemId[] = [...ALL_ITEM_IDS];
      const offerCount = Math.min(config.balance.market.stallOfferCount, pool.length);
      for (let i = 0; i < offerCount; i += 1) {
        const picked = pickOne(state.rngState, pool);
        state = { ...state, rngState: picked.nextState };
        if (picked.value) {
          offers.push(picked.value);
          const pickedIndex = pool.indexOf(picked.value);
          if (pickedIndex >= 0) {
            pool.splice(pickedIndex, 1);
          }
        }
      }
      return {
        ...state,
        phase: 'LANDING_SETTLEMENT',
        pendingInteraction: {
          kind: 'BLACK_MARKET_STALL',
          playerId,
          nodeId: nodeState.nodeId,
          offerItemIds: offers,
          blindBoxPrice: config.balance.market.blindBoxPrice,
        },
      };
    }
    case 'mystery': {
      events.push({ type: 'facility:triggered', playerId, nodeId: nodeState.nodeId, terrain });
      state = withNode(state, nodeState.nodeId, (n) => ({
        ...n,
        cooldownRemaining: terrainDef.cooldownTurns,
      }));
      const pickedEvent = pickOne(state.rngState, MYSTERY_EVENT_IDS);
      state = { ...state, rngState: pickedEvent.nextState };
      const eventId = pickedEvent.value;
      if (!eventId) {
        return { ...state, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
      }
      return {
        ...state,
        phase: 'LANDING_SETTLEMENT',
        pendingInteraction: {
          kind: 'MYSTERY_CHOICE',
          playerId,
          nodeId: nodeState.nodeId,
          eventId,
        },
      };
    }
    case 'portal': {
      const target = config.map.nodes.find(
        (n) =>
          n.terrain === 'portal' &&
          n.portalPairId !== undefined &&
          n.portalPairId === mapNode.portalPairId &&
          n.id !== mapNode.id,
      );
      if (!target) {
        return { ...state, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
      }
      events.push({ type: 'facility:triggered', playerId, nodeId: nodeState.nodeId, terrain });
      return {
        ...state,
        phase: 'LANDING_SETTLEMENT',
        pendingInteraction: {
          kind: 'PORTAL_CHOICE',
          playerId,
          nodeId: nodeState.nodeId,
          targetNodeId: target.id,
        },
      };
    }
    case 'hazard': {
      // 天赋「岛屿主权」：踩中深渊险地反转为 +160 金币 + 1 秘晶，免罚且不耗护盾
      if (player.talents.includes('island_sovereignty')) {
        const gainGold = config.balance.islandSovereigntyHazardGold;
        const gainCrystal = config.balance.islandSovereigntyHazardCrystal;
        state = withPlayer(state, playerId, (p) => ({
          ...p,
          cash: p.cash + gainGold,
          crystal: p.crystal + gainCrystal,
        }));
        events.push({
          type: 'reward:granted',
          playerId,
          gold: gainGold,
          crystal: gainCrystal,
        });
        return { ...state, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
      }

      const roll = nextFloat(state.rngState);
      state = { ...state, rngState: roll.nextState };
      const crystalFound = roll.value < config.balance.hazardCrystalChance ? 1 : 0;

      if (crystalFound > 0) {
        state = withPlayer(state, playerId, (p) => ({
          ...p,
          crystal: p.crystal + crystalFound,
        }));
      }

      // 持有减伤护盾时遭遇深渊险地自动消耗 1 层全额免疫罚金
      if (player.shieldStacks > 0) {
        state = withPlayer(state, playerId, (p) => ({
          ...p,
          shieldStacks: Math.max(0, p.shieldStacks - 1),
        }));
        events.push({
          type: 'hazard:blockedByShield',
          playerId,
          nodeId: nodeState.nodeId,
          crystalFound,
        });
        return { ...state, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
      }

      const crisisMul = computeCrisisMultiplier(state, config);
      const rawPenalty = Math.round(config.balance.hazardBasePenalty * crisisMul);

      events.push({
        type: 'hazard:struck',
        playerId,
        nodeId: nodeState.nodeId,
        goldLost: rawPenalty,
        crystalFound,
      });

      return settlePaymentOrDebt(
        state,
        playerId,
        null,
        rawPenalty,
        { kind: 'AFTER_HAZARD', nodeId: nodeState.nodeId },
        config,
        events,
      );
    }
    default: {
      // 可购地：无主可购 / 己方未抵押发 40% 巡视补贴并可免费就地升级（不耗远程额度）
      if (nodeState.ownerId === null) {
        return {
          ...state,
          phase: 'LANDING_SETTLEMENT',
          pendingInteraction: {
            kind: 'TILE_ACTION',
            playerId,
            nodeId: nodeState.nodeId,
            actions: ['BUY', 'SKIP'],
          },
        };
      }
      if (nodeState.ownerId === playerId && !nodeState.mortgaged) {
        const subsidy = calculateInspectionSubsidy(state, nodeState.nodeId, config);
        if (subsidy > 0) {
          state = withPlayer(state, playerId, (p) => ({
            ...p,
            cash: p.cash + subsidy,
          }));
          events.push({
            type: 'inspection:paid',
            playerId,
            nodeId: nodeState.nodeId,
            goldEarned: subsidy,
          });
        }
        const actions: Array<'FREE_UPGRADE' | 'SKIP'> =
          nodeState.level < 4 ? ['FREE_UPGRADE', 'SKIP'] : ['SKIP'];
        return {
          ...state,
          phase: 'LANDING_SETTLEMENT',
          pendingInteraction: {
            kind: 'TILE_ACTION',
            playerId,
            nodeId: nodeState.nodeId,
            actions,
          },
        };
      }
      if (nodeState.ownerId !== playerId && !nodeState.mortgaged) {
        const toll = calculateNodeToll(state, nodeState.nodeId, playerId, config);
        if (toll.total <= 0) {
          return {
            ...state,
            phase: 'LANDING_SETTLEMENT',
            pendingInteraction: {
              kind: 'TILE_ACTION',
              playerId,
              nodeId: nodeState.nodeId,
              actions: ['HOSTILE_BUYOUT', 'SKIP'],
            },
          };
        }

        if (player.shieldStacks > 0) {
          if (player.isHuman && toll.total >= config.balance.humanShieldPromptMinToll) {
            return {
              ...state,
              phase: 'LANDING_SETTLEMENT',
              pendingInteraction: {
                kind: 'SHIELD_CHOICE',
                playerId,
                nodeId: nodeState.nodeId,
                rawToll: toll.total,
                shieldedToll: toll.shieldedTotal,
              },
            };
          }
          if (!player.isHuman && toll.total >= config.balance.aiShieldAutoMinToll) {
            return applyEnemyToll(
              state,
              playerId,
              nodeState.nodeId,
              toll.shieldedTotal,
              true,
              config,
              events,
            );
          }
        }

        return applyEnemyToll(
          state,
          playerId,
          nodeState.nodeId,
          toll.total,
          false,
          config,
          events,
        );
      }
      return {
        ...state,
        phase: 'POST_ROLL_ACTION',
        pendingInteraction: null,
      };
    }
  }
}

export function tickFacilityCooldowns(state: GameState): GameState {
  const nextNodes: Record<NodeId, NodeRuntimeState> = {};
  let changed = false;

  for (const [nodeId, node] of Object.entries(state.nodes)) {
    if (node.cooldownRemaining > 0) {
      nextNodes[nodeId] = { ...node, cooldownRemaining: node.cooldownRemaining - 1 };
      changed = true;
    } else {
      nextNodes[nodeId] = node;
    }
  }

  return changed ? { ...state, nodes: nextNodes } : state;
}
