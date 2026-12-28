import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import { decideAiCommand } from '../ai/agent.ts';
import { DEFAULT_AI_COUNT, selectAiProfiles } from '../config/aiProfiles.ts';
import { DEFAULT_BALANCE_CONFIG } from '../config/balance.ts';
import { ITEM_DEFINITIONS, RELIC_DEFINITIONS } from '../config/entities.ts';
import { ARCHIPELAGO_V2_MAP } from '../config/mapArchipelagoV2.ts';
import {
  DEFAULT_MAP_ID,
  normalizeMapSeed,
  resolveEffectiveProceduralSeed,
  type MapId,
} from '../config/mapRegistry.ts';
import type { GameCommand } from '../engine/commands.ts';
import type { DomainEvent } from '../engine/events.ts';
import { resolveMapDefinition } from '../engine/mapGenerator.ts';
import { executeCommand } from '../engine/reducer.ts';
import { findRngStateForForcedDice } from '../engine/rng.ts';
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
import {
  EventPlaybackController,
  hasTimedPlaybackEvents,
} from '../runtime/playbackController.ts';
import { projectPlaybackEventOntoVisualState } from '../runtime/playbackProjection.ts';
import { clearRemoteSession, saveRemoteSession } from '../runtime/remoteSessionStorage.ts';
import {
  LocalSessionTransport,
  WebSocketSessionTransport,
  type GameSessionTransport,
  type WebSocketConnectionStatus,
  type WebSocketLike,
} from '../runtime/transport.ts';
import {
  DEFAULT_MAX_RECONNECT_ATTEMPTS,
  type RoomTimerSyncMeta,
} from '../runtime/webSocketTransport.ts';
import {
  DEFAULT_TURN_DURATION_SEC,
  type RoomConfig,
  ROOM_EMOTE_COOLDOWN_MS,
  type RoomEmoteId,
  type RoomJoinResult,
  type RoomLobbySnapshot,
} from '../runtime/roomProtocol.ts';
import { extractCompendiumProgress, recordRunConclusion } from '../storage/compendium.ts';
import { gamePersistence } from '../storage/persistence.ts';
import { createDefaultMetaCompendium, type MetaCompendiumRecord } from '../storage/schemas.ts';
import type { NodeId, PlayerId } from '../types/ids.ts';
import { err, ok, type GameError, type Result } from '../types/result.ts';
import { useUiStore } from './uiStore.ts';

export const DEFAULT_GAME_CONFIG: GameConfig = {
  map: ARCHIPELAGO_V2_MAP,
  balance: DEFAULT_BALANCE_CONFIG,
};

function resolveStoreGameConfig(
  currentConfig: GameConfig,
  mapId?: MapId | string,
  mapSeed?: string | null,
): GameConfig {
  const effectiveMapId = mapId ?? DEFAULT_MAP_ID;
  const effectiveSeed =
    effectiveMapId === 'procedural' ? resolveEffectiveProceduralSeed(mapSeed) : '';
  const targetId =
    effectiveMapId === 'procedural' ? `procedural:${effectiveSeed}` : effectiveMapId;
  if (currentConfig.map.id === targetId) {
    return currentConfig;
  }
  return {
    ...currentConfig,
    map: resolveMapDefinition(effectiveMapId, effectiveSeed),
  };
}

const DEFAULT_OPTIONS: GameOptions = {
  seed: 'archipelago-v2-slice',
  humanName: '领主',
  aiPlayerIds: selectAiProfiles(DEFAULT_AI_COUNT),
  ruleProfile: 'solo',
  pressureMode: 'standard',
  victoryMode: 'dual',
  cashGoal: DEFAULT_BALANCE_CONFIG.defaultCashGoal,
};

const AI_COMMAND_BREATHER_MS = 500;
const MAX_AI_STEPS_PER_TURN = 32;

export type ClientGameCommand = GameCommand extends infer C
  ? C extends GameCommand
    ? Omit<C, 'clientSeq'>
    : never
  : never;

export type RunEndKind =
  | 'CASH_GOAL_WIN'
  | 'ELIMINATION_WIN'
  | 'AI_VICTORY'
  | 'BANKRUPT'
  | 'SURRENDER';

export interface RunEndSummary {
  readonly kind: RunEndKind;
  readonly winnerId: PlayerId | null;
  readonly winnerName: string | null;
  readonly turn: number;
  readonly humanCash: number;
  readonly sessionNewUnlocks: number;
  readonly runOrigin?: 'local' | 'remote';
  readonly winnerForfeitedDuringPrompt?: boolean;
}

export interface RemoteEmoteNotice {
  readonly id: string;
  readonly seatId: string;
  readonly playerId: PlayerId;
  readonly displayName: string;
  readonly nodeId?: string;
  readonly emoteId: RoomEmoteId;
  readonly receivedAtMs: number;
}

export interface RemoteRoomSessionState {
  readonly roomCode: string;
  readonly seatId: string;
  readonly playerId: PlayerId;
  readonly sessionToken: string;
  readonly snapshot: RoomLobbySnapshot | null;
  readonly stateVersion: number;
  readonly connectionStatus: WebSocketConnectionStatus;
  readonly lastRoomError: string | null;
  readonly turnDeadlineMs: number | null;
  readonly turnDurationSec: number;
  readonly timerOwnerId: PlayerId | null;
  readonly serverOffsetMs: number;
  readonly reconnectAttempt: number;
  readonly maxReconnectAttempts: number;
  readonly activeEmote: RemoteEmoteNotice | null;
  readonly emoteReadyAtMs?: number;
}

function resolveLocalPlayer(state: GameState, localPlayerId: PlayerId) {
  return (
    state.players[localPlayerId] ??
    state.players.human ??
    Object.values(state.players).find((p) => p.isHuman)
  );
}

export function resolveRunEndFromTransition(
  prevState: GameState,
  nextState: GameState,
  events: readonly DomainEvent[],
  sessionNewUnlocks: number,
  localPlayerId: PlayerId = 'human',
): RunEndSummary | null {
  const human = resolveLocalPlayer(nextState, localPlayerId);
  const humanId = human?.id ?? localPlayerId;
  const prevHuman = prevState.players[humanId];
  const humanJustBankrupted =
    prevHuman !== undefined &&
    !prevHuman.bankrupt &&
    human !== undefined &&
    human.bankrupt === true;
  const enteredGameOver =
    prevState.phase !== 'GAME_OVER' && nextState.phase === 'GAME_OVER';

  if (!enteredGameOver && !humanJustBankrupted) {
    return null;
  }

  const promptWin =
    prevState.pendingInteraction?.kind === 'VICTORY_PROMPT'
      ? prevState.pendingInteraction
      : null;
  let victoryEvent: Extract<DomainEvent, { type: 'victory:triggered' }> | null = null;
  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    if (ev && ev.type === 'victory:triggered') {
      victoryEvent = ev;
    }
  }

  if (enteredGameOver) {
    const promptWinnerForfeited =
      promptWin !== null && nextState.players[promptWin.winnerId]?.bankrupt === true;
    const fallbackPromptWinner = promptWinnerForfeited ? null : promptWin;
    const winnerId = victoryEvent?.winnerId ?? fallbackPromptWinner?.winnerId ?? null;
    const winReason = victoryEvent?.reason ?? fallbackPromptWinner?.reason ?? null;
    if (winnerId !== null) {
      const winnerName =
        nextState.players[winnerId]?.name ??
        prevState.players[winnerId]?.name ??
        winnerId;
      if (winnerId === humanId) {
        return {
          kind: winReason === 'ELIMINATION' ? 'ELIMINATION_WIN' : 'CASH_GOAL_WIN',
          winnerId,
          winnerName,
          turn: nextState.turn,
          humanCash: human?.cash ?? 0,
          sessionNewUnlocks,
          ...(promptWinnerForfeited && promptWin.winnerId !== humanId
            ? { winnerForfeitedDuringPrompt: true }
            : {}),
        };
      }
      return {
        kind: 'AI_VICTORY',
        winnerId,
        winnerName,
        turn: nextState.turn,
        humanCash: human?.cash ?? 0,
        sessionNewUnlocks,
      };
    }

    const rivalIds = nextState.playerOrder.filter((pid) => pid !== humanId);
    const allRivalsBankrupt =
      rivalIds.length > 0 && rivalIds.every((pid) => nextState.players[pid]?.bankrupt === true);

    if (human && !human.bankrupt && allRivalsBankrupt) {
      return {
        kind: 'ELIMINATION_WIN',
        winnerId: human.id,
        winnerName: human.name,
        turn: nextState.turn,
        humanCash: human.cash,
        sessionNewUnlocks,
      };
    }
    if (human?.bankrupt === true) {
      return {
        kind: 'BANKRUPT',
        winnerId: null,
        winnerName: null,
        turn: nextState.turn,
        humanCash: human.cash,
        sessionNewUnlocks,
      };
    }
    if (
      human &&
      !human.bankrupt &&
      nextState.options.victoryMode === 'dual' &&
      human.cash >= nextState.options.cashGoal
    ) {
      return {
        kind: 'CASH_GOAL_WIN',
        winnerId: human.id,
        winnerName: human.name,
        turn: nextState.turn,
        humanCash: human.cash,
        sessionNewUnlocks,
      };
    }
    const rivalWinner = rivalIds
      .map((pid) => nextState.players[pid])
      .find(
        (p) =>
          p !== undefined &&
          !p.bankrupt &&
          nextState.options.victoryMode === 'dual' &&
          p.cash >= nextState.options.cashGoal,
      );
    if (rivalWinner) {
      return {
        kind: 'AI_VICTORY',
        winnerId: rivalWinner.id,
        winnerName: rivalWinner.name,
        turn: nextState.turn,
        humanCash: human?.cash ?? 0,
        sessionNewUnlocks,
      };
    }
    return {
      kind: 'BANKRUPT',
      winnerId: null,
      winnerName: null,
      turn: nextState.turn,
      humanCash: human?.cash ?? 0,
      sessionNewUnlocks,
    };
  }

  return {
    kind: 'BANKRUPT',
    winnerId: null,
    winnerName: null,
    turn: nextState.turn,
    humanCash: human?.cash ?? 0,
    sessionNewUnlocks,
  };
}

