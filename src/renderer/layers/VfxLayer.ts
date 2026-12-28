import {
  Container,
  Graphics,
  Particle,
  ParticleContainer,
  Text,
  TextStyle,
  Texture,
} from 'pixi.js';
import { isBuyableTerrain } from '../../config/entities.ts';
import type { MapDefinition, MapNode } from '../../config/mapArchipelagoV2.ts';
import { isNodeLockedByTileAction, type GameState } from '../../engine/state.ts';
import type { PropertyDisposalOverlayState, TargetingState } from '../../state/uiStore.ts';
import type { NodeId, PlayerId } from '../../types/ids.ts';
import type { JunctionHighlightMap } from '../boardVisualModel.ts';
import { computeMapTextResolution } from '../renderDirtyFlags.ts';

const SUCCESS_COLOR = 0x1f6e4a;
const GOLD_PRIMARY = 0xd4942a;
const DANGER_COLOR = 0xb52b24;
const CRYSTAL_COLOR = 0x286299;

export const DESKTOP_PARTICLE_BUDGET = 64;
export const MOBILE_PARTICLE_BUDGET = 32;

/**
 * 移动端粒子并发上限自动裁剪为桌面端 50%；减少动态模式下关闭粒子喷射。
 */
export function computeParticleBudget(isMobile: boolean, reducedMotion: boolean): number {
  if (reducedMotion) return 0;
  return isMobile ? MOBILE_PARTICLE_BUDGET : DESKTOP_PARTICLE_BUDGET;
}

interface PooledParticle {
  readonly particle: Particle;
  active: boolean;
  converge: boolean;
  targetX: number;
  targetY: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

function createSharedParticleTexture(): { readonly texture: Texture; readonly owned: boolean } {
  if (typeof document === 'undefined') {
    return { texture: Texture.WHITE, owned: false };
  }
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { texture: Texture.WHITE, owned: false };
  }
  ctx.clearRect(0, 0, 16, 16);
  ctx.beginPath();
  ctx.arc(8, 8, 5.5, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#3A2B1F';
  ctx.stroke();
  return { texture: Texture.from(canvas), owned: true };
}

interface PooledFloatingText {
  readonly label: Text;
  active: boolean;
  life: number;
  maxLife: number;
  vy: number;
}

interface AnimatedTargetRing {
  readonly gfx: Graphics;
  readonly phase: number;
  readonly baseAlpha: number;
}

interface AnimatedJunctionArrow {
  readonly gfx: Graphics;
  readonly baseX: number;
  readonly baseY: number;
  readonly ux: number;
  readonly uy: number;
  readonly phase: number;
  readonly baseAlpha: number;
}

const MAX_FLOATING_TEXTS = 16;

/**
 * Z-6 表现高亮与固定容量对象池动效层（热路径 update() 零分配、零日志）：
 * - S13 选目标合法格翡翠呼吸高亮环
 * - S11 多岔路分支动态方向箭头与目标呼吸脉冲环
 * - 固定容量金币瀑布/爆奖粒子池与等宽数字上浮飘字池
 */
export class VfxLayer {
  readonly container = new Container();
  private readonly overlayContainer = new Container();
  private readonly particleTexture: Texture;
  private readonly ownsParticleTexture: boolean;
  readonly particleHost: ParticleContainer<Particle>;
  private readonly floatingTextHost = new Container();
  private readonly particles: PooledParticle[] = [];
  private readonly floatingTexts: PooledFloatingText[] = [];
  private readonly animatedRings: AnimatedTargetRing[] = [];
  private readonly animatedArrows: AnimatedJunctionArrow[] = [];
  private highlightElapsed = 0;
  private readonly textStyle = new TextStyle({
    fontFamily: '"SF Mono", "Cascadia Mono", Consolas, ui-monospace, monospace',
    fontSize: 15,
    fontWeight: '700',
    fill: GOLD_PRIMARY,
    stroke: { color: 0x3a2b1f, width: 3 },
  });
  private readonly numberStyle = new TextStyle({
    fontFamily: 'system-ui, sans-serif',
    fontSize: 18,
    fontWeight: '800',
    fill: 0x241909,
  });
  private poolSeed = 1337;

