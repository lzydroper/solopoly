import { closeRound, recordMoments } from './logbook.ts';
import { COMMISSION_CHOICES } from '../config/voyage.ts';
import { advanceVoyage, huntedLeader, awardVoyage, hasVoyageRules } from './voyage.ts';
import { MAX_INVENTORY_SIZE } from '../config/constants.ts';
import {
  ITEM_DEFINITIONS,
  isBuyableTerrain,
  MYSTERY_EVENTS,
  TERRAIN_DEFINITIONS,
} from '../config/entities.ts';
import type { PlayerId } from '../types/ids.ts';
import { err, ok, type GameError, type Result } from '../types/result.ts';
import type { GameCommand } from './commands.ts';
import {
  activateMarketManipulator,
  advanceMarketAtRoundStart,
  calculateBuyoutCost,
  calculateBuyPrice,
  calculateMortgageValue,
  calculatePropertySellValue,
  calculateRedeemCost,
  calculateUpgradeCost,
  getMarketQuote,
  getMarketSellLimit,
  getRemainingMarketSellLimit,
  resolveWeatherForTurn,
} from './economy.ts';
import type { DomainEvent } from './events.ts';
import { executeUseItem, resolveTerraformChoice } from './items.ts';
import { resolveMysteryChoice } from './mystery.ts';
import {
  applyPeriodicTurnTriggers,
  checkAndAdvanceBounties,
  executeUnlockTalent,
  getBlackMarketStallItemPrice,
  resolveLv4Evolution,
} from './progression.ts';
import { nextFloat, nextInt } from './rng.ts';
import {
  advanceMovement,
  applyEnemyToll,
  applyFirstDiscoveryReward,
  checkEliminationVictory,
  checkVictoryAtTurnStart,
  collectExpeditionTaxAtTurnStart,
  declarePlayerBankruptcy,
  FULL_INVENTORY_FALLBACK_GOLD,
  grantRandomItem,
  resolveRobotDuel,
  resumeAfterDebt,
  settleLanding,
  settleWarpArrival,
  stepIntoNode,
  tickFacilityCooldowns,
  withNode,
  withPlayer,
} from './settlement.ts';
import {
  canPerformSideAction,
  isNodeLockedByTileAction,
  type GameConfig,
  type GameState,
} from './state.ts';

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

