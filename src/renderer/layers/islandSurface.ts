import { Sprite, Texture } from 'pixi.js';
import type { MapNode } from '../../config/mapArchipelagoV2.ts';
import type { IslandId } from '../../types/ids.ts';
import type { Point2D } from '../boardVisualModel.ts';

type Palette = readonly [string, string, string, string];
const nightColors: Record<IslandId, Palette> = {
  harbor: ['#325067', '#1e3451', '#101e38', '#edc379'],
  glacier: ['#4883a6', '#214061', '#112441', '#8ce6ff'],
  peninsula: ['#74533d', '#412f37', '#231e33', '#ffc664'],
  lava: ['#68323b', '#3b202f', '#201a31', '#ff8551'],
  reef: ['#226660', '#173840', '#0f2434', '#63ebc4'],
  peak: ['#4d4079', '#302953', '#171633', '#daa5ff'],
};
const dayColors: Record<IslandId, Palette> = {
  harbor: ['#fff2cc', '#ead8b1', '#c89f6c', '#995e24'],
  glacier: ['#f2fbfc', '#c4e4ef', '#80abcd', '#396082'],
  peninsula: ['#ffefbb', '#efcf8e', '#cc9057', '#96561d'],
  lava: ['#ffdbc4', '#ebb399', '#c4806e', '#a03525'],
  reef: ['#e7efc4', '#bcd9bb', '#6fab9a', '#226458'],
  peak: ['#f0e1f3', '#d4c5e4', '#9f8fc8', '#64448f'],
};

const TAU = 2 * Math.PI;
type Context = CanvasRenderingContext2D;

// 只使用岛屿自身的坐标和编号，切换主题、加载存档不会重排环境或消耗对局随机数。
function brush(seed: number) {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function patch(ctx: Context, x: number, y: number, rx: number, ry: number, color: string, opacity: number) {
  ctx.globalAlpha = opacity;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
  ctx.fill();
}

function crag(ctx: Context, x: number, y: number, size: number, bright: string, shade: string) {
  ctx.beginPath();
  ctx.moveTo(x - size * 0.7, y);
  ctx.lineTo(x + 0.14 * size, y - size);
  ctx.lineTo(x + size * 0.66, y);
  ctx.lineTo(x, y + size * 0.14);
  ctx.closePath();
  ctx.fillStyle = shade;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x - size * 0.7, y);
  ctx.lineTo(x + 0.14 * size, y - size);
  ctx.lineTo(x - size * 0.1, y - size * 0.32);
  ctx.lineTo(x, y + size * 0.14);
  ctx.fillStyle = bright;
  ctx.fill();
}

function grove(ctx: Context, x: number, y: number, size: number, night: boolean) {
  const pine = night ? '#32695d' : '#55815b';
  ctx.fillStyle = '#483a31';
  ctx.fillRect(x - 0.7, y - size, 1.4, size);
  crag(ctx, x, y - 2, size * 0.72, pine, '#183f41');
  crag(ctx, x, y - size * 0.38, size * 0.58, night ? '#4d957c' : '#8caa72', '#27594a');
  crag(ctx, x, y - size * 0.68, size * 0.42, night ? '#70be9e' : '#a7b978', pine);
}