export function resolveRunEndFromHydratedState(
  state: GameState,
  localPlayerId: PlayerId = 'human',
): RunEndSummary | null {
  const human = resolveLocalPlayer(state, localPlayerId);
  const humanId = human?.id ?? localPlayerId;
  if (state.phase !== 'GAME_OVER' && human?.bankrupt !== true) {
    return null;
  }
  if (human?.bankrupt === true) {
    return {
      kind: 'BANKRUPT',
      winnerId: null,
      winnerName: null,
      turn: state.turn,
      humanCash: human.cash,
      sessionNewUnlocks: 0,
    };
  }
  const rivalIds = state.playerOrder.filter((pid) => pid !== humanId);
  const allRivalsBankrupt =
    rivalIds.length > 0 && rivalIds.every((pid) => state.players[pid]?.bankrupt === true);
  if (human && allRivalsBankrupt) {
    return {
      kind: 'ELIMINATION_WIN',
      winnerId: human.id,
      winnerName: human.name,
      turn: state.turn,
      humanCash: human.cash,
      sessionNewUnlocks: 0,
    };
  }
  if (
    human &&
    state.options.victoryMode === 'dual' &&
    human.cash >= state.options.cashGoal
  ) {
    return {
      kind: 'CASH_GOAL_WIN',
      winnerId: human.id,
      winnerName: human.name,
      turn: state.turn,
      humanCash: human.cash,
      sessionNewUnlocks: 0,
    };
  }
  const rivalWinner = rivalIds
    .map((pid) => state.players[pid])
    .find(
      (p) =>
        p !== undefined &&
        !p.bankrupt &&
        state.options.victoryMode === 'dual' &&
        p.cash >= state.options.cashGoal,
    );
  if (rivalWinner) {
    return {
      kind: 'AI_VICTORY',
      winnerId: rivalWinner.id,
      winnerName: rivalWinner.name,
      turn: state.turn,
      humanCash: human?.cash ?? 0,
      sessionNewUnlocks: 0,
    };
  }
  return {
    kind: 'BANKRUPT',
    winnerId: null,
    winnerName: null,
    turn: state.turn,
    humanCash: human?.cash ?? 0,
    sessionNewUnlocks: 0,
  };
}

export interface GameStoreState {
  readonly config: GameConfig;
  readonly gameState: GameState;
  readonly localPlayerId: PlayerId;
  readonly transportMode: 'local' | 'remote';
  readonly remoteRoom: RemoteRoomSessionState | null;
  readonly selectedNodeId: NodeId | null;
  readonly lastEvents: readonly DomainEvent[];
  readonly lastError: GameError | null;
  readonly nextClientSeq: Readonly<Record<PlayerId, number>>;
  readonly isPlaybackBusy: boolean;
  readonly visualTokenOverrides: Readonly<Record<PlayerId, NodeId>>;
  readonly tickerEntries: readonly BattleTickerEntry[];
  readonly battleLogs: readonly BattleLogEntry[];
  readonly warnedAiIds: readonly PlayerId[];
  readonly compendiumUnseenCount: number;
  readonly sessionNewUnlockCount: number;
  readonly runEndSummary: RunEndSummary | null;
  readonly devForcedDice?: number | null;
  readonly dispatchCommand: (command: ClientGameCommand) => Result<void, GameError>;
  readonly selectNode: (nodeId: NodeId | null) => void;
  readonly startNewGame: (options?: Partial<GameOptions>) => void;
  readonly hydrateSavedRun: (savedState: GameState) => void;
  readonly connectRemoteRoom: (
    joinResult: RoomJoinResult,
    options?: { readonly createWebSocket?: (url: string) => WebSocketLike },
  ) => void;
  readonly updateRemoteRoomConfig: (config: RoomConfig) => Result<void, GameError>;
  readonly startRemoteRoomGame: () => Result<void, GameError>;
  readonly reconnectRemoteRoomNow: () => void;
  readonly resumeRemoteManualControl: () => Result<void, GameError>;
  readonly sendRemoteEmote: (emoteId: RoomEmoteId, nodeId?: string) => Result<void, GameError>;
  readonly clearActiveRemoteEmote: () => void;
  readonly leaveWaitingRoom: () => boolean;
  readonly disconnectRemoteRoom: () => void;
  readonly setDevForcedDice?: (value: number | null) => void;
  readonly applyDevGameState?: (nextState: GameState) => void;
  readonly resumeActiveTurn: () => void;
  readonly clearSavedRun: () => void;
  readonly cancelRuntime: () => void;
  readonly refreshCompendiumUnseenCount: () => void;
  readonly recordSurrenderConclusion: () => boolean;
  readonly clearRemoteRoomError: () => void;
  readonly clearError: () => void;
}

function buildSeqsFromGameState(state: GameState): Record<PlayerId, number> {
  const seqs: Record<PlayerId, number> = {};
  for (const id of state.playerOrder) {
    const lastSeq = state.lastSeqByPlayer[id] ?? 0;
    seqs[id] = Math.max(1, lastSeq + 1);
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

const localTransport = new LocalSessionTransport();
let remoteTransport: WebSocketSessionTransport | null = null;
let activeTransport: GameSessionTransport = localTransport;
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
function extractEventIndexFromEntryId(id: string): number | null {
  const match = /_ev(\d+)_/.exec(id);
  if (!match) return null;
  const idx = Number(match[1]);
  return Number.isInteger(idx) ? idx : null;
}

function partitionEntriesByEventIndex<T extends { readonly id: string }>(
  entries: readonly T[],
): {
  readonly byEventIndex: Map<number, T[]>;
  readonly trailing: T[];
} {
  const byEventIndex = new Map<number, T[]>();
  const trailing: T[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (!entry) continue;
    const evIdx = extractEventIndexFromEntryId(entry.id);
    if (evIdx === null) {
      trailing.push(entry);
    } else {
      const bucket = byEventIndex.get(evIdx);
      if (bucket) {
        bucket.push(entry);
      } else {
        byEventIndex.set(evIdx, [entry]);
      }
    }
  }
  return { byEventIndex, trailing };
}

let lastDispatchError: GameError | null = null;
let sessionGeneration = 0;
let aiStepTimer: ReturnType<typeof setTimeout> | null = null;
let aiTurnKey = '';
let aiStepsThisTurn = 0;
let runConclusionRecorded = false;
let cachedCompendium: MetaCompendiumRecord | null = null;
let committedGameState: GameState | null = null;
let committedWarnedAiIds: readonly PlayerId[] | null = null;
const pendingStagedFlushers: Array<() => void> = [];
const pendingRemoteSeqs = new Set<number>();

function readCurrentCompendium(forceRefresh = false): MetaCompendiumRecord {
  if (!forceRefresh && cachedCompendium !== null) {
    return cachedCompendium;
  }
  const res = gamePersistence.loadMetaCompendium();
  cachedCompendium = res.ok ? res.value : createDefaultMetaCompendium();
  return cachedCompendium;
}

function disposeRemoteTransport(): void {
  pendingRemoteSeqs.clear();
  if (remoteTransport !== null) {
    remoteTransport.dispose();
    remoteTransport = null;
  }
  activeTransport = localTransport;
}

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

// 冷启动惰性水合（DF1）：模块加载期禁止执行全量 Zod active-run 校验，
// 大厅通过 readActiveRunSummary() 零全量校验展示续玩卡，点击「继续上次战局」时再 hydrateSavedRun()。
const initialGameState = createInitialGameState(DEFAULT_OPTIONS, DEFAULT_GAME_CONFIG);

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  const flushOnUnload = (): void => {
    gamePersistence.flushPendingActiveRunSave();
  };
  window.addEventListener('pagehide', flushOnUnload);
  window.addEventListener('beforeunload', flushOnUnload);
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      gamePersistence.flushPendingActiveRunSave();
    }
  });
}

