import {
  MAX_CRYSTAL_OUTPUT_BASE,
  MAX_GOLD_OUTPUT_MULTIPLIER,
  MAX_TIMBER_OUTPUT_BASE,
} from '../config/constants.ts';
import { isBuyableTerrain, TERRAIN_DEFINITIONS } from '../config/entities.ts';
import type { NodeId, PlayerId, TerrainId, WeatherId } from '../types/ids.ts';
import type { GameConfig, GameState, PlayerState } from './state.ts';
import { getNeighbors } from './topology.ts';

export interface WeatherMultipliers {
  readonly gold: number;
  readonly timber: number;
  readonly crystal: number;
}

export const WEATHER_MULTIPLIERS: Readonly<Record<WeatherId, WeatherMultipliers>> = {
  clear: { gold: 1.0, timber: 1.0, crystal: 1.0 },
  crystal_tide: { gold: 1.0, timber: 1.0, crystal: 2.0 },
  bountiful: { gold: 1.4, timber: 1.4, crystal: 1.0 },
  storm_market: { gold: 1.1, timber: 1.0, crystal: 1.2 },
} as const;

export function getWeatherMultipliers(weather: WeatherId): WeatherMultipliers {
  return WEATHER_MULTIPLIERS[weather];
}

export interface NodeYieldBreakdown {
  readonly gold: number;
  readonly timber: number;
  readonly crystal: number;
  readonly synergyCount: number;
  readonly appliedGoldMultiplier: number;
}

export interface UpgradeCost {
  readonly gold: number;
  readonly timber: number;
  readonly crystal: number;
}

/**
 * 统计指定领地在当前动态浮桥路网下，相邻的“同属且未抵押”可购领地数量。
 */
export function countAdjacentSameOwner(
  state: GameState,
  nodeId: NodeId,
  config: GameConfig,
): number {
  const node = state.nodes[nodeId];
  if (!node || !node.ownerId || node.mortgaged) {
    return 0;
  }
  const neighbors = getNeighbors(config.map, nodeId, state.bridges);
  let count = 0;
  for (const neighborId of neighbors) {
    const neighbor = state.nodes[neighborId];
    if (
      neighbor &&
      isBuyableTerrain(neighbor.terrain) &&
      neighbor.ownerId === node.ownerId &&
      !neighbor.mortgaged
    ) {
      count += 1;
    }
  }
  return count;
}

/**
 * 根据累计回港清算总金币计算宝库阶数（Lv.1–5，只升不降）。
 */
export function computeVaultLevel(cumulativeSettledGold: number, config: GameConfig): number {
  let level = 1;
  for (const tier of config.balance.vaultTiers) {
    if (cumulativeSettledGold >= tier.cumulativeCashThreshold) {
      level = tier.level;
    }
  }
  return level;
}

export function getVaultYieldMultiplier(vaultLevel: number, config: GameConfig): number {
  const tier = config.balance.vaultTiers.find((t) => t.level === vaultLevel);
  return tier ? tier.baseYieldMultiplier : 1.0;
}

export function getVaultSettlementBonusRatio(vaultLevel: number, config: GameConfig): number {
  const tier = config.balance.vaultTiers.find((t) => t.level === vaultLevel);
  return tier ? tier.settlementBonusRatio : 0;
}

/**
 * 单格基准产出唯一事实源（SSOT）。
 * 上限顺序严格遵循 GDD：建材(3)/秘晶(2)上限在乘以天气倍率之前生效，金币倍率封顶 4.2x。
 */
export function calculateNodeYield(
  state: GameState,
  nodeId: NodeId,
  config: GameConfig,
): NodeYieldBreakdown {
  const node = state.nodes[nodeId];
  if (!node || !node.ownerId || node.mortgaged || !isBuyableTerrain(node.terrain)) {
    return { gold: 0, timber: 0, crystal: 0, synergyCount: 0, appliedGoldMultiplier: 0 };
  }
  const owner = state.players[node.ownerId];
  const terrainDef = TERRAIN_DEFINITIONS[node.terrain];
  const weather = getWeatherMultipliers(state.weather);
  const synergyCount = countAdjacentSameOwner(state, nodeId, config);

  const level = Math.max(1, node.level);
  const levelMul = 1 + (level - 1) * 0.48;
  const evolutionYieldMul =
    node.evolution === 'fortress' ? 1.15 : node.evolution === 'wonder' ? 2.5 : 1.0;

  const hasHoardMagnet = owner?.relics.includes('hoard_magnet') ?? false;
  const hasSynergyNetwork = owner?.talents.includes('synergy_network') ?? false;
  const synergyStep = 0.22 + (hasHoardMagnet ? 0.2 : 0) + (hasSynergyNetwork ? 0.25 : 0);
  const synergyMul = 1 + synergyCount * synergyStep;

  const vaultMul = getVaultYieldMultiplier(owner?.vaultLevel ?? 1, config);
  const dividendMul = (owner?.talents.includes('expedition_dividend') ?? false) ? 1.2 : 1.0;

  const rawGoldMul = levelMul * evolutionYieldMul * synergyMul * vaultMul * dividendMul;
  const appliedGoldMultiplier = Math.min(MAX_GOLD_OUTPUT_MULTIPLIER, rawGoldMul);
  const gold = Math.round(terrainDef.baseGoldYield * appliedGoldMultiplier * weather.gold);

  const isWonder = node.evolution === 'wonder';
  const rawTimber =
    terrainDef.baseTimberYield +
    (node.terrain === 'timber' && level >= 3 ? 1 : 0) +
    (isWonder ? 1 : 0);
  const timber = Math.round(Math.min(MAX_TIMBER_OUTPUT_BASE, rawTimber) * weather.timber);

  const rawCrystal = terrainDef.baseCrystalYield + (isWonder ? 1 : 0);
  const crystal = Math.round(Math.min(MAX_CRYSTAL_OUTPUT_BASE, rawCrystal) * weather.crystal);

  return { gold, timber, crystal, synergyCount, appliedGoldMultiplier };
}

