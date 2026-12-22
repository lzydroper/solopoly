import { describe, expect, it } from 'vitest';
import {
  chooseBestJunctionOption,
  evaluateForwardPaths,
  evaluateRemoteDiceChoice,
  shouldUseDoubleDice,
} from '../../src/ai/evaluator.ts';
import { createAiBoardContext, DEFAULT_AI_WEIGHTS } from '../../src/ai/types.ts';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import {
  createInitialGameState,
  type GameConfig,
  type GameState,
} from '../../src/engine/state.ts';
import { getBranchLookahead } from '../../src/engine/topology.ts';

const config: GameConfig = {
  map: ARCHIPELAGO_V2_MAP,
  balance: DEFAULT_BALANCE_CONFIG,
};

function makeState(seed = 'ai-eval-seed'): GameState {
  const base = createInitialGameState(
    {
      seed,
      humanName: '领主',
      aiPlayerIds: ['crimson', 'emerald'],
      ruleProfile: 'solo',
      pressureMode: 'standard',
      victoryMode: 'dual',
      cashGoal: 15000,
    },
    config,
  );
  return {
    ...base,
    activePlayerIndex: 1,
    activePlayerId: 'crimson',
    phase: 'PRE_ROLL_ACTION',
  };
}

describe('AI 3-6 step lookahead evaluator & remote dice search', () => {
  it('chooses junction branch leading to uncollected checkpoint and avoids enemy high-toll fortress', () => {
    const base = makeState('eval-junction-checkpoint');
    // At peak_02 coming from harbor_04: options are peak_01 (checkpoint) vs peak_03 (enemy Lv.4 fortress)
    const state: GameState = {
      ...base,
      phase: 'MOVING',
      players: {
        ...base.players,
        crimson: {
          ...base.players.crimson!,
          position: 'peak_02',
          lastNodeId: 'harbor_04',
          cash: 900,
        },
      },
      nodes: {
        ...base.nodes,
        peak_03: {
          ...base.nodes.peak_03!,
          ownerId: 'human',
          level: 4,
          evolution: 'fortress',
        },
      },
    };
    const pending = {
      kind: 'JUNCTION_CHOICE' as const,
      playerId: 'crimson',
      nodeId: 'peak_02',
      remainingSteps: 3,
      options: ['peak_01', 'peak_03'] as const,
      lookaheads: {
        peak_01: getBranchLookahead(config.map, 'peak_02', 'peak_01', state.bridges, 6),
        peak_03: getBranchLookahead(config.map, 'peak_02', 'peak_03', state.bridges, 6),
      },
    };

    const ctx = createAiBoardContext(state, 'crimson', config);
    const chosen = chooseBestJunctionOption(state, 'crimson', pending, config, ctx, DEFAULT_AI_WEIGHTS);
    expect(chosen).toBe('peak_01');
  });

  it('prefers returning to harbor when carrying 3+ stamps and owning productive lands', () => {
    const base = makeState('eval-harbor-stamps');
    // At harbor_02 coming from reef_02: harbor_01 (1 step to 3-stamp settlement!) vs harbor_03 / harbor_08
    const state: GameState = {
      ...base,
      phase: 'MOVING',
      players: {
        ...base.players,
        crimson: {
          ...base.players.crimson!,
          position: 'harbor_02',
          lastNodeId: 'reef_02',
          cash: 800,
          stamps: ['peak', 'glacier', 'reef'],
        },
      },
      nodes: {
        ...base.nodes,
        harbor_04: { ...base.nodes.harbor_04!, ownerId: 'crimson', level: 2 },
        harbor_05: { ...base.nodes.harbor_05!, ownerId: 'crimson', level: 2 },
        peak_02: { ...base.nodes.peak_02!, ownerId: 'crimson', level: 2 },
      },
    };
    const pending = {
      kind: 'JUNCTION_CHOICE' as const,
      playerId: 'crimson',
      nodeId: 'harbor_02',
      remainingSteps: 1,
      options: ['harbor_01', 'harbor_03', 'harbor_08'] as const,
      lookaheads: {
        harbor_01: getBranchLookahead(config.map, 'harbor_02', 'harbor_01', state.bridges, 6),
        harbor_03: getBranchLookahead(config.map, 'harbor_02', 'harbor_03', state.bridges, 6),
        harbor_08: getBranchLookahead(config.map, 'harbor_02', 'harbor_08', state.bridges, 6),
      },
    };

    const ctx = createAiBoardContext(state, 'crimson', config);
    const chosen = chooseBestJunctionOption(state, 'crimson', pending, config, ctx, DEFAULT_AI_WEIGHTS);
    expect(chosen).toBe('harbor_01');
  });

  it('uses remote_dice to hit an exact high-value target (harbor settlement / uncooled relic) or dodge lethal toll', () => {
    const base = makeState('eval-remote-dice');
    // Standing on harbor_04 coming from peak_02:
    // harbor_04 -> harbor_03 (1) -> harbor_02 (2) -> harbor_01 (3, 4-stamp harbor settlement!)
    // Make harbor_03 and harbor_05 enemy Lv.4 fortresses so 1d6 risks lethal toll while diceValue=3 lands cleanly or avoids worse trap;
    // Better: put enemy Lv.4 fortress on harbor_02 and harbor_05, uncooled relic at peak_10 (2 steps from peak_01 -> peak_06 -> peak_10).
    const state: GameState = {
      ...base,
      bridges: {
        ...base.bridges,
        bridge_04: false,
        bridge_05: false,
      },
      players: {
        ...base.players,
        crimson: {
          ...base.players.crimson!,
          position: 'peak_01',
          lastNodeId: 'peak_02',
          cash: 700,
          items: ['remote_dice'],
          stamps: ['peak'],
        },
      },
      nodes: {
        ...base.nodes,
        // 1 step to peak_06 (own), 2 steps to peak_10 (secret + uncooled relic altar!)
        peak_06: { ...base.nodes.peak_06!, ownerId: 'crimson', level: 1 },
        // Make other branches dangerous enemy Lv.4 fortresses
        peak_09: { ...base.nodes.peak_09!, ownerId: 'human', level: 4, evolution: 'fortress' },
        peak_07: { ...base.nodes.peak_07!, ownerId: 'human', level: 4, evolution: 'fortress' },
        glacier_02: { ...base.nodes.glacier_02!, ownerId: 'human', level: 4, evolution: 'fortress' },
      },
    };

    const ctx = createAiBoardContext(state, 'crimson', config);
    const remoteChoice = evaluateRemoteDiceChoice(state, 'crimson', config, ctx, DEFAULT_AI_WEIGHTS);
    expect(remoteChoice).not.toBeNull();
    expect(remoteChoice?.diceValue).toBe(2);
  });

  it('accounts for rps_robot pool expected value (5/12 win vs 7/12 loss) and facility cooldowns', () => {
    const base = makeState('eval-robot-ev');
    // Compare path with a huge robot pool (420 gold) vs empty robot pool (0 gold) at peak_03
    const lowPoolState: GameState = {
      ...base,
      players: {
        ...base.players,
        crimson: {
          ...base.players.crimson!,
          position: 'peak_02',
          lastNodeId: 'harbor_04',
          cash: 600,
        },
      },
      nodes: {
        ...base.nodes,
        peak_03: { ...base.nodes.peak_03!, rpsRobotPool: 0 },
      },
    };
    const hugePoolState: GameState = {
      ...lowPoolState,
      nodes: {
        ...lowPoolState.nodes,
        peak_03: { ...lowPoolState.nodes.peak_03!, rpsRobotPool: 600 },
      },
    };

    const ctxLow = createAiBoardContext(lowPoolState, 'crimson', config);
    const ctxHuge = createAiBoardContext(hugePoolState, 'crimson', config);
    const scoreLow = evaluateForwardPaths(lowPoolState, 'crimson', 'peak_03', 'peak_02', 1, config, ctxLow, DEFAULT_AI_WEIGHTS);
    const scoreHuge = evaluateForwardPaths(hugePoolState, 'crimson', 'peak_03', 'peak_02', 1, config, ctxHuge, DEFAULT_AI_WEIGHTS);
    expect(scoreHuge).toBeGreaterThan(scoreLow + 150);

    // Cooled-down relic altar scores lower than ready relic altar
    const readyRelic = { ...lowPoolState, nodes: { ...lowPoolState.nodes, peak_10: { ...lowPoolState.nodes.peak_10!, secretDiscovered: true, cooldownRemaining: 0 } } };
    const cooledRelic = { ...readyRelic, nodes: { ...readyRelic.nodes, peak_10: { ...readyRelic.nodes.peak_10!, cooldownRemaining: 4 } } };
    const sReady = evaluateForwardPaths(readyRelic, 'crimson', 'peak_10', 'peak_06', 1, config, createAiBoardContext(readyRelic, 'crimson', config), DEFAULT_AI_WEIGHTS);
    const sCooled = evaluateForwardPaths(cooledRelic, 'crimson', 'peak_10', 'peak_06', 1, config, createAiBoardContext(cooledRelic, 'crimson', config), DEFAULT_AI_WEIGHTS);
    expect(sReady).toBeGreaterThan(sCooled + 200);
  });

  it('triggers double_dice when expedition value is high and avoids it when surrounded by lethal enemy tolls', () => {
    const base = makeState('eval-double-dice');
    const safeExpedition: GameState = {
      ...base,
      players: {
        ...base.players,
        crimson: {
          ...base.players.crimson!,
          position: 'harbor_01',
          cash: 1200,
          items: ['double_dice'],
        },
      },
    };
    expect(
      shouldUseDoubleDice(
        safeExpedition,
        'crimson',
        config,
        createAiBoardContext(safeExpedition, 'crimson', config),
        DEFAULT_AI_WEIGHTS,
      ),
    ).toBe(true);

    // Surrounded by lethal enemy Lv.4 fortresses on isolated glacier (with facilities cooled down) -> must avoid double_dice
    const lethalNodes = { ...base.nodes };
    for (const id of [
      'glacier_02',
      'glacier_03',
      'glacier_04',
      'glacier_05',
      'glacier_07',
      'glacier_08',
      'glacier_09',
    ] as const) {
      lethalNodes[id] = { ...lethalNodes[id]!, ownerId: 'human', level: 4, evolution: 'fortress' };
    }
    for (const id of ['glacier_06', 'glacier_10', 'glacier_12'] as const) {
      lethalNodes[id] = { ...lethalNodes[id]!, secretDiscovered: true, cooldownRemaining: 5 };
    }
    const lethalTrap: GameState = {
      ...base,
      bridges: {
        ...base.bridges,
        bridge_04: false,
        bridge_06: false,
        bridge_08: false,
      },
      nodes: lethalNodes,
      players: {
        ...base.players,
        crimson: {
          ...base.players.crimson!,
          position: 'glacier_02',
          lastNodeId: 'glacier_01',
          stamps: ['glacier'],
          cash: 150,
          items: ['double_dice'],
        },
      },
    };
    expect(
      shouldUseDoubleDice(
        lethalTrap,
        'crimson',
        config,
        createAiBoardContext(lethalTrap, 'crimson', config),
        DEFAULT_AI_WEIGHTS,
      ),
    ).toBe(false);
  });

  it('does not falsely score 6th-step enemy landing toll when remainingSteps > 6, and retains harbor pass-through value with rps_robot', () => {
    const base = makeState('eval-horizon-and-harbor-robot');

    // Minimal 8-node linear chain isolates horizon truncation: n6 is a lethal enemy Lv.4 fortress at step 6
    const linearNodes = Array.from({ length: 8 }, (_, i) => ({
      id: `n${i}`,
      name: `N${i}`,
      islandId: 'harbor' as const,
      terrain: i === 0 ? ('start' as const) : ('gold' as const),
      x: i * 50,
      y: 0,
      isChokepoint: false,
      isSecret: false,
    }));
    const linearEdges = Array.from({ length: 7 }, (_, i) => ({ from: `n${i}`, to: `n${i + 1}` }));
    const linearConfig: GameConfig = {
      balance: DEFAULT_BALANCE_CONFIG,
      map: { id: 'linear_test', name: 'linear', version: 'test', nodes: linearNodes, edges: linearEdges, bridges: [] },
    };
    const linearBase = createInitialGameState(
      {
        seed: 'linear-horizon',
        humanName: '领主',
        aiPlayerIds: ['crimson'],
        ruleProfile: 'solo',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
      },
      linearConfig,
    );
    const linearState: GameState = {
      ...linearBase,
      activePlayerIndex: 1,
      activePlayerId: 'crimson',
      phase: 'MOVING',
      players: {
        ...linearBase.players,
        crimson: { ...linearBase.players.crimson!, position: 'n0', cash: 400 },
      },
      nodes: {
        ...linearBase.nodes,
        n6: { ...linearBase.nodes.n6!, ownerId: 'human', level: 4, evolution: 'fortress' },
      },
    };
    const ctxLinear = createAiBoardContext(linearState, 'crimson', linearConfig);
    const exact6Score = evaluateForwardPaths(
      linearState,
      'crimson',
      'n1',
      'n0',
      6,
      linearConfig,
      ctxLinear,
      DEFAULT_AI_WEIGHTS,
    );
    const truncated9Score = evaluateForwardPaths(
      linearState,
      'crimson',
      'n1',
      'n0',
      9,
      linearConfig,
      ctxLinear,
      DEFAULT_AI_WEIGHTS,
    );
    // When exactSteps=9 (>6 horizon), step 6 (n6) is a pass-through tile, so it must NOT incur the massive lethal landing toll penalty
    expect(truncated9Score).toBeGreaterThan(exact6Score + 500);

    // Harbor pass-through with 3 stamps + rpsRobotPool still scores settlement burst
    const robotHarborState: GameState = {
      ...base,
      players: {
        ...base.players,
        crimson: {
          ...base.players.crimson!,
          position: 'harbor_02',
          lastNodeId: 'harbor_03',
          cash: 800,
          stamps: ['peak', 'glacier', 'reef'],
        },
      },
      nodes: {
        ...base.nodes,
        harbor_01: { ...base.nodes.harbor_01!, rpsRobotPool: 42 },
        harbor_04: { ...base.nodes.harbor_04!, ownerId: 'crimson', level: 2 },
        harbor_05: { ...base.nodes.harbor_05!, ownerId: 'crimson', level: 2 },
      },
    };
    const robotHarborNoStamps: GameState = {
      ...robotHarborState,
      players: {
        ...robotHarborState.players,
        crimson: {
          ...robotHarborState.players.crimson!,
          stamps: [],
        },
      },
    };
    const scoreWithStamps = evaluateForwardPaths(
      robotHarborState,
      'crimson',
      'harbor_01',
      'harbor_02',
      2,
      config,
      createAiBoardContext(robotHarborState, 'crimson', config),
      DEFAULT_AI_WEIGHTS,
    );
    const scoreNoStamps = evaluateForwardPaths(
      robotHarborNoStamps,
      'crimson',
      'harbor_01',
      'harbor_02',
      2,
      config,
      createAiBoardContext(robotHarborNoStamps, 'crimson', config),
      DEFAULT_AI_WEIGHTS,
    );
    expect(scoreWithStamps).toBeGreaterThan(scoreNoStamps + 500);
  });
});
