import { useEffect, useMemo, useState } from 'react';
import { WEATHER_NAMES } from '../../config/copyTemplates.ts';
import {
  ITEM_DEFINITIONS,
  MYSTERY_EVENTS,
  RELIC_DEFINITIONS,
} from '../../config/entities.ts';
import { ALL_ITEM_IDS, ALL_RELIC_IDS } from '../../engine/state.ts';
import {
  getLatestBoardRendererTelemetry,
  type RendererTelemetry,
} from '../../renderer/BoardRenderer.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import {
  MYSTERY_EVENT_IDS,
  type EventId,
  type ItemId,
  type NodeId,
  type PlayerId,
  type RelicId,
  type WeatherId,
} from '../../types/ids.ts';
import { logger, type LogEntry } from '../../utils/logger.ts';
import {
  applyDevGrantItem,
  applyDevGrantRelic,
  applyDevResourceDelta,
  applyDevSetSeed,
  applyDevSetWeather,
  applyDevTeleport,
  applyDevTriggerDebt,
  applyDevTriggerEvolution,
  applyDevTriggerMystery,
  parseGameStateSnapshot,
  serializeGameStateSnapshot,
} from './debugHelpers.ts';

interface DebugDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

const WEATHER_OPTIONS: readonly WeatherId[] = [
  'clear',
  'crystal_tide',
  'bountiful',
  'storm_market',
];

function formatLogLines(logs: readonly LogEntry[]): string {
  return logs
    .map((entry) => {
      const ts = new Date(entry.ts).toISOString();
      const meta = entry.meta ? ` ${JSON.stringify(entry.meta)}` : '';
      return `[${ts}][${entry.level}][${entry.domain}] ${entry.message}${meta}`;
    })
    .join('\n');
}

