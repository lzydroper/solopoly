import { useEffect, useMemo, useRef, useState } from 'react';
import { getStampIconId, getWeatherIconId } from '../assets/svg/index.ts';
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
  ITEM_DEFINITIONS,
  MYSTERY_EVENTS,
  OUTER_ISLAND_IDS,
  TERRAIN_DEFINITIONS,
  VAULT_LEVEL_NAMES,
} from '../config/entities.ts';
import {
  calculateBuyoutCost,
  calculateBuyPrice,
  calculateMortgageValue,
  calculateUpgradeCost,
  FORTRESS_YIELD_MULTIPLIER,
  WEATHER_MULTIPLIERS,
  WONDER_YIELD_MULTIPLIER,
} from '../engine/economy.ts';
import { TERRAFORM_TARGET_TERRAINS } from '../engine/items.ts';
import { describeMysteryChoice } from '../engine/mystery.ts';
import { getBlackMarketStallItemPrice } from '../engine/progression.ts';
import { FULL_INVENTORY_FALLBACK_GOLD } from '../engine/settlement.ts';
import { BoardRenderer } from '../renderer/BoardRenderer.ts';
import { runtimeBus } from '../runtime/eventBus.ts';
import { useGameStore } from '../state/gameStore.ts';
import { useUiStore } from '../state/uiStore.ts';
import { EstatesDrawer } from './drawers/EstatesDrawer.tsx';
import { ItemsDrawer } from './drawers/ItemsDrawer.tsx';
import { MarketDrawer } from './drawers/MarketDrawer.tsx';
import { TalentsDrawer } from './drawers/TalentsDrawer.tsx';
import { BattleAnnouncementBanner, BattleLogPopover } from './hud/BattleTickerBar.tsx';
import { CameraControlRail } from './hud/CameraControlRail.tsx';
import { NodeHoverTooltip } from './hud/NodeHoverTooltip.tsx';
import { PlayerCrestIcon } from './hud/PlayerCrestIcon.tsx';
import { RivalGlancePopover } from './hud/RivalGlancePopover.tsx';
import { SelectedNodeCard } from './hud/SelectedNodeCard.tsx';
import { resolveEscapeAction, shouldHideBottomDockForPending } from './hudPolicies.ts';
import { AtlasButton, IRREVERSIBLE_HOLD_MS } from './primitives/AtlasButton.tsx';
import { AtlasIcon } from './primitives/AtlasIcon.tsx';