export const useGameStore = create<GameStoreState>()(
  subscribeWithSelector((set, get) => {
    let timerSnapshotRevision = 0;

    const requestLeave = (waitingOnly: boolean): boolean => {
      const result = remoteTransport?.leaveRoom(waitingOnly);
      if (result?.ok) return true;
      const message = '退房未发送，请重连后重试。已保留房间凭证。';
      set((s) => s.remoteRoom ? { remoteRoom: { ...s.remoteRoom, lastRoomError: message } } : s);
      runtimeBus.emit('ui:showToast', { message, tone: 'warning' });
      return false;
    };

    const scheduleNextAiStep = (expectedGen: number): void => {
      if (expectedGen !== sessionGeneration) {
        return;
      }
      const { gameState, runEndSummary, transportMode, localPlayerId } = get();
      if (transportMode === 'remote') {
        return;
      }
      const humanPlayer = resolveLocalPlayer(gameState, localPlayerId);
      if (
        runEndSummary !== null ||
        humanPlayer?.bankrupt === true ||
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
        if (latest.transportMode === 'remote') {
          return;
        }
        const latestHuman = resolveLocalPlayer(latest.gameState, latest.localPlayerId);
        if (
          latest.isPlaybackBusy ||
          latest.runEndSummary !== null ||
          latestHuman?.bankrupt === true ||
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
        // 预算只限制可选行动，不能截断必选交互或停在当前席位。
        const aiCmd = decideAiCommand(
          latest.gameState,
          latest.gameState.activePlayerId,
          latest.config,
          undefined,
          aiStepsThisTurn >= MAX_AI_STEPS_PER_TURN,
        );
        if (!aiCmd) {
          return;
        }
        aiStepsThisTurn += 1;
        const { clientSeq: _ignoredSeq, ...clientCmd } = aiCmd;
        latest.dispatchCommand(clientCmd as ClientGameCommand);
      }, gameState.pendingInteraction?.kind === 'JUNCTION_CHOICE' ? 0 :
        aiTurnKey === `${gameState.turn}:${gameState.activePlayerId}` ? 100 : AI_COMMAND_BREATHER_MS);
    };

    const applyStateTransition = (
      prevState: GameState,
      nextState: GameState,
      events: readonly DomainEvent[],
      opts: {
        readonly persistLocal: boolean;
        readonly stateVersion?: number;
        readonly serverTimeMs?: number;
        readonly timerMeta?: RoomTimerSyncMeta;
        readonly actorCommand?: { readonly actorId: PlayerId; readonly clientSeq: number };
      },
    ): void => {
      const current = get();
      const localId = current.localPlayerId;
      const baseWarnedAiIds = committedWarnedAiIds ?? current.warnedAiIds;
      const { entries, nextWarnedAiIds } = extractBattleTickerEntries(
        prevState,
        nextState,
        events,
        current.config,
        baseWarnedAiIds,
        localId,
      );
      const logIncoming = extractBattleLogEntries(
        prevState,
        nextState,
        events,
        current.config,
        localId,
      );
      const initialOverrides = computeInitialVisualOverrides(events);
      const gen = sessionGeneration;

      const compUpdate = extractCompendiumProgress(
        readCurrentCompendium(),
        prevState,
        nextState,
        events,
        {
          conclusionAlreadyRecorded: runConclusionRecorded,
          localPlayerId: localId,
        },
      );
      if (compUpdate.recordedConclusion) {
        runConclusionRecorded = true;
      }
      if (compUpdate.changed) {
        const saved = gamePersistence.saveMetaCompendium(compUpdate.nextRecord);
        cachedCompendium = saved.ok ? saved.value : compUpdate.nextRecord;
      }

      const nextSessionNewUnlocks =
        current.sessionNewUnlockCount + compUpdate.newlyUnlockedKeys.length;
      const resolvedTransitionEnd =
        current.runEndSummary ??
        resolveRunEndFromTransition(
          prevState,
          nextState,
          events,
          nextSessionNewUnlocks,
          localId,
        );
      const nextRunEndSummary =
        resolvedTransitionEnd !== null && !opts.persistLocal && !resolvedTransitionEnd.runOrigin
          ? { ...resolvedTransitionEnd, runOrigin: 'remote' as const }
          : resolvedTransitionEnd;

      const isHumanActor = (pid: PlayerId): boolean =>
        nextState.players[pid]?.isHuman ?? prevState.players[pid]?.isHuman ?? false;
      const batchHasTimedEvents = hasTimedPlaybackEvents(events, isHumanActor);
      const shouldStageVisual = playbackController.isPlaying || batchHasTimedEvents;

      const stagedTicker = shouldStageVisual ? partitionEntriesByEventIndex(entries) : null;
      const stagedLogs = shouldStageVisual ? partitionEntriesByEventIndex(logIncoming) : null;
      const emittedEventIndices = new Set<number>();
      // 同一版本的房间快照也可能晚于事件到达，旧播演不能覆盖新计时。
      const timerRevision = timerSnapshotRevision;
      let batchFlushed = false;

      const flushBatchRemaining = (): void => {
        if (batchFlushed) return;
        batchFlushed = true;
        const remainingTickers: BattleTickerEntry[] = [];
        const remainingLogs: BattleLogEntry[] = [];
        if (stagedTicker) {
          for (const [evIdx, list] of stagedTicker.byEventIndex) {
            if (!emittedEventIndices.has(evIdx)) {
              remainingTickers.push(...list);
            }
          }
          remainingTickers.push(...stagedTicker.trailing);
        }
        if (stagedLogs) {
          for (const [evIdx, list] of stagedLogs.byEventIndex) {
            if (!emittedEventIndices.has(evIdx)) {
              remainingLogs.push(...list);
            }
          }
          remainingLogs.push(...stagedLogs.trailing);
        }
        set((s) => ({
          ...(remainingTickers.length > 0
            ? { tickerEntries: appendTickerEntries(s.tickerEntries, remainingTickers) }
            : {}),
          ...(remainingLogs.length > 0
            ? { battleLogs: appendBattleLogEntries(s.battleLogs, remainingLogs) }
            : {}),
          warnedAiIds: nextWarnedAiIds,
          compendiumUnseenCount: compUpdate.nextRecord.unseenIds.length,
          ...(timerRevision === timerSnapshotRevision && opts.timerMeta !== undefined && s.remoteRoom !== null
            ? {
                remoteRoom: {
                  ...s.remoteRoom,
                  ...(opts.timerMeta.turnDeadlineMs !== undefined
                    ? { turnDeadlineMs: opts.timerMeta.turnDeadlineMs }
                    : {}),
                  ...(opts.timerMeta.timerOwnerId !== undefined
                    ? { timerOwnerId: opts.timerMeta.timerOwnerId }
                    : {}),
                  ...(opts.timerMeta.turnDurationSec !== undefined
                    ? { turnDurationSec: opts.timerMeta.turnDurationSec }
                    : {}),
                },
              }
            : {}),
        }));
      };

      // 权威终态先落锁：持久化、联机版本号与防剧透中断兜底严格基于 nextState
      committedGameState = shouldStageVisual ? nextState : null;
      committedWarnedAiIds = shouldStageVisual ? nextWarnedAiIds : null;
      if (shouldStageVisual) {
        pendingStagedFlushers.push(flushBatchRemaining);
      }

      set((s) => {
        const syncedSeqs = buildSeqsFromGameState(nextState);
        const mergedSeqs: Record<PlayerId, number> = opts.persistLocal
          ? { ...syncedSeqs }
          : { ...s.nextClientSeq, ...syncedSeqs };
        if (!opts.persistLocal) {
          for (const [pid, syncedVal] of Object.entries(syncedSeqs)) {
            mergedSeqs[pid] = Math.max(s.nextClientSeq[pid] ?? 1, syncedVal);
          }
        }
        if (opts.actorCommand) {
          mergedSeqs[opts.actorCommand.actorId] = Math.max(
            syncedSeqs[opts.actorCommand.actorId] ?? 1,
            opts.actorCommand.clientSeq + 1,
          );
        }
        return {
          // 存在定时播演时保持当前视觉态（新批次从 prevState 起步，队列中已有批次时等待前批收尾后再切换），
          // 战况播报、日志、图鉴未读数与联机倒计时归属随播演同步呈现，杜绝 t=0 提前剧透
          gameState: shouldStageVisual ? (s.isPlaybackBusy ? s.gameState : prevState) : nextState,
          lastEvents: events,
          lastError: null,
          nextClientSeq: mergedSeqs,
          isPlaybackBusy: shouldStageVisual,
          visualTokenOverrides: shouldStageVisual
            ? s.isPlaybackBusy
              ? s.visualTokenOverrides
              : initialOverrides
            : {},
          ...(shouldStageVisual
            ? {}
            : {
                tickerEntries: appendTickerEntries(s.tickerEntries, entries),
                battleLogs: appendBattleLogEntries(s.battleLogs, logIncoming),
                warnedAiIds: nextWarnedAiIds,
                compendiumUnseenCount: compUpdate.nextRecord.unseenIds.length,
              }),
          sessionNewUnlockCount: nextSessionNewUnlocks,
          runEndSummary: nextRunEndSummary,
          ...(opts.stateVersion !== undefined && s.remoteRoom !== null
            ? {
                remoteRoom: {
                  ...s.remoteRoom,
                  stateVersion: opts.stateVersion,
                  lastRoomError: null,
                  ...(opts.serverTimeMs !== undefined
                    ? { serverOffsetMs: opts.serverTimeMs - Date.now() }
                    : {}),
                  ...(!shouldStageVisual && opts.timerMeta?.turnDeadlineMs !== undefined
                    ? { turnDeadlineMs: opts.timerMeta.turnDeadlineMs }
                    : {}),
                  ...(!shouldStageVisual && opts.timerMeta?.timerOwnerId !== undefined
                    ? { timerOwnerId: opts.timerMeta.timerOwnerId }
                    : {}),
                  ...(!shouldStageVisual && opts.timerMeta?.turnDurationSec !== undefined
                    ? { turnDurationSec: opts.timerMeta.turnDurationSec }
                    : {}),
                },
              }
            : {}),
        };
      });

      if (opts.persistLocal) {
        if (nextState.phase === 'GAME_OVER' || nextRunEndSummary !== null) {
          gamePersistence.clearActiveRun();
        } else {
          gamePersistence.scheduleActiveRunSave(nextState);
        }
      } else if (nextState.phase === 'GAME_OVER' || nextRunEndSummary !== null) {
        clearRemoteSession();
      }

      playbackController.enqueue(events, {
        isHumanActor,
        onStart: () => {
          if (gen !== sessionGeneration || !shouldStageVisual) {
            return;
          }
          set({
            gameState: prevState,
            visualTokenOverrides: initialOverrides,
          });
        },
        onEvent: (ev, _dur, eventIndex) => {
          if (gen !== sessionGeneration) {
            return;
          }
          const visualBefore = get().gameState;
          const isMoveEvent =
            ev.type === 'token:stepped' ||
            ev.type === 'teleport:warped' ||
            ev.type === 'portal:warped';
          const projected = shouldStageVisual
            ? projectPlaybackEventOntoVisualState(visualBefore, ev, nextState)
            : visualBefore;

          let evTickers: BattleTickerEntry[] | undefined;
          let evLogs: BattleLogEntry[] | undefined;
          if (shouldStageVisual) {
            emittedEventIndices.add(eventIndex);
            evTickers = stagedTicker?.byEventIndex.get(eventIndex);
            evLogs = stagedLogs?.byEventIndex.get(eventIndex);
          }

          if (
            projected !== visualBefore ||
            isMoveEvent ||
            (evTickers && evTickers.length > 0) ||
            (evLogs && evLogs.length > 0)
          ) {
            set((s) => ({
              ...(projected !== visualBefore ? { gameState: projected } : {}),
              ...(isMoveEvent
                ? {
                    visualTokenOverrides: {
                      ...s.visualTokenOverrides,
                      [ev.playerId]: ev.toNodeId,
                    },
                  }
                : {}),
              ...(evTickers && evTickers.length > 0
                ? { tickerEntries: appendTickerEntries(s.tickerEntries, evTickers) }
                : {}),
              ...(evLogs && evLogs.length > 0
                ? { battleLogs: appendBattleLogEntries(s.battleLogs, evLogs) }
                : {}),
            }));
          }

          runtimeBus.emit('board:cue', ev);
          if (isMoveEvent) {
            // 棋子步进由 BoardRenderer 每帧读取 TokenLayer 实时插值坐标连续追随，不再做逐格硬跳转
            runtimeBus.emit('audio:playSfx', { sfxId: 'token_step' });
          } else if (ev.type === 'dice:rolled') {
            if (ev.playerId === get().localPlayerId) {
              runtimeBus.emit('camera:resumeFollow', {});
            }
            runtimeBus.emit('audio:playSfx', { sfxId: 'dice_roll' });
          } else if (ev.type === 'stamp:collected') {
            runtimeBus.emit('audio:playSfx', { sfxId: 'wax_stamp' });
            const pos =
              get().visualTokenOverrides[ev.playerId] ??
              get().gameState.players[ev.playerId]?.position ??
              nextState.players[ev.playerId]?.position;
            if (pos) {
              runtimeBus.emit('vfx:floatingText', { nodeId: pos, text: '盖章!', tone: 'gold' });
            }
          } else if (ev.type === 'harbor:settled') {
            runtimeBus.emit('audio:playSfx', { sfxId: 'coin_cascade' });
            const pos =
              get().visualTokenOverrides[ev.playerId] ??
              get().gameState.players[ev.playerId]?.position ??
              nextState.players[ev.playerId]?.position;
            if (pos) {
              runtimeBus.emit('vfx:burst', { nodeId: pos, colorHex: 0xd4942a, count: ev.stamps === 5 ? 64 : ev.stamps >= 3 ? 28 : 16 });
              runtimeBus.emit('vfx:floatingText', {
                nodeId: pos,
                text: `+${ev.goldEarned}`,
                tone: 'gold',
              });
            }
          } else if (ev.type === 'barricade:triggered') {
            runtimeBus.emit('camera:focusNode', { nodeId: ev.nodeId, source: 'auto' });
            runtimeBus.emit('audio:playSfx', { sfxId: 'danger_gong' });
            runtimeBus.emit('vfx:burst', { nodeId: ev.nodeId, colorHex: 0xe06055, count: 18 });
            runtimeBus.emit('vfx:floatingText', {
              nodeId: ev.nodeId,
              text: '路障拦截!',
              tone: 'danger',
            });
          } else if (ev.type === 'item:used') {
            const bridge = ev.bridgeId
              ? get().config.map.bridges.find((b) => b.id === ev.bridgeId)
              : undefined;
            const pos =
              ev.targetNodeId ??
              bridge?.from ??
              get().visualTokenOverrides[ev.playerId] ??
              get().gameState.players[ev.playerId]?.position ??
              nextState.players[ev.playerId]?.position;
            if (pos) {
              runtimeBus.emit('camera:focusNode', { nodeId: pos, source: 'auto' });
              const itemDef = ITEM_DEFINITIONS[ev.itemId];
              const itemColor =
                ev.itemId === 'damage_shield'
                  ? 0x4db5f0
                  : ev.itemId === 'plunder_drone' || ev.itemId === 'quantum_teleport' || ev.itemId === 'evolution_blueprint'
                    ? 0x9d74eb
                    : ev.itemId === 'terraform_scroll'
                      ? 0x1f6e4a
                      : 0xd4942a;
              runtimeBus.emit('audio:playSfx', {
                sfxId: ev.itemId === 'plunder_drone' ? 'danger_gong' : 'wax_stamp',
              });
              runtimeBus.emit('vfx:burst', { nodeId: pos, colorHex: itemColor, count: 16 });
              runtimeBus.emit('vfx:floatingText', {
                nodeId: pos,
                text: itemDef?.name ?? ev.itemId,
                tone:
                  ev.itemId === 'damage_shield' || ev.itemId === 'quantum_teleport'
                    ? 'info'
                    : ev.itemId === 'terraform_scroll'
                      ? 'success'
                      : 'gold',
              });
            }
          } else if (ev.type === 'plunder:executed') {
            const targetPos =
              get().visualTokenOverrides[ev.targetId] ??
              get().gameState.players[ev.targetId]?.position ??
              nextState.players[ev.targetId]?.position;
            if (targetPos) {
              runtimeBus.emit('camera:focusNode', { nodeId: targetPos, source: 'auto' });
              runtimeBus.emit('vfx:burst', { nodeId: targetPos, colorHex: 0x9d74eb, count: 22 });
              runtimeBus.emit('vfx:floatingText', {
                nodeId: targetPos,
                text: ev.goldStolen > 0 ? `被掠 -${ev.goldStolen}` : '遭到掠夺!',
                tone: 'danger',
              });
            }
          } else if (ev.type === 'plunder:blockedByShield') {
            const targetPos =
              get().visualTokenOverrides[ev.targetId] ??
              get().gameState.players[ev.targetId]?.position ??
              nextState.players[ev.targetId]?.position;
            if (targetPos) {
              runtimeBus.emit('camera:focusNode', { nodeId: targetPos, source: 'auto' });
              runtimeBus.emit('vfx:burst', { nodeId: targetPos, colorHex: 0x4db5f0, count: 18 });
              runtimeBus.emit('vfx:floatingText', {
                nodeId: targetPos,
                text: '护盾格挡!',
                tone: 'info',
              });
            }
          } else if (ev.type === 'terrain:terraformed') {
            runtimeBus.emit('camera:focusNode', { nodeId: ev.nodeId, source: 'auto' });
            runtimeBus.emit('audio:playSfx', { sfxId: 'wax_stamp' });
            runtimeBus.emit('vfx:burst', { nodeId: ev.nodeId, colorHex: 0x1f6e4a, count: 18 });
            runtimeBus.emit('vfx:floatingText', {
              nodeId: ev.nodeId,
              text: '地貌重塑!',
              tone: 'success',
            });
          } else if (ev.type === 'robot:duelResolved') {
            runtimeBus.emit('camera:focusNode', { nodeId: ev.nodeId, source: 'auto' });
            runtimeBus.emit('audio:playSfx', { sfxId: 'robot_duel' });
            runtimeBus.emit('vfx:burst', {
              nodeId: ev.nodeId,
              colorHex: ev.won ? 0x1f6e4a : 0xb52b24,
              count: 16,
            });
            const duelText = ev.won
              ? `猜拳 ${ev.challengerRoll}:${ev.robotRoll} 胜!`
              : ev.penaltyGold > 0
                ? `猜拳 ${ev.challengerRoll}:${ev.robotRoll} -${ev.penaltyGold}`
                : `猜拳 ${ev.challengerRoll}:${ev.robotRoll} 败`;
            runtimeBus.emit('vfx:floatingText', {
              nodeId: ev.nodeId,
              text: duelText,
              tone: ev.won ? 'success' : 'danger',
            });
          } else if (ev.type === 'robot:destroyed') {
            runtimeBus.emit('camera:focusNode', { nodeId: ev.nodeId, source: 'auto' });
            if (ev.poolWon > 0) {
              runtimeBus.emit('audio:playSfx', { sfxId: 'coin_cascade' });
            }
            runtimeBus.emit('vfx:burst', { nodeId: ev.nodeId, colorHex: 0xe2a63c, count: 26 });
            runtimeBus.emit('vfx:floatingText', {
              nodeId: ev.nodeId,
              text: ev.poolWon > 0 ? `爆奖 +${ev.poolWon}` : '击碎机器人!',
              tone: ev.poolWon > 0 ? 'gold' : 'success',
            });
          } else if (ev.type === 'toll:paid') {
            const payerCash = Math.max(
              1,
              visualBefore.players[ev.payerId]?.cash ?? prevState.players[ev.payerId]?.cash ?? 1,
            );
            const payerIsLocal = ev.payerId === get().localPlayerId;
            if (ev.amount >= payerCash * current.config.balance.dangerTollCashRatio) {
              runtimeBus.emit('audio:playSfx', { sfxId: 'danger_gong' });
              if (payerIsLocal) {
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
          } else if (ev.type === 'reward:granted') {
            const pos =
              get().visualTokenOverrides[ev.playerId] ??
              get().gameState.players[ev.playerId]?.position ??
              nextState.players[ev.playerId]?.position;
            const isLocal = ev.playerId === get().localPlayerId;
            const parts: string[] = [];
            if (ev.itemId) {
              const itemName = ITEM_DEFINITIONS[ev.itemId]?.name ?? ev.itemId;
              parts.push(`道具【${itemName}】`);
            }
            if (ev.relicId) {
              const relicName = RELIC_DEFINITIONS[ev.relicId]?.name ?? ev.relicId;
              parts.push(`永久遗物【${relicName}】`);
            }
            if (ev.gold && ev.gold > 0) parts.push(`+${ev.gold} 金币`);
            if (ev.timber && ev.timber > 0) parts.push(`+${ev.timber} 建材`);
            if (ev.crystal && ev.crystal > 0) parts.push(`+${ev.crystal} 秘晶`);

            if (parts.length > 0) {
              runtimeBus.emit('audio:playSfx', {
                sfxId: ev.relicId ? 'coin_cascade' : 'wax_stamp',
              });
              if (pos) {
                runtimeBus.emit('vfx:burst', {
                  nodeId: pos,
                  colorHex: ev.relicId ? 0xb98ff5 : 0x45c98e,
                  count: ev.relicId ? 20 : 12,
                });
                const shortLabel = ev.itemId
                  ? `+${ITEM_DEFINITIONS[ev.itemId]?.name ?? ev.itemId}`
                  : ev.relicId
                    ? `+${RELIC_DEFINITIONS[ev.relicId]?.name ?? ev.relicId}`
                    : parts[0]!;
                runtimeBus.emit('vfx:floatingText', {
                  nodeId: pos,
                  text: shortLabel,
                  tone: ev.relicId ? 'gold' : 'success',
                });
              }
              if (isLocal) {
                runtimeBus.emit('ui:showToast', {
                  message: `${ev.reason === 'contest' ? '守住争夺地' : ev.reason === 'hunt' ? '完成悬赏' : '收获'} · ${parts.join('、')}`,
                  tone: 'success',
                });
              }
            }
          } else if (ev.type === 'game:endlessEntered') {
            const isLocal = ev.playerId === get().localPlayerId;
            const actorName = nextState.players[ev.playerId]?.name ?? ev.playerId;
            runtimeBus.emit('audio:playSfx', { sfxId: 'fortress_horn' });
            runtimeBus.emit('ui:showToast', {
              message: isLocal
                ? '已转入无尽模式，航程继续！'
                : `${actorName} 选择转入无尽模式，对局继续！`,
              tone: 'info',
            });
          }
        },
        onComplete: () => {
          if (gen !== sessionGeneration) {
            return;
          }
          if (shouldStageVisual) {
            const idx = pendingStagedFlushers.indexOf(flushBatchRemaining);
            if (idx >= 0) {
              pendingStagedFlushers.splice(idx, 1);
            }
            flushBatchRemaining();
          }
          if (playbackController.isPlaying) {
            // 队列中仍有后续批次：先将展示态精确收敛到本批终态，作为下一批的起点
            set({
              gameState: nextState,
              visualTokenOverrides: {},
            });
            return;
          }
          committedGameState = null;
          committedWarnedAiIds = null;
          set({
            gameState: nextState,
            visualTokenOverrides: {},
            isPlaybackBusy: false,
          });
          scheduleNextAiStep(gen);
        },
      });
    };

    localTransport.setHandler((envelope) => {
      const current = get();
      const authState = committedGameState ?? current.gameState;
      const fullCommand = envelope as unknown as GameCommand;
      const res = executeCommand(authState, fullCommand, current.config);
      if (!res.ok) {
        lastDispatchError = res.error;
        return err(res.error);
      }
      lastDispatchError = null;
      applyStateTransition(authState, res.value.nextState, res.value.events, {
        persistLocal: true,
        actorCommand: { actorId: fullCommand.actorId, clientSeq: fullCommand.clientSeq },
      });
      return ok(undefined);
    });

    return {
      config: DEFAULT_GAME_CONFIG,
      gameState: initialGameState,
      localPlayerId: 'human',
      transportMode: 'local',
      remoteRoom: null,
      selectedNodeId: null,
      lastEvents: [],
      lastError: null,
      nextClientSeq: buildSeqsFromGameState(initialGameState),
      isPlaybackBusy: false,
      visualTokenOverrides: {},
      tickerEntries: [],
      battleLogs: [],
      warnedAiIds: [],
      compendiumUnseenCount: readCurrentCompendium().unseenIds.length,
      sessionNewUnlockCount: 0,
      runEndSummary: resolveRunEndFromHydratedState(initialGameState, 'human'),

      dispatchCommand: (partialCommand) => {
        const current = get();
        if (current.runEndSummary !== null) {
          return err({ code: 'INVALID_PHASE', messageKey: 'INVALID_PHASE' });
        }
        if (
          current.isPlaybackBusy &&
          (current.transportMode === 'remote' ||
            current.gameState.players[partialCommand.actorId]?.isHuman === true)
        ) {
          return err({ code: 'INVALID_PHASE', messageKey: 'INVALID_PHASE' });
        }
        let devForcedBackup: { readonly rngState: number; readonly forcedDice: number } | null = null;
        if (
          import.meta.env.DEV &&
          current.transportMode === 'local' &&
          partialCommand.type === 'ROLL_DICE' &&
          current.devForcedDice != null
        ) {
          const actor = current.gameState.players[partialCommand.actorId];
          const canApplyForcedDice =
            current.gameState.phase === 'PRE_ROLL_ACTION' &&
            current.gameState.pendingInteraction === null &&
            current.gameState.activePlayerId === partialCommand.actorId &&
            actor?.isHuman === true &&
            !actor.bankrupt;
          if (canApplyForcedDice) {
            devForcedBackup = {
              rngState: current.gameState.rngState,
              forcedDice: current.devForcedDice,
            };
            const alignedRng = findRngStateForForcedDice(
              current.gameState.rngState,
              current.devForcedDice,
              actor.relics.includes('fate_twin_dice'),
              current.config.balance.fateTwinDiceChance,
            );
            set({
              gameState: { ...current.gameState, rngState: alignedRng },
              devForcedDice: null,
            });
          }
        }
        const seq = get().nextClientSeq[partialCommand.actorId] ?? 1;
        const fullCommand = { ...partialCommand, clientSeq: seq } as GameCommand;
        const dispatched = activeTransport.dispatch(fullCommand);
        if (!dispatched.ok) {
          const error =
            activeTransport.mode === 'local'
              ? (lastDispatchError ?? dispatched.error)
              : dispatched.error;
          if (import.meta.env.DEV && devForcedBackup !== null) {
            set((s) => ({
              gameState: { ...s.gameState, rngState: devForcedBackup.rngState },
              devForcedDice: devForcedBackup.forcedDice,
              lastError: error,
            }));
          } else {
            set({ lastError: error });
          }
          return err(error);
        }
        if (activeTransport.mode === 'remote') {
          pendingRemoteSeqs.add(seq);
          set((s) => ({
            lastError: null,
            nextClientSeq: {
              ...s.nextClientSeq,
              [fullCommand.actorId]: Math.max(s.nextClientSeq[fullCommand.actorId] ?? 1, seq + 1),
            },
          }));
        }
        return ok(undefined);
      },

      selectNode: (nodeId) => set({ selectedNodeId: nodeId }),

      startNewGame: (override) => {
        committedGameState = null;
        committedWarnedAiIds = null;
        pendingStagedFlushers.length = 0;
        cancelAllRuntimeWork();
        disposeRemoteTransport();
        runConclusionRecorded = false;
        const resolvedMapId = override?.mapId ?? DEFAULT_MAP_ID;
        const normalizedOverrideMapSeed = normalizeMapSeed(override?.mapSeed);
        const resolvedMapSeed =
          resolvedMapId === 'procedural'
            ? resolveEffectiveProceduralSeed(normalizedOverrideMapSeed || override?.seed)
            : '';
        const { mapSeed: _ignoredMapSeed, ...restOverride } = override ?? {};
        const options: GameOptions = {
          ...DEFAULT_OPTIONS,
          ...restOverride,
          mapId: resolvedMapId,
          ...(resolvedMapSeed.length > 0 ? { mapSeed: resolvedMapSeed } : {}),
        };
        const nextConfig = resolveStoreGameConfig(get().config, resolvedMapId, resolvedMapSeed);
        const nextGame = createInitialGameState(options, nextConfig);
        set({
          config: nextConfig,
          gameState: nextGame,
          localPlayerId: 'human',
          transportMode: 'local',
          remoteRoom: null,
          selectedNodeId: null,
          lastEvents: [],
          lastError: null,
          nextClientSeq: buildSeqsFromGameState(nextGame),
          isPlaybackBusy: false,
          visualTokenOverrides: {},
          tickerEntries: [],
          battleLogs: [],
          warnedAiIds: [],
          compendiumUnseenCount: readCurrentCompendium().unseenIds.length,
          sessionNewUnlockCount: 0,
          runEndSummary: null,
          ...(import.meta.env.DEV ? { devForcedDice: null } : {}),
        });
        gamePersistence.scheduleActiveRunSave(nextGame);
        runtimeBus.emit('board:reset', {});
      },

      hydrateSavedRun: (savedState) => {
        committedGameState = null;
        committedWarnedAiIds = null;
        pendingStagedFlushers.length = 0;
        cancelAllRuntimeWork();
        disposeRemoteTransport();
        const savedHuman = resolveLocalPlayer(savedState, 'human');
        const resolvedLocalId = savedHuman?.id ?? 'human';
        runConclusionRecorded =
          savedState.phase === 'GAME_OVER' ||
          savedState.options.endlessMode ||
          savedHuman?.bankrupt === true;
        const hydratedRunEnd = resolveRunEndFromHydratedState(savedState, resolvedLocalId);
        const nextConfig = resolveStoreGameConfig(
          get().config,
          savedState.options.mapId,
          savedState.options.mapSeed,
        );
        const gen = sessionGeneration;
        set({
          config: nextConfig,
          gameState: savedState,
          localPlayerId: resolvedLocalId,
          transportMode: 'local',
          remoteRoom: null,
          selectedNodeId: null,
          lastEvents: [],
          lastError: null,
          nextClientSeq: buildSeqsFromGameState(savedState),
          isPlaybackBusy: false,
          visualTokenOverrides: {},
          tickerEntries: [],
          battleLogs: [],
          warnedAiIds: [],
          compendiumUnseenCount: readCurrentCompendium().unseenIds.length,
          sessionNewUnlockCount: 0,
          runEndSummary: hydratedRunEnd,
          ...(import.meta.env.DEV ? { devForcedDice: null } : {}),
        });
        runtimeBus.emit('board:reset', {});
        scheduleNextAiStep(gen);
      },

      connectRemoteRoom: (joinResult, options) => {
        committedGameState = null;
        committedWarnedAiIds = null;
        pendingStagedFlushers.length = 0;
        cancelAllRuntimeWork();
        disposeRemoteTransport();
        runConclusionRecorded = false;
        const localSeat = joinResult.snapshot.seats.find((s) => s.seatId === joinResult.seatId);
        saveRemoteSession({
          roomCode: joinResult.roomCode,
          seatId: joinResult.seatId,
          playerId: joinResult.playerId,
          sessionToken: joinResult.sessionToken,
          displayName: localSeat?.displayName ?? '领主',
          savedAtMs: Date.now(),
        });
        const initialRoomState: RemoteRoomSessionState = {
          roomCode: joinResult.roomCode,
          seatId: joinResult.seatId,
          playerId: joinResult.playerId,
          sessionToken: joinResult.sessionToken,
          snapshot: joinResult.snapshot,
          stateVersion: joinResult.snapshot.stateVersion,
          connectionStatus: 'connecting',
          lastRoomError: null,
          turnDeadlineMs: joinResult.snapshot.turnDeadlineMs ?? null,
          turnDurationSec:
            joinResult.snapshot.turnDurationSec ??
            joinResult.snapshot.config.turnDurationSec ??
            DEFAULT_TURN_DURATION_SEC,
          timerOwnerId: joinResult.snapshot.timerOwnerId ?? null,
          serverOffsetMs: joinResult.snapshot.serverTimeMs - Date.now(),
          reconnectAttempt: 0,
          maxReconnectAttempts: DEFAULT_MAX_RECONNECT_ATTEMPTS,
          activeEmote: null,
        };

        const snapshotGame = joinResult.snapshot.gameState as GameState | null;
        if (snapshotGame) {
          const localPlayer = resolveLocalPlayer(snapshotGame, joinResult.playerId);
          runConclusionRecorded =
            snapshotGame.phase === 'GAME_OVER' ||
            snapshotGame.options.endlessMode ||
            localPlayer?.bankrupt === true;
        }

        const initialHydratedEnd = snapshotGame
          ? resolveRunEndFromHydratedState(snapshotGame, joinResult.playerId)
          : null;
        const initialRemoteEnd =
          initialHydratedEnd !== null
            ? { ...initialHydratedEnd, runOrigin: 'remote' as const }
            : null;

        const initialRemoteConfig = resolveStoreGameConfig(
          get().config,
          snapshotGame?.options.mapId ?? joinResult.snapshot.config.mapId,
          snapshotGame?.options.mapSeed ?? joinResult.snapshot.config.mapSeed,
        );

        set({
          config: initialRemoteConfig,
          localPlayerId: joinResult.playerId,
          transportMode: 'remote',
          remoteRoom: initialRoomState,
          selectedNodeId: null,
          lastEvents: [],
          lastError: null,
          isPlaybackBusy: false,
          visualTokenOverrides: {},
          tickerEntries: [],
          battleLogs: [],
          warnedAiIds: [],
          sessionNewUnlockCount: 0,
          ...(snapshotGame
            ? {
                gameState: snapshotGame,
                nextClientSeq: buildSeqsFromGameState(snapshotGame),
                runEndSummary: initialRemoteEnd,
              }
            : {
                runEndSummary: null,
              }),
        });

        const wsTransport = new WebSocketSessionTransport({
          roomCode: joinResult.roomCode,
          playerId: joinResult.playerId,
          sessionToken: joinResult.sessionToken,
          createWebSocket: options?.createWebSocket,
          onRoomLeft: (roomCode, seatId) => {
            const current = get();
            const room = current.remoteRoom;
            if (!room || room.roomCode !== roomCode || room.seatId !== seatId) return;
            clearRemoteSession();
            if (room.snapshot?.phase !== 'PLAYING') {
              current.disconnectRemoteRoom();
              return;
            }
            const state = committedGameState ?? current.gameState;
            const player = state.players[current.localPlayerId];
            current.cancelRuntime();
            disposeRemoteTransport();
            set({
              remoteRoom: null,
              gameState: state,
              runEndSummary: current.runEndSummary ?? {
                kind: 'SURRENDER', winnerId: null, winnerName: null,
                turn: state.turn, humanCash: player?.cash ?? 0,
                sessionNewUnlocks: current.sessionNewUnlockCount, runOrigin: 'remote',
              },
            });
          },
          onConnectionStateChange: (status) => {
            set((s) =>
              s.remoteRoom && s.remoteRoom.roomCode === joinResult.roomCode
                ? {
                    remoteRoom: {
                      ...s.remoteRoom,
                      connectionStatus: status,
                      ...(status === 'open' ? { reconnectAttempt: 0, lastRoomError: null } : {}),
                    },
                  }
                : s,
            );
          },
          onReconnectAttempt: (attempt, maxAttempts) => {
            set((s) =>
              s.remoteRoom && s.remoteRoom.roomCode === joinResult.roomCode
                ? {
                    remoteRoom: {
                      ...s.remoteRoom,
                      reconnectAttempt: attempt,
                      maxReconnectAttempts: maxAttempts,
                    },
                  }
                : s,
            );
          },
          onRoomSnapshot: (snapshot, serverTimeMs) => {
            const cur = get();
            if (cur.transportMode !== 'remote' || cur.remoteRoom?.roomCode !== snapshot.roomCode) {
              return;
            }
            if (snapshot.stateVersion < cur.remoteRoom.stateVersion) {
              return;
            }
            if (snapshot.phase === 'CLOSED') {
              clearRemoteSession();
            }
            if (snapshot.turnDeadlineMs !== undefined || snapshot.timerOwnerId !== undefined) {
              timerSnapshotRevision += 1;
            }
            const prevPhase = cur.remoteRoom.snapshot?.phase;
            const prevGameState = cur.remoteRoom.snapshot?.gameState ?? null;
            const snapGame = snapshot.gameState as GameState | null;
            const shouldEnterGame =
              useUiStore.getState().activeScreen !== 'game' || prevPhase !== 'PLAYING';
            const shouldApplySnapGame =
              snapshot.phase === 'PLAYING' &&
              snapGame !== null &&
              (shouldEnterGame || snapshot.stateVersion > cur.remoteRoom.stateVersion);
            const nextVersion =
              snapshot.phase !== 'PLAYING' || shouldApplySnapGame
                ? snapshot.stateVersion
                : cur.remoteRoom.stateVersion;
            const nextStoredSnapshot =
              snapshot.phase === 'PLAYING' && snapGame === null && prevGameState !== null
                ? { ...snapshot, gameState: prevGameState }
                : snapshot;
            const nextServerOffsetMs = serverTimeMs - Date.now();
            set((s) => ({
              remoteRoom: s.remoteRoom
                ? {
                    ...s.remoteRoom,
                    snapshot: nextStoredSnapshot,
                    stateVersion: nextVersion,
                    lastRoomError: null,
                    serverOffsetMs: nextServerOffsetMs,
                    ...(snapshot.turnDeadlineMs !== undefined
                      ? { turnDeadlineMs: snapshot.turnDeadlineMs }
                      : {}),
                    ...(snapshot.timerOwnerId !== undefined
                      ? { timerOwnerId: snapshot.timerOwnerId }
                      : {}),
                    turnDurationSec:
                      snapshot.turnDurationSec ??
                      snapshot.config.turnDurationSec ??
                      s.remoteRoom.turnDurationSec,
                  }
                : null,
            }));
            if (shouldApplySnapGame) {
              committedGameState = null;
              committedWarnedAiIds = null;
              pendingStagedFlushers.length = 0;
              cancelAllRuntimeWork();
              pendingRemoteSeqs.clear();
              runConclusionRecorded =
                snapGame.phase === 'GAME_OVER' ||
                snapGame.options.endlessMode ||
                resolveLocalPlayer(snapGame, cur.localPlayerId)?.bankrupt === true;
              const hydratedEnd = resolveRunEndFromHydratedState(snapGame, cur.localPlayerId);
              const remoteEnd =
                hydratedEnd !== null ? { ...hydratedEnd, runOrigin: 'remote' as const } : null;
              if (snapGame.phase === 'GAME_OVER' || remoteEnd !== null) {
                clearRemoteSession();
              }
              const nextSnapConfig = resolveStoreGameConfig(
                get().config,
                snapGame.options.mapId ?? snapshot.config.mapId,
                snapGame.options.mapSeed ?? snapshot.config.mapSeed,
              );
              set({
                config: nextSnapConfig,
                gameState: snapGame,
                selectedNodeId: null,
                lastEvents: [],
                lastError: null,
                nextClientSeq: buildSeqsFromGameState(snapGame),
                isPlaybackBusy: false,
                visualTokenOverrides: {},
                tickerEntries: [],
                battleLogs: [],
                warnedAiIds: [],
                runEndSummary: remoteEnd,
              });
              if (shouldEnterGame) {
                runtimeBus.emit('board:reset', {});
                useUiStore.getState().enterGame();
              }
            }
          },
          onGameSync: (state, stateVersion, serverTimeMs, meta) => {
            const cur = get();
            if (cur.transportMode !== 'remote' || !cur.remoteRoom) {
              return;
            }
            const hasHydratedGame =
              cur.remoteRoom.snapshot?.phase === 'PLAYING' &&
              cur.remoteRoom.snapshot?.gameState !== null;
            const shouldEnterGame =
              useUiStore.getState().activeScreen !== 'game' || !hasHydratedGame;
            if (
              stateVersion < cur.remoteRoom.stateVersion ||
              (stateVersion === cur.remoteRoom.stateVersion && !shouldEnterGame)
            ) {
              return;
            }
            committedGameState = null;
            committedWarnedAiIds = null;
            pendingStagedFlushers.length = 0;
            cancelAllRuntimeWork();
            pendingRemoteSeqs.clear();
            runConclusionRecorded =
              state.phase === 'GAME_OVER' ||
              state.options.endlessMode ||
              resolveLocalPlayer(state, cur.localPlayerId)?.bankrupt === true;
            const hydratedEnd = resolveRunEndFromHydratedState(state, cur.localPlayerId);
            const remoteEnd =
              hydratedEnd !== null ? { ...hydratedEnd, runOrigin: 'remote' as const } : null;
            if (state.phase === 'GAME_OVER' || remoteEnd !== null) {
              clearRemoteSession();
            }
            const nextSyncConfig = resolveStoreGameConfig(
              get().config,
              state.options.mapId ?? cur.remoteRoom.snapshot?.config.mapId,
              state.options.mapSeed ?? cur.remoteRoom.snapshot?.config.mapSeed,
            );
            const nextServerOffsetMs = serverTimeMs - Date.now();
            set((s) => ({
              config: nextSyncConfig,
              gameState: state,
              lastError: null,
              nextClientSeq: buildSeqsFromGameState(state),
              isPlaybackBusy: false,
              visualTokenOverrides: {},
              runEndSummary: remoteEnd,
              remoteRoom: s.remoteRoom
                ? {
                    ...s.remoteRoom,
                    stateVersion,
                    lastRoomError: null,
                    serverOffsetMs: nextServerOffsetMs,
                    ...(meta?.turnDeadlineMs !== undefined
                      ? { turnDeadlineMs: meta.turnDeadlineMs }
                      : {}),
                    ...(meta?.timerOwnerId !== undefined
                      ? { timerOwnerId: meta.timerOwnerId }
                      : {}),
                    ...(meta?.turnDurationSec !== undefined
                      ? { turnDurationSec: meta.turnDurationSec }
                      : {}),
                    snapshot: s.remoteRoom.snapshot
                      ? { ...s.remoteRoom.snapshot, phase: 'PLAYING', gameState: state as never }
                      : null,
                  }
                : null,
            }));
            if (shouldEnterGame) {
              runtimeBus.emit('board:reset', {});
              useUiStore.getState().enterGame();
            }
          },
          onGameEvents: (actorId, clientSeq, events, nextState, stateVersion, serverTimeMs, meta) => {
            const cur = get();
            if (cur.transportMode !== 'remote' || !cur.remoteRoom) {
              return;
            }
            if (stateVersion <= cur.remoteRoom.stateVersion) {
              return;
            }
            if (actorId === cur.localPlayerId) {
              const serverLastSeq = nextState.lastSeqByPlayer[actorId] ?? clientSeq;
              for (const pendingSeq of [...pendingRemoteSeqs]) {
                if (pendingSeq <= Math.max(clientSeq, serverLastSeq)) {
                  pendingRemoteSeqs.delete(pendingSeq);
                }
              }
            }
            const prevAuthState = committedGameState ?? cur.gameState;
            applyStateTransition(prevAuthState, nextState, events, {
              persistLocal: false,
              stateVersion,
              serverTimeMs,
              timerMeta: meta,
            });
          },
          onEmoteBroadcast: (payload) => {
            set((s) =>
              s.remoteRoom && s.remoteRoom.roomCode === joinResult.roomCode
                ? {
                    remoteRoom: {
                      ...s.remoteRoom,
                      serverOffsetMs: payload.serverTimeMs - Date.now(),
                      activeEmote: {
                        id: `${payload.seatId}:${payload.emoteId}:${payload.serverTimeMs}`,
                        seatId: payload.seatId,
                        playerId: payload.playerId,
                        displayName: payload.displayName,
                        emoteId: payload.emoteId,
                        nodeId: payload.nodeId,
                        receivedAtMs: Date.now(),
                      },
                    },
                  }
                : s,
            );
          },
          onCommandRejected: (error, clientSeq) => {
            const cur = get();
            if (clientSeq !== undefined) {
              pendingRemoteSeqs.delete(clientSeq);
            } else {
              pendingRemoteSeqs.clear();
            }
            const serverSeqs = buildSeqsFromGameState(committedGameState ?? cur.gameState);
            if (pendingRemoteSeqs.size > 0) {
              const maxPendingSeq = Math.max(...pendingRemoteSeqs);
              set((s) => ({
                lastError: error,
                nextClientSeq: {
                  ...serverSeqs,
                  [cur.localPlayerId]: Math.max(
                    s.nextClientSeq[cur.localPlayerId] ?? 1,
                    serverSeqs[cur.localPlayerId] ?? 1,
                    maxPendingSeq + 1,
                  ),
                },
              }));
              return;
            }
            set({
              lastError: error,
              nextClientSeq: serverSeqs,
            });
          },
          onRoomError: (code, message) => {
            if (code === 'EMOTE_COOLDOWN') {
              runtimeBus.emit('ui:showToast', { message, tone: 'info' });
              return;
            }
            if (
              code === 'ROOM_NOT_FOUND' ||
              code === 'ROOM_EXPIRED' ||
              code === 'UNAUTHORIZED' ||
              code === 'ROOM_CLOSED'
            ) {
              clearRemoteSession();
            }
            set((s) => {
              if (!s.remoteRoom) {
                return s;
              }
              if (
                code === 'ROOM_ALREADY_STARTED' &&
                s.remoteRoom.snapshot?.phase === 'PLAYING'
              ) {
                return s;
              }
              return { remoteRoom: { ...s.remoteRoom, lastRoomError: message } };
            });
          },
        });

        remoteTransport = wsTransport;
        activeTransport = wsTransport;
        wsTransport.connect();

        if (snapshotGame && joinResult.snapshot.phase === 'PLAYING') {
          runtimeBus.emit('board:reset', {});
          useUiStore.getState().enterGame();
        }
      },

      updateRemoteRoomConfig: (config) => {
        if (!remoteTransport || get().transportMode !== 'remote') {
          return err({ code: 'INVALID_PHASE', messageKey: 'INVALID_PHASE' });
        }
        return remoteTransport.updateRoomConfig(config);
      },

      startRemoteRoomGame: () => {
        if (!remoteTransport || get().transportMode !== 'remote') {
          return err({ code: 'INVALID_PHASE', messageKey: 'INVALID_PHASE' });
        }
        return remoteTransport.startRoomGame();
      },

      reconnectRemoteRoomNow: () => {
        if (!remoteTransport || get().transportMode !== 'remote') {
          return;
        }
        remoteTransport.reconnectNow();
      },

      resumeRemoteManualControl: () => {
        if (!remoteTransport || get().transportMode !== 'remote') {
          return err({ code: 'INVALID_PHASE', messageKey: 'INVALID_PHASE' });
        }
        return remoteTransport.resumeManualControl();
      },

      sendRemoteEmote: (emoteId, nodeId) => {
        if (!remoteTransport || get().transportMode !== 'remote') {
          return err({ code: 'INVALID_PHASE', messageKey: 'INVALID_PHASE' });
        }
        const room = get().remoteRoom;
        const now = Date.now();
        if (!room || (room.emoteReadyAtMs ?? 0) > now) {
          return err({ code: 'INVALID_PHASE', messageKey: 'INVALID_PHASE' });
        }
        const result = remoteTransport.sendEmote(emoteId, nodeId);
        if (result.ok) {
          set(s => s.remoteRoom ? {
            remoteRoom: { ...s.remoteRoom, emoteReadyAtMs: now + ROOM_EMOTE_COOLDOWN_MS },
          } : s);
        }
        return result;
      },

      clearActiveRemoteEmote: () => {
        set((s) =>
          s.remoteRoom && s.remoteRoom.activeEmote !== null
            ? { remoteRoom: { ...s.remoteRoom, activeEmote: null } }
            : s,
        );
      },

      leaveWaitingRoom: () => get().remoteRoom?.snapshot?.phase === 'WAITING' && requestLeave(true),

      // 只关闭当前客户端。永久退房由 ROOM_LEFT 确认后清理凭证。
      disconnectRemoteRoom: () => {
        committedGameState = null;
        committedWarnedAiIds = null;
        pendingStagedFlushers.length = 0;
        cancelAllRuntimeWork();
        disposeRemoteTransport();
        set({
          localPlayerId: 'human',
          transportMode: 'local',
          remoteRoom: null,
          runEndSummary: null,
          isPlaybackBusy: false,
          visualTokenOverrides: {},
        });
      },

      ...(import.meta.env.DEV
        ? {
            devForcedDice: null,

            setDevForcedDice: (value: number | null) => {
              if (value === null) {
                set({ devForcedDice: null });
                return;
              }
              const clamped = Math.max(1, Math.min(6, Math.trunc(value)));
              set({ devForcedDice: clamped });
            },

            applyDevGameState: (nextState: GameState) => {
              committedGameState = null;
              committedWarnedAiIds = null;
              pendingStagedFlushers.length = 0;
              cancelAllRuntimeWork();
              const devHuman =
                nextState.players.human ??
                Object.values(nextState.players).find((p) => p.isHuman);
              runConclusionRecorded =
                nextState.phase === 'GAME_OVER' ||
                nextState.options.endlessMode ||
                devHuman?.bankrupt === true;
              const nextRunEnd = resolveRunEndFromHydratedState(nextState);
              const gen = sessionGeneration;
              set({
                gameState: nextState,
                lastError: null,
                nextClientSeq: buildSeqsFromGameState(nextState),
                isPlaybackBusy: false,
                visualTokenOverrides: {},
                runEndSummary: nextRunEnd,
              });
              if (nextState.phase === 'GAME_OVER' || nextRunEnd !== null) {
                gamePersistence.clearActiveRun();
              } else {
                gamePersistence.scheduleActiveRunSave(nextState);
              }
              scheduleNextAiStep(gen);
            },
          }
        : {}),

      resumeActiveTurn: () => {
        const current = get();
        if (current.isPlaybackBusy || aiStepTimer !== null) {
          return;
        }
        scheduleNextAiStep(sessionGeneration);
      },

      clearSavedRun: () => {
        gamePersistence.clearActiveRun();
      },

      cancelRuntime: () => {
        const snapState = committedGameState;
        const flushers = pendingStagedFlushers.splice(0);
        committedGameState = null;
        committedWarnedAiIds = null;
        cancelAllRuntimeWork();
        for (let i = 0; i < flushers.length; i += 1) {
          flushers[i]?.();
        }
        set({
          ...(snapState !== null ? { gameState: snapState } : {}),
          isPlaybackBusy: false,
          visualTokenOverrides: {},
        });
      },

      refreshCompendiumUnseenCount: () => {
        set({ compendiumUnseenCount: readCurrentCompendium(true).unseenIds.length });
      },

      recordSurrenderConclusion: () => {
        const currentStore = get();
        const current = committedGameState ?? currentStore.gameState;
        const human = resolveLocalPlayer(current, currentStore.localPlayerId);
        if (
          currentStore.runEndSummary !== null ||
          current.phase === 'GAME_OVER' ||
          current.pendingInteraction?.kind === 'VICTORY_PROMPT' ||
          human?.bankrupt === true
        ) {
          return false;
        }
        if (currentStore.transportMode === 'remote') return requestLeave(false);
        committedGameState = null;
        committedWarnedAiIds = null;
        pendingStagedFlushers.length = 0;
        cancelAllRuntimeWork();
        if (!runConclusionRecorded) {
          const updated = recordRunConclusion(readCurrentCompendium(), {
            won: false,
            reason: 'SURRENDER',
            turn: current.turn,
            humanCash: human?.cash ?? 0,
          });
          runConclusionRecorded = true;
          const saved = gamePersistence.saveMetaCompendium(updated);
          cachedCompendium = saved.ok ? saved.value : updated;
        }
        gamePersistence.clearActiveRun();
        const summary: RunEndSummary = {
          kind: 'SURRENDER',
          winnerId: null,
          winnerName: null,
          turn: current.turn,
          humanCash: human?.cash ?? 0,
          sessionNewUnlocks: currentStore.sessionNewUnlockCount,
          runOrigin: 'local',
        };
        set({
          gameState: current,
          isPlaybackBusy: false,
          visualTokenOverrides: {},
          compendiumUnseenCount: readCurrentCompendium().unseenIds.length,
          runEndSummary: summary,
        });
        return true;
      },

      clearRemoteRoomError: () =>
        set((s) =>
          s.remoteRoom && s.remoteRoom.lastRoomError !== null
            ? { remoteRoom: { ...s.remoteRoom, lastRoomError: null } }
            : s,
        ),

      clearError: () => set({ lastError: null }),
    };
  }),
);
