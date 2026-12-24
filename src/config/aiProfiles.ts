import { MAX_AI_OPPONENTS, MIN_AI_OPPONENTS } from './constants.ts';
import type { AiProfileId, PlayerId } from '../types/ids.ts';

/**
 * 6 维 AI 性格权重矩阵契约（SSOT 位于 config 层，满足单向依赖 ai -> engine -> config -> types）。
 */
export interface AiPersonalityWeights {
  /** 咽喉 / 虹吸收税要塞偏好倍率（GDD 范围 0.9–1.6） */
  readonly chokepointFortressWeight: number;
  /** 秘晶 / 天赋偏好倍率（GDD 范围 1.0–1.7） */
  readonly crystalTalentWeight: number;
  /** 黑市套利偏好倍率（GDD 范围 0.85–1.7） */
  readonly marketArbitrageWeight: number;
  /** 常规留现金安全底线（GDD 范围 180–300 金币） */
  readonly cashReserveFloor: number;
  /** 破坏 / 断桥 / 路障 / 机器人 / 星门偏好倍率（GDD 范围 0.8–1.8） */
  readonly disruptionWeight: number;
  /** 跑章远征 / 机动道具（遥控骰 / 双倍充能骰）偏好倍率（GDD 范围 1.0–1.8） */
  readonly expeditionMobilityWeight: number;
  /** Lv.4 进化偏好：偏向虹吸收税要塞的比例（0 = 纯奇观，1 = 纯要塞） */
  readonly fortressPreference: number;
}

export const DEFAULT_AI_WEIGHTS: AiPersonalityWeights = Object.freeze({
  chokepointFortressWeight: 1.0,
  crystalTalentWeight: 1.0,
  marketArbitrageWeight: 1.0,
  cashReserveFloor: 240,
  disruptionWeight: 1.0,
  expeditionMobilityWeight: 1.0,
  fortressPreference: 0.5,
});

export type PlayerCrestId = 'compass' | 'flame' | 'astrolabe' | 'gem' | 'fox' | 'anchor';

export interface AiProfileDefinition {
  readonly id: AiProfileId;
  readonly name: string;
  readonly archetype: string;
  readonly crestId: Exclude<PlayerCrestId, 'compass'>;
  readonly shortGlyph: string;
  readonly colorHex: number;
  readonly colorCss: string;
  readonly colorToken: string;
  readonly weights: AiPersonalityWeights;
}

export const HUMAN_PLAYER_COLOR_HEX = 0x1b5e9e as const;
export const HUMAN_PLAYER_COLOR_CSS = '#1B5E9E' as const;
export const DEFAULT_AI_COUNT = 4 as const;

export const AI_PROFILE_ORDER: readonly AiProfileId[] = Object.freeze([
  'crimson',
  'astral',
  'emerald',
  'abyss',
  'azure',
] as const);

/**
 * GDD《5 位差异化 AI 性格权重矩阵》与 DESIGN.md 色盲安全双重编码 SSOT。
 */
export const AI_PROFILES: Readonly<Record<AiProfileId, AiProfileDefinition>> = Object.freeze({
  crimson: Object.freeze({
    id: 'crimson',
    name: '赤焰霸主',
    archetype: '铁血要塞流',
    crestId: 'flame',
    shortGlyph: '焰',
    colorHex: 0xc4322b,
    colorCss: '#C4322B',
    colorToken: 'player-ai-crimson',
    weights: Object.freeze({
      chokepointFortressWeight: 1.6,
      crystalTalentWeight: 1.0,
      marketArbitrageWeight: 0.85,
      cashReserveFloor: 180,
      disruptionWeight: 1.3,
      expeditionMobilityWeight: 1.0,
      fortressPreference: 0.85,
    }),
  }),
  astral: Object.freeze({
    id: 'astral',
    name: '星穹大贤',
    archetype: '秘晶天赋流',
    crestId: 'astrolabe',
    shortGlyph: '星',
    colorHex: 0x6a3fa0,
    colorCss: '#6A3FA0',
    colorToken: 'player-ai-astral',
    weights: Object.freeze({
      chokepointFortressWeight: 1.0,
      crystalTalentWeight: 1.7,
      marketArbitrageWeight: 1.0,
      cashReserveFloor: 280,
      disruptionWeight: 0.8,
      expeditionMobilityWeight: 1.1,
      fortressPreference: 0.25,
    }),
  }),
  emerald: Object.freeze({
    id: 'emerald',
    name: '翡翠财阀',
    archetype: '黑市囤积流',
    crestId: 'gem',
    shortGlyph: '翡',
    colorHex: 0x1d7a52,
    colorCss: '#1D7A52',
    colorToken: 'player-ai-emerald',
    weights: Object.freeze({
      chokepointFortressWeight: 1.1,
      crystalTalentWeight: 1.1,
      marketArbitrageWeight: 1.7,
      cashReserveFloor: 300,
      disruptionWeight: 0.9,
      expeditionMobilityWeight: 1.1,
      fortressPreference: 0.35,
    }),
  }),
  abyss: Object.freeze({
    id: 'abyss',
    name: '深渊刺客',
    archetype: '断桥搅局流',
    crestId: 'fox',
    shortGlyph: '渊',
    colorHex: 0x3e4c59,
    colorCss: '#3E4C59',
    colorToken: 'player-ai-abyss',
    weights: Object.freeze({
      chokepointFortressWeight: 1.2,
      crystalTalentWeight: 1.0,
      marketArbitrageWeight: 1.0,
      cashReserveFloor: 240,
      disruptionWeight: 1.8,
      expeditionMobilityWeight: 1.3,
      fortressPreference: 0.8,
    }),
  }),
  azure: Object.freeze({
    id: 'azure',
    name: '沧澜行商',
    archetype: '远征盖章流',
    crestId: 'anchor',
    shortGlyph: '澜',
    colorHex: 0xc26d18,
    colorCss: '#C26D18',
    colorToken: 'player-ai-azure',
    weights: Object.freeze({
      chokepointFortressWeight: 0.9,
      crystalTalentWeight: 1.1,
      marketArbitrageWeight: 1.3,
      cashReserveFloor: 240,
      disruptionWeight: 1.0,
      expeditionMobilityWeight: 1.8,
      fortressPreference: 0.5,
    }),
  }),
});

