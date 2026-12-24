import { describe, expect, it } from 'vitest';
import {
  createInitialBridgeStateMap,
  isBuyableTerrain,
  OUTER_ISLAND_IDS,
} from '../../src/config/entities.ts';
import type { MapDefinition } from '../../src/config/mapArchipelagoV2.ts';
import { CRESCENT_RIFT_MAP } from '../../src/config/mapCrescentRift.ts';
import {
  DEFAULT_MAP_ID,
  MAP_CATALOG,
  MAX_MAP_SEED_LENGTH,
  normalizeMapSeed,
  PRESET_MAP_IDS,
  PRESET_MAPS,
} from '../../src/config/mapRegistry.ts';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { createInitialGameState } from '../../src/engine/state.ts';
import { GameStateSchema } from '../../src/storage/schemas.ts';
import { TWIN_RINGS_MAP } from '../../src/config/mapTwinRings.ts';
import {
  formatMapDisplayName,
  generateArchipelagoMap,
  resolveMapDefinition,
} from '../../src/engine/mapGenerator.ts';
import {
  findBuyableCorridors,
  getConnectedComponent,
  validateMapTopology,
} from '../../src/engine/topology.ts';
import { runHeadlessSimulation } from '../../src/runtime/headlessSim.ts';
import { DEFAULT_ROOM_CONFIG, RoomConfigSchema } from '../../src/runtime/roomProtocol.ts';
import { useGameStore } from '../../src/state/gameStore.ts';
import { PersistenceManager, type StorageLike } from '../../src/storage/persistence.ts';
import type { IslandId } from '../../src/types/ids.ts';
import {
  buildNewGameOptions,
  DEFAULT_LOBBY_DRAFT,
  formatSummaryMapBadge,
} from '../../src/ui/lobby/lobbyModel.ts';
import { RoomDurableObject } from '../../workers/RoomDurableObject.ts';

function assertFullGddMapCompliance(map: MapDefinition, label: string): void {
  expect(validateMapTopology(map), `${label} validateMapTopology`).toEqual([]);

  const total = map.nodes.length;
  expect(total, `${label} total nodes >= 64`).toBeGreaterThanOrEqual(64);
  expect(total, `${label} total nodes <= 72`).toBeLessThanOrEqual(72);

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
    const count = map.nodes.filter((n) => n.islandId === islandId).length;
    expect(count, `${label} island ${islandId} min`).toBeGreaterThanOrEqual(min);
    expect(count, `${label} island ${islandId} max`).toBeLessThanOrEqual(max);
  }

  const buyable = map.nodes.filter((n) => isBuyableTerrain(n.terrain));
  expect(buyable.length, `${label} buyable >= 40`).toBeGreaterThanOrEqual(40);
  expect(buyable.length, `${label} buyable <= 44`).toBeLessThanOrEqual(44);
  expect(buyable.length / total, `${label} buyable ratio >= 60%`).toBeGreaterThanOrEqual(0.6);

  expect(map.nodes.filter((n) => n.terrain === 'swamp'), `${label} 0 initial swamp`).toHaveLength(0);

  const allIslands: readonly IslandId[] = ['harbor', ...OUTER_ISLAND_IDS];
  for (const islandId of allIslands) {
    const corridors = findBuyableCorridors(map, islandId);
    const qualifying = corridors.filter((c) => c.length >= 3 && c.length <= 5);
    expect(qualifying.length, `${label} island ${islandId} 3-5 corridor`).toBeGreaterThanOrEqual(1);
  }

  const chokepoints = map.nodes.filter((n) => n.isChokepoint);
  expect(chokepoints.length, `${label} chokepoints >= 9`).toBeGreaterThanOrEqual(9);
  expect(chokepoints.length, `${label} chokepoints <= 12`).toBeLessThanOrEqual(12);

  expect(map.bridges.length, `${label} bridges >= 7`).toBeGreaterThanOrEqual(7);
  expect(map.bridges.length, `${label} bridges <= 8`).toBeLessThanOrEqual(8);

  expect(map.nodes.filter((n) => n.isSecret), `${label} 10 secrets`).toHaveLength(10);
  for (const islandId of OUTER_ISLAND_IDS) {
    expect(
      map.nodes.filter((n) => n.islandId === islandId && n.isSecret),
      `${label} ${islandId} 2 secrets`,
    ).toHaveLength(2);
  }

  expect(map.nodes.filter((n) => n.terrain === 'checkpoint'), `${label} 5 checkpoints`).toHaveLength(5);
  const starts = map.nodes.filter((n) => n.terrain === 'start');
  expect(starts, `${label} 1 start`).toHaveLength(1);
  expect(starts[0]?.islandId, `${label} start in harbor`).toBe('harbor');

  const peninsulaCompounds = map.nodes.filter(
    (n) => n.islandId === 'peninsula' && n.terrain === 'compound',
  );
  expect(peninsulaCompounds.length, `${label} peninsula compounds >= 2`).toBeGreaterThanOrEqual(2);

  const defaultBridges = createInitialBridgeStateMap(map.bridges);
  const startId = starts[0]!.id;
  for (const bridge of map.bridges) {
    const closedOne = { ...defaultBridges, [bridge.id]: false };
    const reachable = getConnectedComponent(map, startId, closedOne);
    expect(reachable.size, `${label} closing ${bridge.id} keeps full connectivity`).toBe(total);
  }

  for (let i = 0; i < map.nodes.length; i += 1) {
    const a = map.nodes[i]!;
    for (let j = i + 1; j < map.nodes.length; j += 1) {
      const b = map.nodes[j]!;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      expect(dist, `${label} ${a.id} <-> ${b.id} spacing >= 80px`).toBeGreaterThanOrEqual(80);
    }
  }
}

