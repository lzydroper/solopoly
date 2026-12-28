import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import type { DomainEvent } from '../../src/engine/events.ts';
import { closeRound, recordMoments } from '../../src/engine/logbook.ts';
import { createInitialGameState, type GameState } from '../../src/engine/state.ts';
import { GameStateSchema } from '../../src/storage/schemas.ts';
import { voyageDialogue } from '../../src/ui/hud/voyageDialogue.ts';
import { voyageReport } from '../../src/ui/modals/voyageReport.ts';

const base = createInitialGameState({
  seed: 'voyage-report', humanName: '船长', aiPlayerIds: ['crimson', 'emerald'],
  ruleProfile: 'solo', pressureMode: 'standard', victoryMode: 'dual', cashGoal: 15000,
}, { map: ARCHIPELAGO_V2_MAP, balance: DEFAULT_BALANCE_CONFIG });

const trade = {
  type: 'market:traded', playerId: 'emerald', side: 'SELL', resource: 'crystal',
  quantity: 3, unitPrice: 200, total: 600,
} as const satisfies DomainEvent;

describe('航海纪念票', () => {
  it('兼容没有航海规则和历史记录的旧局，只展示已有轮次', () => {
    const old = GameStateSchema.parse({ ...base, turn: 12 });
    const report = voyageReport(old, 'human', '主动认输');
    expect(report.rows).toEqual([{ turn: 12, cash: old.playerOrder.map(id => old.players[id]!.cash) }]);
    expect(report.expanded).toBe(false);
    expect(report.moments).toEqual([]);
    expect(report.rules).toContain('经典');
  });

  it('跨轮事件按实际轮次记录，战绩随查看席位切换，名场面保留全桌峰值', () => {
    const state: GameState = {
      ...base, turn: 2, logbook: closeRound(base), options: { ...base.options, voyage: 'frontier' },
    };
    const after = recordMoments(state, 1, [
      { type: 'reward:granted', reason: 'contest', playerId: 'human', timber: 2 },
      { type: 'toll:paid', payerId: 'human', ownerId: 'emerald', nodeId: 'harbor_02', amount: 320, shieldUsed: false },
      { type: 'turn:started', turn: 2, playerId: 'emerald', weather: state.weather },
      { type: 'harbor:settled', playerId: 'emerald', stamps: 2, commission: 'timber',
        goldEarned: 350, timberEarned: 3, crystalEarned: 0 },
      trade,
      { type: 'robot:destroyed', playerId: 'emerald', nodeId: 'harbor_06', poolWon: 126 },
      { type: 'property:boughtOut', buyerId: 'emerald', previousOwnerId: 'human', nodeId: 'harbor_02',
        goldPaid: 320, crystalPaid: 1, usedCoupon: false },
      { type: 'reward:granted', reason: 'hunt', playerId: 'emerald', timber: 1 },
      { type: 'bridge:toggled', playerId: 'emerald', bridgeId: 'bridge_03', isOpen: false },
      { type: 'bridge:toggled', playerId: 'emerald', bridgeId: 'bridge_03', isOpen: true },
    ]);
    const parsed = GameStateSchema.parse(after);
    const a = voyageReport(parsed, 'human', '对手获胜');
    const b = voyageReport(parsed, 'emerald', '金币达标胜利');
    expect(a).toMatchObject({ contests: 1, hunts: 0, orders: 0, expanded: true });
    expect(b).toMatchObject({ contests: 0, hunts: 1, orders: 1, title: '赏金猎人' });
    expect(b.stats.map(pair => pair[1])).toEqual([350, 0, 1, 1, 1, 600]);
    expect(b.seats.map(s => s.id)).toEqual(state.playerOrder);
    expect(a.moments).toEqual(b.moments);
    expect(a.moments.map(m => [m.turn, m.amount])).toEqual([[1, 320], [2, 350], [2, 126]]);
    expect(a.moments[0]!.detail).toContain('船长 向 翡翠财阀');
    expect(state.logbook!.records).toEqual({});
  });

  it('拒绝乱序、跨席位、未来轮次或伪造玩家的战绩', () => {
    const state = recordMoments({ ...base, turn: 3 }, 3, [trade]);
    const record = state.logbook!.records.emerald!;
    const row = { turn: 1, cash: [1, 2, 3] };
    for (const rounds of [[row, row], [{ ...row, turn: 3 }], [{ ...row, cash: [1] }]]) {
      expect(GameStateSchema.safeParse({ ...state, logbook: { rounds, records: {} } }).success).toBe(false);
    }
    for (const records of [
      { unknown: record }, { emerald: { ...record, bestTurn: 5 } },
      { emerald: { ...record, tollRecipient: 'unknown' } },
    ]) {
      expect(GameStateSchema.safeParse({ ...state, logbook: { rounds: [], records } }).success).toBe(false);
    }
    expect(GameStateSchema.safeParse({ ...state, huntClaimedTurn: 4 }).success).toBe(false);
  });
});

describe('AI 台词', () => {
  it('只回应匹配的公开事件，遵守冷却且不替真人发言', () => {
    const state = { ...base, turn: 7 };
    const spoken = voyageDialogue(state, trade, 4);
    expect(spoken?.message).toContain('这批货');
    expect(spoken?.nodeId).toBe(base.players.emerald!.position);
    expect(voyageDialogue(state, trade, 5)).toBeNull();
    expect(voyageDialogue(state, { ...trade, side: 'BUY' }, 0)).toBeNull();
    expect(voyageDialogue(state, { ...trade, playerId: 'human' }, 0)).toBeNull();
    const humanSeat = { ...state, players: { ...state.players, emerald: { ...state.players.emerald!, isHuman: true } } };
    expect(voyageDialogue(humanSeat, trade, 0)).toBeNull();
    const bridge = { type: 'bridge:toggled', playerId: 'crimson', bridgeId: 'bridge_01', isOpen: false } as const;
    expect(voyageDialogue(state, bridge, 0)?.message).toContain('我说了算');
    expect(voyageDialogue(state, { ...bridge, isOpen: true }, 0)).toBeNull();
  });
});
