import { COMMISSION_COST, DEFAULT_COMMISSION } from '../config/voyage.ts';
import { getAiPersonalityWeights } from '../config/aiProfiles.ts';
import type { GameCommand } from '../engine/commands.ts';
import type { GameConfig, GameState } from '../engine/state.ts';
import type { PlayerId } from '../types/ids.ts';
import {
  chooseBestJunctionOption,
  evaluateExpected1d6From,
  evaluateRemoteDiceChoice,
  shouldUseDoubleDice,
  type Expected1d6Evaluation,
} from './evaluator.ts';
import {
  buildCrisisLiquidationPlan,
  chooseTerraformTerrain,
  decideBlackMarketStallAction,
  decideFirstDiscoveryChoice,
  decideItemOverflowReplaceIndex,
  decideLv4EvolutionBranch,
  decideMysteryChoice,
  decidePortalChoice,
  decideTileAction,
  evaluateBridgeDecreeAction,
  evaluateCrisisMortgageAction,
  evaluateEvolutionBlueprintAction,
  evaluateMarketTradeAction,
  evaluateQuantumTeleportAction,
  evaluateRedeemAction,
  evaluateTalentUnlockAction,
  evaluateUtilityItemAction,
  shouldActivateMarketManipulator,
  shouldCastUnderfootTerraform,
  shouldDeployUnderfootRpsRobot,
  shouldPlaceUnderfootBarricade,
} from './tactics.ts';
import {
  type AiBoardContext,
  type AiPersonalityWeights,
  createAiBoardContext,
} from './types.ts';

function assertNever(value: never): never {
  throw new Error(`Unhandled pendingInteraction: ${JSON.stringify(value)}`);
}

function decideSharedFreeActions(
  state: GameState,
  aiId: PlayerId,
  clientSeq: number,
  config: GameConfig,
  ctx: AiBoardContext,
  weights: AiPersonalityWeights,
): GameCommand | null {
  // 0. 若持有市场操盘书且有可售高价值库存，先引爆 +70% 行情再出货，避免常态高抛提前耗尽限售额度
  if (shouldActivateMarketManipulator(state, aiId, config, weights)) {
    return {
      type: 'USE_ITEM',
      actorId: aiId,
      clientSeq,
      itemId: 'market_manipulator',
    };
  }

  // 1. 黑市套利 / 操盘出货 / 冲线变现 / 危机卖货（严格防振荡迟滞区间）
  const trade = evaluateMarketTradeAction(state, aiId, config, weights);
  if (trade) {
    return {
      type: 'TRADE_MARKET',
      actorId: aiId,
      clientSeq,
      resource: trade.resource,
      side: trade.side,
      quantity: trade.quantity,
    };
  }

  // 2. 现金严重吃紧且无货可卖时，按低效到高效主动抵押求生
  const crisisMortgageNodeId = evaluateCrisisMortgageAction(state, aiId, config, ctx, weights);
  if (crisisMortgageNodeId) {
    return {
      type: 'MORTGAGE_PROPERTY',
      actorId: aiId,
      clientSeq,
      nodeId: crisisMortgageNodeId,
    };
  }

  // 3. 攻防与经济道具（减伤护盾、黑市掠夺蜂、市场操盘书、丰收大爆发）
  const utilityItem = evaluateUtilityItemAction(state, aiId, config, ctx, weights);
  if (utilityItem) {
    return {
      type: 'USE_ITEM',
      actorId: aiId,
      clientSeq,
      itemId: utilityItem,
    };
  }

  // 4. 脚下空间改造与布防（桥头动桥、脚下地貌重塑、免自拦路障、自动猜拳机器人）
  const bridgeAction = evaluateBridgeDecreeAction(state, aiId, config, ctx, weights);
  if (bridgeAction) {
    return {
      type: 'USE_ITEM',
      actorId: aiId,
      clientSeq,
      itemId: 'bridge_decree',
      bridgeId: bridgeAction.bridgeId,
    };
  }

  if (shouldCastUnderfootTerraform(state, aiId, config, ctx, weights)) {
    return {
      type: 'USE_ITEM',
      actorId: aiId,
      clientSeq,
      itemId: 'terraform_scroll',
    };
  }

  if (shouldPlaceUnderfootBarricade(state, aiId, config, ctx, weights)) {
    return {
      type: 'USE_ITEM',
      actorId: aiId,
      clientSeq,
      itemId: 'absolute_barricade',
    };
  }

  if (shouldDeployUnderfootRpsRobot(state, aiId, config, ctx, weights)) {
    return {
      type: 'USE_ITEM',
      actorId: aiId,
      clientSeq,
      itemId: 'rps_robot',
    };
  }

  // 5. 领主天赋树解锁
  const talentId = evaluateTalentUnlockAction(state, aiId, weights);
  if (talentId) {
    return {
      type: 'UNLOCK_TALENT',
      actorId: aiId,
      clientSeq,
      talentId,
    };
  }

  // 6. 资金充裕时赎回高价值核心地
  const redeemNodeId = evaluateRedeemAction(state, aiId, config, ctx, weights);
  if (redeemNodeId) {
    return {
      type: 'REDEEM_PROPERTY',
      actorId: aiId,
      clientSeq,
      nodeId: redeemNodeId,
    };
  }

  // 7. 持有远程敕建卷时消耗 1 张，对名下高价值 Lv.1–Lv.3 领地发起远程升级或 Lv.4 进化
  const blueprintTargetId = evaluateEvolutionBlueprintAction(state, aiId, config, ctx, weights);
  if (blueprintTargetId) {
    return {
      type: 'USE_ITEM',
      actorId: aiId,
      clientSeq,
      itemId: 'evolution_blueprint',
      targetNodeId: blueprintTargetId,
    };
  }

  return null;
}

