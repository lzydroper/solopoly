import { Graphics, type Container } from 'pixi.js';
import type { MapDefinition, MapNode } from '../../config/mapArchipelagoV2.ts';
import type { IslandId, TerrainId } from '../../types/ids.ts';
import type { Point2D } from '../boardVisualModel.ts';

const ink = 0x1a2338;
const gold = 0xffcd69;
const ivory = 0xfff1cd;

// 优先让名牌靠近岛屿中轴，同时避让穿过岛名高度的浮桥和相邻岛屿的格子。
export function islandTitleX(map: MapDefinition, center: number, y: number, halfWidth: number) {
  const avoid: { x: number; pad: number }[] = [];
  for (const n of map.nodes) {
    if (Math.abs(n.y - y) < 48) avoid.push({ x: n.x, pad: 36 });
  }
  for (const bridge of map.bridges) {
    const a = map.nodes.find(n => n.id === bridge.from);
    const b = map.nodes.find(n => n.id === bridge.to);
    if (!a || !b || y < Math.min(a.y, b.y) || y > Math.max(a.y, b.y)) continue;
    const slope = (b.x - a.x) / (b.y - a.y || 1);
    avoid.push({ x: a.x + (y - a.y) * slope, pad: 16 + Math.abs(slope) * 14 });
  }
  let best = center;
  let minPenalty = Infinity;
  for (let dx = -112; dx <= 112; dx += 4) {
    let penalty = Math.abs(dx) * 0.35;
    for (const p of avoid) penalty += Math.max(0, halfWidth + p.pad - Math.abs(center + dx - p.x));
    if (penalty < minPenalty) {
      best = center + dx;
      minPenalty = penalty;
    }
  }
  return best;
}

export function floatingShard(x: number, y: number, light: number, rock: number, night: boolean) {
  const g = new Graphics();
  const top = night ? light : ivory;
  g.poly([-x, 0, x, 0, x * 0.35, y * 1.65, -x * 0.18, y * 2.2, -x * 0.72, y])
    .fill(rock).stroke({ color: night ? light : ink, width: 1, alpha: 0.5 });
  g.poly([-x, 0, x * 0.13, y * 0.2, -x * 0.18, y * 2.2]).fill({ color: top, alpha: 0.42 });
  g.poly([-x, 0, x * 0.19, -y * 0.65, x, 0, 0, y * 0.56]).fill({ color: top, alpha: 0.84 });
  if (night) {
    g.poly([-3, 0, 1, -1.6 * y, 4, 0, 1, 3]).fill(0xf5fcff);
    g.circle(0, 0, x * 1.5).fill({ color: light, alpha: 0.13 });
  }
  return g;
}

export function drawCliffs(g: Graphics, rim: Point2D[], light: number, rock: number, night: boolean) {
  const cx = rim.reduce((s, p) => s + p.x, 0) / rim.length;
  const low = Math.max(...rim.map(p => p.y));
  const foot = (p: Point2D, i: number) => ({
    x: cx + (p.x - cx) * 0.88,
    y: p.y + 25 + 12 * Math.sin(i * 2.3) + Math.max(0, 1 - (low - p.y) / 80) * 23,
  });
  for (let i = 0; i < 5; i++) {
    g.ellipse(cx + 10, low + 40, 92 + 12 * i, 13 + i * 3).fill({ color: ink, alpha: 0.032 });
  }
  for (let i = 0; i < rim.length; i += 3) {
    const j = i + 3 >= rim.length ? 0 : i + 3;
    const a = rim[i]!, b = rim[j]!;
    if (b.x >= a.x) continue;
    const c = foot(b, j), d = foot(a, i);
    const face = [a.x, a.y - 3, b.x, b.y - 3, c.x, c.y, d.x, d.y];
    g.poly(face).fill(rock).stroke({ color: night ? light : ink, alpha: 0.36, width: 1 });
    g.poly([a.x, a.y, b.x, b.y, c.x, c.y]).fill({ color: night ? light : ivory, alpha: 0.1 + (i % 5) * 0.04 });
    g.poly([b.x,b.y,c.x,c.y,d.x,d.y]).fill({ color: ink, alpha: 0.15 + (i % 4) * 0.06 });
    if (!night) {
      for (let k = 1; k < 5; k++) {
        const x = c.x + (d.x - c.x) * k / 5, y = c.y + (d.y - c.y) * k / 5;
        g.moveTo(x, y - 2).lineTo(x + 3, y - 10).stroke({ color: 0x524035, alpha: 0.42, width: 1 });
      }
    } else if (i % 2 === 0) {
      g.poly([c.x - 6,c.y - 12,c.x,c.y + 12,c.x + 6,c.y - 12,c.x,c.y - 21]).fill(light);
      g.poly([c.x,c.y + 12,c.x + 6,c.y - 12,c.x,c.y - 21]).fill({ color: ivory, alpha: 0.68 });
      g.circle(c.x,c.y - 4,15).fill({ color: light, alpha: 0.13 });
    }
  }
}

