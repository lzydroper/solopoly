import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { paintCloud, paintPlanet, paintSkyWhale, paintStars } from './skyArt.ts';
import type { BoardTheme } from '../../state/uiStore.ts';
import type { WeatherId } from '../../types/ids.ts';

interface DriftPuff {
  readonly sprite: Sprite;
  baseX: number;
  baseY: number;
  readonly speedX: number;
  readonly bobAmp: number;
  readonly bobFreq: number;
  readonly phase: number;
  readonly baseScaleX: number;
  readonly baseScaleY: number;
  readonly baseAlpha: number;
  readonly astralTint: number;
  readonly parchmentTint: number;
}

interface MoteItem {
  readonly sprite: Sprite;
  baseX: number;
  baseY: number;
  readonly speedX: number;
  readonly speedY: number;
  readonly phase: number;
  readonly twinkleFreq: number;
  readonly baseScale: number;
  readonly baseAlpha: number;
}

const FAR_SPAN_X = 2400;
const FAR_SPAN_Y = 1500;
const MID_SPAN_X = 2000;
const MID_SPAN_Y = 1300;

function createCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): Texture {
  if (typeof document === 'undefined') {
    return Texture.EMPTY;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return Texture.EMPTY;
  }
  draw(ctx, width, height);
  return Texture.from(canvas);
}

function modWrap(value: number, span: number): number {
  const half = span * 0.5;
  return ((((value + half) % span) + span) % span) - half;
}

/**
 * Z-0 视差流动天穹与氛围背景层（独立铺满视口，不随世界缩放变形）：
 * - 双主题：星海星象仪（astral） / 奇幻古卷云海（parchment）
 * - 双层视差（远景 0.18×、中景 0.42×）+ 缓慢自转黄铜星象刻度环
 * - 实时响应 4 种天象（晴空 / 晶潮 / 丰年 / 雷市）环境光与流速
 * - 热路径 update() 零对象分配、零日志调用
 */
export class SkyCloudLayer {
  readonly container = new Container();

  private readonly skySprite = new Sprite();
  private readonly planet = new Sprite(createCanvasTexture(520, 390, paintPlanet));
  private readonly whale = new Sprite(createCanvasTexture(540, 216, paintSkyWhale));
  private readonly cloudTexture = createCanvasTexture(520, 210, paintCloud);
  private readonly weatherWashGfx = new Graphics();
  private readonly astrolabeRoot = new Container();
  private readonly astrolabeOuter = new Graphics();
  private readonly astrolabeInner = new Graphics();
  private readonly farLayer = new Container();
  private readonly midLayer = new Container();
  private readonly lightningGfx = new Graphics();

  private readonly astralSkyTex: Texture;
  private readonly parchmentSkyTex: Texture;
  private readonly softGlowTex: Texture;
  private readonly starSparkTex: Texture;

  private readonly farPuffs: DriftPuff[] = [];
  private readonly motes: MoteItem[] = [];

  private theme: BoardTheme = 'astral';
  private weather: WeatherId = 'clear';
  private viewW = 1280;
  private viewH = 720;
  private elapsed = 0;
  private lightningCooldown = 5.5;
  private lightningAlpha = 0;

  constructor() {
    this.container.label = 'SkyCloudLayer';
    this.container.eventMode = 'none';

    this.astralSkyTex = createCanvasTexture(1024, 768, (ctx, w, h) => {
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.46, w * 0.04, w * 0.5, h * 0.5, w * 0.72);
      grad.addColorStop(0, '#18244A');
      grad.addColorStop(0.45, '#0D1530');
      grad.addColorStop(0.82, '#070C1D');
      grad.addColorStop(1, '#040712');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // 极柔斜向星河斜带
      ctx.save();
      ctx.translate(w * 0.5, h * 0.5);
      ctx.rotate(-0.42);
      const band = ctx.createLinearGradient(0, -h * 0.32, 0, h * 0.32);
      band.addColorStop(0, 'rgba(98, 130, 224, 0)');
      band.addColorStop(0.45, 'rgba(116, 98, 205, 0.14)');
      band.addColorStop(0.55, 'rgba(78, 166, 226, 0.12)');
      band.addColorStop(1, 'rgba(98, 130, 224, 0)');
      ctx.fillStyle = band;
      ctx.fillRect(-w, -h * 0.32, w * 2, h * 0.64);
      ctx.restore();
      paintStars(ctx, w, h);
    });

