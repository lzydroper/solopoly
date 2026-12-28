import { isBuyableTerrain, OUTER_ISLAND_IDS } from '../config/entities.ts';
import type { MapDefinition } from '../config/mapArchipelagoV2.ts';
import {
  CONTEST_PERIOD, CONTEST_REWARD, HUNT_THRESHOLD, HUNT_REWARD,
  TIDE_PERIOD, TIDE_DURATION, type VoyageMode,
} from '../config/voyage.ts';
import type { IslandId } from '../types/ids.ts';
import type { DomainEvent } from './events.ts';
import type { GameState, PlayerState } from './state.ts';

export function hasVoyageRules(state: GameState) {
  return state.options.voyage === 'frontier' || state.options.voyage === 'storm';
}

// 新委托与下一次潮汐预告同步，闭航后仍留有步行回港的时间。
export function commissionEnd(turn: number, mode: VoyageMode = 'frontier') {
  const period = mode === 'storm' ? TIDE_PERIOD.storm : TIDE_PERIOD.frontier;
  return (Math.floor((turn + 1) / period) + 1) * period - 2;
}

export function commission(turn: number, mode: VoyageMode = 'frontier') {
  const period = mode === 'storm' ? TIDE_PERIOD.storm : TIDE_PERIOD.frontier;
  const i = Math.floor((turn + 1) / period) % OUTER_ISLAND_IDS.length;
  return [OUTER_ISLAND_IDS[i]!, OUTER_ISLAND_IDS[(i + 2) % OUTER_ISLAND_IDS.length]!] as const;
}

export function stampBit(id: IslandId): number {
  return id === 'harbor' ? 0 : 1 << OUTER_ISLAND_IDS.indexOf(id);
}

export function stampMask(stamps: readonly IslandId[]): number {
  let mask = 0;
  for (const id of stamps) mask |= stampBit(id);
  return mask;
}

export function commissionMask(state: GameState): number {
  return hasVoyageRules(state) ? stampMask(commission(state.turn, state.options.voyage)) : 0;
}

export function matchesCommission(state: GameState, player: PlayerState): boolean {
  const required = commissionMask(state);
  return required !== 0 && player.stamps.length === 2 && stampMask(player.stamps) === required;
}

// 先轮换岛，再轮换同一岛上的公开地块，避免某个地图的前几场争夺全在港区。
const contestOrder = ['harbor', ...OUTER_ISLAND_IDS] as const;
export function contest(map: MapDefinition, turn: number) {
  const round = Math.floor((turn - 1) / CONTEST_PERIOD);
  const island = contestOrder[round % contestOrder.length];
  const lands = map.nodes.filter(n => n.islandId === island && !n.isSecret && isBuyableTerrain(n.terrain));
  return lands[Math.floor(round / contestOrder.length) % lands.length];
}

export function huntedLeader(state: GameState) {
  const { victoryMode, endlessMode, cashGoal } = state.options;
  if (!hasVoyageRules(state) || victoryMode !== 'dual' || endlessMode || state.huntClaimedTurn === state.turn) {
    return null;
  }
  let leader: PlayerState | null = null;
  for (const id of state.playerOrder) {
    const p = state.players[id];
    if (p && !p.bankrupt && p.cash >= cashGoal * HUNT_THRESHOLD && (!leader || p.cash > leader.cash)) {
      leader = p;
    }
  }
  return leader;
}

// 潮汐与实体桥共用寻路图，只在完整轮次切换时改变。它没有可被道具破坏的实体桥 ID。
const tideKeys = OUTER_ISLAND_IDS.map((_, i) => 'voyage:tide:' + i);

export function tideSchedule(turn: number, mode: VoyageMode | undefined) {
  if (!mode || mode === 'classic') return null;
  const period = TIDE_PERIOD[mode];
  const cycle = Math.floor((turn + 1) / period);
  const offset = turn - cycle * period;
  if (cycle < 1 || offset >= TIDE_DURATION) return null;
  return { index: cycle % tideKeys.length, remaining: TIDE_DURATION - offset, warning: offset === -1 };
}

export function tideNodes(map: MapDefinition, index: number) {
  const find = (i: number) => map.nodes.find(n =>
    n.terrain === 'checkpoint' && n.islandId === OUTER_ISLAND_IDS[i % tideKeys.length],
  );
  const from = find(index);
  const to = find(index + 2);
  return from && to ? { from, to } : null;
}

export function activeTide(map: MapDefinition, bridges: GameState['bridges']) {
  const i = tideKeys.findIndex(id => bridges[id]);
  return i < 0 ? null : tideNodes(map, i);
}

function scheduledKey(turn: number, mode: VoyageMode | undefined) {
  const tide = tideSchedule(turn, mode);
  return tide && !tide.warning ? tideKeys[tide.index] : undefined;
}

export function validTide(bridges: GameState['bridges'], turn: number, mode: VoyageMode | undefined) {
  const key = scheduledKey(turn, mode);
  return (!key || bridges[key] === true) &&
    Object.keys(bridges).every(id => !id.startsWith('voyage:tide:') || id === key);
}

export function awardVoyage(
  state: GameState,
  p: PlayerState,
  events: DomainEvent[],
  reason: 'contest' | 'hunt',
): GameState {
  const timber = reason === 'contest' ? CONTEST_REWARD : HUNT_REWARD;
  events.push({ type: 'reward:granted', playerId: p.id, timber, reason });
  return { ...state, players: { ...state.players, [p.id]: { ...p, timber: p.timber + timber } } };
}

export function advanceVoyage(
  state: GameState,
  map: MapDefinition,
  nextTurn: number,
  events: DomainEvent[],
): GameState {
  if (!hasVoyageRules(state)) return state;
  let next = state;
  if (state.turn % CONTEST_PERIOD === 0) {
    const land = contest(map, state.turn);
    const node = land && state.nodes[land.id];
    const owner = node?.ownerId && !node.mortgaged && state.players[node.ownerId];
    if (owner && !owner.bankrupt) next = awardVoyage(state, owner, events, 'contest');
  }
  const key = scheduledKey(nextTurn, state.options.voyage);
  if (validTide(next.bridges, nextTurn, state.options.voyage)) return next;
  const bridges = { ...next.bridges };
  for (const id of tideKeys) delete bridges[id];
  if (key) bridges[key] = true;
  return { ...next, bridges };
}
