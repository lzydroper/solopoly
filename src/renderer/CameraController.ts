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

export function clampCameraZoom(value: number): number {
  if (!Number.isFinite(value)) {
    return CAMERA_ZOOM_MIN;
  }
  return Math.max(CAMERA_ZOOM_MIN, Math.min(CAMERA_ZOOM_MAX, value));
}

export function buildCameraZoomSnapshot(zoom: number): CameraZoomSnapshot {
  const clamped = clampCameraZoom(zoom);
  return {
    zoom: clamped,
    canZoomIn: clamped < CAMERA_ZOOM_MAX - ZOOM_EPSILON,
    canZoomOut: clamped > CAMERA_ZOOM_MIN + ZOOM_EPSILON,
  };
}

/**
 * 统一 Pointer Events 相机控制器：桌面拖拽/锚点滚轮缩放 + 移动单指拖拽/双指捏合缩放，
 * 锁定 0.22×–2.0×，位移 > 8px 抑制节点误点，完整处理 pointercancel 与窗口 blur。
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
  private lastPinchDistance: number | null = null;
  private zoom = 0.72;
  private targetX: number | null = null;
  private targetY: number | null = null;
  private targetZoom: number | null = null;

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

  getZoom(): number {
    return this.zoom;
  }

  getSnapshot(): CameraZoomSnapshot {
    return buildCameraZoomSnapshot(this.zoom);
  }

  /**
   * 平滑镜头插值更新（由 Pixi Ticker 驱动，热路径零分配）：
   * 仅当存在目标坐标时执行指数缓动；拖拽/缩放时自动清空目标绝不与用户争抢镜头。
   */
  update(deltaSeconds: number, reducedMotion: boolean): void {
    if (this.targetX === null || this.targetY === null) {
      return;
    }
    const goalZoom = this.targetZoom ?? this.zoom;
    if (reducedMotion) {
      this.zoom = goalZoom;
      this.world.scale.set(this.zoom);
      this.world.position.set(this.targetX, this.targetY);
      this.clearTarget();
      this.emitZoomChange();
      return;
    }
    const dt = deltaSeconds > 0.08 ? 0.08 : Math.max(0, deltaSeconds);
    const factor = 1 - Math.exp(-9.5 * dt);
    const nextZoom = this.zoom + (goalZoom - this.zoom) * factor;
    const nextX = this.world.position.x + (this.targetX - this.world.position.x) * factor;
    const nextY = this.world.position.y + (this.targetY - this.world.position.y) * factor;

    const donePos = Math.abs(this.targetX - nextX) < 0.6 && Math.abs(this.targetY - nextY) < 0.6;
    const doneZoom = Math.abs(goalZoom - nextZoom) < 0.002;
    if (donePos && doneZoom) {
      this.zoom = goalZoom;
      this.world.scale.set(this.zoom);
      this.world.position.set(this.targetX, this.targetY);
      this.clearTarget();
      this.emitZoomChange();
    } else {
      this.zoom = nextZoom;
      this.world.scale.set(this.zoom);
      this.world.position.set(nextX, nextY);
    }
  }

  private clearTarget(): void {
    this.targetX = null;
    this.targetY = null;
    this.targetZoom = null;
  }

  fitAll(
    bounds: { minX: number; maxX: number; minY: number; maxY: number },
    immediate = true,
  ): void {
    const rect = this.element.getBoundingClientRect();
    const viewW = Math.max(320, rect.width || 1280);
    const viewH = Math.max(240, rect.height || 720);
    const mapW = Math.max(200, bounds.maxX - bounds.minX + 280);
    const mapH = Math.max(200, bounds.maxY - bounds.minY + 280);
    const fitScale = clampCameraZoom(Math.min(viewW / mapW, viewH / mapH));
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    const goalX = viewW / 2 - cx * fitScale;
    const goalY = viewH / 2 - cy * fitScale;

    if (immediate) {
      this.zoom = fitScale;
      this.world.scale.set(this.zoom);
      this.world.position.set(goalX, goalY);
      this.clearTarget();
    } else {
      this.targetZoom = fitScale;
      this.targetX = goalX;
      this.targetY = goalY;
    }
    this.emitZoomChange();
  }

  focusPoint(worldX: number, worldY: number, targetZoom?: number, immediate = false): void {
    const rect = this.element.getBoundingClientRect();
    const viewW = Math.max(320, rect.width || 1280);
    const viewH = Math.max(240, rect.height || 720);
    const goalZoom = targetZoom !== undefined ? clampCameraZoom(targetZoom) : this.zoom;
    const goalX = viewW / 2 - worldX * goalZoom;
    const goalY = viewH * 0.48 - worldY * goalZoom;

    if (immediate) {
      this.zoom = goalZoom;
      this.world.scale.set(this.zoom);
      this.world.position.set(goalX, goalY);
      this.clearTarget();
    } else {
      this.targetZoom = goalZoom;
      this.targetX = goalX;
      this.targetY = goalY;
    }
    this.emitZoomChange();
  }

  zoomBy(factor: number): void {
    const rect = this.element.getBoundingClientRect();
    this.zoomAt(rect.width / 2, rect.height / 2, this.zoom * factor);
  }

  dispose(): void {
    this.element.removeEventListener('pointerdown', this.onPointerDown);
    this.element.removeEventListener('dblclick', this.onDblClick);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('blur', this.onBlur);
    this.element.removeEventListener('wheel', this.onWheel);
    this.activePointers.clear();
  }

  private attachEvents(): void {
    this.element.addEventListener('pointerdown', this.onPointerDown);
    this.element.addEventListener('dblclick', this.onDblClick);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    window.addEventListener('blur', this.onBlur);
    this.element.addEventListener('wheel', this.onWheel, { passive: false });
  }

  private emitZoomChange(): void {
    this.onZoomChange?.(buildCameraZoomSnapshot(this.zoom));
  }

  private readonly onDblClick = (ev: MouseEvent): void => {
    ev.preventDefault();
  };

  private readonly onPointerDown = (ev: PointerEvent): void => {
    if (ev.pointerType === 'mouse' && ev.button !== 0) {
      return;
    }
    this.activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

    if (this.activePointers.size === 1) {
      this.primaryPointerId = ev.pointerId;
      this.hasExceededThreshold = false;
      this.startX = ev.clientX;
      this.startY = ev.clientY;
      this.originX = this.world.position.x;
      this.originY = this.world.position.y;
      this.lastPinchDistance = null;
    } else if (this.activePointers.size === 2) {
      this.hasExceededThreshold = true;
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
          this.zoomAt(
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
    const dx = ev.clientX - this.startX;
    const dy = ev.clientY - this.startY;
    if (!this.hasExceededThreshold && Math.hypot(dx, dy) > CAMERA_DRAG_THRESHOLD_PX) {
      this.hasExceededThreshold = true;
      this.clearTarget();
      this.onManualControl?.();
    }
    if (this.hasExceededThreshold) {
      this.world.position.set(this.originX + dx, this.originY + dy);
    }
  };

  private readonly onPointerUp = (ev: PointerEvent): void => {
    this.activePointers.delete(ev.pointerId);
    if (ev.pointerId === this.primaryPointerId) {
      this.primaryPointerId = null;
    }
    if (this.activePointers.size < 2) {
      this.lastPinchDistance = null;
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
      }
    }
  };

  private readonly onBlur = (): void => {
    this.activePointers.clear();
    this.primaryPointerId = null;
    this.lastPinchDistance = null;
  };

  private readonly onWheel = (ev: WheelEvent): void => {
    ev.preventDefault();
    const rect = this.element.getBoundingClientRect();
    const localX = ev.clientX - rect.left;
    const localY = ev.clientY - rect.top;
    const factor = ev.deltaY < 0 ? 1.12 : 0.89;
    this.zoomAt(localX, localY, this.zoom * factor);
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

  private zoomAt(screenX: number, screenY: number, nextZoomRaw: number): void {
    this.clearTarget();
    const nextZoom = clampCameraZoom(nextZoomRaw);
    const worldX = (screenX - this.world.position.x) / this.zoom;
    const worldY = (screenY - this.world.position.y) / this.zoom;
    this.zoom = nextZoom;
    this.world.scale.set(this.zoom);
    this.world.position.set(screenX - worldX * this.zoom, screenY - worldY * this.zoom);
    this.emitZoomChange();
  }
}
