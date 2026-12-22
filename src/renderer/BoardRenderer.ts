import { Application, Container, Graphics, Text, TextStyle } from 'pixi.js';
import { getPlayerColorHex } from '../config/aiProfiles.ts';
import type { MapNode } from '../config/mapArchipelagoV2.ts';
import type { GameState } from '../engine/state.ts';
import { runtimeBus } from '../runtime/eventBus.ts';
import { useGameStore } from '../state/gameStore.ts';
import { useUiStore, type TargetingState } from '../state/uiStore.ts';
import type { IslandId, NodeId, PlayerId } from '../types/ids.ts';
import { CameraController } from './CameraController.ts';

const ISLAND_COLORS: Readonly<Record<IslandId, number>> = {
  harbor: 0xe8dfc8,
  glacier: 0xcbe3ee,
  peninsula: 0xf3dfb2,
  lava: 0xefc9ba,
  reef: 0xcbe0ce,
  peak: 0xded2e8,
};

const INK_PRIMARY = 0x3a2b1f;
const GOLD_PRIMARY = 0xd4942a;
const TIMBER_COLOR = 0x7a4f2b;
const DANGER_COLOR = 0xb52b24;
const SUCCESS_COLOR = 0x1d7a52;
const RELIC_COLOR = 0x6b3fa0;
const SKY_COLOR = 0xdceef8;

function clearAndDestroy(container: Container): void {
  const removed = container.removeChildren();
  for (const child of removed) {
    child.destroy({ children: true });
  }
}

/**
 * 命令式 PixiJS v8 地图渲染器（WebGPU 优先 / WebGL2 自动回退，严禁 @pixi/react）。
 * 在 React 外部通过相等比较订阅 useGameStore，重绘时彻底销毁旧图元防 GPU/Text 泄漏。
 */
export class BoardRenderer {
  private app: Application | null = null;
  private camera: CameraController | null = null;
  private world = new Container();
  private edgesLayer = new Container();
  private nodesLayer = new Container();
  private tokensLayer = new Container();
  private readonly labelStyle = new TextStyle({
    fontFamily: '"PingFang SC", "Microsoft YaHei", sans-serif',
    fontSize: 11,
    fill: INK_PRIMARY,
    fontWeight: '600',
  });
  private readonly badgeStyle = new TextStyle({
    fontFamily: '"PingFang SC", "Microsoft YaHei", sans-serif',
    fontSize: 9,
    fill: 0xfffdf7,
    fontWeight: '700',
  });
  private readonly numericBadgeStyle = new TextStyle({
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    fontSize: 9,
    fill: 0xfffdf7,
    fontWeight: '700',
  });
  private unsubscribe: (() => void) | null = null;
  private unsubscribeUi: (() => void) | null = null;
  private unsubscribeBusFocus: (() => void) | null = null;
  private unsubscribeBusFitAll: (() => void) | null = null;
  private autoFollowPaused = false;
  private lastTrackedActivePlayerId: PlayerId | null = null;
  private destroyed = false;
  private renderScheduled = false;

  private scheduleRender(): void {
    if (this.destroyed || this.renderScheduled) {
      return;
    }
    this.renderScheduled = true;
    queueMicrotask(() => {
      this.renderScheduled = false;
      if (this.destroyed) {
        return;
      }
      const game = useGameStore.getState();
      this.renderFromState(
        game.gameState,
        game.selectedNodeId,
        useUiStore.getState().targetingState,
        game.visualTokenOverrides,
      );
    });
  }

  async mount(container: HTMLElement): Promise<void> {
    const app = new Application();
    await app.init({
      resizeTo: container,
      preference: 'webgpu',
      antialias: true,
      background: SKY_COLOR,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
    });

    if (this.destroyed) {
      app.destroy(true);
      return;
    }

    this.app = app;
    app.canvas.classList.add('board-canvas-surface');
    app.canvas.style.touchAction = 'none';
    container.appendChild(app.canvas);

    this.world.addChild(this.edgesLayer, this.nodesLayer, this.tokensLayer);
    app.stage.addChild(this.world);

    this.camera = new CameraController(this.world, app.canvas, () => {
      this.autoFollowPaused = true;
    });
    this.fitAll(false);
    const initialStore = useGameStore.getState();
    this.lastTrackedActivePlayerId = initialStore.gameState.activePlayerId;
    this.renderFromState(
      initialStore.gameState,
      initialStore.selectedNodeId,
      useUiStore.getState().targetingState,
      initialStore.visualTokenOverrides,
    );

    this.unsubscribe = useGameStore.subscribe(
      (s) => ({
        gameState: s.gameState,
        selectedNodeId: s.selectedNodeId,
        visualTokenOverrides: s.visualTokenOverrides,
      }),
      (next) => {
        if (next.gameState.activePlayerId !== this.lastTrackedActivePlayerId) {
          this.lastTrackedActivePlayerId = next.gameState.activePlayerId;
          this.autoFollowPaused = false;
        }
        this.scheduleRender();
      },
      {
        equalityFn: (a, b) =>
          a.gameState === b.gameState &&
          a.selectedNodeId === b.selectedNodeId &&
          a.visualTokenOverrides === b.visualTokenOverrides,
      },
    );

    this.unsubscribeUi = useUiStore.subscribe(
      (s) => s.targetingState,
      (targetingState) => {
        if (targetingState?.itemId === 'quantum_teleport') {
          this.fitAll(true);
        } else if (targetingState?.itemId === 'bridge_decree') {
          this.focusPlayer(useGameStore.getState().gameState.activePlayerId);
        }
        this.scheduleRender();
      },
    );

    this.unsubscribeBusFocus = runtimeBus.on('camera:focusNode', ({ nodeId, zoom, source }) => {
      this.focusNode(nodeId, zoom, source ?? 'manual');
    });
    this.unsubscribeBusFitAll = runtimeBus.on('camera:fitAll', () => {
      this.fitAll(true);
    });
  }

