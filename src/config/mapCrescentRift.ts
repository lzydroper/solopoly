import type { BridgeDefinition, MapDefinition, MapEdge, MapNode } from './mapArchipelagoV2.ts';

/**
 * 扩展主题地图 2：《新月裂谷星链》（crescent_rift_v1）
 * - 空间几何：狭长新月弧形裂谷带（西南港湾 → 西北暗礁 → 正北冰渊 → 东北半岛 → 东南熔岩），
 *   搭配内湾中央险峰孤悬跳板，共 8 座动态浮桥（5 座外弧桥 + 3 座内湾跳板桥），强化咽喉卡点与跨湾突袭。
 * - 节点统计：70 格（可购 43 格 / 61.4%，零初始沼泽，10 处未勘探秘境，11 处咽喉，1 对跨月尖星门）。
 */
const NODES: readonly MapNode[] = [
  // ── 1. 破碎港湾 harbor（西南月尖，9 格，可购 5 格，廊道 02-03-04-05-06） ──
  { id: 'harbor_01', name: '起锚港', islandId: 'harbor', terrain: 'start', x: -455, y: 465, isChokepoint: false, isSecret: false },
  { id: 'harbor_02', name: '月尖金坞', islandId: 'harbor', terrain: 'gold', x: -575, y: 405, isChokepoint: true, isSecret: false },
  { id: 'harbor_03', name: '西弧林坡', islandId: 'harbor', terrain: 'timber', x: -525, y: 300, isChokepoint: false, isSecret: false },
  { id: 'harbor_04', name: '内湾金岬', islandId: 'harbor', terrain: 'gold', x: -410, y: 295, isChokepoint: true, isSecret: false },
  { id: 'harbor_05', name: '浅湾翠林', islandId: 'harbor', terrain: 'timber', x: -325, y: 365, isChokepoint: false, isSecret: false },
  { id: 'harbor_06', name: '跨湾金口', islandId: 'harbor', terrain: 'gold', x: -315, y: 475, isChokepoint: true, isSecret: false },
  { id: 'harbor_07', name: '月港补给', islandId: 'harbor', terrain: 'supply', x: -455, y: 575, isChokepoint: false, isSecret: false },
  { id: 'harbor_08', name: '奎桑提的神秘商店', islandId: 'harbor', terrain: 'market', x: -575, y: 550, isChokepoint: false, isSecret: false },
  { id: 'harbor_09', name: '月影裂隙', islandId: 'harbor', terrain: 'mystery', x: -340, y: 585, isChokepoint: false, isSecret: false },

  // ── 2. 西域沉船暗礁 reef（西北弧段，12 格，可购 7 格，廊道 02-03-04-05 & 07-08-09） ──
  { id: 'reef_01', name: '裂礁检查点', islandId: 'reef', terrain: 'checkpoint', x: -675, y: -30, isChokepoint: false, isSecret: false },
  { id: 'reef_02', name: '南礁林口', islandId: 'reef', terrain: 'timber', x: -635, y: 135, isChokepoint: true, isSecret: false },
  { id: 'reef_03', name: '沉舱金矿', islandId: 'reef', terrain: 'gold', x: -755, y: 155, isChokepoint: false, isSecret: false },
  { id: 'reef_04', name: '雾礁林海', islandId: 'reef', terrain: 'timber', x: -835, y: 65, isChokepoint: false, isSecret: false },
  { id: 'reef_05', name: '潮晶断崖', islandId: 'reef', terrain: 'crystal', x: -810, y: -50, isChokepoint: false, isSecret: false },
  { id: 'reef_06', name: '暗流裂隙', islandId: 'reef', terrain: 'mystery', x: -915, y: 5, isChokepoint: false, isSecret: true },
  { id: 'reef_07', name: '北湾金礁', islandId: 'reef', terrain: 'gold', x: -765, y: -165, isChokepoint: false, isSecret: false },
  { id: 'reef_08', name: '珊瑚林坪', islandId: 'reef', terrain: 'timber', x: -660, y: -225, isChokepoint: false, isSecret: false },
  { id: 'reef_09', name: '北弧金口', islandId: 'reef', terrain: 'gold', x: -550, y: -255, isChokepoint: true, isSecret: false },
  { id: 'reef_10', name: '海神圣坛', islandId: 'reef', terrain: 'relic', x: -875, y: -195, isChokepoint: false, isSecret: true },
  { id: 'reef_11', name: '奎桑提的神秘商店', islandId: 'reef', terrain: 'market', x: -545, y: -55, isChokepoint: false, isSecret: false },
  { id: 'reef_12', name: '西月传送门', islandId: 'reef', terrain: 'portal', x: -535, y: 60, isChokepoint: false, isSecret: false, portalPairId: 'pair_sky' },

  // ── 3. 北境冰渊峡谷 glacier（正北月顶，12 格，可购 7 格，廊道 02-03-04-05 & 07-08-09） ──
  { id: 'glacier_01', name: '寒弧检查点', islandId: 'glacier', terrain: 'checkpoint', x: -35, y: -495, isChokepoint: false, isSecret: false },
  { id: 'glacier_02', name: '西冰晶口', islandId: 'glacier', terrain: 'crystal', x: -245, y: -415, isChokepoint: false, isSecret: false },
  { id: 'glacier_03', name: '霜松林谷', islandId: 'glacier', terrain: 'timber', x: -315, y: -515, isChokepoint: false, isSecret: false },
  { id: 'glacier_04', name: '寒星晶脉', islandId: 'glacier', terrain: 'crystal', x: -225, y: -610, isChokepoint: false, isSecret: false },
  { id: 'glacier_05', name: '雪冠金矿', islandId: 'glacier', terrain: 'gold', x: -105, y: -620, isChokepoint: false, isSecret: false },
  { id: 'glacier_06', name: '冻原补给', islandId: 'glacier', terrain: 'supply', x: -415, y: -595, isChokepoint: false, isSecret: true },
  { id: 'glacier_07', name: '南坡林海', islandId: 'glacier', terrain: 'timber', x: -15, y: -375, isChokepoint: true, isSecret: false },
  { id: 'glacier_08', name: '极光晶峰', islandId: 'glacier', terrain: 'crystal', x: 95, y: -415, isChokepoint: false, isSecret: false },
  { id: 'glacier_09', name: '东弧复合矿', islandId: 'glacier', terrain: 'compound', x: 185, y: -485, isChokepoint: true, isSecret: false },
  { id: 'glacier_10', name: '冰封圣坛', islandId: 'glacier', terrain: 'relic', x: 85, y: -600, isChokepoint: false, isSecret: true },
  { id: 'glacier_11', name: '玄冰险渊', islandId: 'glacier', terrain: 'hazard', x: -15, y: -650, isChokepoint: false, isSecret: false },
  { id: 'glacier_12', name: '雪境裂隙', islandId: 'glacier', terrain: 'mystery', x: 195, y: -605, isChokepoint: false, isSecret: false },

  // ── 4. 东海黄金半岛 peninsula（东北弧段，14 格，可购 9 格，廊道 02-03-04-05-06 & 08-09-10-11） ──
  { id: 'peninsula_01', name: '东弧检查点', islandId: 'peninsula', terrain: 'checkpoint', x: 645, y: -155, isChokepoint: false, isSecret: false },
  { id: 'peninsula_02', name: '北岬金口', islandId: 'peninsula', terrain: 'gold', x: 465, y: -270, isChokepoint: true, isSecret: false },
  { id: 'peninsula_03', name: '日轮复合矿', islandId: 'peninsula', terrain: 'compound', x: 575, y: -305, isChokepoint: false, isSecret: false },
  { id: 'peninsula_04', name: '赤金长坡', islandId: 'peninsula', terrain: 'gold', x: 690, y: -280, isChokepoint: false, isSecret: false },
  { id: 'peninsula_05', name: '海辉秘晶', islandId: 'peninsula', terrain: 'crystal', x: 785, y: -210, isChokepoint: false, isSecret: false },
  { id: 'peninsula_06', name: '东海双产矿', islandId: 'peninsula', terrain: 'compound', x: 805, y: -95, isChokepoint: false, isSecret: false },
  { id: 'peninsula_07', name: '黄金圣坛', islandId: 'peninsula', terrain: 'relic', x: 910, y: -155, isChokepoint: false, isSecret: true },
  { id: 'peninsula_08', name: '内岬林坪', islandId: 'peninsula', terrain: 'timber', x: 495, y: -115, isChokepoint: false, isSecret: false },
  { id: 'peninsula_09', name: '朝晖金脉', islandId: 'peninsula', terrain: 'gold', x: 565, y: -25, isChokepoint: false, isSecret: false },
  { id: 'peninsula_10', name: '金汐复合矿', islandId: 'peninsula', terrain: 'compound', x: 685, y: -15, isChokepoint: false, isSecret: false },
  { id: 'peninsula_11', name: '南礁金矿', islandId: 'peninsula', terrain: 'gold', x: 765, y: 75, isChokepoint: true, isSecret: false },
  { id: 'peninsula_12', name: '奎桑提的神秘商店', islandId: 'peninsula', terrain: 'market', x: 880, y: 20, isChokepoint: false, isSecret: true },
  { id: 'peninsula_13', name: '辉金补给', islandId: 'peninsula', terrain: 'supply', x: 455, y: -10, isChokepoint: false, isSecret: false },
  { id: 'peninsula_14', name: '弧风裂隙', islandId: 'peninsula', terrain: 'mystery', x: 625, y: 95, isChokepoint: false, isSecret: false },

  // ── 5. 南疆熔岩迷宫 lava（东南月尖，12 格，可购 8 格，廊道 02-03-04-05 & 07-08-09-10） ──
  { id: 'lava_01', name: '炎尖检查点', islandId: 'lava', terrain: 'checkpoint', x: 455, y: 455, isChokepoint: false, isSecret: false },
  { id: 'lava_02', name: '西熔金口', islandId: 'lava', terrain: 'gold', x: 255, y: 455, isChokepoint: true, isSecret: false },
  { id: 'lava_03', name: '火脉秘晶', islandId: 'lava', terrain: 'crystal', x: 330, y: 345, isChokepoint: false, isSecret: false },
  { id: 'lava_04', name: '炎心复合矿', islandId: 'lava', terrain: 'compound', x: 445, y: 325, isChokepoint: false, isSecret: false },
  { id: 'lava_05', name: '北熔金坡', islandId: 'lava', terrain: 'gold', x: 565, y: 350, isChokepoint: false, isSecret: false },
  { id: 'lava_06', name: '赤焰深渊', islandId: 'lava', terrain: 'hazard', x: 625, y: 455, isChokepoint: false, isSecret: true },
  { id: 'lava_07', name: '灰烬林海', islandId: 'lava', terrain: 'timber', x: 300, y: 565, isChokepoint: false, isSecret: false },
  { id: 'lava_08', name: '熔晶金矿', islandId: 'lava', terrain: 'gold', x: 410, y: 585, isChokepoint: false, isSecret: false },
  { id: 'lava_09', name: '南火林坪', islandId: 'lava', terrain: 'timber', x: 525, y: 575, isChokepoint: false, isSecret: false },
  { id: 'lava_10', name: '焦岩金矿', islandId: 'lava', terrain: 'gold', x: 640, y: 560, isChokepoint: false, isSecret: false },
  { id: 'lava_11', name: '炎缝裂隙', islandId: 'lava', terrain: 'mystery', x: 185, y: 575, isChokepoint: false, isSecret: true },
  { id: 'lava_12', name: '东月传送门', islandId: 'lava', terrain: 'portal', x: 675, y: 345, isChokepoint: false, isSecret: false, portalPairId: 'pair_sky' },

  // ── 6. 中央浮空险峰 peak（内湾孤悬跳板，11 格，可购 7 格，廊道 02-03-04 & 06-07-08-09） ──
  { id: 'peak_01', name: '内湾检查点', islandId: 'peak', terrain: 'checkpoint', x: 10, y: 35, isChokepoint: false, isSecret: false },
  { id: 'peak_02', name: '西南晶口', islandId: 'peak', terrain: 'crystal', x: -115, y: 125, isChokepoint: true, isSecret: false },
  { id: 'peak_03', name: '云阶金脉', islandId: 'peak', terrain: 'gold', x: -175, y: 20, isChokepoint: false, isSecret: false },
  { id: 'peak_04', name: '星脊复合矿', islandId: 'peak', terrain: 'compound', x: -125, y: -90, isChokepoint: false, isSecret: false },
  { id: 'peak_05', name: '裂风深渊', islandId: 'peak', terrain: 'hazard', x: -240, y: -110, isChokepoint: false, isSecret: true },
  { id: 'peak_06', name: '北枢林海', islandId: 'peak', terrain: 'timber', x: 5, y: -115, isChokepoint: false, isSecret: false },
  { id: 'peak_07', name: '天柱金矿', islandId: 'peak', terrain: 'gold', x: 120, y: -85, isChokepoint: false, isSecret: false },
  { id: 'peak_08', name: '苍穹秘晶', islandId: 'peak', terrain: 'crystal', x: 165, y: 25, isChokepoint: false, isSecret: false },
  { id: 'peak_09', name: '东南金台', islandId: 'peak', terrain: 'gold', x: 115, y: 135, isChokepoint: false, isSecret: false },
  { id: 'peak_10', name: '云巅圣坛', islandId: 'peak', terrain: 'relic', x: 115, y: -195, isChokepoint: false, isSecret: true },
  { id: 'peak_11', name: '奎桑提的神秘商店', islandId: 'peak', terrain: 'market', x: 0, y: 170, isChokepoint: false, isSecret: false },
] as const;

