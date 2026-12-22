import { APP_COPY, formatTemplate } from '../../config/copyTemplates.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import type { NodeId } from '../../types/ids.ts';

interface BattleTickerBarProps {
  readonly onFocusNode?: (nodeId: NodeId) => void;
  readonly disabled?: boolean;
}

/**
 * S05 高优战况摘要条（D3：严格固定节奏播演，严禁挂载任何倍速或一键快进按钮）。
 * 常态单行展示最新高优转折，点击展开最近 10 条简史。
 */
export function BattleTickerBar({ onFocusNode, disabled = false }: BattleTickerBarProps) {
  const tickerEntries = useGameStore((s) => s.tickerEntries);
  const activePopover = useUiStore((s) => s.activePopover);
  const togglePopover = useUiStore((s) => s.togglePopover);
  const closePopover = useUiStore((s) => s.closePopover);

  const isExpanded = !disabled && activePopover === 'ticker';
  const latest = tickerEntries[0] ?? null;
  const isDanger = latest?.tone === 'danger';
  const isWarning = latest?.tone === 'warning';

  return (
    <div
      data-popover-root="true"
      className="pointer-events-none flex w-full flex-col items-center"
    >
      <button
        type="button"
        disabled={disabled}
        aria-expanded={isExpanded}
        onClick={() => togglePopover('ticker')}
        className={`atlas-focus-ring pointer-events-auto flex min-h-[44px] w-full max-w-2xl cursor-pointer items-center justify-between gap-2 rounded-full border px-4 py-1.5 text-left shadow-(--shadow-hud) transition-colors disabled:cursor-not-allowed disabled:opacity-75 ${
          isDanger
            ? 'border-danger bg-danger-soft text-danger enabled:hover:bg-danger-soft/90'
            : isWarning
              ? 'border-warning bg-warning-soft text-warning enabled:hover:bg-warning-soft/90'
              : 'border-border-bronze bg-surface-parchment-alt/95 text-ink-primary enabled:hover:bg-surface-parchment'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`font-numeric-badge shrink-0 rounded-full px-2 py-0.5 text-caption ${
              isDanger
                ? 'bg-danger text-ink-inverse'
                : isWarning
                  ? 'bg-warning text-ink-inverse'
                  : 'bg-surface-cloud text-ink-secondary'
            }`}
          >
            {latest ? `R${latest.turn}` : '战报'}
          </span>
          <span className="truncate text-caption font-medium tabular-nums">
            {latest ? latest.message : APP_COPY.tickerQuiet}
          </span>
        </div>
        <span className="font-numeric-badge shrink-0 text-caption opacity-85">
          {isExpanded ? '收起' : `战史 ${tickerEntries.length}`}
        </span>
      </button>

      {isExpanded && (
        <section
          role="region"
          aria-label="高优战况简史"
          className="pointer-events-auto mt-2 w-full max-w-2xl rounded-xl border border-border-bronze bg-surface-cloud p-3 shadow-(--shadow-drawer)"
        >
          <div className="flex items-center justify-between border-b border-border-hairline pb-2">
            <h3 className="text-label text-ink-primary">
              {formatTemplate(APP_COPY.tickerHistoryTitle, { count: tickerEntries.length })}
            </h3>
            <button
              type="button"
              onClick={closePopover}
              className="atlas-focus-ring min-h-[44px] min-w-[44px] cursor-pointer rounded-md border border-border-hairline bg-surface-parchment px-2.5 text-caption text-ink-primary hover:bg-surface-parchment-alt"
            >
              关闭
            </button>
          </div>
          {tickerEntries.length === 0 ? (
            <p className="py-4 text-center text-caption text-ink-muted">{APP_COPY.tickerQuiet}</p>
          ) : (
            <ul className="mt-2 flex max-h-64 flex-col gap-2 overflow-y-auto pr-0.5">
              {tickerEntries.map((item) => {
                const rowTone =
                  item.tone === 'danger'
                    ? 'border-danger/60 bg-danger-soft/65 text-danger'
                    : item.tone === 'warning'
                      ? 'border-warning/60 bg-warning-soft/65 text-warning'
                      : 'border-border-hairline bg-surface-parchment/60 text-ink-primary';
                const content = (
                  <>
                    <span className="font-numeric-badge shrink-0 rounded bg-surface-cloud px-1.5 py-0.5 text-caption text-ink-secondary">
                      R{item.turn}
                    </span>
                    <span className="min-w-0 flex-1 text-caption tabular-nums">{item.message}</span>
                    {item.focusNodeId && (
                      <span className="shrink-0 text-caption underline">定位</span>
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
                        className={`atlas-focus-ring flex min-h-[44px] w-full cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-left ${rowTone}`}
                      >
                        {content}
                      </button>
                    ) : (
                      <div
                        className={`flex min-h-[44px] w-full items-center gap-2 rounded-lg border px-3 py-2 ${rowTone}`}
                      >
                        {content}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
