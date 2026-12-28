import { MAX_INVENTORY_SIZE } from '../config/constants.ts';
import type { DomainEvent } from '../engine/events.ts';
import type { GameState, NodeRuntimeState, PlayerState } from '../engine/state.ts';
import type { NodeId, PlayerId } from '../types/ids.ts';

function patchPlayer(
  state: GameState,
  playerId: PlayerId,
  updater: (player: PlayerState) => PlayerState,
): GameState {
  const existing = state.players[playerId];
  if (!existing) {
    return state;
  }
  const updated = updater(existing);
  if (updated === existing) {
    return state;
  }
  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: updated,
    },
  };
}

function patchNode(
  state: GameState,
  nodeId: NodeId,
  updater: (node: NodeRuntimeState) => NodeRuntimeState,
): GameState {
  const existing = state.nodes[nodeId];
  if (!existing) {
    return state;
  }
  const updated = updater(existing);
  if (updated === existing) {
    return state;
  }
  return {
    ...state,
    nodes: {
      ...state.nodes,
      [nodeId]: updated,
    },
  };
}

function removeOneItem(items: readonly PlayerState['items'][number][], itemId: PlayerState['items'][number]) {
  const idx = items.indexOf(itemId);
  if (idx < 0) {
    return items;
  }
  return [...items.slice(0, idx), ...items.slice(idx + 1)];
}

/**
 * 播演期视觉状态增量投影器（Phase 4.3 防剧透核心）：
 * - 接收当前展示态 `state`、正在播演的单条领域事件 `event` 与本批次权威终态 `targetState`；
 * - 仅将该条事件对应的可见变化同步到展示态，避免掷骰瞬间顶栏金币/印章或地块归属提前剧透；
 * - 注意：`relic:triggered` / `harvest:surged` / 双骰步进奖励均伴随独立 `reward:granted`，此处严禁重复加账；
 * - 批次播演结束或任何中断时由 `useGameStore` 无条件对齐权威终态，保证零漂移。
 */
