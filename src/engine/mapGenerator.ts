import {
  ISLAND_DEFINITIONS,
  isBuyableTerrain,
  OUTER_ISLAND_IDS,
} from '../config/entities.ts';
import type {
  BridgeDefinition,
  MapDefinition,
  MapEdge,
} from '../config/mapArchipelagoV2.ts';
import {
  DEFAULT_MAP_ID,
  getMapCatalogEntry,
  isPresetMapId,
  PRESET_MAPS,
  resolveEffectiveProceduralSeed,
  type MapId,
} from '../config/mapRegistry.ts';
import type { IslandId, NodeId, TerrainId } from '../types/ids.ts';
import { hashSeed, nextFloat, nextInt } from './rng.ts';
import { findBuyableCorridors, validateMapTopology } from './topology.ts';

interface Point2D {
  x: number;
  y: number;
}

interface MacroTemplate {
  readonly name: string;
  readonly harborCenter: Point2D;
  readonly outerCenters: readonly Point2D[];
  /** 覆盖 6 槽位（0=harbor, 1..5=outer）的 6-环浮桥骨架 + 2 条候选弦桥 */
  readonly ringPairs: readonly (readonly [number, number])[];
  readonly chordPairs: readonly (readonly [number, number])[];
}

const MACRO_TEMPLATES: readonly MacroTemplate[] = [
  // 0: 经典星环中枢
  {
    name: '星环群岛',
    harborCenter: { x: 0, y: 500 },
    outerCenters: [
      { x: -580, y: 80 },
      { x: -20, y: -500 },
      { x: 610, y: -30 },
      { x: 470, y: 490 },
      { x: 10, y: -10 },
    ],
    ringPairs: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 0],
      [0, 5],
    ],
    chordPairs: [
      [5, 2],
      [5, 3],
    ],
  },
  // 1: 东西双翼对峙
  {
    name: '双翼星海',
    harborCenter: { x: -240, y: 510 },
    outerCenters: [
      { x: -690, y: 70 },
      { x: -340, y: -490 },
      { x: 250, y: -470 },
      { x: 690, y: -10 },
      { x: 320, y: 510 },
    ],
    ringPairs: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
      [5, 0],
    ],
    chordPairs: [
      [0, 3],
      [1, 4],
    ],
  },
  // 2: 新月弧链 + 内湾跳板
  {
    name: '新月裂谷',
    harborCenter: { x: -490, y: 500 },
    outerCenters: [
      { x: -750, y: -40 },
      { x: -50, y: -560 },
      { x: 690, y: -160 },
      { x: 490, y: 500 },
      { x: 10, y: 40 },
    ],
    ringPairs: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 0],
      [0, 5],
    ],
    chordPairs: [
      [2, 5],
      [4, 5],
    ],
  },
  // 3: 三叶螺旋星群
  {
    name: '螺旋星群',
    harborCenter: { x: 0, y: 560 },
    outerCenters: [
      { x: -610, y: 260 },
      { x: -520, y: -360 },
      { x: 140, y: -560 },
      { x: 660, y: -150 },
      { x: 520, y: 420 },
    ],
    ringPairs: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
      [5, 0],
    ],
    chordPairs: [
      [0, 3],
      [1, 4],
    ],
  },
] as const;

const OUTER_ISLANDS_BASE: readonly IslandId[] = [
  'reef',
  'glacier',
  'peninsula',
  'lava',
  'peak',
] as const;

const ISLAND_BUYABLE_POOLS: Readonly<Record<IslandId, readonly TerrainId[]>> = {
  harbor: ['gold', 'timber', 'gold', 'timber', 'gold'],
  glacier: ['crystal', 'timber', 'crystal', 'gold', 'timber', 'crystal', 'compound', 'gold'],
  peninsula: ['gold', 'compound', 'gold', 'crystal', 'compound', 'timber', 'gold', 'compound', 'gold'],
  lava: ['gold', 'crystal', 'compound', 'gold', 'timber', 'gold', 'timber', 'gold'],
  reef: ['timber', 'gold', 'timber', 'crystal', 'gold', 'timber', 'gold', 'crystal'],
  peak: ['crystal', 'gold', 'compound', 'timber', 'gold', 'crystal', 'gold', 'timber'],
};

