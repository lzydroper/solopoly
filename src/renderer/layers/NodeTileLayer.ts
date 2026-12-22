import { Container, Graphics, Sprite, Text, TextStyle, Texture } from 'pixi.js';
import {
  getBuildingIconId,
  getPlayerCrestIconId,
  getTerrainIconId,
  type AtlasIconId,
} from '../../assets/svg/index.ts';
import { getPlayerColorHex } from '../../config/aiProfiles.ts';
import { CAMERA_ZOOM_MAX } from '../../config/constants.ts';
import type { MapNode } from '../../config/mapArchipelagoV2.ts';
import type { GameConfig, GameState } from '../../engine/state.ts';
import type { BoardTheme, TargetingState } from '../../state/uiStore.ts';
import type { IslandId, NodeId } from '../../types/ids.ts';
import { evaluateDangerToll } from '../../engine/economy.ts';
import type { TextureAtlasCache } from '../TextureAtlasCache.ts';

function computeMapTextResolution(): number {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  return Math.min(4, Math.max(3, Math.ceil(dpr * CAMERA_ZOOM_MAX)));
}

interface AnimatedTerritoryAura {
  readonly outerGlow: Graphics;
  readonly orbitRing: Graphics;
  readonly phase: number;
  readonly isAstral: boolean;
  readonly spinSpeed: number;
}

const ISLAND_COLORS: Readonly<Record<IslandId, number>> = {
  harbor: 0xe8dfc8,
  glacier: 0xcbe3ee,
  peninsula: 0xf3dfb2,
  lava: 0xefc9ba,
  reef: 0xcbe0ce,
  peak: 0xded2e8,
};

const SURFACE_CLOUD = 0xfffdf7;
const MORTGAGE_TINT = 0xd9c5a0;
const INK_PRIMARY = 0x3a2b1f;
const GOLD_PRIMARY = 0xd4942a;
const DANGER_COLOR = 0xb52b24;
const WARNING_SOFT = 0xf9e6c4;
const WARNING_COLOR = 0x945105;
const SUCCESS_COLOR = 0x1f6e4a;

export interface NodeTileInteractionHandlers {
  readonly onNodeTap: (nodeId: NodeId) => void;
  readonly onNodeHoverStart: (nodeId: NodeId, clientX: number, clientY: number) => void;
  readonly onNodeHoverEnd: (nodeId: NodeId) => void;
  readonly wasDragGesture: () => boolean;
}

/**
 * Z-2 64–72 格节点地块层：
 * - 手绘纸片暖影底板 + 居中地形/建筑缓存 Sprite
 * - 归属玩家色边 + 色盲安全纹章角标
 * - 常驻状态微标（★/MAX、⏳、🔒抵押斜纹、路障归属标、猜拳机器人奖池牌）
 * - 高危敌方过路费朱红双环与常驻红底反白等宽过路费标价牌
 */
export class NodeTileLayer {
  readonly container = new Container();
  private readonly animatedAuras: AnimatedTerritoryAura[] = [];
  private elapsed = 0;
  private wasReducedMotion = false;

  private readonly labelStyle = new TextStyle({
    fontFamily: '"PingFang SC", "Microsoft YaHei", sans-serif',
    fontSize: 11,
    fill: INK_PRIMARY,
    fontWeight: '600',
    stroke: { color: 0xfffdf7, width: 2.5 },
  });

  private readonly astralLabelStyle = new TextStyle({
    fontFamily: '"PingFang SC", "Microsoft YaHei", sans-serif',
    fontSize: 11,
    fill: 0xe6edf8,
    fontWeight: '600',
    stroke: { color: 0x070b18, width: 3 },
  });

  private readonly numericWhiteStyle = new TextStyle({
    fontFamily: '"SF Mono", "Cascadia Mono", Consolas, ui-monospace, monospace',
    fontSize: 10,
    fill: SURFACE_CLOUD,
    fontWeight: '700',
  });

