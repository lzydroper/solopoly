import { contest, hasVoyageRules, tideNodes, tideSchedule } from '../../engine/voyage.ts';
import { Container, Graphics } from 'pixi.js';
import { getPlayerColorHex } from '../../config/aiProfiles.ts';
import { isBuyableTerrain } from '../../config/entities.ts';
import type { BridgeDefinition, MapDefinition, MapNode } from '../../config/mapArchipelagoV2.ts';
import type { GameState } from '../../engine/state.ts';
import type { BoardTheme } from '../../state/uiStore.ts';
import type { NodeId } from '../../types/ids.ts';

const GOLD_PRIMARY = 0xd4942a;
const TIMBER_COLOR = 0x7a4f2b;
const INK_PRIMARY = 0x3a2b1f;
const INK_MUTED = 0x7c6652;
const PARCHMENT_PLANK = 0xe8d8b9;

export interface BridgeClickInfo {
  readonly bridge: BridgeDefinition;
  readonly fromNode: MapNode;
  readonly toNode: MapNode;
  readonly isOpen: boolean;
}

/**
 * Z-2 拓扑叠加层：常规航海路网、同属相邻未抵押领地鎏金连携光脉、7–8 座木石/符文浮桥开合态。
 * 支持点击浮桥预览连通双岛名与开合状态。
 */
export class TopologyOverlayLayer {
  readonly container = new Container();
  private synergyPulseGfx: Graphics | null = null;
  private elapsed = 0;

  constructor() {
    this.container.label = 'TopologyOverlayLayer';
  }

