import { useEffect, useMemo, useRef, useState } from 'react';
import { sharedAudioManager, type AudioSnapshot } from '../audio/audioManager.ts';
import { APP_COPY, formatTemplate } from '../config/copyTemplates.ts';
import {
  isBuyableTerrain,
  ITEM_DEFINITIONS,
  TERRAIN_DEFINITIONS,
} from '../config/entities.ts';
import {
  calculateMortgageValue,
  calculatePropertySellValue,
  calculateRedeemCost,
} from '../engine/economy.ts';
import { canPerformSideAction, isNodeLockedByTileAction } from '../engine/state.ts';
import { buildRestartOptions } from './lobby/lobbyModel.ts';
import { BoardRenderer } from '../renderer/BoardRenderer.ts';
import { runtimeBus } from '../runtime/eventBus.ts';
import { useGameStore } from '../state/gameStore.ts';
import { useUiStore } from '../state/uiStore.ts';
import { gamePersistence } from '../storage/persistence.ts';
import { CompendiumModal } from './compendium/CompendiumModal.tsx';
import { EstatesDrawer } from './drawers/EstatesDrawer.tsx';
import { ItemsDrawer } from './drawers/ItemsDrawer.tsx';
import { MarketDrawer } from './drawers/MarketDrawer.tsx';
import { TalentsDrawer } from './drawers/TalentsDrawer.tsx';
import { BattleLogPopover } from './hud/BattleTickerBar.tsx';
import { VoyageCues } from './hud/VoyageCues.tsx';
import { RoutePlanner } from './hud/RoutePlanner.tsx';
import { BoardBottomDock } from './hud/BoardBottomDock.tsx';
import { BoardNotificationStack } from './hud/BoardNotificationStack.tsx';
import { BoardTopBar, type LeaderSummary } from './hud/BoardTopBar.tsx';
import { CameraControlRail } from './hud/CameraControlRail.tsx';
import { resolveActiveOnboardingHint } from './hud/onboardingHints.ts';
import { PlayerCrestIcon } from './hud/PlayerCrestIcon.tsx';
import { RemoteEmoteControls } from './hud/RemoteEmoteBar.tsx';
import { RivalGlancePopover } from './hud/RivalGlancePopover.tsx';
import { SelectedNodeCard } from './hud/SelectedNodeCard.tsx';
import { StampProgressPopover } from './hud/StampProgressPopover.tsx';
import { resolveEscapeAction } from './hudPolicies.ts';
import { SettingsModal } from './modals/SettingsModal.tsx';
import {
  buildAutoFillDebtCommand,
  computeDebtPreview,
  DebtLiquidationModal,
} from './modals/DebtLiquidationModal.tsx';
import {
  PendingInteractionModal,
  type CollapsibleDecisionPending,
} from './modals/PendingInteractionModal.tsx';
import { RunConclusionModal } from './modals/RunConclusionModal.tsx';
import { AtlasIcon } from './primitives/AtlasIcon.tsx';
import { CloseButton } from './primitives/CloseButton.tsx';