  private readonly numericWarningStyle = new TextStyle({
    fontFamily: '"SF Mono", "Cascadia Mono", Consolas, ui-monospace, monospace',
    fontSize: 10,
    fill: WARNING_COLOR,
    fontWeight: '700',
  });

  private readonly levelBadgeStyle = new TextStyle({
    fontFamily: '"SF Mono", "Cascadia Mono", Consolas, ui-monospace, monospace',
    fontSize: 9,
    fill: INK_PRIMARY,
    fontWeight: '700',
  });

  constructor() {
    this.container.label = 'NodeTileLayer';
  }

  render(
    config: GameConfig,
    state: GameState,
    selectedNodeId: NodeId | null,
    targetingState: TargetingState | null,
    textureCache: TextureAtlasCache,
    handlers: NodeTileInteractionHandlers,
    theme: BoardTheme = 'parchment',
  ): void {
    this.animatedAuras.length = 0;
    const removed = this.container.removeChildren();
    for (const child of removed) {
      child.destroy({ children: true, texture: false, textureSource: false });
    }
    const textResolution = computeMapTextResolution();

    for (const node of config.map.nodes) {
      this.renderNode(
        node,
        config,
        state,
        selectedNodeId,
        targetingState,
        textureCache,
        handlers,
        theme,
        textResolution,
      );
    }
  }

  /**
   * 驱动领主势力光晕呼吸与星象轨道环慢速自转（热路径零分配，减少动态模式下自动静止复位）。
   */
  update(deltaSeconds: number, reducedMotion: boolean): void {
    const count = this.animatedAuras.length;
    if (count === 0) {
      this.wasReducedMotion = reducedMotion;
      return;
    }
    if (reducedMotion) {
      if (!this.wasReducedMotion) {
        for (let i = 0; i < count; i += 1) {
          const item = this.animatedAuras[i]!;
          item.outerGlow.scale.set(1);
          item.outerGlow.alpha = 1;
          item.orbitRing.scale.set(1);
          item.orbitRing.rotation = 0;
          item.orbitRing.alpha = 1;
        }
        this.wasReducedMotion = true;
      }
      return;
    }
    this.wasReducedMotion = false;
    if (deltaSeconds <= 0) {
      return;
    }
    const dt = deltaSeconds > 0.08 ? 0.08 : deltaSeconds;
    this.elapsed += dt;

    for (let i = 0; i < count; i += 1) {
      const item = this.animatedAuras[i]!;
      const wave = Math.sin(this.elapsed * 1.65 + item.phase);
      const ringWave = Math.sin(this.elapsed * 1.2 + item.phase + 1.1);
      item.outerGlow.scale.set(1 + wave * 0.055);
      item.outerGlow.alpha = 0.86 + wave * 0.2;
      if (item.isAstral) {
        item.orbitRing.rotation += dt * item.spinSpeed;
        item.orbitRing.alpha = 0.8 + ringWave * 0.22;
      } else {
        item.orbitRing.scale.set(1 + ringWave * 0.045);
        item.orbitRing.alpha = 0.78 + ringWave * 0.24;
      }
    }
  }

  private createSprite(
    textureCache: TextureAtlasCache,
    iconId: AtlasIconId,
    size: number,
  ): Sprite | null {
    const tex = textureCache.get(iconId);
    if (tex === Texture.EMPTY) return null;
    const sprite = new Sprite(tex);
    sprite.anchor.set(0.5);
    sprite.width = size;
    sprite.height = size;
    return sprite;
  }

  private renderNode(
    node: MapNode,
    config: GameConfig,
    state: GameState,
    selectedNodeId: NodeId | null,
    targetingState: TargetingState | null,
    textureCache: TextureAtlasCache,
    handlers: NodeTileInteractionHandlers,
    theme: BoardTheme,
    textResolution: number,
  ): void {
    const isAstral = theme === 'astral';
    const runtime = state.nodes[node.id];
    const nodeContainer = new Container();
    nodeContainer.position.set(node.x, node.y);

    const targetEval = targetingState ? targetingState.preview[node.id] : undefined;
    const isValidTarget = targetEval?.valid === true;
    const isFoggedSecret = node.isSecret && !(runtime?.secretDiscovered ?? false);

    nodeContainer.eventMode = 'static';
    nodeContainer.cursor = targetingState ? (isValidTarget ? 'pointer' : 'not-allowed') : 'pointer';

    if (targetingState && !isValidTarget) {
      nodeContainer.alpha = 0.36;
    }

    nodeContainer.on('pointertap', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (handlers.wasDragGesture()) return;
      handlers.onNodeTap(node.id);
    });

