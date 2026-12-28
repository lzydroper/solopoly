import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ParticleContainer, Text, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { ARCHIPELAGO_V2_MAP, type MapNode } from '../../src/config/mapArchipelagoV2.ts';
import { detectPlatformConfig } from '../../src/config/platform.ts';
import { createInitialGameState, type GameConfig, type GameState } from '../../src/engine/state.ts';
import { BoardRenderer } from '../../src/renderer/BoardRenderer.ts';
import { buildJunctionHighlightMap } from '../../src/renderer/boardVisualModel.ts';
import { CueLayer } from '../../src/renderer/layers/CueLayer.ts';
import { NodeTileLayer } from '../../src/renderer/layers/NodeTileLayer.ts';
import { TokenLayer } from '../../src/renderer/layers/TokenLayer.ts';
import {
  computeParticleBudget,
  DESKTOP_PARTICLE_BUDGET,
  MOBILE_PARTICLE_BUDGET,
  VfxLayer,
} from '../../src/renderer/layers/VfxLayer.ts';
import {
  buildBoardRenderKeySnapshot,
  computeBoardLayerDirtyFlags,
  computeMapTextResolution,
} from '../../src/renderer/renderDirtyFlags.ts';
import { TextureAtlasCache } from '../../src/renderer/TextureAtlasCache.ts';
import type { NodeId } from '../../src/types/ids.ts';

const TEST_CONFIG: GameConfig = {
  map: ARCHIPELAGO_V2_MAP,
  balance: DEFAULT_BALANCE_CONFIG,
};

function makeState(): GameState {
  return createInitialGameState(
    {
      seed: 'render-budget-5-2',
      humanName: '性能领主',
      aiPlayerIds: ['crimson', 'astral', 'emerald', 'abyss', 'azure'],
      ruleProfile: 'solo',
      pressureMode: 'standard',
      victoryMode: 'dual',
      cashGoal: 15000,
    },
    TEST_CONFIG,
  );
}

