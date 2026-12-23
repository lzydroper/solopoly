import { MAX_INVENTORY_SIZE } from '../../config/constants.ts';
import { isBuyableTerrain } from '../../config/entities.ts';
import type { MapNode } from '../../config/mapArchipelagoV2.ts';
import { hashSeed } from '../../engine/rng.ts';
import type { GameState, PlayerState } from '../../engine/state.ts';
import { createActiveRunRecord, parseAndMigrateActiveRun } from '../../storage/schemas.ts';
import type {
  EventId,
  ItemId,
  NodeId,
  PlayerId,
  RelicId,
  WeatherId,
} from '../../types/ids.ts';

function updatePlayer(
  state: GameState,
  playerId: PlayerId,
  updater: (player: PlayerState) => PlayerState,
): GameState {
  const existing = state.players[playerId];
  if (!existing) {
    return state;
  }
  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: updater(existing),
    },
  };
}

export function applyDevSetSeed(state: GameState, rawSeed: string): GameState {
  const trimmed = rawSeed.trim();
  if (!trimmed) {
    return state;
  }
  let nextRngState: number;
  if (/^0x[0-9a-f]+$/i.test(trimmed)) {
    const parsedHex = Number.parseInt(trimmed.slice(2), 16);
    nextRngState = Number.isSafeInteger(parsedHex) ? hashSeed(parsedHex) : hashSeed(trimmed);
  } else {
    const asNumber = Number(trimmed);
    nextRngState =
      /^\d+$/.test(trimmed) && Number.isSafeInteger(asNumber)
        ? hashSeed(asNumber)
        : hashSeed(trimmed);
  }
  return {
    ...state,
    rngState: nextRngState,
  };
}

export function applyDevResourceDelta(
  state: GameState,
  playerId: PlayerId,
  delta: { readonly cash?: number; readonly timber?: number; readonly crystal?: number },
): GameState {
  return updatePlayer(state, playerId, (p) => ({
    ...p,
    cash: Math.max(0, Math.round(p.cash + (delta.cash ?? 0))),
    timber: Math.max(0, Math.round(p.timber + (delta.timber ?? 0))),
    crystal: Math.max(0, Math.round(p.crystal + (delta.crystal ?? 0))),
  }));
}

export function applyDevGrantItem(
  state: GameState,
  playerId: PlayerId,
  itemId: ItemId,
): GameState {
  return updatePlayer(state, playerId, (p) => {
    const cap = MAX_INVENTORY_SIZE;
    const nextItems =
      p.items.length < cap ? [...p.items, itemId] : [...p.items.slice(0, cap - 1), itemId];
    return {
      ...p,
      items: nextItems,
    };
  });
}

export function applyDevGrantRelic(
  state: GameState,
  playerId: PlayerId,
  relicId: RelicId,
): GameState {
  return updatePlayer(state, playerId, (p) => {
    if (p.relics.includes(relicId)) {
      return p;
    }
    return {
      ...p,
      relics: [...p.relics, relicId],
    };
  });
}

export function applyDevSetWeather(state: GameState, weather: WeatherId): GameState {
  return {
    ...state,
    weather,
  };
}

export function applyDevTeleport(
  state: GameState,
  playerId: PlayerId,
  targetNodeId: NodeId,
): GameState {
  const existing = state.players[playerId];
  if (!existing || existing.bankrupt || !state.nodes[targetNodeId]) {
    return state;
  }
  return updatePlayer(state, playerId, (p) => ({
    ...p,
    lastNodeId: p.position,
    position: targetNodeId,
  }));
}

export function applyDevTriggerMystery(
  state: GameState,
  playerId: PlayerId,
  eventId: EventId,
): GameState {
  const player = state.players[playerId];
  if (!player || player.bankrupt) {
    return state;
  }
  return {
    ...state,
    activePlayerId: playerId,
    activePlayerIndex: Math.max(0, state.playerOrder.indexOf(playerId)),
    phase: 'LANDING_SETTLEMENT',
    pendingInteraction: {
      kind: 'MYSTERY_CHOICE',
      playerId,
      nodeId: player.position,
      eventId,
    },
  };
}

