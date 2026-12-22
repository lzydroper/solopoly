import { Container, Graphics, Sprite, Text, TextStyle, Texture } from 'pixi.js';
import {
  getBuildingIconId,
  getPlayerCrestIconId,
  getTerrainIconId,
  type AtlasIconId,
} from '../../assets/svg/index.ts';
import { getPlayerColorHex } from '../../config/aiProfiles.ts';
import type { MapNode } from '../../config/mapArchipelagoV2.ts';
import type { GameConfig, GameState } from '../../engine/state.ts';
import type { BoardTheme, TargetingState } from '../../state/uiStore.ts';
import type { IslandId, NodeId } from '../../types/ids.ts';
import { evaluateDangerToll } from '../../engine/economy.ts';
import type { TextureAtlasCache } from '../TextureAtlasCache.ts';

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
    const removed = this.container.removeChildren();
    for (const child of removed) {
      child.destroy({ children: true, texture: false, textureSource: false });
    }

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
      );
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
    const gfx = new Graphics();

    // 纸片接触暖影 / 星海柔晕
    if (isAstral) {
      gfx.circle(0, 2, radius + 3);
      gfx.fill({ color: 0x040712, alpha: 0.48 });
    } else {
      gfx.circle(2, 3, radius);
      gfx.fill({ color: INK_PRIMARY, alpha: 0.14 });
    }

    // 节点基底：星海主题用深蓝玻璃底（高辨识），羊皮纸主题用柔象牙/岛屿浅底
    const baseFill = runtime?.mortgaged
      ? isAstral
        ? 0x262e42
        : MORTGAGE_TINT
      : isAstral
        ? runtime?.ownerId
          ? 0x202d4a
          : 0x152039
        : runtime?.ownerId
          ? SURFACE_CLOUD
          : ISLAND_COLORS[node.islandId];
    gfx.circle(0, 0, radius);
    gfx.fill({ color: baseFill, alpha: isAstral ? 0.94 : 0.98 });

    // 抵押斜纹蒙层
    if (runtime?.mortgaged) {
      for (let offset = -12; offset <= 12; offset += 8) {
        gfx.moveTo(offset - 8, -10).lineTo(offset + 8, 10);
      }
      gfx.stroke({ color: isAstral ? 0x8ea0c0 : INK_PRIMARY, width: 1.2, alpha: 0.25 });
    }

    // 主描边：选目标合法 > 选中 > 高危 > 归属玩家色 > 咽喉 > 柔和默认边（降噪让领地/棋子跳出来）
    const ownerColor =
      runtime?.ownerId !== null && runtime?.ownerId !== undefined
        ? getPlayerColorHex(runtime.ownerId)
        : null;
    const strokeColor = isValidTarget
      ? isAstral
        ? 0x45c98e
        : SUCCESS_COLOR
      : selectedNodeId === node.id
        ? isAstral
          ? 0xf7cc66
          : GOLD_PRIMARY
        : danger.isDanger
          ? isAstral
            ? 0xf05a54
            : DANGER_COLOR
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
        ? 4
        : danger.isDanger
          ? 3.2
          : ownerColor !== null
            ? 3.2
            : 1.8;

    gfx.circle(0, 0, radius);
    gfx.stroke({ color: strokeColor, width: strokeWidth, alpha: ownerColor || selectedNodeId === node.id || isValidTarget || danger.isDanger ? 0.98 : 0.78 });

    // 选中态外圈柔和光环
    if (selectedNodeId === node.id) {
      gfx.circle(0, 0, radius + 5);
      gfx.stroke({ color: isAstral ? 0xf7cc66 : GOLD_PRIMARY, width: 2, alpha: 0.65 });
    }

    // 高危敌方过路费朱红双环警戒（DESIGN.md: #B52B24）
    if (danger.isDanger) {
      gfx.circle(0, 0, radius + 5);
      gfx.stroke({ color: DANGER_COLOR, width: 2.4, alpha: 0.92 });
      gfx.circle(0, 0, radius + 8.5);
      gfx.stroke({ color: DANGER_COLOR, width: 1.2, alpha: 0.45 });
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

    // 归属玩家色盲安全纹章角标（左上角）
    if (runtime?.ownerId) {
      const crestSprite = this.createSprite(
        textureCache,
        getPlayerCrestIconId(runtime.ownerId),
        14,
      );
      if (crestSprite) {
        crestSprite.position.set(-radius * 0.72, -radius * 0.72);
        nodeContainer.addChild(crestSprite);
      }
    }

    // 等级微标（★/MAX，右下角，复用预烘培 badge_star / badge_max Sprite）
    if (runtime && runtime.level > 0) {
      const levelBg = new Graphics();
      const isMax = runtime.level >= 4;
      const badgeW = isMax ? 34 : 26;
      const bx = radius * 0.12;
      const by = radius * 0.35;
      levelBg.roundRect(bx, by, badgeW, 14, 4);
      levelBg.fill({ color: isMax ? GOLD_PRIMARY : SURFACE_CLOUD });
      levelBg.stroke({ color: INK_PRIMARY, width: 1.2 });
      nodeContainer.addChild(levelBg);

      const badgeSprite = this.createSprite(textureCache, isMax ? 'badge_max' : 'badge_star', 10);
      if (badgeSprite) {
        badgeSprite.position.set(bx + 6.5, by + 7);
        nodeContainer.addChild(badgeSprite);
      }

      const levelText = new Text({
        text: isMax ? 'MAX' : `L${runtime.level}`,
        style: this.levelBadgeStyle,
      });
      levelText.anchor.set(0.5);
      levelText.position.set(bx + (badgeSprite ? 12 : 0) + (badgeW - (badgeSprite ? 12 : 0)) / 2, by + 7);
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
      const poolText = new Text({ text: poolStr, style: this.numericWarningStyle });
      poolText.anchor.set(0.5);
      poolText.position.set(radius * 0.35 + 16 + (pillW - 16) / 2, -radius - 2);
      nodeContainer.addChild(poolText);
    }

    // 高危敌地常驻过路费红底反白等宽标价牌（顶部居中偏上）
    if (danger.isDanger) {
      const tollStr = `${danger.tollAmount}`;
      const tagW = Math.max(40, tollStr.length * 7.2 + 18);
      const tagBg = new Graphics();
      tagBg.roundRect(-tagW / 2, -radius - 24, tagW, 16, 4);
      tagBg.fill({ color: DANGER_COLOR });
      tagBg.stroke({ color: SURFACE_CLOUD, width: 1.4 });
      nodeContainer.addChild(tagBg);

      const warnSprite = this.createSprite(textureCache, 'badge_danger_toll', 12);
      if (warnSprite) {
        warnSprite.position.set(-tagW / 2 + 8, -radius - 16);
        nodeContainer.addChild(warnSprite);
      }
      const tollText = new Text({ text: tollStr, style: this.numericWhiteStyle });
      tollText.anchor.set(0.5);
      tollText.position.set(5, -radius - 16);
      nodeContainer.addChild(tollText);
    }

    // 节点名称（未勘探秘境隐藏真实名称，防雾中泄密）
    const label = new Text({
      text: isFoggedSecret ? '未勘探秘境' : node.name,
      style: isAstral ? this.astralLabelStyle : this.labelStyle,
    });
    label.anchor.set(0.5, 0);
    label.position.set(0, radius + 5);
    nodeContainer.addChild(label);

    this.container.addChild(nodeContainer);
  }

  dispose(): void {
    this.container.destroy({ children: true, texture: false, textureSource: false });
  }
}
