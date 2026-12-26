import type { BridgeId, IslandId, NodeId, TerrainId } from '../types/ids.ts';

export interface MapNode {
  readonly id: NodeId;
  readonly name: string;
  readonly islandId: IslandId;
  readonly terrain: TerrainId;
  readonly x: number;
  readonly y: number;
  readonly isChokepoint: boolean;
  readonly isSecret: boolean;
  readonly portalPairId?: string;
}

export interface MapEdge {
  readonly from: NodeId;
  readonly to: NodeId;
}

export interface BridgeDefinition {
  readonly id: BridgeId;
  readonly name: string;
  readonly from: NodeId;
  readonly to: NodeId;
  readonly defaultOpen: boolean;
}

export interface MapDefinition {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly nodes: readonly MapNode[];
  readonly edges: readonly MapEdge[];
  readonly bridges: readonly BridgeDefinition[];
}

const NODES: readonly MapNode[] = [
  // ── 1. 破碎港湾 harbor（9 格，可购 5 格，连携廊道 02-03-04-05-06） ──
  { id: 'harbor_01', name: '起锚港', islandId: 'harbor', terrain: 'start', x: 0, y: 420, isChokepoint: false, isSecret: false },
  { id: 'harbor_02', name: '西栈金矿', islandId: 'harbor', terrain: 'gold', x: -130, y: 410, isChokepoint: true, isSecret: false },
  { id: 'harbor_03', name: '青帆林坪', islandId: 'harbor', terrain: 'timber', x: -95, y: 315, isChokepoint: false, isSecret: false },
  { id: 'harbor_04', name: '灯塔金岬', islandId: 'harbor', terrain: 'gold', x: 0, y: 290, isChokepoint: false, isSecret: false },
  { id: 'harbor_05', name: '船坞翠林', islandId: 'harbor', terrain: 'timber', x: 95, y: 315, isChokepoint: false, isSecret: false },
  { id: 'harbor_06', name: '东栈金矿', islandId: 'harbor', terrain: 'gold', x: 130, y: 410, isChokepoint: true, isSecret: false },
  { id: 'harbor_07', name: '锚链补给', islandId: 'harbor', terrain: 'supply', x: 0, y: 520, isChokepoint: false, isSecret: false },
  { id: 'harbor_08', name: '奎桑提的神秘商店', islandId: 'harbor', terrain: 'market', x: -115, y: 525, isChokepoint: false, isSecret: false },
  { id: 'harbor_09', name: '潮汐裂隙', islandId: 'harbor', terrain: 'mystery', x: 115, y: 525, isChokepoint: false, isSecret: false },

  // ── 2. 中央浮空险峰 peak（12 格，可购 7 格，廊道 02-03-04 & 06-07-08-09） ──
  { id: 'peak_01', name: '险峰检查点', islandId: 'peak', terrain: 'checkpoint', x: 0, y: 0, isChokepoint: false, isSecret: false },
  { id: 'peak_02', name: '南坡秘晶', islandId: 'peak', terrain: 'crystal', x: 0, y: 120, isChokepoint: true, isSecret: false },
  { id: 'peak_03', name: '云阶金脉', islandId: 'peak', terrain: 'gold', x: -95, y: 80, isChokepoint: false, isSecret: false },
  { id: 'peak_04', name: '星脊复合矿', islandId: 'peak', terrain: 'compound', x: -110, y: -20, isChokepoint: false, isSecret: false },
  { id: 'peak_05', name: '裂风深渊', islandId: 'peak', terrain: 'hazard', x: -195, y: -55, isChokepoint: false, isSecret: true },
  { id: 'peak_06', name: '北脊林海', islandId: 'peak', terrain: 'timber', x: 0, y: -120, isChokepoint: true, isSecret: false },
  { id: 'peak_07', name: '天柱金矿', islandId: 'peak', terrain: 'gold', x: 95, y: -90, isChokepoint: false, isSecret: false },
  { id: 'peak_08', name: '苍穹秘晶', islandId: 'peak', terrain: 'crystal', x: 135, y: -10, isChokepoint: false, isSecret: false },
  { id: 'peak_09', name: '东崖金台', islandId: 'peak', terrain: 'gold', x: 110, y: 85, isChokepoint: false, isSecret: false },
  { id: 'peak_10', name: '云巅圣坛', islandId: 'peak', terrain: 'relic', x: 100, y: -195, isChokepoint: false, isSecret: true },
  { id: 'peak_11', name: '险峰传送门', islandId: 'peak', terrain: 'portal', x: 205, y: -75, isChokepoint: false, isSecret: false, portalPairId: 'pair_sky' },
  { id: 'peak_12', name: '风眼裂隙', islandId: 'peak', terrain: 'mystery', x: -95, y: -145, isChokepoint: false, isSecret: false },

  // ── 3. 北境冰渊峡谷 glacier（12 格，可购 7 格，廊道 02-03-04-05 & 07-08-09） ──
  { id: 'glacier_01', name: '冰渊检查点', islandId: 'glacier', terrain: 'checkpoint', x: 0, y: -440, isChokepoint: false, isSecret: false },
  { id: 'glacier_02', name: '南冰晶崖', islandId: 'glacier', terrain: 'crystal', x: 0, y: -330, isChokepoint: true, isSecret: false },
  { id: 'glacier_03', name: '霜松林谷', islandId: 'glacier', terrain: 'timber', x: -105, y: -355, isChokepoint: false, isSecret: false },
  { id: 'glacier_04', name: '寒星晶脉', islandId: 'glacier', terrain: 'crystal', x: -195, y: -415, isChokepoint: false, isSecret: false },
  { id: 'glacier_05', name: '西冰金矿', islandId: 'glacier', terrain: 'gold', x: -245, y: -325, isChokepoint: false, isSecret: false },
  { id: 'glacier_06', name: '冻原补给', islandId: 'glacier', terrain: 'supply', x: -130, y: -515, isChokepoint: false, isSecret: true },
  { id: 'glacier_07', name: '凛风林海', islandId: 'glacier', terrain: 'timber', x: 110, y: -365, isChokepoint: false, isSecret: false },
  { id: 'glacier_08', name: '极光晶峰', islandId: 'glacier', terrain: 'crystal', x: 205, y: -410, isChokepoint: false, isSecret: false },
  { id: 'glacier_09', name: '冰东复合矿', islandId: 'glacier', terrain: 'compound', x: 280, y: -335, isChokepoint: true, isSecret: false },
  { id: 'glacier_10', name: '冰封圣坛', islandId: 'glacier', terrain: 'relic', x: 145, y: -520, isChokepoint: false, isSecret: true },
  { id: 'glacier_11', name: '玄冰险渊', islandId: 'glacier', terrain: 'hazard', x: 0, y: -555, isChokepoint: false, isSecret: false },
  { id: 'glacier_12', name: '雪境裂隙', islandId: 'glacier', terrain: 'mystery', x: -285, y: -465, isChokepoint: false, isSecret: false },

  // ── 4. 东海黄金半岛 peninsula（13 格，可购 9 格，廊道 02-03-04-05-06 & 08-09-10-11） ──
  { id: 'peninsula_01', name: '半岛检查点', islandId: 'peninsula', terrain: 'checkpoint', x: 560, y: -15, isChokepoint: false, isSecret: false },
  { id: 'peninsula_02', name: '西岬金矿', islandId: 'peninsula', terrain: 'gold', x: 410, y: 15, isChokepoint: true, isSecret: false },
  { id: 'peninsula_03', name: '日轮复合矿', islandId: 'peninsula', terrain: 'compound', x: 465, y: 105, isChokepoint: false, isSecret: false },
  { id: 'peninsula_04', name: '赤金长坡', islandId: 'peninsula', terrain: 'gold', x: 575, y: 120, isChokepoint: false, isSecret: false },
  { id: 'peninsula_05', name: '海辉秘晶', islandId: 'peninsula', terrain: 'crystal', x: 675, y: 80, isChokepoint: false, isSecret: false },
  { id: 'peninsula_06', name: '东海双产矿', islandId: 'peninsula', terrain: 'compound', x: 710, y: -25, isChokepoint: false, isSecret: false },
  { id: 'peninsula_07', name: '黄金圣坛', islandId: 'peninsula', terrain: 'relic', x: 790, y: 40, isChokepoint: false, isSecret: true },
  { id: 'peninsula_08', name: '北湾林坪', islandId: 'peninsula', terrain: 'timber', x: 460, y: -135, isChokepoint: true, isSecret: false },
  { id: 'peninsula_09', name: '朝晖金脉', islandId: 'peninsula', terrain: 'gold', x: 560, y: -165, isChokepoint: false, isSecret: false },
  { id: 'peninsula_10', name: '金汐复合矿', islandId: 'peninsula', terrain: 'compound', x: 660, y: -140, isChokepoint: false, isSecret: false },
  { id: 'peninsula_11', name: '南礁金矿', islandId: 'peninsula', terrain: 'gold', x: 815, y: -60, isChokepoint: false, isSecret: false },
  { id: 'peninsula_12', name: '奎桑提的神秘商店', islandId: 'peninsula', terrain: 'market', x: 745, y: -165, isChokepoint: false, isSecret: true },
  { id: 'peninsula_13', name: '东海传送门', islandId: 'peninsula', terrain: 'portal', x: 365, y: -70, isChokepoint: false, isSecret: false, portalPairId: 'pair_sky' },

  // ── 5. 南疆熔岩迷宫 lava（11 格，可购 7 格，廊道 02-03-04-05 & 07-08-09） ──
  { id: 'lava_01', name: '熔岩检查点', islandId: 'lava', terrain: 'checkpoint', x: 415, y: 445, isChokepoint: false, isSecret: false },
  { id: 'lava_02', name: '西口金矿', islandId: 'lava', terrain: 'gold', x: 295, y: 410, isChokepoint: true, isSecret: false },
  { id: 'lava_03', name: '火脉秘晶', islandId: 'lava', terrain: 'crystal', x: 350, y: 315, isChokepoint: false, isSecret: false },
  { id: 'lava_04', name: '炎心复合矿', islandId: 'lava', terrain: 'compound', x: 455, y: 300, isChokepoint: false, isSecret: false },
  { id: 'lava_05', name: '北熔金坡', islandId: 'lava', terrain: 'gold', x: 525, y: 355, isChokepoint: false, isSecret: false },
  { id: 'lava_06', name: '赤焰深渊', islandId: 'lava', terrain: 'hazard', x: 560, y: 460, isChokepoint: false, isSecret: true },
  { id: 'lava_07', name: '灰烬林海', islandId: 'lava', terrain: 'timber', x: 335, y: 525, isChokepoint: false, isSecret: false },
  { id: 'lava_08', name: '熔晶金矿', islandId: 'lava', terrain: 'gold', x: 430, y: 560, isChokepoint: false, isSecret: false },
  { id: 'lava_09', name: '南火林坪', islandId: 'lava', terrain: 'timber', x: 530, y: 550, isChokepoint: false, isSecret: false },
  { id: 'lava_10', name: '炎缝裂隙', islandId: 'lava', terrain: 'mystery', x: 255, y: 540, isChokepoint: false, isSecret: true },
  { id: 'lava_11', name: '焦土补给', islandId: 'lava', terrain: 'supply', x: 635, y: 395, isChokepoint: false, isSecret: false },

  // ── 6. 西域沉船暗礁 reef（11 格，可购 7 格，廊道 02-03-04-05 & 07-08-09） ──
  { id: 'reef_01', name: '暗礁检查点', islandId: 'reef', terrain: 'checkpoint', x: -495, y: 20, isChokepoint: false, isSecret: false },
  { id: 'reef_02', name: '东滩林海', islandId: 'reef', terrain: 'timber', x: -375, y: 120, isChokepoint: true, isSecret: false },
  { id: 'reef_03', name: '沉船金仓', islandId: 'reef', terrain: 'gold', x: -455, y: 165, isChokepoint: false, isSecret: false },
  { id: 'reef_04', name: '海雾林坪', islandId: 'reef', terrain: 'timber', x: -565, y: 135, isChokepoint: false, isSecret: false },
  { id: 'reef_05', name: '潮晶礁台', islandId: 'reef', terrain: 'crystal', x: -615, y: 40, isChokepoint: false, isSecret: false },
  { id: 'reef_06', name: '礁影裂隙', islandId: 'reef', terrain: 'mystery', x: -690, y: 110, isChokepoint: false, isSecret: true },
  { id: 'reef_07', name: '西湾金矿', islandId: 'reef', terrain: 'gold', x: -560, y: -95, isChokepoint: false, isSecret: false },
  { id: 'reef_08', name: '珊瑚林海', islandId: 'reef', terrain: 'timber', x: -455, y: -145, isChokepoint: false, isSecret: false },
  { id: 'reef_09', name: '北礁金台', islandId: 'reef', terrain: 'gold', x: -365, y: -185, isChokepoint: false, isSecret: false },
  { id: 'reef_10', name: '海神圣坛', islandId: 'reef', terrain: 'relic', x: -670, y: -70, isChokepoint: false, isSecret: true },
  { id: 'reef_11', name: '奎桑提的神秘商店', islandId: 'reef', terrain: 'market', x: -380, y: 10, isChokepoint: false, isSecret: false },
] as const;

