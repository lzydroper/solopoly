import type { PendingInteraction } from '../engine/state.ts';

export type EscapeAction =
  | 'EXIT_TARGETING'
  | 'CLOSE_POPOVER'
  | 'CLOSE_DRAWER'
  | 'CLOSE_BRIDGE_PREVIEW'
  | 'CLOSE_COMPENDIUM_NOTICE'
  | 'CLOSE_SETTINGS'
  | 'OPEN_SETTINGS'
  | 'IGNORE';

export interface EscapeContext {
  readonly hasTargeting: boolean;
  readonly hasPopover: boolean;
  readonly hasDrawer: boolean;
  readonly hasBridgePreview: boolean;
  readonly hasCompendiumNotice: boolean;
  readonly isSettingsOpen: boolean;
  readonly pendingKind: PendingInteraction['kind'] | null;
}

export const PRIMARY_DEBOUNCE_MS = 250;
export const IRREVERSIBLE_HOLD_MS = 800;

/**
 * primary 按钮防连点判定（Story 3.3 AC #1 / #4）：
 * 距上次有效点击不足 debounceMs 时拒绝重复触发。
 */
export function shouldAllowDebouncedClick(
  lastClickMs: number,
  nowMs: number,
  debounceMs = PRIMARY_DEBOUNCE_MS,
): boolean {
  if (debounceMs <= 0) return true;
  if (lastClickMs <= 0) return true;
  return nowMs - lastClickMs >= debounceMs;
}

/**
 * danger 不可逆操作长按进度计算（Story 3.3 AC #1 / #4）：
 * 返回 [0, 1] 归一化进度及是否已达确认阈值。
 */
export function computeHoldProgress(
  elapsedMs: number,
  holdToConfirmMs = IRREVERSIBLE_HOLD_MS,
): { readonly progress: number; readonly confirmed: boolean } {
  if (!Number.isFinite(holdToConfirmMs) || holdToConfirmMs <= 0) {
    return { progress: 1, confirmed: true };
  }
  const safeElapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const progress = Math.min(1, safeElapsed / holdToConfirmMs);
  return { progress, confirmed: progress >= 1 };
}

/**
 * 键盘 Esc 三级退场状态机（Story 3.3 AC #4）：
 * 1. 取消选目标（S13）
 * 2. 关闭当前浮层 / 抽屉 / 预览 / 设置窗（S04/S05/S07–S10/S16）
 * 3. 无可关浮层时呼出 S16 系统设置（存在人类待决交互/强决策模态时严禁跳过或叠层）
 */
export function resolveEscapeAction(ctx: EscapeContext): EscapeAction {
  if (ctx.hasTargeting) {
    return 'EXIT_TARGETING';
  }
  if (ctx.hasPopover) {
    return 'CLOSE_POPOVER';
  }
  if (ctx.hasDrawer) {
    return 'CLOSE_DRAWER';
  }
  if (ctx.hasBridgePreview) {
    return 'CLOSE_BRIDGE_PREVIEW';
  }
  if (ctx.hasCompendiumNotice) {
    return 'CLOSE_COMPENDIUM_NOTICE';
  }
  if (ctx.isSettingsOpen) {
    return 'CLOSE_SETTINGS';
  }
  // 存在人类强决策/待决交互模态（S11 岔路、S12 落点、S14 债务赎身、S17 胜负）时不可被 Esc 跳过或覆盖
  if (ctx.pendingKind !== null) {
    return 'IGNORE';
  }
  return 'OPEN_SETTINGS';
}

/**
 * S11 岔路抉择期间自动隐藏底部行动栏，最大化地图高亮选路视野。
 */
export function shouldHideBottomDockForPending(
  pendingKind: PendingInteraction['kind'] | null,
): boolean {
  return pendingKind === 'JUNCTION_CHOICE';
}
