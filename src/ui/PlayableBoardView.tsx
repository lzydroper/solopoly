import { useEffect, useMemo, useRef, useState } from 'react';
import {
  getBuildingIconId,
  getStampIconId,
  getTerrainIconId,
  getWeatherIconId,
} from '../assets/svg/index.ts';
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
  calculateNodeToll,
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
import { useGameStore } from '../state/gameStore.ts';
import { useUiStore } from '../state/uiStore.ts';
import { EstatesDrawer } from './drawers/EstatesDrawer.tsx';
import { ItemsDrawer } from './drawers/ItemsDrawer.tsx';
import { MarketDrawer } from './drawers/MarketDrawer.tsx';
import { TalentsDrawer } from './drawers/TalentsDrawer.tsx';
import { BattleTickerBar } from './hud/BattleTickerBar.tsx';
import { CameraControlRail } from './hud/CameraControlRail.tsx';
import { NodeHoverTooltip } from './hud/NodeHoverTooltip.tsx';
import { PlayerCrestIcon } from './hud/PlayerCrestIcon.tsx';
import { RivalGlancePopover } from './hud/RivalGlancePopover.tsx';
import { AtlasIcon } from './primitives/AtlasIcon.tsx';

export function PlayableBoardView() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<BoardRenderer | null>(null);

  const config = useGameStore((s) => s.config);
  const gameState = useGameStore((s) => s.gameState);
  const selectedNodeId = useGameStore((s) => s.selectedNodeId);
  const lastError = useGameStore((s) => s.lastError);
  const isPlaybackBusy = useGameStore((s) => s.isPlaybackBusy);
  const dispatch = useGameStore((s) => s.dispatchCommand);
  const selectNode = useGameStore((s) => s.selectNode);
  const startNewGame = useGameStore((s) => s.startNewGame);
  const clearError = useGameStore((s) => s.clearError);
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
  const restartGame = () => {
    setCompendiumNotice(false);
    clearTransientUi();
    startNewGame();
  };

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const renderer = new BoardRenderer();
    rendererRef.current = renderer;
    void renderer.mount(el);
    return () => {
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
        if (ui.targetingState !== null) {
          ui.exitTargeting();
        } else if (ui.activePopover !== null) {
          ui.closePopover();
        } else if (ui.activeDrawer !== null) {
          ui.closeDrawer();
        } else if (ui.bridgePreview !== null) {
          ui.setBridgePreview(null);
        } else {
          setCompendiumNotice(false);
        }
      } else if (ev.key === ' ') {
        const ui = useUiStore.getState();
        if (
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
  }, [dispatch, gameState.activePlayerId, gameState.phase, isHumanTurn, isPlaybackBusy, pending]);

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
    }
  }, [showHumanPending]);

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

  const selectedNodeInfo = useMemo(() => {
    if (!selectedNodeId) return null;
    const meta = config.map.nodes.find((n) => n.id === selectedNodeId);
    const rt = gameState.nodes[selectedNodeId];
    if (!meta || !rt) return null;
    return { meta, rt, def: TERRAIN_DEFINITIONS[rt.terrain] };
  }, [config.map.nodes, gameState.nodes, selectedNodeId]);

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

      {/* 顶部 HUD 纵向文档流（S03 顶栏 + S05 战况摘要条 + S04 锚定浮层 + S13/Toast，防窄屏换行遮挡） */}
      <div className="safe-pad-top safe-pad-left safe-pad-right pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-col gap-2 px-3 pt-2">
        <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto flex items-center gap-3 rounded-lg border border-border-bronze bg-surface-parchment px-3 py-2 shadow-(--shadow-hud)">
          <span className="text-heading text-ink-primary">{APP_COPY.gameTitle}</span>
          <div className="flex flex-col">
            <span className="text-caption text-ink-secondary">
              {gameState.options.endlessMode
                ? '无尽囤积模式'
                : gameState.options.victoryMode === 'elimination'
                  ? '仅淘汰清场'
                  : `目标 ${gameState.options.cashGoal.toLocaleString('en-US')}`}
            </span>
            <div className="flex items-center gap-2">
              <AtlasIcon id="badge_gold" size={18} />
              <span className="font-numeric-hud text-primary-deep">
                {human?.cash.toLocaleString('en-US') ?? 0}
              </span>
              {!gameState.options.endlessMode && gameState.options.victoryMode === 'dual' && (
                <div className="h-2 w-24 overflow-hidden rounded-sm bg-surface-parchment-deep">
                  <div
                    className="h-full bg-success transition-all"
                    style={{ width: `${goalProgress}%` }}
                  />
                </div>
              )}
            </div>
          </div>
          <div className="font-numeric-badge flex flex-wrap items-center gap-2 text-ink-secondary">
            <span className="inline-flex items-center gap-1">
              <AtlasIcon id="badge_timber" size={15} />
              <span>{human?.timber ?? 0}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <AtlasIcon id="badge_crystal" size={15} />
              <span>{human?.crystal ?? 0}</span>
            </span>
            <span className="inline-flex items-center gap-0.5" title={`区域印章 ${human?.stamps.length ?? 0}/5`}>
              {OUTER_ISLAND_IDS.map((islandId) => {
                const lit = human?.stamps.includes(islandId) ?? false;
                return (
                  <span
                    key={islandId}
                    className={`inline-flex rounded-full p-0.5 transition-opacity ${
                      lit
                        ? 'bg-danger-soft ring-1 ring-danger'
                        : 'bg-surface-parchment-deep/70 opacity-45 grayscale'
                    }`}
                  >
                    <AtlasIcon id={getStampIconId(islandId)} size={14} />
                  </span>
                );
              })}
              <span className="ml-1">{human?.stamps.length ?? 0}/5</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded border border-border-bronze bg-surface-cloud px-1.5 py-0.5 text-caption text-primary-deep">
              <AtlasIcon id="badge_vault" size={14} />
              {formatTemplate(APP_COPY.vaultBadge, {
                level: human?.vaultLevel ?? 1,
                name: VAULT_LEVEL_NAMES[human?.vaultLevel ?? 1] ?? '行囊',
              })}
            </span>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-border-bronze bg-surface-parchment px-3 py-2 shadow-(--shadow-hud)">
          <span className="font-numeric-badge text-ink-primary">R{gameState.turn}</span>
          <span className="inline-flex items-center gap-1 text-caption text-crystal">
            <AtlasIcon id={getWeatherIconId(gameState.weather)} size={16} />
            {formatTemplate(APP_COPY.weatherEffect, {
              name: WEATHER_NAMES[gameState.weather],
              ...WEATHER_MULTIPLIERS[gameState.weather],
            })}
          </span>
          <span className="text-caption text-ink-secondary">
            当前：{activePlayer?.name ?? gameState.activePlayerId}
          </span>
          {leaderSummary && (
            <button
              type="button"
              data-popover-root="true"
              disabled={showHumanPending}
              aria-expanded={!showHumanPending && activePopover === 'rivals'}
              onClick={() => togglePopover('rivals')}
              className={`atlas-focus-ring flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-65 ${
                leaderSummary.anyWarning
                  ? 'border-warning bg-warning-soft text-warning motion-safe:animate-pulse enabled:hover:bg-warning-soft/90'
                  : activePopover === 'rivals'
                    ? 'border-primary-deep bg-primary/25 text-ink-primary'
                    : 'border-border-bronze bg-surface-cloud text-ink-primary enabled:hover:bg-surface-parchment-alt'
              }`}
            >
              <PlayerCrestIcon playerId={leaderSummary.leader.id} size={18} />
              <div className="flex flex-col leading-tight">
                <span className="text-caption font-semibold">
                  {leaderSummary.aliveCount === 0
                    ? APP_COPY.leaderAllBankrupt
                    : formatTemplate(APP_COPY.leaderBadgeLabel, {
                        name: leaderSummary.leader.name,
                      })}
                </span>
                <span className="font-numeric-badge text-caption opacity-90">
                  {leaderSummary.aliveCount === 0
                    ? `(${leaderSummary.aliveCount}/${leaderSummary.totalCount})`
                    : `${leaderSummary.leader.cash.toLocaleString('en-US')}${
                        leaderSummary.showGoalPct ? ` · ${leaderSummary.pct}%` : ''
                      } (${leaderSummary.aliveCount}/${leaderSummary.totalCount})`}
                </span>
              </div>
            </button>
          )}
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
            onClick={restartGame}
            className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud px-3 text-caption text-ink-primary hover:bg-surface-parchment-alt"
          >
            重开
          </button>
        </div>
      </header>

        {/* 顶栏下方次级交互栈（S05 战况条 + S04 对手快览 + S13 选目标条 + 错误 Toast） */}
        <div className="relative flex w-full flex-col items-center gap-2">
          {/* S05 高优战况摘要条（固定节奏有序播演，不含倍速与快进） */}
          <BattleTickerBar
            disabled={showHumanPending}
            onFocusNode={(nodeId) => rendererRef.current?.focusNode(nodeId, 1.15, 'manual')}
          />

          {/* S04 全员对手快览浮层 */}
          {activePopover === 'rivals' && !showHumanPending && (
            <RivalGlancePopover
              onFocusAi={(aiId) => rendererRef.current?.focusPlayer(aiId, false)}
            />
          )}

          {/* S13 全图/桥头选目标取消条 */}
          {targetingState && humanCanUseMarket && (
            <div
              role="status"
              className="pointer-events-auto z-30 flex w-full max-w-2xl items-center justify-between gap-3 rounded-full border border-border-bronze bg-ink-primary px-4 py-2 text-caption text-ink-inverse shadow-(--shadow-modal)"
            >
              <div className="min-w-0">
                <span className="font-semibold text-primary">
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

      {/* 桌面端悬停 120ms 只读节点浮卡 */}
      <NodeHoverTooltip />

      {/* 选中节点简卡（未勘探秘境保持云雾遮蔽不泄密，已揭开节点展示手绘图标与归属纹章） */}
      {selectedNodeInfo && !pending && (() => {
        const isFoggedSecret =
          selectedNodeInfo.meta.isSecret && !selectedNodeInfo.rt.secretDiscovered;
        const cardIconId = isFoggedSecret
          ? 'badge_secret_fog'
          : (getBuildingIconId(selectedNodeInfo.rt.level, selectedNodeInfo.rt.evolution) ??
              getTerrainIconId(selectedNodeInfo.rt.terrain));
        return (
          <aside className="safe-pad-left fixed bottom-24 left-3 z-20 w-68 rounded-lg border border-border-bronze bg-surface-cloud p-3 shadow-(--shadow-drawer)">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="inline-flex items-center gap-1.5 text-title text-ink-primary">
                  <AtlasIcon id={cardIconId} size={18} />
                  <span className="truncate">
                    {isFoggedSecret ? '未勘探秘境' : selectedNodeInfo.meta.name}
                  </span>
                </h3>
                {isFoggedSecret ? (
                  <p className="mt-1 text-caption text-ink-secondary">
                    云雾笼罩中 · 首次踏入将揭开真实地貌与首登奇遇
                  </p>
                ) : (
                  <p className="mt-0.5 flex flex-wrap items-center gap-1 text-caption text-ink-secondary">
                    <span>{selectedNodeInfo.def.name}</span>
                    {selectedNodeInfo.rt.ownerId && (
                      <span className="inline-flex items-center gap-1 text-ink-primary">
                        <span>·</span>
                        <PlayerCrestIcon playerId={selectedNodeInfo.rt.ownerId} size={13} />
                        <span>
                          {gameState.players[selectedNodeInfo.rt.ownerId]?.name ??
                            selectedNodeInfo.rt.ownerId}
                        </span>
                      </span>
                    )}
                    {selectedNodeInfo.rt.level > 0 && (
                      <span className="font-numeric-badge">· Lv.{selectedNodeInfo.rt.level}</span>
                    )}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => selectNode(null)}
                className="atlas-focus-ring min-h-[44px] min-w-[44px] shrink-0 cursor-pointer rounded text-caption text-ink-muted hover:text-ink-primary"
              >
                关闭
              </button>
            </div>
            {!isFoggedSecret &&
              selectedNodeInfo.rt.ownerId &&
              selectedNodeInfo.rt.ownerId !== gameState.activePlayerId &&
              !selectedNodeInfo.rt.mortgaged && (
                <p className="font-numeric-badge mt-2 text-danger">
                  过路费：
                  {
                    calculateNodeToll(
                      gameState,
                      selectedNodeInfo.meta.id,
                      gameState.activePlayerId,
                      config,
                    ).total
                  }
                </p>
              )}
          </aside>
        );
      })()}

      {/* 底部行动栏 */}
      <footer className="safe-pad-bottom fixed inset-x-0 bottom-0 z-20 flex justify-center px-3 pb-3">
        <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-border-bronze bg-surface-parchment px-4 py-2 shadow-(--shadow-hud)">
          <button
            type="button"
            disabled={!humanCanUseMarket}
            aria-pressed={activeDrawer === 'items'}
            title={humanCanUseMarket ? '打开道具与遗物（1）' : APP_COPY.itemsUnavailable}
            onClick={() => useUiStore.getState().toggleDrawer('items')}
            className={`atlas-focus-ring min-h-[44px] min-w-[116px] cursor-pointer rounded-md border px-3 text-label transition-colors disabled:cursor-not-allowed disabled:border-border-hairline disabled:bg-surface-parchment-deep disabled:text-ink-muted ${
              activeDrawer === 'items'
                ? 'border-primary-deep bg-primary text-ink-primary ring-2 ring-primary-deep/35'
                : 'border-border-bronze bg-surface-cloud text-ink-primary enabled:hover:bg-surface-parchment-alt'
            }`}
          >
            道具（1）{' '}
            <span className="font-numeric-badge">
              {human?.items.length ?? 0}/{MAX_INVENTORY_SIZE}
            </span>
          </button>
          <button
            type="button"
            disabled={!humanCanUseMarket}
            aria-pressed={activeDrawer === 'market'}
            title={humanCanUseMarket ? '打开浮空黑市（2）' : '当前不是你的可交易阶段'}
            onClick={() => useUiStore.getState().toggleDrawer('market')}
            className={`atlas-focus-ring min-h-[44px] min-w-[116px] cursor-pointer rounded-md border px-3 text-label transition-colors disabled:cursor-not-allowed disabled:border-border-hairline disabled:bg-surface-parchment-deep disabled:text-ink-muted ${
              activeDrawer === 'market'
                ? 'border-primary-deep bg-primary text-ink-primary ring-2 ring-primary-deep/35'
                : 'border-border-bronze bg-surface-cloud text-ink-primary enabled:hover:bg-surface-parchment-alt'
            }`}
          >
            浮空黑市（2）
          </button>
          <button
            type="button"
            disabled={!humanCanUseMarket}
            aria-pressed={activeDrawer === 'estates'}
            title={humanCanUseMarket ? '打开领地与抵押（3）' : '当前不是你的可操作阶段'}
            onClick={() => useUiStore.getState().toggleDrawer('estates')}
            className={`atlas-focus-ring min-h-[44px] min-w-[116px] cursor-pointer rounded-md border px-3 text-label transition-colors disabled:cursor-not-allowed disabled:border-border-hairline disabled:bg-surface-parchment-deep disabled:text-ink-muted ${
              activeDrawer === 'estates'
                ? 'border-primary-deep bg-primary text-ink-primary ring-2 ring-primary-deep/35'
                : 'border-border-bronze bg-surface-cloud text-ink-primary enabled:hover:bg-surface-parchment-alt'
            }`}
          >
            领地（3）
          </button>
          <button
            type="button"
            disabled={!humanCanUseMarket}
            aria-pressed={activeDrawer === 'talents'}
            title={humanCanUseMarket ? '打开天赋与悬赏（4）' : '当前不是你的可操作阶段'}
            onClick={() => useUiStore.getState().toggleDrawer('talents')}
            className={`atlas-focus-ring min-h-[44px] min-w-[116px] cursor-pointer rounded-md border px-3 text-label transition-colors disabled:cursor-not-allowed disabled:border-border-hairline disabled:bg-surface-parchment-deep disabled:text-ink-muted ${
              activeDrawer === 'talents'
                ? 'border-primary-deep bg-primary text-ink-primary ring-2 ring-primary-deep/35'
                : 'border-border-bronze bg-surface-cloud text-ink-primary enabled:hover:bg-surface-parchment-alt'
            }`}
          >
            天赋（4）
          </button>
          {isHumanTurn && !isPlaybackBusy && gameState.phase === 'PRE_ROLL_ACTION' && !pending && (
            <button
              type="button"
              onClick={() => {
                clearTransientUi();
                dispatch({ type: 'ROLL_DICE', actorId: gameState.activePlayerId });
              }}
              className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary px-6 text-label text-ink-primary hover:bg-primary-hover"
            >
              掷骰行动（Space）
            </button>
          )}
          {isHumanTurn && !isPlaybackBusy && gameState.phase === 'POST_ROLL_ACTION' && !pending && (
            <button
              type="button"
              onClick={() => {
                clearTransientUi();
                dispatch({ type: 'END_TURN', actorId: gameState.activePlayerId });
              }}
              className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary px-6 text-label text-ink-primary hover:bg-primary-hover"
            >
              结束回合（Space）
            </button>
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
            <button
              type="button"
              onClick={restartGame}
              className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary px-6 text-label text-ink-primary"
            >
              再来一局
            </button>
          )}
        </div>
      </footer>

      {activeDrawer === 'items' && humanCanUseMarket && <ItemsDrawer />}
      {activeDrawer === 'market' && humanCanUseMarket && <MarketDrawer />}
      {activeDrawer === 'estates' && humanCanUseMarket && (
        <EstatesDrawer onFocusNode={(nodeId) => rendererRef.current?.focusNode(nodeId, 1.15)} />
      )}
      {activeDrawer === 'talents' && humanCanUseMarket && <TalentsDrawer />}

      {/* S11 岔路预判卡（与地图高亮分支双向联动，支持直点地图高亮分支行进） */}
      {showHumanPending && pending?.kind === 'JUNCTION_CHOICE' && (
        <div className="safe-pad-bottom pointer-events-none fixed inset-x-0 bottom-20 z-30 flex justify-center px-3">
          <div className="pointer-events-auto w-full max-w-2xl rounded-xl border border-border-bronze bg-surface-cloud/96 p-3.5 shadow-(--shadow-modal)">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-heading text-ink-primary">
                选择行进方向（剩余 <span className="tabular-nums">{pending.remainingSteps}</span> 步）
              </h2>
              <span className="text-caption text-primary-deep">
                也可直接点击地图上的高亮分支节点行进
              </span>
            </div>
            <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {pending.options.map((optId, idx) => {
                const node = config.map.nodes.find((n) => n.id === optId);
                const info = pending.lookaheads[optId];
                return (
                  <button
                    key={optId}
                    type="button"
                    onMouseEnter={() => setHoveredJunctionOptionIndex(idx)}
                    onMouseLeave={() => setHoveredJunctionOptionIndex(null)}
                    onFocus={() => setHoveredJunctionOptionIndex(idx)}
                    onBlur={() => setHoveredJunctionOptionIndex(null)}
                    onClick={() => {
                      setHoveredJunctionOptionIndex(null);
                      dispatch({ type: 'CHOOSE_JUNCTION', actorId: pending.playerId, nextNodeId: optId });
                    }}
                    className="atlas-focus-ring min-h-[56px] cursor-pointer rounded-lg border border-border-bronze bg-surface-parchment p-3 text-left transition-colors hover:bg-surface-parchment-alt"
                  >
                    <div className="text-title text-ink-primary">{node?.name ?? optId}</div>
                    <div className="mt-1 flex flex-wrap gap-1.5 text-caption">
                      {(info?.checkpoints.length ?? 0) > 0 && (
                        <span className="rounded bg-success-soft px-1.5 py-0.5 text-success tabular-nums">
                          检查点 {info?.checkpoints.length}
                        </span>
                      )}
                      {(info?.secrets.length ?? 0) > 0 && (
                        <span className="rounded bg-relic-soft px-1.5 py-0.5 text-relic tabular-nums">
                          未勘探秘境 {info?.secrets.length}
                        </span>
                      )}
                      {(info?.checkpoints.length ?? 0) === 0 && (info?.secrets.length ?? 0) === 0 && (
                        <span className="text-ink-secondary">前方廊道可继续探索</span>
                      )}
                    </div>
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
                onPointerDown={() => setPeeking(true)}
                onPointerUp={() => setPeeking(false)}
                onPointerLeave={() => setPeeking(false)}
                onPointerCancel={() => setPeeking(false)}
                className="atlas-focus-ring pointer-events-auto min-h-[36px] cursor-pointer rounded border border-border-hairline bg-surface-cloud px-2.5 text-caption text-ink-secondary"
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
                onPointerDown={() => setPeeking(true)}
                onPointerUp={() => setPeeking(false)}
                onPointerLeave={() => setPeeking(false)}
                onPointerCancel={() => setPeeking(false)}
                className="atlas-focus-ring pointer-events-auto min-h-[36px] cursor-pointer rounded border border-border-hairline bg-surface-cloud px-2.5 text-caption text-ink-secondary"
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
                <button
                  type="button"
                  disabled={!debtPreview.canDeclareBankrupt}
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
                  className="min-h-[44px] cursor-pointer rounded-md border border-ink-primary bg-danger px-4 text-label text-ink-inverse disabled:bg-surface-parchment-deep disabled:text-ink-muted"
                >
                  {debtPreview.canDeclareBankrupt ? '宣告破产' : '仍可偿债'}
                </button>
              </div>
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
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
