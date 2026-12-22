import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { CAMERA_ZOOM_MAX, CAMERA_ZOOM_MIN } from '../../src/config/constants.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import { createInitialGameState, type GameConfig, type GameState } from '../../src/engine/state.ts';
import {
  buildJunctionHighlightMap,
  computeFloatingIslets,
  computeIslandHullPolygon,
  computeSmoothIslandCurve,
  evaluateDangerToll,
} from '../../src/renderer/boardVisualModel.ts';
import { buildCameraZoomSnapshot, clampCameraZoom } from '../../src/renderer/CameraController.ts';
import type { IslandId } from '../../src/types/ids.ts';

const TEST_CONFIG: GameConfig = {
  map: ARCHIPELAGO_V2_MAP,
  balance: DEFAULT_BALANCE_CONFIG,
};

function createTestState(): GameState {
  return createInitialGameState(
    {
      seed: 20261221,
      humanName: '测试领主',
      aiPlayerIds: ['crimson', 'astral'],
      ruleProfile: 'solo',
      pressureMode: 'standard',
      victoryMode: 'dual',
      cashGoal: 15000,
    },
    TEST_CONFIG,
  );
}

describe('Story 3.2 boardVisualModel & CameraController zoom limits', () => {
  it('flags enemy tiles as danger when toll >= 30% of human cash or Lv.4 fortress, never on own/mortgaged tiles', () => {
    const base = createTestState();
    const targetNodeId = 'harbor_02'; // gold, baseToll = 200

    // Unowned -> not danger
    expect(evaluateDangerToll(base, targetNodeId, TEST_CONFIG).isDanger).toBe(false);

    // Owned by human -> never danger
    const humanOwned: GameState = {
      ...base,
      nodes: {
        ...base.nodes,
        [targetNodeId]: { ...base.nodes[targetNodeId]!, ownerId: 'human', level: 4, evolution: 'fortress' },
      },
    };
    expect(evaluateDangerToll(humanOwned, targetNodeId, TEST_CONFIG).isDanger).toBe(false);

    // Owned by enemy Lv.1, human cash 1000 -> toll ~240 (chokepoint +20%) < 300 -> safe
    const safeEnemy: GameState = {
      ...base,
      players: {
        ...base.players,
        human: { ...base.players.human!, cash: 1000 },
      },
      nodes: {
        ...base.nodes,
        [targetNodeId]: { ...base.nodes[targetNodeId]!, ownerId: 'crimson', level: 1, evolution: null, mortgaged: false },
      },
    };
    const safeEval = evaluateDangerToll(safeEnemy, targetNodeId, TEST_CONFIG);
    expect(safeEval.isDanger).toBe(false);
    expect(safeEval.tollAmount).toBeGreaterThan(0);

    // Lower human cash to 700 -> threshold 210, toll ~240 >= 210 -> danger (cash_ratio)
    const dangerCashEnemy: GameState = {
      ...safeEnemy,
      players: {
        ...safeEnemy.players,
        human: { ...safeEnemy.players.human!, cash: 700 },
      },
    };
    const dangerCashEval = evaluateDangerToll(dangerCashEnemy, targetNodeId, TEST_CONFIG);
    expect(dangerCashEval.isDanger).toBe(true);
    expect(dangerCashEval.reason).toBe('cash_ratio');

    // Mortgaged enemy tile -> toll = 0 -> not danger
    const mortgagedEnemy: GameState = {
      ...dangerCashEnemy,
      nodes: {
        ...dangerCashEnemy.nodes,
        [targetNodeId]: { ...dangerCashEnemy.nodes[targetNodeId]!, mortgaged: true },
      },
    };
    expect(evaluateDangerToll(mortgagedEnemy, targetNodeId, TEST_CONFIG).isDanger).toBe(false);

    // Lv.4 Fortress -> always danger even when human has huge cash
    const fortressEnemy: GameState = {
      ...base,
      players: {
        ...base.players,
        human: { ...base.players.human!, cash: 50000 },
      },
      nodes: {
        ...base.nodes,
        [targetNodeId]: { ...base.nodes[targetNodeId]!, ownerId: 'crimson', level: 4, evolution: 'fortress', mortgaged: false },
      },
    };
    const fortressEval = evaluateDangerToll(fortressEnemy, targetNodeId, TEST_CONFIG);
    expect(fortressEval.isDanger).toBe(true);
    expect(fortressEval.reason).toBe('fortress');
  });

  it('builds closed expanded hull polygons, smooth organic curves, and floating islets for all 6 islands', () => {
    const islands: IslandId[] = ['harbor', 'glacier', 'peninsula', 'lava', 'reef', 'peak'];
    for (let i = 0; i < islands.length; i += 1) {
      const islandId = islands[i]!;
      const nodes = ARCHIPELAGO_V2_MAP.nodes.filter((n) => n.islandId === islandId);
      const poly = computeIslandHullPolygon(nodes, 64);
      expect(poly.length).toBeGreaterThanOrEqual(3);
      const smooth = computeSmoothIslandCurve(poly, 8);
      expect(smooth.length).toBeGreaterThanOrEqual(poly.length * 8);
      const islets = computeFloatingIslets(poly, i + 1);
      expect(islets.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('maps JUNCTION_CHOICE branches and clickable map nodes for human turns only', () => {
    const base = createTestState();
    expect(buildJunctionHighlightMap(base)).toBeNull();

    const withJunction: GameState = {
      ...base,
      pendingInteraction: {
        kind: 'JUNCTION_CHOICE',
        playerId: 'human',
        nodeId: 'harbor_01',
        remainingSteps: 4,
        options: ['harbor_02', 'harbor_06'],
        lookaheads: {
          harbor_02: {
            firstStepNodeId: 'harbor_02',
            maxDepth: 4,
            reachableNodeIds: ['harbor_02', 'harbor_03', 'harbor_04'],
            checkpoints: [],
            secrets: [],
            buyableNodes: ['harbor_02'],
            facilities: [],
            chokepoints: ['harbor_02'],
            portals: [],
            hazards: [],
          },
          harbor_06: {
            firstStepNodeId: 'harbor_06',
            maxDepth: 4,
            reachableNodeIds: ['harbor_06', 'harbor_05', 'harbor_04'],
            checkpoints: [],
            secrets: [],
            buyableNodes: ['harbor_06'],
            facilities: [],
            chokepoints: ['harbor_06'],
            portals: [],
            hazards: [],
          },
        },
      },
    };

    const map = buildJunctionHighlightMap(withJunction);
    expect(map).not.toBeNull();
    expect(map!.branches.length).toBe(2);
    expect(map!.clickableNodeToOption['harbor_02']).toBe('harbor_02');
    expect(map!.clickableNodeToOption['harbor_03']).toBe('harbor_02');
    expect(map!.clickableNodeToOption['harbor_06']).toBe('harbor_06');
    expect(map!.clickableNodeToOption['harbor_05']).toBe('harbor_06');
    // Shared downstream node harbor_04 is ambiguous and must NOT be ambiguously bound
    expect(map!.clickableNodeToOption['harbor_04']).toBeUndefined();
  });

  it('strictly clamps camera zoom to [0.22, 2.0] and reports boundary button states', () => {
    expect(clampCameraZoom(0.05)).toBe(CAMERA_ZOOM_MIN);
    expect(clampCameraZoom(5.0)).toBe(CAMERA_ZOOM_MAX);
    expect(clampCameraZoom(Number.NaN)).toBe(CAMERA_ZOOM_MIN);

    const minSnap = buildCameraZoomSnapshot(CAMERA_ZOOM_MIN);
    expect(minSnap.canZoomOut).toBe(false);
    expect(minSnap.canZoomIn).toBe(true);

    const maxSnap = buildCameraZoomSnapshot(CAMERA_ZOOM_MAX);
    expect(maxSnap.canZoomIn).toBe(false);
    expect(maxSnap.canZoomOut).toBe(true);

    const midSnap = buildCameraZoomSnapshot(1.0);
    expect(midSnap.canZoomIn).toBe(true);
    expect(midSnap.canZoomOut).toBe(true);
  });
});
