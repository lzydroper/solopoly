import {
  MAX_INVENTORY_SIZE,
  MAX_SHIELD_STACKS,
  TOTAL_RELIC_COUNT,
} from '../config/constants.ts';
import {
  isBuyableTerrain,
  MYSTERY_EVENTS,
  TALENT_DEFINITIONS,
  TERRAIN_DEFINITIONS,
  type MysteryEffect,
} from '../config/entities.ts';
import {
  calculateBuyoutCost,
  calculateBuyPrice,
  calculateExpeditionTax,
  calculateMortgageValue,
  calculateNodeToll,
  calculateNodeYield,
  calculatePropertySellValue,
  calculateRedeemCost,
  calculateUpgradeCost,
  getMarketQuote,
  getRemainingMarketSellLimit,
} from '../engine/economy.ts';
import {
  computeTargetPreview,
  evaluateItemUsability,
  TERRAFORM_TARGET_TERRAINS,
  type TerraformTargetTerrain,
} from '../engine/items.ts';
import {
  evaluateTalentUnlock,
  getActiveBountyId,
  getBlackMarketStallItemPrice,
} from '../engine/progression.ts';
import type {
  EvolutionBranch,
  GameConfig,
  GameState,
  PendingInteraction,
  PlayerState,
} from '../engine/state.ts';
import {
  computeDistanceMap,
  getConnectedComponent,
} from '../engine/topology.ts';
import type {
  BridgeId,
  ItemId,
  MarketResource,
  MysteryOptionChoice,
  NodeId,
  PlayerId,
  TalentId,
} from '../types/ids.ts';
import type { BlackMarketStallAction, FirstDiscoveryRewardChoice } from '../engine/commands.ts';
import {
  estimateItemValue,
  evaluateExpected1d6From,
  evaluateLandingNode,
  type Expected1d6Evaluation,
} from './evaluator.ts';
import {
  type AiBoardContext,
  type AiPersonalityWeights,
  countAdjacentOwnedFast,
} from './types.ts';

export interface CrisisLiquidationPlan {
  readonly canCover: boolean;
  readonly sellTimber: number;
  readonly sellCrystal: number;
  readonly mortgageNodeIds: readonly NodeId[];
  readonly sellNodeIds: readonly NodeId[];
}

export interface MarketTradeSuggestion {
  readonly resource: MarketResource;
  readonly side: 'BUY' | 'SELL';
  readonly quantity: number;
}

/**
 * 综合评估己方领地的经营效率（越高越核心，抵押求生时越靠后动用）。
 */
export function evaluatePropertyEfficiency(
  state: GameState,
  nodeId: NodeId,
  aiId: PlayerId,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): number {
  const node = state.nodes[nodeId];
  const meta = ctx.nodeMetaById.get(nodeId);
  if (!node || !meta || node.ownerId !== aiId || !isBuyableTerrain(node.terrain)) {
    return 0;
  }

  const y = calculateNodeYield(state, nodeId, config);
  const yieldVal =
    y.gold +
    y.timber * state.marketPrices.timber +
    y.crystal * state.marketPrices.crystal * weights.crystalTalentWeight;

  const tollVal = calculateNodeToll(state, nodeId, null, config).total * 0.45;
  const synergyVal = (node.mortgaged ? 0 : countAdjacentOwnedFast(state, nodeId, aiId, ctx)) * 160;
  const chokeVal = meta.isChokepoint ? 220 * weights.chokepointFortressWeight : 0;
  const evolutionVal =
    node.evolution === 'fortress'
      ? 850 * weights.chokepointFortressWeight
      : node.evolution === 'wonder'
        ? 850 * weights.crystalTalentWeight
        : 0;
  const levelVal = (Math.max(1, node.level) - 1) * 190;
  const terrainPenalty = node.terrain === 'swamp' ? -120 : 0;

  return yieldVal + tollVal + synergyVal + chokeVal + evolutionVal + levelVal + terrainPenalty;
}

/**
 * 将名下未抵押领地按综合效率由低到高排序（低效孤地先抵押，高连携/咽喉/要塞最后动）。
 */
export function rankLandsForMortgage(
  state: GameState,
  aiId: PlayerId,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): readonly NodeId[] {
  const candidates: Array<{
    readonly nodeId: NodeId;
    readonly efficiency: number;
    readonly mortgageValue: number;
  }> = [];

  for (let i = 0; i < ctx.ownLandIds.length; i += 1) {
    const nodeId = ctx.ownLandIds[i];
    if (!nodeId) continue;
    const node = state.nodes[nodeId];
    if (!node || node.mortgaged) continue;
    candidates.push({
      nodeId,
      efficiency: evaluatePropertyEfficiency(state, nodeId, aiId, config, ctx, weights),
      mortgageValue: calculateMortgageValue(
        TERRAIN_DEFINITIONS[node.terrain].basePrice,
        node.level,
        config,
      ),
    });
  }

  candidates.sort((a, b) => {
    if (a.efficiency !== b.efficiency) return a.efficiency - b.efficiency;
    if (a.mortgageValue !== b.mortgageValue) return a.mortgageValue - b.mortgageValue;
    return a.nodeId.localeCompare(b.nodeId);
  });

  return candidates.map((c) => c.nodeId);
}

/**
 * 危机筹款计划：优先卖建材 → 秘晶 → 按低效到高效逐块抵押领地，凑够即止。
 */
