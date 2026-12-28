import { stampBit as islandToStampBit } from '../engine/voyage.ts';
import {
  MAX_INVENTORY_SIZE,
  MAX_SHIELD_STACKS,
  MAX_STAMPS,
  TOTAL_RELIC_COUNT,
} from '../config/constants.ts';
import {
  isBuyableTerrain,
  ITEM_DEFINITIONS,
  TERRAIN_DEFINITIONS,
} from '../config/entities.ts';
import {
  calculateBuyoutCost,
  calculateBuyPrice,
  calculateCrisisMultiplier,
  calculateInspectionSubsidy,
  calculateNodeToll,
  calculateUpgradeCost,
} from '../engine/economy.ts';
import type { GameConfig, GameState, PendingInteraction, PlayerState } from '../engine/state.ts';
import type { ItemId, NodeId, PlayerId } from '../types/ids.ts';
import {
  type AiBoardContext,
  type AiPersonalityWeights,
  countAdjacentOwnedFast,
  getFastForwardNeighbors,
  previewHarborSettlement,
} from './types.ts';

const ROBOT_WIN_PROB = 5 / 12; // 15/36: challengerRoll > robotRoll
const ROBOT_LOSS_PROB = 7 / 12; // 21/36: tie or lower = robot wins
const SEARCH_NODE_BUDGET = 320;

export interface Expected1d6Evaluation {
  readonly average: number;
  readonly perStep: readonly number[];
}

export interface RemoteDiceRecommendation {
  readonly diceValue: number;
  readonly bestScore: number;
  readonly baselineScore: number;
  readonly advantage: number;
}

/**
 * 结合当前局势与性格权重估算任意道具的边际战略价值。
 */
export function estimateItemValue(
  state: GameState,
  player: PlayerState,
  itemId: ItemId,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): number {
  const base = ITEM_DEFINITIONS[itemId].marketPrice;
  switch (itemId) {
    case 'remote_dice':
      return Math.round(base * 1.15 * weights.expeditionMobilityWeight + player.stamps.length * 35);
    case 'double_dice':
      return Math.round(base * 1.05 * weights.expeditionMobilityWeight + 60);
    case 'quantum_teleport': {
      const stampBonus = player.stamps.length >= 2 ? 130 : 30;
      return Math.round(base * 1.1 + stampBonus);
    }
    case 'absolute_barricade':
      return Math.round(
        base * 0.9 * weights.disruptionWeight +
          (player.talents.includes('iron_defense') ? 110 : 0) +
          ctx.ownUnmortgagedCount * 15,
      );
    case 'bridge_decree':
      return Math.round(
        base * 0.95 * weights.disruptionWeight +
          (player.relics.includes('leyline_core') ? 160 : 0),
      );
    case 'terraform_scroll':
      return Math.round(
        base * 0.95 * weights.disruptionWeight +
          (player.relics.includes('leyline_core') ? 160 : 0),
      );
    case 'plunder_drone':
      return Math.round(
        Math.min(520, ctx.leaderCash * config.balance.plunderDroneCashRatio + 160) *
          weights.disruptionWeight,
      );
    case 'damage_shield': {
      if (player.shieldStacks >= MAX_SHIELD_STACKS) return 80;
      const highThreat = ctx.enemyTollByNode.size > 0 ? 120 : 20;
      return Math.round(base + highThreat - player.shieldStacks * 55);
    }
    case 'market_manipulator': {
      const invVal =
        player.timber * state.marketPrices.timber + player.crystal * state.marketPrices.crystal;
      return Math.round(
        (base * 0.8 + invVal * 0.45) * weights.marketArbitrageWeight,
      );
    }
    case 'harvest_surge': {
      const surgeGold =
        ctx.ownUnmortgagedCount > 0
          ? (ctx.ownBaseYieldGold +
              ctx.ownBaseYieldTimber * state.marketPrices.timber +
              ctx.ownBaseYieldCrystal * state.marketPrices.crystal) *
            config.balance.harvestSurgeMultiplier
          : config.balance.harvestSurgeFallbackGold +
            config.balance.harvestSurgeFallbackTimber * state.marketPrices.timber +
            config.balance.harvestSurgeFallbackCrystal * state.marketPrices.crystal;
      return Math.round(Math.max(base, surgeGold));
    }
    case 'buyout_coupon':
      return Math.round(base * 1.05 * weights.chokepointFortressWeight + (ctx.enemyTollByNode.size > 0 ? 60 : 0));
    case 'rps_robot':
      return Math.round(base * 0.85 * weights.disruptionWeight);
    case 'evolution_blueprint': {
      let hasLv3 = false;
      let hasUpgradable = false;
      for (let i = 0; i < ctx.ownLandIds.length; i += 1) {
        const nid = ctx.ownLandIds[i];
        const rt = nid ? state.nodes[nid] : undefined;
        if (rt && !rt.mortgaged && rt.level >= 1 && rt.level <= 3) {
          hasUpgradable = true;
          if (rt.level === 3) {
            hasLv3 = true;
            break;
          }
        }
      }
      const mult = hasLv3 ? 1.28 : hasUpgradable ? 1.05 : 0.78;
      return Math.round(base * mult * weights.chokepointFortressWeight);
    }
  }
}

