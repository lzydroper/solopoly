import type {
  BountyId,
  BridgeId,
  EventId,
  IslandId,
  ItemId,
  MysteryOptionChoice,
  RelicId,
  TalentId,
  TerrainId,
} from '../types/ids.ts';

export interface IslandDefinition {
  readonly id: IslandId;
  readonly name: string;
  readonly shortName: string;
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
    shortName: '起锚港',
    colorToken: 'island-harbor',
    roleSummary: '起锚清算中枢与稳健起步廊道',
    isOuterIsland: false,
  },
  glacier: {
    id: 'glacier',
    name: '北境冰渊峡谷',
    shortName: '冰渊',
    colorToken: 'island-glacier',
    roleSummary: '秘晶与补给富集的高寒北境',
    isOuterIsland: true,
  },
  peninsula: {
    id: 'peninsula',
    name: '东海黄金半岛',
    shortName: '半岛',
    colorToken: 'island-peninsula',
    roleSummary: '复合双产矿脉与高回报远征半岛',
    isOuterIsland: true,
  },
  lava: {
    id: 'lava',
    name: '南疆熔岩迷宫',
    shortName: '熔岩',
    colorToken: 'island-lava',
    roleSummary: '高危险地与咽喉伏击走廊',
    isOuterIsland: true,
  },
  reef: {
    id: 'reef',
    name: '西域沉船暗礁',
    shortName: '暗礁',
    colorToken: 'island-reef',
    roleSummary: '林海建材产区与神秘商店支线',
    isOuterIsland: true,
  },
  peak: {
    id: 'peak',
    name: '中央浮空险峰',
    shortName: '险峰',
    colorToken: 'island-peak',
    roleSummary: '群岛交通枢纽与传送高地',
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
    name: '起锚港',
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
    name: '检查点',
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
    name: '奎桑提的神秘商店',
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
    name: '传送门',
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

export const OUTER_ISLAND_IDS: readonly Exclude<IslandId, 'harbor'>[] = [
  'glacier',
  'peninsula',
  'lava',
  'reef',
  'peak',
] as const;

export interface ItemDefinition {
  readonly id: ItemId;
  readonly name: string;
  readonly marketPrice: number;
  readonly description: string;
}

export const ITEM_DEFINITIONS: Readonly<Record<ItemId, ItemDefinition>> = {
  remote_dice: {
    id: 'remote_dice',
    name: '遥控骰子',
    marketPrice: 280,
    description: '指定 1–6 步（不含随机掷骰）。',
  },
  double_dice: {
    id: 'double_dice',
    name: '双倍充能骰',
    marketPrice: 240,
    description: '投 2 颗骰子，每经过 1 格获得 35 金币。',
  },
  quantum_teleport: {
    id: 'quantum_teleport',
    name: '量子传送石',
    marketPrice: 320,
    description:
      '选己方领地、设施或起锚港；遵循设施冷却；回港获得 240 金币与 1 建材，且不触发印章清算。',
  },
  absolute_barricade: {
    id: 'absolute_barricade',
    name: '绝对路障',
    marketPrice: 220,
    description: '仅可放置于当前脚下；截停其他经过者，不拦放置者本人。',
  },
  bridge_decree: {
    id: 'bridge_decree',
    name: '建桥/断桥令',
    marketPrice: 360,
    description: '仅可在当前脚下所衔接的浮桥桥头开关该浮桥。',
  },
  terraform_scroll: {
    id: 'terraform_scroll',
    name: '地貌重塑卷',
    marketPrice: 340,
    description:
      '仅可对当前脚下施放；可改为金矿、林海、秘晶或沼泽，不可改起锚港、传送门或检查点。',
  },
  plunder_drone: {
    id: 'plunder_drone',
    name: '黑市掠夺蜂',
    marketPrice: 300,
    description: '锁定金币最高对手，夺取其 18% 金币、2 建材与 1 秘晶；护盾可挡。',
  },
  damage_shield: {
    id: 'damage_shield',
    name: '减伤护盾',
    marketPrice: 310,
    description:
      '叠加上限 3 层；高额过路费可消耗 1 层减免 50%（上限 600 金币）或保留；险地/掠夺蜂全免。',
  },
  market_manipulator: {
    id: 'market_manipulator',
    name: '市场操盘书',
    marketPrice: 260,
    description: '全图建材与秘晶市价 +70%，持续 3 回合。',
  },
  harvest_surge: {
    id: 'harvest_surge',
    name: '丰收大爆发',
    marketPrice: 380,
    description: '立结己方全领地 2 倍基准产出；无有效领地保底 320 金币、2 建材、1 秘晶。',
  },
  buyout_coupon: {
    id: 'buyout_coupon',
    name: '强买折价券',
    marketPrice: 350,
    description: '下次强买金币 65 折且秘晶 -2。',
  },
  rps_robot: {
    id: 'rps_robot',
    name: '自动猜拳机器人',
    marketPrice: 440,
    description:
      '仅可部署于当前脚下；任何路过或停留者比骰，平局机器人赢；输者反向缴 42 金币入奖池，赢者摧毁并独吞。',
  },
  evolution_blueprint: {
    id: 'evolution_blueprint',
    name: '远程敕建卷',
    marketPrice: 380,
    description:
      '消耗 1 张，选定名下任意未抵押的 Lv.1–Lv.3 领地远程升 1 级或开启 Lv.4 进化（仍需支付升级费用；Lv.4 取消时原样退还）。',
  },
};

export type MysteryEffect =
  | { readonly kind: 'grantGold'; readonly amount: number }
  | { readonly kind: 'grantTimber'; readonly amount: number }
  | { readonly kind: 'grantCrystal'; readonly amount: number }
  | { readonly kind: 'grantFixedItem'; readonly itemId: ItemId }
  | { readonly kind: 'grantRandomItem'; readonly count: number }
  | { readonly kind: 'grantRandomRelic'; readonly count: number }
  | { readonly kind: 'loseGoldUpTo'; readonly amount: number }
  | {
      readonly kind: 'gamble';
      readonly chance: number;
      readonly success: readonly MysteryEffect[];
      readonly failure: readonly MysteryEffect[];
    }
  | {
      readonly kind: 'ifAffordable';
      readonly goldCost: number;
      readonly then: readonly MysteryEffect[];
      readonly otherwise: readonly MysteryEffect[];
    };

export interface MysteryChoiceDefinition {
  readonly label: string;
  readonly effects: readonly MysteryEffect[];
}

export interface MysteryEventDefinition {
  readonly id: EventId;
  readonly title: string;
  readonly description: string;
  readonly choices: Readonly<Record<MysteryOptionChoice, MysteryChoiceDefinition>>;
}

const grantGold = (amount: number): MysteryEffect => ({ kind: 'grantGold', amount });
const grantTimber = (amount: number): MysteryEffect => ({ kind: 'grantTimber', amount });
const grantCrystal = (amount: number): MysteryEffect => ({ kind: 'grantCrystal', amount });
const grantFixedItem = (itemId: ItemId): MysteryEffect => ({ kind: 'grantFixedItem', itemId });
const grantRandomItem = (count = 1): MysteryEffect => ({ kind: 'grantRandomItem', count });
const grantRandomRelic = (count = 1): MysteryEffect => ({ kind: 'grantRandomRelic', count });
const loseGoldUpTo = (amount: number): MysteryEffect => ({ kind: 'loseGoldUpTo', amount });
const gamble = (
  chance: number,
  success: readonly MysteryEffect[],
  failure: readonly MysteryEffect[],
): MysteryEffect => ({ kind: 'gamble', chance, success, failure });
const ifAffordable = (
  goldCost: number,
  then: readonly MysteryEffect[],
  otherwise: readonly MysteryEffect[],
): MysteryEffect => ({ kind: 'ifAffordable', goldCost, then, otherwise });

export const MYSTERY_EVENTS: Readonly<Record<EventId, MysteryEventDefinition>> = {
  starlight_coffer: {
    id: 'starlight_coffer',
    title: '远古星界秘匣',
    description: '裂隙深处悬着一只高能宝匣，撬开它或许能改写航程，也可能惊动沉睡的星界回响。',
    choices: {
      SAFE: {
        label: '稳妥搜刮',
        effects: [grantGold(200), grantRandomItem()],
      },
      RISKY: {
        label: '深挖核心',
        effects: [gamble(0.55, [grantRandomRelic(), grantCrystal(2)], [loseGoldUpTo(240)])],
      },
    },
  },
  geomancer_scroll: {
    id: 'geomancer_scroll',
    title: '浮空地貌师的密卷',
    description: '云游地貌师递来两卷手札：一卷关乎浮桥与路网，一卷关乎脚下地貌。',
    choices: {
      SAFE: {
        label: '领取建桥/断桥令',
        effects: [grantFixedItem('bridge_decree'), grantTimber(1)],
      },
      RISKY: {
        label: '领取地貌重塑卷',
        effects: [grantFixedItem('terraform_scroll'), grantCrystal(1)],
      },
    },
  },
  relic_auction: {
    id: 'relic_auction',
    title: '浮空秘宝暗拍会',
    description: '蒙面掮客在裂隙里办起暗拍会，台上摆着秘宝与道具，也有人只想拿点便宜离场。',
    choices: {
      SAFE: {
        label: '出价 480 拍下',
        effects: [
          ifAffordable(
            480,
            [grantCrystal(2), grantRandomRelic(), grantRandomItem()],
            [grantGold(180)],
          ),
        ],
      },
      RISKY: {
        label: '放弃竞拍',
        effects: [grantFixedItem('buyout_coupon'), grantTimber(2)],
      },
    },
  },
  skywhale_stranding: {
    id: 'skywhale_stranding',
    title: '云鲸搁浅的馈赠',
    description: '一头云鲸搁浅在雾退后的浅滩上，背脊间还卡着旧时代的货舱残骸。',
    choices: {
      SAFE: {
        label: '收集浮晶碎屑',
        effects: [grantCrystal(2)],
      },
      RISKY: {
        label: '钻进旧货舱寻宝',
        effects: [gamble(0.5, [grantRandomRelic(), grantCrystal(2)], [loseGoldUpTo(300)])],
      },
    },
  },
  thunder_forge: {
    id: 'thunder_forge',
    title: '雷匠的熔炉',
    description: '废弃雷炉仍有余火。铁匠说，只要肯出力就能赚点工钱，若敢赌炉，回报更丰厚。',
    choices: {
      SAFE: {
        label: '帮忙鼓风',
        effects: [grantGold(220)],
      },
      RISKY: {
        label: '以余火淬炉',
        effects: [gamble(0.5, [grantRandomItem()], [loseGoldUpTo(260)])],
      },
    },
  },
  lost_cartographer: {
    id: 'lost_cartographer',
    title: '迷航制图师',
    description: '迷路的制图师愿用备份海图换些盘缠，也想拉你押注他记忆里若隐若现的藏宝点。',
    choices: {
      SAFE: {
        label: '收下备份航图',
        effects: [grantRandomItem()],
      },
      RISKY: {
        label: '押注藏宝点',
        effects: [gamble(0.45, [grantGold(280)], [loseGoldUpTo(220)])],
      },
    },
  },
  smuggler_ledger: {
    id: 'smuggler_ledger',
    title: '走私账本',
    description: '你在裂隙里捡到一本黑市暗账——交给商会能换封口费，照着追债却可能惹上麻烦。',
    choices: {
      SAFE: {
        label: '把账本交给商会',
        effects: [grantGold(230)],
      },
      RISKY: {
        label: '照账本追债',
        effects: [gamble(0.55, [grantCrystal(2)], [loseGoldUpTo(200)])],
      },
    },
  },
  fog_market: {
    id: 'fog_market',
    title: '雾中鬼市',
    description: '雾里亮起几盏青灯，摊主不招呼，只把货摆在湿漉漉的旧木台上。',
    choices: {
      SAFE: {
        label: '取走摊上的秘晶',
        effects: [grantCrystal(2)],
      },
      RISKY: {
        label: '替摊主守夜试胆',
        effects: [gamble(0.5, [grantRandomItem()], [loseGoldUpTo(180)])],
      },
    },
  },
  echoing_well: {
    id: 'echoing_well',
    title: '枯井下的回声',
    description: '枯井早已干涸，井壁却不断传来金属碰撞的回声，像是还有东西沉在底下。',
    choices: {
      SAFE: {
        label: '打捞井口木料',
        effects: [grantTimber(3)],
      },
      RISKY: {
        label: '顺绳下井',
        effects: [gamble(0.45, [grantRandomItem()], [loseGoldUpTo(160)])],
      },
    },
  },
  astral_tidepool: {
    id: 'astral_tidepool',
    title: '星潮浅滩',
    description: '退潮后的浅滩凝着星砂，深处涌动着更大的光，也藏着能把人卷走的暗流。',
    choices: {
      SAFE: {
        label: '采集星砂',
        effects: [grantCrystal(2)],
      },
      RISKY: {
        label: '踏潮捞宝',
        effects: [gamble(0.45, [grantRandomRelic(), grantCrystal(1)], [loseGoldUpTo(300)])],
      },
    },
  },
  bone_dice_gambit: {
    id: 'bone_dice_gambit',
    title: '骨骰赌局',
    description: '守隙人摇着一只骨制骰盅，邀请你小押一手，或直接拿走桌上的彩头。',
    choices: {
      SAFE: {
        label: '见好就收',
        effects: [grantGold(180)],
      },
      RISKY: {
        label: '与守隙人对赌',
        effects: [gamble(0.5, [grantGold(280)], [loseGoldUpTo(300)])],
      },
    },
  },
  sunken_bell_altar: {
    id: 'sunken_bell_altar',
    title: '沉钟下的供台',
    description: '半埋在裂隙里的古钟仍有回响，钟下供台摆着蒙尘的遗物，也缠绕着不祥的低鸣。',
    choices: {
      SAFE: {
        label: '敲钟祈福',
        effects: [grantRandomItem()],
      },
      RISKY: {
        label: '取走供台遗物',
        effects: [gamble(0.4, [grantRandomRelic(), grantCrystal(2)], [loseGoldUpTo(280)])],
      },
    },
  },
};

export interface RelicDefinition {
  readonly id: RelicId;
  readonly name: string;
  readonly description: string;
}

export const RELIC_DEFINITIONS: Readonly<Record<RelicId, RelicDefinition>> = {
  golden_abacus: {
    id: 'golden_abacus',
    name: '黄金算盘',
    description: '回港印章清算收益额外 +25%。',
  },
  astral_prism: {
    id: 'astral_prism',
    name: '星穹棱镜',
    description: '回港清算（印章 ≥ 1）时，每持有 4 块未抵押领地额外获得 +1 秘晶。',
  },
  junction_compass: {
    id: 'junction_compass',
    name: '岔路罗盘',
    description: '踏入拥有 ≥ 3 条连接路的岔路节点时，立得 +80 金币与 +1 建材。',
  },
  titan_wrench: {
    id: 'titan_wrench',
    name: '泰坦扳手',
    description: '领地升级与 Lv.4 双分支进化成本整体 8 折。',
  },
  hoard_magnet: {
    id: 'hoard_magnet',
    name: '囤积磁石',
    description: '相邻同属领地连携产出倍率额外 +20%。',
  },
  emerald_seed: {
    id: 'emerald_seed',
    name: '翡翠圣种',
    description: '回港清算额外 +印章数建材；购买翡翠林海/黄金矿脉享 85 折。',
  },
  lord_tax_seal: {
    id: 'lord_tax_seal',
    name: '领主征税印',
    description: '所有领地过路费额外 +20%。',
  },
  dimension_satchel: {
    id: 'dimension_satchel',
    name: '次元百宝袋',
    description: '每第 5 回合开始时自动获赠 1 件随机探索道具。',
  },
  leyline_core: {
    id: 'leyline_core',
    name: '地脉核心',
    description: '使用地貌重塑卷或建桥/断桥令时，立得 +260 金币与 +1 秘晶。',
  },
  fate_twin_dice: {
    id: 'fate_twin_dice',
    name: '命运双骰',
    description: '常规掷骰有 15% 概率触发 2 颗骰子且本次移动每踏入 1 格 +35 金币。',
  },
} as const;

export type TalentBranchId = 'tycoon' | 'geomancer' | 'strategist';

export const TALENT_BRANCH_NAMES: Readonly<Record<TalentBranchId, string>> = {
  tycoon: '囤积大亨',
  geomancer: '地貌主宰',
  strategist: '博弈大师',
} as const;

export const TALENT_BRANCH_ORDER: readonly TalentBranchId[] = [
  'tycoon',
  'geomancer',
  'strategist',
] as const;

export interface TalentDefinition {
  readonly id: TalentId;
  readonly name: string;
  readonly branch: TalentBranchId;
  readonly tier: 1 | 2 | 3;
  readonly crystalCost: number;
  readonly requiredRelics: number;
  readonly prerequisite: TalentId | null;
  readonly description: string;
}

export const TALENT_DEFINITIONS: Readonly<Record<TalentId, TalentDefinition>> = {
  expedition_dividend: {
    id: 'expedition_dividend',
    name: '远征分红',
    branch: 'tycoon',
    tier: 1,
    crystalCost: 3,
    requiredRelics: 0,
    prerequisite: null,
    description: '领地基准产出 +20%，野外远征税 -35%。',
  },
  synergy_network: {
    id: 'synergy_network',
    name: '连携网络',
    branch: 'tycoon',
    tier: 2,
    crystalCost: 5,
    requiredRelics: 1,
    prerequisite: 'expedition_dividend',
    description: '相邻同属领地连携产出倍率额外 +25%。',
  },
  endless_granary: {
    id: 'endless_granary',
    name: '无尽仓廪',
    branch: 'tycoon',
    tier: 3,
    crystalCost: 8,
    requiredRelics: 2,
    prerequisite: 'synergy_network',
    description: '回港清算收益稳定 +25%，且额外获得 +1 秘晶。',
  },
  wild_exploration: {
    id: 'wild_exploration',
    name: '荒野勘探',
    branch: 'geomancer',
    tier: 1,
    crystalCost: 3,
    requiredRelics: 0,
    prerequisite: null,
    description: '经过或停留无主可购地获得 +35 金币，并有 25% 概率额外得 1 建材。',
  },
  black_market_vip: {
    id: 'black_market_vip',
    name: '商店贵宾',
    branch: 'geomancer',
    tier: 2,
    crystalCost: 5,
    requiredRelics: 1,
    prerequisite: 'wild_exploration',
    description: '奎桑提的神秘商店购道具享 7 折，解锁瞬间立赠 1 张建桥/断桥令。',
  },
  island_sovereignty: {
    id: 'island_sovereignty',
    name: '岛屿主权',
    branch: 'geomancer',
    tier: 3,
    crystalCost: 8,
    requiredRelics: 2,
    prerequisite: 'black_market_vip',
    description: 'Lv.4 进化免除秘晶消耗；踩中深渊险地反转为 +160 金币与 +1 秘晶。',
  },
  opportunist_hand: {
    id: 'opportunist_hand',
    name: '顺手牵羊',
    branch: 'strategist',
    tier: 1,
    crystalCost: 3,
    requiredRelics: 0,
    prerequisite: null,
    description: '经过或停留在他方存活玩家同格时，偷取对方最多 120 金币。',
  },
  iron_defense: {
    id: 'iron_defense',
    name: '钢铁防线',
    branch: 'strategist',
    tier: 2,
    crystalCost: 5,
    requiredRelics: 1,
    prerequisite: 'opportunist_hand',
    description: '承受敌方过路费 -20%；己方绝对路障截停敌人时额外罚敌 220 金币。',
  },
  master_of_fate: {
    id: 'master_of_fate',
    name: '命运执掌',
    branch: 'strategist',
    tier: 3,
    crystalCost: 8,
    requiredRelics: 2,
    prerequisite: 'iron_defense',
    description: '每第 5 回合开始时自动获赠 1 个遥控骰子。',
  },
} as const;

export interface BountyDefinition {
  readonly id: BountyId;
  readonly order: number;
  readonly name: string;
  readonly requirementText: string;
  readonly rewardText: string;
  readonly rewardGold: number;
  readonly rewardCrystal: number;
  readonly rewardRandomItems: number;
  readonly rewardRandomRelics: number;
}

export const BOUNTY_ORDER: readonly BountyId[] = [
  'bounty_synergy_start',
  'bounty_hostile_buyout',
  'bounty_terraform_or_bridge',
  'bounty_lv4_evolution',
  'bounty_eliminate_ai',
] as const;

export const BOUNTY_DEFINITIONS: Readonly<Record<BountyId, BountyDefinition>> = {
  bounty_synergy_start: {
    id: 'bounty_synergy_start',
    order: 1,
    name: '连携起步',
    requirementText: '拥有至少 2 块相邻的未抵押己方领地',
    rewardText: '+350 金币 + 1 件随机道具',
    rewardGold: 350,
    rewardCrystal: 0,
    rewardRandomItems: 1,
    rewardRandomRelics: 0,
  },
  bounty_hostile_buyout: {
    id: 'bounty_hostile_buyout',
    order: 2,
    name: '资本并购',
    requirementText: '完成 1 次亲身强买敌方领地',
    rewardText: '+450 金币 + 1 件随机道具',
    rewardGold: 450,
    rewardCrystal: 0,
    rewardRandomItems: 1,
    rewardRandomRelics: 0,
  },
  bounty_terraform_or_bridge: {
    id: 'bounty_terraform_or_bridge',
    order: 3,
    name: '封锁地貌',
    requirementText: '施放 1 次地貌重塑卷或建桥/断桥令',
    rewardText: '+400 金币 + 2 秘晶',
    rewardGold: 400,
    rewardCrystal: 2,
    rewardRandomItems: 0,
    rewardRandomRelics: 0,
  },
  bounty_lv4_evolution: {
    id: 'bounty_lv4_evolution',
    order: 4,
    name: '终极进化',
    requirementText: '将任意 1 块己方领地进化至 Lv.4（要塞或奇观）',
    rewardText: '+1 件永久遗物',
    rewardGold: 0,
    rewardCrystal: 0,
    rewardRandomItems: 0,
    rewardRandomRelics: 1,
  },
  bounty_eliminate_ai: {
    id: 'bounty_eliminate_ai',
    order: 5,
    name: '破产收割',
    requirementText: '令任意 1 位对手破产淘汰',
    rewardText: '+1,200 金币 + 3 秘晶',
    rewardGold: 1200,
    rewardCrystal: 3,
    rewardRandomItems: 0,
    rewardRandomRelics: 0,
  },
} as const;

export const VAULT_LEVEL_NAMES: Readonly<Record<number, string>> = {
  1: '行囊',
  2: '商栈',
  3: '黄金金库',
  4: '浮空秘藏',
  5: '永恒神库',
} as const;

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