export function PlayableBoardView() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<BoardRenderer | null>(null);

  const config = useGameStore((s) => s.config);
  const gameState = useGameStore((s) => s.gameState);
  const localPlayerId = useGameStore((s) => s.localPlayerId);
  const transportMode = useGameStore((s) => s.transportMode);
  const remoteRoom = useGameStore((s) => s.remoteRoom);
  const disconnectRemoteRoom = useGameStore((s) => s.disconnectRemoteRoom);
  const reconnectRemoteRoomNow = useGameStore((s) => s.reconnectRemoteRoomNow);
  const resumeRemoteManualControl = useGameStore((s) => s.resumeRemoteManualControl);
  const lastError = useGameStore((s) => s.lastError);
  const tickerEntries = useGameStore((s) => s.tickerEntries);
  const isPlaybackBusy = useGameStore((s) => s.isPlaybackBusy);
  const dispatch = useGameStore((s) => s.dispatchCommand);
  const selectedNodeId = useGameStore((s) => s.selectedNodeId);
  const selectNode = useGameStore((s) => s.selectNode);
  const startNewGame = useGameStore((s) => s.startNewGame);
  const cancelRuntime = useGameStore((s) => s.cancelRuntime);
  const compendiumUnseenCount = useGameStore((s) => s.compendiumUnseenCount);
  const sessionNewUnlockCount = useGameStore((s) => s.sessionNewUnlockCount);
  const runEndSummary = useGameStore((s) => s.runEndSummary);
  const refreshCompendiumUnseenCount = useGameStore((s) => s.refreshCompendiumUnseenCount);
  const recordSurrenderConclusion = useGameStore((s) => s.recordSurrenderConclusion);
  const clearRemoteRoomError = useGameStore((s) => s.clearRemoteRoomError);
  const clearError = useGameStore((s) => s.clearError);
  const returnToLobby = useUiStore((s) => s.returnToLobby);
  const activeDrawer = useUiStore((s) => s.activeDrawer);
  const activePopover = useUiStore((s) => s.activePopover);
  const targetingState = useUiStore((s) => s.targetingState);
  const propertyDisposalOverlay = useUiStore((s) => s.propertyDisposalOverlay);
  const bridgePreview = useUiStore((s) => s.bridgePreview);
  const togglePopover = useUiStore((s) => s.togglePopover);
  const closePopover = useUiStore((s) => s.closePopover);
  const exitTargeting = useUiStore((s) => s.exitTargeting);
  const setPropertyDisposalOverlay = useUiStore((s) => s.setPropertyDisposalOverlay);
  const setPropertyDisposalFocusedNode = useUiStore((s) => s.setPropertyDisposalFocusedNode);
  const setBridgePreview = useUiStore((s) => s.setBridgePreview);
  const clearTransientUi = useUiStore((s) => s.clearTransientUi);
  const toastQueue = useUiStore((s) => s.toastQueue);
  const dismissToast = useUiStore((s) => s.dismissToast);
  const activeToast = toastQueue[0] ?? null;

  const [debtMapMode, setDebtMapMode] = useState(false);
  const [estateMapMode, setEstateMapMode] = useState(false);
  const [pendingCollapsed, setPendingCollapsed] = useState(false);
  const [weatherInfoOpen, setWeatherInfoOpen] = useState(false);
  const [compendiumOpen, setCompendiumOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dangerFlash, setDangerFlash] = useState(false);
  const [seenMajorTickerId, setSeenMajorTickerId] = useState<string | null>(null);
  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 639px)').matches
      : false,
  );
  const [audioSnap, setAudioSnap] = useState<AudioSnapshot>(() =>
    sharedAudioManager.getSnapshot(),
  );
  const reducedMotionOverride = useUiStore((s) => s.reducedMotionOverride);
  const setReducedMotionOverride = useUiStore((s) => s.setReducedMotionOverride);
  const onboardingHintsDisabled = useUiStore((s) => s.onboardingHintsDisabled);
  const dismissedHintIds = useUiStore((s) => s.dismissedHintIds);
  const setOnboardingHintsDisabled = useUiStore((s) => s.setOnboardingHintsDisabled);
  const dismissOnboardingHint = useUiStore((s) => s.dismissOnboardingHint);
  const resetOnboardingHints = useUiStore((s) => s.resetOnboardingHints);
  const hideRemoteEmotes = useUiStore((s) => s.hideRemoteEmotes);
  const setHideRemoteEmotes = useUiStore((s) => s.setHideRemoteEmotes);
  const boardTheme = useUiStore((s) => s.boardTheme);
  const toggleBoardTheme = useUiStore((s) => s.toggleBoardTheme);

  const activePlayer = gameState.players[gameState.activePlayerId];
  const human = gameState.players[localPlayerId];
  const pending = gameState.pendingInteraction;
  const isHumanTurn = activePlayer?.id === localPlayerId;
  const planning = !isHumanTurn && !!human && !human.bankrupt && !runEndSummary && gameState.phase !== 'GAME_OVER' && pending?.kind !== 'VICTORY_PROMPT';
  const humanCanUseMarket =
    isHumanTurn && !isPlaybackBusy && canPerformSideAction(gameState, localPlayerId);
  const latestMajorTickerId = tickerEntries[0]?.id ?? null;
  const hasUnreadMajorTicker =
    latestMajorTickerId !== null &&
    latestMajorTickerId !== seenMajorTickerId &&
    activePopover !== 'ticker';
  const showHumanPending =
    pending !== null &&
    !isPlaybackBusy &&
    (pending.kind === 'VICTORY_PROMPT'
      ? pending.winnerId === localPlayerId || gameState.options.ruleProfile === 'solo'
      : pending.playerId === localPlayerId);
  const isCollapsiblePending =
    showHumanPending &&
    pending !== null &&
    pending.kind !== 'JUNCTION_CHOICE' &&
    pending.kind !== 'VICTORY_PROMPT';
  const isRunEndedModalOpen =
    (showHumanPending && pending?.kind === 'VICTORY_PROMPT') ||
    (!isPlaybackBusy && runEndSummary !== null) ||
    gameState.phase === 'GAME_OVER';
  const canSurrender =
    runEndSummary === null &&
    gameState.phase !== 'GAME_OVER' &&
    pending?.kind !== 'VICTORY_PROMPT' &&
    human?.bankrupt !== true;

  const collapsePendingIfExpanded = () => {
    if (debtMapMode) {
      setDebtMapMode(false);
    }
    if (isCollapsiblePending && !pendingCollapsed) {
      setPendingCollapsed(true);
    }
  };
  const expandPendingModal = () => {
    clearTransientUi();
    setSettingsOpen(false);
    setCompendiumOpen(false);
    setWeatherInfoOpen(false);
    setDebtMapMode(false);
    setPendingCollapsed(false);
  };
  const openCompendium = () => {
    collapsePendingIfExpanded();
    clearTransientUi();
    setSettingsOpen(false);
    setWeatherInfoOpen(false);
    runtimeBus.emit('audio:playSfx', { sfxId: 'page_flip' });
    setCompendiumOpen(true);
  };
  const toggleCompendium = () => {
    if (compendiumOpen) {
      setCompendiumOpen(false);
      return;
    }
    openCompendium();
  };
  const openSettings = () => {
    collapsePendingIfExpanded();
    clearTransientUi();
    setCompendiumOpen(false);
    setWeatherInfoOpen(false);
    runtimeBus.emit('audio:playSfx', { sfxId: 'page_flip' });
    setSettingsOpen(true);
  };
  const toggleSettings = () => {
    if (settingsOpen) {
      setSettingsOpen(false);
      return;
    }
    openSettings();
  };
  const restartGame = () => {
    const storeNow = useGameStore.getState();
    if (storeNow.transportMode === 'remote' || storeNow.runEndSummary?.runOrigin === 'remote') {
      return;
    }
    setSettingsOpen(false);
    setCompendiumOpen(false);
    clearTransientUi();
    startNewGame(buildRestartOptions(storeNow.gameState, localPlayerId, `voyage-${Date.now().toString(36)}`));
  };
  const handleSurrender = () => {
    if (!recordSurrenderConclusion()) {
      return;
    }
    setSettingsOpen(false);
    setCompendiumOpen(false);
    clearTransientUi();
    runtimeBus.emit('audio:playSfx', { sfxId: 'danger_gong' });
  };
  const handleReturnToLobby = () => {
    setSettingsOpen(false);
    setCompendiumOpen(false);
    const storeNow = useGameStore.getState();
    if (storeNow.transportMode === 'remote' || storeNow.runEndSummary?.runOrigin === 'remote') {
      if (typeof window !== 'undefined' && window.location?.search) {
        const url = new URL(window.location.href);
        if (url.searchParams.has('room')) {
          url.searchParams.delete('room');
          window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
        }
      }
      disconnectRemoteRoom();
    } else if (storeNow.runEndSummary !== null || storeNow.gameState.phase === 'GAME_OVER') {
      gamePersistence.clearActiveRun();
    } else {
      gamePersistence.flushPendingActiveRunSave();
    }
    cancelRuntime();
    clearTransientUi();
    runtimeBus.emit('audio:playSfx', { sfxId: 'page_flip' });
    returnToLobby();
  };

  const localRemoteSeat =
    transportMode === 'remote' && remoteRoom?.snapshot
      ? remoteRoom.snapshot.seats.find((s) => s.playerId === localPlayerId) ?? null
      : null;
  const isLocalAutopilot =
    transportMode === 'remote' && runEndSummary === null && localRemoteSeat?.autopilot === true;
  const isRemoteReconnecting =
    transportMode === 'remote' &&
    runEndSummary === null &&
    remoteRoom !== null &&
    remoteRoom.connectionStatus === 'reconnecting';
  const isRemoteDisconnected =
    transportMode === 'remote' &&
    runEndSummary === null &&
    remoteRoom !== null &&
    (remoteRoom.connectionStatus === 'closed' || remoteRoom.connectionStatus === 'error');

  const remoteAlertMessage =
    transportMode === 'remote' && runEndSummary === null && remoteRoom !== null
      ? isRemoteReconnecting
        ? `网络波动，正在尝试原位重连（第 ${Math.max(1, remoteRoom.reconnectAttempt)}/${remoteRoom.maxReconnectAttempts} 次）…`
        : remoteRoom.lastRoomError ??
          (remoteRoom.connectionStatus === 'error'
            ? '联机房间连接异常，可点击立即重试或返回大厅'
            : remoteRoom.connectionStatus === 'closed'
              ? '与房间断开连接，可尝试立即重连或返回大厅'
              : null)
      : null;

  useEffect(() => {
    if (remoteAlertMessage !== null && !isRemoteReconnecting) {
      runtimeBus.emit('ui:showToast', {
        message: remoteAlertMessage,
        tone: 'danger',
      });
    }
  }, [remoteAlertMessage, isRemoteReconnecting]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const renderer = new BoardRenderer();
    rendererRef.current = renderer;
    void renderer.mount(el);

    // 若刷新或续玩恢复的存档正处于 AI 回合，挂载后立即续跑 AI 自动步进
    useGameStore.getState().resumeActiveTurn();

    setAudioSnap(sharedAudioManager.getSnapshot());
    const unsubAudio = sharedAudioManager.subscribe(setAudioSnap);

    let flashTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubFlash = runtimeBus.on('vfx:dangerFlash', ({ active }) => {
      if (!active) return;
      const override = useUiStore.getState().reducedMotionOverride;
      const effectiveReduced =
        override !== null
          ? override
          : typeof window !== 'undefined' &&
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (effectiveReduced) return;
      setDangerFlash(true);
      if (flashTimer !== null) clearTimeout(flashTimer);
      flashTimer = setTimeout(() => setDangerFlash(false), 320);
    });
    return () => {
      if (flashTimer !== null) clearTimeout(flashTimer);
      unsubAudio();
      unsubFlash();
      useGameStore.getState().cancelRuntime();
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent): void => {
      const isTextInput =
        ev.target instanceof HTMLInputElement ||
        ev.target instanceof HTMLTextAreaElement ||
        ev.target instanceof HTMLSelectElement ||
        (ev.target instanceof HTMLElement && ev.target.isContentEditable);
      if (ev.repeat || ev.defaultPrevented || ev.isComposing || ev.ctrlKey || ev.metaKey || ev.altKey || isTextInput || isRunEndedModalOpen) {
        return;
      }
      const isButtonLikeFocus =
        ev.target instanceof HTMLButtonElement ||
        (ev.target instanceof HTMLElement &&
          ev.target.closest('button, a, [role="button"]') !== null);
      // 预览按钮有焦点时仍可用数字键选路。浮层里的按键不能穿透到棋盘。
      if (showHumanPending && pending?.kind === 'JUNCTION_CHOICE' && /^[1-9]$/.test(ev.key)) {
        const ui = useUiStore.getState();
        if (
          settingsOpen || compendiumOpen || estateMapMode || debtMapMode || weatherInfoOpen ||
          ui.activePopover || ui.activeDrawer || ui.targetingState || ui.bridgePreview ||
          (isButtonLikeFocus && !(ev.target instanceof HTMLElement && ev.target.closest('[data-route-planner]')))
        ) return;
        const nextNodeId = pending.options[Number(ev.key) - 1];
        if (nextNodeId && pending === useGameStore.getState().gameState.pendingInteraction) {
          ev.preventDefault();
          ui.setHoveredJunctionOptionIndex(null);
          dispatch({ type: 'CHOOSE_JUNCTION', actorId: pending.playerId, nextNodeId });
        }
        return;
      }
      if (ev.key !== 'Escape' && isButtonLikeFocus) {
        return;
      }
      if (ev.key === 'f' || ev.key === 'F') {
        if (settingsOpen || compendiumOpen) return;
        rendererRef.current?.focusPlayer(gameState.activePlayerId, true);
      } else if (ev.key === 'm' || ev.key === 'M') {
        if (settingsOpen || compendiumOpen) return;
        rendererRef.current?.fitAll(true);
      } else if (ev.key === '+' || ev.key === '=') {
        if (settingsOpen || compendiumOpen) return;
        rendererRef.current?.zoomBy(1.16);
      } else if (ev.key === '-' || ev.key === '_') {
        if (settingsOpen || compendiumOpen) return;
        rendererRef.current?.zoomBy(0.86);
      } else if (ev.key === '1' || ev.key === '2' || ev.key === '3' || ev.key === '4') {
        if (settingsOpen || compendiumOpen || estateMapMode || debtMapMode) return;
        const store = useGameStore.getState();
        const current = store.gameState;
        const currentPlayer = current.players[current.activePlayerId];
        const canOpen =
          !store.isPlaybackBusy &&
          current.pendingInteraction === null &&
          currentPlayer?.id === store.localPlayerId &&
          (current.phase === 'PRE_ROLL_ACTION' || current.phase === 'POST_ROLL_ACTION');
        if (canOpen || planning) {
          const drawerMap = {
            '1': 'items',
            '2': 'market',
            '3': 'estates',
            '4': 'talents',
          } as const;
          useUiStore.getState().toggleDrawer(drawerMap[ev.key]);
        }
      } else if (ev.key === 'Escape') {
        if (weatherInfoOpen) {
          setWeatherInfoOpen(false);
          return;
        }
        if (debtMapMode) {
          if (useUiStore.getState().propertyDisposalOverlay?.focusedNodeId) {
            setPropertyDisposalFocusedNode(null);
          } else {
            setDebtMapMode(false);
            setPendingCollapsed(false);
          }
          return;
        }
        if (estateMapMode) {
          if (useUiStore.getState().propertyDisposalOverlay?.focusedNodeId) {
            setPropertyDisposalFocusedNode(null);
          } else {
            setEstateMapMode(false);
          }
          return;
        }
        const ui = useUiStore.getState();
        const action = resolveEscapeAction({
          hasTargeting: ui.targetingState !== null,
          hasPopover: ui.activePopover !== null,
          hasDrawer: ui.activeDrawer !== null,
          hasBridgePreview: ui.bridgePreview !== null,
          hasCompendiumNotice: compendiumOpen,
          isSettingsOpen: settingsOpen,
          pendingKind: showHumanPending && !pendingCollapsed ? (pending?.kind ?? null) : null,
        });
        switch (action) {
          case 'EXIT_TARGETING':
            ui.exitTargeting();
            break;
          case 'CLOSE_POPOVER':
            ui.closePopover();
            break;
          case 'CLOSE_DRAWER':
            ui.closeDrawer();
            break;
          case 'CLOSE_BRIDGE_PREVIEW':
            ui.setBridgePreview(null);
            break;
          case 'CLOSE_COMPENDIUM_NOTICE':
            setCompendiumOpen(false);
            break;
          case 'CLOSE_SETTINGS':
            setSettingsOpen(false);
            break;
          case 'OPEN_SETTINGS':
            if (useGameStore.getState().selectedNodeId !== null) {
              selectNode(null);
            } else {
              openSettings();
            }
            break;
          case 'IGNORE':
            if (pending?.kind === 'JUNCTION_CHOICE') ui.setHoveredJunctionOptionIndex(null);
            break;
        }
      } else if (ev.key === ' ') {
        const ui = useUiStore.getState();
        if (
          !settingsOpen &&
          !compendiumOpen &&
          !estateMapMode &&
          isHumanTurn &&
          !isPlaybackBusy &&
          !pending &&
          ui.activeDrawer === null &&
          ui.activePopover === null &&
          ui.targetingState === null &&
          (gameState.phase === 'PRE_ROLL_ACTION' || gameState.phase === 'POST_ROLL_ACTION')
        ) {
          ev.preventDefault();
          if (gameState.phase === 'PRE_ROLL_ACTION') {
            dispatch({ type: 'ROLL_DICE', actorId: gameState.activePlayerId });
          } else {
            dispatch({ type: 'END_TURN', actorId: gameState.activePlayerId });
          }
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    clearTransientUi,
    compendiumOpen,
    debtMapMode,
    dispatch,
    estateMapMode,
    gameState.activePlayerId,
    gameState.phase,
    isHumanTurn,
    isPlaybackBusy,
    isRunEndedModalOpen,
    pending,
    pendingCollapsed,
    selectNode,
    setPropertyDisposalFocusedNode,
    settingsOpen,
    planning,
    showHumanPending,
    weatherInfoOpen,
  ]);

  const debtKey =
    pending?.kind === 'DEBT_LIQUIDATION' ? `${pending.playerId}:${pending.amountDue}` : '';
  const pendingInstanceKey = useMemo(() => {
    if (!showHumanPending || !pending) return '';
    if (pending.kind === 'DEBT_LIQUIDATION') {
      return `DEBT:${pending.playerId}:${pending.amountDue}`;
    }
    if (pending.kind === 'VICTORY_PROMPT') {
      return `VICTORY:${pending.winnerId}:${pending.reason}`;
    }
    if (pending.kind === 'ITEM_OVERFLOW_CHOICE') {
      return `OVERFLOW:${pending.playerId}:${pending.incomingItemId}`;
    }
    return `${pending.kind}:${pending.playerId}:${'nodeId' in pending ? pending.nodeId : ''}`;
  }, [pending, showHumanPending]);

  useEffect(() => {
    if (!humanCanUseMarket) {
      setEstateMapMode(false);
      const ui = useUiStore.getState();
      if (ui.activeDrawer !== null) ui.closeDrawer();
      if (ui.targetingState !== null) ui.exitTargeting();
    }
  }, [humanCanUseMarket]);

  useEffect(() => {
    if (
      estateMapMode &&
      (activeDrawer !== null || activePopover !== null || settingsOpen || compendiumOpen)
    ) {
      setEstateMapMode(false);
    }
  }, [activeDrawer, activePopover, compendiumOpen, estateMapMode, settingsOpen]);

  useEffect(() => {
    if (pendingInstanceKey) {
      useUiStore.getState().closePopover();
      setSettingsOpen(false);
      setCompendiumOpen(false);
      setWeatherInfoOpen(false);
      setPendingCollapsed(false);
    } else {
      setPendingCollapsed(false);
    }
  }, [pendingInstanceKey]);

  useEffect(() => {
    if (activePopover === null) {
      return;
    }
    const onPointerDown = (ev: PointerEvent): void => {
      const target = ev.target;
      if (target instanceof Element && target.closest('[data-popover-root="true"]')) {
        return;
      }
      useUiStore.getState().closePopover();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [activePopover]);

  useEffect(() => {
    return () => {
      useUiStore.getState().setDestination(null);
      useUiStore.getState().clearTransientUi();
      useGameStore.getState().cancelRuntime();
    };
  }, []);

  useEffect(() => {
    if (!debtKey) {
      setDebtMapMode(false);
    }
  }, [debtKey]);

  useEffect(() => {
    if (latestMajorTickerId === null) {
      setSeenMajorTickerId(null);
      return;
    }
    if (activePopover === 'ticker') {
      setSeenMajorTickerId(latestMajorTickerId);
    }
  }, [activePopover, latestMajorTickerId]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsCompactViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const humanOwnedEstateCount = useMemo(
    () =>
      Object.values(gameState.nodes).filter(
        (n) =>
          n.ownerId === localPlayerId &&
          isBuyableTerrain(n.terrain) &&
          !isNodeLockedByTileAction(gameState, n.nodeId),
      ).length,
    [gameState, localPlayerId],
  );

  useEffect(() => {
    if (estateMapMode && humanOwnedEstateCount === 0) {
      setEstateMapMode(false);
    }
  }, [estateMapMode, humanOwnedEstateCount]);

  useEffect(() => {
    const isActiveDebtDisposal =
      debtMapMode && isCollapsiblePending && pending?.kind === 'DEBT_LIQUIDATION';
    const isActiveEstateDisposal = estateMapMode && humanCanUseMarket && humanOwnedEstateCount > 0;
    if (!isActiveDebtDisposal && !isActiveEstateDisposal) {
      if (useUiStore.getState().propertyDisposalOverlay !== null) {
        setPropertyDisposalOverlay(null);
      }
      return;
    }
    const prevFocused = useUiStore.getState().propertyDisposalOverlay?.focusedNodeId ?? null;
    const stillOwned =
      prevFocused !== null &&
      gameState.nodes[prevFocused]?.ownerId === localPlayerId &&
      isBuyableTerrain(gameState.nodes[prevFocused]!.terrain) &&
      !isNodeLockedByTileAction(gameState, prevFocused);
    setPropertyDisposalOverlay({
      focusedNodeId: stillOwned ? prevFocused : null,
    });
  }, [
    debtMapMode,
    estateMapMode,
    gameState,
    humanCanUseMarket,
    humanOwnedEstateCount,
    isCollapsiblePending,
    localPlayerId,
    pending?.kind,
    setPropertyDisposalOverlay,
  ]);

  const debtPreview = useMemo(() => {
    if (pending?.kind !== 'DEBT_LIQUIDATION') return null;
    return computeDebtPreview(pending, gameState, config);
  }, [config, gameState, pending]);

  const handleAutoFillDebt = () => {
    if (!debtPreview || pending?.kind !== 'DEBT_LIQUIDATION') return;
    setDebtMapMode(false);
    dispatch(buildAutoFillDebtCommand(pending, debtPreview, gameState.marketPrices));
  };

  const focusedDebtCandidate = useMemo(() => {
    if (!debtMapMode || !debtPreview || !propertyDisposalOverlay?.focusedNodeId) return null;
    return (
      debtPreview.ownedCandidates.find(
        (c) => c.nodeId === propertyDisposalOverlay.focusedNodeId,
      ) ?? null
    );
  }, [debtMapMode, debtPreview, propertyDisposalOverlay?.focusedNodeId]);

  const focusedEstateCandidate = useMemo(() => {
    if (!estateMapMode || !humanCanUseMarket || !propertyDisposalOverlay?.focusedNodeId) {
      return null;
    }
    const rt = gameState.nodes[propertyDisposalOverlay.focusedNodeId];
    if (
      !rt ||
      rt.ownerId !== localPlayerId ||
      !isBuyableTerrain(rt.terrain) ||
      isNodeLockedByTileAction(gameState, rt.nodeId)
    ) {
      return null;
    }
    const def = TERRAIN_DEFINITIONS[rt.terrain];
    return {
      nodeId: rt.nodeId,
      mortgaged: rt.mortgaged,
      mortgageValue: rt.mortgaged ? 0 : calculateMortgageValue(def.basePrice, rt.level, config),
      sellValue: calculatePropertySellValue(def.basePrice, rt.level, rt.mortgaged, config),
      redeemCost: rt.mortgaged ? calculateRedeemCost(def.basePrice, rt.level, config) : 0,
    };
  }, [
    config,
    estateMapMode,
    gameState,
    humanCanUseMarket,
    localPlayerId,
    propertyDisposalOverlay?.focusedNodeId,
  ]);

  const hasFloatingPrimaryAction =
    !activeDrawer &&
    !debtMapMode &&
    !estateMapMode &&
    !isRunEndedModalOpen &&
    runEndSummary === null &&
    ((isHumanTurn &&
      !isPlaybackBusy &&
      !pending &&
      (gameState.phase === 'PRE_ROLL_ACTION' || gameState.phase === 'POST_ROLL_ACTION')) ||
      (showHumanPending &&
        isCollapsiblePending &&
        pendingCollapsed &&
        !settingsOpen &&
        !compendiumOpen));

  const renderPrimaryCenterSlot = () => {
    if (showHumanPending && pending?.kind === 'JUNCTION_CHOICE') {
      return (
        <div
          role="status"
          className="atlas-glass-surface pointer-events-auto inline-flex h-9 max-w-full items-center gap-1.5 rounded-full border px-3.5 text-caption font-semibold text-ink-primary"
        >
          <AtlasIcon id="relic_junction_compass" size={15} />
          <span>
            剩余 <span className="font-numeric-badge text-primary-deep">{pending.remainingSteps}</span> 步
          </span>
        </div>
      );
    }

    if (targetingState && humanCanUseMarket) {
      return (
        <div
          role="status"
          className="atlas-glass-surface pointer-events-auto inline-flex h-9 max-w-full items-center gap-2 rounded-full border px-3.5 text-caption text-ink-primary"
        >
          <span className="truncate font-semibold text-primary-deep">
            {ITEM_DEFINITIONS[targetingState.itemId].name} · 请选择目标
          </span>
          <button
            type="button"
            onClick={exitTargeting}
            className="atlas-focus-ring shrink-0 cursor-pointer rounded-full border border-primary bg-surface-cloud px-2.5 py-0.5 text-[11px] font-semibold text-ink-primary hover:bg-surface-parchment-alt"
          >
            取消
          </button>
        </div>
      );
    }

    if (debtMapMode && isCollapsiblePending && pending?.kind === 'DEBT_LIQUIDATION' && debtPreview) {
      return (
        <div
          role="status"
          className={`atlas-glass-surface pointer-events-auto inline-flex h-9 max-w-full items-center gap-2 rounded-full border px-3 text-caption ${
            debtPreview.shortfall === 0
              ? 'border-success/80 text-success'
              : 'border-danger/75 text-danger'
          }`}
        >
          {debtPreview.shortfall > 0 ? (
            <span className="font-numeric-badge font-semibold">
              缺口 {debtPreview.shortfall.toLocaleString('en-US')}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => {
                setDebtMapMode(false);
                dispatch({
                  type: 'RESOLVE_DEBT',
                  actorId: pending.playerId,
                  sellTimber: 0,
                  sellCrystal: 0,
                  mortgageNodeIds: [],
                  sellNodeIds: [],
                });
              }}
              className="atlas-focus-ring font-numeric-badge cursor-pointer rounded-full border border-border-bronze bg-success px-3 py-1 text-[11px] font-semibold text-ink-inverse hover:opacity-90"
            >
              立即清偿 {pending.amountDue.toLocaleString('en-US')}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setDebtMapMode(false);
              setPendingCollapsed(false);
            }}
            className="atlas-focus-ring cursor-pointer rounded-full border border-border-bronze bg-surface-cloud px-2.5 py-0.5 text-[11px] font-semibold text-ink-primary hover:bg-surface-parchment-alt"
          >
            返回面板
          </button>
        </div>
      );
    }

    if (estateMapMode && humanCanUseMarket) {
      return (
        <div
          role="status"
          className="atlas-glass-surface pointer-events-auto inline-flex h-9 max-w-full items-center gap-2 rounded-full border border-danger/70 pr-1.5 pl-3 text-caption text-ink-primary"
        >
          <span className="font-semibold text-danger">领地处置</span>
          <button
            type="button"
            onClick={() => {
              setEstateMapMode(false);
              useUiStore.getState().openDrawer('estates');
            }}
            className="atlas-focus-ring cursor-pointer rounded-full border border-border-bronze bg-surface-cloud px-2.5 py-0.5 text-[11px] font-semibold text-ink-primary hover:bg-surface-parchment-alt"
          >
            返回领地
          </button>
          <CloseButton
            size="sm"
            ariaLabel="退出地图领地处置"
            onClick={() => setEstateMapMode(false)}
          />
        </div>
      );
    }

    if (
      pending?.kind === 'VICTORY_PROMPT' &&
      pending.winnerId !== localPlayerId &&
      gameState.options.ruleProfile === 'multiplayer-symmetric' &&
      !isPlaybackBusy
    ) {
      const winner = gameState.players[pending.winnerId];
      const winnerName = winner?.name ?? pending.winnerId;
      return (
        <div
          role="status"
          className="atlas-glass-surface pointer-events-auto inline-flex h-9 max-w-full items-center gap-1.5 rounded-full border border-primary px-3 text-caption font-semibold text-primary-deep"
        >
          <PlayerCrestIcon
            playerId={pending.winnerId}
            playerOrder={gameState.playerOrder}
            size={15}
          />
          <span className="truncate">
            {formatTemplate(APP_COPY.victoryPromptWaiting, { name: winnerName })}
          </span>
        </div>
      );
    }

    if (!isHumanTurn && activePlayer && !activePlayer.bankrupt && gameState.phase !== 'GAME_OVER') {
      return (
        <div
          role="status"
          className="atlas-glass-surface pointer-events-auto inline-flex h-9 max-w-full items-center gap-1.5 rounded-full border px-3 text-caption font-semibold text-ink-primary"
        >
          <PlayerCrestIcon
            playerId={activePlayer.id}
            playerOrder={gameState.playerOrder}
            size={15}
          />
          <span className="truncate">
            {formatTemplate(APP_COPY.aiTurnActing, { name: activePlayer.name })}
          </span>
        </div>
      );
    }

    return null;
  };
  const primaryCenterSlot = renderPrimaryCenterSlot();

  const goalProgress = human
    ? Math.min(100, Math.round((human.cash / gameState.options.cashGoal) * 100))
    : 0;

  const leaderSummary = useMemo<LeaderSummary | null>(() => {
    const aiPlayers = gameState.playerOrder
      .map((id) => gameState.players[id])
      .filter((p): p is NonNullable<typeof p> => p !== undefined && p.id !== localPlayerId);
    if (aiPlayers.length === 0) return null;

    const alive = aiPlayers.filter((p) => !p.bankrupt);
    const sorted = [...(alive.length > 0 ? alive : aiPlayers)].sort((a, b) => b.cash - a.cash);
    const leader = sorted[0];
    if (!leader) return null;

    const showGoalPct =
      gameState.options.victoryMode === 'dual' &&
      !gameState.options.endlessMode &&
      gameState.options.cashGoal > 0;
    const warningThreshold = Math.round(
      gameState.options.cashGoal * config.balance.aiWarningGoalRatio,
    );
    const pct = showGoalPct
      ? Math.min(999, Math.round((leader.cash / gameState.options.cashGoal) * 100))
      : 0;
    const anyWarning = showGoalPct && alive.some((p) => p.cash >= warningThreshold);
    return {
      leader,
      aliveCount: alive.length,
      totalCount: aiPlayers.length,
      showGoalPct,
      pct,
      anyWarning,
    };
  }, [
    config.balance.aiWarningGoalRatio,
    gameState.options.cashGoal,
    gameState.options.endlessMode,
    gameState.options.victoryMode,
    gameState.playerOrder,
    gameState.players,
    localPlayerId,
  ]);

  const activeOnboardingHint = useMemo(() => {
    if (
      gameState.phase === 'GAME_OVER' ||
      runEndSummary !== null ||
      human?.bankrupt === true ||
      pending?.kind === 'VICTORY_PROMPT' ||
      !isHumanTurn
    ) {
      return null;
    }
    return resolveActiveOnboardingHint(
      gameState.turn,
      onboardingHintsDisabled,
      dismissedHintIds,
    );
  }, [
    dismissedHintIds,
    gameState.phase,
    gameState.turn,
    human?.bankrupt,
    isHumanTurn,
    onboardingHintsDisabled,
    pending?.kind,
    runEndSummary,
  ]);

  const showOnboardingHint =
    activeOnboardingHint !== null &&
    !settingsOpen &&
    !compendiumOpen &&
    !activeDrawer &&
    !activePopover &&
    !targetingState &&
    !debtMapMode &&
    !estateMapMode &&
    !showHumanPending &&
    selectedNodeId === null;

  return (
    <div className="relative h-full w-full overflow-hidden bg-surface-sky text-ink-primary">
      <VoyageCues />
      {/* PixiJS 命令式地图容器 */}
      <div
        ref={hostRef}
        className="absolute inset-0 h-full w-full"
        onPointerDownCapture={() => {
          if (activeDrawer !== null) {
            useUiStore.getState().closeDrawer();
          }
          if (activePopover !== null) {
            closePopover();
          }
          if (weatherInfoOpen) {
            setWeatherInfoOpen(false);
          }
        }}
      />

      {dangerFlash && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[60] border-8 border-danger/70 bg-danger/10 transition-opacity duration-200"
        />
      )}

      {/* 顶部 HUD + 通知纵列（z-32，严格低于 z-40 抽屉/浮层与 z-45 决策弹窗） */}
      <div className="safe-pad-top safe-pad-left safe-pad-right pointer-events-none fixed inset-x-0 top-0 z-[32] flex flex-col items-center px-2 pt-1.5 md:px-3 md:pt-2">
        <BoardTopBar
          gameState={gameState}
          human={human}
          goalProgress={goalProgress}
          leaderSummary={leaderSummary}
          activePopover={activePopover}
          isCompactViewport={isCompactViewport}
          weatherInfoOpen={weatherInfoOpen}
          hasUnreadMajorTicker={hasUnreadMajorTicker}
          settingsOpen={settingsOpen}
          audioMuted={audioSnap.muted}
          primaryCenterSlot={primaryCenterSlot}
          onToggleStamps={() => {
            collapsePendingIfExpanded();
            setSettingsOpen(false);
            setWeatherInfoOpen(false);
            togglePopover('stamps');
          }}
          onToggleRivals={() => {
            collapsePendingIfExpanded();
            setSettingsOpen(false);
            setWeatherInfoOpen(false);
            togglePopover('rivals');
          }}
          onToggleWeatherInfo={() => {
            collapsePendingIfExpanded();
            setWeatherInfoOpen((prev) => !prev);
          }}
          onToggleTicker={() => {
            collapsePendingIfExpanded();
            setSettingsOpen(false);
            setWeatherInfoOpen(false);
            if (latestMajorTickerId !== null) {
              setSeenMajorTickerId(latestMajorTickerId);
            }
            togglePopover('ticker');
          }}
          onToggleSettings={toggleSettings}
        />

        <BoardNotificationStack
          isCompactViewport={isCompactViewport}
          primaryCenterSlot={primaryCenterSlot}
          remoteAlertMessage={remoteAlertMessage}
          isRemoteReconnecting={isRemoteReconnecting}
          isRemoteDisconnected={isRemoteDisconnected}
          remoteRoom={remoteRoom}
          isLocalAutopilot={isLocalAutopilot}
          hideRemoteEmotes={hideRemoteEmotes}
          gameState={gameState}
          config={config}
          weatherInfoOpen={weatherInfoOpen}
          bridgePreview={bridgePreview}
          activeToast={activeToast}
          lastError={lastError}
          onReconnectRemoteRoomNow={reconnectRemoteRoomNow}
          onClearRemoteRoomError={clearRemoteRoomError}
          onReturnToLobby={handleReturnToLobby}
          onResumeRemoteManualControl={resumeRemoteManualControl}
          onCloseWeatherInfo={() => setWeatherInfoOpen(false)}
          onCloseBridgePreview={() => setBridgePreview(null)}
          onFocusNode={(nodeId) => rendererRef.current?.focusNode(nodeId, undefined, 'manual')}
          onDismissToast={() => dismissToast()}
          onClearError={clearError}
        />
      </div>

      {/* 右侧镜头控制条 S06 */}
      <CameraControlRail
        routing={showHumanPending && pending?.kind === 'JUNCTION_CHOICE'}
        onFocusActive={() => rendererRef.current?.focusPlayer(gameState.activePlayerId, true)}
        onFitAll={() => rendererRef.current?.fitAll(true)}
        onZoomIn={() => rendererRef.current?.zoomBy(1.16)}
        onZoomOut={() => rendererRef.current?.zoomBy(0.86)}
        onOpenCompendium={toggleCompendium}
        hasUnseenCompendium={compendiumUnseenCount > 0}
        topSlot={
          transportMode === 'remote' && !hideRemoteEmotes ? (
            <RemoteEmoteControls
              hidden={hideRemoteEmotes}
              onBeforeOpen={() => {
                collapsePendingIfExpanded();
                setSettingsOpen(false);
                setWeatherInfoOpen(false);
              }}
            />
          ) : null
        }
      />

      {/* S15 局内/局外统一收藏图鉴与生涯战绩弹窗 */}
      <CompendiumModal
        isOpen={compendiumOpen}
        onClose={() => setCompendiumOpen(false)}
        balance={config.balance}
        handleEscapeKey={false}
        onRecordUpdated={refreshCompendiumUnseenCount}
      />

      {/* 顶层浮层 */}
      {activePopover === 'stamps' && (
        <StampProgressPopover
          onFocusNode={(nodeId) => rendererRef.current?.focusNode(nodeId, undefined, 'manual')}
        />
      )}
      {activePopover === 'rivals' && (
        <RivalGlancePopover
          onFocusPlayer={(playerId) =>
            rendererRef.current?.focusPlayer(playerId, playerId === gameState.activePlayerId)
          }
        />
      )}
      {activePopover === 'ticker' && (
        <BattleLogPopover
          onFocusNode={(nodeId) => rendererRef.current?.focusNode(nodeId, undefined, 'manual')}
        />
      )}

      {/* 底部居中详细地块信息介绍卡（普通浏览、地图抵债、地图领地出售复用同一张卡） */}
      {debtMapMode &&
      isCollapsiblePending &&
      pending?.kind === 'DEBT_LIQUIDATION' &&
      focusedDebtCandidate ? (
        <SelectedNodeCard
          elevated={false}
          overrideNodeId={focusedDebtCandidate.nodeId}
          onCloseOverride={() => setPropertyDisposalFocusedNode(null)}
          debtActions={{
            mortgageValue: focusedDebtCandidate.mortgageValue,
            sellValue: focusedDebtCandidate.sellValue,
            canMortgage: !focusedDebtCandidate.mortgaged && focusedDebtCandidate.mortgageValue > 0,
            isMortgaged: focusedDebtCandidate.mortgaged,
            onMortgage: () => {
              dispatch({
                type: 'MORTGAGE_PROPERTY',
                actorId: pending.playerId,
                nodeId: focusedDebtCandidate.nodeId,
              });
            },
            onSell: () => {
              dispatch({
                type: 'SELL_PROPERTY',
                actorId: pending.playerId,
                nodeId: focusedDebtCandidate.nodeId,
              });
              setPropertyDisposalFocusedNode(null);
            },
          }}
        />
      ) : estateMapMode && humanCanUseMarket && focusedEstateCandidate ? (
        <SelectedNodeCard
          elevated={false}
          overrideNodeId={focusedEstateCandidate.nodeId}
          onCloseOverride={() => setPropertyDisposalFocusedNode(null)}
          debtActions={{
            mortgageValue: focusedEstateCandidate.mortgageValue,
            sellValue: focusedEstateCandidate.sellValue,
            canMortgage:
              !focusedEstateCandidate.mortgaged && focusedEstateCandidate.mortgageValue > 0,
            isMortgaged: focusedEstateCandidate.mortgaged,
            redeemCost: focusedEstateCandidate.redeemCost,
            canRedeem:
              focusedEstateCandidate.mortgaged &&
              (human?.cash ?? 0) >= focusedEstateCandidate.redeemCost,
            onMortgage: () => {
              dispatch({
                type: 'MORTGAGE_PROPERTY',
                actorId: gameState.activePlayerId,
                nodeId: focusedEstateCandidate.nodeId,
              });
            },
            onRedeem: () => {
              dispatch({
                type: 'REDEEM_PROPERTY',
                actorId: gameState.activePlayerId,
                nodeId: focusedEstateCandidate.nodeId,
              });
            },
            onSell: () => {
              dispatch({
                type: 'SELL_PROPERTY',
                actorId: gameState.activePlayerId,
                nodeId: focusedEstateCandidate.nodeId,
              });
              setPropertyDisposalFocusedNode(null);
            },
          }}
        />
      ) : (
        !activeDrawer &&
        !debtMapMode &&
        !estateMapMode &&
        (!showHumanPending || pending?.kind === 'JUNCTION_CHOICE' || pendingCollapsed) && (
          <SelectedNodeCard elevated={hasFloatingPrimaryAction} />
        )
      )}

      {/* 底部主行动浮键、4 键工具栏及新手轻引导 */}
      {!activeDrawer && !targetingState && !selectedNodeId && !showOnboardingHint && !debtMapMode && !estateMapMode &&
        (!showHumanPending || pending?.kind === 'JUNCTION_CHOICE') && gameState.phase !== 'GAME_OVER' &&
        <RoutePlanner fork={showHumanPending && pending?.kind === 'JUNCTION_CHOICE' ? pending : null} />}
      <BoardBottomDock
        gameState={gameState}
        human={human}
        pending={pending}
        showHumanPending={showHumanPending}
        isCollapsiblePending={isCollapsiblePending}
        pendingCollapsed={pendingCollapsed}
        settingsOpen={settingsOpen}
        compendiumOpen={compendiumOpen}
        isHumanTurn={isHumanTurn}
        isPlaybackBusy={isPlaybackBusy}
        humanCanUseMarket={humanCanUseMarket || planning}
        activeDrawer={activeDrawer}
        hasFloatingPrimaryAction={hasFloatingPrimaryAction}
        activeOnboardingHint={activeOnboardingHint}
        showOnboardingHint={showOnboardingHint}
        onRollDice={() => {
          clearTransientUi();
          dispatch({ type: 'ROLL_DICE', actorId: gameState.activePlayerId });
        }}
        onEndTurn={() => {
          clearTransientUi();
          dispatch({ type: 'END_TURN', actorId: gameState.activePlayerId });
        }}
        onExpandPendingModal={expandPendingModal}
        onToggleDrawer={(drawer) => useUiStore.getState().toggleDrawer(drawer)}
        onDismissOnboardingHint={dismissOnboardingHint}
        onDisableOnboardingHints={() => setOnboardingHintsDisabled(true)}
      />

      {activeDrawer === 'items' && (humanCanUseMarket || planning) && <ItemsDrawer />}
      {activeDrawer === 'market' && (humanCanUseMarket || planning) && <MarketDrawer />}
      {activeDrawer === 'estates' && (humanCanUseMarket || planning) && (
        <EstatesDrawer
          onFocusNode={(nodeId) => rendererRef.current?.focusNode(nodeId, undefined, 'manual')}
          onEnterSellMode={() => {
            useUiStore.getState().closeDrawer();
            selectNode(null);
            setEstateMapMode(true);
          }}
        />
      )}
      {activeDrawer === 'talents' && (humanCanUseMarket || planning) && <TalentsDrawer />}

      {/* S12 通用落点与关键抉择弹窗 */}
      {isCollapsiblePending &&
        pending &&
        pending.kind !== 'DEBT_LIQUIDATION' &&
        !pendingCollapsed && (
          <PendingInteractionModal
            pending={pending as CollapsibleDecisionPending}
            gameState={gameState}
            config={config}
            dispatch={dispatch}
            onCollapse={() => setPendingCollapsed(true)}
          />
        )}

      {/* S14 紧凑恒定结构清偿债务面板 */}
      {isCollapsiblePending &&
        pending?.kind === 'DEBT_LIQUIDATION' &&
        debtPreview &&
        !pendingCollapsed &&
        !debtMapMode && (
          <DebtLiquidationModal
            pending={pending}
            debtPreview={debtPreview}
            marketPrices={gameState.marketPrices}
            dispatch={dispatch}
            onAutoFillDebt={handleAutoFillDebt}
            onEnterDebtMapMode={() => {
              selectNode(null);
              setPendingCollapsed(false);
              setDebtMapMode(true);
            }}
            onCollapse={() => setPendingCollapsed(true)}
          />
        )}

      {/* S16 统一系统设置面板 */}
      {settingsOpen && (
        <SettingsModal
          audioSnap={audioSnap}
          boardTheme={boardTheme}
          reducedMotionOverride={reducedMotionOverride}
          onboardingHintsDisabled={onboardingHintsDisabled}
          dismissedHintIds={dismissedHintIds}
          onClose={() => setSettingsOpen(false)}
          onToggleBoardTheme={toggleBoardTheme}
          onSetReducedMotionOverride={setReducedMotionOverride}
          onSetOnboardingHintsDisabled={setOnboardingHintsDisabled}
          onResetOnboardingHints={resetOnboardingHints}
          inGame={{
            hideRemoteEmotes,
            transportMode,
            canSurrender,
            onSetHideRemoteEmotes: setHideRemoteEmotes,
            onReturnToLobby: handleReturnToLobby,
            onSurrender: handleSurrender,
            onRestartGame: restartGame,
          }}
        />
      )}

      {/* S17 胜负结算 / 无尽模式过渡 / 主动认输弹窗 */}
      {isRunEndedModalOpen && (
        <RunConclusionModal
          gameState={gameState}
          human={human}
          localPlayerId={localPlayerId}
          pending={pending}
          showHumanPending={showHumanPending}
          runEndSummary={runEndSummary}
          sessionNewUnlockCount={sessionNewUnlockCount}
          transportMode={transportMode}
          dispatch={dispatch}
          onRestartGame={restartGame}
          onReturnToLobby={handleReturnToLobby}
        />
      )}
    </div>
  );
}
