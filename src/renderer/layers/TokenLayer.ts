import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { getPlayerCrestIconId } from '../../assets/svg/index.ts';
import { getPlayerColorHex } from '../../config/aiProfiles.ts';
import { FIXED_PLAYBACK_MS } from '../../config/constants.ts';
import type { MapNode } from '../../config/mapArchipelagoV2.ts';
import type { GameState } from '../../engine/state.ts';
import type { NodeId, PlayerId } from '../../types/ids.ts';
import type { TextureAtlasCache } from '../TextureAtlasCache.ts';

const INK_PRIMARY = 0x3a2b1f;
const GOLD_PRIMARY = 0xd4942a;
const SURFACE_CLOUD = 0xfffdf7;
const TOKEN_STEP_DURATION_SEC = FIXED_PLAYBACK_MS.STEP_MS / 1000;
const TOKEN_SLIDE_DURATION_SEC = 0.18;

interface TokenAnimState {
  readonly nodeContainer: Container;
  readonly pulseRing: Graphics;
  readonly bodyContainer: Container;
  isActive: boolean;
  lastRenderedActive: boolean;
  lastRenderedHasCrest: boolean;
  lastNodeId: NodeId;
  isNodeHop: boolean;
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

        const tex = textureCache.get(getPlayerCrestIconId(playerId, state.playerOrder));
        const hasCrest = tex !== Texture.EMPTY;

        let anim = this.animMap.get(playerId);
        let isNew = false;
        if (!anim) {
          isNew = true;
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
            lastRenderedActive: !isActive,
            lastRenderedHasCrest: !hasCrest,
            lastNodeId: nodeId,
            isNodeHop: false,
            x: tx,
            y: ty,
            startX: tx,
            startY: ty,
            targetX: tx,
            targetY: ty,
            hopProgress: 1,
          };
          this.animMap.set(playerId, anim);
        } else {
          const nodeChanged = anim.lastNodeId !== nodeId;
          anim.lastNodeId = nodeId;
          if (nodeChanged) {
            // 跨节点移动：触发与 250ms/步严格同步的抛物线跳跃过渡
            anim.startX = anim.x;
            anim.startY = anim.y;
            anim.targetX = tx;
            anim.targetY = ty;
            anim.hopProgress = 0;
            anim.isNodeHop = true;
          } else if (Math.hypot(tx - anim.targetX, ty - anim.targetY) > 1.5) {
            // 同格旁观棋子让位（0 ↔ 15px）：纯水平微移，绝不触发 18px 抛物线误跳
            anim.startX = anim.x;
            anim.startY = anim.y;
            anim.targetX = tx;
            anim.targetY = ty;
            anim.hopProgress = 0;
            anim.isNodeHop = false;
          }
        }
        anim.isActive = isActive;

        // 仅在首次创建、激活态变更或纹章纹理就绪态变更时重建棋子视觉子容器
        const needsVisualRebuild =
          isNew ||
          anim.lastRenderedActive !== isActive ||
          anim.lastRenderedHasCrest !== hasCrest;

        if (needsVisualRebuild) {
          anim.lastRenderedActive = isActive;
          anim.lastRenderedHasCrest = hasCrest;

          anim.pulseRing.clear();
          if (isActive) {
            anim.pulseRing.circle(0, 0, tokenRadius + 4.5);
            anim.pulseRing.stroke({ color: GOLD_PRIMARY, width: 2.6, alpha: 0.9 });
            anim.pulseRing.circle(0, 0, tokenRadius + 1.5);
            anim.pulseRing.fill({ color: GOLD_PRIMARY, alpha: 0.16 });
            anim.pulseRing.visible = true;
          } else {
            anim.pulseRing.visible = false;
            anim.bodyContainer.position.set(0, 0);
            anim.bodyContainer.scale.set(1);
          }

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
          tokenGfx.fill({ color: getPlayerColorHex(playerId, state.playerOrder) });
          tokenGfx.stroke({
            color: isActive ? GOLD_PRIMARY : SURFACE_CLOUD,
            width: isActive ? 2.8 : 2,
          });
          anim.bodyContainer.addChild(tokenGfx);

          if (hasCrest) {
            const crest = new Sprite(tex);
            crest.anchor.set(0.5);
            crest.width = tokenRadius * 1.55;
            crest.height = tokenRadius * 1.55;
            anim.bodyContainer.addChild(crest);
          }
        }
      });
    }

    // 全部棋子挂载完成后再将当前行动棋子置顶，保证首次渲染也不会被后续创建的棋子遮挡
    if (state.phase !== 'GAME_OVER' && this.container.children.length > 1) {
      const activeAnim = this.animMap.get(state.activePlayerId);
      if (activeAnim) {
        const topIdx = this.container.children.length - 1;
        if (this.container.getChildIndex(activeAnim.nodeContainer) !== topIdx) {
          this.container.setChildIndex(activeAnim.nodeContainer, topIdx);
        }
      }
    }
  }

  /**
   * 读取棋子当前帧的实时平滑插值世界坐标（热路径零分配，供 CameraController 连续追随）。
   */
  readTokenWorldPosition(playerId: PlayerId, out: { x: number; y: number }): boolean {
    const anim = this.animMap.get(playerId);
    if (!anim) {
      return false;
    }
    out.x = anim.x;
    out.y = anim.y;
    return true;
  }

  getTokenMotionDebugState(playerId: PlayerId): {
    readonly x: number;
    readonly y: number;
    readonly bodyOffsetY: number;
    readonly bodyScale: number;
    readonly isNodeHop: boolean;
    readonly hopProgress: number;
  } | null {
    const anim = this.animMap.get(playerId);
    if (!anim) {
      return null;
    }
    return {
      x: anim.x,
      y: anim.y,
      bodyOffsetY: anim.bodyContainer.position.y,
      bodyScale: anim.bodyContainer.scale.x,
      isNodeHop: anim.isNodeHop,
      hopProgress: anim.hopProgress,
    };
  }

  update(deltaSeconds: number, reducedMotion: boolean): void {
    if (deltaSeconds <= 0) return;
    const dt = deltaSeconds > 0.08 ? 0.08 : deltaSeconds;
    this.elapsed += dt;

    for (const anim of this.animMap.values()) {
      if (anim.hopProgress < 1) {
        const duration = anim.isNodeHop ? TOKEN_STEP_DURATION_SEC : TOKEN_SLIDE_DURATION_SEC;
        anim.hopProgress = Math.min(1, anim.hopProgress + dt / duration);
        const t = anim.hopProgress;
        // 减少动态模式下关闭抛物线弹跳与缩放，保持与桌面一致的平滑平移节奏（不瞬移）
        const ease = reducedMotion ? t : 1 - (1 - t) * (1 - t);
        anim.x = anim.startX + (anim.targetX - anim.startX) * ease;
        anim.y = anim.startY + (anim.targetY - anim.startY) * ease;
        const arcLift = !anim.isNodeHop || reducedMotion ? 0 : Math.sin(t * Math.PI) * 18;
        const bounceScale = !anim.isNodeHop || reducedMotion ? 1 : 1 + Math.sin(t * Math.PI) * 0.16;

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