  fitAll(userInitiated = false): void {
    if (userInitiated) {
      this.autoFollowPaused = true;
    }
    const nodes = useGameStore.getState().config.map.nodes;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const n of nodes) {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
    }
    this.camera?.fitAll({ minX, maxX, minY, maxY });
  }

  focusNode(nodeId: NodeId, zoom?: number, source: 'auto' | 'manual' = 'manual'): void {
    if (source === 'auto' && this.autoFollowPaused) {
      return;
    }
    if (source === 'manual') {
      this.autoFollowPaused = true;
    }
    const node = useGameStore.getState().config.map.nodes.find((n) => n.id === nodeId);
    if (node) {
      this.camera?.focusPoint(node.x, node.y, zoom);
    }
  }

  focusPlayer(playerId: PlayerId, resumeAutoFollow = false): void {
    const { gameState, visualTokenOverrides } = useGameStore.getState();
    const player = gameState.players[playerId];
    if (player) {
      this.autoFollowPaused = !resumeAutoFollow;
      const targetNodeId = visualTokenOverrides[playerId] ?? player.position;
      const node = useGameStore.getState().config.map.nodes.find((n) => n.id === targetNodeId);
      if (node) {
        this.camera?.focusPoint(node.x, node.y, 1.0);
      }
    }
  }

  zoomBy(factor: number): void {
    this.camera?.zoomBy(factor);
  }

  dispose(): void {
    this.destroyed = true;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.unsubscribeUi?.();
    this.unsubscribeUi = null;
    this.unsubscribeBusFocus?.();
    this.unsubscribeBusFocus = null;
    this.unsubscribeBusFitAll?.();
    this.unsubscribeBusFitAll = null;
    this.camera?.dispose();
    this.camera = null;
    if (this.app) {
      this.app.destroy(true, { children: true });
      this.app = null;
    }
  }

  private renderFromState(
    state: GameState,
    selectedNodeId: NodeId | null,
    targetingState: TargetingState | null,
    visualTokenOverrides: Readonly<Record<PlayerId, NodeId>>,
  ): void {
    const map = useGameStore.getState().config.map;
    const nodeLookup = new Map<NodeId, MapNode>();
    for (const n of map.nodes) {
      nodeLookup.set(n.id, n);
    }

    clearAndDestroy(this.edgesLayer);
    const edgeGfx = new Graphics();

    for (const edge of map.edges) {
      const a = nodeLookup.get(edge.from);
      const b = nodeLookup.get(edge.to);
      if (!a || !b) continue;
      const stateA = state.nodes[a.id];
      const stateB = state.nodes[b.id];
      const isSynergy =
        stateA?.ownerId !== null &&
        stateA?.ownerId === stateB?.ownerId &&
        !stateA?.mortgaged &&
        !stateB?.mortgaged;

      edgeGfx.moveTo(a.x, a.y).lineTo(b.x, b.y);
      edgeGfx.stroke({
        color: isSynergy ? GOLD_PRIMARY : 0x9e8c72,
        width: isSynergy ? 6 : 3,
        alpha: isSynergy ? 0.9 : 0.65,
      });
    }

    for (const bridge of map.bridges) {
      const a = nodeLookup.get(bridge.from);
      const b = nodeLookup.get(bridge.to);
      if (!a || !b) continue;
      const isOpen = state.bridges[bridge.id] ?? bridge.defaultOpen;
      edgeGfx.moveTo(a.x, a.y).lineTo(b.x, b.y);
      edgeGfx.stroke({
        color: isOpen ? TIMBER_COLOR : DANGER_COLOR,
        width: isOpen ? 7 : 3,
        alpha: isOpen ? 0.95 : 0.45,
      });
    }
    this.edgesLayer.addChild(edgeGfx);

    clearAndDestroy(this.nodesLayer);
    for (const node of map.nodes) {
      const runtime = state.nodes[node.id];
      const container = new Container();
      container.position.set(node.x, node.y);
      const targetEval = targetingState ? targetingState.preview[node.id] : undefined;
      const isValidTarget = targetEval?.valid === true;

      container.eventMode = 'static';
      container.cursor = targetingState ? (isValidTarget ? 'pointer' : 'not-allowed') : 'pointer';
      if (targetingState && !isValidTarget) {
        container.alpha = 0.35;
      }
      container.on('pointertap', (event) => {
        if (event.pointerType === 'mouse' && event.button !== 0) {
          return;
        }
        if (this.camera?.wasDragGesture()) {
          return;
        }
        const activeTarget = useUiStore.getState().targetingState;
        if (activeTarget) {
          const evalInfo = activeTarget.preview[node.id];
          const game = useGameStore.getState();
          if (evalInfo?.valid && game.gameState.activePlayerId === 'human') {
            const { itemId } = activeTarget;
            useUiStore.getState().exitTargeting();
            game.dispatchCommand({
              type: 'USE_ITEM',
              actorId: 'human',
              itemId,
              targetNodeId: node.id,
              bridgeId: evalInfo.bridgeId,
            });
          }
          return;
        }
        useGameStore.getState().selectNode(node.id);
      });

      const circle = new Graphics();
      const fillColor =
        runtime?.ownerId !== null && runtime?.ownerId !== undefined
          ? getPlayerColorHex(runtime.ownerId)
          : ISLAND_COLORS[node.islandId];
      const radius = node.terrain === 'start' ? 28 : node.terrain === 'checkpoint' ? 24 : 20;

      circle.circle(0, 0, radius);
      circle.fill({ color: runtime?.mortgaged ? 0xd9c5a0 : fillColor, alpha: 0.96 });
      circle.stroke({
        color: isValidTarget
          ? SUCCESS_COLOR
          : selectedNodeId === node.id
            ? GOLD_PRIMARY
            : node.isChokepoint
              ? DANGER_COLOR
              : INK_PRIMARY,
        width: isValidTarget ? 5 : selectedNodeId === node.id ? 4 : node.isChokepoint ? 3 : 2,
      });

      if (isValidTarget) {
        circle.circle(0, 0, radius + 6);
        circle.stroke({ color: SUCCESS_COLOR, width: 2.5, alpha: 0.75 });
      }

      if (node.isSecret && runtime && !runtime.secretDiscovered) {
        circle.circle(radius * 0.58, -radius * 0.58, 7);
        circle.fill({ color: RELIC_COLOR });
        circle.stroke({ color: 0xfffdf7, width: 1.5 });
      }

      if (runtime && runtime.barricadeOwnerId !== null) {
        const barColor = getPlayerColorHex(runtime.barricadeOwnerId);
        circle.roundRect(-radius - 4, -radius - 4, 16, 14, 3);
        circle.fill({ color: barColor });
        circle.stroke({ color: 0xfffdf7, width: 1.5 });
        const barLabel = new Text({ text: '障', style: this.badgeStyle });
        barLabel.anchor.set(0.5);
        barLabel.position.set(-radius + 4, -radius + 3);
        container.addChild(barLabel);
      }

      if (runtime && runtime.rpsRobotPool !== null) {
        const poolLabel = `机${runtime.rpsRobotPool}`;
        const badgeWidth = Math.max(24, poolLabel.length * 8 + 8);
        circle.roundRect(radius - 10, -radius - 6, badgeWidth, 16, 4);
        circle.fill({ color: DANGER_COLOR });
        circle.stroke({ color: GOLD_PRIMARY, width: 1.5 });
        const robotText = new Text({ text: poolLabel, style: this.numericBadgeStyle });
        robotText.anchor.set(0.5);
        robotText.position.set(radius - 10 + badgeWidth / 2, -radius + 2);
        container.addChild(robotText);
      }

      container.addChildAt(circle, 0);

      const text = new Text({
        text: runtime && runtime.level > 0 ? `${node.name}\nLv.${runtime.level}` : node.name,
        style: this.labelStyle,
      });
      text.anchor.set(0.5, 0);
      text.position.set(0, radius + 3);
      container.addChild(text);

      this.nodesLayer.addChild(container);
    }

    clearAndDestroy(this.tokensLayer);
    const byNode = new Map<NodeId, PlayerId[]>();
    for (const playerId of state.playerOrder) {
      const p = state.players[playerId];
      if (!p || (p.bankrupt && !Object.hasOwn(visualTokenOverrides, playerId))) continue;
      const visualNodeId = visualTokenOverrides[playerId] ?? p.position;
      const list = byNode.get(visualNodeId) ?? [];
      list.push(playerId);
      byNode.set(visualNodeId, list);
    }

    for (const [nodeId, occupants] of byNode) {
      const node = nodeLookup.get(nodeId);
      if (!node) continue;
      occupants.forEach((playerId, idx) => {
        const angle = (Math.PI * 2 * idx) / Math.max(1, occupants.length);
        const offset = occupants.length > 1 ? 14 : 0;
        const token = new Graphics();
        token.circle(
          node.x + Math.cos(angle) * offset,
          node.y + Math.sin(angle) * offset,
          playerId === state.activePlayerId ? 11 : 9,
        );
        token.fill({ color: getPlayerColorHex(playerId) });
        token.stroke({
          color: playerId === state.activePlayerId ? GOLD_PRIMARY : 0xfffdf7,
          width: playerId === state.activePlayerId ? 3 : 2,
        });
        this.tokensLayer.addChild(token);
      });
    }
  }
}
