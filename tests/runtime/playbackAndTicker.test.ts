import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { FIXED_PLAYBACK_MS } from '../../src/config/constants.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import type { DomainEvent } from '../../src/engine/events.ts';
import {
  createInitialGameState,
  type GameConfig,
  type GameState,
} from '../../src/engine/state.ts';
import {
  appendBattleLogEntries,
  appendTickerEntries,
  extractBattleLogEntries,
  extractBattleTickerEntries,
  MAX_BATTLE_LOG_HISTORY,
  MAX_TICKER_HISTORY,
} from '../../src/runtime/battleTicker.ts';
import {
  EventPlaybackController,
  resolveEventPlaybackDurationMs,
  type PlaybackScheduler,
} from '../../src/runtime/playbackController.ts';
import { useGameStore } from '../../src/state/gameStore.ts';

const config: GameConfig = {
  map: ARCHIPELAGO_V2_MAP,
  balance: DEFAULT_BALANCE_CONFIG,
};

interface FakeTimerTask {
  readonly id: number;
  readonly delayMs: number;
  readonly fn: () => void;
  cancelled: boolean;
}

function createFakeScheduler(): {
  readonly scheduler: PlaybackScheduler;
  readonly tasks: FakeTimerTask[];
  readonly runNext: () => FakeTimerTask | null;
  readonly runAll: () => number[];
} {
  const tasks: FakeTimerTask[] = [];
  let nextId = 1;

  const scheduler: PlaybackScheduler = {
    setTimeout: (fn, delayMs) => {
      const task: FakeTimerTask = { id: nextId++, delayMs, fn, cancelled: false };
      tasks.push(task);
      return task;
    },
    clearTimeout: (handle) => {
      const task = handle as FakeTimerTask;
      if (task) task.cancelled = true;
    },
  };

  const runNext = (): FakeTimerTask | null => {
    while (tasks.length > 0) {
      const task = tasks.shift()!;
      if (!task.cancelled) {
        task.fn();
        return task;
      }
    }
    return null;
  };

  const runAll = (): number[] => {
    const delays: number[] = [];
    let task = runNext();
    while (task) {
      delays.push(task.delayMs);
      task = runNext();
    }
    return delays;
  };

  return { scheduler, tasks, runNext, runAll };
}

function makeState(): GameState {
  return createInitialGameState(
    {
      seed: 'story-2-5-ticker',
      humanName: '领主',
      aiPlayerIds: ['crimson', 'astral', 'emerald', 'abyss'],
      ruleProfile: 'solo',
      pressureMode: 'standard',
      victoryMode: 'dual',
      cashGoal: 15000,
    },
    config,
  );
}