/**
 * 零暗箱作弊的前瞻智能 AI 决策统一入口。
 * 仅读取公共状态与自身私有状态，100% 遵循与人类对等的费用/冷却/背包/远程额度规则，
 * 单次决策严格控制在 < 3ms 且对任意合法状态均返回可执行 GameCommand。
 */
export function decideAiCommand(
  state: GameState,
  aiId: PlayerId,
  config: GameConfig,
  weights: AiPersonalityWeights = getAiPersonalityWeights(aiId),
  skipOptionalActions = false, // 可选操作预算耗尽时仍须完成挂起交互、掷骰和交棒
): GameCommand | null {
  if (state.phase === 'GAME_OVER') {
    return null;
  }

  const clientSeq = (state.lastSeqByPlayer[aiId] ?? 0) + 1;
  const pending = state.pendingInteraction;

  // 特殊处理 VICTORY_PROMPT：人类获胜时绝不越权抢关，仅在非人类获胜时由胜者或当前行动 AI 收尾
  if (pending && pending.kind === 'VICTORY_PROMPT') {
    if (state.players[pending.winnerId]?.isHuman) {
      return null;
    }
    if (aiId === pending.winnerId || aiId === state.activePlayerId) {
      return {
        type: 'RESOLVE_VICTORY_PROMPT',
        actorId: aiId,
        clientSeq,
        enterEndless: false,
      };
    }
    return null;
  }

  if (state.activePlayerId !== aiId) {
    return null;
  }
  const player = state.players[aiId];
  if (!player || player.bankrupt) {
    return null;
  }

  if (skipOptionalActions && !pending) {
    if (state.phase === 'PRE_ROLL_ACTION') return { type: 'ROLL_DICE', actorId: aiId, clientSeq };
    if (state.phase === 'POST_ROLL_ACTION') return { type: 'END_TURN', actorId: aiId, clientSeq };
  }

  const ctx = createAiBoardContext(state, aiId, config);

  // ── 穷尽处理全部 PendingInteraction 分支 ──
  if (pending !== null) {
    if (pending.playerId !== aiId) {
      return null;
    }
    switch (pending.kind) {
      case 'JUNCTION_CHOICE': {
        const nextNodeId = chooseBestJunctionOption(state, aiId, pending, config, ctx, weights);
        return {
          type: 'CHOOSE_JUNCTION',
          actorId: aiId,
          clientSeq,
          nextNodeId,
        };
      }
      case 'SHIELD_CHOICE': {
        const useShield =
          player.shieldStacks > 0 && pending.rawToll >= config.balance.aiShieldAutoMinToll;
        return {
          type: 'RESOLVE_SHIELD_CHOICE',
          actorId: aiId,
          clientSeq,
          useShield,
        };
      }
      case 'PORTAL_CHOICE': {
        const warp = decidePortalChoice(state, aiId, pending, config, ctx, weights);
        return {
          type: 'RESOLVE_PORTAL_CHOICE',
          actorId: aiId,
          clientSeq,
          warp,
        };
      }
      case 'MYSTERY_CHOICE': {
        const choice = decideMysteryChoice(state, aiId, pending, config, ctx, weights);
        return {
          type: 'RESOLVE_MYSTERY_CHOICE',
          actorId: aiId,
          clientSeq,
          choice,
        };
      }
      case 'BLACK_MARKET_STALL': {
        const action = decideBlackMarketStallAction(state, aiId, pending, config, ctx, weights);
        return {
          type: 'RESOLVE_BLACK_MARKET_STALL',
          actorId: aiId,
          clientSeq,
          action,
        };
      }
      case 'FIRST_DISCOVERY_CHOICE': {
        const choice = decideFirstDiscoveryChoice(state, aiId, weights);
        return {
          type: 'RESOLVE_FIRST_DISCOVERY',
          actorId: aiId,
          clientSeq,
          choice,
        };
      }
      case 'TERRAFORM_CHOICE': {
        const terrain = chooseTerraformTerrain(state, aiId, pending.nodeId, weights);
        return {
          type: 'RESOLVE_TERRAFORM_CHOICE',
          actorId: aiId,
          clientSeq,
          terrain,
        };
      }
      case 'ROBOT_DUEL':
        return {
          type: 'RESOLVE_ROBOT_DUEL',
          actorId: aiId,
          clientSeq,
        };
      case 'ITEM_OVERFLOW_CHOICE': {
        const replaceIndex = decideItemOverflowReplaceIndex(
          state,
          aiId,
          pending.incomingItemId,
          config,
          ctx,
          weights,
        );
        return {
          type: 'RESOLVE_ITEM_OVERFLOW',
          actorId: aiId,
          clientSeq,
          replaceIndex,
        };
      }
      case 'DEBT_LIQUIDATION': {
        const plan = buildCrisisLiquidationPlan(
          state,
          aiId,
          pending.amountDue,
          config,
          ctx,
          weights,
        );
        if (!plan.canCover) {
          return {
            type: 'RESOLVE_DEBT',
            actorId: aiId,
            clientSeq,
            sellTimber: 0,
            sellCrystal: 0,
            mortgageNodeIds: [],
            declareBankrupt: true,
          };
        }
        return {
          type: 'RESOLVE_DEBT',
          actorId: aiId,
          clientSeq,
          sellTimber: plan.sellTimber,
          sellCrystal: plan.sellCrystal,
          mortgageNodeIds: plan.mortgageNodeIds,
          sellNodeIds: plan.sellNodeIds,
        };
      }
      case 'TILE_ACTION': {
        const decision = decideTileAction(state, aiId, pending, config, ctx, weights);
        if (decision === 'BUY') {
          return {
            type: 'BUY_PROPERTY',
            actorId: aiId,
            clientSeq,
            nodeId: pending.nodeId,
          };
        }
        if (decision === 'HOSTILE_BUYOUT') {
          return {
            type: 'HOSTILE_BUYOUT',
            actorId: aiId,
            clientSeq,
            nodeId: pending.nodeId,
          };
        }
        if (decision === 'FREE_UPGRADE') {
          return {
            type: 'UPGRADE_PROPERTY',
            actorId: aiId,
            clientSeq,
            nodeId: pending.nodeId,
            isRemote: false,
          };
        }
        return {
          type: 'SKIP_TILE_ACTION',
          actorId: aiId,
          clientSeq,
        };
      }
      case 'LV4_EVOLUTION': {
        const branch = decideLv4EvolutionBranch(state, pending.nodeId, config, ctx, weights);
        return {
          type: 'RESOLVE_LV4_EVOLUTION',
          actorId: aiId,
          clientSeq,
          branch,
        };
      }
      default:
        return assertNever(pending);
    }
  }

  // ── 掷骰前自由行动阶段 ──
  if (state.phase === 'PRE_ROLL_ACTION') {
    const freeAction = decideSharedFreeActions(state, aiId, clientSeq, config, ctx, weights);
    if (freeAction) {
      return freeAction;
    }

    // 仅在持有委托所需印章、还能完成委托时选择，偏好不变则不占用一次可选操作。
    if (ctx.commissionMask && ctx.heldStamps && (ctx.heldStamps & ~ctx.commissionMask) === 0) {
      const nearVictory = state.options.victoryMode === 'dual' && !state.options.endlessMode &&
        player.cash + ctx.harborPreview.gold + COMMISSION_COST >= state.options.cashGoal;
      const reward = player.cash < 300 || nearVictory ? 'cash' :
        player.timber < 3 && player.crystal > 0 ? 'timber' : 'crystal';
      if ((player.commissionReward ?? DEFAULT_COMMISSION) !== reward) {
        return { type: 'SET_COMMISSION_REWARD', actorId: aiId, clientSeq, reward };
      }
    }

    // 同一决策内复用单次 1d6 全路径前瞻缓存，避免同时持有传送石/遥控骰/双倍骰时重复遍历
    let cached1d6: Expected1d6Evaluation | undefined;
    const getOrCompute1d6 = (): Expected1d6Evaluation => {
      if (!cached1d6) {
        cached1d6 = evaluateExpected1d6From(
          state,
          aiId,
          player.position,
          player.lastNodeId,
          config,
          ctx,
          weights,
          6,
        );
      }
      return cached1d6;
    };

    // 量子传送石脱困 / 携高印章转场近港 / 抢占未冷却秘宝圣坛
    if (player.items.includes('quantum_teleport')) {
      const teleport = evaluateQuantumTeleportAction(
        state,
        aiId,
        config,
        ctx,
        weights,
        getOrCompute1d6(),
      );
      if (teleport) {
        return {
          type: 'USE_ITEM',
          actorId: aiId,
          clientSeq,
          itemId: 'quantum_teleport',
          targetNodeId: teleport.targetNodeId,
        };
      }
    }

    // 遥控骰子 1–6 步穷举择优
    if (player.items.includes('remote_dice')) {
      const remoteDice = evaluateRemoteDiceChoice(
        state,
        aiId,
        config,
        ctx,
        weights,
        getOrCompute1d6(),
      );
      if (remoteDice) {
        return {
          type: 'USE_ITEM',
          actorId: aiId,
          clientSeq,
          itemId: 'remote_dice',
          diceValue: remoteDice.diceValue,
        };
      }
    }

    // 双倍充能骰 2d6 远征冲刺
    if (player.items.includes('double_dice') && shouldUseDoubleDice(state, aiId, config, ctx, weights, getOrCompute1d6())) {
      return {
        type: 'USE_ITEM',
        actorId: aiId,
        clientSeq,
        itemId: 'double_dice',
      };
    }

    return {
      type: 'ROLL_DICE',
      actorId: aiId,
      clientSeq,
    };
  }

  // ── 掷骰后收尾行动阶段 ──
  if (state.phase === 'POST_ROLL_ACTION') {
    const freeAction = decideSharedFreeActions(state, aiId, clientSeq, config, ctx, weights);
    if (freeAction) {
      return freeAction;
    }
    return {
      type: 'END_TURN',
      actorId: aiId,
      clientSeq,
    };
  }

  return null;
}
