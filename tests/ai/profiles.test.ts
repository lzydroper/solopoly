import { describe, expect, it } from 'vitest';
import { decideAiCommand } from '../../src/ai/agent.ts';
import {
  decideLv4EvolutionBranch,
  evaluateMarketTradeAction,
  evaluateUtilityItemAction,
  shouldDeployUnderfootRpsRobot,
  shouldPlaceUnderfootBarricade,
} from '../../src/ai/tactics.ts';
import { evaluateRemoteDiceChoice } from '../../src/ai/evaluator.ts';
import { createAiBoardContext } from '../../src/ai/types.ts';
import {
  AI_PROFILE_ORDER,
  AI_PROFILES,
  DEFAULT_AI_COUNT,
  getAiDisplayName,
  getAiPersonalityWeights,
  getPlayerColorCss,
  getPlayerColorHex,
  getPlayerCrestId,
  selectAiProfiles,
} from '../../src/config/aiProfiles.ts';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import { executeCommand } from '../../src/engine/reducer.ts';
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

function makeFiveAiState(seed = 'story-2-5-profiles'): GameState {
  return createInitialGameState(
    {
      seed,
      humanName: '领主',
      aiPlayerIds: selectAiProfiles(5),
      ruleProfile: 'solo',
      pressureMode: 'standard',
      victoryMode: 'dual',
      cashGoal: 15000,
    },
    config,
  );
}

