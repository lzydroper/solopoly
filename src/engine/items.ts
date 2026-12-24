import { MAX_SHIELD_STACKS } from '../config/constants.ts';
import {
  isBuyableTerrain,
  isPublicFacilityTerrain,
  TERRAIN_DEFINITIONS,
} from '../config/entities.ts';
import type { BridgeId, ItemId, NodeId, PlayerId, TerrainId } from '../types/ids.ts';
import { err, ok, type GameError, type GameErrorCode, type Result } from '../types/result.ts';
import {
  activateMarketManipulator,
  calculateNodeYield,
  calculateUpgradeCost,
} from './economy.ts';
import type { DomainEvent } from './events.ts';
import { applyLeylineCoreBonus, checkAndAdvanceBounties } from './progression.ts';
import { nextInt } from './rng.ts';
import { advanceMovement, settleLanding, withNode, withPlayer } from './settlement.ts';
import { canPerformSideAction, type GameConfig, type GameState } from './state.ts';
import { getBridgesAtNode, isBridgeOpen } from './topology.ts';

export type TerraformTargetTerrain = 'gold' | 'timber' | 'crystal' | 'swamp';

export const TERRAFORM_TARGET_TERRAINS: readonly TerraformTargetTerrain[] = [
  'gold',
  'timber',
  'crystal',
  'swamp',
] as const;

export interface TargetNodeEvaluation {
  readonly nodeId: NodeId;
  readonly valid: boolean;
  readonly reasonKey?: string;
  readonly bridgeId?: BridgeId;
}

export interface BridgeTargetOption {
  readonly bridgeId: BridgeId;
  readonly otherNodeId: NodeId;
  readonly isOpen: boolean;
}

export interface ItemUsability {
  readonly usable: boolean;
  readonly requiresTargeting: boolean;
  readonly reasonCode?: GameErrorCode;
  readonly reasonParams?: Readonly<Record<string, string | number>>;
  readonly bridgeOptions?: readonly BridgeTargetOption[];
}

export interface UseItemPayload {
  readonly itemId: ItemId;
  readonly targetNodeId?: NodeId;
  readonly bridgeId?: BridgeId;
  readonly diceValue?: number;
}

function failItem(
  code: GameErrorCode,
  params?: Readonly<Record<string, string | number>>,
): Result<never, GameError> {
  return err({ code, messageKey: code, params });
}

export function removeOneItem(
  items: readonly ItemId[],
  itemId: ItemId,
): readonly ItemId[] | null {
  const index = items.indexOf(itemId);
  if (index < 0) {
    return null;
  }
  return [...items.slice(0, index), ...items.slice(index + 1)];
}

export function getBridgeOptionsAtNode(
  state: GameState,
  nodeId: NodeId,
  config: GameConfig,
): readonly BridgeTargetOption[] {
  const bridges = getBridgesAtNode(config.map, nodeId);
  return bridges.map((bridge) => ({
    bridgeId: bridge.id,
    otherNodeId: bridge.from === nodeId ? bridge.to : bridge.from,
    isOpen: isBridgeOpen(config.map, bridge.id, state.bridges),
  }));
}

/**
 * 纯函数目标预览（架构 N3）：供 S13 选目标态与规则校验共用，零框架/UI 依赖。
 */
