import { detectPlatformConfig, type PlatformConfig } from '../config/platform.ts';
import type { MapDefinition } from '../config/mapArchipelagoV2.ts';
import type { GameState } from '../engine/state.ts';
import type {
  BoardTheme,
  PropertyDisposalOverlayState,
  TargetingState,
} from '../state/uiStore.ts';
import type { NodeId, PlayerId, PressureMode, WeatherId } from '../types/ids.ts';
import type { JunctionHighlightMap } from './boardVisualModel.ts';

/**
 * 统一端侧地图文字光栅化分辨率策略：
 * - 移动端严格封顶 ≤ 2（防止 4× 纹理膨胀击穿 150 MB 显存预算）
 * - 桌面端封顶 ≤ 3（兼顾 2.0× 缩放清晰度与显存占用）
 */
export function computeMapTextResolution(
  platform: Pick<PlatformConfig, 'isMobile' | 'dprCap'> = detectPlatformConfig(),
): number {
  const safeDpr = Number.isFinite(platform.dprCap) && platform.dprCap > 0
    ? Math.min(platform.dprCap, 2)
    : 1;
  if (platform.isMobile) {
    return Math.min(2, Math.max(1, Math.ceil(safeDpr)));
  }
  return Math.min(3, Math.max(2, Math.ceil(safeDpr * 1.5)));
}

export interface BoardRenderKeySnapshot {
  readonly mapId: string;
  readonly theme: BoardTheme;
  readonly weather: WeatherId;
  readonly turn: number;
  readonly voyageActive: boolean;
  readonly pressureMode: PressureMode;
  readonly nodesRef: GameState['nodes'];
  readonly bridgesRef: GameState['bridges'];
  readonly playersRef: GameState['players'];
  readonly playerOrderKey: string;
  readonly activePlayerId: PlayerId;
  readonly localPlayerId: PlayerId;
  readonly isGameOver: boolean;
  readonly humanCash: number;
  readonly humanStampsKey: string;
  readonly humanBankrupt: boolean;
  readonly humanIronDefense: boolean;
  readonly lordTaxSealOwnersKey: string;
  readonly secretDiscoveredMask: string;
  readonly selectedNodeId: NodeId | null;
  readonly targetingState: TargetingState | null;
  readonly visualTokenOverridesKey: string;
  readonly junctionKey: string;
  readonly hoveredJunctionOptionIndex: number | null;
  readonly propertyDisposalOverlay: PropertyDisposalOverlayState | null;
  readonly disposalNodesRef: GameState['nodes'] | null;
  readonly textureCacheVersion: number;
}

export interface BoardLayerDirtyFlags {
  readonly sky: boolean;
  readonly island: boolean;
  readonly topology: boolean;
  readonly nodes: boolean;
  readonly fog: boolean;
  readonly tokens: boolean;
  readonly highlights: boolean;
}

export function buildBoardRenderKeySnapshot(
  map: MapDefinition,
  state: GameState,
  selectedNodeId: NodeId | null,
  targetingState: TargetingState | null,
  visualTokenOverrides: Readonly<Record<PlayerId, NodeId>>,
  junctionMap: JunctionHighlightMap | null,
  hoveredJunctionOptionIndex: number | null,
  theme: BoardTheme,
  propertyDisposalOverlay: PropertyDisposalOverlayState | null,
  textureCacheVersion: number,
  localPlayerId: PlayerId = 'human',
): BoardRenderKeySnapshot {
  const human = state.players[localPlayerId];
  let secretMask = '';
  for (let i = 0; i < map.nodes.length; i += 1) {
    const n = map.nodes[i]!;
    if (!n.isSecret) continue;
    secretMask += state.nodes[n.id]?.secretDiscovered ? '1' : '0';
  }

  let lordTaxSealOwners = '';
  for (let i = 0; i < state.playerOrder.length; i += 1) {
    const pid = state.playerOrder[i]!;
    if (state.players[pid]?.relics.includes('lord_tax_seal')) {
      lordTaxSealOwners += `${pid},`;
    }
  }

  let junctionKey = '';
  if (junctionMap) {
    junctionKey = `${junctionMap.originNodeId}:`;
    for (let i = 0; i < junctionMap.branches.length; i += 1) {
      junctionKey += `${junctionMap.branches[i]!.firstStepNodeId},`;
    }
  }

  let visualOverridesKey = '';
  for (let i = 0; i < state.playerOrder.length; i += 1) {
    const pid = state.playerOrder[i]!;
    const overrideNode = visualTokenOverrides[pid];
    if (overrideNode !== undefined) {
      visualOverridesKey += `${pid}:${overrideNode},`;
    }
  }

  return {
    mapId: map.id,
    theme,
    weather: state.weather,
    turn: state.turn,
    voyageActive: state.options.voyage === 'frontier' || state.options.voyage === 'storm',
    pressureMode: state.options.pressureMode,
    nodesRef: state.nodes,
    bridgesRef: state.bridges,
    playersRef: state.players,
    playerOrderKey: state.playerOrder.join(','),
    activePlayerId: state.activePlayerId,
    localPlayerId,
    isGameOver: state.phase === 'GAME_OVER',
    humanCash: human?.cash ?? 0,
    humanStampsKey: human ? human.stamps.join(',') : '',
    humanBankrupt: human?.bankrupt === true,
    humanIronDefense: human?.talents.includes('iron_defense') === true,
    lordTaxSealOwnersKey: lordTaxSealOwners,
    secretDiscoveredMask: secretMask,
    selectedNodeId,
    targetingState,
    visualTokenOverridesKey: visualOverridesKey,
    junctionKey,
    hoveredJunctionOptionIndex,
    propertyDisposalOverlay,
    disposalNodesRef: propertyDisposalOverlay !== null ? state.nodes : null,
    textureCacheVersion,
  };
}

