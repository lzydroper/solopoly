import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import type { BridgeTargetOption, TargetNodeEvaluation } from '../engine/items.ts';
import type { ItemId, NodeId } from '../types/ids.ts';

export type DrawerId = 'items' | 'market' | 'estates' | 'talents';

export interface TargetingState {
  readonly itemId: ItemId;
  readonly preview: Readonly<Record<NodeId, TargetNodeEvaluation>>;
  readonly bridgeOptions?: readonly BridgeTargetOption[];
}

interface UiStoreState {
  readonly activeDrawer: DrawerId | null;
  readonly targetingState: TargetingState | null;
  readonly openDrawer: (drawer: DrawerId) => void;
  readonly closeDrawer: () => void;
  readonly toggleDrawer: (drawer: DrawerId) => void;
  readonly enterTargeting: (targeting: TargetingState) => void;
  readonly exitTargeting: () => void;
  readonly clearTransientUi: () => void;
}

/**
 * 单层互斥 UI 的抽屉与 S13 选目标状态。模态交互仍由 GameState.pendingInteraction 驱动。
 */
export const useUiStore = create<UiStoreState>()(
  subscribeWithSelector((set) => ({
    activeDrawer: null,
    targetingState: null,
    openDrawer: (drawer) => set({ activeDrawer: drawer, targetingState: null }),
    closeDrawer: () => set({ activeDrawer: null }),
    toggleDrawer: (drawer) =>
      set((state) => ({
        activeDrawer: state.activeDrawer === drawer ? null : drawer,
        targetingState: null,
      })),
    enterTargeting: (targeting) => set({ activeDrawer: null, targetingState: targeting }),
    exitTargeting: () => set({ targetingState: null }),
    clearTransientUi: () => set({ activeDrawer: null, targetingState: null }),
  })),
);