export function computeTargetPreview(
  state: GameState,
  playerId: PlayerId,
  itemId: ItemId,
  config: GameConfig,
): Readonly<Record<NodeId, TargetNodeEvaluation>> {
  const player = state.players[playerId];
  if (!player) {
    return {};
  }

  const preview: Record<NodeId, TargetNodeEvaluation> = {};

  if (itemId === 'quantum_teleport') {
    for (const mapNode of config.map.nodes) {
      const runtime = state.nodes[mapNode.id];
      if (!runtime) continue;
      if (mapNode.id === player.position) {
        preview[mapNode.id] = {
          nodeId: mapNode.id,
          valid: false,
          reasonKey: 'same_node',
        };
        continue;
      }
      const isValid =
        runtime.ownerId === playerId ||
        isPublicFacilityTerrain(runtime.terrain) ||
        runtime.terrain === 'start';
      preview[mapNode.id] = isValid
        ? { nodeId: mapNode.id, valid: true }
        : { nodeId: mapNode.id, valid: false, reasonKey: 'not_owned_or_facility' };
    }
    return preview;
  }

  if (itemId === 'bridge_decree') {
    const bridgeOptions = getBridgeOptionsAtNode(state, player.position, config);
    const byOtherNode = new Map<NodeId, BridgeTargetOption>();
    for (const option of bridgeOptions) {
      byOtherNode.set(option.otherNodeId, option);
    }
    for (const mapNode of config.map.nodes) {
      const match = byOtherNode.get(mapNode.id);
      if (match) {
        preview[mapNode.id] = {
          nodeId: mapNode.id,
          valid: true,
          bridgeId: match.bridgeId,
        };
      } else {
        preview[mapNode.id] = {
          nodeId: mapNode.id,
          valid: false,
          reasonKey: 'not_adjacent_bridge',
        };
      }
    }
    return preview;
  }

  if (itemId === 'evolution_blueprint') {
    for (const mapNode of config.map.nodes) {
      const runtime = state.nodes[mapNode.id];
      if (!runtime) continue;
      if (
        runtime.ownerId !== playerId ||
        runtime.mortgaged ||
        runtime.level < 1 ||
        runtime.level >= 4 ||
        !isBuyableTerrain(runtime.terrain)
      ) {
        preview[mapNode.id] = {
          nodeId: mapNode.id,
          valid: false,
          reasonKey: 'not_upgradable_owned',
        };
        continue;
      }
      const cost = calculateUpgradeCost(
        TERRAIN_DEFINITIONS[runtime.terrain].basePrice,
        runtime.level,
        player,
        config,
      );
      const affordable =
        cost !== null &&
        player.cash >= cost.gold &&
        player.timber >= cost.timber &&
        player.crystal >= cost.crystal;
      preview[mapNode.id] = affordable
        ? { nodeId: mapNode.id, valid: true }
        : { nodeId: mapNode.id, valid: false, reasonKey: 'insufficient_resources' };
    }
    return preview;
  }

  return preview;
}

/**
 * 评估指定道具在当前状态下的可用性、禁用原因与是否需要进入 S13 选目标态。
 */
const PENDING_SAFE_SIDE_ITEMS: ReadonlySet<ItemId> = new Set([
  'market_manipulator',
  'harvest_surge',
  'plunder_drone',
  'damage_shield',
  'absolute_barricade',
  'bridge_decree',
  'rps_robot',
]);

