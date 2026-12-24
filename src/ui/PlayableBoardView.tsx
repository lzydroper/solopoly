import { useEffect, useMemo, useRef, useState } from 'react';
import { getWeatherIconId } from '../assets/svg/index.ts';
import { sharedAudioManager, type AudioSnapshot } from '../audio/audioManager.ts';
import { gamePersistence } from '../storage/persistence.ts';
import {
  APP_COPY,
  ERROR_MESSAGE_TEMPLATES,
  formatTemplate,
  WEATHER_NAMES,
} from '../config/copyTemplates.ts';
import {
  MAX_CRYSTAL_OUTPUT_BASE,
  MAX_INVENTORY_SIZE,
  MAX_TIMBER_OUTPUT_BASE,
} from '../config/constants.ts';
import {
  isBuyableTerrain,
  ITEM_DEFINITIONS,
  MYSTERY_EVENTS,
  TERRAIN_DEFINITIONS,
} from '../config/entities.ts';
import {
  calculateBuyoutCost,
  calculateBuyPrice,
  calculateMortgageValue,
  calculatePropertySellValue,
  calculateRedeemCost,
  calculateUpgradeCost,
  countAdjacentSameOwner,
  FORTRESS_YIELD_MULTIPLIER,
  WEATHER_MULTIPLIERS,
  WONDER_YIELD_MULTIPLIER,
} from '../engine/economy.ts';
import { TERRAFORM_TARGET_TERRAINS } from '../engine/items.ts';
import { describeMysteryChoice } from '../engine/mystery.ts';
import { getBlackMarketStallItemPrice } from '../engine/progression.ts';
import { FULL_INVENTORY_FALLBACK_GOLD } from '../engine/settlement.ts';
import { canPerformSideAction, isNodeLockedByTileAction } from '../engine/state.ts';
import { BoardRenderer } from '../renderer/BoardRenderer.ts';
import { runtimeBus } from '../runtime/eventBus.ts';
import { resolveRunEndFromHydratedState, useGameStore } from '../state/gameStore.ts';
import { useUiStore } from '../state/uiStore.ts';
import { CompendiumModal } from './compendium/CompendiumModal.tsx';
import { EstatesDrawer } from './drawers/EstatesDrawer.tsx';
import { ItemsDrawer } from './drawers/ItemsDrawer.tsx';
import { MarketDrawer } from './drawers/MarketDrawer.tsx';
import { TalentsDrawer } from './drawers/TalentsDrawer.tsx';
import { BattleAnnouncementBanner, BattleLogPopover } from './hud/BattleTickerBar.tsx';
import { CameraControlRail } from './hud/CameraControlRail.tsx';
import { ONBOARDING_HINTS, resolveActiveOnboardingHint } from './hud/onboardingHints.ts';
import { PlayerCrestIcon } from './hud/PlayerCrestIcon.tsx';
import { RemoteEmoteControls, RemoteEmoteToast } from './hud/RemoteEmoteBar.tsx';
import { RemoteTurnTimerBadge } from './hud/RemoteTurnTimerBadge.tsx';
import { RivalGlancePopover } from './hud/RivalGlancePopover.tsx';
import { SelectedNodeCard } from './hud/SelectedNodeCard.tsx';
import { StampProgressPopover } from './hud/StampProgressPopover.tsx';
import { resolveEscapeAction, shouldHideBottomDockForPending } from './hudPolicies.ts';
import { AtlasButton, IRREVERSIBLE_HOLD_MS } from './primitives/AtlasButton.tsx';
import { AtlasIcon } from './primitives/AtlasIcon.tsx';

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
  const debtDisposalOverlay = useUiStore((s) => s.debtDisposalOverlay);
  const bridgePreview = useUiStore((s) => s.bridgePreview);
  const togglePopover = useUiStore((s) => s.togglePopover);
  const closePopover = useUiStore((s) => s.closePopover);
  const exitTargeting = useUiStore((s) => s.exitTargeting);
  const setDebtDisposalOverlay = useUiStore((s) => s.setDebtDisposalOverlay);
  const setDebtDisposalFocusedNode = useUiStore((s) => s.setDebtDisposalFocusedNode);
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
    const current = storeNow.gameState;
    const aiPlayerIds = current.playerOrder.filter((id) => !current.players[id]?.isHuman);
    setSettingsOpen(false);
    setCompendiumOpen(false);
    clearTransientUi();
    startNewGame({
      seed: `voyage-${Date.now().toString(36)}`,
      humanName: human?.name ?? '领主',
      ...(aiPlayerIds.length > 0 ? { aiPlayerIds } : {}),
      ruleProfile: current.options.ruleProfile,
      pressureMode: current.options.pressureMode,
      victoryMode: current.options.victoryMode,
      cashGoal: current.options.cashGoal,
      ...(current.options.mapId ? { mapId: current.options.mapId } : {}),
      ...(current.options.mapSeed ? { mapSeed: current.options.mapSeed } : {}),
    });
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
              ? '与权威房间的连接已断开，可尝试立即重连或返回大厅'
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
      if (ev.repeat || isTextInput || isRunEndedModalOpen) {
        return;
      }
      const isButtonLikeFocus =
        ev.target instanceof HTMLButtonElement ||
        (ev.target instanceof HTMLElement &&
          ev.target.closest('button, a, [role="button"]') !== null);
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
        rendererRef.current?.zoomBy(1.25);
      } else if (ev.key === '-' || ev.key === '_') {
        if (settingsOpen || compendiumOpen) return;
        rendererRef.current?.zoomBy(0.8);
      } else if (ev.key === '1' || ev.key === '2' || ev.key === '3' || ev.key === '4') {
        if (settingsOpen || compendiumOpen || estateMapMode || debtMapMode) return;
        if (showHumanPending && pending?.kind === 'JUNCTION_CHOICE') {
          const idx = Number(ev.key) - 1;
          const targetNext = pending.options[idx];
          if (targetNext) {
            ev.preventDefault();
            useUiStore.getState().setHoveredJunctionOptionIndex(null);
            dispatch({
              type: 'CHOOSE_JUNCTION',
              actorId: pending.playerId,
              nextNodeId: targetNext,
            });
          }
          return;
        }
        const store = useGameStore.getState();
        const current = store.gameState;
        const currentPlayer = current.players[current.activePlayerId];
        const canOpen =
          !store.isPlaybackBusy &&
          current.pendingInteraction === null &&
          currentPlayer?.id === store.localPlayerId &&
          (current.phase === 'PRE_ROLL_ACTION' || current.phase === 'POST_ROLL_ACTION');
        if (canOpen) {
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
          if (useUiStore.getState().debtDisposalOverlay?.focusedNodeId) {
            setDebtDisposalFocusedNode(null);
          } else {
            setDebtMapMode(false);
            setPendingCollapsed(false);
          }
          return;
        }
        if (estateMapMode) {
          if (useUiStore.getState().debtDisposalOverlay?.focusedNodeId) {
            setDebtDisposalFocusedNode(null);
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
  }, [clearTransientUi, compendiumOpen, debtMapMode, dispatch, estateMapMode, gameState.activePlayerId, gameState.phase, isHumanTurn, isPlaybackBusy, isRunEndedModalOpen, pending, pendingCollapsed, selectNode, setDebtDisposalFocusedNode, settingsOpen, showHumanPending, weatherInfoOpen]);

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
    if (estateMapMode && (activeDrawer !== null || activePopover !== null || settingsOpen || compendiumOpen)) {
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
      if (useUiStore.getState().debtDisposalOverlay !== null) {
        setDebtDisposalOverlay(null);
      }
      return;
    }
    const prevFocused = useUiStore.getState().debtDisposalOverlay?.focusedNodeId ?? null;
    const stillOwned =
      prevFocused !== null &&
      gameState.nodes[prevFocused]?.ownerId === localPlayerId &&
      isBuyableTerrain(gameState.nodes[prevFocused]!.terrain) &&
      !isNodeLockedByTileAction(gameState, prevFocused);
    setDebtDisposalOverlay({
      focusedNodeId: stillOwned ? prevFocused : null,
    });
  }, [
    debtMapMode,
    estateMapMode,
    gameState.nodes,
    humanCanUseMarket,
    humanOwnedEstateCount,
    isCollapsiblePending,
    localPlayerId,
    pending?.kind,
    setDebtDisposalOverlay,
  ]);

  const debtPreview = useMemo(() => {
    if (pending?.kind !== 'DEBT_LIQUIDATION') return null;
    const debtor = gameState.players[pending.playerId];
    if (!debtor) return null;
    const ownedCandidates = Object.values(gameState.nodes)
      .filter((n) => n.ownerId === pending.playerId && isBuyableTerrain(n.terrain))
      .map((n) => {
        const meta = config.map.nodes.find((m) => m.id === n.nodeId);
        const def = TERRAIN_DEFINITIONS[n.terrain];
        const mortgageValue = n.mortgaged
          ? 0
          : calculateMortgageValue(def.basePrice, n.level, config);
        const sellValue = calculatePropertySellValue(def.basePrice, n.level, n.mortgaged, config);
        return {
          nodeId: n.nodeId,
          name: meta?.name ?? n.nodeId,
          terrain: n.terrain,
          terrainName: def.name,
          level: n.level,
          evolution: n.evolution,
          mortgaged: n.mortgaged,
          synergy: n.mortgaged ? 0 : countAdjacentSameOwner(gameState, n.nodeId, config),
          mortgageValue,
          sellValue,
        };
      });

    const maxLiquidCash =
      debtor.cash +
      debtor.timber * gameState.marketPrices.timber +
      debtor.crystal * gameState.marketPrices.crystal +
      ownedCandidates.reduce((sum, c) => sum + Math.max(c.mortgageValue, c.sellValue), 0);
    const shortfall = Math.max(0, pending.amountDue - debtor.cash);
    const canDeclareBankrupt = maxLiquidCash < pending.amountDue;
    return {
      debtor,
      shortfall,
      ownedCandidates,
      canDeclareBankrupt,
    };
  }, [config, gameState, pending]);

  const handleAutoFillDebt = () => {
    if (!debtPreview || pending?.kind !== 'DEBT_LIQUIDATION') return;
    let remaining = Math.max(0, pending.amountDue - debtPreview.debtor.cash);
    const timberPrice = Math.max(1, gameState.marketPrices.timber);
    const crystalPrice = Math.max(1, gameState.marketPrices.crystal);

    const nextTimber =
      remaining > 0
        ? Math.min(debtPreview.debtor.timber, Math.ceil(remaining / timberPrice))
        : 0;
    remaining = Math.max(0, remaining - nextTimber * timberPrice);

    const nextCrystal =
      remaining > 0
        ? Math.min(debtPreview.debtor.crystal, Math.ceil(remaining / crystalPrice))
        : 0;
    remaining = Math.max(0, remaining - nextCrystal * crystalPrice);

    const mortgageIds: string[] = [];
    const sellIds: string[] = [];
    const unmortgaged = debtPreview.ownedCandidates
      .filter((c) => !c.mortgaged)
      .sort((a, b) => a.level - b.level || a.synergy - b.synergy || a.mortgageValue - b.mortgageValue);

    if (remaining > 0) {
      for (const cand of unmortgaged) {
        if (remaining <= 0) break;
        mortgageIds.push(cand.nodeId);
        remaining = Math.max(0, remaining - cand.mortgageValue);
      }
    }

    if (remaining > 0) {
      const alreadyMortgaged = debtPreview.ownedCandidates
        .filter((c) => c.mortgaged && c.sellValue > 0)
        .sort((a, b) => a.level - b.level || a.sellValue - b.sellValue);
      for (const cand of alreadyMortgaged) {
        if (remaining <= 0) break;
        sellIds.push(cand.nodeId);
        remaining = Math.max(0, remaining - cand.sellValue);
      }
      for (const cand of unmortgaged) {
        if (remaining <= 0) break;
        const extra = cand.sellValue - cand.mortgageValue;
        if (extra > 0) {
          const idx = mortgageIds.indexOf(cand.nodeId);
          if (idx >= 0) mortgageIds.splice(idx, 1);
          sellIds.push(cand.nodeId);
          remaining = Math.max(0, remaining - extra);
        }
      }
    }

    setDebtMapMode(false);
    dispatch({
      type: 'RESOLVE_DEBT',
      actorId: pending.playerId,
      sellTimber: nextTimber,
      sellCrystal: nextCrystal,
      mortgageNodeIds: mortgageIds,
      sellNodeIds: sellIds,
    });
  };

  const focusedDebtCandidate = useMemo(() => {
    if (!debtMapMode || !debtPreview || !debtDisposalOverlay?.focusedNodeId) return null;
    return (
      debtPreview.ownedCandidates.find((c) => c.nodeId === debtDisposalOverlay.focusedNodeId) ??
      null
    );
  }, [debtDisposalOverlay?.focusedNodeId, debtMapMode, debtPreview]);

  const focusedEstateCandidate = useMemo(() => {
    if (!estateMapMode || !humanCanUseMarket || !debtDisposalOverlay?.focusedNodeId) return null;
    const rt = gameState.nodes[debtDisposalOverlay.focusedNodeId];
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
    debtDisposalOverlay?.focusedNodeId,
    estateMapMode,
    gameState,
    humanCanUseMarket,
    localPlayerId,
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
      (showHumanPending && isCollapsiblePending && pendingCollapsed && !settingsOpen && !compendiumOpen));

  const renderPrimaryCenterSlot = () => {
    if (showHumanPending && pending?.kind === 'JUNCTION_CHOICE') {
      return (
        <div
          role="status"
          className="pointer-events-auto inline-flex h-9 items-center gap-1.5 rounded-full border border-border-bronze bg-surface-parchment/95 px-3.5 text-caption font-semibold text-ink-primary shadow-(--shadow-hud)"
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
          className="pointer-events-auto inline-flex h-9 max-w-md items-center gap-2 rounded-full border border-border-bronze bg-surface-parchment/95 px-3.5 text-caption text-ink-primary shadow-(--shadow-hud)"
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
          className={`pointer-events-auto inline-flex h-9 items-center gap-2 rounded-full border px-3 text-caption shadow-(--shadow-hud) ${
            debtPreview.shortfall === 0
              ? 'border-success/80 bg-surface-parchment/96 text-success'
              : 'border-danger/75 bg-surface-parchment/96 text-danger'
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
          className="pointer-events-auto inline-flex h-9 items-center gap-2 rounded-full border border-danger/70 bg-surface-parchment/96 pr-1.5 pl-3 text-caption text-ink-primary shadow-(--shadow-hud)"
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
          <button
            type="button"
            aria-label="退出地图领地处置"
            onClick={() => setEstateMapMode(false)}
            className="atlas-focus-ring flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-ink-secondary hover:bg-surface-cloud hover:text-ink-primary"
          >
            ×
          </button>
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
          className="pointer-events-auto inline-flex h-9 items-center gap-1.5 rounded-full border border-primary bg-surface-parchment/95 px-3 text-caption font-semibold text-primary-deep shadow-(--shadow-hud)"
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
          className="pointer-events-auto inline-flex h-9 items-center gap-1.5 rounded-full border border-border-bronze/75 bg-surface-parchment/92 px-3 text-caption font-semibold text-ink-primary shadow-(--shadow-hud)"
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

  const leaderSummary = useMemo(() => {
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

  return (
    <div className="relative h-full w-full overflow-hidden bg-surface-sky text-ink-primary">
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
          className="pointer-events-none fixed inset-0 z-50 border-8 border-danger/70 bg-danger/10 transition-opacity duration-200"
        />
      )}

      {/* 顶部 HUD（手机端紧凑单行一体胶囊零折行，sm 以上双浮岛敞开中央视野；层级高于 S12/S14 遮罩） */}
      <div className="safe-pad-top safe-pad-left safe-pad-right pointer-events-none fixed inset-x-0 top-0 z-[35] flex flex-col items-center px-2 pt-1.5 md:px-3 md:pt-2">
        <header className="hud-top-landscape-compact pointer-events-auto flex h-9 w-full max-w-[1440px] flex-nowrap items-center justify-between gap-1 rounded-2xl border border-border-bronze/80 bg-surface-parchment/95 px-1.5 shadow-(--shadow-hud) sm:pointer-events-none sm:h-auto sm:gap-2 sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none xl:grid xl:grid-cols-[1fr_auto_1fr]">
          {/* 左区/左浮岛：金币目标 + 建材/秘晶 + 可点击区域印章胶囊（图标 x/5） */}
          <div className="hud-top-landscape-compact pointer-events-auto flex min-w-0 shrink items-center gap-1 sm:h-11 sm:shrink-0 sm:gap-2 sm:rounded-2xl sm:border sm:border-border-bronze/80 sm:bg-surface-parchment/95 sm:px-2.5 sm:shadow-(--shadow-hud) md:h-12 md:gap-2.5 md:px-3.5 xl:justify-self-start">
            {/* 金币 + 桌面目标进度条 */}
            <div className="flex shrink-0 items-center gap-1 sm:gap-1.5" aria-label="当前净现金">
              <AtlasIcon id="badge_gold" size={14} className="shrink-0 sm:h-4 sm:w-4" />
              <span className="font-numeric-hud text-[13px] text-primary-deep sm:text-[15px] md:text-base">
                {human?.cash.toLocaleString('en-US') ?? 0}
              </span>
              {gameState.options.endlessMode ? (
                <span className="hidden rounded-full bg-relic-soft px-2 py-0.5 text-[11px] font-semibold text-relic lg:inline">
                  无尽
                </span>
              ) : gameState.options.victoryMode === 'elimination' ? (
                <span className="hidden rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning lg:inline">
                  清场
                </span>
              ) : (
                <div className="hidden items-center gap-1.5 lg:flex">
                  <div className="h-1.5 w-14 overflow-hidden rounded-full bg-surface-parchment-deep/90">
                    <div
                      className="h-full rounded-full bg-success transition-all"
                      style={{ width: `${goalProgress}%` }}
                    />
                  </div>
                  <span className="font-numeric-badge text-[11px] text-ink-muted">
                    /{gameState.options.cashGoal.toLocaleString('en-US')}
                  </span>
                </div>
              )}
            </div>

            <span aria-hidden="true" className="h-3 w-px shrink-0 bg-border-hairline/75 sm:h-3.5" />

            {/* 木材 & 秘晶 */}
            <div className="font-numeric-badge flex shrink-0 items-center gap-1.5 text-[11px] text-ink-primary sm:gap-2 sm:text-[12px]">
              <span className="inline-flex items-center gap-0.5" aria-label="浮空建材">
                <AtlasIcon id="badge_timber" size={12} className="shrink-0 sm:h-[13px] sm:w-[13px]" />
                <span>{human?.timber ?? 0}</span>
              </span>
              <span className="inline-flex items-center gap-0.5" aria-label="以太秘晶">
                <AtlasIcon id="badge_crystal" size={12} className="shrink-0 sm:h-[13px] sm:w-[13px]" />
                <span>{human?.crystal ?? 0}</span>
              </span>
            </div>

            <span aria-hidden="true" className="h-3 w-px shrink-0 bg-border-hairline/75 sm:h-3.5" />

            {/* 区域印章精简胶囊（图标 x/5，点击弹出 5 岛清单与定位） */}
            <button
              type="button"
              data-popover-root="true"
              aria-expanded={activePopover === 'stamps'}
              aria-label={`查看区域印章进度 ${human?.stamps.length ?? 0}/5`}
              onClick={() => {
                collapsePendingIfExpanded();
                setSettingsOpen(false);
                setWeatherInfoOpen(false);
                togglePopover('stamps');
              }}
              className={`atlas-focus-ring font-numeric-badge inline-flex h-8 shrink-0 cursor-pointer items-center gap-0.5 rounded-xl px-1 text-[11px] transition-colors sm:gap-1 sm:px-2 sm:text-[12px] md:h-9 md:px-2.5 ${
                activePopover === 'stamps'
                  ? 'bg-primary/25 text-ink-primary'
                  : (human?.stamps.length ?? 0) >= 5
                    ? 'bg-warning-soft text-warning ring-1 ring-primary/70'
                    : (human?.stamps.length ?? 0) >= 3
                      ? 'bg-primary/15 text-primary-deep hover:bg-primary/25'
                      : 'text-ink-primary hover:bg-surface-cloud/80'
              }`}
            >
              <AtlasIcon id="tile_checkpoint" size={13} className="shrink-0 sm:h-3.5 sm:w-3.5" />
              <span>{human?.stamps.length ?? 0}/5</span>
            </button>
          </div>

          {/* 宽屏中央开放天窗：三列等权网格严格锁定视口 50% 正中心，不受左右浮岛宽度变化影响 */}
          <div className="pointer-events-none hidden items-center justify-center justify-self-center px-2 xl:flex">
            {primaryCenterSlot}
          </div>

          {/* 右区/右浮岛：变长项（局势）置最左，定宽项（R回合/天气/战况图标/设置）右锚定不抖动 */}
          <div className="hud-top-landscape-compact pointer-events-auto flex shrink-0 items-center gap-0.5 sm:h-11 sm:gap-1 sm:rounded-2xl sm:border sm:border-border-bronze/80 sm:bg-surface-parchment/95 sm:px-2 sm:shadow-(--shadow-hud) md:h-12 md:gap-1.5 md:px-3 xl:justify-self-end">
            {/* 局势排名入口（放在右侧岛最左端：名字与金额长度变化仅向左伸缩，不推挤 Rx 与天气） */}
            {leaderSummary && (
              <>
                <button
                  type="button"
                  data-popover-root="true"
                  aria-expanded={activePopover === 'rivals'}
                  aria-label="查看含己方在内的全员局势排名"
                  onClick={() => {
                    collapsePendingIfExpanded();
                    setSettingsOpen(false);
                    setWeatherInfoOpen(false);
                    togglePopover('rivals');
                  }}
                  className={`atlas-focus-ring inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl px-1 text-caption transition-colors sm:gap-1.5 sm:px-2 md:h-9 md:px-2.5 ${
                    leaderSummary.anyWarning
                      ? 'bg-warning-soft text-warning motion-safe:animate-pulse'
                      : activePopover === 'rivals'
                        ? 'bg-primary/25 text-ink-primary'
                        : 'text-ink-primary hover:bg-surface-cloud/80'
                  }`}
                >
                  <PlayerCrestIcon
                    playerId={leaderSummary.leader.id}
                    playerOrder={gameState.playerOrder}
                    size={15}
                  />
                  <span className="hidden font-semibold md:inline">
                    {leaderSummary.aliveCount === 0
                      ? APP_COPY.leaderAllBankrupt
                      : leaderSummary.leader.name}
                  </span>
                  <span className="font-numeric-badge hidden text-[11px] text-primary-deep sm:inline">
                    {leaderSummary.aliveCount === 0
                      ? `${leaderSummary.aliveCount}/${leaderSummary.totalCount}`
                      : leaderSummary.leader.cash.toLocaleString('en-US')}
                  </span>
                </button>
                <span aria-hidden="true" className="h-3 w-px bg-border-hairline/75 sm:h-3.5" />
              </>
            )}

            {/* 联机同步回合倒计时胶囊（宽屏置于右浮岛，手机窄屏移至顶栏正下方通知槽，保持单实例） */}
            {!isCompactViewport && <RemoteTurnTimerBadge />}

            {/* 回合与天象（定宽锚定，稳固不漂移） */}
            <span className="font-numeric-badge min-w-[22px] text-center text-[11px] text-ink-secondary sm:min-w-[26px] sm:text-[12px]">
              R{gameState.turn}
            </span>
            <button
              type="button"
              aria-expanded={weatherInfoOpen}
              aria-label="查看当前天象倍率"
              onClick={() => {
                collapsePendingIfExpanded();
                setWeatherInfoOpen((prev) => !prev);
              }}
              className={`atlas-focus-ring inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl px-1 text-caption font-medium text-crystal transition-colors sm:px-1.5 md:h-9 md:px-2 ${
                weatherInfoOpen ? 'bg-crystal-soft' : 'hover:bg-surface-cloud/80'
              }`}
            >
              <AtlasIcon id={getWeatherIconId(gameState.weather)} size={14} />
              <span className="hidden sm:inline">{WEATHER_NAMES[gameState.weather]}</span>
            </button>

            <span aria-hidden="true" className="h-3 w-px bg-border-hairline/75 sm:h-3.5" />

            {/* 战况日志入口（全端统一纯图标 + 未读重大战况右上角小红点） */}
            <button
              type="button"
              data-popover-root="true"
              aria-expanded={activePopover === 'ticker'}
              aria-label={hasUnreadMajorTicker ? '查看实时战况简史（有新的重大战况）' : '查看实时战况简史'}
              onClick={() => {
                collapsePendingIfExpanded();
                setSettingsOpen(false);
                setWeatherInfoOpen(false);
                if (latestMajorTickerId !== null) {
                  setSeenMajorTickerId(latestMajorTickerId);
                }
                togglePopover('ticker');
              }}
              className={`atlas-focus-ring relative inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl transition-colors md:h-9 md:w-9 ${
                activePopover === 'ticker'
                  ? 'bg-primary/25 text-ink-primary'
                  : 'text-ink-primary hover:bg-surface-cloud/80'
              }`}
            >
              <AtlasIcon id="item_terraform_scroll" size={15} />
              {hasUnreadMajorTicker && (
                <span
                  aria-hidden="true"
                  title="有新的重大战况"
                  className="pointer-events-none absolute top-1 right-1 h-2 w-2 rounded-full bg-danger ring-1 ring-surface-parchment"
                />
              )}
            </button>

            {/* 联机预设快捷短语（零自由输入；手机窄屏移至顶栏正下方通知槽，保持单实例） */}
            {!isCompactViewport && (
              <RemoteEmoteControls
                hidden={hideRemoteEmotes}
                onBeforeOpen={() => {
                  collapsePendingIfExpanded();
                  setSettingsOpen(false);
                  setWeatherInfoOpen(false);
                }}
              />
            )}

            {/* 系统设置（含画布主题、BGM/SFX 与全局静音；静音时附极小提示红点） */}
            <button
              type="button"
              data-audio-ignore-unlock="true"
              aria-expanded={settingsOpen}
              aria-label={audioSnap.muted ? '打开系统设置（当前已静音）' : '打开系统设置'}
              onClick={toggleSettings}
              className="atlas-focus-ring relative inline-flex h-8 cursor-pointer items-center justify-center gap-1 rounded-xl px-1.5 text-caption font-medium text-ink-primary transition-colors hover:bg-surface-cloud/80 sm:px-2 md:h-9 md:px-2.5"
            >
              <AtlasIcon id="relic_titan_wrench" size={14} />
              <span className="hidden sm:inline">设置</span>
              {audioSnap.muted && (
                <span
                  aria-hidden="true"
                  title="当前已静音"
                  className="pointer-events-none absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-danger sm:static"
                />
              )}
            </button>
          </div>
        </header>

        {/* 顶栏下方统一非重叠通知纵列（窄屏联机条 / 窄屏主槽位 / 暴涨 / 天象 / 浮桥 / 战况公告 / 道具与系统Toast / 错误） */}
        <div className="relative mt-1.5 flex w-full max-w-[1440px] flex-col items-center gap-1.5">
          {isCompactViewport && transportMode === 'remote' && (
            <div className="pointer-events-auto flex items-center justify-center gap-1.5 rounded-2xl border border-border-bronze/70 bg-surface-parchment/92 px-2 py-0.5 shadow-(--shadow-hud)">
              <RemoteTurnTimerBadge />
              <RemoteEmoteControls
                hidden={hideRemoteEmotes}
                onBeforeOpen={() => {
                  collapsePendingIfExpanded();
                  setSettingsOpen(false);
                  setWeatherInfoOpen(false);
                }}
              />
            </div>
          )}
          {primaryCenterSlot && (
            <div className="flex justify-center xl:hidden">{primaryCenterSlot}</div>
          )}

          {remoteAlertMessage && (
            <div
              role="alert"
              className={`pointer-events-auto z-30 inline-flex max-w-xl flex-wrap items-center gap-2 rounded-2xl border bg-surface-parchment/96 py-1 pr-1.5 pl-3.5 text-caption shadow-(--shadow-hud) ${
                isRemoteReconnecting
                  ? 'border-warning/80 text-warning'
                  : 'border-danger/80 text-danger'
              }`}
            >
              <span className="font-semibold">{remoteAlertMessage}</span>
              {(isRemoteReconnecting || isRemoteDisconnected) && (
                <button
                  type="button"
                  onClick={reconnectRemoteRoomNow}
                  className="atlas-focus-ring min-h-[44px] shrink-0 cursor-pointer rounded-xl border border-border-bronze bg-primary px-3 text-caption font-semibold text-ink-primary hover:bg-primary-hover"
                >
                  立即重连
                </button>
              )}
              {remoteRoom?.lastRoomError !== null && remoteRoom?.connectionStatus === 'open' && (
                <button
                  type="button"
                  onClick={clearRemoteRoomError}
                  className="atlas-focus-ring min-h-[44px] shrink-0 cursor-pointer rounded-xl border border-border-hairline bg-surface-parchment px-3 text-caption font-semibold text-ink-secondary hover:bg-surface-cloud"
                >
                  关闭
                </button>
              )}
              <button
                type="button"
                onClick={handleReturnToLobby}
                className="atlas-focus-ring min-h-[44px] shrink-0 cursor-pointer rounded-xl border border-border-bronze bg-surface-cloud px-3 text-caption font-semibold text-ink-primary hover:bg-surface-parchment-alt"
              >
                返回大厅
              </button>
            </div>
          )}

          {isLocalAutopilot && (
            <div
              role="status"
              className="pointer-events-auto z-30 inline-flex max-w-xl items-center gap-2 rounded-2xl border border-warning/80 bg-warning-soft/95 py-1 pr-1.5 pl-3.5 text-caption text-warning shadow-(--shadow-hud)"
            >
              <AtlasIcon id="badge_cooldown" size={14} />
              <span className="font-semibold">回合超时，当前已由 AI 托管</span>
              <button
                type="button"
                onClick={() => {
                  resumeRemoteManualControl();
                }}
                className="atlas-focus-ring min-h-[44px] shrink-0 cursor-pointer rounded-xl border border-border-bronze bg-primary px-3 text-caption font-semibold text-ink-primary hover:bg-primary-hover"
              >
                恢复手动控制
              </button>
            </div>
          )}

          <RemoteEmoteToast hidden={hideRemoteEmotes} />

          {/* 操盘书黑市暴涨态轻量浮标 */}
          {gameState.marketSurgeTurnsRemaining > 0 && (
            <div
              role="status"
              className="font-numeric-badge pointer-events-auto z-30 inline-flex items-center gap-1.5 rounded-full border border-warning/65 bg-warning-soft/95 px-3 py-1 text-[11px] text-warning shadow-(--shadow-hud)"
            >
              <AtlasIcon id="item_market_manipulator" size={13} />
              <span>
                {formatTemplate(APP_COPY.marketSurgeBadge, {
                  percent: Math.round(config.balance.market.manipulatorSurgeRatio * 100),
                  turns: gameState.marketSurgeTurnsRemaining,
                })}
              </span>
            </div>
          )}

          {/* 点击天气切换的轻量倍率说明条 */}
          {weatherInfoOpen && (
            <div
              role="status"
              className="pointer-events-auto z-30 inline-flex items-center gap-2 rounded-full border border-crystal/70 bg-surface-parchment/96 py-1 pr-1.5 pl-3.5 text-caption text-ink-primary shadow-(--shadow-hud)"
            >
              <AtlasIcon id={getWeatherIconId(gameState.weather)} size={14} />
              <span className="font-numeric-badge">
                {formatTemplate(APP_COPY.weatherEffect, {
                  name: WEATHER_NAMES[gameState.weather],
                  ...WEATHER_MULTIPLIERS[gameState.weather],
                })}
              </span>
              <button
                type="button"
                aria-label="关闭天象说明"
                onClick={() => setWeatherInfoOpen(false)}
                className="atlas-focus-ring flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-ink-secondary hover:bg-surface-cloud hover:text-ink-primary"
              >
                ×
              </button>
            </div>
          )}

          {/* 浮桥双岛连通预览条 */}
          {bridgePreview && (
            <div
              role="status"
              className="pointer-events-auto z-30 inline-flex items-center gap-2 rounded-full border border-border-bronze bg-surface-cloud/98 py-1 pr-1.5 pl-3.5 text-caption text-ink-primary shadow-(--shadow-hud)"
            >
              <AtlasIcon id="item_bridge_decree" size={15} />
              <span>
                <strong>{bridgePreview.name}</strong>：{bridgePreview.fromIslandName} ⇄{' '}
                {bridgePreview.toIslandName}（
                <span className={bridgePreview.isOpen ? 'text-success font-semibold' : 'text-danger font-semibold'}>
                  {bridgePreview.isOpen ? '通行开启' : '已断开'}
                </span>
                ）
              </span>
              <button
                type="button"
                aria-label="关闭浮桥预览"
                onClick={() => setBridgePreview(null)}
                className="atlas-focus-ring flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-ink-secondary hover:bg-surface-parchment-alt hover:text-ink-primary"
              >
                ×
              </button>
            </div>
          )}

          {/* S05 重要时刻弹出式公告（内联归入顶部居中纵列，与 AI 行动药丸与其他提示严格不重叠） */}
          <BattleAnnouncementBanner
            onFocusNode={(nodeId) => rendererRef.current?.focusNode(nodeId, 1.15, 'manual')}
          />

          {/* 统一轻量 Toast（道具获取/触发、补给收获等，3.8s 自动淡出，可点 × 关闭） */}
          {activeToast && (
            <div
              role="status"
              className={`pointer-events-auto z-30 inline-flex items-center gap-2 rounded-full border py-1 pr-1.5 pl-3.5 text-caption shadow-(--shadow-hud) backdrop-blur-sm ${
                activeToast.tone === 'warning'
                  ? 'border-warning/80 bg-warning-soft/96 text-warning'
                  : activeToast.tone === 'danger'
                    ? 'border-danger/80 bg-danger-soft/96 text-danger'
                    : activeToast.tone === 'success'
                      ? 'border-success/75 bg-surface-parchment/96 text-success'
                      : 'border-border-bronze bg-surface-parchment/96 text-ink-primary'
              }`}
            >
              <span className="font-medium">{activeToast.message}</span>
              <button
                type="button"
                aria-label="关闭提示"
                onClick={() => dismissToast()}
                className="atlas-focus-ring flex h-6 w-6 cursor-pointer items-center justify-center rounded-full opacity-75 hover:bg-scrim-ink/10 hover:opacity-100"
              >
                ×
              </button>
            </div>
          )}

          {/* 错误提示 Toast */}
          {lastError && (
            <div
              role="alert"
              className="pointer-events-auto z-30 inline-flex items-center gap-2 rounded-full border border-danger bg-danger-soft py-1 pr-1.5 pl-3.5 text-caption text-danger shadow-(--shadow-hud)"
            >
              <span>{formatTemplate(ERROR_MESSAGE_TEMPLATES[lastError.code], lastError.params)}</span>
              <button
                type="button"
                aria-label="关闭错误提示"
                onClick={clearError}
                className="atlas-focus-ring flex h-6 w-6 cursor-pointer items-center justify-center rounded-full font-bold hover:bg-danger/15"
              >
                ×
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 右侧镜头控制条 S06 */}
      <CameraControlRail
        onFocusActive={() => rendererRef.current?.focusPlayer(gameState.activePlayerId, true)}
        onFitAll={() => rendererRef.current?.fitAll(true)}
        onZoomIn={() => rendererRef.current?.zoomBy(1.25)}
        onZoomOut={() => rendererRef.current?.zoomBy(0.8)}
        onOpenCompendium={toggleCompendium}
        hasUnseenCompendium={compendiumUnseenCount > 0}
      />

      {/* S15 局内/局外统一收藏图鉴与生涯战绩弹窗（单层互斥，不中断回合状态） */}
      <CompendiumModal
        isOpen={compendiumOpen}
        onClose={() => setCompendiumOpen(false)}
        balance={config.balance}
        handleEscapeKey={false}
        onRecordUpdated={refreshCompendiumUnseenCount}
      />

      {/* 新局前 3 回合非侵入式新手轻引导（无全屏遮罩，纵向避让底部主行动键，不阻塞地图与掷骰） */}
      {activeOnboardingHint &&
        !settingsOpen &&
        !compendiumOpen &&
        !activeDrawer &&
        !activePopover &&
        !targetingState &&
        !debtMapMode &&
        !estateMapMode &&
        !showHumanPending &&
        selectedNodeId === null && (
        <div
          role="status"
          aria-live="polite"
          style={{
            bottom: hasFloatingPrimaryAction
              ? 'calc(var(--safe-bottom, 0px) + 8.25rem)'
              : 'calc(var(--safe-bottom, 0px) + 5rem)',
          }}
          className="safe-pad-left safe-pad-right pointer-events-none fixed inset-x-0 z-20 flex justify-center px-3"
        >
          <div className="pointer-events-auto flex w-full max-w-xl flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/80 bg-surface-parchment/96 px-3.5 py-2 shadow-(--shadow-hud)">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <AtlasIcon id="relic_junction_compass" size={18} />
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-primary-deep">
                  {activeOnboardingHint.title}
                </div>
                <p className="text-caption text-ink-primary">{activeOnboardingHint.message}</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => dismissOnboardingHint(activeOnboardingHint.id)}
                className="atlas-focus-ring min-h-[44px] min-w-[44px] cursor-pointer rounded-lg border border-border-bronze bg-primary px-3 text-caption font-semibold text-ink-primary hover:bg-primary-hover"
              >
                知道了
              </button>
              <button
                type="button"
                onClick={() => setOnboardingHintsDisabled(true)}
                className="atlas-focus-ring min-h-[44px] min-w-[44px] cursor-pointer rounded-lg border border-border-hairline bg-surface-cloud px-3 text-caption text-ink-secondary hover:bg-surface-parchment-alt hover:text-ink-primary"
              >
                不再提示
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 顶层浮层（独立于顶栏容器，z-40 完整盖在右侧镜头条之上绝不被遮挡） */}
      {activePopover === 'stamps' && (
        <StampProgressPopover
          onFocusNode={(nodeId) => rendererRef.current?.focusNode(nodeId, 1.15, 'manual')}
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
          onFocusNode={(nodeId) => rendererRef.current?.focusNode(nodeId, 1.15, 'manual')}
        />
      )}

      {/* 底部居中详细地块信息介绍卡（普通浏览、地图抵债、地图领地出售完全复用同一张详情卡） */}
      {debtMapMode &&
      isCollapsiblePending &&
      pending?.kind === 'DEBT_LIQUIDATION' &&
      focusedDebtCandidate ? (
        <SelectedNodeCard
          elevated={false}
          overrideNodeId={focusedDebtCandidate.nodeId}
          onCloseOverride={() => setDebtDisposalFocusedNode(null)}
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
              setDebtDisposalFocusedNode(null);
            },
          }}
        />
      ) : estateMapMode && humanCanUseMarket && focusedEstateCandidate ? (
        <SelectedNodeCard
          elevated={false}
          overrideNodeId={focusedEstateCandidate.nodeId}
          onCloseOverride={() => setDebtDisposalFocusedNode(null)}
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
              setDebtDisposalFocusedNode(null);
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

      {/* 浮动主行动键：仅在需要玩家行动/展开决策/重开时悬浮于底栏正上方，AI回合与播演期彻底隐藏 */}
      {hasFloatingPrimaryAction && (
        <div className="safe-pad-bottom pointer-events-none fixed inset-x-0 bottom-[66px] z-20 flex justify-center px-3 md:bottom-[74px]">
          <div className="pointer-events-auto flex items-center gap-2">
            {isHumanTurn && !isPlaybackBusy && gameState.phase === 'PRE_ROLL_ACTION' && !pending && (
              <AtlasButton
                variant="primary"
                onClick={() => {
                  clearTransientUi();
                  dispatch({ type: 'ROLL_DICE', actorId: gameState.activePlayerId });
                }}
                className="h-11 rounded-full px-7 text-label font-semibold shadow-(--shadow-modal)"
              >
                掷骰行动
              </AtlasButton>
            )}
            {isHumanTurn && !isPlaybackBusy && gameState.phase === 'POST_ROLL_ACTION' && !pending && (
              <AtlasButton
                variant="primary"
                onClick={() => {
                  clearTransientUi();
                  dispatch({ type: 'END_TURN', actorId: gameState.activePlayerId });
                }}
                className="h-11 rounded-full px-7 text-label font-semibold shadow-(--shadow-modal)"
              >
                结束回合
              </AtlasButton>
            )}
            {showHumanPending && isCollapsiblePending && pendingCollapsed && !settingsOpen && !compendiumOpen && (
              <button
                type="button"
                onClick={expandPendingModal}
                className={`atlas-focus-ring h-11 cursor-pointer whitespace-nowrap rounded-full border-2 px-6 text-label font-semibold shadow-(--shadow-modal) transition-colors ${
                  pending?.kind === 'DEBT_LIQUIDATION'
                    ? 'border-danger bg-danger text-ink-inverse hover:opacity-90'
                    : 'border-border-bronze bg-primary text-ink-primary hover:bg-primary-hover'
                }`}
              >
                {pending?.kind === 'DEBT_LIQUIDATION' ? '展开抵债' : '展开决策'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* 底部纯对称 4 键工具栏（无常驻快捷键，道具数量以右上角红点角标提示，四键宽度严格均衡） */}
      {!shouldHideBottomDockForPending(showHumanPending ? (pending?.kind ?? null) : null) && (
      <footer className="safe-pad-bottom safe-pad-left safe-pad-right hud-dock-landscape-compact pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-2 pb-2 md:px-3 md:pb-3">
        <div className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-border-bronze/85 bg-surface-parchment/96 px-2 py-1.5 shadow-(--shadow-hud) sm:gap-1.5 sm:px-2.5">
          <button
            type="button"
            disabled={!humanCanUseMarket}
            aria-pressed={activeDrawer === 'items'}
            aria-label="打开道具与遗物"
            onClick={() => useUiStore.getState().toggleDrawer('items')}
            className={`atlas-focus-ring relative flex h-11 min-w-[54px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[10px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[82px] sm:flex-row sm:gap-1.5 sm:px-3.5 sm:text-label ${
              activeDrawer === 'items'
                ? 'bg-primary text-ink-primary shadow-(--shadow-tile)'
                : 'text-ink-primary enabled:hover:bg-surface-cloud/85'
            }`}
          >
            <AtlasIcon id="item_remote_dice" size={17} />
            <span>道具</span>
            {(human?.items.length ?? 0) > 0 && (
              <span
                aria-label={`拥有 ${human?.items.length ?? 0} 件道具`}
                className="font-numeric-badge pointer-events-none absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1 text-[10px] leading-none text-ink-inverse ring-2 ring-surface-parchment"
              >
                {human?.items.length ?? 0}
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={!humanCanUseMarket}
            aria-pressed={activeDrawer === 'market'}
            aria-label="打开浮空黑市"
            onClick={() => useUiStore.getState().toggleDrawer('market')}
            className={`atlas-focus-ring flex h-11 min-w-[54px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[10px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[82px] sm:flex-row sm:gap-1.5 sm:px-3.5 sm:text-label ${
              activeDrawer === 'market'
                ? 'bg-primary text-ink-primary shadow-(--shadow-tile)'
                : 'text-ink-primary enabled:hover:bg-surface-cloud/85'
            }`}
          >
            <AtlasIcon id="tile_market" size={17} />
            <span>黑市</span>
          </button>

          <button
            type="button"
            disabled={!humanCanUseMarket}
            aria-pressed={activeDrawer === 'estates'}
            aria-label="打开领地与抵押"
            onClick={() => useUiStore.getState().toggleDrawer('estates')}
            className={`atlas-focus-ring flex h-11 min-w-[54px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[10px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[82px] sm:flex-row sm:gap-1.5 sm:px-3.5 sm:text-label ${
              activeDrawer === 'estates'
                ? 'bg-primary text-ink-primary shadow-(--shadow-tile)'
                : 'text-ink-primary enabled:hover:bg-surface-cloud/85'
            }`}
          >
            <AtlasIcon id="building_lv2_manor" size={17} />
            <span>领地</span>
          </button>

          <button
            type="button"
            disabled={!humanCanUseMarket}
            aria-pressed={activeDrawer === 'talents'}
            aria-label="打开天赋与悬赏"
            onClick={() => useUiStore.getState().toggleDrawer('talents')}
            className={`atlas-focus-ring flex h-11 min-w-[54px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[10px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[82px] sm:flex-row sm:gap-1.5 sm:px-3.5 sm:text-label ${
              activeDrawer === 'talents'
                ? 'bg-primary text-ink-primary shadow-(--shadow-tile)'
                : 'text-ink-primary enabled:hover:bg-surface-cloud/85'
            }`}
          >
            <AtlasIcon id="relic_astral_prism" size={17} />
            <span>天赋</span>
          </button>
        </div>
      </footer>
      )}

      {activeDrawer === 'items' && humanCanUseMarket && <ItemsDrawer />}
      {activeDrawer === 'market' && humanCanUseMarket && <MarketDrawer />}
      {activeDrawer === 'estates' && humanCanUseMarket && (
        <EstatesDrawer
          onFocusNode={(nodeId) => rendererRef.current?.focusNode(nodeId, 1.15)}
          onEnterSellMode={() => {
            useUiStore.getState().closeDrawer();
            selectNode(null);
            setEstateMapMode(true);
          }}
        />
      )}
      {activeDrawer === 'talents' && humanCanUseMarket && <TalentsDrawer />}

      {/* S12 通用落点与关键抉择弹窗（支持一键收起查看地图与日志） */}
      {isCollapsiblePending && pending && pending.kind !== 'DEBT_LIQUIDATION' && !pendingCollapsed && (
        <div
          role="dialog"
          aria-modal="true"
          className="safe-pad-top safe-pad-bottom safe-pad-left safe-pad-right fixed inset-0 z-30 flex items-center justify-center bg-scrim-ink/55 p-4"
        >
          <div className="atlas-scrollbar max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-xl border border-border-bronze bg-surface-parchment p-5 shadow-(--shadow-modal)">
            <div className="mb-2 flex justify-end">
              <button
                type="button"
                onClick={() => setPendingCollapsed(true)}
                className="atlas-focus-ring min-h-[44px] min-w-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud px-3.5 text-caption font-medium text-ink-primary hover:bg-surface-parchment-alt"
              >
                收起
              </button>
            </div>
            {pending.kind === 'TILE_ACTION' && (() => {
              const actor = gameState.players[pending.playerId];
              const rt = gameState.nodes[pending.nodeId];
              const meta = config.map.nodes.find((n) => n.id === pending.nodeId);
              if (!actor || !rt || !meta) return null;
              const def = TERRAIN_DEFINITIONS[rt.terrain];
              const buyPrice = calculateBuyPrice(def.basePrice, rt.terrain, actor);
              const upCost = calculateUpgradeCost(def.basePrice, rt.level, actor, config);
              const buyoutCost = calculateBuyoutCost(def.basePrice, rt.level, actor, config);
              return (
                <>
                  <h2 className="text-heading">{meta.name}（{def.name}）</h2>
                  <div className="mt-4 flex flex-col gap-2">
                    {pending.actions.includes('BUY') && (
                      <button
                        type="button"
                        onClick={() => dispatch({ type: 'BUY_PROPERTY', actorId: pending.playerId, nodeId: pending.nodeId })}
                        className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary px-4 text-label text-ink-primary hover:bg-primary-hover"
                      >
                        购买领地（{buyPrice} 金币）
                      </button>
                    )}
                    {pending.actions.includes('FREE_UPGRADE') && upCost && (
                      <button
                        type="button"
                        onClick={() =>
                          dispatch({
                            type: 'UPGRADE_PROPERTY',
                            actorId: pending.playerId,
                            nodeId: pending.nodeId,
                            isRemote: false,
                          })
                        }
                        className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary px-4 text-label text-ink-primary hover:bg-primary-hover"
                      >
                        就地升级（{upCost.gold}金 / {upCost.timber}木 / {upCost.crystal}晶）
                      </button>
                    )}
                    {pending.actions.includes('HOSTILE_BUYOUT') && (
                      <button
                        type="button"
                        onClick={() => dispatch({ type: 'HOSTILE_BUYOUT', actorId: pending.playerId, nodeId: pending.nodeId })}
                        className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-danger px-4 text-label text-ink-inverse"
                      >
                        强买接管（{buyoutCost.gold}金 / {buyoutCost.crystal}晶）
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => dispatch({ type: 'SKIP_TILE_ACTION', actorId: pending.playerId })}
                      className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud px-4 text-label text-ink-primary"
                    >
                      跳过
                    </button>
                  </div>
                </>
              );
            })()}

            {pending.kind === 'SHIELD_CHOICE' && (
              <>
                <h2 className="text-heading text-danger">高额过路费：是否启用护盾？</h2>
                <p className="mt-2 text-body text-ink-secondary">
                  原价 {pending.rawToll} 金币；消耗 1 层护盾降至 {pending.shieldedToll} 金币。
                </p>
                <div className="mt-4 flex gap-2">
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'RESOLVE_SHIELD_CHOICE', actorId: pending.playerId, useShield: true })}
                    className="min-h-[44px] flex-1 cursor-pointer rounded-md border border-border-bronze bg-primary text-label"
                  >
                    使用护盾
                  </button>
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'RESOLVE_SHIELD_CHOICE', actorId: pending.playerId, useShield: false })}
                    className="min-h-[44px] flex-1 cursor-pointer rounded-md border border-border-bronze bg-surface-cloud text-label"
                  >
                    保留护盾全额支付
                  </button>
                </div>
              </>
            )}

            {pending.kind === 'PORTAL_CHOICE' && (
              <>
                <h2 className="text-heading">星界传送门</h2>
                <div className="mt-4 flex gap-2">
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'RESOLVE_PORTAL_CHOICE', actorId: pending.playerId, warp: true })}
                    className="min-h-[44px] flex-1 cursor-pointer rounded-md border border-border-bronze bg-primary text-label"
                  >
                    跃迁并领 +1 秘晶
                  </button>
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'RESOLVE_PORTAL_CHOICE', actorId: pending.playerId, warp: false })}
                    className="min-h-[44px] flex-1 cursor-pointer rounded-md border border-border-bronze bg-surface-cloud text-label"
                  >
                    留在本地
                  </button>
                </div>
              </>
            )}

            {pending.kind === 'FIRST_DISCOVERY_CHOICE' && (
              <>
                <h2 className="text-heading text-relic">首登秘境奖励（3 选 1）</h2>
                <div className="mt-4 flex flex-col gap-2">
                  <button type="button" onClick={() => dispatch({ type: 'RESOLVE_FIRST_DISCOVERY', actorId: pending.playerId, choice: 'GOLD' })} className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary text-label">+120 金币</button>
                  <button type="button" onClick={() => dispatch({ type: 'RESOLVE_FIRST_DISCOVERY', actorId: pending.playerId, choice: 'MATERIALS' })} className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud text-label">+2 建材 +1 秘晶</button>
                  <button type="button" onClick={() => dispatch({ type: 'RESOLVE_FIRST_DISCOVERY', actorId: pending.playerId, choice: 'ITEM' })} className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud text-label">+1 随机道具</button>
                </div>
              </>
            )}

            {pending.kind === 'BLACK_MARKET_STALL' && (
              (() => {
                const actor = gameState.players[pending.playerId];
                if (!actor) return null;
                const inventoryFull = actor.items.length >= MAX_INVENTORY_SIZE;
                const canUseBlindBox =
                  actor.cash < pending.blindBoxPrice || !inventoryFull;
                return (
                  <>
                    <h2 className="text-heading">浮空黑市走私摊</h2>
                    <p className="mt-1 text-caption text-ink-secondary">
                      {formatTemplate(APP_COPY.marketStallPurchaseLimit, {
                        limit: config.balance.market.stallPurchaseLimit,
                      })}
                    </p>
                    <div className="mt-4 flex flex-col gap-2">
                      {pending.offerItemIds.map((itemId, index) => {
                        const item = ITEM_DEFINITIONS[itemId];
                        const price = getBlackMarketStallItemPrice(itemId, actor, config);
                        const shortfall = Math.max(0, price - actor.cash);
                        const disabled = inventoryFull || shortfall > 0;
                        return (
                          <button
                            key={itemId}
                            type="button"
                            disabled={disabled}
                            onClick={() =>
                              dispatch({
                                type: 'RESOLVE_BLACK_MARKET_STALL',
                                actorId: pending.playerId,
                                action: { kind: 'BUY_OFFER', index },
                              })
                            }
                            className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud p-3 text-left text-label text-ink-primary enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <span className="flex items-center justify-between gap-2">
                              <span className="text-title">{item.name}</span>
                              <span className="font-numeric-badge">
                                {price} 金币
                                {price < item.marketPrice
                                  ? `（VIP ${Math.round(config.balance.blackMarketVipDiscountFactor * 10)}折）`
                                  : ''}
                              </span>
                            </span>
                            <span className="mt-1 block text-caption text-ink-secondary">
                              {item.description}
                            </span>
                            {disabled && (
                              <span className="font-numeric-badge mt-1 block text-caption text-danger">
                                {inventoryFull
                                  ? `行囊已满（${actor.items.length}/${MAX_INVENTORY_SIZE}）`
                                  : `金币不足，还差 ${shortfall}`}
                              </span>
                            )}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        disabled={!canUseBlindBox}
                        onClick={() =>
                          dispatch({
                            type: 'RESOLVE_BLACK_MARKET_STALL',
                            actorId: pending.playerId,
                            action: { kind: 'BLIND_BOX' },
                          })
                        }
                        className="atlas-focus-ring font-numeric-badge min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary px-3 text-label text-ink-primary enabled:hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-parchment-deep disabled:text-ink-muted"
                      >
                        盲盒（{pending.blindBoxPrice} 金币）
                        {actor.cash < pending.blindBoxPrice && (
                          <>
                            {' · '}
                            {formatTemplate(APP_COPY.marketBlindBoxFallback, {
                              timber: config.balance.market.blindBoxFallbackTimber,
                            })}
                          </>
                        )}
                      </button>
                      {!canUseBlindBox && (
                        <p className="text-caption text-danger">
                          行囊已满，无法再抽取道具。
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          dispatch({
                            type: 'RESOLVE_BLACK_MARKET_STALL',
                            actorId: pending.playerId,
                            action: { kind: 'SKIP' },
                          })
                        }
                        className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud text-label"
                      >
                        离开
                      </button>
                    </div>
                  </>
                );
              })()
            )}

            {pending.kind === 'TERRAFORM_CHOICE' && (() => {
              const rt = gameState.nodes[pending.nodeId];
              const meta = config.map.nodes.find((n) => n.id === pending.nodeId);
              if (!rt || !meta) return null;
              return (
                <>
                  <h2 className="text-heading">地貌重塑 · {meta.name}</h2>
                  <p className="mt-2 text-body text-ink-secondary">{APP_COPY.terraformPrompt}</p>
                  <div className="mt-4 grid grid-cols-2 gap-2">
                    {TERRAFORM_TARGET_TERRAINS.map((terrainId) => {
                      const def = TERRAIN_DEFINITIONS[terrainId];
                      const isSame = rt.terrain === terrainId;
                      return (
                        <button
                          key={terrainId}
                          type="button"
                          disabled={isSame}
                          onClick={() =>
                            dispatch({
                              type: 'RESOLVE_TERRAFORM_CHOICE',
                              actorId: pending.playerId,
                              terrain: terrainId,
                            })
                          }
                          className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud p-3 text-left text-label text-ink-primary enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <span className="block text-title">{def.name}</span>
                          <span className="font-numeric-badge mt-1 block text-caption text-ink-secondary">
                            基础过路费 {def.baseToll}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              );
            })()}

            {pending.kind === 'ROBOT_DUEL' && (() => {
              const rt = gameState.nodes[pending.nodeId];
              const meta = config.map.nodes.find((n) => n.id === pending.nodeId);
              const pool = rt?.rpsRobotPool ?? 0;
              return (
                <>
                  <h2 className="text-heading text-danger">
                    自动猜拳机器人 · {meta?.name ?? pending.nodeId}
                  </h2>
                  <p className="mt-2 text-body text-ink-secondary">
                    {formatTemplate(APP_COPY.robotDuelPrompt, { pool })}
                  </p>
                  <p className="mt-1 text-caption text-ink-secondary">
                    胜：摧毁机器人并独吞{' '}
                    <span className="font-numeric-badge text-primary-deep">{pool}</span> 金币；
                    负（含平局）：强制反向并缴{' '}
                    <span className="font-numeric-badge text-danger">
                      {config.balance.rpsRobotPenaltyGold}
                    </span>{' '}
                    金币入奖池。
                  </p>
                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() =>
                        dispatch({
                          type: 'RESOLVE_ROBOT_DUEL',
                          actorId: pending.playerId,
                        })
                      }
                      className="atlas-focus-ring min-h-[44px] w-full cursor-pointer rounded-md border border-border-bronze bg-primary px-4 text-label text-ink-primary hover:bg-primary-hover"
                    >
                      投掷 1d6 决斗
                    </button>
                  </div>
                </>
              );
            })()}

            {pending.kind === 'ITEM_OVERFLOW_CHOICE' && (() => {
              const actor = gameState.players[pending.playerId];
              const incomingDef = ITEM_DEFINITIONS[pending.incomingItemId];
              if (!actor) return null;
              return (
                <>
                  <h2 className="text-heading">行囊已满 · 选择替换或弃置</h2>
                  <p className="mt-2 text-body text-ink-secondary">
                    {formatTemplate(APP_COPY.itemOverflowPrompt, {
                      limit: MAX_INVENTORY_SIZE,
                      name: incomingDef.name,
                      gold: FULL_INVENTORY_FALLBACK_GOLD,
                    })}
                  </p>
                  <div className="mt-3 grid max-h-56 grid-cols-2 gap-2 overflow-y-auto">
                    {actor.items.map((itemId, index) => (
                      <button
                        key={`${itemId}-${index}`}
                        type="button"
                        onClick={() =>
                          dispatch({
                            type: 'RESOLVE_ITEM_OVERFLOW',
                            actorId: pending.playerId,
                            replaceIndex: index,
                          })
                        }
                        className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud px-3 py-2 text-left text-caption text-ink-primary hover:bg-surface-parchment-alt"
                      >
                        替换 #{index + 1}：{ITEM_DEFINITIONS[itemId].name}
                      </button>
                    ))}
                  </div>
                  <div className="mt-3">
                    <button
                      type="button"
                      onClick={() =>
                        dispatch({
                          type: 'RESOLVE_ITEM_OVERFLOW',
                          actorId: pending.playerId,
                          replaceIndex: null,
                        })
                      }
                      className="atlas-focus-ring font-numeric-badge min-h-[44px] w-full cursor-pointer rounded-md border border-border-bronze bg-surface-cloud px-4 text-label text-ink-primary hover:bg-surface-parchment-alt"
                    >
                      弃置「{incomingDef.name}」并折现 +{FULL_INVENTORY_FALLBACK_GOLD} 金币
                    </button>
                  </div>
                </>
              );
            })()}

            {pending.kind === 'LV4_EVOLUTION' && (() => {
              const actor = gameState.players[pending.playerId];
              const rt = gameState.nodes[pending.nodeId];
              const meta = config.map.nodes.find((n) => n.id === pending.nodeId);
              if (!actor || !rt || !meta) return null;
              const cost = calculateUpgradeCost(
                TERRAIN_DEFINITIONS[rt.terrain].basePrice,
                3,
                actor,
                config,
              );
              if (!cost) return null;
              return (
                <>
                  <h2 className="text-heading text-ink-primary">
                    {formatTemplate(APP_COPY.lv4EvolutionTitle, { name: meta.name })}
                  </h2>
                  <p className="font-numeric-badge mt-1 text-caption text-ink-secondary">
                    {formatTemplate(APP_COPY.lv4EvolutionSubtitle, {
                      gold: cost.gold,
                      timber: cost.timber,
                      crystal: cost.crystal,
                    })}
                  </p>
                  <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() =>
                        dispatch({
                          type: 'RESOLVE_LV4_EVOLUTION',
                          actorId: pending.playerId,
                          branch: 'fortress',
                        })
                      }
                      className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-lg border border-danger bg-surface-cloud p-3 text-left hover:bg-surface-parchment-alt"
                    >
                      <span className="block text-title text-danger">虹吸收税要塞</span>
                      <span className="font-numeric-badge mt-1 block text-caption text-ink-secondary">
                        过路费修正 +{Math.round(config.balance.fortressTollBonus * 100)}% · 产出{' '}
                        {FORTRESS_YIELD_MULTIPLIER.toFixed(2)}× · 敌踩存活掠夺{' '}
                        {config.balance.fortressSiphonCrystal} 秘晶（或{' '}
                        {config.balance.fortressSiphonTimberFallback} 建材）· 相邻己方地过路费 +
                        {Math.round(config.balance.adjacentFortressTollBonus * 100)}%
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        dispatch({
                          type: 'RESOLVE_LV4_EVOLUTION',
                          actorId: pending.playerId,
                          branch: 'wonder',
                        })
                      }
                      className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-lg border border-border-bronze bg-surface-cloud p-3 text-left hover:bg-surface-parchment-alt"
                    >
                      <span className="block text-title text-primary-deep">永动囤积奇观</span>
                      <span className="font-numeric-badge mt-1 block text-caption text-ink-secondary">
                        产出 {WONDER_YIELD_MULTIPLIER.toFixed(2)}× · 过路费 +
                        {Math.round(config.balance.wonderTollBonus * 100)}% · 建材 +1（限{' '}
                        {MAX_TIMBER_OUTPUT_BASE}）· 秘晶 +1（限 {MAX_CRYSTAL_OUTPUT_BASE}）· 每{' '}
                        {config.balance.periodicRewardIntervalTurns} 回合赠 1 随机道具
                      </span>
                    </button>
                  </div>
                  <div className="mt-3">
                    <button
                      type="button"
                      onClick={() =>
                        dispatch({
                          type: 'RESOLVE_LV4_EVOLUTION',
                          actorId: pending.playerId,
                          cancel: true,
                        })
                      }
                      className="atlas-focus-ring min-h-[44px] w-full cursor-pointer rounded-md border border-border-hairline bg-surface-cloud px-4 text-label text-ink-secondary hover:text-ink-primary"
                    >
                      {pending.isRemote ? '暂不进化（退还远程敕建卷）' : '暂不进化（不消耗资源）'}
                    </button>
                  </div>
                </>
              );
            })()}

            {pending.kind === 'MYSTERY_CHOICE' && (
              (() => {
                const event = MYSTERY_EVENTS[pending.eventId];
                if (!event) {
                  return <p className="text-body text-danger">奇遇事件数据缺失。</p>;
                }
                return (
                  <>
                    <h2 className="text-heading text-relic">{event.title}</h2>
                    <p className="mt-2 text-body text-ink-secondary">{event.description}</p>
                    <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                      {(['SAFE', 'RISKY'] as const).map((choice) => (
                        <button
                          key={choice}
                          type="button"
                          onClick={() =>
                            dispatch({
                              type: 'RESOLVE_MYSTERY_CHOICE',
                              actorId: pending.playerId,
                              choice,
                            })
                          }
                          className="atlas-focus-ring min-h-[44px] flex-1 cursor-pointer rounded-md border border-border-bronze bg-surface-cloud p-3 text-left text-label text-ink-primary hover:bg-surface-parchment-alt"
                        >
                          <span className="block text-title">
                            {event.choices[choice].label}
                          </span>
                          <span className="mt-1 block text-caption text-ink-secondary">
                            {describeMysteryChoice(pending.eventId, choice)}
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                );
              })()
            )}
          </div>
        </div>
      )}

      {/* S14 紧凑恒定结构债务赎身面板（每步操作即时结算并同步左上角现金，零高度跳动） */}
      {isCollapsiblePending && pending?.kind === 'DEBT_LIQUIDATION' && debtPreview && !pendingCollapsed && !debtMapMode && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="债务赎身面板"
          className="safe-pad-top safe-pad-bottom safe-pad-left safe-pad-right fixed inset-0 z-30 flex items-center justify-center bg-scrim-ink/55 p-4"
        >
          <div className="w-full max-w-md rounded-xl border-2 border-danger bg-surface-parchment p-4 shadow-(--shadow-modal)">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2.5">
                <h2 className="text-heading text-danger">债务赎身</h2>
                <span className="font-numeric-badge text-caption text-ink-secondary">
                  应付 <strong className="text-ink-primary">{pending.amountDue.toLocaleString('en-US')}</strong>
                </span>
                <span
                  className={`font-numeric-badge text-caption font-semibold ${
                    debtPreview.shortfall > 0 ? 'text-danger' : 'text-success'
                  }`}
                >
                  {debtPreview.shortfall > 0
                    ? `缺口 ${debtPreview.shortfall.toLocaleString('en-US')}`
                    : '已凑足'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {!debtPreview.canDeclareBankrupt && debtPreview.shortfall > 0 && (
                  <button
                    type="button"
                    onClick={handleAutoFillDebt}
                    className="atlas-focus-ring h-8 cursor-pointer rounded-lg border border-border-bronze bg-primary px-2.5 text-caption font-semibold text-ink-primary hover:bg-primary-hover"
                  >
                    一键凑齐
                  </button>
                )}
                <button
                  type="button"
                  aria-label="收起债务面板"
                  onClick={() => setPendingCollapsed(true)}
                  className="atlas-focus-ring flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-border-hairline bg-surface-cloud text-label text-ink-secondary hover:bg-surface-parchment-alt hover:text-ink-primary"
                >
                  ×
                </button>
              </div>
            </div>

            <div className="mt-3 space-y-2">
              {/* 即时抛售建材 */}
              <div className="flex items-center justify-between gap-2 rounded-lg border border-border-hairline bg-surface-cloud px-3 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <AtlasIcon id="badge_timber" size={16} />
                  <div className="min-w-0">
                    <div className="text-label text-ink-primary">建材</div>
                    <div className="font-numeric-badge text-[11px] text-ink-secondary">
                      单价 {gameState.marketPrices.timber} · 余 {debtPreview.debtor.timber}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={debtPreview.debtor.timber <= 0}
                    onClick={() =>
                      dispatch({
                        type: 'LIQUIDATE_RESOURCE',
                        actorId: pending.playerId,
                        resource: 'timber',
                        quantity: 1,
                      })
                    }
                    className="atlas-focus-ring font-numeric-badge h-9 cursor-pointer rounded-lg border border-border-bronze bg-surface-parchment px-2.5 text-caption font-medium text-ink-primary enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    卖 1 (+{gameState.marketPrices.timber})
                  </button>
                  <button
                    type="button"
                    disabled={debtPreview.debtor.timber <= 0}
                    onClick={() =>
                      dispatch({
                        type: 'LIQUIDATE_RESOURCE',
                        actorId: pending.playerId,
                        resource: 'timber',
                        quantity: debtPreview.debtor.timber,
                      })
                    }
                    className="atlas-focus-ring h-9 cursor-pointer rounded-lg border border-border-hairline bg-surface-parchment px-2.5 text-caption font-medium text-ink-primary enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    全卖
                  </button>
                </div>
              </div>

              {/* 即时抛售秘晶 */}
              <div className="flex items-center justify-between gap-2 rounded-lg border border-border-hairline bg-surface-cloud px-3 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <AtlasIcon id="badge_crystal" size={16} />
                  <div className="min-w-0">
                    <div className="text-label text-ink-primary">秘晶</div>
                    <div className="font-numeric-badge text-[11px] text-ink-secondary">
                      单价 {gameState.marketPrices.crystal} · 余 {debtPreview.debtor.crystal}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={debtPreview.debtor.crystal <= 0}
                    onClick={() =>
                      dispatch({
                        type: 'LIQUIDATE_RESOURCE',
                        actorId: pending.playerId,
                        resource: 'crystal',
                        quantity: 1,
                      })
                    }
                    className="atlas-focus-ring font-numeric-badge h-9 cursor-pointer rounded-lg border border-border-bronze bg-surface-parchment px-2.5 text-caption font-medium text-ink-primary enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    卖 1 (+{gameState.marketPrices.crystal})
                  </button>
                  <button
                    type="button"
                    disabled={debtPreview.debtor.crystal <= 0}
                    onClick={() =>
                      dispatch({
                        type: 'LIQUIDATE_RESOURCE',
                        actorId: pending.playerId,
                        resource: 'crystal',
                        quantity: debtPreview.debtor.crystal,
                      })
                    }
                    className="atlas-focus-ring h-9 cursor-pointer rounded-lg border border-border-hairline bg-surface-parchment px-2.5 text-caption font-medium text-ink-primary enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    全卖
                  </button>
                </div>
              </div>

              {/* 领地资产处置行（恒定常驻，0 块地皮时置灰不可点，绝不改变弹窗高度） */}
              <div className="flex items-center justify-between gap-2 rounded-lg border border-border-hairline bg-surface-cloud px-3 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <AtlasIcon id="building_lv2_manor" size={16} />
                  <div className="min-w-0">
                    <div className="text-label text-ink-primary">领地处置</div>
                    <div className="font-numeric-badge text-[11px] text-ink-secondary">
                      {debtPreview.ownedCandidates.length > 0
                        ? `共 ${debtPreview.ownedCandidates.length} 块 · 点击地图地块抵押或抛售`
                        : '暂无可处置领地'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={debtPreview.ownedCandidates.length === 0}
                  onClick={() => {
                    selectNode(null);
                    setPendingCollapsed(false);
                    setDebtMapMode(true);
                  }}
                  className="atlas-focus-ring h-9 shrink-0 cursor-pointer rounded-lg border border-border-bronze bg-primary px-3 text-caption font-semibold text-ink-primary enabled:hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-parchment-deep disabled:text-ink-muted"
                >
                  地图选地
                </button>
              </div>
            </div>

            <div className="mt-3.5 flex gap-2">
              <button
                type="button"
                disabled={debtPreview.shortfall > 0}
                onClick={() =>
                  dispatch({
                    type: 'RESOLVE_DEBT',
                    actorId: pending.playerId,
                    sellTimber: 0,
                    sellCrystal: 0,
                    mortgageNodeIds: [],
                    sellNodeIds: [],
                  })
                }
                className="atlas-focus-ring font-numeric-badge min-h-[42px] flex-1 cursor-pointer rounded-lg border border-border-bronze bg-success text-label text-ink-inverse disabled:cursor-not-allowed disabled:bg-surface-parchment-deep disabled:text-ink-muted"
              >
                {debtPreview.shortfall > 0
                  ? `仍差 ${debtPreview.shortfall.toLocaleString('en-US')}`
                  : `支付清偿 ${pending.amountDue.toLocaleString('en-US')}`}
              </button>
              <AtlasButton
                variant="danger"
                disabled={!debtPreview.canDeclareBankrupt}
                holdToConfirmMs={debtPreview.canDeclareBankrupt ? IRREVERSIBLE_HOLD_MS : undefined}
                holdHint="长按 0.8 秒确认宣告破产"
                className="min-h-[42px]"
                onClick={() =>
                  dispatch({
                    type: 'RESOLVE_DEBT',
                    actorId: pending.playerId,
                    sellTimber: 0,
                    sellCrystal: 0,
                    mortgageNodeIds: [],
                    sellNodeIds: [],
                    declareBankrupt: true,
                  })
                }
              >
                {debtPreview.canDeclareBankrupt ? '宣告破产' : '仍可偿债'}
              </AtlasButton>
            </div>
          </div>
        </div>
      )}

      {/* S16 紧凑一屏式系统设置面板（720p/800p 零滚动，状态徽章左置于曲名避免长度抖动） */}
      {settingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="系统设置"
          className="safe-pad-top safe-pad-bottom safe-pad-left safe-pad-right fixed inset-0 z-50 flex items-center justify-center bg-scrim-ink/55 p-4"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) {
              setSettingsOpen(false);
            }
          }}
        >
          <div className="atlas-scrollbar max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-xl border border-border-bronze bg-surface-parchment p-4 shadow-(--shadow-modal)">
            <div className="flex items-center justify-between border-b border-border-hairline pb-2.5">
              <h2 className="text-heading text-ink-primary">航海日志设置</h2>
              <button
                type="button"
                aria-label="关闭设置"
                onClick={() => setSettingsOpen(false)}
                className="atlas-focus-ring flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-border-hairline bg-surface-cloud text-label text-ink-secondary hover:bg-surface-parchment-alt hover:text-ink-primary"
              >
                ×
              </button>
            </div>

            <div className="mt-3 space-y-2.5 text-body text-ink-secondary">
              <div className="space-y-2.5 rounded-xl border border-border-hairline bg-surface-cloud p-3">
                {/* 状态标签在曲名左侧，避免曲名长短变化导致标签左右跳动 */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        audioSnap.muted
                          ? 'bg-danger-soft text-danger'
                          : audioSnap.isBgmPlaying
                            ? 'bg-success-soft text-success'
                            : audioSnap.isBgmLoading
                              ? 'bg-warning-soft text-warning'
                              : 'bg-surface-parchment-alt text-ink-secondary'
                      }`}
                    >
                      {audioSnap.muted
                        ? '已静音'
                        : audioSnap.bgmPaused
                          ? '已暂停'
                          : audioSnap.isBgmPlaying
                            ? '播放中'
                            : audioSnap.isBgmLoading
                              ? '加载中'
                              : '待播放'}
                    </span>
                    <p className="min-w-0 flex-1 truncate text-label text-ink-primary">
                      {audioSnap.currentTrack?.title ?? 'None'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => sharedAudioManager.toggleOrderMode()}
                    className="atlas-focus-ring h-8 shrink-0 cursor-pointer rounded-lg border border-border-hairline bg-surface-parchment px-2.5 text-caption text-ink-primary hover:bg-surface-parchment-alt"
                  >
                    {audioSnap.orderMode === 'shuffle' ? '随机轮播' : '顺序轮播'}
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  <AtlasButton
                    variant="secondary"
                    className="h-9 min-h-[36px] px-2 text-caption"
                    onClick={() => sharedAudioManager.prevTrack()}
                  >
                    上一首
                  </AtlasButton>
                  <AtlasButton
                    variant={
                      audioSnap.bgmPaused || (!audioSnap.isBgmPlaying && !audioSnap.isBgmLoading)
                        ? 'primary'
                        : 'secondary'
                    }
                    className="h-9 min-h-[36px] px-2 text-caption"
                    onClick={() => sharedAudioManager.toggleBgmPause()}
                  >
                    {audioSnap.bgmPaused || (!audioSnap.isBgmPlaying && !audioSnap.isBgmLoading)
                      ? '播放'
                      : '暂停'}
                  </AtlasButton>
                  <AtlasButton
                    variant="secondary"
                    className="h-9 min-h-[36px] px-2 text-caption"
                    onClick={() => sharedAudioManager.nextTrack()}
                  >
                    下一首
                  </AtlasButton>
                  <AtlasButton
                    variant={audioSnap.muted ? 'danger' : 'secondary'}
                    className="h-9 min-h-[36px] px-2 text-caption"
                    onClick={() => sharedAudioManager.toggleMute()}
                  >
                    {audioSnap.muted ? '取消静音' : '全局静音'}
                  </AtlasButton>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-0.5">
                  <label className="flex flex-col gap-1 text-caption">
                    <span className="flex justify-between tabular-nums">
                      <span>BGM 音量</span>
                      <span>{Math.round(audioSnap.bgmVolume * 100)}%</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(audioSnap.bgmVolume * 100)}
                      onChange={(e) => sharedAudioManager.setBgmVolume(Number(e.target.value) / 100)}
                      className="h-7 accent-primary"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-caption">
                    <span className="flex justify-between tabular-nums">
                      <span>SFX 音量</span>
                      <span>{Math.round(audioSnap.sfxVolume * 100)}%</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(audioSnap.sfxVolume * 100)}
                      onChange={(e) => sharedAudioManager.setSfxVolume(Number(e.target.value) / 100)}
                      className="h-7 accent-primary"
                    />
                  </label>
                </div>

                {audioSnap.autoplayBlocked && (
                  <p className="text-[11px] text-warning">
                    浏览器已拦截自动播放，点击页面任意位置即可平滑开启 BGM。
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="flex items-center justify-between gap-2 rounded-lg border border-border-hairline bg-surface-cloud px-3 py-2">
                  <span className="text-label text-ink-primary">画布主题</span>
                  <button
                    type="button"
                    onClick={toggleBoardTheme}
                    className="atlas-focus-ring h-9 cursor-pointer rounded-md border border-border-bronze bg-surface-parchment px-2.5 text-caption font-semibold text-primary-deep hover:bg-surface-parchment-alt"
                  >
                    {boardTheme === 'astral' ? '星海星象仪' : '古卷云海'}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-lg border border-border-hairline bg-surface-cloud px-3 py-2">
                  <span className="text-label text-ink-primary">减少动态</span>
                  <button
                    type="button"
                    onClick={() => {
                      const next =
                        reducedMotionOverride === null
                          ? true
                          : reducedMotionOverride === true
                            ? false
                            : null;
                      setReducedMotionOverride(next);
                    }}
                    className="atlas-focus-ring h-9 cursor-pointer rounded-md border border-border-bronze bg-surface-parchment px-2.5 text-caption text-ink-primary hover:bg-surface-parchment-alt"
                  >
                    {reducedMotionOverride === null
                      ? '跟随系统'
                      : reducedMotionOverride
                        ? '已开启'
                        : '已关闭'}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-border-hairline bg-surface-cloud px-3 py-2">
                <div>
                  <div className="text-label text-ink-primary">新手引导提示</div>
                  <div className="text-[11px] text-ink-secondary">
                    {!onboardingHintsDisabled && dismissedHintIds.length >= ONBOARDING_HINTS.length
                      ? '前 3 回合引导已全部阅毕，可点「重置」再次显示'
                      : '新局前 3 回合浮现非阻塞规则点拨'}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {!onboardingHintsDisabled && dismissedHintIds.length > 0 && (
                    <button
                      type="button"
                      onClick={resetOnboardingHints}
                      className="atlas-focus-ring min-h-[44px] min-w-[44px] shrink-0 cursor-pointer rounded-md border border-border-hairline bg-surface-parchment px-3 text-caption text-ink-secondary hover:bg-surface-parchment-alt hover:text-ink-primary"
                    >
                      重置
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (onboardingHintsDisabled) {
                        resetOnboardingHints();
                      } else {
                        setOnboardingHintsDisabled(true);
                      }
                    }}
                    className="atlas-focus-ring min-h-[44px] min-w-[44px] shrink-0 cursor-pointer rounded-md border border-border-bronze bg-surface-parchment px-3 text-caption text-ink-primary hover:bg-surface-parchment-alt"
                  >
                    {onboardingHintsDisabled ? '已关闭' : '已开启'}
                  </button>
                </div>
              </div>

              {transportMode === 'remote' && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-border-hairline bg-surface-cloud px-3 py-2">
                  <div>
                    <div className="text-label text-ink-primary">联机快捷短语</div>
                    <div className="text-[11px] text-ink-secondary">
                      隐藏后不再展示好友发送的预设桌游短语气泡
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setHideRemoteEmotes(!hideRemoteEmotes)}
                    className="atlas-focus-ring min-h-[44px] min-w-[44px] shrink-0 cursor-pointer rounded-md border border-border-bronze bg-surface-parchment px-3 text-caption text-ink-primary hover:bg-surface-parchment-alt"
                  >
                    {hideRemoteEmotes ? '已隐藏' : '已开启'}
                  </button>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 pt-1">
                <AtlasButton
                  variant="secondary"
                  className="min-h-[44px] w-full px-2 text-caption"
                  onClick={handleReturnToLobby}
                >
                  返回大厅
                </AtlasButton>
                <AtlasButton
                  variant="danger"
                  disabled={!canSurrender}
                  holdToConfirmMs={IRREVERSIBLE_HOLD_MS}
                  holdHint={
                    transportMode === 'remote'
                      ? '长按 0.8 秒确认主动认输并离开好友房间'
                      : '长按 0.8 秒确认主动认输并结算战绩'
                  }
                  className="min-h-[44px] w-full px-2 text-caption"
                  onClick={handleSurrender}
                >
                  {transportMode === 'remote' ? '认输退房' : '主动认输'}
                </AtlasButton>
                <AtlasButton
                  variant="danger"
                  disabled={transportMode === 'remote'}
                  holdToConfirmMs={IRREVERSIBLE_HOLD_MS}
                  holdHint="长按 0.8 秒确认重开对局"
                  className="min-h-[44px] w-full px-2 text-caption"
                  onClick={() => {
                    setSettingsOpen(false);
                    restartGame();
                  }}
                >
                  重开对局
                </AtlasButton>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* S17 胜负结算 / 无尽模式过渡 / 主动认输弹窗 */}
      {isRunEndedModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="胜负结算"
          className="safe-pad-top safe-pad-bottom safe-pad-left safe-pad-right fixed inset-0 z-50 flex items-center justify-center bg-scrim-ink/55 p-4"
        >
          <div className="atlas-scrollbar max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border-2 border-primary bg-surface-parchment p-6 text-center shadow-(--shadow-modal)">
            {(() => {
              const isVictoryPrompt =
                showHumanPending && pending?.kind === 'VICTORY_PROMPT';
              const humanId = human?.id ?? localPlayerId;
              const resolvedEnd =
                runEndSummary ?? resolveRunEndFromHydratedState(gameState, localPlayerId);

              const title = isVictoryPrompt
                ? pending.winnerId === humanId
                  ? pending.reason === 'CASH_GOAL'
                    ? '净现金达标胜利'
                    : '群岛清场胜利'
                  : '对手达成霸权'
                : resolvedEnd?.kind === 'SURRENDER'
                  ? '航程主动中止'
                  : resolvedEnd?.kind === 'CASH_GOAL_WIN'
                    ? '净现金达标 · 航程凯旋'
                    : resolvedEnd?.kind === 'ELIMINATION_WIN'
                      ? '群岛清场 · 航程凯旋'
                      : resolvedEnd?.kind === 'AI_VICTORY'
                        ? '对手达成霸权'
                        : '资金链断裂 · 战败';

              const subtitle = isVictoryPrompt
                ? `胜者：${gameState.players[pending.winnerId]?.name ?? pending.winnerId}`
                : resolvedEnd?.kind === 'SURRENDER'
                  ? resolvedEnd.runOrigin === 'remote'
                    ? `于第 ${resolvedEnd.turn} 回合主动认输并离开好友房间，本局图鉴进度已同步。`
                    : `于第 ${resolvedEnd.turn} 回合主动认输，本局图鉴与生涯纪录已保存。`
                  : resolvedEnd?.kind === 'CASH_GOAL_WIN' || resolvedEnd?.kind === 'ELIMINATION_WIN'
                    ? resolvedEnd.winnerForfeitedDuringPrompt
                      ? `原胜出方在结算阶段主动退出房间，你作为最后存活领主于第 ${resolvedEnd.turn} 回合获胜！`
                      : `胜者：${resolvedEnd.winnerName ?? human?.name ?? '领主'} · 于第 ${resolvedEnd.turn} 回合圆满完赛，生涯战绩已铭刻。`
                    : resolvedEnd?.kind === 'AI_VICTORY'
                      ? `胜者：${resolvedEnd.winnerName ?? '对手'} · 于第 ${resolvedEnd.turn} 回合结束本局远征，本局图鉴与纪录已保存。`
                      : `于第 ${resolvedEnd?.turn ?? gameState.turn} 回合破产离场，本局图鉴与纪录已保存。`;

              const reportTurn = isVictoryPrompt
                ? gameState.turn
                : (resolvedEnd?.turn ?? gameState.turn);
              const reportCash = isVictoryPrompt
                ? (human?.cash ?? 0)
                : (resolvedEnd?.humanCash ?? human?.cash ?? 0);
              const reportNewUnlocks = isVictoryPrompt
                ? sessionNewUnlockCount
                : (resolvedEnd?.sessionNewUnlocks ?? sessionNewUnlockCount);

              return (
                <>
                  <h2 className="text-display text-primary-deep">{title}</h2>
                  <p className="mt-2 text-body text-ink-secondary">{subtitle}</p>

                  <div className="mt-4 grid grid-cols-3 gap-2">
                    <div className="rounded-xl border border-border-hairline bg-surface-cloud p-2.5">
                      <div className="text-[11px] text-ink-secondary">结算回合</div>
                      <div className="font-numeric-hud mt-0.5 text-ink-primary">R{reportTurn}</div>
                    </div>
                    <div className="rounded-xl border border-border-hairline bg-surface-cloud p-2.5">
                      <div className="text-[11px] text-ink-secondary">当前净现金</div>
                      <div className="font-numeric-hud mt-0.5 text-primary-deep">
                        {reportCash.toLocaleString('en-US')}
                      </div>
                    </div>
                    <div className="rounded-xl border border-border-hairline bg-surface-cloud p-2.5">
                      <div className="text-[11px] text-ink-secondary">新收录图鉴</div>
                      <div className="font-numeric-hud mt-0.5 text-success">
                        +{reportNewUnlocks}
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 flex flex-col gap-2">
                    {isVictoryPrompt && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            dispatch({
                              type: 'RESOLVE_VICTORY_PROMPT',
                              actorId: human?.id ?? gameState.activePlayerId,
                              enterEndless: false,
                            })
                          }
                          className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary text-label text-ink-primary hover:bg-primary-hover"
                        >
                          宣告结算并结案
                        </button>
                        {pending.winnerId === humanId && pending.reason === 'CASH_GOAL' && (
                          <button
                            type="button"
                            onClick={() =>
                              dispatch({
                                type: 'RESOLVE_VICTORY_PROMPT',
                                actorId: human?.id ?? gameState.activePlayerId,
                                enterEndless: true,
                              })
                            }
                            className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud text-label text-ink-primary hover:bg-surface-parchment-alt"
                          >
                            无缝转入无尽囤积模式
                          </button>
                        )}
                      </>
                    )}
                    {!isVictoryPrompt &&
                      transportMode === 'local' &&
                      resolvedEnd?.runOrigin !== 'remote' && (
                        <button
                          type="button"
                          onClick={restartGame}
                          className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary text-label text-ink-primary hover:bg-primary-hover"
                        >
                          再来一局
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={handleReturnToLobby}
                      className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-parchment-alt text-label text-ink-primary hover:bg-surface-cloud"
                    >
                      返回大厅
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
