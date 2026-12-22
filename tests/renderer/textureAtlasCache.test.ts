import { Texture } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import type { AtlasIconId } from '../../src/assets/svg/index.ts';
import {
  computeBakeResolution,
  TextureAtlasCache,
} from '../../src/renderer/TextureAtlasCache.ts';

function createFakeTexture() {
  const destroy = vi.fn();
  return {
    texture: { destroy } as unknown as Texture,
    destroy,
  };
}

describe('TextureAtlasCache (PixiJS v8 DPR baking & reuse)', () => {
  it('clamps bake resolution strictly to min(devicePixelRatio, 2) with floor 1', () => {
    expect(computeBakeResolution(1)).toBe(1);
    expect(computeBakeResolution(1.5)).toBe(1.5);
    expect(computeBakeResolution(2)).toBe(2);
    expect(computeBakeResolution(3)).toBe(2);
    expect(computeBakeResolution(0.5)).toBe(1);
    expect(computeBakeResolution(0)).toBe(1);
    expect(computeBakeResolution(Number.NaN)).toBe(1);
  });

  it('deduplicates concurrent loads, caches baked textures, and returns Texture.EMPTY before bake', async () => {
    let calls = 0;
    const created: Array<{ id: AtlasIconId; destroy: ReturnType<typeof vi.fn> }> = [];
    const cache = new TextureAtlasCache({
      baseSize: 64,
      dpr: 3,
      rasterizer: async (id, baseSize, resolution) => {
        calls += 1;
        expect(baseSize).toBe(64);
        expect(resolution).toBe(2);
        const fake = createFakeTexture();
        created.push({ id, destroy: fake.destroy });
        return fake.texture;
      },
    });

    expect(cache.has('tile_gold')).toBe(false);
    expect(cache.get('tile_gold')).toBe(Texture.EMPTY);

    // Concurrent calls for the same id must share one in-flight rasterization
    const [t1, t2] = await Promise.all([cache.load('tile_gold'), cache.load('tile_gold')]);
    expect(calls).toBe(1);
    expect(t1).toBe(t2);
    expect(cache.has('tile_gold')).toBe(true);
    expect(cache.get('tile_gold')).toBe(t1);

    // Subsequent load hits cache without re-baking
    const t3 = await cache.load('tile_gold');
    expect(calls).toBe(1);
    expect(t3).toBe(t1);

    await cache.preload(['crest_human', 'item_rps_robot', 'tile_gold']);
    expect(calls).toBe(3);

    const stats = cache.getStats();
    expect(stats.cachedCount).toBe(3);
    expect(stats.bakeResolution).toBe(2);
    expect(stats.baseSize).toBe(64);
    expect(stats.estimatedBytes).toBe(3 * 128 * 128 * 4);

    // Dispose must destroy every cached Texture with destroySource=true and zero stats
    cache.dispose();
    expect(cache.getStats().cachedCount).toBe(0);
    expect(cache.get('tile_gold')).toBe(Texture.EMPTY);
    for (const item of created) {
      expect(item.destroy).toHaveBeenCalledWith(true);
    }
  });

  it('degrades safely to Texture.EMPTY on rasterizer failure and destroys late arrivals after dispose', async () => {
    let resolveLate!: (tex: Texture) => void;
    const lateFake = createFakeTexture();
    const cache = new TextureAtlasCache({
      dpr: 1,
      rasterizer: (id) => {
        if (id === 'tile_hazard') {
          return Promise.reject(new Error('decode failed'));
        }
        return new Promise<Texture>((resolve) => {
          resolveLate = resolve;
        });
      },
    });

    const failed = await cache.load('tile_hazard');
    expect(failed).toBe(Texture.EMPTY);
    expect(cache.has('tile_hazard')).toBe(false);

    const inFlight = cache.load('tile_start');
    cache.dispose();
    resolveLate(lateFake.texture);
    const settled = await inFlight;
    expect(settled).toBe(Texture.EMPTY);
    expect(lateFake.destroy).toHaveBeenCalledWith(true);
  });
});
