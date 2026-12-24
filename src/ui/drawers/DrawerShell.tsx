import { useState, type ReactNode } from 'react';
import type { AtlasIconId } from '../../assets/svg/index.ts';
import { MAX_INVENTORY_SIZE } from '../../config/constants.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore, type DrawerId } from '../../state/uiStore.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';

interface DrawerShellProps {
  readonly ariaLabel: string;
  readonly title: string;
  readonly badges?: ReactNode;
  readonly tall?: boolean;
  readonly compact?: boolean;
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
 * 统一固定高度抽屉外壳（PC & 手机共享统一星象/羊皮纸设计语言）：
 * - 全端统一固定高度（手机 72dvh / PC min(68vh, 580px)），切 Tab 窗口顶边纹丝不动
 * - 手机端因贴底滑出盖住底栏，顶部保留 4 合 1 导航 Tab 栏；PC 端由底栏常驻切换，顶部仅显示标题 + 数值徽章 + 关闭，零重复
 */
export function DrawerShell({
  ariaLabel,
  title,
  badges,
  onClose,
  children,
}: DrawerShellProps) {
  const [dragStartY, setDragStartY] = useState<number | null>(null);
  const activeDrawer = useUiStore((s) => s.activeDrawer);
  const openDrawer = useUiStore((s) => s.openDrawer);
  const itemCount = useGameStore(
    (s) => s.gameState.players[s.localPlayerId]?.items.length ?? 0,
  );

  return (
    <aside
      role="dialog"
      aria-label={ariaLabel}
      className="safe-pad-bottom safe-pad-left safe-pad-right hud-drawer-landscape-compact fixed inset-x-0 bottom-0 z-30 mx-auto flex h-[72dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl border-t-2 border-t-primary/65 border-x border-border-bronze/85 bg-surface-parchment shadow-(--shadow-drawer) md:bottom-[4.5rem] md:h-[min(68vh,580px)] md:w-[calc(100%-1.5rem)] md:rounded-2xl md:border md:border-t-2 md:border-t-primary/70"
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
        className="flex shrink-0 touch-none items-center justify-between gap-2 border-b border-border-hairline/75 bg-surface-parchment px-3 py-2 md:hidden"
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
        <div
          role="tablist"
          aria-label="策略面板切换"
          className="grid flex-1 grid-cols-4 gap-1 rounded-xl bg-surface-cloud/80 p-1"
        >
          {DRAWER_TABS.map((tab) => {
            const active = activeDrawer === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => openDrawer(tab.id)}
                className={`atlas-focus-ring flex min-h-[38px] cursor-pointer items-center justify-center gap-1 rounded-lg px-1.5 text-caption font-semibold transition-colors ${
                  active
                    ? 'bg-primary text-ink-primary shadow-(--shadow-tile)'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                <AtlasIcon id={tab.iconId} size={14} className="shrink-0" />
                <span>{tab.label}</span>
                {tab.id === 'items' && itemCount > 0 && (
                  <span className="font-numeric-badge text-[10px] opacity-85">
                    {itemCount}/{MAX_INVENTORY_SIZE}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="关闭面板"
          className="atlas-focus-ring flex h-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border-hairline/80 bg-surface-cloud/85 px-3 text-caption font-medium text-ink-secondary hover:text-ink-primary"
        >
          关闭
        </button>
      </div>

      {/* 移动端紧凑数值徽章条 */}
      {badges && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-border-hairline/55 bg-surface-cloud/45 px-3.5 py-1.5 md:hidden">
          {badges}
        </div>
      )}

      {/* 桌面端顶部：单行清爽标题 + 数值徽章 + 关闭键（由底栏常驻 Tab 切换，零重复） */}
      <div className="hidden shrink-0 items-center justify-between gap-3 border-b border-border-hairline/75 bg-surface-parchment px-5 py-3 md:flex">
        <div className="flex min-w-0 items-center gap-3">
          <h2 className="shrink-0 text-heading text-ink-primary">{title}</h2>
          {badges && (
            <>
              <span aria-hidden="true" className="h-4 w-px shrink-0 bg-border-hairline/80" />
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">{badges}</div>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭面板"
          className="atlas-focus-ring flex h-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border-hairline/80 bg-surface-cloud/90 px-3.5 text-caption font-medium text-ink-secondary transition-colors hover:border-border-bronze hover:text-ink-primary"
        >
          关闭
        </button>
      </div>

      <div className="atlas-scrollbar min-h-0 flex-1 overflow-y-auto px-3.5 py-3 md:px-5 md:py-4">
        {children}
      </div>
    </aside>
  );
}
