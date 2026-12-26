/**
 * 第 ① 层 SSOT：不可变结构常量（编译期只读 as const）
 */
export const SAVE_SCHEMA_VERSION = 1 as const;

export const STORAGE_KEYS = {
  ACTIVE_RUN: 'dafuwen:v1:active-run',
  META_COMPENDIUM: 'dafuwen:v1:meta-compendium',
  SETTINGS: 'dafuwen:v1:settings',
  REMOTE_SESSION: 'dafuwen:v1:remote-session',
} as const;

export const MAX_INVENTORY_SIZE = 8 as const;
export const MAX_SHIELD_STACKS = 3 as const;
export const MAX_STAMPS = 5 as const;
export const MAX_PROPERTY_LEVEL = 4 as const;
export const MAX_REMOTE_UPGRADES_PER_TURN = 1 as const;
export const MAX_AI_OPPONENTS = 5 as const;
export const MIN_AI_OPPONENTS = 1 as const;
export const TOTAL_RELIC_COUNT = 10 as const;
export const TOTAL_ITEM_COUNT = 13 as const;

export const CAMERA_ZOOM_MIN = 0.22 as const;
export const CAMERA_ZOOM_MAX = 2.0 as const;
export const CAMERA_DRAG_THRESHOLD_PX = 8 as const;
export const TOUCH_TARGET_MIN_PX = 44 as const;

export const LONG_PRESS_CONFIRM_MS = 800 as const;
export const PRIMARY_BUTTON_THROTTLE_MS = 250 as const;
export const HOVER_TOOLTIP_DELAY_MS = 120 as const;

/**
 * 固定节奏有序领域事件播演时长（对齐架构决策 D3：已移除一键快进与倍速切换；
 * 全局统一 250ms/步，核心结算事件统一 500ms 可读停顿）
 */
export const FIXED_PLAYBACK_MS = {
  STEP_MS: 250,
  HUMAN_STEP: 250,
  AI_STEP: 250,
  SETTLEMENT_PAUSE: 500,
  DICE_ROLL: 500,
  BRIDGE_TOGGLE: 500,
  STAMP_BOUNCE: 340,
  BARRICADE_HIT: 520,
  ROBOT_DUEL: 620,
  ROBOT_DESTROYED: 480,
  ITEM_ACTION: 440,
  TERRAFORM: 420,
} as const;

export const MAX_TIMBER_OUTPUT_BASE = 3 as const;
export const MAX_CRYSTAL_OUTPUT_BASE = 2 as const;
export const MAX_GOLD_OUTPUT_MULTIPLIER = 4.2 as const;
