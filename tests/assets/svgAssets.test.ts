import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ATLAS_ICON_IDS,
  ATLAS_SVG_MARKUP,
  BOARD_ESSENTIAL_ICON_IDS,
  getAtlasSvgDataUri,
  getAtlasSvgMarkup,
  getBuildingIconId,
  getItemIconId,
  getPlayerCrestIconId,
  getRelicIconId,
  getStampIconId,
  getTerrainIconId,
  getWeatherIconId,
} from '../../src/assets/svg/index.ts';
import { AI_PROFILE_ORDER } from '../../src/config/aiProfiles.ts';
import {
  OUTER_ISLAND_IDS,
  RELIC_DEFINITIONS,
  TERRAIN_DEFINITIONS,
} from '../../src/config/entities.ts';
import { ITEM_IDS, type RelicId, type TerrainId, type WeatherId } from '../../src/types/ids.ts';

const SVG_DIR = resolve(process.cwd(), 'src/assets/svg');
const MAX_STATIC_VECTOR_BUDGET_BYTES = 3 * 1024 * 1024; // NFR6: <= 3 MB
const EMOJI_PATTERN = /\p{Extended_Pictographic}/u;

describe('Story 3.1 hand-drawn SVG asset pipeline', () => {
  it('contains all 70 snake_case SVG files with 1:1 registry coverage and stays far under NFR6 3 MB budget', () => {
    const svgFiles = readdirSync(SVG_DIR)
      .filter((name) => name.endsWith('.svg'))
      .sort();

    expect(svgFiles.length).toBe(70);
    expect(ATLAS_ICON_IDS.length).toBe(70);

    const registeredFiles = ATLAS_ICON_IDS.map((id) => `${id}.svg`).sort();
    expect(svgFiles).toEqual(registeredFiles);

    let totalBytes = 0;
    for (const file of svgFiles) {
      const base = file.slice(0, -4);
      expect(/^[a-z0-9_]+$/.test(base), `${file} must be snake_case`).toBe(true);
      const fullPath = join(SVG_DIR, file);
      totalBytes += statSync(fullPath).size;

      const raw = readFileSync(fullPath, 'utf8');
      expect(raw.startsWith('<svg '), `${file} must start with <svg`).toBe(true);
      expect(raw.includes('viewBox="0 0 32 32"'), `${file} must declare viewBox`).toBe(true);
      expect(raw.includes('width="32"'), `${file} must declare explicit width`).toBe(true);
      expect(raw.includes('height="32"'), `${file} must declare explicit height`).toBe(true);
      expect(raw.includes('#3A2B1F'), `${file} must use DESIGN.md ink-primary #3A2B1F`).toBe(true);
      expect(raw.includes('#000000'), `${file} must not use pure black #000000`).toBe(false);
      expect(/<script/i.test(raw), `${file} must not contain <script>`).toBe(false);
      expect(/<text\b/i.test(raw), `${file} must not rely on system font <text>`).toBe(false);
      expect(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/i.test(raw), `${file} must have no external URL`).toBe(false);
      expect(EMOJI_PATTERN.test(raw), `${file} must not contain native system Emoji`).toBe(false);
    }

    expect(totalBytes).toBeGreaterThan(0);
    expect(totalBytes).toBeLessThan(MAX_STATIC_VECTOR_BUDGET_BYTES);
    expect(totalBytes).toBeLessThan(512 * 1024);
  });

  it('maps 100% of terrains, buildings, items, relics, stamps, crests, and weather to registered SVG assets', () => {
    for (const terrain of Object.keys(TERRAIN_DEFINITIONS) as TerrainId[]) {
      const id = getTerrainIconId(terrain);
      expect(ATLAS_SVG_MARKUP[id]).toBeTruthy();
    }

    expect(getBuildingIconId(0)).toBeNull();
    expect(getBuildingIconId(1)).toBe('building_lv1_outpost');
    expect(getBuildingIconId(2)).toBe('building_lv2_manor');
    expect(getBuildingIconId(3)).toBe('building_lv3_citadel');
    expect(getBuildingIconId(4, 'fortress')).toBe('building_lv4_fortress');
    expect(getBuildingIconId(4, 'wonder')).toBe('building_lv4_wonder');

    for (const itemId of ITEM_IDS) {
      expect(getAtlasSvgMarkup(getItemIconId(itemId))).toContain('<svg');
    }

    for (const relicId of Object.keys(RELIC_DEFINITIONS) as RelicId[]) {
      expect(getAtlasSvgMarkup(getRelicIconId(relicId))).toContain('<svg');
    }

    for (const islandId of OUTER_ISLAND_IDS) {
      expect(getAtlasSvgMarkup(getStampIconId(islandId))).toContain('<svg');
    }

    expect(getAtlasSvgMarkup(getPlayerCrestIconId('human'))).toContain('#1B5E9E');
    for (const aiId of AI_PROFILE_ORDER) {
      expect(getAtlasSvgMarkup(getPlayerCrestIconId(aiId))).toContain('<svg');
    }

    const weathers: WeatherId[] = ['clear', 'crystal_tide', 'bountiful', 'storm_market'];
    for (const weather of weathers) {
      expect(getAtlasSvgMarkup(getWeatherIconId(weather))).toContain('<svg');
    }

    expect(BOARD_ESSENTIAL_ICON_IDS.length).toBeGreaterThanOrEqual(30);
    expect(getAtlasSvgDataUri('tile_start').startsWith('data:image/svg+xml;charset=utf-8,')).toBe(
      true,
    );
  });
});
