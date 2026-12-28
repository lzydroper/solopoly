import type { DomainEvent } from './events.ts';
import type { GameState } from './state.ts';

export interface VoyageRecord {
  best: number;
  bestTurn: number;
  full: number;
  lands: number;
  robots: number;
  bridges: number;
  sales: number;
  toll: number;
  tollTurn: number;
  tollRecipient?: string;
  prize?: number;
  prizeTurn?: number;
  firstFullTurn?: number;
  commissions?: number;
  contests?: number;
  hunts?: number;
}

export interface Logbook {
  readonly rounds: readonly { turn: number; cash: readonly number[] }[];
  readonly records: Readonly<Record<string, VoyageRecord>>;
}

export function cashSample(state: GameState) {
  return { turn: state.turn, cash: state.playerOrder.map(id => state.players[id]?.cash ?? 0) };
}

// 每个完整轮次仅留一行，按席位顺序压缩。无尽模式以最近 120 轮为窗口。
export function closeRound(state: GameState): Logbook {
  return {
    records: state.logbook?.records ?? {},
    rounds: [...(state.logbook?.rounds ?? []).slice(-119), cashSample(state)],
  };
}

export function recordMoments(state: GameState, turn: number, events: readonly DomainEvent[]): GameState {
  let records: Record<string, VoyageRecord> | undefined;
  let eventTurn = turn;
  function entry(id: string): VoyageRecord {
    records ??= { ...state.logbook?.records };
    const rec = records[id];
    if (rec && rec !== state.logbook?.records[id]) return rec;
    const next = rec ? { ...rec } : {
      best: 0, bestTurn: 0, full: 0, lands: 0, robots: 0,
      bridges: 0, sales: 0, toll: 0, tollTurn: 0,
    };
    records[id] = next;
    return next;
  }
  for (const ev of events) {
    switch (ev.type) {
      case 'turn:started':
        eventTurn = ev.turn;
        break;
      case 'reward:granted': {
        if (!ev.reason) break;
        const p = entry(ev.playerId);
        if (ev.reason === 'hunt') p.hunts = (p.hunts ?? 0) + 1;
        if (ev.reason === 'contest') p.contests = (p.contests ?? 0) + 1;
        break;
      }
      case 'harbor:settled': {
        const p = entry(ev.playerId);
        if (ev.stamps === 5) {
          p.full++;
          p.firstFullTurn ??= eventTurn;
        }
        if (ev.commission) p.commissions = (p.commissions ?? 0) + 1;
        if (ev.goldEarned > p.best) {
          p.best = ev.goldEarned;
          p.bestTurn = eventTurn;
        }
        break;
      }
      case 'toll:paid': {
        const p = entry(ev.payerId);
        if (ev.amount > p.toll) {
          p.toll = ev.amount;
          p.tollTurn = eventTurn;
          p.tollRecipient = ev.ownerId;
        }
        break;
      }
      case 'property:bought': entry(ev.playerId).lands++; break;
      case 'property:boughtOut': entry(ev.buyerId).lands++; break;
      case 'robot:destroyed': {
        const p = entry(ev.playerId);
        p.robots++;
        if (ev.poolWon > (p.prize ?? 0)) {
          p.prize = ev.poolWon;
          p.prizeTurn = eventTurn;
        }
        break;
      }
      case 'bridge:toggled': if (!ev.isOpen) entry(ev.playerId).bridges++; break;
      case 'market:traded': if (ev.side === 'SELL') entry(ev.playerId).sales += ev.total; break;
    }
  }
  return records ? { ...state, logbook: { rounds: state.logbook?.rounds ?? [], records } } : state;
}
