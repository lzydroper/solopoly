import { ARCHIPELAGO_V2_MAP, type MapDefinition } from './mapArchipelagoV2.ts';
import { CRESCENT_RIFT_MAP } from './mapCrescentRift.ts';
import { TWIN_RINGS_MAP } from './mapTwinRings.ts';

export const PRESET_MAP_IDS = [
  'archipelago_v2',
  'twin_rings_v1',
  'crescent_rift_v1',
] as const;

export type PresetMapId = (typeof PRESET_MAP_IDS)[number];

export const MAP_IDS = [...PRESET_MAP_IDS, 'procedural'] as const;
export type MapId = (typeof MAP_IDS)[number];

export const DEFAULT_MAP_ID: PresetMapId = 'archipelago_v2';
export const DEFAULT_PROCEDURAL_MAP_SEED = 'sky-voyage-1' as const;
export const MAX_MAP_SEED_LENGTH = 32 as const;

export interface MapCatalogEntry {
  readonly id: MapId;
  readonly name: string;
  readonly subtitle: string;
  readonly geometrySummary: string;
  readonly nodeCountLabel: string;
  readonly bridgeCountLabel: string;
  readonly isProcedural: boolean;
}

export const PRESET_MAPS: Readonly<Record<PresetMapId, MapDefinition>> = Object.freeze({
  archipelago_v2: ARCHIPELAGO_V2_MAP,
  twin_rings_v1: TWIN_RINGS_MAP,
  crescent_rift_v1: CRESCENT_RIFT_MAP,
});

export const MAP_CATALOG: readonly MapCatalogEntry[] = Object.freeze([
  {
    id: 'archipelago_v2',
    name: '浮空群岛 v2.0',
    subtitle: '经典辐射六岛',
    geometrySummary: '中央险峰枢纽 + 五岛外环 8 桥，均衡开荒与断桥卡点',
    nodeCountLabel: '68 格',
    bridgeCountLabel: '8 座浮桥',
    isProcedural: false,
  },
  {
    id: 'twin_rings_v1',
    name: '双环星轨群岛',
    subtitle: '东西双环交错',
    geometrySummary: '双星轨对峙 + 跨环星门与双弦桥，偏重外环偷渡与跨环反制',
    nodeCountLabel: '66 格',
    bridgeCountLabel: '8 座浮桥',
    isProcedural: false,
  },
  {
    id: 'crescent_rift_v1',
    name: '新月裂谷星链',
    subtitle: '狭长新月弧链',
    geometrySummary: '五岛新月弧链 + 内湾险峰三跳板，咽喉收税与长廊防守拉满',
    nodeCountLabel: '70 格',
    bridgeCountLabel: '8 座浮桥',
    isProcedural: false,
  },
  {
    id: 'procedural',
    name: '随机异形群岛',
    subtitle: '种子过程化生成',
    geometrySummary: '基于 Mulberry32 种子确定性生成 64–72 格异形群岛，全端同种同图',
    nodeCountLabel: '64–72 格',
    bridgeCountLabel: '7–8 座浮桥',
    isProcedural: true,
  },
] as const);

export function isPresetMapId(value: unknown): value is PresetMapId {
  return typeof value === 'string' && Object.hasOwn(PRESET_MAPS, value);
}

export function isMapId(value: unknown): value is MapId {
  return value === 'procedural' || isPresetMapId(value);
}

export function normalizeMapSeed(raw: string | number | undefined | null): string {
  if (raw === undefined || raw === null) {
    return '';
  }
  const cleaned = String(raw).trim().replace(/\s+/g, '-');
  if (cleaned.length === 0) {
    return '';
  }
  let result = '';
  for (const ch of cleaned) {
    if (result.length + ch.length > MAX_MAP_SEED_LENGTH) {
      break;
    }
    result += ch;
  }
  return result;
}

export function resolveEffectiveProceduralSeed(raw?: string | number | null): string {
  const normalized = normalizeMapSeed(raw);
  return normalized.length > 0 ? normalized : DEFAULT_PROCEDURAL_MAP_SEED;
}

export function getMapCatalogEntry(mapId: MapId): MapCatalogEntry {
  return MAP_CATALOG.find((item) => item.id === mapId) ?? MAP_CATALOG[0]!;
}
