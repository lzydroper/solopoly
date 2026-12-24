import { MAX_INVENTORY_SIZE } from '../config/constants.ts';
import {
  BOUNTY_DEFINITIONS,
  BOUNTY_ORDER,
  isBuyableTerrain,
  ITEM_DEFINITIONS,
  TALENT_DEFINITIONS,
  TERRAIN_DEFINITIONS,
} from '../config/entities.ts';
import type { BountyId, ItemId, PlayerId, TalentId } from '../types/ids.ts';
import { err, ok, type GameError, type GameErrorCode, type Result } from '../types/result.ts';
import { calculateUpgradeCost, countAdjacentSameOwner } from './economy.ts';
import type { DomainEvent } from './events.ts';
import {
  FULL_INVENTORY_FALLBACK_GOLD,
  grantRandomItem,
  grantRandomRelic,
  withNode,
  withPlayer,
} from './settlement.ts';
import type { EvolutionBranch, GameConfig, GameState, PlayerState } from './state.ts';

export type BountyTriggerKind =
  | 'SYNERGY_CHECK'
  | 'HOSTILE_BUYOUT'
  | 'TERRAFORM_OR_BRIDGE'
  | 'LV4_EVOLUTION'
  | 'ELIMINATE_OPPONENT';

export interface TalentUnlockEvaluation {
  readonly canUnlock: boolean;
  readonly reasonCode?: GameErrorCode;
  readonly reasonParams?: Readonly<Record<string, string | number>>;
}

function failProg(
  code: GameErrorCode,
  params?: Readonly<Record<string, string | number>>,
): Result<never, GameError> {
  return err({ code, messageKey: code, params });
}

/**
 * 浮空黑市走私摊道具实际售价（黑市 VIP 天赋享 7 折）。
 */
export function getBlackMarketStallItemPrice(
  itemId: ItemId,
  player: PlayerState,
  config: GameConfig,
): number {
  const base = ITEM_DEFINITIONS[itemId].marketPrice;
  if (player.talents.includes('black_market_vip')) {
    return Math.round(base * config.balance.blackMarketVipDiscountFactor);
  }
  return base;
}

/**
 * 发放指定道具（若满包则折现 +80 金币，不打断当前流程）。
 */
function grantFixedItemOrFallback(
  state: GameState,
  playerId: PlayerId,
  itemId: ItemId,
  events: DomainEvent[],
): GameState {
  const player = state.players[playerId];
  if (!player) return state;
  if (player.items.length >= MAX_INVENTORY_SIZE) {
    events.push({ type: 'reward:granted', playerId, gold: FULL_INVENTORY_FALLBACK_GOLD });
    return withPlayer(state, playerId, (p) => ({
      ...p,
      cash: p.cash + FULL_INVENTORY_FALLBACK_GOLD,
    }));
  }
  events.push({ type: 'reward:granted', playerId, itemId });
  return withPlayer(state, playerId, (p) => ({
    ...p,
    items: [...p.items, itemId],
  }));
}

/**
 * 评估领主天赋在当前状态下是否可解锁。
 */
export function evaluateTalentUnlock(
  state: GameState,
  playerId: PlayerId,
  talentId: TalentId,
): TalentUnlockEvaluation {
  if (state.activePlayerId !== playerId) {
    return { canUnlock: false, reasonCode: 'INVALID_ACTOR' };
  }
  if (
    (state.phase !== 'PRE_ROLL_ACTION' && state.phase !== 'POST_ROLL_ACTION') ||
    state.pendingInteraction !== null
  ) {
    return { canUnlock: false, reasonCode: 'INVALID_PHASE' };
  }
  const player = state.players[playerId];
  if (!player || player.bankrupt) {
    return { canUnlock: false, reasonCode: 'INVALID_ACTOR' };
  }
  const def = TALENT_DEFINITIONS[talentId];
  if (!def) {
    return { canUnlock: false, reasonCode: 'INVALID_COMMAND' };
  }
  if (player.talents.includes(talentId)) {
    return { canUnlock: false, reasonCode: 'TALENT_ALREADY_UNLOCKED' };
  }
  if (def.prerequisite && !player.talents.includes(def.prerequisite)) {
    return { canUnlock: false, reasonCode: 'TALENT_PREREQUISITE_MISSING' };
  }
  if (player.relics.length < def.requiredRelics) {
    return {
      canUnlock: false,
      reasonCode: 'INSUFFICIENT_RELICS',
      reasonParams: { required: def.requiredRelics },
    };
  }
  if (player.crystal < def.crystalCost) {
    return {
      canUnlock: false,
      reasonCode: 'INSUFFICIENT_CRYSTAL',
      reasonParams: { shortfall: def.crystalCost - player.crystal },
    };
  }
  return { canUnlock: true };
}

/**
 * 解锁领主天赋（消耗秘晶，不消耗永久遗物；黑市 VIP 解锁立赠 1 张建桥/断桥令）。
 */