export function buildCrisisLiquidationPlan(
  state: GameState,
  aiId: PlayerId,
  amountDue: number,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): CrisisLiquidationPlan {
  const player = state.players[aiId];
  if (!player) {
    return { canCover: false, sellTimber: 0, sellCrystal: 0, mortgageNodeIds: [], sellNodeIds: [] };
  }

  let cash = player.cash;
  let sellTimber = 0;
  let sellCrystal = 0;
  const mortgageNodeIds: NodeId[] = [];
  const sellNodeIds: NodeId[] = [];

  if (cash < amountDue && player.timber > 0 && state.marketPrices.timber > 0) {
    const needed = Math.ceil((amountDue - cash) / state.marketPrices.timber);
    sellTimber = Math.min(player.timber, needed);
    cash += sellTimber * state.marketPrices.timber;
  }

  if (cash < amountDue && player.crystal > 0 && state.marketPrices.crystal > 0) {
    const needed = Math.ceil((amountDue - cash) / state.marketPrices.crystal);
    sellCrystal = Math.min(player.crystal, needed);
    cash += sellCrystal * state.marketPrices.crystal;
  }

  const rankedUnmortgaged = rankLandsForMortgage(state, aiId, config, ctx, weights);
  if (cash < amountDue) {
    for (let i = 0; i < rankedUnmortgaged.length; i += 1) {
      if (cash >= amountDue) break;
      const nodeId = rankedUnmortgaged[i];
      if (!nodeId) continue;
      const node = state.nodes[nodeId];
      if (!node || node.mortgaged) continue;
      const val = calculateMortgageValue(
        TERRAIN_DEFINITIONS[node.terrain].basePrice,
        node.level,
        config,
      );
      mortgageNodeIds.push(nodeId);
      cash += val;
    }
  }

  // 若全部未抵押领地抵押完毕仍不足，按低效优先永久抛售领地（含已抵押领地补领差额）
  if (cash < amountDue) {
    const mortgagedSet = new Set<NodeId>(mortgageNodeIds);
    const alreadyMortgaged: NodeId[] = [];
    for (let i = 0; i < ctx.ownLandIds.length; i += 1) {
      const nid = ctx.ownLandIds[i];
      if (!nid) continue;
      const node = state.nodes[nid];
      if (node && node.mortgaged) {
        alreadyMortgaged.push(nid);
      }
    }
    alreadyMortgaged.sort(
      (a, b) =>
        evaluatePropertyEfficiency(state, a, aiId, config, ctx, weights) -
        evaluatePropertyEfficiency(state, b, aiId, config, ctx, weights),
    );
    const sellOrder = [...alreadyMortgaged, ...rankedUnmortgaged];
    for (let i = 0; i < sellOrder.length; i += 1) {
      if (cash >= amountDue) break;
      const nodeId = sellOrder[i];
      if (!nodeId) continue;
      const node = state.nodes[nodeId];
      if (!node) continue;
      const basePrice = TERRAIN_DEFINITIONS[node.terrain].basePrice;
      const fullOrDiffSell = calculatePropertySellValue(basePrice, node.level, node.mortgaged, config);
      if (mortgagedSet.has(nodeId)) {
        const prevMort = calculateMortgageValue(basePrice, node.level, config);
        const extra = fullOrDiffSell - prevMort;
        if (extra > 0) {
          mortgagedSet.delete(nodeId);
          sellNodeIds.push(nodeId);
          cash += extra;
        }
      } else if (fullOrDiffSell > 0) {
        sellNodeIds.push(nodeId);
        cash += fullOrDiffSell;
      }
    }
    const finalMortgages = mortgageNodeIds.filter((id) => mortgagedSet.has(id));
    return {
      canCover: cash >= amountDue,
      sellTimber,
      sellCrystal,
      mortgageNodeIds: finalMortgages,
      sellNodeIds,
    };
  }

  return {
    canCover: cash >= amountDue,
    sellTimber,
    sellCrystal,
    mortgageNodeIds,
    sellNodeIds,
  };
}

/**
 * 桥头局势感知动桥：识别断桥困杀领跑者/高印章对手，或架桥脱困/回港/连携。
 */
export function evaluateBridgeDecreeAction(
  state: GameState,
  aiId: PlayerId,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): { readonly bridgeId: BridgeId; readonly score: number } | null {
  const usability = evaluateItemUsability(state, aiId, 'bridge_decree', config);
  if (!usability.usable || !usability.bridgeOptions || usability.bridgeOptions.length === 0) {
    return null;
  }

  const player = state.players[aiId];
  if (!player) return null;

  const selfCompBefore = getConnectedComponent(config.map, player.position, state.bridges);
  const selfHarborBefore = ctx.distToHarbor.get(player.position);
  const hasTeleport = player.items.includes('quantum_teleport');
  const leylineBonus = player.relics.includes('leyline_core')
    ? config.balance.leylineCoreGold + config.balance.leylineCoreCrystal * state.marketPrices.crystal
    : 0;
  const activeBounty = getActiveBountyId(state, aiId);
  const bountyBonus = activeBounty === 'bounty_terraform_or_bridge' ? 240 : 0;

  const bonusScore = leylineBonus * 0.55 + bountyBonus;

  let bestBridgeId: BridgeId | null = null;
  let bestScore = -Infinity;

  for (let i = 0; i < usability.bridgeOptions.length; i += 1) {
    const opt = usability.bridgeOptions[i];
    if (!opt) continue;
    const nextOpen = !opt.isOpen;
    const nextBridges = { ...state.bridges, [opt.bridgeId]: nextOpen };
    const distHarborAfter = computeDistanceMap(config.map, ctx.startNodeId, nextBridges);
    const selfCompAfter = getConnectedComponent(config.map, player.position, nextBridges);
    const selfHarborAfter = distHarborAfter.get(player.position);

    const curNodeRt = state.nodes[player.position];
    const otherNodeRt = state.nodes[opt.otherNodeId];
    let tacticalScore = 0;

    if (!nextOpen) {
      // 考虑「断桥」：优先困杀领跑者 / 高印章对手，严禁自困
      if (selfHarborBefore !== undefined && selfHarborAfter === undefined && !hasTeleport) {
        tacticalScore -= 1400;
      } else if (selfCompAfter.size < selfCompBefore.size * 0.5 && !hasTeleport) {
        tacticalScore -= 600;
      }

      // 断桥若拆散己方跨桥连携则扣分
      if (
        curNodeRt?.ownerId === aiId &&
        !curNodeRt.mortgaged &&
        otherNodeRt?.ownerId === aiId &&
        !otherNodeRt.mortgaged
      ) {
        tacticalScore -= 220;
      }

      // 断桥若拆散敌方跨桥连携则加分
      if (
        curNodeRt?.ownerId &&
        curNodeRt.ownerId !== aiId &&
        otherNodeRt?.ownerId === curNodeRt.ownerId &&
        !curNodeRt.mortgaged &&
        !otherNodeRt.mortgaged
      ) {
        tacticalScore += 180 * weights.disruptionWeight;
      }

      for (let j = 0; j < ctx.aliveOpponents.length; j += 1) {
        const opp = ctx.aliveOpponents[j];
        if (!opp) continue;
        const oppBefore = ctx.distToHarbor.get(opp.position);
        const oppAfter = distHarborAfter.get(opp.position);
        const isLeader = opp.id === ctx.leaderId;
        const priority =
          (isLeader ? 1.35 : 1.0) +
          opp.stamps.length * 0.25 +
          (opp.cash >= state.options.cashGoal * 0.7 ? 0.5 : 0);

        if (oppBefore !== undefined && oppAfter === undefined) {
          // 彻底断掉对手回港通路！
          tacticalScore += 460 * priority * weights.disruptionWeight;
        } else if (oppBefore !== undefined && oppAfter !== undefined && oppAfter > oppBefore) {
          const addedSteps = oppAfter - oppBefore;
          if (addedSteps >= 2 && (opp.stamps.length >= 2 || isLeader)) {
            tacticalScore += addedSteps * 48 * priority * weights.disruptionWeight;
          }
        }
      }
    } else {
      // 考虑「架桥」：自身脱困 / 携章回港捷径 / 抢章 / 跨桥连携
      if (selfHarborBefore === undefined && selfHarborAfter !== undefined) {
        tacticalScore += 950;
      } else if (
        selfHarborBefore !== undefined &&
        selfHarborAfter !== undefined &&
        selfHarborAfter + 2 <= selfHarborBefore &&
        player.stamps.length >= 2
      ) {
        tacticalScore += (selfHarborBefore - selfHarborAfter) * 85 * weights.expeditionMobilityWeight;
      }

      const otherMeta = ctx.nodeMetaById.get(opt.otherNodeId);
      if (
        otherMeta &&
        otherMeta.islandId !== 'harbor' &&
        !player.stamps.includes(otherMeta.islandId) &&
        selfCompAfter.size > selfCompBefore.size
      ) {
        tacticalScore += 210 * weights.expeditionMobilityWeight;
      }

      if (
        curNodeRt?.ownerId === aiId &&
        !curNodeRt.mortgaged &&
        otherNodeRt?.ownerId === aiId &&
        !otherNodeRt.mortgaged
      ) {
        tacticalScore += 280 + (activeBounty === 'bounty_synergy_start' ? 220 : 0);
      }

      // 避免帮被困住的高印章领跑者解围
      for (let j = 0; j < ctx.aliveOpponents.length; j += 1) {
        const opp = ctx.aliveOpponents[j];
        if (!opp) continue;
        const oppBefore = ctx.distToHarbor.get(opp.position);
        const oppAfter = distHarborAfter.get(opp.position);
        if (oppBefore === undefined && oppAfter !== undefined && (opp.id === ctx.leaderId || opp.stamps.length >= 2)) {
          tacticalScore -= 360 * weights.disruptionWeight;
        }
      }
    }

    // 必须具备真实正向拓扑战术收益（tacticalScore >= 60），防止仅靠悬赏/地脉核加分触发盲目开关桥振荡
    if (tacticalScore < 60) {
      continue;
    }

    const totalScore = tacticalScore + bonusScore;
    if (totalScore > bestScore) {
      bestScore = totalScore;
      bestBridgeId = opt.bridgeId;
    }
  }

  if (!bestBridgeId || bestScore < 200) {
    return null;
  }
  return { bridgeId: bestBridgeId, score: bestScore };
}

