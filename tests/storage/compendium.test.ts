import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { STORAGE_KEYS } from '../../src/config/constants.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import type { DomainEvent } from '../../src/engine/events.ts';
import {
  ALL_RELIC_IDS,
  createInitialGameState,
  type GameConfig,
  type GameState,
} from '../../src/engine/state.ts';
import {
  buildCompendiumCatalog,
  computeCompendiumTotals,
  extractCompendiumProgress,
  getTabUnseenKeys,
  markCompendiumEntriesSeen,
  recordRunConclusion,
  toCompendiumKey,
} from '../../src/storage/compendium.ts';
import { PersistenceManager, type StorageLike } from '../../src/storage/persistence.ts';
import { createDefaultMetaCompendium } from '../../src/storage/schemas.ts';
import { ITEM_IDS, MYSTERY_EVENT_IDS } from '../../src/types/ids.ts';

const TEST_CONFIG: GameConfig = {
  map: ARCHIPELAGO_V2_MAP,
  balance: DEFAULT_BALANCE_CONFIG,
};

function makeState(): GameState {
  return createInitialGameState(
    {
      seed: 'compendium-test-seed',
      humanName: '测试领主',
      aiPlayerIds: ['crimson', 'emerald'],
      ruleProfile: 'solo',
      pressureMode: 'standard',
      victoryMode: 'dual',
      cashGoal: 15000,
    },
    TEST_CONFIG,
  );
}

