import type { MapNode } from '../config/mapArchipelagoV2.ts';
import { evaluateDangerToll, type DangerTollEvaluation } from '../engine/economy.ts';
import type { GameState } from '../engine/state.ts';
import type { NodeId, PlayerId } from '../types/ids.ts';

export { evaluateDangerToll, type DangerTollEvaluation };

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

/**
 * Andrew 单调链凸包 + 质心外扩，为 6 座浮空岛生成平滑有机水彩岛屿边界多边形。
 */
export function computeIslandHullPolygon(
  nodes: readonly Pick<MapNode, 'x' | 'y'>[],
  padding = 62,
): Point2D[] {
  if (nodes.length === 0) {
    return [];
  }
  if (nodes.length === 1) {
    const p = nodes[0]!;
    return buildOctagon(p.x, p.y, padding);
  }
  if (nodes.length === 2) {
    const a = nodes[0]!;
    const b = nodes[1]!;
    return computeIslandHullPolygon(
      [
        a,
        b,
        { x: (a.x + b.x) / 2 + 12, y: (a.y + b.y) / 2 - 12 },
        { x: (a.x + b.x) / 2 - 12, y: (a.y + b.y) / 2 + 12 },
      ],
      padding,
    );
  }

  const sorted = [...nodes].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const cross = (o: Point2D, a: Point2D, b: Point2D) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: Point2D[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) {
      lower.pop();
    }
    lower.push({ x: p.x, y: p.y });
  }

  const upper: Point2D[] = [];
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const p = sorted[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) {
      upper.pop();
    }
    upper.push({ x: p.x, y: p.y });
  }

  lower.pop();
  upper.pop();
  const hull = [...lower, ...upper];
  if (hull.length < 3) {
    const cx = nodes.reduce((sum, n) => sum + n.x, 0) / nodes.length;
    const cy = nodes.reduce((sum, n) => sum + n.y, 0) / nodes.length;
    return buildOctagon(cx, cy, padding);
  }

  const cx = hull.reduce((sum, p) => sum + p.x, 0) / hull.length;
  const cy = hull.reduce((sum, p) => sum + p.y, 0) / hull.length;

  return hull.map((p) => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const len = Math.hypot(dx, dy) || 1;
    return {
      x: Math.round(p.x + (dx / len) * padding),
      y: Math.round(p.y + (dy / len) * padding),
    };
  });
}

function buildOctagon(cx: number, cy: number, radius: number): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i < 8; i += 1) {
    const angle = (Math.PI * 2 * i) / 8;
    pts.push({
      x: Math.round(cx + Math.cos(angle) * radius),
      y: Math.round(cy + Math.sin(angle) * radius),
    });
  }
  return pts;
}

/**
 * 闭合 Catmull-Rom 样条平滑（将直边凸包转为圆润有机浮空岛轮廓，带轻微自然海湾起伏）。
 */
export function computeSmoothIslandCurve(
  hull: readonly Point2D[],
  subdivisions = 10,
  organicWave = 0.04,
): Point2D[] {
  const n = hull.length;
  if (n < 3) return [...hull];
  let cx = 0;
  let cy = 0;
  for (const p of hull) {
    cx += p.x;
    cy += p.y;
  }
  cx /= n;
  cy /= n;

  // 在长边中点插入轻微自然内凹/外凸控制点，打破生硬几何多边形感
  const enriched: Point2D[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = hull[i]!;
    const b = hull[(i + 1) % n]!;
    enriched.push(a);
    const edgeLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (edgeLen > 120) {
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const dx = mx - cx;
      const dy = my - cy;
      const dir = i % 2 === 0 ? 1 : -0.65;
      enriched.push({
        x: mx + dx * organicWave * dir,
        y: my + dy * organicWave * dir,
      });
    }
  }

  const m = enriched.length;
  const smooth: Point2D[] = [];
  for (let i = 0; i < m; i += 1) {
    const p0 = enriched[(i - 1 + m) % m]!;
    const p1 = enriched[i]!;
    const p2 = enriched[(i + 1) % m]!;
    const p3 = enriched[(i + 2) % m]!;
    for (let s = 0; s < subdivisions; s += 1) {
      const t = s / subdivisions;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y =
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      smooth.push({ x, y });
    }
  }
  return smooth;
}

