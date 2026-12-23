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

interface TokenAnimState {
  readonly nodeContainer: Container;
  readonly pulseRing: Graphics;
  readonly bodyContainer: Container;
  isActive: boolean;
  x: number;
  y: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  hopProgress: number;
}

/**
 * Z-2 棋子层（1–6 枚玩家棋子）：
 * 保留持久化节点容器并在 Ticker 中执行平滑抛物线起跳插值与当前行动棋子呼吸跃动（热路径零分配）。
 */
export class TokenLayer {
  readonly container = new Container();
  private readonly animMap = new Map<PlayerId, TokenAnimState>();
  private elapsed = 0;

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
    const visiblePlayers = new Set<PlayerId>();
    const byNode = new Map<NodeId, PlayerId[]>();

    for (const playerId of state.playerOrder) {
      const p = state.players[playerId];
      if (!p || (p.bankrupt && !Object.hasOwn(visualTokenOverrides, playerId))) continue;
      visiblePlayers.add(playerId);
      const visualNodeId = visualTokenOverrides[playerId] ?? p.position;
      const list = byNode.get(visualNodeId) ?? [];
      list.push(playerId);
      byNode.set(visualNodeId, list);
    }

    // 清理已破产退场的棋子
    for (const [pid, anim] of this.animMap) {
      if (!visiblePlayers.has(pid)) {
        anim.nodeContainer.destroy({ children: true, texture: false, textureSource: false });
        this.animMap.delete(pid);
      }
    }

