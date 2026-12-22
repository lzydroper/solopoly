import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import type { BridgeTargetOption, TargetNodeEvaluation } from '../engine/items.ts';
import type { ItemId, NodeId } from '../types/ids.ts';

export type DrawerId = 'items' | 'market' | 'estates' | 'talents';
export type PopoverId = 'rivals' | 'ticker';

export interface TargetingState {
  readonly itemId: ItemId;
  readonly preview: Readonly<Record<NodeId, TargetNodeEvaluation>>;
  readonly bridgeOptions?: readonly BridgeTargetOption[];
}

interface UiStoreState {
  readonly activeDrawer: DrawerId | null;
  readonly activePopover: PopoverId | null;
  readonly targetingState: TargetingState | null;
  readonly openDrawer: (drawer: DrawerId) => void;
  readonly closeDrawer: () => void;
  readonly toggleDrawer: (drawer: DrawerId) => void;
  readonly openPopover: (popover: PopoverId) => void;
  readonly closePopover: () => void;
  readonly togglePopover: (popover: PopoverId) => void;
  readonly enterTargeting: (targeting: TargetingState) => void;
  readonly exitTargeting: () => void;
  readonly clearTransientUi: () => void;
}

/**
 * 单层互斥 UI 的抽屉、顶栏浮层（S04 对手快览 / S05 战况简史）与 S13 选目标状态。
 * 模态交互仍由 GameState.pendingInteraction 驱动。
 */
export const useUiStore = create<UiStoreState>()(
  subscribeWithSelector((set) => ({
    activeDrawer: null,
    activePopover: null,
    targetingState: null,
    openDrawer: (drawer) =>
      set({ activeDrawer: drawer, activePopover: null, targetingState: null }),
    closeDrawer: () => set({ activeDrawer: null }),
    toggleDrawer: (drawer) =>
      set((state) => ({
        activeDrawer: state.activeDrawer === drawer ? null : drawer,
        activePopover: null,
        targetingState: null,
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
      set({ activeDrawer: null, activePopover: null, targetingState: targeting }),
    exitTargeting: () => set({ targetingState: null }),
    clearTransientUi: () =>
      set({ activeDrawer: null, activePopover: null, targetingState: null }),
  })),
);
