import { bakeSurface } from './islandSurface.ts';
import { Container, Graphics, Text, TextStyle, type Texture } from 'pixi.js';
import { drawCliffs, landmark, landmarkDetail, landmarkSite, islandTitleX, floatingShard } from './islandArt.ts';
import { APP_COPY } from '../../config/copyTemplates.ts';
import { ISLAND_DEFINITIONS } from '../../config/entities.ts';
import type { MapDefinition, MapNode } from '../../config/mapArchipelagoV2.ts';
import type { BoardTheme } from '../../state/uiStore.ts';
import type { IslandId } from '../../types/ids.ts';
import {
  computeFloatingIslets,
  computeIslandHullPolygon,
  computeSmoothIslandCurve,
  type Point2D,
} from '../boardVisualModel.ts';
import { computeMapTextResolution } from '../renderDirtyFlags.ts';

const PARCHMENT_ISLAND_COLORS: Readonly<Record<IslandId, number>> = {
  harbor: 0xefe6cf,
  glacier: 0xd4eaf5,
  peninsula: 0xf7e4ba,
  lava: 0xf4d2c4,
  reef: 0xd3e8d6,
  peak: 0xe6dbf0,
};

const PARCHMENT_CLIFF_COLORS: Readonly<Record<IslandId, number>> = {
  harbor: 0xc4b08e,
  glacier: 0x99b9cb,
  peninsula: 0xd2b37d,
  lava: 0xc99684,
  reef: 0x98b99e,
  peak: 0xb1a0c4,
};

const ASTRAL_ISLAND_COLORS: Readonly<Record<IslandId, { fill: number; glow: number; rim: number }>> = {
  harbor: { fill: 0x1a2642, glow: 0xd9a84e, rim: 0xd8a84e },
  glacier: { fill: 0x132642, glow: 0x4db5f0, rim: 0x6ac8ff },
  peninsula: { fill: 0x2a2330, glow: 0xf0b24a, rim: 0xf5c465 },
  lava: { fill: 0x2e1b2a, glow: 0xe06055, rim: 0xf07a6d },
  reef: { fill: 0x122b32, glow: 0x38b889, rim: 0x52d6a4 },
  peak: { fill: 0x221b40, glow: 0x9d74eb, rim: 0xb794f6 },
};

const INK_PRIMARY = 0x3a2b1f;
const BORDER_BRONZE = 0x9e7438;
const GOLD_BRIGHT = 0xf2c56b;

interface AnimatedIslet {
  readonly gfx: Graphics;
  readonly baseY: number;
  readonly phase: number;
  readonly amp: number;
}

/**
 * Z-1 六大浮空岛有机曲面地形层（支持星海星象仪与奇幻古卷云海双主题）：
 * - Catmull-Rom 闭合平滑曲线替代生硬直边多边形
 * - 岛外伴生微浮碎石/晶簇随呼吸轻轻上下悬浮（热路径零分配）
 * - 岛屿静态主体仅在地图或主题变化时重建一次
 */
export class IslandTerrainLayer {
  readonly container = new Container();
  private builtKey: string | null = null;
  private readonly accents: ((elapsed: number) => void)[] = [];
  private readonly animatedIslets: AnimatedIslet[] = [];
  private elapsed = 0;
  readonly titleLayer = new Container();
  private readonly surfaces: Texture[] = [];
  private labels: Container[] = [];
  private details: Graphics | null = null;
  private zoom = 1;

  private readonly parchmentTitleStyle = new TextStyle({
    fontFamily: '"Songti SC", "STSong", "Noto Serif SC", "SimSun", Georgia, serif',
    fontSize: 18,
    fontWeight: '700',
    fill: INK_PRIMARY,
    letterSpacing: 2,
    stroke: { color: 0xfffdf7, width: 3 },
  });

  private readonly astralTitleStyle = new TextStyle({
    fontFamily: '"Songti SC", "STSong", "Noto Serif SC", "SimSun", Georgia, serif',
    fontSize: 17,
    fontWeight: '700',
    fill: GOLD_BRIGHT,
    letterSpacing: 2.4,
    stroke: { color: 0x070b18, width: 4 },
  });

  constructor() {
    this.container.label = 'IslandTerrainLayer';
    this.container.eventMode = 'none';
    this.titleLayer.eventMode = 'none';
    this.titleLayer.label = 'IslandTitles';
  }

