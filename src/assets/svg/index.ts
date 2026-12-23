import type {
  AiProfileId,
  IslandId,
  ItemId,
  PlayerId,
  RelicId,
  TerrainId,
  WeatherId,
} from '../../types/ids.ts';

export type TerrainIconId = `tile_${TerrainId}`;
export type BuildingIconId =
  | 'building_lv1_outpost'
  | 'building_lv2_manor'
  | 'building_lv3_citadel'
  | 'building_lv4_fortress'
  | 'building_lv4_wonder';
export type ItemIconId = `item_${ItemId}`;
export type RelicIconId = `relic_${RelicId}`;
export type OuterIslandId = Exclude<IslandId, 'harbor'>;
export type StampIconId = `stamp_${OuterIslandId}`;
export type CrestIconId = `crest_${'human' | AiProfileId}`;
export type BadgeIconId =
  | 'badge_star'
  | 'badge_max'
  | 'badge_cooldown'
  | 'badge_mortgage'
  | 'badge_checked'
  | 'badge_barricade'
  | 'badge_rps_pool'
  | 'badge_danger_toll'
  | 'badge_secret_fog'
  | 'badge_gold'
  | 'badge_timber'
  | 'badge_crystal'
  | 'badge_shield'
  | 'badge_vault'
  | `badge_weather_${WeatherId}`;

export type AtlasIconId =
  | TerrainIconId
  | BuildingIconId
  | ItemIconId
  | RelicIconId
  | StampIconId
  | CrestIconId
  | BadgeIconId;

export const ATLAS_ICON_IDS: readonly AtlasIconId[] = Object.freeze([
  // 13 Terrains
  'tile_start',
  'tile_checkpoint',
  'tile_gold',
  'tile_timber',
  'tile_crystal',
  'tile_swamp',
  'tile_compound',
  'tile_supply',
  'tile_relic',
  'tile_market',
  'tile_mystery',
  'tile_portal',
  'tile_hazard',
  // 5 Buildings & Lv.4 Evolutions
  'building_lv1_outpost',
  'building_lv2_manor',
  'building_lv3_citadel',
  'building_lv4_fortress',
  'building_lv4_wonder',
  // 13 Tactical Items
  'item_remote_dice',
  'item_double_dice',
  'item_quantum_teleport',
  'item_absolute_barricade',
  'item_bridge_decree',
  'item_terraform_scroll',
  'item_plunder_drone',
  'item_damage_shield',
  'item_market_manipulator',
  'item_harvest_surge',
  'item_buyout_coupon',
  'item_rps_robot',
  'item_evolution_blueprint',
  // 10 Permanent Relics
  'relic_golden_abacus',
  'relic_astral_prism',
  'relic_junction_compass',
  'relic_titan_wrench',
  'relic_hoard_magnet',
  'relic_emerald_seed',
  'relic_lord_tax_seal',
  'relic_dimension_satchel',
  'relic_leyline_core',
  'relic_fate_twin_dice',
  // 5 Outer Island Wax Stamps
  'stamp_glacier',
  'stamp_peninsula',
  'stamp_lava',
  'stamp_reef',
  'stamp_peak',
  // 6 Colorblind-Safe Player Crests
  'crest_human',
  'crest_crimson',
  'crest_astral',
  'crest_emerald',
  'crest_abyss',
  'crest_azure',
  // 18 Node Badges, Resources & Weather
  'badge_star',
  'badge_max',
  'badge_cooldown',
  'badge_mortgage',
  'badge_checked',
  'badge_barricade',
  'badge_rps_pool',
  'badge_danger_toll',
  'badge_secret_fog',
  'badge_gold',
  'badge_timber',
  'badge_crystal',
  'badge_shield',
  'badge_vault',
  'badge_weather_clear',
  'badge_weather_crystal_tide',
  'badge_weather_bountiful',
  'badge_weather_storm_market',
] as const);

export const BOARD_ESSENTIAL_ICON_IDS: readonly AtlasIconId[] = Object.freeze([
  'tile_start',
  'tile_checkpoint',
  'tile_gold',
  'tile_timber',
  'tile_crystal',
  'tile_swamp',
  'tile_compound',
  'tile_supply',
  'tile_relic',
  'tile_market',
  'tile_mystery',
  'tile_portal',
  'tile_hazard',
  'building_lv1_outpost',
  'building_lv2_manor',
  'building_lv3_citadel',
  'building_lv4_fortress',
  'building_lv4_wonder',
  'crest_human',
  'crest_crimson',
  'crest_astral',
  'crest_emerald',
  'crest_abyss',
  'crest_azure',
  'item_rps_robot',
  'badge_star',
  'badge_max',
  'badge_cooldown',
  'badge_mortgage',
  'badge_checked',
  'badge_barricade',
  'badge_rps_pool',
  'badge_danger_toll',
  'badge_secret_fog',
] as const);

const rawModules = import.meta.glob<string>('./*.svg', {
  query: '?raw',
  import: 'default',
  eager: true,
});

function buildSvgMarkupRegistry(): Readonly<Record<AtlasIconId, string>> {
  const map = {} as Record<AtlasIconId, string>;
  for (const id of ATLAS_ICON_IDS) {
    const markup = rawModules[`./${id}.svg`];
    if (typeof markup !== 'string' || markup.trim().length === 0) {
      throw new Error(`Missing SVG asset for AtlasIconId "${id}"`);
    }
    map[id] = markup;
  }
  return Object.freeze(map);
}

export const ATLAS_SVG_MARKUP: Readonly<Record<AtlasIconId, string>> = buildSvgMarkupRegistry();

export function getAtlasSvgMarkup(id: AtlasIconId): string {
  return ATLAS_SVG_MARKUP[id];
}

export function getAtlasSvgDataUri(id: AtlasIconId): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(ATLAS_SVG_MARKUP[id])}`;
}

export function getTerrainIconId(terrain: TerrainId): TerrainIconId {
  return `tile_${terrain}`;
}

export function getBuildingIconId(
  level: number,
  evolution?: 'fortress' | 'wonder' | null,
): BuildingIconId | null {
  if (level <= 0) return null;
  if (level === 1) return 'building_lv1_outpost';
  if (level === 2) return 'building_lv2_manor';
  if (level === 3) return 'building_lv3_citadel';
  return evolution === 'wonder' ? 'building_lv4_wonder' : 'building_lv4_fortress';
}

export function getItemIconId(itemId: ItemId): ItemIconId {
  return `item_${itemId}`;
}

export function getRelicIconId(relicId: RelicId): RelicIconId {
  return `relic_${relicId}`;
}

export function getStampIconId(islandId: OuterIslandId): StampIconId {
  return `stamp_${islandId}`;
}

export function getPlayerCrestIconId(playerId: PlayerId): CrestIconId {
  switch (playerId) {
    case 'crimson':
      return 'crest_crimson';
    case 'astral':
      return 'crest_astral';
    case 'emerald':
      return 'crest_emerald';
    case 'abyss':
      return 'crest_abyss';
    case 'azure':
      return 'crest_azure';
    default:
      return 'crest_human';
  }
}

export function getWeatherIconId(weatherId: WeatherId): BadgeIconId {
  return `badge_weather_${weatherId}`;
}
