import {
  AI_PROFILES,
  AI_PROFILE_ORDER,
  DEFAULT_AI_COUNT,
  selectAiProfiles,
  type AiProfileDefinition,
} from '../../config/aiProfiles.ts';
import { DEFAULT_BALANCE_CONFIG } from '../../config/balance.ts';
import { MAX_AI_OPPONENTS, MIN_AI_OPPONENTS } from '../../config/constants.ts';
import {
  DEFAULT_MAP_ID,
  DEFAULT_PROCEDURAL_MAP_SEED,
  MAP_CATALOG,
  MAX_MAP_SEED_LENGTH,
  normalizeMapSeed,
  resolveEffectiveProceduralSeed,
  type MapId,
} from '../../config/mapRegistry.ts';
import type { VoyageMode } from '../../config/voyage.ts';
import { formatMapDisplayName } from '../../engine/mapGenerator.ts';
import type { GameOptions, GameState } from '../../engine/state.ts';
import {
  isValidRoomCode,
  MAX_ROOM_DISPLAY_NAME_LENGTH,
  MAX_ROOM_SEATS,
  MIN_ROOM_SEATS,
  normalizeRoomCode,
} from '../../runtime/roomProtocol.ts';
import type { PersistenceManager } from '../../storage/persistence.ts';
import type { ActiveRunSummary } from '../../storage/schemas.ts';
import type { AiProfileId, CashGoalPreset, PressureMode, VictoryMode } from '../../types/ids.ts';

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
    label: '胜利',
    shortDesc: '金币达标或淘汰全部对手即可获胜，胜后可继续无尽模式',
  },
  {
    id: 'elimination',
    label: '淘汰胜利',
    shortDesc: '关闭金币达标，淘汰所有对手即可获胜',
  },
  {
    id: 'sandbox',
    label: '无尽模式',
    shortDesc: '无胜负终局限制，自由扩张并探索全岛',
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

export { MAP_CATALOG, MAX_MAP_SEED_LENGTH };

export interface LobbyDraftConfig {
  readonly voyage?: VoyageMode;
  readonly humanName: string;
  readonly aiCount: number;
  readonly victoryMode: VictoryMode;
  readonly cashGoal: CashGoalPreset;
  readonly pressureMode: PressureMode;
  readonly mapId?: MapId;
  readonly mapSeed?: string;
}

export const DEFAULT_LOBBY_DRAFT: LobbyDraftConfig = Object.freeze({
  humanName: DEFAULT_HUMAN_NAME,
  aiCount: DEFAULT_AI_COUNT,
  victoryMode: 'dual',
  cashGoal: DEFAULT_BALANCE_CONFIG.defaultCashGoal,
  pressureMode: 'standard',
  mapId: DEFAULT_MAP_ID,
  mapSeed: DEFAULT_PROCEDURAL_MAP_SEED,
});

export function formatSummaryMapBadge(summary: ActiveRunSummary): string {
  return formatMapDisplayName(summary.mapId, summary.mapSeed);
}

export function createRandomMapSeedTag(nowMs: number = Date.now(), salt: number = 0): string {
  const timePart = Math.abs(Math.floor(nowMs)).toString(36).slice(-5);
  const saltPart = ((Math.abs(Math.floor(salt)) % 1296) + 36).toString(36).slice(-2);
  return `sky-${timePart}${saltPart}`;
}

export function normalizeHumanName(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (trimmed.length === 0) {
    return DEFAULT_HUMAN_NAME;
  }
  return Array.from(trimmed).slice(0, MAX_HUMAN_NAME_LENGTH).join('');
}

/**
 * 读取本地持久化的常用玩家名称（单机大厅与好友房间共用）；
 * 未设置或读档异常时安全回退至 DEFAULT_HUMAN_NAME（'领主'）。
 */
export function resolvePreferredPlayerName(
  persistence: PersistenceManager,
  maxLength: number = MAX_HUMAN_NAME_LENGTH,
): string {
  const res = persistence.loadSettings();
  if (!res.ok) {
    return DEFAULT_HUMAN_NAME;
  }
  const saved = res.value.preferredPlayerName?.trim().replace(/\s+/g, ' ');
  if (!saved) {
    return DEFAULT_HUMAN_NAME;
  }
  return Array.from(saved).slice(0, maxLength).join('');
}

/**
 * 将本次开局/入房实际使用的非空称谓写入本地设置，供下次默认预填；
 * 若玩家留空走临时默认名，则保留此前已记住的常用名。
 */
export function rememberPreferredPlayerName(
  persistence: PersistenceManager,
  raw: string,
): string | null {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (trimmed.length === 0) {
    return null;
  }
  const normalized = Array.from(trimmed).slice(0, MAX_ROOM_DISPLAY_NAME_LENGTH).join('');
  persistence.saveSettings({ preferredPlayerName: normalized });
  return normalized;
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

/** 仅更换对局随机种子，保留玩家选择的地图种子、席位和规则。 */
export function buildRestartOptions(state: GameState, localId: string, seed: string): GameOptions {
  const { endlessMode: _inProgress, ...rules } = state.options;
  return {
    ...rules,
    seed,
    humanName: state.players[localId]?.name ?? DEFAULT_HUMAN_NAME,
    aiPlayerIds: state.playerOrder.filter(id => !state.players[id]?.isHuman),
  };
}

export function buildNewGameOptions(
  draft: LobbyDraftConfig,
  seed: string | number = `voyage-${Date.now().toString(36)}`,
): GameOptions {
  const clampedAi = clampAiCount(draft.aiCount);
  const resolvedMapId = draft.mapId ?? DEFAULT_MAP_ID;
  const effectiveMapSeed =
    resolvedMapId === 'procedural'
      ? resolveEffectiveProceduralSeed(normalizeMapSeed(draft.mapSeed) || seed)
      : '';
  return {
    seed,
    humanName: normalizeHumanName(draft.humanName),
    aiPlayerIds: selectAiProfiles(clampedAi),
    ruleProfile: 'solo',
    pressureMode: draft.pressureMode,
    victoryMode: draft.victoryMode,
    cashGoal: draft.cashGoal,
    ...(draft.voyage ? { voyage: draft.voyage } : {}),
    mapId: resolvedMapId,
    ...(effectiveMapSeed.length > 0 ? { mapSeed: effectiveMapSeed } : {}),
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
    return '淘汰胜利';
  }
  return `胜利 · ${summary.cashGoal.toLocaleString('en-US')} 金币`;
}

export function parseRoomCodeFromSearch(search: string): string | null {
  const trimmed = search.trim();
  if (!trimmed) return null;
  const query = trimmed.startsWith('?') ? trimmed.slice(1) : trimmed;
  const params = new URLSearchParams(query);
  const raw = params.get('room');
  if (!raw) return null;
  const normalized = normalizeRoomCode(raw);
  return isValidRoomCode(normalized) ? normalized : null;
}

export function buildRoomInviteUrl(origin: string, roomCode: string): string {
  const normalized = normalizeRoomCode(roomCode);
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/?room=${encodeURIComponent(normalized)}`;
}

export function computeMinAiFillCount(humanCount: number): number {
  const safeHumans = Number.isFinite(humanCount)
    ? Math.max(1, Math.min(MAX_ROOM_SEATS, Math.trunc(humanCount)))
    : 1;
  return Math.max(0, MIN_ROOM_SEATS - safeHumans);
}

export function computeMaxAiFillCount(humanCount: number): number {
  const safeHumans = Number.isFinite(humanCount)
    ? Math.max(1, Math.min(MAX_ROOM_SEATS, Math.trunc(humanCount)))
    : 1;
  return Math.max(0, MAX_ROOM_SEATS - safeHumans);
}

export function selectAiFillProfilesForRoom(
  desiredAiCount: number,
  humanCount: number,
): readonly AiProfileId[] {
  const minAi = computeMinAiFillCount(humanCount);
  const maxAi = computeMaxAiFillCount(humanCount);
  const clamped = Number.isFinite(desiredAiCount)
    ? Math.max(minAi, Math.min(maxAi, Math.trunc(desiredAiCount)))
    : minAi;
  return AI_PROFILE_ORDER.slice(0, clamped);
}

export function buildFriendRoomStartValidation(
  humanCount: number,
  aiFillCount: number,
): { readonly valid: boolean; readonly totalPlayers: number; readonly reason?: string } {
  const safeHumans = Math.max(0, Math.trunc(humanCount));
  const safeAi = Math.max(0, Math.trunc(aiFillCount));
  const totalPlayers = safeHumans + safeAi;
  if (safeHumans < 1) {
    return { valid: false, totalPlayers, reason: '至少需要 1 位真人玩家' };
  }
  if (totalPlayers < MIN_ROOM_SEATS) {
    return {
      valid: false,
      totalPlayers,
      reason: `总人数须满 ${MIN_ROOM_SEATS}–${MAX_ROOM_SEATS} 人（可邀好友或补位性格 AI）`,
    };
  }
  if (totalPlayers > MAX_ROOM_SEATS) {
    return {
      valid: false,
      totalPlayers,
      reason: `房间总席位上限为 ${MAX_ROOM_SEATS} 人`,
    };
  }
  return { valid: true, totalPlayers };
}