  constructor() {
    this.container.label = 'VfxLayer';
    this.container.eventMode = 'none';
    this.overlayContainer.label = 'VfxHighlightOverlay';
    const created = createSharedParticleTexture();
    this.particleTexture = created.texture;
    this.ownsParticleTexture = created.owned;
    this.particleHost = new ParticleContainer<Particle>({
      texture: this.particleTexture,
      dynamicProperties: {
        position: true,
        vertex: true,
        color: true,
      },
    });
    this.particleHost.label = 'VfxParticleHost';
    this.floatingTextHost.label = 'VfxFloatingTextHost';
    this.container.addChild(this.overlayContainer, this.particleHost, this.floatingTextHost);
    this.initPools();
  }

  private initPools(): void {
    for (let i = 0; i < DESKTOP_PARTICLE_BUDGET; i += 1) {
      const particle = new Particle({
        texture: this.particleTexture,
        x: 0,
        y: 0,
        scaleX: 0,
        scaleY: 0,
        anchorX: 0.5,
        anchorY: 0.5,
        tint: 0xffffff,
        alpha: 0,
      });
      this.particleHost.addParticle(particle);
      this.particles.push({
        particle, active: false, converge: false, targetX: 0, targetY: 0,
        vx: 0, vy: 0, life: 0, maxLife: 0.7,
      });
    }

    const textResolution = computeMapTextResolution();
    for (let i = 0; i < MAX_FLOATING_TEXTS; i += 1) {
      const label = new Text({
        text: '',
        style: this.textStyle.clone(),
        resolution: textResolution,
      });
      label.anchor.set(0.5);
      label.visible = false;
      this.floatingTextHost.addChild(label);
      this.floatingTexts.push({ label, active: false, life: 0, maxLife: 0.9, vy: -42 });
    }
  }

  private nextRand(): number {
    // Lightweight deterministic LCG for visual particle spread only (never touches game RNG)
    this.poolSeed = (this.poolSeed * 1664525 + 1013904223) >>> 0;
    return this.poolSeed / 0x100000000;
  }

  spawnBurst(
    x: number,
    y: number,
    colorHex = GOLD_PRIMARY,
    requestedCount = 18,
    isMobile = false,
    reducedMotion = false,
  ): void {
    const budget = computeParticleBudget(isMobile, reducedMotion);
    if (budget <= 0) return;

    let activeCount = 0;
    for (let i = 0; i < this.particles.length; i += 1) {
      if (this.particles[i]!.active) activeCount += 1;
    }
    const available = Math.max(0, Math.min(requestedCount, budget - activeCount));
    let spawned = 0;

    for (let i = 0; i < this.particles.length && spawned < available; i += 1) {
      const p = this.particles[i]!;
      if (p.active) continue;
      const angle = this.nextRand() * Math.PI * 2;
      const speed = 55 + this.nextRand() * 115;
      const scale = 0.7 + this.nextRand() * 0.45;
      p.active = true;
      p.converge = false;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - 65;
      p.life = 0;
      p.maxLife = 0.55 + this.nextRand() * 0.35;
      p.particle.tint = colorHex;
      p.particle.x = x;
      p.particle.y = y;
      p.particle.scaleX = scale;
      p.particle.scaleY = scale;
      p.particle.alpha = 1;
      spawned += 1;
    }
  }

  // 与爆金币共用同一预算。每个未抵押领地只发出一枚，预留至少一半槽位用于港口爆发。
  convergeToHarbor(map: MapDefinition, state: GameState, playerId: PlayerId, isMobile: boolean, reduced: boolean) {
    const budget = computeParticleBudget(isMobile, reduced);
    const harbor = map.nodes.find(n => n.terrain === 'start');
    if (!harbor || budget === 0) return;
    const limit = Math.floor(budget / 2) - this.getActiveParticleCount();
    let slot = 0;
    let count = 0;
    for (const n of map.nodes) {
      if (count >= limit) break;
      const rt = state.nodes[n.id];
      if (rt?.ownerId !== playerId || rt.mortgaged || !isBuyableTerrain(rt.terrain)) continue;
      while (this.particles[slot]?.active) slot++;
      const p = this.particles[slot++]!;
      p.active = true;
      p.converge = true;
      p.life = 0;
      p.maxLife = 0.36 + (count % 5) * 0.03;
      p.targetX = harbor.x;
      p.targetY = harbor.y;
      p.vx = n.x - harbor.x;
      p.vy = n.y - harbor.y;
      p.particle.x = n.x;
      p.particle.y = n.y;
      p.particle.tint = count % 2 ? 0xffc453 : 0xffec88;
      p.particle.scaleX = p.particle.scaleY = 1.25;
      p.particle.alpha = 1;
      count++;
    }
  }