describe('Story 5.2 — 渲染热路径分层脏检查、ParticleContainer 粒子池与端侧分辨率预算', () => {
  it('棋子连续 6 步移动（仅 visualTokenOverrides 变更）100% 跳过 topology/nodes/fog/highlights 重建', () => {
    const state = makeState();
    let prev = buildBoardRenderKeySnapshot(
      ARCHIPELAGO_V2_MAP,
      state,
      null,
      null,
      {},
      null,
      null,
      'astral',
      null,
      1,
    );

    const initialDirty = computeBoardLayerDirtyFlags(null, prev);
    expect(initialDirty).toEqual({
      sky: true,
      island: true,
      topology: true,
      nodes: true,
      fog: true,
      tokens: true,
      highlights: true,
    });

    const stepNodes: NodeId[] = [
      'harbor_02',
      'harbor_03',
      'harbor_04',
      'harbor_05',
      'harbor_06',
      'harbor_01',
    ];

    let skippedHeavyLayerSteps = 0;
    for (const nodeId of stepNodes) {
      const next = buildBoardRenderKeySnapshot(
        ARCHIPELAGO_V2_MAP,
        state,
        null,
        null,
        { human: nodeId },
        null,
        null,
        'astral',
        null,
        1,
      );
      const dirty = computeBoardLayerDirtyFlags(prev, next);
      expect(dirty.tokens).toBe(true);
      expect(dirty.sky).toBe(false);
      expect(dirty.island).toBe(false);
      expect(dirty.topology).toBe(false);
      expect(dirty.nodes).toBe(false);
      expect(dirty.fog).toBe(false);
      expect(dirty.highlights).toBe(false);
      skippedHeavyLayerSteps += 1;
      prev = next;
    }

    expect(skippedHeavyLayerSteps).toBe(stepNodes.length);
  });

  it('S11 岔路悬停切换（仅 hoveredJunctionOptionIndex 变更）仅刷新 highlights，跳过全部 6 个地图层', () => {
    const base = makeState();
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
            reachableNodeIds: ['harbor_02', 'harbor_03'],
            checkpoints: [],
            secrets: [],
            buyableNodes: ['harbor_02'],
            facilities: [],
            chokepoints: [],
            portals: [],
            hazards: [],
          },
          harbor_06: {
            firstStepNodeId: 'harbor_06',
            maxDepth: 4,
            reachableNodeIds: ['harbor_06', 'harbor_05'],
            checkpoints: [],
            secrets: [],
            buyableNodes: ['harbor_06'],
            facilities: [],
            chokepoints: [],
            portals: [],
            hazards: [],
          },
        },
      },
    };

    const jMap = buildJunctionHighlightMap(withJunction);
    const snap0 = buildBoardRenderKeySnapshot(
      ARCHIPELAGO_V2_MAP,
      withJunction,
      null,
      null,
      {},
      jMap,
      null,
      'parchment',
      null,
      1,
    );
    const snap1 = buildBoardRenderKeySnapshot(
      ARCHIPELAGO_V2_MAP,
      withJunction,
      null,
      null,
      {},
      jMap,
      0,
      'parchment',
      null,
      1,
    );
    const dirty = computeBoardLayerDirtyFlags(snap0, snap1);
    expect(dirty).toEqual({
      sky: false,
      island: false,
      topology: false,
      nodes: false,
      fog: false,
      tokens: false,
      highlights: true,
    });
  });

  it('纹理预加载就绪（textureCacheVersion 递增）精确刷新 nodes/fog/tokens，跳过 sky/island/topology/highlights', () => {
    const state = makeState();
    const snap0 = buildBoardRenderKeySnapshot(
      ARCHIPELAGO_V2_MAP,
      state,
      null,
      null,
      {},
      null,
      null,
      'astral',
      null,
      0,
    );
    const snap1 = buildBoardRenderKeySnapshot(
      ARCHIPELAGO_V2_MAP,
      state,
      null,
      null,
      {},
      null,
      null,
      'astral',
      null,
      1,
    );
    expect(computeBoardLayerDirtyFlags(snap0, snap1)).toEqual({
      sky: false,
      island: false,
      topology: false,
      nodes: true,
      fog: true,
      tokens: true,
      highlights: false,
    });
  });

  it('TokenLayer 步进时不重复销毁重建棋子视觉子容器，仅在激活态或纹章就绪变更时重建', () => {
    const state = makeState();
    const nodeLookup = new Map<NodeId, MapNode>();
    for (const n of ARCHIPELAGO_V2_MAP.nodes) {
      nodeLookup.set(n.id, n);
    }
    const cache = new TextureAtlasCache({
      rasterizer: async () => Texture.WHITE,
    });
    const layer = new TokenLayer();

    layer.render(nodeLookup, state, { human: 'harbor_01' }, cache);
    const firstTokenRoot = layer.container.children[layer.container.children.length - 1]!;
    const firstBodyContainer = firstTokenRoot.children[1]!;
    const firstBodyChildRef = firstBodyContainer.children[0];

    // 仅位置步进：不得重建 bodyContainer 子节点
    layer.render(nodeLookup, state, { human: 'harbor_02' }, cache);
    expect(firstBodyContainer.children[0]).toBe(firstBodyChildRef);

    // 切换当前行动玩家：触发激活态变更并重建视觉
    const nextTurnState: GameState = { ...state, activePlayerId: 'crimson' };
    layer.render(nodeLookup, nextTurnState, { human: 'harbor_02' }, cache);
    expect(firstBodyContainer.children[0]).not.toBe(firstBodyChildRef);

    layer.dispose();
    cache.dispose();
  });

  it('全图仅保留危险徽标，缩放和重新绘制后恢复地名、等级和过路费', () => {
    const base = makeState();
    const state: GameState = {
      ...base,
      nodes: { ...base.nodes, harbor_02: {
        ...base.nodes.harbor_02!, ownerId: 'crimson', level: 4, evolution: 'fortress',
      } },
    };
    const layer = new NodeTileLayer();
    const cache = new TextureAtlasCache({ rasterizer: async () => Texture.WHITE });
    const draw = () => layer.render(TEST_CONFIG, state, null, null, cache, {
      onNodeTap: () => {}, wasDragGesture: () => false,
    });
    const tile = () => layer.container.children[TEST_CONFIG.map.nodes.findIndex(n => n.id === 'harbor_02')]!;
    const texts = () => tile().children.filter(c => c.visible && c instanceof Text).map(c => (c as Text).text);
    const warning = () => tile().children.find(c => c.label === 'OverviewTollWarning')!;
    draw();
    expect(texts()).toEqual(expect.arrayContaining(['西栈金矿', 'MAX', expect.stringMatching(/^\d+$/)]));
    expect(warning().visible).toBe(false);
    layer.setZoom(0.5);
    expect(warning().visible).toBe(true);
    expect(texts()).toEqual([]);
    draw();
    expect(texts()).toEqual([]);
    layer.setZoom(1);
    expect(texts()).toContain('MAX');
    expect(warning().visible).toBe(false);
    layer.dispose();
    cache.dispose();
  });

  it('减少动态时保留静态地图标记，浮桥演出和过期标记及时释放', () => {
    const cues = new CueLayer();
    const map = TEST_CONFIG.map;
    const lookup = new Map(map.nodes.map(n => [n.id, n]));
    cues.signal(map.nodes[0]!, '标记', true);
    cues.play({ type: 'bridge:toggled', playerId: 'human', bridgeId: map.bridges[0]!.id, isOpen: false }, map, lookup);
    expect(cues.container.children.length).toBeGreaterThan(1);
    cues.update(0.016, true);
    expect(cues.container.children).toHaveLength(1);
    cues.update(3.5, true);
    expect(cues.container.children).toHaveLength(0);
    cues.clear();
    cues.container.destroy();
  });

  it('VfxLayer 粒子池基于 PixiJS v8 ParticleContainer，严守桌面 64 / 移动 32 (50%) / reduced-motion 0 预算', () => {
    expect(computeParticleBudget(false, false)).toBe(DESKTOP_PARTICLE_BUDGET);
    expect(computeParticleBudget(true, false)).toBe(MOBILE_PARTICLE_BUDGET);
    expect(MOBILE_PARTICLE_BUDGET).toBe(DESKTOP_PARTICLE_BUDGET * 0.5);
    expect(computeParticleBudget(false, true)).toBe(0);
    expect(computeParticleBudget(true, true)).toBe(0);

    const vfx = new VfxLayer();
    expect(vfx.particleHost).toBeInstanceOf(ParticleContainer);
    expect(vfx.particleHost.particleChildren).toHaveLength(DESKTOP_PARTICLE_BUDGET);

    // 移动端并发裁剪为桌面 50% (32)
    vfx.spawnBurst(0, 0, 0xd4942a, 100, true, false);
    expect(vfx.getActiveParticleCount()).toBe(MOBILE_PARTICLE_BUDGET);

    // reduced-motion 模式不生成新粒子且 update 立即清零
    vfx.update(0.016, true);
    expect(vfx.getActiveParticleCount()).toBe(0);
    vfx.spawnBurst(0, 0, 0xd4942a, 30, false, true);
    expect(vfx.getActiveParticleCount()).toBe(0);

    // 桌面端封顶 64 且生命周期结束后归零，不增删 particleChildren
    vfx.spawnBurst(10, 20, 0xd4942a, 100, false, false);
    expect(vfx.getActiveParticleCount()).toBe(DESKTOP_PARTICLE_BUDGET);
    expect(vfx.particleHost.particleChildren).toHaveLength(DESKTOP_PARTICLE_BUDGET);
    for (let i = 0; i < 30; i += 1) {
      vfx.update(0.05, false);
    }
    expect(vfx.getActiveParticleCount()).toBe(0);

    vfx.dispose();
  });

  it('回港汇流只从未抵押领地发出，和爆金币共用预算，减少动态时立即释放', () => {
    const vfx = new VfxLayer();
    const state = makeState();
    const nodes = Object.fromEntries(Object.entries(state.nodes).map(([id, n]) => [
      id, { ...n, ownerId: 'human', mortgaged: id !== 'harbor_02' },
    ]));
    const owned = { ...state, nodes };
    const map = TEST_CONFIG.map;
    vfx.convergeToHarbor(map, owned, 'crimson', false, false);
    vfx.convergeToHarbor(map, owned, 'human', true, true);
    expect(vfx.getActiveParticleCount()).toBe(0);
    vfx.convergeToHarbor(map, owned, 'human', true, false);
    expect(vfx.getActiveParticleCount()).toBe(1);
    const particle = vfx.particleHost.particleChildren[0]!;
    const x = particle.x;
    vfx.update(0.08);
    expect(particle.x).not.toBe(x);
    for (let i = 0; i < 7; i++) vfx.update(0.08);
    expect(vfx.getActiveParticleCount()).toBe(0);

    const empire = {
      ...state, nodes: Object.fromEntries(Object.entries(nodes).map(([id, n]) => [id, { ...n, mortgaged: false }])),
    };
    vfx.convergeToHarbor(map, empire, 'human', true, false);
    expect(vfx.getActiveParticleCount()).toBe(MOBILE_PARTICLE_BUDGET / 2);
    vfx.spawnBurst(0, 0, 0xffc453, 64, true, false);
    vfx.convergeToHarbor(map, empire, 'human', true, false);
    expect(vfx.getActiveParticleCount()).toBe(MOBILE_PARTICLE_BUDGET);
    vfx.update(0.016, true);
    expect(vfx.getActiveParticleCount()).toBe(0);
    expect(vfx.particleHost.particleChildren).toHaveLength(DESKTOP_PARTICLE_BUDGET);
    vfx.dispose();
  });

  it('computeMapTextResolution 在移动端严格 ≤ 2、桌面端严格 ≤ 3，且 detectPlatformConfig 封顶 DPR ≤ 2', () => {
    const mobileHiDpi = detectPlatformConfig(390, 844, 3);
    expect(mobileHiDpi.isMobile).toBe(true);
    expect(mobileHiDpi.dprCap).toBe(2);
    expect(computeMapTextResolution(mobileHiDpi)).toBeLessThanOrEqual(2);

    const mobileLowDpi = detectPlatformConfig(375, 667, 1);
    expect(computeMapTextResolution(mobileLowDpi)).toBeLessThanOrEqual(2);

    const desktopHiDpi = detectPlatformConfig(1920, 1080, 3);
    expect(desktopHiDpi.isMobile).toBe(false);
    expect(desktopHiDpi.dprCap).toBe(2);
    expect(computeMapTextResolution(desktopHiDpi)).toBeLessThanOrEqual(3);

    const desktop1x = detectPlatformConfig(1440, 900, 1);
    expect(computeMapTextResolution(desktop1x)).toBeLessThanOrEqual(3);
  });

  it('BoardRenderer.dispose() 完整释放全部图层容器并保持幂等安全', () => {
    const renderer = new BoardRenderer();
    renderer.dispose();
    // 二次调用应安全幂等，不抛异常
    expect(() => renderer.dispose()).not.toThrow();
    expect(renderer.getTelemetry().mounted).toBe(false);
  });

  it('BoardRenderer 显式加载 pixi.js/unsafe-eval 以兼容生产严格 CSP (script-src self)', () => {
    const src = readFileSync(
      resolve(process.cwd(), 'src/renderer/BoardRenderer.ts'),
      'utf8',
    );
    expect(src).toMatch(/import\s+['"]pixi\.js\/unsafe-eval['"]\s*;/);
  });
});