/**
 * 踩中己方未抵押地时发放的巡视补贴（该地基准金币产出的 40%）。
 */
export function calculateInspectionSubsidy(
  state: GameState,
  nodeId: NodeId,
  config: GameConfig,
): number {
  const yieldBreakdown = calculateNodeYield(state, nodeId, config);
  return Math.round(yieldBreakdown.gold * config.balance.inspectionSubsidyRatio);
}

/**
 * 领地购买基础价（持有翡翠圣种购林海/金矿享 85 折）。
 */
export function calculateBuyPrice(
  basePrice: number,
  terrain: TerrainId,
  player: PlayerState,
): number {
  const discount =
    player.relics.includes('emerald_seed') && (terrain === 'timber' || terrain === 'gold')
      ? 0.85
      : 1;
  return Math.round(basePrice * discount);
}

/**
 * 计算领地升级成本（支持 Lv.1->2、Lv.2->3、Lv.3->4；泰坦扳手全体 8 折，单次取整；岛屿主权免 Lv.4 秘晶）。
 */
export function calculateUpgradeCost(
  basePrice: number,
  currentLevel: number,
  player: PlayerState,
  config: GameConfig,
): UpgradeCost | null {
  const uc = config.balance.upgradeCost;
  let goldFactor = 0;
  let timber = 0;
  let crystal = 0;

  if (currentLevel === 1) {
    goldFactor = uc.lv2GoldFactor;
    timber = uc.lv2Timber;
  } else if (currentLevel === 2) {
    goldFactor = uc.lv3GoldFactor;
    timber = uc.lv3Timber;
    crystal = uc.lv3Crystal;
  } else if (currentLevel === 3) {
    goldFactor = uc.lv4GoldFactor;
    timber = uc.lv4Timber;
    crystal = player.talents.includes('island_sovereignty') ? 0 : uc.lv4Crystal;
  } else {
    return null;
  }

  const wrenchFactor = player.relics.includes('titan_wrench') ? 0.8 : 1.0;
  return {
    gold: Math.round(basePrice * goldFactor * wrenchFactor),
    timber: Math.round(timber * wrenchFactor),
    crystal: Math.round(crystal * wrenchFactor),
  };
}

export interface TollBreakdown {
  readonly total: number;
  readonly baseToll: number;
  readonly levelMultiplier: number;
  readonly additivePool: number;
  readonly crisisMultiplier: number;
  readonly shieldedTotal: number;
}

export interface BuyoutCost {
  readonly gold: number;
  readonly crystal: number;
  readonly usesCoupon: boolean;
}

export function calculateCrisisMultiplier(
  turn: number,
  pressureMode: GameState['options']['pressureMode'],
  config: GameConfig,
): number {
  const pressure = config.balance.pressureModes[pressureMode];
  if (turn < pressure.crisisStartTurn) {
    return 1;
  }
  const steps = Math.floor((turn - pressure.crisisStartTurn) / pressure.crisisIntervalTurns) + 1;
  return Math.min(pressure.crisisMultiplierCap, 1 + steps * pressure.crisisStepBonus);
}

/**
 * 收敛式加法过路费计算（规则结算、高危红环、悬停浮卡、AI 评估共用）。
 */
