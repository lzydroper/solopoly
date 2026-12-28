import { describe, expect, it } from 'vitest';
import { getPlayerCrestIconId } from '../../src/assets/svg/index.ts';
import { buildJunctionHighlightMap } from '../../src/renderer/boardVisualModel.ts';
import { extractBattleTickerEntries } from '../../src/runtime/battleTicker.ts';
import { extractCompendiumProgress } from '../../src/storage/compendium.ts';
import { createDefaultMetaCompendium } from '../../src/storage/schemas.ts';
import {
  AI_PROFILES,
  getAiDisplayName,
  getPlayerColorCss,
  getPlayerColorHex,
  getPlayerCrestId,
  resolveSeatVisualSlot,
} from '../../src/config/aiProfiles.ts';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { BOUNTY_ORDER } from '../../src/config/entities.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import { evaluateDangerToll, isMarketSellLimited } from '../../src/engine/economy.ts';
import { getActiveBountyId } from '../../src/engine/progression.ts';
import { executeCommand, forfeitPlayerInState } from '../../src/engine/reducer.ts';
import {
  createInitialGameState,
  type GameConfig,
  type GameState,
  type PlayerSeatConfig,
} from '../../src/engine/state.ts';
import { GameStateSchema } from '../../src/storage/schemas.ts';
import type { PlayerId } from '../../src/types/ids.ts';
import { isErr, isOk } from '../../src/types/result.ts';

const config: GameConfig = {
  map: ARCHIPELAGO_V2_MAP,
  balance: DEFAULT_BALANCE_CONFIG,
};

function makeSymmetricState(
  seats: readonly PlayerSeatConfig[],
  bountiesEnabled?: boolean,
): GameState {
  return createInitialGameState(
    {
      seed: 'story-6-1-symmetric',
      humanName: '房主',
      seats,
      ruleProfile: 'multiplayer-symmetric',
      pressureMode: 'standard',
      victoryMode: 'dual',
      cashGoal: 15000,
      bountiesEnabled,
    },
    config,
  );
}