    for (const [nodeId, occupants] of byNode) {
      const node = nodeLookup.get(nodeId);
      if (!node) continue;

      occupants.forEach((playerId, idx) => {
        const angle = (Math.PI * 2 * idx) / Math.max(1, occupants.length) - Math.PI / 2;
        const offset = occupants.length > 1 ? 15 : 0;
        const tx = node.x + Math.cos(angle) * offset;
        const ty = node.y + Math.sin(angle) * offset;
        const isActive = playerId === state.activePlayerId && state.phase !== 'GAME_OVER';
        const tokenRadius = isActive ? 13.5 : 10.5;

        let anim = this.animMap.get(playerId);
        if (!anim) {
          const nodeContainer = new Container();
          const pulseRing = new Graphics();
          const bodyContainer = new Container();
          nodeContainer.addChild(pulseRing, bodyContainer);
          nodeContainer.position.set(tx, ty);
          this.container.addChild(nodeContainer);
          anim = {
            nodeContainer,
            pulseRing,
            bodyContainer,
            isActive,
            x: tx,
            y: ty,
            startX: tx,
            startY: ty,
            targetX: tx,
            targetY: ty,
            hopProgress: 1,
          };
          this.animMap.set(playerId, anim);
        } else if (Math.hypot(tx - anim.targetX, ty - anim.targetY) > 1.5) {
          // 触发平滑弧线跳跃过渡
          anim.startX = anim.x;
          anim.startY = anim.y;
          anim.targetX = tx;
          anim.targetY = ty;
          anim.hopProgress = 0;
        }
        anim.isActive = isActive;

        // 重绘脚底扩散呼吸光环（当前行动棋子专属）
        anim.pulseRing.clear();
        if (isActive) {
          anim.pulseRing.circle(0, 0, tokenRadius + 4.5);
          anim.pulseRing.stroke({ color: GOLD_PRIMARY, width: 2.6, alpha: 0.9 });
          anim.pulseRing.circle(0, 0, tokenRadius + 1.5);
          anim.pulseRing.fill({ color: GOLD_PRIMARY, alpha: 0.16 });
          anim.pulseRing.visible = true;
          // 行动棋子置于同层最上方，避免被其他棋子遮住
          this.container.setChildIndex(anim.nodeContainer, this.container.children.length - 1);
        } else {
          anim.pulseRing.visible = false;
          anim.bodyContainer.position.set(0, 0);
          anim.bodyContainer.scale.set(1);
        }

        // 重绘棋子视觉（保留 nodeContainer 的平滑位置状态）
        const removed = anim.bodyContainer.removeChildren();
        for (const child of removed) {
          child.destroy({ children: true, texture: false, textureSource: false });
        }

        const tokenGfx = new Graphics();
        tokenGfx.ellipse(0, tokenRadius - 1, tokenRadius * 0.9, tokenRadius * 0.42);
        tokenGfx.fill({ color: INK_PRIMARY, alpha: 0.28 });

        if (isActive) {
          tokenGfx.circle(0, 0, tokenRadius + 3.2);
          tokenGfx.stroke({ color: GOLD_PRIMARY, width: 2, alpha: 0.88 });
        }

        tokenGfx.circle(0, 0, tokenRadius);
        tokenGfx.fill({ color: getPlayerColorHex(playerId) });
        tokenGfx.stroke({
          color: isActive ? GOLD_PRIMARY : SURFACE_CLOUD,
          width: isActive ? 2.8 : 2,
        });
        anim.bodyContainer.addChild(tokenGfx);

        const tex = textureCache.get(getPlayerCrestIconId(playerId));
        if (tex !== Texture.EMPTY) {
          const crest = new Sprite(tex);
          crest.anchor.set(0.5);
          crest.width = tokenRadius * 1.55;
          crest.height = tokenRadius * 1.55;
          anim.bodyContainer.addChild(crest);
        }
      });
    }
  }

  update(deltaSeconds: number, reducedMotion: boolean): void {
    if (deltaSeconds <= 0) return;
    const dt = deltaSeconds > 0.08 ? 0.08 : deltaSeconds;
    this.elapsed += dt;
    const hopSpeed = 4.6;

    for (const anim of this.animMap.values()) {
      if (anim.hopProgress < 1) {
        anim.hopProgress = Math.min(1, anim.hopProgress + dt * hopSpeed);
        const t = anim.hopProgress;
        // 减少动态模式下关闭抛物线弹跳与缩放，保持与桌面一致的平滑平移节奏（不瞬移）
        const ease = reducedMotion ? t : 1 - (1 - t) * (1 - t);
        anim.x = anim.startX + (anim.targetX - anim.startX) * ease;
        anim.y = anim.startY + (anim.targetY - anim.startY) * ease;
        const arcLift = reducedMotion ? 0 : Math.sin(t * Math.PI) * 18;
        const bounceScale = reducedMotion ? 1 : 1 + Math.sin(t * Math.PI) * 0.16;

        anim.nodeContainer.position.set(anim.x, anim.y);
        anim.bodyContainer.position.set(0, -arcLift);
        anim.bodyContainer.scale.set(bounceScale);
        if (anim.isActive) {
          anim.pulseRing.scale.set(1);
          anim.pulseRing.alpha = 0.5;
        }
        continue;
      }

      if (anim.isActive) {
        if (reducedMotion) {
          anim.bodyContainer.position.set(0, 0);
          anim.bodyContainer.scale.set(1);
          anim.pulseRing.scale.set(1);
          anim.pulseRing.alpha = 0.72;
        } else {
          // 当前行动棋子轻快呼吸跳动 + 脚底扩散脉冲金环
          const bob = Math.abs(Math.sin(this.elapsed * 3.8)) * 5;
          const breathe = 1 + Math.sin(this.elapsed * 3.8) * 0.045;
          anim.bodyContainer.position.set(0, -bob);
          anim.bodyContainer.scale.set(breathe);

          const pulseCycle = (this.elapsed * 0.95) % 1;
          anim.pulseRing.scale.set(1 + pulseCycle * 0.68);
          anim.pulseRing.alpha = (1 - pulseCycle) * 0.85;
        }
      }
    }
  }

  reset(): void {
    const removed = this.container.removeChildren();
    for (const child of removed) {
      child.destroy({ children: true, texture: false, textureSource: false });
    }
    this.animMap.clear();
  }

  dispose(): void {
    this.container.destroy({ children: true, texture: false, textureSource: false });
    this.animMap.clear();
  }
}