const EDGES: readonly MapEdge[] = [
  // harbor（02-03-04-05-06）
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

  // reef（02-03-04-05 & 07-08-09）
  { from: 'reef_01', to: 'reef_05' },
  { from: 'reef_01', to: 'reef_07' },
  { from: 'reef_01', to: 'reef_11' },
  { from: 'reef_01', to: 'reef_12' },
  { from: 'reef_02', to: 'reef_03' },
  { from: 'reef_03', to: 'reef_04' },
  { from: 'reef_04', to: 'reef_05' },
  { from: 'reef_05', to: 'reef_06' },
  { from: 'reef_07', to: 'reef_08' },
  { from: 'reef_08', to: 'reef_09' },
  { from: 'reef_07', to: 'reef_10' },
  { from: 'reef_11', to: 'reef_09' },
  { from: 'reef_12', to: 'reef_02' },

  // glacier（02-03-04-05 & 07-08-09）
  { from: 'glacier_01', to: 'glacier_02' },
  { from: 'glacier_01', to: 'glacier_05' },
  { from: 'glacier_01', to: 'glacier_07' },
  { from: 'glacier_01', to: 'glacier_10' },
  { from: 'glacier_01', to: 'glacier_11' },
  { from: 'glacier_02', to: 'glacier_03' },
  { from: 'glacier_03', to: 'glacier_04' },
  { from: 'glacier_04', to: 'glacier_05' },
  { from: 'glacier_03', to: 'glacier_06' },
  { from: 'glacier_07', to: 'glacier_08' },
  { from: 'glacier_08', to: 'glacier_09' },
  { from: 'glacier_09', to: 'glacier_12' },
  { from: 'glacier_10', to: 'glacier_12' },

  // peninsula（02-03-04-05-06 & 08-09-10-11）
  { from: 'peninsula_01', to: 'peninsula_02' },
  { from: 'peninsula_01', to: 'peninsula_06' },
  { from: 'peninsula_01', to: 'peninsula_08' },
  { from: 'peninsula_01', to: 'peninsula_10' },
  { from: 'peninsula_02', to: 'peninsula_03' },
  { from: 'peninsula_03', to: 'peninsula_04' },
  { from: 'peninsula_04', to: 'peninsula_05' },
  { from: 'peninsula_05', to: 'peninsula_06' },
  { from: 'peninsula_06', to: 'peninsula_07' },
  { from: 'peninsula_08', to: 'peninsula_09' },
  { from: 'peninsula_09', to: 'peninsula_10' },
  { from: 'peninsula_10', to: 'peninsula_11' },
  { from: 'peninsula_11', to: 'peninsula_12' },
  { from: 'peninsula_08', to: 'peninsula_13' },
  { from: 'peninsula_09', to: 'peninsula_14' },

  // lava（02-03-04-05 & 07-08-09-10）
  { from: 'lava_01', to: 'lava_02' },
  { from: 'lava_01', to: 'lava_06' },
  { from: 'lava_01', to: 'lava_08' },
  { from: 'lava_02', to: 'lava_03' },
  { from: 'lava_03', to: 'lava_04' },
  { from: 'lava_04', to: 'lava_05' },
  { from: 'lava_05', to: 'lava_06' },
  { from: 'lava_05', to: 'lava_12' },
  { from: 'lava_07', to: 'lava_08' },
  { from: 'lava_08', to: 'lava_09' },
  { from: 'lava_09', to: 'lava_10' },
  { from: 'lava_07', to: 'lava_11' },
  { from: 'lava_02', to: 'lava_11' },

  // peak（02-03-04 & 06-07-08-09）
  { from: 'peak_01', to: 'peak_02' },
  { from: 'peak_01', to: 'peak_06' },
  { from: 'peak_01', to: 'peak_09' },
  { from: 'peak_02', to: 'peak_03' },
  { from: 'peak_03', to: 'peak_04' },
  { from: 'peak_04', to: 'peak_05' },
  { from: 'peak_06', to: 'peak_07' },
  { from: 'peak_07', to: 'peak_08' },
  { from: 'peak_08', to: 'peak_09' },
  { from: 'peak_06', to: 'peak_10' },
  { from: 'peak_02', to: 'peak_11' },
  { from: 'peak_09', to: 'peak_11' },
] as const;

