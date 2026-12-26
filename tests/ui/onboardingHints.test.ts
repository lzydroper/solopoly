import { beforeEach, describe, expect, it } from 'vitest';
import { createInitialGameState, type GameState } from '../../src/engine/state.ts';
import {
  DEFAULT_GAME_CONFIG,
  resolveRunEndFromHydratedState,
  resolveRunEndFromTransition,
  useGameStore,
} from '../../src/state/gameStore.ts';
import { useUiStore } from '../../src/state/uiStore.ts';
import { gamePersistence } from '../../src/storage/persistence.ts';
import {
  ONBOARDING_HINTS,
  resolveActiveOnboardingHint,
} from '../../src/ui/hud/onboardingHints.ts';

function makeBaseState(): GameState {
  return createInitialGameState(
    {
      seed: 'story-4-4-test-seed',
      humanName: '测试领主',
      aiPlayerIds: ['ai_miser', 'ai_gambler'],
      ruleProfile: 'solo',
      pressureMode: 'standard',
      victoryMode: 'dual',
      cashGoal: 15000,
    },
    DEFAULT_GAME_CONFIG,
  );
}

describe('Story 4.4 onboarding hints (R1-R3)', () => {
  beforeEach(() => {
    useUiStore.getState().resetOnboardingHints();
  });

  it('defines exact R1-R3 non-intrusive hints without native emoji', () => {
    const emojiPattern = /\p{Extended_Pictographic}/u;
    expect(ONBOARDING_HINTS).toHaveLength(3);
    expect(ONBOARDING_HINTS.map((h) => h.turn)).toEqual([1, 2, 3]);
    expect(ONBOARDING_HINTS[0]?.message).toContain('区域印章');
    expect(ONBOARDING_HINTS[1]?.message).toContain('野外远征税');
    expect(ONBOARDING_HINTS[2]?.message).toContain('岔路预判卡');
    for (const hint of ONBOARDING_HINTS) {
      expect(emojiPattern.test(hint.title)).toBe(false);
      expect(emojiPattern.test(hint.message)).toBe(false);
    }
  });

  it('resolves hint by turn and respects single dismiss, global disable, and turn > 3', () => {
    expect(resolveActiveOnboardingHint(1, false, [])?.id).toBe('onboarding_r1_stamps');
    expect(resolveActiveOnboardingHint(2, false, [])?.id).toBe('onboarding_r2_tax');
    expect(resolveActiveOnboardingHint(3, false, [])?.id).toBe('onboarding_r3_counter');
    expect(resolveActiveOnboardingHint(4, false, [])).toBeNull();
    expect(resolveActiveOnboardingHint(0, false, [])).toBeNull();

    expect(resolveActiveOnboardingHint(1, false, ['onboarding_r1_stamps'])).toBeNull();
    expect(resolveActiveOnboardingHint(2, false, ['onboarding_r1_stamps'])?.id).toBe(
      'onboarding_r2_tax',
    );
    expect(resolveActiveOnboardingHint(2, true, [])).toBeNull();
  });

  it('deduplicates dismissed hint IDs and resets cleanly in uiStore', () => {
    const ui = useUiStore.getState();
    ui.dismissOnboardingHint('onboarding_r1_stamps');
    ui.dismissOnboardingHint('onboarding_r1_stamps');
    expect(useUiStore.getState().dismissedHintIds).toEqual(['onboarding_r1_stamps']);

    ui.setOnboardingHintsDisabled(true);
    expect(useUiStore.getState().onboardingHintsDisabled).toBe(true);

    ui.resetOnboardingHints();
    expect(useUiStore.getState().onboardingHintsDisabled).toBe(false);
    expect(useUiStore.getState().dismissedHintIds).toEqual([]);
  });
});

