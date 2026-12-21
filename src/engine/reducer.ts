import { MAX_INVENTORY_SIZE } from '../config/constants.ts';
import { isBuyableTerrain, TERRAIN_DEFINITIONS } from '../config/entities.ts';
import { err, ok, type GameError, type Result } from '../types/result.ts';
import type { GameCommand } from './commands.ts';
import {
  calculateBuyoutCost,
  calculateBuyPrice,
  calculateMortgageValue,
  calculateRedeemCost,
  calculateUpgradeCost,
} from './economy.ts';
import type { DomainEvent } from './events.ts';
import { nextInt } from './rng.ts';
import {
  advanceMovement,
  applyEnemyToll,
  applyFirstDiscoveryReward,
  BLACK_MARKET_BLIND_BOX_PRICE,
  checkVictoryAtTurnStart,
  collectExpeditionTaxAtTurnStart,
  declarePlayerBankruptcy,
  grantRandomItem,
  resumeAfterDebt,
  settleLanding,
  stepIntoNode,
  tickFacilityCooldowns,
  withNode,
  withPlayer,
} from './settlement.ts';
import type { GameConfig, GameState } from './state.ts';

export interface CommandOutcome {
  readonly nextState: GameState;
  readonly events: readonly DomainEvent[];
}

function fail(
  code: GameError['code'],
  params?: Readonly<Record<string, string | number>>,
): Result<never, GameError> {
  return err({ code, messageKey: code, params });
}

function findNextAlivePlayer(
  state: GameState,
  fromIndex: number,
): { readonly nextIndex: number; readonly wrappedRound: boolean } | null {
  const count = state.playerOrder.length;
  if (count === 0) return null;
  let wrappedRound = false;
  for (let i = 1; i <= count; i += 1) {
    const candidateIndex = (fromIndex + i) % count;
    if (candidateIndex === 0) wrappedRound = true;
    const candidateId = state.playerOrder[candidateIndex];
    const candidate = candidateId ? state.players[candidateId] : undefined;
    if (candidate && !candidate.bankrupt) {
      return { nextIndex: candidateIndex, wrappedRound };
    }
  }
  return null;
}

function advanceTurnAfterBankruptcy(
  state: GameState,
  config: GameConfig,
  events: DomainEvent[],
): GameState {
  const afterWinCheck = checkVictoryAtTurnStart(state, state.activePlayerId, events);
  if (afterWinCheck.pendingInteraction?.kind === 'VICTORY_PROMPT') {
    return afterWinCheck;
  }

  let current = afterWinCheck;
  for (let guard = 0; guard < current.playerOrder.length; guard += 1) {
    const found = findNextAlivePlayer(current, current.activePlayerIndex);
    if (!found) {
      return { ...current, phase: 'GAME_OVER', pendingInteraction: null };
    }
    const nextTurn = found.wrappedRound ? current.turn + 1 : current.turn;
    const nextPlayerId = current.playerOrder[found.nextIndex] ?? current.activePlayerId;
    if (found.wrappedRound) {
      current = tickFacilityCooldowns(current);
    }
    current = withPlayer(current, nextPlayerId, (p) => ({
      ...p,
      remoteUpgradeUsedThisTurn: false,
      robotReversalsThisMove: 0,
    }));
    current = {
      ...current,
      turn: nextTurn,
      activePlayerIndex: found.nextIndex,
      activePlayerId: nextPlayerId,
      phase: 'PRE_ROLL_ACTION',
      pendingInteraction: null,
    };
    events.push({
      type: 'turn:started',
      turn: nextTurn,
      playerId: nextPlayerId,
      weather: current.weather,
    });
    current = collectExpeditionTaxAtTurnStart(current, nextPlayerId, config, events);
    if (current.players[nextPlayerId]?.bankrupt) {
      const winAfterTax = checkVictoryAtTurnStart(current, nextPlayerId, events);
      if (winAfterTax.pendingInteraction?.kind === 'VICTORY_PROMPT') {
        return winAfterTax;
      }
      current = winAfterTax;
      continue;
    }
    return checkVictoryAtTurnStart(current, nextPlayerId, events);
  }
  return { ...current, phase: 'GAME_OVER', pendingInteraction: null };
}