/**
 * 脚下布防「绝对路障」（不拦放置者本人）：优先放己方高租地、咽喉或对手必经高流量格。
 */
export function shouldPlaceUnderfootBarricade(
  state: GameState,
  aiId: PlayerId,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): boolean {
  const usability = evaluateItemUsability(state, aiId, 'absolute_barricade', config);
  if (!usability.usable) return false;
  const player = state.players[aiId];
  if (!player) return false;

  const node = state.nodes[player.position];
  const meta = ctx.nodeMetaById.get(player.position);
  if (!node || !meta) return false;

  let score = 0;
  if (node.ownerId === aiId && !node.mortgaged) {
    const toll = calculateNodeToll(state, player.position, null, config).total;
    score += toll * 0.75 + (node.evolution === 'fortress' ? 180 : 0);
  }
  if (meta.isChokepoint) {
    score += 130 * weights.chokepointFortressWeight;
  }
  if ((ctx.degreeByNode.get(player.position) ?? 0) >= 3) {
    score += 65;
  }
  if (player.talents.includes('iron_defense')) {
    score += 130;
  }

  let nearbyOpponents = 0;
  for (let i = 0; i < ctx.aliveOpponents.length; i += 1) {
    const opp = ctx.aliveOpponents[i];
    if (!opp) continue;
    const dist = ctx.distFromSelf.get(opp.position);
    if (dist !== undefined && dist >= 1 && dist <= 6) {
      nearbyOpponents += 1;
      score += opp.id === ctx.leaderId ? 130 : 80;
    }
  }

  if (nearbyOpponents === 0 && !(node.ownerId === aiId && !node.mortgaged && node.level >= 2)) {
    return false;
  }

  return score * weights.disruptionWeight >= 220;
}

/**
 * 脚下部署「自动猜拳机器人」：优先布在咽喉/高流量岔路且有对手迫近的位置。
 */
export function shouldDeployUnderfootRpsRobot(
  state: GameState,
  aiId: PlayerId,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): boolean {
  const usability = evaluateItemUsability(state, aiId, 'rps_robot', config);
  if (!usability.usable) return false;
  const player = state.players[aiId];
  if (!player || player.cash < config.balance.rpsRobotPenaltyGold * 3) return false;

  const meta = ctx.nodeMetaById.get(player.position);
  if (!meta) return false;

  const degree = ctx.degreeByNode.get(player.position) ?? 0;
  if (degree <= 1) return false; // 死胡同不浪费机器人

  let score = 0;
  if (meta.isChokepoint) score += 140;
  if (degree >= 3) score += 90;

  let nearbyOpponents = 0;
  for (let i = 0; i < ctx.aliveOpponents.length; i += 1) {
    const opp = ctx.aliveOpponents[i];
    if (!opp) continue;
    const dist = ctx.distFromSelf.get(opp.position);
    if (dist !== undefined && dist >= 1 && dist <= 6) {
      nearbyOpponents += 1;
      score += opp.id === ctx.leaderId ? 140 : 85;
    }
  }

  if (nearbyOpponents === 0) return false;
  return score * weights.disruptionWeight >= 220;
}

/**
 * 评估脚下施放「地貌重塑卷」：腐蚀敌方高租非沼泽领地，或修复/升级自家低效地。
 */
export function shouldCastUnderfootTerraform(
  state: GameState,
  aiId: PlayerId,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): boolean {
  const usability = evaluateItemUsability(state, aiId, 'terraform_scroll', config);
  if (!usability.usable) return false;
  const player = state.players[aiId];
  if (!player) return false;
  const node = state.nodes[player.position];
  if (!node || !isBuyableTerrain(node.terrain)) return false;

  const hasLeyline = player.relics.includes('leyline_core');

  // 站在敌方高租/高等级非沼泽领地：果断腐蚀为沼泽！
  if (node.ownerId !== null && node.ownerId !== aiId && !node.mortgaged && node.terrain !== 'swamp') {
    const toll = ctx.enemyTollByNode.get(player.position) ?? 0;
    if (node.level >= 2 || node.evolution !== null || toll >= 220 || hasLeyline) {
      return true;
    }
  }

  // 站在自家被腐蚀的沼泽或低效林海且高等级：重塑为秘晶/金矿
  if (node.ownerId === aiId && !node.mortgaged) {
    if (node.terrain === 'swamp') return true;
    if (
      node.terrain === 'timber' &&
      (node.level >= 2 || (hasLeyline && weights.crystalTalentWeight >= 1.0))
    ) {
      return true;
    }
  }

  return false;
}