export function evaluateItemUsability(
  state: GameState,
  playerId: PlayerId,
  itemId: ItemId,
  config: GameConfig,
): ItemUsability {
  if (state.activePlayerId !== playerId) {
    return { usable: false, requiresTargeting: false, reasonCode: 'INVALID_ACTOR' };
  }
  const player = state.players[playerId];
  if (!player || player.bankrupt) {
    return { usable: false, requiresTargeting: false, reasonCode: 'INVALID_ACTOR' };
  }
  if (state.pendingInteraction !== null) {
    if (!canPerformSideAction(state, playerId) || !PENDING_SAFE_SIDE_ITEMS.has(itemId)) {
      return { usable: false, requiresTargeting: false, reasonCode: 'INVALID_PHASE' };
    }
  } else {
    const isPreRoll = state.phase === 'PRE_ROLL_ACTION';
    const isActionPhase = isPreRoll || state.phase === 'POST_ROLL_ACTION';

    if (itemId === 'remote_dice' || itemId === 'double_dice') {
      if (!isPreRoll) {
        return { usable: false, requiresTargeting: false, reasonCode: 'INVALID_PHASE' };
      }
    } else if (!isActionPhase) {
      return { usable: false, requiresTargeting: false, reasonCode: 'INVALID_PHASE' };
    }
  }

  // Story 2.1 AC #3：市场操盘书校验优先级固定为 阶段/挂起 -> 是否已生效 -> 是否持有
  if (itemId === 'market_manipulator' && state.marketSurgeTurnsRemaining > 0) {
    return {
      usable: false,
      requiresTargeting: false,
      reasonCode: 'ITEM_ALREADY_ACTIVE',
      reasonParams: { turns: state.marketSurgeTurnsRemaining },
    };
  }

  if (!player.items.includes(itemId)) {
    return { usable: false, requiresTargeting: false, reasonCode: 'ITEM_NOT_OWNED' };
  }
  if (itemId === 'buyout_coupon') {
    return { usable: false, requiresTargeting: false, reasonCode: 'PASSIVE_ITEM_AUTO_APPLIED' };
  }
  if (itemId === 'remote_dice' || itemId === 'double_dice') {
    return { usable: true, requiresTargeting: false };
  }

  const currentNode = state.nodes[player.position];

  switch (itemId) {
    case 'quantum_teleport': {
      const preview = computeTargetPreview(state, playerId, 'quantum_teleport', config);
      const hasAny = Object.values(preview).some((item) => item.valid);
      if (!hasAny) {
        return { usable: false, requiresTargeting: false, reasonCode: 'NO_VALID_TARGET' };
      }
      return { usable: true, requiresTargeting: true };
    }
    case 'absolute_barricade': {
      if (!currentNode || currentNode.barricadeOwnerId !== null) {
        return { usable: false, requiresTargeting: false, reasonCode: 'BARRICADE_ALREADY_EXISTS' };
      }
      return { usable: true, requiresTargeting: false };
    }
    case 'bridge_decree': {
      const bridgeOptions = getBridgeOptionsAtNode(state, player.position, config);
      if (bridgeOptions.length === 0) {
        return { usable: false, requiresTargeting: false, reasonCode: 'NOT_BRIDGE_HEAD' };
      }
      return {
        usable: true,
        requiresTargeting: bridgeOptions.length >= 2,
        bridgeOptions,
      };
    }
    case 'terraform_scroll': {
      if (!currentNode || !isBuyableTerrain(currentNode.terrain)) {
        return { usable: false, requiresTargeting: false, reasonCode: 'TERRAFORM_INVALID_NODE' };
      }
      return { usable: true, requiresTargeting: false };
    }
    case 'rps_robot': {
      if (!currentNode || currentNode.rpsRobotPool !== null) {
        return { usable: false, requiresTargeting: false, reasonCode: 'ROBOT_ALREADY_EXISTS' };
      }
      return { usable: true, requiresTargeting: false };
    }
    case 'plunder_drone': {
      const hasOpponent = state.playerOrder.some((id) => {
        if (id === playerId) return false;
        const candidate = state.players[id];
        return candidate !== undefined && !candidate.bankrupt;
      });
      if (!hasOpponent) {
        return { usable: false, requiresTargeting: false, reasonCode: 'NO_VALID_TARGET' };
      }
      return { usable: true, requiresTargeting: false };
    }
    case 'damage_shield': {
      if (player.shieldStacks >= MAX_SHIELD_STACKS) {
        return {
          usable: false,
          requiresTargeting: false,
          reasonCode: 'SHIELD_MAX_STACKED',
          reasonParams: { limit: MAX_SHIELD_STACKS },
        };
      }
      return { usable: true, requiresTargeting: false };
    }
    case 'market_manipulator': {
      if (state.marketSurgeTurnsRemaining > 0) {
        return {
          usable: false,
          requiresTargeting: false,
          reasonCode: 'ITEM_ALREADY_ACTIVE',
          reasonParams: { turns: state.marketSurgeTurnsRemaining },
        };
      }
      return { usable: true, requiresTargeting: false };
    }
    case 'harvest_surge':
      return { usable: true, requiresTargeting: false };
    case 'evolution_blueprint': {
      const preview = computeTargetPreview(state, playerId, 'evolution_blueprint', config);
      const hasAny = Object.values(preview).some((item) => item.valid);
      if (!hasAny) {
        return { usable: false, requiresTargeting: false, reasonCode: 'NO_VALID_TARGET' };
      }
      return { usable: true, requiresTargeting: true };
    }
  }
}

function consumeItem(state: GameState, playerId: PlayerId, itemId: ItemId): GameState | null {
  const player = state.players[playerId];
  if (!player) return null;
  const nextItems = removeOneItem(player.items, itemId);
  if (!nextItems) return null;
  return withPlayer(state, playerId, (p) => ({ ...p, items: nextItems }));
}

