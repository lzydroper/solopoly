import { APP_COPY, formatTemplate } from '../config/copyTemplates.ts';
import type { DomainEvent } from '../engine/events.ts';
import type { GameConfig, GameState } from '../engine/state.ts';
import type { NodeId, PlayerId } from '../types/ids.ts';

export type BattleTickerCategory =
  | 'bridge'
  | 'buyout'
  | 'evolution'
  | 'plunder'
  | 'siphon'
  | 'robot'
  | 'bankrupt'
  | 'warning80';

export type BattleTickerTone = 'danger' | 'warning' | 'info';

export interface BattleTickerEntry {
  readonly id: string;
  readonly turn: number;
  readonly category: BattleTickerCategory;
  readonly tone: BattleTickerTone;
  readonly message: string;
  readonly actorId?: PlayerId;
  readonly focusNodeId?: NodeId;
}

export const MAX_TICKER_HISTORY = 10 as const;

function computeStateSeqStamp(state: GameState): number {
  let total = 0;
  for (const seq of Object.values(state.lastSeqByPlayer)) {
    total += seq;
  }
  return total;
}

function resolvePlayerName(state: GameState, playerId: PlayerId): string {
  return state.players[playerId]?.name ?? playerId;
}

function resolveNodeName(config: GameConfig, nodeId: NodeId): string {
  return config.map.nodes.find((n) => n.id === nodeId)?.name ?? nodeId;
}

function resolveBridgeName(config: GameConfig, bridgeId: string): string {
  return config.map.bridges.find((b) => b.id === bridgeId)?.name ?? bridgeId;
}

function resolveBridgeFocusNode(config: GameConfig, bridgeId: string): NodeId | undefined {
  return config.map.bridges.find((b) => b.id === bridgeId)?.from;
}

/**
 * 纯过滤提取高优战况摘要（仅保留断桥/开桥、强买、Lv.4 进化、掠夺/要塞虹吸、
 * 机器人大奖爆破、破产淘汰与 AI 逼近 80% 净现金急报），绝不刷屏琐碎移动日志。
 */
