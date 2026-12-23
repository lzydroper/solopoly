import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { MAX_INVENTORY_SIZE } from '../../src/config/constants.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import { executeCommand } from '../../src/engine/reducer.ts';
import { findRngStateForForcedDice } from '../../src/engine/rng.ts';
import { createInitialGameState, type GameConfig } from '../../src/engine/state.ts';
import { useGameStore } from '../../src/state/gameStore.ts';
import {
  applyDevGrantItem,
  applyDevGrantRelic,
  applyDevResourceDelta,
  applyDevSetSeed,
  applyDevSetWeather,
  applyDevTeleport,
  applyDevTriggerDebt,
  applyDevTriggerEvolution,
  applyDevTriggerMystery,
  parseGameStateSnapshot,
  serializeGameStateSnapshot,
} from '../../src/ui/debug/debugHelpers.ts';

const CONFIG: GameConfig = {
  map: ARCHIPELAGO_V2_MAP,
  balance: DEFAULT_BALANCE_CONFIG,
};

function makeState() {
  return createInitialGameState(
    {
      seed: 'debug-helper-seed',
      humanName: '测试领主',
      aiPlayerIds: ['crimson', 'astral'],
      ruleProfile: 'solo',
      pressureMode: 'standard',
      victoryMode: 'dual',
      cashGoal: 15000,
    },
    CONFIG,
  );
}