  spawnFloatingText(
    x: number,
    y: number,
    text: string,
    tone: 'gold' | 'danger' | 'success' | 'info',
    reducedMotion = false,
  ): void {
    let slot: PooledFloatingText | undefined;
    let oldestRatio = -1;
    for (let i = 0; i < this.floatingTexts.length; i += 1) {
      const item = this.floatingTexts[i]!;
      if (!item.active) {
        slot = item;
        break;
      }
      const ratio = item.maxLife > 0 ? item.life / item.maxLife : 1;
      if (ratio > oldestRatio) {
        oldestRatio = ratio;
        slot = item;
      }
    }
    if (!slot) return;
    slot.active = true;
    slot.life = 0;
    slot.maxLife = reducedMotion ? 0.45 : 0.95;
    slot.vy = reducedMotion ? -14 : -42;
    slot.label.text = text;
    slot.label.style.fill =
      tone === 'danger'
        ? DANGER_COLOR
        : tone === 'success'
          ? SUCCESS_COLOR
          : tone === 'info'
            ? CRYSTAL_COLOR
            : GOLD_PRIMARY;
    slot.label.position.set(x, y - 22);
    slot.label.alpha = 1;
    slot.label.visible = true;
  }

  clearActiveEffects(): void {
    for (let i = 0; i < this.particles.length; i += 1) {
      const p = this.particles[i]!;
      p.active = false;
      p.particle.alpha = 0;
      p.particle.scaleX = 0;
      p.particle.scaleY = 0;
    }
    for (let i = 0; i < this.floatingTexts.length; i += 1) {
      const f = this.floatingTexts[i]!;
      f.active = false;
      f.label.visible = false;
    }
  }

  update(deltaSeconds: number, reducedMotion = false): void {
    if (deltaSeconds <= 0) return;
    const dt = deltaSeconds > 0.08 ? 0.08 : deltaSeconds;

    for (let i = 0; i < this.particles.length; i += 1) {
      const p = this.particles[i]!;
      if (!p.active) continue;
      if (reducedMotion) {
        p.active = false;
        p.particle.alpha = 0;
        p.particle.scaleX = 0;
        p.particle.scaleY = 0;
        continue;
      }
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.particle.alpha = 0;
        p.particle.scaleX = 0;
        p.particle.scaleY = 0;
        continue;
      }
      if (p.converge) {
        const t = p.life / p.maxLife;
        const remain = (1 - t) ** 2;
        p.particle.x = p.targetX + p.vx * remain;
        p.particle.y = p.targetY + p.vy * remain - 70 * Math.sin(t * Math.PI);
        p.particle.scaleX = 0.45 + Math.abs(Math.cos(t * Math.PI * 3));
        continue;
      }
      p.vy += 260 * dt;
      p.particle.x += p.vx * dt;
      p.particle.y += p.vy * dt;
      p.particle.alpha = 1 - p.life / p.maxLife;
    }

    for (let i = 0; i < this.floatingTexts.length; i += 1) {
      const f = this.floatingTexts[i]!;
      if (!f.active) continue;
      f.life += dt;
      if (f.life >= f.maxLife) {
        f.active = false;
        f.label.visible = false;
        continue;
      }
      f.label.position.y += f.vy * dt;
      f.label.alpha = 1 - Math.max(0, (f.life - f.maxLife * 0.45) / (f.maxLife * 0.55));
    }

