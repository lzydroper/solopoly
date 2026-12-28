import { useState, type ReactNode } from 'react';
import { useUiStore } from '../../state/uiStore.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';

interface CameraControlRailProps {
  readonly routing?: boolean;
  readonly onFocusActive: () => void;
  readonly onFitAll: () => void;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onOpenCompendium?: () => void;
  readonly hasUnseenCompendium?: boolean;
  /** 联机快捷短语等附属按钮，放置于右下角镜头按钮正上方 */
  readonly topSlot?: ReactNode;
}

/**
 * S06 右侧悬浮镜头控制条（DESIGN.md camera-control-rail）：
 * - 桌面端（md+）：纵向 5 枚 >= 44×44px 常驻按钮（聚焦 F / 全图 M / + / - / 图鉴）
 * - 移动端（< md）：默认折叠为单枚 >= 44×44px 镜头按钮（位于底栏上方右侧，避让顶栏与地图主视野），点击展开
 */
export function CameraControlRail({
  routing,
  onFocusActive,
  onFitAll,
  onZoomIn,
  onZoomOut,
  onOpenCompendium,
  hasUnseenCompendium = false,
  topSlot,
}: CameraControlRailProps) {
  const cameraUi = useUiStore((s) => s.cameraUi);
  const activePopover = useUiStore((s) => s.activePopover);
  const closePopover = useUiStore((s) => s.closePopover);
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const isEmoteOpen = activePopover === 'emote';

  const renderButtons = (collapseAfterTap: boolean) => (
    <>
      <button
        type="button"
        onClick={() => {
          onFocusActive();
          if (collapseAfterTap) setMobileExpanded(false);
        }}
        aria-pressed={cameraUi.autoFollow}
        aria-label={cameraUi.autoFollow ? '正在自动追踪当前棋子' : '聚焦当前棋子并开启追踪'}
        className={`atlas-focus-ring flex h-11 w-11 cursor-pointer items-center justify-center rounded-md border text-ink-primary transition-colors ${
          cameraUi.autoFollow
            ? 'border-border-bronze bg-primary font-semibold'
            : 'border-border-hairline bg-surface-parchment hover:bg-surface-parchment-alt'
        }`}
      >
        <span className="text-caption leading-none font-semibold">
          {cameraUi.autoFollow ? '追踪' : '聚焦'}
        </span>
      </button>

      <button
        type="button"
        onClick={() => {
          onFitAll();
          if (collapseAfterTap) setMobileExpanded(false);
        }}
        aria-label="全图总览"
        className="atlas-focus-ring flex h-11 w-11 cursor-pointer items-center justify-center rounded-md border border-border-hairline bg-surface-parchment text-ink-primary transition-colors hover:bg-surface-parchment-alt"
      >
        <span className="text-caption leading-none font-semibold">全图</span>
      </button>

      <button
        type="button"
        disabled={!cameraUi.canZoomIn}
        onClick={onZoomIn}
        aria-label="放大地图"
        className="atlas-focus-ring font-numeric-hud flex h-11 w-11 cursor-pointer items-center justify-center rounded-md border border-border-hairline bg-surface-parchment text-ink-primary transition-colors enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:bg-surface-parchment-deep disabled:text-ink-muted disabled:opacity-45"
      >
        +
      </button>

      <button
        type="button"
        disabled={!cameraUi.canZoomOut}
        onClick={onZoomOut}
        aria-label="缩小地图"
        className="atlas-focus-ring font-numeric-hud flex h-11 w-11 cursor-pointer items-center justify-center rounded-md border border-border-hairline bg-surface-parchment text-ink-primary transition-colors enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:bg-surface-parchment-deep disabled:text-ink-muted disabled:opacity-45"
      >
        -
      </button>

      <button
        type="button"
        onClick={() => {
          onOpenCompendium?.();
          if (collapseAfterTap) setMobileExpanded(false);
        }}
        aria-label={hasUnseenCompendium ? '收藏图鉴（有新收录条目）' : '收藏图鉴'}
        className="atlas-focus-ring relative flex h-11 w-11 cursor-pointer flex-col items-center justify-center rounded-md border border-border-hairline bg-surface-parchment text-ink-primary transition-colors hover:bg-surface-parchment-alt"
      >
        <AtlasIcon id="relic_junction_compass" size={18} />
        <span className="text-[10px] leading-none">图鉴</span>
        {hasUnseenCompendium && (
          <span
            aria-hidden="true"
            className="absolute top-1 right-1 h-2 w-2 rounded-full bg-danger"
          />
        )}
      </button>
    </>
  );

  return (
    <>
      {/* 桌面端常驻镜头控制条 */}
      <aside
        aria-label="地图镜头控制"
        style={{ top: 'calc(var(--safe-top, 0px) + 5rem)' }}
        className="atlas-glass-surface pointer-events-auto fixed right-[calc(var(--safe-right,0px)+0.75rem)] z-20 hidden flex-col gap-1.5 rounded-xl border p-1.5 md:flex"
      >
        {renderButtons(false)}
      </aside>

      {/* 桌面端右下角独立附属槽位（如联机快捷短语；展开时提升至 z-40 避免被 z-32 详情卡/通知遮挡） */}
      {topSlot && (
        <div
          style={{ bottom: routing ? "calc(var(--safe-bottom, 0px) + 7.5rem)" : "calc(var(--safe-bottom, 0px) + 5rem)" }}
          className={`pointer-events-auto fixed right-[calc(var(--safe-right,0px)+0.75rem)] hidden md:flex ${
            isEmoteOpen ? 'z-40' : 'z-20'
          }`}
        >
          {topSlot}
        </div>
      )}

      {/* 移动端折叠镜头按钮（贴近单行底栏上方右侧，附属短语钮位于镜头按钮正上方） */}
      <aside
        aria-label="地图镜头控制"
        style={{ bottom: routing ? "calc(var(--safe-bottom, 0px) + 7.5rem)" : "calc(var(--safe-bottom, 0px) + 5rem)" }}
        className={`pointer-events-auto fixed right-[calc(var(--safe-right,0px)+0.75rem)] flex flex-col items-end gap-2 md:hidden ${
          isEmoteOpen ? 'z-40' : 'z-20'
        }`}
      >
        {!mobileExpanded && topSlot}
        {mobileExpanded && (
          <div className="atlas-glass-surface atlas-animate-popover flex flex-col gap-1.5 rounded-xl border p-1.5">
            {renderButtons(true)}
          </div>
        )}
        <button
          type="button"
          onClick={() => {
            setMobileExpanded((prev) => {
              const next = !prev;
              if (next) {
                closePopover();
              }
              return next;
            });
          }}
          aria-expanded={mobileExpanded}
          aria-label={
            mobileExpanded
              ? '收起镜头控制'
              : hasUnseenCompendium
                ? '展开镜头控制（图鉴有新收录条目）'
                : '展开镜头控制'
          }
          className={`atlas-focus-ring relative flex h-11 w-11 cursor-pointer flex-col items-center justify-center rounded-xl border transition-colors ${
            mobileExpanded
              ? 'border-border-bronze bg-primary text-ink-primary shadow-(--shadow-hud)'
              : 'atlas-glass-surface text-ink-primary hover:bg-surface-parchment-alt'
          }`}
        >
          <AtlasIcon id="relic_junction_compass" size={18} />
          <span className="text-[10px] leading-none font-semibold">
            {mobileExpanded ? '收起' : '镜头'}
          </span>
          {!mobileExpanded && hasUnseenCompendium && (
            <span
              aria-hidden="true"
              className="absolute top-1 right-1 h-2 w-2 rounded-full bg-danger"
            />
          )}
        </button>
      </aside>
    </>
  );
}