export function executeUseItem(
  state: GameState,
  actorId: PlayerId,
  payload: UseItemPayload,
  config: GameConfig,
  events: DomainEvent[],
): Result<GameState, GameError> {
  const usability = evaluateItemUsability(state, actorId, payload.itemId, config);
  if (!usability.usable) {
    return failItem(usability.reasonCode ?? 'INVALID_COMMAND', usability.reasonParams);
  }

  const player = state.players[actorId];
  if (!player) {
    return failItem('INVALID_ACTOR');
  }

  switch (payload.itemId) {
    case 'remote_dice': {
      const steps = payload.diceValue;
      if (steps === undefined || !Number.isInteger(steps) || steps < 1 || steps > 6) {
        return failItem('INVALID_COMMAND');
      }
      const consumed = consumeItem(state, actorId, 'remote_dice');
      if (!consumed) return failItem('ITEM_NOT_OWNED');
      events.push({ type: 'item:used', playerId: actorId, itemId: 'remote_dice' });
      events.push({
        type: 'dice:rolled',
        playerId: actorId,
        values: [steps],
        total: steps,
      });
      const reset = withPlayer(consumed, actorId, (p) => ({
        ...p,
        robotReversalsThisMove: 0,
        activeMoveStepGoldBonus: 0,
        forcedNextNodeId: null,
      }));
      return ok(advanceMovement(reset, actorId, steps, config, events));
    }

    case 'double_dice': {
      const consumed = consumeItem(state, actorId, 'double_dice');
      if (!consumed) return failItem('ITEM_NOT_OWNED');
      const d1 = nextInt(consumed.rngState, 1, 6);
      const d2 = nextInt(d1.nextState, 1, 6);
      const total = d1.value + d2.value;
      events.push({ type: 'item:used', playerId: actorId, itemId: 'double_dice' });
      events.push({
        type: 'dice:rolled',
        playerId: actorId,
        values: [d1.value, d2.value],
        total,
      });
      const prepared = withPlayer({ ...consumed, rngState: d2.nextState }, actorId, (p) => ({
        ...p,
        robotReversalsThisMove: 0,
        activeMoveStepGoldBonus: config.balance.doubleDiceStepGold,
        forcedNextNodeId: null,
      }));
      return ok(advanceMovement(prepared, actorId, total, config, events));
    }

    case 'quantum_teleport': {
      const targetNodeId = payload.targetNodeId;
      if (!targetNodeId) {
        return failItem('INVALID_TARGET_NODE');
      }
      const preview = computeTargetPreview(state, actorId, 'quantum_teleport', config);
      if (!preview[targetNodeId]?.valid) {
        return failItem('INVALID_TARGET_NODE');
      }
      const targetNode = state.nodes[targetNodeId];
      if (!targetNode) {
        return failItem('INVALID_TARGET_NODE');
      }
      const consumed = consumeItem(state, actorId, 'quantum_teleport');
      if (!consumed) return failItem('ITEM_NOT_OWNED');

      const fromNodeId = player.position;
      const isHarbor = targetNode.terrain === 'start';
      let next = withPlayer(consumed, actorId, (p) => ({
        ...p,
        position: targetNodeId,
        lastNodeId: null,
        forcedNextNodeId: null,
      }));
      events.push({
        type: 'item:used',
        playerId: actorId,
        itemId: 'quantum_teleport',
        targetNodeId,
      });
      events.push({
        type: 'teleport:warped',
        playerId: actorId,
        fromNodeId,
        toNodeId: targetNodeId,
        harborEmergencySupply: isHarbor,
      });

      if (isHarbor) {
        // 量子传送石回港仅发紧急补给，严禁触发印章清算；使用传送石视为完成本回合位移，统一进入 POST_ROLL_ACTION
        const gold = config.balance.quantumTeleportHarborGold;
        const timber = config.balance.quantumTeleportHarborTimber;
        next = withPlayer(next, actorId, (p) => ({
          ...p,
          cash: p.cash + gold,
          timber: p.timber + timber,
        }));
        events.push({ type: 'reward:granted', playerId: actorId, gold, timber });
        return ok({ ...next, phase: 'POST_ROLL_ACTION' });
      }

      // 传送至己方领地或公共设施：严格遵循设施冷却与落点结算，统一消耗本回合移动阶段
      return ok(settleLanding(next, actorId, config, events));
    }

    case 'absolute_barricade': {
      const consumed = consumeItem(state, actorId, 'absolute_barricade');
      if (!consumed) return failItem('ITEM_NOT_OWNED');
      const nodeId = player.position;
      const next = withNode(consumed, nodeId, (n) => ({
        ...n,
        barricadeOwnerId: actorId,
      }));
      events.push({
        type: 'item:used',
        playerId: actorId,
        itemId: 'absolute_barricade',
        targetNodeId: nodeId,
      });
      events.push({ type: 'barricade:placed', playerId: actorId, nodeId });
      return ok(next);
    }

    case 'bridge_decree': {
      const options = usability.bridgeOptions ?? [];
      let chosenBridgeId: BridgeId | undefined = payload.bridgeId;
      if (!chosenBridgeId && payload.targetNodeId) {
        chosenBridgeId = options.find((opt) => opt.otherNodeId === payload.targetNodeId)?.bridgeId;
      }
      if (!chosenBridgeId && options.length === 1) {
        chosenBridgeId = options[0]?.bridgeId;
      }
      const matched = options.find((opt) => opt.bridgeId === chosenBridgeId);
      if (!matched) {
        return failItem('INVALID_TARGET_NODE');
      }
      const consumed = consumeItem(state, actorId, 'bridge_decree');
      if (!consumed) return failItem('ITEM_NOT_OWNED');
      const nextOpen = !matched.isOpen;
      const next: GameState = {
        ...consumed,
        bridges: {
          ...consumed.bridges,
          [matched.bridgeId]: nextOpen,
        },
      };
      events.push({
        type: 'item:used',
        playerId: actorId,
        itemId: 'bridge_decree',
        bridgeId: matched.bridgeId,
      });
      events.push({
        type: 'bridge:toggled',
        playerId: actorId,
        bridgeId: matched.bridgeId,
        isOpen: nextOpen,
      });
      let finalState = applyLeylineCoreBonus(next, actorId, config, events);
      finalState = checkAndAdvanceBounties(
        finalState,
        actorId,
        'TERRAFORM_OR_BRIDGE',
        config,
        events,
      );
      return ok(finalState);
    }

    case 'terraform_scroll': {
      const consumed = consumeItem(state, actorId, 'terraform_scroll');
      if (!consumed) return failItem('ITEM_NOT_OWNED');
      const nodeId = player.position;
      events.push({
        type: 'item:used',
        playerId: actorId,
        itemId: 'terraform_scroll',
        targetNodeId: nodeId,
      });
      return ok({
        ...consumed,
        pendingInteraction: {
          kind: 'TERRAFORM_CHOICE',
          playerId: actorId,
          nodeId,
        },
      });
    }

    case 'rps_robot': {
      const consumed = consumeItem(state, actorId, 'rps_robot');
      if (!consumed) return failItem('ITEM_NOT_OWNED');
      const nodeId = player.position;
      const next = withNode(consumed, nodeId, (n) => ({
        ...n,
        rpsRobotPool: 0,
      }));
      events.push({
        type: 'item:used',
        playerId: actorId,
        itemId: 'rps_robot',
        targetNodeId: nodeId,
      });
      events.push({ type: 'robot:deployed', playerId: actorId, nodeId });
      return ok(next);
    }

    case 'plunder_drone': {
      let targetId: PlayerId | null = null;
      let highestCash = -Infinity;
      for (const candidateId of state.playerOrder) {
        if (candidateId === actorId) continue;
        const candidate = state.players[candidateId];
        if (!candidate || candidate.bankrupt) continue;
        if (candidate.cash > highestCash) {
          highestCash = candidate.cash;
          targetId = candidateId;
        }
      }
      if (!targetId) {
        return failItem('NO_VALID_TARGET');
      }
      const target = state.players[targetId];
      if (!target) {
        return failItem('NO_VALID_TARGET');
      }
      const consumed = consumeItem(state, actorId, 'plunder_drone');
      if (!consumed) return failItem('ITEM_NOT_OWNED');
      events.push({ type: 'item:used', playerId: actorId, itemId: 'plunder_drone' });

      if (target.shieldStacks > 0) {
        const next = withPlayer(consumed, targetId, (p) => ({
          ...p,
          shieldStacks: Math.max(0, p.shieldStacks - 1),
        }));
        events.push({
          type: 'plunder:blockedByShield',
          attackerId: actorId,
          targetId,
        });
        return ok(next);
      }

      const goldStolen = Math.max(
        0,
        Math.floor(target.cash * config.balance.plunderDroneCashRatio),
      );
      const timberStolen = Math.min(target.timber, config.balance.plunderDroneTimber);
      const crystalStolen = Math.min(target.crystal, config.balance.plunderDroneCrystal);

      let next = withPlayer(consumed, targetId, (p) => ({
        ...p,
        cash: p.cash - goldStolen,
        timber: p.timber - timberStolen,
        crystal: p.crystal - crystalStolen,
      }));
      next = withPlayer(next, actorId, (p) => ({
        ...p,
        cash: p.cash + goldStolen,
        timber: p.timber + timberStolen,
        crystal: p.crystal + crystalStolen,
      }));
      events.push({
        type: 'plunder:executed',
        attackerId: actorId,
        targetId,
        goldStolen,
        timberStolen,
        crystalStolen,
      });
      return ok(next);
    }

    case 'damage_shield': {
      const consumed = consumeItem(state, actorId, 'damage_shield');
      if (!consumed) return failItem('ITEM_NOT_OWNED');
      const nextStacks = Math.min(MAX_SHIELD_STACKS, player.shieldStacks + 1);
      const next = withPlayer(consumed, actorId, (p) => ({
        ...p,
        shieldStacks: nextStacks,
      }));
      events.push({ type: 'item:used', playerId: actorId, itemId: 'damage_shield' });
      events.push({ type: 'shield:stacked', playerId: actorId, stacks: nextStacks });
      return ok(next);
    }

    case 'market_manipulator': {
      const next = activateMarketManipulator(state, actorId, config, events);
      events.push({ type: 'item:used', playerId: actorId, itemId: 'market_manipulator' });
      return ok(next);
    }

    case 'harvest_surge': {
      const consumed = consumeItem(state, actorId, 'harvest_surge');
      if (!consumed) return failItem('ITEM_NOT_OWNED');
      events.push({ type: 'item:used', playerId: actorId, itemId: 'harvest_surge' });

      let ownedCount = 0;
      let totalGold = 0;
      let totalTimber = 0;
      let totalCrystal = 0;

      for (const node of Object.values(consumed.nodes)) {
        if (node.ownerId === actorId && !node.mortgaged && isBuyableTerrain(node.terrain)) {
          ownedCount += 1;
          const y = calculateNodeYield(consumed, node.nodeId, config);
          totalGold += y.gold;
          totalTimber += y.timber;
          totalCrystal += y.crystal;
        }
      }

      const usedFallback = ownedCount === 0;
      const mul = config.balance.harvestSurgeMultiplier;
      const goldEarned = usedFallback
        ? config.balance.harvestSurgeFallbackGold
        : Math.round(totalGold * mul);
      const timberEarned = usedFallback
        ? config.balance.harvestSurgeFallbackTimber
        : Math.round(totalTimber * mul);
      const crystalEarned = usedFallback
        ? config.balance.harvestSurgeFallbackCrystal
        : Math.round(totalCrystal * mul);

      const next = withPlayer(consumed, actorId, (p) => ({
        ...p,
        cash: p.cash + goldEarned,
        timber: p.timber + timberEarned,
        crystal: p.crystal + crystalEarned,
      }));
      events.push({
        type: 'harvest:surged',
        playerId: actorId,
        goldEarned,
        timberEarned,
        crystalEarned,
        usedFallback,
      });
      events.push({
        type: 'reward:granted',
        playerId: actorId,
        gold: goldEarned,
        timber: timberEarned,
        crystal: crystalEarned,
      });
      return ok(next);
    }

    case 'evolution_blueprint': {
      const targetNodeId = payload.targetNodeId;
      if (!targetNodeId) {
        return failItem('INVALID_TARGET_NODE');
      }
      const targetNode = state.nodes[targetNodeId];
      if (
        !targetNode ||
        targetNode.ownerId !== actorId ||
        targetNode.mortgaged ||
        targetNode.level < 1 ||
        targetNode.level >= 4 ||
        !isBuyableTerrain(targetNode.terrain)
      ) {
        return failItem('INVALID_TARGET_NODE');
      }
      const cost = calculateUpgradeCost(
        TERRAIN_DEFINITIONS[targetNode.terrain].basePrice,
        targetNode.level,
        player,
        config,
      );
      if (!cost) {
        return failItem('INVALID_TARGET_NODE');
      }
      if (player.cash < cost.gold) {
        return failItem('INSUFFICIENT_CASH', { shortfall: cost.gold - player.cash });
      }
      if (player.timber < cost.timber) {
        return failItem('INSUFFICIENT_TIMBER', { shortfall: cost.timber - player.timber });
      }
      if (player.crystal < cost.crystal) {
        return failItem('INSUFFICIENT_CRYSTAL', { shortfall: cost.crystal - player.crystal });
      }
      const consumed = consumeItem(state, actorId, 'evolution_blueprint');
      if (!consumed) return failItem('ITEM_NOT_OWNED');
      events.push({
        type: 'item:used',
        playerId: actorId,
        itemId: 'evolution_blueprint',
        targetNodeId,
      });

      if (targetNode.level === 3) {
        return ok({
          ...consumed,
          pendingInteraction: {
            kind: 'LV4_EVOLUTION',
            playerId: actorId,
            nodeId: targetNodeId,
            isRemote: true,
          },
        });
      }

      const fromLevel = targetNode.level;
      const toLevel = fromLevel + 1;
      let next = withPlayer(consumed, actorId, (p) => ({
        ...p,
        cash: p.cash - cost.gold,
        timber: p.timber - cost.timber,
        crystal: p.crystal - cost.crystal,
      }));
      next = withNode(next, targetNodeId, (n) => ({
        ...n,
        level: toLevel,
      }));
      events.push({
        type: 'property:upgraded',
        playerId: actorId,
        nodeId: targetNodeId,
        fromLevel,
        toLevel,
        isRemote: true,
        goldPaid: cost.gold,
        timberPaid: cost.timber,
        crystalPaid: cost.crystal,
      });
      return ok(next);
    }

    case 'buyout_coupon':
      return failItem('PASSIVE_ITEM_AUTO_APPLIED');
  }
}