/**
 * 响应 TERRAFORM_CHOICE：严格排除当前地形，敌地腐蚀为 swamp，己地升级为 crystal / gold。
 */
export function chooseTerraformTerrain(
  state: GameState,
  aiId: PlayerId,
  nodeId: NodeId,
  weights: AiPersonalityWeights,
): TerraformTargetTerrain {
  const node = state.nodes[nodeId];
  const current = node?.terrain;
  const validTargets = TERRAFORM_TARGET_TERRAINS.filter((t) => t !== current);
  if (validTargets.length === 0) {
    return 'gold';
  }

  // 敌方领地：优先腐蚀为沼泽
  if (node && node.ownerId !== null && node.ownerId !== aiId) {
    if (validTargets.includes('swamp')) return 'swamp';
    if (validTargets.includes('timber')) return 'timber';
    return validTargets[0] ?? 'swamp';
  }

  // 己方/无主领地：优先秘晶或金矿
  const player = state.players[aiId];
  const wantCrystal =
    weights.crystalTalentWeight >= 1.1 || (player !== undefined && player.crystal < 4);
  if (wantCrystal && validTargets.includes('crystal')) return 'crystal';
  if (validTargets.includes('gold')) return 'gold';
  if (validTargets.includes('crystal')) return 'crystal';
  return validTargets[0] ?? 'gold';
}

/**
 * 量子传送石战略脱困与转场（仅 PRE_ROLL_ACTION 评估，严格经 computeTargetPreview 校验）：
 * - 受困孤岛或高租口袋阵时果断脱困；
 * - 手握 >= 3 枚印章且远离港湾时，优先传至近港己方地/设施（1–2 步内）以便下回合回港爆发清算，绝不误以为直传起锚港能清算印章；
 * - 可抢占未冷却秘宝圣坛时择优瞬移。
 */
export function evaluateQuantumTeleportAction(
  state: GameState,
  aiId: PlayerId,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
  precomputed1d6?: Expected1d6Evaluation,
): { readonly targetNodeId: NodeId; readonly score: number } | null {
  if (state.phase !== 'PRE_ROLL_ACTION') return null;
  const usability = evaluateItemUsability(state, aiId, 'quantum_teleport', config);
  if (!usability.usable) return null;
  const player = state.players[aiId];
  if (!player) return null;

  const preview = computeTargetPreview(state, aiId, 'quantum_teleport', config);
  const currentDistHarbor = ctx.distToHarbor.get(player.position);
  const isStranded = currentDistHarbor === undefined;
  const baseline1d6 = (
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
    )
  ).average;
  const inHighDanger = baseline1d6 < -180;
  const highStampsFarFromHarbor =
    player.stamps.length >= 3 && (currentDistHarbor === undefined || currentDistHarbor >= 4);

  let bestTarget: NodeId | null = null;
  let bestTargetScore = -Infinity;

  for (const [nodeId, evaluation] of Object.entries(preview)) {
    if (!evaluation.valid) continue;
    const rt = state.nodes[nodeId];
    if (!rt) continue;

    let targetScore = 0;
    const targetDistHarbor = ctx.distToHarbor.get(nodeId);

    if (rt.terrain === 'start') {
      // 重要规则：传送回起锚港只发 +240 金币 + 1 建材，不触发印章清算！
      const emergencySupply =
        config.balance.quantumTeleportHarborGold +
        config.balance.quantumTeleportHarborTimber * state.marketPrices.timber;
      targetScore = emergencySupply + (player.cash < weights.cashReserveFloor ? 180 : 30);
      // 若手握 >= 3 印章，直传港湾会错失清算，压低其优先级使其次于近港 1–2 步的停靠格
      if (player.stamps.length >= 3) {
        targetScore -= 140;
      }
    } else {
      // 严守冷却校验：evaluateLandingNode 对 cooldownRemaining > 0 返回负分
      targetScore = evaluateLandingNode(state, player, nodeId, 0, config, ctx, weights);
      if (highStampsFarFromHarbor && targetDistHarbor !== undefined && targetDistHarbor <= 3) {
        // 距离起锚港 1–3 步的己方领地或设施：下回合极高概率进港爆发清算！
        const proximityFactor = targetDistHarbor === 1 ? 0.55 : targetDistHarbor === 2 ? 0.42 : 0.25;
        targetScore +=
          ctx.harborPreview.totalEstimatedValue * proximityFactor * weights.expeditionMobilityWeight;
      }
      if (rt.terrain === 'relic' && rt.cooldownRemaining === 0 && player.relics.length < TOTAL_RELIC_COUNT) {
        targetScore += 180;
      }
    }

    // 脱困加权：不能跳进另一个孤岛
    if (targetDistHarbor === undefined) {
      targetScore -= 450;
    }

    if (targetScore > bestTargetScore) {
      bestTargetScore = targetScore;
      bestTarget = nodeId;
    }
  }

  if (!bestTarget) return null;

  const shouldTrigger =
    isStranded ||
    (inHighDanger && bestTargetScore > baseline1d6 + 180) ||
    (highStampsFarFromHarbor && bestTargetScore >= 420) ||
    bestTargetScore >= baseline1d6 + 460;

  if (!shouldTrigger) return null;
  return { targetNodeId: bestTarget, score: bestTargetScore };
}

/**
 * 判断是否应优先引爆「市场操盘书」（+70% 行情），须在黑市卖出前优先触发以避免先原价抛货耗尽额度。
 */
export function shouldActivateMarketManipulator(
  state: GameState,
  aiId: PlayerId,
  config: GameConfig,
  weights: AiPersonalityWeights,
): boolean {
  const player = state.players[aiId];
  if (!player) return false;
  if (!evaluateItemUsability(state, aiId, 'market_manipulator', config).usable) {
    return false;
  }
  const remTimber = getRemainingMarketSellLimit(state, aiId, 'timber', config);
  const remCrystal = getRemainingMarketSellLimit(state, aiId, 'crystal', config);
  const sellableTimber = Math.min(player.timber, remTimber);
  const sellableCrystal = Math.min(player.crystal, remCrystal);
  const sellableBaseVal =
    sellableTimber * state.marketBasePrices.timber +
    sellableCrystal * state.marketBasePrices.crystal;
  return sellableBaseVal >= Math.round(240 / Math.max(0.7, weights.marketArbitrageWeight));
}

/**
 * 评估攻防/经济类道具（减伤护盾、黑市掠夺蜂、市场操盘书、丰收大爆发）。
 */
