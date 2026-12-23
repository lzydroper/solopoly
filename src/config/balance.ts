import type { CashGoalPreset, PressureMode, WeatherId } from '../types/ids.ts';

export interface StampSettlementTier {
  readonly stamps: number;
  readonly multiplier: number;
  readonly bonusGold: number;
  readonly bonusCrystal: number;
  readonly bonusItems: number;
  readonly bonusRelics: number;
}

export interface VaultTier {
  readonly level: number;
  readonly nameKey: string;
  readonly cumulativeCashThreshold: number;
  readonly settlementBonusRatio: number;
  readonly baseYieldMultiplier: number;
}

export interface StartingResources {
  readonly cash: number;
  readonly timber: number;
  readonly crystal: number;
}

export interface PressureBalance {
  readonly crisisStartTurn: number;
  readonly crisisIntervalTurns: number;
  readonly crisisStepBonus: number;
  readonly crisisMultiplierCap: number;
  readonly expeditionTaxMultiplier: number;
  readonly expeditionTaxCap: number;
}

export interface BalanceConfig {
  /** N-6: 初始资源（单机人类 / AI 轻微缓冲区） */
  readonly humanStartingResources: StartingResources;
  readonly aiStartingResources: StartingResources;

  /** N-1: 0–5 枚区域印章回港爆发清算表 */
  readonly stampSettlementTiers: readonly StampSettlementTier[];

  /** N-2: 加法过路费等级系数与修正池 */
  readonly tollLevelMultipliers: readonly [number, number, number, number];
  readonly synergyTollBonusPerAdjacent: number;
  readonly chokepointTollBonus: number;
  readonly adjacentFortressTollBonus: number;
  readonly fortressTollBonus: number;
  readonly wonderTollBonus: number;
  readonly lordTaxSealTollBonus: number;
  readonly dangerTollCashRatio: number;

  /** 护盾与险地 */
  readonly humanShieldPromptMinToll: number;
  readonly aiShieldAutoMinToll: number;
  readonly shieldReductionRatio: number;
  readonly shieldMaxReduction: number;
  readonly hazardBasePenalty: number;
  readonly hazardCrystalChance: number;

  /** 强买与抵押 */
  readonly buyoutGoldBase: number;
  readonly buyoutGoldPerLevel: number;
  readonly buyoutLv4Surcharge: number;
  readonly buyoutCrystalByLevel: readonly [number, number, number, number];
  readonly buyoutCouponGoldFactor: number;
  readonly buyoutCouponCrystalDiscount: number;
  readonly mortgageLevelStep: number;
  readonly mortgageLv4Bonus: number;
  readonly mortgageReturnRatio: number;
  /** 领地永久抛售返现倍率（与抵押共用估值基数；已抵押领地抛售仅补领差额，后期平衡调参直接改此项） */
  readonly propertySellReturnRatio: number;
  readonly redeemMultiplier: number;
  readonly killBountyGold: number;

  /** 巡视补贴与升级费用系数 */
  readonly inspectionSubsidyRatio: number;
  readonly upgradeCost: {
    readonly lv2GoldFactor: number;
    readonly lv2Timber: number;
    readonly lv3GoldFactor: number;
    readonly lv3Timber: number;
    readonly lv3Crystal: number;
    readonly lv4GoldFactor: number;
    readonly lv4Timber: number;
    readonly lv4Crystal: number;
  };

  /** N-3: 自动猜拳机器人（替代原移形换位契）与 12 件探索道具数值 */
  readonly rpsRobotPenaltyGold: number;
  readonly rpsRobotMaxReversalsPerMove: number;
  readonly doubleDiceStepGold: number;
  readonly quantumTeleportHarborGold: number;
  readonly quantumTeleportHarborTimber: number;
  readonly ironDefenseBarricadePenalty: number;
  readonly plunderDroneCashRatio: number;
  readonly plunderDroneTimber: number;
  readonly plunderDroneCrystal: number;
  readonly harvestSurgeMultiplier: number;
  readonly harvestSurgeFallbackGold: number;
  readonly harvestSurgeFallbackTimber: number;
  readonly harvestSurgeFallbackCrystal: number;

