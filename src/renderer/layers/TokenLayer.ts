import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { getPlayerCrestIconId } from '../../assets/svg/index.ts';
import { getPlayerColorHex, getPlayerCrestId } from '../../config/aiProfiles.ts';
import { FIXED_PLAYBACK_MS } from '../../config/constants.ts';
import type { MapNode } from '../../config/mapArchipelagoV2.ts';
import type { GameState } from '../../engine/state.ts';
import type { NodeId, PlayerId } from '../../types/ids.ts';
import type { TextureAtlasCache } from '../TextureAtlasCache.ts';

// 球囊、悬索、龙骨和随宝库成长的风帆、引擎与晶核。
function airship(color: number, level: number, crest: ReturnType<typeof getPlayerCrestId>, active: boolean) {
  const g = new Graphics();
  const rim = active ? 0xffda77 : 0xfff1cf;
  const ink = 0x131b34;
  const hull = crest === 'flame' ? 0x596279 : crest === 'gem' ? 0xd69133 : crest === 'fox' ? 0x44355c : 0x85432b;
  const length = crest === 'fox' ? 31 : crest === 'gem' ? 28 : 25;
  const rig = (pts: number[], fill: number) =>
    g.poly(pts).fill(fill).stroke({ color: ink, width: 3.4, join: 'round' }).stroke({ color: rim, width: 1.4 });
  if (level >= 3 || crest === 'astrolabe') {
    rig([-12, -6, -28, -32, 2, -18, 25, -26, 12, -4], color);
    g.poly([-16,-23,1,-15,15,-20,8,-11]).fill(0xffebb0);
  }
  rig([-15,-14,-32,-24,-28,-9,-35,1,-14,-2], color);
  g.poly([-30,-21,-21,-15,-27,-13]).fill(rim);
  if (crest === 'flame') rig([-24,6,-30,1,-20,0,-14,4,18,3,30,-1,17,14,-17,14], hull);
  if (crest === 'fox') rig([8,1,39,-2,12,14,-9,13], hull);
  for (const x of [-14, 14]) g.moveTo(x,-2).lineTo(x * 0.62,13).stroke({ color: rim, width: 1.6 });
  rig([-18,8,9,8,length-3,4,12,17,-10,17], hull);
  g.poly([-14,12,11,13,18,9,12,16,-10,16]).fill({ color: ink, alpha: 0.5 });
  for (let i = 0; i < level; i++) g.circle(-8 + 4 * i, 12, 1.4).fill(0xffe89d);
  g.ellipse(0,-10,length,14.5).fill(color).stroke({ color: ink, width: 5 });
  g.ellipse(0,-10,length,14.5).stroke({ color: rim, width: 2 });
  // 上方亮瓣和下半球阴影让气囊在地图全景中仍有明确体积。
  g.moveTo(-length + 2,-10).bezierCurveTo(-15,-1,12,-2,length - 2,-11)
    .bezierCurveTo(length - 3,6,-length + 3,9,-length + 2,-10).fill({ color: ink, alpha: 0.36 });
  g.ellipse(-3,-17,16,4.5).fill({ color: 0xffffff, alpha: 0.28 });
  g.ellipse(-9,-19,7,1.8).fill({ color: 0xfffada, alpha: 0.65 });
  for (const x of [-14,14]) {
    g.moveTo(x,-22).quadraticCurveTo(x * 1.4,-10,x,2).stroke({ color: rim, width: 1.6 });
  }
  if (level >= 2) g.roundRect(-25,5,10,9,3).fill(0x5ad5ef).stroke({ color: rim, width: 2 });
  if (level >= 4) rig([18,-9,28,-18,36,-9,28,0], 0x74eafa);
  if (level >= 5 || crest === 'astrolabe') g.ellipse(0,-10,34,19).stroke({ color: 0xffd376, width: 1.8 });
  g.circle(0,-10,11).fill(color).stroke({ color: rim, width: 1.5 });
  return g;
}

const INK_PRIMARY = 0x3a2b1f;
const GOLD_PRIMARY = 0xd4942a;
const TOKEN_STEP_DURATION_SEC = FIXED_PLAYBACK_MS.STEP_MS / 1000;
const TOKEN_SLIDE_DURATION_SEC = 0.18;

interface TokenAnimState {
  readonly nodeContainer: Container;
  readonly pulseRing: Graphics;
  readonly bodyContainer: Container;
  readonly trail: Graphics;
  readonly shadow: Graphics;
  readonly pennant: Graphics;
  ship: Graphics;
  crest: Sprite;
  compact: boolean;
  model: Container;
  vault: number;
  facing: number;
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