// 在岛内寻找离地块、文字、航线最远的空白，适配程序生成地图。
export function landmarkSite(nodes: MapNode[], hull: Point2D[], map: MapDefinition) {
  const lookup = new Map(map.nodes.map(n => [n.id, n]));
  const lines = [...map.edges, ...map.bridges].map(e => [lookup.get(e.from)!, lookup.get(e.to)!] as const);
  let best = { x: 0, y: 0, space: 0 };
  const xmax = Math.max(...hull.map(p => p.x)), ymax = Math.max(...hull.map(p => p.y));
  for (let x = Math.min(...hull.map(p => p.x)); x < xmax; x += 12) {
    for (let y = Math.min(...hull.map(p => p.y)); y < ymax; y += 12) {
      let space = 60;
      for (let i = 0; i < hull.length; i++) {
        const a = hull[i]!, b = hull[(i + 1) % hull.length]!;
        const dx = b.x - a.x, dy = b.y - a.y;
        space = Math.min(space, (dx * (y-a.y) - dy * (x-a.x)) / (Math.hypot(dx, dy) || 1) + 12);
      }
      if (space <= best.space) continue;
      for (const n of nodes) space = Math.min(space, Math.hypot(x - n.x, y - n.y - 7) - 31);
      if (space <= best.space) continue;
      for (const [a,b] of lines) {
        const dx = b.x-a.x, dy = b.y-a.y;
        const t = Math.max(0, Math.min(1, ((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy || 1)));
        space = Math.min(space, Math.hypot(x-a.x-t*dx,y-a.y-t*dy) - 5);
      }
      if (space > best.space) best = { x, y, space };
    }
  }
  return best;
}

export function landmark(id: IslandId, light: number, night: boolean) {
  const g = new Graphics();
  const dark = night ? ink : 0x74523c;
  const trim = night ? light : 0x905928;
  const poly = (points: number[], color: number) => g.poly(points).fill(color).stroke({ color: dark, width: 1.4, join: 'round' });
  g.ellipse(0,19,34,9).fill({ color: dark, alpha: 0.34 });
  g.ellipse(0,15,32,8).fill(dark).stroke({ color: trim, width: 2 });
  if (id === 'harbor') {
    poly([-14,14,-8,-18,8,-18,14,14,0,18], ivory);
    poly([-11,-7,10,-13,11,-3,-13,4], 0xd34b39);
    g.rect(-8,-29,16,12).fill(gold).stroke({color:dark,width:2});
    poly([-14,-29,0,-40,14,-29],0xe6633e);
    g.poly([4,-17,9,-17,14,14,5,16]).fill({ color: ink, alpha: 0.24 });
    g.moveTo(-12,-16).lineTo(12,-16).stroke({ color: dark, width: 2.8 });
    g.roundRect(-3,6,6,11,2).fill(dark);
    g.circle(0,-4,2).fill(dark);
    g.circle(0,-23,10).fill({ color: gold, alpha: 0.25 });
    g.circle(0,-23,4).fill(0xffffff);
    for (const x of [-25,23]) g.roundRect(x,5,4,15,2).fill(0xac7947);
  } else if (id === 'glacier') {
    for (const x of [-19,19,0]) {
      const y = x === 0 ? -41 : -17;
      poly([x-11,13,x-8,y+15,x,y,x+9,y+16,x+10,12,x,18],0x69bfea);
      poly([x-8,y+15,x,y,x,18],0xd6f9ff);
    }
  } else if (id === 'peninsula') {
    poly([-35,12,-22,-14,0,-29,18,-21,34,10,0,20],0xd88739);
    poly([-33,10,-22,-14,0,-29,5,-16,-13,-11,-12,6],gold);
    g.roundRect(-11,-7,23,24,8).fill(dark);
    for (const x of [-14,13]) g.rect(x,-9,4,26).fill(ivory);
    g.rect(-17,-11,37,5).fill(ivory);
    for (const x of [-6,6]) g.moveTo(x,8).lineTo(x*2,25).stroke({ color:gold,width:2 });
  } else if (id === 'lava') {
    poly([-36,14,-19,-3,-11,-22,11,-22,19,-4,37,11,5,20],0x583042);
    poly([-11,-22,4,-22,-6,-6,0,0,-16,14,-10,-3],0xff653c);
    g.ellipse(0,-22,12,4).fill(0xffcd55);
    poly([5,-18,16,0,30,10,14,8],0x864239);
    g.moveTo(5,-19).lineTo(9,-6).lineTo(6,0).lineTo(14,6).lineTo(13,12)
      .stroke({ color: 0xff9d45, width: 2.5, join: 'round' });
    g.ellipse(0,-22,18,10).fill({ color: gold, alpha: 0.23 });
  } else if (id === 'reef') {
    poly([-38,-2,0,9,34,-7,23,13,-17,19],0xae6953);
    for (const x of [-14,7]) {
      g.moveTo(x,9).lineTo(x-7,-32).stroke({ color:dark,width:3 });
      poly([x-5,-28,x+12,-18,x+5,-14,x+14,-8,x-3,-4],ivory);
    }
    g.ellipse(9,18,21,3).fill(0x77d5bd);
  } else {
    for (const x of [-21,-12,9,18]) g.rect(x,-10,5,24).fill(ivory);
    poly([-32,-9,0,-29,32,-9],0x8560d9);
    poly([0,-39,8,-23,0,-9,-8,-23],0xf4cbff);
    g.ellipse(0,-24,30,7).stroke({ color:trim,width:2 });
    g.rect(-28,11,56,5).fill(gold);
  }
  return g;
}

// 每座岛只有一个独立的可动部件，几何形状在创建时绘制，逐帧只更新变换和透明度。
export function landmarkDetail(model: Container, id: IslandId) {
  const g = new Graphics();
  model.addChild(g);
  if (id === 'harbor') {
    g.poly([-3, -1, -49, -10, -49, 10]).fill({ color: gold, alpha: 0.35 });
    g.circle(0, 0, 7).fill({ color: 0xfff4c2, alpha: 0.7 });
    g.position.set(0, -23);
    return (t: number) => { g.rotation = Math.sin(t * 0.76) * 0.39; };
  }
  if (id === 'peninsula') {
    g.poly([-8,-8,8,-8,6,-1,-6,-1]).fill(0x935e32).stroke({ color: ivory, width: 1.5 });
    for (const x of [-4, 4]) g.circle(x, 0, 2.2).fill(ink);
    g.circle(0, -9, 4).fill(gold);
    return (t: number) => {
      const v = 0.5 - 0.5 * Math.cos(t * 1.8);
      g.scale.set(0.45 + v * 0.68);
      g.y = 9 + v * 16;
    };
  }
  if (id === 'reef') {
    for (const x of [-23, -2, 19]) {
      g.moveTo(x - 8, 19).quadraticCurveTo(x, 14, x + 9, 19).stroke({ color: 0x92f4df, width: 2 });
    }
    return (t: number) => { g.x = Math.sin(t * 2) * 6; };
  }
  if (id === 'peak') {
    g.circle(0, 0, 6).fill({ color: 0xffffff, alpha: 0.36 });
    g.poly([-5,0,0,-6,5,0,0,6]).fill(0xffdc85);
    return (t: number) => {
      g.position.set(Math.cos(t) * 30, -24 + Math.sin(t) * 7);
      g.alpha = 0.65 + 0.35 * Math.sin(t);
    };
  }
  const ice = id === 'glacier';
  for (let i = 0; i < 13; i++) {
    const x = Math.sin(i * 2.1) * (ice ? 28 : 13);
    g.circle(x, -30 - (i * 11) % 17, 1 + (i % 3) * 0.5).fill(ice ? 0xe8fdff : 0xff9244);
  }
  return (t: number) => {
    const v = (t * (ice ? 0.38 : 0.77)) % 1;
    g.y = (ice ? v : 1 - v) * 15 - 7;
    g.x = Math.sin(v * Math.PI * 2) * 4;
    g.alpha = Math.sin(v * Math.PI);
  };
}

/** 将资源设施放在楼体后方，保留图标、地块等级和领主色环。 */
export function drawDistrict(g: Graphics, terrain: TerrainId, island: IslandId, level: number) {
  const rim = island === 'glacier' ? 0xe1faff : island === 'lava' ? 0xfc9154 : 0xf3ce82;
  const base = island === 'reef' ? 0x439786 : island === 'peak' ? 0x937ae6 : 0x825644;
  g.poly([-17,10,-12,17,0,21,14,16,18,10,0,13]).fill(base).stroke({ color: rim, width: 1.4 });
  if (terrain === 'gold') {
    g.moveTo(-16,7).lineTo(-13,-12).lineTo(-7,7).moveTo(-18,-7).lineTo(-6,-7)
      .stroke({ color: rim, width: 2.2, join: 'round' });
    g.rect(-19,3,10,6).fill(0x8b6239).stroke({ color: gold, width: 1.2 });
    g.circle(-14,2,3).fill(gold);
  } else if (terrain === 'timber') {
    for (const x of [-15, 15]) {
      g.poly([x-5,5,x,-7,x+5,5]).fill(0x30926e).stroke({ color: 0x9eeab6, width: 1.3 });
    }
    for (const x of [-15,-10,-5]) g.circle(x, 10, 3.3).fill(0x8b5631).stroke({ color: rim, width: 1 });
  } else if (terrain === 'crystal') {
    for (const x of [-14, 14]) {
      const h = 4 + level * 2;
      g.poly([x-4,2,x,-h,x+4,2,x,11]).fill(0x5083d7).stroke({ color: 0x8ff2ff, width: 1.5 });
      g.poly([x-4,2,x,-h,x,8]).fill(0xbdf9ff);
    }
  } else if (terrain === 'compound') {
    g.rect(-18,-10,6,15).fill(base).stroke({ color: rim, width: 1.4 });
    g.circle(-12,6,6).fill(ink).stroke({ color: rim, width: 2 });
    g.circle(-12,6,3).fill(0xff944b);
  }
  if (island === 'glacier') g.poly([-13,-6,-4,-15,8,-11,14,-4,4,-7,0,-4,-5,-9]).fill(0xe3fcff);
  if (island === 'lava') g.ellipse(0,11,13,4).fill({ color: 0xff632e, alpha: 0.59 });
  if (island === 'reef') g.poly([-14,3,-11,-15,-5,1]).fill(ivory);
}