export function isAiProfileId(id: string): id is AiProfileId {
  return Object.hasOwn(AI_PROFILES, id);
}

/**
 * 按开局人数（1–5 位）依次选取对应数量的 AI 性格 ID。
 */
export function selectAiProfiles(count: number = DEFAULT_AI_COUNT): readonly AiProfileId[] {
  const safeCount = Number.isFinite(count) ? Math.trunc(count) : DEFAULT_AI_COUNT;
  const clamped = Math.max(MIN_AI_OPPONENTS, Math.min(MAX_AI_OPPONENTS, safeCount));
  return AI_PROFILE_ORDER.slice(0, clamped);
}

export function getAiProfile(playerId: PlayerId): AiProfileDefinition | null {
  return isAiProfileId(playerId) ? AI_PROFILES[playerId] : null;
}

export function getAiPersonalityWeights(playerId: PlayerId): AiPersonalityWeights {
  return isAiProfileId(playerId) ? AI_PROFILES[playerId].weights : DEFAULT_AI_WEIGHTS;
}

export function getAiDisplayName(playerId: PlayerId): string {
  return isAiProfileId(playerId) ? AI_PROFILES[playerId].name : playerId;
}

export type SeatVisualSlot = 'human' | AiProfileId;

export const SEAT_VISUAL_SLOT_ORDER: readonly SeatVisualSlot[] = Object.freeze([
  'human',
  ...AI_PROFILE_ORDER,
] as const);

/**
 * 为 2–6 席（混合多真人 + 补位 AI）确定性地解析互不冲突的视觉槽位（配色 + 纹章）：
 * - AI 性格 ID 始终保留自身槽位；
 * - 'human' 保留 'human' 槽位；
 * - 其余多真人席位 ID 按 playerOrder 顺序从剩余未占用槽位依次分配，确保 6 席以内零碰撞。
 */
export function resolveSeatVisualSlot(
  playerId: PlayerId,
  playerOrder?: readonly PlayerId[],
): SeatVisualSlot {
  if (isAiProfileId(playerId)) {
    return playerId;
  }
  if (playerId === 'human') {
    return 'human';
  }
  if (!playerOrder || playerOrder.length === 0) {
    return 'human';
  }

  const claimedSlots = new Set<SeatVisualSlot>();
  const customSeats: PlayerId[] = [];
  const seenCustom = new Set<PlayerId>();

  for (const id of playerOrder) {
    if (isAiProfileId(id)) {
      claimedSlots.add(id);
    } else if (id === 'human') {
      claimedSlots.add('human');
    } else if (!seenCustom.has(id)) {
      seenCustom.add(id);
      customSeats.push(id);
    }
  }

  const customIndex = customSeats.indexOf(playerId);
  if (customIndex < 0) {
    return 'human';
  }

  const availableSlots = SEAT_VISUAL_SLOT_ORDER.filter((slot) => !claimedSlots.has(slot));
  if (availableSlots.length === 0) {
    return SEAT_VISUAL_SLOT_ORDER[customIndex % SEAT_VISUAL_SLOT_ORDER.length] ?? 'human';
  }
  return availableSlots[customIndex % availableSlots.length] ?? 'human';
}

export function getPlayerColorHex(playerId: PlayerId, playerOrder?: readonly PlayerId[]): number {
  const slot = resolveSeatVisualSlot(playerId, playerOrder);
  if (slot !== 'human') {
    return AI_PROFILES[slot].colorHex;
  }
  return HUMAN_PLAYER_COLOR_HEX;
}

export function getPlayerColorCss(playerId: PlayerId, playerOrder?: readonly PlayerId[]): string {
  const slot = resolveSeatVisualSlot(playerId, playerOrder);
  if (slot !== 'human') {
    return AI_PROFILES[slot].colorCss;
  }
  return HUMAN_PLAYER_COLOR_CSS;
}

export function getPlayerCrestId(
  playerId: PlayerId,
  playerOrder?: readonly PlayerId[],
): PlayerCrestId {
  const slot = resolveSeatVisualSlot(playerId, playerOrder);
  if (slot !== 'human') {
    return AI_PROFILES[slot].crestId;
  }
  return 'compass';
}
