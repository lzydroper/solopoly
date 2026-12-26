import type { BridgeDefinition, MapDefinition, MapEdge, MapNode } from './mapArchipelagoV2.ts';

/**
 * 扩展主题地图 1：《双环星轨群岛》（twin_rings_v1）
 * - 空间几何：东西双星轨交错对峙，中央偏北险峰与西南港湾构成南北双枢，
 *   外环 6 桥 + 内环 2 弦桥共 8 座动态浮桥，强化外环偷渡与跨环断桥博弈。
 * - 节点统计：66 格（可购 42 格 / 63.6%，零初始沼泽，10 处未勘探秘境，10 处咽喉，1 对跨环星门）。
 */
const NODES: readonly MapNode[] = [
  // ── 1. 破碎港湾 harbor（西南内湾，9 格，可购 5 格，廊道 02-03-04-05-06） ──
  { id: 'harbor_01', name: '起锚港', islandId: 'harbor', terrain: 'start', x: -165, y: 465, isChokepoint: false, isSecret: false },
  { id: 'harbor_02', name: '西轨金坞', islandId: 'harbor', terrain: 'gold', x: -305, y: 425, isChokepoint: true, isSecret: false },
  { id: 'harbor_03', name: '云桅林坡', islandId: 'harbor', terrain: 'timber', x: -275, y: 315, isChokepoint: false, isSecret: false },
  { id: 'harbor_04', name: '弦桥金坪', islandId: 'harbor', terrain: 'gold', x: -160, y: 295, isChokepoint: true, isSecret: false },
  { id: 'harbor_05', name: '晴帆林湾', islandId: 'harbor', terrain: 'timber', x: -55, y: 335, isChokepoint: false, isSecret: false },
  { id: 'harbor_06', name: '东轨金岬', islandId: 'harbor', terrain: 'gold', x: -20, y: 440, isChokepoint: true, isSecret: false },
  { id: 'harbor_07', name: '星锚补给', islandId: 'harbor', terrain: 'supply', x: -165, y: 570, isChokepoint: false, isSecret: false },
  { id: 'harbor_08', name: '奎桑提的神秘商店', islandId: 'harbor', terrain: 'market', x: -285, y: 550, isChokepoint: false, isSecret: false },
  { id: 'harbor_09', name: '潮星裂隙', islandId: 'harbor', terrain: 'mystery', x: -50, y: 560, isChokepoint: false, isSecret: false },

  // ── 2. 西域沉船暗礁 reef（正西外翼，11 格，可购 7 格，廊道 02-03-04-05 & 07-08-09） ──
  { id: 'reef_01', name: '西轨检查点', islandId: 'reef', terrain: 'checkpoint', x: -580, y: 80, isChokepoint: false, isSecret: false },
  { id: 'reef_02', name: '南礁林崖', islandId: 'reef', terrain: 'timber', x: -490, y: 225, isChokepoint: true, isSecret: false },
  { id: 'reef_03', name: '沉桅金矿', islandId: 'reef', terrain: 'gold', x: -600, y: 265, isChokepoint: false, isSecret: false },
  { id: 'reef_04', name: '雾松林台', islandId: 'reef', terrain: 'timber', x: -705, y: 205, isChokepoint: false, isSecret: false },
  { id: 'reef_05', name: '潮晶礁脊', islandId: 'reef', terrain: 'crystal', x: -715, y: 95, isChokepoint: false, isSecret: false },
  { id: 'reef_06', name: '沉渊裂隙', islandId: 'reef', terrain: 'mystery', x: -820, y: 150, isChokepoint: false, isSecret: true },
  { id: 'reef_07', name: '北湾金礁', islandId: 'reef', terrain: 'gold', x: -690, y: -35, isChokepoint: false, isSecret: false },
  { id: 'reef_08', name: '珊瑚翠林', islandId: 'reef', terrain: 'timber', x: -585, y: -95, isChokepoint: false, isSecret: false },
  { id: 'reef_09', name: '风礁金口', islandId: 'reef', terrain: 'gold', x: -475, y: -125, isChokepoint: true, isSecret: false },
  { id: 'reef_10', name: '潮汐圣坛', islandId: 'reef', terrain: 'relic', x: -795, y: -85, isChokepoint: false, isSecret: true },
  { id: 'reef_11', name: '西环传送门', islandId: 'reef', terrain: 'portal', x: -465, y: 55, isChokepoint: false, isSecret: false, portalPairId: 'pair_sky' },

  // ── 3. 北境冰渊峡谷 glacier（西北上弧，11 格，可购 7 格，廊道 02-03-04-05 & 07-08-09） ──
  { id: 'glacier_01', name: '霜环检查点', islandId: 'glacier', terrain: 'checkpoint', x: -240, y: -425, isChokepoint: false, isSecret: false },
  { id: 'glacier_02', name: '西冰晶阶', islandId: 'glacier', terrain: 'crystal', x: -380, y: -325, isChokepoint: false, isSecret: false },
  { id: 'glacier_03', name: '雪杉林谷', islandId: 'glacier', terrain: 'timber', x: -455, y: -420, isChokepoint: false, isSecret: false },
  { id: 'glacier_04', name: '寒穹秘晶', islandId: 'glacier', terrain: 'crystal', x: -385, y: -520, isChokepoint: false, isSecret: false },
  { id: 'glacier_05', name: '北渊金脉', islandId: 'glacier', terrain: 'gold', x: -265, y: -555, isChokepoint: false, isSecret: false },
  { id: 'glacier_06', name: '冰原补给', islandId: 'glacier', terrain: 'supply', x: -545, y: -505, isChokepoint: false, isSecret: true },
  { id: 'glacier_07', name: '霜风林坪', islandId: 'glacier', terrain: 'timber', x: -135, y: -335, isChokepoint: true, isSecret: false },
  { id: 'glacier_08', name: '极光晶岭', islandId: 'glacier', terrain: 'crystal', x: -85, y: -445, isChokepoint: false, isSecret: false },
  { id: 'glacier_09', name: '北弦复合矿', islandId: 'glacier', terrain: 'compound', x: 25, y: -480, isChokepoint: true, isSecret: false },
  { id: 'glacier_10', name: '永冻圣坛', islandId: 'glacier', terrain: 'relic', x: -155, y: -570, isChokepoint: false, isSecret: true },
  { id: 'glacier_11', name: '冰裂险渊', islandId: 'glacier', terrain: 'hazard', x: -35, y: -585, isChokepoint: false, isSecret: false },

  // ── 4. 中央浮空险峰 peak（双环中枢，11 格，可购 7 格，廊道 02-03-04 & 06-07-08-09） ──
  { id: 'peak_01', name: '双环检查点', islandId: 'peak', terrain: 'checkpoint', x: 40, y: -35, isChokepoint: false, isSecret: false },
  { id: 'peak_02', name: '南弦秘晶', islandId: 'peak', terrain: 'crystal', x: -45, y: 110, isChokepoint: true, isSecret: false },
  { id: 'peak_03', name: '云腰金脉', islandId: 'peak', terrain: 'gold', x: -155, y: 75, isChokepoint: false, isSecret: false },
  { id: 'peak_04', name: '星脊复合矿', islandId: 'peak', terrain: 'compound', x: -175, y: -35, isChokepoint: false, isSecret: false },
  { id: 'peak_05', name: '罡风深渊', islandId: 'peak', terrain: 'hazard', x: -265, y: -95, isChokepoint: false, isSecret: true },
  { id: 'peak_06', name: '北枢林海', islandId: 'peak', terrain: 'timber', x: 5, y: -160, isChokepoint: false, isSecret: false },
  { id: 'peak_07', name: '天冠金矿', islandId: 'peak', terrain: 'gold', x: 115, y: -150, isChokepoint: false, isSecret: false },
  { id: 'peak_08', name: '星轨秘晶', islandId: 'peak', terrain: 'crystal', x: 175, y: -55, isChokepoint: true, isSecret: false },
  { id: 'peak_09', name: '东崖金台', islandId: 'peak', terrain: 'gold', x: 150, y: 55, isChokepoint: false, isSecret: false },
  { id: 'peak_10', name: '苍穹圣坛', islandId: 'peak', terrain: 'relic', x: 105, y: -260, isChokepoint: false, isSecret: true },
  { id: 'peak_11', name: '奎桑提的神秘商店', islandId: 'peak', terrain: 'market', x: 45, y: 125, isChokepoint: false, isSecret: false },

  // ── 5. 东海黄金半岛 peninsula（正东大弧，13 格，可购 9 格，廊道 02-03-04-05-06 & 08-09-10-11） ──
  { id: 'peninsula_01', name: '东环检查点', islandId: 'peninsula', terrain: 'checkpoint', x: 575, y: -95, isChokepoint: false, isSecret: false },
  { id: 'peninsula_02', name: '西弦金口', islandId: 'peninsula', terrain: 'gold', x: 415, y: -90, isChokepoint: false, isSecret: false },
  { id: 'peninsula_03', name: '日耀复合矿', islandId: 'peninsula', terrain: 'compound', x: 465, y: 15, isChokepoint: false, isSecret: false },
  { id: 'peninsula_04', name: '赤金长坡', islandId: 'peninsula', terrain: 'gold', x: 580, y: 40, isChokepoint: false, isSecret: false },
  { id: 'peninsula_05', name: '海辉秘晶', islandId: 'peninsula', terrain: 'crystal', x: 690, y: 0, isChokepoint: false, isSecret: false },
  { id: 'peninsula_06', name: '金汐双产矿', islandId: 'peninsula', terrain: 'compound', x: 745, y: -100, isChokepoint: false, isSecret: false },
  { id: 'peninsula_07', name: '耀金圣坛', islandId: 'peninsula', terrain: 'relic', x: 830, y: -20, isChokepoint: false, isSecret: true },
  { id: 'peninsula_08', name: '北岬林坪', islandId: 'peninsula', terrain: 'timber', x: 430, y: -255, isChokepoint: false, isSecret: false },
  { id: 'peninsula_09', name: '朝晖金脉', islandId: 'peninsula', terrain: 'gold', x: 545, y: -275, isChokepoint: false, isSecret: false },
  { id: 'peninsula_10', name: '星海复合矿', islandId: 'peninsula', terrain: 'compound', x: 660, y: -245, isChokepoint: false, isSecret: false },
  { id: 'peninsula_11', name: '南礁金矿', islandId: 'peninsula', terrain: 'gold', x: 765, y: -205, isChokepoint: false, isSecret: false },
  { id: 'peninsula_12', name: '奎桑提的神秘商店', islandId: 'peninsula', terrain: 'market', x: 685, y: -350, isChokepoint: false, isSecret: true },
  { id: 'peninsula_13', name: '东环传送门', islandId: 'peninsula', terrain: 'portal', x: 555, y: 145, isChokepoint: false, isSecret: false, portalPairId: 'pair_sky' },

  // ── 6. 南疆熔岩迷宫 lava（东南下弧，11 格，可购 7 格，廊道 02-03-04-05 & 07-08-09） ──
  { id: 'lava_01', name: '熔环检查点', islandId: 'lava', terrain: 'checkpoint', x: 355, y: 455, isChokepoint: false, isSecret: false },
  { id: 'lava_02', name: '西熔金口', islandId: 'lava', terrain: 'gold', x: 205, y: 440, isChokepoint: true, isSecret: false },
  { id: 'lava_03', name: '火脉秘晶', islandId: 'lava', terrain: 'crystal', x: 270, y: 335, isChokepoint: false, isSecret: false },
  { id: 'lava_04', name: '炎心复合矿', islandId: 'lava', terrain: 'compound', x: 390, y: 315, isChokepoint: false, isSecret: false },
  { id: 'lava_05', name: '东熔金坡', islandId: 'lava', terrain: 'gold', x: 500, y: 355, isChokepoint: false, isSecret: false },
  { id: 'lava_06', name: '赤焰深渊', islandId: 'lava', terrain: 'hazard', x: 555, y: 465, isChokepoint: false, isSecret: true },
  { id: 'lava_07', name: '灰烬林海', islandId: 'lava', terrain: 'timber', x: 245, y: 555, isChokepoint: false, isSecret: false },
  { id: 'lava_08', name: '熔晶金矿', islandId: 'lava', terrain: 'gold', x: 355, y: 585, isChokepoint: false, isSecret: false },
  { id: 'lava_09', name: '南火林坪', islandId: 'lava', terrain: 'timber', x: 465, y: 565, isChokepoint: false, isSecret: false },
  { id: 'lava_10', name: '炎缝裂隙', islandId: 'lava', terrain: 'mystery', x: 145, y: 560, isChokepoint: false, isSecret: true },
  { id: 'lava_11', name: '焦土补给', islandId: 'lava', terrain: 'supply', x: 615, y: 370, isChokepoint: false, isSecret: false },
] as const;