  render(map: MapDefinition, theme: BoardTheme): void {
    const key = `${map.id}:${theme}`;
    if (this.builtKey === key) {
      return;
    }
    this.builtKey = key;
    this.accents.length = 0;
    this.animatedIslets.length = 0;
    const removed = [...this.container.removeChildren(), ...this.titleLayer.removeChildren()];
    this.disposeSurfaces();
    for (const child of removed) {
      child.destroy({ children: true, texture: false, textureSource: false });
    }

    const byIsland = new Map<IslandId, MapNode[]>();
    for (const node of map.nodes) {
      const arr = byIsland.get(node.islandId) ?? [];
      arr.push(node);
      byIsland.set(node.islandId, arr);
    }

    this.labels = [];
    this.details = new Graphics();
    const relief = new Container();
    const surfaces = new Container();
    this.container.addChild(surfaces, relief, this.details);
    const terrainGfx = new Graphics();
    const isAstral = theme === 'astral';

    if (!isAstral) {
      this.drawNauticalCompass(terrainGfx);
    } else {
      this.drawAstralCompass(terrainGfx);
    }
    this.addCartographicCartouche(terrainGfx, isAstral);

    let islandIndex = 1;
    for (const [islandId, nodes] of byIsland) {
      const outerHull = computeIslandHullPolygon(nodes, 66);
      if (outerHull.length < 3) continue;
      const smoothOuter = computeSmoothIslandCurve(outerHull, 10, 0.045);
      const innerHull = computeIslandHullPolygon(nodes, 42);
      const smoothInner = computeSmoothIslandCurve(innerHull, 8, 0.03);

      const pal = ASTRAL_ISLAND_COLORS[islandId];
      const rock = isAstral ? pal.fill : PARCHMENT_CLIFF_COLORS[islandId];
      drawCliffs(terrainGfx, smoothOuter, pal.rim, rock, isAstral);
      const surface = bakeSurface(islandId, smoothOuter, nodes, isAstral, islandIndex);
      if (surface) {
        surfaces.addChild(surface);
        this.surfaces.push(surface.texture);
      }
      const site = landmarkSite(nodes, outerHull, map);
      if (site.space >= 14) {
        const model = new Container();
        model.addChild(landmark(islandId, pal.rim, isAstral));
        model.position.set(site.x, site.y + 4);
        model.scale.set(Math.min(1.14, site.space / 38));
        const accent = landmarkDetail(model, islandId);
        accent(0.4);
        this.accents.push(accent);
        relief.addChild(model);
      }
      for (let i = 0; i < smoothInner.length; i += 3) {
        const { x, y } = smoothInner[i]!;
        if (nodes.some(n => Math.hypot(x - n.x, y - n.y) < 46)) continue;
        for (let j = 0; j < 3; j++) {
          const px = x + j * 6, h = 5 + (i * 7 + j * 5) % 12;
          this.details.poly([px - 5,y,px,y-h,px+4,y-2]).fill({ color: isAstral ? pal.glow : INK_PRIMARY, alpha: 0.56 });
          this.details.poly([px-5,y,px,y-h,px,y-3]).fill({ color: 0xfff4d5, alpha: 0.5 });
        }
      }
      if (isAstral) {
        // 1. 柔和外扩散星域光晕（3 层渐弱）
        const haloOuter = computeSmoothIslandCurve(computeIslandHullPolygon(nodes, 94), 8, 0.04);
        drawFlatPolygon(terrainGfx, haloOuter);
        terrainGfx.fill({ color: pal.glow, alpha: 0.06 });

        const haloMid = computeSmoothIslandCurve(computeIslandHullPolygon(nodes, 78), 8, 0.04);
        drawFlatPolygon(terrainGfx, haloMid);
        terrainGfx.fill({ color: pal.glow, alpha: 0.1 });

        // 2. 深邃星域主体 + 极细发光星轨边
        drawFlatPolygon(terrainGfx, smoothOuter);
        terrainGfx.fill({ color: pal.fill, alpha: 0.96 });
        terrainGfx.stroke({ color: pal.rim, width: 1.6, alpha: 0.45 });

        // 3. 内部星轨细环
        if (smoothInner.length >= 3) {
          drawFlatPolygon(terrainGfx, smoothInner);
          terrainGfx.stroke({ color: pal.rim, width: 1, alpha: 0.18 });
        }
      } else {
        // 1. 柔和云雾扩散投影（双层渐隐，告别生硬灰块）
        const softShadow = smoothOuter.map((p) => ({ x: p.x + 14, y: p.y + 22 }));
        drawFlatPolygon(terrainGfx, softShadow);
        terrainGfx.fill({ color: 0x3a516b, alpha: 0.09 });

        const nearShadow = smoothOuter.map((p) => ({ x: p.x + 8, y: p.y + 13 }));
        drawFlatPolygon(terrainGfx, nearShadow);
        terrainGfx.fill({ color: INK_PRIMARY, alpha: 0.1 });

        // 2. 浮空岛温暖岩层悬崖底托
        const cliffPoly = smoothOuter.map((p) => ({ x: p.x + 3, y: p.y + 9 }));
        drawFlatPolygon(terrainGfx, cliffPoly);
        terrainGfx.fill({ color: PARCHMENT_CLIFF_COLORS[islandId], alpha: 0.94 });
        terrainGfx.stroke({ color: INK_PRIMARY, width: 1.4, alpha: 0.35 });

        // 3. 有机水彩岛面 + 柔和古卷墨线
        drawFlatPolygon(terrainGfx, smoothOuter);
        terrainGfx.fill({ color: PARCHMENT_ISLAND_COLORS[islandId], alpha: 0.94 });
        terrainGfx.stroke({ color: INK_PRIMARY, width: 1.8, alpha: 0.56 });

        // 4. 岛内柔和等高线 + 高光内缘
        if (smoothInner.length >= 3) {
          drawFlatPolygon(terrainGfx, smoothInner);
          terrainGfx.fill({ color: 0xfffdf7, alpha: 0.18 });
          terrainGfx.stroke({ color: INK_PRIMARY, width: 1, alpha: 0.16 });
        }
      }

      // 5. 围绕岛屿的伴生漂浮碎石 / 发光晶簇
      const islets = computeFloatingIslets(outerHull, islandIndex * 97 + 13);
      for (const spec of islets) {
        const g = floatingShard(spec.rx, spec.ry, pal.rim, rock, isAstral);
        g.position.set(spec.x, spec.y);
        this.container.addChild(g);
        this.animatedIslets.push({
          gfx: g,
          baseY: spec.y,
          phase: spec.phase,
          amp: spec.amp,
        });
      }

      // 6. 衬线岛名标注
      let minY = Infinity;
      let sumX = 0;
      for (const n of nodes) {
        if (n.y < minY) minY = n.y;
        sumX += n.x;
      }
      const title = ISLAND_DEFINITIONS[islandId].name;
      const label = new Text({
        text: title,
        style: isAstral ? this.astralTitleStyle : this.parchmentTitleStyle,
        resolution: computeMapTextResolution(),
      });
      label.anchor.set(0.5, 0.5);
      const width = title.length * 19 + 21;
      const w = width / 2;
      const plate = new Graphics();
      const trim = isAstral ? pal.rim : BORDER_BRONZE;
      plate.poly([-w - 9, 0, -w, -14, w, -14, w + 9, 0, w, 14, -w, 14])
        .fill({ color: isAstral ? 0x10172f : 0xfff4d7, alpha: 0.96 })
        .stroke({ color: trim, width: 1.45, alpha: 0.94 });
      for (const x of [-w, w]) {
        plate.poly([x, -5, x + 3, 0, x, 5, x - 3, 0]).fill(trim);
      }
      const titleRoot = new Container();
      titleRoot.addChild(plate, label);
      const y = minY - 63;
      titleRoot.position.set(islandTitleX(map, sumX / nodes.length, y, w + 12), y);
      this.labels.push(titleRoot);
      this.titleLayer.addChild(titleRoot);

      islandIndex += 1;
    }

    this.container.addChildAt(terrainGfx, 0);
    this.setZoom(this.zoom);
  }

