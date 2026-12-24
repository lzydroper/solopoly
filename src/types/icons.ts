import type {
  AiProfileId,
  IslandId,
  ItemId,
  RelicId,
  TerrainId,
  WeatherId,
} from './ids.ts';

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