    nodeContainer.on('pointerover', (event) => {
      if (event.pointerType !== 'mouse') return;
      handlers.onNodeHoverStart(node.id, event.clientX, event.clientY);
    });

    nodeContainer.on('pointerout', (event) => {
      if (event.pointerType !== 'mouse') return;
      handlers.onNodeHoverEnd(node.id);
    });

    const radius = node.terrain === 'start' ? 28 : node.terrain === 'checkpoint' ? 25 : 22;
    const danger = evaluateDangerToll(state, node.id, config);
    const ownerColor =
      runtime?.ownerId !== null && runtime?.ownerId !== undefined
        ? getPlayerColorHex(runtime.ownerId)
        : null;
    const gfx = new Graphics();

    // 1. 底层「势力光晕 / 水彩晕染盘」（拆出独立动效节点：呼吸光晕 + 缓慢旋转星象轨道环）
    if (ownerColor !== null) {
      if (runtime?.mortgaged) {
        gfx.circle(0, 0, radius + 7);
        gfx.fill({ color: ownerColor, alpha: 0.1 });
      } else {
        const outerGlow = new Graphics();
        outerGlow.circle(0, 0, radius + 14.5);
        outerGlow.fill({ color: ownerColor, alpha: isAstral ? 0.17 : 0.2 });
        outerGlow.circle(0, 0, radius + 8);
        outerGlow.fill({ color: ownerColor, alpha: isAstral ? 0.25 : 0.27 });
        nodeContainer.addChild(outerGlow);

        const orbitRing = new Graphics();
        if (isAstral) {
          // 星海主题：12 段精致领主色星象虚线轨道环（缓慢匀速自转）
          const orbitR = radius + 11.5;
          const segments = 12;
          const arcSpan = (Math.PI * 2) / segments;
          for (let i = 0; i < segments; i += 1) {
            const startAng = i * arcSpan;
            const endAng = startAng + arcSpan * 0.56;
            orbitRing.moveTo(Math.cos(startAng) * orbitR, Math.sin(startAng) * orbitR);
            orbitRing.arc(0, 0, orbitR, startAng, endAng);
          }
          orbitRing.stroke({ color: ownerColor, width: 1.35, alpha: 0.66, cap: 'round' });
        } else {
          // 羊皮纸主题：手绘水彩细外圈（呼吸轻扩）
          orbitRing.circle(0, 0, radius + 10.5);
          orbitRing.stroke({ color: ownerColor, width: 1.3, alpha: 0.48 });
        }
        nodeContainer.addChild(orbitRing);

        const phase = node.x * 0.013 + node.y * 0.017;
        const direction = (Math.round(node.x + node.y) & 1) === 0 ? 1 : -1;
        const baseSpin = runtime && runtime.level >= 4 ? 0.34 : 0.18;
        this.animatedAuras.push({
          outerGlow,
          orbitRing,
          phase,
          isAstral,
          spinSpeed: baseSpin * direction,
        });
      }
    }

    // 纸片接触暖影 / 星海柔晕
    if (isAstral) {
      gfx.circle(0, 2, radius + 3);
      gfx.fill({ color: 0x040712, alpha: 0.48 });
    } else {
      gfx.circle(2, 3, radius);
      gfx.fill({ color: INK_PRIMARY, alpha: 0.14 });
    }