/**
 * 估算单次踏入（含路过）节点产生的即时收益与风险。
 */
export function evaluatePassThroughNode(
  state: GameState,
  player: PlayerState,
  fromNodeId: NodeId,
  toNodeId: NodeId,
  remainingAfterStep: number,
  collectedStampsMask: number,
  discoveredSecretsMask: number,
  stampsCleared: boolean,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): {
  readonly score: number;
  readonly stoppedByBarricade: boolean;
  readonly stampBit: number;
  readonly secretBit: number;
  readonly clearedStamps: boolean;
} {
  const meta = ctx.nodeMetaById.get(toNodeId);
  const rt = state.nodes[toNodeId];
  if (!meta || !rt) {
    return { score: 0, stoppedByBarricade: false, stampBit: 0, secretBit: 0, clearedStamps: false };
  }

  let score = 0;
  let stampBit = 0;
  let secretBit = 0;
  let clearedStamps = false;
  const baseStampCount = stampsCleared ? 0 : player.stamps.length;
  const held = (stampsCleared ? 0 : ctx.heldStamps) | collectedStampsMask;

  // 岔路罗盘：度 >= 3 节点 +80 金币 +1 建材
  if (player.relics.includes('junction_compass') && (ctx.degreeByNode.get(toNodeId) ?? 0) >= 3) {
    score += config.balance.junctionCompassGold + config.balance.junctionCompassTimber * state.marketPrices.timber;
  }

  // 荒野勘探：经/停无主可购地 +35 金币 + 25% 得 1 建材
  if (player.talents.includes('wild_exploration') && isBuyableTerrain(rt.terrain) && rt.ownerId === null) {
    score +=
      config.balance.wildExplorationGold +
      config.balance.wildExplorationTimberChance * state.marketPrices.timber;
  }

  // 顺手牵羊：同格偷取他方存活玩家最多 120 金币
  if (player.talents.includes('opportunist_hand')) {
    for (let i = 0; i < ctx.aliveOpponents.length; i += 1) {
      const opp = ctx.aliveOpponents[i];
      if (opp && opp.position === toNodeId) {
        score += Math.min(opp.cash, config.balance.opportunistHandStealGold);
      }
    }
  }

  const willStopByBarricade =
    rt.barricadeOwnerId !== null && rt.barricadeOwnerId !== player.id;
  const effectiveRemaining = willStopByBarricade ? 0 : remainingAfterStep;

  // 检查点未盖章印章收益（叠加边际清算增量）
  if (meta.terrain === 'checkpoint') {
    const bit = islandToStampBit(meta.islandId);
    const alreadyHas =
      (!stampsCleared && player.stamps.includes(meta.islandId)) || (collectedStampsMask & bit) !== 0;
    const curStamps = baseStampCount + countBits(collectedStampsMask);
    if (!alreadyHas && curStamps < MAX_STAMPS) {
      stampBit = bit;
      if ((ctx.commissionMask & bit) !== 0 && (held & ~ctx.commissionMask) === 0 && player.commissionReward !== 'cash') {
        score += 30 * weights.expeditionMobilityWeight;
      }
      const before = previewHarborSettlement(
        state,
        player,
        curStamps,
        ctx.ownUnmortgagedCount,
        ctx.ownBaseYieldGold,
        ctx.ownBaseYieldTimber,
        ctx.ownBaseYieldCrystal,
        config,
        ctx.commissionMask !== 0 && held === ctx.commissionMask,
      ).totalEstimatedValue;
      const after = previewHarborSettlement(
        state,
        player,
        curStamps + 1,
        ctx.ownUnmortgagedCount,
        ctx.ownBaseYieldGold,
        ctx.ownBaseYieldTimber,
        ctx.ownBaseYieldCrystal,
        config,
        ctx.commissionMask !== 0 && (held | bit) === ctx.commissionMask,
      ).totalEstimatedValue;
      const marginal = Math.max(220, (after - before) * 0.72 + 180);
      score += marginal * weights.expeditionMobilityWeight;
    }
  }

  // 路过起锚港清算（有余步即触发；与 settlement.ts 一致，即便港上有机器人比骰后仍会按余步清算）
  if (meta.terrain === 'start' && effectiveRemaining > 0) {
    const curStamps = Math.min(MAX_STAMPS, baseStampCount + countBits(collectedStampsMask));
    const preview = previewHarborSettlement(
      state,
      player,
      curStamps,
      ctx.ownUnmortgagedCount,
      ctx.ownBaseYieldGold,
      ctx.ownBaseYieldTimber,
      ctx.ownBaseYieldCrystal,
      config,
      ctx.commissionMask !== 0 && held === ctx.commissionMask,
    );
    const urgency = curStamps >= 3 ? 1.25 : curStamps >= 2 ? 1.05 : 0.75;
    score += preview.totalEstimatedValue * urgency;
    clearedStamps = true;
  }

  // 未勘探首登秘境（单次移动内防止经死胡同往返重复计分）
  if (meta.isSecret && !rt.secretDiscovered) {
    const sBit = ctx.secretBitByNode.get(toNodeId) ?? 0;
    if (sBit === 0 || (discoveredSecretsMask & sBit) === 0) {
      secretBit = sBit;
      score += effectiveRemaining > 0 ? 185 : 230;
    }
  }

  // 自动猜拳机器人精确期望（5/12 胜独吞奖池 vs 7/12 败缴 42 金币并反向风险）
  if (rt.rpsRobotPool !== null) {
    const penalty = config.balance.rpsRobotPenaltyGold;
    const expectedGold = ROBOT_WIN_PROB * rt.rpsRobotPool - ROBOT_LOSS_PROB * penalty;
    score += expectedGold;
    if (player.cash < penalty) {
      score -= 140;
    }
    // 败北强制反向回退风险：若来源格存在高危敌地，叠加反向罚分
    if (effectiveRemaining > 0) {
      const fromEnemyToll = ctx.enemyTollByNode.get(fromNodeId) ?? 0;
      score -= ROBOT_LOSS_PROB * (45 + fromEnemyToll * 0.65);
    }
  }

  // 非本人路障强制停步（叠加钢铁防线 220 罚金）
  if (willStopByBarricade && rt.barricadeOwnerId) {
    const barOwner = state.players[rt.barricadeOwnerId];
    if (barOwner && !barOwner.bankrupt && barOwner.talents.includes('iron_defense')) {
      const fine = config.balance.ironDefenseBarricadePenalty;
      score -= fine * 1.15;
      if (player.cash < fine) {
        score -= 180;
      }
    }
    score -= 35;
  }

  return { score, stoppedByBarricade: willStopByBarricade, stampBit, secretBit, clearedStamps };
}

