import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { getPlayerCrestIconId } from '../../assets/svg/index.ts';
import { getPlayerColorHex } from '../../config/aiProfiles.ts';
import type { MapNode } from '../../config/mapArchipelagoV2.ts';
import type { GameState } from '../../engine/state.ts';
import type { NodeId, PlayerId } from '../../types/ids.ts';
import type { TextureAtlasCache } from '../TextureAtlasCache.ts';

const INK_PRIMARY = 0x3a2b1f;
const GOLD_PRIMARY = 0xd4942a;
const SURFACE_CLOUD = 0xfffdf7;

/**
 * Z-2 棋子层（1–6 枚玩家棋子，带暖褐椭圆接触影、专属纹章 Sprite 与同格环形均布防重叠）。
 */
export class TokenLayer {
  readonly container = new Container();

  constructor() {
    this.container.label = 'TokenLayer';
    this.container.eventMode = 'none';
  }

  render(
    nodeLookup: ReadonlyMap<NodeId, MapNode>,
    state: GameState,
    visualTokenOverrides: Readonly<Record<PlayerId, NodeId>>,
    textureCache: TextureAtlasCache,
  ): void {
    const removed = this.container.removeChildren();
    for (const child of removed) {
      child.destroy({ children: true, texture: false, textureSource: false });
    }

    const byNode = new Map<NodeId, PlayerId[]>();
    for (const playerId of state.playerOrder) {
      const p = state.players[playerId];
      if (!p || (p.bankrupt && !Object.hasOwn(visualTokenOverrides, playerId))) continue;
      const visualNodeId = visualTokenOverrides[playerId] ?? p.position;
      const list = byNode.get(visualNodeId) ?? [];
      list.push(playerId);
      byNode.set(visualNodeId, list);
    }

    for (const [nodeId, occupants] of byNode) {
      const node = nodeLookup.get(nodeId);
      if (!node) continue;

      occupants.forEach((playerId, idx) => {
        const angle = (Math.PI * 2 * idx) / Math.max(1, occupants.length) - Math.PI / 2;
        const offset = occupants.length > 1 ? 15 : 0;
        const tx = node.x + Math.cos(angle) * offset;
        const ty = node.y + Math.sin(angle) * offset;
        const isActive = playerId === state.activePlayerId;
        const tokenRadius = isActive ? 13 : 10.5;

        const tokenGfx = new Graphics();
        // 棋子底部椭圆接触影（DESIGN.md Z-2）
        tokenGfx.ellipse(tx, ty + tokenRadius - 1, tokenRadius * 0.9, tokenRadius * 0.42);
        tokenGfx.fill({ color: INK_PRIMARY, alpha: 0.28 });

        // 活跃玩家外圈鎏金光环
        if (isActive) {
          tokenGfx.circle(tx, ty, tokenRadius + 3.5);
          tokenGfx.stroke({ color: GOLD_PRIMARY, width: 2, alpha: 0.85 });
        }

        tokenGfx.circle(tx, ty, tokenRadius);
        tokenGfx.fill({ color: getPlayerColorHex(playerId) });
        tokenGfx.stroke({
          color: isActive ? GOLD_PRIMARY : SURFACE_CLOUD,
          width: isActive ? 2.8 : 2,
        });
        this.container.addChild(tokenGfx);

        const tex = textureCache.get(getPlayerCrestIconId(playerId));
        if (tex !== Texture.EMPTY) {
          const crest = new Sprite(tex);
          crest.anchor.set(0.5);
          crest.width = tokenRadius * 1.55;
          crest.height = tokenRadius * 1.55;
          crest.position.set(tx, ty);
          this.container.addChild(crest);
        }
      });
    }
  }

  dispose(): void {
    this.container.destroy({ children: true, texture: false, textureSource: false });
  }
}