const ISLAND_NODE_PREFIXES: Readonly<Record<IslandId, readonly string[]>> = {
  harbor: ['星锚', '西栈', '青帆', '灯塔', '船坞', '东栈', '锚链', '潮湾', '晴汐'],
  glacier: ['冰渊', '南晶', '霜松', '寒星', '雪冠', '冻原', '凛风', '极光', '冰脊', '永冻', '玄冰', '雪境'],
  peninsula: ['金岬', '西岬', '日轮', '赤金', '海辉', '金汐', '耀金', '北湾', '朝晖', '星金', '南礁', '东海', '辉港'],
  lava: ['熔岩', '西熔', '火脉', '炎心', '北熔', '赤焰', '灰烬', '熔晶', '南火', '炎缝', '焦土', '炽崖'],
  reef: ['暗礁', '东滩', '沉船', '海雾', '潮晶', '礁影', '西湾', '珊瑚', '北礁', '海神', '礁湾', '沉渊'],
  peak: ['险峰', '南坡', '云阶', '星脊', '裂风', '北脊', '天柱', '苍穹', '东崖', '云巅', '天穹', '风眼'],
};

const TERRAIN_SUFFIX: Readonly<Record<TerrainId, string>> = {
  start: '起锚港',
  checkpoint: '检查点',
  gold: '金矿',
  timber: '林海',
  crystal: '秘晶',
  compound: '复合矿',
  swamp: '泥潭',
  supply: '补给',
  relic: '圣坛',
  market: '神秘商店',
  mystery: '裂隙',
  portal: '传送门',
  hazard: '险渊',
};

interface MutableNode {
  id: NodeId;
  name: string;
  islandId: IslandId;
  terrain: TerrainId;
  x: number;
  y: number;
  isChokepoint: boolean;
  isSecret: boolean;
  portalPairId?: string;
}

interface IslandBuildResult {
  readonly islandId: IslandId;
  readonly nodes: MutableNode[];
  readonly edges: MapEdge[];
  readonly bridgeAnchors: NodeId[];
}

function makeNodeName(islandId: IslandId, index: number, terrain: TerrainId): string {
  if (terrain === 'start') {
    return '起锚港';
  }
  if (terrain === 'market') {
    return '奎桑提的神秘商店';
  }
  const prefixes = ISLAND_NODE_PREFIXES[islandId];
  const prefix = prefixes[index % prefixes.length] ?? ISLAND_DEFINITIONS[islandId].name.slice(0, 2);
  return `${prefix}${TERRAIN_SUFFIX[terrain]}`;
}

function rotatePoint(pt: Point2D, angleRad: number): Point2D {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  return {
    x: pt.x * cos - pt.y * sin,
    y: pt.x * sin + pt.y * cos,
  };
}