/**
 * 估算停留在目标节点时的落点结算价值与局势续步价值。
 */
export function evaluateLandingNode(
  state: GameState,
  player: PlayerState,
  nodeId: NodeId,
  collectedStampsMask: number,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
  stampsCleared = false,
): number {
  const meta = ctx.nodeMetaById.get(nodeId);
  const rt = state.nodes[nodeId];
  if (!meta || !rt) return 0;

  let score = 0;
  if (ctx.contestNodeId === nodeId && rt.ownerId === null) score += 60 * weights.chokepointFortressWeight;
  if (rt.ownerId && rt.ownerId !== player.id && ctx.huntedId === rt.ownerId) score += 20 * weights.disruptionWeight;
  const totalStamps = Math.min(
    MAX_STAMPS,
    (stampsCleared ? 0 : player.stamps.length) + countBits(collectedStampsMask),
  );

  // 起锚港停留：爆发清算 + 下回合免远征税
  if (rt.terrain === 'start') {
    const preview = previewHarborSettlement(
      state,
      player,
      totalStamps,
      ctx.ownUnmortgagedCount,
      ctx.ownBaseYieldGold,
      ctx.ownBaseYieldTimber,
      ctx.ownBaseYieldCrystal,
      config,
      ctx.commissionMask !== 0 && ((stampsCleared ? 0 : ctx.heldStamps) | collectedStampsMask) === ctx.commissionMask,
    );
    const urgency = totalStamps >= 3 ? 1.3 : totalStamps >= 2 ? 1.1 : 0.7;
    return preview.totalEstimatedValue * urgency + 55;
  }

  // 检查点停留（盖章已在 pass-through 计入）
  if (rt.terrain === 'checkpoint') {
    return 25;
  }

  // 公共设施：冷却中无收益，仅按安全格微扣下回合潜在远征税
  if (rt.cooldownRemaining > 0) {
    return -15;
  }

  switch (rt.terrain) {
    case 'supply': {
      const itemVal = player.items.length < MAX_INVENTORY_SIZE ? 235 : 80;
      return state.marketPrices.timber + itemVal;
    }
    case 'relic': {
      if (player.relics.length >= TOTAL_RELIC_COUNT) {
        return 350 + 3 * state.marketPrices.crystal;
      }
      return Math.round(520 * (0.65 + 0.35 * weights.crystalTalentWeight));
    }
    case 'market': {
      if (player.items.length < MAX_INVENTORY_SIZE && player.cash >= config.balance.market.blindBoxPrice) {
        return Math.round(165 * weights.marketArbitrageWeight);
      }
      return state.marketPrices.timber;
    }
    case 'mystery':
      return 175;
    case 'portal': {
      let val = Math.round(state.marketPrices.crystal * 1.15 * weights.crystalTalentWeight);
      const pairId = ctx.portalPairByNode.get(nodeId);
      const pair = pairId ? ctx.nodeMetaById.get(pairId) : undefined;
      if (pair) {
        const curDist = ctx.distToHarbor.get(nodeId) ?? 10;
        const pairDist = ctx.distToHarbor.get(pair.id) ?? 10;
        if (totalStamps >= 2 && pairDist < curDist) {
          val += (curDist - pairDist) * 35 * weights.expeditionMobilityWeight;
        }
        if (!player.stamps.includes(pair.islandId) && pair.islandId !== 'harbor') {
          val += 65 * weights.disruptionWeight;
        }
      }
      return val;
    }
    case 'hazard': {
      if (player.talents.includes('island_sovereignty')) {
        return (
          config.balance.islandSovereigntyHazardGold +
          config.balance.islandSovereigntyHazardCrystal * state.marketPrices.crystal * weights.crystalTalentWeight
        );
      }
      const crystalEv = config.balance.hazardCrystalChance * state.marketPrices.crystal;
      if (player.shieldStacks > 0) {
        return crystalEv - 170; // 消耗一层护盾挡险地
      }
      const crisisMul = calculateCrisisMultiplier(state.turn, state.options.pressureMode, config);
      const penalty = Math.round(config.balance.hazardBasePenalty * crisisMul);
      let hazardScore = crystalEv - penalty * 1.25;
      if (player.cash < penalty) {
        hazardScore -= penalty >= ctx.maxLiquidCash ? 2600 : 280;
      }
      return hazardScore;
    }
    default:
      break;
  }

  // 可购地：无主 / 己方 / 敌方
  const terrainDef = TERRAIN_DEFINITIONS[rt.terrain];
  if (rt.ownerId === null) {
    const buyPrice = calculateBuyPrice(terrainDef.basePrice, rt.terrain, player);
    if (player.cash >= buyPrice) {
      const adjOwned = countAdjacentOwnedFast(state, nodeId, player.id, ctx);
      const synergyBonus = adjOwned * 195;
      const chokeBonus = meta.isChokepoint ? 140 * weights.chokepointFortressWeight : 0;
      const crystalBonus =
        terrainDef.baseCrystalYield > 0 ? 115 * weights.crystalTalentWeight : 0;
      const timberBonus = terrainDef.baseTimberYield > 0 ? 45 : 0;
      const cashComfort =
        player.cash - buyPrice >= weights.cashReserveFloor * 0.7 ? 1.0 : 0.65;
      const landValue =
        (terrainDef.baseGoldYield * 2.2 +
          terrainDef.baseToll * 0.45 +
          synergyBonus +
          chokeBonus +
          crystalBonus +
          timberBonus +
          60) *
        cashComfort;
      score += landValue;
    } else {
      score += 10; // 安全无主格
    }
    return score;
  }

  if (rt.ownerId === player.id) {
    // 己方领地：巡视补贴 + 免远征税 + 免费就地升级机会
    if (rt.mortgaged) return 40;
    const subsidy = calculateInspectionSubsidy(state, nodeId, config, ctx.adjacency.get(nodeId));
    score += subsidy + 55;
    if (rt.level < 4) {
      const upg = calculateUpgradeCost(terrainDef.basePrice, rt.level, player, config);
      if (
        upg &&
        player.cash >= upg.gold + weights.cashReserveFloor * 0.5 &&
        player.timber >= upg.timber &&
        player.crystal >= upg.crystal
      ) {
        score += 85 + (meta.isChokepoint ? 45 * weights.chokepointFortressWeight : 0);
      }
    }
    return score;
  }

  // 敌方领地
  if (rt.mortgaged) {
    return 15;
  }

  const tollBreakdown = calculateNodeToll(state, nodeId, player.id, config, ctx.adjacency.get(nodeId));
  const autoShield =
    player.shieldStacks > 0 && tollBreakdown.total >= config.balance.aiShieldAutoMinToll;
  const paidToll = autoShield ? tollBreakdown.shieldedTotal : tollBreakdown.total;
  score -= paidToll * 1.2;
  if (autoShield) {
    score -= 130; // 消耗一层护盾的机会成本
  }

  // 余额不足或致死破产重罚
  if (paidToll > player.cash) {
    if (paidToll > ctx.maxLiquidCash) {
      score -= 3200;
    } else {
      score -= (paidToll - player.cash) * 0.85 + 240;
    }
  }

  // 虹吸收税要塞掠夺惩戒
  if (rt.evolution === 'fortress') {
    score -=
      player.crystal > 0
        ? state.marketPrices.crystal * 1.2 * weights.crystalTalentWeight
        : Math.min(2, player.timber) * state.marketPrices.timber;
  }

  // 若付租后有足够实力低价强买高价值咽喉/连携地，略微抵消部分负分（绝不鼓励白给高租）
  const postTollCash = player.cash - paidToll;
  if (postTollCash > weights.cashReserveFloor) {
    const buyoutCost = calculateBuyoutCost(terrainDef.basePrice, rt.level, player, config);
    if (
      postTollCash - buyoutCost.gold >= weights.cashReserveFloor &&
      player.crystal >= buyoutCost.crystal
    ) {
      const adjSelf = countAdjacentOwnedFast(state, nodeId, player.id, ctx);
      if (buyoutCost.usesCoupon || adjSelf >= 1 || meta.isChokepoint) {
        score += Math.min(paidToll * 0.35, 160 + adjSelf * 65);
      }
    }
  }

  return score;
}