describe('Story 2.5 AI personality profiles SSOT & behavioral differentiation', () => {
  it('defines all 5 distinct AI profiles with color-blind safe crests, Chinese names, and 1-5 selection', () => {
    expect(AI_PROFILE_ORDER).toEqual(['crimson', 'astral', 'emerald', 'abyss', 'azure']);
    expect(DEFAULT_AI_COUNT).toBe(4);
    expect(selectAiProfiles()).toEqual(['crimson', 'astral', 'emerald', 'abyss']);
    expect(selectAiProfiles(1)).toEqual(['crimson']);
    expect(selectAiProfiles(5)).toEqual(['crimson', 'astral', 'emerald', 'abyss', 'azure']);
    expect(selectAiProfiles(0)).toEqual(['crimson']);
    expect(selectAiProfiles(99)).toEqual(['crimson', 'astral', 'emerald', 'abyss', 'azure']);

    const crests = new Set<string>([getPlayerCrestId('human')]);
    const colors = new Set<number>([getPlayerColorHex('human')]);
    for (const id of AI_PROFILE_ORDER) {
      const profile = AI_PROFILES[id];
      expect(profile.name.length).toBeGreaterThan(0);
      expect(profile.archetype.length).toBeGreaterThan(0);
      expect(getAiDisplayName(id)).toBe(profile.name);
      expect(getPlayerColorHex(id)).toBe(profile.colorHex);
      expect(getPlayerColorCss(id)).toBe(profile.colorCss);
      crests.add(getPlayerCrestId(id));
      colors.add(getPlayerColorHex(id));
    }
    expect(crests.size).toBe(6);
    expect(colors.size).toBe(6);

    const state = makeFiveAiState();
    expect(state.players.crimson?.name).toBe('赤焰霸主');
    expect(state.players.astral?.name).toBe('星穹大贤');
    expect(state.players.emerald?.name).toBe('翡翠财阀');
    expect(state.players.abyss?.name).toBe('深渊刺客');
    expect(state.players.azure?.name).toBe('沧澜行商');
  });

  it('produces clear behavioral divergence across Lv.4 evolution, market arbitrage, disruption, and mobility', () => {
    const base = makeFiveAiState('divergence-check');

    // 1. Lv.4 进化倾向：同一块非咽喉金矿（harbor_04），赤焰霸主选要塞，星穹大贤与翡翠财阀选奇观
    const evoState: GameState = {
      ...base,
      nodes: {
        ...base.nodes,
        harbor_04: { ...base.nodes.harbor_04!, ownerId: 'crimson', level: 3 },
      },
    };
    const evoCtx = createAiBoardContext(evoState, 'crimson', config);
    expect(
      decideLv4EvolutionBranch(evoState, 'harbor_04', config, evoCtx, getAiPersonalityWeights('crimson')),
    ).toBe('fortress');
    expect(
      decideLv4EvolutionBranch(evoState, 'harbor_04', config, evoCtx, getAiPersonalityWeights('astral')),
    ).toBe('wonder');
    expect(
      decideLv4EvolutionBranch(evoState, 'harbor_04', config, evoCtx, getAiPersonalityWeights('emerald')),
    ).toBe('wonder');

    // 2. 黑市低吸高抛：翡翠财阀（marketArbitrageWeight 1.7）在中等偏低价 37 即可主动吸筹，赤焰（0.85）不买
    const mildLowMarket: GameState = {
      ...base,
      marketBasePrices: { timber: 37, crystal: 92 },
      marketPrices: { timber: 37, crystal: 92 },
      players: {
        ...base.players,
        emerald: { ...base.players.emerald!, cash: 2200, timber: 2, crystal: 2 },
        crimson: { ...base.players.crimson!, cash: 2200, timber: 2, crystal: 2 },
      },
    };
    const emeraldBuy = evaluateMarketTradeAction(
      mildLowMarket,
      'emerald',
      config,
      getAiPersonalityWeights('emerald'),
    );
    const crimsonBuy = evaluateMarketTradeAction(
      mildLowMarket,
      'crimson',
      config,
      getAiPersonalityWeights('crimson'),
    );
    expect(emeraldBuy?.side).toBe('BUY');
    expect(crimsonBuy).toBeNull();

    // 3. 破坏倾向：深渊刺客（disruptionWeight 1.8）对中现金领跑者果断派掠夺蜂并在咽喉设障/机器人，星穹（0.8）保守保留
    const disruptState: GameState = {
      ...base,
      activePlayerIndex: 4,
      activePlayerId: 'abyss',
      phase: 'PRE_ROLL_ACTION',
      players: {
        ...base.players,
        human: { ...base.players.human!, cash: 500, position: 'harbor_04', shieldStacks: 0 },
        crimson: { ...base.players.crimson!, cash: 300 },
        emerald: { ...base.players.emerald!, cash: 300 },
        azure: { ...base.players.azure!, cash: 300 },
        abyss: {
          ...base.players.abyss!,
          position: 'peak_02',
          cash: 450,
          items: ['plunder_drone', 'absolute_barricade', 'rps_robot'],
        },
        astral: {
          ...base.players.astral!,
          position: 'peak_02',
          cash: 450,
          items: ['plunder_drone', 'absolute_barricade', 'rps_robot'],
        },
      },
    };
    const abyssCtx = createAiBoardContext(disruptState, 'abyss', config);
    expect(
      evaluateUtilityItemAction(disruptState, 'abyss', config, abyssCtx, getAiPersonalityWeights('abyss')),
    ).toBe('plunder_drone');
    expect(
      shouldPlaceUnderfootBarricade(disruptState, 'abyss', config, abyssCtx, getAiPersonalityWeights('abyss')),
    ).toBe(true);
    expect(
      shouldDeployUnderfootRpsRobot(disruptState, 'abyss', config, abyssCtx, getAiPersonalityWeights('abyss')),
    ).toBe(true);

    const astralActive: GameState = {
      ...disruptState,
      activePlayerIndex: 2,
      activePlayerId: 'astral',
    };
    const astralCtx = createAiBoardContext(astralActive, 'astral', config);
    expect(
      evaluateUtilityItemAction(astralActive, 'astral', config, astralCtx, getAiPersonalityWeights('astral')),
    ).toBeNull();

    // 4. 远征机动倾向：沧澜行商（expeditionMobilityWeight 1.8）对遥控骰狙击门槛低于赤焰霸主（1.0）
    const mobilityState: GameState = {
      ...base,
      activePlayerIndex: 5,
      activePlayerId: 'azure',
      phase: 'PRE_ROLL_ACTION',
      players: {
        ...base.players,
        azure: {
          ...base.players.azure!,
          position: 'harbor_04',
          lastNodeId: 'harbor_03',
          cash: 1000,
          items: ['remote_dice'],
        },
        crimson: {
          ...base.players.crimson!,
          position: 'harbor_04',
          lastNodeId: 'harbor_03',
          cash: 1000,
          items: ['remote_dice'],
        },
      },
    };
    const azureChoice = evaluateRemoteDiceChoice(
      mobilityState,
      'azure',
      config,
      createAiBoardContext(mobilityState, 'azure', config),
      getAiPersonalityWeights('azure'),
    );
    const crimsonChoice = evaluateRemoteDiceChoice(
      mobilityState,
      'crimson',
      config,
      createAiBoardContext(mobilityState, 'crimson', config),
      getAiPersonalityWeights('crimson'),
    );
    expect(azureChoice).not.toBeNull();
    // 沧澜行商因为高远征权重给相同路径算出的检查点边际收益显著高于赤焰
    if (azureChoice && crimsonChoice) {
      expect(azureChoice.bestScore).toBeGreaterThan(crimsonChoice.bestScore);
    } else {
      expect(azureChoice).not.toBeNull();
    }
  });

  it('auto-loads each AI profile weights inside decideAiCommand across a 5-AI multi-turn run', () => {
    const base = makeFiveAiState('five-ai-auto-profile');
    let state: GameState = {
      ...base,
      players: {
        ...base.players,
        human: { ...base.players.human!, isHuman: false },
      },
    };

    let commands = 0;
    while (state.phase !== 'GAME_OVER' && state.turn <= 12 && commands < 1200) {
      const actorId = state.activePlayerId;
      // 不传第 4 参数 weights，验证自动绑定对应 AI 性格权重
      const cmd = decideAiCommand(state, actorId, config);
      expect(cmd).not.toBeNull();
      if (!cmd) break;
      const res = executeCommand(state, cmd, config);
      expect(isOk(res), `failed ${cmd.type} for ${actorId}`).toBe(true);
      if (!isOk(res)) break;
      state = res.value.nextState;
      commands += 1;
    }

    expect(commands).toBeGreaterThan(60);
    expect(state.turn).toBeGreaterThanOrEqual(4);
  });
});