    // 2. 节点基底 + 有主地块领主色轻着色 + 中心建筑干净衬底
    const baseFill = runtime?.mortgaged
      ? isAstral
        ? 0x262e42
        : MORTGAGE_TINT
      : isAstral
        ? runtime?.ownerId
          ? 0x16223d
          : 0x152039
        : runtime?.ownerId
          ? SURFACE_CLOUD
          : ISLAND_COLORS[node.islandId];
    gfx.circle(0, 0, radius);
    gfx.fill({ color: baseFill, alpha: isAstral ? 0.96 : 0.98 });

    if (ownerColor !== null && !runtime?.mortgaged) {
      // 柔和领主色调底色，避免高饱和塑料感同时极大提升归属辨识度
      gfx.circle(0, 0, radius - 1);
      gfx.fill({ color: ownerColor, alpha: isAstral ? 0.3 : 0.22 });
      // 中心干净衬底，保证建筑手绘线条锐利清晰
      gfx.circle(0, 0, radius * 0.64);
      gfx.fill({ color: isAstral ? 0x0d1529 : SURFACE_CLOUD, alpha: isAstral ? 0.76 : 0.82 });
    }

    // 抵押斜纹蒙层
    if (runtime?.mortgaged) {
      for (let offset = -12; offset <= 12; offset += 8) {
        gfx.moveTo(offset - 8, -10).lineTo(offset + 8, 10);
      }
      gfx.stroke({ color: isAstral ? 0x8ea0c0 : INK_PRIMARY, width: 1.2, alpha: 0.25 });
    }

    // 3. 主描边（高危警报与归属色解耦：外环永久保留领主识别色，不再被大红圈吞掉）
    const strokeColor = isValidTarget
      ? isAstral
        ? 0x45c98e
        : SUCCESS_COLOR
      : selectedNodeId === node.id
        ? isAstral
          ? 0xf7cc66
          : GOLD_PRIMARY
        : ownerColor !== null
          ? ownerColor
          : node.isChokepoint
            ? isAstral
              ? 0xe0a238
              : WARNING_COLOR
            : isAstral
              ? 0x5d76a6
              : 0x6f5a44;
    const strokeWidth = isValidTarget
      ? 4.5
      : selectedNodeId === node.id
        ? 4.2
        : ownerColor !== null
          ? 4.2
          : 1.8;

    gfx.circle(0, 0, radius);
    gfx.stroke({
      color: strokeColor,
      width: strokeWidth,
      alpha: ownerColor || selectedNodeId === node.id || isValidTarget ? 1 : 0.78,
    });

    // 有主地块增加精致内衬高亮环，让领主色环更立体
    if (ownerColor !== null && !runtime?.mortgaged && selectedNodeId !== node.id && !isValidTarget) {
      gfx.circle(0, 0, radius - 2.6);
      gfx.stroke({
        color: isAstral ? SURFACE_CLOUD : INK_PRIMARY,
        width: 1,
        alpha: isAstral ? 0.35 : 0.24,
      });
    }

    // 选中态外圈柔和光环
    if (selectedNodeId === node.id) {
      gfx.circle(0, 0, radius + 5.5);
      gfx.stroke({ color: isAstral ? 0xf7cc66 : GOLD_PRIMARY, width: 2.2, alpha: 0.72 });
    }

    // 4. 高危过路费警戒与领主色解耦：四角朱红警示刻度弧（不覆盖领主色主环）
    if (danger.isDanger) {
      const warnR = radius + 6.5;
      const dangerStroke = isAstral ? 0xf05a54 : DANGER_COLOR;
      const cornerAngles = [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75];
      for (const centerAng of cornerAngles) {
        const startA = centerAng - 0.24;
        const endA = centerAng + 0.24;
        gfx.moveTo(Math.cos(startA) * warnR, Math.sin(startA) * warnR);
        gfx.arc(0, 0, warnR, startA, endA);
      }
      gfx.stroke({ color: dangerStroke, width: 2.6, alpha: 0.94, cap: 'round' });
    }

    nodeContainer.addChild(gfx);