export interface FloatingIsletSpec {
  readonly x: number;
  readonly y: number;
  readonly rx: number;
  readonly ry: number;
  readonly phase: number;
  readonly amp: number;
}

/**
 * 确定性生成围绕浮空岛外缘微浮的小碎浮石/晶簇。
 */
export function computeFloatingIslets(hull: readonly Point2D[], seed: number): FloatingIsletSpec[] {
  if (hull.length < 3) return [];
  let cx = 0;
  let cy = 0;
  for (const p of hull) {
    cx += p.x;
    cy += p.y;
  }
  cx /= hull.length;
  cy /= hull.length;

  const islets: FloatingIsletSpec[] = [];
  const step = Math.max(1, Math.floor(hull.length / 4));
  let s = (seed * 2654435761) >>> 0;
  const rand = (): number => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };

  for (let i = 0; i < hull.length && islets.length < 4; i += step) {
    const p = hull[i]!;
    const dx = p.x - cx;
    const dy = p.y - cy;
    const len = Math.hypot(dx, dy) || 1;
    const offset = 26 + rand() * 24;
    islets.push({
      x: p.x + (dx / len) * offset,
      y: p.y + (dy / len) * offset,
      rx: 7 + rand() * 8,
      ry: 4.5 + rand() * 5,
      phase: rand() * Math.PI * 2,
      amp: 2.2 + rand() * 2.4,
    });
  }
  return islets;
}

export interface JunctionBranchVisual {
  readonly optionIndex: number;
  readonly firstStepNodeId: NodeId;
  readonly reachableNodeIds: readonly NodeId[];
  readonly checkpoints: readonly NodeId[];
  readonly secrets: readonly NodeId[];
  readonly colorHex: number;
}

export interface JunctionHighlightMap {
  readonly originNodeId: NodeId;
  readonly branches: readonly JunctionBranchVisual[];
  /** 点击高亮节点可直接映射为对应分支首步（若有歧义则仅首步唯一命中） */
  readonly clickableNodeToOption: Readonly<Record<NodeId, NodeId>>;
}

const BRANCH_PALETTE = [0x1f6e4a, 0x286299, 0x6b3fa0] as const;

export function buildJunctionHighlightMap(
  state: GameState,
  viewerPlayerId: PlayerId = 'human',
): JunctionHighlightMap | null {
  const pending = state.pendingInteraction;
  if (!pending || pending.kind !== 'JUNCTION_CHOICE') {
    return null;
  }
  const actor = state.players[pending.playerId];
  if (!actor?.isHuman || pending.playerId !== viewerPlayerId) {
    return null;
  }

  const branches: JunctionBranchVisual[] = pending.options.map((firstStepNodeId, idx) => {
    const summary = pending.lookaheads[firstStepNodeId];
    return {
      optionIndex: idx,
      firstStepNodeId,
      reachableNodeIds: summary?.reachableNodeIds ?? [firstStepNodeId],
      checkpoints: summary?.checkpoints ?? [],
      secrets: summary?.secrets ?? [],
      colorHex: BRANCH_PALETTE[idx % BRANCH_PALETTE.length] ?? 0x1f6e4a,
    };
  });

  // 统计每个可达节点被哪些分支覆盖：首步节点永远绑定自身；其余节点仅在唯一归属某分支时可直点
  const nodeOwners = new Map<NodeId, Set<NodeId>>();
  for (const branch of branches) {
    for (const nodeId of branch.reachableNodeIds) {
      const set = nodeOwners.get(nodeId) ?? new Set<NodeId>();
      set.add(branch.firstStepNodeId);
      nodeOwners.set(nodeId, set);
    }
  }

  const clickableNodeToOption: Record<NodeId, NodeId> = {};
  for (const [nodeId, owners] of nodeOwners) {
    if (owners.size === 1) {
      const onlyOption = owners.values().next().value;
      if (onlyOption) {
        clickableNodeToOption[nodeId] = onlyOption;
      }
    }
  }
  for (const branch of branches) {
    clickableNodeToOption[branch.firstStepNodeId] = branch.firstStepNodeId;
  }

  return {
    originNodeId: pending.nodeId,
    branches,
    clickableNodeToOption,
  };
}