function buildIslandCluster(
  islandId: IslandId,
  center: Point2D,
  totalNodes: number,
  buyableCount: number,
  corridorALen: number,
  facilities: readonly TerrainId[],
  rngRef: { state: number },
): IslandBuildResult {
  const nodes: MutableNode[] = [];
  const edges: MapEdge[] = [];
  const nodeId = (idx: number): NodeId => `${islandId}_${String(idx).padStart(2, '0')}`;

  const nextR = (): number => {
    const res = nextFloat(rngRef.state);
    rngRef.state = res.nextState;
    return res.value;
  };

  const baseAngle = nextR() * Math.PI * 2;
  const pushNode = (
    idx: number,
    terrain: TerrainId,
    radius: number,
    angle: number,
    isSecret: boolean,
    portalPairId?: string,
  ): MutableNode => {
    const node: MutableNode = {
      id: nodeId(idx),
      name: makeNodeName(islandId, idx - 1, terrain),
      islandId,
      terrain,
      x: Math.round(center.x + Math.cos(angle) * radius),
      y: Math.round(center.y + Math.sin(angle) * radius),
      isChokepoint: false,
      isSecret,
      ...(portalPairId ? { portalPairId } : {}),
    };
    nodes.push(node);
    return node;
  };

  // 1. 中心锚点：harbor 为 start，外岛为 checkpoint
  const hubTerrain: TerrainId = islandId === 'harbor' ? 'start' : 'checkpoint';
  const hub = pushNode(1, hubTerrain, 0, 0, false);

  // 2. 生成可购地地形序列（带轻微确定性洗牌，确保 peninsula 至少 2 个 compound）
  const basePool = [...ISLAND_BUYABLE_POOLS[islandId].slice(0, buyableCount)];
  for (let i = basePool.length - 1; i > 0; i -= 1) {
    const pick = nextInt(rngRef.state, 0, i);
    rngRef.state = pick.nextState;
    const j = pick.value;
    const tmp = basePool[i]!;
    basePool[i] = basePool[j]!;
    basePool[j] = tmp;
  }
  if (islandId === 'peninsula') {
    let compCount = basePool.filter((t) => t === 'compound').length;
    for (let i = 0; i < basePool.length && compCount < 2; i += 1) {
      if (basePool[i] !== 'compound') {
        basePool[i] = 'compound';
        compCount += 1;
      }
    }
  }

  let cursor = 2;
  const corridorA: MutableNode[] = [];
  const corridorB: MutableNode[] = [];

  if (islandId === 'harbor') {
    // harbor：单条 5 格连续廊道沿上半圆弧展开
    for (let i = 0; i < buyableCount; i += 1) {
      const frac = buyableCount > 1 ? i / (buyableCount - 1) : 0.5;
      const angle = baseAngle + Math.PI * (0.15 + frac * 0.9);
      const radius = 128 + (i % 2 === 0 ? 12 : -8);
      const n = pushNode(cursor, basePool[i]!, radius, angle, false);
      corridorA.push(n);
      cursor += 1;
    }
    for (let i = 0; i + 1 < corridorA.length; i += 1) {
      edges.push({ from: corridorA[i]!.id, to: corridorA[i + 1]!.id });
    }
    edges.push({ from: hub.id, to: corridorA[0]!.id });
    edges.push({ from: hub.id, to: corridorA[corridorA.length - 1]!.id });
  } else {
    // 外岛：2 条互不截断的 3–5 格连续廊道分别布置在东西/南北双翼
    const lenA = corridorALen;
    const lenB = buyableCount - lenA;
    for (let i = 0; i < lenA; i += 1) {
      const frac = lenA > 1 ? i / (lenA - 1) : 0.5;
      const angle = baseAngle + (-0.38 + frac * 0.76) * Math.PI;
      const radius = 126 + (i % 2) * 18;
      const n = pushNode(cursor, basePool[i]!, radius, angle, false);
      corridorA.push(n);
      cursor += 1;
    }
    for (let i = 0; i + 1 < corridorA.length; i += 1) {
      edges.push({ from: corridorA[i]!.id, to: corridorA[i + 1]!.id });
    }
    edges.push({ from: hub.id, to: corridorA[0]!.id });
    edges.push({ from: hub.id, to: corridorA[corridorA.length - 1]!.id });

    for (let i = 0; i < lenB; i += 1) {
      const frac = lenB > 1 ? i / (lenB - 1) : 0.5;
      const angle = baseAngle + (0.62 + frac * 0.76) * Math.PI;
      const radius = 130 + (i % 2) * 18;
      const n = pushNode(cursor, basePool[lenA + i]!, radius, angle, false);
      corridorB.push(n);
      cursor += 1;
    }
    for (let i = 0; i + 1 < corridorB.length; i += 1) {
      edges.push({ from: corridorB[i]!.id, to: corridorB[i + 1]!.id });
    }
    edges.push({ from: hub.id, to: corridorB[0]!.id });
    if (corridorB.length >= 3) {
      edges.push({ from: hub.id, to: corridorB[corridorB.length - 1]!.id });
    }
  }

  // 3. 外围公共设施（挂接在廊道端点或中心，绝不截断可购廊道）
  const facilityCount = totalNodes - 1 - buyableCount;
  const secretFlags: boolean[] = new Array(facilityCount).fill(false);
  if (islandId !== 'harbor') {
    // 优先把非 portal 的外围设施标记为 2 处秘境
    let assigned = 0;
    for (let i = 0; i < facilityCount && assigned < 2; i += 1) {
      if (facilities[i] !== 'portal') {
        secretFlags[i] = true;
        assigned += 1;
      }
    }
    for (let i = 0; i < facilityCount && assigned < 2; i += 1) {
      if (!secretFlags[i]) {
        secretFlags[i] = true;
        assigned += 1;
      }
    }
  }

  const anchorCandidates: NodeId[] = [
    hub.id,
    corridorA[0]!.id,
    corridorA[corridorA.length - 1]!.id,
    ...(corridorB.length > 0 ? [corridorB[0]!.id, corridorB[corridorB.length - 1]!.id] : []),
  ];

  for (let i = 0; i < facilityCount; i += 1) {
    const terrain = facilities[i] ?? 'mystery';
    const isPortal = terrain === 'portal';
    const frac = facilityCount > 1 ? i / facilityCount : 0;
    const angle = baseAngle + Math.PI * (1.15 + frac * 1.65);
    const radius = 212 + (i % 2) * 16;
    const n = pushNode(
      cursor,
      terrain,
      radius,
      angle,
      secretFlags[i] ?? false,
      isPortal ? 'pair_sky' : undefined,
    );
    cursor += 1;

    const attachIdx = i % anchorCandidates.length;
    const attachTo = anchorCandidates[attachIdx] ?? hub.id;
    edges.push({ from: attachTo, to: n.id });
    // 外围设施均补挂第二条非截断支路，消除度-1 死胡同折返且绝不插入可购廊道中间
    const altAnchor =
      anchorCandidates[(attachIdx + 1) % anchorCandidates.length] ??
      (corridorA.length >= 2 ? corridorA[1]!.id : hub.id);
    if (altAnchor !== attachTo) {
      edges.push({ from: n.id, to: altAnchor });
    }
  }

  // 4. 返回本岛桥头候选节点（取可购廊道端点，保证桥头具有高战略价值）
  const bridgeAnchors: NodeId[] = [];
  const pushUniqueAnchor = (id: NodeId): void => {
    if (!bridgeAnchors.includes(id)) {
      bridgeAnchors.push(id);
    }
  };
  pushUniqueAnchor(corridorA[0]!.id);
  pushUniqueAnchor(corridorA[corridorA.length - 1]!.id);
  if (corridorA.length >= 3) {
    pushUniqueAnchor(corridorA[Math.floor(corridorA.length / 2)]!.id);
  }
  if (corridorB.length > 0) {
    pushUniqueAnchor(corridorB[0]!.id);
    pushUniqueAnchor(corridorB[corridorB.length - 1]!.id);
  }

  return { islandId, nodes, edges, bridgeAnchors };
}

