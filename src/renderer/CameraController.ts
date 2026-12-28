import type { Container } from 'pixi.js';
import {
  CAMERA_DRAG_THRESHOLD_PX,
  CAMERA_ZOOM_MAX,
  CAMERA_ZOOM_MIN,
} from '../config/constants.ts';

interface PointerPoint {
  x: number;
  y: number;
}

export interface CameraZoomSnapshot {
  readonly zoom: number;
  readonly canZoomIn: boolean;
  readonly canZoomOut: boolean;
}

const ZOOM_EPSILON = 0.002;
const CAMERA_FOLLOW_DAMPING = 6.5;
const CAMERA_ZOOM_DAMPING = 14.0;
const CAMERA_INERTIA_FRICTION = 8.5;
const CAMERA_INERTIA_MIN_START_SPEED = 60;
const CAMERA_INERTIA_STOP_SPEED = 12;
const CAMERA_INERTIA_MAX_SPEED = 1800;
const CAMERA_INERTIA_FRESH_MS = 75;
const CAMERA_WHEEL_ZOOM_IN = 1.1;
const CAMERA_WHEEL_ZOOM_OUT = 0.91;
const FOCUS_SCREEN_RATIO_Y = 0.48;

export function clampCameraZoom(value: number): number {
  if (!Number.isFinite(value)) {
    return CAMERA_ZOOM_MIN;
  }
  return Math.max(CAMERA_ZOOM_MIN, Math.min(CAMERA_ZOOM_MAX, value));
}

export function getIdealFollowZoom(viewportWidth: number): number {
  if (viewportWidth < 640) return 0.86;
  if (viewportWidth < 1024) return 0.88;
  return 0.92;
}

