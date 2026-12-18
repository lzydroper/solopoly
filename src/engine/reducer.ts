import { MAX_INVENTORY_SIZE } from '../config/constants.ts';
import { err, ok, type GameError, type Result } from '../types/result.ts';
import type { GameCommand } from './commands.ts';
import type { DomainEvent } from './events.ts';
import { nextInt } from './rng.ts';
import {
  advanceMovement,
  applyFirstDiscoveryReward,
  BLACK_MARKET_BLIND_BOX_PRICE,
  grantRandomItem,
  settleLanding,
  stepIntoNode,
  tickFacilityCooldowns,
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

export function executeCommand(
  state: GameState,
  command: GameCommand,
  config: GameConfig,
): Result<CommandOutcome, GameError> {
  if (state.phase === 'GAME_OVER') {
    return fail('INVALID_PHASE');
  }
  if (command.actorId !== state.activePlayerId) {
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
      return ok({ nextState, events });
    }
  }
}
