/** 航海扩展规则。省略 voyage 的旧局使用经典规则。 */
export const VOYAGE_MODES = ['classic', 'frontier', 'storm'] as const;
export type VoyageMode = (typeof VOYAGE_MODES)[number];

export const VOYAGE_NAMES: Record<VoyageMode, string> = {
  classic: '经典',
  frontier: '群岛争夺',
  storm: '星海风暴',
};

export const COMMISSION_CHOICES = ['cash', 'timber', 'crystal'] as const;
export type CommissionChoice = (typeof COMMISSION_CHOICES)[number];

export const COMMISSION_COST = 100;
export const COMMISSION_TIMBER = 3;
export const COMMISSION_CRYSTAL = 1;
export const DEFAULT_COMMISSION = 'crystal' as const;
export const CONTEST_PERIOD = 3;
export const CONTEST_REWARD = 2;
export const HUNT_THRESHOLD = 0.8;
export const HUNT_REWARD = 1;
export const TIDE_PERIOD = { frontier: 6, storm: 4 } as const;
export const TIDE_DURATION = 2;