/** 将海岸、岩纹、植被、冰缝和水面一次性绘入岛面纹理。高倍率时仍由矢量层负责可交互要素。 */
export function bakeSurface(
  id: IslandId,
  rim: readonly Point2D[],
  nodes: readonly MapNode[],
  night: boolean,
  seed: number,
): Sprite | null {
  if (typeof document === 'undefined' || !rim.length) return null;
  const left = Math.floor(Math.min(...rim.map(p => p.x)));
  const top = Math.floor(Math.min(...rim.map(p => p.y)));
  const width = Math.ceil(Math.max(...rim.map(p => p.x))) - left;
  const height = Math.ceil(Math.max(...rim.map(p => p.y))) - top;
  const scale = Math.min(1.6, 896 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(scale, scale);
  ctx.translate(-left, -top);
  const rand = brush(4123 * seed + 67);
  const [high, mid, low, accent] = (night ? nightColors : dayColors)[id];
  const ink = night ? '#070e26' : '#72543f';
  const light = night ? '#d4efff' : '#fff6d9';
  const coast = new Path2D();
  for (const p of rim) coast.lineTo(p.x, p.y);
  coast.closePath();
  ctx.clip(coast);
  const gradient = ctx.createLinearGradient(left, top, left + width * 0.5, top + height);
  gradient.addColorStop(0, high);
  gradient.addColorStop(0.48, mid);
  gradient.addColorStop(1, low);
  ctx.fillStyle = gradient;
  ctx.fill(coast);

  // 涂染色块由小笔触叠加，古卷用纸纹，星海保留亮点和晶体反光。
  for (let i = 0; i < 130; i++) {
    const x = left + width * rand(), y = top + height * rand();
    patch(ctx, x, y, rand() * 62 + 8, rand() * 22 + 3, i % 2 ? high : low, 0.095);
  }
  const cx = left + width / 2, cy = top + height / 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i]!, b = rim[(i + 1) % rim.length]!;
    const depth = 0.055 + rand() * 0.13;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(a.x + (cx - a.x) * depth, a.y + (cy - a.y) * depth);
    ctx.closePath();
    ctx.fillStyle = i % 3 === 0 ? high : ink;
    ctx.globalAlpha = 0.12 + 0.12 * rand();
    ctx.fill();
  }
  for (const [line, alpha] of [[24, 0.09], [11, 0.12], [4, 0.54]] as const) {
    ctx.lineWidth = line;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = accent;
    ctx.stroke(coast);
  }
  // 用局部地貌而非格子类型产生纹理，以免泄露未探索地块。
  for (let i = 0; i < 54; i++) {
    const x = left + width * rand(), y = top + height * rand();
    if (id === 'glacier' || id === 'lava') {
      if (i >= 18) continue;
      const angle = rand() * TAU;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 1; k < 6; k++) {
        ctx.lineTo(x + Math.cos(angle) * k * 11 + rand() * 13, y + Math.sin(angle) * k * 9 + rand() * 10);
      }
      ctx.strokeStyle = accent;
      ctx.lineWidth = 5;
      ctx.globalAlpha = 0.12;
      ctx.stroke();
      ctx.globalAlpha = 0.48;
      ctx.lineWidth = 1.15;
      ctx.stroke();
    } else if (id === 'reef' || id === 'harbor') {
      const w = rand() * 9 + 5;
      ctx.strokeStyle = night ? '#86d4e6' : '#528797';
      ctx.globalAlpha = night ? 0.18 : 0.3;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x + w, y + 3, x + w, y - 3, x + 2 * w, y);
      ctx.moveTo(x + 3, y + 3);
      ctx.lineTo(x + w, y + 3);
      ctx.stroke();
    } else {
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.19;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(x, y, 12 + rand() * 30, 8 + rand() * 16, -0.3, Math.PI, TAU);
      ctx.stroke();
    }
  }
  for (let i = 0; i < 20; i++) {
    const a = rim[Math.floor(rand() * rim.length)]!;
    const fraction = 0.08 + (i > 13 ? 0.72 : 0.15) * rand();
    const x = a.x + (cx - a.x) * fraction, y = a.y + (cy - a.y) * fraction;
    if (nodes.some(n => Math.hypot(x - n.x, y - n.y - 6) < 45)) continue;
    patch(ctx, x + 4, y + 1, 19, 4.5, ink, 0.3);
    for (let k = 0; k < 3; k++) {
      const px = x + (k - 1) * (7 + rand() * 4);
      const h = (k === 1 ? 15 : 8) + rand() * 6;
      ctx.globalAlpha = night ? 0.86 : 0.77;
      if (id === 'harbor' || id === 'reef') grove(ctx, px, y, h, night);
      else crag(ctx, px, y, h, id === 'glacier' ? light : accent, low);
    }
  }
  for (let i = 0; i < 1100; i++) {
    ctx.fillStyle = i % 2 ? light : ink;
    ctx.globalAlpha = rand() * 0.27;
    ctx.fillRect(left + rand() * width, top + rand() * height, night ? 1.3 : 1.8, 0.9);
  }
  const sprite = new Sprite(Texture.from(canvas, true));
  sprite.position.set(left, top);
  sprite.scale.set(1 / scale);
  sprite.eventMode = 'none';
  return sprite;
}
