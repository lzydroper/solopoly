import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { APP_COPY, formatTemplate, WEATHER_NAMES } from '../../src/config/copyTemplates.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import {
  calculateBuyPrice,
  calculateNodeYield,
  calculateUpgradeCost,
  computeVaultLevel,
  WEATHER_MULTIPLIERS,
} from '../../src/engine/economy.ts';
import type { DomainEvent } from '../../src/engine/events.ts';
import { executeCommand } from '../../src/engine/reducer.ts';
import { settleHarbor, settleLanding } from '../../src/engine/settlement.ts';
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

function makeState(ruleProfile: 'solo' | 'multiplayer-symmetric' = 'solo'): GameState {
  return createInitialGameState(
    {
      seed: 'story-1-4-economy',
      humanName: '领主',
      aiPlayerIds: ['crimson'],
      ruleProfile,
      pressureMode: 'standard',
      victoryMode: 'dual',
      cashGoal: 15000,
    },
    config,
  );
}

describe('Story 1.4 resources, harbor settlement, synergy & remote upgrade limits', () => {
  it('initializes solo buffered vs multiplayer-symmetric resources identically', () => {
    const solo = makeState('solo');
    expect(solo.players.human?.cash).toBe(1000);
    expect(solo.players.human?.timber).toBe(3);
    expect(solo.players.human?.crystal).toBe(1);
    expect(solo.players.crimson?.cash).toBeGreaterThan(solo.players.human!.cash);

    const sym = makeState('multiplayer-symmetric');
    expect(sym.players.crimson?.cash).toBe(sym.players.human?.cash);
    expect(sym.players.crimson?.timber).toBe(sym.players.human?.timber);
    expect(sym.players.crimson?.crystal).toBe(sym.players.human?.crystal);
  });

  it('caps gold multiplier at 4.2x, applies timber(3)/crystal(2) caps BEFORE weather, and zeros mortgaged tiles', () => {
    const base = makeState();
    const state: GameState = {
      ...base,
      weather: 'bountiful',
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          vaultLevel: 5,
          relics: ['hoard_magnet'],
          talents: ['synergy_network', 'expedition_dividend'],
        },
      },
      nodes: {
        ...base.nodes,
        harbor_02: { ...base.nodes.harbor_02!, ownerId: 'human', level: 3 },
        harbor_03: { ...base.nodes.harbor_03!, ownerId: 'human', level: 3, evolution: 'wonder' },
        harbor_04: { ...base.nodes.harbor_04!, ownerId: 'human', level: 3, mortgaged: true },
        peak_02: { ...base.nodes.peak_02!, ownerId: 'human', level: 3, evolution: 'wonder' },
      },
    };

    const y = calculateNodeYield(state, 'harbor_03', config);
    expect(y.synergyCount).toBe(1); // mortgaged harbor_04 excluded
    expect(y.appliedGoldMultiplier).toBeLessThanOrEqual(4.2);
    expect(y.timber).toBe(Math.round(3 * 1.4));

    const mortgagedYield = calculateNodeYield(state, 'harbor_04', config);
    expect(mortgagedYield).toEqual({
      gold: 0,
      timber: 0,
      crystal: 0,
      synergyCount: 0,
      appliedGoldMultiplier: 0,
    });

    // crystal_tide (2.0x) with crystal wonder: cap 2 BEFORE weather -> 2 * 2 = 4
    const tideState: GameState = { ...state, weather: 'crystal_tide' };
    const tideYield = calculateNodeYield(tideState, 'peak_02', config);
    expect(tideYield.crystal).toBe(4);

    // Weather copy template binding
    const weatherText = formatTemplate(APP_COPY.weatherEffect, {
      name: WEATHER_NAMES.crystal_tide,
      ...WEATHER_MULTIPLIERS.crystal_tide,
    });
    expect(weatherText).toContain('晶潮');
    expect(weatherText).toContain('2×');
  });

  it('settles all 0–5 stamp tiers accurately and promotes vault monotonically', () => {
    const init = makeState();
    const base: GameState = {
      ...init,
      nodes: {
        ...init.nodes,
        harbor_02: { ...init.nodes.harbor_02!, ownerId: 'human', level: 1 }, // gold 55
      },
    };

    const withStamps = (stamps: readonly ('glacier' | 'peninsula' | 'lava' | 'reef' | 'peak')[], extra?: Partial<GameState['players'][string]>): GameState => ({
      ...base,
      players: {
        ...base.players,
        human: { ...base.players.human!, stamps, ...extra },
      },
    });

    // 0 stamps (+ emerald_seed still gives 0 timber)
    const s0 = settleHarbor(withStamps([], { relics: ['emerald_seed'] }), 'human', config, []);
    expect(s0.players.human?.cash).toBe(base.players.human!.cash + 60);
    expect(s0.players.human?.timber).toBe(base.players.human!.timber);

    // 1 stamp: 0.45x + 40 (calibrated in Story 5.1 N-1)
    const s1 = settleHarbor(withStamps(['glacier']), 'human', config, []);
    expect(s1.players.human?.cash).toBe(base.players.human!.cash + Math.round(55 * 0.45) + 40);

    // 2 stamps: 1.05x + 180
    const s2 = settleHarbor(withStamps(['glacier', 'peninsula']), 'human', config, []);
    expect(s2.players.human?.cash).toBe(base.players.human!.cash + Math.round(55 * 1.05) + 180);

    // 3 stamps: 1.90x + 420 + 1 crystal
    const s3 = settleHarbor(withStamps(['glacier', 'peninsula', 'lava']), 'human', config, []);
    expect(s3.players.human?.cash).toBe(base.players.human!.cash + Math.round(55 * 1.9) + 420);
    expect(s3.players.human?.crystal).toBe(base.players.human!.crystal + 1);
    expect(s3.players.human?.stamps).toEqual([]);

    // 4 stamps: 2.80x + 750 + 2 crystal + 1 item
    const s4 = settleHarbor(withStamps(['glacier', 'peninsula', 'lava', 'reef']), 'human', config, []);
    expect(s4.players.human?.cash).toBe(base.players.human!.cash + Math.round(55 * 2.8) + 750);
    expect(s4.players.human?.crystal).toBe(base.players.human!.crystal + 2);
    expect(s4.players.human?.items).toHaveLength(1);

    // 5 stamps: 4.00x + 1350 + 3 crystal + 1 item + 1 relic + vault promotion
    const ev5: DomainEvent[] = [];
    const s5 = settleHarbor(
      withStamps(['glacier', 'peninsula', 'lava', 'reef', 'peak'], { cumulativeSettledGold: 1100 }),
      'human',
      config,
      ev5,
    );
    expect(s5.players.human?.items).toHaveLength(1);
    expect(s5.players.human?.relics).toHaveLength(1);
    expect(s5.players.human?.vaultLevel).toBeGreaterThanOrEqual(2);
    expect(ev5.some((e) => e.type === 'vault:promoted')).toBe(true);
    expect(computeVaultLevel(16000, config)).toBe(5);
  });

  it('handles buy errors, emerald_seed discount, 40% inspection, remote upgrade limits & turn reset', () => {
    const base = makeState();
    const emeraldPlayer = { ...base.players.human!, relics: ['emerald_seed' as const] };
    expect(calculateBuyPrice(280, 'gold', emeraldPlayer)).toBe(Math.round(280 * 0.85));
    expect(calculateBuyPrice(240, 'timber', emeraldPlayer)).toBe(Math.round(240 * 0.85));
    expect(calculateBuyPrice(360, 'crystal', emeraldPlayer)).toBe(360);
    expect(calculateBuyPrice(420, 'compound', emeraldPlayer)).toBe(420);

    // Buy insufficient cash returns Result error without mutating
    const poorState: GameState = {
      ...base,
      players: {
        ...base.players,
        human: { ...base.players.human!, position: 'harbor_02', cash: 100 },
      },
    };
    const poorLanded = settleLanding(poorState, 'human', config, []);
    const poorBuy = executeCommand(
      poorLanded,
      { type: 'BUY_PROPERTY', actorId: 'human', clientSeq: 1, nodeId: 'harbor_02' },
      config,
    );
    expect(poorBuy.ok).toBe(false);
    if (!poorBuy.ok) expect(poorBuy.error.code).toBe('INSUFFICIENT_CASH');

    // Full flow: buy -> 40% inspection -> free upgrade (no remote quota) -> remote upgrade -> quota exhausted -> END_TURN reset
    const state: GameState = {
      ...base,
      players: {
        ...base.players,
        human: { ...base.players.human!, position: 'harbor_02', cash: 2000, timber: 15, crystal: 5 },
      },
    };
    const landed = settleLanding(state, 'human', config, []);
    const bought = executeCommand(
      landed,
      { type: 'BUY_PROPERTY', actorId: 'human', clientSeq: 1, nodeId: 'harbor_02' },
      config,
    );
    expect(isOk(bought)).toBe(true);
    if (!isOk(bought)) return;

    const revisitEvents: DomainEvent[] = [];
    const revisited = settleLanding(bought.value.nextState, 'human', config, revisitEvents);
    expect(revisitEvents.some((e) => e.type === 'inspection:paid' && e.goldEarned === 22)).toBe(true);

    const freeUp = executeCommand(
      revisited,
      { type: 'UPGRADE_PROPERTY', actorId: 'human', clientSeq: 2, nodeId: 'harbor_02', isRemote: false },
      config,
    );
    expect(isOk(freeUp)).toBe(true);
    if (!isOk(freeUp)) return;
    expect(freeUp.value.nextState.players.human?.remoteUpgradeUsedThisTurn).toBe(false);

    // Free remote upgrade is disabled; must use evolution_blueprint (远程敕建卷)
    const blockedFreeRemote = executeCommand(
      freeUp.value.nextState,
      { type: 'UPGRADE_PROPERTY', actorId: 'human', clientSeq: 3, nodeId: 'harbor_02', isRemote: true },
      config,
    );
    expect(blockedFreeRemote.ok).toBe(false);
    if (!blockedFreeRemote.ok) {
      expect(blockedFreeRemote.error.code).toBe('REMOTE_EVOLUTION_REQUIRES_BLUEPRINT');
    }

    const withScroll: GameState = {
      ...freeUp.value.nextState,
      players: {
        ...freeUp.value.nextState.players,
        human: {
          ...freeUp.value.nextState.players.human!,
          items: ['evolution_blueprint', 'evolution_blueprint'],
        },
      },
    };

    // Upgrade via evolution_blueprint checks insufficient timber / crystal properly
    const noTimber: GameState = {
      ...withScroll,
      players: {
        ...withScroll.players,
        human: { ...withScroll.players.human!, timber: 0 },
      },
    };
    const errTimber = executeCommand(
      noTimber,
      {
        type: 'USE_ITEM',
        actorId: 'human',
        clientSeq: 3,
        itemId: 'evolution_blueprint',
        targetNodeId: 'harbor_02',
      },
      config,
    );
    expect(errTimber.ok).toBe(false);
    if (!errTimber.ok) expect(errTimber.error.code).toBe('NO_VALID_TARGET');

    const noCrystal: GameState = {
      ...withScroll,
      players: {
        ...withScroll.players,
        human: { ...withScroll.players.human!, crystal: 0 },
      },
    };
    const errCrystal = executeCommand(
      noCrystal,
      {
        type: 'USE_ITEM',
        actorId: 'human',
        clientSeq: 3,
        itemId: 'evolution_blueprint',
        targetNodeId: 'harbor_02',
      },
      config,
    );
    expect(errCrystal.ok).toBe(false);
    if (!errCrystal.ok) expect(errCrystal.error.code).toBe('NO_VALID_TARGET');

    // Consuming 1 evolution_blueprint upgrades Lv.2 -> Lv.3 remotely
    const remote1 = executeCommand(
      withScroll,
      {
        type: 'USE_ITEM',
        actorId: 'human',
        clientSeq: 3,
        itemId: 'evolution_blueprint',
        targetNodeId: 'harbor_02',
      },
      config,
    );
    expect(isOk(remote1)).toBe(true);
    if (!isOk(remote1)) return;
    expect(remote1.value.nextState.nodes.harbor_02?.level).toBe(3);
    expect(remote1.value.nextState.players.human?.items).toEqual(['evolution_blueprint']);

    // Consuming a second scroll in the same turn works for another owned land (1 scroll = 1 remote upgrade)
    const withSecondLand: GameState = {
      ...remote1.value.nextState,
      nodes: {
        ...remote1.value.nextState.nodes,
        harbor_03: { ...remote1.value.nextState.nodes.harbor_03!, ownerId: 'human', level: 1 },
      },
    };
    const remote2 = executeCommand(
      withSecondLand,
      {
        type: 'USE_ITEM',
        actorId: 'human',
        clientSeq: 4,
        itemId: 'evolution_blueprint',
        targetNodeId: 'harbor_03',
      },
      config,
    );
    expect(isOk(remote2)).toBe(true);
    if (!isOk(remote2)) return;
    expect(remote2.value.nextState.nodes.harbor_03?.level).toBe(2);
    expect(remote2.value.nextState.players.human?.items).toEqual([]);

    // Full round END_TURN transitions cleanly
    const endH = executeCommand(
      remote2.value.nextState,
      { type: 'END_TURN', actorId: 'human', clientSeq: 5 },
      config,
    );
    expect(isOk(endH)).toBe(true);
    if (!isOk(endH)) return;
    const endAi = executeCommand(
      { ...endH.value.nextState, phase: 'POST_ROLL_ACTION' },
      { type: 'END_TURN', actorId: 'crimson', clientSeq: 1 },
      config,
    );
    expect(isOk(endAi)).toBe(true);
    if (!isOk(endAi)) return;
    expect(endAi.value.nextState.activePlayerId).toBe('human');

    // Titan wrench single-round discount & island sovereignty free Lv.4 crystal
    const wrenchPlayer = {
      ...remote1.value.nextState.players.human!,
      relics: ['titan_wrench' as const],
      talents: ['island_sovereignty' as const],
    };
    expect(calculateUpgradeCost(280, 3, wrenchPlayer, config)).toEqual({
      gold: Math.round(280 * 2.5 * 0.8),
      timber: Math.round(8 * 0.8),
      crystal: 0,
    });
  });
});