    if (this.animatedRings.length > 0 || this.animatedArrows.length > 0) {
      if (reducedMotion) {
        for (let i = 0; i < this.animatedRings.length; i += 1) {
          const item = this.animatedRings[i]!;
          item.gfx.scale.set(1);
          item.gfx.alpha = item.baseAlpha;
        }
        for (let i = 0; i < this.animatedArrows.length; i += 1) {
          const arrow = this.animatedArrows[i]!;
          arrow.gfx.position.set(arrow.baseX, arrow.baseY);
          arrow.gfx.scale.set(1);
          arrow.gfx.alpha = arrow.baseAlpha;
        }
      } else {
        this.highlightElapsed += dt;
        for (let i = 0; i < this.animatedRings.length; i += 1) {
          const item = this.animatedRings[i]!;
          const wave = Math.sin(this.highlightElapsed * 4.4 + item.phase);
          item.gfx.scale.set(1 + wave * 0.085);
          item.gfx.alpha = item.baseAlpha * (0.76 + wave * 0.24);
        }
        for (let i = 0; i < this.animatedArrows.length; i += 1) {
          const arrow = this.animatedArrows[i]!;
          const nudge = Math.sin(this.highlightElapsed * 5.2 + arrow.phase) * 5.5;
          const pulse = 1 + Math.sin(this.highlightElapsed * 5.2 + arrow.phase) * 0.08;
          arrow.gfx.position.set(arrow.baseX + arrow.ux * nudge, arrow.baseY + arrow.uy * nudge);
          arrow.gfx.scale.set(pulse);
          arrow.gfx.alpha = arrow.baseAlpha;
        }
      }
    }
  }

