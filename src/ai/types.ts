import { commissionMask, contest, hasVoyageRules, huntedLeader, stampMask } from '../engine/voyage.ts';
import { buildAdjacencyMap, forwardOptions } from '../engine/topology.ts';
import { isBuyableTerrain, TERRAIN_DEFINITIONS } from '../config/entities.ts';
import type { MapNode } from '../config/mapArchipelagoV2.ts';
import {
  calculateMortgageValue,
  calculateNodeToll,
  calculateNodeYield,
  calculatePropertySellValue,
  calculateHarborSettlement,
} from '../engine/economy.ts';
import type { GameConfig, GameState, PlayerState } from '../engine/state.ts';
import type { IslandId, NodeId, PlayerId } from '../types/ids.ts';

export {
  DEFAULT_AI_WEIGHTS,
  type AiPersonalityWeights,
} from '../config/aiProfiles.ts';

export interface HarborSettlementPreview {
  readonly gold: number;
  readonly timber: number;
  readonly crystal: number;
  readonly bonusItems: number;
  readonly bonusRelics: number;
  readonly totalEstimatedValue: number;
}

/**
 * 单次决策预计算的只读棋盘索引上下文：
 * 在 O(V + E + B) 内构建完毕，杜绝 3–6 步搜索内层循环重复建图与重复查表。
 */
export interface AiBoardContext {
  readonly aiId: PlayerId;
  readonly heldStamps: number;
  readonly commissionMask: number;
  readonly contestNodeId: NodeId | null;
  readonly huntedId: PlayerId | null;
  readonly startNodeId: NodeId;
  readonly nodeMetaById: ReadonlyMap<NodeId, MapNode>;
  readonly adjacency: ReadonlyMap<NodeId, readonly NodeId[]>;
  readonly degreeByNode: ReadonlyMap<NodeId, number>;
  readonly distToHarbor: ReadonlyMap<NodeId, number>;
  readonly distFromSelf: ReadonlyMap<NodeId, number>;
  readonly enemyTollByNode: ReadonlyMap<NodeId, number>;
  readonly ownLandIds: readonly NodeId[];
  readonly ownUnmortgagedCount: number;
  readonly ownBaseYieldGold: number;
  readonly ownBaseYieldTimber: number;
  readonly ownBaseYieldCrystal: number;
  readonly maxLiquidCash: number;
  readonly aliveOpponents: readonly PlayerState[];
  readonly leaderId: PlayerId | null;
  readonly leaderCash: number;
  readonly harborPreview: HarborSettlementPreview;
  readonly checkpointByIsland: ReadonlyMap<IslandId, NodeId>;
  readonly portalPairByNode: ReadonlyMap<NodeId, NodeId>;
  readonly secretBitByNode: ReadonlyMap<NodeId, number>;
}

function runBfsDistance(
  startId: NodeId,
  adjacency: ReadonlyMap<NodeId, readonly NodeId[]>,
): Map<NodeId, number> {
  const dist = new Map<NodeId, number>();
  if (!adjacency.has(startId)) {
    return dist;
  }
  const queue: NodeId[] = [startId];
  dist.set(startId, 0);
  for (let head = 0; head < queue.length; head += 1) {
    const cur = queue[head];
    if (cur === undefined) continue;
    const d = dist.get(cur) ?? 0;
    const neighbors = adjacency.get(cur);
    if (!neighbors) continue;
    for (let i = 0; i < neighbors.length; i += 1) {
      const next = neighbors[i];
      if (next !== undefined && !dist.has(next)) {
        dist.set(next, d + 1);
        queue.push(next);
      }
    }
  }
  return dist;
}

/**
 * 精确预览玩家以指定印章数回港清算的期望收益（与 settlement.ts settleHarbor 同源公式）。
 */
export function previewHarborSettlement(
  state: GameState,
  player: PlayerState,
  stampCount: number,
  ownUnmortgagedCount: number,
  totalBaseGold: number,
  totalTimber: number,
  totalBaseCrystal: number,
  config: GameConfig,
  matchesCommission?: boolean,
): HarborSettlementPreview {
  const required = matchesCommission === undefined ? commissionMask(state) : 0;
  const {
    goldEarned: gold, timberEarned: timber, crystalEarned: crystal, bonusItems, bonusRelics,
  } = calculateHarborSettlement(
    player, stampCount, ownUnmortgagedCount, totalBaseGold, totalTimber, totalBaseCrystal, config,
    matchesCommission ?? (required !== 0 && stampMask(player.stamps) === required),
  );
  const totalEstimatedValue =
    gold + timber * state.marketPrices.timber + crystal * state.marketPrices.crystal +
    bonusItems * 240 + bonusRelics * 520;
  return { gold, timber, crystal, bonusItems, bonusRelics, totalEstimatedValue };
}

/**
 * 构建单次 AI 决策所需的全图只读索引，仅读取公共状态与 aiId 自身状态。
 */
