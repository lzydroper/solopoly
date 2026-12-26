export interface OnboardingHintDefinition {
  readonly id: string;
  readonly turn: 1 | 2 | 3;
  readonly title: string;
  readonly message: string;
}

/**
 * 新局前 3 回合非侵入式核心规则轻引导（Story 4.4 / epics.md）。
 * 文案严禁使用原生系统 Emoji。
 */
export const ONBOARDING_HINTS: readonly OnboardingHintDefinition[] = Object.freeze([
  {
    id: 'onboarding_r1_stamps',
    turn: 1,
    title: '远征点拨 · 1/3',
    message: '前往 5 座外岛踩检查点盖区域印章，回起锚港爆发清算。',
  },
  {
    id: 'onboarding_r2_tax',
    turn: 2,
    title: '远征点拨 · 2/3',
    message: '停留在己方领地或起锚港免除野外远征税。',
  },
  {
    id: 'onboarding_r3_counter',
    turn: 3,
    title: '远征点拨 · 3/3',
    message: '善用岔路预判卡与探索道具反制高危要塞。',
  },
] as const);

export function resolveActiveOnboardingHint(
  turn: number,
  disabled: boolean,
  dismissedIds: readonly string[],
): OnboardingHintDefinition | null {
  if (disabled) {
    return null;
  }
  const safeTurn = Math.floor(turn);
  const hint = ONBOARDING_HINTS.find((h) => h.turn === safeTurn);
  if (!hint) {
    return null;
  }
  if (dismissedIds.includes(hint.id)) {
    return null;
  }
  return hint;
}