const BRIDGES: readonly BridgeDefinition[] = [
  { id: 'bridge_01', name: '月尖西桥', from: 'harbor_02', to: 'reef_02', defaultOpen: true },
  { id: 'bridge_02', name: '礁冰弧桥', from: 'reef_09', to: 'glacier_02', defaultOpen: true },
  { id: 'bridge_03', name: '冰金弧桥', from: 'glacier_09', to: 'peninsula_02', defaultOpen: true },
  { id: 'bridge_04', name: '金熔弧桥', from: 'peninsula_11', to: 'lava_05', defaultOpen: true },
  { id: 'bridge_05', name: '跨湾长桥', from: 'harbor_06', to: 'lava_02', defaultOpen: true },
  { id: 'bridge_06', name: '港峰跳板桥', from: 'harbor_04', to: 'peak_02', defaultOpen: true },
  { id: 'bridge_07', name: '冰峰悬桥', from: 'glacier_07', to: 'peak_06', defaultOpen: true },
  { id: 'bridge_08', name: '峰熔跳板桥', from: 'peak_09', to: 'lava_03', defaultOpen: true },
] as const;

export const CRESCENT_RIFT_MAP: MapDefinition = {
  id: 'crescent_rift_v1',
  name: '新月裂谷星链',
  version: '1.0.0',
  nodes: NODES,
  edges: EDGES,
  bridges: BRIDGES,
};