export function evaluateUtilityItemAction(
  state: GameState,
  aiId: PlayerId,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): ItemId | null {
  const player = state.players[aiId];
  if (!player) return null;

  // 1. 减伤护盾：未满 3 层且无盾或场上存在 >= aiShieldAutoMinToll 的敌地时主动装备
  if (
    player.shieldStacks < MAX_SHIELD_STACKS &&
    evaluateItemUsability(state, aiId, 'damage_shield', config).usable
  ) {
    let hasDangerousToll = false;
    for (const toll of ctx.enemyTollByNode.values()) {
      if (toll >= config.balance.aiShieldAutoMinToll) {
        hasDangerousToll = true;
        break;
      }
    }
    if (player.shieldStacks === 0 || hasDangerousToll) {
      return 'damage_shield';
    }
  }

  // 2. 黑市掠夺蜂：锁定净现金最高对手，在其高现或冲线时打击
  if (evaluateItemUsability(state, aiId, 'plunder_drone', config).usable && ctx.leaderId) {
    const leader = state.players[ctx.leaderId];
    if (leader && !leader.bankrupt) {
      const leaderNearGoal = leader.cash >= state.options.cashGoal * 0.72;
      const highLoot = leader.cash >= Math.round(580 / Math.max(0.7, weights.disruptionWeight));
      if (leaderNearGoal || (highLoot && leader.shieldStacks === 0) || leader.cash >= 1600) {
        return 'plunder_drone';
      }
    }
  }

  // 3. 市场操盘书：持有足够库存且有剩余卖出额度时引爆 +70% 行情
  if (shouldActivateMarketManipulator(state, aiId, config, weights)) {
    return 'market_manipulator';
  }

  // 4. 丰收大爆发：高产期、有利天象或应急缺现时施放
  if (evaluateItemUsability(state, aiId, 'harvest_surge', config).usable) {
    const crisisFloor = getCrisisCashFloor(weights);
    const surgeValue =
      ctx.ownUnmortgagedCount > 0
        ? (ctx.ownBaseYieldGold +
            ctx.ownBaseYieldTimber * state.marketPrices.timber +
            ctx.ownBaseYieldCrystal * state.marketPrices.crystal) *
          config.balance.harvestSurgeMultiplier
        : config.balance.harvestSurgeFallbackGold +
          config.balance.harvestSurgeFallbackTimber * state.marketPrices.timber +
          config.balance.harvestSurgeFallbackCrystal * state.marketPrices.crystal;

    const goodWeather = state.weather === 'bountiful' || state.weather === 'crystal_tide';
    if (
      player.cash < crisisFloor ||
      surgeValue >= 460 ||
      (goodWeather && ctx.ownUnmortgagedCount >= 2 && surgeValue >= 320)
    ) {
      return 'harvest_surge';
    }
  }

  return null;
}

export function getCrisisCashFloor(weights: AiPersonalityWeights): number {
  return Math.max(120, Math.round(weights.cashReserveFloor * 0.6));
}

export function getBuyCashReserve(weights: AiPersonalityWeights): number {
  const crisisFloor = getCrisisCashFloor(weights);
  return Math.max(crisisFloor + 360, weights.cashReserveFloor + 260);
}

/**
 * 黑市套利与危机抛售（严格遵守 getRemainingMarketSellLimit 与买卖互斥迟滞区间，杜绝振荡）。
 */
export function evaluateMarketTradeAction(
  state: GameState,
  aiId: PlayerId,
  config: GameConfig,
  weights: AiPersonalityWeights,
): MarketTradeSuggestion | null {
  const player = state.players[aiId];
  if (!player) return null;

  const crisisFloor = getCrisisCashFloor(weights);
  const buyReserve = getBuyCashReserve(weights);
  const remTimber = getRemainingMarketSellLimit(state, aiId, 'timber', config);
  const remCrystal = getRemainingMarketSellLimit(state, aiId, 'crystal', config);

  const capSell = (owned: number, remaining: number, desired: number): number => {
    const safeRem = Number.isFinite(remaining) ? remaining : owned;
    return Math.max(0, Math.min(owned, safeRem, Math.trunc(desired)));
  };

  // A. 冲线变现：标准双轨模式下，若卖出资源可直接跨过净现金胜利线（含下回合远征税），立刻套现
  if (state.options.victoryMode === 'dual' && !state.options.endlessMode) {
    const taxBuffer = calculateExpeditionTax(state, aiId, config);
    const targetCash = state.options.cashGoal + taxBuffer;
    if (player.cash < targetCash) {
      const maxTimberQty = capSell(player.timber, remTimber, player.timber);
      const maxCrystalQty = capSell(player.crystal, remCrystal, player.crystal);
      const potential =
        player.cash +
        maxTimberQty * state.marketPrices.timber +
        maxCrystalQty * state.marketPrices.crystal;
      if (potential >= targetCash) {
        if (maxTimberQty > 0) {
          return { resource: 'timber', side: 'SELL', quantity: maxTimberQty };
        }
        if (maxCrystalQty > 0) {
          return { resource: 'crystal', side: 'SELL', quantity: maxCrystalQty };
        }
      }
    }
  }

  // B. 操盘期（+70% 溢价）集中出货
  if (state.marketSurgeTurnsRemaining > 0) {
    const keepTimber = weights.marketArbitrageWeight >= 1.3 ? 1 : 2;
    const sellTimberQty = capSell(player.timber, remTimber, Math.max(0, player.timber - keepTimber));
    if (sellTimberQty > 0) {
      return { resource: 'timber', side: 'SELL', quantity: sellTimberQty };
    }
    const keepCrystal = weights.crystalTalentWeight >= 1.4 ? 2 : 1;
    const sellCrystalQty = capSell(
      player.crystal,
      remCrystal,
      Math.max(0, player.crystal - keepCrystal),
    );
    if (sellCrystalQty > 0) {
      return { resource: 'crystal', side: 'SELL', quantity: sellCrystalQty };
    }
    return null; // 操盘溢价期间绝不买入
  }

  // C. 危机应急变现（现金低于 crisisFloor，目标拉回至 crisisFloor + 120，仍远低于 buyReserve）
  if (player.cash < crisisFloor) {
    const gap = crisisFloor + 120 - player.cash;
    if (player.timber > 0 && state.marketPrices.timber > 0) {
      const qty = capSell(player.timber, remTimber, Math.ceil(gap / state.marketPrices.timber));
      if (qty > 0) {
        return { resource: 'timber', side: 'SELL', quantity: qty };
      }
    }
    if (player.crystal > 0 && state.marketPrices.crystal > 0) {
      const qty = capSell(player.crystal, remCrystal, Math.ceil(gap / state.marketPrices.crystal));
      if (qty > 0) {
        return { resource: 'crystal', side: 'SELL', quantity: qty };
      }
    }
    return null;
  }

  // D. 常态高位套利卖出（与低吸阈值严格分离：timber >= 54 vs <= 36；crystal >= 108 vs <= 76）
  const timberSellThreshold = Math.max(52, Math.round(56 - (weights.marketArbitrageWeight - 1) * 4));
  const crystalSellThreshold = Math.max(
    104,
    Math.round(112 - (weights.marketArbitrageWeight - 1) * 8),
  );
  if (state.marketPrices.timber >= timberSellThreshold && player.timber > 4) {
    const qty = capSell(player.timber, remTimber, player.timber - 4);
    if (qty > 0) {
      return { resource: 'timber', side: 'SELL', quantity: qty };
    }
  }
  if (state.marketPrices.crystal >= crystalSellThreshold && player.crystal > 3) {
    const qty = capSell(player.crystal, remCrystal, player.crystal - 3);
    if (qty > 0) {
      return { resource: 'crystal', side: 'SELL', quantity: qty };
    }
  }

  // E. 常态低位吸筹买入（仅当现金充裕、未逼近现金冲线且价格处于低谷区间）
  const nearCashGoal =
    state.options.victoryMode === 'dual' &&
    !state.options.endlessMode &&
    player.cash >= state.options.cashGoal * 0.85;
  if (nearCashGoal || player.cash <= buyReserve) {
    return null;
  }

  const timberBuyThreshold = Math.min(38, Math.round(35 + (weights.marketArbitrageWeight - 1) * 3));
  const crystalBuyThreshold = Math.min(80, Math.round(75 + (weights.marketArbitrageWeight - 1) * 5));
  const timberCap = Math.round(5 + weights.marketArbitrageWeight * 2);
  const crystalCap = Math.round(3 + weights.crystalTalentWeight * 2);

  if (state.marketPrices.timber <= timberBuyThreshold && player.timber < timberCap) {
    const buyPrice = getMarketQuote(state, 'timber', config).buyPrice;
    const maxAffordable = Math.floor((player.cash - buyReserve) / Math.max(1, buyPrice));
    const qty = Math.min(timberCap - player.timber, maxAffordable, 3);
    if (qty >= 1) {
      return { resource: 'timber', side: 'BUY', quantity: qty };
    }
  }

  if (state.marketPrices.crystal <= crystalBuyThreshold && player.crystal < crystalCap) {
    const buyPrice = getMarketQuote(state, 'crystal', config).buyPrice;
    const maxAffordable = Math.floor((player.cash - buyReserve) / Math.max(1, buyPrice));
    const qty = Math.min(crystalCap - player.crystal, maxAffordable, 2);
    if (qty >= 1) {
      return { resource: 'crystal', side: 'BUY', quantity: qty };
    }
  }

  return null;
}