describe('Story 6.3 — 多主题异形浮空群岛地图包与过程化异形拓扑生成器', () => {
  it('地图注册表包含 3 张预设主题地图与过程化地图条目且元数据完整', () => {
    expect(PRESET_MAP_IDS).toEqual(['archipelago_v2', 'twin_rings_v1', 'crescent_rift_v1']);
    expect(MAP_CATALOG.length).toBe(4);
    expect(resolveMapDefinition(DEFAULT_MAP_ID).id).toBe('archipelago_v2');
    expect(resolveMapDefinition('unknown_map_id').id).toBe('archipelago_v2');
    expect(formatMapDisplayName('twin_rings_v1')).toBe('双环星轨群岛');
    expect(formatMapDisplayName('procedural', 'alpha-7')).toBe('随机异形群岛 · alpha-7');
  });

  it('《双环星轨群岛》与《新月裂谷星链》均 100% 通过 GDD 拓扑与连通性规范', () => {
    assertFullGddMapCompliance(TWIN_RINGS_MAP, 'twin_rings_v1');
    assertFullGddMapCompliance(CRESCENT_RIFT_MAP, 'crescent_rift_v1');
    // 确认三张预设地图几何分布互不相同
    const startCoords = PRESET_MAP_IDS.map((id) => {
      const start = PRESET_MAPS[id].nodes.find((n) => n.terrain === 'start')!;
      return `${start.x},${start.y}`;
    });
    expect(new Set(startCoords).size).toBe(3);
  });

  it('generateArchipelagoMap(seed) 满足 100% 确定性一致与跨种子差异性', () => {
    const first = generateArchipelagoMap('aurora-2026');
    const second = generateArchipelagoMap('aurora-2026');
    expect(second).toEqual(first);
    expect(first.id).toBe('procedural:aurora-2026');

    const other = generateArchipelagoMap('nebula-9999');
    expect(other.id).toBe('procedural:nebula-9999');
    expect(other.nodes.map((n) => `${n.x},${n.y}`)).not.toEqual(
      first.nodes.map((n) => `${n.x},${n.y}`),
    );
  });

  it('24 组不同字符串与数字种子下 generateArchipelagoMap(seed) 全部 100% 通过 GDD 拓扑规范', () => {
    const seeds: Array<string | number> = [
      'sky-voyage-1',
      'alpha',
      'beta-42',
      'gamma-rift',
      'delta-star',
      'omega-999',
      '浮空秘藏-2026',
      'friend-room-ABC123',
      'seed-001',
      'seed-002',
      'seed-003',
      'seed-004',
      'seed-005',
      'seed-006',
      'seed-007',
      'seed-008',
      1,
      42,
      1337,
      20261224,
      987654321,
      0,
      '   ',
      'very-long-seed-name-exceeding-normal-length-1234567890',
    ];

    for (const seed of seeds) {
      const map = generateArchipelagoMap(seed);
      assertFullGddMapCompliance(map, `procedural(${String(seed)})`);
      // 验证过程化地图零度-1 死胡同叶节点（所有节点度数 >= 2）
      const degree = new Map<string, number>();
      for (const n of map.nodes) degree.set(n.id, 0);
      for (const e of map.edges) {
        degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
        degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
      }
      for (const b of map.bridges) {
        degree.set(b.from, (degree.get(b.from) ?? 0) + 1);
        degree.set(b.to, (degree.get(b.to) ?? 0) + 1);
      }
      for (const [nodeId, deg] of degree) {
        expect(deg, `procedural(${String(seed)}) node ${nodeId} degree >= 2`).toBeGreaterThanOrEqual(
          2,
        );
      }
    }
  });

  it('normalizeMapSeed 对非 BMP 代理对超长种子按 UTF-16 安全截断，且空 mapSeed 在引擎与 store 均正确回退', () => {
    const astralRaw = '𠀀'.repeat(40);
    const normalizedAstral = normalizeMapSeed(astralRaw);
    expect(normalizedAstral.length).toBeLessThanOrEqual(MAX_MAP_SEED_LENGTH);
    // 不可产生孤立高/低代理码元
    expect(normalizedAstral.length % 2).toBe(0);
    expect(
      RoomConfigSchema.safeParse({
        ...DEFAULT_ROOM_CONFIG,
        mapId: 'procedural',
        mapSeed: normalizedAstral,
      }).success,
    ).toBe(true);

    const procMap = generateArchipelagoMap(normalizedAstral);
    const stateFromEmptySeedOption = createInitialGameState(
      {
        seed: 'run-empty-mapseed',
        humanName: '领主',
        ruleProfile: 'solo',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
        mapId: 'procedural',
        mapSeed: '   ',
      },
      { map: procMap, balance: DEFAULT_BALANCE_CONFIG },
    );
    expect(stateFromEmptySeedOption.options.mapId).toBe('procedural');
    expect(stateFromEmptySeedOption.options.mapSeed).toBe(normalizedAstral);
    expect(GameStateSchema.safeParse(stateFromEmptySeedOption).success).toBe(true);

    // gameStore.startNewGame：空串 mapSeed 回退使用 seed；切预设图不残留旧 mapSeed
    useGameStore.getState().startNewGame({
      seed: 'fallback-run-seed',
      mapId: 'procedural',
      mapSeed: '   ',
    });
    expect(useGameStore.getState().config.map.id).toBe('procedural:fallback-run-seed');
    expect(useGameStore.getState().gameState.options.mapSeed).toBe('fallback-run-seed');

    useGameStore.getState().startNewGame({
      mapId: 'twin_rings_v1',
      mapSeed: 'stale-seed',
    });
    expect(useGameStore.getState().config.map.id).toBe('twin_rings_v1');
    expect(useGameStore.getState().gameState.options.mapSeed).toBeUndefined();

    useGameStore.getState().startNewGame({ mapId: DEFAULT_MAP_ID });
  });

  it('单机大厅配置、本地存读档与 gameStore 完整支持多主题与过程化种子地图切换及恢复', () => {
    const procOptions = buildNewGameOptions(
      { ...DEFAULT_LOBBY_DRAFT, mapId: 'procedural', mapSeed: 'voyage-seed-77' },
      'run-seed-1',
    );
    expect(procOptions.mapId).toBe('procedural');
    expect(procOptions.mapSeed).toBe('voyage-seed-77');

    const store = useGameStore.getState();
    store.startNewGame(procOptions);
    const afterStart = useGameStore.getState();
    expect(afterStart.config.map.id).toBe('procedural:voyage-seed-77');
    expect(afterStart.gameState.options.mapId).toBe('procedural');
    expect(afterStart.gameState.options.mapSeed).toBe('voyage-seed-77');

    // 本地持久化写入后切换其他地图，再 hydrateSavedRun 必须精准还原过程化地图
    const mem = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (k) => mem.get(k) ?? null,
      setItem: (k, v) => {
        mem.set(k, v);
      },
      removeItem: (k) => {
        mem.delete(k);
      },
    };
    const persistence = new PersistenceManager({ storage, onNotice: () => {} });
    const saveRes = persistence.saveActiveRun(afterStart.gameState);
    expect(saveRes.ok).toBe(true);
    const summaryRes = persistence.readActiveRunSummary();
    expect(summaryRes.ok).toBe(true);
    if (summaryRes.ok && summaryRes.value) {
      expect(formatSummaryMapBadge(summaryRes.value)).toBe('随机异形群岛 · voyage-seed-77');
    }

    // 切到双环星轨群岛
    useGameStore.getState().startNewGame({ mapId: 'twin_rings_v1' });
    expect(useGameStore.getState().config.map.id).toBe('twin_rings_v1');

    // 再从存档水合回过程化地图
    const loaded = persistence.loadActiveRun();
    expect(loaded.ok).toBe(true);
    if (loaded.ok && loaded.value) {
      useGameStore.getState().hydrateSavedRun(loaded.value.state);
      expect(useGameStore.getState().config.map.id).toBe('procedural:voyage-seed-77');
    }

    // 复位回默认地图避免影响其他单测
    useGameStore.getState().startNewGame({ mapId: DEFAULT_MAP_ID });
  });

  it('RoomConfigSchema 兼容旧配置并支持多地图与过程化种子；RoomDurableObject 权威开局一致', async () => {
    const legacy = RoomConfigSchema.parse({
      victoryMode: 'dual',
      cashGoal: 15000,
      pressureMode: 'standard',
      bountiesEnabled: true,
      aiFillProfiles: ['crimson'],
    });
    expect(legacy.mapId).toBe('archipelago_v2');
    expect(legacy.mapSeed).toBe('');

    const custom = RoomConfigSchema.parse({
      ...DEFAULT_ROOM_CONFIG,
      mapId: 'procedural',
      mapSeed: 'room-coop-2026',
    });
    expect(custom.mapId).toBe('procedural');
    expect(custom.mapSeed).toBe('room-coop-2026');

    // 验证 RoomDurableObject 使用房间配置的 procedural + mapSeed 创建权威对局
    const kv = new Map<string, unknown>();
    const doState = {
      storage: {
        get: async <T>(k: string) => kv.get(k) as T | undefined,
        put: async (k: string, v: unknown) => {
          kv.set(k, v);
        },
        delete: async (k: string) => kv.delete(k),
        setAlarm: async () => {},
        deleteAlarm: async () => {},
      },
      acceptWebSocket: () => {},
      getWebSockets: () => [],
    };
    const room = new RoomDurableObject(doState as never, {
      generateSeed: () => 'do-seed-1',
    });
    const createRes = await room.fetch(
      new Request('https://room.internal/internal/init', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          roomCode: 'MAP63A',
          displayName: '房主',
          config: custom,
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      snapshot: { config: { mapId: string; mapSeed: string } };
      sessionToken: string;
    };
    expect(created.snapshot.config.mapId).toBe('procedural');
    expect(created.snapshot.config.mapSeed).toBe('room-coop-2026');

    const expectedMap = resolveMapDefinition('procedural', 'room-coop-2026');
    expect(expectedMap.id).toBe('procedural:room-coop-2026');
    expect(expectedMap.nodes.length).toBeGreaterThanOrEqual(64);
  });

  it(
    '无头平衡模拟器在双环星轨、新月裂谷与过程化地图上零死循环、零 NaN、零异常',
    () => {
      for (const cfg of [
        { mapId: 'twin_rings_v1' as const, seedPrefix: 'sim-twin' },
        { mapId: 'crescent_rift_v1' as const, seedPrefix: 'sim-crescent' },
        { mapId: 'procedural' as const, mapSeed: 'sim-proc-63', seedPrefix: 'sim-proc' },
      ]) {
        const report = runHeadlessSimulation({
          games: 3,
          aiCount: 3,
          seedPrefix: cfg.seedPrefix,
          mapId: cfg.mapId,
          mapSeed: cfg.mapSeed,
          maxTurns: 100,
        });
        expect(report.stability.completedGames, cfg.mapId).toBe(3);
        expect(report.stability.timedOutGames, cfg.mapId).toBe(0);
        expect(report.stability.nanViolations, cfg.mapId).toBe(0);
        expect(report.stability.uncaughtExceptions, cfg.mapId).toBe(0);
      }
    },
    20000,
  );
});
