import { activeTide } from './voyage.ts';
import type { BridgeDefinition, MapDefinition, MapNode } from '../config/mapArchipelagoV2.ts';
import {
  createInitialBridgeStateMap,
  isBuyableTerrain,
  isPublicFacilityTerrain,
  OUTER_ISLAND_IDS,
} from '../config/entities.ts';
import type { BridgeId, IslandId, NodeId } from '../types/ids.ts';

export type BridgeStateMap = Readonly<Record<BridgeId, boolean>>;

export interface BranchLookaheadSummary {
  readonly firstStepNodeId: NodeId;
  readonly maxDepth: number;
  readonly reachableNodeIds: readonly NodeId[];
  readonly checkpoints: readonly NodeId[];
  readonly secrets: readonly NodeId[];
  readonly buyableNodes: readonly NodeId[];
  readonly facilities: readonly NodeId[];
  readonly chokepoints: readonly NodeId[];
  readonly portals: readonly NodeId[];
  readonly hazards: readonly NodeId[];
}

export interface TopologyValidationIssue {
  readonly code: string;
  readonly message: string;
}

const MIN_NODE_SPACING_PX = 60;

function readBridgeOpenState(
  bridge: BridgeDefinition,
  bridgeStates: BridgeStateMap,
): boolean {
  if (Object.hasOwn(bridgeStates, bridge.id)) {
    const val = bridgeStates[bridge.id];
    if (val !== undefined) {
      return val;
    }
  }
  return bridge.defaultOpen;
}

export function buildAdjacencyMap(
  map: MapDefinition,
  bridgeStates: BridgeStateMap,
  includeClosedBridges = false,
): ReadonlyMap<NodeId, readonly NodeId[]> {
  // 每格通常只有 2–4 个出口。短数组保序去重，同时避免为每个节点各分配 Set 和结果数组。
  const adjacency = new Map<NodeId, NodeId[]>();
  for (const node of map.nodes) adjacency.set(node.id, []);
  const connect = (a: NodeId, b: NodeId): void => {
    const left = adjacency.get(a);
    const right = adjacency.get(b);
    if (a === b || !left || !right || left.includes(b)) return;
    left.push(b);
    right.push(a);
  };

  for (const edge of map.edges) {
    connect(edge.from, edge.to);
  }

  for (const bridge of map.bridges) {
    if (!includeClosedBridges && !readBridgeOpenState(bridge, bridgeStates)) {
      continue;
    }
    connect(bridge.from, bridge.to);
  }

  const tide = activeTide(map, bridgeStates);
  if (tide) connect(tide.from.id, tide.to.id);
  return adjacency;
}

export function getNodeById(map: MapDefinition, nodeId: NodeId): MapNode | undefined {
  return map.nodes.find((node) => node.id === nodeId);
}

export function isBridgeOpen(
  map: MapDefinition,
  bridgeId: BridgeId,
  bridgeStates: BridgeStateMap,
): boolean {
  if (Object.hasOwn(bridgeStates, bridgeId)) {
    const override = bridgeStates[bridgeId];
    if (override !== undefined) {
      return override;
    }
  }
  const bridge = map.bridges.find((item) => item.id === bridgeId);
  return bridge ? bridge.defaultOpen : false;
}

export function getBridgesAtNode(
  map: MapDefinition,
  nodeId: NodeId,
): readonly BridgeDefinition[] {
  return map.bridges.filter((bridge) => bridge.from === nodeId || bridge.to === nodeId);
}

/**
 * 实时返回指定节点的合法邻接节点列表（去重、过滤悬空边且保序）。
 * includeClosedBridges=true 时忽略浮桥开合状态，用于静态连通性校验。
 */