/**
 * 主动危机抵押：仅当现金低于 crisisFloor 且已无可变现物资/卖出额度时，抵押综合效率最低的领地。
 */
export function evaluateCrisisMortgageAction(
  state: GameState,
  aiId: PlayerId,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): NodeId | null {
  const player = state.players[aiId];
  if (!player) return null;
  const crisisFloor = getCrisisCashFloor(weights);
  if (player.cash >= crisisFloor) return null;

  // 若还能先在黑市卖物资，优先卖物资（已在优先级链前方处理）
  const ranked = rankLandsForMortgage(state, aiId, config, ctx, weights);
  return ranked[0] ?? null;
}

/**
 * 主动赎回：仅当现金大幅超过安全线（严格与 crisisFloor 隔离防振荡）时，优先赎回最高效核心地。
 */
export function evaluateRedeemAction(
  state: GameState,
  aiId: PlayerId,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): NodeId | null {
  const player = state.players[aiId];
  if (!player) return null;
  // 若已逼近或越过净现金胜利线，保留现金冲线而非花钱赎回抵押地
  if (
    state.options.victoryMode === 'dual' &&
    !state.options.endlessMode &&
    player.cash >= state.options.cashGoal * 0.85
  ) {
    return null;
  }
  const redeemReserve = Math.max(getBuyCashReserve(weights) + 160, weights.cashReserveFloor + 420);
  if (player.cash <= redeemReserve) return null;

  let bestNodeId: NodeId | null = null;
  let bestScore = -Infinity;

  for (let i = 0; i < ctx.ownLandIds.length; i += 1) {
    const nodeId = ctx.ownLandIds[i];
    if (!nodeId) continue;
    const node = state.nodes[nodeId];
    if (!node || !node.mortgaged) continue;
    const cost = calculateRedeemCost(TERRAIN_DEFINITIONS[node.terrain].basePrice, node.level, config);
    if (player.cash - cost < redeemReserve) continue;
    const meta = ctx.nodeMetaById.get(nodeId);
    const score =
      TERRAIN_DEFINITIONS[node.terrain].basePrice * node.level +
      (meta?.isChokepoint ? 250 * weights.chokepointFortressWeight : 0) +
      (node.evolution ? 600 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestNodeId = nodeId;
    }
  }
  return bestNodeId;
}

/**
 * 领主天赋解锁决策（严格经 evaluateTalentUnlock 校验秘晶与遗物前置，不消耗遗物）。
 */
export function evaluateTalentUnlockAction(
  state: GameState,
  aiId: PlayerId,
  weights: AiPersonalityWeights,
): TalentId | null {
  const player = state.players[aiId];
  if (!player) return null;

  let bestTalent: TalentId | null = null;
  let bestScore = -Infinity;

  for (const def of Object.values(TALENT_DEFINITIONS)) {
    const check = evaluateTalentUnlock(state, aiId, def.id);
    if (!check.canUnlock) continue;

    let branchBias = 1.0;
    if (def.branch === 'tycoon') {
      branchBias = 0.65 + 0.35 * weights.marketArbitrageWeight;
    } else if (def.branch === 'geomancer') {
      branchBias = 0.65 + 0.35 * weights.crystalTalentWeight;
    } else {
      branchBias = 0.65 + 0.35 * weights.disruptionWeight;
    }

    const score = (def.tier * 120 + 100) * branchBias * weights.crystalTalentWeight - def.crystalCost * 12;
    if (score > bestScore) {
      bestScore = score;
      bestTalent = def.id;
    }
  }

  return bestTalent;
}

/**
 * 消耗 1 张「远程敕建卷（evolution_blueprint）」对名下未抵押 Lv.1–Lv.3 领地发起远程升级或 Lv.4 进化决策。
 */