class MemoryStorage implements StorageLike {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

describe('compendium SSOT catalog & tracker (Story 4.3)', () => {
  it('marks a previously opened tab seen without reverting newer unlocks or records', () => {
    const manager = new PersistenceManager({ storage: new MemoryStorage() });
    const opened = { ...createDefaultMetaCompendium(), unseenIds: ['item:remote_dice'] };
    const latest = {
      ...opened, unlockedItems: ['remote_dice', 'rps_robot'] as const,
      unseenIds: [...opened.unseenIds, 'item:rps_robot'],
      career: { ...opened.career, highestCash: 4321 },
    };
    expect(manager.saveMetaCompendium(latest).ok).toBe(true);
    manager.markCompendiumSeen(getTabUnseenKeys(opened, 'items'));
    const loaded = manager.loadMetaCompendium();
    expect(loaded.ok && loaded.value).toMatchObject({
      ...latest, updatedAt: expect.any(Number), unseenIds: ['item:rps_robot'],
    });
  });

  it('builds a complete SSOT catalog matching all items, relics, mysteries, and Lv.4 evolutions', () => {
    const catalog = buildCompendiumCatalog(DEFAULT_BALANCE_CONFIG);

    expect(catalog.items).toHaveLength(ITEM_IDS.length);
    expect(catalog.items.some((entry) => entry.id === 'rps_robot')).toBe(true);
    expect(catalog.items.some((entry) => entry.id === 'evolution_blueprint')).toBe(true);
    expect(catalog.relics).toHaveLength(ALL_RELIC_IDS.length);
    expect(catalog.mysteries).toHaveLength(MYSTERY_EVENT_IDS.length);
    expect(catalog.evolutions).toHaveLength(2);
    expect(catalog.totalCount).toBe(
      ITEM_IDS.length + ALL_RELIC_IDS.length + MYSTERY_EVENT_IDS.length + 2,
    );

    // 动态绑定 BalanceConfig：覆盖数值后文案同步更新，零硬编码漂移
    const customCatalog = buildCompendiumCatalog({
      ...DEFAULT_BALANCE_CONFIG,
      fortressTollBonus: 0.75,
      upgradeCost: {
        ...DEFAULT_BALANCE_CONFIG.upgradeCost,
        lv4Crystal: 9,
      },
    });
    const fortress = customCatalog.evolutions.find((e) => e.id === 'fortress');
    expect(fortress?.effectSummary).toContain('+75%');
    expect(fortress?.costSummary).toContain('9 秘晶');
  });

  it('unlocks human items, relics, mysteries, and Lv.4 evolutions without duplicating or leaking AI discoveries', () => {
    const baseState = makeState();
    const initial = createDefaultMetaCompendium(1_700_000_000_000);

    const nextState: GameState = {
      ...baseState,
      players: {
        ...baseState.players,
        human: {
          ...baseState.players.human!,
          cash: 3420,
          items: ['remote_dice', 'rps_robot'],
          relics: ['golden_abacus'],
        },
        crimson: {
          ...baseState.players.crimson!,
          items: ['plunder_drone'],
          relics: ['titan_wrench'],
        },
      },
      pendingInteraction: {
        kind: 'MYSTERY_CHOICE',
        playerId: 'human',
        nodeId: 'glacier_04',
        eventId: 'starlight_coffer',
      },
    };

    const events: DomainEvent[] = [
      { type: 'reward:granted', playerId: 'human', itemId: 'remote_dice', relicId: 'golden_abacus' },
      { type: 'reward:granted', playerId: 'crimson', itemId: 'plunder_drone', relicId: 'titan_wrench' },
      { type: 'property:evolved', playerId: 'human', nodeId: 'harbor_02', branch: 'fortress', isRemote: false, goldPaid: 700, timberPaid: 8, crystalPaid: 5 },
      { type: 'property:evolved', playerId: 'crimson', nodeId: 'lava_02', branch: 'wonder', isRemote: false, goldPaid: 700, timberPaid: 8, crystalPaid: 5 },
      { type: 'harbor:settled', playerId: 'human', stamps: 3, goldEarned: 1850, timberEarned: 2, crystalEarned: 1 },
      { type: 'harbor:settled', playerId: 'crimson', stamps: 5, goldEarned: 9999, timberEarned: 4, crystalEarned: 3 },
    ];

    const res = extractCompendiumProgress(initial, baseState, nextState, events, {
      now: 1_700_000_001_000,
    });

    expect(res.changed).toBe(true);
    expect(res.nextRecord.unlockedItems).toEqual(['remote_dice', 'rps_robot']);
    expect(res.nextRecord.unlockedRelics).toEqual(['golden_abacus']);
    expect(res.nextRecord.unlockedMysteries).toEqual(['starlight_coffer']);
    expect(res.nextRecord.unlockedEvolutions).toEqual(['fortress']);
    // AI 发现的 plunder_drone / titan_wrench / wonder 与 AI 清算额绝不污染人类图鉴
    expect(res.nextRecord.unlockedItems).not.toContain('plunder_drone');
    expect(res.nextRecord.unlockedRelics).not.toContain('titan_wrench');
    expect(res.nextRecord.unlockedEvolutions).not.toContain('wonder');
    expect(res.nextRecord.career.highestCash).toBe(3420);
    expect(res.nextRecord.career.highestSingleSettlement).toBe(1850);

    // 重复触发同条目不产生重复记录，也不会重复写入 unseenIds
    const second = extractCompendiumProgress(res.nextRecord, nextState, nextState, events, {
      now: 1_700_000_002_000,
    });
    expect(second.changed).toBe(false);
    expect(second.newlyUnlockedKeys).toHaveLength(0);
  });

  it('clears unseen badges per tab and computes accurate collection progress totals', () => {
    const base = createDefaultMetaCompendium(1_700_000_000_000);
    const populated = {
      ...base,
      unlockedItems: ['remote_dice', 'rps_robot'] as const,
      unlockedRelics: ['golden_abacus'] as const,
      unseenIds: [
        toCompendiumKey('item', 'remote_dice'),
        toCompendiumKey('item', 'rps_robot'),
        toCompendiumKey('relic', 'golden_abacus'),
      ],
    };

    const beforeTotals = computeCompendiumTotals(populated);
    expect(beforeTotals.unlockedCount).toBe(3);
    expect(beforeTotals.unseenByTab.items).toBe(2);
    expect(beforeTotals.unseenByTab.relics).toBe(1);
    expect(beforeTotals.totalUnseen).toBe(3);

    const itemUnseen = getTabUnseenKeys(populated, 'items');
    const marked = markCompendiumEntriesSeen(populated, itemUnseen, 1_700_000_005_000);
    expect(marked.changed).toBe(true);
    expect(marked.nextRecord.unseenIds).toEqual([toCompendiumKey('relic', 'golden_abacus')]);

    const afterTotals = computeCompendiumTotals(marked.nextRecord);
    expect(afterTotals.unseenByTab.items).toBe(0);
    expect(afterTotals.unseenByTab.relics).toBe(1);
    expect(afterTotals.totalUnseen).toBe(1);
  });

  it('records elimination fastest turns, endless victory without double counting, and surrender', () => {
    const startState = makeState();
    const initial = createDefaultMetaCompendium(1_700_000_000_000);

    // 第 1 局：第 24 回合清场胜利并进入无尽模式
    const prevPromptState: GameState = {
      ...startState,
      turn: 24,
      pendingInteraction: {
        kind: 'VICTORY_PROMPT',
        winnerId: 'human',
        reason: 'ELIMINATION',
      },
    };
    const endlessState: GameState = {
      ...prevPromptState,
      options: { ...prevPromptState.options, endlessMode: true },
      pendingInteraction: null,
    };
    const endlessRes = extractCompendiumProgress(
      initial,
      prevPromptState,
      endlessState,
      [{ type: 'game:endlessEntered', turn: 24, playerId: 'human' }],
      { now: 1_700_000_010_000, conclusionAlreadyRecorded: false },
    );
    expect(endlessRes.recordedConclusion).toBe(true);
    expect(endlessRes.nextRecord.career.totalWins).toBe(1);
    expect(endlessRes.nextRecord.career.totalGamesPlayed).toBe(1);
    expect(endlessRes.nextRecord.career.fastestEliminationTurns).toBe(24);

    // 无尽模式后续破产时，因 conclusionAlreadyRecorded=true 不应重复累加局数或覆盖胜利
    const laterBankrupt: GameState = {
      ...endlessState,
      turn: 40,
      phase: 'GAME_OVER',
      players: {
        ...endlessState.players,
        human: { ...endlessState.players.human!, bankrupt: true, cash: 0 },
      },
    };
    const afterEndlessBankrupt = extractCompendiumProgress(
      endlessRes.nextRecord,
      endlessState,
      laterBankrupt,
      [{ type: 'player:bankrupt', playerId: 'human', creditorId: 'crimson', bountyPaid: 500 }],
      { now: 1_700_000_020_000, conclusionAlreadyRecorded: true },
    );
    expect(afterEndlessBankrupt.nextRecord.career.totalWins).toBe(1);
    expect(afterEndlessBankrupt.nextRecord.career.totalGamesPlayed).toBe(1);

    // 第 2 局：第 18 回合更快清场胜利，刷新最速清场回合
    const fasterWinState: GameState = {
      ...startState,
      turn: 18,
      phase: 'GAME_OVER',
    };
    const fasterRes = extractCompendiumProgress(
      afterEndlessBankrupt.nextRecord,
      { ...startState, turn: 18 },
      fasterWinState,
      [{ type: 'victory:triggered', winnerId: 'human', reason: 'ELIMINATION' }],
      { now: 1_700_000_030_000, conclusionAlreadyRecorded: false },
    );
    expect(fasterRes.nextRecord.career.totalWins).toBe(2);
    expect(fasterRes.nextRecord.career.totalGamesPlayed).toBe(2);
    expect(fasterRes.nextRecord.career.fastestEliminationTurns).toBe(18);

    // 第 3 局：主动认输（仅增加完赛局数与现金峰值，不增加胜局）
    const afterSurrender = recordRunConclusion(
      fasterRes.nextRecord,
      { won: false, reason: 'SURRENDER', turn: 12, humanCash: 9200 },
      1_700_000_040_000,
    );
    expect(afterSurrender.career.totalWins).toBe(2);
    expect(afterSurrender.career.totalGamesPlayed).toBe(3);
    expect(afterSurrender.career.highestCash).toBe(9200);
    expect(afterSurrender.career.fastestEliminationTurns).toBe(18);
  });

  it('resets meta-compendium cleanly via PersistenceManager without touching active-run or settings', () => {
    const storage = new MemoryStorage();
    const mgr = new PersistenceManager({ storage, nowFn: () => 1_700_000_100_000 });
    const runState = makeState();

    mgr.scheduleActiveRunSave(runState);
    mgr.flushPendingActiveRunSave();
    const initialSettings = mgr.loadSettings();
    if (!initialSettings.ok) throw new Error('expected default settings');
    mgr.saveSettings({
      ...initialSettings.value,
      bgmVolume: 0.25,
    });
    mgr.saveMetaCompendium({
      ...createDefaultMetaCompendium(1_700_000_100_000),
      unlockedItems: ['remote_dice'],
      unseenIds: ['item:remote_dice'],
      career: {
        highestCash: 16800,
        highestSingleSettlement: 4200,
        fastestEliminationTurns: 21,
        totalWins: 3,
        totalGamesPlayed: 5,
      },
    });

    const resetRes = mgr.resetMetaCompendium();
    expect(resetRes.ok).toBe(true);
    if (resetRes.ok) {
      expect(resetRes.value.unlockedItems).toEqual([]);
      expect(resetRes.value.unseenIds).toEqual([]);
      expect(resetRes.value.career).toEqual({
        highestCash: 0,
        highestSingleSettlement: 0,
        fastestEliminationTurns: null,
        totalWins: 0,
        totalGamesPlayed: 0,
      });
    }

    // 三键物理隔离：active-run 与 settings 完整保留
    expect(storage.data.has(STORAGE_KEYS.ACTIVE_RUN)).toBe(true);
    const settingsRes = mgr.loadSettings();
    expect(settingsRes.ok && settingsRes.value.bgmVolume).toBe(0.25);
  });

  it('does not credit human win when AI wins VICTORY_PROMPT and human enters endless mode (P2)', () => {
    const startState = makeState();
    const initial = createDefaultMetaCompendium(1_700_000_000_000);

    const aiWinPrompt: GameState = {
      ...startState,
      turn: 19,
      pendingInteraction: {
        kind: 'VICTORY_PROMPT',
        winnerId: 'crimson',
        reason: 'CASH_GOAL',
      },
    };
    const endlessAfterAiWin: GameState = {
      ...aiWinPrompt,
      options: { ...aiWinPrompt.options, endlessMode: true },
      pendingInteraction: null,
    };

    const res = extractCompendiumProgress(
      initial,
      aiWinPrompt,
      endlessAfterAiWin,
      [{ type: 'game:endlessEntered', turn: 19, playerId: 'human' }],
      { now: 1_700_000_200_000, conclusionAlreadyRecorded: false },
    );

    expect(res.recordedConclusion).toBe(true);
    expect(res.nextRecord.career.totalGamesPlayed).toBe(1);
    expect(res.nextRecord.career.totalWins).toBe(0);
    expect(res.nextRecord.career.fastestEliminationTurns).toBeNull();
  });

  it('records defeat immediately when human goes bankrupt while multiple AIs remain alive (P6)', () => {
    const startState = makeState();
    const initial = createDefaultMetaCompendium(1_700_000_000_000);

    const humanBankruptMidGame: GameState = {
      ...startState,
      turn: 14,
      phase: 'PRE_ROLL_ACTION',
      players: {
        ...startState.players,
        human: { ...startState.players.human!, bankrupt: true, cash: 0 },
      },
    };

    const onBankrupt = extractCompendiumProgress(
      initial,
      startState,
      humanBankruptMidGame,
      [{ type: 'player:bankrupt', playerId: 'human', creditorId: 'crimson', bountyPaid: 500 }],
      { now: 1_700_000_300_000, conclusionAlreadyRecorded: false },
    );

    expect(onBankrupt.recordedConclusion).toBe(true);
    expect(onBankrupt.nextRecord.career.totalGamesPlayed).toBe(1);
    expect(onBankrupt.nextRecord.career.totalWins).toBe(0);

    // 后续 AI 互殴分出胜负进入 GAME_OVER 时，由于已记录本局终局，不重复计数
    const eventualGameOver: GameState = {
      ...humanBankruptMidGame,
      turn: 26,
      phase: 'GAME_OVER',
    };
    const afterAiFinish = extractCompendiumProgress(
      onBankrupt.nextRecord,
      humanBankruptMidGame,
      eventualGameOver,
      [{ type: 'victory:triggered', winnerId: 'crimson', reason: 'ELIMINATION' }],
      { now: 1_700_000_400_000, conclusionAlreadyRecorded: onBankrupt.recordedConclusion },
    );
    expect(afterAiFinish.nextRecord.career.totalGamesPlayed).toBe(1);
    expect(afterAiFinish.nextRecord.career.totalWins).toBe(0);
  });

  it('binds Lv.4 yield multipliers from SSOT and deduplicates totals defensively (P8)', () => {
    const catalog = buildCompendiumCatalog(DEFAULT_BALANCE_CONFIG);
    const fortress = catalog.evolutions.find((e) => e.id === 'fortress');
    const wonder = catalog.evolutions.find((e) => e.id === 'wonder');
    expect(fortress?.effectSummary).toContain('×1.15');
    expect(wonder?.effectSummary).toContain('×2.5');
    expect(wonder?.effectSummary).toContain('+1 建材');
    expect(wonder?.effectSummary).toContain('+1 秘晶');

    const dupRecord = {
      ...createDefaultMetaCompendium(1_700_000_000_000),
      unlockedItems: ['remote_dice', 'remote_dice'] as const,
      unseenIds: ['item:remote_dice', 'item:remote_dice'],
    };
    const totals = computeCompendiumTotals(dupRecord, catalog);
    expect(totals.unlockedCount).toBe(1);
    expect(totals.unseenByTab.items).toBe(1);
    expect(totals.totalUnseen).toBe(1);
  });
});
