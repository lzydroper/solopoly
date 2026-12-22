import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import type { BridgeTargetOption, TargetNodeEvaluation } from '../engine/items.ts';
import type { BridgeId, ItemId, NodeId } from '../types/ids.ts';

export type DrawerId = 'items' | 'market' | 'estates' | 'talents';
export type PopoverId = 'rivals' | 'ticker';

export interface TargetingState {
  readonly itemId: ItemId;
  readonly preview: Readonly<Record<NodeId, TargetNodeEvaluation>>;
  readonly bridgeOptions?: readonly BridgeTargetOption[];
}

export interface HoveredNodePreview {
  readonly nodeId: NodeId;
  readonly clientX: number;
  readonly clientY: number;
}

export interface BridgePreviewState {
  readonly bridgeId: BridgeId;
  readonly name: string;
  readonly fromIslandName: string;
  readonly toIslandName: string;
  readonly isOpen: boolean;
}

export interface CameraUiState {
  readonly zoom: number;
  readonly canZoomIn: boolean;
  readonly canZoomOut: boolean;
  readonly autoFollow: boolean;
}

const DEFAULT_CAMERA_UI: CameraUiState = {
  zoom: 0.72,
  canZoomIn: true,
  canZoomOut: true,
  autoFollow: true,
};

interface UiStoreState {
  readonly activeDrawer: DrawerId | null;
  readonly activePopover: PopoverId | null;
  readonly targetingState: TargetingState | null;
  readonly hoveredNode: HoveredNodePreview | null;
  readonly bridgePreview: BridgePreviewState | null;
  readonly hoveredJunctionOptionIndex: number | null;
  readonly cameraUi: CameraUiState;
  readonly openDrawer: (drawer: DrawerId) => void;
  readonly closeDrawer: () => void;
  readonly toggleDrawer: (drawer: DrawerId) => void;
  readonly openPopover: (popover: PopoverId) => void;
  readonly closePopover: () => void;
  readonly togglePopover: (popover: PopoverId) => void;
  readonly enterTargeting: (targeting: TargetingState) => void;
  readonly exitTargeting: () => void;
  readonly setHoveredNode: (preview: HoveredNodePreview | null) => void;
  readonly setBridgePreview: (preview: BridgePreviewState | null) => void;
  readonly setHoveredJunctionOptionIndex: (index: number | null) => void;
  readonly setCameraUi: (next: CameraUiState) => void;
  readonly clearTransientUi: () => void;
}

/**
 * 单层互斥 UI 的抽屉、顶栏浮层（S04 对手快览 / S05 战况简史）与 S13 选目标状态，
 * 以及非互斥只读表现态（悬停浮卡、浮桥双岛预览、岔路悬停联动与 S06 镜头状态）。
 */
export const useUiStore = create<UiStoreState>()(
  subscribeWithSelector((set) => ({
    activeDrawer: null,
    activePopover: null,
    targetingState: null,
    hoveredNode: null,
    bridgePreview: null,
    hoveredJunctionOptionIndex: null,
    cameraUi: DEFAULT_CAMERA_UI,
    openDrawer: (drawer) =>
      set({ activeDrawer: drawer, activePopover: null, targetingState: null, bridgePreview: null }),
    closeDrawer: () => set({ activeDrawer: null }),
    toggleDrawer: (drawer) =>
      set((state) => ({
        activeDrawer: state.activeDrawer === drawer ? null : drawer,
        activePopover: null,
        targetingState: null,
        bridgePreview: null,
      })),
    openPopover: (popover) =>
      set({ activePopover: popover, activeDrawer: null, targetingState: null }),
    closePopover: () => set({ activePopover: null }),
    togglePopover: (popover) =>
      set((state) => ({
        activePopover: state.activePopover === popover ? null : popover,
        activeDrawer: null,
        targetingState: null,
      })),
    enterTargeting: (targeting) =>
      set({ activeDrawer: null, activePopover: null, targetingState: targeting, bridgePreview: null }),
    exitTargeting: () => set({ targetingState: null }),
    setHoveredNode: (hoveredNode) => set({ hoveredNode }),
    setBridgePreview: (bridgePreview) => set({ bridgePreview }),
    setHoveredJunctionOptionIndex: (hoveredJunctionOptionIndex) =>
      set({ hoveredJunctionOptionIndex }),
    setCameraUi: (cameraUi) => set({ cameraUi }),
    clearTransientUi: () =>
      set({
        activeDrawer: null,
        activePopover: null,
        targetingState: null,
        hoveredNode: null,
        bridgePreview: null,
        hoveredJunctionOptionIndex: null,
      }),
  })),
);