  /** Story 2.3: 遗物、天赋、要塞掠夺与周期触发数值 */
  readonly astralPrismLandsPerCrystal: number;
  readonly junctionCompassGold: number;
  readonly junctionCompassTimber: number;
  readonly leylineCoreGold: number;
  readonly leylineCoreCrystal: number;
  readonly fateTwinDiceChance: number;
  readonly endlessGranarySettlementBonus: number;
  readonly endlessGranaryBonusCrystal: number;
  readonly wildExplorationGold: number;
  readonly wildExplorationTimberChance: number;
  readonly blackMarketVipDiscountFactor: number;
  readonly islandSovereigntyHazardGold: number;
  readonly islandSovereigntyHazardCrystal: number;
  readonly opportunistHandStealGold: number;
  readonly fortressSiphonCrystal: number;
  readonly fortressSiphonTimberFallback: number;
  readonly periodicRewardIntervalTurns: number;

  /** 黑市行情基准 */
  readonly market: {
    readonly timberInitial: number;
    readonly timberDrift: number;
    readonly timberMin: number;
    readonly timberMax: number;
    readonly crystalInitial: number;
    readonly crystalDrift: number;
    readonly crystalMin: number;
    readonly crystalMax: number;
    readonly buyMarkupRatio: number;
    readonly humanSellLimitTimber: number;
    readonly humanSellLimitCrystal: number;
    readonly manipulatorSurgeRatio: number;
    readonly manipulatorDurationTurns: number;
    readonly blindBoxPrice: number;
    readonly blindBoxFallbackTimber: number;
    readonly stallOfferCount: number;
    readonly stallPurchaseLimit: number;
  };

  /** N-4: 累计回港清算驱动 5 阶宝库 */
  readonly vaultTiers: readonly VaultTier[];

  /** N-6: 双档经济压力与现金胜利预设 */
  readonly pressureModes: Readonly<Record<PressureMode, PressureBalance>>;
  readonly defaultCashGoal: CashGoalPreset;
  readonly cashGoalPresets: readonly CashGoalPreset[];
  readonly aiWarningGoalRatio: number;
  readonly weatherCycleTurns: number;
  readonly weatherOrder: readonly WeatherId[];
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const result: Partial<T> = {};
  for (const key of Object.keys(obj) as Array<keyof T>) {
    if (obj[key] !== undefined) {
      result[key] = obj[key];
    }
  }
  return result;
}

export type BalanceConfigOverride = Omit<
  Partial<BalanceConfig>,
  'humanStartingResources' | 'aiStartingResources' | 'upgradeCost' | 'market' | 'pressureModes'
> & {
  readonly humanStartingResources?: Partial<StartingResources>;
  readonly aiStartingResources?: Partial<StartingResources>;
  readonly upgradeCost?: Partial<BalanceConfig['upgradeCost']>;
  readonly market?: Partial<BalanceConfig['market']>;
  readonly pressureModes?: Partial<Record<PressureMode, Partial<PressureBalance>>>;
};

