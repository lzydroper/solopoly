import 'pixi.js/unsafe-eval';
import { Application, Container, type Ticker } from 'pixi.js';
import { ISLAND_DEFINITIONS, isBuyableTerrain } from '../config/entities.ts';
import type { MapNode } from '../config/mapArchipelagoV2.ts';
import { detectPlatformConfig } from '../config/platform.ts';
import { isNodeLockedByTileAction, type GameState } from '../engine/state.ts';
import { runtimeBus } from '../runtime/eventBus.ts';
import { useGameStore } from '../state/gameStore.ts';
import {
  useUiStore,
  type BoardTheme,
  type PropertyDisposalOverlayState,
  type TargetingState,
} from '../state/uiStore.ts';
import type { NodeId, PlayerId } from '../types/ids.ts';
import { buildJunctionHighlightMap } from './boardVisualModel.ts';
import { CameraController, getIdealFollowZoom } from './CameraController.ts';
import { FogSecretLayer } from './layers/FogSecretLayer.ts';
import { IslandTerrainLayer } from './layers/IslandTerrainLayer.ts';
import { NodeTileLayer } from './layers/NodeTileLayer.ts';
import { SkyCloudLayer } from './layers/SkyCloudLayer.ts';
import { CueLayer } from './layers/CueLayer.ts';
import { NavigationLayer } from './layers/NavigationLayer.ts';
import { TokenLayer } from './layers/TokenLayer.ts';
import { TopologyOverlayLayer, type BridgeClickInfo } from './layers/TopologyOverlayLayer.ts';
import { VfxLayer } from './layers/VfxLayer.ts';
import {
  buildBoardRenderKeySnapshot,
  computeBoardLayerDirtyFlags,
  type BoardRenderKeySnapshot,
} from './renderDirtyFlags.ts';
import { TextureAtlasCache, type TextureAtlasCacheStats } from './TextureAtlasCache.ts';

const SKY_COLOR_PARCHMENT = 0xdceef8;
const SKY_COLOR_ASTRAL = 0x070c1b;

export type RendererBackendKind = 'webgpu' | 'webgl' | 'unknown';

export interface RendererTelemetry {
  readonly mounted: boolean;
  readonly fps: number;
  readonly textureCount: number;
  readonly estimatedTextureBytes: number;
  readonly activeParticles: number;
  readonly activeFloatingTexts: number;
  readonly backend: RendererBackendKind;
}

let activeRendererInstance: BoardRenderer | null = null;

export function getLatestBoardRendererTelemetry(): RendererTelemetry {
  if (!activeRendererInstance) {
    return {
      mounted: false,
      fps: 0,
      textureCount: 0,
      estimatedTextureBytes: 0,
      activeParticles: 0,
      activeFloatingTexts: 0,
      backend: 'unknown',
    };
  }
  return activeRendererInstance.getTelemetry();
}

/**
 * 命令式 PixiJS v8 7 层手绘羊皮纸云海地图渲染器（WebGPU 优先 / WebGL2 自动回退，严禁 @pixi/react）。
 * 场景图 Z 序：SkyCloudLayer → IslandTerrainLayer → TopologyOverlayLayer → NodeTileLayer → FogSecretLayer → TokenLayer → VfxLayer。
 */
export class BoardRenderer {
  private app: Application | null = null;
  private camera: CameraController | null = null;
  private readonly textureCache = new TextureAtlasCache({ baseSize: 64 });
  private readonly world = new Container();

  private readonly skyCloudLayer = new SkyCloudLayer();
  private readonly islandTerrainLayer = new IslandTerrainLayer();
  private readonly topologyOverlayLayer = new TopologyOverlayLayer();
  private readonly nodeTileLayer = new NodeTileLayer();
  private readonly fogSecretLayer = new FogSecretLayer();
  private readonly cues = new CueLayer();
  private offCue?: () => void;
  private offSignal?: () => void;
  private readonly navigation = new NavigationLayer();
  private lastZoom = -1;
  private lastGoal: NodeId | null = null;
  private lastNavigationState: GameState | null = null;
  private readonly tokenLayer = new TokenLayer();
  private readonly vfxLayer = new VfxLayer();

