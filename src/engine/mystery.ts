import { MAX_INVENTORY_SIZE } from '../config/constants.ts';
import {
  ITEM_DEFINITIONS,
  MYSTERY_EVENTS,
  type MysteryEffect,
} from '../config/entities.ts';
import type { EventId, MysteryOptionChoice, PlayerId } from '../types/ids.ts';
import type { DomainEvent } from './events.ts';
import { nextFloat } from './rng.ts';
import {
  FULL_INVENTORY_FALLBACK_GOLD,
  grantRandomItem,
  grantRandomRelic,
  withPlayer,
} from './settlement.ts';
import type { GameState } from './state.ts';

function applyMysteryEffects(
  state: GameState,
  playerId: PlayerId,
  nodeId: string,
  effects: readonly MysteryEffect[],
  events: DomainEvent[],
): GameState {
  let next = state;
  for (const effect of effects) {
    next = applyMysteryEffect(next, playerId, nodeId, effect, events);
  }
  return next;
}

function applyMysteryEffect(
  state: GameState,
  playerId: PlayerId,
  nodeId: string,
  effect: MysteryEffect,
  events: DomainEvent[],
): GameState {
  switch (effect.kind) {
    case 'grantGold':
      events.push({ type: 'reward:granted', playerId, gold: effect.amount });
      return withPlayer(state, playerId, (player) => ({
        ...player,
        cash: player.cash + effect.amount,
      }));
    case 'grantTimber':
      events.push({ type: 'reward:granted', playerId, timber: effect.amount });
      return withPlayer(state, playerId, (player) => ({
        ...player,
        timber: player.timber + effect.amount,
      }));
    case 'grantCrystal':
      events.push({ type: 'reward:granted', playerId, crystal: effect.amount });
      return withPlayer(state, playerId, (player) => ({
        ...player,
        crystal: player.crystal + effect.amount,
      }));
    case 'grantFixedItem': {
      const player = state.players[playerId];
      if (!player) return state;
      if (player.items.length >= MAX_INVENTORY_SIZE) {
        if (player.isHuman && state.pendingInteraction === null) {
          return {
            ...state,
            phase: 'LANDING_SETTLEMENT',
            pendingInteraction: {
              kind: 'ITEM_OVERFLOW_CHOICE',
              playerId,
              incomingItemId: effect.itemId,
              source: 'mystery',
              resumePhase: 'POST_ROLL_ACTION',
            },
          };
        }
        events.push({
          type: 'reward:granted',
          playerId,
          gold: FULL_INVENTORY_FALLBACK_GOLD,
        });
        return withPlayer(state, playerId, (current) => ({
          ...current,
          cash: current.cash + FULL_INVENTORY_FALLBACK_GOLD,
        }));
      }
      events.push({ type: 'reward:granted', playerId, itemId: effect.itemId });
      return withPlayer(state, playerId, (current) => ({
        ...current,
        items: [...current.items, effect.itemId],
      }));
    }
    case 'grantRandomItem': {
      let next = state;
      for (let index = 0; index < effect.count; index += 1) {
        next = grantRandomItem(next, playerId, events, {
          promptOverflowForHuman: true,
          source: 'mystery',
          resumePhase: 'POST_ROLL_ACTION',
        });
      }
      return next;
    }
    case 'grantRandomRelic': {
      let next = state;
      for (let index = 0; index < effect.count; index += 1) {
        next = grantRandomRelic(next, playerId, events);
      }
      return next;
    }
    case 'loseGoldUpTo': {
      const player = state.players[playerId];
      if (!player) return state;
      const requested = Number.isFinite(effect.amount)
        ? Math.max(0, Math.floor(effect.amount))
        : 0;
      const goldLost = Math.min(player.cash, requested);
      events.push({ type: 'mystery:penalized', playerId, nodeId, goldLost });
      return withPlayer(state, playerId, (current) => ({
        ...current,
        cash: current.cash - goldLost,
      }));
    }
    case 'gamble': {
      const roll = nextFloat(state.rngState);
      const next = { ...state, rngState: roll.nextState };
      const branch = roll.value < effect.chance ? effect.success : effect.failure;
      return applyMysteryEffects(next, playerId, nodeId, branch, events);
    }
    case 'ifAffordable': {
      const player = state.players[playerId];
      if (!player) return state;
      if (player.cash >= effect.goldCost) {
        const paid = withPlayer(state, playerId, (current) => ({
          ...current,
          cash: current.cash - effect.goldCost,
        }));
        return applyMysteryEffects(paid, playerId, nodeId, effect.then, events);
      }
      return applyMysteryEffects(state, playerId, nodeId, effect.otherwise, events);
    }
  }
}

/**
 * 将事件选择应用到状态；调用方负责校验挂起交互与事件/选项存在性。
 * 纯函数，只消费 state.rngState；满包/满遗物的兜底继续沿用现有奖励 helper。
 */
export function resolveMysteryChoice(
  state: GameState,
  playerId: PlayerId,
  nodeId: string,
  eventId: EventId,
  choice: MysteryOptionChoice,
  events: DomainEvent[],
): GameState {
  const definition = MYSTERY_EVENTS[eventId];
  const choiceDefinition = definition?.choices[choice];
  if (!definition || !choiceDefinition || !state.players[playerId]) {
    return state;
  }
  return applyMysteryEffects(state, playerId, nodeId, choiceDefinition.effects, events);
}

function describeEffectList(effects: readonly MysteryEffect[]): string {
  return effects.map(describeEffect).join('，');
}

function describeEffect(effect: MysteryEffect): string {
  switch (effect.kind) {
    case 'grantGold':
      return `获得 ${effect.amount} 金币`;
    case 'grantTimber':
      return `获得 ${effect.amount} 建材`;
    case 'grantCrystal':
      return `获得 ${effect.amount} 秘晶`;
    case 'grantFixedItem':
      return `获得「${ITEM_DEFINITIONS[effect.itemId].name}」`;
    case 'grantRandomItem':
      return `获得 ${effect.count} 件随机道具`;
    case 'grantRandomRelic':
      return `获得 ${effect.count} 件随机遗物`;
    case 'loseGoldUpTo':
      return `损失至多 ${effect.amount} 金币`;
    case 'gamble':
      return `${Math.round(effect.chance * 100)}% 成功：${describeEffectList(effect.success)}；否则：${describeEffectList(effect.failure)}`;
    case 'ifAffordable':
      return `若金币至少 ${effect.goldCost}：支付 ${effect.goldCost} 金币并${describeEffectList(effect.then)}；否则${describeEffectList(effect.otherwise)}`;
  }
}

/**
 * UI 选项预览的唯一文案来源；金额/概率/道具名全部从事件配置动态生成。
 */
export function describeMysteryChoice(
  eventId: EventId,
  choice: MysteryOptionChoice,
): string {
  const definition = MYSTERY_EVENTS[eventId];
  const choiceDefinition = definition?.choices[choice];
  return choiceDefinition ? describeEffectList(choiceDefinition.effects) : '';
}
