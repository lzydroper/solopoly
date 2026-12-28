import type { MapNode } from '../config/mapArchipelagoV2.ts';
import { evaluateDangerToll } from '../engine/economy.ts';
import type { GameConfig, GameState } from '../engine/state.ts';
import { buildAdjacencyMap, forwardOptions } from '../engine/topology.ts';
import type { NodeId, PlayerId } from '../types/ids.ts';

export type Junction = Extract<GameState['pendingInteraction'], { kind: 'JUNCTION_CHOICE' }>;

export function chartName(state: GameState, node: MapNode): string {
  return node.isSecret && !state.nodes[node.id]?.secretDiscovered ? '未勘探秘境' : node.name;
}

export type RouteTone = 'gold' | 'stamp' | 'danger' | 'robot' | 'secret';
export interface RouteSegment {
  from: NodeId;
  to: NodeId;
  certain: boolean;
}
export interface RouteForecast {
  segments: RouteSegment[];
  ends: Map<NodeId, RouteTone>;
  hints: string[];
  branches: boolean;
}

// 每层合并同向到达的边。允许绕环，不把后续岔路当作固定线路，也不读取 RNG。
export function forecastRoute(config: GameConfig, state: GameState, fork: Junction, first: NodeId): RouteForecast {
  const result: RouteForecast = { segments: [], ends: new Map(), hints: [], branches: false };
  const player = state.players[fork.playerId];
  if (!player || !fork.options.includes(first)) return result;
  const hints = new Set<string>();
  const graph = buildAdjacencyMap(config.map, state.bridges);
  const nodes = new Map(config.map.nodes.map(node => [node.id, node]));
  let frontier = [{ from: fork.nodeId, to: first }];
  let maxToll = 0;
  for (let step = 1; step <= fork.remainingSteps && frontier.length; step++) {
    const next = new Map<string, { from: NodeId; to: NodeId }>();
    for (const { from, to } of frontier) {
      const node = nodes.get(to);
      const rt = state.nodes[to];
      if (!node || !rt) continue;
      result.segments.push({ from, to, certain: !result.branches });
      const hidden = node.isSecret && !rt.secretDiscovered;
      const blocked = rt.barricadeOwnerId !== null && rt.barricadeOwnerId !== player.id;
      const duel = rt.rpsRobotPool !== null;
      let tone: RouteTone = 'gold';
      if (hidden) {
        tone = 'secret';
        hints.add('未勘探秘境');
      } else if (node.terrain === 'checkpoint' && !player.stamps.includes(node.islandId)) {
        tone = 'stamp';
        hints.add('新印章');
      } else if (node.terrain === 'start') {
        hints.add('回港清算');
      }
      if (blocked) {
        hints.add('路障拦停');
        tone = 'danger';
      }
      if (duel) {
        hints.add('机器人决斗');
        tone = 'robot';
      }
      const options = step === fork.remainingSteps || blocked || duel
        ? [] : forwardOptions(graph.get(to) ?? [], from);
      if (options.length === 0) {
        // 费用只在落地时发生。机器人可能改变方向，预览止于决斗。
        if (!hidden && !duel) {
          const { tollAmount, isDanger } = evaluateDangerToll(state, to, config, player.id);
          maxToll = Math.max(maxToll, tollAmount);
          if (isDanger) tone = 'danger';
          if (node.terrain === 'hazard') {
            hints.add('危险格');
            tone = 'danger';
          }
          if (node.terrain === 'portal') hints.add('星门');
        }
        result.ends.set(to, tone);
      }
      for (const id of options) next.set(to + '>' + id, { from: to, to: id });
    }
    frontier = [...next.values()];
    if (frontier.length > 1) result.branches = true;
  }
  if (maxToll > 0) result.hints.push(`${result.branches ? '最高' : ''}过路费 ${maxToll}`);
  result.hints.push(...hints);
  return result;
}

// 将入边也作为搜索状态，避免建议在岔路原路折返。只规划步行，不预判随机传送和决斗。
export function plotCourse(config: GameConfig, state: GameState, viewer: PlayerId, goal: NodeId): NodeId[] | null {
  const p = state.players[viewer];
  if (!p || p.bankrupt || !state.nodes[goal]) return null;
  const pending = state.pendingInteraction;
  const graph = buildAdjacencyMap(config.map, state.bridges);
  const queue = [{ at: p.position, parent: -1 }];
  const seen = new Set<string>();
  for (let i = 0; i < queue.length; i++) {
    const { at, parent } = queue[i]!;
    if (at === goal) {
      const path: NodeId[] = [];
      for (let j = i; j >= 0; j = queue[j]!.parent) path.push(queue[j]!.at);
      return path.reverse();
    }
    const all = graph.get(at) ?? [];
    let options = forwardOptions(all, queue[parent]?.at ?? p.lastNodeId);
    if (i === 0) {
      if (pending?.kind === 'JUNCTION_CHOICE' && pending.playerId === viewer) options = pending.options;
      else if (p.forcedNextNodeId && all.includes(p.forcedNextNodeId)) options = [p.forcedNextNodeId];
    }
    for (const id of options) {
      const edge = at + '>' + id;
      if (seen.has(edge)) continue;
      seen.add(edge);
      queue.push({ at: id, parent: i });
    }
  }
  return null;
}