export const DEFAULT_BALANCE_CONFIG: BalanceConfig = deepFreeze({
  humanStartingResources: { cash: 1000, timber: 3, crystal: 1 },
  aiStartingResources: { cash: 1150, timber: 4, crystal: 1 },

  stampSettlementTiers: [
    { stamps: 0, multiplier: 0, bonusGold: 60, bonusCrystal: 0, bonusItems: 0, bonusRelics: 0 },
    { stamps: 1, multiplier: 0.45, bonusGold: 40, bonusCrystal: 0, bonusItems: 0, bonusRelics: 0 },
    { stamps: 2, multiplier: 1.05, bonusGold: 180, bonusCrystal: 0, bonusItems: 0, bonusRelics: 0 },
    { stamps: 3, multiplier: 1.9, bonusGold: 420, bonusCrystal: 1, bonusItems: 0, bonusRelics: 0 },
    { stamps: 4, multiplier: 2.8, bonusGold: 750, bonusCrystal: 2, bonusItems: 1, bonusRelics: 0 },
    { stamps: 5, multiplier: 4.0, bonusGold: 1350, bonusCrystal: 3, bonusItems: 1, bonusRelics: 1 },
  ],

  tollLevelMultipliers: [1.0, 1.8, 2.9, 4.2],
  synergyTollBonusPerAdjacent: 0.2,
  chokepointTollBonus: 0.2,
  adjacentFortressTollBonus: 0.2,
  fortressTollBonus: 0.55,
  wonderTollBonus: 0.25,
  lordTaxSealTollBonus: 0.2,
  dangerTollCashRatio: 0.3,

  humanShieldPromptMinToll: 300,
  aiShieldAutoMinToll: 350,
  shieldReductionRatio: 0.5,
  shieldMaxReduction: 600,
  hazardBasePenalty: 280,
  hazardCrystalChance: 0.4,

  buyoutGoldBase: 2.6,
  buyoutGoldPerLevel: 1.45,
  buyoutLv4Surcharge: 1900,
  buyoutCrystalByLevel: [0, 1, 3, 6],
  buyoutCouponGoldFactor: 0.65,
  buyoutCouponCrystalDiscount: 2,
  mortgageLevelStep: 0.65,
  mortgageLv4Bonus: 450,
  mortgageReturnRatio: 0.58,
  propertySellReturnRatio: 0.88,
  redeemMultiplier: 1.12,
  killBountyGold: 500,

  inspectionSubsidyRatio: 0.4,
  upgradeCost: {
    lv2GoldFactor: 0.95,
    lv2Timber: 3,
    lv3GoldFactor: 1.45,
    lv3Timber: 5,
    lv3Crystal: 1,
    lv4GoldFactor: 2.5,
    lv4Timber: 8,
    lv4Crystal: 5,
  },

  rpsRobotPenaltyGold: 42,
  rpsRobotMaxReversalsPerMove: 2,
  doubleDiceStepGold: 35,
  quantumTeleportHarborGold: 240,
  quantumTeleportHarborTimber: 1,
  ironDefenseBarricadePenalty: 220,
  plunderDroneCashRatio: 0.18,
  plunderDroneTimber: 2,
  plunderDroneCrystal: 1,
  harvestSurgeMultiplier: 2,
  harvestSurgeFallbackGold: 320,
  harvestSurgeFallbackTimber: 2,
  harvestSurgeFallbackCrystal: 1,

  astralPrismLandsPerCrystal: 4,
  junctionCompassGold: 80,
  junctionCompassTimber: 1,
  leylineCoreGold: 260,
  leylineCoreCrystal: 1,
  fateTwinDiceChance: 0.15,
  endlessGranarySettlementBonus: 0.25,
  endlessGranaryBonusCrystal: 1,
  wildExplorationGold: 35,
  wildExplorationTimberChance: 0.25,
  blackMarketVipDiscountFactor: 0.7,
  islandSovereigntyHazardGold: 160,
  islandSovereigntyHazardCrystal: 1,
  opportunistHandStealGold: 120,
  fortressSiphonCrystal: 1,
  fortressSiphonTimberFallback: 2,
  periodicRewardIntervalTurns: 5,

  market: {
    timberInitial: 45,
    timberDrift: 7,
    timberMin: 30,
    timberMax: 62,
    crystalInitial: 92,
    crystalDrift: 11,
    crystalMin: 65,
    crystalMax: 125,
    buyMarkupRatio: 0.15,
    humanSellLimitTimber: 3,
    humanSellLimitCrystal: 2,
    manipulatorSurgeRatio: 0.7,
    manipulatorDurationTurns: 3,
    blindBoxPrice: 140,
    blindBoxFallbackTimber: 1,
    stallOfferCount: 3,
    stallPurchaseLimit: 1,
  },

  vaultTiers: [
    { level: 1, nameKey: 'vault.lv1', cumulativeCashThreshold: 0, settlementBonusRatio: 0, baseYieldMultiplier: 1.0 },
    { level: 2, nameKey: 'vault.lv2', cumulativeCashThreshold: 1200, settlementBonusRatio: 0.12, baseYieldMultiplier: 1.05 },
    { level: 3, nameKey: 'vault.lv3', cumulativeCashThreshold: 3200, settlementBonusRatio: 0.24, baseYieldMultiplier: 1.15 },
    { level: 4, nameKey: 'vault.lv4', cumulativeCashThreshold: 7000, settlementBonusRatio: 0.36, baseYieldMultiplier: 1.25 },
    { level: 5, nameKey: 'vault.lv5', cumulativeCashThreshold: 13000, settlementBonusRatio: 0.5, baseYieldMultiplier: 1.4 },
  ],

  pressureModes: {
    standard: {
      crisisStartTurn: 13,
      crisisIntervalTurns: 5,
      crisisStepBonus: 0.15,
      crisisMultiplierCap: 1.75,
      expeditionTaxMultiplier: 1.0,
      expeditionTaxCap: 142,
    },
    relaxed: {
      crisisStartTurn: 17,
      crisisIntervalTurns: 6,
      crisisStepBonus: 0.1,
      crisisMultiplierCap: 1.3,
      expeditionTaxMultiplier: 0.5,
      expeditionTaxCap: 71,
    },
  },
  defaultCashGoal: 15000,
  cashGoalPresets: [10000, 15000, 25000],
  aiWarningGoalRatio: 0.8,
  weatherCycleTurns: 3,
  weatherOrder: ['clear', 'crystal_tide', 'bountiful', 'storm_market'],
});