describe('Story 6.1 Chunk 1: multi-human seats & multiplayer-symmetric core rules', () => {
  it('initializes 2-6 mixed human + AI seats in order, deduplicates IDs, applies name fallbacks, and preserves legacy solo signature', () => {
    const seats: PlayerSeatConfig[] = [
      { id: 'seat_1', name: '阿明', isHuman: true },
      { id: 'seat_2', name: '   ', isHuman: true },
      { id: 'seat_1', name: '重复席位', isHuman: true },
      { id: 'crimson', name: '', isHuman: false },
      { id: 'astral', name: '自定义星穹', isHuman: false },
      { id: 'emerald', name: '', isHuman: false },
      { id: 'seat_3', name: '小美', isHuman: true },
    ];
    const state = makeSymmetricState(seats);

    expect(state.playerOrder).toEqual([
      'seat_1',
      'seat_2',
      'crimson',
      'astral',
      'emerald',
      'seat_3',
    ]);
    expect(state.activePlayerIndex).toBe(0);
    expect(state.activePlayerId).toBe('seat_1');
    expect(state.players.seat_1?.isHuman).toBe(true);
    expect(state.players.seat_1?.name).toBe('阿明');
    expect(state.players.seat_2?.isHuman).toBe(true);
    expect(state.players.seat_2?.name).toBe('领主');
    expect(state.players.crimson?.isHuman).toBe(false);
    expect(state.players.crimson?.name).toBe(getAiDisplayName('crimson'));
    expect(state.players.astral?.isHuman).toBe(false);
    expect(state.players.astral?.name).toBe('自定义星穹');
    expect(state.players.seat_3?.isHuman).toBe(true);
    expect(state.players.seat_3?.name).toBe('小美');
    expect(state.options.bountiesEnabled).toBe(false);

    // Legacy solo call signature remains 100% compatible
    const legacy = createInitialGameState(
      {
        seed: 'legacy-solo',
        humanName: '孤勇者',
        aiPlayerIds: ['crimson', 'astral', 'crimson'],
        ruleProfile: 'solo',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
      },
      config,
    );
    expect(legacy.playerOrder).toEqual(['human', 'crimson', 'astral']);
    expect(legacy.activePlayerId).toBe('human');
    expect(legacy.players.human?.isHuman).toBe(true);
    expect(legacy.players.human?.name).toBe('孤勇者');
    expect(legacy.players.crimson?.isHuman).toBe(false);
    expect(legacy.options.bountiesEnabled).toBe(true);
  });

  it('gives all humans and AI fill identical humanStartingResources in multiplayer-symmetric', () => {
    const symState = makeSymmetricState([
      { id: 'seat_1', name: '甲', isHuman: true },
      { id: 'seat_2', name: '乙', isHuman: true },
      { id: 'crimson', name: '', isHuman: false },
      { id: 'azure', name: '', isHuman: false },
    ]);

    const expected = config.balance.humanStartingResources;
    for (const pid of symState.playerOrder) {
      const p = symState.players[pid];
      expect(p?.cash).toBe(expected.cash);
      expect(p?.timber).toBe(expected.timber);
      expect(p?.crystal).toBe(expected.crystal);
    }

    // Contrast with solo mode where AI uses aiStartingResources
    const soloState = createInitialGameState(
      {
        seed: 'solo-resources',
        humanName: '领主',
        aiPlayerIds: ['crimson'],
        ruleProfile: 'solo',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
      },
      config,
    );
    expect(soloState.players.human?.cash).toBe(config.balance.humanStartingResources.cash);
    expect(soloState.players.crimson?.cash).toBe(config.balance.aiStartingResources.cash);
  });

  it('applies isMarketSellLimited to all players (humans + AI fill) in multiplayer-symmetric', () => {
    const symState = makeSymmetricState([
      { id: 'seat_1', name: '甲', isHuman: true },
      { id: 'seat_2', name: '乙', isHuman: true },
      { id: 'crimson', name: '', isHuman: false },
    ]);

    expect(isMarketSellLimited(symState, 'seat_1')).toBe(true);
    expect(isMarketSellLimited(symState, 'seat_2')).toBe(true);
    expect(isMarketSellLimited(symState, 'crimson')).toBe(true);

    const soloState = createInitialGameState(
      {
        seed: 'solo-market-limit',
        humanName: '领主',
        aiPlayerIds: ['crimson'],
        ruleProfile: 'solo',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
      },
      config,
    );
    expect(isMarketSellLimited(soloState, 'human')).toBe(true);
    expect(isMarketSellLimited(soloState, 'crimson')).toBe(false);
  });

  it('respects bountiesEnabled flag for both disabled and enabled symmetric modes', () => {
    const seats: PlayerSeatConfig[] = [
      { id: 'seat_1', name: '甲', isHuman: true },
      { id: 'seat_2', name: '乙', isHuman: true },
      { id: 'crimson', name: '', isHuman: false },
    ];

    const disabledState = makeSymmetricState(seats, false);
    expect(disabledState.options.bountiesEnabled).toBe(false);
    expect(getActiveBountyId(disabledState, 'seat_1')).toBeNull();
    expect(getActiveBountyId(disabledState, 'seat_2')).toBeNull();
    expect(getActiveBountyId(disabledState, 'crimson')).toBeNull();

    const enabledState = makeSymmetricState(seats, true);
    expect(enabledState.options.bountiesEnabled).toBe(true);
    expect(getActiveBountyId(enabledState, 'seat_1')).toBe(BOUNTY_ORDER[0]);
    expect(getActiveBountyId(enabledState, 'seat_2')).toBe(BOUNTY_ORDER[0]);
    expect(getActiveBountyId(enabledState, 'crimson')).toBe(BOUNTY_ORDER[0]);

    // Solo mode still restricts bounties to human only when enabled, and disables all when false
    const soloDisabled = createInitialGameState(
      {
        seed: 'solo-bounty-off',
        humanName: '领主',
        aiPlayerIds: ['crimson'],
        ruleProfile: 'solo',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
        bountiesEnabled: false,
      },
      config,
    );
    expect(getActiveBountyId(soloDisabled, 'human')).toBeNull();
    expect(getActiveBountyId(soloDisabled, 'crimson')).toBeNull();
  });

  it('evaluates danger toll relative to custom viewerPlayerId without hardcoding human', () => {
    const base = makeSymmetricState([
      { id: 'seat_1', name: '甲', isHuman: true },
      { id: 'seat_2', name: '乙', isHuman: true },
      { id: 'crimson', name: '', isHuman: false },
    ]);

    const buyableNode = config.map.nodes.find((n) => n.terrain === 'gold');
    expect(buyableNode).toBeDefined();
    const targetNodeId = buyableNode!.id;

    const state: GameState = {
      ...base,
      players: {
        ...base.players,
        seat_1: { ...base.players.seat_1!, cash: 5000 },
        seat_2: { ...base.players.seat_2!, cash: 200 },
      },
      nodes: {
        ...base.nodes,
        [targetNodeId]: {
          ...base.nodes[targetNodeId]!,
          ownerId: 'seat_1',
          level: 3,
          evolution: null,
          mortgaged: false,
        },
      },
    };

    // Owner viewing own tile -> never danger
    const ownerEval = evaluateDangerToll(state, targetNodeId, config, 'seat_1');
    expect(ownerEval.isDanger).toBe(false);
    expect(ownerEval.reason).toBe('none');

    // Low-cash rival viewing seat_1's Lv.3 tile -> danger by cash_ratio
    const rivalEval = evaluateDangerToll(state, targetNodeId, config, 'seat_2');
    expect(rivalEval.isDanger).toBe(true);
    expect(rivalEval.reason).toBe('cash_ratio');
    expect(rivalEval.tollAmount).toBeGreaterThan(0);

    // Rich AI viewing seat_1's Lv.3 tile -> not danger (toll < 30% of 5000)
    const richState: GameState = {
      ...state,
      players: {
        ...state.players,
        crimson: { ...state.players.crimson!, cash: 5000 },
      },
    };
    const richEval = evaluateDangerToll(richState, targetNodeId, config, 'crimson');
    expect(richEval.isDanger).toBe(false);
    expect(richEval.tollAmount).toBeGreaterThan(0);
  });

  it('prevents non-winner humans from resolving VICTORY_PROMPT in multiplayer-symmetric while keeping solo compatible', () => {
    const base = makeSymmetricState([
      { id: 'seat_1', name: '甲', isHuman: true },
      { id: 'seat_2', name: '乙', isHuman: true },
      { id: 'crimson', name: '', isHuman: false },
    ]);

    // Human winner seat_1, while seat_2 is activePlayerId (e.g. seat_2 went bankrupt on their turn)
    const humanWinPrompt: GameState = {
      ...base,
      activePlayerIndex: 1,
      activePlayerId: 'seat_2',
      pendingInteraction: {
        kind: 'VICTORY_PROMPT',
        winnerId: 'seat_1',
        reason: 'ELIMINATION',
      },
    };

    // Rival human seat_2 (even as activePlayerId) MUST be rejected
    const hijackRes = executeCommand(
      humanWinPrompt,
      { type: 'RESOLVE_VICTORY_PROMPT', actorId: 'seat_2', clientSeq: 1, enterEndless: true },
      config,
    );
    expect(isErr(hijackRes)).toBe(true);
    if (isErr(hijackRes)) {
      expect(hijackRes.error.code).toBe('INVALID_ACTOR');
    }

    // Winner seat_1 is allowed
    const winnerRes = executeCommand(
      humanWinPrompt,
      { type: 'RESOLVE_VICTORY_PROMPT', actorId: 'seat_1', clientSeq: 1, enterEndless: false },
      config,
    );
    expect(isOk(winnerRes)).toBe(true);
    if (isOk(winnerRes)) {
      expect(winnerRes.value.nextState.phase).toBe('GAME_OVER');
    }

    // AI winner crimson: human actor MUST be rejected, AI winner or active AI is allowed
    const aiWinPrompt: GameState = {
      ...base,
      activePlayerIndex: 0,
      activePlayerId: 'seat_1',
      pendingInteraction: {
        kind: 'VICTORY_PROMPT',
        winnerId: 'crimson',
        reason: 'CASH_GOAL',
      },
    };
    const humanHijackAiWin = executeCommand(
      aiWinPrompt,
      { type: 'RESOLVE_VICTORY_PROMPT', actorId: 'seat_1', clientSeq: 1, enterEndless: true },
      config,
    );
    expect(isErr(humanHijackAiWin)).toBe(true);

    const aiResolveOwnWin = executeCommand(
      aiWinPrompt,
      { type: 'RESOLVE_VICTORY_PROMPT', actorId: 'crimson', clientSeq: 1, enterEndless: false },
      config,
    );
    expect(isOk(aiResolveOwnWin)).toBe(true);

    // Solo mode retains legacy human resolution compatibility
    const soloBase = createInitialGameState(
      {
        seed: 'solo-victory',
        humanName: '领主',
        aiPlayerIds: ['crimson'],
        ruleProfile: 'solo',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
      },
      config,
    );
    const soloPrompt: GameState = {
      ...soloBase,
      activePlayerIndex: 1,
      activePlayerId: 'crimson',
      pendingInteraction: {
        kind: 'VICTORY_PROMPT',
        winnerId: 'crimson',
        reason: 'CASH_GOAL',
      },
    };
    const soloHumanResolve = executeCommand(
      soloPrompt,
      { type: 'RESOLVE_VICTORY_PROMPT', actorId: 'human', clientSeq: 1, enterEndless: false },
      config,
    );
    expect(isOk(soloHumanResolve)).toBe(true);
  });

  it('keeps GameStateSchema backward compatible both with and without bountiesEnabled', () => {
    const withFlag = makeSymmetricState(
      [
        { id: 'seat_1', name: '甲', isHuman: true },
        { id: 'crimson', name: '', isHuman: false },
      ],
      true,
    );
    const parsedWithFlag = GameStateSchema.safeParse(withFlag);
    expect(parsedWithFlag.success).toBe(true);
    if (parsedWithFlag.success) {
      expect(parsedWithFlag.data.options.bountiesEnabled).toBe(true);
    }

    // Strip bountiesEnabled to simulate v1.0 legacy save payload
    const legacyClone = JSON.parse(JSON.stringify(withFlag)) as {
      options: Record<string, unknown>;
    };
    delete legacyClone.options.bountiesEnabled;

    const parsedLegacy = GameStateSchema.safeParse(legacyClone);
    expect(parsedLegacy.success).toBe(true);
    if (parsedLegacy.success) {
      expect(parsedLegacy.data.options.bountiesEnabled).toBeUndefined();
    }
  });

  it('assigns deterministic, collision-free colors and crests for 2-6 human and AI seats', () => {
    const scenarios: readonly (readonly PlayerId[])[] = [
      ['seat_1', 'seat_2'],
      ['seat_1', 'seat_2', 'seat_3', 'seat_4', 'seat_5', 'seat_6'],
      ['seat_1', 'seat_2', 'seat_3', 'crimson', 'astral', 'emerald'],
      ['human', 'human_2', 'human_3', 'crimson', 'abyss', 'azure'],
      ['crimson', 'seat_1', 'astral', 'seat_2', 'seat_3', 'azure'],
    ];

    for (const order of scenarios) {
      const slots = order.map((id) => resolveSeatVisualSlot(id, order));
      const hexes = order.map((id) => getPlayerColorHex(id, order));
      const cssColors = order.map((id) => getPlayerColorCss(id, order));
      const crests = order.map((id) => getPlayerCrestId(id, order));
      const iconIds = order.map((id) => getPlayerCrestIconId(id, order));

      expect(new Set(slots).size).toBe(order.length);
      expect(new Set(hexes).size).toBe(order.length);
      expect(new Set(cssColors).size).toBe(order.length);
      expect(new Set(crests).size).toBe(order.length);
      expect(new Set(iconIds).size).toBe(order.length);

      // AI profile IDs always retain their canonical visual slot
      for (const id of order) {
        if (Object.hasOwn(AI_PROFILES, id)) {
          expect(resolveSeatVisualSlot(id, order)).toBe(id);
        }
        if (id === 'human') {
          expect(resolveSeatVisualSlot(id, order)).toBe('human');
        }
      }
    }
  });

  it('isolates junction highlights by viewerPlayerId, warns on rival humans at 80% goal, and prevents false compendium wins', () => {
    const base = makeSymmetricState([
      { id: 'seat_1', name: '甲', isHuman: true },
      { id: 'seat_2', name: '乙', isHuman: true },
      { id: 'crimson', name: '', isHuman: false },
    ]);

    const junctionState: GameState = {
      ...base,
      activePlayerIndex: 1,
      activePlayerId: 'seat_2',
      pendingInteraction: {
        kind: 'JUNCTION_CHOICE',
        playerId: 'seat_2',
        nodeId: 'harbor_01',
        remainingSteps: 3,
        options: ['harbor_02', 'glacier_01'],
        lookaheads: {},
      },
    };
    expect(buildJunctionHighlightMap(junctionState, 'seat_1')).toBeNull();
    expect(buildJunctionHighlightMap(junctionState, 'seat_2')?.originNodeId).toBe('harbor_01');

    // Rival human seat_2 crossing 80% of cashGoal triggers warning banner for seat_1
    const nearWinState: GameState = {
      ...base,
      players: {
        ...base.players,
        seat_2: { ...base.players.seat_2!, cash: 13000 },
      },
    };
    const tickerRes = extractBattleTickerEntries(base, nearWinState, [], config, [], 'seat_1');
    expect(tickerRes.entries.some((e) => e.category === 'warning80' && e.actorId === 'seat_2')).toBe(
      true,
    );

    // Losing human seat_1 must NOT gain a false compendium win when AI crimson is bankrupt and seat_2 wins CASH_GOAL
    const promptState: GameState = {
      ...base,
      players: {
        ...base.players,
        seat_2: { ...base.players.seat_2!, cash: 16000 },
        crimson: { ...base.players.crimson!, bankrupt: true },
      },
      pendingInteraction: {
        kind: 'VICTORY_PROMPT',
        winnerId: 'seat_2',
        reason: 'CASH_GOAL',
      },
    };
    const gameOverState: GameState = {
      ...promptState,
      phase: 'GAME_OVER',
      pendingInteraction: null,
    };
    const compResult = extractCompendiumProgress(
      createDefaultMetaCompendium(1000),
      promptState,
      gameOverState,
      [],
      { localPlayerId: 'seat_1', now: 2000 },
    );
    expect(compResult.nextRecord.career.totalGamesPlayed).toBe(1);
    expect(compResult.nextRecord.career.totalWins).toBe(0);
  });

  it('forfeitPlayerInState bankrupts leaving player, advances active turn, and preserves non-leaving active interactions', () => {
    const base = createInitialGameState(
      {
        seed: 'forfeit-test',
        humanName: '甲',
        seats: [
          { id: 'seat_1', name: '甲', isHuman: true },
          { id: 'seat_2', name: '乙', isHuman: true },
          { id: 'crimson', name: '赤焰霸主', isHuman: false },
        ],
        ruleProfile: 'multiplayer-symmetric',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
        bountiesEnabled: true,
      },
      config,
    );

    // Non-active seat_2 forfeiting while seat_1 has JUNCTION_CHOICE preserves seat_1's interaction
    const withJunction: GameState = {
      ...base,
      phase: 'MOVING',
      pendingInteraction: {
        kind: 'JUNCTION_CHOICE',
        playerId: 'seat_1',
        nodeId: 'harbor_01',
        remainingSteps: 2,
        options: ['gold_01', 'timber_01'],
        lookaheads: {},
      },
    };
    const nonActiveForfeit = forfeitPlayerInState(withJunction, 'seat_2', config);
    expect(nonActiveForfeit).not.toBeNull();
    expect(nonActiveForfeit!.nextState.players.seat_2?.bankrupt).toBe(true);
    expect(nonActiveForfeit!.nextState.activePlayerId).toBe('seat_1');
    expect(nonActiveForfeit!.nextState.pendingInteraction?.kind).toBe('JUNCTION_CHOICE');

    // Active player forfeiting advances turn to next alive player (crimson)
    const activeForfeit = forfeitPlayerInState(nonActiveForfeit!.nextState, 'seat_1', config);
    expect(activeForfeit).not.toBeNull();
    expect(activeForfeit!.nextState.players.seat_1?.bankrupt).toBe(true);
    expect(activeForfeit!.nextState.pendingInteraction?.kind).toBe('VICTORY_PROMPT');
    if (activeForfeit!.nextState.pendingInteraction?.kind === 'VICTORY_PROMPT') {
      expect(activeForfeit!.nextState.pendingInteraction.winnerId).toBe('crimson');
    }

    // ELIMINATION VICTORY_PROMPT rejects enterEndless: true
    const badEndless = executeCommand(
      activeForfeit!.nextState,
      {
        type: 'RESOLVE_VICTORY_PROMPT',
        actorId: 'crimson',
        clientSeq: 1,
        enterEndless: true,
      },
      config,
    );
    expect(isErr(badEndless)).toBe(true);
    if (isErr(badEndless)) {
      expect(badEndless.error.code).toBe('INVALID_COMMAND');
    }

    // 3-player dual mode: seat_1 >= cashGoal mid-turn (POST_ROLL_ACTION) must NOT trigger premature CASH_GOAL victory when seat_2 forfeits
    const midTurnHighCash: GameState = {
      ...base,
      phase: 'POST_ROLL_ACTION',
      pendingInteraction: null,
      players: {
        ...base.players,
        seat_1: { ...base.players.seat_1!, cash: 20000 },
      },
    };
    const midTurnForfeit = forfeitPlayerInState(midTurnHighCash, 'seat_2', config);
    expect(midTurnForfeit).not.toBeNull();
    expect(midTurnForfeit!.nextState.players.seat_2?.bankrupt).toBe(true);
    expect(midTurnForfeit!.nextState.phase).toBe('POST_ROLL_ACTION');
    expect(midTurnForfeit!.nextState.pendingInteraction).toBeNull();
    expect(midTurnForfeit!.events.some((e) => e.type === 'victory:triggered')).toBe(false);
  });

  it('waives creditor toll debt in 2-player DEBT_LIQUIDATION when the creditor forfeits, preserves anti-collusion in 3-player, and checks elimination after non-creditor RESOLVE_DEBT', () => {
    const twoPlayerBase = createInitialGameState(
      {
        seed: 'forfeit-debt-2p',
        humanName: '甲',
        seats: [
          { id: 'seat_1', name: '甲', isHuman: true },
          { id: 'seat_2', name: '乙', isHuman: true },
        ],
        ruleProfile: 'multiplayer-symmetric',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
        bountiesEnabled: false,
      },
      config,
    );
    const ownedNodeId = config.map.nodes.find((n) => n.terrain === 'gold')!.id;

    // 1) 2-player: seat_1 owes forfeiting creditor seat_2 more than max liquid cash -> waiving debt immediately grants ELIMINATION victory to seat_1
    const twoPlayerDebt: GameState = {
      ...twoPlayerBase,
      phase: 'LANDING_SETTLEMENT',
      activePlayerId: 'seat_1',
      players: {
        ...twoPlayerBase.players,
        seat_1: { ...twoPlayerBase.players.seat_1!, cash: 50, timber: 0, crystal: 0 },
      },
      nodes: {
        ...twoPlayerBase.nodes,
        [ownedNodeId]: {
          ...twoPlayerBase.nodes[ownedNodeId]!,
          ownerId: 'seat_2',
          level: 3,
        },
      },
      pendingInteraction: {
        kind: 'DEBT_LIQUIDATION',
        playerId: 'seat_1',
        creditorId: 'seat_2',
        amountDue: 9999,
        resumeStep: { kind: 'AFTER_TOLL_BUYOUT', nodeId: ownedNodeId, ownerId: 'seat_2' },
      },
    };
    const twoPlayerResult = forfeitPlayerInState(twoPlayerDebt, 'seat_2', config);
    expect(twoPlayerResult).not.toBeNull();
    expect(twoPlayerResult!.nextState.players.seat_2?.bankrupt).toBe(true);
    expect(twoPlayerResult!.nextState.players.seat_1?.bankrupt).toBe(false);
    expect(twoPlayerResult!.nextState.pendingInteraction?.kind).toBe('VICTORY_PROMPT');
    if (twoPlayerResult!.nextState.pendingInteraction?.kind === 'VICTORY_PROMPT') {
      expect(twoPlayerResult!.nextState.pendingInteraction.winnerId).toBe('seat_1');
      expect(twoPlayerResult!.nextState.pendingInteraction.reason).toBe('ELIMINATION');
    }

    // 2) 3-player: seat_2 forfeiting while seat_1 owes seat_2 keeps DEBT_LIQUIDATION active with creditorId=null
    const threePlayerBase = makeSymmetricState([
      { id: 'seat_1', name: '甲', isHuman: true },
      { id: 'seat_2', name: '乙', isHuman: true },
      { id: 'crimson', name: '赤焰霸主', isHuman: false },
    ]);
    const threePlayerDebt: GameState = {
      ...threePlayerBase,
      phase: 'LANDING_SETTLEMENT',
      activePlayerId: 'seat_1',
      pendingInteraction: {
        kind: 'DEBT_LIQUIDATION',
        playerId: 'seat_1',
        creditorId: 'seat_2',
        amountDue: 400,
        resumeStep: { kind: 'AFTER_TOLL_BUYOUT', nodeId: ownedNodeId, ownerId: 'seat_2' },
      },
    };
    const threePlayerResult = forfeitPlayerInState(threePlayerDebt, 'seat_2', config);
    expect(threePlayerResult).not.toBeNull();
    expect(threePlayerResult!.nextState.pendingInteraction?.kind).toBe('DEBT_LIQUIDATION');
    if (threePlayerResult!.nextState.pendingInteraction?.kind === 'DEBT_LIQUIDATION') {
      expect(threePlayerResult!.nextState.pendingInteraction.creditorId).toBeNull();
    }

    // 3) 2-player non-creditor debt (AFTER_HAZARD): seat_2 forfeits, then seat_1 clears debt -> immediately gets ELIMINATION VICTORY_PROMPT
    const hazardNodeId = config.map.nodes.find((n) => n.terrain === 'hazard')!.id;
    const twoPlayerHazardDebt: GameState = {
      ...twoPlayerBase,
      phase: 'LANDING_SETTLEMENT',
      activePlayerId: 'seat_1',
      players: {
        ...twoPlayerBase.players,
        seat_1: { ...twoPlayerBase.players.seat_1!, cash: 500, timber: 0, crystal: 0 },
      },
      pendingInteraction: {
        kind: 'DEBT_LIQUIDATION',
        playerId: 'seat_1',
        creditorId: null,
        amountDue: 200,
        resumeStep: { kind: 'AFTER_HAZARD', nodeId: hazardNodeId },
      },
    };
    const afterForfeit = forfeitPlayerInState(twoPlayerHazardDebt, 'seat_2', config);
    expect(afterForfeit).not.toBeNull();
    expect(afterForfeit!.nextState.pendingInteraction?.kind).toBe('DEBT_LIQUIDATION');
    const resolved = executeCommand(
      afterForfeit!.nextState,
      {
        type: 'RESOLVE_DEBT',
        actorId: 'seat_1',
        clientSeq: 1,
        sellTimber: 0,
        sellCrystal: 0,
        mortgageNodeIds: [],
      },
      config,
    );
    expect(isOk(resolved)).toBe(true);
    if (isOk(resolved)) {
      expect(resolved.value.nextState.pendingInteraction?.kind).toBe('VICTORY_PROMPT');
      if (resolved.value.nextState.pendingInteraction?.kind === 'VICTORY_PROMPT') {
        expect(resolved.value.nextState.pendingInteraction.winnerId).toBe('seat_1');
        expect(resolved.value.nextState.pendingInteraction.reason).toBe('ELIMINATION');
      }
    }
  });
});