function advanceGlobalRound(
  state: GameState,
  nextTurn: number,
  config: GameConfig,
  events: DomainEvent[],
): GameState {
  let next = tickFacilityCooldowns(state);
  next = advanceVoyage(next, config.map, nextTurn, events);
  const nextWeather = resolveWeatherForTurn(state.options.voyage === 'storm' ? 2 * nextTurn - 1 : nextTurn, config);
  if (nextWeather !== next.weather) {
    events.push({
      type: 'weather:changed',
      turn: nextTurn,
      from: next.weather,
      to: nextWeather,
    });
    next = { ...next, weather: nextWeather };
  }
  next = advanceMarketAtRoundStart(next, nextTurn, config, events);
  const resetSold: Record<string, { timber: number; crystal: number }> = {};
  for (const playerId of next.playerOrder) {
    resetSold[playerId] = { timber: 0, crystal: 0 };
  }
  return { ...next, logbook: closeRound(state), marketSoldThisRoundByPlayer: resetSold };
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
      current = advanceGlobalRound(current, nextTurn, config, events);
    }
    current = withPlayer(current, nextPlayerId, (p) => ({
      ...p,
      remoteUpgradeUsedThisTurn: false,
      robotReversalsThisMove: 0,
      activeMoveStepGoldBonus: 0,
      forcedNextNodeId: null,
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
    current = applyPeriodicTurnTriggers(current, nextPlayerId, config, events);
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

function finalizeActivePlayerBankruptcy(
  state: GameState,
  actorId: string,
  config: GameConfig,
  events: DomainEvent[],
): GameState {
  if (state.phase === 'GAME_OVER' || state.pendingInteraction?.kind === 'VICTORY_PROMPT') {
    return state;
  }
  if (state.players[actorId]?.bankrupt && state.activePlayerId === actorId) {
    return advanceTurnAfterBankruptcy(state, config, events);
  }
  return state;
}

function withLogbook(turn: number, outcome: CommandOutcome): CommandOutcome {
  const { nextState, events } = outcome;
  const recorded = recordMoments(nextState, turn, events);
  return recorded === nextState ? outcome : { nextState: recorded, events };
}

/**
 * 权威主动认输/退房清算：将指定存活玩家置为破产并安全推进回合或保留他人挂起交互。
 */
export function forfeitPlayerInState(
  state: GameState,
  playerId: PlayerId,
  config: GameConfig,
): CommandOutcome | null {
  const outcome = resolveForfeit(state, playerId, config);
  return outcome && withLogbook(state.turn, outcome);
}

function resolveForfeit(state: GameState, playerId: PlayerId, config: GameConfig): CommandOutcome | null {
  if (state.phase === 'GAME_OVER') {
    return null;
  }
  const target = state.players[playerId];
  if (!target || target.bankrupt) {
    return null;
  }

  const events: DomainEvent[] = [];
  const prevPending = state.pendingInteraction;
  let nextState = declarePlayerBankruptcy(state, playerId, null, config, events);

  if (prevPending?.kind === 'VICTORY_PROMPT') {
    if (prevPending.winnerId !== playerId) {
      // 保留原胜者的选择，但无尽续局时必须跳过离场者。
      return { nextState: { ...nextState, pendingInteraction: prevPending }, events };
    }
    const survivors = nextState.playerOrder.filter((id) => !nextState.players[id]?.bankrupt);
    if (survivors.length <= 1) {
      const winnerId = survivors[0];
      if (winnerId) events.push({ type: 'victory:triggered', winnerId, reason: 'ELIMINATION' });
      return { nextState: { ...nextState, phase: 'GAME_OVER' }, events };
    }
    return { nextState: advanceTurnAfterBankruptcy(nextState, config, events), events };
  }

  if (state.activePlayerId === playerId) {
    nextState = advanceTurnAfterBankruptcy(nextState, config, events);
    return { nextState, events };
  }

  const aliveCount = nextState.playerOrder.filter(
    (pid) => !nextState.players[pid]?.bankrupt,
  ).length;

  if (prevPending !== null) {
    if (
      (prevPending.kind === 'TILE_ACTION' || prevPending.kind === 'SHIELD_CHOICE') &&
      state.nodes[prevPending.nodeId]?.ownerId === playerId
    ) {
      nextState = {
        ...nextState,
        phase: 'POST_ROLL_ACTION',
        pendingInteraction: null,
      };
    } else if (
      prevPending.kind === 'DEBT_LIQUIDATION' &&
      prevPending.creditorId === playerId
    ) {
      if (aliveCount <= 1) {
        nextState = {
          ...nextState,
          phase: 'POST_ROLL_ACTION',
          pendingInteraction: null,
        };
      } else {
        nextState = {
          ...nextState,
          pendingInteraction: {
            ...prevPending,
            creditorId: null,
          },
        };
      }
    } else {
      nextState = {
        ...nextState,
        pendingInteraction: prevPending,
      };
    }
  }

  if (nextState.pendingInteraction === null) {
    nextState = checkEliminationVictory(nextState, events);
  }

  return { nextState, events };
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
    if (node.ownerId === playerId && isBuyableTerrain(node.terrain)) {
      const basePrice = TERRAIN_DEFINITIONS[node.terrain].basePrice;
      const mortVal = node.mortgaged ? 0 : calculateMortgageValue(basePrice, node.level, config);
      const sellVal = calculatePropertySellValue(basePrice, node.level, node.mortgaged, config);
      total += Math.max(mortVal, sellVal);
    }
  }
  return total;
}

export function executeCommand(state: GameState, command: GameCommand, config: GameConfig): Result<CommandOutcome, GameError> {
  const result = resolveCommand(state, command, config);
  if (!result.ok) return result;
  const recorded = withLogbook(state.turn, result.value);
  return recorded === result.value ? result : ok(recorded);
}

function resolveCommand(
  state: GameState,
  command: GameCommand,
  config: GameConfig,
): Result<CommandOutcome, GameError> {
  if (state.phase === 'GAME_OVER') {
    return fail('INVALID_PHASE');
  }
  if (
    command.type === 'RESOLVE_VICTORY_PROMPT' &&
    state.pendingInteraction?.kind === 'VICTORY_PROMPT'
  ) {
    const winnerId = state.pendingInteraction.winnerId;
    const winner = state.players[winnerId];
    const actor = state.players[command.actorId];
    const canResolveVictory =
      state.options.ruleProfile === 'multiplayer-symmetric'
        ? command.actorId === winnerId ||
          (winner !== undefined &&
            !winner.isHuman &&
            command.actorId === state.activePlayerId &&
            actor !== undefined &&
            !actor.isHuman)
        : command.actorId === state.activePlayerId ||
          command.actorId === winnerId ||
          (actor?.isHuman ?? false);
    if (!canResolveVictory) {
      return fail('INVALID_ACTOR');
    }
  } else if (command.actorId !== state.activePlayerId) {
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
    case 'SET_COMMISSION_REWARD': {
      if (state.pendingInteraction !== null || !canPerformSideAction(state, command.actorId)) {
        return fail('INVALID_PHASE');
      }
      if (!hasVoyageRules(state) || !COMMISSION_CHOICES.includes(command.reward)) {
        return fail('INVALID_COMMAND');
      }
      nextState = withPlayer(nextState, command.actorId, p => ({ ...p, commissionReward: command.reward }));
      return ok({ nextState, events });
    }

    case 'ROLL_DICE': {
      if (state.phase !== 'PRE_ROLL_ACTION' || state.pendingInteraction !== null) {
        return fail('INVALID_PHASE');
      }
      const actor = nextState.players[command.actorId];
      let useTwinDice = false;
      if (actor?.relics.includes('fate_twin_dice')) {
        const triggerRoll = nextFloat(nextState.rngState);
        nextState = { ...nextState, rngState: triggerRoll.nextState };
        useTwinDice = triggerRoll.value < config.balance.fateTwinDiceChance;
      }

      let diceValues: number[];
      let diceTotal: number;
      if (useTwinDice) {
        const d1 = nextInt(nextState.rngState, 1, 6);
        const d2 = nextInt(d1.nextState, 1, 6);
        nextState = { ...nextState, rngState: d2.nextState };
        diceValues = [d1.value, d2.value];
        diceTotal = d1.value + d2.value;
        events.push({
          type: 'relic:triggered',
          playerId: command.actorId,
          relicId: 'fate_twin_dice',
        });
      } else {
        const roll = nextInt(nextState.rngState, 1, 6);
        nextState = { ...nextState, rngState: roll.nextState };
        diceValues = [roll.value];
        diceTotal = roll.value;
      }

      nextState = withPlayer(nextState, command.actorId, (p) => ({
        ...p,
        robotReversalsThisMove: 0,
        activeMoveStepGoldBonus: useTwinDice ? config.balance.doubleDiceStepGold : 0,
        forcedNextNodeId: null,
      }));
      events.push({
        type: 'dice:rolled',
        playerId: command.actorId,
        values: diceValues,
        total: diceTotal,
      });
      nextState = advanceMovement(nextState, command.actorId, diceTotal, config, events);
      nextState = finalizeActivePlayerBankruptcy(nextState, command.actorId, config, events);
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
      if (stepOutcome.pausedForInteraction) {
        nextState = finalizeActivePlayerBankruptcy(nextState, command.actorId, config, events);
        return ok({ nextState, events });
      }
      if (stepOutcome.stoppedByBarricade || stepOutcome.remainingSteps <= 0) {
        nextState = withPlayer(nextState, command.actorId, (p) => ({
          ...p,
          activeMoveStepGoldBonus: 0,
          forcedNextNodeId: null,
        }));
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
      nextState = finalizeActivePlayerBankruptcy(nextState, command.actorId, config, events);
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
        true,
      );
      if (nextState.pendingInteraction?.kind === 'ITEM_OVERFLOW_CHOICE') {
        return ok({ nextState: { ...nextState, phase: 'LANDING_SETTLEMENT' }, events });
      }
      // 首登奖励领完后继续执行该格原本的设施/可购地落点结算
      nextState = settleLanding(nextState, command.actorId, config, events);
      nextState = finalizeActivePlayerBankruptcy(nextState, command.actorId, config, events);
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
        nextState = settleWarpArrival(
          { ...nextState, pendingInteraction: null }, command.actorId,
          pending.nodeId, pending.targetNodeId, config, events, 'portal',
        );
        nextState = finalizeActivePlayerBankruptcy(nextState, command.actorId, config, events);
        return ok({ nextState, events });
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
        if (player.cash < pending.blindBoxPrice) {
          // 金币不足保底领 1 建材
          const fallbackTimber = config.balance.market.blindBoxFallbackTimber;
          nextState = withPlayer(nextState, command.actorId, (p) => ({
            ...p,
            timber: p.timber + fallbackTimber,
          }));
          events.push({
            type: 'reward:granted',
            playerId: command.actorId,
            timber: fallbackTimber,
          });
        } else {
          if (player.items.length >= MAX_INVENTORY_SIZE) {
            return fail('INVENTORY_FULL', {
              current: player.items.length,
              limit: MAX_INVENTORY_SIZE,
            });
          }
          nextState = withPlayer(nextState, command.actorId, (p) => ({
            ...p,
            cash: p.cash - pending.blindBoxPrice,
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
        const itemDefinition = ITEM_DEFINITIONS[itemId];
        if (!itemDefinition) {
          return fail('INVALID_COMMAND');
        }
        const price = getBlackMarketStallItemPrice(itemId, player, config);
        if (player.cash < price) {
          return fail('INSUFFICIENT_CASH', {
            shortfall: price - player.cash,
          });
        }
        nextState = withPlayer(nextState, command.actorId, (p) => ({
          ...p,
          cash: p.cash - price,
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
      const eventDefinition = MYSTERY_EVENTS[pending.eventId];
      if (
        !eventDefinition ||
        (command.choice !== 'SAFE' && command.choice !== 'RISKY') ||
        !eventDefinition.choices[command.choice]
      ) {
        return fail('INVALID_COMMAND');
      }
      events.push({
        type: 'mystery:resolved',
        playerId: command.actorId,
        nodeId: pending.nodeId,
        eventId: pending.eventId,
        choice: command.choice,
      });
      nextState = resolveMysteryChoice(
        { ...nextState, pendingInteraction: null },
        command.actorId,
        pending.nodeId,
        pending.eventId,
        command.choice,
        events,
      );
      if (nextState.pendingInteraction?.kind === 'ITEM_OVERFLOW_CHOICE') {
        return ok({ nextState: { ...nextState, phase: 'LANDING_SETTLEMENT' }, events });
      }
      nextState = { ...nextState, phase: 'POST_ROLL_ACTION', pendingInteraction: null };
      return ok({ nextState, events });
    }

    case 'TRADE_MARKET': {
      if (!canPerformSideAction(state, command.actorId)) {
        return fail('INVALID_PHASE');
      }
      if (command.resource !== 'timber' && command.resource !== 'crystal') {
        return fail('INVALID_COMMAND');
      }
      if (command.side !== 'BUY' && command.side !== 'SELL') {
        return fail('INVALID_COMMAND');
      }
      if (!Number.isInteger(command.quantity) || command.quantity <= 0) {
        return fail('INVALID_COMMAND');
      }
      const player = nextState.players[command.actorId];
      if (!player) {
        return fail('INVALID_ACTOR');
      }
      const resource = command.resource;
      if (command.side === 'SELL') {
        const limit = getMarketSellLimit(resource, config);
        const remaining = getRemainingMarketSellLimit(
          nextState,
          command.actorId,
          resource,
          config,
        );
        if (command.quantity > remaining) {
          return fail('MARKET_SELL_LIMIT_REACHED', {
            resource,
            limit,
            remaining,
            requested: command.quantity,
          });
        }
        const owned = resource === 'timber' ? player.timber : player.crystal;
        if (owned < command.quantity) {
          return fail(
            resource === 'timber' ? 'INSUFFICIENT_TIMBER' : 'INSUFFICIENT_CRYSTAL',
            { shortfall: command.quantity - owned },
          );
        }
        const unitPrice = nextState.marketPrices[resource];
        const total = unitPrice * command.quantity;
        nextState = withPlayer(nextState, command.actorId, (current) =>
          resource === 'timber'
            ? {
                ...current,
                cash: current.cash + total,
                timber: current.timber - command.quantity,
              }
            : {
                ...current,
                cash: current.cash + total,
                crystal: current.crystal - command.quantity,
              },
        );
        const previous = nextState.marketSoldThisRoundByPlayer[command.actorId] ?? {
          timber: 0,
          crystal: 0,
        };
        const sold =
          resource === 'timber'
            ? { ...previous, timber: previous.timber + command.quantity }
            : { ...previous, crystal: previous.crystal + command.quantity };
        nextState = {
          ...nextState,
          marketSoldThisRoundByPlayer: {
            ...nextState.marketSoldThisRoundByPlayer,
            [command.actorId]: sold,
          },
        };
        events.push({
          type: 'market:traded',
          playerId: command.actorId,
          resource,
          side: 'SELL',
          quantity: command.quantity,
          unitPrice,
          total,
        });
      } else {
        const quote = getMarketQuote(nextState, resource, config);
        const total = quote.buyPrice * command.quantity;
        if (player.cash < total) {
          return fail('INSUFFICIENT_CASH', { shortfall: total - player.cash });
        }
        nextState = withPlayer(nextState, command.actorId, (current) =>
          resource === 'timber'
            ? {
                ...current,
                cash: current.cash - total,
                timber: current.timber + command.quantity,
              }
            : {
                ...current,
                cash: current.cash - total,
                crystal: current.crystal + command.quantity,
              },
        );
        events.push({
          type: 'market:traded',
          playerId: command.actorId,
          resource,
          side: 'BUY',
          quantity: command.quantity,
          unitPrice: quote.buyPrice,
          total,
        });
      }
      return ok({ nextState, events });
    }

    case 'USE_MARKET_MANIPULATOR': {
      if (
        (state.phase !== 'PRE_ROLL_ACTION' && state.phase !== 'POST_ROLL_ACTION') ||
        state.pendingInteraction !== null
      ) {
        return fail('INVALID_PHASE');
      }
      if (nextState.marketSurgeTurnsRemaining > 0) {
        return fail('ITEM_ALREADY_ACTIVE', {
          turns: nextState.marketSurgeTurnsRemaining,
        });
      }
      const player = nextState.players[command.actorId];
      if (!player?.items.includes('market_manipulator')) {
        return fail('ITEM_NOT_OWNED');
      }
      nextState = activateMarketManipulator(nextState, command.actorId, config, events);
      return ok({ nextState, events });
    }

    case 'USE_ITEM': {
      const result = executeUseItem(
        nextState,
        command.actorId,
        {
          itemId: command.itemId,
          targetNodeId: command.targetNodeId,
          bridgeId: command.bridgeId,
          diceValue: command.diceValue,
        },
        config,
        events,
      );
      if (!result.ok) {
        return result;
      }
      const finalizedUseItem = finalizeActivePlayerBankruptcy(
        result.value,
        command.actorId,
        config,
        events,
      );
      return ok({ nextState: finalizedUseItem, events });
    }

    case 'RESOLVE_TERRAFORM_CHOICE': {
      const result = resolveTerraformChoice(
        nextState,
        command.actorId,
        command.terrain,
        config,
        events,
      );
      if (!result.ok) {
        return result;
      }
      const finalizedUseItem = finalizeActivePlayerBankruptcy(
        result.value,
        command.actorId,
        config,
        events,
      );
      return ok({ nextState: finalizedUseItem, events });
    }

    case 'RESOLVE_ROBOT_DUEL': {
      const pending = state.pendingInteraction;
      if (!pending || pending.kind !== 'ROBOT_DUEL' || pending.playerId !== command.actorId) {
        return fail('NO_PENDING_INTERACTION');
      }
      nextState = resolveRobotDuel(
        nextState,
        command.actorId,
        pending.nodeId,
        pending.fromNodeId,
        pending.remainingSteps,
        pending.stoppedByBarricade,
        config,
        events,
        pending.warpArrival,
      );
      nextState = finalizeActivePlayerBankruptcy(nextState, command.actorId, config, events);
      return ok({ nextState, events });
    }

    case 'RESOLVE_ITEM_OVERFLOW': {
      const pending = state.pendingInteraction;
      if (
        !pending ||
        pending.kind !== 'ITEM_OVERFLOW_CHOICE' ||
        pending.playerId !== command.actorId
      ) {
        return fail('NO_PENDING_INTERACTION');
      }
      const player = nextState.players[command.actorId];
      if (!player) {
        return fail('INVALID_ACTOR');
      }
      if (command.replaceIndex === null) {
        nextState = withPlayer(
          { ...nextState, pendingInteraction: null, phase: pending.resumePhase },
          command.actorId,
          (p) => ({
            ...p,
            cash: p.cash + FULL_INVENTORY_FALLBACK_GOLD,
          }),
        );
        events.push({
          type: 'item:overflowResolved',
          playerId: command.actorId,
          incomingItemId: pending.incomingItemId,
          replacedItemId: null,
          discarded: true,
        });
        events.push({
          type: 'reward:granted',
          playerId: command.actorId,
          gold: FULL_INVENTORY_FALLBACK_GOLD,
        });
        if (pending.source === 'first_discovery') {
          nextState = settleLanding(nextState, command.actorId, config, events);
          nextState = finalizeActivePlayerBankruptcy(nextState, command.actorId, config, events);
        }
        return ok({ nextState, events });
      }
      if (
        !Number.isInteger(command.replaceIndex) ||
        command.replaceIndex < 0 ||
        command.replaceIndex >= player.items.length
      ) {
        return fail('INVALID_COMMAND');
      }
      const replacedItemId = player.items[command.replaceIndex] ?? null;
      const nextItems = [...player.items];
      nextItems[command.replaceIndex] = pending.incomingItemId;
      nextState = withPlayer(
        { ...nextState, pendingInteraction: null, phase: pending.resumePhase },
        command.actorId,
        (p) => ({
          ...p,
          items: nextItems,
        }),
      );
      events.push({
        type: 'item:overflowResolved',
        playerId: command.actorId,
        incomingItemId: pending.incomingItemId,
        replacedItemId,
        discarded: false,
      });
      events.push({
        type: 'reward:granted',
        playerId: command.actorId,
        itemId: pending.incomingItemId,
      });
      if (pending.source === 'first_discovery') {
        nextState = settleLanding(nextState, command.actorId, config, events);
        nextState = finalizeActivePlayerBankruptcy(nextState, command.actorId, config, events);
      }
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
      nextState = checkAndAdvanceBounties(nextState, command.actorId, 'SYNERGY_CHECK', config, events);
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
      if (node.level >= 4) {
        return fail('PROPERTY_MAX_LEVEL');
      }

      if (command.isRemote) {
        return fail('REMOTE_EVOLUTION_REQUIRES_BLUEPRINT');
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

      // Lv.3 -> Lv.4：挂起双分支进化弹窗（确认时才扣费并占用远程额度）
      if (node.level === 3) {
        nextState = {
          ...nextState,
          pendingInteraction: {
            kind: 'LV4_EVOLUTION',
            playerId: command.actorId,
            nodeId: command.nodeId,
            isRemote: command.isRemote,
          },
        };
        return ok({ nextState, events });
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
      if (huntedLeader(state)?.id === previousOwnerId) {
        nextState = awardVoyage(nextState, nextState.players[command.actorId]!, events, 'hunt');
        nextState = { ...nextState, huntClaimedTurn: state.turn };
      }
      nextState = checkAndAdvanceBounties(nextState, command.actorId, 'HOSTILE_BUYOUT', config, events);
      return ok({ nextState, events });
    }

    case 'MORTGAGE_PROPERTY': {
      const isDebtMode =
        state.phase === 'LANDING_SETTLEMENT' &&
        state.pendingInteraction?.kind === 'DEBT_LIQUIDATION' &&
        state.pendingInteraction.playerId === command.actorId;
      if (!canPerformSideAction(state, command.actorId) && !isDebtMode) {
        return fail('INVALID_PHASE');
      }
      if (isNodeLockedByTileAction(state, command.nodeId)) {
        return fail('INVALID_TARGET_NODE');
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

    case 'SELL_PROPERTY': {
      const isDebtMode =
        state.phase === 'LANDING_SETTLEMENT' &&
        state.pendingInteraction?.kind === 'DEBT_LIQUIDATION' &&
        state.pendingInteraction.playerId === command.actorId;
      if (!canPerformSideAction(state, command.actorId) && !isDebtMode) {
        return fail('INVALID_PHASE');
      }
      if (isNodeLockedByTileAction(state, command.nodeId)) {
        return fail('INVALID_TARGET_NODE');
      }
      const node = nextState.nodes[command.nodeId];
      if (!node || !isBuyableTerrain(node.terrain) || node.ownerId !== command.actorId) {
        return fail('INVALID_TARGET_NODE');
      }
      const wasMortgaged = node.mortgaged;
      const goldReceived = calculatePropertySellValue(
        TERRAIN_DEFINITIONS[node.terrain].basePrice,
        node.level,
        wasMortgaged,
        config,
      );
      nextState = withNode(nextState, command.nodeId, (n) => ({
        ...n,
        ownerId: null,
        level: 0,
        evolution: null,
        mortgaged: false,
      }));
      nextState = withPlayer(nextState, command.actorId, (p) => ({
        ...p,
        cash: p.cash + goldReceived,
      }));
      events.push({
        type: 'property:sold',
        playerId: command.actorId,
        nodeId: command.nodeId,
        wasMortgaged,
        goldReceived,
      });
      return ok({ nextState, events });
    }

    case 'LIQUIDATE_RESOURCE': {
      const pending = state.pendingInteraction;
      if (
        state.phase !== 'LANDING_SETTLEMENT' ||
        !pending ||
        pending.kind !== 'DEBT_LIQUIDATION' ||
        pending.playerId !== command.actorId
      ) {
        return fail('INVALID_PHASE');
      }
      const player = nextState.players[command.actorId];
      if (!player) {
        return fail('INVALID_ACTOR');
      }
      if (!Number.isFinite(command.quantity) || command.quantity <= 0) {
        return fail('INVALID_COMMAND');
      }
      const owned = command.resource === 'timber' ? player.timber : player.crystal;
      const qty = Math.min(owned, Math.trunc(command.quantity));
      if (qty <= 0) {
        return fail(
          command.resource === 'timber' ? 'INSUFFICIENT_TIMBER' : 'INSUFFICIENT_CRYSTAL',
          { shortfall: 1 },
        );
      }
      const unitPrice = nextState.marketPrices[command.resource];
      const total = qty * unitPrice;
      nextState = withPlayer(nextState, command.actorId, (p) => ({
        ...p,
        timber: command.resource === 'timber' ? p.timber - qty : p.timber,
        crystal: command.resource === 'crystal' ? p.crystal - qty : p.crystal,
        cash: p.cash + total,
      }));
      events.push({
        type: 'market:traded',
        playerId: command.actorId,
        resource: command.resource,
        side: 'SELL',
        quantity: qty,
        unitPrice,
        total,
      });
      return ok({ nextState, events });
    }

    case 'REDEEM_PROPERTY': {
      if (!canPerformSideAction(state, command.actorId)) {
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
      nextState = checkAndAdvanceBounties(nextState, command.actorId, 'SYNERGY_CHECK', config, events);
      return ok({ nextState, events });
    }

    case 'UNLOCK_TALENT': {
      const result = executeUnlockTalent(nextState, command.actorId, command.talentId, events);
      if (!result.ok) {
        return result;
      }
      const finalizedUseItem = finalizeActivePlayerBankruptcy(
        result.value,
        command.actorId,
        config,
        events,
      );
      return ok({ nextState: finalizedUseItem, events });
    }

    case 'RESOLVE_LV4_EVOLUTION': {
      const result = resolveLv4Evolution(
        nextState,
        command.actorId,
        command.branch ?? null,
        command.cancel === true,
        config,
        events,
      );
      if (!result.ok) {
        return result;
      }
      const finalizedUseItem = finalizeActivePlayerBankruptcy(
        result.value,
        command.actorId,
        config,
        events,
      );
      return ok({ nextState: finalizedUseItem, events });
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
      const validSellEntries: Array<{
        readonly nodeId: string;
        readonly wasMortgaged: boolean;
        readonly goldReceived: number;
      }> = [];
      const seenSell = new Set<string>();
      for (const nodeId of command.sellNodeIds ?? []) {
        if (seenSell.has(nodeId)) continue;
        seenSell.add(nodeId);
        const node = nextState.nodes[nodeId];
        if (node && isBuyableTerrain(node.terrain) && node.ownerId === command.actorId) {
          const goldReceived = calculatePropertySellValue(
            TERRAIN_DEFINITIONS[node.terrain].basePrice,
            node.level,
            node.mortgaged,
            config,
          );
          raisedCash += goldReceived;
          validSellEntries.push({ nodeId, wasMortgaged: node.mortgaged, goldReceived });
        }
      }

      const validMortgageIds: string[] = [];
      const seenMortgage = new Set<string>();
      for (const nodeId of command.mortgageNodeIds) {
        if (seenSell.has(nodeId) || seenMortgage.has(nodeId)) continue;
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

      // 原子执行抛售资源、抵押/永久抛售领地与偿债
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
      for (const entry of validSellEntries) {
        nextState = withNode(nextState, entry.nodeId, (n) => ({
          ...n,
          ownerId: null,
          level: 0,
          evolution: null,
          mortgaged: false,
        }));
        events.push({
          type: 'property:sold',
          playerId: command.actorId,
          nodeId: entry.nodeId,
          wasMortgaged: entry.wasMortgaged,
          goldReceived: entry.goldReceived,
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
        events,
      );
      if (pending.resumeStep.kind === 'AFTER_EXPEDITION_TAX') {
        nextState = checkVictoryAtTurnStart(nextState, command.actorId, events);
      }
      if (nextState.pendingInteraction === null && nextState.phase !== 'GAME_OVER') {
        nextState = checkEliminationVictory(nextState, events);
      }
      return ok({ nextState, events });
    }

    case 'RESOLVE_VICTORY_PROMPT': {
      const pending = state.pendingInteraction;
      if (!pending || pending.kind !== 'VICTORY_PROMPT') {
        return fail('NO_PENDING_INTERACTION');
      }
      if (
        command.enterEndless &&
        (pending.reason !== 'CASH_GOAL' || state.options.victoryMode !== 'dual')
      ) {
        return fail('INVALID_COMMAND');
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
        nextState = advanceGlobalRound(nextState, nextTurn, config, events);
      }

      nextState = withPlayer(nextState, nextPlayerId, (p) => ({
        ...p,
        remoteUpgradeUsedThisTurn: false,
        robotReversalsThisMove: 0,
        activeMoveStepGoldBonus: 0,
        forcedNextNodeId: null,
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
      nextState = applyPeriodicTurnTriggers(nextState, nextPlayerId, config, events);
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