export function getNeighbors(
  map: MapDefinition,
  nodeId: NodeId,
  bridgeStates: BridgeStateMap,
  includeClosedBridges = false,
): readonly NodeId[] {
  if (!getNodeById(map, nodeId)) {
    return [];
  }
  const result: NodeId[] = [];
  const pushUnique = (target: NodeId): void => {
    if (target !== nodeId && !result.includes(target) && getNodeById(map, target)) result.push(target);
  };

  for (const edge of map.edges) {
    if (edge.from === nodeId) {
      pushUnique(edge.to);
    } else if (edge.to === nodeId) {
      pushUnique(edge.from);
    }
  }

  for (const bridge of map.bridges) {
    if (!includeClosedBridges && !readBridgeOpenState(bridge, bridgeStates)) {
      continue;
    }
    if (bridge.from === nodeId) {
      pushUnique(bridge.to);
    } else if (bridge.to === nodeId) {
      pushUnique(bridge.from);
    }
  }

  const tide = activeTide(map, bridgeStates);
  if (tide?.from.id === nodeId) pushUnique(tide.to.id);
  if (tide?.to.id === nodeId) pushUnique(tide.from.id);
  return result;
}

export function forwardOptions(all: readonly NodeId[], prevNodeId: NodeId | null): readonly NodeId[] {
  if (!prevNodeId || all.length <= 1) return all;
  return all.filter(id => id !== prevNodeId);
}

/**
 * 返回防回头合法前进方向；仅当无其他出口（死胡同）时允许返回 prevNodeId。
 */
export function getForwardNeighbors(
  map: MapDefinition,
  nodeId: NodeId,
  prevNodeId: NodeId | null,
  bridgeStates: BridgeStateMap,
): readonly NodeId[] {
  return forwardOptions(getNeighbors(map, nodeId, bridgeStates), prevNodeId);
}

/**
 * BFS 返回从起点出发的完整连通分量节点集合（O(V + E + B)）。
 */
export function getConnectedComponent(
  map: MapDefinition,
  startId: NodeId,
  bridgeStates: BridgeStateMap,
  includeClosedBridges = false,
): ReadonlySet<NodeId> {
  const visited = new Set<NodeId>();
  const adj = buildAdjacencyMap(map, bridgeStates, includeClosedBridges);
  if (!adj.has(startId)) {
    return visited;
  }

  const queue: NodeId[] = [startId];
  visited.add(startId);

  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head];
    if (current === undefined) {
      continue;
    }
    const neighbors = adj.get(current) ?? [];
    for (const next of neighbors) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }

  return visited;
}

/**
 * BFS 计算从 fromId 出发至所有可达节点的最短步数距离表（O(V + E + B)）。
 */
export function computeDistanceMap(
  map: MapDefinition,
  fromId: NodeId,
  bridgeStates: BridgeStateMap,
): ReadonlyMap<NodeId, number> {
  const distances = new Map<NodeId, number>();
  const adj = buildAdjacencyMap(map, bridgeStates);
  if (!adj.has(fromId)) {
    return distances;
  }

  const queue: NodeId[] = [fromId];
  distances.set(fromId, 0);

  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head];
    if (current === undefined) {
      continue;
    }
    const dist = distances.get(current) ?? 0;
    const neighbors = adj.get(current) ?? [];
    for (const next of neighbors) {
      if (!distances.has(next)) {
        distances.set(next, dist + 1);
        queue.push(next);
      }
    }
  }

  return distances;
}

/**
 * BFS 计算从 fromId 到 toId 的最短路径（含首尾节点）；不可达则返回 null（O(V + E + B)）。
 */
export function computeShortestPath(
  map: MapDefinition,
  fromId: NodeId,
  toId: NodeId,
  bridgeStates: BridgeStateMap,
): readonly NodeId[] | null {
  const adj = buildAdjacencyMap(map, bridgeStates);
  if (!adj.has(fromId) || !adj.has(toId)) {
    return null;
  }
  if (fromId === toId) {
    return [fromId];
  }

  const parents = new Map<NodeId, NodeId | null>();
  const queue: NodeId[] = [fromId];
  parents.set(fromId, null);

  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head];
    if (current === undefined) {
      continue;
    }
    const neighbors = adj.get(current) ?? [];
    for (const next of neighbors) {
      if (parents.has(next)) {
        continue;
      }
      parents.set(next, current);
      if (next === toId) {
        const path: NodeId[] = [toId];
        let cursor: NodeId | null = current;
        while (cursor !== null) {
          path.push(cursor);
          cursor = parents.get(cursor) ?? null;
        }
        path.reverse();
        return path;
      }
      queue.push(next);
    }
  }

  return null;
}

