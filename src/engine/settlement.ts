import { MAX_INVENTORY_SIZE, MAX_STAMPS } from '../config/constants.ts';
import { TERRAIN_DEFINITIONS } from '../config/entities.ts';
import type { IslandId, ItemId, NodeId, PlayerId, RelicId } from '../types/ids.ts';
import type { DomainEvent } from './events.ts';
import { nextFloat, nextInt, pickOne } from './rng.ts';
import {
  ALL_ITEM_IDS,
  ALL_RELIC_IDS,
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
 * 起锚港基础清算钩子（Story 1.4 深化完整 1–5 章领地基准产出倍率公式）。
 */
function settleHarborBasic(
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
  const goldEarned = tier ? tier.bonusGold : 0;
  const crystalEarned = tier ? tier.bonusCrystal : 0;

  events.push({
    type: 'harbor:settled',
    playerId,
    stamps: stampCount,
    goldEarned,
    crystalEarned,
  });

  return withPlayer(state, playerId, (p) => ({
    ...p,
    stamps: [],
    cash: p.cash + goldEarned,
    crystal: p.crystal + crystalEarned,
    cumulativeSettledGold: p.cumulativeSettledGold + goldEarned,
  }));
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

  // 2. 路过起锚港（仍有有效余步）自动触发基础回港清算；停留（含路障停步）留给 settleLanding 单次清算
  if (mapNode && mapNode.terrain === 'start' && effectiveRemaining > 0) {
    state = settleHarborBasic(state, playerId, config, events);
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
    state = settleHarborBasic(state, playerId, config, events);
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
      const actualLost = Math.max(0, Math.min(player.cash, rawPenalty));
      const roll = nextFloat(state.rngState);
      state = { ...state, rngState: roll.nextState };
      const crystalFound = roll.value < config.balance.hazardCrystalChance ? 1 : 0;

      events.push({
        type: 'hazard:struck',
        playerId,
        nodeId: nodeState.nodeId,
        goldLost: actualLost,
        crystalFound,
      });

      state = withPlayer(state, playerId, (p) => ({
        ...p,
        cash: p.cash - actualLost,
        crystal: p.crystal + crystalFound,
      }));
      return { ...state, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
    }
    default: {
      // 可购地（Story 1.4/1.5 深化买地、巡视补贴、过路费与强买）
      return {
        ...state,
        phase: 'LANDING_SETTLEMENT',
        pendingInteraction: {
          kind: 'TILE_ACTION',
          playerId,
          nodeId: nodeState.nodeId,
          actions: nodeState.ownerId === null ? ['BUY', 'SKIP'] : ['SKIP'],
        },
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