function computeMaxLiquidCash(
  state: GameState,
  playerId: string,
  config: GameConfig,
): number {
  const player = state.players[playerId];
  if (!player) return 0;
  let total =
    player.cash +
    player.timber * state.marketPrices.timber +
    player.crystal * state.marketPrices.crystal;
  for (const node of Object.values(state.nodes)) {
    if (node.ownerId === playerId && !node.mortgaged && isBuyableTerrain(node.terrain)) {
      total += calculateMortgageValue(TERRAIN_DEFINITIONS[node.terrain].basePrice, node.level, config);
    }
  }
  return total;
}

export function executeCommand(
  state: GameState,
  command: GameCommand,
  config: GameConfig,
): Result<CommandOutcome, GameError> {
  if (state.phase === 'GAME_OVER') {
    return fail('INVALID_PHASE');
  }
  const canResolveVictory =
    command.type === 'RESOLVE_VICTORY_PROMPT' &&
    state.pendingInteraction?.kind === 'VICTORY_PROMPT' &&
    (command.actorId === state.activePlayerId ||
      command.actorId === state.pendingInteraction.winnerId ||
      (state.players[command.actorId]?.isHuman ?? false));
  if (!canResolveVictory && command.actorId !== state.activePlayerId) {
    return fail('INVALID_ACTOR');
  }

  const lastSeq = state.lastSeqByPlayer[command.actorId] ?? 0;
  if (!Number.isInteger(command.clientSeq) || command.clientSeq <= lastSeq) {
    return fail('INVALID_COMMAND');
  }

  const events: DomainEvent[] = [];
  let nextState: GameState = {
    ...state,
    lastSeqByPlayer: {
      ...state.lastSeqByPlayer,
      [command.actorId]: command.clientSeq,
    },
  };

  switch (command.type) {
    case 'ROLL_DICE': {
      if (state.phase !== 'PRE_ROLL_ACTION' || state.pendingInteraction !== null) {
        return fail('INVALID_PHASE');
      }
      const roll = nextInt(nextState.rngState, 1, 6);
      nextState = { ...nextState, rngState: roll.nextState };
      events.push({
        type: 'dice:rolled',
        playerId: command.actorId,
        values: [roll.value],
        total: roll.value,
      });
      nextState = advanceMovement(nextState, command.actorId, roll.value, config, events);
      return ok({ nextState, events });
    }

    case 'CHOOSE_JUNCTION': {
      const pending = state.pendingInteraction;
      if (
        state.phase !== 'MOVING' ||
        !pending ||
        pending.kind !== 'JUNCTION_CHOICE' ||
        pending.playerId !== command.actorId
      ) {
        return fail('NO_PENDING_INTERACTION');
      }
      if (!pending.options.includes(command.nextNodeId)) {
        return fail('INVALID_TARGET_NODE');
      }

      const stepOutcome = stepIntoNode(
        { ...nextState, pendingInteraction: null },
        command.actorId,
        command.nextNodeId,
        pending.remainingSteps - 1,
        config,
        events,
      );
      nextState = stepOutcome.state;
      if (stepOutcome.stoppedByBarricade || stepOutcome.remainingSteps <= 0) {
        nextState = settleLanding(nextState, command.actorId, config, events);
      } else {
        nextState = advanceMovement(
          nextState,
          command.actorId,
          stepOutcome.remainingSteps,
          config,
          events,
        );
      }
      return ok({ nextState, events });
    }

    case 'RESOLVE_FIRST_DISCOVERY': {
      const pending = state.pendingInteraction;
      if (
        state.phase !== 'LANDING_SETTLEMENT' ||
        !pending ||
        pending.kind !== 'FIRST_DISCOVERY_CHOICE' ||
        pending.playerId !== command.actorId
      ) {
        return fail('NO_PENDING_INTERACTION');
      }
      nextState = applyFirstDiscoveryReward(
        { ...nextState, pendingInteraction: null },
        command.actorId,
        command.choice,
        events,
      );
      // 首登奖励领完后继续执行该格原本的设施/可购地落点结算
      nextState = settleLanding(nextState, command.actorId, config, events);
      return ok({ nextState, events });
    }

    case 'RESOLVE_PORTAL_CHOICE': {
      const pending = state.pendingInteraction;
      if (
        state.phase !== 'LANDING_SETTLEMENT' ||
        !pending ||
        pending.kind !== 'PORTAL_CHOICE' ||
        pending.playerId !== command.actorId
      ) {
        return fail('NO_PENDING_INTERACTION');
      }
      if (command.warp) {
        nextState = withPlayer(nextState, command.actorId, (p) => ({
          ...p,
          lastNodeId: null,
          position: pending.targetNodeId,
          crystal: p.crystal + 1,
        }));
        events.push({
          type: 'portal:warped',
          playerId: command.actorId,
          fromNodeId: pending.nodeId,
          toNodeId: pending.targetNodeId,
          crystalEarned: 1,
        });
      }
      nextState = { ...nextState, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
      return ok({ nextState, events });
    }

    case 'RESOLVE_BLACK_MARKET_STALL': {
      const pending = state.pendingInteraction;
      if (
        state.phase !== 'LANDING_SETTLEMENT' ||
        !pending ||
        pending.kind !== 'BLACK_MARKET_STALL' ||
        pending.playerId !== command.actorId
      ) {
        return fail('NO_PENDING_INTERACTION');
      }
      const player = nextState.players[command.actorId];
      if (!player) {
        return fail('INVALID_ACTOR');
      }

      if (command.action.kind === 'BLIND_BOX') {
        if (player.cash < BLACK_MARKET_BLIND_BOX_PRICE) {
          // 金币不足保底领 1 建材
          nextState = withPlayer(nextState, command.actorId, (p) => ({
            ...p,
            timber: p.timber + 1,
          }));
          events.push({ type: 'reward:granted', playerId: command.actorId, timber: 1 });
        } else {
          if (player.items.length >= MAX_INVENTORY_SIZE) {
            return fail('INVENTORY_FULL', {
              current: player.items.length,
              limit: MAX_INVENTORY_SIZE,
            });
          }
          nextState = withPlayer(nextState, command.actorId, (p) => ({
            ...p,
            cash: p.cash - BLACK_MARKET_BLIND_BOX_PRICE,
          }));
          nextState = grantRandomItem(nextState, command.actorId, events);
        }
      } else if (command.action.kind === 'BUY_OFFER') {
        const itemId = pending.offerItemIds[command.action.index];
        if (!itemId) {
          return fail('INVALID_COMMAND');
        }
        if (player.items.length >= MAX_INVENTORY_SIZE) {
          return fail('INVENTORY_FULL', {
            current: player.items.length,
            limit: MAX_INVENTORY_SIZE,
          });
        }
        if (player.cash < BLACK_MARKET_BLIND_BOX_PRICE) {
          return fail('INSUFFICIENT_CASH', {
            shortfall: BLACK_MARKET_BLIND_BOX_PRICE - player.cash,
          });
        }
        nextState = withPlayer(nextState, command.actorId, (p) => ({
          ...p,
          cash: p.cash - BLACK_MARKET_BLIND_BOX_PRICE,
          items: [...p.items, itemId],
        }));
        events.push({ type: 'reward:granted', playerId: command.actorId, itemId });
      }

      nextState = { ...nextState, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
      return ok({ nextState, events });
    }

    case 'RESOLVE_MYSTERY_CHOICE': {
      const pending = state.pendingInteraction;
      if (
        state.phase !== 'LANDING_SETTLEMENT' ||
        !pending ||
        pending.kind !== 'MYSTERY_CHOICE' ||
        pending.playerId !== command.actorId
      ) {
        return fail('NO_PENDING_INTERACTION');
      }
      if (command.choice === 'SAFE') {
        nextState = withPlayer(nextState, command.actorId, (p) => ({
          ...p,
          cash: p.cash + 180,
        }));
        events.push({ type: 'reward:granted', playerId: command.actorId, gold: 180 });
      } else {
        const roll = nextInt(nextState.rngState, 0, 1);
        nextState = { ...nextState, rngState: roll.nextState };
        if (roll.value === 1) {
          nextState = withPlayer(nextState, command.actorId, (p) => ({
            ...p,
            crystal: p.crystal + 2,
          }));
          events.push({ type: 'reward:granted', playerId: command.actorId, crystal: 2 });
        } else {
          const currentCash = nextState.players[command.actorId]?.cash ?? 0;
          const goldLost = Math.max(0, Math.min(currentCash, 150));
          nextState = withPlayer(nextState, command.actorId, (p) => ({
            ...p,
            cash: p.cash - goldLost,
          }));
          events.push({
            type: 'mystery:penalized',
            playerId: command.actorId,
            nodeId: pending.nodeId,
            goldLost,
          });
        }
      }
      nextState = { ...nextState, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
      return ok({ nextState, events });
    }

    case 'BUY_PROPERTY': {
      const pending = state.pendingInteraction;
      if (
        state.phase !== 'LANDING_SETTLEMENT' ||
        !pending ||
        pending.kind !== 'TILE_ACTION' ||
        pending.playerId !== command.actorId ||
        pending.nodeId !== command.nodeId ||
        !pending.actions.includes('BUY')
      ) {
        return fail('INVALID_PHASE');
      }
      const node = nextState.nodes[command.nodeId];
      const player = nextState.players[command.actorId];
      if (!node || !player || !isBuyableTerrain(node.terrain) || node.ownerId !== null) {
        return fail('INVALID_TARGET_NODE');
      }
      const price = calculateBuyPrice(
        TERRAIN_DEFINITIONS[node.terrain].basePrice,
        node.terrain,
        player,
      );
      if (player.cash < price) {
        return fail('INSUFFICIENT_CASH', { shortfall: price - player.cash });
      }
      nextState = withPlayer(nextState, command.actorId, (p) => ({
        ...p,
        cash: p.cash - price,
      }));
      nextState = withNode(nextState, command.nodeId, (n) => ({
        ...n,
        ownerId: command.actorId,
        level: 1,
        mortgaged: false,
      }));
      events.push({
        type: 'property:bought',
        playerId: command.actorId,
        nodeId: command.nodeId,
        pricePaid: price,
      });
      nextState = { ...nextState, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
      return ok({ nextState, events });
    }

    case 'UPGRADE_PROPERTY': {
      const player = nextState.players[command.actorId];
      const node = nextState.nodes[command.nodeId];
      if (!player || !node || !isBuyableTerrain(node.terrain)) {
        return fail('INVALID_TARGET_NODE');
      }
      if (node.ownerId !== command.actorId || node.mortgaged) {
        return fail('INVALID_TARGET_NODE');
      }
      if (node.level >= 3) {
        // Lv.3 -> Lv.4 双分支进化将在 Story 2.3 接入
        return fail('INVALID_TARGET_NODE');
      }

      if (command.isRemote) {
        if (
          (state.phase !== 'PRE_ROLL_ACTION' && state.phase !== 'POST_ROLL_ACTION') ||
          state.pendingInteraction !== null
        ) {
          return fail('INVALID_PHASE');
        }
        if (player.remoteUpgradeUsedThisTurn) {
          return fail('REMOTE_UPGRADE_EXHAUSTED', { limit: 1 });
        }
      } else {
        const pending = state.pendingInteraction;
        if (
          state.phase !== 'LANDING_SETTLEMENT' ||
          !pending ||
          pending.kind !== 'TILE_ACTION' ||
          pending.playerId !== command.actorId ||
          pending.nodeId !== command.nodeId ||
          !pending.actions.includes('FREE_UPGRADE')
        ) {
          return fail('INVALID_PHASE');
        }
      }

      const cost = calculateUpgradeCost(
        TERRAIN_DEFINITIONS[node.terrain].basePrice,
        node.level,
        player,
        config,
      );
      if (!cost) {
        return fail('INVALID_TARGET_NODE');
      }
      if (player.cash < cost.gold) {
        return fail('INSUFFICIENT_CASH', { shortfall: cost.gold - player.cash });
      }
      if (player.timber < cost.timber) {
        return fail('INSUFFICIENT_TIMBER', { shortfall: cost.timber - player.timber });
      }
      if (player.crystal < cost.crystal) {
        return fail('INSUFFICIENT_CRYSTAL', { shortfall: cost.crystal - player.crystal });
      }

      const fromLevel = node.level;
      const toLevel = fromLevel + 1;
      nextState = withPlayer(nextState, command.actorId, (p) => ({
        ...p,
        cash: p.cash - cost.gold,
        timber: p.timber - cost.timber,
        crystal: p.crystal - cost.crystal,
        remoteUpgradeUsedThisTurn: command.isRemote ? true : p.remoteUpgradeUsedThisTurn,
      }));
      nextState = withNode(nextState, command.nodeId, (n) => ({
        ...n,
        level: toLevel,
      }));
      events.push({
        type: 'property:upgraded',
        playerId: command.actorId,
        nodeId: command.nodeId,
        fromLevel,
        toLevel,
        isRemote: command.isRemote,
        goldPaid: cost.gold,
        timberPaid: cost.timber,
        crystalPaid: cost.crystal,
      });
      if (!command.isRemote) {
        nextState = { ...nextState, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
      }
      return ok({ nextState, events });
    }

    case 'RESOLVE_SHIELD_CHOICE': {
      const pending = state.pendingInteraction;
      if (
        state.phase !== 'LANDING_SETTLEMENT' ||
        !pending ||
        pending.kind !== 'SHIELD_CHOICE' ||
        pending.playerId !== command.actorId
      ) {
        return fail('NO_PENDING_INTERACTION');
      }
      if (command.useShield && (nextState.players[command.actorId]?.shieldStacks ?? 0) <= 0) {
        return fail('INVALID_COMMAND');
      }
      const amount = command.useShield ? pending.shieldedToll : pending.rawToll;
      nextState = applyEnemyToll(
        { ...nextState, pendingInteraction: null },
        command.actorId,
        pending.nodeId,
        amount,
        command.useShield,
        config,
        events,
      );
      return ok({ nextState, events });
    }

    case 'HOSTILE_BUYOUT': {
      const pending = state.pendingInteraction;
      if (
        state.phase !== 'LANDING_SETTLEMENT' ||
        !pending ||
        pending.kind !== 'TILE_ACTION' ||
        pending.playerId !== command.actorId ||
        pending.nodeId !== command.nodeId ||
        !pending.actions.includes('HOSTILE_BUYOUT')
      ) {
        return fail('INVALID_PHASE');
      }
      const node = nextState.nodes[command.nodeId];
      const buyer = nextState.players[command.actorId];
      if (
        !node ||
        !buyer ||
        !isBuyableTerrain(node.terrain) ||
        !node.ownerId ||
        node.ownerId === command.actorId
      ) {
        return fail('INVALID_TARGET_NODE');
      }

      const previousOwnerId = node.ownerId;
      const cost = calculateBuyoutCost(
        TERRAIN_DEFINITIONS[node.terrain].basePrice,
        node.level,
        buyer,
        config,
      );
      if (buyer.cash < cost.gold) {
        return fail('INSUFFICIENT_CASH', { shortfall: cost.gold - buyer.cash });
      }
      if (buyer.crystal < cost.crystal) {
        return fail('INSUFFICIENT_CRYSTAL', { shortfall: cost.crystal - buyer.crystal });
      }

      nextState = withPlayer(nextState, command.actorId, (p) => {
        const nextItems = [...p.items];
        if (cost.usesCoupon) {
          const idx = nextItems.indexOf('buyout_coupon');
          if (idx >= 0) nextItems.splice(idx, 1);
        }
        return {
          ...p,
          cash: p.cash - cost.gold,
          crystal: p.crystal - cost.crystal,
          items: nextItems,
        };
      });
      // 原主获 100% 金币赔偿，无反制弹窗
      nextState = withPlayer(nextState, previousOwnerId, (owner) => ({
        ...owner,
        cash: owner.cash + cost.gold,
      }));
      nextState = withNode(nextState, command.nodeId, (n) => ({
        ...n,
        ownerId: command.actorId,
        mortgaged: false,
      }));
      events.push({
        type: 'property:boughtOut',
        buyerId: command.actorId,
        previousOwnerId,
        nodeId: command.nodeId,
        goldPaid: cost.gold,
        crystalPaid: cost.crystal,
        usedCoupon: cost.usesCoupon,
      });
      nextState = { ...nextState, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
      return ok({ nextState, events });
    }

    case 'MORTGAGE_PROPERTY': {
      if (
        (state.phase !== 'PRE_ROLL_ACTION' && state.phase !== 'POST_ROLL_ACTION') ||
        state.pendingInteraction !== null
      ) {
        return fail('INVALID_PHASE');
      }
      const node = nextState.nodes[command.nodeId];
      if (!node || !isBuyableTerrain(node.terrain) || node.ownerId !== command.actorId || node.mortgaged) {
        return fail('INVALID_TARGET_NODE');
      }
      const goldReceived = calculateMortgageValue(
        TERRAIN_DEFINITIONS[node.terrain].basePrice,
        node.level,
        config,
      );
      nextState = withNode(nextState, command.nodeId, (n) => ({ ...n, mortgaged: true }));
      nextState = withPlayer(nextState, command.actorId, (p) => ({
        ...p,
        cash: p.cash + goldReceived,
      }));
      events.push({
        type: 'property:mortgaged',
        playerId: command.actorId,
        nodeId: command.nodeId,
        goldReceived,
      });
      return ok({ nextState, events });
    }

    case 'REDEEM_PROPERTY': {
      if (
        (state.phase !== 'PRE_ROLL_ACTION' && state.phase !== 'POST_ROLL_ACTION') ||
        state.pendingInteraction !== null
      ) {
        return fail('INVALID_PHASE');
      }
      const node = nextState.nodes[command.nodeId];
      const player = nextState.players[command.actorId];
      if (!node || !player || !isBuyableTerrain(node.terrain) || node.ownerId !== command.actorId || !node.mortgaged) {
        return fail('INVALID_TARGET_NODE');
      }
      const redeemCost = calculateRedeemCost(
        TERRAIN_DEFINITIONS[node.terrain].basePrice,
        node.level,
        config,
      );
      if (player.cash < redeemCost) {
        return fail('INSUFFICIENT_CASH', { shortfall: redeemCost - player.cash });
      }
      nextState = withNode(nextState, command.nodeId, (n) => ({ ...n, mortgaged: false }));
      nextState = withPlayer(nextState, command.actorId, (p) => ({
        ...p,
        cash: p.cash - redeemCost,
      }));
      events.push({
        type: 'property:redeemed',
        playerId: command.actorId,
        nodeId: command.nodeId,
        goldPaid: redeemCost,
      });
      return ok({ nextState, events });
    }

    case 'RESOLVE_DEBT': {
      const pending = state.pendingInteraction;
      if (
        state.phase !== 'LANDING_SETTLEMENT' ||
        !pending ||
        pending.kind !== 'DEBT_LIQUIDATION' ||
        pending.playerId !== command.actorId
      ) {
        return fail('NO_PENDING_INTERACTION');
      }
      if (command.declareBankrupt) {
        const maxLiquid = computeMaxLiquidCash(nextState, command.actorId, config);
        if (maxLiquid >= pending.amountDue) {
          return fail('INVALID_COMMAND');
        }
        nextState = declarePlayerBankruptcy(
          nextState,
          command.actorId,
          pending.creditorId,
          config,
          events,
        );
        nextState = advanceTurnAfterBankruptcy(nextState, config, events);
        return ok({ nextState, events });
      }

      if (
        !Number.isFinite(command.sellTimber) ||
        !Number.isFinite(command.sellCrystal) ||
        command.sellTimber < 0 ||
        command.sellCrystal < 0
      ) {
        return fail('INVALID_COMMAND');
      }

      const player = nextState.players[command.actorId];
      if (!player) {
        return fail('INVALID_ACTOR');
      }
      const sellTimber = Math.max(0, Math.min(player.timber, Math.trunc(command.sellTimber)));
      const sellCrystal = Math.max(0, Math.min(player.crystal, Math.trunc(command.sellCrystal)));

      let raisedCash =
        sellTimber * nextState.marketPrices.timber + sellCrystal * nextState.marketPrices.crystal;
      const validMortgageIds: string[] = [];
      const seenMortgage = new Set<string>();

      for (const nodeId of command.mortgageNodeIds) {
        if (seenMortgage.has(nodeId)) continue;
        seenMortgage.add(nodeId);
        const node = nextState.nodes[nodeId];
        if (node && isBuyableTerrain(node.terrain) && node.ownerId === command.actorId && !node.mortgaged) {
          raisedCash += calculateMortgageValue(
            TERRAIN_DEFINITIONS[node.terrain].basePrice,
            node.level,
            config,
          );
          validMortgageIds.push(nodeId);
        }
      }

      const totalCash = player.cash + raisedCash;
      if (totalCash < pending.amountDue) {
        return fail('INSUFFICIENT_CASH', { shortfall: pending.amountDue - totalCash });
      }

      // 原子执行抛售、抵押与偿债
      nextState = withPlayer(nextState, command.actorId, (p) => ({
        ...p,
        timber: p.timber - sellTimber,
        crystal: p.crystal - sellCrystal,
        cash: totalCash - pending.amountDue,
      }));
      for (const nodeId of validMortgageIds) {
        const node = nextState.nodes[nodeId];
        if (!node) continue;
        const goldReceived = calculateMortgageValue(
          TERRAIN_DEFINITIONS[node.terrain].basePrice,
          node.level,
          config,
        );
        nextState = withNode(nextState, nodeId, (n) => ({ ...n, mortgaged: true }));
        events.push({
          type: 'property:mortgaged',
          playerId: command.actorId,
          nodeId,
          goldReceived,
        });
      }
      if (pending.creditorId && pending.creditorId !== command.actorId) {
        nextState = withPlayer(nextState, pending.creditorId, (c) => ({
          ...c,
          cash: c.cash + pending.amountDue,
        }));
      }
      events.push({
        type: 'debt:resolved',
        playerId: command.actorId,
        amountPaid: pending.amountDue,
      });

      nextState = resumeAfterDebt(
        { ...nextState, pendingInteraction: null },
        command.actorId,
        pending.resumeStep,
        config,
      );
      if (pending.resumeStep.kind === 'AFTER_EXPEDITION_TAX') {
        nextState = checkVictoryAtTurnStart(nextState, command.actorId, events);
      }
      return ok({ nextState, events });
    }

    case 'RESOLVE_VICTORY_PROMPT': {
      const pending = state.pendingInteraction;
      if (!pending || pending.kind !== 'VICTORY_PROMPT') {
        return fail('NO_PENDING_INTERACTION');
      }
      if (command.enterEndless) {
        events.push({
          type: 'game:endlessEntered',
          turn: nextState.turn,
          playerId: command.actorId,
        });
        nextState = {
          ...nextState,
          options: { ...nextState.options, endlessMode: true },
          phase: 'PRE_ROLL_ACTION',
          pendingInteraction: null,
        };
        if (nextState.players[nextState.activePlayerId]?.bankrupt) {
          const found = findNextAlivePlayer(nextState, nextState.activePlayerIndex);
          if (found) {
            const nextId = nextState.playerOrder[found.nextIndex] ?? nextState.activePlayerId;
            nextState = {
              ...nextState,
              activePlayerIndex: found.nextIndex,
              activePlayerId: nextId,
            };
          } else {
            nextState = { ...nextState, phase: 'GAME_OVER' };
          }
        }
      } else {
        nextState = {
          ...nextState,
          phase: 'GAME_OVER',
          pendingInteraction: null,
        };
      }
      return ok({ nextState, events });
    }

    case 'SKIP_TILE_ACTION': {
      const pending = state.pendingInteraction;
      if (
        state.phase !== 'LANDING_SETTLEMENT' ||
        !pending ||
        pending.kind !== 'TILE_ACTION' ||
        pending.playerId !== command.actorId
      ) {
        return fail('NO_PENDING_INTERACTION');
      }
      nextState = { ...nextState, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
      return ok({ nextState, events });
    }

    case 'END_TURN': {
      if (state.phase !== 'POST_ROLL_ACTION' || state.pendingInteraction !== null) {
        return fail('INVALID_PHASE');
      }
      if (state.playerOrder.length === 0) {
        return fail('INVALID_PHASE');
      }

      events.push({ type: 'turn:ended', turn: state.turn, playerId: command.actorId });

      const count = state.playerOrder.length;
      let nextIndex = state.activePlayerIndex;
      let wrappedRound = false;
      let found = false;

      for (let i = 1; i <= count; i += 1) {
        const candidateIndex = (state.activePlayerIndex + i) % count;
        if (candidateIndex === 0) {
          wrappedRound = true;
        }
        const candidateId = state.playerOrder[candidateIndex];
        const candidate = candidateId ? nextState.players[candidateId] : undefined;
        if (candidate && !candidate.bankrupt) {
          nextIndex = candidateIndex;
          found = true;
          break;
        }
      }

      if (!found) {
        nextState = { ...nextState, phase: 'GAME_OVER', pendingInteraction: null };
        return ok({ nextState, events });
      }

      const nextTurn = wrappedRound ? state.turn + 1 : state.turn;
      const nextPlayerId = state.playerOrder[nextIndex] ?? command.actorId;

      if (wrappedRound) {
        nextState = tickFacilityCooldowns(nextState);
      }

      nextState = withPlayer(nextState, nextPlayerId, (p) => ({
        ...p,
        remoteUpgradeUsedThisTurn: false,
        robotReversalsThisMove: 0,
      }));

      nextState = {
        ...nextState,
        turn: nextTurn,
        activePlayerIndex: nextIndex,
        activePlayerId: nextPlayerId,
        phase: 'PRE_ROLL_ACTION',
        pendingInteraction: null,
      };
      events.push({
        type: 'turn:started',
        turn: nextTurn,
        playerId: nextPlayerId,
        weather: nextState.weather,
      });
      // 若新玩家停留在非免税格，回合初自动征收野外远征税（不足时挂起债务或 AI 自动变现），再判净现金胜利
      nextState = collectExpeditionTaxAtTurnStart(nextState, nextPlayerId, config, events);
      if (nextState.players[nextPlayerId]?.bankrupt) {
        nextState = advanceTurnAfterBankruptcy(nextState, config, events);
        return ok({ nextState, events });
      }
      nextState = checkVictoryAtTurnStart(nextState, nextPlayerId, events);
      return ok({ nextState, events });
    }
  }
}