    this.parchmentSkyTex = createCanvasTexture(512, 512, (ctx, w, h) => {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#A7D3EF');
      grad.addColorStop(0.42, '#CFE6F5');
      grad.addColorStop(0.76, '#E8EFEA');
      grad.addColorStop(1, '#F6EAD4');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // 暖阳高空晕染
      const sun = ctx.createRadialGradient(w * 0.24, h * 0.18, 8, w * 0.24, h * 0.18, w * 0.58);
      sun.addColorStop(0, 'rgba(255, 249, 226, 0.72)');
      sun.addColorStop(0.5, 'rgba(255, 242, 208, 0.22)');
      sun.addColorStop(1, 'rgba(255, 242, 208, 0)');
      ctx.fillStyle = sun;
      ctx.fillRect(0, 0, w, h);
    });

    this.softGlowTex = createCanvasTexture(256, 256, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(0.32, 'rgba(255,255,255,0.58)');
      g.addColorStop(0.68, 'rgba(255,255,255,0.16)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });

    this.starSparkTex = createCanvasTexture(32, 32, (ctx, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, w * 0.45);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillRect(cx - 0.8, 3, 1.6, h - 6);
      ctx.fillRect(3, cy - 0.8, w - 6, 1.6);
    });

    this.planet.anchor.set(0.5);
    this.planet.alpha = 0.7;
    this.whale.anchor.set(0.5);
    this.whale.alpha = 0.48;
    this.skySprite.texture = this.astralSkyTex;
    this.astrolabeRoot.addChild(this.astrolabeOuter, this.astrolabeInner);
    this.container.addChild(
      this.skySprite,
      this.planet,
      this.whale,
      this.weatherWashGfx,
      this.farLayer,
      this.astrolabeRoot,
      this.midLayer,
      this.lightningGfx,
    );

    this.buildFarPuffs();
    this.buildMotes();
    this.applyAppearance();
  }

  setTheme(theme: BoardTheme): void {
    if (this.theme === theme) return;
    this.theme = theme;
    this.applyAppearance();
  }

  setWeather(weather: WeatherId): void {
    if (this.weather === weather) return;
    this.weather = weather;
    this.applyWeatherTint();
  }

  resize(width: number, height: number): void {
    this.viewW = Math.max(320, width);
    this.viewH = Math.max(240, height);
    this.skySprite.width = this.viewW;
    this.skySprite.height = this.viewH;
    this.redrawOverlays();
  }

  private buildAstrolabe(): void {
    this.astrolabeOuter.clear();
    this.astrolabeInner.clear();
    const isAstral = this.theme === 'astral';
    const primaryLine = isAstral ? 0xd8a84e : 0x8f6b32;
    const secondaryLine = isAstral ? 0x6ea8e5 : 0x5c7f99;
    const lineAlpha = isAstral ? 0.16 : 0.14;

    // 外层星象刻度环
    const rOuter = 470;
    this.astrolabeOuter.circle(0, 0, rOuter);
    this.astrolabeOuter.stroke({ color: primaryLine, width: 1.4, alpha: lineAlpha * 1.15 });
    this.astrolabeOuter.circle(0, 0, rOuter - 14);
    this.astrolabeOuter.stroke({ color: primaryLine, width: 0.9, alpha: lineAlpha * 0.75 });

    for (let i = 0; i < 36; i += 1) {
      const ang = (Math.PI * 2 * i) / 36;
      const major = i % 3 === 0;
      const r0 = major ? rOuter - 18 : rOuter - 10;
      this.astrolabeOuter
        .moveTo(Math.cos(ang) * r0, Math.sin(ang) * r0)
        .lineTo(Math.cos(ang) * rOuter, Math.sin(ang) * rOuter);
      this.astrolabeOuter.stroke({
        color: primaryLine,
        width: major ? 1.5 : 0.8,
        alpha: major ? lineAlpha * 1.4 : lineAlpha * 0.8,
      });
    }

    // 内层反向自转经纬星盘
    const rMid = 310;
    this.astrolabeInner.circle(0, 0, rMid);
    this.astrolabeInner.stroke({ color: secondaryLine, width: 1.1, alpha: lineAlpha });
    this.astrolabeInner.circle(0, 0, 175);
    this.astrolabeInner.stroke({ color: primaryLine, width: 0.9, alpha: lineAlpha * 0.85 });

    for (let i = 0; i < 8; i += 1) {
      const ang = (Math.PI * 2 * i) / 8;
      this.astrolabeInner
        .moveTo(Math.cos(ang) * 175, Math.sin(ang) * 175)
        .lineTo(Math.cos(ang) * rMid, Math.sin(ang) * rMid);
      this.astrolabeInner.stroke({ color: secondaryLine, width: 0.8, alpha: lineAlpha * 0.7 });
    }
  }

