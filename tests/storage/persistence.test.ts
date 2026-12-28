import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { selectAiProfiles } from '../../src/config/aiProfiles.ts';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { SAVE_SCHEMA_VERSION, STORAGE_KEYS } from '../../src/config/constants.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import { isBuyableTerrain } from '../../src/config/entities.ts';
import { executeCommand } from '../../src/engine/reducer.ts';
import {
  createInitialGameState,
  type GameConfig,
  type GameState,
  type PendingInteraction,
} from '../../src/engine/state.ts';
import { runtimeBus } from '../../src/runtime/eventBus.ts';
import { useGameStore } from '../../src/state/gameStore.ts';
import {
  createPersistenceManager,
  type StorageLike,
  type StorageNotice,
} from '../../src/storage/persistence.ts';
import { createActiveRunRecord, createDefaultMetaCompendium, parseAndMigrateActiveRun } from '../../src/storage/schemas.ts';

it('存档与联机协议在严格 CSP 下无需动态编译校验函数', () => {
  expect(z.config().jitless).toBe(true);
});

const TEST_CONFIG: GameConfig = {
  map: ARCHIPELAGO_V2_MAP,
  balance: DEFAULT_BALANCE_CONFIG,
};

function makeState(seed = 'story-4-1-seed'): GameState {
  return createInitialGameState(
    {
      seed,
      humanName: '远航领主',
      aiPlayerIds: selectAiProfiles(4),
      ruleProfile: 'solo',
      pressureMode: 'standard',
      victoryMode: 'dual',
      cashGoal: 15000,
    },
    TEST_CONFIG,
  );
}

class MemoryStorageMock implements StorageLike {
  readonly data = new Map<string, string>();
  setCalls = 0;
  getCalls = 0;
  removeCalls = 0;
  failOnSet: Error | null = null;
  failOnGet: Error | null = null;

  getItem(key: string): string | null {
    this.getCalls += 1;
    if (this.failOnGet) {
      throw this.failOnGet;
    }
    return this.data.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.setCalls += 1;
    if (this.failOnSet) {
      throw this.failOnSet;
    }
    this.data.set(key, value);
  }

  removeItem(key: string): void {
    this.removeCalls += 1;
    this.data.delete(key);
  }
}