function relaxNodePositions(nodes: MutableNode[], minDistPx: number): void {
  const minDistSq = minDistPx * minDistPx;
  for (let iter = 0; iter < 36; iter += 1) {
    let moved = false;
    for (let i = 0; i < nodes.length; i += 1) {
      const a = nodes[i]!;
      for (let j = i + 1; j < nodes.length; j += 1) {
        const b = nodes[j]!;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let distSq = dx * dx + dy * dy;
        if (distSq >= minDistSq) {
          continue;
        }
        moved = true;
        if (distSq < 1) {
          dx = 1;
          dy = 0.5;
          distSq = 1.25;
        }
        const dist = Math.sqrt(distSq);
        const push = (minDistPx - dist) * 0.54;
        const ux = dx / dist;
        const uy = dy / dist;
        a.x -= ux * push;
        a.y -= uy * push;
        b.x += ux * push;
        b.y += uy * push;
      }
    }
    if (!moved) {
      break;
    }
  }
  for (const node of nodes) {
    node.x = Math.round(node.x);
    node.y = Math.round(node.y);
  }
}

function buildProceduralMapAttempt(
  normalizedSeed: string,
  attemptIndex: number,
): MapDefinition {
  const effectiveHashInput =
    attemptIndex === 0 ? `map:${normalizedSeed}` : `map:${normalizedSeed}#${attemptIndex}`;
  const rngRef = { state: hashSeed(effectiveHashInput) };

  // 1. 选择宏观几何模板 + 全局旋转角度
  const tplPick = nextInt(rngRef.state, 0, MACRO_TEMPLATES.length - 1);
  rngRef.state = tplPick.nextState;
  const template = MACRO_TEMPLATES[tplPick.value] ?? MACRO_TEMPLATES[0]!;

  const rotFloat = nextFloat(rngRef.state);
  rngRef.state = rotFloat.nextState;
  const globalRotation = (rotFloat.value - 0.5) * 0.55; // ~±15.7°

  // 2. 确定性洗牌 5 座外岛对应的空间槽位
  const outerOrder: IslandId[] = [...OUTER_ISLANDS_BASE];
  for (let i = outerOrder.length - 1; i > 0; i -= 1) {
    const pick = nextInt(rngRef.state, 0, i);
    rngRef.state = pick.nextState;
    const j = pick.value;
    const tmp = outerOrder[i]!;
    outerOrder[i] = outerOrder[j]!;
    outerOrder[j] = tmp;
  }

  const slotIslands: IslandId[] = ['harbor', ...outerOrder];
  const slotCenters: Point2D[] = [
    rotatePoint(template.harborCenter, globalRotation),
    ...template.outerCenters.map((c) => rotatePoint(c, globalRotation)),
  ];

  // 3. 决定每座岛的节点数与可购数（严格确保总数 65–68、可购 41–44 且占比 >= 62%）
  const extraOuterMask: number[] = [];
  const extraCountPick = nextInt(rngRef.state, 0, 2);
  rngRef.state = extraCountPick.nextState;
  const extraCount = extraCountPick.value; // 0..2 座非 peninsula 外岛升为 12 格（8 可购）
  for (let i = 0; i < outerOrder.length && extraOuterMask.length < extraCount; i += 1) {
    if (outerOrder[i] !== 'peninsula') {
      extraOuterMask.push(i);
    }
  }
  const peninsulaBigPick = nextInt(rngRef.state, 0, 1);
  rngRef.state = peninsulaBigPick.nextState;
  const peninsulaIs13 = peninsulaBigPick.value === 1;

  // 4. 挑选 2 座不同外岛安放星门对 pair_sky
  const portalIdxAPick = nextInt(rngRef.state, 0, outerOrder.length - 1);
  rngRef.state = portalIdxAPick.nextState;
  const portalIdxA = portalIdxAPick.value;
  const portalOffsetPick = nextInt(rngRef.state, 1, outerOrder.length - 1);
  rngRef.state = portalOffsetPick.nextState;
  const portalIdxB = (portalIdxA + portalOffsetPick.value) % outerOrder.length;
  const portalIslands = new Set<IslandId>([outerOrder[portalIdxA]!, outerOrder[portalIdxB]!]);

  const baseFacilitiesByIsland: Readonly<Record<IslandId, readonly TerrainId[]>> = {
    harbor: ['supply', 'market', 'mystery'],
    glacier: ['supply', 'relic', 'hazard', 'mystery'],
    peninsula: ['relic', 'market', 'supply', 'mystery'],
    lava: ['hazard', 'mystery', 'supply', 'relic'],
    reef: ['mystery', 'relic', 'market', 'supply'],
    peak: ['hazard', 'relic', 'market', 'mystery'],
  };

  const clustersBySlot: IslandBuildResult[] = [];
  const allNodes: MutableNode[] = [];
  const allEdges: MapEdge[] = [];

  for (let slot = 0; slot < slotIslands.length; slot += 1) {
    const islandId = slotIslands[slot]!;
    const center = slotCenters[slot]!;
    let totalNodes: number;
    let buyableCount: number;
    let corridorALen: number;

    if (islandId === 'harbor') {
      totalNodes = 9;
      buyableCount = 5;
      corridorALen = 5;
    } else if (islandId === 'peninsula') {
      totalNodes = peninsulaIs13 ? 13 : 12;
      buyableCount = peninsulaIs13 ? 9 : 8;
      corridorALen = 5;
    } else {
      const outerIdx = slot - 1;
      const isExpanded = extraOuterMask.includes(outerIdx);
      totalNodes = isExpanded ? 12 : 11;
      buyableCount = isExpanded ? 8 : 7;
      corridorALen = 4;
    }

    const facilityCount = totalNodes - 1 - buyableCount;
    const facList: TerrainId[] = baseFacilitiesByIsland[islandId].slice(0, facilityCount);
    if (portalIslands.has(islandId) && facList.length > 0) {
      facList[facList.length - 1] = 'portal';
    }

    const cluster = buildIslandCluster(
      islandId,
      center,
      totalNodes,
      buyableCount,
      corridorALen,
      facList,
      rngRef,
    );
    clustersBySlot.push(cluster);
    allNodes.push(...cluster.nodes);
    allEdges.push(...cluster.edges);
  }

  // 5. 生成 7–8 座动态浮桥（6-环 + 1–2 座弦桥，保证单桥断开零孤岛）
  const chordCountPick = nextInt(rngRef.state, 1, 2);
  rngRef.state = chordCountPick.nextState;
  const chosenPairs: Array<readonly [number, number]> = [
    ...template.ringPairs,
    ...template.chordPairs.slice(0, chordCountPick.value),
  ];

  const bridges: BridgeDefinition[] = [];
  const usedAnchorsBySlot = new Map<number, Set<NodeId>>();
  const usedUndirected = new Set<string>();
  const chokepointNodeIds = new Set<NodeId>();

  const pickAnchor = (slotIdx: number, targetCenter: Point2D): NodeId => {
    const cluster = clustersBySlot[slotIdx]!;
    let usedSet = usedAnchorsBySlot.get(slotIdx);
    if (!usedSet) {
      usedSet = new Set<NodeId>();
      usedAnchorsBySlot.set(slotIdx, usedSet);
    }

    // 优先选择离目标岛更近且未重复使用的桥头节点，视觉上桥线更清爽不交叉
    const sorted = [...cluster.bridgeAnchors].sort((idA, idB) => {
      const na = cluster.nodes.find((n) => n.id === idA)!;
      const nb = cluster.nodes.find((n) => n.id === idB)!;
      const da = Math.hypot(na.x - targetCenter.x, na.y - targetCenter.y);
      const db = Math.hypot(nb.x - targetCenter.x, nb.y - targetCenter.y);
      return da - db;
    });
    const chosen =
      sorted.find((id) => !usedSet.has(id)) ?? sorted[0] ?? cluster.bridgeAnchors[0]!;
    usedSet.add(chosen);
    return chosen;
  };

  for (let i = 0; i < chosenPairs.length; i += 1) {
    const [slotA, slotB] = chosenPairs[i]!;
    const fromId = pickAnchor(slotA, slotCenters[slotB]!);
    const toId = pickAnchor(slotB, slotCenters[slotA]!);
    const key = fromId < toId ? `${fromId}::${toId}` : `${toId}::${fromId}`;
    if (fromId === toId || usedUndirected.has(key)) {
      continue;
    }
    usedUndirected.add(key);

    const nameA = ISLAND_DEFINITIONS[slotIslands[slotA]!].name.slice(0, 1);
    const nameB = ISLAND_DEFINITIONS[slotIslands[slotB]!].name.slice(0, 1);
    bridges.push({
      id: `bridge_${String(bridges.length + 1).padStart(2, '0')}`,
      name: `${nameA}${nameB}浮桥`,
      from: fromId,
      to: toId,
      defaultOpen: true,
    });
    chokepointNodeIds.add(fromId);
    chokepointNodeIds.add(toId);
  }

  // 6. 精确标记 10 个咽喉节点（严格落在 GDD 9–12 区间内）
  const chokeList = [...chokepointNodeIds];
  for (const node of allNodes) {
    if (chokeList.length >= 10) break;
    if (node.terrain !== 'start' && node.terrain !== 'checkpoint' && !chokepointNodeIds.has(node.id)) {
      chokepointNodeIds.add(node.id);
      chokeList.push(node.id);
    }
  }
  const finalChokes = new Set<NodeId>(chokeList.slice(0, 10));
  for (const node of allNodes) {
    if (finalChokes.has(node.id)) {
      node.isChokepoint = true;
    }
  }

  // 7. 确定性全对排斥松弛，确保任意两节点间距 >= 88px（严格满足 >= 80px 与 >= 60px）
  relaxNodePositions(allNodes, 94);

  return {
    id: `procedural:${normalizedSeed}`,
    name: `随机${template.name}（${normalizedSeed}）`,
    version: '1.0.0',
    nodes: allNodes,
    edges: allEdges,
    bridges,
  };
}