export function createAiBoardContext(
  state: GameState,
  aiId: PlayerId,
  config: GameConfig,
): AiBoardContext {
  const nodeMetaById = new Map<NodeId, MapNode>();
  const checkpointByIsland = new Map<IslandId, NodeId>();
  const portalFirstByPair = new Map<string, NodeId>();
  const portalPairByNode = new Map<NodeId, NodeId>();
  const secretBitByNode = new Map<NodeId, number>();
  let secretBitIndex = 0;
  let startNodeId: NodeId = config.map.nodes[0]?.id ?? 'harbor_01';

  for (let i = 0; i < config.map.nodes.length; i += 1) {
    const node = config.map.nodes[i];
    if (!node) continue;
    nodeMetaById.set(node.id, node);
    if (node.isSecret && secretBitIndex < 30) {
      secretBitByNode.set(node.id, 1 << secretBitIndex);
      secretBitIndex += 1;
    }
    if (node.terrain === 'start') {
      startNodeId = node.id;
    } else if (node.terrain === 'checkpoint') {
      checkpointByIsland.set(node.islandId, node.id);
    } else if (node.terrain === 'portal' && node.portalPairId) {
      const firstId = portalFirstByPair.get(node.portalPairId);
      if (firstId) {
        portalPairByNode.set(firstId, node.id);
        portalPairByNode.set(node.id, firstId);
      } else {
        portalFirstByPair.set(node.portalPairId, node.id);
      }
    }
  }

  const adjacency = buildAdjacencyMap(config.map, state.bridges);
  const degreeByNode = new Map<NodeId, number>();
  for (const [id, exits] of adjacency) degreeByNode.set(id, exits.length);

  const player = state.players[aiId];
  const distToHarbor = runBfsDistance(startNodeId, adjacency);
  const distFromSelf = player ? runBfsDistance(player.position, adjacency) : new Map<NodeId, number>();

  const enemyTollByNode = new Map<NodeId, number>();
  const ownLandIds: NodeId[] = [];
  let ownUnmortgagedCount = 0;
  let ownBaseYieldGold = 0;
  let ownBaseYieldTimber = 0;
  let ownBaseYieldCrystal = 0;
  let maxLiquidCash = player
    ? player.cash +
      player.timber * state.marketPrices.timber +
      player.crystal * state.marketPrices.crystal
    : 0;

  for (let i = 0; i < config.map.nodes.length; i += 1) {
    const meta = config.map.nodes[i];
    if (!meta) continue;
    const rt = state.nodes[meta.id];
    if (!rt) continue;
    if (rt.ownerId === aiId && isBuyableTerrain(rt.terrain)) {
      ownLandIds.push(meta.id);
      const basePrice = TERRAIN_DEFINITIONS[rt.terrain].basePrice;
      const mortVal = rt.mortgaged ? 0 : calculateMortgageValue(basePrice, rt.level, config);
      const sellVal = calculatePropertySellValue(basePrice, rt.level, rt.mortgaged, config);
      maxLiquidCash += Math.max(mortVal, sellVal);
      if (!rt.mortgaged) {
        ownUnmortgagedCount += 1;
        const y = calculateNodeYield(state, meta.id, config, adjacency.get(meta.id));
        ownBaseYieldGold += y.gold;
        ownBaseYieldTimber += y.timber;
        ownBaseYieldCrystal += y.crystal;
      }
    } else if (rt.ownerId !== null && rt.ownerId !== aiId && !rt.mortgaged && isBuyableTerrain(rt.terrain)) {
      const toll = calculateNodeToll(state, meta.id, aiId, config, adjacency.get(meta.id)).total;
      if (toll > 0) {
        enemyTollByNode.set(meta.id, toll);
      }
    }
  }

  const aliveOpponents: PlayerState[] = [];
  let leaderId: PlayerId | null = null;
  let leaderCash = -Infinity;
  for (let i = 0; i < state.playerOrder.length; i += 1) {
    const pid = state.playerOrder[i];
    if (!pid || pid === aiId) continue;
    const p = state.players[pid];
    if (!p || p.bankrupt) continue;
    aliveOpponents.push(p);
    if (p.cash > leaderCash) {
      leaderCash = p.cash;
      leaderId = pid;
    }
  }

  const harborPreview = player
    ? previewHarborSettlement(
        state,
        player,
        player.stamps.length,
        ownUnmortgagedCount,
        ownBaseYieldGold,
        ownBaseYieldTimber,
        ownBaseYieldCrystal,
        config,
      )
    : { gold: 0, timber: 0, crystal: 0, bonusItems: 0, bonusRelics: 0, totalEstimatedValue: 0 };

  return {
    aiId,
    heldStamps: player ? stampMask(player.stamps) : 0,
    commissionMask: commissionMask(state),
    contestNodeId: hasVoyageRules(state) ? contest(config.map, state.turn)?.id ?? null : null,
    huntedId: huntedLeader(state)?.id ?? null,
    startNodeId,
    nodeMetaById,
    adjacency,
    degreeByNode,
    distToHarbor,
    distFromSelf,
    enemyTollByNode,
    ownLandIds,
    ownUnmortgagedCount,
    ownBaseYieldGold,
    ownBaseYieldTimber,
    ownBaseYieldCrystal,
    maxLiquidCash,
    aliveOpponents,
    leaderId,
    leaderCash: leaderId ? leaderCash : 0,
    harborPreview,
    checkpointByIsland,
    portalPairByNode,
    secretBitByNode,
  };
}

/**
 * 极速统计指定节点相邻的同属未抵押可购领地数量（直接复用预建邻接表，零克隆零重建）。
 */
export function countAdjacentOwnedFast(
  state: GameState,
  nodeId: NodeId,
  ownerId: PlayerId,
  ctx: AiBoardContext,
): number {
  const neighbors = ctx.adjacency.get(nodeId);
  if (!neighbors) return 0;
  let count = 0;
  for (let i = 0; i < neighbors.length; i += 1) {
    const nbId = neighbors[i];
    if (!nbId) continue;
    const nb = state.nodes[nbId];
    if (nb && nb.ownerId === ownerId && !nb.mortgaged && isBuyableTerrain(nb.terrain)) {
      count += 1;
    }
  }
  return count;
}

/**
 * 极速获取前向邻接节点（使用预建邻接表，仅死胡同允许回头）。
 */
export function getFastForwardNeighbors(
  ctx: AiBoardContext,
  nodeId: NodeId,
  prevNodeId: NodeId | null,
): readonly NodeId[] {
  return forwardOptions(ctx.adjacency.get(nodeId) ?? [], prevNodeId);
}
