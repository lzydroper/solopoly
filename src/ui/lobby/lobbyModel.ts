import {
  AI_PROFILES,
  DEFAULT_AI_COUNT,
  selectAiProfiles,
  type AiProfileDefinition,
} from '../../config/aiProfiles.ts';
import { DEFAULT_BALANCE_CONFIG } from '../../config/balance.ts';
import { MAX_AI_OPPONENTS, MIN_AI_OPPONENTS } from '../../config/constants.ts';
import type { GameOptions } from '../../engine/state.ts';
import type { PersistenceManager } from '../../storage/persistence.ts';
import type { ActiveRunSummary } from '../../storage/schemas.ts';
import type { CashGoalPreset, PressureMode, VictoryMode } from '../../types/ids.ts';

export const DEFAULT_HUMAN_NAME = '领主' as const;
export const MAX_HUMAN_NAME_LENGTH = 12 as const;

export const CASH_GOAL_PRESETS: readonly CashGoalPreset[] =
  DEFAULT_BALANCE_CONFIG.cashGoalPresets;

export interface VictoryModeOption {
  readonly id: VictoryMode;
  readonly label: string;
  readonly shortDesc: string;
}

export const VICTORY_MODE_OPTIONS: readonly VictoryModeOption[] = Object.freeze([
  {
    id: 'dual',
    label: '标准双轨',
    shortDesc: '净现金达标或淘汰全部对手即可宣告胜利，胜后可转无尽囤积',
  },
  {
    id: 'elimination',
    label: '仅淘汰清场',
    shortDesc: '关闭现金达标，唯有让所有对手资金链断裂方可登顶',
  },
  {
    id: 'sandbox',
    label: '纯无尽沙盒',
    shortDesc: '无胜负终局限制，自由囤积、进化奇观并探索全岛秘境',
  },
] as const);

export interface PressureModeOption {
  readonly id: PressureMode;
  readonly label: string;
  readonly shortDesc: string;
}

export const PRESSURE_MODE_OPTIONS: readonly PressureModeOption[] = Object.freeze([
  {
    id: 'standard',
    label: '标准硬核',
    shortDesc: '完整远征税曲线与高烈度对抗，推荐 25–45 回合深度策略局',
  },
  {
    id: 'relaxed',
    label: '舒缓囤积',
    shortDesc: '温和远征税与更宽裕的破产缓冲，轻松享受圈地与回港爆发',
  },
] as const);

export interface LobbyDraftConfig {
  readonly humanName: string;
  readonly aiCount: number;
  readonly victoryMode: VictoryMode;
  readonly cashGoal: CashGoalPreset;
  readonly pressureMode: PressureMode;
}

export const DEFAULT_LOBBY_DRAFT: LobbyDraftConfig = Object.freeze({
  humanName: DEFAULT_HUMAN_NAME,
  aiCount: DEFAULT_AI_COUNT,
  victoryMode: 'dual',
  cashGoal: DEFAULT_BALANCE_CONFIG.defaultCashGoal,
  pressureMode: 'standard',
});

export function normalizeHumanName(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (trimmed.length === 0) {
    return DEFAULT_HUMAN_NAME;
  }
  return Array.from(trimmed).slice(0, MAX_HUMAN_NAME_LENGTH).join('');
}

export function clampAiCount(count: number): number {
  if (!Number.isFinite(count)) {
    return DEFAULT_AI_COUNT;
  }
  return Math.max(MIN_AI_OPPONENTS, Math.min(MAX_AI_OPPONENTS, Math.round(count)));
}

export function getSelectedAiProfileDefs(aiCount: number): readonly AiProfileDefinition[] {
  const ids = selectAiProfiles(clampAiCount(aiCount));
  return ids.map((id) => AI_PROFILES[id]);
}

export function buildNewGameOptions(
  draft: LobbyDraftConfig,
  seed: string | number = `voyage-${Date.now().toString(36)}`,
): GameOptions {
  const clampedAi = clampAiCount(draft.aiCount);
  return {
    seed,
    humanName: normalizeHumanName(draft.humanName),
    aiPlayerIds: selectAiProfiles(clampedAi),
    ruleProfile: 'solo',
    pressureMode: draft.pressureMode,
    victoryMode: draft.victoryMode,
    cashGoal: draft.cashGoal,
  };
}

export interface LobbyResumeState {
  readonly hasResume: boolean;
  readonly summary: ActiveRunSummary | null;
  readonly corruptedDetected: boolean;
}

/**
 * 读取本地 active-run 摘要，决定 S01 大厅是否置顶「继续上次战局」主卡。
 * 无存档或损坏清理回退时均自动隐藏续玩卡，默认聚焦「开启新航程」表单。
 */
export function resolveLobbyResumeCard(persistence: PersistenceManager): LobbyResumeState {
  const res = persistence.readActiveRunSummary();
  if (!res.ok) {
    return {
      hasResume: false,
      summary: null,
      corruptedDetected: res.error.code === 'SAVE_CORRUPTED',
    };
  }
  if (res.value === null) {
    return {
      hasResume: false,
      summary: null,
      corruptedDetected: false,
    };
  }
  return {
    hasResume: true,
    summary: res.value,
    corruptedDetected: false,
  };
}

export function formatVictoryModeBadge(summary: ActiveRunSummary): string {
  if (summary.endlessMode || summary.victoryMode === 'sandbox') {
    return '无尽模式';
  }
  if (summary.victoryMode === 'elimination') {
    return '淘汰清场';
  }
  return `标准双轨 · ${summary.cashGoal.toLocaleString('en-US')} 金`;
}
