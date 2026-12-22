import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import { decideAiCommand } from '../ai/agent.ts';
import { DEFAULT_AI_COUNT, selectAiProfiles } from '../config/aiProfiles.ts';
import { DEFAULT_BALANCE_CONFIG } from '../config/balance.ts';
import { ARCHIPELAGO_V2_MAP } from '../config/mapArchipelagoV2.ts';
import type { GameCommand } from '../engine/commands.ts';
import type { DomainEvent } from '../engine/events.ts';
import { executeCommand } from '../engine/reducer.ts';
import {
  createInitialGameState,
  type GameConfig,
  type GameOptions,
  type GameState,
} from '../engine/state.ts';
import {
  appendBattleLogEntries,
  appendTickerEntries,
  extractBattleLogEntries,
  extractBattleTickerEntries,
  type BattleLogEntry,
  type BattleTickerEntry,
} from '../runtime/battleTicker.ts';
import { runtimeBus } from '../runtime/eventBus.ts';
import { EventPlaybackController } from '../runtime/playbackController.ts';
import { LocalSessionTransport } from '../runtime/transport.ts';
import type { NodeId, PlayerId } from '../types/ids.ts';
import { err, ok, type GameError, type Result } from '../types/result.ts';
import { useUiStore } from './uiStore.ts';

export const DEFAULT_GAME_CONFIG: GameConfig = {
  map: ARCHIPELAGO_V2_MAP,
  balance: DEFAULT_BALANCE_CONFIG,
};

const DEFAULT_OPTIONS: GameOptions = {
  seed: 'archipelago-v2-slice',
  humanName: '领主',
  aiPlayerIds: selectAiProfiles(DEFAULT_AI_COUNT),
  ruleProfile: 'solo',
  pressureMode: 'standard',
  victoryMode: 'dual',
  cashGoal: 15000,
};

const AI_COMMAND_BREATHER_MS = 40;
const MAX_AI_STEPS_PER_TURN = 32;

export type ClientGameCommand = GameCommand extends infer C
  ? C extends GameCommand
    ? Omit<C, 'clientSeq'>
    : never
  : never;

export interface GameStoreState {
  readonly config: GameConfig;
  readonly gameState: GameState;
  readonly selectedNodeId: NodeId | null;
  readonly lastEvents: readonly DomainEvent[];
  readonly lastError: GameError | null;
  readonly nextClientSeq: Readonly<Record<PlayerId, number>>;
  readonly isPlaybackBusy: boolean;
  readonly visualTokenOverrides: Readonly<Record<PlayerId, NodeId>>;
  readonly tickerEntries: readonly BattleTickerEntry[];
  readonly battleLogs: readonly BattleLogEntry[];
  readonly warnedAiIds: readonly PlayerId[];
  readonly dispatchCommand: (command: ClientGameCommand) => Result<void, GameError>;
  readonly selectNode: (nodeId: NodeId | null) => void;
  readonly startNewGame: (options?: Partial<GameOptions>) => void;
  readonly cancelRuntime: () => void;
  readonly clearError: () => void;
}

function buildInitialSeqs(order: readonly PlayerId[]): Record<PlayerId, number> {
  const seqs: Record<PlayerId, number> = {};
  for (const id of order) {
    seqs[id] = 1;
  }
  return seqs;
}

function computeInitialVisualOverrides(
  events: readonly DomainEvent[],
): Record<PlayerId, NodeId> {
  const overrides: Record<PlayerId, NodeId> = {};
  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    if (!ev) continue;
    if (
      (ev.type === 'token:stepped' ||
        ev.type === 'teleport:warped' ||
        ev.type === 'portal:warped') &&
      !Object.hasOwn(overrides, ev.playerId)
    ) {
      overrides[ev.playerId] = ev.fromNodeId;
    }
  }
  return overrides;
}

const transport = new LocalSessionTransport();
const playbackController = new EventPlaybackController({
  isReducedMotion: () => {
    const override = useUiStore.getState().reducedMotionOverride;
    if (override !== null) {
      return override;
    }
    if (typeof globalThis.matchMedia !== 'function') {
      return false;
    }
    return globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
  },
});
let lastDispatchError: GameError | null = null;
let sessionGeneration = 0;
let aiStepTimer: ReturnType<typeof setTimeout> | null = null;
let aiTurnKey = '';
let aiStepsThisTurn = 0;

function cancelAllRuntimeWork(): void {
  sessionGeneration += 1;
  aiTurnKey = '';
  aiStepsThisTurn = 0;
  playbackController.cancel();
  if (aiStepTimer !== null) {
    globalThis.clearTimeout(aiStepTimer);
    aiStepTimer = null;
  }
}

const initialGameState = createInitialGameState(DEFAULT_OPTIONS, DEFAULT_GAME_CONFIG);

