import { useEffect, useMemo, useRef, useState } from 'react';
import {
  APP_COPY,
  ERROR_MESSAGE_TEMPLATES,
  formatTemplate,
  WEATHER_NAMES,
} from '../config/copyTemplates.ts';
import { TERRAIN_DEFINITIONS } from '../config/entities.ts';
import {
  calculateBuyoutCost,
  calculateBuyPrice,
  calculateMortgageValue,
  calculateNodeToll,
  calculateUpgradeCost,
  WEATHER_MULTIPLIERS,
} from '../engine/economy.ts';
import { BoardRenderer } from '../renderer/BoardRenderer.ts';
import { useGameStore } from '../state/gameStore.ts';

export function PlayableBoardView() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<BoardRenderer | null>(null);

  const config = useGameStore((s) => s.config);
  const gameState = useGameStore((s) => s.gameState);
  const selectedNodeId = useGameStore((s) => s.selectedNodeId);
  const lastError = useGameStore((s) => s.lastError);
  const dispatch = useGameStore((s) => s.dispatchCommand);
  const selectNode = useGameStore((s) => s.selectNode);
  const startNewGame = useGameStore((s) => s.startNewGame);
  const clearError = useGameStore((s) => s.clearError);

  const [sellTimber, setSellTimber] = useState(0);
  const [sellCrystal, setSellCrystal] = useState(0);
  const [mortgageIds, setMortgageIds] = useState<string[]>([]);
  const [peeking, setPeeking] = useState(false);

  const activePlayer = gameState.players[gameState.activePlayerId];
  const human = gameState.players.human;
  const pending = gameState.pendingInteraction;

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
        (ev.target instanceof HTMLElement && ev.target.isContentEditable)
      ) {
        return;
      }
      if (ev.key === 'f' || ev.key === 'F') {
        rendererRef.current?.focusPlayer(gameState.activePlayerId);
      } else if (ev.key === 'm' || ev.key === 'M') {
        rendererRef.current?.fitAll();
      } else if (ev.key === ' ') {
        ev.preventDefault();
        if (!pending && gameState.phase === 'PRE_ROLL_ACTION') {
          dispatch({ type: 'ROLL_DICE', actorId: gameState.activePlayerId });
        } else if (!pending && gameState.phase === 'POST_ROLL_ACTION') {
          dispatch({ type: 'END_TURN', actorId: gameState.activePlayerId });
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dispatch, gameState.activePlayerId, gameState.phase, pending]);

  const debtKey =
    pending?.kind === 'DEBT_LIQUIDATION' ? `${pending.playerId}:${pending.amountDue}` : '';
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

  return (
    <div className="relative h-full w-full overflow-hidden bg-surface-sky text-ink-primary">
      {/* PixiJS 命令式地图容器 */}
      <div ref={hostRef} className="absolute inset-0 h-full w-full" />

      {/* 顶栏 S03 */}
      <header className="safe-pad-top safe-pad-left safe-pad-right pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-2 px-3 pt-2">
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
          <div className="font-numeric-badge flex items-center gap-2 text-ink-secondary">
            <span>木 {human?.timber ?? 0}</span>
            <span>晶 {human?.crystal ?? 0}</span>
            <span>章 {human?.stamps.length ?? 0}/5</span>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-border-bronze bg-surface-parchment px-3 py-2 shadow-(--shadow-hud)">
          <span className="font-numeric-badge text-ink-primary">R{gameState.turn}</span>
          <span className="text-caption text-crystal">
            {formatTemplate(APP_COPY.weatherEffect, {
              name: WEATHER_NAMES[gameState.weather],
              ...WEATHER_MULTIPLIERS[gameState.weather],
            })}
          </span>
          <span className="text-caption text-ink-secondary">
            当前：{activePlayer?.name ?? gameState.activePlayerId}
          </span>
          <button
            type="button"
            onClick={() => startNewGame()}
            className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud px-3 text-caption text-ink-primary hover:bg-surface-parchment-alt"
          >
            重开
          </button>
        </div>
      </header>

      {/* 右侧镜头控制条 S06 */}
      <aside className="safe-pad-right fixed right-3 top-24 z-20 flex flex-col gap-2">
        {[
          { label: 'F', title: '聚焦当前棋子', onClick: () => rendererRef.current?.focusPlayer(gameState.activePlayerId) },
          { label: 'M', title: '全图总览', onClick: () => rendererRef.current?.fitAll() },
          { label: '+', title: '放大', onClick: () => rendererRef.current?.zoomBy(1.25) },
          { label: '-', title: '缩小', onClick: () => rendererRef.current?.zoomBy(0.8) },
        ].map((btn) => (
          <button
            key={btn.label}
            type="button"
            title={btn.title}
            aria-label={btn.title}
            onClick={btn.onClick}
            className="atlas-focus-ring min-h-[44px] min-w-[44px] cursor-pointer rounded-lg border border-border-bronze bg-surface-cloud text-label text-ink-primary shadow-(--shadow-hud) hover:bg-surface-parchment-alt"
          >
            {btn.label}
          </button>
        ))}
      </aside>

      {/* 选中节点简卡 */}
      {selectedNodeInfo && !pending && (
        <aside className="safe-pad-left fixed bottom-24 left-3 z-20 w-64 rounded-lg border border-border-bronze bg-surface-cloud p-3 shadow-(--shadow-drawer)">
          <div className="flex items-start justify-between">
            <div>
              <h3 className="text-title text-ink-primary">{selectedNodeInfo.meta.name}</h3>
              <p className="text-caption text-ink-secondary">
                {selectedNodeInfo.def.name}
                {selectedNodeInfo.rt.ownerId
                  ? ` · 归属 ${gameState.players[selectedNodeInfo.rt.ownerId]?.name ?? selectedNodeInfo.rt.ownerId}`
                  : ''}
                {selectedNodeInfo.rt.level > 0 ? ` · Lv.${selectedNodeInfo.rt.level}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => selectNode(null)}
              className="atlas-focus-ring min-h-[44px] min-w-[44px] cursor-pointer rounded text-caption text-ink-muted hover:text-ink-primary"
            >
              关闭
            </button>
          </div>
          {selectedNodeInfo.rt.ownerId && selectedNodeInfo.rt.ownerId !== gameState.activePlayerId && !selectedNodeInfo.rt.mortgaged && (
            <p className="font-numeric-badge mt-2 text-danger">
              过路费：{calculateNodeToll(gameState, selectedNodeInfo.meta.id, gameState.activePlayerId, config).total}
            </p>
          )}
        </aside>
      )}

      {/* 错误提示 Toast */}
      {lastError && (
        <div
          role="alert"
          className="fixed left-1/2 top-20 z-30 flex -translate-x-1/2 items-center gap-3 rounded-full border border-danger bg-danger-soft px-4 py-2 text-caption text-danger shadow-(--shadow-hud)"
        >
          <span>{formatTemplate(ERROR_MESSAGE_TEMPLATES[lastError.code], lastError.params)}</span>
          <button type="button" onClick={clearError} className="font-bold">
            关闭
          </button>
        </div>
      )}

      {/* 底部行动栏 */}
      <footer className="safe-pad-bottom fixed inset-x-0 bottom-0 z-20 flex justify-center px-3 pb-3">
        <div className="flex items-center gap-3 rounded-xl border border-border-bronze bg-surface-parchment px-4 py-2 shadow-(--shadow-hud)">
          {gameState.phase === 'PRE_ROLL_ACTION' && !pending && (
            <button
              type="button"
              onClick={() => dispatch({ type: 'ROLL_DICE', actorId: gameState.activePlayerId })}
              className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary px-6 text-label text-ink-primary hover:bg-primary-hover"
            >
              掷骰行动（Space）
            </button>
          )}
          {gameState.phase === 'POST_ROLL_ACTION' && !pending && (
            <button
              type="button"
              onClick={() => dispatch({ type: 'END_TURN', actorId: gameState.activePlayerId })}
              className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary px-6 text-label text-ink-primary hover:bg-primary-hover"
            >
              结束回合（Space）
            </button>
          )}
          {pending && (
            <span className="text-label text-primary-deep">请在弹出卡片中完成决策…</span>
          )}
          {gameState.phase === 'GAME_OVER' && (
            <button
              type="button"
              onClick={() => startNewGame()}
              className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary px-6 text-label text-ink-primary"
            >
              再来一局
            </button>
          )}
        </div>
      </footer>

      {/* S11 岔路预判卡 */}
      {pending?.kind === 'JUNCTION_CHOICE' && (
        <div className="safe-pad-bottom fixed inset-x-0 bottom-20 z-30 flex justify-center px-3">
          <div className="w-full max-w-2xl rounded-xl border border-border-bronze bg-surface-cloud p-4 shadow-(--shadow-modal)">
            <h2 className="text-heading text-ink-primary">
              岔路抉择（剩余 {pending.remainingSteps} 步）
            </h2>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {pending.options.map((optId) => {
                const node = config.map.nodes.find((n) => n.id === optId);
                const info = pending.lookaheads[optId];
                return (
                  <button
                    key={optId}
                    type="button"
                    onClick={() =>
                      dispatch({ type: 'CHOOSE_JUNCTION', actorId: pending.playerId, nextNodeId: optId })
                    }
                    className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-lg border border-border-bronze bg-surface-parchment p-3 text-left hover:bg-surface-parchment-alt"
                  >
                    <div className="text-title text-ink-primary">{node?.name ?? optId}</div>
                    <div className="mt-1 text-caption text-ink-secondary">
                      前瞻 6 步：检查点 {info?.checkpoints.length ?? 0} · 秘境 {info?.secrets.length ?? 0} · 可购地 {info?.buyableNodes.length ?? 0}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* S12 通用落点与关键抉择弹窗（支持按住窥视地图） */}
      {pending && pending.kind !== 'JUNCTION_CHOICE' && pending.kind !== 'DEBT_LIQUIDATION' && pending.kind !== 'VICTORY_PROMPT' && (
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
              <>
                <h2 className="text-heading">浮空黑市走私摊</h2>
                <div className="mt-4 flex flex-col gap-2">
                  <button type="button" onClick={() => dispatch({ type: 'RESOLVE_BLACK_MARKET_STALL', actorId: pending.playerId, action: { kind: 'BLIND_BOX' } })} className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary text-label">抽盲盒（{pending.blindBoxPrice} 金币）</button>
                  <button type="button" onClick={() => dispatch({ type: 'RESOLVE_BLACK_MARKET_STALL', actorId: pending.playerId, action: { kind: 'SKIP' } })} className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud text-label">离开</button>
                </div>
              </>
            )}

            {pending.kind === 'MYSTERY_CHOICE' && (
              <>
                <h2 className="text-heading text-relic">奇遇裂隙</h2>
                <div className="mt-4 flex gap-2">
                  <button type="button" onClick={() => dispatch({ type: 'RESOLVE_MYSTERY_CHOICE', actorId: pending.playerId, choice: 'SAFE' })} className="min-h-[44px] flex-1 cursor-pointer rounded-md border border-border-bronze bg-primary text-label">稳健（+180 金）</button>
                  <button type="button" onClick={() => dispatch({ type: 'RESOLVE_MYSTERY_CHOICE', actorId: pending.playerId, choice: 'RISKY' })} className="min-h-[44px] flex-1 cursor-pointer rounded-md border border-border-bronze bg-surface-cloud text-label">豪赌（+2晶 / -150金）</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* S14 强制交互式债务赎身面板（含抵押领地勾选与按住窥视地图） */}
      {pending?.kind === 'DEBT_LIQUIDATION' && debtPreview && (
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
      {pending?.kind === 'VICTORY_PROMPT' && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-scrim-ink/55 p-4">
          <div className="w-full max-w-md rounded-xl border-2 border-primary bg-surface-parchment p-6 text-center shadow-(--shadow-modal)">
            <h2 className="text-display text-primary-deep">
              {pending.reason === 'CASH_GOAL' ? '净现金达标胜利' : '群岛清场胜利'}
            </h2>
            <p className="mt-2 text-body text-ink-secondary">
              胜者：{gameState.players[pending.winnerId]?.name ?? pending.winnerId}
            </p>
            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => dispatch({ type: 'RESOLVE_VICTORY_PROMPT', actorId: gameState.activePlayerId, enterEndless: false })}
                className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary text-label text-ink-primary hover:bg-primary-hover"
              >
                宣告胜利并结案
              </button>
              {pending.reason === 'CASH_GOAL' && (
                <button
                  type="button"
                  onClick={() => dispatch({ type: 'RESOLVE_VICTORY_PROMPT', actorId: gameState.activePlayerId, enterEndless: true })}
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