  private buildFarPuffs(): void {
    const specs: ReadonlyArray<{
      x: number;
      y: number;
      sx: number;
      sy: number;
      speed: number;
      alpha: number;
      astral: number;
      parchment: number;
    }> = [
      { x: -860, y: -420, sx: 2.8, sy: 1.5, speed: 9, alpha: 0.24, astral: 0x3b4d9b, parchment: 0xffffff },
      { x: -240, y: -490, sx: 3.2, sy: 1.6, speed: 7, alpha: 0.22, astral: 0x6a439c, parchment: 0xfffdf5 },
      { x: 460, y: -380, sx: 2.9, sy: 1.5, speed: 11, alpha: 0.23, astral: 0x266c9c, parchment: 0xffffff },
      { x: 920, y: -120, sx: 2.5, sy: 1.4, speed: 8.5, alpha: 0.2, astral: 0x9b6d35, parchment: 0xfff7e2 },
      { x: -940, y: 120, sx: 3.1, sy: 1.65, speed: 10, alpha: 0.22, astral: 0x2c6391, parchment: 0xffffff },
      { x: -160, y: 80, sx: 3.5, sy: 1.9, speed: 6.2, alpha: 0.16, astral: 0x4b3b8c, parchment: 0xfffcf2 },
      { x: 520, y: 240, sx: 3.0, sy: 1.6, speed: 9.5, alpha: 0.22, astral: 0x255e82, parchment: 0xffffff },
      { x: -580, y: 460, sx: 3.3, sy: 1.7, speed: 8, alpha: 0.23, astral: 0x7a4b9e, parchment: 0xfff9ea },
      { x: 180, y: 520, sx: 2.9, sy: 1.45, speed: 10.5, alpha: 0.21, astral: 0x31598f, parchment: 0xffffff },
      { x: 880, y: 480, sx: 2.7, sy: 1.4, speed: 7.5, alpha: 0.2, astral: 0x8f6632, parchment: 0xfff5db },
    ];

    for (let i = 0; i < specs.length; i += 1) {
      const s = specs[i]!;
      const sprite = new Sprite(this.softGlowTex);
      sprite.anchor.set(0.5);
      sprite.scale.set(s.sx, s.sy);
      this.farLayer.addChild(sprite);
      this.farPuffs.push({
        sprite,
        baseX: s.x,
        baseY: s.y,
        speedX: s.speed,
        bobAmp: 12 + (i % 3) * 6,
        bobFreq: 0.22 + (i % 4) * 0.06,
        phase: i * 1.15,
        baseScaleX: s.sx,
        baseScaleY: s.sy,
        baseAlpha: s.alpha,
        astralTint: s.astral,
        parchmentTint: s.parchment,
      });
    }
  }

  private buildMotes(): void {
    let seed = 42069;
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };

