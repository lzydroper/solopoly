import { useState, type ReactNode } from 'react';

interface DrawerShellProps {
  readonly ariaLabel: string;
  readonly title: string;
  readonly badges?: ReactNode;
  readonly subtitle?: ReactNode;
  readonly tall?: boolean;
  readonly compact?: boolean;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

/**
 * 统一抽屉外壳（S07 / S08 / S09 / S10 共用）：
 * - 统一宽屏尺寸与固定高度，避免切换抽屉时宽窄/高低跳动
 * - 外层 overflow-hidden + 独立 GPU 合成层，内层滚动区，避免 WebGPU 画布上的顶部黑影与切页残影
 * - 移动端标题区支持 touch-none + pointerCapture 下滑关闭
 */
export function DrawerShell({
  ariaLabel,
  title,
  badges,
  subtitle,
  tall = false,
  compact = false,
  onClose,
  children,
}: DrawerShellProps) {
  const [dragStartY, setDragStartY] = useState<number | null>(null);

  const heightClass = tall
    ? 'max-h-[72dvh] md:h-[min(74vh,640px)]'
    : compact
      ? 'h-auto max-h-[min(64dvh,460px)] md:max-h-[min(56vh,420px)]'
      : 'max-h-[68dvh] md:atlas-drawer-height';

  return (
    <aside
      role="dialog"
      aria-label={ariaLabel}
      className={`safe-pad-bottom fixed inset-x-0 bottom-0 z-30 mx-auto flex w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl border-t border-border-bronze/90 bg-surface-parchment/96 backdrop-blur-md shadow-(--shadow-drawer) isolate [backface-visibility:hidden] [transform:translateZ(0)] md:bottom-20 md:w-[calc(100%-1.5rem)] md:rounded-2xl md:border ${heightClass}`}
    >
      {/* 移动端底部滑出抓手条 */}
      <div aria-hidden="true" className="flex justify-center pt-2 pb-0.5 md:hidden">
        <span className="h-1 w-10 rounded-full bg-border-bronze/60" />
      </div>
      <div
        className="flex shrink-0 touch-none items-center justify-between gap-3 border-b border-border-hairline/80 bg-surface-parchment/95 px-4 py-2.5 md:px-5 md:py-3"
        onPointerDown={(event) => {
          if (event.pointerType !== 'mouse') {
            event.currentTarget.setPointerCapture(event.pointerId);
            setDragStartY(event.clientY);
          }
        }}
        onPointerUp={(event) => {
          if (dragStartY !== null && event.clientY - dragStartY > 24) {
            onClose();
          }
          setDragStartY(null);
        }}
        onPointerCancel={() => setDragStartY(null)}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-heading text-ink-primary">{title}</h2>
            {badges}
          </div>
          {subtitle && <p className="mt-1 text-caption text-ink-secondary">{subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="atlas-focus-ring min-h-[44px] min-w-[44px] shrink-0 cursor-pointer rounded-md border border-border-hairline bg-surface-cloud px-3 text-caption text-ink-secondary hover:text-ink-primary"
        >
          关闭
        </button>
      </div>

      <div className="atlas-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>
    </aside>
  );
}