const EDGES: readonly MapEdge[] = [
  // harbor 内部路网（02-03-04-05-06 连续可购廊道，公共设施挂接外围）
  { from: 'harbor_01', to: 'harbor_02' },
  { from: 'harbor_01', to: 'harbor_06' },
  { from: 'harbor_01', to: 'harbor_07' },
  { from: 'harbor_02', to: 'harbor_03' },
  { from: 'harbor_03', to: 'harbor_04' },
  { from: 'harbor_04', to: 'harbor_05' },
  { from: 'harbor_05', to: 'harbor_06' },
  { from: 'harbor_07', to: 'harbor_08' },
  { from: 'harbor_07', to: 'harbor_09' },
  { from: 'harbor_08', to: 'harbor_02' },
  { from: 'harbor_09', to: 'harbor_06' },

  // peak 内部路网（廊道 A: 02-03-04；廊道 B: 06-07-08-09）
  { from: 'peak_01', to: 'peak_02' },
  { from: 'peak_01', to: 'peak_06' },
  { from: 'peak_01', to: 'peak_09' },
  { from: 'peak_02', to: 'peak_03' },
  { from: 'peak_03', to: 'peak_04' },
  { from: 'peak_04', to: 'peak_05' },
  { from: 'peak_04', to: 'peak_12' },
  { from: 'peak_06', to: 'peak_07' },
  { from: 'peak_07', to: 'peak_08' },
  { from: 'peak_08', to: 'peak_09' },
  { from: 'peak_06', to: 'peak_10' },
  { from: 'peak_06', to: 'peak_12' },
  { from: 'peak_08', to: 'peak_11' },

  // glacier 内部路网（廊道 A: 02-03-04-05；廊道 B: 07-08-09）
  { from: 'glacier_01', to: 'glacier_02' },
  { from: 'glacier_01', to: 'glacier_06' },
  { from: 'glacier_01', to: 'glacier_10' },
  { from: 'glacier_01', to: 'glacier_11' },
  { from: 'glacier_02', to: 'glacier_03' },
  { from: 'glacier_03', to: 'glacier_04' },
  { from: 'glacier_04', to: 'glacier_05' },
  { from: 'glacier_04', to: 'glacier_12' },
  { from: 'glacier_06', to: 'glacier_04' },
  { from: 'glacier_01', to: 'glacier_07' },
  { from: 'glacier_07', to: 'glacier_08' },
  { from: 'glacier_08', to: 'glacier_09' },
  { from: 'glacier_10', to: 'glacier_08' },

  // peninsula 内部路网（廊道 A: 02-03-04-05-06；廊道 B: 08-09-10-11）
  { from: 'peninsula_01', to: 'peninsula_02' },
  { from: 'peninsula_01', to: 'peninsula_06' },
  { from: 'peninsula_01', to: 'peninsula_09' },
  { from: 'peninsula_02', to: 'peninsula_03' },
  { from: 'peninsula_03', to: 'peninsula_04' },
  { from: 'peninsula_04', to: 'peninsula_05' },
  { from: 'peninsula_05', to: 'peninsula_06' },
  { from: 'peninsula_06', to: 'peninsula_07' },
  { from: 'peninsula_08', to: 'peninsula_09' },
  { from: 'peninsula_09', to: 'peninsula_10' },
  { from: 'peninsula_10', to: 'peninsula_11' },
  { from: 'peninsula_10', to: 'peninsula_12' },
  { from: 'peninsula_02', to: 'peninsula_13' },

  // lava 内部路网（廊道 A: 02-03-04-05；廊道 B: 07-08-09）
  { from: 'lava_01', to: 'lava_02' },
  { from: 'lava_01', to: 'lava_06' },
  { from: 'lava_01', to: 'lava_08' },
  { from: 'lava_02', to: 'lava_03' },
  { from: 'lava_03', to: 'lava_04' },
  { from: 'lava_04', to: 'lava_05' },
  { from: 'lava_05', to: 'lava_06' },
  { from: 'lava_05', to: 'lava_11' },
  { from: 'lava_07', to: 'lava_08' },
  { from: 'lava_08', to: 'lava_09' },
  { from: 'lava_07', to: 'lava_10' },
  { from: 'lava_02', to: 'lava_10' },

  // reef 内部路网（廊道 A: 02-03-04-05；廊道 B: 07-08-09）
  { from: 'reef_01', to: 'reef_05' },
  { from: 'reef_01', to: 'reef_07' },
  { from: 'reef_01', to: 'reef_11' },
  { from: 'reef_02', to: 'reef_03' },
  { from: 'reef_03', to: 'reef_04' },
  { from: 'reef_04', to: 'reef_05' },
  { from: 'reef_05', to: 'reef_06' },
  { from: 'reef_07', to: 'reef_08' },
  { from: 'reef_08', to: 'reef_09' },
  { from: 'reef_07', to: 'reef_10' },
  { from: 'reef_11', to: 'reef_02' },
] as const;