  renderHighlights(
    map: MapDefinition,
    nodeLookup: ReadonlyMap<NodeId, MapNode>,
    targetingState: TargetingState | null,
    junctionMap: JunctionHighlightMap | null,
    hoveredJunctionOptionIndex: number | null,
    state?: GameState,
    debtDisposalOverlay: PropertyDisposalOverlayState | null = null,
    viewerPlayerId: PlayerId = 'human',
  ): void {
    this.animatedRings.length = 0;
    this.animatedArrows.length = 0;
    const removed = this.overlayContainer.removeChildren();
    for (const child of removed) {
      child.destroy({ children: true, texture: false, textureSource: false });
    }

    const gfx = new Graphics();
    let hasDraw = false;

    if (debtDisposalOverlay && state) {
      for (const node of map.nodes) {
        const rt = state.nodes[node.id];
        if (
          !rt ||
          rt.ownerId !== viewerPlayerId ||
          !isBuyableTerrain(rt.terrain) ||
          isNodeLockedByTileAction(state, node.id)
        ) {
          continue;
        }
        hasDraw = true;
        const isFocused = debtDisposalOverlay.focusedNodeId === node.id;
        const ringColor = rt.mortgaged ? CRYSTAL_COLOR : SUCCESS_COLOR;
        const r = 29;
        gfx.circle(node.x, node.y, r);
        gfx.stroke({ color: ringColor, width: isFocused ? 4.2 : 3.2, alpha: 0.95 });
        gfx.circle(node.x, node.y, r + 5.5);
        gfx.stroke({ color: ringColor, width: isFocused ? 2.4 : 1.5, alpha: isFocused ? 0.72 : 0.44 });
      }
    } else if (targetingState) {
      let targetIdx = 0;
      for (const node of map.nodes) {
        if (targetingState.preview[node.id]?.valid) {
          const r = node.terrain === 'start' ? 35 : 29;
          const ring = new Graphics();
          ring.position.set(node.x, node.y);
          ring.circle(0, 0, r);
          ring.stroke({ color: SUCCESS_COLOR, width: 3.4, alpha: 0.95 });
          ring.circle(0, 0, r + 5.5);
          ring.stroke({ color: GOLD_PRIMARY, width: 1.8, alpha: 0.65 });
          this.overlayContainer.addChild(ring);
          this.animatedRings.push({ gfx: ring, phase: targetIdx * 0.45, baseAlpha: 1 });
          targetIdx += 1;
        }
      }
    }

    // 2. S11 多岔路分支：动态方向箭头沿航线律动 + 首步目标呼吸脉冲环
    if (junctionMap) {
      const originNode = nodeLookup.get(junctionMap.originNodeId);

      for (const branch of junctionMap.branches) {
        const isFocused =
          hoveredJunctionOptionIndex === null ||
          hoveredJunctionOptionIndex === branch.optionIndex;
        const alphaScale = isFocused ? 1 : 0.35;
        const firstNode = nodeLookup.get(branch.firstStepNodeId);

        if (originNode && firstNode) {
          hasDraw = true;
          const dx = firstNode.x - originNode.x;
          const dy = firstNode.y - originNode.y;
          const dist = Math.hypot(dx, dy) || 1;
          const ux = dx / dist;
          const uy = dy / dist;
          const startX = originNode.x + ux * 28;
          const startY = originNode.y + uy * 28;
          const endX = firstNode.x - ux * 31;
          const endY = firstNode.y - uy * 31;

          // 清爽单段引导线
          gfx.moveTo(startX, startY).lineTo(endX, endY);
          gfx.stroke({
            color: GOLD_PRIMARY,
            width: isFocused ? 5.5 : 3.5,
            alpha: 0.9 * alphaScale,
            cap: 'round',
          });

          // 独立动态方向箭头（沿航线往复轻推）
          const arrowLen = 14;
          const arrowWidth = 9;
          const px = -uy;
          const py = ux;
          const arrowGfx = new Graphics();
          arrowGfx.position.set(endX, endY);
          arrowGfx.poly(
            [
              0,
              0,
              -ux * arrowLen + px * arrowWidth,
              -uy * arrowLen + py * arrowWidth,
              -ux * arrowLen - px * arrowWidth,
              -uy * arrowLen - py * arrowWidth,
            ],
            true,
          );
          arrowGfx.fill({ color: SUCCESS_COLOR, alpha: 0.98 });
          arrowGfx.stroke({ color: 0x3a2b1f, width: 1.6, alpha: 0.92 });
          arrowGfx.alpha = alphaScale;
          this.overlayContainer.addChild(arrowGfx);
          this.animatedArrows.push({
            gfx: arrowGfx,
            baseX: endX,
            baseY: endY,
            ux,
            uy,
            phase: branch.optionIndex * 0.7,
            baseAlpha: alphaScale,
          });

          // 首步可点击目标节点呼吸翡翠金双环
          const targetRing = new Graphics();
          targetRing.position.set(firstNode.x, firstNode.y);
          targetRing.circle(0, 0, 28);
          targetRing.stroke({ color: SUCCESS_COLOR, width: 3.6, alpha: 0.96 });
          targetRing.circle(0, 0, 34);
          targetRing.stroke({ color: GOLD_PRIMARY, width: 2.2, alpha: 0.85 });
          targetRing.alpha = alphaScale;
          this.overlayContainer.addChild(targetRing);
          // 序号与下方方向键一一对应，单独绘制，避免跟随呼吸环缩放。
          const badge = new Container();
          badge.position.set(firstNode.x - 22, firstNode.y - 23);
          badge.addChild(new Graphics().circle(0, 0, 13).fill(0xffcf6a).stroke({ color: 0x342612, width: 2 }));
          const number = new Text({
            text: String(branch.optionIndex + 1),
            style: this.numberStyle,
            resolution: computeMapTextResolution(),
          });
          number.anchor.set(0.5);
          badge.addChild(number);
          badge.alpha = isFocused ? 1 : 0.75;
          this.overlayContainer.addChild(badge);
          this.animatedRings.push({
            gfx: targetRing,
            phase: branch.optionIndex * 0.7,
            baseAlpha: alphaScale,
          });
        }
      }
    }

    if (hasDraw) {
      this.overlayContainer.addChildAt(gfx, 0);
    } else {
      gfx.destroy();
    }
  }

  getActiveParticleCount(): number {
    let count = 0;
    for (let i = 0; i < this.particles.length; i += 1) {
      if (this.particles[i]?.active) count += 1;
    }
    return count;
  }

  getActiveFloatingTextCount(): number {
    let count = 0;
    for (let i = 0; i < this.floatingTexts.length; i += 1) {
      if (this.floatingTexts[i]?.active) count += 1;
    }
    return count;
  }

  dispose(): void {
    this.animatedRings.length = 0;
    this.animatedArrows.length = 0;
    this.container.destroy({ children: true, texture: false, textureSource: false });
    if (this.ownsParticleTexture && this.particleTexture !== Texture.EMPTY) {
      this.particleTexture.destroy(true);
    }
    this.particles.length = 0;
    this.floatingTexts.length = 0;
  }
}