  private unsubscribe: (() => void) | null = null;
  private unsubscribeUi: (() => void) | null = null;
  private unsubscribeBusFocus: (() => void) | null = null;
  private unsubscribeBusResumeFollow: (() => void) | null = null;
  private unsubscribeBusFitAll: (() => void) | null = null;
  private unsubscribeBusBurst: (() => void) | null = null;
  private unsubscribeBusFloatText: (() => void) | null = null;
  private unsubscribeBusReset: (() => void) | null = null;
  private reducedMotionQuery: MediaQueryList | null = null;
  private reducedMotion = false;
  private autoFollowPaused = false;
  private lastTrackedActivePlayerId: PlayerId | null = null;
  private autoEventFocusNodeId: NodeId | null = null;
  private autoEventFocusRemainingSec = 0;
  private pendingInitialFocus = false;
  private readonly liveTokenPos = { x: 0, y: 0 };
  private destroyed = false;
  private renderScheduled = false;
  private lastRenderSnapshot: BoardRenderKeySnapshot | null = null;
  private textureCacheVersion = 0;
  private cachedNodeLookupMapId: string | null = null;
  private cachedNodeLookup = new Map<NodeId, MapNode>();

  private readonly onReducedMotionChange = (ev: MediaQueryListEvent): void => {
    this.reducedMotion = ev.matches;
  };

  private readonly onViewportResize = (): void => {
    this.camera?.refitOverview();
  };