const BRIDGES: readonly BridgeDefinition[] = [
  { id: 'bridge_01', name: '港峰天桥', from: 'harbor_04', to: 'peak_02', defaultOpen: true },
  { id: 'bridge_02', name: '港熔南桥', from: 'harbor_06', to: 'lava_02', defaultOpen: true },
  { id: 'bridge_03', name: '港礁西桥', from: 'harbor_02', to: 'reef_02', defaultOpen: true },
  { id: 'bridge_04', name: '峰冰北桥', from: 'peak_06', to: 'glacier_02', defaultOpen: true },
  { id: 'bridge_05', name: '峰金东桥', from: 'peak_09', to: 'peninsula_02', defaultOpen: true },
  { id: 'bridge_06', name: '冰金外环桥', from: 'glacier_09', to: 'peninsula_08', defaultOpen: true },
  { id: 'bridge_07', name: '金熔外环桥', from: 'peninsula_11', to: 'lava_05', defaultOpen: true },
  { id: 'bridge_08', name: '礁冰外环桥', from: 'reef_09', to: 'glacier_05', defaultOpen: true },
] as const;

export const ARCHIPELAGO_V2_MAP: MapDefinition = {
  id: 'archipelago_v2',
  name: '浮空群岛',
  version: '2.0.0',
  nodes: NODES,
  edges: EDGES,
  bridges: BRIDGES,
};
