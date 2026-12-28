import { describe, expect, it, vi } from 'vitest';
import { Container, Texture } from 'pixi.js';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { CAMERA_ZOOM_MAX, CAMERA_ZOOM_MIN, FIXED_PLAYBACK_MS } from '../../src/config/constants.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import { createInitialGameState, type GameConfig, type GameState } from '../../src/engine/state.ts';
import {
  buildJunctionHighlightMap,
  computeFloatingIslets,
  computeIslandHullPolygon,
  computeSmoothIslandCurve,
  evaluateDangerToll,
} from '../../src/renderer/boardVisualModel.ts';
import {
  buildCameraZoomSnapshot,
  CameraController,
  clampCameraZoom,
} from '../../src/renderer/CameraController.ts';
import { TokenLayer } from '../../src/renderer/layers/TokenLayer.ts';
import type { TextureAtlasCache } from '../../src/renderer/TextureAtlasCache.ts';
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

  it('re-anchors drag start on threshold crossing (zero 8px jump), preserves zoom on follow, and disables inertia under reduced motion', () => {
    const world = new Container();
    const elListeners = new Map<string, Set<(ev: unknown) => void>>();
    const winListeners = new Map<string, Set<(ev: unknown) => void>>();

    let viewport = { width: 1280, height: 720 };
    const fakeCanvas = {
      style: { touchAction: '', overscrollBehavior: '' },
      getBoundingClientRect: () => ({ left: 0, top: 0, ...viewport }),
      addEventListener: (type: string, fn: (ev: unknown) => void) => {
        const set = elListeners.get(type) ?? new Set();
        set.add(fn);
        elListeners.set(type, set);
      },
      removeEventListener: (type: string, fn: (ev: unknown) => void) => {
        elListeners.get(type)?.delete(fn);
      },
    } as unknown as HTMLCanvasElement;

    const prevWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        addEventListener: (type: string, fn: (ev: unknown) => void) => {
          const set = winListeners.get(type) ?? new Set();
          set.add(fn);
          winListeners.set(type, set);
        },
        removeEventListener: (type: string, fn: (ev: unknown) => void) => {
          winListeners.get(type)?.delete(fn);
        },
      },
    });

    const emitCanvas = (type: string, ev: unknown) => {
      for (const fn of elListeners.get(type) ?? []) fn(ev);
    };
    const emitWindow = (type: string, ev: unknown) => {
      for (const fn of winListeners.get(type) ?? []) fn(ev);
    };

    let manualCount = 0;
    let fakeNow = 1000;
    const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => fakeNow);

    try {
      const cam = new CameraController(world, fakeCanvas, () => {
        manualCount += 1;
      });

      for (const width of [320, 375, 390]) {
        viewport = { width, height: 844 };
        cam.fitAll({ minX: -915, maxX: 910, minY: -650, maxY: 700 }, false);
        cam.update(0.03, true);
        expect(cam.getZoom()).toBeLessThan(CAMERA_ZOOM_MIN);
        expect(cam.getSnapshot().zoom).toBe(cam.getZoom());
        expect(world.position.x - 915 * cam.getZoom()).toBeGreaterThan(0);
        expect(world.position.x + 910 * cam.getZoom()).toBeLessThan(width);
      }
      viewport = { width: 844, height: 390 };
      cam.refitOverview();
      expect(world.position.y + 700 * cam.getZoom()).toBeLessThan(260);
      expect(world.position.y - 650 * cam.getZoom()).toBeGreaterThan(60);
      viewport = { width: 1280, height: 720 };

      // 1. Follow preserves custom zoom strictly
      cam.focusPoint(400, 300, 1.35, true);
      expect(cam.getZoom()).toBeCloseTo(1.35, 3);
      cam.setFollowTarget(600, 420);
      cam.update(0.05, false);
      expect(cam.getZoom()).toBeCloseTo(1.35, 3);
      cam.ensureMinimumZoom(0.72, 0.9);
      expect(cam.getEffectiveZoom()).toBeCloseTo(1.35, 3);

      // Zoomed way out -> ensureMinimumZoom pulls gently to 0.90
      cam.focusPoint(400, 300, 0.45, true);
      cam.ensureMinimumZoom(0.72, 0.9);
      expect(cam.getEffectiveZoom()).toBeCloseTo(0.9, 3);
      cam.update(0.016, true);
      expect(cam.getZoom()).toBeCloseTo(0.9, 3);

      // 2. Drag start re-anchors cleanly at threshold crossing (0px jump)
      world.position.set(100, 200);
      emitCanvas('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 50, clientY: 50 });
      fakeNow += 16;
      emitWindow('pointermove', { pointerId: 1, clientX: 55, clientY: 50 });
      expect(cam.wasDragGesture()).toBe(false);
      expect(world.position.x).toBe(100);

      // Cross 8px threshold (dx = 10px): must re-anchor without jumping by 10px
      fakeNow += 16;
      emitWindow('pointermove', { pointerId: 1, clientX: 60, clientY: 50 });
      expect(cam.wasDragGesture()).toBe(true);
      expect(manualCount).toBe(1);
      expect(world.position.x).toBe(100);
      expect(world.position.y).toBe(200);

      // Subsequent pixel tracks 1:1 from re-anchored point
      fakeNow += 16;
      emitWindow('pointermove', { pointerId: 1, clientX: 80, clientY: 50 });
      expect(world.position.x).toBe(120);
      fakeNow += 16;
      emitWindow('pointermove', { pointerId: 1, clientX: 100, clientY: 50 });
      expect(world.position.x).toBe(140);

      // Release with fresh velocity -> glides with inertia when reducedMotion=false
      fakeNow += 8;
      emitWindow('pointerup', { pointerId: 1 });
      const afterUpX = world.position.x;
      cam.update(0.05, false);
      expect(world.position.x).toBeGreaterThan(afterUpX + 10);

      // Repeat fast drag -> inertia immediately suppressed when reducedMotion=true
      world.position.set(100, 200);
      emitCanvas('pointerdown', { pointerId: 2, pointerType: 'mouse', button: 0, clientX: 50, clientY: 50 });
      fakeNow += 16;
      emitWindow('pointermove', { pointerId: 2, clientX: 62, clientY: 50 });
      fakeNow += 16;
      emitWindow('pointermove', { pointerId: 2, clientX: 90, clientY: 50 });
      fakeNow += 8;
      emitWindow('pointerup', { pointerId: 2 });
      const reducedUpX = world.position.x;
      cam.update(0.05, true);
      expect(world.position.x).toBe(reducedUpX);

      // 3. High-polling-rate mouse (< 4ms intervals, e.g. 1.5ms) still accumulates velocity & glides on release (M1)
      world.position.set(100, 200);
      emitCanvas('pointerdown', { pointerId: 3, pointerType: 'mouse', button: 0, clientX: 50, clientY: 50 });
      fakeNow += 1.5;
      emitWindow('pointermove', { pointerId: 3, clientX: 62, clientY: 50 }); // crosses 8px threshold & re-anchors
      for (let i = 1; i <= 8; i += 1) {
        fakeNow += 1.5;
        emitWindow('pointermove', { pointerId: 3, clientX: 62 + i * 4, clientY: 50 });
      }
      fakeNow += 1.5;
      emitWindow('pointerup', { pointerId: 3 });
      const hiRateUpX = world.position.x;
      cam.update(0.05, false);
      expect(world.position.x).toBeGreaterThan(hiRateUpX + 10);

      // 4. pointercancel mid-drag suppresses inertia glide (L1)
      world.position.set(100, 200);
      emitCanvas('pointerdown', { pointerId: 4, pointerType: 'touch', button: 0, clientX: 50, clientY: 50 });
      fakeNow += 16;
      emitWindow('pointermove', { pointerId: 4, clientX: 65, clientY: 50 });
      fakeNow += 16;
      emitWindow('pointermove', { pointerId: 4, clientX: 110, clientY: 50 });
      fakeNow += 8;
      emitWindow('pointercancel', { pointerId: 4 });
      const cancelX = world.position.x;
      cam.update(0.05, false);
      expect(world.position.x).toBe(cancelX);

      // 5. cancelFitAllZoom interrupts in-flight fitAll zoom-out without touching user zoom (M2)
      cam.focusPoint(200, 150, 1.1, true);
      cam.fitAll({ minX: -1000, maxX: 1000, minY: -800, maxY: 800 }, false);
      expect(cam.getEffectiveZoom()).toBeLessThan(0.7);
      cam.update(0.016, false);
      const midFitZoom = cam.getZoom();
      cam.cancelFitAllZoom();
      expect(cam.getEffectiveZoom()).toBeCloseTo(midFitZoom, 4);
      cam.update(0.05, false);
      expect(cam.getZoom()).toBeCloseTo(midFitZoom, 4);

      // 6. Zooming while auto-following keeps the followed token centered without diagonal drift (M2)
      cam.focusPoint(300, 250, 0.9, true);
      cam.setFollowTarget(300, 250);
      cam.zoomBy(1.16);
      for (let step = 0; step < 5; step += 1) {
        cam.update(0.016, false);
        const screenX = world.position.x + 300 * cam.getZoom();
        const screenY = world.position.y + 250 * cam.getZoom();
        expect(screenX).toBeCloseTo(1280 / 2, 1);
        expect(screenY).toBeCloseTo(720 * 0.48, 1);
      }

      cam.dispose();
    } finally {
      perfSpy.mockRestore();
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: prevWindow,
      });
    }
  });

  it('syncs TokenLayer hop duration to 250ms and prevents bystander co-occupant shift from triggering a parabolic hop', () => {
    const base = createTestState();
    const nodeLookup = new Map(ARCHIPELAGO_V2_MAP.nodes.map((n) => [n.id, n]));
    const fakeTextureCache = {
      get: () => Texture.EMPTY,
    } as unknown as TextureAtlasCache;

    const layer = new TokenLayer();
    try {
      // Initial render: human, crimson, astral all share harbor_01
      layer.render(nodeLookup, base, {}, fakeTextureCache);

      // Human moves to harbor_02 while crimson & astral remain on harbor_01 (lateral slot offset changes)
      const movedState: GameState = {
        ...base,
        players: {
          ...base.players,
          human: { ...base.players.human!, position: 'harbor_02' },
        },
      };
      layer.render(nodeLookup, movedState, { human: 'harbor_02' }, fakeTextureCache);

      // Step partway through hop (0.06s < 0.25s): human arcs upward; bystander crimson glides flat with zero hop lift
      layer.update(0.06, false);
      const humanMid = layer.getTokenMotionDebugState('human');
      const crimsonMid = layer.getTokenMotionDebugState('crimson');
      expect(humanMid?.isNodeHop).toBe(true);
      expect(humanMid!.bodyOffsetY).toBeLessThan(-5);
      expect(humanMid!.bodyScale).toBeGreaterThan(1.04);
      expect(humanMid!.hopProgress).toBeLessThan(1);

      expect(crimsonMid?.isNodeHop).toBe(false);
      expect(crimsonMid?.bodyOffsetY).toBe(0);
      expect(crimsonMid?.bodyScale).toBe(1);

      // Complete remaining step time up to 250ms (FIXED_PLAYBACK_MS.STEP_MS)
      const remaining = FIXED_PLAYBACK_MS.STEP_MS / 1000 - 0.06;
      layer.update(0.08, false);
      layer.update(0.08, false);
      layer.update(remaining - 0.16 + 0.01, false);
      const humanDone = layer.getTokenMotionDebugState('human');
      expect(humanDone?.hopProgress).toBe(1);

      // Live world position readable for CameraController follow
      const out = { x: 0, y: 0 };
      expect(layer.readTokenWorldPosition('human', out)).toBe(true);
      const harbor02 = nodeLookup.get('harbor_02')!;
      expect(out.x).toBeCloseTo(harbor02.x, 1);
      expect(out.y).toBeCloseTo(harbor02.y, 1);
    } finally {
      layer.dispose();
    }
  });
});