  private readonly onTickerUpdate = (ticker: Ticker): void => {
    const dtSec = ticker.deltaMS / 1000;
    const effectiveReduced = useUiStore.getState().reducedMotionOverride ?? this.reducedMotion;

    // 先步进棋子插值，再将实时棋子坐标喂给相机执行连续二阶阻尼追随
    this.tokenLayer.update(dtSec, effectiveReduced);

    if (this.autoEventFocusRemainingSec > 0) {
      this.autoEventFocusRemainingSec = Math.max(0, this.autoEventFocusRemainingSec - dtSec);
      if (this.autoEventFocusRemainingSec <= 0) {
        this.autoEventFocusNodeId = null;
      }
    }

    if (!this.autoFollowPaused && this.camera) {
      if (this.autoEventFocusNodeId !== null) {
        const eventNode = this.cachedNodeLookup.get(this.autoEventFocusNodeId);
        if (eventNode) {
          this.camera.setFollowTarget(eventNode.x, eventNode.y);
        }
      } else {
        const activeId = useGameStore.getState().gameState.activePlayerId;
        if (this.tokenLayer.readTokenWorldPosition(activeId, this.liveTokenPos)) {
          this.camera.setFollowTarget(this.liveTokenPos.x, this.liveTokenPos.y);
        }
      }
    }

    this.camera?.update(dtSec, effectiveReduced);
    const zoom = this.world.scale.x;
    if (zoom !== this.lastZoom) {
      this.islandTerrainLayer.setZoom(zoom);
      this.nodeTileLayer.setZoom(zoom);
      this.lastZoom = zoom;
    }
    this.skyCloudLayer.update(
      dtSec,
      effectiveReduced,
      this.world.position.x,
      this.world.position.y,
      this.app?.screen.width ?? 1280,
      this.app?.screen.height ?? 720,
    );
    this.islandTerrainLayer.update(dtSec, effectiveReduced);
    this.topologyOverlayLayer.update(dtSec, effectiveReduced);
    this.nodeTileLayer.update(dtSec, effectiveReduced);
    this.cues.update(dtSec, effectiveReduced);
    this.navigation.update(dtSec, effectiveReduced);
    this.vfxLayer.update(dtSec, effectiveReduced);
  };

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
      const ui = useUiStore.getState();
      this.renderFromState(
        game.gameState,
        game.selectedNodeId,
        ui.targetingState,
        game.visualTokenOverrides,
        ui.hoveredJunctionOptionIndex,
        ui.boardTheme,
        ui.propertyDisposalOverlay,
      );
    });
  }

  private syncCameraUi(): void {
    const snap = this.camera?.getSnapshot();
    if (!snap) return;
    useUiStore.getState().setCameraUi({
      ...snap,
      autoFollow: !this.autoFollowPaused,
    });
  }

  async mount(container: HTMLElement): Promise<void> {
    const initialTheme = useUiStore.getState().boardTheme;
    const platform = detectPlatformConfig();
    const app = new Application();
    await app.init({
      resizeTo: container,
      preference: 'webgpu',
      antialias: true,
      background: initialTheme === 'astral' ? SKY_COLOR_ASTRAL : SKY_COLOR_PARCHMENT,
      resolution: platform.dprCap,
      autoDensity: true,
    });

    if (this.destroyed) {
      app.destroy(true, { children: true, texture: false, textureSource: false });
      return;
    }

    this.app = app;
    activeRendererInstance = this;
    app.canvas.classList.add('board-canvas-surface');
    app.canvas.style.touchAction = 'none';
    app.canvas.style.overscrollBehavior = 'none';
    container.appendChild(app.canvas);

    // Z-0 视差天穹层独立挂于 stage 最底层（不受世界缩放挤压），Z-1~Z-6 挂于 world
    this.skyCloudLayer.setTheme(initialTheme);
    this.skyCloudLayer.resize(app.screen.width, app.screen.height);
    this.world.addChild(
      this.islandTerrainLayer.container,
      this.topologyOverlayLayer.container,
      this.islandTerrainLayer.titleLayer,
      this.navigation.container,
      this.nodeTileLayer.container,
      this.fogSecretLayer.container,
      this.tokenLayer.container,
      this.vfxLayer.container,
      this.cues.container,
    );
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedMotion = this.reducedMotionQuery.matches;
      this.reducedMotionQuery.addEventListener('change', this.onReducedMotionChange);
    }

    app.stage.addChild(this.skyCloudLayer.container, this.world);
    app.stage.eventMode = 'static';
    app.stage.hitArea = app.screen;
    app.stage.on('pointertap', (ev) => {
      if (ev.target !== app.stage) return;
      if (this.camera?.wasDragGesture()) return;
      if (useUiStore.getState().propertyDisposalOverlay?.focusedNodeId) {
        useUiStore.getState().setPropertyDisposalFocusedNode(null);
      }
      if (useGameStore.getState().selectedNodeId !== null) {
        useGameStore.getState().selectNode(null);
      }
      if (useUiStore.getState().bridgePreview !== null) {
        useUiStore.getState().setBridgePreview(null);
      }
    });
    app.ticker.add(this.onTickerUpdate);
    app.renderer.on('resize', this.onViewportResize);

    this.camera = new CameraController(
      this.world,
      app.canvas,
      () => {
        this.autoFollowPaused = true;
        this.autoEventFocusNodeId = null;
        this.autoEventFocusRemainingSec = 0;
        this.syncCameraUi();
      },
      () => {
        this.syncCameraUi();
      },
    );

    void this.textureCache.preloadBoardEssentials().then(() => {
      if (!this.destroyed) {
        this.textureCacheVersion += 1;
        this.scheduleRender();
      }
    });

    const initialStore = useGameStore.getState();
    this.lastTrackedActivePlayerId = initialStore.gameState.activePlayerId;
    this.renderFromState(
      initialStore.gameState,
      initialStore.selectedNodeId,
      useUiStore.getState().targetingState,
      initialStore.visualTokenOverrides,
      useUiStore.getState().hoveredJunctionOptionIndex,
      useUiStore.getState().boardTheme,
      useUiStore.getState().propertyDisposalOverlay,
    );
    this.snapToActivePlayerForBoot(initialStore.gameState.activePlayerId);

    this.unsubscribe = useGameStore.subscribe(
      (s) => ({
        mapId: s.config.map.id,
        gameState: s.gameState,
        localPlayerId: s.localPlayerId,
        selectedNodeId: s.selectedNodeId,
        visualTokenOverrides: s.visualTokenOverrides,
        isPlaybackBusy: s.isPlaybackBusy,
      }),
      (next, prev) => {
        if (next.gameState.activePlayerId !== this.lastTrackedActivePlayerId) {
          this.lastTrackedActivePlayerId = next.gameState.activePlayerId;
          this.autoEventFocusNodeId = null;
          this.autoEventFocusRemainingSec = 0;
          // 轮到本方行动自动恢复追踪，中断残留全图缩出动画并严格保留玩家当前缩放
          if (next.gameState.activePlayerId === next.localPlayerId) {
            this.autoFollowPaused = false;
            this.camera?.clearFocusTarget();
            this.camera?.cancelFitAllZoom();
            this.syncCameraUi();
          } else if (!this.autoFollowPaused) {
            this.camera?.clearFocusTarget();
          }
        } else if (
          next.visualTokenOverrides !== prev.visualTokenOverrides &&
          Object.keys(next.visualTokenOverrides).length > 0
        ) {
          // 棋子开始步进/传送时立即释放残余事件格锁定（如猜拳决斗后继续移动）
          this.autoEventFocusNodeId = null;
          this.autoEventFocusRemainingSec = 0;
        }
        this.scheduleRender();
      },
      {
        equalityFn: (a, b) =>
          a.mapId === b.mapId &&
          a.gameState === b.gameState &&
          a.localPlayerId === b.localPlayerId &&
          a.selectedNodeId === b.selectedNodeId &&
          a.visualTokenOverrides === b.visualTokenOverrides &&
          a.isPlaybackBusy === b.isPlaybackBusy,
      },
    );

    this.unsubscribeUi = useUiStore.subscribe(
      (s) => ({
        targetingState: s.targetingState,
        propertyDisposalOverlay: s.propertyDisposalOverlay,
        destination: s.destination,
        hoveredJunctionOptionIndex: s.hoveredJunctionOptionIndex,
        boardTheme: s.boardTheme,
      }),
      (next, prev) => {
        if (next.targetingState !== prev.targetingState) {
          if (
            next.targetingState?.itemId === 'quantum_teleport' ||
            next.targetingState?.itemId === 'evolution_blueprint'
          ) {
            this.fitAll(true);
          } else if (next.targetingState?.itemId === 'bridge_decree') {
            this.focusPlayer(
              useGameStore.getState().gameState.activePlayerId,
              !this.autoFollowPaused,
            );
          }
        }
        if (next.propertyDisposalOverlay !== null && prev.propertyDisposalOverlay === null) {
          this.fitAll(true);
        }
        if (next.boardTheme !== prev.boardTheme && this.app) {
          this.app.renderer.background.color =
            next.boardTheme === 'astral' ? SKY_COLOR_ASTRAL : SKY_COLOR_PARCHMENT;
          this.skyCloudLayer.setTheme(next.boardTheme);
        }
        this.scheduleRender();
      },
      {
        equalityFn: (a, b) =>
          a.targetingState === b.targetingState &&
          a.propertyDisposalOverlay === b.propertyDisposalOverlay &&
          a.destination === b.destination &&
          a.hoveredJunctionOptionIndex === b.hoveredJunctionOptionIndex &&
          a.boardTheme === b.boardTheme,
      },
    );

    this.unsubscribeBusFocus = runtimeBus.on('camera:focusNode', ({ nodeId, zoom, source }) => {
      this.focusNode(nodeId, zoom, source ?? 'manual');
    });
    this.unsubscribeBusResumeFollow = runtimeBus.on('camera:resumeFollow', () => {
      this.autoFollowPaused = false;
      this.autoEventFocusNodeId = null;
      this.autoEventFocusRemainingSec = 0;
      this.camera?.clearFocusTarget();
      this.camera?.cancelFitAllZoom();
      this.syncCameraUi();
    });
    this.unsubscribeBusFitAll = runtimeBus.on('camera:fitAll', () => {
      this.fitAll(true);
    });
    this.unsubscribeBusBurst = runtimeBus.on('vfx:burst', ({ nodeId, colorHex, count }) => {
      const node = useGameStore.getState().config.map.nodes.find((n) => n.id === nodeId);
      if (node) {
        const { isMobile } = detectPlatformConfig();
        const effectiveReduced =
          useUiStore.getState().reducedMotionOverride ?? this.reducedMotion;
        this.vfxLayer.spawnBurst(node.x, node.y, colorHex, count, isMobile, effectiveReduced);
      }
    });
    this.unsubscribeBusFloatText = runtimeBus.on(
      'vfx:floatingText',
      ({ nodeId, text, tone }) => {
        const node = useGameStore.getState().config.map.nodes.find((n) => n.id === nodeId);
        if (node) {
          const effectiveReduced =
            useUiStore.getState().reducedMotionOverride ?? this.reducedMotion;
          this.vfxLayer.spawnFloatingText(node.x, node.y, text, tone, effectiveReduced);
        }
      },
    );
    this.offCue = runtimeBus.on('board:cue', ev => {
      const game = useGameStore.getState();
      if (!(useUiStore.getState().reducedMotionOverride ?? this.reducedMotion)) {
        if (ev.type === 'harbor:settled' && ev.stamps >= 3) {
          this.vfxLayer.convergeToHarbor(
            game.config.map, game.gameState, ev.playerId, detectPlatformConfig().isMobile, false,
          );
        }
        this.cues.play(ev, game.config.map, this.cachedNodeLookup);
      }
    });
    this.offSignal = runtimeBus.on('board:signal', ({ nodeId, message, ping, iconId }) => {
      const node = this.cachedNodeLookup.get(nodeId);
      if (node) this.cues.signal(node, message, ping, iconId ? this.textureCache.get(iconId) : undefined);
    });
    this.unsubscribeBusReset = runtimeBus.on('board:reset', () => {
      this.cues.clear();
      useUiStore.getState().setDestination(null);
      this.autoFollowPaused = false;
      this.autoEventFocusNodeId = null;
      this.autoEventFocusRemainingSec = 0;
      this.pendingInitialFocus = true;
      this.lastRenderSnapshot = null;
      this.tokenLayer.reset();
      this.vfxLayer.clearActiveEffects();
      this.scheduleRender();
    });
  }

  private snapToActivePlayerForBoot(activePlayerId: PlayerId): void {
    this.autoFollowPaused = false;
    this.autoEventFocusNodeId = null;
    this.autoEventFocusRemainingSec = 0;
    const idealZoom = getIdealFollowZoom(this.app?.screen.width ?? 1280);
    if (this.tokenLayer.readTokenWorldPosition(activePlayerId, this.liveTokenPos)) {
      this.camera?.focusPoint(this.liveTokenPos.x, this.liveTokenPos.y, idealZoom, true);
      this.camera?.setFollowTarget(this.liveTokenPos.x, this.liveTokenPos.y);
      this.syncCameraUi();
      return;
    }
    const store = useGameStore.getState();
    const posNodeId = store.gameState.players[activePlayerId]?.position;
    const node = posNodeId ? this.cachedNodeLookup.get(posNodeId) : store.config.map.nodes[0];
    if (node) {
      this.camera?.focusPoint(node.x, node.y, idealZoom, true);
      this.camera?.setFollowTarget(node.x, node.y);
      this.syncCameraUi();
    }
  }

  fitAll(userInitiated = false): void {
    // 全图总览态立即退出棋子聚焦追踪
    this.autoFollowPaused = true;
    this.autoEventFocusNodeId = null;
    this.autoEventFocusRemainingSec = 0;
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
    this.camera?.fitAll({ minX, maxX, minY, maxY }, !userInitiated);
    this.syncCameraUi();
  }

  focusNode(nodeId: NodeId, zoom?: number, source: 'auto' | 'manual' = 'manual'): void {
    if (source === 'auto') {
      if (this.autoFollowPaused) {
        return;
      }
      // 自动事件定位仅作短时追随引导，不重置缩放
      this.autoEventFocusNodeId = nodeId;
      this.autoEventFocusRemainingSec = 0.9;
      this.camera?.clearFocusTarget();
      return;
    }
    this.autoFollowPaused = true;
    this.autoEventFocusNodeId = null;
    this.autoEventFocusRemainingSec = 0;
    this.camera?.clearFollowTarget();
    const node =
      this.cachedNodeLookup.get(nodeId) ??
      useGameStore.getState().config.map.nodes.find((n) => n.id === nodeId);
    if (node) {
      const resolvedZoom =
        zoom !== undefined
          ? zoom
          : (this.camera?.getEffectiveZoom() ?? 0.9) < 0.72
            ? 0.9
            : undefined;
      this.camera?.focusPoint(node.x, node.y, resolvedZoom);
      this.syncCameraUi();
    }
  }

  focusPlayer(playerId: PlayerId, resumeAutoFollow = false): void {
    const { gameState, visualTokenOverrides } = useGameStore.getState();
    const player = gameState.players[playerId];
    if (!player) return;

    this.autoEventFocusNodeId = null;
    this.autoEventFocusRemainingSec = 0;
    this.autoFollowPaused = !resumeAutoFollow;

    if (resumeAutoFollow) {
      this.camera?.clearFocusTarget();
      // 仅当当前缩放过小（如全图总览态）时温和拉回至约 0.90，否则严格保留玩家缩放
      this.camera?.ensureMinimumZoom(0.72, 0.9);
      if (this.tokenLayer.readTokenWorldPosition(playerId, this.liveTokenPos)) {
        this.camera?.setFollowTarget(this.liveTokenPos.x, this.liveTokenPos.y);
      } else {
        const targetNodeId = visualTokenOverrides[playerId] ?? player.position;
        const node = this.cachedNodeLookup.get(targetNodeId);
        if (node) {
          this.camera?.setFollowTarget(node.x, node.y);
        }
      }
      this.syncCameraUi();
      return;
    }

    this.camera?.clearFollowTarget();
    const currentZoom = this.camera?.getEffectiveZoom() ?? 0.9;
    const gentleZoom = currentZoom < 0.72 ? 0.9 : undefined;
    if (this.tokenLayer.readTokenWorldPosition(playerId, this.liveTokenPos)) {
      this.camera?.focusPoint(this.liveTokenPos.x, this.liveTokenPos.y, gentleZoom);
      this.syncCameraUi();
      return;
    }
    const targetNodeId = visualTokenOverrides[playerId] ?? player.position;
    const node =
      this.cachedNodeLookup.get(targetNodeId) ??
      useGameStore.getState().config.map.nodes.find((n) => n.id === targetNodeId);
    if (node) {
      this.camera?.focusPoint(node.x, node.y, gentleZoom);
      this.syncCameraUi();
    }
  }

  zoomBy(factor: number): void {
    this.camera?.zoomBy(factor);
    this.syncCameraUi();
  }

  getTextureCacheStats(): TextureAtlasCacheStats {
    return this.textureCache.getStats();
  }

  getTelemetry(): RendererTelemetry {
    const texStats = this.textureCache.getStats();
    const rawName = String(this.app?.renderer?.name ?? '').toLowerCase();
    const backend: RendererBackendKind = rawName.includes('webgpu')
      ? 'webgpu'
      : rawName.includes('webgl')
        ? 'webgl'
        : 'unknown';
    return {
      mounted: !this.destroyed && this.app !== null,
      fps: Math.round(this.app?.ticker?.FPS ?? 0),
      textureCount: texStats.cachedCount,
      estimatedTextureBytes: texStats.estimatedBytes,
      activeParticles: this.vfxLayer.getActiveParticleCount(),
      activeFloatingTexts: this.vfxLayer.getActiveFloatingTextCount(),
      backend,
    };
  }

  dispose(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.lastRenderSnapshot = null;
    if (activeRendererInstance === this) {
      activeRendererInstance = null;
    }
    if (this.reducedMotionQuery) {
      this.reducedMotionQuery.removeEventListener('change', this.onReducedMotionChange);
      this.reducedMotionQuery = null;
    }
    useUiStore.getState().setBridgePreview(null);
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.unsubscribeUi?.();
    this.unsubscribeUi = null;
    this.unsubscribeBusFocus?.();
    this.unsubscribeBusFocus = null;
    this.unsubscribeBusResumeFollow?.();
    this.unsubscribeBusResumeFollow = null;
    this.unsubscribeBusFitAll?.();
    this.unsubscribeBusFitAll = null;
    this.unsubscribeBusBurst?.();
    this.unsubscribeBusBurst = null;
    this.unsubscribeBusFloatText?.();
    this.unsubscribeBusFloatText = null;
    this.unsubscribeBusReset?.();
    this.unsubscribeBusReset = null;
    this.camera?.dispose();
    this.camera = null;

    if (this.app) {
      this.app.renderer.off('resize', this.onViewportResize);
      this.app.ticker.remove(this.onTickerUpdate);
      this.app.stage.removeChildren();
    }
    this.world.removeChildren();

    // 显式释放各图层及自有 GPU 纹理，最后统一释放共享图集。
    this.skyCloudLayer.dispose();
    this.islandTerrainLayer.dispose();
    this.topologyOverlayLayer.dispose();
    this.nodeTileLayer.dispose();
    this.fogSecretLayer.dispose();
    this.offCue?.();
    this.offSignal?.();
    this.cues.clear();
    this.cues.container.destroy();
    this.navigation.dispose();
    this.tokenLayer.dispose();
    this.vfxLayer.dispose();
    this.world.destroy({ children: false, texture: false, textureSource: false });

    if (this.app) {
      this.app.destroy(true, { children: true, texture: false, textureSource: false });
      this.app = null;
    }
    this.textureCache.dispose();
  }

  private readonly handleNodeTap = (nodeId: NodeId): void => {
    useUiStore.getState().setBridgePreview(null);

    const uiState = useUiStore.getState();
    const game = useGameStore.getState();
    const localPlayerId = game.localPlayerId;

    if (uiState.propertyDisposalOverlay !== null) {
      const rt = game.gameState.nodes[nodeId];
      if (
        rt &&
        rt.ownerId === localPlayerId &&
        isBuyableTerrain(rt.terrain) &&
        !isNodeLockedByTileAction(game.gameState, nodeId)
      ) {
        uiState.setPropertyDisposalFocusedNode(nodeId);
      } else {
        uiState.setPropertyDisposalFocusedNode(null);
      }
      return;
    }

    const activeTarget = uiState.targetingState;

    if (activeTarget) {
      const evalInfo = activeTarget.preview[nodeId];
      if (evalInfo?.valid && game.gameState.activePlayerId === localPlayerId) {
        const { itemId } = activeTarget;
        useUiStore.getState().exitTargeting();
        game.dispatchCommand({
          type: 'USE_ITEM',
          actorId: localPlayerId,
          itemId,
          targetNodeId: nodeId,
          bridgeId: evalInfo.bridgeId,
        });
      }
      return;
    }

    // S11 多岔路仅直点高亮首步方向节点行进（其余远格点击保持查看地价，防止误提交）
    if (!game.isPlaybackBusy && game.gameState.activePlayerId === localPlayerId) {
      const junctionMap = buildJunctionHighlightMap(game.gameState, localPlayerId);
      const chosenNextNodeId = junctionMap?.branches.find(
        (b) => b.firstStepNodeId === nodeId,
      )?.firstStepNodeId;
      if (chosenNextNodeId) {
        useUiStore.getState().setHoveredJunctionOptionIndex(null);
        game.dispatchCommand({
          type: 'CHOOSE_JUNCTION',
          actorId: localPlayerId,
          nextNodeId: chosenNextNodeId,
        });
        return;
      }
    }

    game.selectNode(nodeId);
  };

  private readonly handleBridgeTap = (info: BridgeClickInfo): void => {
    useUiStore.getState().setBridgePreview({
      bridgeId: info.bridge.id,
      name: info.bridge.name,
      fromIslandName: ISLAND_DEFINITIONS[info.fromNode.islandId].name,
      toIslandName: ISLAND_DEFINITIONS[info.toNode.islandId].name,
      isOpen: info.isOpen,
    });
  };

  private getNodeLookup(mapId: string, nodes: readonly MapNode[]): ReadonlyMap<NodeId, MapNode> {
    if (this.cachedNodeLookupMapId !== mapId) {
      const nextLookup = new Map<NodeId, MapNode>();
      for (let i = 0; i < nodes.length; i += 1) {
        const n = nodes[i]!;
        nextLookup.set(n.id, n);
      }
      this.cachedNodeLookup = nextLookup;
      this.cachedNodeLookupMapId = mapId;
    }
    return this.cachedNodeLookup;
  }

  private renderFromState(
    state: GameState,
    selectedNodeId: NodeId | null,
    targetingState: TargetingState | null,
    visualTokenOverrides: Readonly<Record<PlayerId, NodeId>>,
    hoveredJunctionOptionIndex: number | null,
    theme: BoardTheme,
    propertyDisposalOverlay: PropertyDisposalOverlayState | null = null,
  ): void {
    const store = useGameStore.getState();
    const config = store.config;
    const map = config.map;
    const localPlayerId = store.localPlayerId;
    const nodeLookup = this.getNodeLookup(map.id, map.nodes);

    const junctionMap = store.isPlaybackBusy
      ? null
      : buildJunctionHighlightMap(state, localPlayerId);

    const nextSnapshot = buildBoardRenderKeySnapshot(
      map,
      state,
      selectedNodeId,
      targetingState,
      visualTokenOverrides,
      junctionMap,
      hoveredJunctionOptionIndex,
      theme,
      propertyDisposalOverlay,
      this.textureCacheVersion,
      localPlayerId,
    );
    const prevSnapshot = this.lastRenderSnapshot;
    const mapChanged = prevSnapshot !== null && prevSnapshot.mapId !== map.id;
    const dirty = computeBoardLayerDirtyFlags(prevSnapshot, nextSnapshot);
    this.lastRenderSnapshot = nextSnapshot;

    if (mapChanged) {
      this.tokenLayer.reset();
      this.vfxLayer.clearActiveEffects();
    }

    if (dirty.sky) {
      this.skyCloudLayer.setTheme(theme);
      this.skyCloudLayer.setWeather(state.weather);
    }
    if (dirty.island) {
      this.islandTerrainLayer.render(map, theme);
    }
    if (dirty.topology) {
      this.topologyOverlayLayer.render(
        map,
        nodeLookup,
        state,
        this.handleBridgeTap,
        () => this.camera?.wasDragGesture() ?? false,
        theme,
      );
    }
    if (dirty.nodes) {
      this.nodeTileLayer.render(
        config,
        state,
        selectedNodeId,
        targetingState,
        this.textureCache,
        {
          onNodeTap: this.handleNodeTap,
          onNodeHover: (nodeId) => {
            const game = useGameStore.getState();
            const fork = game.gameState.pendingInteraction;
            if (game.isPlaybackBusy || fork?.kind !== 'JUNCTION_CHOICE' || fork.playerId !== game.localPlayerId) return;
            const index = fork.options.indexOf(nodeId);
            if (index >= 0) useUiStore.getState().setHoveredJunctionOptionIndex(index);
          },
          wasDragGesture: () => this.camera?.wasDragGesture() ?? false,
        },
        theme,
        propertyDisposalOverlay,
        localPlayerId,
      );
    }
    if (dirty.fog) {
      this.fogSecretLayer.render(map, state, this.textureCache, theme);
    }
    if (dirty.tokens) {
      this.tokenLayer.render(nodeLookup, state, visualTokenOverrides, this.textureCache);
    }
    const goal = targetingState || propertyDisposalOverlay || state.phase === 'GAME_OVER'
      ? null : useUiStore.getState().destination;
    if (dirty.highlights || dirty.island || goal !== this.lastGoal || state !== this.lastNavigationState ||
        prevSnapshot?.localPlayerId !== localPlayerId) {
      this.navigation.render(config, state, nodeLookup, localPlayerId, goal,
        junctionMap ? hoveredJunctionOptionIndex : null, theme === 'astral');
      this.lastGoal = goal;
      this.lastNavigationState = state;
    }
    if (dirty.highlights) {
      this.vfxLayer.renderHighlights(
        map,
        nodeLookup,
        targetingState,
        junctionMap,
        hoveredJunctionOptionIndex,
        state,
        propertyDisposalOverlay,
        localPlayerId,
      );
    }
    if (mapChanged || this.pendingInitialFocus) {
      this.pendingInitialFocus = false;
      this.snapToActivePlayerForBoot(state.activePlayerId);
    }
  }
}
