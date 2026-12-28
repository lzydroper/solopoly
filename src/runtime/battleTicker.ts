import { APP_COPY, formatTemplate, WEATHER_NAMES } from '../config/copyTemplates.ts';
import {
  BOUNTY_DEFINITIONS,
  ISLAND_DEFINITIONS,
  ITEM_DEFINITIONS,
  RELIC_DEFINITIONS,
  TALENT_DEFINITIONS,
  TERRAIN_DEFINITIONS,
} from '../config/entities.ts';
import { activeTide, contest, tideNodes, tideSchedule } from '../engine/voyage.ts';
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
export const MAX_BATTLE_LOG_HISTORY = 80 as const;

export type BattleLogTone = 'danger' | 'warning' | 'success' | 'info' | 'neutral';

export interface BattleLogEntry {
  readonly id: string;
  readonly turn: number;
  readonly tone: BattleLogTone;
  readonly major: boolean;
  readonly message: string;
  readonly actorId?: PlayerId;
  readonly focusNodeId?: NodeId;
}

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
 * 机器人大奖爆破、破产淘汰与 AI 逼近 80% 金币急报），绝不刷屏琐碎移动日志。
 */
export function extractBattleTickerEntries(
  _prevState: GameState,
  nextState: GameState,
  events: readonly DomainEvent[],
  config: GameConfig,
  warnedAiIds: readonly PlayerId[],
  viewerPlayerId: PlayerId = 'human',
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
          tone: ev.previousOwnerId === viewerPlayerId ? 'danger' : 'warning',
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
        const branchName = ev.branch === 'fortress' ? '战争要塞' : '聚宝奇观';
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
          tone: ev.victimId === viewerPlayerId ? 'danger' : 'warning',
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

  // AI 金币逼近胜利目标 >= 80%（config.balance.aiWarningGoalRatio）朱红急报（带去重与跌破重触发）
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
      if (!p || pid === viewerPlayerId || p.bankrupt) continue;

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

/**
 * 提取全量实时战况日志流（覆盖掷骰、购地升级、过路费、远征税、盖章清算、黑市交易、
 * 道具/遗物/天赋/奇遇/动桥/机器人等，供玩家走神后完整回看局势脉络）。
 */
export function extractBattleLogEntries(
  prevState: GameState,
  nextState: GameState,
  events: readonly DomainEvent[],
  config: GameConfig,
  viewerPlayerId: PlayerId = 'human',
): readonly BattleLogEntry[] {
  const logs: BattleLogEntry[] = [];
  const turn = nextState.turn;
  const seqStamp = computeStateSeqStamp(nextState);
  const makeId = (slot: string): string => `log_${turn}_${seqStamp}_${slot}`;

  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    if (!ev) continue;

    switch (ev.type) {
      case 'weather:changed': {
        logs.push({
          id: makeId(`ev${i}_weather`),
          turn: ev.turn,
          tone: 'info',
          major: false,
          message: `天象更替：${WEATHER_NAMES[ev.from]} → ${WEATHER_NAMES[ev.to]}`,
        });
        break;
      }

      case 'dice:rolled': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const detail = ev.values.length > 1 ? `（${ev.values.join(' + ')}）` : '';
        logs.push({
          id: makeId(`ev${i}_dice`),
          turn,
          tone: 'neutral',
          major: false,
          message: `${actor} 掷出 ${ev.total} 点${detail}`,
          actorId: ev.playerId,
          focusNodeId: nextState.players[ev.playerId]?.position,
        });
        break;
      }

      case 'tax:collected': {
        if (ev.amount <= 0) break;
        const actor = resolvePlayerName(nextState, ev.playerId);
        logs.push({
          id: makeId(`ev${i}_tax`),
          turn: ev.turn,
          tone: 'neutral',
          major: false,
          message: `${actor} 缴纳野外远征税 -${ev.amount} 金币`,
          actorId: ev.playerId,
          focusNodeId: nextState.players[ev.playerId]?.position,
        });
        break;
      }

      case 'stamp:collected': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const island = ISLAND_DEFINITIONS[ev.islandId]?.name ?? ev.islandId;
        logs.push({
          id: makeId(`ev${i}_stamp`),
          turn,
          tone: 'success',
          major: false,
          message: `${actor} 造访「${island}」检查点，集齐 ${ev.totalStamps}/5 枚区域印章`,
          actorId: ev.playerId,
          focusNodeId: nextState.players[ev.playerId]?.position,
        });
        break;
      }

      case 'harbor:settled': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const parts = [`+${ev.goldEarned} 金币`];
        if (ev.timberEarned > 0) parts.push(`+${ev.timberEarned} 建材`);
        if (ev.crystalEarned > 0) parts.push(`+${ev.crystalEarned} 秘晶`);
        logs.push({
          id: makeId(`ev${i}_harbor`),
          turn,
          tone: 'success',
          major: ev.stamps >= 3,
          message: `${actor} 携 ${ev.stamps} 枚印章回港${ev.commission ? '并交付委托' : '清算'} · ${parts.join(' / ')}`,
          actorId: ev.playerId,
          focusNodeId: nextState.players[ev.playerId]?.position,
        });
        break;
      }

      case 'property:bought': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const node = resolveNodeName(config, ev.nodeId);
        logs.push({
          id: makeId(`ev${i}_buy`),
          turn,
          tone: 'info',
          major: false,
          message: `${actor} 斥资 ${ev.pricePaid} 金币购入「${node}」`,
          actorId: ev.playerId,
          focusNodeId: ev.nodeId,
        });
        break;
      }

      case 'property:upgraded': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const node = resolveNodeName(config, ev.nodeId);
        logs.push({
          id: makeId(`ev${i}_upg`),
          turn,
          tone: 'info',
          major: false,
          message: `${actor} ${ev.isRemote ? '远程' : ''}升级「${node}」至 Lv.${ev.toLevel}`,
          actorId: ev.playerId,
          focusNodeId: ev.nodeId,
        });
        break;
      }

      case 'property:boughtOut': {
        const buyer = resolvePlayerName(nextState, ev.buyerId);
        const target = resolvePlayerName(nextState, ev.previousOwnerId);
        const node = resolveNodeName(config, ev.nodeId);
        logs.push({
          id: makeId(`ev${i}_buyout`),
          turn,
          tone: ev.previousOwnerId === viewerPlayerId ? 'danger' : 'warning',
          major: true,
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
        const branchName = ev.branch === 'fortress' ? '战争要塞' : '聚宝奇观';
        logs.push({
          id: makeId(`ev${i}_evolve`),
          turn,
          tone: 'warning',
          major: true,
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

      case 'property:mortgaged': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const node = resolveNodeName(config, ev.nodeId);
        logs.push({
          id: makeId(`ev${i}_mort`),
          turn,
          tone: 'neutral',
          major: false,
          message: `${actor} 抵押「${node}」筹得 +${ev.goldReceived} 金币`,
          actorId: ev.playerId,
          focusNodeId: ev.nodeId,
        });
        break;
      }

      case 'property:sold': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const node = resolveNodeName(config, ev.nodeId);
        logs.push({
          id: makeId(`ev${i}_sell`),
          turn,
          tone: 'warning',
          major: false,
          message: `${actor} 永久抛售「${node}」变现 +${ev.goldReceived} 金币`,
          actorId: ev.playerId,
          focusNodeId: ev.nodeId,
        });
        break;
      }

      case 'property:redeemed': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const node = resolveNodeName(config, ev.nodeId);
        logs.push({
          id: makeId(`ev${i}_redeem`),
          turn,
          tone: 'info',
          major: false,
          message: `${actor} 支付 ${ev.goldPaid} 金币赎回「${node}」`,
          actorId: ev.playerId,
          focusNodeId: ev.nodeId,
        });
        break;
      }

      case 'toll:paid': {
        const payer = resolvePlayerName(nextState, ev.payerId);
        const owner = resolvePlayerName(nextState, ev.ownerId);
        const node = resolveNodeName(config, ev.nodeId);
        logs.push({
          id: makeId(`ev${i}_toll`),
          turn,
          tone: ev.payerId === viewerPlayerId ? 'danger' : 'neutral',
          major: false,
          message: `${payer} 经过「${node}」向 ${owner} 支付过路费 ${ev.amount} 金币${ev.shieldUsed ? '（护盾减伤）' : ''}`,
          actorId: ev.payerId,
          focusNodeId: ev.nodeId,
        });
        break;
      }

      case 'inspection:paid': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const node = resolveNodeName(config, ev.nodeId);
        logs.push({
          id: makeId(`ev${i}_inspect`),
          turn,
          tone: 'success',
          major: false,
          message: `${actor} 巡视己方「${node}」获得补贴 +${ev.goldEarned} 金币`,
          actorId: ev.playerId,
          focusNodeId: ev.nodeId,
        });
        break;
      }

      case 'market:traded': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const resName = ev.resource === 'timber' ? '建材' : '秘晶';
        const verb = ev.side === 'BUY' ? '购入' : '售出';
        logs.push({
          id: makeId(`ev${i}_mkt`),
          turn,
          tone: 'neutral',
          major: false,
          message: `${actor} 在浮空黑市${verb} ${ev.quantity} ${resName}（${ev.total} 金币）`,
          actorId: ev.playerId,
        });
        break;
      }

      case 'market:manipulatorActivated': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        logs.push({
          id: makeId(`ev${i}_manip`),
          turn,
          tone: 'warning',
          major: false,
          message: `${actor} 发动「市场操盘书」，建材与秘晶市价暴涨（${ev.turnsRemaining} 回合）`,
          actorId: ev.playerId,
        });
        break;
      }

      case 'bridge:toggled': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const bridge = resolveBridgeName(config, ev.bridgeId);
        const template = ev.isOpen ? APP_COPY.tickerBridgeOpened : APP_COPY.tickerBridgeClosed;
        logs.push({
          id: makeId(`ev${i}_bridge`),
          turn,
          tone: ev.isOpen ? 'info' : 'danger',
          major: true,
          message: formatTemplate(template, { actor, bridge }),
          actorId: ev.playerId,
          focusNodeId: resolveBridgeFocusNode(config, ev.bridgeId),
        });
        break;
      }

      case 'plunder:executed': {
        const attacker = resolvePlayerName(nextState, ev.attackerId);
        const target = resolvePlayerName(nextState, ev.targetId);
        logs.push({
          id: makeId(`ev${i}_plunder`),
          turn,
          tone: 'danger',
          major: true,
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
        logs.push({
          id: makeId(`ev${i}_siphon`),
          turn,
          tone: ev.victimId === viewerPlayerId ? 'danger' : 'warning',
          major: true,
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

      case 'robot:duelResolved': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const node = resolveNodeName(config, ev.nodeId);
        logs.push({
          id: makeId(`ev${i}_rduel`),
          turn,
          tone: ev.won ? 'success' : 'warning',
          major: false,
          message: ev.won
            ? `${actor} 在「${node}」猜拳比骰胜出（${ev.challengerRoll} vs ${ev.robotRoll}）`
            : `${actor} 在「${node}」猜拳落败（${ev.challengerRoll} vs ${ev.robotRoll}），缴 ${ev.penaltyGold} 金币入奖池并折返`,
          actorId: ev.playerId,
          focusNodeId: ev.nodeId,
        });
        break;
      }

      case 'robot:destroyed': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const node = resolveNodeName(config, ev.nodeId);
        const template =
          ev.poolWon > 0 ? APP_COPY.tickerRobotJackpot : APP_COPY.tickerRobotDestroyed;
        logs.push({
          id: makeId(`ev${i}_rdestroy`),
          turn,
          tone: ev.poolWon > 0 ? 'danger' : 'info',
          major: true,
          message: formatTemplate(template, { actor, node, pool: ev.poolWon }),
          actorId: ev.playerId,
          focusNodeId: ev.nodeId,
        });
        break;
      }

      case 'barricade:fined': {
        const victim = resolvePlayerName(nextState, ev.victimId);
        const node = resolveNodeName(config, ev.nodeId);
        logs.push({
          id: makeId(`ev${i}_barricade`),
          turn,
          tone: 'warning',
          major: false,
          message: `${victim} 在「${node}」触发绝对路障停步并罚金 ${ev.amount} 金币`,
          actorId: ev.victimId,
          focusNodeId: ev.nodeId,
        });
        break;
      }

      case 'secret:discovered': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const node = resolveNodeName(config, ev.nodeId);
        logs.push({
          id: makeId(`ev${i}_secret`),
          turn,
          tone: 'success',
          major: false,
          message: `${actor} 首登未勘探秘境「${node}」${ev.rewardSummary ? `：${ev.rewardSummary}` : ''}`,
          actorId: ev.playerId,
          focusNodeId: ev.nodeId,
        });
        break;
      }

      case 'item:used': {
        if (ev.itemId === 'market_manipulator' || ev.itemId === 'bridge_decree' || ev.itemId === 'plunder_drone') {
          break;
        }
        const actor = resolvePlayerName(nextState, ev.playerId);
        const itemName = ITEM_DEFINITIONS[ev.itemId]?.name ?? ev.itemId;
        logs.push({
          id: makeId(`ev${i}_item`),
          turn,
          tone: 'info',
          major: false,
          message: `${actor} 使用战术道具「${itemName}」`,
          actorId: ev.playerId,
          focusNodeId: ev.targetNodeId ?? nextState.players[ev.playerId]?.position,
        });
        break;
      }

      case 'terrain:terraformed': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const node = resolveNodeName(config, ev.nodeId);
        const toName = TERRAIN_DEFINITIONS[ev.toTerrain]?.name ?? ev.toTerrain;
        logs.push({
          id: makeId(`ev${i}_terra`),
          turn,
          tone: 'info',
          major: false,
          message: `${actor} 将「${node}」地貌重塑为${toName}`,
          actorId: ev.playerId,
          focusNodeId: ev.nodeId,
        });
        break;
      }

      case 'portal:warped': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const toNode = resolveNodeName(config, ev.toNodeId);
        logs.push({
          id: makeId(`ev${i}_portal`),
          turn,
          tone: 'info',
          major: false,
          message: `${actor} 经传送门跃迁至「${toNode}」${ev.crystalEarned > 0 ? `（+${ev.crystalEarned} 秘晶）` : ''}`,
          actorId: ev.playerId,
          focusNodeId: ev.toNodeId,
        });
        break;
      }

      case 'hazard:struck': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const node = resolveNodeName(config, ev.nodeId);
        logs.push({
          id: makeId(`ev${i}_hazard`),
          turn,
          tone: 'warning',
          major: false,
          message: `${actor} 踏入「${node}」险地：-${ev.goldLost} 金币${ev.crystalFound > 0 ? ` / +${ev.crystalFound} 秘晶` : ''}`,
          actorId: ev.playerId,
          focusNodeId: ev.nodeId,
        });
        break;
      }

      case 'talent:unlocked': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const tName = TALENT_DEFINITIONS[ev.talentId]?.name ?? ev.talentId;
        logs.push({
          id: makeId(`ev${i}_talent`),
          turn,
          tone: 'success',
          major: false,
          message: `${actor} 解锁领主天赋「${tName}」`,
          actorId: ev.playerId,
        });
        break;
      }

      case 'bounty:completed': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const bName = BOUNTY_DEFINITIONS[ev.bountyId]?.name ?? ev.bountyId;
        logs.push({
          id: makeId(`ev${i}_bounty`),
          turn,
          tone: 'success',
          major: false,
          message: `${actor} 完成第 ${ev.order} 环悬赏「${bName}」`,
          actorId: ev.playerId,
        });
        break;
      }

      case 'reward:granted': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        const parts: string[] = [];
        if (ev.itemId) {
          const itemName = ITEM_DEFINITIONS[ev.itemId]?.name ?? ev.itemId;
          parts.push(`道具「${itemName}」`);
        }
        if (ev.relicId) {
          const rName = RELIC_DEFINITIONS[ev.relicId]?.name ?? ev.relicId;
          parts.push(`永久遗物「${rName}」`);
        }
        if (ev.gold && ev.gold > 0) parts.push(`+${ev.gold} 金币`);
        if (ev.timber && ev.timber > 0) parts.push(`+${ev.timber} 建材`);
        if (ev.crystal && ev.crystal > 0) parts.push(`+${ev.crystal} 秘晶`);
        if (parts.length === 0) break;
        const position = ev.reason === 'contest' ? contest(config.map, prevState.turn) : undefined;
        logs.push({
          id: makeId(`ev${i}_reward`),
          turn: ev.reason === 'contest' ? prevState.turn : turn,
          tone: 'success',
          major: Boolean(ev.relicId || ev.reason),
          message: `${actor}${position ? ' 守住争夺地「' + position.name + '」' : ev.reason === 'hunt' ? ' 完成悬赏' : ''} 获得 ${parts.join('、')}`,
          actorId: ev.playerId,
          focusNodeId: position?.id ?? nextState.players[ev.playerId]?.position,
        });
        break;
      }

      case 'game:endlessEntered': {
        const actor = resolvePlayerName(nextState, ev.playerId);
        logs.push({
          id: makeId(`ev${i}_endless`),
          turn: ev.turn,
          tone: 'info',
          major: true,
          message: `${actor} 选择转入无尽模式，取消金币封顶上限`,
          actorId: ev.playerId,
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
        logs.push({
          id: makeId(`ev${i}_bankrupt`),
          turn,
          tone: 'danger',
          major: true,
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

  // 同一轮内每名玩家都会收到 turn:started，只在跨轮时记一次。
  if (prevState.turn !== turn) {
    const tide = tideSchedule(turn, nextState.options.voyage);
    const previous = activeTide(config.map, prevState.bridges);
    const route = tide ? tideNodes(config.map, tide.index) : previous;
    if (route && (tide?.warning || !tide || !previous)) {
      const status = tide?.warning ? '下轮开通' : tide ? '已开通' : '已关闭';
      logs.push({
        id: makeId('tide'), turn, tone: 'info', major: false, focusNodeId: route.from.id,
        message: `潮汐航线${status} · ${route.from.name} 至 ${route.to.name}`,
      });
    }
  }
  return logs;
}

export function appendBattleLogEntries(
  history: readonly BattleLogEntry[],
  incoming: readonly BattleLogEntry[],
  limit: number = MAX_BATTLE_LOG_HISTORY,
): readonly BattleLogEntry[] {
  if (incoming.length === 0) {
    return history;
  }
  const newestFirst = [...incoming].reverse();
  const merged = [...newestFirst, ...history];
  return merged.slice(0, Math.max(1, Math.trunc(limit)));
}