it('三人金币胜利待确认时，退房者清算；其他人仍可继续', () => {
  const base = makeSymmetricState(['a', 'b', 'c'].map((id) => ({ id, name: id, isHuman: true })));
  const state: GameState = {
    ...base, phase: 'LANDING_SETTLEMENT',
    pendingInteraction: { kind: 'VICTORY_PROMPT', winnerId: 'a', reason: 'CASH_GOAL' },
  };
  const quitWinner = forfeitPlayerInState(state, 'a', config)!;
  expect(quitWinner.nextState.players.a?.bankrupt).toBe(true);
  expect(quitWinner.nextState.activePlayerId).toBe('b');
  expect(quitWinner.nextState.phase).toBe('PRE_ROLL_ACTION');
  const quitOther = forfeitPlayerInState(state, 'b', config)!;
  expect(quitOther.nextState.players.b?.bankrupt).toBe(true);
  expect(quitOther.nextState.pendingInteraction).toEqual(state.pendingInteraction);
  const continued = executeCommand(quitOther.nextState, {
    type: 'RESOLVE_VICTORY_PROMPT', actorId: 'a', enterEndless: true, clientSeq: 1,
  }, config);
  if (!continued.ok) throw Error(continued.error.code);
  const end = executeCommand({ ...continued.value.nextState, phase: 'POST_ROLL_ACTION' }, {
    type: 'END_TURN', actorId: 'a', clientSeq: 2,
  }, config);
  expect(end.ok && end.value.nextState.activePlayerId).toBe('c');
});