    // 居中地形/建筑手绘矢量 Sprite（未勘探秘境由 FogSecretLayer 遮罩，不绘制真实地貌图标防泄密）
    if (!isFoggedSecret) {
      const effectiveTerrain = runtime?.terrain ?? node.terrain;
      const centerIconId: AtlasIconId =
        runtime && runtime.level > 0
          ? (getBuildingIconId(runtime.level, runtime.evolution) ??
              getTerrainIconId(effectiveTerrain))
          : getTerrainIconId(effectiveTerrain);
      const centerSprite = this.createSprite(textureCache, centerIconId, radius * 1.18);
      if (centerSprite) {
        nodeContainer.addChild(centerSprite);
      }
    }

    // 归属玩家色盲安全实体纹章盾徽（左上角探出，带领主色圆盾底与清晰描边）
    if (runtime?.ownerId && ownerColor !== null) {
      const crestX = -radius * 0.78;
      const crestY = -radius * 0.78;
      const shieldBg = new Graphics();
      shieldBg.circle(crestX, crestY, 10.5);
      shieldBg.fill({ color: ownerColor, alpha: 0.98 });
      shieldBg.stroke({
        color: isAstral ? 0x0b1224 : SURFACE_CLOUD,
        width: 2.2,
      });
      shieldBg.circle(crestX, crestY, 11.4);
      shieldBg.stroke({
        color: isAstral ? SURFACE_CLOUD : INK_PRIMARY,
        width: 0.9,
        alpha: isAstral ? 0.48 : 0.4,
      });
      nodeContainer.addChild(shieldBg);

      const crestSprite = this.createSprite(
        textureCache,
        getPlayerCrestIconId(runtime.ownerId),
        15,
      );
      if (crestSprite) {
        crestSprite.position.set(crestX, crestY);
        nodeContainer.addChild(crestSprite);
      }
    }

    // 等级微标（★L1-L3 / MAX，右下角染领主识别色底 + 反白粗体，强化归属锚点）
    if (runtime && runtime.level > 0) {
      const levelBg = new Graphics();
      const isMax = runtime.level >= 4;
      const badgeW = isMax ? 36 : 28;
      const bx = radius * 0.08;
      const by = radius * 0.34;
      const badgeFill = ownerColor !== null ? ownerColor : isMax ? GOLD_PRIMARY : SURFACE_CLOUD;
      const badgeStroke = isMax
        ? isAstral
          ? 0xf7cc66
          : GOLD_PRIMARY
        : SURFACE_CLOUD;
      levelBg.roundRect(bx, by, badgeW, 15, 5);
      levelBg.fill({ color: badgeFill, alpha: 0.98 });
      levelBg.stroke({ color: badgeStroke, width: isMax ? 1.8 : 1.4 });
      nodeContainer.addChild(levelBg);

      const badgeSprite = this.createSprite(textureCache, isMax ? 'badge_max' : 'badge_star', 10);
      if (badgeSprite) {
        badgeSprite.position.set(bx + 7, by + 7.5);
        nodeContainer.addChild(badgeSprite);
      }

      const levelText = new Text({
        text: isMax ? 'MAX' : `L${runtime.level}`,
        style: ownerColor !== null ? this.numericWhiteStyle : this.levelBadgeStyle,
        resolution: textResolution,
      });
      levelText.anchor.set(0.5);
      levelText.position.set(
        bx + (badgeSprite ? 12 : 0) + (badgeW - (badgeSprite ? 12 : 0)) / 2,
        by + 7.5,
      );
      nodeContainer.addChild(levelText);
    }

    // 已抵押锁徽（左下角）
    if (runtime?.mortgaged) {
      const lockSprite = this.createSprite(textureCache, 'badge_mortgage', 15);
      if (lockSprite) {
        lockSprite.position.set(-radius * 0.68, radius * 0.62);
        nodeContainer.addChild(lockSprite);
      }
    } else if (runtime && runtime.cooldownRemaining > 0) {
      // 设施冷却沙漏徽
      const cdSprite = this.createSprite(textureCache, 'badge_cooldown', 15);
      if (cdSprite) {
        cdSprite.position.set(radius * 0.68, radius * 0.62);
        nodeContainer.addChild(cdSprite);
      }
    }

