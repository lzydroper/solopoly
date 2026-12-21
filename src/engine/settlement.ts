import { MAX_INVENTORY_SIZE, MAX_STAMPS } from '../config/constants.ts';
import { isBuyableTerrain, TERRAIN_DEFINITIONS } from '../config/entities.ts';
import type { IslandId, ItemId, NodeId, PlayerId, RelicId } from '../types/ids.ts';
import {
  calculateExpeditionTax,
  calculateInspectionSubsidy,
  calculateMortgageValue,
  calculateNodeToll,
  calculateNodeYield,
  computeVaultLevel,
  getVaultSettlementBonusRatio,
} from './economy.ts';
import type { DomainEvent } from './events.ts';
import { nextFloat, nextInt, pickOne } from './rng.ts';
import {
  ALL_ITEM_IDS,
  ALL_RELIC_IDS,
  type DebtResumeStep,
  type GameConfig,
  type GameState,
  type NodeRuntimeState,
  type PlayerState,
} from './state.ts';
import {
  getBranchLookahead,
  getForwardNeighbors,
  getNodeById,
  type BranchLookaheadSummary,
} from './topology.ts';

export const BLACK_MARKET_BLIND_BOX_PRICE = 140;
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

export function grantRandomItem(
  state: GameState,
  playerId: PlayerId,
  events: DomainEvent[],
): GameState {
  const player = state.players[playerId];
  if (!player) {
    return state;
  }
  if (player.items.length >= MAX_INVENTORY_SIZE) {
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
export function settleHarbor(
  state: GameState,
  playerId: PlayerId,
  config: GameConfig,
  events: DomainEvent[],
): GameState {
  const player = state.players[playerId];
  if (!player) {
    return state;
  }
  const stampCount = Math.min(player.stamps.length, MAX_STAMPS);
  const tier = config.balance.stampSettlementTiers[stampCount];
  if (!tier) {
    return state;
  }

  let totalBaseGold = 0;
  let totalTimber = 0;
  let totalBaseCrystal = 0;

  for (const node of Object.values(state.nodes)) {
    if (node.ownerId === playerId && !node.mortgaged && isBuyableTerrain(node.terrain)) {
      const y = calculateNodeYield(state, node.nodeId, config);
      totalBaseGold += y.gold;
      totalTimber += y.timber;
      totalBaseCrystal += y.crystal;
    }
  }

  const vaultBonusRatio = getVaultSettlementBonusRatio(player.vaultLevel, config);
  const abacusBonus = player.relics.includes('golden_abacus') ? 0.25 : 0;
  const settlementMul = 1 + vaultBonusRatio + abacusBonus;

  const goldFromYield = Math.round(totalBaseGold * tier.multiplier * settlementMul);
  const goldEarned = goldFromYield + tier.bonusGold;
  const timberEarned =
    stampCount === 0
      ? 0
      : totalTimber + (player.relics.includes('emerald_seed') ? stampCount : 0);
  const crystalEarned =
    (stampCount === 0 ? 0 : totalBaseCrystal) + tier.bonusCrystal;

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

  for (let i = 0; i < tier.bonusItems; i += 1) {
    next = grantRandomItem(next, playerId, events);
  }
  for (let i = 0; i < tier.bonusRelics; i += 1) {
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
  return grantRandomItem(state, playerId, events);
}

/**
 * 执行从当前格出发的逐格防回头步进，遇岔路挂起 JUNCTION_CHOICE，
 * 路过检查点盖章、非本人路障强制停步、起锚港触发清算、首登秘境揭雾。
 */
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
    if (!player) {
      break;
    }
    const options = getForwardNeighbors(
      config.map,
      player.position,
      player.lastNodeId,
      state.bridges,
    );

    if (options.length === 0) {
      remaining = 0;
      if (!movedAnyStep) {
        return { ...state, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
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
    if (stepOutcome.stoppedByBarricade) {
      break;
    }
  }

  return settleLanding(state, playerId, config, events);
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
): { readonly state: GameState; readonly remainingSteps: number; readonly stoppedByBarricade: boolean } {
  const player = initialState.players[playerId];
  const fromNodeId = player?.position ?? toNodeId;
  let state = withPlayer(initialState, playerId, (p) => ({
    ...p,
    lastNodeId: fromNodeId,
    position: toNodeId,
  }));

  events.push({
    type: 'token:stepped',
    playerId,
    fromNodeId,
    toNodeId,
    remainingSteps: remainingAfterStep,
  });

  const mapNode = getNodeById(config.map, toNodeId);
  const nodeState = state.nodes[toNodeId];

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

  // 2. 路过起锚港（仍有有效余步）自动触发回港清算；停留（含路障停步）留给 settleLanding 单次清算
  if (mapNode && mapNode.terrain === 'start' && effectiveRemaining > 0) {
    state = settleHarbor(state, playerId, config, events);
  }

  // 3. 路过首登未勘探秘境（仍有有效余步时随机发奖避免阻断步进；停留/被拦停则挂起 FIRST_DISCOVERY_CHOICE）
  if (mapNode && mapNode.isSecret && nodeState && !nodeState.secretDiscovered) {
    state = withNode(state, toNodeId, (n) => ({ ...n, secretDiscovered: true }));
    events.push({ type: 'secret:discovered', playerId, nodeId: toNodeId });

    if (effectiveRemaining > 0) {
      const roll = nextInt(state.rngState, 0, 2);
      state = { ...state, rngState: roll.nextState };
      const rewardKind = roll.value === 0 ? 'GOLD' : roll.value === 1 ? 'MATERIALS' : 'ITEM';
      state = applyFirstDiscoveryReward(state, playerId, rewardKind, events);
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

  // 4. 预留：路过「自动猜拳机器人」钩子（Story 2.2 实装）

  // 5. 路过非本人放置路障强制停步（放置者本人经过不拦截）
  if (willStopByBarricade && nodeState && nodeState.barricadeOwnerId !== null) {
    const ownerId = nodeState.barricadeOwnerId;
    state = withNode(state, toNodeId, (n) => ({ ...n, barricadeOwnerId: null }));
    events.push({ type: 'barricade:triggered', playerId, ownerId, nodeId: toNodeId });
    return { state, remainingSteps: 0, stoppedByBarricade: true };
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
  return next;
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
  _config: GameConfig,
): GameState {
  switch (resumeStep.kind) {
    case 'AFTER_TOLL_BUYOUT': {
      const player = state.players[playerId];
      const node = state.nodes[resumeStep.nodeId];
      if (!player || player.bankrupt || !node || node.ownerId !== resumeStep.ownerId) {
        return { ...state, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
      }
      return {
        ...state,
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
    case 'AFTER_ROBOT_DUEL':
      return {
        ...state,
        phase: resumeStep.remainingSteps > 0 ? 'MOVING' : 'POST_ROLL_ACTION',
        pendingInteraction: null,
      };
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
    return resumeAfterDebt(state, payerId, resumeStep, config);
  }
  const safeDue = Math.max(0, Math.round(amountDue));
  if (payer.cash >= safeDue) {
    let next = withPlayer(state, payerId, (p) => ({ ...p, cash: p.cash - safeDue }));
    if (creditorId && creditorId !== payerId) {
      next = withPlayer(next, creditorId, (c) => ({ ...c, cash: c.cash + safeDue }));
    }
    return resumeAfterDebt(next, payerId, resumeStep, config);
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
      .map((n) => ({
        nodeId: n.nodeId,
        value: calculateMortgageValue(TERRAIN_DEFINITIONS[n.terrain].basePrice, n.level, config),
      }))
      .sort((a, b) => a.value - b.value);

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
    return declarePlayerBankruptcy(next, payerId, creditorId, config, events);
  }

  next = withPlayer(next, payerId, (p) => ({ ...p, cash: p.cash - safeDue }));
  if (creditorId && creditorId !== payerId) {
    next = withPlayer(next, creditorId, (c) => ({ ...c, cash: c.cash + safeDue }));
  }
  events.push({ type: 'debt:resolved', playerId: payerId, amountPaid: safeDue });
  return resumeAfterDebt(next, payerId, resumeStep, config);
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
    state = settleHarbor(state, playerId, config, events);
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
      state = grantRandomItem(state, playerId, events);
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
      for (let i = 0; i < 3; i += 1) {
        const picked = pickOne(state.rngState, ALL_ITEM_IDS);
        state = { ...state, rngState: picked.nextState };
        if (picked.value) offers.push(picked.value);
      }
      return {
        ...state,
        phase: 'LANDING_SETTLEMENT',
        pendingInteraction: {
          kind: 'BLACK_MARKET_STALL',
          playerId,
          nodeId: nodeState.nodeId,
          offerItemIds: offers,
          blindBoxPrice: BLACK_MARKET_BLIND_BOX_PRICE,
        },
      };
    }
    case 'mystery': {
      events.push({ type: 'facility:triggered', playerId, nodeId: nodeState.nodeId, terrain });
      state = withNode(state, nodeState.nodeId, (n) => ({
        ...n,
        cooldownRemaining: terrainDef.cooldownTurns,
      }));
      return {
        ...state,
        phase: 'LANDING_SETTLEMENT',
        pendingInteraction: {
          kind: 'MYSTERY_CHOICE',
          playerId,
          nodeId: nodeState.nodeId,
          eventId: 'starlight_coffer',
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
      const crisisMul = computeCrisisMultiplier(state, config);
      const rawPenalty = Math.round(config.balance.hazardBasePenalty * crisisMul);
      const roll = nextFloat(state.rngState);
      state = { ...state, rngState: roll.nextState };
      const crystalFound = roll.value < config.balance.hazardCrystalChance ? 1 : 0;

      events.push({
        type: 'hazard:struck',
        playerId,
        nodeId: nodeState.nodeId,
        goldLost: rawPenalty,
        crystalFound,
      });

      if (crystalFound > 0) {
        state = withPlayer(state, playerId, (p) => ({
          ...p,
          crystal: p.crystal + crystalFound,
        }));
      }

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
          nodeState.level < 3 ? ['FREE_UPGRADE', 'SKIP'] : ['SKIP'];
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