      // 同格时让行动者领航，其余船只缩成一列独立的徽章，避免球囊与悬索堆叠。
      const leader = state.phase === 'GAME_OVER' ? -1 : occupants.indexOf(state.activePlayerId);
      const crewCount = occupants.length - (leader >= 0 ? 1 : 0);
      occupants.forEach((playerId, idx) => {
        const isActive = idx === leader;
        const compact = !isActive && occupants.length > 1;
        const slot = idx - (leader >= 0 && idx > leader ? 1 : 0);
        const spacing = Math.min(21, 76 / Math.max(1, crewCount - 1));
        const tx = node.x + (compact ? spacing * (slot - (crewCount - 1) / 2) : 0);
        const ty = node.y + (leader < 0 || occupants.length === 1 ? 0 : isActive ? -15 : 15);
        const vault = state.players[playerId]!.vaultLevel;

        const tex = textureCache.get(getPlayerCrestIconId(playerId, state.playerOrder));
        const hasCrest = tex !== Texture.EMPTY;

        let anim = this.animMap.get(playerId);
        let isNew = false;
        if (!anim) {
          isNew = true;
          const nodeContainer = new Container();
          const pulseRing = new Graphics();
          const bodyContainer = new Container();
          const model = new Container();
          const color = getPlayerColorHex(playerId, state.playerOrder);
          const pennant = new Graphics();
          pennant.circle(0, 0, 10).fill(color).stroke({ color: 0x101529, width: 3 });
          pennant.circle(0, 0, 9).stroke({ color: 0xffeabb, width: 1.5 });
          const shadow = new Graphics();
          shadow.ellipse(0, 16, 19, 5).fill({ color: INK_PRIMARY, alpha: 0.48 });
          const base = new Container();
          base.addChild(shadow, pulseRing);
          const trail = new Graphics();
          trail.poly([-13,-8,-57,-4,-13,-1]).fill(0x9cdeff);
          trail.poly([-8,4,-43,8,-10,9]).fill(0xffcf62);
          trail.visible = false;
          nodeContainer.addChild(base, bodyContainer);
          nodeContainer.position.set(tx, ty);
          this.container.addChild(nodeContainer);
          anim = {
            nodeContainer,
            pulseRing,
            bodyContainer, model, trail, vault, facing: 1, compact, shadow, pennant,
            ship: airship(color, vault, getPlayerCrestId(playerId, state.playerOrder), isActive),
            crest: new Sprite(tex),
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
            if (Math.abs(tx - anim.x) > 4) anim.facing = tx < anim.x ? -1 : 1;
            // 跨节点移动：触发与 250ms/步严格同步的抛物线跳跃过渡
            anim.startX = anim.x;
            anim.startY = anim.y;
            anim.targetX = tx;
            anim.targetY = ty;
            anim.hopProgress = 0;
            anim.isNodeHop = true;
          } else if (Math.hypot(tx - anim.targetX, ty - anim.targetY) > 1.5) {
            // 同格旁观棋子只平移让位，不触发跨地块跳跃
            anim.startX = anim.x;
            anim.startY = anim.y;
            anim.targetX = tx;
            anim.targetY = ty;
            anim.hopProgress = 0;
            anim.isNodeHop = false;
          }
        }
        anim.isActive = isActive;
        anim.compact = compact;

        // 仅在首次创建、激活态变更或纹章纹理就绪态变更时重建棋子视觉子容器
        const needsVisualRebuild =
          isNew || anim.vault !== vault ||
          anim.lastRenderedActive !== isActive ||
          anim.lastRenderedHasCrest !== hasCrest;

        if (needsVisualRebuild) {
          anim.lastRenderedActive = isActive;
          anim.lastRenderedHasCrest = hasCrest;

          anim.vault = vault;
          anim.pulseRing.clear();
          anim.pulseRing.alpha = 0.72;
          anim.pulseRing.scale.set(1);
          if (isActive) anim.pulseRing.ellipse(0, 14, 23, 8).stroke({ color: GOLD_PRIMARY, width: 2.5 });
          anim.bodyContainer.position.set(0, 0);
          anim.bodyContainer.scale.set(1);
          if (!isNew) {
            anim.model.removeChildren();
            anim.model.destroy();
            anim.ship.destroy();
            const color = getPlayerColorHex(playerId, state.playerOrder);
            anim.ship = airship(color, vault, getPlayerCrestId(playerId, state.playerOrder), isActive);
            anim.model = new Container();
          }
          anim.crest.texture = tex;
          anim.crest.anchor.set(0.5);
          anim.crest.visible = hasCrest;
          anim.model.addChild(anim.trail, anim.ship, anim.pennant, anim.crest);
          anim.bodyContainer.addChild(anim.model);
        }
        anim.model.scale.set(compact ? 1 : isActive ? 1.05 : 0.83);
        anim.model.scale.x *= anim.facing;
        anim.shadow.visible = !compact;
        anim.pennant.visible = compact;
        anim.ship.visible = !compact;
        anim.crest.position.y = compact ? 0 : -10;
        anim.crest.width = anim.crest.height = compact ? 15 : 18;
        anim.crest.scale.x = anim.crest.scale.y * anim.facing;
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
      if (anim.hopProgress >= 1) anim.trail.visible = false;
      if (anim.hopProgress < 1) {
        const duration = anim.isNodeHop ? TOKEN_STEP_DURATION_SEC : TOKEN_SLIDE_DURATION_SEC;
        anim.hopProgress = Math.min(1, anim.hopProgress + dt / duration);
        const t = anim.hopProgress;
        const tilt = !reducedMotion && anim.isNodeHop && t < 1 ? Math.sin(Math.PI * t) : 0;
        anim.trail.visible = !anim.compact && tilt > 0;
        anim.trail.alpha = tilt * 0.85;
        anim.model.rotation = -0.18 * tilt * anim.facing;
        anim.shadow.scale.set(1 - 0.32 * tilt);
        anim.shadow.alpha = 1 - 0.52 * tilt;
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
          const bob = (1 + Math.sin(this.elapsed * 2.4)) * 2;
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
