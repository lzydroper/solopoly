import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { MapDefinition } from '../../config/mapArchipelagoV2.ts';
import type { GameState } from '../../engine/state.ts';
import type { BoardTheme } from '../../state/uiStore.ts';
import type { TextureAtlasCache } from '../TextureAtlasCache.ts';

const FOG_CLOUD_PARCHMENT = 0xf7f1e3;
const FOG_CLOUD_ASTRAL = 0x201d3f;
const RELIC_COLOR = 0x6b3fa0;
const RELIC_COLOR_ASTRAL = 0xb98ff5;

/**
 * Z-2 未勘探秘境云雾覆盖层（10 处 88% #F7F1E3 手绘云雾 + 绛紫罗盘问号徽）。
 */
export class FogSecretLayer {
  readonly container = new Container();

  constructor() {
    this.container.label = 'FogSecretLayer';
    this.container.eventMode = 'none';
  }

  render(
    map: MapDefinition,
    state: GameState,
    textureCache: TextureAtlasCache,
    theme: BoardTheme = 'parchment',
  ): void {
    const isAstral = theme === 'astral';
    const removed = this.container.removeChildren();
    for (const child of removed) {
      child.destroy({ children: true, texture: false, textureSource: false });
    }

    const questionTex = textureCache.get('badge_secret_fog');

    for (const node of map.nodes) {
      const runtime = state.nodes[node.id];
      if (!node.isSecret || !runtime || runtime.secretDiscovered) {
        continue;
      }

      const fogGfx = new Graphics();
      fogGfx.position.set(node.x, node.y);
      // 柔和三团云雾/星雾覆盖未勘探节点
      fogGfx.circle(0, 0, 23);
      fogGfx.circle(-12, 4, 15);
      fogGfx.circle(13, 3, 14);
      fogGfx.fill({ color: isAstral ? FOG_CLOUD_ASTRAL : FOG_CLOUD_PARCHMENT, alpha: 0.9 });
      fogGfx.stroke({
        color: isAstral ? RELIC_COLOR_ASTRAL : RELIC_COLOR,
        width: 1.5,
        alpha: 0.72,
      });
      this.container.addChild(fogGfx);

      if (questionTex !== Texture.EMPTY) {
        const badge = new Sprite(questionTex);
        badge.anchor.set(0.5);
        badge.width = 20;
        badge.height = 20;
        badge.position.set(node.x, node.y);
        this.container.addChild(badge);
      }
    }
  }

  dispose(): void {
    this.container.destroy({ children: true, texture: false, textureSource: false });
  }
}