export function applyDevTriggerEvolution(
  state: GameState,
  playerId: PlayerId,
  mapNodes: readonly MapNode[],
): GameState {
  const player = state.players[playerId];
  if (!player || player.bankrupt) {
    return state;
  }
  const ownedCandidate = Object.values(state.nodes).find(
    (rt) => rt.ownerId === playerId && isBuyableTerrain(rt.terrain) && rt.evolution === null,
  );
  const fallbackMapNode = mapNodes.find((n) => isBuyableTerrain(n.terrain));
  const targetNodeId = ownedCandidate?.nodeId ?? fallbackMapNode?.id;
  if (!targetNodeId) {
    return state;
  }
  const existingNode = state.nodes[targetNodeId];
  if (!existingNode) {
    return state;
  }

  return {
    ...state,
    activePlayerId: playerId,
    activePlayerIndex: Math.max(0, state.playerOrder.indexOf(playerId)),
    phase: 'POST_ROLL_ACTION',
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        cash: Math.max(player.cash, 3000),
        timber: Math.max(player.timber, 12),
        crystal: Math.max(player.crystal, 8),
        remoteUpgradeUsedThisTurn: false,
      },
    },
    nodes: {
      ...state.nodes,
      [targetNodeId]: {
        ...existingNode,
        ownerId: playerId,
        level: 3,
        evolution: null,
        mortgaged: false,
      },
    },
    pendingInteraction: {
      kind: 'LV4_EVOLUTION',
      playerId,
      nodeId: targetNodeId,
      isRemote: false,
    },
  };
}

export function applyDevTriggerDebt(
  state: GameState,
  playerId: PlayerId,
  amountDue: number,
): GameState {
  const player = state.players[playerId];
  if (!player || player.bankrupt) {
    return state;
  }
  const normalizedDue = Math.max(100, Math.round(Number.isFinite(amountDue) ? amountDue : 1200));
  return {
    ...state,
    activePlayerId: playerId,
    activePlayerIndex: Math.max(0, state.playerOrder.indexOf(playerId)),
    phase: 'LANDING_SETTLEMENT',
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        cash: Math.min(player.cash, Math.max(0, normalizedDue - 100)),
      },
    },
    pendingInteraction: {
      kind: 'DEBT_LIQUIDATION',
      playerId,
      creditorId: null,
      amountDue: normalizedDue,
      resumeStep: { kind: 'AFTER_EXPEDITION_TAX' },
    },
  };
}

export function serializeGameStateSnapshot(state: GameState): string {
  return JSON.stringify(createActiveRunRecord(state), null, 2);
}

export function parseGameStateSnapshot(
  rawJson: string,
): { readonly ok: true; readonly state: GameState } | { readonly ok: false; readonly error: string } {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawJson);
  } catch (err) {
    return {
      ok: false,
      error: `JSON 解析失败：${err instanceof Error ? err.message : String(err)}`,
    };
  }

  let candidate: unknown = parsedJson;
  if (
    parsedJson !== null &&
    typeof parsedJson === 'object' &&
    !Array.isArray(parsedJson) &&
    'players' in parsedJson &&
    'nodes' in parsedJson &&
    'options' in parsedJson &&
    !('state' in parsedJson)
  ) {
    try {
      candidate = createActiveRunRecord(parsedJson as GameState);
    } catch {
      candidate = parsedJson;
    }
  }

  const validated = parseAndMigrateActiveRun(candidate);
  if (!validated.ok) {
    return {
      ok: false,
      error: `快照校验失败：${validated.issues}`,
    };
  }
  return {
    ok: true,
    state: validated.data.state,
  };
}
