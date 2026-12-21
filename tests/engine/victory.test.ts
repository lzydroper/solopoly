import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import { executeCommand } from '../../src/engine/reducer.ts';
import { checkVictoryAtTurnStart } from '../../src/engine/settlement.ts';
import {
  createInitialGameState,
  type GameConfig,
  type GameState,
} from '../../src/engine/state.ts';
import { isOk } from '../../src/types/result.ts';

const config: GameConfig = {
  map: ARCHIPELAGO_V2_MAP,
  balance: DEFAULT_BALANCE_CONFIG,
};

function makeState(
  victoryMode: 'dual' | 'elimination' | 'sandbox' = 'dual',
  cashGoal: 10000 | 15000 | 25000 = 15000,
): GameState {
  return createInitialGameState(
    {
      seed: 'story-1-6-victory',
      humanName: '领主',
      aiPlayerIds: ['crimson'],
      ruleProfile: 'solo',
      pressureMode: 'standard',
      victoryMode,
      cashGoal,
    },
    config,
  );
}

describe('Story 1.6 turn-start cash victory, elimination, sandbox & endless transition', () => {
  it('triggers CASH_GOAL victory in dual mode and prevents re-prompt after entering endless mode', () => {
    const rich: GameState = {
      ...makeState('dual', 15000),
      phase: 'POST_ROLL_ACTION',
      players: {
        ...makeState('dual', 15000).players,
        human: { ...makeState('dual', 15000).players.human!, cash: 15000 },
      },
    };

    const prompted = checkVictoryAtTurnStart(rich, 'human', []);
    expect(prompted.pendingInteraction?.kind).toBe('VICTORY_PROMPT');
    if (prompted.pendingInteraction?.kind === 'VICTORY_PROMPT') {
      expect(prompted.pendingInteraction.reason).toBe('CASH_GOAL');
      expect(prompted.pendingInteraction.winnerId).toBe('human');
    }

    // Switch into endless mode
    const endless = executeCommand(
      prompted,
      { type: 'RESOLVE_VICTORY_PROMPT', actorId: 'human', clientSeq: 1, enterEndless: true },
      config,
    );
    expect(isOk(endless)).toBe(true);
    if (!isOk(endless)) return;
    expect(endless.value.nextState.options.endlessMode).toBe(true);
    expect(endless.value.nextState.phase).toBe('PRE_ROLL_ACTION');

    // Next check does NOT re-trigger cash victory
    const rechecked = checkVictoryAtTurnStart(endless.value.nextState, 'human', []);
    expect(rechecked.pendingInteraction).toBeNull();
  });

  it('does not trigger cash goal in elimination or sandbox modes', () => {
    const elim: GameState = {
      ...makeState('elimination', 10000),
      players: {
        ...makeState('elimination', 10000).players,
        human: { ...makeState('elimination', 10000).players.human!, cash: 50000 },
      },
    };
    expect(checkVictoryAtTurnStart(elim, 'human', []).pendingInteraction).toBeNull();

    const sandbox: GameState = {
      ...makeState('sandbox', 10000),
      players: {
        ...makeState('sandbox', 10000).players,
        human: { ...makeState('sandbox', 10000).players.human!, cash: 50000 },
      },
    };
    expect(checkVictoryAtTurnStart(sandbox, 'human', []).pendingInteraction).toBeNull();
  });

  it('triggers ELIMINATION victory when sole survivor remains', () => {
    const base = makeState('elimination', 15000);
    const solo: GameState = {
      ...base,
      players: {
        ...base.players,
        crimson: { ...base.players.crimson!, bankrupt: true },
      },
    };
    const prompted = checkVictoryAtTurnStart(solo, 'human', []);
    expect(prompted.pendingInteraction?.kind).toBe('VICTORY_PROMPT');
    if (prompted.pendingInteraction?.kind === 'VICTORY_PROMPT') {
      expect(prompted.pendingInteraction.reason).toBe('ELIMINATION');
      expect(prompted.pendingInteraction.winnerId).toBe('human');
    }
  });
});