const MIN_PROCEDURAL_NODE_SPACING_PX = 80;

function isProceduralMapGddCompliant(map: MapDefinition): boolean {
  if (validateMapTopology(map).length > 0) {
    return false;
  }
  const total = map.nodes.length;
  if (total < 64 || total > 72) {
    return false;
  }
  if (map.bridges.length < 7 || map.bridges.length > 8) {
    return false;
  }
  let buyableCount = 0;
  let chokepointCount = 0;
  let peninsulaCompoundCount = 0;
  for (let i = 0; i < total; i += 1) {
    const node = map.nodes[i]!;
    if (isBuyableTerrain(node.terrain)) {
      buyableCount += 1;
    }
    if (node.isChokepoint) {
      chokepointCount += 1;
    }
    if (node.islandId === 'peninsula' && node.terrain === 'compound') {
      peninsulaCompoundCount += 1;
    }
  }
  if (buyableCount < 40 || buyableCount > 44 || buyableCount / total < 0.6) {
    return false;
  }
  if (chokepointCount < 9 || chokepointCount > 12 || peninsulaCompoundCount < 2) {
    return false;
  }
  const allIslands: readonly IslandId[] = ['harbor', ...OUTER_ISLAND_IDS];
  for (const islandId of allIslands) {
    const qualifying = findBuyableCorridors(map, islandId).filter(
      (corridor) => corridor.length >= 3 && corridor.length <= 5,
    );
    if (qualifying.length < 1) {
      return false;
    }
  }
  for (let i = 0; i < total; i += 1) {
    const a = map.nodes[i]!;
    for (let j = i + 1; j < total; j += 1) {
      const b = map.nodes[j]!;
      if (Math.hypot(a.x - b.x, a.y - b.y) < MIN_PROCEDURAL_NODE_SPACING_PX) {
        return false;
      }
    }
  }
  return true;
}