const EDGES: readonly MapEdge[] = [
  // harbor（02-03-04-05-06 五格连续廊道）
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

  // reef（廊道 A: 02-03-04-05；廊道 B: 07-08-09）
  { from: 'reef_01', to: 'reef_02' },
  { from: 'reef_01', to: 'reef_05' },
  { from: 'reef_01', to: 'reef_08' },
  { from: 'reef_01', to: 'reef_11' },
  { from: 'reef_02', to: 'reef_03' },
  { from: 'reef_03', to: 'reef_04' },
  { from: 'reef_04', to: 'reef_05' },
  { from: 'reef_05', to: 'reef_06' },
  { from: 'reef_07', to: 'reef_08' },
  { from: 'reef_08', to: 'reef_09' },
  { from: 'reef_07', to: 'reef_10' },
  { from: 'reef_11', to: 'reef_09' },

  // glacier（廊道 A: 02-03-04-05；廊道 B: 07-08-09）
  { from: 'glacier_01', to: 'glacier_02' },
  { from: 'glacier_01', to: 'glacier_05' },
  { from: 'glacier_01', to: 'glacier_07' },
  { from: 'glacier_01', to: 'glacier_10' },
  { from: 'glacier_02', to: 'glacier_03' },
  { from: 'glacier_03', to: 'glacier_04' },
  { from: 'glacier_04', to: 'glacier_05' },
  { from: 'glacier_03', to: 'glacier_06' },
  { from: 'glacier_07', to: 'glacier_08' },
  { from: 'glacier_08', to: 'glacier_09' },
  { from: 'glacier_09', to: 'glacier_11' },
  { from: 'glacier_10', to: 'glacier_11' },

  // peak（廊道 A: 02-03-04；廊道 B: 06-07-08-09）
  { from: 'peak_01', to: 'peak_02' },
  { from: 'peak_01', to: 'peak_06' },
  { from: 'peak_01', to: 'peak_09' },
  { from: 'peak_02', to: 'peak_03' },
  { from: 'peak_03', to: 'peak_04' },
  { from: 'peak_04', to: 'peak_05' },
  { from: 'peak_06', to: 'peak_07' },
  { from: 'peak_07', to: 'peak_08' },
  { from: 'peak_08', to: 'peak_09' },
  { from: 'peak_07', to: 'peak_10' },
  { from: 'peak_09', to: 'peak_11' },
  { from: 'peak_02', to: 'peak_11' },

  // peninsula（廊道 A: 02-03-04-05-06；廊道 B: 08-09-10-11）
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
  { from: 'peninsula_04', to: 'peninsula_13' },

  // lava（廊道 A: 02-03-04-05；廊道 B: 07-08-09）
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
] as const;

