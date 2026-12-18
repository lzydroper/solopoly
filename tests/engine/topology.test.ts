import { describe, expect, it } from 'vitest';
import {
  createInitialBridgeStateMap,
  isBuyableTerrain,
  OUTER_ISLAND_IDS,
  TERRAIN_DEFINITIONS,
} from '../../src/config/entities.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import {
  computeDistanceMap,
  computeShortestPath,
  findBuyableCorridors,
  getBranchLookahead,
  getBridgesAtNode,
  getConnectedComponent,
  getForwardNeighbors,
  getNeighbors,
  validateMapTopology,
} from '../../src/engine/topology.ts';
import type { IslandId } from '../../src/types/ids.ts';

describe('Archipelago v2.0 topology & dynamic bridges', () => {
  const defaultBridges = createInitialBridgeStateMap(ARCHIPELAGO_V2_MAP.bridges);

  it('passes full topology validation with zero issues', () => {
    expect(validateMapTopology(ARCHIPELAGO_V2_MAP)).toEqual([]);
  });

  it('matches GDD node count (64–72) and exact per-island distribution', () => {
    const total = ARCHIPELAGO_V2_MAP.nodes.length;
    expect(total).toBeGreaterThanOrEqual(64);
    expect(total).toBeLessThanOrEqual(72);

    const expectedRanges: Record<IslandId, readonly [number, number]> = {
      harbor: [8, 10],
      glacier: [11, 12],
      peninsula: [12, 14],
      lava: [11, 12],
      reef: [11, 12],
      peak: [11, 12],
    };

    for (const [islandId, [min, max]] of Object.entries(expectedRanges) as Array<
      [IslandId, readonly [number, number]]
    >) {
      const count = ARCHIPELAGO_V2_MAP.nodes.filter((n) => n.islandId === islandId).length;
      expect(count, `island ${islandId}`).toBeGreaterThanOrEqual(min);
      expect(count, `island ${islandId}`).toBeLessThanOrEqual(max);
    }
  });

  it('meets buyable ratio (40–44, >=60%), corridors (3–5), chokepoints (9–12), bridges (7–8), secrets (5x2), and compound mines', () => {
    const total = ARCHIPELAGO_V2_MAP.nodes.length;
    const buyable = ARCHIPELAGO_V2_MAP.nodes.filter((n) => isBuyableTerrain(n.terrain));
    expect(buyable.length).toBeGreaterThanOrEqual(40);
    expect(buyable.length).toBeLessThanOrEqual(44);
    expect(buyable.length / total).toBeGreaterThanOrEqual(0.6);

    // Zero initial swamp nodes (swamp is created only via terraform)
    expect(ARCHIPELAGO_V2_MAP.nodes.filter((n) => n.terrain === 'swamp')).toHaveLength(0);

    // Each island has at least 1 corridor of 3–5 consecutively adjacent buyable nodes
    const allIslands: readonly IslandId[] = ['harbor', ...OUTER_ISLAND_IDS];
    for (const islandId of allIslands) {
      const corridors = findBuyableCorridors(ARCHIPELAGO_V2_MAP, islandId);
      const qualifying = corridors.filter((c) => c.length >= 3 && c.length <= 5);
      expect(qualifying.length, `island ${islandId} should have 3–5 node buyable corridor`).toBeGreaterThanOrEqual(1);
    }

    // Chokepoints 9–12
    const chokepoints = ARCHIPELAGO_V2_MAP.nodes.filter((n) => n.isChokepoint);
    expect(chokepoints.length).toBeGreaterThanOrEqual(9);
    expect(chokepoints.length).toBeLessThanOrEqual(12);

    // Bridges 7–8
    expect(ARCHIPELAGO_V2_MAP.bridges.length).toBeGreaterThanOrEqual(7);
    expect(ARCHIPELAGO_V2_MAP.bridges.length).toBeLessThanOrEqual(8);

    // 10 unexplored secrets (2 per outer island)
    expect(ARCHIPELAGO_V2_MAP.nodes.filter((n) => n.isSecret)).toHaveLength(10);
    for (const islandId of OUTER_ISLAND_IDS) {
      const secrets = ARCHIPELAGO_V2_MAP.nodes.filter((n) => n.islandId === islandId && n.isSecret);
      expect(secrets).toHaveLength(2);
    }

    // 5 checkpoints (1 per outer island) & 1 start in harbor
    expect(ARCHIPELAGO_V2_MAP.nodes.filter((n) => n.terrain === 'checkpoint')).toHaveLength(5);
    const starts = ARCHIPELAGO_V2_MAP.nodes.filter((n) => n.terrain === 'start');
    expect(starts).toHaveLength(1);
    expect(starts[0]?.islandId).toBe('harbor');

    // Compound mines on peninsula / distant islands
    const peninsulaCompounds = ARCHIPELAGO_V2_MAP.nodes.filter(
      (n) => n.islandId === 'peninsula' && n.terrain === 'compound',
    );
    expect(peninsulaCompounds.length).toBeGreaterThanOrEqual(2);
  });

  it('dynamically updates adjacency, shortest paths, and lookahead when bridges toggle', () => {
    expect(getNeighbors(ARCHIPELAGO_V2_MAP, 'harbor_04', defaultBridges)).toContain('peak_02');
    expect(getBridgesAtNode(ARCHIPELAGO_V2_MAP, 'harbor_04').map((b) => b.id)).toEqual(['bridge_01']);

    const pathOpen = computeShortestPath(ARCHIPELAGO_V2_MAP, 'harbor_04', 'peak_02', defaultBridges);
    expect(pathOpen).toEqual(['harbor_04', 'peak_02']);

    const lookaheadOpen = getBranchLookahead(ARCHIPELAGO_V2_MAP, 'harbor_03', 'harbor_04', defaultBridges, 6);
    expect(lookaheadOpen.reachableNodeIds).toContain('peak_01');
    expect(lookaheadOpen.checkpoints).toContain('peak_01');

    // Close bridge_01 (harbor_04 <-> peak_02)
    const closed = { ...defaultBridges, bridge_01: false };
    expect(getNeighbors(ARCHIPELAGO_V2_MAP, 'harbor_04', closed)).not.toContain('peak_02');
    expect(getNeighbors(ARCHIPELAGO_V2_MAP, 'harbor_04', closed, true)).toContain('peak_02');

    const pathClosed = computeShortestPath(ARCHIPELAGO_V2_MAP, 'harbor_04', 'peak_02', closed);
    expect(pathClosed).not.toBeNull();
    expect(pathClosed!.length).toBeGreaterThan(2);

    const distancesClosed = computeDistanceMap(ARCHIPELAGO_V2_MAP, 'harbor_01', closed);
    expect(distancesClosed.get('harbor_01')).toBe(0);
    expect(distancesClosed.get('peak_01')).toBeGreaterThan(2);
  });

  it('never isolates start harbor and preserves full connectivity when closing any single bridge', () => {
    for (const bridge of ARCHIPELAGO_V2_MAP.bridges) {
      const closedOne = { ...defaultBridges, [bridge.id]: false };
      const reachable = getConnectedComponent(ARCHIPELAGO_V2_MAP, 'harbor_01', closedOne);
      expect(reachable.size, `closing ${bridge.id} should keep all nodes reachable`).toBe(
        ARCHIPELAGO_V2_MAP.nodes.length,
      );
    }
  });

  it('keeps comfortable spacing between all pairs of nodes (>= 80px)', () => {
    const nodes = ARCHIPELAGO_V2_MAP.nodes;
    for (let i = 0; i < nodes.length; i += 1) {
      const a = nodes[i]!;
      for (let j = i + 1; j < nodes.length; j += 1) {
        const b = nodes[j]!;
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        expect(dist, `${a.id} <-> ${b.id} spacing`).toBeGreaterThanOrEqual(80);
      }
    }
  });

  it('prevents immediate backtracking unless at a dead end', () => {
    const forward = getForwardNeighbors(ARCHIPELAGO_V2_MAP, 'harbor_04', 'harbor_03', defaultBridges);
    expect(forward).not.toContain('harbor_03');
    expect(forward.length).toBeGreaterThanOrEqual(2);

    const deadEnd = getForwardNeighbors(ARCHIPELAGO_V2_MAP, 'peninsula_07', 'peninsula_06', defaultBridges);
    expect(deadEnd).toEqual(['peninsula_06']);
  });

  it('guards getBranchLookahead against NaN depth and non-adjacent first steps', () => {
    const nonAdj = getBranchLookahead(ARCHIPELAGO_V2_MAP, 'harbor_01', 'peak_01', defaultBridges, 6);
    expect(nonAdj.reachableNodeIds).toEqual([]);

    const selfStep = getBranchLookahead(ARCHIPELAGO_V2_MAP, 'harbor_01', 'harbor_01', defaultBridges, 6);
    expect(selfStep.reachableNodeIds).toEqual([]);

    const nanDepth = getBranchLookahead(ARCHIPELAGO_V2_MAP, 'harbor_03', 'harbor_04', defaultBridges, Number.NaN);
    expect(nanDepth.maxDepth).toBe(6);
    expect(nanDepth.reachableNodeIds.length).toBeLessThan(ARCHIPELAGO_V2_MAP.nodes.length);

    expect(computeShortestPath(ARCHIPELAGO_V2_MAP, 'harbor_01', 'harbor_01', defaultBridges)).toEqual(['harbor_01']);
    expect(computeShortestPath(ARCHIPELAGO_V2_MAP, 'harbor_01', 'missing_node', defaultBridges)).toBeNull();
  });

  it('reports validation errors for corrupted maps', () => {
    const badIssues = validateMapTopology({
      ...ARCHIPELAGO_V2_MAP,
      nodes: [
        ...ARCHIPELAGO_V2_MAP.nodes,
        { id: 'harbor_01', name: 'dup', islandId: 'harbor', terrain: 'swamp', x: 0, y: 420, isChokepoint: false, isSecret: false },
      ],
      edges: [...ARCHIPELAGO_V2_MAP.edges, { from: 'harbor_01', to: 'harbor_01' }],
    });
    const codes = new Set(badIssues.map((i) => i.code));
    expect(codes.has('DUPLICATE_NODE')).toBe(true);
    expect(codes.has('INITIAL_SWAMP_FORBIDDEN')).toBe(true);
    expect(codes.has('SELF_LOOP')).toBe(true);
  });

  it('keeps TERRAIN_DEFINITIONS aligned with GDD benchmark values', () => {
    expect(TERRAIN_DEFINITIONS.gold.basePrice).toBe(280);
    expect(TERRAIN_DEFINITIONS.gold.baseToll).toBe(200);
    expect(TERRAIN_DEFINITIONS.gold.baseGoldYield).toBe(55);
    expect(TERRAIN_DEFINITIONS.timber.basePrice).toBe(240);
    expect(TERRAIN_DEFINITIONS.crystal.basePrice).toBe(360);
    expect(TERRAIN_DEFINITIONS.swamp.baseToll).toBe(55);
    expect(TERRAIN_DEFINITIONS.compound.basePrice).toBe(420);
    expect(TERRAIN_DEFINITIONS.compound.baseCrystalYield).toBe(1);
    expect(TERRAIN_DEFINITIONS.supply.cooldownTurns).toBe(4);
    expect(TERRAIN_DEFINITIONS.relic.cooldownTurns).toBe(5);
    expect(TERRAIN_DEFINITIONS.market.cooldownTurns).toBe(3);
    expect(TERRAIN_DEFINITIONS.mystery.cooldownTurns).toBe(3);
  });
});
