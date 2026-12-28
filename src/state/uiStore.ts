import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import type { BridgeTargetOption, TargetNodeEvaluation } from '../engine/items.ts';
import { runtimeBus } from '../runtime/eventBus.ts';
import type { BridgeId, ItemId, NodeId } from '../types/ids.ts';

export type DrawerId = 'items' | 'market' | 'estates' | 'talents';
export type PopoverId = 'stamps' | 'rivals' | 'ticker' | 'emote';
export type BoardTheme = 'astral' | 'parchment';
export type AppScreen = 'lobby' | 'game';

export interface RuntimeToastItem {
  readonly message: string;
  readonly tone: 'info' | 'warning' | 'danger' | 'success';
}

export interface TargetingState {
  readonly itemId: ItemId;
  readonly preview: Readonly<Record<NodeId, TargetNodeEvaluation>>;
  readonly bridgeOptions?: readonly BridgeTargetOption[];
}

export interface PropertyDisposalOverlayState {
  readonly focusedNodeId: NodeId | null;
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
  zoom: 0.92,
  canZoomIn: true,
  canZoomOut: true,
  autoFollow: true,
};

interface UiStoreState {
  readonly activeScreen: AppScreen;
  readonly activeDrawer: DrawerId | null;
  readonly activePopover: PopoverId | null;
  readonly targetingState: TargetingState | null;
  readonly propertyDisposalOverlay: PropertyDisposalOverlayState | null;
  readonly bridgePreview: BridgePreviewState | null;
  readonly destination: NodeId | null;
  readonly setDestination: (destination: NodeId | null) => void;
  readonly hoveredJunctionOptionIndex: number | null;
  readonly cameraUi: CameraUiState;
  readonly reducedMotionOverride: boolean | null;
  readonly boardTheme: BoardTheme;
  readonly onboardingHintsDisabled: boolean;
  readonly dismissedHintIds: readonly string[];
  readonly hideRemoteEmotes: boolean;
  readonly toastQueue: readonly RuntimeToastItem[];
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
  readonly setPropertyDisposalOverlay: (overlay: PropertyDisposalOverlayState | null) => void;
  readonly setPropertyDisposalFocusedNode: (nodeId: NodeId | null) => void;
  readonly setBridgePreview: (preview: BridgePreviewState | null) => void;
  readonly setHoveredJunctionOptionIndex: (index: number | null) => void;
  readonly setCameraUi: (next: CameraUiState) => void;
  readonly setReducedMotionOverride: (value: boolean | null) => void;
  readonly setBoardTheme: (theme: BoardTheme) => void;
  readonly toggleBoardTheme: () => void;
  readonly setOnboardingHintsDisabled: (disabled: boolean) => void;
  readonly dismissOnboardingHint: (hintId: string) => void;
  readonly setDismissedHintIds: (ids: readonly string[]) => void;
  readonly resetOnboardingHints: () => void;
  readonly setHideRemoteEmotes: (hidden: boolean) => void;
  readonly pushToast: (toast: RuntimeToastItem) => void;
  readonly dismissToast: () => void;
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
    propertyDisposalOverlay: null,
    bridgePreview: null,
    destination: null,
    setDestination: (destination) => set({ destination }),
    hoveredJunctionOptionIndex: null,
    cameraUi: DEFAULT_CAMERA_UI,
    reducedMotionOverride: null,
    boardTheme: 'astral',
    onboardingHintsDisabled: false,
    dismissedHintIds: [],
    hideRemoteEmotes: false,
    toastQueue: [],
    enterGame: () =>
      set({
        activeScreen: 'game',
        destination: null,
        activeDrawer: null,
        activePopover: null,
        targetingState: null,
        propertyDisposalOverlay: null,
        bridgePreview: null,
        hoveredJunctionOptionIndex: null,
      }),
    returnToLobby: () =>
      set({
        activeScreen: 'lobby',
        destination: null,
        activeDrawer: null,
        activePopover: null,
        targetingState: null,
        propertyDisposalOverlay: null,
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
    setPropertyDisposalOverlay: (propertyDisposalOverlay) => set({ propertyDisposalOverlay }),
    setPropertyDisposalFocusedNode: (focusedNodeId) =>
      set((state) =>
        state.propertyDisposalOverlay
          ? { propertyDisposalOverlay: { ...state.propertyDisposalOverlay, focusedNodeId } }
          : state,
      ),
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
    setOnboardingHintsDisabled: (onboardingHintsDisabled) => set({ onboardingHintsDisabled }),
    dismissOnboardingHint: (hintId) =>
      set((state) =>
        state.dismissedHintIds.includes(hintId)
          ? state
          : { dismissedHintIds: [...state.dismissedHintIds, hintId] },
      ),
    setDismissedHintIds: (dismissedHintIds) => set({ dismissedHintIds }),
    resetOnboardingHints: () => set({ onboardingHintsDisabled: false, dismissedHintIds: [] }),
    setHideRemoteEmotes: (hideRemoteEmotes) => set({ hideRemoteEmotes }),
    pushToast: (toast) =>
      set((state) => {
        const last = state.toastQueue[state.toastQueue.length - 1];
        if (last && last.message === toast.message && last.tone === toast.tone) {
          return state;
        }
        return { toastQueue: [...state.toastQueue, toast] };
      }),
    dismissToast: () =>
      set((state) => ({
        toastQueue: state.toastQueue.slice(1),
      })),
    clearTransientUi: () =>
      set({
        activeDrawer: null,
        activePopover: null,
        targetingState: null,
        propertyDisposalOverlay: null,
        bridgePreview: null,
        hoveredJunctionOptionIndex: null,
      }),
  })),
);
