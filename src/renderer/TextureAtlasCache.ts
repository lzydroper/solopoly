import { CanvasSource, Texture } from 'pixi.js';
import {
  BOARD_ESSENTIAL_ICON_IDS,
  getAtlasSvgDataUri,
  type AtlasIconId,
} from '../assets/svg/index.ts';

export type SvgTextureRasterizer = (
  id: AtlasIconId,
  baseSize: number,
  resolution: number,
) => Promise<Texture>;

export interface TextureAtlasCacheOptions {
  readonly baseSize?: number;
  readonly dpr?: number;
  readonly rasterizer?: SvgTextureRasterizer;
}

export interface TextureAtlasCacheStats {
  readonly cachedCount: number;
  readonly bakeResolution: number;
  readonly baseSize: number;
  readonly estimatedBytes: number;
}

/**
 * 按架构硬预算将烘培分辨率严格钳制在 [1, 2]（即 min(devicePixelRatio, 2)）。
 */
export function computeBakeResolution(dpr?: number): number {
  const raw =
    typeof dpr === 'number'
      ? dpr
      : typeof window !== 'undefined' && typeof window.devicePixelRatio === 'number'
        ? window.devicePixelRatio
        : 1;
  if (!Number.isFinite(raw) || raw <= 0) {
    return 1;
  }
  return Math.min(Math.max(raw, 1), 2);
}

async function defaultBrowserRasterizer(
  id: AtlasIconId,
  baseSize: number,
  resolution: number,
): Promise<Texture> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return Texture.EMPTY;
  }

  const dataUri = getAtlasSvgDataUri(id);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Failed to decode SVG icon "${id}"`));
    image.src = dataUri;
  });

  const pixelSize = Math.max(1, Math.round(baseSize * resolution));
  const canvas = document.createElement('canvas');
  canvas.width = pixelSize;
  canvas.height = pixelSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return Texture.EMPTY;
  }

  ctx.clearRect(0, 0, pixelSize, pixelSize);
  ctx.drawImage(img, 0, 0, pixelSize, pixelSize);

  const source = new CanvasSource({
    resource: canvas,
    resolution,
    antialias: true,
  });
  return new Texture({ source });
}

/**
 * PixiJS v8 手绘 SVG 纹理预烘培缓存管线。
 * 每个 AtlasIconId 按 min(devicePixelRatio, 2) 至多烘培 1 份 GPU Texture 并供 Sprite 跨 64–72 格复用。
 */
export class TextureAtlasCache {
  private readonly baseSize: number;
  private readonly bakeResolution: number;
  private readonly rasterizer: SvgTextureRasterizer;
  private readonly cache = new Map<AtlasIconId, Texture>();
  private readonly inFlight = new Map<AtlasIconId, Promise<Texture>>();
  private disposed = false;

  constructor(options: TextureAtlasCacheOptions = {}) {
    this.baseSize = Math.max(16, Math.round(options.baseSize ?? 64));
    this.bakeResolution = computeBakeResolution(options.dpr);
    this.rasterizer = options.rasterizer ?? defaultBrowserRasterizer;
  }

  has(id: AtlasIconId): boolean {
    return this.cache.has(id);
  }

  get(id: AtlasIconId): Texture {
    return this.cache.get(id) ?? Texture.EMPTY;
  }

  async load(id: AtlasIconId): Promise<Texture> {
    if (this.disposed) {
      return Texture.EMPTY;
    }
    const existing = this.cache.get(id);
    if (existing) {
      return existing;
    }
    const pending = this.inFlight.get(id);
    if (pending) {
      return pending;
    }

    const task = this.rasterizer(id, this.baseSize, this.bakeResolution)
      .then((texture) => {
        this.inFlight.delete(id);
        if (this.disposed) {
          if (texture !== Texture.EMPTY) {
            texture.destroy(true);
          }
          return Texture.EMPTY;
        }
        if (texture !== Texture.EMPTY) {
          this.cache.set(id, texture);
        }
        return texture;
      })
      .catch(() => {
        this.inFlight.delete(id);
        return Texture.EMPTY;
      });

    this.inFlight.set(id, task);
    return task;
  }

  async preload(ids: readonly AtlasIconId[]): Promise<void> {
    if (this.disposed || ids.length === 0) {
      return;
    }
    await Promise.all(ids.map((id) => this.load(id)));
  }

  async preloadBoardEssentials(): Promise<void> {
    await this.preload(BOARD_ESSENTIAL_ICON_IDS);
  }

  getStats(): TextureAtlasCacheStats {
    const pixelSide = Math.max(1, Math.round(this.baseSize * this.bakeResolution));
    const bytesPerTexture = pixelSide * pixelSide * 4;
    return {
      cachedCount: this.cache.size,
      bakeResolution: this.bakeResolution,
      baseSize: this.baseSize,
      estimatedBytes: this.cache.size * bytesPerTexture,
    };
  }

  dispose(): void {
    this.disposed = true;
    this.inFlight.clear();
    for (const texture of this.cache.values()) {
      if (texture !== Texture.EMPTY) {
        texture.destroy(true);
      }
    }
    this.cache.clear();
  }
}
