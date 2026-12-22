import { useUiStore } from '../../state/uiStore.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';

interface CameraControlRailProps {
  readonly onFocusActive: () => void;
  readonly onFitAll: () => void;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onOpenCompendium?: () => void;
}

/**
 * S06 右侧悬浮镜头控制条（DESIGN.md camera-control-rail）：
 * 纵向 5 枚 >= 44×44px 按钮（间距 8px）：聚焦棋子(F，追踪态亮鎏金)、全图总览(M)、放大(+)、缩小(-)、快捷图鉴。
 */
export function CameraControlRail({
  onFocusActive,
  onFitAll,
  onZoomIn,
  onZoomOut,
  onOpenCompendium,
}: CameraControlRailProps) {
  const cameraUi = useUiStore((s) => s.cameraUi);

  return (
    <aside
      aria-label="地图镜头控制"
      style={{ top: 'calc(var(--safe-top, 0px) + 5rem)' }}
      className="pointer-events-auto fixed right-[calc(var(--safe-right,0px)+0.75rem)] z-20 flex flex-col gap-1.5 rounded-xl border border-border-bronze/85 bg-surface-cloud/90 p-1.5 backdrop-blur-md shadow-(--shadow-hud)"
    >
      <button
        type="button"
        onClick={onFocusActive}
        aria-pressed={cameraUi.autoFollow}
        title="聚焦当前棋子并开启追踪 (F)"
        className={`atlas-focus-ring flex h-11 w-11 cursor-pointer flex-col items-center justify-center rounded-md border text-ink-primary transition-colors ${
          cameraUi.autoFollow
            ? 'border-border-bronze bg-primary font-semibold'
            : 'border-border-hairline bg-surface-parchment hover:bg-surface-parchment-alt'
        }`}
      >
        <span className="text-caption leading-none font-semibold">聚焦</span>
        <span className="font-numeric-badge text-[10px] opacity-75">F</span>
      </button>

      <button
        type="button"
        onClick={onFitAll}
        title="全图总览 (M)"
        className="atlas-focus-ring flex h-11 w-11 cursor-pointer flex-col items-center justify-center rounded-md border border-border-hairline bg-surface-parchment text-ink-primary transition-colors hover:bg-surface-parchment-alt"
      >
        <span className="text-caption leading-none font-semibold">全图</span>
        <span className="font-numeric-badge text-[10px] opacity-75">M</span>
      </button>

      <button
        type="button"
        disabled={!cameraUi.canZoomIn}
        onClick={onZoomIn}
        aria-label="放大地图"
        title="放大地图 (+)"
        className="atlas-focus-ring font-numeric-hud flex h-11 w-11 cursor-pointer items-center justify-center rounded-md border border-border-hairline bg-surface-parchment text-ink-primary transition-colors enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:bg-surface-parchment-deep disabled:text-ink-muted"
      >
        +
      </button>

      <button
        type="button"
        disabled={!cameraUi.canZoomOut}
        onClick={onZoomOut}
        aria-label="缩小地图"
        title="缩小地图 (-)"
        className="atlas-focus-ring font-numeric-hud flex h-11 w-11 cursor-pointer items-center justify-center rounded-md border border-border-hairline bg-surface-parchment text-ink-primary transition-colors enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:bg-surface-parchment-deep disabled:text-ink-muted"
      >
        -
      </button>

      <button
        type="button"
        onClick={onOpenCompendium}
        aria-label="航海收藏图鉴"
        title="航海收藏图鉴（Epic 4 完整开放）"
        className="atlas-focus-ring flex h-11 w-11 cursor-pointer flex-col items-center justify-center rounded-md border border-border-hairline bg-surface-parchment text-ink-primary transition-colors hover:bg-surface-parchment-alt"
      >
        <AtlasIcon id="relic_junction_compass" size={18} />
        <span className="text-[10px] leading-none">图鉴</span>
      </button>
    </aside>
  );
}