describe('Story 2.5 EventPlaybackController (D3 fixed cadence, no speed/fast-forward)', () => {
  it('plays events in strict FIFO order using unified 250ms/step and 500ms settlement durations (preserving cadence under reduced motion)', () => {
    const fake = createFakeScheduler();
    let reduced = false;
    const controller = new EventPlaybackController({
      scheduler: fake.scheduler,
      isReducedMotion: () => reduced,
    });

    // Confirm no fast-forward / speed multiplier APIs exist
    expect('setSpeed' in controller).toBe(false);
    expect('fastForward' in controller).toBe(false);
    expect('skipToEnd' in controller).toBe(false);

    const events: DomainEvent[] = [
      { type: 'dice:rolled', playerId: 'human', values: [3], total: 3 },
      { type: 'token:stepped', playerId: 'human', fromNodeId: 'harbor_01', toNodeId: 'harbor_02', remainingSteps: 2 },
      { type: 'token:stepped', playerId: 'crimson', fromNodeId: 'harbor_01', toNodeId: 'harbor_06', remainingSteps: 1 },
      { type: 'stamp:collected', playerId: 'crimson', islandId: 'peak', totalStamps: 1 },
      { type: 'bridge:toggled', playerId: 'abyss', bridgeId: 'bridge_01', isOpen: false },
      { type: 'turn:ended', turn: 1, playerId: 'crimson' },
    ];

    const seen: string[] = [];
    let completed = false;
    controller.enqueue(events, {
      isHumanActor: (pid) => pid === 'human',
      onEvent: (ev, dur) => seen.push(`${ev.type}:${dur}`),
      onComplete: () => {
        completed = true;
      },
    });

    expect(controller.isPlaying).toBe(true);
    const delays = fake.runAll();
    expect(completed).toBe(true);
    expect(controller.isPlaying).toBe(false);
    expect(delays).toEqual([
      FIXED_PLAYBACK_MS.DICE_ROLL,
      FIXED_PLAYBACK_MS.HUMAN_STEP,
      FIXED_PLAYBACK_MS.AI_STEP,
      FIXED_PLAYBACK_MS.STAMP_BOUNCE,
      FIXED_PLAYBACK_MS.BRIDGE_TOGGLE,
    ]);
    expect(seen).toEqual([
      `dice:rolled:${FIXED_PLAYBACK_MS.DICE_ROLL}`,
      `token:stepped:${FIXED_PLAYBACK_MS.HUMAN_STEP}`,
      `token:stepped:${FIXED_PLAYBACK_MS.AI_STEP}`,
      `stamp:collected:${FIXED_PLAYBACK_MS.STAMP_BOUNCE}`,
      `bridge:toggled:${FIXED_PLAYBACK_MS.BRIDGE_TOGGLE}`,
      'turn:ended:0',
    ]);

    // Verify unified 250ms/step & 500ms core settlement durations (Phase 4.2)
    expect(FIXED_PLAYBACK_MS.STEP_MS).toBe(250);
    expect(FIXED_PLAYBACK_MS.HUMAN_STEP).toBe(250);
    expect(FIXED_PLAYBACK_MS.AI_STEP).toBe(250);
    expect(FIXED_PLAYBACK_MS.SETTLEMENT_PAUSE).toBe(500);
    expect(FIXED_PLAYBACK_MS.DICE_ROLL).toBe(500);
    expect(FIXED_PLAYBACK_MS.BRIDGE_TOGGLE).toBe(500);

    const settlementEvents: DomainEvent[] = [
      { type: 'property:bought', playerId: 'human', nodeId: 'harbor_02', pricePaid: 200 },
      { type: 'property:upgraded', playerId: 'human', nodeId: 'harbor_02', fromLevel: 1, toLevel: 2, isRemote: false, goldPaid: 100, timberPaid: 1, crystalPaid: 0 },
      { type: 'property:boughtOut', buyerId: 'crimson', previousOwnerId: 'human', nodeId: 'harbor_02', goldPaid: 600, crystalPaid: 1, usedCoupon: false },
      { type: 'property:evolved', playerId: 'crimson', nodeId: 'harbor_02', branch: 'fortress', isRemote: false, goldPaid: 800, timberPaid: 4, crystalPaid: 3 },
      { type: 'toll:paid', payerId: 'human', ownerId: 'crimson', nodeId: 'harbor_02', amount: 240, shieldUsed: false },
      { type: 'harbor:settled', playerId: 'human', stamps: 2, goldEarned: 700, timberEarned: 1, crystalEarned: 0 },
      { type: 'plunder:executed', attackerId: 'abyss', targetId: 'human', goldStolen: 200, timberStolen: 1, crystalStolen: 0 },
      { type: 'talent:unlocked', playerId: 'human', talentId: 'expedition_dividend', crystalPaid: 2 },
      { type: 'player:bankrupt', playerId: 'abyss', creditorId: 'crimson', bountyPaid: 500 },
      { type: 'dice:rolled', playerId: 'human', values: [4], total: 4 },
      { type: 'bridge:toggled', playerId: 'abyss', bridgeId: 'bridge_01', isOpen: false },
    ];
    for (const ev of settlementEvents) {
      expect(resolveEventPlaybackDurationMs(ev, (p) => p === 'human', false)).toBe(500);
    }

    // Reduced motion preserves unified cadence across PC & mobile (no artificial speedup) while zero-duration events stay 0
    reduced = true;
    expect(
      resolveEventPlaybackDurationMs(events[0]!, (p) => p === 'human', true),
    ).toBe(FIXED_PLAYBACK_MS.DICE_ROLL);
    expect(
      resolveEventPlaybackDurationMs(events[2]!, (p) => p === 'human', true),
    ).toBe(FIXED_PLAYBACK_MS.AI_STEP);
    expect(
      resolveEventPlaybackDurationMs(events[4]!, (p) => p === 'human', true),
    ).toBe(FIXED_PLAYBACK_MS.BRIDGE_TOGGLE);
    expect(
      resolveEventPlaybackDurationMs(events[5]!, (p) => p === 'human', true),
    ).toBe(0);
  });

  it('cancels pending timers cleanly on cancel() without leaking stale callbacks', () => {
    const fake = createFakeScheduler();
    const controller = new EventPlaybackController({
      scheduler: fake.scheduler,
      isReducedMotion: () => false,
    });

    let completed = false;
    const seen: string[] = [];
    controller.enqueue(
      [
        { type: 'dice:rolled', playerId: 'crimson', values: [4], total: 4 },
        { type: 'token:stepped', playerId: 'crimson', fromNodeId: 'harbor_01', toNodeId: 'harbor_02', remainingSteps: 3 },
      ],
      {
        isHumanActor: () => false,
        onEvent: (ev) => seen.push(ev.type),
        onComplete: () => {
          completed = true;
        },
      },
    );

    expect(seen).toEqual(['dice:rolled']);
    expect(controller.isPlaying).toBe(true);

    controller.cancel();
    expect(controller.isPlaying).toBe(false);
    fake.runAll();

    expect(seen).toEqual(['dice:rolled']);
    expect(completed).toBe(false);
  });

  it('tracks step-by-step visual token overrides during playback and clears them on completion', () => {
    const fake = createFakeScheduler();
    const controller = new EventPlaybackController({
      scheduler: fake.scheduler,
      isReducedMotion: () => false,
    });

    const events: DomainEvent[] = [
      { type: 'token:stepped', playerId: 'crimson', fromNodeId: 'harbor_01', toNodeId: 'harbor_06', remainingSteps: 2 },
      { type: 'token:stepped', playerId: 'crimson', fromNodeId: 'harbor_06', toNodeId: 'harbor_05', remainingSteps: 1 },
      { type: 'token:stepped', playerId: 'crimson', fromNodeId: 'harbor_05', toNodeId: 'harbor_04', remainingSteps: 0 },
    ];

    let visualOverrides: Record<string, string> = { crimson: 'harbor_01' };
    const positionsOverTime: Array<string | undefined> = [];

    controller.enqueue(events, {
      isHumanActor: () => false,
      onEvent: (ev) => {
        if (ev.type === 'token:stepped') {
          visualOverrides = { ...visualOverrides, [ev.playerId]: ev.toNodeId };
          positionsOverTime.push(visualOverrides.crimson);
        }
      },
      onComplete: () => {
        visualOverrides = {};
      },
    });

    // Step 1 fired immediately upon enqueue
    expect(positionsOverTime).toEqual(['harbor_06']);
    fake.runNext();
    expect(positionsOverTime).toEqual(['harbor_06', 'harbor_05']);
    fake.runNext();
    expect(positionsOverTime).toEqual(['harbor_06', 'harbor_05', 'harbor_04']);
    fake.runNext();
    expect(visualOverrides).toEqual({});
    expect(controller.isPlaying).toBe(false);
  });
});

