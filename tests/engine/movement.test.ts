import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { MAX_INVENTORY_SIZE } from '../../src/config/constants.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import type { DomainEvent } from '../../src/engine/events.ts';
import { executeCommand } from '../../src/engine/reducer.ts';
import {
  advanceMovement,
  settleLanding,
  stepIntoNode,
} from '../../src/engine/settlement.ts';
import {
  ALL_RELIC_IDS,
  createInitialGameState,
  type GameConfig,
  type GameState,
} from '../../src/engine/state.ts';
import { isOk } from '../../src/types/result.ts';

const config: GameConfig = {
  map: ARCHIPELAGO_V2_MAP,
  balance: DEFAULT_BALANCE_CONFIG,
};

function makeState(seed = 'story-1-3-seed'): GameState {
  return createInitialGameState(
    {
      seed,
      humanName: '领主',
      aiPlayerIds: ['crimson'],
      ruleProfile: 'solo',
      pressureMode: 'standard',
      victoryMode: 'dual',
      cashGoal: 15000,
    },
    config,
  );
}

describe('Story 1.3 dice movement, junctions, secrets & facilities', () => {
  it('produces pure JSON-serializable state, deduplicates AI IDs, and enforces monotonic clientSeq', () => {
    const dedup = createInitialGameState(
      {
        seed: 'dedup',
        humanName: '领主',
        aiPlayerIds: ['human', 'crimson', 'crimson'],
        ruleProfile: 'solo',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
      },
      config,
    );
    expect(dedup.playerOrder).toEqual(['human', 'crimson']);

    const s1 = makeState('fixed-seed-abc');
    const s2 = makeState('fixed-seed-abc');
    expect(JSON.parse(JSON.stringify(s1))).toEqual(s1);

    const r1 = executeCommand(s1, { type: 'ROLL_DICE', actorId: 'human', clientSeq: 1 }, config);
    const r2 = executeCommand(s2, { type: 'ROLL_DICE', actorId: 'human', clientSeq: 1 }, config);
    expect(isOk(r1) && isOk(r2)).toBe(true);
    if (isOk(r1) && isOk(r2)) {
      expect(r1.value.nextState).toEqual(r2.value.nextState);
      expect(r1.value.events).toEqual(r2.value.events);

      // Replaying same clientSeq is rejected
      const replay = executeCommand(
        r1.value.nextState,
        { type: 'END_TURN', actorId: 'human', clientSeq: 1 },
        config,
      );
      expect(replay.ok).toBe(false);
    }
  });

  it('pauses at junction with 6-step lookahead and advances properly on CHOOSE_JUNCTION', () => {
    const state = makeState('junction-seed');
    const events: DomainEvent[] = [];
    const paused = advanceMovement(state, 'human', 1, config, events);

    expect(paused.pendingInteraction?.kind).toBe('JUNCTION_CHOICE');
    if (paused.pendingInteraction?.kind === 'JUNCTION_CHOICE') {
      expect(paused.pendingInteraction.options.length).toBeGreaterThanOrEqual(2);
      const firstOpt = paused.pendingInteraction.options[0]!;
      expect(paused.pendingInteraction.lookaheads[firstOpt]?.maxDepth).toBe(6);

      const bad = executeCommand(
        paused,
        { type: 'CHOOSE_JUNCTION', actorId: 'human', clientSeq: 2, nextNodeId: 'peak_01' },
        config,
      );
      expect(bad.ok).toBe(false);

      const okRes = executeCommand(
        paused,
        { type: 'CHOOSE_JUNCTION', actorId: 'human', clientSeq: 3, nextNodeId: firstOpt },
        config,
      );
      expect(isOk(okRes)).toBe(true);
      if (isOk(okRes)) {
        expect(okRes.value.nextState.players.human?.position).toBe(firstOpt);
        expect(okRes.value.nextState.phase).toBe('LANDING_SETTLEMENT');
      }
    }
  });

  it('stops non-owner on barricade, bypasses owner, collects stamps, and avoids double harbor settlement', () => {
    const state = makeState('barricade-seed');
    const withEnemyBarricade: GameState = {
      ...state,
      players: {
        ...state.players,
        human: { ...state.players.human!, position: 'glacier_02', lastNodeId: 'peak_06' },
      },
      nodes: {
        ...state.nodes,
        glacier_01: { ...state.nodes.glacier_01!, barricadeOwnerId: 'crimson' },
      },
    };

    const stopEvents: DomainEvent[] = [];
    const stopped = stepIntoNode(withEnemyBarricade, 'human', 'glacier_01', 3, config, stopEvents);
    expect(stopped.stoppedByBarricade).toBe(true);
    expect(stopped.remainingSteps).toBe(0);
    expect(stopped.state.nodes.glacier_01?.barricadeOwnerId).toBeNull();
    expect(stopped.state.players.human?.stamps).toContain('glacier');
    expect(stopEvents.some((e) => e.type === 'barricade:triggered')).toBe(true);

    // Passing harbor with barricade on it settles harbor ONLY ONCE via settleLanding
    const harborBarricade: GameState = {
      ...state,
      players: {
        ...state.players,
        human: { ...state.players.human!, position: 'harbor_02', lastNodeId: 'harbor_03' },
      },
      nodes: {
        ...state.nodes,
        harbor_01: { ...state.nodes.harbor_01!, barricadeOwnerId: 'crimson' },
      },
    };
    const hEvents: DomainEvent[] = [];
    const stepH = stepIntoNode(harborBarricade, 'human', 'harbor_01', 2, config, hEvents);
    settleLanding(stepH.state, 'human', config, hEvents);
    expect(hEvents.filter((e) => e.type === 'harbor:settled')).toHaveLength(1);
    expect(hEvents.find((e) => e.type === 'harbor:settled')?.goldEarned).toBe(60);

    // Owner bypasses own barricade
    const withOwnBarricade: GameState = {
      ...state,
      players: {
        ...state.players,
        human: { ...state.players.human!, position: 'harbor_07', lastNodeId: 'harbor_01' },
      },
      nodes: {
        ...state.nodes,
        harbor_08: { ...state.nodes.harbor_08!, barricadeOwnerId: 'human' },
      },
    };
    const ownerEvents: DomainEvent[] = [];
    const passed = stepIntoNode(withOwnBarricade, 'human', 'harbor_08', 2, config, ownerEvents);
    expect(passed.stoppedByBarricade).toBe(false);
    expect(passed.state.nodes.harbor_08?.barricadeOwnerId).toBe('human');
  });

  it('handles secret discovery once (including barricade stop), relic overflow, and portal stay/warp', () => {
    const state = makeState('secret-relic-portal');

    // Secret node with barricade on pass -> stops and preserves FIRST_DISCOVERY_CHOICE
    const secretTrap: GameState = {
      ...state,
      players: {
        ...state.players,
        human: { ...state.players.human!, position: 'peak_04', lastNodeId: 'peak_03' },
      },
      nodes: {
        ...state.nodes,
        peak_05: { ...state.nodes.peak_05!, barricadeOwnerId: 'crimson' },
      },
    };
    const sEvents: DomainEvent[] = [];
    const stepped = stepIntoNode(secretTrap, 'human', 'peak_05', 3, config, sEvents);
    expect(stepped.stoppedByBarricade).toBe(true);
    expect(stepped.state.nodes.peak_05?.secretDiscovered).toBe(true);
    expect(stepped.state.pendingInteraction?.kind).toBe('FIRST_DISCOVERY_CHOICE');

    // Resolving discovery resumes settleLanding on hazard node
    const afterChoice = executeCommand(
      { ...stepped.state, phase: 'LANDING_SETTLEMENT' },
      { type: 'RESOLVE_FIRST_DISCOVERY', actorId: 'human', clientSeq: 1, choice: 'GOLD' },
      config,
    );
    expect(isOk(afterChoice)).toBe(true);
    if (isOk(afterChoice)) {
      expect(afterChoice.value.events.some((e) => e.type === 'hazard:struck')).toBe(true);
      expect(afterChoice.value.nextState.phase).toBe('POST_ROLL_ACTION');
    }

    // Relic altar overflow compensation when all 10 relics owned
    const fullRelics: GameState = {
      ...state,
      players: {
        ...state.players,
        human: { ...state.players.human!, position: 'peak_10', relics: [...ALL_RELIC_IDS] },
      },
    };
    const rEvents: DomainEvent[] = [];
    const afterRelic = settleLanding(fullRelics, 'human', config, rEvents);
    expect(afterRelic.players.human?.cash).toBe(fullRelics.players.human!.cash + 350);
    expect(afterRelic.players.human?.crystal).toBe(fullRelics.players.human!.crystal + 3);
    expect(afterRelic.nodes.peak_10?.cooldownRemaining).toBe(5);

    // Portal stay (warp: false) keeps position and does not grant crystal
    const atPortal: GameState = {
      ...state,
      players: {
        ...state.players,
        human: { ...state.players.human!, position: 'peak_11' },
      },
    };
    const pPrompt = settleLanding(atPortal, 'human', config, []);
    const stay = executeCommand(
      pPrompt,
      { type: 'RESOLVE_PORTAL_CHOICE', actorId: 'human', clientSeq: 2, warp: false },
      config,
    );
    expect(isOk(stay)).toBe(true);
    if (isOk(stay)) {
      expect(stay.value.nextState.players.human?.position).toBe('peak_11');
      expect(stay.value.nextState.players.human?.crystal).toBe(atPortal.players.human!.crystal);
    }

    // Portal warp sets lastNodeId = null and grants +1 crystal
    const warp = executeCommand(
      pPrompt,
      { type: 'RESOLVE_PORTAL_CHOICE', actorId: 'human', clientSeq: 3, warp: true },
      config,
    );
    expect(isOk(warp)).toBe(true);
    if (isOk(warp)) {
      expect(warp.value.nextState.players.human?.position).toBe('peninsula_13');
      expect(warp.value.nextState.players.human?.lastNodeId).toBeNull();
      expect(warp.value.nextState.players.human?.crystal).toBe(atPortal.players.human!.crystal + 1);
    }
  });

  it('enforces MAX_INVENTORY_SIZE on black market BUY_OFFER & BLIND_BOX and emits mystery penalty events', () => {
    const fullItems = Array.from({ length: MAX_INVENTORY_SIZE }, () => 'remote_dice' as const);
    const fullMarket: GameState = {
      ...makeState('market-full'),
      phase: 'LANDING_SETTLEMENT',
      players: {
        ...makeState('market-full').players,
        human: { ...makeState('market-full').players.human!, items: fullItems },
      },
      pendingInteraction: {
        kind: 'BLACK_MARKET_STALL',
        playerId: 'human',
        nodeId: 'harbor_08',
        offerItemIds: ['remote_dice', 'damage_shield', 'double_dice'],
        blindBoxPrice: 140,
      },
    };

    const buyFull = executeCommand(
      fullMarket,
      { type: 'RESOLVE_BLACK_MARKET_STALL', actorId: 'human', clientSeq: 1, action: { kind: 'BUY_OFFER', index: 0 } },
      config,
    );
    expect(buyFull.ok).toBe(false);
    if (!buyFull.ok) expect(buyFull.error.code).toBe('INVENTORY_FULL');

    const boxFull = executeCommand(
      fullMarket,
      { type: 'RESOLVE_BLACK_MARKET_STALL', actorId: 'human', clientSeq: 2, action: { kind: 'BLIND_BOX' } },
      config,
    );
    expect(boxFull.ok).toBe(false);
    if (!boxFull.ok) expect(boxFull.error.code).toBe('INVENTORY_FULL');

    // Blind box broke fallback gives +1 timber
    const brokeMarket: GameState = {
      ...fullMarket,
      players: {
        ...fullMarket.players,
        human: { ...fullMarket.players.human!, items: [], cash: 50 },
      },
    };
    const brokeBox = executeCommand(
      brokeMarket,
      { type: 'RESOLVE_BLACK_MARKET_STALL', actorId: 'human', clientSeq: 3, action: { kind: 'BLIND_BOX' } },
      config,
    );
    expect(isOk(brokeBox)).toBe(true);
    if (isOk(brokeBox)) {
      expect(brokeBox.value.nextState.players.human?.timber).toBe(
        brokeMarket.players.human!.timber + 1,
      );
    }

    // Mystery risky emits either reward:granted or mystery:penalized
    const mysteryState: GameState = {
      ...makeState('mystery-seed'),
      phase: 'LANDING_SETTLEMENT',
      pendingInteraction: {
        kind: 'MYSTERY_CHOICE',
        playerId: 'human',
        nodeId: 'harbor_09',
        eventId: 'starlight_coffer',
      },
    };
    const mRes = executeCommand(
      mysteryState,
      { type: 'RESOLVE_MYSTERY_CHOICE', actorId: 'human', clientSeq: 1, choice: 'RISKY' },
      config,
    );
    expect(isOk(mRes)).toBe(true);
    if (isOk(mRes)) {
      expect(
        mRes.value.events.some(
          (e) => e.type === 'reward:granted' || e.type === 'mystery:penalized',
        ),
      ).toBe(true);
    }
  });

  it('cycles turns, skips bankrupt players, decrements cooldowns, and handles empty playerOrder', () => {
    const emptyOrder: GameState = {
      ...makeState('empty-order'),
      phase: 'POST_ROLL_ACTION',
      playerOrder: [],
    };
    expect(executeCommand(emptyOrder, { type: 'END_TURN', actorId: 'human', clientSeq: 1 }, config).ok).toBe(false);

    const state: GameState = {
      ...makeState('turn-cycle'),
      phase: 'POST_ROLL_ACTION',
      players: {
        ...makeState('turn-cycle').players,
        crimson: { ...makeState('turn-cycle').players.crimson!, bankrupt: true },
      },
      nodes: {
        ...makeState('turn-cycle').nodes,
        harbor_07: { ...makeState('turn-cycle').nodes.harbor_07!, cooldownRemaining: 4 },
      },
    };
    const res = executeCommand(state, { type: 'END_TURN', actorId: 'human', clientSeq: 1 }, config);
    expect(isOk(res)).toBe(true);
    if (isOk(res)) {
      expect(res.value.nextState.activePlayerId).toBe('human');
      expect(res.value.nextState.turn).toBe(2);
      expect(res.value.nextState.nodes.harbor_07?.cooldownRemaining).toBe(3);
    }
  });
});