export function evaluateEvolutionBlueprintAction(
  state: GameState,
  aiId: PlayerId,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): NodeId | null {
  const player = state.players[aiId];
  if (
    !player ||
    player.bankrupt ||
    state.activePlayerId !== aiId ||
    state.pendingInteraction !== null ||
    (state.phase !== 'PRE_ROLL_ACTION' && state.phase !== 'POST_ROLL_ACTION') ||
    ctx.ownLandIds.length === 0 ||
    !player.items.includes('evolution_blueprint')
  ) {
    return null;
  }

  if (
    state.options.victoryMode === 'dual' &&
    !state.options.endlessMode &&
    player.cash >= state.options.cashGoal * 0.85
  ) {
    return null;
  }

  let bestNodeId: NodeId | null = null;
  let bestScore = -Infinity;

  for (let i = 0; i < ctx.ownLandIds.length; i += 1) {
    const nodeId = ctx.ownLandIds[i];
    if (!nodeId) continue;
    const node = state.nodes[nodeId];
    const meta = ctx.nodeMetaById.get(nodeId);
    if (!node || !meta || node.mortgaged || node.level < 1 || node.level >= 4) continue;

    const def = TERRAIN_DEFINITIONS[node.terrain];
    const cost = calculateUpgradeCost(def.basePrice, node.level, player, config);
    if (!cost) continue;
    if (
      player.cash - cost.gold < weights.cashReserveFloor ||
      player.timber < cost.timber ||
      player.crystal < cost.crystal
    ) {
      continue;
    }

    const synergy = countAdjacentOwnedFast(state, nodeId, aiId, ctx);
    const chokeBonus = meta.isChokepoint ? 220 * weights.chokepointFortressWeight : 0;
    const crystalBonus = def.baseCrystalYield > 0 ? 130 * weights.crystalTalentWeight : 0;
    const levelBonus = node.level === 3 ? 320 : node.level === 2 ? 120 : 0;
    const score =
      def.baseToll * 1.0 +
      def.baseGoldYield * 2.6 +
      synergy * 160 +
      chokeBonus +
      crystalBonus +
      levelBonus -
      cost.gold * 0.15;

    if (score > bestScore) {
      bestScore = score;
      bestNodeId = nodeId;
    }
  }

  return bestNodeId;
}

/**
 * 落点 TILE_ACTION 决策：BUY / FREE_UPGRADE / HOSTILE_BUYOUT / SKIP。
 */
export function decideTileAction(
  state: GameState,
  aiId: PlayerId,
  pending: Extract<PendingInteraction, { readonly kind: 'TILE_ACTION' }>,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): 'BUY' | 'HOSTILE_BUYOUT' | 'FREE_UPGRADE' | 'SKIP' {
  const player = state.players[aiId];
  const node = state.nodes[pending.nodeId];
  const meta = ctx.nodeMetaById.get(pending.nodeId);
  if (!player || !node || !meta || !isBuyableTerrain(node.terrain)) {
    return 'SKIP';
  }

  const def = TERRAIN_DEFINITIONS[node.terrain];
  const nearCashGoal =
    state.options.victoryMode === 'dual' &&
    !state.options.endlessMode &&
    player.cash >= state.options.cashGoal * 0.88;

  if (pending.actions.includes('BUY') && node.ownerId === null) {
    const price = calculateBuyPrice(def.basePrice, node.terrain, player);
    if (player.cash >= price && !nearCashGoal) {
      const earlyExpansion = ctx.ownUnmortgagedCount < 3;
      const adjOwned = countAdjacentOwnedFast(state, node.nodeId, aiId, ctx);
      const minKeep = earlyExpansion
        ? Math.min(80, weights.cashReserveFloor * 0.4)
        : adjOwned > 0 || meta.isChokepoint
          ? weights.cashReserveFloor * 0.65
          : weights.cashReserveFloor;
      if (player.cash - price >= minKeep) {
        return 'BUY';
      }
    }
  }

  if (pending.actions.includes('FREE_UPGRADE') && node.ownerId === aiId && !node.mortgaged && node.level < 4) {
    const cost = calculateUpgradeCost(def.basePrice, node.level, player, config);
    if (
      cost &&
      !nearCashGoal &&
      player.cash - cost.gold >= weights.cashReserveFloor * 0.7 &&
      player.timber >= cost.timber &&
      player.crystal >= cost.crystal
    ) {
      return 'FREE_UPGRADE';
    }
  }

  if (pending.actions.includes('HOSTILE_BUYOUT') && node.ownerId !== null && node.ownerId !== aiId) {
    const cost = calculateBuyoutCost(def.basePrice, node.level, player, config);
    if (
      !nearCashGoal &&
      player.cash - cost.gold >= weights.cashReserveFloor &&
      player.crystal >= cost.crystal
    ) {
      const isHighValue =
        cost.usesCoupon ||
        meta.isChokepoint ||
        node.level >= 2 ||
        node.evolution !== null ||
        node.ownerId === ctx.leaderId;
      if (isHighValue) {
        return 'HOSTILE_BUYOUT';
      }
    }
  }

  return 'SKIP';
}

export function decideFirstDiscoveryChoice(
  state: GameState,
  aiId: PlayerId,
  weights: AiPersonalityWeights,
): FirstDiscoveryRewardChoice {
  const player = state.players[aiId];
  if (!player) return 'GOLD';
  if (player.cash < weights.cashReserveFloor) return 'GOLD';
  const matVal =
    2 * state.marketPrices.timber +
    1 * state.marketPrices.crystal * weights.crystalTalentWeight;
  if (player.items.length >= MAX_INVENTORY_SIZE) {
    return matVal >= 120 ? 'MATERIALS' : 'GOLD';
  }
  return matVal >= 225 ? 'MATERIALS' : 'ITEM';
}

export function decidePortalChoice(
  state: GameState,
  aiId: PlayerId,
  pending: Extract<PendingInteraction, { readonly kind: 'PORTAL_CHOICE' }>,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): boolean {
  const player = state.players[aiId];
  if (!player) return false;
  const crystalReward = state.marketPrices.crystal * weights.crystalTalentWeight;
  const curLook = evaluateExpected1d6From(
    state,
    aiId,
    pending.nodeId,
    player.lastNodeId,
    config,
    ctx,
    weights,
    4,
  ).average;
  const targetLook = evaluateExpected1d6From(
    state,
    aiId,
    pending.targetNodeId,
    null,
    config,
    ctx,
    weights,
    4,
  ).average;

  const targetMeta = ctx.nodeMetaById.get(pending.targetNodeId);
  const uncollectedIslandBonus =
    targetMeta && targetMeta.islandId !== 'harbor' && !player.stamps.includes(targetMeta.islandId)
      ? 90 * weights.expeditionMobilityWeight
      : 0;

  return crystalReward + targetLook + uncollectedIslandBonus > curLook;
}