describe('DEV debug helpers & forced dice solver', () => {
  it('solves rngState for every forced dice value 1..6 with and without fate_twin_dice', () => {
    const base = makeState();
    for (let desired = 1; desired <= 6; desired += 1) {
      const aligned = findRngStateForForcedDice(base.rngState, desired, false, 0.15);
      const rolled = executeCommand(
        { ...base, rngState: aligned },
        { type: 'ROLL_DICE', actorId: 'human', clientSeq: 1 },
        CONFIG,
      );
      expect(rolled.ok).toBe(true);
      if (rolled.ok) {
        const diceEvent = rolled.value.events.find((e) => e.type === 'dice:rolled');
        expect(diceEvent?.type === 'dice:rolled' ? diceEvent.total : 0).toBe(desired);
      }

      const withRelic = applyDevGrantRelic(base, 'human', 'fate_twin_dice');
      const alignedRelic = findRngStateForForcedDice(withRelic.rngState, desired, true, 0.15);
      const rolledRelic = executeCommand(
        { ...withRelic, rngState: alignedRelic },
        { type: 'ROLL_DICE', actorId: 'human', clientSeq: 1 },
        CONFIG,
      );
      expect(rolledRelic.ok).toBe(true);
      if (rolledRelic.ok) {
        const diceEvent = rolledRelic.value.events.find((e) => e.type === 'dice:rolled');
        expect(diceEvent?.type === 'dice:rolled' ? diceEvent.total : 0).toBe(desired);
      }
    }
  });

  it('applies DEV state mutations cleanly for seed, resources, items, relics, weather, teleport, mystery, evolution, and debt', () => {
    let state = makeState();
    state = applyDevSetSeed(state, 'custom-seed-42');
    expect(state.rngState).toBeGreaterThan(0);

    state = applyDevResourceDelta(state, 'human', { cash: 2500, timber: 4, crystal: 3 });
    expect(state.players.human?.cash).toBe(3500);
    expect(state.players.human?.timber).toBe(7);
    expect(state.players.human?.crystal).toBe(4);

    state = applyDevGrantItem(state, 'human', 'remote_dice');
    expect(state.players.human?.items).toContain('remote_dice');

    state = applyDevGrantRelic(state, 'human', 'golden_abacus');
    expect(state.players.human?.relics).toContain('golden_abacus');

    state = applyDevSetWeather(state, 'crystal_tide');
    expect(state.weather).toBe('crystal_tide');

    const targetNode = ARCHIPELAGO_V2_MAP.nodes[5]!.id;
    state = applyDevTeleport(state, 'human', targetNode);
    expect(state.players.human?.position).toBe(targetNode);

    const mysteryState = applyDevTriggerMystery(state, 'human', 'astral_tidepool');
    expect(mysteryState.pendingInteraction?.kind).toBe('MYSTERY_CHOICE');

    const evoState = applyDevTriggerEvolution(state, 'human', ARCHIPELAGO_V2_MAP.nodes);
    expect(evoState.pendingInteraction?.kind).toBe('LV4_EVOLUTION');

    const debtState = applyDevTriggerDebt(state, 'human', 1500);
    expect(debtState.pendingInteraction?.kind).toBe('DEBT_LIQUIDATION');
    if (debtState.pendingInteraction?.kind === 'DEBT_LIQUIDATION') {
      expect(debtState.pendingInteraction.amountDue).toBe(1500);
    }
  });

  it('round-trips JSON snapshots through Zod validation and rejects malformed inputs', () => {
    const state = applyDevResourceDelta(makeState(), 'human', { cash: 777 });
    const serialized = serializeGameStateSnapshot(state);
    const parsed = parseGameStateSnapshot(serialized);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.players.human?.cash).toBe(state.players.human?.cash);
    }

    // Raw GameState JSON without wrapper should also parse cleanly
    const parsedRaw = parseGameStateSnapshot(JSON.stringify(state));
    expect(parsedRaw.ok).toBe(true);

    const badJson = parseGameStateSnapshot('{not-valid-json');
    expect(badJson.ok).toBe(false);

    const badSchema = parseGameStateSnapshot(JSON.stringify({ foo: 'bar' }));
    expect(badSchema.ok).toBe(false);
  });

  it('executes triggered debt, mystery, and Lv.4 evolution pending interactions cleanly through executeCommand (P1)', () => {
    const base = applyDevResourceDelta(makeState(), 'human', { timber: 10, crystal: 5 });

    // P1: Debt liquidation must be in LANDING_SETTLEMENT so LIQUIDATE_RESOURCE & RESOLVE_DEBT succeed
    const debtState = applyDevTriggerDebt(base, 'human', 1200);
    expect(debtState.phase).toBe('LANDING_SETTLEMENT');
    const liquidated = executeCommand(
      debtState,
      { type: 'LIQUIDATE_RESOURCE', actorId: 'human', clientSeq: 1, resource: 'timber', quantity: 2 },
      CONFIG,
    );
    expect(liquidated.ok).toBe(true);
    if (liquidated.ok) {
      const paid = executeCommand(
        liquidated.value.nextState,
        {
          type: 'RESOLVE_DEBT',
          actorId: 'human',
          clientSeq: 2,
          sellTimber: 0,
          sellCrystal: 5,
          mortgageNodeIds: [],
        },
        CONFIG,
      );
      expect(paid.ok).toBe(true);
      if (paid.ok) {
        expect(paid.value.nextState.pendingInteraction).toBeNull();
        expect(paid.value.nextState.phase).toBe('PRE_ROLL_ACTION');
      }
    }

    // Mystery choice executes cleanly
    const mysteryState = applyDevTriggerMystery(base, 'human', 'astral_tidepool');
    const resolvedMystery = executeCommand(
      mysteryState,
      { type: 'RESOLVE_MYSTERY_CHOICE', actorId: 'human', clientSeq: 1, choice: 'SAFE' },
      CONFIG,
    );
    expect(resolvedMystery.ok).toBe(true);

    // Lv.4 evolution executes cleanly
    const evoState = applyDevTriggerEvolution(base, 'human', ARCHIPELAGO_V2_MAP.nodes);
    const resolvedEvo = executeCommand(
      evoState,
      { type: 'RESOLVE_LV4_EVOLUTION', actorId: 'human', clientSeq: 1, branch: 'fortress' },
      CONFIG,
    );
    expect(resolvedEvo.ok).toBe(true);
  });

  it('respects MAX_INVENTORY_SIZE=8, parses 0x hex seeds, and refuses bankrupt direct scene triggers (P2/P5)', () => {
    let state = makeState();
    for (let i = 0; i < MAX_INVENTORY_SIZE + 2; i += 1) {
      state = applyDevGrantItem(state, 'human', 'remote_dice');
    }
    expect(state.players.human?.items).toHaveLength(MAX_INVENTORY_SIZE);

    const hexSeeded = applyDevSetSeed(state, '0x1a2b3c4d');
    expect(hexSeeded.rngState).toBe(0x1a2b3c4d);

    const withBankruptHuman = {
      ...state,
      players: {
        ...state.players,
        human: { ...state.players.human!, bankrupt: true },
      },
    };
    expect(applyDevTriggerDebt(withBankruptHuman, 'human', 1000)).toBe(withBankruptHuman);
    expect(applyDevTriggerMystery(withBankruptHuman, 'human', 'astral_tidepool')).toBe(
      withBankruptHuman,
    );
    expect(applyDevTriggerEvolution(withBankruptHuman, 'human', ARCHIPELAGO_V2_MAP.nodes)).toBe(
      withBankruptHuman,
    );
  });

  it('applies devForcedDice only to human valid ROLL_DICE and preserves it across AI turns / invalid rolls (D1-A/P3)', () => {
    const store = useGameStore.getState();
    store.startNewGame({
      seed: 'store-forced-dice-test',
      humanName: '人类测试',
      aiPlayerIds: ['crimson'],
      ruleProfile: 'solo',
      pressureMode: 'standard',
      victoryMode: 'dual',
      cashGoal: 15000,
    });

    // Arm forced dice = 5
    useGameStore.getState().setDevForcedDice?.(5);
    expect(useGameStore.getState().devForcedDice).toBe(5);

    // Invalid actor (AI trying to roll during human turn) must NOT consume devForcedDice or mutate rngState
    const rngBeforeAiAttempt = useGameStore.getState().gameState.rngState;
    const aiInvalidRes = useGameStore.getState().dispatchCommand({
      type: 'ROLL_DICE',
      actorId: 'crimson',
    });
    expect(aiInvalidRes.ok).toBe(false);
    expect(useGameStore.getState().devForcedDice).toBe(5);
    expect(useGameStore.getState().gameState.rngState).toBe(rngBeforeAiAttempt);

    // Switch turn to AI: AI ROLL_DICE must NOT consume human devForcedDice (D1-A)
    const gs = useGameStore.getState().gameState;
    useGameStore.getState().applyDevGameState?.({
      ...gs,
      activePlayerId: 'crimson',
      activePlayerIndex: 1,
      phase: 'PRE_ROLL_ACTION',
      pendingInteraction: null,
    });
    const aiValidRes = useGameStore.getState().dispatchCommand({
      type: 'ROLL_DICE',
      actorId: 'crimson',
    });
    expect(aiValidRes.ok).toBe(true);
    expect(useGameStore.getState().devForcedDice).toBe(5);

    // Switch back to human PRE_ROLL_ACTION: human ROLL_DICE consumes devForcedDice and rolls exact 5
    const afterAi = useGameStore.getState().gameState;
    useGameStore.getState().applyDevGameState?.({
      ...afterAi,
      activePlayerId: 'human',
      activePlayerIndex: 0,
      phase: 'PRE_ROLL_ACTION',
      pendingInteraction: null,
    });
    const humanRes = useGameStore.getState().dispatchCommand({
      type: 'ROLL_DICE',
      actorId: 'human',
    });
    expect(humanRes.ok).toBe(true);
    expect(useGameStore.getState().devForcedDice).toBeNull();
    const diceEv = useGameStore.getState().lastEvents.find((e) => e.type === 'dice:rolled');
    expect(diceEv?.type === 'dice:rolled' ? diceEv.total : 0).toBe(5);

    // startNewGame must clear any armed devForcedDice (P3)
    useGameStore.getState().setDevForcedDice?.(3);
    expect(useGameStore.getState().devForcedDice).toBe(3);
    useGameStore.getState().startNewGame({ seed: 'reset-check' });
    expect(useGameStore.getState().devForcedDice).toBeNull();
    useGameStore.getState().cancelRuntime();
  });
});