describe('Story 4.1 — 三键隔离持久化引擎、Zod 校验迁移与中断态零丢档自动存读档', () => {
  afterEach(() => {
    useGameStore.getState().cancelRuntime();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('物理隔离三键读写互不污染，且摘要头供大厅零解析直显', () => {
    const storage = new MemoryStorageMock();
    const notices: StorageNotice[] = [];
    const manager = createPersistenceManager({
      storage,
      onNotice: (n) => notices.push(n),
      nowFn: () => 1_700_000_000_000,
    });

    const base = makeState();
    const state: GameState = {
      ...base,
      turn: 9,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          cash: 8420,
          stamps: ['glacier', 'lava', 'peak'],
        },
        [base.playerOrder[1]!]: {
          ...base.players[base.playerOrder[1]!]!,
          bankrupt: true,
        },
      },
    };

    const saveRes = manager.saveActiveRun(state);
    expect(saveRes.ok).toBe(true);

    const comp = createDefaultMetaCompendium(1_700_000_000_000);
    const compRes = manager.saveMetaCompendium({
      ...comp,
      unlockedItems: ['remote_dice', 'rps_robot'],
      unlockedRelics: ['golden_abacus'],
      unlockedMysteries: ['starlight_coffer'],
      unlockedEvolutions: ['fortress'],
      unseenIds: ['item:rps_robot'],
      career: {
        highestCash: 19200,
        highestSingleSettlement: 4600,
        fastestEliminationTurns: 28,
        totalWins: 3,
        totalGamesPlayed: 5,
      },
    });
    expect(compRes.ok).toBe(true);

    const settingsRes = manager.saveSettings({
      bgmVolume: 0.3,
      sfxVolume: 0.85,
      muted: true,
      bgmOrderMode: 'shuffle',
      reducedMotionOverride: true,
      boardTheme: 'parchment',
      onboardingHintsDisabled: true,
      dismissedHintIds: ['R1', 'R2'],
    });
    expect(settingsRes.ok).toBe(true);

    // 验证物理三键完全独立
    expect(storage.data.has(STORAGE_KEYS.ACTIVE_RUN)).toBe(true);
    expect(storage.data.has(STORAGE_KEYS.META_COMPENDIUM)).toBe(true);
    expect(storage.data.has(STORAGE_KEYS.SETTINGS)).toBe(true);
    expect(storage.data.size).toBe(3);

    // 清理战局存档不得影响图鉴与设置
    const clearRes = manager.clearActiveRun();
    expect(clearRes.ok).toBe(true);
    expect(storage.data.has(STORAGE_KEYS.ACTIVE_RUN)).toBe(false);
    expect(storage.data.has(STORAGE_KEYS.META_COMPENDIUM)).toBe(true);
    expect(storage.data.has(STORAGE_KEYS.SETTINGS)).toBe(true);

    // 重新写回并检查摘要头
    manager.saveActiveRun(state);
    const summaryRes = manager.readActiveRunSummary();
    expect(summaryRes.ok).toBe(true);
    if (summaryRes.ok) {
      expect(summaryRes.value).toEqual({
        turn: 9,
        humanName: '远航领主',
        humanCash: 8420,
        stampsCount: 3,
        aliveAiCount: 3,
        totalAiCount: 4,
        victoryMode: 'dual',
        cashGoal: 15000,
        pressureMode: 'standard',
        endlessMode: false,
        hasPendingInteraction: false,
        mapId: 'archipelago_v2',
      });
    }

    const loadedComp = manager.loadMetaCompendium();
    expect(loadedComp.ok).toBe(true);
    if (loadedComp.ok) {
      expect(loadedComp.value.unlockedItems).toEqual(['remote_dice', 'rps_robot']);
      expect(loadedComp.value.career.fastestEliminationTurns).toBe(28);
    }

    const loadedSettings = manager.loadSettings();
    expect(loadedSettings.ok).toBe(true);
    if (loadedSettings.ok) {
      expect(loadedSettings.value.bgmOrderMode).toBe('shuffle');
      expect(loadedSettings.value.reducedMotionOverride).toBe(true);
      expect(loadedSettings.value.onboardingHintsDisabled).toBe(true);
      expect(loadedSettings.value.dismissedHintIds).toEqual(['R1', 'R2']);
    }

    expect(notices).toHaveLength(0);
  });

  it('单次完整 64–72 格战局写入耗时 < 50ms，且微任务节流合并连续写盘', () => {
    const storage = new MemoryStorageMock();
    const microtasks: Array<() => void> = [];
    const manager = createPersistenceManager({
      storage,
      scheduleMicrotask: (cb) => microtasks.push(cb),
    });

    const base = makeState('perf-seed');
    for (let turn = 1; turn <= 5; turn += 1) {
      manager.scheduleActiveRunSave({ ...base, turn });
    }

    // 微任务未触发前不写盘，且仅排队 1 个微任务
    expect(storage.setCalls).toBe(0);
    expect(microtasks).toHaveLength(1);

    // 冲刷微任务，仅写入 1 次最新状态
    microtasks.shift()!();
    expect(storage.setCalls).toBe(1);
    expect(manager.getHealth().lastWriteDurationMs).toBeLessThan(50);

    const loaded = manager.loadActiveRun();
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.value?.state.turn).toBe(5);
    }

    // 验证 flushPendingActiveRunSave 供页面卸载前同步冲刷
    manager.scheduleActiveRunSave({ ...base, turn: 12 });
    const flushed = manager.flushPendingActiveRunSave();
    expect(flushed.ok).toBe(true);
    expect(storage.setCalls).toBe(2);
    const loaded2 = manager.loadActiveRun();
    expect(loaded2.ok && loaded2.value?.state.turn).toBe(12);

    // 同步 saveActiveRun 必须取消更早排队的微任务旧快照，防止旧快照回滚覆盖新状态
    manager.scheduleActiveRunSave({ ...base, turn: 20 });
    expect(microtasks.length).toBeGreaterThanOrEqual(1);
    const syncSave = manager.saveActiveRun({ ...base, turn: 25 });
    expect(syncSave.ok).toBe(true);
    while (microtasks.length > 0) {
      microtasks.shift()!();
    }
    const afterRace = manager.loadActiveRun();
    expect(afterRace.ok && afterRace.value?.state.turn).toBe(25);
  });

  it('100% 原位恢复全部核心中断态（含债务赎身/岔路/护盾/星门/Lv.4进化/胜利提示）并可无缝续跑指令', () => {
    const storage = new MemoryStorageMock();
    const manager = createPersistenceManager({ storage });
    const base = makeState('pending-roundtrip');
    const aiId = base.playerOrder[1]!;
    const buyableNode = TEST_CONFIG.map.nodes.find((n) => n.terrain === 'gold')!;
    const portalNode = TEST_CONFIG.map.nodes.find((n) => n.terrain === 'portal')!;
    const otherPortal = TEST_CONFIG.map.nodes.find(
      (n) => n.terrain === 'portal' && n.id !== portalNode.id,
    )!;
    const startNode = TEST_CONFIG.map.nodes.find((n) => n.terrain === 'start')!;
    const firstNeighbors = TEST_CONFIG.map.edges
      .filter((e) => e.from === startNode.id || e.to === startNode.id)
      .map((e) => (e.from === startNode.id ? e.to : e.from));

    const pendingCases: readonly PendingInteraction[] = [
      {
        kind: 'DEBT_LIQUIDATION',
        playerId: 'human',
        creditorId: aiId,
        amountDue: 120,
        resumeStep: { kind: 'AFTER_TOLL_BUYOUT', nodeId: buyableNode.id, ownerId: aiId },
      },
      {
        kind: 'DEBT_LIQUIDATION',
        playerId: 'human',
        creditorId: null,
        amountDue: 42,
        resumeStep: {
          kind: 'AFTER_ROBOT_DUEL',
          nodeId: buyableNode.id,
          remainingSteps: 2,
          reversedFromNodeId: startNode.id,
          robotReversalsThisMove: 1,
          stoppedByBarricade: false,
        },
      },
      {
        kind: 'JUNCTION_CHOICE',
        playerId: 'human',
        nodeId: startNode.id,
        remainingSteps: 3,
        options: firstNeighbors.slice(0, 2),
        lookaheads: {
          [firstNeighbors[0]!]: {
            firstStepNodeId: firstNeighbors[0]!,
            maxDepth: 3,
            reachableNodeIds: [firstNeighbors[0]!],
            checkpoints: [],
            secrets: [],
            buyableNodes: [],
            facilities: [],
            chokepoints: [],
            portals: [],
            hazards: [],
          },
        },
      },
      {
        kind: 'SHIELD_CHOICE',
        playerId: 'human',
        nodeId: buyableNode.id,
        rawToll: 800,
        shieldedToll: 400,
      },
      {
        kind: 'PORTAL_CHOICE',
        playerId: 'human',
        nodeId: portalNode.id,
        targetNodeId: otherPortal.id,
      },
      {
        kind: 'LV4_EVOLUTION',
        playerId: 'human',
        nodeId: buyableNode.id,
        isRemote: false,
      },
      {
        kind: 'VICTORY_PROMPT',
        winnerId: 'human',
        reason: 'CASH_GOAL',
      },
    ];

    for (const pending of pendingCases) {
      const saved: GameState = {
        ...base,
        phase: pending.kind === 'JUNCTION_CHOICE' ? 'MOVING' : 'LANDING_SETTLEMENT',
        pendingInteraction: pending,
      };
      expect(manager.saveActiveRun(saved).ok).toBe(true);
      const loaded = manager.loadActiveRun();
      expect(loaded.ok).toBe(true);
      if (loaded.ok) {
        expect(loaded.value?.summary.hasPendingInteraction).toBe(true);
        expect(loaded.value?.state.pendingInteraction).toEqual(pending);
      }
    }

    // 深度验证：债务赎身中断态读档恢复后，直接派发 RESOLVE_DEBT 原位清偿并续跑强买抉择
    const debtState: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          cash: 50,
          timber: 10,
          crystal: 5,
          position: buyableNode.id,
        },
      },
      nodes: {
        ...base.nodes,
        [buyableNode.id]: {
          ...base.nodes[buyableNode.id]!,
          ownerId: aiId,
          level: 1,
        },
      },
      pendingInteraction: {
        kind: 'DEBT_LIQUIDATION',
        playerId: 'human',
        creditorId: aiId,
        amountDue: 100,
        resumeStep: { kind: 'AFTER_TOLL_BUYOUT', nodeId: buyableNode.id, ownerId: aiId },
      },
      lastSeqByPlayer: {
        ...base.lastSeqByPlayer,
        human: 7,
      },
    };
    manager.saveActiveRun(debtState);
    const restoredDebt = manager.loadActiveRun();
    expect(restoredDebt.ok && restoredDebt.value !== null).toBe(true);
    if (restoredDebt.ok && restoredDebt.value) {
      const resolved = executeCommand(
        restoredDebt.value.state,
        {
          type: 'RESOLVE_DEBT',
          actorId: 'human',
          clientSeq: 8,
          sellTimber: 5,
          sellCrystal: 0,
          mortgageNodeIds: [],
        },
        TEST_CONFIG,
      );
      expect(resolved.ok).toBe(true);
      if (resolved.ok) {
        expect(resolved.value.nextState.pendingInteraction?.kind).not.toBe('DEBT_LIQUIDATION');
      }

      // 同步验证 gameStore.hydrateSavedRun 正确续接 clientSeq
      useGameStore.getState().hydrateSavedRun(restoredDebt.value.state);
      expect(useGameStore.getState().gameState.pendingInteraction?.kind).toBe('DEBT_LIQUIDATION');
      expect(useGameStore.getState().nextClientSeq.human).toBe(8);
    }

    // 验证 VICTORY_PROMPT 读档恢复后可无缝转入无尽模式
    const victoryState: GameState = {
      ...base,
      phase: 'PRE_ROLL_ACTION',
      pendingInteraction: {
        kind: 'VICTORY_PROMPT',
        winnerId: 'human',
        reason: 'CASH_GOAL',
      },
    };
    manager.saveActiveRun(victoryState);
    const restoredVictory = manager.loadActiveRun();
    expect(restoredVictory.ok && restoredVictory.value !== null).toBe(true);
    if (restoredVictory.ok && restoredVictory.value) {
      const endless = executeCommand(
        restoredVictory.value.state,
        {
          type: 'RESOLVE_VICTORY_PROMPT',
          actorId: 'human',
          clientSeq: 1,
          enterEndless: true,
        },
        TEST_CONFIG,
      );
      expect(endless.ok).toBe(true);
      if (endless.ok) {
        expect(endless.value.nextState.options.endlessMode).toBe(true);
        expect(endless.value.nextState.pendingInteraction).toBeNull();
      }
    }
  });

  it('支持 v0 旧存档自动迁移到 schemaVersion=1 并回写，同时拒绝未来不兼容版本', () => {
    const storage = new MemoryStorageMock();
    const notices: StorageNotice[] = [];
    const manager = createPersistenceManager({
      storage,
      onNotice: (n) => notices.push(n),
      nowFn: () => 1_700_000_123_000,
    });

    // 1. v0 裸 GameState（无外层 summary / savedAt）
    const legacyBare = { ...makeState('v0-bare'), schemaVersion: 0 };
    storage.data.set(STORAGE_KEYS.ACTIVE_RUN, JSON.stringify(legacyBare));

    const migratedRun = manager.loadActiveRun();
    expect(migratedRun.ok).toBe(true);
    if (migratedRun.ok) {
      expect(migratedRun.value?.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
      expect(migratedRun.value?.summary.humanName).toBe('远航领主');
    }
    // 迁移后自动回写为 v1 标准结构
    const rewritten = JSON.parse(storage.data.get(STORAGE_KEYS.ACTIVE_RUN)!) as {
      schemaVersion: number;
      summary: unknown;
    };
    expect(rewritten.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(rewritten.summary).toBeDefined();

    // 2. v0 图鉴与设置缺失新增字段自动补齐
    storage.data.set(
      STORAGE_KEYS.META_COMPENDIUM,
      JSON.stringify({ unlockedItems: ['double_dice'], career: { totalWins: 2 } }),
    );
    const migratedComp = manager.loadMetaCompendium();
    expect(migratedComp.ok).toBe(true);
    if (migratedComp.ok) {
      expect(migratedComp.value.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
      expect(migratedComp.value.unlockedItems).toEqual(['double_dice']);
      expect(migratedComp.value.career.totalWins).toBe(2);
      expect(migratedComp.value.career.fastestEliminationTurns).toBeNull();
    }

    storage.data.set(STORAGE_KEYS.SETTINGS, JSON.stringify({ bgmVolume: 0.6 }));
    const migratedSettings = manager.loadSettings();
    expect(migratedSettings.ok).toBe(true);
    if (migratedSettings.ok) {
      expect(migratedSettings.value.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
      expect(migratedSettings.value.bgmVolume).toBe(0.6);
      expect(migratedSettings.value.sfxVolume).toBe(0.7);
      expect(migratedSettings.value.onboardingHintsDisabled).toBe(false);
    }

    // 3. 未来版本（schemaVersion: 99）拒绝并触发坏档清理
    storage.data.set(
      STORAGE_KEYS.ACTIVE_RUN,
      JSON.stringify({ schemaVersion: 99, savedAt: 1, summary: {}, state: {} }),
    );
    const futureRes = manager.loadActiveRun();
    expect(futureRes.ok).toBe(false);
    if (!futureRes.ok) {
      expect(futureRes.error.code).toBe('SAVE_CORRUPTED');
    }
    expect(storage.data.has(STORAGE_KEYS.ACTIVE_RUN)).toBe(false);
    expect(storage.data.has(`${STORAGE_KEYS.ACTIVE_RUN}:corrupted`)).toBe(true);
    expect(notices.length).toBeGreaterThanOrEqual(1);
  });

  it('检测到 JSON 损毁或非法字段时自动归档清理主键并触发温和提示，绝不抛异常', () => {
    const storage = new MemoryStorageMock();
    const notices: StorageNotice[] = [];
    const manager = createPersistenceManager({
      storage,
      onNotice: (n) => notices.push(n),
    });

    // 场景 A: 截断的非合法 JSON
    storage.data.set(STORAGE_KEYS.ACTIVE_RUN, '{"schemaVersion":1,"state":{broken');
    const badJson = manager.loadActiveRun();
    expect(badJson.ok).toBe(false);
    if (!badJson.ok) {
      expect(badJson.error.code).toBe('SAVE_CORRUPTED');
    }
    expect(storage.data.has(STORAGE_KEYS.ACTIVE_RUN)).toBe(false);
    expect(storage.data.get(`${STORAGE_KEYS.ACTIVE_RUN}:corrupted`)).toBe(
      '{"schemaVersion":1,"state":{broken',
    );
    expect(notices).toHaveLength(1);
    expect(notices[0]?.tone).toBe('warning');

    // 场景 B: JSON 合法但语义一致性破坏（activePlayerId 不存在于 players 中）
    const tampered = makeState('tampered');
    storage.data.set(
      STORAGE_KEYS.ACTIVE_RUN,
      JSON.stringify({
        schemaVersion: SAVE_SCHEMA_VERSION,
        savedAt: 1000,
        summary: {
          turn: 1,
          humanName: '远航领主',
          humanCash: 1000,
          stampsCount: 0,
          aliveAiCount: 4,
          totalAiCount: 4,
          victoryMode: 'dual',
          cashGoal: 15000,
          pressureMode: 'standard',
          endlessMode: false,
          hasPendingInteraction: false,
        },
        state: {
          ...tampered,
          activePlayerId: 'ghost_player',
        },
      }),
    );
    const badSemantic = manager.loadActiveRun();
    expect(badSemantic.ok).toBe(false);
    if (!badSemantic.ok) {
      expect(badSemantic.error.code).toBe('SAVE_CORRUPTED');
    }
    expect(storage.data.has(STORAGE_KEYS.ACTIVE_RUN)).toBe(false);
    expect(notices).toHaveLength(2);

    // 清理后再次读取返回 ok(null)，可安全开启新局
    const afterPurge = manager.loadActiveRun();
    expect(afterPurge).toEqual({ ok: true, value: null });
  });

  it('无痕模式（SecurityError）与配额超限（QuotaExceededError）无缝退化为内存模式并仅提示一次', () => {
    // 1. QuotaExceededError on setItem
    const quotaStorage = new MemoryStorageMock();
    const quotaErr = new Error('Storage quota exceeded');
    quotaErr.name = 'QuotaExceededError';
    quotaStorage.failOnSet = quotaErr;

    const quotaNotices: StorageNotice[] = [];
    const quotaManager = createPersistenceManager({
      storage: quotaStorage,
      onNotice: (n) => quotaNotices.push(n),
    });

    const state1 = makeState('quota-1');
    const r1 = quotaManager.saveActiveRun(state1);
    expect(r1.ok).toBe(true);
    expect(quotaManager.isMemoryFallback()).toBe(true);
    expect(quotaNotices).toHaveLength(1);
    expect(quotaNotices[0]?.tone).toBe('warning');

    // 第二次写入不再重复弹出降级提示，且内存态可完整读回
    const r2 = quotaManager.saveActiveRun({ ...state1, turn: 4 });
    expect(r2.ok).toBe(true);
    expect(quotaNotices).toHaveLength(1);

    const loadedMem = quotaManager.loadActiveRun();
    expect(loadedMem.ok).toBe(true);
    if (loadedMem.ok) {
      expect(loadedMem.value?.state.turn).toBe(4);
    }

    // 2. SecurityError on getItem（模拟严格无痕模式禁读禁写）
    const privateStorage = new MemoryStorageMock();
    const secErr = new Error('Access is denied for this document.');
    secErr.name = 'SecurityError';
    privateStorage.failOnGet = secErr;
    privateStorage.failOnSet = secErr;

    const privateNotices: StorageNotice[] = [];
    const privateManager = createPersistenceManager({
      storage: privateStorage,
      onNotice: (n) => privateNotices.push(n),
    });

    const initialLoad = privateManager.loadActiveRun();
    expect(initialLoad).toEqual({ ok: true, value: null });
    expect(privateManager.isMemoryFallback()).toBe(true);
    expect(privateNotices).toHaveLength(1);

    const savedInPrivate = privateManager.saveSettings({ muted: true });
    expect(savedInPrivate.ok).toBe(true);
    const loadedInPrivate = privateManager.loadSettings();
    expect(loadedInPrivate.ok && loadedInPrivate.value.muted).toBe(true);
    expect(privateNotices).toHaveLength(1);
  });

  it('配额超限降级时保留其余两键既有本地数据、缓冲启动期通知、并拦截非法语义与垃圾 JSON', () => {
    // 1. 配额仅影响写入时，其余两键既有数据仍可完整读出
    const partialQuotaStorage = new MemoryStorageMock();
    const prep = createPersistenceManager({ storage: partialQuotaStorage });
    prep.saveSettings({ boardTheme: 'parchment', bgmVolume: 0.25 });
    prep.saveMetaCompendium({
      ...createDefaultMetaCompendium(1_700_000_000_000),
      unlockedRelics: ['astral_prism'],
    });

    const quotaErr = new Error('Quota exceeded');
    quotaErr.name = 'QuotaExceededError';
    partialQuotaStorage.failOnSet = quotaErr;

    const quotaNotices: StorageNotice[] = [];
    const degradedManager = createPersistenceManager({
      storage: partialQuotaStorage,
      onNotice: (n) => quotaNotices.push(n),
    });
    expect(degradedManager.saveActiveRun(makeState('quota-preserve')).ok).toBe(true);
    expect(degradedManager.isMemoryFallback()).toBe(true);
    expect(quotaNotices).toHaveLength(1);

    const preservedSettings = degradedManager.loadSettings();
    expect(preservedSettings.ok && preservedSettings.value.boardTheme).toBe('parchment');
    expect(preservedSettings.ok && preservedSettings.value.bgmVolume).toBe(0.25);

    const preservedComp = degradedManager.loadMetaCompendium();
    expect(preservedComp.ok && preservedComp.value.unlockedRelics).toEqual(['astral_prism']);

    // 2. 启动期尚无 ui:showToast 监听者时缓冲通知，UI 挂载后通过 flushPendingNotices 送达
    const bootStorage = new MemoryStorageMock();
    bootStorage.data.set(STORAGE_KEYS.ACTIVE_RUN, '{broken_json');
    const bootManager = createPersistenceManager({ storage: bootStorage });
    expect(bootManager.loadActiveRun().ok).toBe(false);

    const delivered: StorageNotice[] = [];
    const unsub = runtimeBus.on('ui:showToast', (n) => delivered.push(n));
    try {
      const drained = bootManager.flushPendingNotices();
      expect(drained).toHaveLength(1);
      expect(delivered).toHaveLength(1);
      expect(delivered[0]?.tone).toBe('warning');
    } finally {
      unsub();
    }

    // 3. 严格无痕模式直接访问 globalThis.localStorage getter 抛 SecurityError 时首次读写发出降级提示
    const origDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        const err = new Error('localStorage blocked');
        err.name = 'SecurityError';
        throw err;
      },
    });
    try {
      const getterNotices: StorageNotice[] = [];
      const blockedMgr = createPersistenceManager({ onNotice: (n) => getterNotices.push(n) });
      expect(blockedMgr.isMemoryFallback()).toBe(true);
      expect(blockedMgr.loadActiveRun()).toEqual({ ok: true, value: null });
      expect(getterNotices).toHaveLength(1);
      expect(blockedMgr.saveSettings({ muted: true }).ok).toBe(true);
      expect(getterNotices).toHaveLength(1);
    } finally {
      if (origDesc) {
        Object.defineProperty(globalThis, 'localStorage', origDesc);
      } else {
        delete (globalThis as Record<string, unknown>).localStorage;
      }
    }

    // 4. 无版本号垃圾 JSON 与非法字段类型必须触发 SAVE_CORRUPTED，v0 合法迁移自动回写 v1
    const cleanStorage = new MemoryStorageMock();
    const cleanNotices: StorageNotice[] = [];
    const cleanMgr = createPersistenceManager({
      storage: cleanStorage,
      onNotice: (n) => cleanNotices.push(n),
    });

    cleanStorage.data.set(STORAGE_KEYS.SETTINGS, JSON.stringify({ garbage: true }));
    expect(cleanMgr.loadSettings().ok).toBe(false);
    expect(cleanStorage.data.has(`${STORAGE_KEYS.SETTINGS}:corrupted`)).toBe(true);

    cleanStorage.data.set(STORAGE_KEYS.SETTINGS, JSON.stringify({ bgmVolume: 'very_loud' }));
    expect(cleanMgr.loadSettings().ok).toBe(false);

    cleanStorage.data.set(STORAGE_KEYS.META_COMPENDIUM, JSON.stringify({ randomKey: 123 }));
    expect(cleanMgr.loadMetaCompendium().ok).toBe(false);

    cleanStorage.data.set(STORAGE_KEYS.SETTINGS, JSON.stringify({ bgmVolume: 0.4 }));
    expect(cleanMgr.loadSettings().ok).toBe(true);
    const rewrittenSettings = JSON.parse(cleanStorage.data.get(STORAGE_KEYS.SETTINGS)!) as {
      schemaVersion: number;
    };
    expect(rewrittenSettings.schemaVersion).toBe(SAVE_SCHEMA_VERSION);

    // 5. 语义一致性深度守卫（索引错位 / 节点不存在 / summary.state 为 null）
    const base = makeState('semantic-guard');
    cleanStorage.data.set(
      STORAGE_KEYS.ACTIVE_RUN,
      JSON.stringify({
        schemaVersion: SAVE_SCHEMA_VERSION,
        savedAt: 1000,
        summary: {
          turn: 1,
          humanName: '远航领主',
          humanCash: 1000,
          stampsCount: 0,
          aliveAiCount: 4,
          totalAiCount: 4,
          victoryMode: 'dual',
          cashGoal: 15000,
          pressureMode: 'standard',
          endlessMode: false,
          hasPendingInteraction: false,
        },
        state: null,
      }),
    );
    expect(cleanMgr.readActiveRunSummary().ok).toBe(false);

    cleanStorage.data.set(
      STORAGE_KEYS.ACTIVE_RUN,
      JSON.stringify({
        schemaVersion: SAVE_SCHEMA_VERSION,
        savedAt: 1000,
        summary: {
          turn: 1,
          humanName: '远航领主',
          humanCash: 1000,
          stampsCount: 0,
          aliveAiCount: 4,
          totalAiCount: 4,
          victoryMode: 'dual',
          cashGoal: 15000,
          pressureMode: 'standard',
          endlessMode: false,
          hasPendingInteraction: false,
        },
        state: {
          ...base,
          activePlayerIndex: 1,
          activePlayerId: 'human',
        },
      }),
    );
    expect(cleanMgr.loadActiveRun().ok).toBe(false);
  });

  it('AFTER_ROBOT_DUEL 与 JUNCTION_CHOICE 中断态读档原位续跑，且 AI 回合恢复后可自动步进', () => {
    const storage = new MemoryStorageMock();
    const manager = createPersistenceManager({ storage });
    const base = makeState('resume-in-place');
    const startNode = TEST_CONFIG.map.nodes.find((n) => n.terrain === 'start')!;
    const neighbors = TEST_CONFIG.map.edges
      .filter((e) => e.from === startNode.id || e.to === startNode.id)
      .map((e) => (e.from === startNode.id ? e.to : e.from));
    const buyableNode = TEST_CONFIG.map.nodes.find((n) => n.terrain === 'gold')!;

    // 1. JUNCTION_CHOICE 存取后直接执行 CHOOSE_JUNCTION 续跑
    const junctionState: GameState = {
      ...base,
      phase: 'MOVING',
      pendingInteraction: {
        kind: 'JUNCTION_CHOICE',
        playerId: 'human',
        nodeId: startNode.id,
        remainingSteps: 2,
        options: neighbors.slice(0, 2),
        lookaheads: {},
      },
    };
    expect(manager.saveActiveRun(junctionState).ok).toBe(true);
    const loadedJunction = manager.loadActiveRun();
    expect(loadedJunction.ok && loadedJunction.value !== null).toBe(true);
    if (loadedJunction.ok && loadedJunction.value) {
      const next = executeCommand(
        loadedJunction.value.state,
        {
          type: 'CHOOSE_JUNCTION',
          actorId: 'human',
          clientSeq: 1,
          nextNodeId: neighbors[0]!,
        },
        TEST_CONFIG,
      );
      expect(next.ok).toBe(true);
    }

    // 2. AFTER_ROBOT_DUEL 债务挂起态存取后直接执行 RESOLVE_DEBT 恢复反向与余步
    const robotDebtState: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          cash: 10,
          timber: 5,
          position: buyableNode.id,
        },
      },
      nodes: {
        ...base.nodes,
        [buyableNode.id]: {
          ...base.nodes[buyableNode.id]!,
          rpsRobotPool: 50,
        },
      },
      pendingInteraction: {
        kind: 'DEBT_LIQUIDATION',
        playerId: 'human',
        creditorId: null,
        amountDue: 42,
        resumeStep: {
          kind: 'AFTER_ROBOT_DUEL',
          nodeId: buyableNode.id,
          remainingSteps: 1,
          reversedFromNodeId: startNode.id,
          robotReversalsThisMove: 1,
          stoppedByBarricade: false,
        },
      },
    };
    expect(manager.saveActiveRun(robotDebtState).ok).toBe(true);
    const loadedRobotDebt = manager.loadActiveRun();
    expect(loadedRobotDebt.ok && loadedRobotDebt.value !== null).toBe(true);
    if (loadedRobotDebt.ok && loadedRobotDebt.value) {
      const resolved = executeCommand(
        loadedRobotDebt.value.state,
        {
          type: 'RESOLVE_DEBT',
          actorId: 'human',
          clientSeq: 1,
          sellTimber: 5,
          sellCrystal: 0,
          mortgageNodeIds: [],
        },
        TEST_CONFIG,
      );
      expect(resolved.ok).toBe(true);
      if (resolved.ok) {
        expect(resolved.value.nextState.pendingInteraction?.kind).not.toBe('DEBT_LIQUIDATION');
        expect(resolved.value.nextState.nodes[buyableNode.id]?.rpsRobotPool).toBe(92);
      }
    }

    // 3. 冷启动恢复到 AI 回合时调用 resumeActiveTurn() 触发 AI 自动步进
    vi.useFakeTimers();
    const aiId = base.playerOrder[1]!;
    const aiTurnState: GameState = {
      ...base,
      activePlayerIndex: 1,
      activePlayerId: aiId,
      phase: 'PRE_ROLL_ACTION',
      pendingInteraction: null,
    };
    useGameStore.getState().cancelRuntime();
    useGameStore.setState({
      gameState: aiTurnState,
      isPlaybackBusy: false,
      lastEvents: [],
      nextClientSeq: { human: 1, [aiId]: 1 },
    });
    useGameStore.getState().resumeActiveTurn();
    vi.advanceTimersByTime(200);
    expect(useGameStore.getState().lastEvents.length).toBe(0);
    vi.advanceTimersByTime(350);
    expect(useGameStore.getState().lastEvents.length).toBeGreaterThan(0);
  });

  it('AI 连续赎回 32 次后仍可完成掷骰并交棒', () => {
    vi.useFakeTimers();
    const base = makeState('many-mortgages');
    const aiId = base.playerOrder[1]!;
    const nodes = { ...base.nodes };
    for (const node of Object.values(nodes)) {
      if (isBuyableTerrain(node.terrain)) {
        nodes[node.nodeId] = { ...node, ownerId: aiId, level: 1, mortgaged: true };
      }
    }
    const state: GameState = {
      ...base, nodes, activePlayerIndex: 1, activePlayerId: aiId,
      options: { ...base.options, victoryMode: 'sandbox' },
      players: { ...base.players, [aiId]: { ...base.players[aiId]!, cash: 30000 } },
    };
    useGameStore.getState().hydrateSavedRun(state);
    for (let i = 0; i < 120 && useGameStore.getState().gameState.activePlayerId === aiId; i++) {
      vi.advanceTimersByTime(500);
    }
    const result = useGameStore.getState().gameState;
    expect(result.lastSeqByPlayer[aiId]).toBeGreaterThan(32);
    expect(result.activePlayerId).not.toBe(aiId);
    useGameStore.getState().cancelRuntime();
  });

  it('向后兼容无 mapId/mapSeed 的历史旧存档，读档与水合安全回退至 archipelago_v2', () => {
    const storage = new MemoryStorageMock();
    const manager = createPersistenceManager({ storage });
    const base = makeState('legacy-no-map-fields');
    const { mapId: _dropId, mapSeed: _dropSeed, ...legacyOptions } = base.options;
    const legacyState = {
      ...base,
      options: legacyOptions,
    };
    const legacyEnvelope = {
      schemaVersion: SAVE_SCHEMA_VERSION,
      savedAt: 1_700_000_999_000,
      summary: {
        turn: legacyState.turn,
        humanName: '远航领主',
        humanCash: legacyState.players.human!.cash,
        stampsCount: 0,
        aliveAiCount: 4,
        totalAiCount: 4,
        victoryMode: 'dual',
        cashGoal: 15000,
        pressureMode: 'standard',
        endlessMode: false,
        hasPendingInteraction: false,
      },
      state: legacyState,
    };
    storage.data.set(STORAGE_KEYS.ACTIVE_RUN, JSON.stringify(legacyEnvelope));

    const summaryRes = manager.readActiveRunSummary();
    expect(summaryRes.ok).toBe(true);
    if (summaryRes.ok) {
      expect(summaryRes.value?.mapId).toBeUndefined();
      expect(summaryRes.value?.mapSeed).toBeUndefined();
    }

    const loadRes = manager.loadActiveRun();
    expect(loadRes.ok && loadRes.value !== null).toBe(true);
    if (loadRes.ok && loadRes.value) {
      useGameStore.getState().startNewGame({ mapId: 'twin_rings_v1' });
      expect(useGameStore.getState().config.map.id).toBe('twin_rings_v1');

      useGameStore.getState().hydrateSavedRun(loadRes.value.state);
      expect(useGameStore.getState().config.map.id).toBe('archipelago_v2');
    }
  });

  it('UserSettingsRecord 向后兼容无 preferredPlayerName 的旧设置并持久化保存常用名称', () => {
    const storage = new MemoryStorageMock();
    const manager = createPersistenceManager({ storage });

    // 旧版 v1 设置无 preferredPlayerName 时可无损读取
    const legacySettings = {
      schemaVersion: SAVE_SCHEMA_VERSION,
      updatedAt: 1_700_000_000_000,
      bgmVolume: 0.45,
      sfxVolume: 0.7,
      muted: false,
      bgmPaused: false,
      bgmOrderMode: 'sequential',
      bgmTrackId: null,
      reducedMotionOverride: null,
      boardTheme: 'astral',
      onboardingHintsDisabled: false,
      dismissedHintIds: [],
    };
    storage.data.set(STORAGE_KEYS.SETTINGS, JSON.stringify(legacySettings));

    const loadedLegacy = manager.loadSettings();
    expect(loadedLegacy.ok).toBe(true);
    if (loadedLegacy.ok) {
      expect(loadedLegacy.value.preferredPlayerName).toBeUndefined();
    }

    // 写入常用名称后跨实例读取一致，且不破坏原有其他设置项
    const saved = manager.saveSettings({ preferredPlayerName: '  星海船长  ' });
    expect(saved.ok).toBe(true);
    if (saved.ok) {
      expect(saved.value.preferredPlayerName).toBe('星海船长');
      expect(saved.value.boardTheme).toBe('astral');
    }

    const reloaded = createPersistenceManager({ storage }).loadSettings();
    expect(reloaded.ok).toBe(true);
    if (reloaded.ok) {
      expect(reloaded.value.preferredPlayerName).toBe('星海船长');
    }
  });
});

it('rejects impossible phase, pending interaction and actor combinations on load', () => {
  const state = makeState('invalid-resume');
  const valid = createActiveRunRecord(state);
  expect(parseAndMigrateActiveRun(valid).ok).toBe(true);
  for (const phase of ['MOVING', 'LANDING_SETTLEMENT', 'TURN_START_TAX_AND_WIN_CHECK']) {
    expect(parseAndMigrateActiveRun({ ...valid, state: { ...state, phase } }).ok).toBe(false);
  }
  const pending = { kind: 'FIRST_DISCOVERY_CHOICE', nodeId: 'harbor_09', playerId: 'crimson' };
  expect(parseAndMigrateActiveRun({ ...valid, state: {
    ...state, phase: 'LANDING_SETTLEMENT', pendingInteraction: pending,
  } }).ok).toBe(false);
});