/**
 * 基于 Mulberry32 确定性种子的过程化异形拓扑生成器原型：
 * - 同一地图种子在任意设备、多次调用或联机房间中 100% 生成一致的 MapDefinition
 * - 严格满足 64–72 格、可购占比 >= 60%、每岛 3–5 格连续廊道、7–8 座动态浮桥、
 *   10 处未勘探秘境、9–12 咽喉、任意两节点间距 >= 80px 及 validateMapTopology === []
 */
export function generateArchipelagoMap(seed: string | number): MapDefinition {
  const normalizedSeed = resolveEffectiveProceduralSeed(seed);
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const candidate = buildProceduralMapAttempt(normalizedSeed, attempt);
    if (isProceduralMapGddCompliant(candidate)) {
      return candidate;
    }
  }
  // 极端边界兜底：基于经过全量验证的默认群岛返回确定性合法地图，严禁返回未通过守卫的候选图
  const fallback = PRESET_MAPS[DEFAULT_MAP_ID];
  return {
    ...fallback,
    id: `procedural:${normalizedSeed}`,
    name: `随机群岛（${normalizedSeed}）`,
  };
}

/**
 * 统一地图解析入口：根据 mapId（及可选 mapSeed）返回权威 MapDefinition。
 * 未知 mapId 安全回退至默认《浮空群岛 v2.0》。
 */
export function resolveMapDefinition(
  mapId?: MapId | string,
  mapSeed?: string | number | null,
): MapDefinition {
  if (mapId === 'procedural') {
    return generateArchipelagoMap(resolveEffectiveProceduralSeed(mapSeed));
  }
  if (isPresetMapId(mapId)) {
    return PRESET_MAPS[mapId];
  }
  return PRESET_MAPS[DEFAULT_MAP_ID];
}

export function formatMapDisplayName(
  mapId?: MapId | string,
  mapSeed?: string | number | null,
): string {
  if (mapId === 'procedural') {
    return `随机群岛 · ${resolveEffectiveProceduralSeed(mapSeed)}`;
  }
  if (isPresetMapId(mapId)) {
    return getMapCatalogEntry(mapId).name;
  }
  return getMapCatalogEntry(DEFAULT_MAP_ID).name;
}