const BRIDGES: readonly BridgeDefinition[] = [
  { id: 'bridge_01', name: '西轨连桥', from: 'harbor_02', to: 'reef_02', defaultOpen: true },
  { id: 'bridge_02', name: '礁冰北桥', from: 'reef_09', to: 'glacier_02', defaultOpen: true },
  { id: 'bridge_03', name: '霜峰中桥', from: 'glacier_07', to: 'peak_06', defaultOpen: true },
  { id: 'bridge_04', name: '峰金东桥', from: 'peak_08', to: 'peninsula_02', defaultOpen: true },
  { id: 'bridge_05', name: '金熔南桥', from: 'peninsula_05', to: 'lava_05', defaultOpen: true },
  { id: 'bridge_06', name: '熔港底桥', from: 'lava_02', to: 'harbor_06', defaultOpen: true },
  { id: 'bridge_07', name: '港峰弦桥', from: 'harbor_04', to: 'peak_02', defaultOpen: true },
  { id: 'bridge_08', name: '北弦飞桥', from: 'glacier_09', to: 'peninsula_08', defaultOpen: true },
] as const;

export const TWIN_RINGS_MAP: MapDefinition = {
  id: 'twin_rings_v1',
  name: '双环星轨群岛',
  version: '1.0.0',
  nodes: NODES,
  edges: EDGES,
  bridges: BRIDGES,
};
