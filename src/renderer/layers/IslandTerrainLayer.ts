import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import { ISLAND_DEFINITIONS } from '../../config/entities.ts';
import type { MapDefinition, MapNode } from '../../config/mapArchipelagoV2.ts';
import type { IslandId } from '../../types/ids.ts';
import { computeIslandHullPolygon, type Point2D } from '../boardVisualModel.ts';

const ISLAND_FILL_COLORS: Readonly<Record<IslandId, number>> = {
  harbor: 0xe8dfc8,
  glacier: 0xcbe3ee,
  peninsula: 0xf3dfb2,
  lava: 0xefc9ba,
  reef: 0xcbe0ce,
  peak: 0xded2e8,
};

const INK_PRIMARY = 0x3a2b1f;
const BORDER_BRONZE = 0x9e7438;

/**
 * Z-1 六大浮空岛水彩底面、手绘双层等高线、向东南暖褐悬崖厚度影、衬线岛名与罗盘玫瑰。
 * 岛屿静态地貌仅在地图变更时构建一次，不随每回合高频重绘。
 */
export class IslandTerrainLayer {
  readonly container = new Container();
  private builtMapId: string | null = null;
  private readonly islandTitleStyle = new TextStyle({
    fontFamily: '"Songti SC", "STSong", "Noto Serif SC", "SimSun", Georgia, serif',
    fontSize: 18,
    fontWeight: '700',
    fill: INK_PRIMARY,
    letterSpacing: 1.5,
  });

  constructor() {
    this.container.label = 'IslandTerrainLayer';
    this.container.eventMode = 'none';
  }

  render(map: MapDefinition): void {
    if (this.builtMapId === map.id) {
      return;
    }
    this.builtMapId = map.id;
    const removed = this.container.removeChildren();
    for (const child of removed) {
      child.destroy({ children: true, texture: false, textureSource: false });
    }

    const byIsland = new Map<IslandId, MapNode[]>();
    for (const node of map.nodes) {
      const arr = byIsland.get(node.islandId) ?? [];
      arr.push(node);
      byIsland.set(node.islandId, arr);
    }

    const terrainGfx = new Graphics();

    // 先绘制经纬航海装饰细线与罗盘玫瑰
    this.drawNauticalDecor(terrainGfx);

    for (const [islandId, nodes] of byIsland) {
      const hull = computeIslandHullPolygon(nodes, 64);
      if (hull.length < 3) continue;

      // 1. 向东南偏移的暖褐悬崖厚度影（DESIGN.md Z-1: rgba(58, 43, 31, 0.14)）
      const shadowPoly = hull.map((p) => ({ x: p.x + 12, y: p.y + 16 }));
      drawFlatPolygon(terrainGfx, shadowPoly);
      terrainGfx.fill({ color: INK_PRIMARY, alpha: 0.14 });

      // 2. 浮空岛悬崖厚度底托
      const cliffPoly = hull.map((p) => ({ x: p.x + 4, y: p.y + 8 }));
      drawFlatPolygon(terrainGfx, cliffPoly);
      terrainGfx.fill({ color: 0xc9b491, alpha: 0.92 });
      terrainGfx.stroke({ color: INK_PRIMARY, width: 1.8, alpha: 0.55 });

      // 3. 岛屿水彩主底面 + 手绘复古墨线
      drawFlatPolygon(terrainGfx, hull);
      terrainGfx.fill({ color: ISLAND_FILL_COLORS[islandId], alpha: 0.92 });
      terrainGfx.stroke({ color: INK_PRIMARY, width: 2.2, alpha: 0.78 });

      // 4. 内部手绘等高线
      const innerContour = computeIslandHullPolygon(nodes, 42);
      if (innerContour.length >= 3) {
        drawFlatPolygon(terrainGfx, innerContour);
        terrainGfx.stroke({ color: INK_PRIMARY, width: 1.2, alpha: 0.22 });
      }

      // 5. 衬线岛名标注（置于岛屿最北缘上方留白）
      let minY = Infinity;
      let sumX = 0;
      for (const n of nodes) {
        if (n.y < minY) minY = n.y;
        sumX += n.x;
      }
      const label = new Text({
        text: ISLAND_DEFINITIONS[islandId].name,
        style: this.islandTitleStyle,
      });
      label.anchor.set(0.5, 1);
      label.alpha = 0.82;
      label.position.set(sumX / nodes.length, minY - 46);
      this.container.addChild(label);
    }

    this.container.addChildAt(terrainGfx, 0);
  }

  private drawNauticalDecor(gfx: Graphics): void {
    // 淡淡的海图罗盘玫瑰（位于地图左下云海留白）
    const cx = -620;
    const cy = 500;
    gfx.circle(cx, cy, 46);
    gfx.stroke({ color: BORDER_BRONZE, width: 1.5, alpha: 0.35 });
    gfx.circle(cx, cy, 34);
    gfx.stroke({ color: INK_PRIMARY, width: 1, alpha: 0.22 });

    const points = [
      cx, cy - 42,
      cx + 9, cy - 9,
      cx + 42, cy,
      cx + 9, cy + 9,
      cx, cy + 42,
      cx - 9, cy + 9,
      cx - 42, cy,
      cx - 9, cy - 9,
    ];
    gfx.poly(points, true);
    gfx.fill({ color: 0xf4ead5, alpha: 0.65 });
    gfx.stroke({ color: INK_PRIMARY, width: 1.6, alpha: 0.4 });
  }

  dispose(): void {
    this.container.destroy({ children: true, texture: false, textureSource: false });
  }
}

function drawFlatPolygon(gfx: Graphics, points: readonly Point2D[]): void {
  const flat: number[] = [];
  for (const p of points) {
    flat.push(p.x, p.y);
  }
  gfx.poly(flat, true);
}
