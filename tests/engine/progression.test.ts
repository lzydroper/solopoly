import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { BOUNTY_ORDER, RELIC_DEFINITIONS, TALENT_DEFINITIONS } from '../../src/config/entities.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import {
  calculateBuyPrice,
  calculateExpeditionTax,
  calculateNodeToll,
  calculateNodeYield,
  calculateUpgradeCost,
  computeVaultLevel,
} from '../../src/engine/economy.ts';
import { executeCommand } from '../../src/engine/reducer.ts';
import { hashSeed, nextFloat } from '../../src/engine/rng.ts';
import {
  advanceMovement,
  applyEnemyToll,
  declarePlayerBankruptcy,
  grantRandomRelic,
  settleHarbor,
  settleLanding,
} from '../../src/engine/settlement.ts';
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

function makeState(seed = 'story-2-3-progression'): GameState {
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

function findSeedWithFirstFloat(predicate: (v: number) => boolean): number {
  for (let i = 1; i < 5000; i += 1) {
    const seed = hashSeed(`prog-float-${i}`);
    const r = nextFloat(seed);
    if (predicate(r.value)) {
      return seed;
    }
  }
  throw new Error('Failed to find deterministic seed');
}

describe('Story 2.3 relics, vault, Lv.4 evolution, 3x3 talents & 5-step bounties', () => {
  it('defines all 10 unique relics and enforces non-duplication + overflow (+3 crystal, +350 gold)', () => {
    expect(Object.keys(RELIC_DEFINITIONS)).toHaveLength(10);
    expect(Object.keys(TALENT_DEFINITIONS)).toHaveLength(9);
    expect(BOUNTY_ORDER).toHaveLength(5);

    let state = makeState('relic-pool');
    const events: import('../../src/engine/events.ts').DomainEvent[] = [];
    for (let i = 0; i < 10; i += 1) {
      state = grantRandomRelic(state, 'human', events);
    }
    expect(new Set(state.players.human?.relics).size).toBe(10);

    const cashBefore = state.players.human!.cash;
    const crystalBefore = state.players.human!.crystal;
    const overflowed = grantRandomRelic(state, 'human', events);
    expect(overflowed.players.human?.relics).toHaveLength(10);
    expect(overflowed.players.human?.cash).toBe(cashBefore + 350);
    expect(overflowed.players.human?.crystal).toBe(crystalBefore + 3);
  });

  it('triggers astral_prism, endless_granary, junction_compass, leyline_core, fate_twin_dice, and vault promotion', () => {
    const base = makeState('relics-passives');
    // 1. astral_prism (4 owned lands -> +1 crystal) + endless_granary (+25% gold, +1 crystal) + vault promotion
    const harborState: GameState = {
      ...base,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          stamps: ['glacier', 'peninsula', 'lava', 'reef'],
          relics: ['golden_abacus', 'astral_prism', 'emerald_seed'],
          talents: ['endless_granary'],
          cumulativeSettledGold: 1100,
          vaultLevel: 1,
        },
      },
      nodes: {
        ...base.nodes,
        harbor_02: { ...base.nodes.harbor_02!, ownerId: 'human', level: 2 },
        harbor_03: { ...base.nodes.harbor_03!, ownerId: 'human', level: 2 },
        harbor_04: { ...base.nodes.harbor_04!, ownerId: 'human', level: 2 },
        harbor_06: { ...base.nodes.harbor_06!, ownerId: 'human', level: 2 },
      },
    };
    const hEvents: import('../../src/engine/events.ts').DomainEvent[] = [];
    const settled = settleHarbor(harborState, 'human', config, hEvents);
    // 4 stamps tier gives +2 crystal, astral_prism (4 lands) +1, endless_granary +1 => +4 crystal
    expect(settled.players.human?.crystal).toBe(1 + 2 + 1 + 1);
    expect(settled.players.human?.vaultLevel).toBeGreaterThanOrEqual(2);
    expect(hEvents.some((e) => e.type === 'vault:promoted')).toBe(true);

    // 2. junction_compass triggers on degree >= 3 node (harbor_04 has degree 3)
    const compassState: GameState = {
      ...base,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'harbor_03',
          lastNodeId: 'harbor_02',
          relics: ['junction_compass'],
        },
      },
    };
    const cEvents: import('../../src/engine/events.ts').DomainEvent[] = [];
    const afterCompass = advanceMovement(compassState, 'human', 1, config, cEvents);
    expect(
      cEvents.some((e) => e.type === 'relic:triggered' && e.relicId === 'junction_compass'),
    ).toBe(true);
    expect(afterCompass.players.human?.cash).toBe(1000 + 80);
    expect(afterCompass.players.human?.timber).toBe(3 + 1);

    // 3. leyline_core triggers on bridge_decree (+260 gold, +1 crystal)
    const leylineState: GameState = {
      ...base,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'harbor_04',
          relics: ['leyline_core'],
          items: ['bridge_decree'],
        },
      },
    };
    const bridged = executeCommand(
      leylineState,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 1, itemId: 'bridge_decree' },
      config,
    );
    expect(isOk(bridged)).toBe(true);
    if (isOk(bridged)) {
      expect(bridged.value.nextState.players.human?.cash).toBe(1000 + 260);
      expect(bridged.value.nextState.players.human?.crystal).toBe(1 + 1);
      expect(
        bridged.value.events.some(
          (e) => e.type === 'relic:triggered' && e.relicId === 'leyline_core',
        ),
      ).toBe(true);
    }

    // 4. fate_twin_dice triggers 2d6 + 35 gold per step when roll < 0.15
    const twinSeed = findSeedWithFirstFloat((v) => v < 0.15);
    const twinState: GameState = {
      ...base,
      rngState: twinSeed,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'harbor_01',
          relics: ['fate_twin_dice'],
        },
      },
    };
    const rolled = executeCommand(
      twinState,
      { type: 'ROLL_DICE', actorId: 'human', clientSeq: 1 },
      config,
    );
    expect(isOk(rolled)).toBe(true);
    if (isOk(rolled)) {
      const diceEvt = rolled.value.events.find((e) => e.type === 'dice:rolled');
      expect(diceEvt?.type).toBe('dice:rolled');
      if (diceEvt?.type === 'dice:rolled') {
        expect(diceEvt.values).toHaveLength(2);
      }
      expect(rolled.value.nextState.players.human?.activeMoveStepGoldBonus).toBe(35);
    }
  });

  it('handles Lv.4 dual-branch evolution, shares remote quota, siphons on fortress, and spawns wonder items on turn 5', () => {
    const base = makeState('lv4-evo');
    const state: GameState = {
      ...base,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          cash: 5000,
          timber: 20,
          crystal: 15,
          items: ['evolution_blueprint'],
          relics: ['titan_wrench'],
        },
        crimson: {
          ...base.players.crimson!,
          cash: 3000,
          timber: 4,
          crystal: 2,
        },
      },
      nodes: {
        ...base.nodes,
        harbor_04: { ...base.nodes.harbor_04!, ownerId: 'human', level: 3 },
        harbor_06: { ...base.nodes.harbor_06!, ownerId: 'human', level: 1 },
      },
    };

    // Regular remote upgrade is capped at Lv.3 and rejects Lv.3 -> Lv.4 without blueprint item
    const directRemoteEvo = executeCommand(
      state,
      { type: 'UPGRADE_PROPERTY', actorId: 'human', clientSeq: 1, nodeId: 'harbor_04', isRemote: true },
      config,
    );
    expect(directRemoteEvo.ok).toBe(false);
    if (!directRemoteEvo.ok) {
      expect(directRemoteEvo.error.code).toBe('REMOTE_EVOLUTION_REQUIRES_BLUEPRINT');
    }

    // Use evolution_blueprint -> opens LV4_EVOLUTION remotely; cancelling refunds the blueprint
    const openEvoForCancel = executeCommand(
      state,
      {
        type: 'USE_ITEM',
        actorId: 'human',
        clientSeq: 1,
        itemId: 'evolution_blueprint',
        targetNodeId: 'harbor_04',
      },
      config,
    );
    expect(isOk(openEvoForCancel)).toBe(true);
    if (!isOk(openEvoForCancel)) return;
    expect(openEvoForCancel.value.nextState.pendingInteraction?.kind).toBe('LV4_EVOLUTION');
    expect(openEvoForCancel.value.nextState.players.human?.items).toEqual([]);

    const cancelledRemote = executeCommand(
      openEvoForCancel.value.nextState,
      { type: 'RESOLVE_LV4_EVOLUTION', actorId: 'human', clientSeq: 2, cancel: true },
      config,
    );
    expect(isOk(cancelledRemote)).toBe(true);
    if (!isOk(cancelledRemote)) return;
    expect(cancelledRemote.value.nextState.pendingInteraction).toBeNull();
    expect(cancelledRemote.value.nextState.players.human?.items).toEqual(['evolution_blueprint']);

    // Use evolution_blueprint again and confirm fortress evolution -> deducts 80% cost (titan_wrench),
    // sets level=4 evolution='fortress', and does NOT consume the per-turn remote upgrade quota
    const openEvo = executeCommand(
      cancelledRemote.value.nextState,
      {
        type: 'USE_ITEM',
        actorId: 'human',
        clientSeq: 3,
        itemId: 'evolution_blueprint',
        targetNodeId: 'harbor_04',
      },
      config,
    );
    expect(isOk(openEvo)).toBe(true);
    if (!isOk(openEvo)) return;

    const expectedCost = calculateUpgradeCost(280, 3, state.players.human!, config)!;
    const evolved = executeCommand(
      openEvo.value.nextState,
      { type: 'RESOLVE_LV4_EVOLUTION', actorId: 'human', clientSeq: 4, branch: 'fortress' },
      config,
    );
    expect(isOk(evolved)).toBe(true);
    if (!isOk(evolved)) return;
    expect(evolved.value.nextState.nodes.harbor_04?.level).toBe(4);
    expect(evolved.value.nextState.nodes.harbor_04?.evolution).toBe('fortress');
    expect(evolved.value.nextState.players.human?.remoteUpgradeUsedThisTurn).toBe(false);
    expect(evolved.value.nextState.players.human?.cash).toBe(5000 - expectedCost.gold);

    // Free remote upgrade (even Lv.1 -> Lv.2) is rejected without evolution_blueprint
    const freeRemoteAttempt = executeCommand(
      evolved.value.nextState,
      { type: 'UPGRADE_PROPERTY', actorId: 'human', clientSeq: 5, nodeId: 'harbor_06', isRemote: true },
      config,
    );
    expect(freeRemoteAttempt.ok).toBe(false);
    if (!freeRemoteAttempt.ok) {
      expect(freeRemoteAttempt.error.code).toBe('REMOTE_EVOLUTION_REQUIRES_BLUEPRINT');
    }

    // With another evolution_blueprint scroll, Lv.1 -> Lv.2 upgrades remotely and consumes 1 scroll
    const withAnotherScroll: GameState = {
      ...evolved.value.nextState,
      players: {
        ...evolved.value.nextState.players,
        human: {
          ...evolved.value.nextState.players.human!,
          items: ['evolution_blueprint'],
        },
      },
    };
    const remoteLv2 = executeCommand(
      withAnotherScroll,
      {
        type: 'USE_ITEM',
        actorId: 'human',
        clientSeq: 5,
        itemId: 'evolution_blueprint',
        targetNodeId: 'harbor_06',
      },
      config,
    );
    expect(isOk(remoteLv2)).toBe(true);
    if (!isOk(remoteLv2)) return;
    expect(remoteLv2.value.nextState.nodes.harbor_06?.level).toBe(2);
    expect(remoteLv2.value.nextState.players.human?.items).toEqual([]);

    // Enemy landing on Lv.4 fortress and surviving gets siphoned 1 crystal
    const siphonEvents: import('../../src/engine/events.ts').DomainEvent[] = [];
    const afterToll = applyEnemyToll(
      evolved.value.nextState,
      'crimson',
      'harbor_04',
      200,
      false,
      config,
      siphonEvents,
    );
    expect(
      siphonEvents.some(
        (e) => e.type === 'fortress:siphoned' && e.crystalStolen === 1 && e.timberStolen === 0,
      ),
    ).toBe(true);
    expect(afterToll.players.crimson?.crystal).toBe(1);
    expect(afterToll.players.human?.crystal).toBe(15 - expectedCost.crystal + 1);

    // Wonder + dimension_satchel + master_of_fate periodic turn 5 triggers
    const turn4End: GameState = {
      ...base,
      turn: 4,
      phase: 'POST_ROLL_ACTION',
      activePlayerIndex: 1,
      activePlayerId: 'crimson',
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'harbor_01',
          items: [],
          relics: ['dimension_satchel'],
          talents: ['master_of_fate'],
        },
      },
      nodes: {
        ...base.nodes,
        harbor_04: { ...base.nodes.harbor_04!, ownerId: 'human', level: 4, evolution: 'wonder' },
      },
    };
    // Verify wonder yield gives 1 crystal even on gold terrain
    const wonderYield = calculateNodeYield(turn4End, 'harbor_04', config);
    expect(wonderYield.crystal).toBe(1);

    const wrappedToTurn5 = executeCommand(
      turn4End,
      { type: 'END_TURN', actorId: 'crimson', clientSeq: 1 },
      config,
    );
    expect(isOk(wrappedToTurn5)).toBe(true);
    if (isOk(wrappedToTurn5)) {
      expect(wrappedToTurn5.value.nextState.turn).toBe(5);
      // 1 from dimension_satchel + 1 remote_dice from master_of_fate + 1 from wonder = 3 items
      expect(wrappedToTurn5.value.nextState.players.human?.items).toHaveLength(3);
      expect(wrappedToTurn5.value.nextState.players.human?.items).toContain('remote_dice');
    }
  });

  it('enforces 3x3 talent prerequisites, non-consumed relic gate, and triggers black_market_vip, island_sovereignty, wild_exploration & opportunist_hand', () => {
    const base = makeState('talents-tree');
    const state: GameState = {
      ...base,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          crystal: 20,
          relics: [], // 0 relics initially
          talents: [],
        },
        crimson: {
          ...base.players.crimson!,
          position: 'peninsula_04',
          cash: 500,
        },
      },
    };

    // Tier 2 without Tier 1 -> TALENT_PREREQUISITE_MISSING
    const noPrereq = executeCommand(
      state,
      { type: 'UNLOCK_TALENT', actorId: 'human', clientSeq: 1, talentId: 'black_market_vip' },
      config,
    );
    expect(noPrereq.ok).toBe(false);
    if (!noPrereq.ok) expect(noPrereq.error.code).toBe('TALENT_PREREQUISITE_MISSING');

    // Unlock Tier 1 wild_exploration (3 crystal)
    const t1 = executeCommand(
      state,
      { type: 'UNLOCK_TALENT', actorId: 'human', clientSeq: 2, talentId: 'wild_exploration' },
      config,
    );
    expect(isOk(t1)).toBe(true);
    if (!isOk(t1)) return;
    expect(t1.value.nextState.players.human?.crystal).toBe(17);

    // Tier 2 with 0 relics -> INSUFFICIENT_RELICS
    const noRelic = executeCommand(
      t1.value.nextState,
      { type: 'UNLOCK_TALENT', actorId: 'human', clientSeq: 3, talentId: 'black_market_vip' },
      config,
    );
    expect(noRelic.ok).toBe(false);
    if (!noRelic.ok) expect(noRelic.error.code).toBe('INSUFFICIENT_RELICS');

    // Grant 2 relics -> unlock Tier 2 black_market_vip (grants bridge_decree, does NOT consume relics) & Tier 3 island_sovereignty
    const withRelics: GameState = {
      ...t1.value.nextState,
      players: {
        ...t1.value.nextState.players,
        human: {
          ...t1.value.nextState.players.human!,
          relics: ['golden_abacus', 'titan_wrench'],
        },
      },
    };
    const t2 = executeCommand(
      withRelics,
      { type: 'UNLOCK_TALENT', actorId: 'human', clientSeq: 4, talentId: 'black_market_vip' },
      config,
    );
    expect(isOk(t2)).toBe(true);
    if (!isOk(t2)) return;
    expect(t2.value.nextState.players.human?.relics).toHaveLength(2); // not consumed
    expect(t2.value.nextState.players.human?.items).toContain('bridge_decree');

    // Black market VIP 30% discount on stall buy
    const atStall: GameState = {
      ...t2.value.nextState,
      phase: 'LANDING_SETTLEMENT',
      pendingInteraction: {
        kind: 'BLACK_MARKET_STALL',
        playerId: 'human',
        nodeId: 'harbor_08',
        offerItemIds: ['remote_dice', 'damage_shield', 'double_dice'],
        blindBoxPrice: 140,
      },
    };
    const boughtVip = executeCommand(
      atStall,
      {
        type: 'RESOLVE_BLACK_MARKET_STALL',
        actorId: 'human',
        clientSeq: 5,
        action: { kind: 'BUY_OFFER', index: 0 }, // remote_dice base 280 * 0.7 = 196
      },
      config,
    );
    expect(isOk(boughtVip)).toBe(true);
    if (!isOk(boughtVip)) return;
    expect(boughtVip.value.nextState.players.human?.cash).toBe(1000 - Math.round(280 * 0.7));

    // Unlock Tier 3 island_sovereignty -> hazard reverses to +160 gold + 1 crystal
    const t3 = executeCommand(
      boughtVip.value.nextState,
      { type: 'UNLOCK_TALENT', actorId: 'human', clientSeq: 6, talentId: 'island_sovereignty' },
      config,
    );
    expect(isOk(t3)).toBe(true);
    if (!isOk(t3)) return;
    const atHazard: GameState = {
      ...t3.value.nextState,
      players: {
        ...t3.value.nextState.players,
        human: { ...t3.value.nextState.players.human!, position: 'glacier_11' },
      },
    };
    const cashBefore = atHazard.players.human!.cash;
    const crystalBefore = atHazard.players.human!.crystal;
    const afterHazard = settleLanding(atHazard, 'human', config, []);
    expect(afterHazard.players.human?.cash).toBe(cashBefore + 160);
    expect(afterHazard.players.human?.crystal).toBe(crystalBefore + 1);

    // wild_exploration + opportunist_hand when stepping onto unowned peninsula_04 occupied by crimson
    const stepState: GameState = {
      ...base,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'peninsula_03',
          lastNodeId: 'peninsula_02',
          talents: ['wild_exploration', 'opportunist_hand'],
        },
        crimson: { ...base.players.crimson!, position: 'peninsula_04', cash: 500 },
      },
    };
    const afterStep = advanceMovement(stepState, 'human', 1, config, []);
    expect(afterStep.players.human?.cash).toBe(1000 + 35 + 120);
    expect(afterStep.players.crimson?.cash).toBe(500 - 120);

    // Quick sanity on existing economy hooks (emerald_seed buy discount, expedition_dividend tax, lord_tax_seal toll)
    const buyDiscounted = calculateBuyPrice(
      280,
      'gold',
      { ...base.players.human!, relics: ['emerald_seed'] },
    );
    expect(buyDiscounted).toBe(Math.round(280 * 0.85));
    const taxReduced = calculateExpeditionTax(
      {
        ...base,
        players: {
          ...base.players,
          human: { ...base.players.human!, position: 'harbor_02', talents: ['expedition_dividend'] },
        },
      },
      'human',
      config,
    );
    expect(taxReduced).toBe(Math.round(43 * 0.65));
    const tollWithSeal = calculateNodeToll(
      {
        ...base,
        players: {
          ...base.players,
          crimson: { ...base.players.crimson!, relics: ['lord_tax_seal'] },
        },
        nodes: {
          ...base.nodes,
          harbor_04: { ...base.nodes.harbor_04!, ownerId: 'crimson', level: 1 },
        },
      },
      'harbor_04',
      'human',
      config,
    );
    expect(tollWithSeal.additivePool).toBeCloseTo(0.2, 5);
  });

  it('advances the 5-step bounty chain strictly in order and awards each milestone', () => {
    const base = makeState('bounty-chain');
    // Ring 1: synergy start (own harbor_02, buy adjacent harbor_03)
    let state: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          cash: 5000,
          timber: 20,
          crystal: 20,
          items: ['bridge_decree'],
        },
      },
      nodes: {
        ...base.nodes,
        harbor_02: { ...base.nodes.harbor_02!, ownerId: 'human', level: 1 },
        harbor_04: { ...base.nodes.harbor_04!, ownerId: 'crimson', level: 1 },
        harbor_06: { ...base.nodes.harbor_06!, ownerId: 'human', level: 3 },
      },
      pendingInteraction: {
        kind: 'TILE_ACTION',
        playerId: 'human',
        nodeId: 'harbor_03',
        actions: ['BUY', 'SKIP'],
      },
    };

    const r1 = executeCommand(
      state,
      { type: 'BUY_PROPERTY', actorId: 'human', clientSeq: 1, nodeId: 'harbor_03' },
      config,
    );
    expect(isOk(r1)).toBe(true);
    if (!isOk(r1)) return;
    expect(r1.value.nextState.players.human?.completedBounties).toEqual(['bounty_synergy_start']);

    // Ring 2: hostile buyout of crimson's harbor_04
    const preR2: GameState = {
      ...r1.value.nextState,
      phase: 'LANDING_SETTLEMENT',
      pendingInteraction: {
        kind: 'TILE_ACTION',
        playerId: 'human',
        nodeId: 'harbor_04',
        actions: ['HOSTILE_BUYOUT', 'SKIP'],
      },
    };
    const r2 = executeCommand(
      preR2,
      { type: 'HOSTILE_BUYOUT', actorId: 'human', clientSeq: 2, nodeId: 'harbor_04' },
      config,
    );
    expect(isOk(r2)).toBe(true);
    if (!isOk(r2)) return;
    expect(r2.value.nextState.players.human?.completedBounties).toEqual([
      'bounty_synergy_start',
      'bounty_hostile_buyout',
    ]);

    // Ring 3: bridge_decree at harbor_04
    const preR3: GameState = {
      ...r2.value.nextState,
      phase: 'POST_ROLL_ACTION',
      players: {
        ...r2.value.nextState.players,
        human: { ...r2.value.nextState.players.human!, position: 'harbor_04' },
      },
    };
    const r3 = executeCommand(
      preR3,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 3, itemId: 'bridge_decree' },
      config,
    );
    expect(isOk(r3)).toBe(true);
    if (!isOk(r3)) return;
    expect(r3.value.nextState.players.human?.completedBounties).toEqual([
      'bounty_synergy_start',
      'bounty_hostile_buyout',
      'bounty_terraform_or_bridge',
    ]);

    // Ring 4: Lv.4 evolution on harbor_06 via evolution_blueprint -> grants 1 relic
    const preR4State: GameState = {
      ...r3.value.nextState,
      players: {
        ...r3.value.nextState.players,
        human: {
          ...r3.value.nextState.players.human!,
          items: [...r3.value.nextState.players.human!.items, 'evolution_blueprint'],
        },
      },
    };
    const preR4 = executeCommand(
      preR4State,
      {
        type: 'USE_ITEM',
        actorId: 'human',
        clientSeq: 4,
        itemId: 'evolution_blueprint',
        targetNodeId: 'harbor_06',
      },
      config,
    );
    expect(isOk(preR4)).toBe(true);
    if (!isOk(preR4)) return;
    const r4 = executeCommand(
      preR4.value.nextState,
      { type: 'RESOLVE_LV4_EVOLUTION', actorId: 'human', clientSeq: 5, branch: 'wonder' },
      config,
    );
    expect(isOk(r4)).toBe(true);
    if (!isOk(r4)) return;
    expect(r4.value.nextState.players.human?.completedBounties).toEqual([
      'bounty_synergy_start',
      'bounty_hostile_buyout',
      'bounty_terraform_or_bridge',
      'bounty_lv4_evolution',
    ]);
    expect(r4.value.nextState.players.human?.relics).toHaveLength(1);

    // Ring 5: eliminate crimson -> +1200 gold + 3 crystal
    const cashBeforeR5 = r4.value.nextState.players.human!.cash;
    const crystalBeforeR5 = r4.value.nextState.players.human!.crystal;
    const r5Events: import('../../src/engine/events.ts').DomainEvent[] = [];
    const r5 = declarePlayerBankruptcy(r4.value.nextState, 'crimson', 'human', config, r5Events);
    expect(r5.players.human?.completedBounties).toEqual([...BOUNTY_ORDER]);
    // 500 kill bounty + 1200 bounty reward = +1700
    expect(r5.players.human?.cash).toBe(cashBeforeR5 + 500 + 1200);
    expect(r5.players.human?.crystal).toBe(crystalBeforeR5 + 3);
  });

  it('restores TILE_ACTION on non-remote Lv.4 cancel, enforces USE_ITEM manipulator precedence, and advances synergy bounty on bridge_decree', () => {
    const base = makeState('review-regressions');

    // 1. Non-remote LV4_EVOLUTION cancel restores TILE_ACTION
    const lv4State: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      pendingInteraction: {
        kind: 'LV4_EVOLUTION',
        playerId: 'human',
        nodeId: 'harbor_02',
        isRemote: false,
      },
    };
    const cancelled = executeCommand(
      lv4State,
      { type: 'RESOLVE_LV4_EVOLUTION', actorId: 'human', clientSeq: 1, cancel: true },
      config,
    );
    expect(isOk(cancelled)).toBe(true);
    if (isOk(cancelled)) {
      expect(cancelled.value.nextState.phase).toBe('LANDING_SETTLEMENT');
      expect(cancelled.value.nextState.pendingInteraction).toEqual({
        kind: 'TILE_ACTION',
        playerId: 'human',
        nodeId: 'harbor_02',
        actions: ['FREE_UPGRADE', 'SKIP'],
      });
    }

    // 2. USE_ITEM market_manipulator returns ITEM_ALREADY_ACTIVE even with 0 inventory
    const surgeState: GameState = {
      ...base,
      marketSurgeTurnsRemaining: 2,
      players: {
        ...base.players,
        human: { ...base.players.human!, items: [] },
      },
    };
    const dupManip = executeCommand(
      surgeState,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 1, itemId: 'market_manipulator' },
      config,
    );
    expect(isOk(dupManip)).toBe(false);
    if (!isOk(dupManip)) {
      expect(dupManip.error.code).toBe('ITEM_ALREADY_ACTIVE');
    }

    // 3. quantum_teleport in PRE_ROLL_ACTION consumes movement phase -> POST_ROLL_ACTION
    const tpState: GameState = {
      ...base,
      phase: 'PRE_ROLL_ACTION',
      players: {
        ...base.players,
        human: { ...base.players.human!, position: 'harbor_02', items: ['quantum_teleport'] },
      },
    };
    const tpRes = executeCommand(
      tpState,
      {
        type: 'USE_ITEM',
        actorId: 'human',
        clientSeq: 1,
        itemId: 'quantum_teleport',
        targetNodeId: 'harbor_01',
      },
      config,
    );
    expect(isOk(tpRes)).toBe(true);
    if (isOk(tpRes)) {
      expect(tpRes.value.nextState.phase).toBe('POST_ROLL_ACTION');
    }

    // 4. bridge_decree opening bridge_01 (harbor_04 <-> peak_02) completes Ring 1 bounty_synergy_start
    const bridgeBountyState: GameState = {
      ...base,
      bridges: { ...base.bridges, bridge_01: false },
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'harbor_04',
          items: ['bridge_decree'],
          completedBounties: [],
        },
      },
      nodes: {
        ...base.nodes,
        harbor_04: { ...base.nodes.harbor_04!, ownerId: 'human', level: 1 },
        peak_02: { ...base.nodes.peak_02!, ownerId: 'human', level: 1 },
      },
    };
    const bridgeBounty = executeCommand(
      bridgeBountyState,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 1, itemId: 'bridge_decree' },
      config,
    );
    expect(isOk(bridgeBounty)).toBe(true);
    if (isOk(bridgeBounty)) {
      expect(bridgeBounty.value.nextState.bridges.bridge_01).toBe(true);
      expect(bridgeBounty.value.nextState.players.human?.completedBounties).toEqual([
        'bounty_synergy_start',
      ]);
      expect(
        bridgeBounty.value.events.some(
          (e) => e.type === 'bounty:completed' && e.bountyId === 'bounty_synergy_start',
        ),
      ).toBe(true);
    }

    // 5. Strict bounty order (no skipping Ring 1) & solo vs multiplayer-symmetric AI bounty check
    const skipAttempt: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      pendingInteraction: {
        kind: 'TILE_ACTION',
        playerId: 'human',
        nodeId: 'harbor_04',
        actions: ['HOSTILE_BUYOUT', 'SKIP'],
      },
      players: {
        ...base.players,
        human: { ...base.players.human!, cash: 5000, crystal: 10, completedBounties: [] },
      },
      nodes: {
        ...base.nodes,
        harbor_04: { ...base.nodes.harbor_04!, ownerId: 'crimson', level: 1 },
      },
    };
    const buyoutWithoutSynergy = executeCommand(
      skipAttempt,
      { type: 'HOSTILE_BUYOUT', actorId: 'human', clientSeq: 1, nodeId: 'harbor_04' },
      config,
    );
    expect(isOk(buyoutWithoutSynergy)).toBe(true);
    if (isOk(buyoutWithoutSynergy)) {
      // Ring 1 not met -> Ring 2 must NOT be unlocked out of order
      expect(buyoutWithoutSynergy.value.nextState.players.human?.completedBounties).toEqual([]);
    }

    // 6. Objective toll with payerId = null ignores human's iron_defense (-20%)
    const tollState: GameState = {
      ...base,
      players: {
        ...base.players,
        human: { ...base.players.human!, talents: ['iron_defense'] },
      },
      nodes: {
        ...base.nodes,
        harbor_02: { ...base.nodes.harbor_02!, ownerId: 'crimson', level: 2 },
      },
    };
    const objToll = calculateNodeToll(tollState, 'harbor_02', null, config);
    const discountedToll = calculateNodeToll(tollState, 'harbor_02', 'human', config);
    expect(objToll.total).toBeGreaterThan(0);
    expect(discountedToll.total).toBe(Math.round(objToll.total * 0.8));

    // 7. Lv.4 fortress timber fallback siphon (when victim has 0 crystal)
    const fortressTimberState: GameState = {
      ...base,
      nodes: {
        ...base.nodes,
        harbor_02: {
          ...base.nodes.harbor_02!,
          ownerId: 'human',
          level: 4,
          evolution: 'fortress',
        },
      },
      players: {
        ...base.players,
        crimson: {
          ...base.players.crimson!,
          position: 'harbor_02',
          cash: 5000,
          crystal: 0,
          timber: 3,
        },
      },
    };
    const siphonEvents: import('../../src/engine/events.ts').DomainEvent[] = [];
    const afterTimberSiphon = settleLanding(fortressTimberState, 'crimson', config, siphonEvents);
    expect(afterTimberSiphon.players.crimson?.timber).toBe(1);
    expect(afterTimberSiphon.players.human?.timber).toBe(base.players.human!.timber + 2);
    expect(
      siphonEvents.some(
        (e) => e.type === 'fortress:siphoned' && e.crystalStolen === 0 && e.timberStolen === 2,
      ),
    ).toBe(true);

    // 8. All 5 vault tier thresholds & titan_wrench 80% discount vs base cost
    expect(computeVaultLevel(0, config)).toBe(1);
    expect(computeVaultLevel(1200, config)).toBe(2);
    expect(computeVaultLevel(3500, config)).toBe(3);
    expect(computeVaultLevel(8000, config)).toBe(4);
    expect(computeVaultLevel(16000, config)).toBe(5);
    const baseCost = calculateUpgradeCost(280, 3, base.players.human!, config)!;
    const wrenchCost = calculateUpgradeCost(
      280,
      3,
      { ...base.players.human!, relics: ['titan_wrench'] },
      config,
    )!;
    const sovCost = calculateUpgradeCost(
      280,
      3,
      { ...base.players.human!, talents: ['island_sovereignty'] },
      config,
    )!;
    expect(wrenchCost.gold).toBe(Math.round(baseCost.gold * 0.8));
    expect(sovCost.crystal).toBe(0);

    // 9. advanceTurnAfterBankruptcy wrapping into turn 5 triggers periodic rewards
    const wrapBase = createInitialGameState(
      {
        seed: 'bankruptcy-turn5-periodic',
        humanName: '领主',
        aiPlayerIds: ['crimson', 'emerald'],
        ruleProfile: 'solo',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
      },
      config,
    );
    const preWrap5: GameState = {
      ...wrapBase,
      turn: 4,
      activePlayerIndex: 2,
      activePlayerId: 'emerald',
      phase: 'LANDING_SETTLEMENT',
      pendingInteraction: {
        kind: 'DEBT_LIQUIDATION',
        playerId: 'emerald',
        creditorId: 'crimson',
        amountDue: 5000,
        resumeStep: { kind: 'AFTER_EXPEDITION_TAX' },
      },
      players: {
        ...wrapBase.players,
        human: {
          ...wrapBase.players.human!,
          relics: ['dimension_satchel'],
          talents: ['master_of_fate'],
          items: [],
        },
        emerald: { ...wrapBase.players.emerald!, cash: 0, timber: 0, crystal: 0 },
      },
    };
    const bankruptWrap = executeCommand(
      preWrap5,
      {
        type: 'RESOLVE_DEBT',
        actorId: 'emerald',
        clientSeq: 1,
        sellTimber: 0,
        sellCrystal: 0,
        mortgageNodeIds: [],
        declareBankrupt: true,
      },
      config,
    );
    expect(isOk(bankruptWrap)).toBe(true);
    if (isOk(bankruptWrap)) {
      expect(bankruptWrap.value.nextState.turn).toBe(5);
      expect(bankruptWrap.value.nextState.activePlayerId).toBe('human');
      expect(bankruptWrap.value.nextState.players.human?.items).toContain('remote_dice');
      expect(bankruptWrap.value.nextState.players.human?.items.length).toBeGreaterThanOrEqual(2);
    }
  });
});