export function executeUnlockTalent(
  state: GameState,
  playerId: PlayerId,
  talentId: TalentId,
  events: DomainEvent[],
): Result<GameState, GameError> {
  const check = evaluateTalentUnlock(state, playerId, talentId);
  if (!check.canUnlock) {
    return failProg(check.reasonCode ?? 'INVALID_COMMAND', check.reasonParams);
  }
  const def = TALENT_DEFINITIONS[talentId];
  let next = withPlayer(state, playerId, (p) => ({
    ...p,
    crystal: p.crystal - def.crystalCost,
    talents: [...p.talents, talentId],
  }));
  events.push({
    type: 'talent:unlocked',
    playerId,
    talentId,
    crystalPaid: def.crystalCost,
  });

  if (talentId === 'black_market_vip') {
    next = grantFixedItemOrFallback(next, playerId, 'bridge_decree', events);
  }
  return ok(next);
}

/**
 * 获取玩家当前激活的悬赏环（若已完成全部 5 环或规则不允许，返回 null）。
 */
export function getActiveBountyId(state: GameState, playerId: PlayerId): BountyId | null {
  const player = state.players[playerId];
  if (!player || player.bankrupt) return null;
  if (state.options.bountiesEnabled === false) {
    return null;
  }
  if (state.options.ruleProfile === 'solo' && !player.isHuman) {
    return null;
  }
  const idx = player.completedBounties.length;
  return BOUNTY_ORDER[idx] ?? null;
}

function hasSynergyPair(state: GameState, playerId: PlayerId, config: GameConfig): boolean {
  for (const node of Object.values(state.nodes)) {
    if (node.ownerId === playerId && !node.mortgaged && isBuyableTerrain(node.terrain)) {
      if (countAdjacentSameOwner(state, node.nodeId, config) >= 1) {
        return true;
      }
    }
  }
  return false;
}

/**
 * 顺序检查并推进 5 环阶段悬赏链（严格按 1 -> 5 顺序解锁，不跳环）。
 */
export function checkAndAdvanceBounties(
  state: GameState,
  playerId: PlayerId,
  trigger: BountyTriggerKind,
  config: GameConfig,
  events: DomainEvent[],
): GameState {
  const activeId = getActiveBountyId(state, playerId);
  if (!activeId) return state;

  let matched = false;
  switch (activeId) {
    case 'bounty_synergy_start':
      matched =
        (trigger === 'SYNERGY_CHECK' ||
          trigger === 'HOSTILE_BUYOUT' ||
          trigger === 'TERRAFORM_OR_BRIDGE') &&
        hasSynergyPair(state, playerId, config);
      break;
    case 'bounty_hostile_buyout':
      matched = trigger === 'HOSTILE_BUYOUT';
      break;
    case 'bounty_terraform_or_bridge':
      matched = trigger === 'TERRAFORM_OR_BRIDGE';
      break;
    case 'bounty_lv4_evolution':
      matched = trigger === 'LV4_EVOLUTION';
      break;
    case 'bounty_eliminate_ai':
      matched = trigger === 'ELIMINATE_OPPONENT';
      break;
  }

  if (!matched) return state;

  const def = BOUNTY_DEFINITIONS[activeId];
  let next = withPlayer(state, playerId, (p) => ({
    ...p,
    completedBounties: [...p.completedBounties, activeId],
    cash: p.cash + def.rewardGold,
    crystal: p.crystal + def.rewardCrystal,
  }));

  events.push({
    type: 'bounty:completed',
    playerId,
    bountyId: activeId,
    order: def.order,
  });

  if (def.rewardGold > 0 || def.rewardCrystal > 0) {
    events.push({
      type: 'reward:granted',
      playerId,
      gold: def.rewardGold > 0 ? def.rewardGold : undefined,
      crystal: def.rewardCrystal > 0 ? def.rewardCrystal : undefined,
    });
  }

  for (let i = 0; i < def.rewardRandomItems; i += 1) {
    next = grantRandomItem(next, playerId, events, {
      promptOverflowForHuman: true,
      source: 'bounty',
      resumePhase: next.phase === 'PRE_ROLL_ACTION' ? 'PRE_ROLL_ACTION' : 'POST_ROLL_ACTION',
    });
  }
  for (let i = 0; i < def.rewardRandomRelics; i += 1) {
    next = grantRandomRelic(next, playerId, events);
  }

  return next;
}

/**
 * 遗物「地脉核心」被动：改地形或开关浮桥时立得 +260 金币与 +1 秘晶。
 */
export function applyLeylineCoreBonus(
  state: GameState,
  playerId: PlayerId,
  config: GameConfig,
  events: DomainEvent[],
): GameState {
  const player = state.players[playerId];
  if (!player || player.bankrupt || !player.relics.includes('leyline_core')) {
    return state;
  }
  const gold = config.balance.leylineCoreGold;
  const crystal = config.balance.leylineCoreCrystal;
  events.push({
    type: 'relic:triggered',
    playerId,
    relicId: 'leyline_core',
    gold,
    crystal,
  });
  events.push({
    type: 'reward:granted',
    playerId,
    gold,
    crystal,
  });
  return withPlayer(state, playerId, (p) => ({
    ...p,
    cash: p.cash + gold,
    crystal: p.crystal + crystal,
  }));
}