/**
 * 从某条岔路首步节点出发，在 1–6 步（默认 6 步，非有限值回退为 6）内执行 BFS 情报摘要，
 * 服务 S11 岔路预判卡与 AI 前瞻决策。若 firstStepNodeId 非 startNodeId 的合法邻接节点，返回空摘要。
 */
export function getBranchLookahead(
  map: MapDefinition,
  startNodeId: NodeId,
  firstStepNodeId: NodeId,
  bridgeStates: BridgeStateMap,
  maxDepth = 6,
): BranchLookaheadSummary {
  return summarizeBranch(
    buildAdjacencyMap(map, bridgeStates), new Map(map.nodes.map(n => [n.id, n])),
    startNodeId, firstStepNodeId, maxDepth,
  );
}

/** 一次岔路只构建一张图，所有方向共用节点索引。 */
export function getBranchLookaheads(
  map: MapDefinition,
  startNodeId: NodeId,
  options: readonly NodeId[],
  bridges: BridgeStateMap,
): Record<NodeId, BranchLookaheadSummary> {
  const adj = buildAdjacencyMap(map, bridges);
  const nodeMap = new Map(map.nodes.map(n => [n.id, n]));
  const summaries: Record<NodeId, BranchLookaheadSummary> = {};
  for (const id of options) summaries[id] = summarizeBranch(adj, nodeMap, startNodeId, id, 6);
  return summaries;
}

function summarizeBranch(
  adj: ReadonlyMap<NodeId, readonly NodeId[]>,
  nodeMap: ReadonlyMap<NodeId, MapNode>,
  startNodeId: NodeId,
  firstStepNodeId: NodeId,
  maxDepth: number,
): BranchLookaheadSummary {
  const safeDepth = Number.isFinite(maxDepth) ? Math.trunc(maxDepth) : 6;
  const depthLimit = Math.max(1, Math.min(safeDepth, 6));

  const reachable: NodeId[] = [];
  const checkpoints: NodeId[] = [];
  const secrets: NodeId[] = [];
  const buyableNodes: NodeId[] = [];
  const facilities: NodeId[] = [];
  const chokepoints: NodeId[] = [];
  const portals: NodeId[] = [];
  const hazards: NodeId[] = [];

  const emptySummary: BranchLookaheadSummary = {
    firstStepNodeId,
    maxDepth: depthLimit,
    reachableNodeIds: reachable,
    checkpoints,
    secrets,
    buyableNodes,
    facilities,
    chokepoints,
    portals,
    hazards,
  };

  if (startNodeId === firstStepNodeId) {
    return emptySummary;
  }

  const startNeighbors = adj.get(startNodeId);
  if (!startNeighbors || !startNeighbors.includes(firstStepNodeId)) {
    return emptySummary;
  }

  const visited = new Set<NodeId>([startNodeId, firstStepNodeId]);
  const queue: Array<{ readonly id: NodeId; readonly depth: number }> = [
    { id: firstStepNodeId, depth: 1 },
  ];

  for (let head = 0; head < queue.length; head += 1) {
    const item = queue[head];
    if (!item) {
      continue;
    }
    const node = nodeMap.get(item.id);
    if (node) {
      reachable.push(node.id);
      if (node.terrain === 'checkpoint') checkpoints.push(node.id);
      if (node.isSecret) secrets.push(node.id);
      if (isBuyableTerrain(node.terrain)) buyableNodes.push(node.id);
      if (isPublicFacilityTerrain(node.terrain)) facilities.push(node.id);
      if (node.isChokepoint) chokepoints.push(node.id);
      if (node.terrain === 'portal') portals.push(node.id);
      if (node.terrain === 'hazard') hazards.push(node.id);
    }

    if (item.depth >= depthLimit) {
      continue;
    }

    const neighbors = adj.get(item.id) ?? [];
    for (const next of neighbors) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push({ id: next, depth: item.depth + 1 });
      }
    }
  }

  return emptySummary;
}