/**
 * 合并局部覆盖参数，返回新的深冻结 BalanceConfig（不修改默认对象，忽略 undefined 键）。
 * 供 `pnpm sim` 无头平衡压测与单测注入使用。
 */
export function resolveBalanceConfig(override?: BalanceConfigOverride): BalanceConfig {
  if (!override) {
    return DEFAULT_BALANCE_CONFIG;
  }

  const {
    humanStartingResources,
    aiStartingResources,
    upgradeCost,
    market,
    pressureModes,
    ...rest
  } = override;

  return deepFreeze({
    ...DEFAULT_BALANCE_CONFIG,
    ...stripUndefined(rest as Record<string, unknown>),
    humanStartingResources: humanStartingResources
      ? { ...DEFAULT_BALANCE_CONFIG.humanStartingResources, ...stripUndefined(humanStartingResources) }
      : DEFAULT_BALANCE_CONFIG.humanStartingResources,
    aiStartingResources: aiStartingResources
      ? { ...DEFAULT_BALANCE_CONFIG.aiStartingResources, ...stripUndefined(aiStartingResources) }
      : DEFAULT_BALANCE_CONFIG.aiStartingResources,
    upgradeCost: upgradeCost
      ? { ...DEFAULT_BALANCE_CONFIG.upgradeCost, ...stripUndefined(upgradeCost) }
      : DEFAULT_BALANCE_CONFIG.upgradeCost,
    market: market
      ? { ...DEFAULT_BALANCE_CONFIG.market, ...stripUndefined(market) }
      : DEFAULT_BALANCE_CONFIG.market,
    pressureModes: pressureModes
      ? {
          standard: pressureModes.standard
            ? { ...DEFAULT_BALANCE_CONFIG.pressureModes.standard, ...stripUndefined(pressureModes.standard) }
            : DEFAULT_BALANCE_CONFIG.pressureModes.standard,
          relaxed: pressureModes.relaxed
            ? { ...DEFAULT_BALANCE_CONFIG.pressureModes.relaxed, ...stripUndefined(pressureModes.relaxed) }
            : DEFAULT_BALANCE_CONFIG.pressureModes.relaxed,
        }
      : DEFAULT_BALANCE_CONFIG.pressureModes,
  });
}
