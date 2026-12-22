import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import type { BridgeTargetOption, TargetNodeEvaluation } from '../engine/items.ts';
import { runtimeBus } from '../runtime/eventBus.ts';
import type { BridgeId, ItemId, NodeId } from '../types/ids.ts';

export type DrawerId = 'items' | 'market' | 'estates' | 'talents';
export type PopoverId = 'rivals' | 'ticker';
export type BoardTheme = 'astral' | 'parchment';
export type AppScreen = 'lobby' | 'game';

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
  autoFollow: false,
};

interface UiStoreState {
  readonly activeScreen: AppScreen;
  readonly activeDrawer: DrawerId | null;
  readonly activePopover: PopoverId | null;
  readonly targetingState: TargetingState | null;
  readonly hoveredNode: HoveredNodePreview | null;
  readonly bridgePreview: BridgePreviewState | null;
  readonly hoveredJunctionOptionIndex: number | null;
  readonly cameraUi: CameraUiState;
  readonly reducedMotionOverride: boolean | null;
  readonly boardTheme: BoardTheme;
  readonly enterGame: () => void;
  readonly returnToLobby: () => void;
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
  readonly setReducedMotionOverride: (value: boolean | null) => void;
  readonly setBoardTheme: (theme: BoardTheme) => void;
  readonly toggleBoardTheme: () => void;
  readonly clearTransientUi: () => void;
}

/**
 * 单层互斥 UI 的抽屉、顶栏浮层（S04 对手快览 / S05 战况简史）与 S13 选目标状态，
 * 以及非互斥只读表现态（悬停浮卡、浮桥双岛预览、岔路悬停联动与 S06 镜头状态）。
 */
export const useUiStore = create<UiStoreState>()(
  subscribeWithSelector((set) => ({
    activeScreen: 'lobby',
    activeDrawer: null,
    activePopover: null,
    targetingState: null,
    hoveredNode: null,
    bridgePreview: null,
    hoveredJunctionOptionIndex: null,
    cameraUi: DEFAULT_CAMERA_UI,
    reducedMotionOverride: null,
    boardTheme: 'astral',
    enterGame: () =>
      set({
        activeScreen: 'game',
        activeDrawer: null,
        activePopover: null,
        targetingState: null,
        hoveredNode: null,
        bridgePreview: null,
        hoveredJunctionOptionIndex: null,
      }),
    returnToLobby: () =>
      set({
        activeScreen: 'lobby',
        activeDrawer: null,
        activePopover: null,
        targetingState: null,
        hoveredNode: null,
        bridgePreview: null,
        hoveredJunctionOptionIndex: null,
      }),
    openDrawer: (drawer) => {
      runtimeBus.emit('audio:playSfx', { sfxId: 'page_flip' });
      set({ activeDrawer: drawer, activePopover: null, targetingState: null, bridgePreview: null });
    },
    closeDrawer: () => set({ activeDrawer: null }),
    toggleDrawer: (drawer) =>
      set((state) => {
        const nextDrawer = state.activeDrawer === drawer ? null : drawer;
        if (nextDrawer !== null) {
          runtimeBus.emit('audio:playSfx', { sfxId: 'page_flip' });
        }
        return {
          activeDrawer: nextDrawer,
          activePopover: null,
          targetingState: null,
          bridgePreview: null,
        };
      }),
    openPopover: (popover) => {
      runtimeBus.emit('audio:playSfx', { sfxId: 'page_flip' });
      set({ activePopover: popover, activeDrawer: null, targetingState: null });
    },
    closePopover: () => set({ activePopover: null }),
    togglePopover: (popover) =>
      set((state) => {
        const nextPopover = state.activePopover === popover ? null : popover;
        if (nextPopover !== null) {
          runtimeBus.emit('audio:playSfx', { sfxId: 'page_flip' });
        }
        return {
          activePopover: nextPopover,
          activeDrawer: null,
          targetingState: null,
        };
      }),
    enterTargeting: (targeting) =>
      set({ activeDrawer: null, activePopover: null, targetingState: targeting, bridgePreview: null }),
    exitTargeting: () => set({ targetingState: null }),
    setHoveredNode: (hoveredNode) => set({ hoveredNode }),
    setBridgePreview: (bridgePreview) => set({ bridgePreview }),
    setHoveredJunctionOptionIndex: (hoveredJunctionOptionIndex) =>
      set({ hoveredJunctionOptionIndex }),
    setCameraUi: (cameraUi) => set({ cameraUi }),
    setReducedMotionOverride: (reducedMotionOverride) => set({ reducedMotionOverride }),
    setBoardTheme: (boardTheme) => set({ boardTheme }),
    toggleBoardTheme: () =>
      set((state) => ({
        boardTheme: state.boardTheme === 'astral' ? 'parchment' : 'astral',
      })),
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