describe('Story 2.5 BattleTicker high-priority filtering, 10-entry cap & 80% warning dedup', () => {
  it('filters only high-priority turning points and caps history to latest 10 entries', () => {
    const prev = makeState();
    const next: GameState = {
      ...prev,
      turn: 9,
      players: {
        ...prev.players,
        emerald: { ...prev.players.emerald!, cash: 12500 }, // 83% >= 80%
      },
    };

    const events: DomainEvent[] = [
      // Noisy routine events should be ignored
      { type: 'dice:rolled', playerId: 'crimson', values: [5], total: 5 },
      { type: 'token:stepped', playerId: 'crimson', fromNodeId: 'harbor_01', toNodeId: 'harbor_02', remainingSteps: 4 },
      { type: 'turn:started', turn: 9, playerId: 'crimson', weather: 'clear' },
      // High-priority turning points
      { type: 'bridge:toggled', playerId: 'abyss', bridgeId: 'bridge_01', isOpen: false },
      { type: 'property:boughtOut', buyerId: 'crimson', previousOwnerId: 'human', nodeId: 'harbor_02', goldPaid: 950, crystalPaid: 1, usedCoupon: false },
      { type: 'property:evolved', playerId: 'crimson', nodeId: 'peak_02', branch: 'fortress', isRemote: true, goldPaid: 900, timberPaid: 8, crystalPaid: 5 },
      { type: 'plunder:executed', attackerId: 'abyss', targetId: 'human', goldStolen: 360, timberStolen: 2, crystalStolen: 1 },
      { type: 'fortress:siphoned', ownerId: 'crimson', victimId: 'human', nodeId: 'peak_02', crystalStolen: 1, timberStolen: 0 },
      { type: 'robot:destroyed', playerId: 'astral', nodeId: 'harbor_04', poolWon: 210 },
      { type: 'player:bankrupt', playerId: 'abyss', creditorId: 'crimson', bountyPaid: 500 },
    ];

    const first = extractBattleTickerEntries(prev, next, events, config, []);
    expect(first.entries.map((e) => e.category)).toEqual([
      'bridge',
      'buyout',
      'evolution',
      'plunder',
      'siphon',
      'robot',
      'bankrupt',
      'warning80',
    ]);
    expect(first.entries[0]?.message).toContain('深渊刺客');
    expect(first.entries[3]?.focusNodeId).toBe(next.players.human?.position);
    expect(first.entries[6]?.focusNodeId).toBe(next.players.abyss?.position);
    expect(first.entries[7]?.message).toContain('翡翠财阀');
    expect(first.entries[7]?.tone).toBe('danger');
    expect(first.nextWarnedAiIds).toEqual(['emerald']);

    // Deterministic pure IDs: identical inputs must produce identical entry IDs
    const repeatPure = extractBattleTickerEntries(prev, next, events, config, []);
    expect(repeatPure.entries.map((e) => e.id)).toEqual(first.entries.map((e) => e.id));

    // Deduplication: staying >= 80% on next command does NOT re-emit warning80
    const second = extractBattleTickerEntries(next, next, [], config, first.nextWarnedAiIds);
    expect(second.entries).toHaveLength(0);
    expect(second.nextWarnedAiIds).toEqual(['emerald']);

    // Dropping below 80% clears warning flag; crossing back above 80% triggers again
    const dropped: GameState = {
      ...next,
      players: {
        ...next.players,
        emerald: { ...next.players.emerald!, cash: 9000 },
      },
    };
    const afterDrop = extractBattleTickerEntries(next, dropped, [], config, second.nextWarnedAiIds);
    expect(afterDrop.nextWarnedAiIds).toEqual([]);
    const reCrossed = extractBattleTickerEntries(dropped, next, [], config, afterDrop.nextWarnedAiIds);
    expect(reCrossed.entries.map((e) => e.category)).toEqual(['warning80']);

    // Endless mode disables 80% warning
    const endlessNext: GameState = {
      ...next,
      options: { ...next.options, endlessMode: true },
    };
    const endlessCheck = extractBattleTickerEntries(prev, endlessNext, [], config, []);
    expect(endlessCheck.entries).toHaveLength(0);

    // History cap strictly keeps latest 10 entries, newest first
    let history = appendTickerEntries([], first.entries);
    history = appendTickerEntries(history, first.entries);
    expect(history).toHaveLength(MAX_TICKER_HISTORY);
    expect(history[0]?.category).toBe('warning80');
  });

  it('extracts full real-time battle logs (including routine dice/tax/buy/toll) capped at MAX_BATTLE_LOG_HISTORY', () => {
    const prev = makeState();
    const next: GameState = { ...prev, turn: 3 };
    const events: DomainEvent[] = [
      { type: 'dice:rolled', playerId: 'human', values: [4], total: 4 },
      { type: 'tax:collected', playerId: 'human', turn: 3, amount: 40 },
      { type: 'property:bought', playerId: 'crimson', nodeId: 'harbor_02', pricePaid: 220 },
      {
        type: 'toll:paid',
        payerId: 'human',
        ownerId: 'crimson',
        nodeId: 'harbor_02',
        amount: 120,
        shieldUsed: false,
      },
      { type: 'bridge:toggled', playerId: 'abyss', bridgeId: 'bridge_01', isOpen: false },
    ];

    const logs = extractBattleLogEntries(prev, next, events, config);
    expect(logs).toHaveLength(5);
    expect(logs[0]?.message).toContain('掷出 4 点');
    expect(logs[1]?.message).toContain('-40 金');
    expect(logs[2]?.message).toContain('购入');
    expect(logs[3]?.tone).toBe('danger');
    expect(logs[4]?.major).toBe(true);

    let merged = appendBattleLogEntries([], logs);
    for (let i = 0; i < 25; i += 1) {
      merged = appendBattleLogEntries(merged, logs);
    }
    expect(merged).toHaveLength(MAX_BATTLE_LOG_HISTORY);
    expect(merged[0]?.major).toBe(true);
  });
});

