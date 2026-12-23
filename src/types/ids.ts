export type NodeId = string;
export type PlayerId = string;
export type BridgeId = string;
export const ITEM_IDS = Object.freeze([
  'remote_dice',
  'double_dice',
  'quantum_teleport',
  'absolute_barricade',
  'bridge_decree',
  'terraform_scroll',
  'plunder_drone',
  'damage_shield',
  'market_manipulator',
  'harvest_surge',
  'buyout_coupon',
  'rps_robot',
  'evolution_blueprint',
] as const);

export const MYSTERY_EVENT_IDS = Object.freeze([
  'starlight_coffer',
  'geomancer_scroll',
  'relic_auction',
  'skywhale_stranding',
  'thunder_forge',
  'lost_cartographer',
  'smuggler_ledger',
  'fog_market',
  'echoing_well',
  'astral_tidepool',
  'bone_dice_gambit',
  'sunken_bell_altar',
] as const);

export const MARKET_RESOURCES = Object.freeze(['timber', 'crystal'] as const);

export type IslandId =
  | 'harbor'
  | 'glacier'
  | 'peninsula'
  | 'lava'
  | 'reef'
  | 'peak';

export type TerrainId =
  | 'start'
  | 'checkpoint'
  | 'gold'
  | 'timber'
  | 'crystal'
  | 'swamp'
  | 'compound'
  | 'supply'
  | 'relic'
  | 'market'
  | 'mystery'
  | 'portal'
  | 'hazard';

export type ItemId = (typeof ITEM_IDS)[number];

export type RelicId =
  | 'golden_abacus'
  | 'astral_prism'
  | 'junction_compass'
  | 'titan_wrench'
  | 'hoard_magnet'
  | 'emerald_seed'
  | 'lord_tax_seal'
  | 'dimension_satchel'
  | 'leyline_core'
  | 'fate_twin_dice';

export type WeatherId = 'clear' | 'crystal_tide' | 'bountiful' | 'storm_market';
export type MarketResource = (typeof MARKET_RESOURCES)[number];

export type TalentId =
  | 'expedition_dividend'
  | 'synergy_network'
  | 'endless_granary'
  | 'wild_exploration'
  | 'black_market_vip'
  | 'island_sovereignty'
  | 'opportunist_hand'
  | 'iron_defense'
  | 'master_of_fate';

export type BountyId =
  | 'bounty_synergy_start'
  | 'bounty_hostile_buyout'
  | 'bounty_terraform_or_bridge'
  | 'bounty_lv4_evolution'
  | 'bounty_eliminate_ai';

export type EventId = (typeof MYSTERY_EVENT_IDS)[number];
export type MysteryOptionChoice = 'SAFE' | 'RISKY';

export type AiProfileId = 'crimson' | 'astral' | 'emerald' | 'abyss' | 'azure';

export type BgmId =
  | 'skyward_cartography'
  | 'distant_horizon'
  | 'catharsis'
  | 'cloud_gen_shin'
  | (string & {});

export type SfxId =
  | 'page_flip'
  | 'dice_roll'
  | 'token_step'
  | 'wax_stamp'
  | 'coin_cascade'
  | 'bridge_toggle'
  | 'fortress_horn'
  | 'danger_gong'
  | 'robot_duel';

export type RuleProfile = 'solo' | 'multiplayer-symmetric';
export type PressureMode = 'standard' | 'relaxed';
export type VictoryMode = 'dual' | 'elimination' | 'sandbox';
export type CashGoalPreset = 10000 | 15000 | 25000;