export function buildCameraZoomSnapshot(zoom: number): CameraZoomSnapshot {
  const clamped = clampCameraZoom(zoom);
  return {
    zoom: clamped,
    canZoomIn: clamped < CAMERA_ZOOM_MAX - ZOOM_EPSILON,
    canZoomOut: clamped > CAMERA_ZOOM_MIN + ZOOM_EPSILON,
  };
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/**
 * 统一 Pointer Events 相机控制器：
 * - 连续二阶指数阻尼追随（6.5/s），严格保留玩家当前缩放；
 * - 跨过 8px 拖拽阈值瞬间重新锚定起手坐标（零跳变）+ 松手克制轻惯性（尊重减少动态）；
 * - 滚轮（1.10/0.91）与缩放按钮采用围绕锚点的短时平滑缩放插值（14/s）；
 * - 锁定 0.22×–2.0×，完整处理双指捏合、pointercancel 与窗口 blur。
 */
export class CameraController {
  private readonly world: Container;
  private readonly element: HTMLCanvasElement;
  private readonly onManualControl?: () => void;
  private readonly onZoomChange?: (snapshot: CameraZoomSnapshot) => void;
  private readonly activePointers = new Map<number, PointerPoint>();
  private primaryPointerId: number | null = null;
  private hasExceededThreshold = false;
  private startX = 0;
  private startY = 0;
  private originX = 0;
  private originY = 0;
  private lastMoveX = 0;
  private lastMoveY = 0;
  private lastMoveTimeMs = 0;
  private dragVelX = 0;
  private dragVelY = 0;
  private inertiaVx = 0;
  private inertiaVy = 0;
  private lastPinchDistance: number | null = null;

  private zoom = 0.92;
  private overviewBounds: { minX: number; maxX: number; minY: number; maxY: number } | null = null;
  private zoomAnimGoal: number | null = null;
  private zoomAnimSource: 'user' | 'fitAll' | 'focus' | null = null;
  private zoomAnchorActive = false;
  private zoomAnchorScreenX = 0;
  private zoomAnchorScreenY = 0;
  private zoomAnchorWorldX = 0;
  private zoomAnchorWorldY = 0;

  private focusWorldX: number | null = null;
  private focusWorldY: number | null = null;
  private focusScreenRatioY = FOCUS_SCREEN_RATIO_Y;

  private followWorldX: number | null = null;
  private followWorldY: number | null = null;

  constructor(
    world: Container,
    element: HTMLCanvasElement,
    onManualControl?: () => void,
    onZoomChange?: (snapshot: CameraZoomSnapshot) => void,
  ) {
    this.world = world;
    this.element = element;
    this.onManualControl = onManualControl;
    this.onZoomChange = onZoomChange;
    this.element.style.touchAction = 'none';
    this.element.style.overscrollBehavior = 'none';
    this.attachEvents();
  }

  wasDragGesture(): boolean {
    return this.hasExceededThreshold;
  }

  isUserInteracting(): boolean {
    return this.activePointers.size > 0;
  }

  getZoom(): number {
    return this.zoom;
  }

  getEffectiveZoom(): number {
    return this.zoomAnimGoal ?? this.zoom;
  }

  getSnapshot(): CameraZoomSnapshot {
    const zoom = this.getEffectiveZoom();
    return { ...buildCameraZoomSnapshot(zoom), zoom };
  }

  setFollowTarget(worldX: number, worldY: number): void {
    this.followWorldX = worldX;
    this.followWorldY = worldY;
  }

  clearFollowTarget(): void {
    this.followWorldX = null;
    this.followWorldY = null;
  }

  clearFocusTarget(): void {
    this.focusWorldX = null;
    this.focusWorldY = null;
  }

  /**
   * 仅取消由全图总览（fitAll）触发的在途缩出动画，避免恢复追踪时继续向外缩小；
   * 玩家主动滚轮或按钮缩放不受影响。
   */
  cancelFitAllZoom(): void {
    this.overviewBounds = null;
    if (this.zoomAnimSource !== 'fitAll') {
      return;
    }
    this.zoomAnimGoal = null;
    this.zoomAnimSource = null;
    this.zoomAnchorActive = false;
    this.emitZoomChange();
  }

  /**
   * 仅在当前缩放过小时（如从全图总览切回追踪）温和拉回到目标倍率，其余情况严格保留玩家缩放。
   */
  ensureMinimumZoom(minThreshold: number, targetZoom: number): void {
    if (this.getEffectiveZoom() >= minThreshold) {
      return;
    }
    this.zoomAnimGoal = clampCameraZoom(targetZoom);
    this.zoomAnimSource = 'focus';
    this.zoomAnchorActive = false;
    this.emitZoomChange();
  }

  /**
   * 平滑镜头插值更新（由 Pixi Ticker 驱动，热路径零分配）：
   * - 用户按住拖拽/捏合时立即让位；
   * - 缩放独立以 14/s 围绕锚点或追随目标平滑收敛；
   * - 追随/聚焦以 6.5/s 指数阻尼柔和滑动；
   * - 松手后执行短时摩擦惯性滑行（减少动态模式下自动关闭）。
   */
  update(deltaSeconds: number, reducedMotion: boolean): void {
    if (this.activePointers.size > 0) {
      return;
    }
    const dt = deltaSeconds > 0.08 ? 0.08 : Math.max(0, deltaSeconds);

    // 1. 平滑缩放插值（14/s）
    if (this.zoomAnimGoal !== null) {
      const prevZoom = this.zoom;
      const goalZoom = this.zoomAnimGoal;
      let nextZoom: number;
      if (reducedMotion || Math.abs(goalZoom - this.zoom) < ZOOM_EPSILON) {
        nextZoom = goalZoom;
        this.zoomAnimGoal = null;
        this.zoomAnimSource = null;
      } else {
        const zFactor = 1 - Math.exp(-CAMERA_ZOOM_DAMPING * dt);
        nextZoom = this.zoom + (goalZoom - this.zoom) * zFactor;
        if (Math.abs(goalZoom - nextZoom) < ZOOM_EPSILON) {
          nextZoom = goalZoom;
          this.zoomAnimGoal = null;
          this.zoomAnimSource = null;
        }
      }
      this.zoom = nextZoom;
      this.world.scale.set(this.zoom);

      const hasOneShotFocus = this.focusWorldX !== null && this.focusWorldY !== null;
      const hasFollowTarget =
        !hasOneShotFocus && this.followWorldX !== null && this.followWorldY !== null;
      if (this.zoomAnchorActive && !hasOneShotFocus && !hasFollowTarget) {
        this.world.position.set(
          this.zoomAnchorScreenX - this.zoomAnchorWorldX * this.zoom,
          this.zoomAnchorScreenY - this.zoomAnchorWorldY * this.zoom,
        );
      } else if (hasFollowTarget && nextZoom !== prevZoom) {
        // 追踪态缩放时即时按缩放增量补偿世界坐标，消除 14/s 缩放与 6.5/s 追随错速导致的斜向漂移
        const dz = nextZoom - prevZoom;
        this.world.position.set(
          this.world.position.x - this.followWorldX! * dz,
          this.world.position.y - this.followWorldY! * dz,
        );
      }
      if (this.zoomAnimGoal === null) {
        this.zoomAnchorActive = false;
        this.emitZoomChange();
      }
    }

    // 2. 一次性定位目标（focusPoint / fitAll）或连续自动追踪目标（6.5/s）
    const isOneShot = this.focusWorldX !== null && this.focusWorldY !== null;
    const isFollow = !isOneShot && this.followWorldX !== null && this.followWorldY !== null;
    if (isOneShot || isFollow) {
      this.inertiaVx = 0;
      this.inertiaVy = 0;
      const wx = isOneShot ? this.focusWorldX! : this.followWorldX!;
      const wy = isOneShot ? this.focusWorldY! : this.followWorldY!;
      const ratioY = isOneShot ? this.focusScreenRatioY : FOCUS_SCREEN_RATIO_Y;
      const { viewW, viewH } = this.getViewportSize();
      const goalX = viewW / 2 - wx * this.zoom;
      const goalY = viewH * ratioY - wy * this.zoom;

      if (reducedMotion) {
        this.world.position.set(goalX, goalY);
        if (isOneShot && this.zoomAnimGoal === null) {
          this.clearFocusTarget();
        }
        return;
      }

      const pFactor = 1 - Math.exp(-CAMERA_FOLLOW_DAMPING * dt);
      const nextX = this.world.position.x + (goalX - this.world.position.x) * pFactor;
      const nextY = this.world.position.y + (goalY - this.world.position.y) * pFactor;

      if (isOneShot) {
        const donePos = Math.abs(goalX - nextX) < 0.6 && Math.abs(goalY - nextY) < 0.6;
        if (donePos && this.zoomAnimGoal === null) {
          this.world.position.set(goalX, goalY);
          this.clearFocusTarget();
        } else {
          this.world.position.set(nextX, nextY);
        }
      } else {
        if (Math.abs(goalX - nextX) < 0.15 && Math.abs(goalY - nextY) < 0.15) {
          this.world.position.set(goalX, goalY);
        } else {
          this.world.position.set(nextX, nextY);
        }
      }
      return;
    }

    // 3. 松手轻惯性滑行（减少动态模式下自动关闭）
    if (this.inertiaVx !== 0 || this.inertiaVy !== 0) {
      if (reducedMotion) {
        this.inertiaVx = 0;
        this.inertiaVy = 0;
        return;
      }
      const decay = Math.exp(-CAMERA_INERTIA_FRICTION * dt);
      const stepFactor = (1 - decay) / CAMERA_INERTIA_FRICTION;
      this.world.position.set(
        this.world.position.x + this.inertiaVx * stepFactor,
        this.world.position.y + this.inertiaVy * stepFactor,
      );
      this.inertiaVx *= decay;
      this.inertiaVy *= decay;
      if (Math.hypot(this.inertiaVx, this.inertiaVy) < CAMERA_INERTIA_STOP_SPEED) {
        this.inertiaVx = 0;
        this.inertiaVy = 0;
      }
    }
  }

  refitOverview(): void {
    if (this.overviewBounds) this.fitAll(this.overviewBounds);
  }

  fitAll(
    bounds: { minX: number; maxX: number; minY: number; maxY: number },
    immediate = true,
  ): void {
    this.clearFollowTarget();
    this.clearInertia();
    this.zoomAnchorActive = false;
    const { viewW, viewH } = this.getViewportSize();
    const mapW = Math.max(200, bounds.maxX - bounds.minX + 280);
    const mapH = Math.max(200, bounds.maxY - bounds.minY + 280);
    // 总览允许低于手动缩放下限，否则窄屏放不下横向跨度较大的地图。
    this.overviewBounds = bounds;
    // 在短横屏上为顶栏与底部操作区留出空间。
    const topInset = viewW < 480 ? 100 : 60;
    const bottomInset = Math.min(135, viewH * 0.35);
    const usableHeight = Math.max(1, viewH - topInset - bottomInset);
    const centerY = topInset + usableHeight / 2;
    const fitScale = Math.min(CAMERA_ZOOM_MAX, viewW / mapW, usableHeight / mapH);
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;

    if (immediate) {
      this.zoom = fitScale;
      this.zoomAnimGoal = null;
      this.zoomAnimSource = null;
      this.world.scale.set(this.zoom);
      this.world.position.set(viewW / 2 - cx * this.zoom, centerY - cy * this.zoom);
      this.clearFocusTarget();
    } else {
      this.focusWorldX = cx;
      this.focusWorldY = cy;
      this.focusScreenRatioY = centerY / viewH;
      this.zoomAnimGoal = fitScale;
      this.zoomAnimSource = 'fitAll';
    }
    this.emitZoomChange();
  }

  focusPoint(worldX: number, worldY: number, targetZoom?: number, immediate = false): void {
    this.clearInertia();
    this.zoomAnchorActive = false;
    const { viewW, viewH } = this.getViewportSize();
    this.overviewBounds = null;
    const goalZoom = targetZoom !== undefined ? clampCameraZoom(targetZoom) : undefined;

    if (immediate) {
      if (goalZoom !== undefined) {
        this.zoom = goalZoom;
        this.zoomAnimGoal = null;
        this.zoomAnimSource = null;
      }
      this.world.scale.set(this.zoom);
      this.world.position.set(
        viewW / 2 - worldX * this.zoom,
        viewH * FOCUS_SCREEN_RATIO_Y - worldY * this.zoom,
      );
      this.clearFocusTarget();
    } else {
      this.focusWorldX = worldX;
      this.focusWorldY = worldY;
      this.focusScreenRatioY = FOCUS_SCREEN_RATIO_Y;
      if (goalZoom !== undefined) {
        this.zoomAnimGoal = goalZoom;
        this.zoomAnimSource = 'focus';
      }
    }
    this.emitZoomChange();
  }

  zoomBy(factor: number): void {
    const { viewW, viewH } = this.getViewportSize();
    this.smoothZoomAt(viewW / 2, viewH / 2, this.getEffectiveZoom() * factor);
  }

  dispose(): void {
    this.element.removeEventListener('pointerdown', this.onPointerDown);
    this.element.removeEventListener('dblclick', this.onDblClick);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerCancel);
    window.removeEventListener('blur', this.onBlur);
    this.element.removeEventListener('wheel', this.onWheel);
    this.activePointers.clear();
  }

  private getViewportSize(): { readonly viewW: number; readonly viewH: number } {
    const rect = this.element.getBoundingClientRect();
    return {
      viewW: Math.max(320, rect.width || 1280),
      viewH: Math.max(240, rect.height || 720),
    };
  }

  private clearInertia(): void {
    this.inertiaVx = 0;
    this.inertiaVy = 0;
    this.dragVelX = 0;
    this.dragVelY = 0;
  }

  private clearAllAnimations(): void {
    this.overviewBounds = null;
    this.clearFocusTarget();
    this.clearFollowTarget();
    this.clearInertia();
    this.zoomAnimGoal = null;
    this.zoomAnimSource = null;
    this.zoomAnchorActive = false;
  }

  private attachEvents(): void {
    this.element.addEventListener('pointerdown', this.onPointerDown);
    this.element.addEventListener('dblclick', this.onDblClick);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerCancel);
    window.addEventListener('blur', this.onBlur);
    this.element.addEventListener('wheel', this.onWheel, { passive: false });
  }

  private emitZoomChange(): void {
    this.onZoomChange?.(this.getSnapshot());
  }

  private readonly onDblClick = (ev: MouseEvent): void => {
    ev.preventDefault();
  };

  private readonly onPointerDown = (ev: PointerEvent): void => {
    if (ev.pointerType === 'mouse' && ev.button !== 0) {
      return;
    }
    this.clearInertia();
    this.activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

    if (this.activePointers.size === 1) {
      this.primaryPointerId = ev.pointerId;
      this.hasExceededThreshold = false;
      this.startX = ev.clientX;
      this.startY = ev.clientY;
      this.originX = this.world.position.x;
      this.originY = this.world.position.y;
      this.lastMoveX = ev.clientX;
      this.lastMoveY = ev.clientY;
      this.lastMoveTimeMs = nowMs();
      this.lastPinchDistance = null;
    } else if (this.activePointers.size === 2) {
      this.hasExceededThreshold = true;
      this.clearAllAnimations();
      this.onManualControl?.();
      this.lastPinchDistance = this.computePinchDistance();
    }
  };

  private readonly onPointerMove = (ev: PointerEvent): void => {
    const tracked = this.activePointers.get(ev.pointerId);
    if (!tracked) {
      return;
    }
    tracked.x = ev.clientX;
    tracked.y = ev.clientY;

    if (this.activePointers.size === 2) {
      let a: PointerPoint | undefined;
      let b: PointerPoint | undefined;
      for (const pt of this.activePointers.values()) {
        if (!a) {
          a = pt;
        } else {
          b = pt;
          break;
        }
      }
      if (a && b) {
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.lastPinchDistance && this.lastPinchDistance > 0 && dist > 0) {
          const rect = this.element.getBoundingClientRect();
          const centerX = (a.x + b.x) / 2;
          const centerY = (a.y + b.y) / 2;
          this.zoomAtImmediate(
            centerX - rect.left,
            centerY - rect.top,
            this.zoom * (dist / this.lastPinchDistance),
          );
        }
        this.lastPinchDistance = dist;
      }
      return;
    }

    if (ev.pointerId !== this.primaryPointerId) {
      return;
    }
    const rawDx = ev.clientX - this.startX;
    const rawDy = ev.clientY - this.startY;
    const now = nowMs();
    if (!this.hasExceededThreshold) {
      if (Math.hypot(rawDx, rawDy) <= CAMERA_DRAG_THRESHOLD_PX) {
        return;
      }
      // 跨过 8px 阈值瞬间重新锚定起手坐标，彻底消除起手 8px 突跳
      this.hasExceededThreshold = true;
      this.clearAllAnimations();
      this.startX = ev.clientX;
      this.startY = ev.clientY;
      this.originX = this.world.position.x;
      this.originY = this.world.position.y;
      this.lastMoveX = ev.clientX;
      this.lastMoveY = ev.clientY;
      this.lastMoveTimeMs = now;
      this.dragVelX = 0;
      this.dragVelY = 0;
      this.onManualControl?.();
      return;
    }

    const dx = ev.clientX - this.startX;
    const dy = ev.clientY - this.startY;
    this.world.position.set(this.originX + dx, this.originY + dy);

    const stepMs = now - this.lastMoveTimeMs;
    if (stepMs >= 4 && stepMs <= 80) {
      const dtSec = stepMs / 1000;
      const instVx = (ev.clientX - this.lastMoveX) / dtSec;
      const instVy = (ev.clientY - this.lastMoveY) / dtSec;
      this.dragVelX = this.dragVelX * 0.45 + instVx * 0.55;
      this.dragVelY = this.dragVelY * 0.45 + instVy * 0.55;
      this.lastMoveX = ev.clientX;
      this.lastMoveY = ev.clientY;
      this.lastMoveTimeMs = now;
    } else if (stepMs > 80) {
      this.dragVelX = 0;
      this.dragVelY = 0;
      this.lastMoveX = ev.clientX;
      this.lastMoveY = ev.clientY;
      this.lastMoveTimeMs = now;
    }
  };

  private readonly onPointerUp = (ev: PointerEvent): void => {
    this.finishPointer(ev, true);
  };

  private readonly onPointerCancel = (ev: PointerEvent): void => {
    this.finishPointer(ev, false);
  };

  private finishPointer(ev: PointerEvent, allowInertia: boolean): void {
    const wasPrimaryDrag =
      ev.pointerId === this.primaryPointerId &&
      this.hasExceededThreshold &&
      this.activePointers.size === 1;
    this.activePointers.delete(ev.pointerId);
    if (ev.pointerId === this.primaryPointerId) {
      this.primaryPointerId = null;
    }
    if (this.activePointers.size < 2) {
      this.lastPinchDistance = null;
    }
    if (wasPrimaryDrag) {
      if (allowInertia) {
        const elapsedSinceMove = nowMs() - this.lastMoveTimeMs;
        const speed = Math.hypot(this.dragVelX, this.dragVelY);
        if (elapsedSinceMove <= CAMERA_INERTIA_FRESH_MS && speed >= CAMERA_INERTIA_MIN_START_SPEED) {
          const clampedSpeed = Math.min(speed, CAMERA_INERTIA_MAX_SPEED);
          const scale = clampedSpeed / speed;
          this.inertiaVx = this.dragVelX * scale;
          this.inertiaVy = this.dragVelY * scale;
        } else {
          this.inertiaVx = 0;
          this.inertiaVy = 0;
        }
      } else {
        this.inertiaVx = 0;
        this.inertiaVy = 0;
      }
      this.dragVelX = 0;
      this.dragVelY = 0;
    } else if (!allowInertia) {
      this.clearInertia();
    }
    if (this.activePointers.size === 1) {
      const entry = this.activePointers.entries().next().value;
      if (entry) {
        const [remainingId, point] = entry;
        this.primaryPointerId = remainingId;
        this.startX = point.x;
        this.startY = point.y;
        this.originX = this.world.position.x;
        this.originY = this.world.position.y;
        this.lastMoveX = point.x;
        this.lastMoveY = point.y;
        this.lastMoveTimeMs = nowMs();
        this.dragVelX = 0;
        this.dragVelY = 0;
      }
    }
  }

  private readonly onBlur = (): void => {
    this.activePointers.clear();
    this.primaryPointerId = null;
    this.lastPinchDistance = null;
    this.clearInertia();
  };

  private readonly onWheel = (ev: WheelEvent): void => {
    ev.preventDefault();
    const rect = this.element.getBoundingClientRect();
    const localX = ev.clientX - rect.left;
    const localY = ev.clientY - rect.top;
    const factor = ev.deltaY < 0 ? CAMERA_WHEEL_ZOOM_IN : CAMERA_WHEEL_ZOOM_OUT;
    this.smoothZoomAt(localX, localY, this.getEffectiveZoom() * factor);
  };

  private computePinchDistance(): number {
    let a: PointerPoint | undefined;
    let b: PointerPoint | undefined;
    for (const pt of this.activePointers.values()) {
      if (!a) {
        a = pt;
      } else {
        b = pt;
        break;
      }
    }
    if (!a || !b) return 0;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  private smoothZoomAt(screenX: number, screenY: number, nextZoomRaw: number): void {
    if (this.getEffectiveZoom() < CAMERA_ZOOM_MIN && nextZoomRaw <= this.getEffectiveZoom()) return;
    this.clearFocusTarget();
    this.clearInertia();
    this.overviewBounds = null;
    const nextZoom = clampCameraZoom(nextZoomRaw);
    this.zoomAnchorActive = true;
    this.zoomAnchorScreenX = screenX;
    this.zoomAnchorScreenY = screenY;
    this.zoomAnchorWorldX = (screenX - this.world.position.x) / this.zoom;
    this.zoomAnchorWorldY = (screenY - this.world.position.y) / this.zoom;
    this.zoomAnimGoal = nextZoom;
    this.zoomAnimSource = 'user';
    this.emitZoomChange();
  }

  private zoomAtImmediate(screenX: number, screenY: number, nextZoomRaw: number): void {
    if (this.getEffectiveZoom() < CAMERA_ZOOM_MIN && nextZoomRaw <= this.getEffectiveZoom()) return;
    this.clearFocusTarget();
    this.clearInertia();
    this.zoomAnimGoal = null;
    this.zoomAnimSource = null;
    this.zoomAnchorActive = false;
    this.overviewBounds = null;
    const nextZoom = clampCameraZoom(nextZoomRaw);
    const worldX = (screenX - this.world.position.x) / this.zoom;
    const worldY = (screenY - this.world.position.y) / this.zoom;
    this.zoom = nextZoom;
    this.world.scale.set(this.zoom);
    this.world.position.set(screenX - worldX * this.zoom, screenY - worldY * this.zoom);
    this.emitZoomChange();
  }
}