export const useGameStore = create<GameStoreState>()(
  subscribeWithSelector((set, get) => {
    const scheduleNextAiStep = (expectedGen: number): void => {
      if (expectedGen !== sessionGeneration) {
        return;
      }
      const { gameState } = get();
      if (
        gameState.phase === 'GAME_OVER' ||
        gameState.pendingInteraction?.kind === 'VICTORY_PROMPT'
      ) {
        return;
      }
      const active = gameState.players[gameState.activePlayerId];
      if (!active || active.isHuman || active.bankrupt) {
        return;
      }

      if (aiStepTimer !== null) {
        globalThis.clearTimeout(aiStepTimer);
      }
      aiStepTimer = globalThis.setTimeout(() => {
        aiStepTimer = null;
        if (expectedGen !== sessionGeneration) {
          return;
        }
        const latest = get();
        if (
          latest.isPlaybackBusy ||
          latest.gameState.phase === 'GAME_OVER' ||
          latest.gameState.pendingInteraction?.kind === 'VICTORY_PROMPT'
        ) {
          return;
        }
        const curPlayer = latest.gameState.players[latest.gameState.activePlayerId];
        if (!curPlayer || curPlayer.isHuman || curPlayer.bankrupt) {
          return;
        }
        const currentTurnKey = `${latest.gameState.turn}:${latest.gameState.activePlayerId}`;
        if (currentTurnKey !== aiTurnKey) {
          aiTurnKey = currentTurnKey;
          aiStepsThisTurn = 0;
        }
        if (aiStepsThisTurn >= MAX_AI_STEPS_PER_TURN) {
          return;
        }
        const aiCmd = decideAiCommand(
          latest.gameState,
          latest.gameState.activePlayerId,
          latest.config,
        );
        if (!aiCmd) {
          return;
        }
        aiStepsThisTurn += 1;
        const { clientSeq: _ignoredSeq, ...clientCmd } = aiCmd;
        latest.dispatchCommand(clientCmd as ClientGameCommand);
      }, AI_COMMAND_BREATHER_MS);
    };

    transport.setHandler((envelope) => {
      const current = get();
      const fullCommand = envelope as unknown as GameCommand;
      const res = executeCommand(current.gameState, fullCommand, current.config);
      if (!res.ok) {
        lastDispatchError = res.error;
        return err(res.error);
      }
      lastDispatchError = null;

      const prevState = current.gameState;
      const nextState = res.value.nextState;
      const events = res.value.events;
      const { entries, nextWarnedAiIds } = extractBattleTickerEntries(
        prevState,
        nextState,
        events,
        current.config,
        current.warnedAiIds,
      );
      const nextTicker = appendTickerEntries(current.tickerEntries, entries);
      const logIncoming = extractBattleLogEntries(prevState, nextState, events, current.config);
      const nextLogs = appendBattleLogEntries(current.battleLogs, logIncoming);
      const initialOverrides = computeInitialVisualOverrides(events);
      const gen = sessionGeneration;

      set((s) => ({
        gameState: nextState,
        lastEvents: events,
        lastError: null,
        nextClientSeq: {
          ...s.nextClientSeq,
          [fullCommand.actorId]: fullCommand.clientSeq + 1,
        },
        isPlaybackBusy: true,
        visualTokenOverrides: initialOverrides,
        tickerEntries: nextTicker,
        battleLogs: nextLogs,
        warnedAiIds: nextWarnedAiIds,
      }));

      playbackController.enqueue(events, {
        isHumanActor: (pid) =>
          nextState.players[pid]?.isHuman ?? prevState.players[pid]?.isHuman ?? false,
        onEvent: (ev) => {
          if (gen !== sessionGeneration) {
            return;
          }
          if (
            ev.type === 'token:stepped' ||
            ev.type === 'teleport:warped' ||
            ev.type === 'portal:warped'
          ) {
            set((s) => ({
              visualTokenOverrides: {
                ...s.visualTokenOverrides,
                [ev.playerId]: ev.toNodeId,
              },
            }));
            runtimeBus.emit('camera:focusNode', { nodeId: ev.toNodeId, source: 'auto' });
            runtimeBus.emit('audio:playSfx', { sfxId: 'token_step' });
          } else if (ev.type === 'dice:rolled') {
            runtimeBus.emit('audio:playSfx', { sfxId: 'dice_roll' });
          } else if (ev.type === 'stamp:collected') {
            runtimeBus.emit('audio:playSfx', { sfxId: 'wax_stamp' });
            const pos = get().visualTokenOverrides[ev.playerId] ?? nextState.players[ev.playerId]?.position;
            if (pos) {
              runtimeBus.emit('vfx:floatingText', { nodeId: pos, text: '盖章!', tone: 'gold' });
            }
          } else if (ev.type === 'harbor:settled') {
            runtimeBus.emit('audio:playSfx', { sfxId: 'coin_cascade' });
            const pos = get().visualTokenOverrides[ev.playerId] ?? nextState.players[ev.playerId]?.position;
            if (pos) {
              runtimeBus.emit('vfx:burst', { nodeId: pos, colorHex: 0xd4942a, count: ev.stamps >= 3 ? 28 : 16 });
              runtimeBus.emit('vfx:floatingText', {
                nodeId: pos,
                text: `+${ev.goldEarned}`,
                tone: 'gold',
              });
            }
          } else if (ev.type === 'robot:duelResolved') {
            runtimeBus.emit('audio:playSfx', { sfxId: 'robot_duel' });
            if (!ev.won && ev.penaltyGold > 0) {
              runtimeBus.emit('vfx:floatingText', {
                nodeId: ev.nodeId,
                text: `-${ev.penaltyGold}`,
                tone: 'danger',
              });
            }
          } else if (ev.type === 'robot:destroyed') {
            if (ev.poolWon > 0) {
              runtimeBus.emit('audio:playSfx', { sfxId: 'coin_cascade' });
            }
            runtimeBus.emit('vfx:burst', { nodeId: ev.nodeId, colorHex: 0xe2a63c, count: 24 });
            if (ev.poolWon > 0) {
              runtimeBus.emit('vfx:floatingText', {
                nodeId: ev.nodeId,
                text: `+${ev.poolWon}`,
                tone: 'success',
              });
            }
          } else if (ev.type === 'toll:paid') {
            const payerCash = Math.max(1, prevState.players[ev.payerId]?.cash ?? 1);
            const payerIsHuman = nextState.players[ev.payerId]?.isHuman === true;
            if (ev.amount >= payerCash * 0.3) {
              runtimeBus.emit('audio:playSfx', { sfxId: 'danger_gong' });
              if (payerIsHuman) {
                runtimeBus.emit('vfx:dangerFlash', { active: true });
              }
            }
            runtimeBus.emit('vfx:floatingText', {
              nodeId: ev.nodeId,
              text: `-${ev.amount}`,
              tone: 'danger',
            });
          } else if (ev.type === 'bridge:toggled') {
            runtimeBus.emit('audio:playSfx', { sfxId: 'bridge_toggle' });
            const bridge = get().config.map.bridges.find((b) => b.id === ev.bridgeId);
            if (bridge) {
              runtimeBus.emit('camera:focusNode', { nodeId: bridge.from, source: 'auto' });
            }
          } else if (ev.type === 'property:evolved') {
            runtimeBus.emit('audio:playSfx', { sfxId: 'fortress_horn' });
            runtimeBus.emit('vfx:burst', { nodeId: ev.nodeId, colorHex: 0x6b3fa0, count: 20 });
          }
        },
        onComplete: () => {
          if (gen !== sessionGeneration || playbackController.isPlaying) {
            return;
          }
          set({
            visualTokenOverrides: {},
            isPlaybackBusy: false,
          });
          scheduleNextAiStep(gen);
        },
      });

      return ok(undefined);
    });

    return {
      config: DEFAULT_GAME_CONFIG,
      gameState: initialGameState,
      selectedNodeId: null,
      lastEvents: [],
      lastError: null,
      nextClientSeq: buildInitialSeqs(initialGameState.playerOrder),
      isPlaybackBusy: false,
      visualTokenOverrides: {},
      tickerEntries: [],
      battleLogs: [],
      warnedAiIds: [],

      dispatchCommand: (partialCommand) => {
        const current = get();
        if (
          current.isPlaybackBusy &&
          current.gameState.players[partialCommand.actorId]?.isHuman === true
        ) {
          return err({ code: 'INVALID_PHASE', messageKey: 'INVALID_PHASE' });
        }
        const seq = current.nextClientSeq[partialCommand.actorId] ?? 1;
        const fullCommand = { ...partialCommand, clientSeq: seq } as GameCommand;
        const dispatched = transport.dispatch(fullCommand);
        if (!dispatched.ok) {
          const error = lastDispatchError ?? dispatched.error;
          set({ lastError: error });
          return err(error);
        }
        return ok(undefined);
      },

      selectNode: (nodeId) => set({ selectedNodeId: nodeId }),

      startNewGame: (override) => {
        cancelAllRuntimeWork();
        const options: GameOptions = {
          ...DEFAULT_OPTIONS,
          ...override,
        };
        const nextGame = createInitialGameState(options, get().config);
        set({
          gameState: nextGame,
          selectedNodeId: null,
          lastEvents: [],
          lastError: null,
          nextClientSeq: buildInitialSeqs(nextGame.playerOrder),
          isPlaybackBusy: false,
          visualTokenOverrides: {},
          tickerEntries: [],
          battleLogs: [],
          warnedAiIds: [],
        });
        runtimeBus.emit('board:reset', {});
      },

      cancelRuntime: () => {
        cancelAllRuntimeWork();
        set({
          isPlaybackBusy: false,
          visualTokenOverrides: {},
        });
      },

      clearError: () => set({ lastError: null }),
    };
  }),
);