/**
 * 落点后的宏观位置加权（高印章拉近起锚港、低印章靠近未盖章检查点）。
 */
function evaluatePositionalBonus(
  player: PlayerState,
  nodeId: NodeId,
  collectedStampsMask: number,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
  stampsCleared = false,
): number {
  const totalStamps = Math.min(
    MAX_STAMPS,
    (stampsCleared ? 0 : player.stamps.length) + countBits(collectedStampsMask),
  );
  const distHarbor = ctx.distToHarbor.get(nodeId);
  if (distHarbor === undefined) {
    // 落入被断桥彻底隔离且无法回港的孤岛
    return totalStamps >= 2 ? -350 : -180;
  }
  if (totalStamps >= 3) {
    return (14 - Math.min(14, distHarbor)) * 28 * weights.expeditionMobilityWeight;
  }
  if (totalStamps === 2) {
    return (14 - Math.min(14, distHarbor)) * 12 * weights.expeditionMobilityWeight;
  }
  return 0;
}

/**
 * 3–6 步动态路网剪枝前瞻：计算从 (startNodeId, prevNodeId) 走满 exactSteps 步时的最优路径得分。
 * startNodeId 已被视为第 1 步踏入节点（当 exactSteps >= 1）或已站在该格（当 exactSteps === 0）。
 */