    for (let i = 0; i < 64; i += 1) {
      const sprite = new Sprite(this.starSparkTex);
      sprite.anchor.set(0.5);
      const scale = 0.22 + rand() * 0.52;
      sprite.scale.set(scale);
      this.midLayer.addChild(sprite);
      this.motes.push({
        sprite,
        baseX: (rand() - 0.5) * MID_SPAN_X,
        baseY: (rand() - 0.5) * MID_SPAN_Y,
        speedX: 8 + rand() * 18,
        speedY: -2 - rand() * 6,
        phase: rand() * Math.PI * 2,
        twinkleFreq: 0.9 + rand() * 1.9,
        baseScale: scale,
        baseAlpha: 0.28 + rand() * 0.52,
      });
    }
  }

  private applyAppearance(): void {
    const isAstral = this.theme === 'astral';
    this.skySprite.texture = isAstral ? this.astralSkyTex : this.parchmentSkyTex;
    this.planet.visible = isAstral;
    this.whale.visible = !isAstral;
    this.buildAstrolabe();
    for (const puff of this.farPuffs) {
      puff.sprite.texture = isAstral ? this.softGlowTex : this.cloudTexture;
      puff.sprite.scale.set(
        puff.baseScaleX * (isAstral ? 1 : 0.41),
        puff.baseScaleY * (isAstral ? 1 : 0.53),
      );
      puff.sprite.tint = isAstral ? puff.astralTint : puff.parchmentTint;
      puff.sprite.alpha = isAstral ? puff.baseAlpha : puff.baseAlpha * 1.9;
    }
    this.applyWeatherTint();
  }

  private applyWeatherTint(): void {
    const isAstral = this.theme === 'astral';
    for (let i = 0; i < this.motes.length; i += 1) {
      const mote = this.motes[i]!;
      if (this.weather === 'crystal_tide') {
        mote.sprite.tint = i % 3 === 0 ? 0xa5e8ff : 0x5cc4ff;
      } else if (this.weather === 'bountiful') {
        mote.sprite.tint = i % 2 === 0 ? 0xffe28a : 0xf4b942;
      } else if (this.weather === 'storm_market') {
        mote.sprite.tint = i % 3 === 0 ? 0xd7c7ff : 0x8fb8e8;
      } else if (isAstral) {
        mote.sprite.tint = i % 4 === 0 ? 0xf6cf7c : i % 3 === 0 ? 0x9acaff : 0xe9eefc;
      } else {
        mote.sprite.tint = i % 3 === 0 ? 0xffe49c : 0xffffff;
      }
    }
    this.redrawOverlays();
  }

  private redrawOverlays(): void {
    this.weatherWashGfx.clear();
    let washColor = 0x000000;
    let washAlpha = 0;

    if (this.weather === 'crystal_tide') {
      washColor = 0x38a5e8;
      washAlpha = this.theme === 'astral' ? 0.08 : 0.09;
    } else if (this.weather === 'bountiful') {
      washColor = 0xe8a830;
      washAlpha = this.theme === 'astral' ? 0.07 : 0.08;
    } else if (this.weather === 'storm_market') {
      washColor = 0x1a1e3c;
      washAlpha = this.theme === 'astral' ? 0.16 : 0.14;
    }

    if (washAlpha > 0) {
      this.weatherWashGfx.rect(0, 0, this.viewW, this.viewH);
      this.weatherWashGfx.fill({ color: washColor, alpha: washAlpha });
    }
  }

  update(
    deltaSeconds: number,
    reducedMotion: boolean,
    worldX: number,
    worldY: number,
    viewW: number,
    viewH: number,
  ): void {
    if (viewW !== this.viewW || viewH !== this.viewH) {
      this.resize(viewW, viewH);
    }

    const dt = reducedMotion || deltaSeconds <= 0 ? 0 : Math.min(0.08, deltaSeconds);
    const speedScale = this.weather === 'storm_market' ? 1.9 : 1;
    this.elapsed += dt * speedScale;

    const halfW = this.viewW * 0.5;
    const halfH = this.viewH * 0.5;

    const skyScale = Math.min(0.82, Math.max(0.38, Math.min(viewW, viewH) / 1330));
    if (this.planet.visible) {
      this.planet.scale.set(skyScale);
      this.planet.position.set(
        viewW * 0.145 + (worldX - halfW) * 0.07,
        viewH * 0.24 + (worldY - halfH) * 0.06,
      );
    } else {
      this.whale.scale.set(skyScale * 0.92);
      this.whale.position.set(
        halfW + modWrap(-viewW * 0.39 + this.elapsed * 10 + (worldX - halfW) * 0.115, viewW + 520),
        viewH * 0.23 + (worldY - halfH) * 0.12 + 12 * Math.sin(this.elapsed * 0.35),
      );
      this.whale.rotation = Math.sin(this.elapsed * 0.27) * 0.045 - 0.06;
    }

    // 1. 中心星象仪极缓视差 + 双向自转
    this.astrolabeRoot.position.set(halfW + worldX * 0.1, halfH + worldY * 0.1);
    if (dt > 0) {
      this.astrolabeOuter.rotation += dt * 0.028 * speedScale;
      this.astrolabeInner.rotation -= dt * 0.042 * speedScale;
    }

    // 2. 远景柔光云海/星云（0.18× 视差 + 持续漂移）
    const farParallaxX = worldX * 0.18;
    const farParallaxY = worldY * 0.18;
    for (let i = 0; i < this.farPuffs.length; i += 1) {
      const p = this.farPuffs[i]!;
      if (dt > 0) {
        p.baseX += p.speedX * dt * speedScale;
      }
      const x = halfW + modWrap(p.baseX + farParallaxX, FAR_SPAN_X);
      const y =
        halfH +
        modWrap(p.baseY + farParallaxY, FAR_SPAN_Y) +
        Math.sin(this.elapsed * p.bobFreq + p.phase) * p.bobAmp;
      p.sprite.position.set(x, y);
    }

    // 3. 中景星尘/暖金浮尘（0.42× 视差 + 闪烁流动）
    const midParallaxX = worldX * 0.42;
    const midParallaxY = worldY * 0.42;
    const moteAlphaBoost = this.theme === 'astral' ? 1 : 0.72;
    for (let i = 0; i < this.motes.length; i += 1) {
      const m = this.motes[i]!;
      if (dt > 0) {
        m.baseX += m.speedX * dt * speedScale;
        m.baseY += m.speedY * dt * speedScale;
      }
      const x = halfW + modWrap(m.baseX + midParallaxX, MID_SPAN_X);
      const y = halfH + modWrap(m.baseY + midParallaxY, MID_SPAN_Y);
      m.sprite.position.set(x, y);
      const twinkle = reducedMotion
        ? 0.8
        : 0.45 + 0.55 * Math.sin(this.elapsed * m.twinkleFreq + m.phase);
      m.sprite.alpha = m.baseAlpha * twinkle * moteAlphaBoost;
    }

    // 4. 雷市偶现柔和天际微光（reducedMotion 下关闭）
    if (this.weather === 'storm_market' && !reducedMotion && dt > 0) {
      this.lightningCooldown -= dt;
      if (this.lightningCooldown <= 0) {
        this.lightningCooldown = 4.2 + ((Math.sin(this.elapsed * 3.7) + 1) * 2.4);
        this.lightningAlpha = 0.14;
      }
      if (this.lightningAlpha > 0) {
        this.lightningAlpha = Math.max(0, this.lightningAlpha - dt * 0.45);
        this.lightningGfx.clear();
        if (this.lightningAlpha > 0.004) {
          this.lightningGfx.rect(0, 0, this.viewW, this.viewH);
          this.lightningGfx.fill({ color: 0xcbe4ff, alpha: this.lightningAlpha });
        }
      }
    } else if (this.lightningAlpha > 0) {
      this.lightningAlpha = 0;
      this.lightningGfx.clear();
    }
  }

  dispose(): void {
    const celestial = [this.planet.texture, this.whale.texture, this.cloudTexture];
    this.container.destroy({ children: true, texture: false, textureSource: false });
    for (const tex of celestial) if (tex !== Texture.EMPTY) tex.destroy(true);
    if (this.astralSkyTex !== Texture.EMPTY) this.astralSkyTex.destroy(true);
    if (this.parchmentSkyTex !== Texture.EMPTY) this.parchmentSkyTex.destroy(true);
    if (this.softGlowTex !== Texture.EMPTY) this.softGlowTex.destroy(true);
    if (this.starSparkTex !== Texture.EMPTY) this.starSparkTex.destroy(true);
    this.farPuffs.length = 0;
    this.motes.length = 0;
  }
}
