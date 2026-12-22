import { Container, Graphics } from 'pixi.js';
import type { MapDefinition, MapNode } from '../../config/mapArchipelagoV2.ts';
import type { TargetingState } from '../../state/uiStore.ts';
import type { NodeId } from '../../types/ids.ts';
import type { JunctionHighlightMap } from '../boardVisualModel.ts';

const SUCCESS_COLOR = 0x1f6e4a;
const GOLD_PRIMARY = 0xd4942a;

/**
 * Z-6 表现高亮与瞬时反馈层：
 * - S13 选目标合法格翡翠高亮环
 * - S11 多岔路分支前方 3–6 步路径与可达落点高亮（支持悬停强化单分支）
 * - 为 Story 3.4 ParticleContainer 金币瀑布与 FloatingTextPool 预留独立子节点
 */
export class VfxLayer {
  readonly container = new Container();
  private readonly overlayContainer = new Container();
  readonly particleHost = new Container();

  constructor() {
    this.container.label = 'VfxLayer';
    this.container.eventMode = 'none';
    this.overlayContainer.label = 'VfxHighlightOverlay';
    this.particleHost.label = 'VfxParticleHost';
    this.container.addChild(this.overlayContainer, this.particleHost);
  }

  renderHighlights(
    map: MapDefinition,
    nodeLookup: ReadonlyMap<NodeId, MapNode>,
    targetingState: TargetingState | null,
    junctionMap: JunctionHighlightMap | null,
    hoveredJunctionOptionIndex: number | null,
  ): void {
    const removed = this.overlayContainer.removeChildren();
    for (const child of removed) {
      child.destroy({ children: true, texture: false, textureSource: false });
    }

    const gfx = new Graphics();
    let hasDraw = false;

    // 1. S13 选目标合法格翡翠高亮外环
    if (targetingState) {
      for (const node of map.nodes) {
        if (targetingState.preview[node.id]?.valid) {
          hasDraw = true;
          const r = node.terrain === 'start' ? 35 : 29;
          gfx.circle(node.x, node.y, r);
          gfx.stroke({ color: SUCCESS_COLOR, width: 3.2, alpha: 0.9 });
          gfx.circle(node.x, node.y, r + 5);
          gfx.stroke({ color: SUCCESS_COLOR, width: 1.5, alpha: 0.42 });
        }
      }
    }

    // 2. S11 多岔路分支路径与可达落点高亮
    if (junctionMap) {
      const originNode = nodeLookup.get(junctionMap.originNodeId);

      for (const branch of junctionMap.branches) {
        const isFocused =
          hoveredJunctionOptionIndex === null ||
          hoveredJunctionOptionIndex === branch.optionIndex;
        const alphaScale = isFocused ? 1 : 0.25;
        const reachSet = new Set<NodeId>(branch.reachableNodeIds);
        reachSet.add(junctionMap.originNodeId);

        // 高亮分支内相连航线
        for (const edge of map.edges) {
          if (reachSet.has(edge.from) && reachSet.has(edge.to)) {
            const a = nodeLookup.get(edge.from);
            const b = nodeLookup.get(edge.to);
            if (!a || !b) continue;
            hasDraw = true;
            gfx.moveTo(a.x, a.y).lineTo(b.x, b.y);
            gfx.stroke({
              color: branch.colorHex,
              width: isFocused ? 7 : 4,
              alpha: 0.45 * alphaScale,
              cap: 'round',
            });
          }
        }

        // 起点到首步节点强引导线 + 首步节点醒目双环
        const firstNode = nodeLookup.get(branch.firstStepNodeId);
        if (originNode && firstNode) {
          hasDraw = true;
          gfx.moveTo(originNode.x, originNode.y).lineTo(firstNode.x, firstNode.y);
          gfx.stroke({
            color: branch.colorHex,
            width: isFocused ? 8 : 5,
            alpha: 0.85 * alphaScale,
            cap: 'round',
          });
          gfx.circle(firstNode.x, firstNode.y, 31);
          gfx.stroke({ color: branch.colorHex, width: 3.6, alpha: 0.95 * alphaScale });
          gfx.circle(firstNode.x, firstNode.y, 36);
          gfx.stroke({ color: GOLD_PRIMARY, width: 1.8, alpha: 0.72 * alphaScale });
        }

        // 其余可达落点柔光环
        for (const nodeId of branch.reachableNodeIds) {
          if (nodeId === branch.firstStepNodeId) continue;
          const n = nodeLookup.get(nodeId);
          if (!n) continue;
          hasDraw = true;
          gfx.circle(n.x, n.y, 27);
          gfx.stroke({ color: branch.colorHex, width: 2.2, alpha: 0.65 * alphaScale });
        }
      }
    }

    if (hasDraw) {
      this.overlayContainer.addChild(gfx);
    } else {
      gfx.destroy();
    }
  }

  dispose(): void {
    this.container.destroy({ children: true, texture: false, textureSource: false });
  }
}