/**
 * 分层精细脏检查：
 * - 棋子步进（仅 visualTokenOverrides 变更）仅刷新 tokens，跳过 topology/nodes/fog 重建；
 * - S11 岔路悬停（仅 hoveredJunctionOptionIndex 变更）仅刷新 highlights，跳过全部地图层重建。
 */
export function computeBoardLayerDirtyFlags(
  prev: BoardRenderKeySnapshot | null,
  next: BoardRenderKeySnapshot,
): BoardLayerDirtyFlags {
  if (prev === null) {
    return {
      sky: true,
      island: true,
      topology: true,
      nodes: true,
      fog: true,
      tokens: true,
      highlights: true,
    };
  }

  const sky = prev.theme !== next.theme || prev.weather !== next.weather;
  const island = prev.mapId !== next.mapId || prev.theme !== next.theme;
  const topology =
    (prev.turn !== next.turn && next.voyageActive) ||
    prev.mapId !== next.mapId ||
    prev.theme !== next.theme ||
    prev.nodesRef !== next.nodesRef ||
    prev.bridgesRef !== next.bridgesRef;

  const nodes =
    prev.mapId !== next.mapId ||
    prev.theme !== next.theme ||
    prev.nodesRef !== next.nodesRef ||
    prev.bridgesRef !== next.bridgesRef ||
    prev.turn !== next.turn ||
    prev.pressureMode !== next.pressureMode ||
    prev.weather !== next.weather ||
    prev.localPlayerId !== next.localPlayerId ||
    prev.humanCash !== next.humanCash ||
    prev.humanStampsKey !== next.humanStampsKey ||
    prev.humanBankrupt !== next.humanBankrupt ||
    prev.humanIronDefense !== next.humanIronDefense ||
    prev.lordTaxSealOwnersKey !== next.lordTaxSealOwnersKey ||
    prev.selectedNodeId !== next.selectedNodeId ||
    prev.targetingState !== next.targetingState ||
    prev.propertyDisposalOverlay !== next.propertyDisposalOverlay ||
    prev.textureCacheVersion !== next.textureCacheVersion;

  const fog =
    prev.mapId !== next.mapId ||
    prev.theme !== next.theme ||
    prev.secretDiscoveredMask !== next.secretDiscoveredMask ||
    prev.textureCacheVersion !== next.textureCacheVersion;

  const tokens =
    prev.mapId !== next.mapId ||
    prev.playerOrderKey !== next.playerOrderKey ||
    prev.activePlayerId !== next.activePlayerId ||
    prev.isGameOver !== next.isGameOver ||
    prev.playersRef !== next.playersRef ||
    prev.visualTokenOverridesKey !== next.visualTokenOverridesKey ||
    prev.textureCacheVersion !== next.textureCacheVersion;

  const highlights =
    prev.mapId !== next.mapId ||
    prev.targetingState !== next.targetingState ||
    prev.junctionKey !== next.junctionKey ||
    prev.hoveredJunctionOptionIndex !== next.hoveredJunctionOptionIndex ||
    prev.propertyDisposalOverlay !== next.propertyDisposalOverlay ||
    prev.disposalNodesRef !== next.disposalNodesRef;

  return {
    sky,
    island,
    topology,
    nodes,
    fog,
    tokens,
    highlights,
  };
}