  setZoom(zoom: number): void {
    this.zoom = zoom;
    if (this.details) this.details.visible = zoom >= 1.08;
    for (const label of this.labels) label.scale.set(Math.max(1, Math.min(2.4, 0.74 / zoom)));
    for (const { gfx } of this.animatedIslets) gfx.visible = zoom >= 0.62;
  }

  update(deltaSeconds: number, reducedMotion: boolean): void {
    if (this.zoom < 0.62 || reducedMotion || deltaSeconds <= 0 || this.animatedIslets.length === 0) {
      return;
    }
    const dt = deltaSeconds > 0.08 ? 0.08 : deltaSeconds;
    this.elapsed += dt;
    for (let i = 0; i < this.accents.length; i++) this.accents[i]!(this.elapsed);
    for (let i = 0; i < this.animatedIslets.length; i += 1) {
      const item = this.animatedIslets[i]!;
      item.gfx.position.y = item.baseY + Math.sin(this.elapsed * 1.4 + item.phase) * item.amp;
    }
  }

  private drawNauticalCompass(gfx: Graphics): void {
    const cx = -630;
    const cy = 505;
    gfx.circle(cx, cy, 48);
    gfx.stroke({ color: BORDER_BRONZE, width: 1.4, alpha: 0.34 });
    gfx.circle(cx, cy, 34);
    gfx.stroke({ color: INK_PRIMARY, width: 1, alpha: 0.2 });

    const points = [
      cx, cy - 42,
      cx + 8, cy - 8,
      cx + 42, cy,
      cx + 8, cy + 8,
      cx, cy + 42,
      cx - 8, cy + 8,
      cx - 42, cy,
      cx - 8, cy - 8,
    ];
    gfx.poly(points, true);
    gfx.fill({ color: 0xf6ebd4, alpha: 0.62 });
    gfx.stroke({ color: INK_PRIMARY, width: 1.4, alpha: 0.36 });
  }

