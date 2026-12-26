import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { FIXED_PLAYBACK_MS } from '../../src/config/constants.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import type { DomainEvent } from '../../src/engine/events.ts';
import { createInitialGameState, type GameConfig, type GameState } from '../../src/engine/state.ts';
import { projectPlaybackEventOntoVisualState } from '../../src/runtime/playbackProjection.ts';
import { useGameStore } from '../../src/state/gameStore.ts';
import { gamePersistence } from '../../src/storage/persistence.ts';
import { isOk } from '../../src/types/result.ts';

const TEST_CONFIG: GameConfig = {
  map: ARCHIPELAGO_V2_MAP,
  balance: DEFAULT_BALANCE_CONFIG,
};

function makeState(seed = 'phase4-staging'): GameState {
  return createInitialGameState(
    {
      seed,
      humanName: '测试领主',
      aiPlayerIds: ['crimson', 'astral'],
      ruleProfile: 'solo',
      pressureMode: 'standard',
      victoryMode: 'dual',
      cashGoal: 15000,
    },
    TEST_CONFIG,
  );
}

describe('Phase 4.3 anti-spoiler visual playback staging & authoritative persistence alignment', () => {
  afterEach(() => {
    useGameStore.getState().cancelRuntime();
    vi.useRealTimers();
  });

  it('stages token position and toll/cash deltas per event during playback without spoiling final HUD values at roll time, while persisting authoritative state immediately', () => {
    vi.useFakeTimers();
    useGameStore.getState().startNewGame({
      seed: 'staging-toll-check',
      aiPlayerIds: ['crimson'],
    });

    const cur = useGameStore.getState();
    // Place human on linear corridor peninsula_03 (lastNodeId=peninsula_02) and own peninsula_04 & peninsula_05 by crimson
    // so remote_dice(2) walks peninsula_03 -> peninsula_04 -> peninsula_05 with zero junction pause and pays toll upon landing!
    const ownedNodes = { ...cur.gameState.nodes };
    for (const nid of ['peninsula_04', 'peninsula_05']) {
      if (ownedNodes[nid]) {
        ownedNodes[nid] = {
          ...ownedNodes[nid]!,
          ownerId: 'crimson',
          level: 1,
          evolution: null,
          mortgaged: false,
        };
      }
    }
    const startCash = 2000;
    useGameStore.setState({
      gameState: {
        ...cur.gameState,
        phase: 'PRE_ROLL_ACTION',
        pendingInteraction: null,
        players: {
          ...cur.gameState.players,
          human: {
            ...cur.gameState.players.human!,
            position: 'peninsula_03',
            lastNodeId: 'peninsula_02',
            cash: startCash,
            items: ['remote_dice'],
          },
        },
        nodes: ownedNodes,
      },
    });

    // Use remote_dice to guarantee exact 2 steps: peninsula_03 -> peninsula_04 -> peninsula_05 (crimson toll)
    const useRes = useGameStore.getState().dispatchCommand({
      type: 'USE_ITEM',
      actorId: 'human',
      itemId: 'remote_dice',
      diceValue: 2,
    });
    expect(useRes.ok).toBe(true);

    // Flush active-run save while playback is still at t = 0:
    // persisted state MUST already contain the authoritative post-landing position & toll deduction!
    gamePersistence.flushPendingActiveRunSave();
    const persistedRes = gamePersistence.loadActiveRun();
    expect(isOk(persistedRes)).toBe(true);
    const persistedState = isOk(persistedRes) ? persistedRes.value?.state : null;
    expect(persistedState).not.toBeNull();

    const stepEvents = useGameStore
      .getState()
      .lastEvents.filter((e): e is Extract<DomainEvent, { type: 'token:stepped' }> => e.type === 'token:stepped');
    expect(stepEvents.length).toBe(2);

    // At t = 0 (during item:used / dice:rolled), visual HUD MUST NOT spoil the final destination or toll deduction!
    const atStart = useGameStore.getState();
    expect(atStart.isPlaybackBusy).toBe(true);
    expect(atStart.gameState.players.human?.position).toBe('peninsula_03');
    expect(atStart.gameState.players.human?.cash).toBe(startCash);

    // Advance past item:used (440ms) + dice:rolled (500ms) -> first step fires immediately
    vi.advanceTimersByTime(FIXED_PLAYBACK_MS.ITEM_ACTION + FIXED_PLAYBACK_MS.DICE_ROLL);
    expect(useGameStore.getState().gameState.players.human?.position).toBe('peninsula_04');
    // Still mid-walk: toll has NOT been deducted yet
    expect(useGameStore.getState().gameState.players.human?.cash).toBe(startCash);

    // Advance 1 step (250ms) -> second step lands on peninsula_05; toll fires after step completes (250ms later)
    vi.advanceTimersByTime(FIXED_PLAYBACK_MS.STEP_MS);
    expect(useGameStore.getState().gameState.players.human?.position).toBe('peninsula_05');
    expect(useGameStore.getState().gameState.players.human?.cash).toBe(startCash);

    // Advance another 250ms -> toll:paid event fires and deducts cash on cue (with 500ms settlement pause)
    vi.advanceTimersByTime(FIXED_PLAYBACK_MS.STEP_MS);
    expect(useGameStore.getState().gameState.players.human?.cash).toBe(persistedState!.players.human?.cash);
    expect(useGameStore.getState().gameState.players.human?.cash).toBeLessThan(startCash);
    expect(useGameStore.getState().isPlaybackBusy).toBe(true);

    // Advance 500ms settlement pause -> playback completes cleanly
    vi.advanceTimersByTime(FIXED_PLAYBACK_MS.SETTLEMENT_PAUSE);
    const afterComplete = useGameStore.getState();
    expect(afterComplete.isPlaybackBusy).toBe(false);
    expect(afterComplete.visualTokenOverrides).toEqual({});
    expect(afterComplete.gameState.players.human?.position).toBe(
      persistedState!.players.human?.position,
    );
    expect(afterComplete.gameState.players.human?.cash).toBe(persistedState!.players.human?.cash);
  });

  it('snaps visual gameState to authoritative committed state immediately on cancelRuntime() mid-playback', () => {
    vi.useFakeTimers();
    useGameStore.getState().startNewGame({
      seed: 'staging-cancel-snap',
      aiPlayerIds: ['crimson'],
    });

    const cur = useGameStore.getState();
    useGameStore.setState({
      gameState: {
        ...cur.gameState,
        phase: 'PRE_ROLL_ACTION',
        players: {
          ...cur.gameState.players,
          human: {
            ...cur.gameState.players.human!,
            position: 'harbor_01',
            crystal: 5,
          },
        },
      },
    });

    // UNLOCK_TALENT emits talent:unlocked (500ms)
    const unlockRes = useGameStore.getState().dispatchCommand({
      type: 'UNLOCK_TALENT',
      actorId: 'human',
      talentId: 'expedition_dividend',
    });
    expect(unlockRes.ok).toBe(true);
    expect(useGameStore.getState().isPlaybackBusy).toBe(true);

    // Cancel mid-playback before the 500ms timer completes -> must snap cleanly with zero drift
    useGameStore.getState().cancelRuntime();
    const snapped = useGameStore.getState();
    expect(snapped.isPlaybackBusy).toBe(false);
    expect(snapped.visualTokenOverrides).toEqual({});
    expect(snapped.gameState.players.human?.talents).toContain('expedition_dividend');
    expect(snapped.gameState.players.human?.crystal).toBeLessThan(5);
  });

  it('projects individual domain events without double-counting paired relic:triggered / harvest:surged rewards', () => {
    const base = makeState('projection-unit');
    const target: GameState = {
      ...base,
      bridges: { ...base.bridges, bridge_01: false },
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          cash: base.players.human!.cash + 150,
          timber: base.players.human!.timber + 2,
          stamps: ['glacier'],
        },
      },
      nodes: {
        ...base.nodes,
        harbor_02: {
          ...base.nodes.harbor_02!,
          ownerId: 'human',
          level: 1,
        },
      },
    };

    // relic:triggered + reward:granted pair must only credit once
    let visual = projectPlaybackEventOntoVisualState(
      base,
      { type: 'relic:triggered', playerId: 'human', relicId: 'junction_compass', gold: 80, timber: 1 },
      target,
    );
    expect(visual.players.human?.cash).toBe(base.players.human!.cash);
    expect(visual.players.human?.timber).toBe(base.players.human!.timber);

    visual = projectPlaybackEventOntoVisualState(
      visual,
      { type: 'reward:granted', playerId: 'human', gold: 80, timber: 1 },
      target,
    );
    expect(visual.players.human?.cash).toBe(base.players.human!.cash + 80);
    expect(visual.players.human?.timber).toBe(base.players.human!.timber + 1);

    // harvest:surged + reward:granted pair must only credit once
    visual = projectPlaybackEventOntoVisualState(
      visual,
      { type: 'harvest:surged', playerId: 'human', goldEarned: 70, timberEarned: 1, crystalEarned: 0, usedFallback: false },
      target,
    );
    expect(visual.players.human?.cash).toBe(base.players.human!.cash + 80);

    visual = projectPlaybackEventOntoVisualState(
      visual,
      { type: 'reward:granted', playerId: 'human', gold: 70, timber: 1 },
      target,
    );
    expect(visual.players.human?.cash).toBe(base.players.human!.cash + 150);
    expect(visual.players.human?.timber).toBe(base.players.human!.timber + 2);

    // stamp:collected & bridge:toggled & property:bought
    visual = projectPlaybackEventOntoVisualState(
      visual,
      { type: 'stamp:collected', playerId: 'human', islandId: 'glacier', totalStamps: 1 },
      target,
    );
    expect(visual.players.human?.stamps).toEqual(['glacier']);

    visual = projectPlaybackEventOntoVisualState(
      visual,
      { type: 'bridge:toggled', playerId: 'crimson', bridgeId: 'bridge_01', isOpen: false },
      target,
    );
    expect(visual.bridges.bridge_01).toBe(false);

    visual = projectPlaybackEventOntoVisualState(
      visual,
      { type: 'property:bought', playerId: 'human', nodeId: 'harbor_02', pricePaid: 200 },
      target,
    );
    expect(visual.nodes.harbor_02?.ownerId).toBe('human');
    expect(visual.nodes.harbor_02?.level).toBe(1);
    expect(visual.players.human?.cash).toBe(base.players.human!.cash + 150 - 200);
  });

  it('prevents negative cash, phantom creditor payouts, and double-counting on debt, bankruptcy, buyout coupon, and item overflow paths (H1/L3)', () => {
    const base = makeState('projection-debt-edge');
    const brokeState: GameState = {
      ...base,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          cash: 100,
          timber: 3,
          crystal: 2,
          stamps: ['glacier'],
          shieldStacks: 1,
          items: ['buyout_coupon', 'remote_dice', 'damage_shield', 'double_dice', 'plunder_drone', 'bridge_decree', 'terraform_scroll', 'absolute_barricade'],
        },
        crimson: {
          ...base.players.crimson!,
          cash: 1000,
        },
      },
      nodes: {
        ...base.nodes,
        harbor_02: { ...base.nodes.harbor_02!, ownerId: 'crimson', level: 2, barricadeOwnerId: 'human' },
        harbor_03: { ...base.nodes.harbor_03!, ownerId: 'human', level: 1 },
      },
    };

    // 1. Insufficient cash on toll:paid -> must NOT drop below 0 or pay phantom toll to crimson (shield still consumed)
    const afterBrokeToll = projectPlaybackEventOntoVisualState(
      brokeState,
      { type: 'toll:paid', payerId: 'human', ownerId: 'crimson', nodeId: 'harbor_02', amount: 500, shieldUsed: true },
      brokeState,
    );
    expect(afterBrokeToll.players.human?.cash).toBe(100);
    expect(afterBrokeToll.players.human?.shieldStacks).toBe(0);
    expect(afterBrokeToll.players.crimson?.cash).toBe(1000);

    // Insufficient cash on barricade:fined, tax:collected, hazard:struck (crystal still credited), robot:duelResolved
    const afterBrokeFine = projectPlaybackEventOntoVisualState(
      brokeState,
      { type: 'barricade:fined', victimId: 'human', ownerId: 'crimson', nodeId: 'harbor_02', amount: 300 },
      brokeState,
    );
    expect(afterBrokeFine.players.human?.cash).toBe(100);
    expect(afterBrokeFine.players.crimson?.cash).toBe(1000);

    const afterBrokeTax = projectPlaybackEventOntoVisualState(
      brokeState,
      { type: 'tax:collected', playerId: 'human', turn: 5, amount: 250 },
      brokeState,
    );
    expect(afterBrokeTax.players.human?.cash).toBe(100);

    const afterBrokeHazard = projectPlaybackEventOntoVisualState(
      brokeState,
      { type: 'hazard:struck', playerId: 'human', nodeId: 'peak_05', goldLost: 400, crystalFound: 1 },
      brokeState,
    );
    expect(afterBrokeHazard.players.human?.cash).toBe(100);
    expect(afterBrokeHazard.players.human?.crystal).toBe(3);

    const afterBrokeDuel = projectPlaybackEventOntoVisualState(
      brokeState,
      {
        type: 'robot:duelResolved',
        playerId: 'human',
        nodeId: 'harbor_02',
        challengerRoll: 2,
        robotRoll: 5,
        won: false,
        penaltyGold: 300,
        poolAfter: 300,
        reversed: true,
        pingPongStopped: false,
      },
      brokeState,
    );
    expect(afterBrokeDuel.players.human?.cash).toBe(100);

    // 2. player:bankrupt clears timber/crystal/stamps/shieldStacks, owned tiles, and barricades; pays creditor bounty once
    const afterBankrupt = projectPlaybackEventOntoVisualState(
      afterBrokeToll,
      { type: 'player:bankrupt', playerId: 'human', creditorId: 'crimson', bountyPaid: 500 },
      brokeState,
    );
    expect(afterBankrupt.players.human?.bankrupt).toBe(true);
    expect(afterBankrupt.players.human?.cash).toBe(0);
    expect(afterBankrupt.players.human?.timber).toBe(0);
    expect(afterBankrupt.players.human?.crystal).toBe(0);
    expect(afterBankrupt.players.human?.stamps).toEqual([]);
    expect(afterBankrupt.players.crimson?.cash).toBe(1500);
    expect(afterBankrupt.nodes.harbor_03?.ownerId).toBeNull();
    expect(afterBankrupt.nodes.harbor_02?.barricadeOwnerId).toBeNull();

    // 3. debt:resolved deducts amountPaid without spoiling future token position or double-counting post-resume events
    const inDebtState: GameState = {
      ...brokeState,
      players: {
        ...brokeState.players,
        human: { ...brokeState.players.human!, cash: 600, position: 'peninsula_03' },
      },
      pendingInteraction: {
        kind: 'DEBT_LIQUIDATION',
        playerId: 'human',
        creditorId: 'crimson',
        amountDue: 500,
        resumeStep: {
          kind: 'AFTER_ROBOT_DUEL',
          nodeId: 'peninsula_03',
          remainingSteps: 1,
          reversedFromNodeId: null,
          robotReversalsThisMove: 1,
        },
      },
    };
    const finalAfterResume: GameState = {
      ...inDebtState,
      pendingInteraction: null,
      players: {
        ...inDebtState.players,
        human: { ...inDebtState.players.human!, cash: 180, position: 'peninsula_04' },
        crimson: { ...inDebtState.players.crimson!, cash: 1500 },
      },
    };
    let debtVisual = projectPlaybackEventOntoVisualState(
      inDebtState,
      { type: 'debt:resolved', playerId: 'human', amountPaid: 500 },
      finalAfterResume,
    );
    expect(debtVisual.players.human?.position).toBe('peninsula_03');
    expect(debtVisual.players.human?.cash).toBe(100);
    expect(debtVisual.players.crimson?.cash).toBe(1500);
    debtVisual = projectPlaybackEventOntoVisualState(
      debtVisual,
      { type: 'reward:granted', playerId: 'human', gold: 80 },
      finalAfterResume,
    );
    expect(debtVisual.players.human?.cash).toBe(180);

    // 4. item:overflowResolved does not double-count reward:granted(+80) or duplicate replaced item
    const overflowTarget: GameState = {
      ...brokeState,
      players: {
        ...brokeState.players,
        human: { ...brokeState.players.human!, cash: 180 },
      },
    };
    let overflowDiscard = projectPlaybackEventOntoVisualState(
      brokeState,
      { type: 'item:overflowResolved', playerId: 'human', incomingItemId: 'quantum_teleport', replacedItemId: null, discarded: true },
      overflowTarget,
    );
    expect(overflowDiscard.players.human?.cash).toBe(100);
    overflowDiscard = projectPlaybackEventOntoVisualState(
      overflowDiscard,
      { type: 'reward:granted', playerId: 'human', gold: 80 },
      overflowTarget,
    );
    expect(overflowDiscard.players.human?.cash).toBe(180);

    let overflowReplace = projectPlaybackEventOntoVisualState(
      brokeState,
      { type: 'item:overflowResolved', playerId: 'human', incomingItemId: 'quantum_teleport', replacedItemId: 'remote_dice', discarded: false },
      brokeState,
    );
    overflowReplace = projectPlaybackEventOntoVisualState(
      overflowReplace,
      { type: 'reward:granted', playerId: 'human', itemId: 'quantum_teleport' },
      brokeState,
    );
    expect(overflowReplace.players.human?.items).toContain('quantum_teleport');
    expect(overflowReplace.players.human?.items).not.toContain('remote_dice');
    expect(overflowReplace.players.human?.items.length).toBe(8);

    // 5. property:boughtOut with usedCoupon removes buyout_coupon
    const afterBuyout = projectPlaybackEventOntoVisualState(
      brokeState,
      {
        type: 'property:boughtOut',
        buyerId: 'human',
        previousOwnerId: 'crimson',
        nodeId: 'harbor_02',
        goldPaid: 50,
        crystalPaid: 0,
        usedCoupon: true,
      },
      brokeState,
    );
    expect(afterBuyout.players.human?.items).not.toContain('buyout_coupon');
    expect(afterBuyout.nodes.harbor_02?.ownerId).toBe('human');
  });

  it('stages battleLogs and tickerEntries per event during playback instead of leaking spoilers at t = 0 (H2)', () => {
    vi.useFakeTimers();
    useGameStore.getState().startNewGame({
      seed: 'staging-ticker-anti-spoiler',
      aiPlayerIds: ['crimson'],
    });

    const cur = useGameStore.getState();
    const ownedNodes = {
      ...cur.gameState.nodes,
      peninsula_05: {
        ...cur.gameState.nodes.peninsula_05!,
        ownerId: 'crimson',
        level: 4,
        evolution: 'fortress' as const,
        mortgaged: false,
      },
    };
    useGameStore.setState({
      gameState: {
        ...cur.gameState,
        phase: 'PRE_ROLL_ACTION',
        pendingInteraction: null,
        players: {
          ...cur.gameState.players,
          human: {
            ...cur.gameState.players.human!,
            position: 'peninsula_03',
            lastNodeId: 'peninsula_02',
            cash: 5000,
            crystal: 3,
            items: ['remote_dice'],
          },
          crimson: {
            ...cur.gameState.players.crimson!,
            cash: 11950, // toll will push crimson >= 12000 (80% of 15000) -> warning80!
          },
        },
        nodes: ownedNodes,
      },
    });

    const res = useGameStore.getState().dispatchCommand({
      type: 'USE_ITEM',
      actorId: 'human',
      itemId: 'remote_dice',
      diceValue: 2,
    });
    expect(res.ok).toBe(true);

    // At t = 0 (only item:used has fired): fortress siphon & warning80 ticker MUST NOT have leaked yet!
    const atT0 = useGameStore.getState();
    expect(atT0.isPlaybackBusy).toBe(true);
    expect(atT0.tickerEntries.some((t) => t.category === 'siphon')).toBe(false);
    expect(atT0.tickerEntries.some((t) => t.category === 'warning80')).toBe(false);
    expect(atT0.battleLogs.some((l) => l.message.includes('过路费'))).toBe(false);

    // Advance past item:used + dice:rolled + 2 steps (token reaches peninsula_05, toll:paid fires)
    vi.advanceTimersByTime(
      FIXED_PLAYBACK_MS.ITEM_ACTION + FIXED_PLAYBACK_MS.DICE_ROLL + FIXED_PLAYBACK_MS.STEP_MS * 2,
    );
    expect(useGameStore.getState().battleLogs.some((l) => l.message.includes('过路费'))).toBe(true);
    // warning80 is a state-derived completion entry, so it flushes once toll settlement completes
    expect(useGameStore.getState().tickerEntries.some((t) => t.category === 'warning80')).toBe(false);

    // Finish the 500ms toll settlement pause -> siphon & warning80 are now cleanly present
    vi.advanceTimersByTime(FIXED_PLAYBACK_MS.SETTLEMENT_PAUSE + 50);
    const done = useGameStore.getState();
    expect(done.isPlaybackBusy).toBe(false);
    expect(done.tickerEntries.some((t) => t.category === 'warning80')).toBe(true);
    expect(done.tickerEntries.some((t) => t.category === 'siphon')).toBe(true);
  });
});