export function projectPlaybackEventOntoVisualState(
  state: GameState,
  event: DomainEvent,
  targetState: GameState,
): GameState {
  switch (event.type) {
    case 'turn:started': {
      const idx = state.playerOrder.indexOf(event.playerId);
      return {
        ...state,
        turn: event.turn,
        activePlayerId: event.playerId,
        activePlayerIndex: idx >= 0 ? idx : state.activePlayerIndex,
        weather: event.weather,
        bridges: targetState.bridges,
        pendingInteraction: null,
      };
    }

    case 'weather:changed':
      return {
        ...state,
        weather: event.to,
      };

    case 'market:drifted':
      return {
        ...state,
        marketPrices: {
          timber: event.timber,
          crystal: event.crystal,
        },
      };

    case 'market:traded': {
      const nextWithPlayer = patchPlayer(state, event.playerId, (p) => {
        const cashDelta = event.side === 'BUY' ? -event.total : event.total;
        const qtyDelta = event.side === 'BUY' ? event.quantity : -event.quantity;
        return {
          ...p,
          cash: p.cash + cashDelta,
          timber: event.resource === 'timber' ? Math.max(0, p.timber + qtyDelta) : p.timber,
          crystal: event.resource === 'crystal' ? Math.max(0, p.crystal + qtyDelta) : p.crystal,
        };
      });
      return {
        ...nextWithPlayer,
        marketPrices: targetState.marketPrices,
      };
    }

    case 'market:manipulatorActivated':
      return {
        ...state,
        marketSurgeTurnsRemaining: event.turnsRemaining,
        marketPrices: targetState.marketPrices,
      };

    case 'market:manipulatorExpired':
      return {
        ...state,
        marketSurgeTurnsRemaining: 0,
      };

    case 'dice:rolled':
      return {
        ...state,
        phase: 'MOVING',
        pendingInteraction: null,
      };

    case 'token:stepped':
    case 'teleport:warped':
      return patchPlayer(state, event.playerId, (p) => ({
        ...p,
        position: event.toNodeId,
        lastNodeId: event.fromNodeId,
      }));

    case 'portal:warped':
      return patchPlayer(state, event.playerId, (p) => ({
        ...p,
        position: event.toNodeId,
        lastNodeId: event.fromNodeId,
        crystal: p.crystal + event.crystalEarned,
      }));

    case 'junction:paused':
      return {
        ...state,
        phase: 'MOVING',
        pendingInteraction:
          targetState.pendingInteraction?.kind === 'JUNCTION_CHOICE'
            ? targetState.pendingInteraction
            : state.pendingInteraction,
      };

    case 'stamp:collected':
      return patchPlayer(state, event.playerId, (p) =>
        p.stamps.includes(event.islandId)
          ? p
          : { ...p, stamps: [...p.stamps, event.islandId] },
      );

    case 'harbor:settled':
      return patchPlayer(state, event.playerId, (p) => ({
        ...p,
        stamps: [],
        cash: p.cash + event.goldEarned,
        timber: p.timber + event.timberEarned,
        crystal: p.crystal + event.crystalEarned,
        vaultLevel:
          event.newVaultLevel !== undefined
            ? Math.max(p.vaultLevel, event.newVaultLevel)
            : p.vaultLevel,
      }));

    case 'vault:promoted':
      return patchPlayer(state, event.playerId, (p) => ({
        ...p,
        vaultLevel: Math.max(p.vaultLevel, event.toLevel),
      }));

    case 'barricade:placed':
      return patchNode(state, event.nodeId, (n) => ({
        ...n,
        barricadeOwnerId: event.playerId,
      }));

    case 'barricade:triggered':
      return patchNode(state, event.nodeId, (n) => ({
        ...n,
        barricadeOwnerId: null,
      }));

    case 'barricade:fined': {
      const victim = state.players[event.victimId];
      if (!victim || victim.cash < event.amount) {
        return state;
      }
      let next = patchPlayer(state, event.victimId, (p) => ({
        ...p,
        cash: p.cash - event.amount,
      }));
      if (event.ownerId !== event.victimId) {
        next = patchPlayer(next, event.ownerId, (p) => ({
          ...p,
          cash: p.cash + event.amount,
        }));
      }
      return next;
    }

    case 'property:bought': {
      const withCash = patchPlayer(state, event.playerId, (p) => ({
        ...p,
        cash: p.cash - event.pricePaid,
      }));
      return patchNode(withCash, event.nodeId, (n) => ({
        ...n,
        ownerId: event.playerId,
        level: 1,
        evolution: null,
        mortgaged: false,
      }));
    }

    case 'property:upgraded': {
      const withRes = patchPlayer(state, event.playerId, (p) => ({
        ...p,
        cash: p.cash - event.goldPaid,
        timber: Math.max(0, p.timber - event.timberPaid),
        crystal: Math.max(0, p.crystal - event.crystalPaid),
      }));
      return patchNode(withRes, event.nodeId, (n) => ({
        ...n,
        level: event.toLevel,
      }));
    }

    case 'property:evolved': {
      const withRes = patchPlayer(state, event.playerId, (p) => ({
        ...p,
        cash: p.cash - event.goldPaid,
        timber: Math.max(0, p.timber - event.timberPaid),
        crystal: Math.max(0, p.crystal - event.crystalPaid),
      }));
      return patchNode(withRes, event.nodeId, (n) => ({
        ...n,
        level: 4,
        evolution: event.branch,
      }));
    }

    case 'property:boughtOut': {
      let next = patchPlayer(state, event.buyerId, (p) => ({
        ...p,
        cash: p.cash - event.goldPaid,
        crystal: Math.max(0, p.crystal - event.crystalPaid),
        items: event.usedCoupon ? removeOneItem(p.items, 'buyout_coupon') : p.items,
      }));
      next = patchPlayer(next, event.previousOwnerId, (p) => ({
        ...p,
        cash: p.cash + event.goldPaid,
      }));
      return patchNode(next, event.nodeId, (n) => ({
        ...n,
        ownerId: event.buyerId,
        mortgaged: false,
      }));
    }

    case 'property:mortgaged': {
      const withCash = patchPlayer(state, event.playerId, (p) => ({
        ...p,
        cash: p.cash + event.goldReceived,
      }));
      return patchNode(withCash, event.nodeId, (n) => ({
        ...n,
        mortgaged: true,
      }));
    }

    case 'property:sold': {
      const withCash = patchPlayer(state, event.playerId, (p) => ({
        ...p,
        cash: p.cash + event.goldReceived,
      }));
      return patchNode(withCash, event.nodeId, (n) => ({
        ...n,
        ownerId: null,
        level: 0,
        evolution: null,
        mortgaged: false,
      }));
    }

    case 'property:redeemed': {
      const withCash = patchPlayer(state, event.playerId, (p) => ({
        ...p,
        cash: p.cash - event.goldPaid,
      }));
      return patchNode(withCash, event.nodeId, (n) => ({
        ...n,
        mortgaged: false,
      }));
    }

    case 'inspection:paid':
      return patchPlayer(state, event.playerId, (p) => ({
        ...p,
        cash: p.cash + event.goldEarned,
      }));

    case 'toll:paid': {
      const payer = state.players[event.payerId];
      if (!payer) {
        return state;
      }
      const canPay = payer.cash >= event.amount;
      let next = patchPlayer(state, event.payerId, (p) => ({
        ...p,
        cash: canPay ? p.cash - event.amount : p.cash,
        shieldStacks: event.shieldUsed ? Math.max(0, p.shieldStacks - 1) : p.shieldStacks,
      }));
      if (canPay && event.ownerId !== event.payerId) {
        next = patchPlayer(next, event.ownerId, (p) => ({
          ...p,
          cash: p.cash + event.amount,
        }));
      }
      return next;
    }

    case 'tax:collected':
      return patchPlayer(state, event.playerId, (p) => ({
        ...p,
        cash: p.cash >= event.amount ? p.cash - event.amount : p.cash,
      }));

    case 'fortress:siphoned': {
      let next = patchPlayer(state, event.victimId, (p) => ({
        ...p,
        crystal: Math.max(0, p.crystal - event.crystalStolen),
        timber: Math.max(0, p.timber - event.timberStolen),
      }));
      next = patchPlayer(next, event.ownerId, (p) => ({
        ...p,
        crystal: p.crystal + event.crystalStolen,
        timber: p.timber + event.timberStolen,
      }));
      return next;
    }

    case 'plunder:executed': {
      let next = patchPlayer(state, event.targetId, (p) => ({
        ...p,
        cash: Math.max(0, p.cash - event.goldStolen),
        timber: Math.max(0, p.timber - event.timberStolen),
        crystal: Math.max(0, p.crystal - event.crystalStolen),
      }));
      next = patchPlayer(next, event.attackerId, (p) => ({
        ...p,
        cash: p.cash + event.goldStolen,
        timber: p.timber + event.timberStolen,
        crystal: p.crystal + event.crystalStolen,
      }));
      return next;
    }

    case 'plunder:blockedByShield':
      return patchPlayer(state, event.targetId, (p) => ({
        ...p,
        shieldStacks: Math.max(0, p.shieldStacks - 1),
      }));

    case 'shield:stacked':
      return patchPlayer(state, event.playerId, (p) => ({
        ...p,
        shieldStacks: event.stacks,
      }));

    case 'hazard:struck':
      return patchPlayer(state, event.playerId, (p) => ({
        ...p,
        cash: p.cash >= event.goldLost ? p.cash - event.goldLost : p.cash,
        crystal: p.crystal + event.crystalFound,
      }));

    case 'hazard:blockedByShield':
      return patchPlayer(state, event.playerId, (p) => ({
        ...p,
        shieldStacks: Math.max(0, p.shieldStacks - 1),
        crystal: p.crystal + event.crystalFound,
      }));

    case 'mystery:penalized':
      return patchPlayer(state, event.playerId, (p) => ({
        ...p,
        cash: p.cash - event.goldLost,
      }));

    case 'reward:granted':
      return patchPlayer(state, event.playerId, (p) => ({
        ...p,
        cash: p.cash + (event.gold ?? 0),
        timber: p.timber + (event.timber ?? 0),
        crystal: p.crystal + (event.crystal ?? 0),
        items:
          event.itemId && p.items.length < MAX_INVENTORY_SIZE
            ? [...p.items, event.itemId]
            : p.items,
        relics:
          event.relicId && !p.relics.includes(event.relicId)
            ? [...p.relics, event.relicId]
            : p.relics,
      }));

    case 'item:used':
      return patchPlayer(state, event.playerId, (p) => ({
        ...p,
        items: removeOneItem(p.items, event.itemId),
      }));

    case 'item:overflowResolved': {
      if (event.discarded || !event.replacedItemId) {
        return state;
      }
      return patchPlayer(state, event.playerId, (p) => {
        const idx = p.items.indexOf(event.replacedItemId!);
        if (idx < 0) return p;
        const nextItems = [...p.items];
        nextItems[idx] = event.incomingItemId;
        return {
          ...p,
          items: nextItems,
        };
      });
    }

    case 'bridge:toggled':
      return {
        ...state,
        bridges: {
          ...state.bridges,
          [event.bridgeId]: event.isOpen,
        },
      };

    case 'terrain:terraformed': {
      const targetNode = targetState.nodes[event.nodeId];
      if (!targetNode) return state;
      return patchNode(state, event.nodeId, () => targetNode);
    }

    case 'secret:discovered':
      return patchNode(state, event.nodeId, (n) => ({
        ...n,
        secretDiscovered: true,
      }));

    case 'facility:triggered': {
      const targetNode = targetState.nodes[event.nodeId];
      if (!targetNode) return state;
      return patchNode(state, event.nodeId, (n) => ({
        ...n,
        cooldownRemaining: targetNode.cooldownRemaining,
      }));
    }

    case 'robot:deployed': {
      const targetNode = targetState.nodes[event.nodeId];
      return patchNode(state, event.nodeId, (n) => ({
        ...n,
        rpsRobotPool: targetNode?.rpsRobotPool ?? 0,
      }));
    }

    case 'robot:duelResolved': {
      const withNode = patchNode(state, event.nodeId, (n) => ({
        ...n,
        rpsRobotPool: event.poolAfter,
      }));
      if (!event.won && event.penaltyGold > 0) {
        return patchPlayer(withNode, event.playerId, (p) => ({
          ...p,
          cash: p.cash >= event.penaltyGold ? p.cash - event.penaltyGold : p.cash,
        }));
      }
      return withNode;
    }

    case 'robot:destroyed': {
      const withNode = patchNode(state, event.nodeId, (n) => ({
        ...n,
        rpsRobotPool: null,
      }));
      return patchPlayer(withNode, event.playerId, (p) => ({
        ...p,
        cash: p.cash + event.poolWon,
      }));
    }

    case 'talent:unlocked':
      return patchPlayer(state, event.playerId, (p) => ({
        ...p,
        crystal: Math.max(0, p.crystal - event.crystalPaid),
        talents: p.talents.includes(event.talentId)
          ? p.talents
          : [...p.talents, event.talentId],
      }));

    case 'bounty:completed':
      return patchPlayer(state, event.playerId, (p) => ({
        ...p,
        completedBounties: p.completedBounties.includes(event.bountyId)
          ? p.completedBounties
          : [...p.completedBounties, event.bountyId],
      }));

    case 'debt:resolved': {
      const creditorId =
        state.pendingInteraction?.kind === 'DEBT_LIQUIDATION'
          ? state.pendingInteraction.creditorId
          : null;
      let next = patchPlayer(state, event.playerId, (p) => ({
        ...p,
        cash: Math.max(0, p.cash - event.amountPaid),
      }));
      if (creditorId && creditorId !== event.playerId && event.amountPaid > 0) {
        next = patchPlayer(next, creditorId, (p) => ({
          ...p,
          cash: p.cash + event.amountPaid,
        }));
      }
      return {
        ...next,
        pendingInteraction: null,
      };
    }

    case 'player:bankrupt': {
      let next = patchPlayer(state, event.playerId, (p) => ({
        ...p,
        bankrupt: true,
        cash: 0,
        timber: 0,
        crystal: 0,
        stamps: [],
        shieldStacks: 0,
      }));
      if (event.creditorId && event.bountyPaid > 0) {
        next = patchPlayer(next, event.creditorId, (p) => ({
          ...p,
          cash: p.cash + event.bountyPaid,
        }));
      }
      let nextNodes: Record<NodeId, NodeRuntimeState> | null = null;
      for (const [nodeId, node] of Object.entries(next.nodes)) {
        const ownsNode = node.ownerId === event.playerId;
        const ownsBarricade = node.barricadeOwnerId === event.playerId;
        if (ownsNode || ownsBarricade) {
          if (!nextNodes) {
            nextNodes = { ...next.nodes };
          }
          nextNodes[nodeId] = {
            ...node,
            ...(ownsNode
              ? {
                  ownerId: null,
                  level: 0,
                  evolution: null,
                  mortgaged: false,
                }
              : {}),
            ...(ownsBarricade ? { barricadeOwnerId: null } : {}),
          };
        }
      }
      return nextNodes ? { ...next, nodes: nextNodes } : next;
    }

    case 'game:endlessEntered':
      return {
        ...state,
        options: {
          ...state.options,
          endlessMode: true,
        },
        pendingInteraction: null,
      };

    default:
      return state;
  }
}