export default function DebugDrawer({ open, onClose }: DebugDrawerProps) {
  const gameState = useGameStore((s) => s.gameState);
  const localPlayerId = useGameStore((s) => s.localPlayerId);
  const config = useGameStore((s) => s.config);
  const devForcedDice = useGameStore((s) => s.devForcedDice ?? null);
  const setDevForcedDice = useGameStore((s) => s.setDevForcedDice);
  const applyDevGameState = useGameStore((s) => s.applyDevGameState);
  const hydrateSavedRun = useGameStore((s) => s.hydrateSavedRun);
  const activeScreen = useUiStore((s) => s.activeScreen);
  const enterGame = useUiStore((s) => s.enterGame);

  const [telemetry, setTelemetry] = useState<RendererTelemetry>(() =>
    getLatestBoardRendererTelemetry(),
  );
  const [logs, setLogs] = useState<readonly LogEntry[]>(() => logger.getRecentLogs());
  const [targetPlayerId, setTargetPlayerId] = useState<PlayerId>(localPlayerId);
  const [seedInput, setSeedInput] = useState<string>(() => String(gameState.rngState));
  const [selectedItemId, setSelectedItemId] = useState<ItemId>(ALL_ITEM_IDS[0] ?? 'remote_dice');
  const [selectedRelicId, setSelectedRelicId] = useState<RelicId>(
    ALL_RELIC_IDS[0] ?? 'golden_abacus',
  );
  const [selectedNodeId, setSelectedNodeId] = useState<NodeId>(
    config.map.nodes[0]?.id ?? 'harbor_01',
  );
  const [selectedMysteryId, setSelectedMysteryId] = useState<EventId>(
    MYSTERY_EVENT_IDS[0] ?? 'astral_tidepool',
  );
  const [debtAmountInput, setDebtAmountInput] = useState<string>('1200');
  const [snapshotJson, setSnapshotJson] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const refresh = (): void => {
      setTelemetry(getLatestBoardRendererTelemetry());
      setLogs(logger.getRecentLogs());
    };
    refresh();
    const timer = window.setInterval(refresh, 500);
    return () => window.clearInterval(timer);
  }, [open]);

  const effectivePlayerId: PlayerId = useMemo(() => {
    if (gameState.players[targetPlayerId]) {
      return targetPlayerId;
    }
    return gameState.playerOrder[0] ?? localPlayerId;
  }, [gameState.players, gameState.playerOrder, localPlayerId, targetPlayerId]);

  if (!open) {
    return null;
  }

  const targetPlayer = gameState.players[effectivePlayerId];
  const humanPlayerId: PlayerId | null =
    gameState.players[localPlayerId]?.isHuman
      ? localPlayerId
      : gameState.players.human?.isHuman
        ? 'human'
        : (gameState.playerOrder.find((pid) => gameState.players[pid]?.isHuman) ?? null);

  const notify = (msg: string): void => {
    setStatusMessage(msg);
  };

  const resolveInteractiveTarget = (
    sceneLabel: string,
  ): { readonly playerId: PlayerId; readonly reroutedToHuman: boolean } | null => {
    if (targetPlayer?.isHuman) {
      if (targetPlayer.bankrupt) {
        notify(`目标人类玩家已破产，无法直触${sceneLabel}`);
        return null;
      }
      return { playerId: effectivePlayerId, reroutedToHuman: false };
    }
    const humanPlayer = humanPlayerId ? gameState.players[humanPlayerId] : undefined;
    if (!humanPlayerId || !humanPlayer || humanPlayer.bankrupt) {
      notify(`未找到未破产人类玩家，无法直触${sceneLabel}弹窗`);
      return null;
    }
    return { playerId: humanPlayerId, reroutedToHuman: true };
  };

  const ensureInGame = (): void => {
    if (activeScreen !== 'game') {
      enterGame();
    }
  };

  const handleCopyText = async (text: string, successLabel: string): Promise<void> => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        notify(successLabel);
        return;
      }
      notify('当前环境不支持剪贴板 API，请手动全选复制');
    } catch {
      notify('复制失败，请手动复制文本内容');
    }
  };

  const handleExportSnapshot = (): void => {
    const json = serializeGameStateSnapshot(gameState);
    setSnapshotJson(json);
    void handleCopyText(json, '已导出快照并复制到剪贴板');
  };

  const handleDownloadSnapshot = (): void => {
    const json = serializeGameStateSnapshot(gameState);
    setSnapshotJson(json);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `dafuwen-snapshot-t${gameState.turn}.json`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('已触发 JSON 快照文件下载');
  };

  const handleImportSnapshot = (): void => {
    const res = parseGameStateSnapshot(snapshotJson);
    if (!res.ok) {
      notify(res.error);
      return;
    }
    ensureInGame();
    hydrateSavedRun(res.state);
    notify(`快照恢复成功（第 ${res.state.turn} 回合）`);
  };

  return (
    <aside
      aria-label="DEV 调试抽屉"
      className="fixed inset-y-0 right-0 z-[60] flex w-full max-w-[390px] flex-col border-l border-border-bronze bg-surface-parchment/95 text-ink-primary shadow-(--shadow-modal) backdrop-blur-md"
    >
      <header className="flex items-center justify-between border-b border-border-bronze/60 px-3.5 py-2.5">
        <div>
          <div className="text-body font-bold tracking-wide text-primary-deep">
            DEV 调试抽屉
          </div>
          <div className="text-[11px] text-ink-secondary">
            Ctrl+Shift+D 切换 · 仅开发环境可见
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="atlas-focus-ring flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg border border-border-bronze/70 bg-surface-elevated px-2.5 text-caption font-semibold text-ink-primary hover:bg-black/5"
        >
          关闭
        </button>
      </header>

      {statusMessage && (
        <div className="border-b border-border-bronze/40 bg-primary/10 px-3.5 py-1.5 text-[12px] font-medium text-primary-deep">
          {statusMessage}
        </div>
      )}

      <div className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3 text-[12px]">
        {/* 1. 性能与渲染遥测 */}
        <section className="rounded-xl border border-border-bronze/50 bg-surface-elevated/80 p-2.5">
          <div className="mb-1.5 font-semibold text-primary-deep">渲染与引擎遥测</div>
          <div className="grid grid-cols-2 gap-1.5 tabular-nums">
            <div className="rounded-lg bg-black/5 px-2 py-1">
              FPS：<span className="font-bold">{telemetry.fps}</span>
            </div>
            <div className="rounded-lg bg-black/5 px-2 py-1">
              后端：<span className="font-bold uppercase">{telemetry.backend}</span>
            </div>
            <div className="rounded-lg bg-black/5 px-2 py-1">
              Pixi 纹理：<span className="font-bold">{telemetry.textureCount}</span>（
              {Math.round(telemetry.estimatedTextureBytes / 1024)} KB）
            </div>
            <div className="rounded-lg bg-black/5 px-2 py-1">
              粒子 / 飘字：
              <span className="font-bold">
                {telemetry.activeParticles} / {telemetry.activeFloatingTexts}
              </span>
            </div>
            <div className="col-span-2 rounded-lg bg-black/5 px-2 py-1">
              回合：<span className="font-bold">R{gameState.turn}</span> · 阶段：
              <span className="font-mono font-semibold">{gameState.phase}</span> · 行动：
              <span className="font-bold">{gameState.activePlayerId}</span>
            </div>
          </div>
        </section>

        {/* 2. 种子与指定下次骰点 */}
        <section className="rounded-xl border border-border-bronze/50 bg-surface-elevated/80 p-2.5">
          <div className="mb-1.5 font-semibold text-primary-deep">
            随机种子与指定下次骰点
          </div>
          <div className="mb-2 flex items-center justify-between text-[11px] text-ink-secondary tabular-nums">
            <span>当前 rngState：{gameState.rngState}</span>
            <span className="font-mono">
              0x{(gameState.rngState >>> 0).toString(16).padStart(8, '0')}
            </span>
          </div>
          <div className="mb-2 flex gap-1.5">
            <input
              type="text"
              value={seedInput}
              onChange={(e) => setSeedInput(e.target.value)}
              placeholder="输入字符串或 uint32 种子"
              className="min-w-0 flex-1 rounded-lg border border-border-bronze/60 bg-white/80 px-2 py-1 text-[12px] text-ink-primary"
            />
            <button
              type="button"
              onClick={() => {
                applyDevGameState?.(applyDevSetSeed(gameState, seedInput));
                setDevForcedDice?.(null);
                notify(`已更新 rngState（源：${seedInput}）`);
              }}
              className="cursor-pointer rounded-lg border border-border-bronze bg-primary/15 px-2.5 py-1 font-semibold text-primary-deep hover:bg-primary/25"
            >
              覆写种子
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-ink-secondary">指定人类下次骰点：</span>
            {[1, 2, 3, 4, 5, 6].map((d) => {
              const active = devForcedDice === d;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => {
                    setDevForcedDice?.(active ? null : d);
                    notify(active ? '已取消指定骰点' : `人类下次掷骰将固定为 ${d} 点`);
                  }}
                  className={`h-8 w-8 cursor-pointer rounded-lg border font-bold tabular-nums ${
                    active
                      ? 'border-primary bg-primary text-ink-inverse'
                      : 'border-border-bronze/60 bg-white/70 text-ink-primary hover:bg-black/5'
                  }`}
                >
                  {d}
                </button>
              );
            })}
            {devForcedDice !== null && (
              <button
                type="button"
                onClick={() => {
                  setDevForcedDice?.(null);
                  notify('已清除指定骰点');
                }}
                className="cursor-pointer rounded-lg border border-border-bronze/50 px-2 py-1 text-[11px] hover:bg-black/5"
              >
                清除
              </button>
            )}
          </div>
        </section>

        {/* 3. 目标玩家与一键发资源/道具/遗物 */}
        <section className="rounded-xl border border-border-bronze/50 bg-surface-elevated/80 p-2.5">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-semibold text-primary-deep">资源 / 道具 / 遗物发放</span>
            <select
              aria-label="选择目标玩家"
              value={effectivePlayerId}
              onChange={(e) => setTargetPlayerId(e.target.value)}
              className="rounded-md border border-border-bronze/60 bg-white/80 px-1.5 py-0.5 text-[11px]"
            >
              {gameState.playerOrder.map((pid) => (
                <option key={pid} value={pid}>
                  {gameState.players[pid]?.name ?? pid} ({pid})
                </option>
              ))}
            </select>
          </div>
          {targetPlayer && (
            <div className="mb-2 text-[11px] text-ink-secondary tabular-nums">
              现金 {targetPlayer.cash} · 建材 {targetPlayer.timber} · 秘晶 {targetPlayer.crystal} ·
              位置 {targetPlayer.position}
            </div>
          )}
          <div className="mb-2 grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => {
                applyDevGameState?.(applyDevResourceDelta(gameState, effectivePlayerId, { cash: 1000 }));
                notify(`已为 ${effectivePlayerId} 发放 +1000 金币`);
              }}
              className="cursor-pointer rounded-lg border border-border-bronze/60 bg-white/80 py-1 font-semibold tabular-nums hover:bg-black/5"
            >
              +1000G
            </button>
            <button
              type="button"
              onClick={() => {
                applyDevGameState?.(applyDevResourceDelta(gameState, effectivePlayerId, { cash: 5000 }));
                notify(`已为 ${effectivePlayerId} 发放 +5000 金币`);
              }}
              className="cursor-pointer rounded-lg border border-border-bronze/60 bg-white/80 py-1 font-semibold tabular-nums hover:bg-black/5"
            >
              +5000G
            </button>
            <button
              type="button"
              onClick={() => {
                applyDevGameState?.(applyDevResourceDelta(gameState, effectivePlayerId, { timber: 5 }));
                notify(`已为 ${effectivePlayerId} 发放 +5 建材`);
              }}
              className="cursor-pointer rounded-lg border border-border-bronze/60 bg-white/80 py-1 font-semibold tabular-nums hover:bg-black/5"
            >
              +5 建材
            </button>
            <button
              type="button"
              onClick={() => {
                applyDevGameState?.(applyDevResourceDelta(gameState, effectivePlayerId, { crystal: 5 }));
                notify(`已为 ${effectivePlayerId} 发放 +5 秘晶`);
              }}
              className="cursor-pointer rounded-lg border border-border-bronze/60 bg-white/80 py-1 font-semibold tabular-nums hover:bg-black/5"
            >
              +5 秘晶
            </button>
          </div>
          <div className="mb-1.5 flex gap-1.5">
            <select
              aria-label="选择发放道具"
              value={selectedItemId}
              onChange={(e) => setSelectedItemId(e.target.value as ItemId)}
              className="min-w-0 flex-1 rounded-lg border border-border-bronze/60 bg-white/80 px-2 py-1"
            >
              {ALL_ITEM_IDS.map((id) => (
                <option key={id} value={id}>
                  {ITEM_DEFINITIONS[id]?.name ?? id} ({id})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                applyDevGameState?.(applyDevGrantItem(gameState, effectivePlayerId, selectedItemId));
                notify(`已发放道具：${ITEM_DEFINITIONS[selectedItemId]?.name ?? selectedItemId}`);
              }}
              className="cursor-pointer rounded-lg border border-border-bronze bg-primary/15 px-2.5 py-1 font-semibold text-primary-deep hover:bg-primary/25"
            >
              发道具
            </button>
          </div>
          <div className="flex gap-1.5">
            <select
              aria-label="选择发放遗物"
              value={selectedRelicId}
              onChange={(e) => setSelectedRelicId(e.target.value as RelicId)}
              className="min-w-0 flex-1 rounded-lg border border-border-bronze/60 bg-white/80 px-2 py-1"
            >
              {ALL_RELIC_IDS.map((id) => (
                <option key={id} value={id}>
                  {RELIC_DEFINITIONS[id]?.name ?? id} ({id})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                applyDevGameState?.(applyDevGrantRelic(gameState, effectivePlayerId, selectedRelicId));
                notify(`已发放遗物：${RELIC_DEFINITIONS[selectedRelicId]?.name ?? selectedRelicId}`);
              }}
              className="cursor-pointer rounded-lg border border-border-bronze bg-primary/15 px-2.5 py-1 font-semibold text-primary-deep hover:bg-primary/25"
            >
              发遗物
            </button>
          </div>
        </section>

        {/* 4. 天象 / 瞬移 / 奇遇 / 进化 / 债务速测 */}
        <section className="rounded-xl border border-border-bronze/50 bg-surface-elevated/80 p-2.5">
          <div className="mb-1.5 font-semibold text-primary-deep">
            天象 / 瞬移 / 场景直触
          </div>
          <div className="mb-2 grid grid-cols-2 gap-1.5">
            {WEATHER_OPTIONS.map((w) => {
              const active = gameState.weather === w;
              return (
                <button
                  key={w}
                  type="button"
                  onClick={() => {
                    applyDevGameState?.(applyDevSetWeather(gameState, w));
                    notify(`已切换天象：${WEATHER_NAMES[w] ?? w}`);
                  }}
                  className={`cursor-pointer rounded-lg border px-2 py-1 text-left font-medium ${
                    active
                      ? 'border-primary bg-primary text-ink-inverse'
                      : 'border-border-bronze/60 bg-white/80 text-ink-primary hover:bg-black/5'
                  }`}
                >
                  {WEATHER_NAMES[w] ?? w}
                </button>
              );
            })}
          </div>
          <div className="mb-2 flex gap-1.5">
            <select
              aria-label="选择瞬移节点"
              value={selectedNodeId}
              onChange={(e) => setSelectedNodeId(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-border-bronze/60 bg-white/80 px-2 py-1"
            >
              {config.map.nodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.id} · {node.name} ({node.terrain})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                if (targetPlayer?.bankrupt) {
                  notify(`${effectivePlayerId} 已破产，无法瞬移`);
                  return;
                }
                ensureInGame();
                applyDevGameState?.(applyDevTeleport(gameState, effectivePlayerId, selectedNodeId));
                notify(`已将 ${effectivePlayerId} 瞬移至 ${selectedNodeId}`);
              }}
              className="cursor-pointer rounded-lg border border-border-bronze bg-primary/15 px-2.5 py-1 font-semibold text-primary-deep hover:bg-primary/25"
            >
              瞬移
            </button>
          </div>
          <div className="mb-2 flex gap-1.5">
            <select
              aria-label="选择直触奇遇"
              value={selectedMysteryId}
              onChange={(e) => setSelectedMysteryId(e.target.value as EventId)}
              className="min-w-0 flex-1 rounded-lg border border-border-bronze/60 bg-white/80 px-2 py-1"
            >
              {MYSTERY_EVENT_IDS.map((evId) => (
                <option key={evId} value={evId}>
                  {MYSTERY_EVENTS[evId]?.title ?? evId}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                const resolved = resolveInteractiveTarget('奇遇');
                if (!resolved) return;
                ensureInGame();
                applyDevGameState?.(
                  applyDevTriggerMystery(gameState, resolved.playerId, selectedMysteryId),
                );
                const title = MYSTERY_EVENTS[selectedMysteryId]?.title ?? selectedMysteryId;
                notify(
                  resolved.reroutedToHuman
                    ? `弹窗仅面向人类显示，已为人类直触奇遇：${title}`
                    : `已直触奇遇：${title}`,
                );
              }}
              className="cursor-pointer rounded-lg border border-border-bronze bg-primary/15 px-2.5 py-1 font-semibold text-primary-deep hover:bg-primary/25"
            >
              触奇遇
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const resolved = resolveInteractiveTarget('Lv.4 进化');
                if (!resolved) return;
                ensureInGame();
                applyDevGameState?.(
                  applyDevTriggerEvolution(gameState, resolved.playerId, config.map.nodes),
                );
                notify(
                  resolved.reroutedToHuman
                    ? '弹窗仅面向人类显示，已为人类直触 Lv.4 进化决策弹窗'
                    : '已直触 Lv.4 进化决策弹窗',
                );
              }}
              className="cursor-pointer rounded-lg border border-border-bronze bg-primary/15 px-2.5 py-1 font-semibold text-primary-deep hover:bg-primary/25"
            >
              直触 Lv.4 进化
            </button>
            <input
              type="number"
              min={100}
              step={100}
              value={debtAmountInput}
              onChange={(e) => setDebtAmountInput(e.target.value)}
              aria-label="债务欠款额"
              className="w-20 rounded-lg border border-border-bronze/60 bg-white/80 px-2 py-1 tabular-nums"
            />
            <button
              type="button"
              onClick={() => {
                const resolved = resolveInteractiveTarget('债务赎身');
                if (!resolved) return;
                ensureInGame();
                const parsedDue = Number(debtAmountInput);
                const normalizedDue = Math.max(
                  100,
                  Math.round(Number.isFinite(parsedDue) && parsedDue > 0 ? parsedDue : 1200),
                );
                applyDevGameState?.(applyDevTriggerDebt(gameState, resolved.playerId, normalizedDue));
                notify(
                  resolved.reroutedToHuman
                    ? `弹窗仅面向人类显示，已为人类直触债务赎身（欠款 ${normalizedDue}）`
                    : `已直触债务赎身（欠款 ${normalizedDue}）`,
                );
              }}
              className="cursor-pointer rounded-lg border border-danger/60 bg-danger-soft px-2.5 py-1 font-semibold text-danger hover:bg-danger/20"
            >
              直触债务赎身
            </button>
          </div>
        </section>

        {/* 5. JSON 快照导入导出 */}
        <section className="rounded-xl border border-border-bronze/50 bg-surface-elevated/80 p-2.5">
          <div className="mb-1.5 font-semibold text-primary-deep">JSON 快照导入 / 导出</div>
          <div className="mb-1.5 flex gap-1.5">
            <button
              type="button"
              onClick={handleExportSnapshot}
              className="flex-1 cursor-pointer rounded-lg border border-border-bronze bg-primary/15 py-1 font-semibold text-primary-deep hover:bg-primary/25"
            >
              导出并复制
            </button>
            <button
              type="button"
              onClick={handleDownloadSnapshot}
              className="flex-1 cursor-pointer rounded-lg border border-border-bronze/60 bg-white/80 py-1 font-semibold hover:bg-black/5"
            >
              下载 JSON
            </button>
            <button
              type="button"
              onClick={handleImportSnapshot}
              className="flex-1 cursor-pointer rounded-lg border border-primary bg-primary py-1 font-semibold text-ink-inverse hover:opacity-90"
            >
              校验导入
            </button>
          </div>
          <textarea
            value={snapshotJson}
            onChange={(e) => setSnapshotJson(e.target.value)}
            rows={4}
            placeholder="在此粘贴 GameState 或 ActiveRunRecord JSON 快照"
            className="w-full rounded-lg border border-border-bronze/60 bg-white/80 p-1.5 font-mono text-[11px] text-ink-primary"
          />
        </section>

        {/* 6. 最近 100 条环形诊断日志 */}
        <section className="rounded-xl border border-border-bronze/50 bg-surface-elevated/80 p-2.5">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-semibold text-primary-deep tabular-nums">
              诊断日志（{logs.length}/100）
            </span>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const text = formatLogLines(logs);
                  void handleCopyText(text || '（日志为空）', `已复制 ${logs.length} 条诊断日志`);
                }}
                className="cursor-pointer rounded-md border border-border-bronze bg-primary/15 px-2 py-0.5 text-[11px] font-semibold text-primary-deep hover:bg-primary/25"
              >
                一键复制
              </button>
              <button
                type="button"
                onClick={() => {
                  logger.clearLogs();
                  setLogs([]);
                  notify('已清空环形诊断日志');
                }}
                className="cursor-pointer rounded-md border border-border-bronze/60 bg-white/80 px-2 py-0.5 text-[11px] hover:bg-black/5"
              >
                清空
              </button>
            </div>
          </div>
          <div className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-border-bronze/40 bg-black/5 p-1.5 font-mono text-[10px]">
            {logs.length === 0 ? (
              <div className="text-ink-secondary">暂无日志记录</div>
            ) : (
              [...logs].reverse().map((entry, idx) => (
                <div key={`${entry.ts}-${idx}`} className="break-all leading-snug">
                  <span className="font-bold">[{entry.level}]</span>
                  <span className="text-primary-deep">[{entry.domain}]</span> {entry.message}
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </aside>
  );
}