describe('Story 2.5 useGameStore runtime orchestration (sessionGeneration, playback lock & VICTORY_PROMPT)', () => {
  afterEach(() => {
    useGameStore.getState().cancelRuntime();
    vi.useRealTimers();
  });

  it('blocks duplicate human commands while playback is busy and cancels stale callbacks on startNewGame()', () => {
    vi.useFakeTimers();
    useGameStore.getState().startNewGame({
      seed: 'store-session-old',
      aiPlayerIds: ['crimson', 'emerald'],
    });

    const rollRes = useGameStore.getState().dispatchCommand({
      type: 'ROLL_DICE',
      actorId: 'human',
    });
    expect(rollRes.ok).toBe(true);
    expect(useGameStore.getState().isPlaybackBusy).toBe(true);

    // Human command while playback is busy must be rejected cleanly
    const dupRes = useGameStore.getState().dispatchCommand({
      type: 'END_TURN',
      actorId: 'human',
    });
    expect(dupRes.ok).toBe(false);

    // Restart mid-playback: sessionGeneration invalidates all pending playback/AI timers
    useGameStore.getState().startNewGame({
      seed: 'store-session-new',
      humanName: '新领主',
      aiPlayerIds: ['crimson', 'emerald'],
    });
    expect(useGameStore.getState().isPlaybackBusy).toBe(false);

    vi.advanceTimersByTime(5000);
    const after = useGameStore.getState();
    expect(after.gameState.players.human?.name).toBe('新领主');
    expect(after.gameState.phase).toBe('PRE_ROLL_ACTION');
    expect(after.gameState.turn).toBe(1);
    expect(after.gameState.activePlayerId).toBe('human');
    expect(after.isPlaybackBusy).toBe(false);
    expect(after.visualTokenOverrides).toEqual({});
  });

  it('halts AI auto-scheduling when VICTORY_PROMPT is triggered so human retains modal control', () => {
    vi.useFakeTimers();
    useGameStore.getState().startNewGame({
      seed: 'store-victory-halt',
      aiPlayerIds: ['crimson', 'emerald'],
      cashGoal: 15000,
    });

    const cur = useGameStore.getState();
    // Place human in POST_ROLL_ACTION and give next AI (crimson) cash >= cashGoal so END_TURN triggers VICTORY_PROMPT
    useGameStore.setState({
      gameState: {
        ...cur.gameState,
        phase: 'POST_ROLL_ACTION',
        players: {
          ...cur.gameState.players,
          crimson: {
            ...cur.gameState.players.crimson!,
            cash: 20000,
          },
        },
      },
    });

    const endRes = useGameStore.getState().dispatchCommand({
      type: 'END_TURN',
      actorId: 'human',
    });
    expect(endRes.ok).toBe(true);
    expect(useGameStore.getState().gameState.pendingInteraction?.kind).toBe('VICTORY_PROMPT');

    // Advance timers generously: AI must NEVER auto-resolve VICTORY_PROMPT or flip phase to GAME_OVER
    vi.advanceTimersByTime(5000);
    const after = useGameStore.getState();
    expect(after.gameState.pendingInteraction?.kind).toBe('VICTORY_PROMPT');
    expect(after.gameState.phase).not.toBe('GAME_OVER');
  });
});