describe('Story 4.4 S17 run-end resolution & surrender closure', () => {
  beforeEach(() => {
    gamePersistence.resetMetaCompendium();
    gamePersistence.clearActiveRun();
    useGameStore.getState().startNewGame({
      seed: 'story-4-4-surrender-seed',
      humanName: '测试领主',
      aiPlayerIds: ['ai_miser', 'ai_gambler'],
      ruleProfile: 'solo',
      pressureMode: 'standard',
      victoryMode: 'dual',
      cashGoal: 15000,
    });
  });

  it('preserves CASH_GOAL victory and AI winner name when transitioning to GAME_OVER', () => {
    const base = makeBaseState();
    const humanPromptState: GameState = {
      ...base,
      turn: 11,
      phase: 'LANDING_SETTLEMENT',
      players: {
        ...base.players,
        human: { ...base.players.human!, cash: 16200 },
      },
      pendingInteraction: {
        kind: 'VICTORY_PROMPT',
        winnerId: 'human',
        reason: 'CASH_GOAL',
      },
    };
    const humanGameOver: GameState = {
      ...humanPromptState,
      phase: 'GAME_OVER',
      pendingInteraction: null,
    };

    const cashWinSummary = resolveRunEndFromTransition(humanPromptState, humanGameOver, [], 4);
    expect(cashWinSummary).toEqual({
      kind: 'CASH_GOAL_WIN',
      winnerId: 'human',
      winnerName: '测试领主',
      turn: 11,
      humanCash: 16200,
      sessionNewUnlocks: 4,
    });

    const aiWinner = base.players.ai_miser!;
    const aiPromptState: GameState = {
      ...base,
      turn: 14,
      phase: 'LANDING_SETTLEMENT',
      players: {
        ...base.players,
        ai_miser: { ...aiWinner, cash: 15800 },
      },
      pendingInteraction: {
        kind: 'VICTORY_PROMPT',
        winnerId: 'ai_miser',
        reason: 'CASH_GOAL',
      },
    };
    const aiGameOver: GameState = {
      ...aiPromptState,
      phase: 'GAME_OVER',
      pendingInteraction: null,
    };

    const aiWinSummary = resolveRunEndFromTransition(aiPromptState, aiGameOver, [], 2);
    expect(aiWinSummary?.kind).toBe('AI_VICTORY');
    expect(aiWinSummary?.winnerId).toBe('ai_miser');
    expect(aiWinSummary?.winnerName).toBe(aiWinner.name);
  });

  it('resolves human bankruptcy immediately even when 2+ AIs remain alive', () => {
    const base = makeBaseState();
    const humanBankruptState: GameState = {
      ...base,
      turn: 9,
      phase: 'POST_ROLL_ACTION',
      players: {
        ...base.players,
        human: { ...base.players.human!, bankrupt: true, cash: 0 },
      },
    };

    const summary = resolveRunEndFromTransition(base, humanBankruptState, [], 1);
    expect(summary).toEqual({
      kind: 'BANKRUPT',
      winnerId: null,
      winnerName: null,
      turn: 9,
      humanCash: 0,
      sessionNewUnlocks: 1,
    });

    const hydrated = resolveRunEndFromHydratedState(humanBankruptState);
    expect(hydrated?.kind).toBe('BANKRUPT');
  });

  it('records surrender stats once, clears active run, blocks further commands, and ignores terminal states', () => {
    const store = useGameStore.getState();
    const beforeComp = gamePersistence.loadMetaCompendium();
    expect(beforeComp.ok).toBe(true);
    const beforeGames = beforeComp.ok ? beforeComp.value.career.totalGamesPlayed : 0;
    const beforeWins = beforeComp.ok ? beforeComp.value.career.totalWins : 0;

    const first = store.recordSurrenderConclusion();
    expect(first).toBe(true);
    expect(useGameStore.getState().runEndSummary?.kind).toBe('SURRENDER');

    const activeRunAfter = gamePersistence.loadActiveRun();
    expect(activeRunAfter.ok && activeRunAfter.value).toBeNull();

    const afterFirstComp = gamePersistence.loadMetaCompendium();
    expect(afterFirstComp.ok).toBe(true);
    if (afterFirstComp.ok) {
      expect(afterFirstComp.value.career.totalGamesPlayed).toBe(beforeGames + 1);
      expect(afterFirstComp.value.career.totalWins).toBe(beforeWins);
    }

    // 二次认输必须被单局防重复守卫拒绝
    const second = useGameStore.getState().recordSurrenderConclusion();
    expect(second).toBe(false);
    const afterSecondComp = gamePersistence.loadMetaCompendium();
    expect(afterSecondComp.ok).toBe(true);
    if (afterSecondComp.ok) {
      expect(afterSecondComp.value.career.totalGamesPlayed).toBe(beforeGames + 1);
    }

    // 认输后不允许再派发游戏指令复活存档
    const rollAfterSurrender = useGameStore.getState().dispatchCommand({
      type: 'ROLL_DICE',
      actorId: 'human',
    });
    expect(rollAfterSurrender.ok).toBe(false);
    if (!rollAfterSurrender.ok) {
      expect(rollAfterSurrender.error.code).toBe('INVALID_PHASE');
    }

    // 处于 VICTORY_PROMPT 终局态时拒绝触发认输覆盖战报
    const base = makeBaseState();
    useGameStore.getState().hydrateSavedRun({
      ...base,
      phase: 'LANDING_SETTLEMENT',
      pendingInteraction: {
        kind: 'VICTORY_PROMPT',
        winnerId: 'human',
        reason: 'CASH_GOAL',
      },
    });
    expect(useGameStore.getState().recordSurrenderConclusion()).toBe(false);
    expect(useGameStore.getState().runEndSummary).toBeNull();
  });
});