export function PlayableBoardView() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<BoardRenderer | null>(null);

  const config = useGameStore((s) => s.config);
  const gameState = useGameStore((s) => s.gameState);
  const lastError = useGameStore((s) => s.lastError);
  const battleLogs = useGameStore((s) => s.battleLogs);
  const isPlaybackBusy = useGameStore((s) => s.isPlaybackBusy);
  const dispatch = useGameStore((s) => s.dispatchCommand);
  const selectNode = useGameStore((s) => s.selectNode);
  const startNewGame = useGameStore((s) => s.startNewGame);
  const cancelRuntime = useGameStore((s) => s.cancelRuntime);
  const clearError = useGameStore((s) => s.clearError);
  const returnToLobby = useUiStore((s) => s.returnToLobby);
  const activeDrawer = useUiStore((s) => s.activeDrawer);
  const activePopover = useUiStore((s) => s.activePopover);
  const targetingState = useUiStore((s) => s.targetingState);
  const bridgePreview = useUiStore((s) => s.bridgePreview);
  const togglePopover = useUiStore((s) => s.togglePopover);
  const closePopover = useUiStore((s) => s.closePopover);
  const exitTargeting = useUiStore((s) => s.exitTargeting);
  const setBridgePreview = useUiStore((s) => s.setBridgePreview);
  const setHoveredJunctionOptionIndex = useUiStore((s) => s.setHoveredJunctionOptionIndex);
  const clearTransientUi = useUiStore((s) => s.clearTransientUi);

  const [sellTimber, setSellTimber] = useState(0);
  const [sellCrystal, setSellCrystal] = useState(0);
  const [mortgageIds, setMortgageIds] = useState<string[]>([]);
  const [peeking, setPeeking] = useState(false);
  const [compendiumNotice, setCompendiumNotice] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dangerFlash, setDangerFlash] = useState(false);
  const [audioSnap, setAudioSnap] = useState<AudioSnapshot>(() =>
    sharedAudioManager.getSnapshot(),
  );
  const reducedMotionOverride = useUiStore((s) => s.reducedMotionOverride);
  const setReducedMotionOverride = useUiStore((s) => s.setReducedMotionOverride);
  const boardTheme = useUiStore((s) => s.boardTheme);
  const toggleBoardTheme = useUiStore((s) => s.toggleBoardTheme);

  const activePlayer = gameState.players[gameState.activePlayerId];
  const human = gameState.players.human;
  const pending = gameState.pendingInteraction;
  const isHumanTurn = activePlayer?.isHuman === true;
  const humanCanUseMarket =
    isHumanTurn &&
    !isPlaybackBusy &&
    pending === null &&
    (gameState.phase === 'PRE_ROLL_ACTION' || gameState.phase === 'POST_ROLL_ACTION');
  const showHumanPending =
    pending !== null &&
    !isPlaybackBusy &&
    (pending.kind === 'VICTORY_PROMPT' ||
      gameState.players[pending.playerId]?.isHuman === true);
  const openSettings = () => {
    if (showHumanPending) return;
    clearTransientUi();
    setCompendiumNotice(false);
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
    setSettingsOpen(false);
    setCompendiumNotice(false);
    clearTransientUi();
    startNewGame();
  };
  const handleReturnToLobby = () => {
    setSettingsOpen(false);
    setCompendiumNotice(false);
    gamePersistence.flushPendingActiveRunSave();
    cancelRuntime();
    clearTransientUi();
    runtimeBus.emit('audio:playSfx', { sfxId: 'page_flip' });
    returnToLobby();
  };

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
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent): void => {
      if (
        ev.repeat ||
        ev.target instanceof HTMLInputElement ||
        ev.target instanceof HTMLTextAreaElement ||
        ev.target instanceof HTMLSelectElement ||
        ev.target instanceof HTMLButtonElement ||
        (ev.target instanceof HTMLElement &&
          (ev.target.isContentEditable ||
            ev.target.closest('button, a, [role="button"]') !== null))
      ) {
        return;
      }
      if (ev.key === 'f' || ev.key === 'F') {
        rendererRef.current?.focusPlayer(gameState.activePlayerId, true);
      } else if (ev.key === 'm' || ev.key === 'M') {
        rendererRef.current?.fitAll(true);
      } else if (ev.key === '+' || ev.key === '=') {
        rendererRef.current?.zoomBy(1.25);
      } else if (ev.key === '-' || ev.key === '_') {
        rendererRef.current?.zoomBy(0.8);
      } else if (ev.key === '1' || ev.key === '2' || ev.key === '3' || ev.key === '4') {
        if (settingsOpen) return;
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
          currentPlayer?.isHuman === true &&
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
        const ui = useUiStore.getState();
        const action = resolveEscapeAction({
          hasTargeting: ui.targetingState !== null,
          hasPopover: ui.activePopover !== null,
          hasDrawer: ui.activeDrawer !== null,
          hasBridgePreview: ui.bridgePreview !== null,
          hasCompendiumNotice: compendiumNotice,
          isSettingsOpen: settingsOpen,
          pendingKind: showHumanPending ? (pending?.kind ?? null) : null,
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
            setCompendiumNotice(false);
            break;
          case 'CLOSE_SETTINGS':
            setSettingsOpen(false);
            break;
          case 'OPEN_SETTINGS':
            if (useGameStore.getState().selectedNodeId !== null) {
              selectNode(null);
            } else if (!showHumanPending) {
              clearTransientUi();
              setCompendiumNotice(false);
              runtimeBus.emit('audio:playSfx', { sfxId: 'page_flip' });
              setSettingsOpen(true);
            }
            break;
          case 'IGNORE':
            break;
        }
      } else if (ev.key === ' ') {
        const ui = useUiStore.getState();
        if (
          !settingsOpen &&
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
  }, [clearTransientUi, compendiumNotice, dispatch, gameState.activePlayerId, gameState.phase, isHumanTurn, isPlaybackBusy, pending, settingsOpen, showHumanPending]);

  const debtKey =
    pending?.kind === 'DEBT_LIQUIDATION' ? `${pending.playerId}:${pending.amountDue}` : '';
  useEffect(() => {
    if (!humanCanUseMarket) {
      const ui = useUiStore.getState();
      if (ui.activeDrawer !== null) ui.closeDrawer();
      if (ui.targetingState !== null) ui.exitTargeting();
    }
  }, [humanCanUseMarket]);

  useEffect(() => {
    if (showHumanPending) {
      useUiStore.getState().closePopover();
      setSettingsOpen(false);
    }
  }, [showHumanPending]);

  useEffect(() => {
    if (!peeking) return;
    const stopPeek = () => setPeeking(false);
    window.addEventListener('pointerup', stopPeek);
    window.addEventListener('pointercancel', stopPeek);
    window.addEventListener('blur', stopPeek);
    window.addEventListener('keyup', stopPeek);
    return () => {
      window.removeEventListener('pointerup', stopPeek);
      window.removeEventListener('pointercancel', stopPeek);
      window.removeEventListener('blur', stopPeek);
      window.removeEventListener('keyup', stopPeek);
    };
  }, [peeking]);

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
    if (debtKey) {
      setSellTimber(0);
      setSellCrystal(0);
      setMortgageIds([]);
    }
    setPeeking(false);
  }, [debtKey, pending?.kind]);

  const debtPreview = useMemo(() => {
    if (pending?.kind !== 'DEBT_LIQUIDATION') return null;
    const debtor = gameState.players[pending.playerId];
    if (!debtor) return null;
    const timberGain = sellTimber * gameState.marketPrices.timber;
    const crystalGain = sellCrystal * gameState.marketPrices.crystal;
    const mortgageCandidates = Object.values(gameState.nodes)
      .filter((n) => n.ownerId === pending.playerId && !n.mortgaged)
      .map((n) => ({
        nodeId: n.nodeId,
        name: config.map.nodes.find((m) => m.id === n.nodeId)?.name ?? n.nodeId,
        level: n.level,
        value: calculateMortgageValue(TERRAIN_DEFINITIONS[n.terrain].basePrice, n.level, config),
      }));
    const mortGain = mortgageIds.reduce((sum, id) => {
      const hit = mortgageCandidates.find((c) => c.nodeId === id);
      return sum + (hit?.value ?? 0);
    }, 0);
    const maxLiquidCash =
      debtor.cash +
      debtor.timber * gameState.marketPrices.timber +
      debtor.crystal * gameState.marketPrices.crystal +
      mortgageCandidates.reduce((sum, c) => sum + c.value, 0);
    const total = debtor.cash + timberGain + crystalGain + mortGain;
    const shortfall = Math.max(0, pending.amountDue - total);
    const canDeclareBankrupt = maxLiquidCash < pending.amountDue;
    return { debtor, total, shortfall, mortgageCandidates, canDeclareBankrupt };
  }, [config, gameState.marketPrices, gameState.nodes, gameState.players, mortgageIds, pending, sellCrystal, sellTimber]);

  const goalProgress = human
    ? Math.min(100, Math.round((human.cash / gameState.options.cashGoal) * 100))
    : 0;

  const leaderSummary = useMemo(() => {
    const aiPlayers = gameState.playerOrder
      .map((id) => gameState.players[id])
      .filter((p): p is NonNullable<typeof p> => p !== undefined && !p.isHuman);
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
        }}
      />

      {dangerFlash && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-50 border-8 border-danger/70 bg-danger/10 transition-opacity duration-200"
        />
      )}

      {/* 顶部一体化 HUD 栏：移动端独立精雕双行零折行（总高 ~74px）；桌面端宽屏单行展开 */}
      <div className="safe-pad-top safe-pad-left safe-pad-right pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-col items-center px-2 pt-1.5 md:px-3 md:pt-2">
        {/* 移动端专用紧凑双行顶栏（严禁第 3 行孤儿换行） */}
        <header className="pointer-events-auto flex w-full flex-col gap-1.5 rounded-2xl border border-border-bronze/80 bg-surface-parchment/94 px-2.5 py-1.5 backdrop-blur-md shadow-(--shadow-hud) md:hidden">
          {/* 第 1 行：核心资源 + 紧凑设置键 */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="inline-flex shrink-0 items-center gap-1">
                <AtlasIcon id="badge_gold" size={15} />
                <span className="font-numeric-hud text-[15px] text-primary-deep">
                  {human?.cash.toLocaleString('en-US') ?? 0}
                </span>
              </span>
              <span className="font-numeric-badge inline-flex shrink-0 items-center gap-0.5 rounded-full border border-border-hairline/75 bg-surface-cloud/85 px-1.5 py-0.5 text-[11px] text-ink-primary">
                <AtlasIcon id="badge_timber" size={12} />
                {human?.timber ?? 0}
              </span>
              <span className="font-numeric-badge inline-flex shrink-0 items-center gap-0.5 rounded-full border border-border-hairline/75 bg-surface-cloud/85 px-1.5 py-0.5 text-[11px] text-ink-primary">
                <AtlasIcon id="badge_crystal" size={12} />
                {human?.crystal ?? 0}
              </span>
              <span className="font-numeric-badge inline-flex shrink-0 items-center gap-0.5 rounded-full border border-border-hairline/75 bg-surface-cloud/85 px-1.5 py-0.5 text-[11px] text-ink-primary">
                <AtlasIcon id="stamp_glacier" size={12} />
                {human?.stamps.length ?? 0}/5
              </span>
            </div>
            <button
              type="button"
              data-audio-ignore-unlock="true"
              disabled={showHumanPending}
              aria-expanded={settingsOpen}
              onClick={toggleSettings}
              className="atlas-focus-ring h-8 shrink-0 cursor-pointer rounded-lg border border-border-bronze/80 bg-surface-cloud/95 px-2.5 text-[12px] font-medium text-ink-primary enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-55"
            >
              设置
            </button>
          </div>

          {/* 第 2 行：回合 + 天气 + 单行局势 + 战况 */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex shrink-0 items-center gap-1">
              <span className="font-numeric-badge rounded-full border border-border-hairline/80 bg-surface-cloud/85 px-2 py-0.5 text-[11px] text-ink-primary">
                R{gameState.turn}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-crystal/30 bg-crystal-soft/55 px-2 py-0.5 text-[11px] font-medium text-crystal">
                <AtlasIcon id={getWeatherIconId(gameState.weather)} size={12} />
                {WEATHER_NAMES[gameState.weather]}
              </span>
            </div>

            <div className="flex min-w-0 items-center gap-1.5">
              {leaderSummary && (
                <button
                  type="button"
                  data-popover-root="true"
                  aria-expanded={activePopover === 'rivals'}
                  onClick={() => togglePopover('rivals')}
                  className={`atlas-focus-ring flex h-8 min-w-0 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] transition-colors ${
                    leaderSummary.anyWarning
                      ? 'border-warning bg-warning-soft text-warning'
                      : activePopover === 'rivals'
                        ? 'border-primary-deep bg-primary/25 text-ink-primary'
                        : 'border-border-bronze/80 bg-surface-cloud/95 text-ink-primary'
                  }`}
                >
                  <PlayerCrestIcon playerId={leaderSummary.leader.id} size={14} />
                  <span className="truncate font-semibold">
                    {leaderSummary.aliveCount === 0
                      ? '局势'
                      : leaderSummary.leader.name.slice(0, 4)}
                  </span>
                  <span className="font-numeric-badge shrink-0 text-primary-deep">
                    {leaderSummary.leader.cash.toLocaleString('en-US')}
                  </span>
                </button>
              )}
              <button
                type="button"
                data-popover-root="true"
                aria-expanded={activePopover === 'ticker'}
                onClick={() => togglePopover('ticker')}
                className={`atlas-focus-ring inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors ${
                  activePopover === 'ticker'
                    ? 'border-primary-deep bg-primary/25 text-ink-primary'
                    : 'border-border-bronze/80 bg-surface-cloud/95 text-ink-primary'
                }`}
              >
                <span>战况</span>
                <span className="font-numeric-badge rounded-full bg-surface-parchment px-1.5 py-0.5 text-[10px] text-primary-deep">
                  {battleLogs.length}
                </span>
              </button>
            </div>
          </div>
        </header>

        {/* 桌面端完整一体化顶栏 */}
        <header className="hud-top-landscape-compact pointer-events-auto hidden w-full max-w-[1440px] flex-wrap items-center justify-between gap-2 rounded-2xl border border-border-bronze/80 bg-surface-parchment/92 px-3.5 py-1.5 backdrop-blur-md shadow-(--shadow-hud) md:flex">
          <div className="flex flex-wrap items-center gap-1.5 md:gap-2.5">
            <span className="hidden text-heading tracking-wide text-ink-primary md:inline">
              {APP_COPY.gameTitle}
            </span>
            <span aria-hidden="true" className="hidden h-5 w-px bg-border-hairline/80 md:inline-block" />
            <div className="flex flex-col">
              <span className="hidden text-[11px] leading-tight text-ink-secondary sm:inline">
                {gameState.options.endlessMode
                  ? '无尽囤积模式'
                  : gameState.options.victoryMode === 'elimination'
                    ? '仅淘汰清场'
                    : `目标 ${gameState.options.cashGoal.toLocaleString('en-US')}`}
              </span>
              <div className="flex items-center gap-1.5">
                <AtlasIcon id="badge_gold" size={16} />
                <span className="font-numeric-hud text-primary-deep">
                  {human?.cash.toLocaleString('en-US') ?? 0}
                </span>
                {!gameState.options.endlessMode && gameState.options.victoryMode === 'dual' && (
                  <div className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-surface-parchment-deep/90 sm:block md:w-20">
                    <div
                      className="h-full rounded-full bg-success transition-all"
                      style={{ width: `${goalProgress}%` }}
                    />
                  </div>
                )}
              </div>
            </div>
            <div className="font-numeric-badge flex items-center gap-1 text-ink-secondary md:gap-1.5">
              <span
                className="inline-flex items-center gap-1 rounded-full border border-border-hairline/75 bg-surface-cloud/85 px-1.5 py-0.5 md:px-2 md:py-1"
                title="建材"
              >
                <AtlasIcon id="badge_timber" size={13} />
                <span className="text-ink-primary">{human?.timber ?? 0}</span>
              </span>
              <span
                className="inline-flex items-center gap-1 rounded-full border border-border-hairline/75 bg-surface-cloud/85 px-1.5 py-0.5 md:px-2 md:py-1"
                title="秘晶"
              >
                <AtlasIcon id="badge_crystal" size={13} />
                <span className="text-ink-primary">{human?.crystal ?? 0}</span>
              </span>
              <span
                className="inline-flex items-center gap-0.5 rounded-full border border-border-hairline/75 bg-surface-cloud/85 px-1.5 py-0.5 md:px-2"
                title={`区域印章 ${human?.stamps.length ?? 0}/5`}
              >
                <span className="hidden items-center gap-0.5 sm:inline-flex">
                  {OUTER_ISLAND_IDS.map((islandId) => {
                    const lit = human?.stamps.includes(islandId) ?? false;
                    return (
                      <span
                        key={islandId}
                        className={`inline-flex rounded-full p-0.5 transition-opacity ${
                          lit
                            ? 'bg-danger-soft ring-1 ring-danger'
                            : 'bg-surface-parchment-deep/65 opacity-45 grayscale'
                        }`}
                      >
                        <AtlasIcon id={getStampIconId(islandId)} size={13} />
                      </span>
                    );
                  })}
                </span>
                <span className="inline-flex sm:hidden">
                  <AtlasIcon id="stamp_glacier" size={13} />
                </span>
                <span className="ml-0.5 text-ink-primary sm:ml-1">{human?.stamps.length ?? 0}/5</span>
              </span>
              <span className="hidden items-center gap-1 rounded-full border border-border-bronze/70 bg-surface-cloud/90 px-2 py-1 text-caption text-primary-deep md:inline-flex">
                <AtlasIcon id="badge_vault" size={14} />
                {formatTemplate(APP_COPY.vaultBadge, {
                  level: human?.vaultLevel ?? 1,
                  name: VAULT_LEVEL_NAMES[human?.vaultLevel ?? 1] ?? '行囊',
                })}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-numeric-badge rounded-full border border-border-hairline/80 bg-surface-cloud/85 px-2 py-0.5 text-ink-primary md:px-2.5 md:py-1">
              R{gameState.turn}
            </span>
            <span
              title={formatTemplate(APP_COPY.weatherEffect, {
                name: WEATHER_NAMES[gameState.weather],
                ...WEATHER_MULTIPLIERS[gameState.weather],
              })}
              className="inline-flex items-center gap-1 rounded-full border border-crystal/30 bg-crystal-soft/55 px-2 py-0.5 text-caption font-medium text-crystal md:px-2.5 md:py-1"
            >
              <AtlasIcon id={getWeatherIconId(gameState.weather)} size={14} />
              <span>{WEATHER_NAMES[gameState.weather]}</span>
            </span>
            <span className="hidden items-center gap-1 rounded-full border border-border-hairline/75 bg-surface-cloud/80 px-2.5 py-1 text-caption text-ink-secondary xl:inline-flex">
              <PlayerCrestIcon playerId={gameState.activePlayerId} size={14} />
              <span>{activePlayer?.name ?? gameState.activePlayerId}</span>
            </span>
            {leaderSummary && (
              <button
                type="button"
                data-popover-root="true"
                aria-expanded={activePopover === 'rivals'}
                title="查看含己方在内的全员局势排名"
                onClick={() => togglePopover('rivals')}
                className={`atlas-focus-ring flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 text-left transition-colors ${
                  leaderSummary.anyWarning
                    ? 'border-warning bg-warning-soft text-warning motion-safe:animate-pulse hover:bg-warning-soft/90'
                    : activePopover === 'rivals'
                      ? 'border-primary-deep bg-primary/25 text-ink-primary'
                      : 'border-border-bronze/80 bg-surface-cloud/95 text-ink-primary hover:bg-surface-parchment-alt'
                }`}
              >
                <PlayerCrestIcon playerId={leaderSummary.leader.id} size={18} />
                <div className="flex flex-col leading-tight">
                  <span className="text-caption font-semibold">
                    {leaderSummary.aliveCount === 0
                      ? APP_COPY.leaderAllBankrupt
                      : `局势 · ${leaderSummary.leader.name}`}
                  </span>
                  <span className="font-numeric-badge text-[11px] opacity-85">
                    {leaderSummary.aliveCount === 0
                      ? `(${leaderSummary.aliveCount}/${leaderSummary.totalCount})`
                      : `${leaderSummary.leader.cash.toLocaleString('en-US')}${
                          leaderSummary.showGoalPct ? ` · ${leaderSummary.pct}%` : ''
                        }`}
                  </span>
                </div>
              </button>
            )}
            <button
              type="button"
              data-popover-root="true"
              aria-expanded={activePopover === 'ticker'}
              title="查看实时战况信息流"
              onClick={() => togglePopover('ticker')}
              className={`atlas-focus-ring inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-caption font-medium transition-colors ${
                activePopover === 'ticker'
                  ? 'border-primary-deep bg-primary/25 text-ink-primary'
                  : 'border-border-bronze/80 bg-surface-cloud/95 text-ink-primary hover:bg-surface-parchment-alt'
              }`}
            >
              <span>战况</span>
              <span className="font-numeric-badge rounded-full bg-surface-parchment px-1.5 py-0.5 text-[11px] text-primary-deep">
                {battleLogs.length}
              </span>
            </button>
            {gameState.marketSurgeTurnsRemaining > 0 && (
              <span className="font-numeric-badge rounded-full border border-warning bg-warning-soft px-2 py-1 text-caption text-warning">
                {formatTemplate(APP_COPY.marketSurgeBadge, {
                  percent: Math.round(config.balance.market.manipulatorSurgeRatio * 100),
                  turns: gameState.marketSurgeTurnsRemaining,
                })}
              </span>
            )}
            <button
              type="button"
              onClick={toggleBoardTheme}
              title={
                boardTheme === 'astral'
                  ? '切换为「奇幻古卷云海」亮色主题'
                  : '切换为「星海星象仪」暗色主题'
              }
              className="atlas-focus-ring hidden min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg border border-border-bronze/80 bg-surface-cloud/95 px-2.5 text-caption font-medium text-primary-deep transition-colors hover:bg-surface-parchment-alt md:inline-flex"
            >
              {boardTheme === 'astral' ? '星海' : '云海'}
            </button>
            <button
              type="button"
              onClick={() => sharedAudioManager.toggleMute()}
              aria-pressed={audioSnap.muted}
              title={audioSnap.muted ? '取消静音' : '一键静音'}
              className={`atlas-focus-ring hidden min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg border px-2.5 text-caption transition-colors md:inline-flex ${
                audioSnap.muted
                  ? 'border-danger bg-danger-soft text-danger'
                  : 'border-border-bronze/80 bg-surface-cloud/95 text-ink-primary hover:bg-surface-parchment-alt'
              }`}
            >
              {audioSnap.muted ? '静音' : '音效'}
            </button>
            <button
              type="button"
              data-audio-ignore-unlock="true"
              disabled={showHumanPending}
              aria-expanded={settingsOpen}
              onClick={toggleSettings}
              className="atlas-focus-ring min-h-[44px] min-w-[44px] cursor-pointer rounded-lg border border-border-bronze/80 bg-surface-cloud/95 px-3 text-caption text-ink-primary enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-55"
            >
              设置
            </button>
          </div>
        </header>

        {/* 顶栏下方按需次级提示条（选目标 / 浮桥预览 / 轻提示 / 错误，平时零占位） */}
        <div className="relative mt-1.5 flex w-full max-w-[1440px] flex-col items-center gap-1.5">
          {/* S13 全图/桥头选目标取消条 */}
          {targetingState && humanCanUseMarket && (
            <div
              role="status"
              className="pointer-events-auto z-30 flex w-full max-w-2xl items-center justify-between gap-3 rounded-full border border-border-bronze bg-surface-parchment/95 px-4 py-2 text-caption text-ink-primary shadow-(--shadow-modal) backdrop-blur-sm"
            >
              <div className="min-w-0">
                <span className="font-semibold text-primary-deep">
                  {ITEM_DEFINITIONS[targetingState.itemId].name}
                </span>
                <span className="ml-2">
                  {targetingState.itemId === 'quantum_teleport'
                    ? APP_COPY.targetingQuantumHint
                    : APP_COPY.targetingBridgeHint}
                </span>
              </div>
              <button
                type="button"
                onClick={exitTargeting}
                className="atlas-focus-ring min-h-[44px] shrink-0 cursor-pointer rounded-full border border-primary bg-surface-cloud px-4 text-caption text-ink-primary hover:bg-surface-parchment-alt"
              >
                取消（Esc）
              </button>
            </div>
          )}

          {/* 浮桥双岛连通预览条 */}
          {bridgePreview && (
            <div
              role="status"
              className="pointer-events-auto z-30 flex items-center gap-3 rounded-full border border-border-bronze bg-surface-cloud/98 px-4 py-2 text-caption text-ink-primary shadow-(--shadow-hud)"
            >
              <AtlasIcon id="item_bridge_decree" size={16} />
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
                onClick={() => setBridgePreview(null)}
                className="atlas-focus-ring min-h-[44px] min-w-[44px] cursor-pointer rounded px-2 font-semibold text-ink-secondary hover:text-ink-primary"
              >
                关闭
              </button>
            </div>
          )}

          {/* 快捷图鉴预告轻提示（待 Epic 4 S15 完整图鉴接入） */}
          {compendiumNotice && (
            <div
              role="status"
              className="pointer-events-auto z-30 flex items-center gap-3 rounded-full border border-primary bg-surface-cloud/98 px-4 py-2 text-caption text-ink-primary shadow-(--shadow-hud)"
            >
              <AtlasIcon id="relic_junction_compass" size={16} />
              <span>航海收藏图鉴与生涯战绩将在下一阶段（S15）开放浏览。</span>
              <button
                type="button"
                onClick={() => setCompendiumNotice(false)}
                className="atlas-focus-ring min-h-[44px] min-w-[44px] cursor-pointer rounded px-2 font-semibold text-primary-deep"
              >
                知道了
              </button>
            </div>
          )}

          {/* 错误提示 Toast */}
          {lastError && (
            <div
              role="alert"
              className="pointer-events-auto z-30 flex items-center gap-3 rounded-full border border-danger bg-danger-soft px-4 py-2 text-caption text-danger shadow-(--shadow-hud)"
            >
              <span>{formatTemplate(ERROR_MESSAGE_TEMPLATES[lastError.code], lastError.params)}</span>
              <button type="button" onClick={clearError} className="min-h-[44px] px-2 font-bold">
                关闭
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
        onOpenCompendium={() => setCompendiumNotice(true)}
      />

      {/* S05 重要时刻弹出式公告（平时完全隐藏，重大转折时弹出，5.5s 自动关闭或点 × 关闭） */}
      <BattleAnnouncementBanner
        onFocusNode={(nodeId) => rendererRef.current?.focusNode(nodeId, 1.15, 'manual')}
      />

      {/* 顶层浮层（独立于顶栏 z-20 容器，z-40 完整盖在右侧镜头条之上绝不被遮挡） */}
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

      {/* 桌面端悬停 120ms 只读节点浮卡 */}
      <NodeHoverTooltip />

      {/* 底部居中详细地块信息介绍卡（点击任意地块显示，岔路选路期间也支持查看远格详情） */}
      {!activeDrawer &&
        (!showHumanPending || pending?.kind === 'JUNCTION_CHOICE') && (
          <SelectedNodeCard elevated={showHumanPending && pending?.kind === 'JUNCTION_CHOICE'} />
        )}

      {/* 底部行动栏：移动端紧凑整齐双行（4 枚等宽功能键 + 饱满主行动键）；桌面端单行居中胶囊 */}
      {!shouldHideBottomDockForPending(showHumanPending ? (pending?.kind ?? null) : null) && (
      <footer className="safe-pad-bottom hud-dock-landscape-compact pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-2 pb-2 md:px-3 md:pb-3">
        <div className="pointer-events-auto flex w-full max-w-md flex-col gap-1.5 rounded-2xl border border-border-bronze/85 bg-surface-parchment/94 px-2.5 py-2 backdrop-blur-md shadow-(--shadow-hud) sm:w-auto sm:max-w-none sm:flex-row sm:flex-wrap sm:items-center sm:justify-center sm:gap-2 sm:px-3 sm:py-1.5">
          <div className="grid grid-cols-4 gap-1.5 sm:flex sm:items-center sm:gap-2">
          <button
            type="button"
            disabled={!humanCanUseMarket}
            aria-pressed={activeDrawer === 'items'}
            title={humanCanUseMarket ? '打开道具与遗物（快捷键 1）' : APP_COPY.itemsUnavailable}
            onClick={() => useUiStore.getState().toggleDrawer('items')}
            className={`atlas-focus-ring inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1 rounded-xl border px-2 text-caption font-semibold transition-colors disabled:cursor-not-allowed disabled:border-border-hairline disabled:bg-surface-parchment-deep/80 disabled:text-ink-muted sm:min-h-[44px] sm:gap-1.5 sm:px-3 sm:text-label ${
              activeDrawer === 'items'
                ? 'border-primary-deep bg-primary text-ink-primary shadow-(--shadow-tile)'
                : 'border-border-bronze/75 bg-surface-cloud/95 text-ink-primary enabled:hover:bg-surface-parchment-alt'
            }`}
          >
            <span>道具</span>
            <span className="font-numeric-badge rounded-full bg-surface-parchment px-1 py-0.5 text-[10px] text-primary-deep sm:px-1.5 sm:text-[11px]">
              {human?.items.length ?? 0}/{MAX_INVENTORY_SIZE}
            </span>
            <kbd className="font-numeric-badge hidden rounded border border-border-hairline bg-surface-parchment/80 px-1 py-0.5 text-[10px] text-ink-muted sm:inline">
              1
            </kbd>
          </button>
          <button
            type="button"
            disabled={!humanCanUseMarket}
            aria-pressed={activeDrawer === 'market'}
            title={humanCanUseMarket ? '打开浮空黑市（快捷键 2）' : '当前不是你的可交易阶段'}
            onClick={() => useUiStore.getState().toggleDrawer('market')}
            className={`atlas-focus-ring inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1 rounded-xl border px-2 text-caption font-semibold transition-colors disabled:cursor-not-allowed disabled:border-border-hairline disabled:bg-surface-parchment-deep/80 disabled:text-ink-muted sm:min-h-[44px] sm:gap-1.5 sm:px-3 sm:text-label ${
              activeDrawer === 'market'
                ? 'border-primary-deep bg-primary text-ink-primary shadow-(--shadow-tile)'
                : 'border-border-bronze/75 bg-surface-cloud/95 text-ink-primary enabled:hover:bg-surface-parchment-alt'
            }`}
          >
            <span>黑市</span>
            <kbd className="font-numeric-badge hidden rounded border border-border-hairline bg-surface-parchment/80 px-1 py-0.5 text-[10px] text-ink-muted sm:inline">
              2
            </kbd>
          </button>
          <button
            type="button"
            disabled={!humanCanUseMarket}
            aria-pressed={activeDrawer === 'estates'}
            title={humanCanUseMarket ? '打开领地与抵押（快捷键 3）' : '当前不是你的可操作阶段'}
            onClick={() => useUiStore.getState().toggleDrawer('estates')}
            className={`atlas-focus-ring inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1 rounded-xl border px-2 text-caption font-semibold transition-colors disabled:cursor-not-allowed disabled:border-border-hairline disabled:bg-surface-parchment-deep/80 disabled:text-ink-muted sm:min-h-[44px] sm:gap-1.5 sm:px-3 sm:text-label ${
              activeDrawer === 'estates'
                ? 'border-primary-deep bg-primary text-ink-primary shadow-(--shadow-tile)'
                : 'border-border-bronze/75 bg-surface-cloud/95 text-ink-primary enabled:hover:bg-surface-parchment-alt'
            }`}
          >
            <span>领地</span>
            <kbd className="font-numeric-badge hidden rounded border border-border-hairline bg-surface-parchment/80 px-1 py-0.5 text-[10px] text-ink-muted sm:inline">
              3
            </kbd>
          </button>
          <button
            type="button"
            disabled={!humanCanUseMarket}
            aria-pressed={activeDrawer === 'talents'}
            title={humanCanUseMarket ? '打开天赋与悬赏（快捷键 4）' : '当前不是你的可操作阶段'}
            onClick={() => useUiStore.getState().toggleDrawer('talents')}
            className={`atlas-focus-ring inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1 rounded-xl border px-2 text-caption font-semibold transition-colors disabled:cursor-not-allowed disabled:border-border-hairline disabled:bg-surface-parchment-deep/80 disabled:text-ink-muted sm:min-h-[44px] sm:gap-1.5 sm:px-3 sm:text-label ${
              activeDrawer === 'talents'
                ? 'border-primary-deep bg-primary text-ink-primary shadow-(--shadow-tile)'
                : 'border-border-bronze/75 bg-surface-cloud/95 text-ink-primary enabled:hover:bg-surface-parchment-alt'
            }`}
          >
            <span>天赋</span>
            <kbd className="font-numeric-badge hidden rounded border border-border-hairline bg-surface-parchment/80 px-1 py-0.5 text-[10px] text-ink-muted sm:inline">
              4
            </kbd>
          </button>
          </div>
          <span aria-hidden="true" className="hidden h-6 w-px bg-border-hairline/80 sm:inline-block" />
          {isHumanTurn && !isPlaybackBusy && gameState.phase === 'PRE_ROLL_ACTION' && !pending && (
            <AtlasButton
              variant="primary"
              onClick={() => {
                clearTransientUi();
                dispatch({ type: 'ROLL_DICE', actorId: gameState.activePlayerId });
              }}
              className="w-full rounded-xl px-5 shadow-(--shadow-tile) sm:w-auto"
            >
              <span>掷骰行动</span>
              <kbd className="font-numeric-badge hidden rounded border border-ink-primary/25 bg-surface-cloud/45 px-1.5 py-0.5 text-[10px] text-ink-primary sm:inline">
                Space
              </kbd>
            </AtlasButton>
          )}
          {isHumanTurn && !isPlaybackBusy && gameState.phase === 'POST_ROLL_ACTION' && !pending && (
            <AtlasButton
              variant="primary"
              onClick={() => {
                clearTransientUi();
                dispatch({ type: 'END_TURN', actorId: gameState.activePlayerId });
              }}
              className="w-full rounded-xl px-5 shadow-(--shadow-tile) sm:w-auto"
            >
              <span>结束回合</span>
              <kbd className="font-numeric-badge hidden rounded border border-ink-primary/25 bg-surface-cloud/45 px-1.5 py-0.5 text-[10px] text-ink-primary sm:inline">
                Space
              </kbd>
            </AtlasButton>
          )}
          {!isHumanTurn && gameState.phase !== 'GAME_OVER' && pending?.kind !== 'VICTORY_PROMPT' && (
            <span className="flex min-h-[44px] items-center gap-2 rounded-md border border-border-bronze bg-surface-cloud px-4 text-label text-ink-primary">
              <PlayerCrestIcon playerId={gameState.activePlayerId} size={18} />
              {formatTemplate(APP_COPY.aiTurnActing, {
                name: activePlayer?.name ?? gameState.activePlayerId,
              })}
            </span>
          )}
          {isHumanTurn && isPlaybackBusy && (
            <span className="flex min-h-[44px] items-center rounded-md border border-border-hairline bg-surface-cloud px-4 text-label text-ink-secondary">
              {APP_COPY.playbackBusy}
            </span>
          )}
          {showHumanPending && (
            <span className="text-label text-primary-deep">请在弹出卡片中完成决策…</span>
          )}
          {gameState.phase === 'GAME_OVER' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={restartGame}
                className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary px-6 text-label text-ink-primary"
              >
                再来一局
              </button>
              <button
                type="button"
                onClick={handleReturnToLobby}
                className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud px-4 text-label text-ink-primary hover:bg-surface-parchment-alt"
              >
                返回大厅
              </button>
            </div>
          )}
        </div>
      </footer>
      )}

      {activeDrawer === 'items' && humanCanUseMarket && <ItemsDrawer />}
      {activeDrawer === 'market' && humanCanUseMarket && <MarketDrawer />}
      {activeDrawer === 'estates' && humanCanUseMarket && (
        <EstatesDrawer onFocusNode={(nodeId) => rendererRef.current?.focusNode(nodeId, 1.15)} />
      )}
      {activeDrawer === 'talents' && humanCanUseMarket && <TalentsDrawer />}

      {/* S11 岔路抉择：极简底部提示胶囊 + 地图绿色方向箭头直点 + 键盘可达快捷分支按钮 */}
      {showHumanPending && pending?.kind === 'JUNCTION_CHOICE' && (
        <div className="safe-pad-bottom pointer-events-none fixed inset-x-0 bottom-5 z-30 flex justify-center px-3">
          <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-border-bronze bg-surface-parchment/95 px-4 py-2 text-caption text-ink-primary shadow-(--shadow-modal) backdrop-blur-sm">
            <AtlasIcon id="relic_junction_compass" size={16} />
            <span className="font-semibold">
              选择方向（剩余 <span className="tabular-nums text-primary-deep">{pending.remainingSteps}</span> 步）
            </span>
            <span className="text-ink-secondary">点击地图绿色箭头或按数字键</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {pending.options.map((nextNodeId, idx) => {
                const nodeName =
                  config.map.nodes.find((n) => n.id === nextNodeId)?.name ?? nextNodeId;
                return (
                  <button
                    key={nextNodeId}
                    type="button"
                    onMouseEnter={() => setHoveredJunctionOptionIndex(idx)}
                    onMouseLeave={() => setHoveredJunctionOptionIndex(null)}
                    onFocus={() => setHoveredJunctionOptionIndex(idx)}
                    onBlur={() => setHoveredJunctionOptionIndex(null)}
                    onClick={() => {
                      setHoveredJunctionOptionIndex(null);
                      dispatch({
                        type: 'CHOOSE_JUNCTION',
                        actorId: pending.playerId,
                        nextNodeId,
                      });
                    }}
                    className="atlas-focus-ring min-h-[44px] min-w-[44px] cursor-pointer rounded-full border border-primary bg-surface-cloud px-3 text-caption font-semibold text-ink-primary hover:bg-primary hover:text-ink-primary"
                  >
                    <span className="font-numeric-badge mr-1 text-primary-deep">{idx + 1}</span>
                    {nodeName}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* S12 通用落点与关键抉择弹窗（支持按住窥视地图） */}
      {showHumanPending && pending && pending.kind !== 'JUNCTION_CHOICE' && pending.kind !== 'DEBT_LIQUIDATION' && pending.kind !== 'VICTORY_PROMPT' && (
        <div
          role="dialog"
          aria-modal="true"
          className={`fixed inset-0 z-30 flex items-center justify-center bg-scrim-ink/55 p-4 transition-opacity ${
            peeking ? 'pointer-events-none opacity-12' : 'opacity-100'
          }`}
        >
          <div className="w-full max-w-md rounded-xl border border-border-bronze bg-surface-parchment p-5 shadow-(--shadow-modal)">
            <div className="mb-2 flex justify-end">
              <button
                type="button"
                onPointerDown={(e) => {
                  if (e.pointerType === 'mouse' && e.button !== 0) return;
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                  setPeeking(true);
                }}
                onPointerUp={() => setPeeking(false)}
                onPointerLeave={() => setPeeking(false)}
                onPointerCancel={() => setPeeking(false)}
                onKeyDown={(e) => {
                  if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
                    e.preventDefault();
                    setPeeking(true);
                  }
                }}
                onKeyUp={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    setPeeking(false);
                  }
                }}
                onBlur={() => setPeeking(false)}
                className="atlas-focus-ring pointer-events-auto min-h-[44px] min-w-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud px-3 text-caption text-ink-primary hover:bg-surface-parchment-alt"
              >
                按住窥视地图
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
                      暂不进化（不消耗资源与远程额度）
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

      {/* S14 强制交互式债务赎身面板（含抵押领地勾选与按住窥视地图） */}
      {showHumanPending && pending?.kind === 'DEBT_LIQUIDATION' && debtPreview && (
        <div
          role="dialog"
          aria-modal="true"
          className={`fixed inset-0 z-30 flex items-center justify-center bg-scrim-ink/55 p-4 transition-opacity ${
            peeking ? 'pointer-events-none opacity-12' : 'opacity-100'
          }`}
        >
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-xl border-2 border-danger bg-surface-parchment p-5 shadow-(--shadow-modal)">
            <div className="flex items-center justify-between">
              <h2 className="text-heading text-danger">债务赎身面板</h2>
              <button
                type="button"
                onPointerDown={(e) => {
                  if (e.pointerType === 'mouse' && e.button !== 0) return;
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                  setPeeking(true);
                }}
                onPointerUp={() => setPeeking(false)}
                onPointerLeave={() => setPeeking(false)}
                onPointerCancel={() => setPeeking(false)}
                onKeyDown={(e) => {
                  if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
                    e.preventDefault();
                    setPeeking(true);
                  }
                }}
                onKeyUp={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    setPeeking(false);
                  }
                }}
                onBlur={() => setPeeking(false)}
                className="atlas-focus-ring pointer-events-auto min-h-[44px] min-w-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud px-3 text-caption text-ink-primary hover:bg-surface-parchment-alt"
              >
                按住窥视地图
              </button>
            </div>
            <p className="font-numeric-hud mt-2">
              应付 {pending.amountDue} · 当前筹集 {debtPreview.total} · 缺口 {debtPreview.shortfall}
            </p>
            <div className="mt-4 flex flex-col gap-3">
              <label className="flex items-center justify-between text-body">
                <span className="tabular-nums">抛售建材（单价 {gameState.marketPrices.timber}）</span>
                <input
                  type="number"
                  step={1}
                  min={0}
                  max={debtPreview.debtor.timber}
                  value={sellTimber}
                  onChange={(e) =>
                    setSellTimber(
                      Math.max(0, Math.min(debtPreview.debtor.timber, Math.floor(Number(e.target.value) || 0))),
                    )
                  }
                  className="font-numeric-badge w-20 rounded border border-border-bronze bg-surface-cloud px-2 py-1 text-right"
                />
              </label>
              <label className="flex items-center justify-between text-body">
                <span className="tabular-nums">抛售秘晶（单价 {gameState.marketPrices.crystal}）</span>
                <input
                  type="number"
                  step={1}
                  min={0}
                  max={debtPreview.debtor.crystal}
                  value={sellCrystal}
                  onChange={(e) =>
                    setSellCrystal(
                      Math.max(0, Math.min(debtPreview.debtor.crystal, Math.floor(Number(e.target.value) || 0))),
                    )
                  }
                  className="font-numeric-badge w-20 rounded border border-border-bronze bg-surface-cloud px-2 py-1 text-right"
                />
              </label>
              {debtPreview.mortgageCandidates.length > 0 && (
                <div className="rounded-lg border border-border-hairline bg-surface-cloud p-2">
                  <p className="text-caption text-ink-secondary">勾选抵押领地：</p>
                  <div className="mt-1 flex max-h-36 flex-col gap-1 overflow-y-auto">
                    {debtPreview.mortgageCandidates.map((cand) => {
                      const checked = mortgageIds.includes(cand.nodeId);
                      return (
                        <label
                          key={cand.nodeId}
                          className="flex min-h-[36px] cursor-pointer items-center justify-between px-1 text-caption"
                        >
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setMortgageIds((prev) =>
                                  checked
                                    ? prev.filter((id) => id !== cand.nodeId)
                                    : [...prev, cand.nodeId],
                                )
                              }
                            />
                            {cand.name}（Lv.{cand.level}）
                          </span>
                          <span className="font-numeric-badge text-primary-deep">+{cand.value}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={debtPreview.shortfall > 0}
                  onClick={() =>
                    dispatch({
                      type: 'RESOLVE_DEBT',
                      actorId: pending.playerId,
                      sellTimber,
                      sellCrystal,
                      mortgageNodeIds: mortgageIds,
                    })
                  }
                  className="min-h-[44px] flex-1 cursor-pointer rounded-md border border-border-bronze bg-success text-label tabular-nums text-ink-inverse disabled:bg-surface-parchment-deep disabled:text-ink-muted"
                >
                  {debtPreview.shortfall > 0 ? `仍差 ${debtPreview.shortfall}` : '完成清偿'}
                </button>
                <AtlasButton
                  variant="danger"
                  disabled={!debtPreview.canDeclareBankrupt}
                  holdToConfirmMs={debtPreview.canDeclareBankrupt ? IRREVERSIBLE_HOLD_MS : undefined}
                  holdHint="长按 0.8 秒确认宣告破产"
                  onClick={() =>
                    dispatch({
                      type: 'RESOLVE_DEBT',
                      actorId: pending.playerId,
                      sellTimber: 0,
                      sellCrystal: 0,
                      mortgageNodeIds: [],
                      declareBankrupt: true,
                    })
                  }
                >
                  {debtPreview.canDeclareBankrupt ? '长按宣告破产' : '仍可偿债'}
                </AtlasButton>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* S16 轻量系统设置菜单（随时可打开，含双通道音画与减少动态控件） */}
      {settingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="系统设置"
          className="fixed inset-0 z-40 flex items-center justify-center bg-scrim-ink/55 p-4"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) {
              setSettingsOpen(false);
            }
          }}
        >
          <div className="w-full max-w-sm rounded-xl border border-border-bronze bg-surface-parchment p-5 shadow-(--shadow-modal)">
            <div className="flex items-center justify-between border-b border-border-hairline pb-3">
              <h2 className="text-heading text-ink-primary">航海日志设置</h2>
              <AtlasButton variant="secondary" onClick={() => setSettingsOpen(false)}>
                关闭
              </AtlasButton>
            </div>
            <div className="mt-4 space-y-3 text-body text-ink-secondary">
              <div className="space-y-2.5 rounded-xl border border-border-hairline bg-surface-cloud p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-caption text-ink-muted">BGM</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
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
                    </div>
                    <p className="mt-0.5 truncate text-label text-ink-primary">
                      {audioSnap.currentTrack?.title ?? 'None'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => sharedAudioManager.toggleOrderMode()}
                    className="atlas-focus-ring min-h-[44px] shrink-0 cursor-pointer rounded-lg border border-border-hairline bg-surface-parchment px-2.5 text-caption text-ink-primary hover:bg-surface-parchment-alt"
                  >
                    {audioSnap.orderMode === 'shuffle' ? '随机轮播' : '顺序轮播'}
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <AtlasButton
                    variant="secondary"
                    className="px-2"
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
                    className="px-2"
                    onClick={() => sharedAudioManager.toggleBgmPause()}
                  >
                    {audioSnap.bgmPaused || (!audioSnap.isBgmPlaying && !audioSnap.isBgmLoading)
                      ? '播放'
                      : '暂停'}
                  </AtlasButton>
                  <AtlasButton
                    variant="secondary"
                    className="px-2"
                    onClick={() => sharedAudioManager.nextTrack()}
                  >
                    下一首
                  </AtlasButton>
                </div>
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-caption text-ink-muted">支持切后台持续播放</span>
                  <AtlasButton
                    variant={audioSnap.muted ? 'danger' : 'secondary'}
                    className="px-3 text-caption"
                    onClick={() => sharedAudioManager.toggleMute()}
                  >
                    {audioSnap.muted ? '取消全局静音' : '全局静音'}
                  </AtlasButton>
                </div>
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
                    className="accent-primary"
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
                    className="accent-primary"
                  />
                </label>
                {audioSnap.autoplayBlocked && (
                  <p className="text-caption text-warning">
                    浏览器已拦截自动播放，点击页面任意位置即可平滑开启 BGM。
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border-hairline bg-surface-cloud px-3 py-2">
                <div>
                  <span className="block text-label text-ink-primary">画布主题</span>
                  <span className="text-caption text-ink-muted">双层视差流动背景</span>
                </div>
                <button
                  type="button"
                  onClick={toggleBoardTheme}
                  className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-parchment px-3 text-caption font-semibold text-primary-deep hover:bg-surface-parchment-alt"
                >
                  {boardTheme === 'astral' ? '星海星象仪' : '古卷云海'}
                </button>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border-hairline bg-surface-cloud px-3 py-2">
                <span className="text-label text-ink-primary">减少动态效果</span>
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
                  className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-parchment px-3 text-caption text-ink-primary hover:bg-surface-parchment-alt"
                >
                  {reducedMotionOverride === null
                    ? '跟随系统'
                    : reducedMotionOverride
                      ? '已开启'
                      : '已关闭'}
                </button>
              </div>

              <p className="text-caption">
                快捷键：Space 投骰/结束回合 · 1–4 切换抽屉 · F 聚焦 · M 全图 · +/- 缩放 · Esc 三级退场
              </p>
              <AtlasButton
                variant="secondary"
                className="w-full"
                onClick={handleReturnToLobby}
              >
                返回大厅（已自动存盘）
              </AtlasButton>
              <AtlasButton
                variant="danger"
                holdToConfirmMs={IRREVERSIBLE_HOLD_MS}
                holdHint="长按 0.8 秒确认重新开启对局"
                className="w-full"
                onClick={() => {
                  setSettingsOpen(false);
                  restartGame();
                }}
              >
                长按重新开启对局
              </AtlasButton>
            </div>
          </div>
        </div>
      )}

      {/* S17 胜利 / 无尽模式过渡弹窗 */}
      {showHumanPending && pending?.kind === 'VICTORY_PROMPT' && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-scrim-ink/55 p-4">
          <div className="w-full max-w-md rounded-xl border-2 border-primary bg-surface-parchment p-6 text-center shadow-(--shadow-modal)">
            <h2 className="text-display text-primary-deep">
              {pending.winnerId === 'human'
                ? pending.reason === 'CASH_GOAL'
                  ? '净现金达标胜利'
                  : '群岛清场胜利'
                : '对手达成霸权'}
            </h2>
            <p className="mt-2 text-body text-ink-secondary">
              胜者：{gameState.players[pending.winnerId]?.name ?? pending.winnerId}
            </p>
            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                onClick={() =>
                  dispatch({
                    type: 'RESOLVE_VICTORY_PROMPT',
                    actorId: human?.id ?? gameState.activePlayerId,
                    enterEndless: false,
                  })
                }
                className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary text-label text-ink-primary hover:bg-primary-hover"
              >
                宣告结算并结案
              </button>
              {pending.reason === 'CASH_GOAL' && (
                <button
                  type="button"
                  onClick={() =>
                    dispatch({
                      type: 'RESOLVE_VICTORY_PROMPT',
                      actorId: human?.id ?? gameState.activePlayerId,
                      enterEndless: true,
                    })
                  }
                  className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud text-label text-ink-primary hover:bg-surface-parchment-alt"
                >
                  无缝转入无尽囤积模式
                </button>
              )}
              <button
                type="button"
                onClick={handleReturnToLobby}
                className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-parchment-alt text-label text-ink-primary hover:bg-surface-cloud"
              >
                返回大厅
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