export function calculateNodeToll(
  state: GameState,
  nodeId: NodeId,
  payerId: PlayerId,
  config: GameConfig,
): TollBreakdown {
  const node = state.nodes[nodeId];
  const mapNode = config.map.nodes.find((n) => n.id === nodeId);
  if (!node || !node.ownerId || node.mortgaged || !isBuyableTerrain(node.terrain)) {
    return {
      total: 0,
      baseToll: 0,
      levelMultiplier: 0,
      additivePool: 0,
      crisisMultiplier: 1,
      shieldedTotal: 0,
    };
  }

  const owner = state.players[node.ownerId];
  const payer = state.players[payerId];
  const baseToll = TERRAIN_DEFINITIONS[node.terrain].baseToll;
  const levelIdx = Math.max(0, Math.min(3, Math.max(1, node.level) - 1));
  const levelMultiplier = config.balance.tollLevelMultipliers[levelIdx] ?? 1;

  const synergyCount = countAdjacentSameOwner(state, nodeId, config);
  let adjacentFortresses = 0;
  const neighbors = getNeighbors(config.map, nodeId, state.bridges);
  for (const neighborId of neighbors) {
    const nb = state.nodes[neighborId];
    if (nb && nb.ownerId === node.ownerId && !nb.mortgaged && nb.evolution === 'fortress') {
      adjacentFortresses += 1;
    }
  }

  const additivePool =
    (node.evolution === 'fortress' ? config.balance.fortressTollBonus : 0) +
    (node.evolution === 'wonder' ? config.balance.wonderTollBonus : 0) +
    synergyCount * config.balance.synergyTollBonusPerAdjacent +
    (mapNode?.isChokepoint ? config.balance.chokepointTollBonus : 0) +
    adjacentFortresses * config.balance.adjacentFortressTollBonus +
    ((owner?.relics.includes('lord_tax_seal') ?? false) ? config.balance.lordTaxSealTollBonus : 0);

  const crisisMultiplier = calculateCrisisMultiplier(state.turn, state.options.pressureMode, config);
  let total = Math.round(baseToll * levelMultiplier * (1 + additivePool) * crisisMultiplier);
  if (payer?.talents.includes('iron_defense')) {
    total = Math.round(total * 0.8);
  }

  const reduction = Math.min(
    config.balance.shieldMaxReduction,
    Math.round(total * config.balance.shieldReductionRatio),
  );
  const shieldedTotal = Math.max(0, total - reduction);

  return {
    total,
    baseToll,
    levelMultiplier,
    additivePool,
    crisisMultiplier,
    shieldedTotal,
  };
}

/**
 * 回合初野外远征税：停留在己方领地或起锚港完全免除为 0。
 */
export function calculateExpeditionTax(
  state: GameState,
  playerId: PlayerId,
  config: GameConfig,
): number {
  const player = state.players[playerId];
  if (!player || player.bankrupt) {
    return 0;
  }
  const standingNode = state.nodes[player.position];
  if (!standingNode) {
    return 0;
  }
  if (standingNode.terrain === 'start' || standingNode.ownerId === playerId) {
    return 0;
  }

  const pressure = config.balance.pressureModes[state.options.pressureMode];
  const standardTax = Math.min(142, Math.pow(Math.min(10, state.turn), 2) + 42);
  let tax = Math.min(
    pressure.expeditionTaxCap,
    Math.round(standardTax * pressure.expeditionTaxMultiplier),
  );
  if (player.talents.includes('expedition_dividend')) {
    tax = Math.round(tax * 0.65);
  }
  return Math.max(0, tax);
}

/**
 * 无反制亲身强买价格（强买折价券享金币 65 折且秘晶 -2）。
 */
export function calculateBuyoutCost(
  basePrice: number,
  level: number,
  buyer: PlayerState,
  config: GameConfig,
): BuyoutCost {
  const lv = Math.max(1, Math.min(4, level));
  const rawGold =
    Math.round(basePrice * (config.balance.buyoutGoldBase + lv * config.balance.buyoutGoldPerLevel)) +
    (lv === 4 ? config.balance.buyoutLv4Surcharge : 0);
  const rawCrystal = config.balance.buyoutCrystalByLevel[lv - 1] ?? 0;

  const usesCoupon = buyer.items.includes('buyout_coupon');
  if (!usesCoupon) {
    return { gold: rawGold, crystal: rawCrystal, usesCoupon: false };
  }
  return {
    gold: Math.round(rawGold * config.balance.buyoutCouponGoldFactor),
    crystal: Math.max(0, rawCrystal - config.balance.buyoutCouponCrystalDiscount),
    usesCoupon: true,
  };
}

export function calculateMortgageValue(
  basePrice: number,
  level: number,
  config: GameConfig,
): number {
  const lv = Math.max(1, Math.min(4, level));
  const raw =
    basePrice * (1 + (lv - 1) * config.balance.mortgageLevelStep) +
    (lv === 4 ? config.balance.mortgageLv4Bonus : 0);
  return Math.round(raw * config.balance.mortgageReturnRatio);
}

export function calculateRedeemCost(
  basePrice: number,
  level: number,
  config: GameConfig,
): number {
  return Math.round(calculateMortgageValue(basePrice, level, config) * config.balance.redeemMultiplier);
}