  private drawAstralCompass(gfx: Graphics): void {
    const cx = -630;
    const cy = 505;
    gfx.circle(cx, cy, 48);
    gfx.stroke({ color: GOLD_BRIGHT, width: 1.2, alpha: 0.26 });
    gfx.circle(cx, cy, 34);
    gfx.stroke({ color: 0x6ea8e5, width: 0.9, alpha: 0.2 });

    const points = [
      cx, cy - 40,
      cx + 7, cy - 7,
      cx + 40, cy,
      cx + 7, cy + 7,
      cx, cy + 40,
      cx - 7, cy + 7,
      cx - 40, cy,
      cx - 7, cy - 7,
    ];
    gfx.poly(points, true);
    gfx.fill({ color: 0x162447, alpha: 0.55 });
    gfx.stroke({ color: GOLD_BRIGHT, width: 1.2, alpha: 0.38 });
  }

  /**
   * 藏于左下角开阔云海处的古典海图题铭（随缩放自然显隐，替代顶栏游戏名）。
   */
  private addCartographicCartouche(gfx: Graphics, isAstral: boolean): void {
    const x = -585;
    const y = 580;
    const lineColor = isAstral ? GOLD_BRIGHT : BORDER_BRONZE;
    const inkColor = isAstral ? GOLD_BRIGHT : INK_PRIMARY;
    const subColor = isAstral ? 0x9bb7e0 : 0x5c4734;

    // 上下精致双装饰线
    gfx.moveTo(x, y - 34).lineTo(x + 228, y - 34);
    gfx.moveTo(x, y + 32).lineTo(x + 228, y + 32);
    gfx.stroke({ color: lineColor, width: 1.2, alpha: isAstral ? 0.3 : 0.38 });

    gfx.moveTo(x + 6, y - 30).lineTo(x + 196, y - 30);
    gfx.moveTo(x + 6, y + 28).lineTo(x + 196, y + 28);
    gfx.stroke({ color: lineColor, width: 0.7, alpha: isAstral ? 0.18 : 0.24 });

    const textResolution = computeMapTextResolution();

    const title = new Text({
      text: APP_COPY.gameTitle,
      style: new TextStyle({
        fontFamily: '"Songti SC", "STSong", "Noto Serif SC", "SimSun", Georgia, serif',
        fontSize: 30,
        fontWeight: '700',
        fill: inkColor,
        letterSpacing: 8,
      }),
      resolution: textResolution,
    });
    title.anchor.set(0, 0.5);
    title.position.set(x + 4, y - 8);
    title.alpha = isAstral ? 0.34 : 0.32;
    this.container.addChild(title);

    const subtitle = new Text({
      text: 'SOLOPOLY · 浮空群岛',
      style: new TextStyle({
        fontFamily: '"SF Mono", "Cascadia Mono", Consolas, ui-monospace, monospace',
        fontSize: 10.5,
        fontWeight: '600',
        fill: subColor,
        letterSpacing: 1.8,
      }),
      resolution: textResolution,
    });
    subtitle.anchor.set(0, 0.5);
    subtitle.position.set(x + 6, y + 16);
    subtitle.alpha = isAstral ? 0.34 : 0.36;
    this.container.addChild(subtitle);
  }

  private disposeSurfaces(): void {
    for (const texture of this.surfaces) texture.destroy(true);
    this.surfaces.length = 0;
  }

  dispose(): void {
    this.container.destroy({ children: true, texture: false, textureSource: false });
    this.titleLayer.destroy({ children: true });
    this.labels.length = 0;
    this.details = null;
    this.accents.length = 0;
    this.disposeSurfaces();
    this.animatedIslets.length = 0;
  }
}

function drawFlatPolygon(gfx: Graphics, points: readonly Point2D[]): void {
  const flat: number[] = [];
  for (const p of points) {
    flat.push(p.x, p.y);
  }
  gfx.poly(flat, true);
}