export function evaluateForwardPaths(
  state: GameState,
  aiId: PlayerId,
  firstStepNodeId: NodeId,
  fromNodeId: NodeId,
  exactSteps: number,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): number {
  const player = state.players[aiId];
  if (!player) return 0;
  const rawSteps = Math.max(1, Math.trunc(exactSteps));
  const isTruncated = rawSteps > 6;
  const clampedSteps = Math.min(6, rawSteps);
  const budget = { remaining: SEARCH_NODE_BUDGET };

  const dfs = (
    curNode: NodeId,
    prevNode: NodeId,
    stepsLeftAfterEnter: number,
    stampsMask: number,
    secretsMask: number,
    stampsCleared: boolean,
  ): number => {
    budget.remaining -= 1;
    const pass = evaluatePassThroughNode(
      state,
      player,
      prevNode,
      curNode,
      isTruncated ? stepsLeftAfterEnter + (rawSteps - clampedSteps) : stepsLeftAfterEnter,
      stampsMask,
      secretsMask,
      stampsCleared,
      config,
      ctx,
      weights,
    );
    const nextCleared = stampsCleared || pass.clearedStamps;
    const nextMask = pass.clearedStamps ? 0 : stampsMask | pass.stampBit;
    const nextSecrets = secretsMask | pass.secretBit;

    if (pass.stoppedByBarricade) {
      const landing = evaluateLandingNode(
        state,
        player,
        curNode,
        nextMask,
        config,
        ctx,
        weights,
        nextCleared,
      );
      const pos = evaluatePositionalBonus(player, curNode, nextMask, ctx, weights, nextCleared);
      return pass.score + landing + pos;
    }

    if (stepsLeftAfterEnter <= 0 || budget.remaining <= 0) {
      const pos = evaluatePositionalBonus(player, curNode, nextMask, ctx, weights, nextCleared);
      // 超 6 步地平线截断或搜索预算截断时，curNode 实为途经格，不误算落点高租或设施结算
      if (isTruncated || stepsLeftAfterEnter > 0) {
        return pass.score + pos;
      }
      const landing = evaluateLandingNode(
        state,
        player,
        curNode,
        nextMask,
        config,
        ctx,
        weights,
        nextCleared,
      );
      return pass.score + landing + pos;
    }

    const nextOptions = getFastForwardNeighbors(ctx, curNode, prevNode);
    if (nextOptions.length === 0) {
      const landing = evaluateLandingNode(
        state,
        player,
        curNode,
        nextMask,
        config,
        ctx,
        weights,
        nextCleared,
      );
      const pos = evaluatePositionalBonus(player, curNode, nextMask, ctx, weights, nextCleared);
      return pass.score + landing + pos;
    }

    let bestChild = -Infinity;
    for (let i = 0; i < nextOptions.length; i += 1) {
      const nextId = nextOptions[i];
      if (!nextId) continue;
      const childScore = dfs(
        nextId,
        curNode,
        stepsLeftAfterEnter - 1,
        nextMask,
        nextSecrets,
        nextCleared,
      );
      if (childScore > bestChild) {
        bestChild = childScore;
      }
      if (budget.remaining <= 0) break;
    }
    return pass.score + (bestChild === -Infinity ? 0 : bestChild);
  };

  return dfs(firstStepNodeId, fromNodeId, clampedSteps - 1, 0, 0, false);
}