/**
 * 每第 5 回合开始时的周期性奖励触发：
 * - 遗物「次元百宝袋」：+1 随机道具
 * - 天赋「命运执掌」：+1 遥控骰子
 * - 每座未抵押 Lv.4「永动囤积奇观」：+1 随机道具
 */
export function applyPeriodicTurnTriggers(
  state: GameState,
  playerId: PlayerId,
  config: GameConfig,
  events: DomainEvent[],
): GameState {
  const interval = config.balance.periodicRewardIntervalTurns;
  if (interval <= 0 || state.turn < interval || state.turn % interval !== 0) {
    return state;
  }
  const player = state.players[playerId];
  if (!player || player.bankrupt) {
    return state;
  }

  let next = state;

  if (player.relics.includes('dimension_satchel')) {
    next = grantRandomItem(next, playerId, events);
    events.push({ type: 'relic:triggered', playerId, relicId: 'dimension_satchel' });
  }

  if (player.talents.includes('master_of_fate')) {
    next = grantFixedItemOrFallback(next, playerId, 'remote_dice', events);
  }

  let wonderCount = 0;
  for (const node of Object.values(next.nodes)) {
    if (
      node.ownerId === playerId &&
      !node.mortgaged &&
      node.level === 4 &&
      node.evolution === 'wonder'
    ) {
      wonderCount += 1;
    }
  }
  for (let i = 0; i < wonderCount; i += 1) {
    next = grantRandomItem(next, playerId, events);
  }

  return next;
}

/**
 * 结算 LV4_EVOLUTION 双分支进化弹窗（确认或取消）。
 * 远程进化由战术道具「敕建进化蓝图（evolution_blueprint）」触发，不占用每回合远程升级额度；
 * 若玩家取消远程进化，原样退还该蓝图。
 */
export function resolveLv4Evolution(
  state: GameState,
  actorId: PlayerId,
  branch: EvolutionBranch | null,
  cancel: boolean,
  config: GameConfig,
  events: DomainEvent[],
): Result<GameState, GameError> {
  const pending = state.pendingInteraction;
  if (!pending || pending.kind !== 'LV4_EVOLUTION' || pending.playerId !== actorId) {
    return failProg('NO_PENDING_INTERACTION');
  }

  if (cancel) {
    if (!pending.isRemote) {
      return ok({
        ...state,
        phase: 'LANDING_SETTLEMENT',
        pendingInteraction: {
          kind: 'TILE_ACTION',
          playerId: actorId,
          nodeId: pending.nodeId,
          actions: ['FREE_UPGRADE', 'SKIP'],
        },
      });
    }
    const refunded = withPlayer(
      {
        ...state,
        phase: state.phase === 'LANDING_SETTLEMENT' ? 'POST_ROLL_ACTION' : state.phase,
        pendingInteraction: null,
      },
      actorId,
      (p) => ({
        ...p,
        items: [...p.items, 'evolution_blueprint'],
      }),
    );
    return ok(refunded);
  }

  if (branch !== 'fortress' && branch !== 'wonder') {
    return failProg('INVALID_COMMAND');
  }

  const player = state.players[actorId];
  const node = state.nodes[pending.nodeId];
  if (!player || !node || node.ownerId !== actorId || node.mortgaged || node.level !== 3) {
    return failProg('INVALID_TARGET_NODE');
  }

  const cost = calculateUpgradeCost(
    TERRAIN_DEFINITIONS[node.terrain].basePrice,
    3,
    player,
    config,
  );
  if (!cost) {
    return failProg('INVALID_TARGET_NODE');
  }
  if (player.cash < cost.gold) {
    return failProg('INSUFFICIENT_CASH', { shortfall: cost.gold - player.cash });
  }
  if (player.timber < cost.timber) {
    return failProg('INSUFFICIENT_TIMBER', { shortfall: cost.timber - player.timber });
  }
  if (player.crystal < cost.crystal) {
    return failProg('INSUFFICIENT_CRYSTAL', { shortfall: cost.crystal - player.crystal });
  }

  let next: GameState = withPlayer(
    {
      ...state,
      pendingInteraction: null,
      phase: pending.isRemote && state.phase !== 'LANDING_SETTLEMENT' ? state.phase : 'POST_ROLL_ACTION',
    },
    actorId,
    (p) => ({
      ...p,
      cash: p.cash - cost.gold,
      timber: p.timber - cost.timber,
      crystal: p.crystal - cost.crystal,
    }),
  );

  next = withNode(next, pending.nodeId, (n) => ({
    ...n,
    level: 4,
    evolution: branch,
  }));

  events.push({
    type: 'property:evolved',
    playerId: actorId,
    nodeId: pending.nodeId,
    branch,
    isRemote: pending.isRemote,
    goldPaid: cost.gold,
    timberPaid: cost.timber,
    crystalPaid: cost.crystal,
  });

  next = checkAndAdvanceBounties(next, actorId, 'LV4_EVOLUTION', config, events);
  return ok(next);
}