/**
 * 找出每座岛屿内部由连续相邻可购地组成的连通廊道（不经公共设施截断，邻接去重防自环）。
 */
export function findBuyableCorridors(
  map: MapDefinition,
  islandId: IslandId,
): readonly (readonly NodeId[])[] {
  const islandBuyable = new Map<NodeId, MapNode>();
  for (const node of map.nodes) {
    if (node.islandId === islandId && isBuyableTerrain(node.terrain)) {
      islandBuyable.set(node.id, node);
    }
  }

  const adj = new Map<NodeId, Set<NodeId>>();
  for (const edge of map.edges) {
    if (edge.from === edge.to) {
      continue;
    }
    if (islandBuyable.has(edge.from) && islandBuyable.has(edge.to)) {
      const a = adj.get(edge.from) ?? new Set<NodeId>();
      a.add(edge.to);
      adj.set(edge.from, a);

      const b = adj.get(edge.to) ?? new Set<NodeId>();
      b.add(edge.from);
      adj.set(edge.to, b);
    }
  }

  const visited = new Set<NodeId>();
  const corridors: NodeId[][] = [];

  for (const nodeId of islandBuyable.keys()) {
    if (visited.has(nodeId)) {
      continue;
    }
    const component: NodeId[] = [];
    const queue: NodeId[] = [nodeId];
    visited.add(nodeId);

    for (let head = 0; head < queue.length; head += 1) {
      const current = queue[head];
      if (current === undefined) {
        continue;
      }
      component.push(current);
      for (const next of adj.get(current) ?? []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }

    corridors.push(component);
  }

  return corridors;
}

/**
 * 全图静态与动态拓扑完整性校验（供单测与后续 E6 地图包加载复用）。
 */
export function validateMapTopology(map: MapDefinition): readonly TopologyValidationIssue[] {
  const issues: TopologyValidationIssue[] = [];
  const nodeIds = new Set<NodeId>();

  for (const node of map.nodes) {
    if (nodeIds.has(node.id)) {
      issues.push({ code: 'DUPLICATE_NODE', message: `Duplicate node id: ${node.id}` });
    }
    nodeIds.add(node.id);
    if (node.terrain === 'swamp') {
      issues.push({ code: 'INITIAL_SWAMP_FORBIDDEN', message: `Initial swamp node forbidden: ${node.id}` });
    }
  }

  // 检查节点坐标是否重合或过近
  for (let i = 0; i < map.nodes.length; i += 1) {
    const a = map.nodes[i];
    if (!a) continue;
    for (let j = i + 1; j < map.nodes.length; j += 1) {
      const b = map.nodes[j];
      if (!b) continue;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (dist < MIN_NODE_SPACING_PX) {
        issues.push({
          code: 'NODE_TOO_CLOSE',
          message: `Nodes ${a.id} and ${b.id} are only ${dist.toFixed(1)}px apart`,
        });
      }
    }
  }

  const edgeKeys = new Set<string>();
  const recordUndirected = (from: NodeId, to: NodeId, label: string): void => {
    if (!nodeIds.has(from) || !nodeIds.has(to)) {
      issues.push({ code: 'DANGLING_EDGE', message: `Dangling ${label}: ${from} <-> ${to}` });
      return;
    }
    if (from === to) {
      issues.push({ code: 'SELF_LOOP', message: `Self loop in ${label}: ${from}` });
      return;
    }
    const key = from < to ? `${from}::${to}` : `${to}::${from}`;
    if (edgeKeys.has(key)) {
      issues.push({ code: 'DUPLICATE_EDGE', message: `Duplicate undirected edge: ${key}` });
    }
    edgeKeys.add(key);
  };

  for (const edge of map.edges) {
    recordUndirected(edge.from, edge.to, 'edge');
  }

  const bridgeIds = new Set<BridgeId>();
  for (const bridge of map.bridges) {
    if (bridgeIds.has(bridge.id)) {
      issues.push({ code: 'DUPLICATE_BRIDGE', message: `Duplicate bridge id: ${bridge.id}` });
    }
    bridgeIds.add(bridge.id);
    recordUndirected(bridge.from, bridge.to, `bridge(${bridge.id})`);
  }

  const startNodes = map.nodes.filter((node) => node.terrain === 'start');
  if (startNodes.length !== 1) {
    issues.push({ code: 'INVALID_START_COUNT', message: `Expected 1 start node, got ${startNodes.length}` });
  } else if (startNodes[0]?.islandId !== 'harbor') {
    issues.push({ code: 'INVALID_START_ISLAND', message: `Start node must belong to harbor` });
  }

  const allOpen: Record<BridgeId, boolean> = {};
  for (const bridge of map.bridges) {
    allOpen[bridge.id] = true;
  }
  const defaultOpen = createInitialBridgeStateMap(map.bridges);

  const startId = startNodes[0]?.id;
  if (startId) {
    const fullReachable = getConnectedComponent(map, startId, allOpen);
    if (fullReachable.size !== map.nodes.length) {
      issues.push({
        code: 'DISCONNECTED_MAP',
        message: `Only ${fullReachable.size}/${map.nodes.length} nodes reachable when all bridges open`,
      });
    }

    const defaultReachable = getConnectedComponent(map, startId, defaultOpen);
    if (defaultReachable.size !== map.nodes.length) {
      issues.push({
        code: 'DEFAULT_DISCONNECTED_MAP',
        message: `Only ${defaultReachable.size}/${map.nodes.length} nodes reachable under default bridge states`,
      });
    }

    for (const bridge of map.bridges) {
      const closedOne = { ...allOpen, [bridge.id]: false };
      const component = getConnectedComponent(map, startId, closedOne);
      if (component.size < map.nodes.length) {
        issues.push({
          code: 'START_ISOLATED',
          message: `Closing bridge ${bridge.id} disconnects start node (${component.size}/${map.nodes.length} reachable)`,
        });
      }
    }
  }

  for (const islandId of OUTER_ISLAND_IDS) {
    const secrets = map.nodes.filter((n) => n.islandId === islandId && n.isSecret);
    if (secrets.length !== 2) {
      issues.push({
        code: 'INVALID_SECRET_COUNT',
        message: `Outer island ${islandId} should have 2 secrets, got ${secrets.length}`,
      });
    }
    const checkpoints = map.nodes.filter((n) => n.islandId === islandId && n.terrain === 'checkpoint');
    if (checkpoints.length !== 1) {
      issues.push({
        code: 'INVALID_CHECKPOINT_COUNT',
        message: `Outer island ${islandId} should have 1 checkpoint, got ${checkpoints.length}`,
      });
    }
  }

  const portalGroups = new Map<string, number>();
  for (const node of map.nodes) {
    if (node.terrain === 'portal') {
      const pairId = node.portalPairId;
      if (!pairId) {
        issues.push({ code: 'PORTAL_MISSING_PAIR', message: `Portal ${node.id} missing portalPairId` });
      } else {
        portalGroups.set(pairId, (portalGroups.get(pairId) ?? 0) + 1);
      }
    }
  }
  for (const [pairId, count] of portalGroups) {
    if (count !== 2) {
      issues.push({ code: 'INVALID_PORTAL_PAIR', message: `Portal pair ${pairId} has ${count} nodes` });
    }
  }

  return issues;
}