export function resolveTerraformChoice(
  state: GameState,
  actorId: PlayerId,
  targetTerrain: TerraformTargetTerrain,
  config: GameConfig,
  events: DomainEvent[],
): Result<GameState, GameError> {
  const pending = state.pendingInteraction;
  if (!pending || pending.kind !== 'TERRAFORM_CHOICE' || pending.playerId !== actorId) {
    return failItem('NO_PENDING_INTERACTION');
  }
  if (!TERRAFORM_TARGET_TERRAINS.includes(targetTerrain)) {
    return failItem('INVALID_COMMAND');
  }
  const node = state.nodes[pending.nodeId];
  if (!node || !isBuyableTerrain(node.terrain)) {
    return failItem('TERRAFORM_INVALID_NODE');
  }
  if (node.terrain === targetTerrain) {
    return failItem('INVALID_COMMAND');
  }
  const fromTerrain: TerrainId = node.terrain;
  let next = withNode({ ...state, pendingInteraction: null }, pending.nodeId, (n) => ({
    ...n,
    terrain: targetTerrain,
  }));
  events.push({
    type: 'terrain:terraformed',
    playerId: actorId,
    nodeId: pending.nodeId,
    fromTerrain,
    toTerrain: targetTerrain,
  });
  next = applyLeylineCoreBonus(next, actorId, config, events);
  next = checkAndAdvanceBounties(next, actorId, 'TERRAFORM_OR_BRIDGE', config, events);
  return ok(next);
}