  render(
    map: MapDefinition,
    nodeLookup: ReadonlyMap<NodeId, MapNode>,
    state: GameState,
    onBridgeTap: (info: BridgeClickInfo) => void,
    wasDragGesture: () => boolean,
    theme: BoardTheme = 'parchment',
  ): void {
    const isAstral = theme === 'astral';
    this.synergyPulseGfx = null;
    const removed = this.container.removeChildren();
    for (const child of removed) {
      child.destroy({ children: true, texture: false, textureSource: false });
    }

    const routesGfx = new Graphics();
    const synergyCoreGfx = new Graphics();
    let hasSynergyEdge = false;

    for (const edge of map.edges) {
      const a = nodeLookup.get(edge.from);
      const b = nodeLookup.get(edge.to);
      if (!a || !b) continue;

      const synergyOwnerId = getSynergyOwnerId(state, a.id, b.id);

      if (synergyOwnerId !== null) {
        hasSynergyEdge = true;
        const ownerColor = getPlayerColorHex(synergyOwnerId, state.playerOrder);
        routesGfx.moveTo(a.x, a.y).lineTo(b.x, b.y);
        routesGfx.stroke({ color: ownerColor, width: 52, alpha: 0.2, cap: 'round' });
        // 外层领主色宽势力光带/彩墨带 + 独立呼吸鎏金连携光芯
        routesGfx.moveTo(a.x, a.y).lineTo(b.x, b.y);
        routesGfx.stroke({
          color: ownerColor,
          width: isAstral ? 14 : 13,
          alpha: isAstral ? 0.34 : 0.28,
          cap: 'round',
        });
        routesGfx.moveTo(a.x, a.y).lineTo(b.x, b.y);
        routesGfx.stroke({
          color: ownerColor,
          width: 5.5,
          alpha: isAstral ? 0.85 : 0.78,
          cap: 'round',
        });
        synergyCoreGfx.moveTo(a.x, a.y).lineTo(b.x, b.y);
        synergyCoreGfx.stroke({
          color: isAstral ? 0xf7cf74 : GOLD_PRIMARY,
          width: 2.3,
          alpha: 0.94,
          cap: 'round',
        });
      } else {
        routesGfx.moveTo(a.x, a.y).lineTo(b.x, b.y);
        routesGfx.stroke({
          color: isAstral ? 0x5c7aa8 : 0x8f7a60,
          width: isAstral ? 2.2 : 2.4,
          alpha: isAstral ? 0.55 : 0.56,
          cap: 'round',
        });
      }
    }
    if (hasVoyageRules(state)) {
      const land = contest(map, state.turn);
      if (land) {
        routesGfx.poly([land.x,land.y-42,land.x+39,land.y,land.x,land.y+42,land.x-39,land.y])
          .stroke({ color: isAstral ? 0xffdd89 : 0xab5314, width: 2.5 });
      }
      const schedule = tideSchedule(state.turn, state.options.voyage);
      const tide = schedule && tideNodes(map, schedule.index);
      if (tide && schedule) {
        const { from, to } = tide;
        const color = isAstral ? 0x88f6ff : 0x216fb6;
        routesGfx.moveTo(from.x,from.y).lineTo(to.x,to.y).stroke({ color, width: 16, alpha: 0.16 });
        for (let k = 1; k < 36; k++) {
          routesGfx.circle(from.x+(to.x-from.x)*k/36, from.y+(to.y-from.y)*k/36, k%4 ? 2 : 4)
            .fill({ color, alpha: schedule.warning ? 0.55 : 1 });
        }
        if (!schedule.warning) routesGfx.moveTo(from.x,from.y).lineTo(to.x,to.y).stroke({ color, width: 2 });
      }
    }
    this.container.addChild(routesGfx);
    if (hasSynergyEdge) {
      this.synergyPulseGfx = synergyCoreGfx;
      this.container.addChild(synergyCoreGfx);
    } else {
      synergyCoreGfx.destroy();
    }

    // 7–8 座木石/符文浮桥（开启实木桥板 / 关闭断裂虚线与桥墩），可点击预览双岛名
    for (const bridge of map.bridges) {
      const a = nodeLookup.get(bridge.from);
      const b = nodeLookup.get(bridge.to);
      if (!a || !b) continue;
      const isOpen = state.bridges[bridge.id] ?? bridge.defaultOpen;

      const bridgeGfx = new Graphics();
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = -dy / dist;
      const ny = dx / dist;

      if (isOpen) {
        // 若开启态浮桥两端同属未抵押可购领地，同步叠加领主色势力连携光脉
        const bridgeSynergyOwner = getSynergyOwnerId(state, a.id, b.id);
        if (bridgeSynergyOwner !== null) {
          bridgeGfx.moveTo(a.x, a.y).lineTo(b.x, b.y);
          bridgeGfx.stroke({
            color: getPlayerColorHex(bridgeSynergyOwner, state.playerOrder),
            width: 18,
            alpha: 0.34,
            cap: 'round',
          });
        }
        // 开启态：双侧原木护栏 + 木板横木
        bridgeGfx.moveTo(a.x, a.y).lineTo(b.x, b.y);
        bridgeGfx.stroke({ color: TIMBER_COLOR, width: 10, alpha: 0.94, cap: 'round' });
        bridgeGfx.moveTo(a.x, a.y).lineTo(b.x, b.y);
        bridgeGfx.stroke({ color: PARCHMENT_PLANK, width: 5.5, alpha: 0.95, cap: 'round' });

        const plankCount = Math.max(3, Math.floor(dist / 16));
        for (let i = 1; i < plankCount; i += 1) {
          const t = i / plankCount;
          const px = a.x + dx * t;
          const py = a.y + dy * t;
          bridgeGfx
            .moveTo(px - nx * 4.5, py - ny * 4.5)
            .lineTo(px + nx * 4.5, py + ny * 4.5);
          bridgeGfx.stroke({ color: INK_PRIMARY, width: 1.4, alpha: 0.72 });
        }
      } else {
        // 关闭态：两端桥墩 + 断裂虚线
        const segments = Math.max(4, Math.floor(dist / 14));
        for (let i = 0; i < segments; i += 2) {
          const t0 = i / segments;
          const t1 = Math.min(1, (i + 1) / segments);
          bridgeGfx
            .moveTo(a.x + dx * t0, a.y + dy * t0)
            .lineTo(a.x + dx * t1, a.y + dy * t1);
          bridgeGfx.stroke({ color: INK_MUTED, width: 3, alpha: 0.65, cap: 'round' });
        }
        // 中央断口双叉
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        bridgeGfx.circle(mx, my, 8);
        bridgeGfx.fill({ color: 0xf7d9d4, alpha: 0.95 });
        bridgeGfx.stroke({ color: 0xb52b24, width: 1.8 });
        bridgeGfx.moveTo(mx - 3.5, my - 3.5).lineTo(mx + 3.5, my + 3.5);
        bridgeGfx.moveTo(mx + 3.5, my - 3.5).lineTo(mx - 3.5, my + 3.5);
        bridgeGfx.stroke({ color: 0xb52b24, width: 1.8, cap: 'round' });
      }

      // 两端桥墩锚点
      for (const endT of [0.16, 0.84]) {
        const px = a.x + dx * endT;
        const py = a.y + dy * endT;
        bridgeGfx.circle(px, py, 4.5);
        bridgeGfx.fill({ color: isOpen ? GOLD_PRIMARY : INK_MUTED });
        bridgeGfx.stroke({ color: INK_PRIMARY, width: 1.5 });
      }

      // 透明宽热区用于点击浮桥预览连通双岛名
      bridgeGfx.moveTo(a.x, a.y).lineTo(b.x, b.y);
      bridgeGfx.stroke({ color: 0xffffff, width: 20, alpha: 0.001 });
      bridgeGfx.eventMode = 'static';
      bridgeGfx.cursor = 'pointer';
      bridgeGfx.on('pointertap', (ev) => {
        if (ev.pointerType === 'mouse' && ev.button !== 0) return;
        if (wasDragGesture()) return;
        onBridgeTap({ bridge, fromNode: a, toNode: b, isOpen });
      });

      this.container.addChild(bridgeGfx);
    }
  }

  update(deltaSeconds: number, reducedMotion: boolean): void {
    if (!this.synergyPulseGfx) {
      return;
    }
    if (reducedMotion) {
      this.synergyPulseGfx.alpha = 0.94;
      return;
    }
    if (deltaSeconds <= 0) {
      return;
    }
    const dt = deltaSeconds > 0.08 ? 0.08 : deltaSeconds;
    this.elapsed += dt;
    this.synergyPulseGfx.alpha = 0.82 + Math.sin(this.elapsed * 2.1) * 0.18;
  }

  dispose(): void {
    this.synergyPulseGfx = null;
    this.container.destroy({ children: true, texture: false, textureSource: false });
  }
}

function getSynergyOwnerId(state: GameState, aId: NodeId, bId: NodeId): string | null {
  const stateA = state.nodes[aId];
  const stateB = state.nodes[bId];
  if (
    stateA !== undefined &&
    stateB !== undefined &&
    isBuyableTerrain(stateA.terrain) &&
    isBuyableTerrain(stateB.terrain) &&
    stateA.ownerId !== null &&
    stateA.ownerId === stateB.ownerId &&
    !stateA.mortgaged &&
    !stateB.mortgaged
  ) {
    return stateA.ownerId;
  }
  return null;
}
