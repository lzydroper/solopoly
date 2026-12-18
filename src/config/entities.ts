import type { BridgeId, IslandId, TerrainId } from '../types/ids.ts';

export interface IslandDefinition {
  readonly id: IslandId;
  readonly name: string;
  readonly colorToken: string;
  readonly roleSummary: string;
  readonly isOuterIsland: boolean;
}

export interface TerrainDefinition {
  readonly id: TerrainId;
  readonly name: string;
  readonly buyable: boolean;
  readonly basePrice: number;
  readonly baseToll: number;
  readonly baseGoldYield: number;
  readonly baseTimberYield: number;
  readonly baseCrystalYield: number;
  readonly cooldownTurns: number;
}

export const ISLAND_DEFINITIONS: Readonly<Record<IslandId, IslandDefinition>> = {
  harbor: {
    id: 'harbor',
    name: '破碎港湾',
    colorToken: 'island-harbor',
    roleSummary: '起锚清算中枢与稳健起步廊道',
    isOuterIsland: false,
  },
  glacier: {
    id: 'glacier',
    name: '北境冰渊峡谷',
    colorToken: 'island-glacier',
    roleSummary: '秘晶与补给富集的高寒北境',
    isOuterIsland: true,
  },
  peninsula: {
    id: 'peninsula',
    name: '东海黄金半岛',
    colorToken: 'island-peninsula',
    roleSummary: '复合双产矿脉与高回报远征半岛',
    isOuterIsland: true,
  },
  lava: {
    id: 'lava',
    name: '南疆熔岩迷宫',
    colorToken: 'island-lava',
    roleSummary: '高危险地与咽喉伏击走廊',
    isOuterIsland: true,
  },
  reef: {
    id: 'reef',
    name: '西域沉船暗礁',
    colorToken: 'island-reef',
    roleSummary: '林海建材产区与黑市走私支线',
    isOuterIsland: true,
  },
  peak: {
    id: 'peak',
    name: '中央浮空险峰',
    colorToken: 'island-peak',
    roleSummary: '群岛交通枢纽与星界跃迁高地',
    isOuterIsland: true,
  },
} as const;

/**
 * GDD《12 类地形节点与高价值复合矿脉基准表》SSOT（共 13 个 TerrainId，其中初始地图 12 类）。
 * 注意：swamp 仅由「地貌重塑卷」腐蚀产生，不出现在初始地图节点中。
 */
export const TERRAIN_DEFINITIONS: Readonly<Record<TerrainId, TerrainDefinition>> = {
  start: {
    id: 'start',
    name: '起锚港湾',
    buyable: false,
    basePrice: 0,
    baseToll: 0,
    baseGoldYield: 0,
    baseTimberYield: 0,
    baseCrystalYield: 0,
    cooldownTurns: 0,
  },
  checkpoint: {
    id: 'checkpoint',
    name: '区域检查点',
    buyable: false,
    basePrice: 0,
    baseToll: 0,
    baseGoldYield: 0,
    baseTimberYield: 0,
    baseCrystalYield: 0,
    cooldownTurns: 0,
  },
  gold: {
    id: 'gold',
    name: '黄金矿脉',
    buyable: true,
    basePrice: 280,
    baseToll: 200,
    baseGoldYield: 55,
    baseTimberYield: 0,
    baseCrystalYield: 0,
    cooldownTurns: 0,
  },
  timber: {
    id: 'timber',
    name: '翡翠林海',
    buyable: true,
    basePrice: 240,
    baseToll: 165,
    baseGoldYield: 25,
    baseTimberYield: 1,
    baseCrystalYield: 0,
    cooldownTurns: 0,
  },
  crystal: {
    id: 'crystal',
    name: '秘晶高地',
    buyable: true,
    basePrice: 360,
    baseToll: 245,
    baseGoldYield: 30,
    baseTimberYield: 0,
    baseCrystalYield: 1,
    cooldownTurns: 0,
  },
  swamp: {
    id: 'swamp',
    name: '沼泽泥潭',
    buyable: true,
    basePrice: 180,
    baseToll: 55,
    baseGoldYield: 25,
    baseTimberYield: 1,
    baseCrystalYield: 0,
    cooldownTurns: 0,
  },
  compound: {
    id: 'compound',
    name: '复合矿脉',
    buyable: true,
    basePrice: 420,
    baseToll: 260,
    baseGoldYield: 45,
    baseTimberYield: 0,
    baseCrystalYield: 1,
    cooldownTurns: 0,
  },
  supply: {
    id: 'supply',
    name: '遗迹补给',
    buyable: false,
    basePrice: 0,
    baseToll: 0,
    baseGoldYield: 0,
    baseTimberYield: 0,
    baseCrystalYield: 0,
    cooldownTurns: 4,
  },
  relic: {
    id: 'relic',
    name: '秘宝圣坛',
    buyable: false,
    basePrice: 0,
    baseToll: 0,
    baseGoldYield: 0,
    baseTimberYield: 0,
    baseCrystalYield: 0,
    cooldownTurns: 5,
  },
  market: {
    id: 'market',
    name: '浮空黑市',
    buyable: false,
    basePrice: 0,
    baseToll: 0,
    baseGoldYield: 0,
    baseTimberYield: 0,
    baseCrystalYield: 0,
    cooldownTurns: 3,
  },
  mystery: {
    id: 'mystery',
    name: '奇遇裂隙',
    buyable: false,
    basePrice: 0,
    baseToll: 0,
    baseGoldYield: 0,
    baseTimberYield: 0,
    baseCrystalYield: 0,
    cooldownTurns: 3,
  },
  portal: {
    id: 'portal',
    name: '星界传送门',
    buyable: false,
    basePrice: 0,
    baseToll: 0,
    baseGoldYield: 0,
    baseTimberYield: 0,
    baseCrystalYield: 0,
    cooldownTurns: 0,
  },
  hazard: {
    id: 'hazard',
    name: '深渊险地',
    buyable: false,
    basePrice: 0,
    baseToll: 0,
    baseGoldYield: 0,
    baseTimberYield: 0,
    baseCrystalYield: 0,
    cooldownTurns: 0,
  },
} as const;

export const OUTER_ISLAND_IDS: readonly IslandId[] = [
  'glacier',
  'peninsula',
  'lava',
  'reef',
  'peak',
] as const;

export const PUBLIC_FACILITY_TERRAINS: readonly TerrainId[] = [
  'supply',
  'relic',
  'market',
  'mystery',
  'portal',
  'hazard',
] as const;

export function isBuyableTerrain(terrain: TerrainId): boolean {
  return TERRAIN_DEFINITIONS[terrain].buyable;
}

export function isPublicFacilityTerrain(terrain: TerrainId): boolean {
  return PUBLIC_FACILITY_TERRAINS.includes(terrain);
}

export function createInitialBridgeStateMap(
  bridges: readonly { readonly id: BridgeId; readonly defaultOpen: boolean }[],
): Readonly<Record<BridgeId, boolean>> {
  const state: Record<BridgeId, boolean> = {};
  for (const bridge of bridges) {
    state[bridge.id] = bridge.defaultOpen;
  }
  return Object.freeze(state);
}

/**
 * 别名函数（对齐 Task 1.3 约定）：根据地图定义生成默认浮桥开合表。
 */
export function createDefaultBridgeStates(map: {
  readonly bridges: readonly { readonly id: BridgeId; readonly defaultOpen: boolean }[];
}): Readonly<Record<BridgeId, boolean>> {
  return createInitialBridgeStateMap(map.bridges);
}
