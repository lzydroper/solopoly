import { useState, type ReactNode } from 'react';
import type { AtlasIconId } from '../../assets/svg/index.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore, type DrawerId } from '../../state/uiStore.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { CloseButton } from '../primitives/CloseButton.tsx';
import { SegmentedControl } from '../primitives/SegmentedControl.tsx';

interface DrawerShellProps {
  readonly ariaLabel: string;
  readonly title: string;
  readonly badges?: ReactNode;
  /** 固定在抽屉底部的常驻信息/交互条（不随上方列表滚动，绝不顶动网格） */
  readonly footer?: ReactNode;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

const DRAWER_TABS: readonly {
  readonly id: DrawerId;
  readonly label: string;
  readonly iconId: AtlasIconId;
}[] = [
  { id: 'items', label: '道具', iconId: 'item_remote_dice' },
  { id: 'market', label: '黑市', iconId: 'tile_market' },
  { id: 'estates', label: '领地', iconId: 'building_lv2_manor' },
  { id: 'talents', label: '天赋', iconId: 'relic_astral_prism' },
];

/**
 * 统一固定高度抽屉外壳（全站 4 个底栏抽屉锁死同一高度，切 Tab 顶边 0px 跳变）：
 * - 移动端 64dvh / 桌面端 min(60vh, 520px)
 * - 移动端因贴底滑出盖住底栏，顶部保留 4 合 1 分段切换栏；桌面端由底栏常驻切换，零重复
 */
export function DrawerShell({
  ariaLabel,
  title,
  badges,
  footer,
  onClose,
  children,
}: DrawerShellProps) {
  const [dragStartY, setDragStartY] = useState<number | null>(null);
  const planning = useGameStore(s => s.gameState.activePlayerId !== s.localPlayerId);
  const activeDrawer = useUiStore((s) => s.activeDrawer);
  const openDrawer = useUiStore((s) => s.openDrawer);

  return (
    <aside
      role="dialog"
      aria-label={ariaLabel}
      className="atlas-glass-panel atlas-animate-sheet hud-drawer-landscape-compact fixed inset-x-0 bottom-0 z-40 mx-auto flex h-[64dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl border pb-[var(--safe-bottom,0px)] md:bottom-[4.5rem] md:h-[min(calc(100dvh-9rem),520px)] md:w-[calc(100%-1.5rem)] md:rounded-2xl md:pb-0"
    >
      {/* 移动端顶部拖手条 */}
      <div
        aria-hidden="true"
        className="flex shrink-0 touch-none justify-center pt-2 pb-1 md:hidden"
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
        <span className="h-1 w-10 rounded-full bg-border-bronze/55" />
      </div>

      {/* 移动端顶部：4 合 1 快捷 Tab 栏 + 关闭键 */}
      <div
        className="flex shrink-0 touch-none items-center justify-between gap-2 border-b border-border-hairline/70 px-3 py-2 md:hidden"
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
        <SegmentedControl
          ariaLabel="策略面板切换"
          size="sm"
          fullWidth
          value={activeDrawer ?? 'items'}
          onChange={openDrawer}
          className="flex-1"
          options={DRAWER_TABS.map((tab) => ({
            value: tab.id,
            label: tab.label,
            icon: <AtlasIcon id={tab.iconId} size={14} className="shrink-0" />,
          }))}
        />

        <CloseButton ariaLabel="关闭面板" onClick={onClose} />
      </div>

      {/* 移动端紧凑数值徽章条 */}
      {badges && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-border-hairline/55 bg-surface-cloud/45 px-3.5 py-1.5 md:hidden">
          {badges}
        </div>
      )}

      {/* 桌面端顶部：单行清爽标题 + 数值徽章 + 关闭键 */}
      <div className="hidden shrink-0 items-center justify-between gap-3 border-b border-border-hairline/70 px-5 py-2.5 md:flex">
        <div className="flex min-w-0 items-center gap-3">
          <h2 className="shrink-0 text-heading text-ink-primary">{title}</h2>
          {badges && (
            <>
              <span aria-hidden="true" className="h-4 w-px shrink-0 bg-border-hairline/80" />
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">{badges}</div>
            </>
          )}
        </div>
        <CloseButton ariaLabel="关闭面板" onClick={onClose} />
      </div>

      <div className="atlas-scrollbar min-h-0 flex-1 overflow-y-auto px-3.5 py-2.5 md:px-5 md:py-3">
        {planning && <p className="mb-2 text-caption font-bold text-primary-deep">筹划中 · 仅供查看，轮到你时可操作</p>}
        {children}
      </div>

      {footer && (
        <div className="shrink-0 border-t border-border-hairline/70 bg-surface-cloud/75 px-3.5 py-2.5 md:px-5">
          {footer}
        </div>
      )}
    </aside>
  );
}