function scoreMysteryEffects(
  effects: readonly MysteryEffect[],
  state: GameState,
  player: PlayerState,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): number {
  let total = 0;
  for (let i = 0; i < effects.length; i += 1) {
    const eff = effects[i];
    if (!eff) continue;
    switch (eff.kind) {
      case 'grantGold':
        total += eff.amount;
        break;
      case 'grantTimber':
        total += eff.amount * state.marketPrices.timber;
        break;
      case 'grantCrystal':
        total += eff.amount * state.marketPrices.crystal * weights.crystalTalentWeight;
        break;
      case 'grantFixedItem':
        total +=
          player.items.length < MAX_INVENTORY_SIZE
            ? estimateItemValue(state, player, eff.itemId, config, ctx, weights)
            : 80;
        break;
      case 'grantRandomItem':
        total += eff.count * (player.items.length < MAX_INVENTORY_SIZE ? 230 : 80);
        break;
      case 'grantRandomRelic':
        total +=
          eff.count *
          (player.relics.length < TOTAL_RELIC_COUNT
            ? 520 * (0.65 + 0.35 * weights.crystalTalentWeight)
            : 350 + 3 * state.marketPrices.crystal);
        break;
      case 'loseGoldUpTo': {
        const loss = Math.min(player.cash, eff.amount);
        const riskFactor = player.cash - loss < weights.cashReserveFloor ? 1.5 : 1.15;
        total -= loss * riskFactor;
        break;
      }
      case 'gamble': {
        const s = scoreMysteryEffects(eff.success, state, player, config, ctx, weights);
        const f = scoreMysteryEffects(eff.failure, state, player, config, ctx, weights);
        total += eff.chance * s + (1 - eff.chance) * f;
        break;
      }
      case 'ifAffordable': {
        if (player.cash >= eff.goldCost) {
          total += -eff.goldCost + scoreMysteryEffects(eff.then, state, player, config, ctx, weights);
        } else {
          total += scoreMysteryEffects(eff.otherwise, state, player, config, ctx, weights);
        }
        break;
      }
    }
  }
  return total;
}

export function decideMysteryChoice(
  state: GameState,
  aiId: PlayerId,
  pending: Extract<PendingInteraction, { readonly kind: 'MYSTERY_CHOICE' }>,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): MysteryOptionChoice {
  const player = state.players[aiId];
  const eventDef = MYSTERY_EVENTS[pending.eventId];
  if (!player || !eventDef) return 'SAFE';
  const safeScore = scoreMysteryEffects(
    eventDef.choices.SAFE.effects,
    state,
    player,
    config,
    ctx,
    weights,
  );
  const riskyScore = scoreMysteryEffects(
    eventDef.choices.RISKY.effects,
    state,
    player,
    config,
    ctx,
    weights,
  );
  return riskyScore > safeScore ? 'RISKY' : 'SAFE';
}

export function decideBlackMarketStallAction(
  state: GameState,
  aiId: PlayerId,
  pending: Extract<PendingInteraction, { readonly kind: 'BLACK_MARKET_STALL' }>,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): BlackMarketStallAction {
  const player = state.players[aiId];
  if (!player) return { kind: 'SKIP' };

  // 背包已满 8/8：有钱抽盲盒或买展品都会被 reducer 拒绝，仅在现金不足盲盒价时白嫖保底 +1 建材，否则 SKIP
  if (player.items.length >= MAX_INVENTORY_SIZE) {
    if (player.cash < pending.blindBoxPrice) {
      return { kind: 'BLIND_BOX' };
    }
    return { kind: 'SKIP' };
  }

  let bestOfferIndex = -1;
  let bestOfferSurplus = 20;
  const minKeep = Math.min(weights.cashReserveFloor * 0.75, 160);

  for (let i = 0; i < pending.offerItemIds.length; i += 1) {
    const itemId = pending.offerItemIds[i];
    if (!itemId) continue;
    const price = getBlackMarketStallItemPrice(itemId, player, config);
    if (player.cash - price < minKeep) continue;
    const val = estimateItemValue(state, player, itemId, config, ctx, weights);
    const surplus = val - price;
    if (surplus > bestOfferSurplus) {
      bestOfferSurplus = surplus;
      bestOfferIndex = i;
    }
  }

  if (bestOfferIndex >= 0) {
    return { kind: 'BUY_OFFER', index: bestOfferIndex };
  }

  if (player.cash < pending.blindBoxPrice) {
    // 免费保底领 1 建材
    return { kind: 'BLIND_BOX' };
  }

  if (player.cash - pending.blindBoxPrice >= weights.cashReserveFloor) {
    return { kind: 'BLIND_BOX' };
  }

  return { kind: 'SKIP' };
}

export function decideLv4EvolutionBranch(
  state: GameState,
  nodeId: NodeId,
  _config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): EvolutionBranch {
  const node = state.nodes[nodeId];
  const meta = ctx.nodeMetaById.get(nodeId);
  if (!node || !meta) {
    return weights.fortressPreference >= 0.5 ? 'fortress' : 'wonder';
  }

  const adjSame =
    node.ownerId && !node.mortgaged ? countAdjacentOwnedFast(state, nodeId, node.ownerId, ctx) : 0;
  const degree = ctx.degreeByNode.get(nodeId) ?? 2;

  let fortressScore = weights.fortressPreference * 220;
  let wonderScore = (1 - weights.fortressPreference) * 220;

  if (meta.isChokepoint) fortressScore += 110 * weights.chokepointFortressWeight;
  if (degree >= 3) fortressScore += 55;
  fortressScore += adjSame * 45;

  if (node.terrain === 'compound' || node.terrain === 'crystal') {
    wonderScore += 105 * weights.crystalTalentWeight;
  } else if (node.terrain === 'gold') {
    wonderScore += 45;
  }

  return fortressScore >= wonderScore ? 'fortress' : 'wonder';
}

export function decideItemOverflowReplaceIndex(
  state: GameState,
  aiId: PlayerId,
  incomingItemId: ItemId,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): number | null {
  const player = state.players[aiId];
  if (!player || player.items.length === 0) return null;

  const incomingVal = estimateItemValue(state, player, incomingItemId, config, ctx, weights);
  let lowestIndex = -1;
  let lowestVal = Infinity;

  for (let i = 0; i < player.items.length; i += 1) {
    const id = player.items[i];
    if (!id) continue;
    const val = estimateItemValue(state, player, id, config, ctx, weights);
    if (val < lowestVal) {
      lowestVal = val;
      lowestIndex = i;
    }
  }

  // 仅当新道具明显优于背包中最弱道具 + 弃置折现 80 金币机会成本时才替换
  if (lowestIndex >= 0 && incomingVal > lowestVal + 85) {
    return lowestIndex;
  }
  return null;
}