export function extractBattleTickerEntries(
  _prevState: GameState,
  nextState: GameState,
  events: readonly DomainEvent[],
  config: GameConfig,
  warnedAiIds: readonly PlayerId[],
): {
  readonly entries: readonly BattleTickerEntry[];
  readonly nextWarnedAiIds: readonly PlayerId[];
} {
  const entries: BattleTickerEntry[] = [];
  const turn = nextState.turn;
  const seqStamp = computeStateSeqStamp(nextState);
  const makeId = (slot: string): string => `tk_${turn}_${seqStamp}_${slot}`;

  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    if (!ev) continue;

    switch (ev.type) {
      case 'bridge:toggled': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const bridge = resolveBridgeName(config, ev.bridgeId);
        const template = ev.isOpen ? APP_COPY.tickerBridgeOpened : APP_COPY.tickerBridgeClosed;
        entries.push({
          id: makeId(`ev${i}_bridge`),
          turn,
          category: 'bridge',
          tone: ev.isOpen ? 'info' : 'danger',
          message: formatTemplate(template, { actor, bridge }),
          actorId: ev.playerId,
          focusNodeId: resolveBridgeFocusNode(config, ev.bridgeId),
        });
        break;
      }

      case 'property:boughtOut': {
        const buyer = resolvePlayerName(nextState, ev.buyerId);
        const target = resolvePlayerName(nextState, ev.previousOwnerId);
        const node = resolveNodeName(config, ev.nodeId);
        entries.push({
          id: makeId(`ev${i}_buyout`),
          turn,
          category: 'buyout',
          tone: ev.previousOwnerId === 'human' ? 'danger' : 'warning',
          message: formatTemplate(APP_COPY.tickerHostileBuyout, {
            buyer,
            target,
            node,
            gold: ev.goldPaid,
          }),
          actorId: ev.buyerId,
          focusNodeId: ev.nodeId,
        });
        break;
      }

      case 'property:evolved': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const node = resolveNodeName(config, ev.nodeId);
        const branchName = ev.branch === 'fortress' ? '虹吸收税要塞' : '永动囤积奇观';
        entries.push({
          id: makeId(`ev${i}_evolution`),
          turn,
          category: 'evolution',
          tone: 'warning',
          message: formatTemplate(APP_COPY.tickerLv4Evolved, {
            actor,
            node,
            branch: branchName,
          }),
          actorId: ev.playerId,
          focusNodeId: ev.nodeId,
        });
        break;
      }

      case 'plunder:executed': {
        const attacker = resolvePlayerName(nextState, ev.attackerId);
        const target = resolvePlayerName(nextState, ev.targetId);
        entries.push({
          id: makeId(`ev${i}_plunder`),
          turn,
          category: 'plunder',
          tone: 'danger',
          message: formatTemplate(APP_COPY.tickerPlunderExecuted, {
            attacker,
            target,
            gold: ev.goldStolen,
            timber: ev.timberStolen,
            crystal: ev.crystalStolen,
          }),
          actorId: ev.attackerId,
          focusNodeId: nextState.players[ev.targetId]?.position,
        });
        break;
      }

      case 'fortress:siphoned': {
        const owner = resolvePlayerName(nextState, ev.ownerId);
        const victim = resolvePlayerName(nextState, ev.victimId);
        const node = resolveNodeName(config, ev.nodeId);
        const lootText =
          ev.crystalStolen > 0 ? `${ev.crystalStolen} 秘晶` : `${ev.timberStolen} 建材`;
        entries.push({
          id: makeId(`ev${i}_siphon`),
          turn,
          category: 'siphon',
          tone: ev.victimId === 'human' ? 'danger' : 'warning',
          message: formatTemplate(APP_COPY.tickerFortressSiphoned, {
            owner,
            victim,
            node,
            loot: lootText,
          }),
          actorId: ev.ownerId,
          focusNodeId: ev.nodeId,
        });
        break;
      }

      case 'robot:destroyed': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const node = resolveNodeName(config, ev.nodeId);
        const template =
          ev.poolWon > 0 ? APP_COPY.tickerRobotJackpot : APP_COPY.tickerRobotDestroyed;
        entries.push({
          id: makeId(`ev${i}_robot`),
          turn,
          category: 'robot',
          tone: ev.poolWon > 0 ? 'danger' : 'info',
          message: formatTemplate(template, {
            actor,
            node,
            pool: ev.poolWon,
          }),
          actorId: ev.playerId,
          focusNodeId: ev.nodeId,
        });
        break;
      }

      case 'player:bankrupt': {
        const victim = resolvePlayerName(nextState, ev.playerId);
        const creditor = ev.creditorId ? resolvePlayerName(nextState, ev.creditorId) : '';
        const message = ev.creditorId
          ? formatTemplate(APP_COPY.tickerBankruptByCreditor, {
              victim,
              creditor,
              bounty: ev.bountyPaid,
            })
          : formatTemplate(APP_COPY.tickerBankruptGeneral, { victim });
        entries.push({
          id: makeId(`ev${i}_bankrupt`),
          turn,
          category: 'bankrupt',
          tone: 'danger',
          message,
          actorId: ev.playerId,
          focusNodeId: nextState.players[ev.playerId]?.position,
        });
        break;
      }

      default:
        break;
    }
  }

  // AI 净现金逼近胜利目标 >= 80%（config.balance.aiWarningGoalRatio）朱红急报（带去重与跌破重触发）
  const warnedSet = new Set<PlayerId>(warnedAiIds);
  const nextWarnedSet = new Set<PlayerId>();
  const warningEnabled =
    nextState.options.victoryMode === 'dual' &&
    !nextState.options.endlessMode &&
    nextState.options.cashGoal > 0;
  const warningThreshold = Math.round(
    nextState.options.cashGoal * config.balance.aiWarningGoalRatio,
  );

  if (warningEnabled) {
    for (let i = 0; i < nextState.playerOrder.length; i += 1) {
      const pid = nextState.playerOrder[i];
      if (!pid) continue;
      const p = nextState.players[pid];
      if (!p || p.isHuman || p.bankrupt) continue;

      if (p.cash >= warningThreshold) {
        nextWarnedSet.add(pid);
        if (!warnedSet.has(pid)) {
          const pct = Math.min(999, Math.round((p.cash / nextState.options.cashGoal) * 100));
          entries.push({
            id: makeId(`warn_${pid}`),
            turn,
            category: 'warning80',
            tone: 'danger',
            message: formatTemplate(APP_COPY.tickerAiWarning80, {
              aiName: p.name,
              pct,
              cash: p.cash.toLocaleString('en-US'),
            }),
            actorId: pid,
            focusNodeId: p.position,
          });
        }
      }
    }
  }

  return {
    entries,
    nextWarnedAiIds: [...nextWarnedSet],
  };
}

/**
 * 将最新高优战况按「最新在前」合并，并严格截断保留最近 limit（默认 10）条。
 */
export function appendTickerEntries(
  history: readonly BattleTickerEntry[],
  incoming: readonly BattleTickerEntry[],
  limit: number = MAX_TICKER_HISTORY,
): readonly BattleTickerEntry[] {
  if (incoming.length === 0) {
    return history;
  }
  const newestFirst = [...incoming].reverse();
  const merged = [...newestFirst, ...history];
  return merged.slice(0, Math.max(1, Math.trunc(limit)));
}
