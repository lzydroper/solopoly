import { useEffect, useState } from 'react';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import type { NodeId } from '../../types/ids.ts';

interface BattleAnnouncementBannerProps {
  readonly onFocusNode?: (nodeId: NodeId) => void;
}

const ANNOUNCEMENT_AUTO_HIDE_MS = 5500;

/**
 * S05 重要时刻弹出式战报公告：
 * - 平常完全隐藏不占地图中央视野
 * - 当出现重大战况转折（断桥/开桥、强买、Lv.4 进化、掠夺、虹吸、机器人爆奖、破产、80% 急报）时自动弹出
 * - 5.5 秒后自动淡出消失，或随时点击 × 立即关闭
 */
export function BattleAnnouncementBanner({ onFocusNode }: BattleAnnouncementBannerProps) {
  const tickerEntries = useGameStore((s) => s.tickerEntries);
  const latest = tickerEntries[0] ?? null;
  const latestId = latest?.id ?? null;

  const [dismissedId, setDismissedId] = useState<string | null>(null);

  useEffect(() => {
    if (!latestId) return;
    const timer = setTimeout(() => {
      setDismissedId(latestId);
    }, ANNOUNCEMENT_AUTO_HIDE_MS);
    return () => clearTimeout(timer);
  }, [latestId]);

  if (!latest || dismissedId === latest.id) {
    return null;
  }

  const isDanger = latest.tone === 'danger';
  const isWarning = latest.tone === 'warning';

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-[calc(var(--safe-top,0px)+4.6rem)] z-30 flex justify-center px-3"
    >
      <div
        className={`pointer-events-auto flex w-full max-w-xl items-center justify-between gap-2 rounded-xl border px-3.5 py-2 backdrop-blur-md shadow-(--shadow-modal) transition-all ${
          isDanger
            ? 'border-danger bg-danger-soft/95 text-danger'
            : isWarning
              ? 'border-warning bg-warning-soft/95 text-warning'
              : 'border-border-bronze bg-surface-parchment/95 text-ink-primary'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`font-numeric-badge shrink-0 rounded-full px-2 py-0.5 text-[11px] ${
              isDanger
                ? 'bg-danger text-ink-inverse'
                : isWarning
                  ? 'bg-warning text-ink-inverse'
                  : 'bg-primary text-ink-primary'
            }`}
          >
            急报 · R{latest.turn}
          </span>
          <span className="truncate text-caption font-semibold tabular-nums">
            {latest.message}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {latest.focusNodeId && onFocusNode && (
            <button
              type="button"
              onClick={() => {
                if (latest.focusNodeId) {
                  onFocusNode(latest.focusNodeId);
                }
                setDismissedId(latest.id);
              }}
              className="atlas-focus-ring min-h-[36px] cursor-pointer rounded-md border border-current/30 bg-surface-cloud/80 px-2.5 text-caption font-semibold hover:bg-surface-cloud"
            >
              定位
            </button>
          )}
          <button
            type="button"
            aria-label="关闭公告"
            onClick={() => setDismissedId(latest.id)}
            className="atlas-focus-ring flex h-9 w-9 cursor-pointer items-center justify-center rounded-md text-label font-bold opacity-80 hover:bg-black/5 hover:opacity-100"
          >
            ×
          </button>
        </div>
      </div>
    </div>
  );
}

interface BattleLogPopoverProps {
  readonly onFocusNode?: (nodeId: NodeId) => void;
}

/**
 * 完整实时战况信息流浮层（顶层 z-40，压在右侧镜头条之上绝不被遮挡）：
 * - 默认展示类似原型的全量实时战况日志（掷骰、买卖、收租、盖章、奇遇、AI 动向等）
 * - 支持一键切换「全部动态 / 重大转折」，走神回看局势一目了然
 */
export function BattleLogPopover({ onFocusNode }: BattleLogPopoverProps) {
  const battleLogs = useGameStore((s) => s.battleLogs);
  const tickerEntries = useGameStore((s) => s.tickerEntries);
  const closePopover = useUiStore((s) => s.closePopover);
  const [filterMode, setFilterMode] = useState<'all' | 'major'>('all');

  const items =
    filterMode === 'major'
      ? tickerEntries.map((item) => ({
          id: item.id,
          turn: item.turn,
          tone: item.tone,
          message: item.message,
          focusNodeId: item.focusNodeId,
        }))
      : battleLogs;

  return (
    <section
      role="dialog"
      data-popover-root="true"
      aria-label="实时战况日志"
      className="pointer-events-auto fixed right-[calc(var(--safe-right,0px)+0.85rem)] top-[calc(var(--safe-top,0px)+4.6rem)] z-40 flex max-h-[calc(100dvh-6.2rem)] w-[min(440px,calc(100vw-var(--safe-right,0px)-1.7rem))] flex-col overflow-hidden rounded-2xl border border-border-bronze bg-surface-cloud shadow-(--shadow-modal) [contain:layout_paint]"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border-hairline bg-surface-parchment/90 px-4 py-3">
        <div>
          <h2 className="text-title text-ink-primary">实时战况日志</h2>
          <p className="text-caption text-ink-secondary">
            按时间倒序记录各回合动态 · 点击带定位条可平滑移镜
          </p>
        </div>
        <button
          type="button"
          onClick={closePopover}
          className="atlas-focus-ring min-h-[44px] min-w-[44px] shrink-0 cursor-pointer rounded-lg border border-border-hairline bg-surface-cloud px-3 text-caption text-ink-primary hover:bg-surface-parchment-alt"
        >
          关闭
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b border-border-hairline/70 bg-surface-parchment/45 px-4 py-2">
        <button
          type="button"
          onClick={() => setFilterMode('all')}
          aria-pressed={filterMode === 'all'}
          className={`atlas-focus-ring min-h-[36px] cursor-pointer rounded-lg border px-3 text-caption font-semibold transition-colors ${
            filterMode === 'all'
              ? 'border-border-bronze bg-primary text-ink-primary'
              : 'border-border-hairline bg-surface-cloud text-ink-secondary hover:bg-surface-parchment'
          }`}
        >
          全部动态（{battleLogs.length}）
        </button>
        <button
          type="button"
          onClick={() => setFilterMode('major')}
          aria-pressed={filterMode === 'major'}
          className={`atlas-focus-ring min-h-[36px] cursor-pointer rounded-lg border px-3 text-caption font-semibold transition-colors ${
            filterMode === 'major'
              ? 'border-border-bronze bg-primary text-ink-primary'
              : 'border-border-hairline bg-surface-cloud text-ink-secondary hover:bg-surface-parchment'
          }`}
        >
          重大转折（{tickerEntries.length}）
        </button>
      </div>

      <div className="atlas-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
        {items.length === 0 ? (
          <p className="py-8 text-center text-caption text-ink-muted">
            {filterMode === 'major'
              ? '尚无重大战况转折（断桥、强买、进化、爆奖等将在此汇总）。'
              : '开局伊始，等待各位领主投骰启程…'}
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {items.map((item) => {
              const rowTone =
                item.tone === 'danger'
                  ? 'border-danger/50 bg-danger-soft/65 text-danger'
                  : item.tone === 'warning'
                    ? 'border-warning/50 bg-warning-soft/65 text-warning'
                    : item.tone === 'success'
                      ? 'border-success/40 bg-success-soft/55 text-success'
                      : item.tone === 'info'
                        ? 'border-crystal/35 bg-crystal-soft/45 text-ink-primary'
                        : 'border-border-hairline/75 bg-surface-parchment/55 text-ink-primary';

              const body = (
                <>
                  <span className="font-numeric-badge shrink-0 rounded bg-surface-cloud/90 px-1.5 py-0.5 text-[11px] text-ink-secondary">
                    R{item.turn}
                  </span>
                  <span className="min-w-0 flex-1 text-caption leading-snug tabular-nums">
                    {item.message}
                  </span>
                  {item.focusNodeId && (
                    <span className="shrink-0 text-[11px] font-semibold opacity-75">定位</span>
                  )}
                </>
              );

              return (
                <li key={item.id}>
                  {item.focusNodeId && onFocusNode ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (item.focusNodeId) {
                          onFocusNode(item.focusNodeId);
                        }
                        closePopover();
                      }}
                      className={`atlas-focus-ring flex min-h-[40px] w-full cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors hover:brightness-[0.98] ${rowTone}`}
                    >
                      {body}
                    </button>
                  ) : (
                    <div
                      className={`flex min-h-[40px] w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 ${rowTone}`}
                    >
                      {body}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