/**
 * 计算从指定起点 (originNodeId, prevNodeId) 精确前进 exactSteps 步的最优得分（枚举第一步分支取最大）。
 */
export function evaluateBestExactStepsFrom(
  state: GameState,
  aiId: PlayerId,
  originNodeId: NodeId,
  prevNodeId: NodeId | null,
  exactSteps: number,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): number {
  const firstOptions = getFastForwardNeighbors(ctx, originNodeId, prevNodeId);
  if (firstOptions.length === 0) return -150;
  let best = -Infinity;
  for (let i = 0; i < firstOptions.length; i += 1) {
    const firstId = firstOptions[i];
    if (!firstId) continue;
    const score = evaluateForwardPaths(
      state,
      aiId,
      firstId,
      originNodeId,
      exactSteps,
      config,
      ctx,
      weights,
    );
    if (score > best) {
      best = score;
    }
  }
  return best === -Infinity ? 0 : best;
}

/**
 * 估算从指定位置掷 1d6（或 1..maxDie 步）的期望路径得分。
 */
export function evaluateExpected1d6From(
  state: GameState,
  aiId: PlayerId,
  originNodeId: NodeId,
  prevNodeId: NodeId | null,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
  maxDie = 6,
): Expected1d6Evaluation {
  const stepsCount = Math.max(1, Math.min(6, maxDie));
  const perStep: number[] = [];
  let sum = 0;
  for (let d = 1; d <= stepsCount; d += 1) {
    const s = evaluateBestExactStepsFrom(state, aiId, originNodeId, prevNodeId, d, config, ctx, weights);
    perStep.push(s);
    sum += s;
  }
  return { average: sum / stepsCount, perStep };
}

