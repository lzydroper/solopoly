import {
  MAX_STAMPS,
  MAX_CRYSTAL_OUTPUT_BASE,
  MAX_GOLD_OUTPUT_MULTIPLIER,
  MAX_TIMBER_OUTPUT_BASE,
} from '../config/constants.ts';
import {
  COMMISSION_COST, COMMISSION_CRYSTAL, COMMISSION_TIMBER, DEFAULT_COMMISSION, type CommissionChoice,
} from '../config/voyage.ts';
import { isBuyableTerrain, TERRAIN_DEFINITIONS } from '../config/entities.ts';
import type {
  MarketResource,
  NodeId,
  PlayerId,
  TerrainId,
  WeatherId,
} from '../types/ids.ts';
import type { DomainEvent } from './events.ts';
import { nextInt } from './rng.ts';
import type {
  GameConfig,
  GameState,
  MarketPricePair,
  PlayerState,
} from './state.ts';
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

/**
 * 全局回合驱动天气轮换：R1–R3 晴空、R4–R6 晶潮、R7–R9 丰年、R10–R12 雷市，循环。
 * 纯函数、无随机性，保证存读档/模拟/未来联机一致。
 */
export function resolveWeatherForTurn(turn: number, config: GameConfig): WeatherId {
  const order = config.balance.weatherOrder;
  if (order.length === 0) {
    return 'clear';
  }
  const cycleTurns = Math.max(1, Math.floor(config.balance.weatherCycleTurns));
  const safeTurn = Number.isFinite(turn) ? Math.max(1, Math.floor(turn)) : 1;
  const index = Math.floor((safeTurn - 1) / cycleTurns) % order.length;
  return order[index] ?? 'clear';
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
  indexedNeighbors?: readonly NodeId[],
): number {
  const node = state.nodes[nodeId];
  if (!node || !node.ownerId || node.mortgaged) {
    return 0;
  }
  const neighbors = indexedNeighbors ?? getNeighbors(config.map, nodeId, state.bridges);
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

export interface PlayerHarborSettlementPreview {
  readonly stampCount: number;
  readonly commission?: Exclude<CommissionChoice, 'cash'>;
  readonly ownedUnmortgagedCount: number;
  readonly baseGold: number;
  readonly baseTimber: number;
  readonly baseCrystal: number;
  readonly goldEarned: number;
  readonly timberEarned: number;
  readonly crystalEarned: number;
  readonly bonusItems: number;
  readonly bonusRelics: number;
  readonly stampMultiplier: number;
  readonly settlementMultiplier: number;
}

/** 回港实付、界面预览和 AI 路线估值共用此公式。搜索时直接传入预先汇总的领地产出。 */
export function calculateHarborSettlement(
  player: PlayerState,
  count: number,
  ownedUnmortgagedCount: number,
  totalBaseGold: number,
  totalTimber: number,
  totalBaseCrystal: number,
  config: GameConfig,
  matchesCommission: boolean,
): PlayerHarborSettlementPreview {
  const stampCount = Math.max(0, Math.min(count, MAX_STAMPS));
  const tier = config.balance.stampSettlementTiers[stampCount];
  if (!tier) {
    return {
      stampCount, ownedUnmortgagedCount: 0, baseGold: 0, baseTimber: 0, baseCrystal: 0,
      goldEarned: 0, timberEarned: 0, crystalEarned: 0, bonusItems: 0, bonusRelics: 0,
      stampMultiplier: 0, settlementMultiplier: 1,
    };
  }

  const vaultBonusRatio = getVaultSettlementBonusRatio(player.vaultLevel, config);
  const abacusBonus = player.relics.includes('golden_abacus') ? 0.25 : 0;
  const endlessGranaryBonus = player.talents.includes('endless_granary')
    ? config.balance.endlessGranarySettlementBonus
    : 0;
  const settlementMul = 1 + vaultBonusRatio + abacusBonus + endlessGranaryBonus;

  const goldFromYield = Math.round(totalBaseGold * tier.multiplier * settlementMul);
  const choice = player.commissionReward ?? DEFAULT_COMMISSION;
  const contract = stampCount === 2 && matchesCommission && choice !== 'cash';
  const goldEarned = goldFromYield + tier.bonusGold - (contract ? COMMISSION_COST : 0);
  const timberEarned =
    stampCount === 0
      ? 0
      : totalTimber + (player.relics.includes('emerald_seed') ? stampCount : 0) +
        (contract && choice === 'timber' ? COMMISSION_TIMBER : 0);
  const astralPrismCrystal =
    stampCount > 0 && player.relics.includes('astral_prism')
      ? Math.floor(ownedUnmortgagedCount / Math.max(1, config.balance.astralPrismLandsPerCrystal))
      : 0;
  const endlessGranaryCrystal =
    stampCount > 0 && player.talents.includes('endless_granary')
      ? config.balance.endlessGranaryBonusCrystal
      : 0;
  const crystalEarned =
    (stampCount === 0 ? 0 : totalBaseCrystal) +
    tier.bonusCrystal +
    astralPrismCrystal +
    endlessGranaryCrystal +
    (contract && choice === 'crystal' ? COMMISSION_CRYSTAL : 0);

  return {
    stampCount,
    ...(contract ? { commission: choice } : {}),
    ownedUnmortgagedCount,
    baseGold: totalBaseGold,
    baseTimber: totalTimber,
    baseCrystal: totalBaseCrystal,
    goldEarned,
    timberEarned,
    crystalEarned,
    bonusItems: tier.bonusItems,
    bonusRelics: tier.bonusRelics,
    stampMultiplier: tier.multiplier,
    settlementMultiplier: settlementMul,
  };
}

/**
 * 单格基准产出唯一事实源（SSOT）。
 * 上限顺序严格遵循 GDD：建材(3)/秘晶(2)上限在乘以天气倍率之前生效，金币倍率封顶 4.2x。
 */
export const FORTRESS_YIELD_MULTIPLIER = 1.15;
export const WONDER_YIELD_MULTIPLIER = 2.5;

export function calculateNodeYield(
  state: GameState,
  nodeId: NodeId,
  config: GameConfig,
  indexedNeighbors?: readonly NodeId[],
): NodeYieldBreakdown {
  const node = state.nodes[nodeId];
  if (!node || !node.ownerId || node.mortgaged || !isBuyableTerrain(node.terrain)) {
    return { gold: 0, timber: 0, crystal: 0, synergyCount: 0, appliedGoldMultiplier: 0 };
  }
  const owner = state.players[node.ownerId];
  const terrainDef = TERRAIN_DEFINITIONS[node.terrain];
  const weather = getWeatherMultipliers(state.weather);
  const synergyCount = countAdjacentSameOwner(state, nodeId, config, indexedNeighbors);

  const level = Math.max(1, node.level);
  const levelMul = 1 + (level - 1) * 0.48;
  const evolutionYieldMul =
    node.evolution === 'fortress'
      ? FORTRESS_YIELD_MULTIPLIER
      : node.evolution === 'wonder'
        ? WONDER_YIELD_MULTIPLIER
        : 1.0;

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
  indexedNeighbors?: readonly NodeId[],
): number {
  const yieldBreakdown = calculateNodeYield(state, nodeId, config, indexedNeighbors);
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
  payerId: PlayerId | null,
  config: GameConfig,
  indexedNeighbors?: readonly NodeId[],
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
  const payer = payerId ? state.players[payerId] : undefined;
  const baseToll = TERRAIN_DEFINITIONS[node.terrain].baseToll;
  const levelIdx = Math.max(0, Math.min(3, Math.max(1, node.level) - 1));
  const levelMultiplier = config.balance.tollLevelMultipliers[levelIdx] ?? 1;

  const neighbors = indexedNeighbors ?? getNeighbors(config.map, nodeId, state.bridges);
  const synergyCount = countAdjacentSameOwner(state, nodeId, config, neighbors);
  let adjacentFortresses = 0;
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

export interface DangerTollEvaluation {
  readonly isDanger: boolean;
  readonly tollAmount: number;
  readonly reason: 'fortress' | 'cash_ratio' | 'none';
}

/**
 * 判定敌方未抵押地块是否触发高危朱红双环与常驻过路费标价牌（画布与只读浮卡共享 SSOT）：
 * 满足「实时过路费 >= 观察视角玩家当前净现金 * config.balance.dangerTollCashRatio (30%)」
 * 或为「Lv.4 虹吸收税要塞（evolution === 'fortress'）」。
 */
export function evaluateDangerToll(
  state: GameState,
  nodeId: NodeId,
  config: GameConfig,
  viewerPlayerId: PlayerId = 'human',
): DangerTollEvaluation {
  const runtime = state.nodes[nodeId];
  if (
    !runtime ||
    runtime.ownerId === null ||
    runtime.ownerId === viewerPlayerId ||
    runtime.mortgaged
  ) {
    return { isDanger: false, tollAmount: 0, reason: 'none' };
  }

  const tollInfo = calculateNodeToll(state, nodeId, viewerPlayerId, config);
  const tollAmount = tollInfo.total;
  if (tollAmount <= 0) {
    return { isDanger: false, tollAmount: 0, reason: 'none' };
  }

  if (runtime.level >= 4 && runtime.evolution === 'fortress') {
    return { isDanger: true, tollAmount, reason: 'fortress' };
  }

  const viewerCash = state.players[viewerPlayerId]?.cash ?? 0;
  const threshold = viewerCash * config.balance.dangerTollCashRatio;
  if (viewerCash <= 0 || tollAmount >= threshold) {
    return { isDanger: true, tollAmount, reason: 'cash_ratio' };
  }

  return { isDanger: false, tollAmount, reason: 'none' };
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

/**
 * 领地永久抛售变现金额（SSOT 绑定 config.balance.propertySellReturnRatio，严禁硬编码）：
 * - 未抵押领地返还完整抛售价；
 * - 已抵押领地仅补领差额 max(0, fullSell - mortgageValue)，防止先抵押再抛售重复套利。
 */
export function calculatePropertySellValue(
  basePrice: number,
  level: number,
  mortgaged: boolean,
  config: GameConfig,
): number {
  const lv = Math.max(1, Math.min(4, level));
  const raw =
    basePrice * (1 + (lv - 1) * config.balance.mortgageLevelStep) +
    (lv === 4 ? config.balance.mortgageLv4Bonus : 0);
  const fullSell = Math.round(raw * config.balance.propertySellReturnRatio);
  if (!mortgaged) {
    return fullSell;
  }
  const mortgageVal = calculateMortgageValue(basePrice, lv, config);
  return Math.max(0, fullSell - mortgageVal);
}

export function calculateRedeemCost(
  basePrice: number,
  level: number,
  config: GameConfig,
): number {
  return Math.round(calculateMortgageValue(basePrice, level, config) * config.balance.redeemMultiplier);
}

export interface MarketQuote {
  readonly resource: MarketResource;
  readonly sellPrice: number;
  readonly buyPrice: number;
}

/**
 * 黑市买入价唯一事实源：当前有效卖价 × (1 + 加价比例)，单件取整。
 */
export function calculateMarketBuyPrice(effectiveSellPrice: number, config: GameConfig): number {
  return Math.round(effectiveSellPrice * (1 + config.balance.market.buyMarkupRatio));
}

export function getMarketQuote(
  state: GameState,
  resource: MarketResource,
  config: GameConfig,
): MarketQuote {
  const sellPrice = state.marketPrices[resource];
  return {
    resource,
    sellPrice,
    buyPrice: calculateMarketBuyPrice(sellPrice, config),
  };
}

export function getMarketSellLimit(
  resource: MarketResource,
  config: GameConfig,
): number {
  return resource === 'timber'
    ? config.balance.market.humanSellLimitTimber
    : config.balance.market.humanSellLimitCrystal;
}

/**
 * solo 下仅人类受常规限售约束；multiplayer-symmetric 下全员同限。
 */
export function isMarketSellLimited(state: GameState, playerId: PlayerId): boolean {
  const player = state.players[playerId];
  if (!player) {
    return false;
  }
  return player.isHuman || state.options.ruleProfile === 'multiplayer-symmetric';
}

export function getRemainingMarketSellLimit(
  state: GameState,
  playerId: PlayerId,
  resource: MarketResource,
  config: GameConfig,
): number {
  if (!isMarketSellLimited(state, playerId)) {
    return Number.POSITIVE_INFINITY;
  }
  const limit = getMarketSellLimit(resource, config);
  const sold = state.marketSoldThisRoundByPlayer[playerId]?.[resource] ?? 0;
  return Math.max(0, limit - sold);
}

function surgePrice(basePrice: number, config: GameConfig): number {
  return Math.round(basePrice * (1 + config.balance.market.manipulatorSurgeRatio));
}

export function getSurgedMarketPrices(
  basePrices: MarketPricePair,
  config: GameConfig,
): MarketPricePair {
  return {
    timber: surgePrice(basePrices.timber, config),
    crystal: surgePrice(basePrices.crystal, config),
  };
}

function clampMarketPrice(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 全局回合回绕时调用：操盘书生效则递减并到期复位，否则消费两个 PRNG 做自然漂移。
 * 所有新回合事件的 turn 均使用传入的 nextTurn。
 */
export function advanceMarketAtRoundStart(
  state: GameState,
  nextTurn: number,
  config: GameConfig,
  events: DomainEvent[],
): GameState {
  if (state.marketSurgeTurnsRemaining > 0) {
    const remaining = state.marketSurgeTurnsRemaining - 1;
    if (remaining <= 0) {
      events.push({ type: 'market:manipulatorExpired', turn: nextTurn });
      return {
        ...state,
        marketSurgeTurnsRemaining: 0,
        marketPrices: state.marketBasePrices,
      };
    }
    return {
      ...state,
      marketSurgeTurnsRemaining: remaining,
      marketPrices: getSurgedMarketPrices(state.marketBasePrices, config),
    };
  }

  const market = config.balance.market;
  const timberRoll = nextInt(state.rngState, -market.timberDrift, market.timberDrift);
  const crystalRoll = nextInt(timberRoll.nextState, -market.crystalDrift, market.crystalDrift);
  const nextBase: MarketPricePair = {
    timber: clampMarketPrice(
      state.marketBasePrices.timber + timberRoll.value,
      market.timberMin,
      market.timberMax,
    ),
    crystal: clampMarketPrice(
      state.marketBasePrices.crystal + crystalRoll.value,
      market.crystalMin,
      market.crystalMax,
    ),
  };
  events.push({
    type: 'market:drifted',
    turn: nextTurn,
    timber: nextBase.timber,
    crystal: nextBase.crystal,
  });
  return {
    ...state,
    rngState: crystalRoll.nextState,
    marketBasePrices: nextBase,
    marketPrices: nextBase,
  };
}

/**
 * 消耗一件市场操盘书并激活 3 回合物价溢价；调用方负责全部业务校验。
 */
export function activateMarketManipulator(
  state: GameState,
  playerId: PlayerId,
  config: GameConfig,
  events: DomainEvent[],
): GameState {
  const player = state.players[playerId];
  if (!player) {
    return state;
  }
  const itemIndex = player.items.indexOf('market_manipulator');
  if (itemIndex < 0) {
    return state;
  }
  const nextItems = [...player.items];
  nextItems.splice(itemIndex, 1);
  const duration = config.balance.market.manipulatorDurationTurns;
  events.push({
    type: 'market:manipulatorActivated',
    playerId,
    turnsRemaining: duration,
  });
  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: { ...player, items: nextItems },
    },
    marketSurgeTurnsRemaining: duration,
    marketPrices: getSurgedMarketPrices(state.marketBasePrices, config),
  };
}