    // 绝对路障归属标（左侧）
    if (runtime && runtime.barricadeOwnerId !== null) {
      const barBg = new Graphics();
      barBg.roundRect(-radius - 10, -8, 18, 16, 4);
      barBg.fill({ color: getPlayerColorHex(runtime.barricadeOwnerId) });
      barBg.stroke({ color: SURFACE_CLOUD, width: 1.4 });
      nodeContainer.addChild(barBg);

      const barSprite = this.createSprite(textureCache, 'badge_barricade', 13);
      if (barSprite) {
        barSprite.position.set(-radius - 1, 0);
        nodeContainer.addChild(barSprite);
      }
    }

    // 自动猜拳机器人图标及实时累计过路费奖池金徽（右上角，DESIGN.md: warning-soft 底 + warning 描边 + 等宽数字）
    if (runtime && runtime.rpsRobotPool !== null) {
      const poolStr = `${runtime.rpsRobotPool}`;
      const pillW = Math.max(34, poolStr.length * 7 + 18);
      const pillBg = new Graphics();
      pillBg.roundRect(radius * 0.35, -radius - 10, pillW, 16, 4);
      pillBg.fill({ color: WARNING_SOFT });
      pillBg.stroke({ color: WARNING_COLOR, width: 1.5 });
      nodeContainer.addChild(pillBg);

      const robotSprite = this.createSprite(textureCache, 'item_rps_robot', 13);
      if (robotSprite) {
        robotSprite.position.set(radius * 0.35 + 8, -radius - 2);
        nodeContainer.addChild(robotSprite);
      }
      const poolText = new Text({
        text: poolStr,
        style: this.numericWarningStyle,
        resolution: textResolution,
      });
      poolText.anchor.set(0.5);
      poolText.position.set(radius * 0.35 + 16 + (pillW - 16) / 2, -radius - 2);
      nodeContainer.addChild(poolText);
    }

    // 高危敌地常驻过路费红底反白等宽标价牌（顶部居中偏上，带醒目外晕与白边）
    if (danger.isDanger) {
      const tollStr = `${danger.tollAmount}`;
      const tagW = Math.max(42, tollStr.length * 7.2 + 18);
      const tagBg = new Graphics();
      tagBg.roundRect(-tagW / 2 - 2, -radius - 26, tagW + 4, 20, 6);
      tagBg.fill({ color: isAstral ? 0xf05a54 : DANGER_COLOR, alpha: 0.28 });
      tagBg.roundRect(-tagW / 2, -radius - 24, tagW, 16, 4);
      tagBg.fill({ color: DANGER_COLOR });
      tagBg.stroke({ color: SURFACE_CLOUD, width: 1.5 });
      nodeContainer.addChild(tagBg);

      const warnSprite = this.createSprite(textureCache, 'badge_danger_toll', 12);
      if (warnSprite) {
        warnSprite.position.set(-tagW / 2 + 8, -radius - 16);
        nodeContainer.addChild(warnSprite);
      }
      const tollText = new Text({
        text: tollStr,
        style: this.numericWhiteStyle,
        resolution: textResolution,
      });
      tollText.anchor.set(0.5);
      tollText.position.set(5, -radius - 16);
      nodeContainer.addChild(tollText);
    }

    // 节点名称（未勘探秘境隐藏真实名称，防雾中泄密；高倍光栅化分辨率确保放大至 2.0× 依然锐利）
    const label = new Text({
      text: isFoggedSecret ? '未勘探秘境' : node.name,
      style: isAstral ? this.astralLabelStyle : this.labelStyle,
      resolution: textResolution,
    });
    label.anchor.set(0.5, 0);
    label.position.set(0, radius + 5);
    nodeContainer.addChild(label);

    this.container.addChild(nodeContainer);
  }

  dispose(): void {
    this.animatedAuras.length = 0;
    this.container.destroy({ children: true, texture: false, textureSource: false });
  }
}