/**
 * 岔路决策：结合当前剩余步数与至少 4 步视野前瞻，从 pending.options 中选择最优分支。
 */
export function chooseBestJunctionOption(
  state: GameState,
  aiId: PlayerId,
  pending: Extract<PendingInteraction, { readonly kind: 'JUNCTION_CHOICE' }>,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): NodeId {
  let bestNode = pending.options[0] ?? pending.nodeId;
  let bestScore = -Infinity;

  for (let i = 0; i < pending.options.length; i += 1) {
    const optionId = pending.options[i];
    if (!optionId) continue;
    const currentMoveScore = evaluateForwardPaths(
      state,
      aiId,
      optionId,
      pending.nodeId,
      Math.max(1, pending.remainingSteps),
      config,
      ctx,
      weights,
    );

    // 若本次余步较短（1–2 步），叠加下回合 3–4 步前瞻视野防止步入死路/高租陷阱
    let horizonBonus = 0;
    if (pending.remainingSteps <= 2) {
      const lookahead = evaluateExpected1d6From(
        state,
        aiId,
        optionId,
        pending.nodeId,
        config,
        ctx,
        weights,
        4,
      );
      horizonBonus = lookahead.average * 0.3;
    }

    const total = currentMoveScore + horizonBonus;
    if (total > bestScore) {
      bestScore = total;
      bestNode = optionId;
    }
  }

  return bestNode;
}

/**
 * 遥控骰子 1–6 步穷举评估：仅当最优指定步数显著优于常规 1d6 或可规避致命危险时施放。
 */
export function evaluateRemoteDiceChoice(
  state: GameState,
  aiId: PlayerId,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
  precomputed1d6?: Expected1d6Evaluation,
): RemoteDiceRecommendation | null {
  const player = state.players[aiId];
  if (!player || !player.items.includes('remote_dice')) {
    return null;
  }

  const eval1d6 =
    precomputed1d6 ??
    evaluateExpected1d6From(
      state,
      aiId,
      player.position,
      player.lastNodeId,
      config,
      ctx,
      weights,
      6,
    );

  let bestStep = 1;
  let bestScore = -Infinity;
  for (let i = 0; i < eval1d6.perStep.length; i += 1) {
    const s = eval1d6.perStep[i] ?? -Infinity;
    if (s > bestScore) {
      bestScore = s;
      bestStep = i + 1;
    }
  }

  const advantage = bestScore - eval1d6.average;
  const threshold = Math.max(120, Math.round(220 / Math.max(0.7, weights.expeditionMobilityWeight)));
  const dodgingDanger = eval1d6.average < -150 && advantage >= 120;
  const strongSnipe = advantage >= threshold && bestScore >= 160;

  if (!dodgingDanger && !strongSnipe) {
    return null;
  }

  return {
    diceValue: bestStep,
    bestScore,
    baselineScore: eval1d6.average,
    advantage,
  };
}

/**
 * 评估是否在 PRE_ROLL_ACTION 施放「双倍充能骰」（2d6 + 每步 +35 金币）。
 */
export function shouldUseDoubleDice(
  state: GameState,
  aiId: PlayerId,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
  precomputed1d6?: Expected1d6Evaluation,
): boolean {
  const player = state.players[aiId];
  if (!player || !player.items.includes('double_dice')) {
    return false;
  }

  const eval1d6 =
    precomputed1d6 ??
    evaluateExpected1d6From(
      state,
      aiId,
      player.position,
      player.lastNodeId,
      config,
      ctx,
      weights,
      6,
    );
  // 若周边 1–6 步极其凶险（深度负值），避免盲目冲刺踩雷
  if (eval1d6.average < -260) {
    return false;
  }

  const expectedStepGold = 7 * config.balance.doubleDiceStepGold; // 2d6 均值 7 步 * 35 = 245 金币
  const mobilityFactor = weights.expeditionMobilityWeight;
  const stampNeedBonus = player.stamps.length < 3 ? 65 : 20;
  const score = expectedStepGold * mobilityFactor + stampNeedBonus + eval1d6.average * 0.25;

  return score >= 240;
}

function countBits(mask: number): number {
  let n = mask;
  let c = 0;
  while (n > 0) {
    c += n & 1;
    n >>= 1;
  }
  return c;
}
