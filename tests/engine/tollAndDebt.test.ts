import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { TERRAIN_DEFINITIONS } from '../../src/config/entities.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import {
  calculateBuyoutCost,
  calculateCrisisMultiplier,
  calculateExpeditionTax,
  calculateMortgageValue,
  calculateNodeToll,
  calculatePropertySellValue,
  calculateRedeemCost,
} from '../../src/engine/economy.ts';
import { executeCommand } from '../../src/engine/reducer.ts';
import { settleLanding } from '../../src/engine/settlement.ts';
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

function makeState(pressureMode: 'standard' | 'relaxed' = 'standard'): GameState {
  return createInitialGameState(
    {
      seed: 'story-1-5-toll',
      humanName: '领主',
      aiPlayerIds: ['crimson'],
      ruleProfile: 'solo',
      pressureMode,
      victoryMode: 'dual',
      cashGoal: 15000,
    },
    config,
  );
}

describe('Story 1.5 additive toll, hostile buyout, tax, suspendable debt & bankruptcy', () => {
  it('computes additive toll pool and caps crisis multipliers (1.75x standard / 1.30x relaxed)', () => {
    expect(calculateCrisisMultiplier(12, 'standard', config)).toBe(1);
    expect(calculateCrisisMultiplier(13, 'standard', config)).toBeCloseTo(1.15);
    expect(calculateCrisisMultiplier(60, 'standard', config)).toBe(1.75);
    expect(calculateCrisisMultiplier(16, 'relaxed', config)).toBe(1);
    expect(calculateCrisisMultiplier(60, 'relaxed', config)).toBe(1.3);

    const base = makeState('standard');
    const state: GameState = {
      ...base,
      turn: 13,
      players: {
        ...base.players,
        crimson: { ...base.players.crimson!, relics: ['lord_tax_seal'] },
        human: { ...base.players.human!, talents: ['iron_defense'] },
      },
      nodes: {
        ...base.nodes,
        harbor_02: { ...base.nodes.harbor_02!, ownerId: 'crimson', level: 2 }, // chokepoint
        harbor_03: { ...base.nodes.harbor_03!, ownerId: 'crimson', level: 4, evolution: 'fortress' },
      },
    };

    const toll = calculateNodeToll(state, 'harbor_02', 'human', config);
    // additivePool: chokepoint(0.2) + synergy(0.2) + adjFortress(0.2) + lordTaxSeal(0.2) = 0.8
    expect(toll.additivePool).toBeCloseTo(0.8);
    expect(toll.shieldedTotal).toBeGreaterThanOrEqual(toll.total - 600);
  });

  it('exempts expedition tax on start harbor or own property', () => {
    const base = makeState('standard');
    expect(calculateExpeditionTax(base, 'human', config)).toBe(0); // at start harbor

    const onEnemy: GameState = {
      ...base,
      turn: 10,
      players: {
        ...base.players,
        human: { ...base.players.human!, position: 'harbor_02' },
      },
    };
    expect(calculateExpeditionTax(onEnemy, 'human', config)).toBe(142);

    const relaxedOnEnemy: GameState = {
      ...onEnemy,
      options: { ...onEnemy.options, pressureMode: 'relaxed' },
    };
    expect(calculateExpeditionTax(relaxedOnEnemy, 'human', config)).toBe(71);

    const onOwn: GameState = {
      ...onEnemy,
      nodes: {
        ...onEnemy.nodes,
        harbor_02: { ...onEnemy.nodes.harbor_02!, ownerId: 'human', level: 1 },
      },
    };
    expect(calculateExpeditionTax(onOwn, 'human', config)).toBe(0);
  });

  it('suspends toll into SHIELD_CHOICE -> DEBT_LIQUIDATION -> resumes HOSTILE_BUYOUT without counter-bid', () => {
    const base = makeState('standard');
    const state: GameState = {
      ...base,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'harbor_02',
          cash: 50,
          timber: 4,
          crystal: 5,
          shieldStacks: 1,
          items: ['buyout_coupon'],
        },
        crimson: { ...base.players.crimson!, cash: 500 },
      },
      nodes: {
        ...base.nodes,
        harbor_02: { ...base.nodes.harbor_02!, ownerId: 'crimson', level: 2 }, // baseToll 200 * 1.8 * 1.2 = 432
        harbor_03: { ...base.nodes.harbor_03!, ownerId: 'human', level: 1 },
      },
    };

    const landed = settleLanding(state, 'human', config, []);
    expect(landed.pendingInteraction?.kind).toBe('SHIELD_CHOICE');

    // Declining shield triggers DEBT_LIQUIDATION with AFTER_TOLL_BUYOUT resumeStep
    const debtRes = executeCommand(
      landed,
      { type: 'RESOLVE_SHIELD_CHOICE', actorId: 'human', clientSeq: 1, useShield: false },
      config,
    );
    expect(isOk(debtRes)).toBe(true);
    if (!isOk(debtRes)) return;
    expect(debtRes.value.nextState.pendingInteraction?.kind).toBe('DEBT_LIQUIDATION');

    // Sell timber + mortgage harbor_03 to raise enough cash and resume HOSTILE_BUYOUT
    const resolved = executeCommand(
      debtRes.value.nextState,
      {
        type: 'RESOLVE_DEBT',
        actorId: 'human',
        clientSeq: 2,
        sellTimber: 4,
        sellCrystal: 3,
        mortgageNodeIds: ['harbor_03'],
      },
      config,
    );
    expect(isOk(resolved)).toBe(true);
    if (!isOk(resolved)) return;
    expect(resolved.value.nextState.pendingInteraction?.kind).toBe('TILE_ACTION');
    if (resolved.value.nextState.pendingInteraction?.kind === 'TILE_ACTION') {
      expect(resolved.value.nextState.pendingInteraction.actions).toContain('HOSTILE_BUYOUT');
    }

    // Buyout with coupon succeeds cleanly, owner receives 100% gold compensation
    const richState: GameState = {
      ...resolved.value.nextState,
      players: {
        ...resolved.value.nextState.players,
        human: { ...resolved.value.nextState.players.human!, cash: 3000, crystal: 5 },
      },
    };
    const expectedCost = calculateBuyoutCost(280, 2, richState.players.human!, config);
    expect(expectedCost.usesCoupon).toBe(true);
    const prevOwnerCash = richState.players.crimson!.cash;

    const buyout = executeCommand(
      richState,
      { type: 'HOSTILE_BUYOUT', actorId: 'human', clientSeq: 3, nodeId: 'harbor_02' },
      config,
    );
    expect(isOk(buyout)).toBe(true);
    if (!isOk(buyout)) return;
    expect(buyout.value.nextState.nodes.harbor_02?.ownerId).toBe('human');
    expect(buyout.value.nextState.players.crimson?.cash).toBe(prevOwnerCash + expectedCost.gold);
    expect(buyout.value.nextState.players.human?.items).not.toContain('buyout_coupon');
  });

  it('supports active mortgage/redeem, blocks NaN debt, suspends hazard debt, clears ghost barricade, and ends on bankruptcy', () => {
    const base = makeState();
    const mortVal = calculateMortgageValue(280, 2, config);
    const redeemCost = calculateRedeemCost(280, 2, config);
    expect(redeemCost).toBe(Math.round(mortVal * 1.12));

    // Active MORTGAGE_PROPERTY & REDEEM_PROPERTY commands
    const ownState: GameState = {
      ...base,
      players: {
        ...base.players,
        human: { ...base.players.human!, cash: 500 },
      },
      nodes: {
        ...base.nodes,
        harbor_02: { ...base.nodes.harbor_02!, ownerId: 'human', level: 2 },
      },
    };
    const mortRes = executeCommand(
      ownState,
      { type: 'MORTGAGE_PROPERTY', actorId: 'human', clientSeq: 1, nodeId: 'harbor_02' },
      config,
    );
    expect(isOk(mortRes)).toBe(true);
    if (!isOk(mortRes)) return;
    expect(mortRes.value.nextState.nodes.harbor_02?.mortgaged).toBe(true);

    const redeemRes = executeCommand(
      mortRes.value.nextState,
      { type: 'REDEEM_PROPERTY', actorId: 'human', clientSeq: 2, nodeId: 'harbor_02' },
      config,
    );
    expect(isOk(redeemRes)).toBe(true);
    if (!isOk(redeemRes)) return;
    expect(redeemRes.value.nextState.nodes.harbor_02?.mortgaged).toBe(false);

    // Active SELL_PROPERTY during normal PRE_ROLL_ACTION immediately liquidates land and returns it to unowned
    const expectedSellVal = calculatePropertySellValue(280, 2, false, config);
    const cashBeforeSell = redeemRes.value.nextState.players.human!.cash;
    const sellNormalRes = executeCommand(
      redeemRes.value.nextState,
      { type: 'SELL_PROPERTY', actorId: 'human', clientSeq: 3, nodeId: 'harbor_02' },
      config,
    );
    expect(isOk(sellNormalRes)).toBe(true);
    if (!isOk(sellNormalRes)) return;
    expect(sellNormalRes.value.nextState.nodes.harbor_02?.ownerId).toBeNull();
    expect(sellNormalRes.value.nextState.nodes.harbor_02?.level).toBe(0);
    expect(sellNormalRes.value.nextState.players.human?.cash).toBe(
      cashBeforeSell + expectedSellVal,
    );

    // Hazard penalty with insufficient cash suspends into DEBT_LIQUIDATION (AFTER_HAZARD)
    const hazardState: GameState = {
      ...base,
      players: {
        ...base.players,
        human: { ...base.players.human!, position: 'glacier_11', cash: 10 },
      },
    };
    const afterHazard = settleLanding(hazardState, 'human', config, []);
    expect(afterHazard.pendingInteraction?.kind).toBe('DEBT_LIQUIDATION');
    if (afterHazard.pendingInteraction?.kind === 'DEBT_LIQUIDATION') {
      expect(afterHazard.pendingInteraction.resumeStep.kind).toBe('AFTER_HAZARD');
    }

    // NaN sellTimber is rejected cleanly
    const debtState: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      players: {
        ...base.players,
        human: { ...base.players.human!, cash: 0, timber: 0, crystal: 0 },
      },
      nodes: {
        ...base.nodes,
        harbor_02: { ...base.nodes.harbor_02!, ownerId: 'human', level: 2 },
        harbor_07: { ...base.nodes.harbor_07!, barricadeOwnerId: 'human' },
      },
      pendingInteraction: {
        kind: 'DEBT_LIQUIDATION',
        playerId: 'human',
        creditorId: 'crimson',
        amountDue: 9999,
        resumeStep: { kind: 'AFTER_EXPEDITION_TAX' },
      },
    };

    const nanRes = executeCommand(
      debtState,
      { type: 'RESOLVE_DEBT', actorId: 'human', clientSeq: 1, sellTimber: Number.NaN, sellCrystal: 0, mortgageNodeIds: [] },
      config,
    );
    expect(nanRes.ok).toBe(false);

    // Declaring bankrupt when assets suffice is rejected
    const cheatBankrupt = executeCommand(
      {
        ...debtState,
        players: {
          ...debtState.players,
          human: { ...debtState.players.human!, cash: 10000 },
        },
      },
      { type: 'RESOLVE_DEBT', actorId: 'human', clientSeq: 2, sellTimber: 0, sellCrystal: 0, mortgageNodeIds: [], declareBankrupt: true },
      config,
    );
    expect(cheatBankrupt.ok).toBe(false);

    // Valid bankruptcy clears lands, ghost barricade, pays 500 bounty, and triggers sole-survivor VICTORY_PROMPT
    const bankrupt = executeCommand(
      debtState,
      {
        type: 'RESOLVE_DEBT',
        actorId: 'human',
        clientSeq: 3,
        sellTimber: 0,
        sellCrystal: 0,
        mortgageNodeIds: [],
        declareBankrupt: true,
      },
      config,
    );
    expect(isOk(bankrupt)).toBe(true);
    if (!isOk(bankrupt)) return;
    expect(bankrupt.value.nextState.players.human?.bankrupt).toBe(true);
    expect(bankrupt.value.nextState.nodes.harbor_02?.ownerId).toBeNull();
    expect(bankrupt.value.nextState.nodes.harbor_07?.barricadeOwnerId).toBeNull();
    expect(bankrupt.value.nextState.players.crimson?.cash).toBe(
      debtState.players.crimson!.cash + 500,
    );
    expect(bankrupt.value.events.some((e) => e.type === 'player:bankrupt')).toBe(true);
    expect(bankrupt.value.nextState.pendingInteraction?.kind).toBe('VICTORY_PROMPT');
  });

  it('supports configurable permanent property selling (including mortgaged diff-only anti-arbitrage) in RESOLVE_DEBT', () => {
    const base = makeState();
    const harbor02Base = TERRAIN_DEFINITIONS[base.nodes.harbor_02!.terrain].basePrice;
    const harbor03Base = TERRAIN_DEFINITIONS[base.nodes.harbor_03!.terrain].basePrice;
    const unmortSell = calculatePropertySellValue(harbor02Base, 2, false, config);
    const mortVal = calculateMortgageValue(harbor03Base, 2, config);
    const fullSell03 = calculatePropertySellValue(harbor03Base, 2, false, config);
    const mortSellDiff = calculatePropertySellValue(harbor03Base, 2, true, config);
    expect(fullSell03).toBeGreaterThan(mortVal);
    expect(mortSellDiff).toBe(Math.max(0, fullSell03 - mortVal));

    // Selling an already-mortgaged land + an unmortgaged land resolves debt and resets both to unowned Lv.0
    const debtState: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      players: {
        ...base.players,
        human: { ...base.players.human!, cash: 0, timber: 0, crystal: 0 },
      },
      nodes: {
        ...base.nodes,
        harbor_02: { ...base.nodes.harbor_02!, ownerId: 'human', level: 2, mortgaged: false },
        harbor_03: { ...base.nodes.harbor_03!, ownerId: 'human', level: 2, mortgaged: true },
      },
      pendingInteraction: {
        kind: 'DEBT_LIQUIDATION',
        playerId: 'human',
        creditorId: 'crimson',
        amountDue: unmortSell + mortSellDiff,
        resumeStep: { kind: 'AFTER_EXPEDITION_TAX' },
      },
    };

    // Passing harbor_02 in both mortgageNodeIds and sellNodeIds must NOT double-count it
    const resolved = executeCommand(
      debtState,
      {
        type: 'RESOLVE_DEBT',
        actorId: 'human',
        clientSeq: 1,
        sellTimber: 0,
        sellCrystal: 0,
        mortgageNodeIds: ['harbor_02'],
        sellNodeIds: ['harbor_02', 'harbor_03'],
      },
      config,
    );
    expect(isOk(resolved)).toBe(true);
    if (!isOk(resolved)) return;
    expect(resolved.value.nextState.players.human?.cash).toBe(0);
    expect(resolved.value.nextState.nodes.harbor_02?.ownerId).toBeNull();
    expect(resolved.value.nextState.nodes.harbor_02?.level).toBe(0);
    expect(resolved.value.nextState.nodes.harbor_03?.ownerId).toBeNull();
    expect(resolved.value.nextState.nodes.harbor_03?.mortgaged).toBe(false);
    expect(resolved.value.events.filter((e) => e.type === 'property:sold')).toHaveLength(2);
    expect(resolved.value.events.filter((e) => e.type === 'property:mortgaged')).toHaveLength(0);
  });

  it('supports immediate single-step LIQUIDATE_RESOURCE, MORTGAGE_PROPERTY, and SELL_PROPERTY during DEBT_LIQUIDATION', () => {
    const base = makeState('standard');
    const timberPrice = base.marketPrices.timber;
    const mortVal = calculateMortgageValue(TERRAIN_DEFINITIONS.gold.basePrice, 1, config);
    const sellVal = calculatePropertySellValue(TERRAIN_DEFINITIONS.timber.basePrice, 1, false, config);

    const debtState: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      players: {
        ...base.players,
        human: { ...base.players.human!, cash: 20, timber: 3, crystal: 1 },
      },
      nodes: {
        ...base.nodes,
        harbor_02: { ...base.nodes.harbor_02!, ownerId: 'human', level: 1, mortgaged: false },
        harbor_03: { ...base.nodes.harbor_03!, ownerId: 'human', level: 1, mortgaged: false },
      },
      pendingInteraction: {
        kind: 'DEBT_LIQUIDATION',
        playerId: 'human',
        creditorId: 'crimson',
        amountDue: 20 + timberPrice + mortVal + sellVal,
        resumeStep: { kind: 'AFTER_EXPEDITION_TAX' },
      },
    };

    // 1. Sell 1 timber immediately
    const r1 = executeCommand(
      debtState,
      { type: 'LIQUIDATE_RESOURCE', actorId: 'human', clientSeq: 1, resource: 'timber', quantity: 1 },
      config,
    );
    expect(isOk(r1)).toBe(true);
    if (!isOk(r1)) return;
    expect(r1.value.nextState.players.human?.timber).toBe(2);
    expect(r1.value.nextState.players.human?.cash).toBe(20 + timberPrice);
    expect(r1.value.nextState.pendingInteraction?.kind).toBe('DEBT_LIQUIDATION');

    // 2. Mortgage harbor_02 immediately
    const r2 = executeCommand(
      r1.value.nextState,
      { type: 'MORTGAGE_PROPERTY', actorId: 'human', clientSeq: 2, nodeId: 'harbor_02' },
      config,
    );
    expect(isOk(r2)).toBe(true);
    if (!isOk(r2)) return;
    expect(r2.value.nextState.nodes.harbor_02?.mortgaged).toBe(true);
    expect(r2.value.nextState.players.human?.cash).toBe(20 + timberPrice + mortVal);

    // 3. Permanently sell harbor_03 immediately
    const r3 = executeCommand(
      r2.value.nextState,
      { type: 'SELL_PROPERTY', actorId: 'human', clientSeq: 3, nodeId: 'harbor_03' },
      config,
    );
    expect(isOk(r3)).toBe(true);
    if (!isOk(r3)) return;
    expect(r3.value.nextState.nodes.harbor_03?.ownerId).toBeNull();
    expect(r3.value.nextState.players.human?.cash).toBe(20 + timberPrice + mortVal + sellVal);

    // 4. Confirm debt settlement with 0 additional disposals
    const r4 = executeCommand(
      r3.value.nextState,
      {
        type: 'RESOLVE_DEBT',
        actorId: 'human',
        clientSeq: 4,
        sellTimber: 0,
        sellCrystal: 0,
        mortgageNodeIds: [],
      },
      config,
    );
    expect(isOk(r4)).toBe(true);
    if (!isOk(r4)) return;
    expect(r4.value.nextState.pendingInteraction).toBeNull();
    expect(r4.value.nextState.players.human?.cash).toBe(0);
  });

  it('allows side funding/management actions during normal landing decisions while blocking locked target node and uninterruptible interactions', () => {
    const base = makeState('standard');
    const timberQuote = base.marketPrices.timber;
    const mortVal = calculateMortgageValue(TERRAIN_DEFINITIONS.gold.basePrice, 1, config);

    // 1. 落到无主可购地 harbor_04（现金不足）时，可先黑市卖材、抵押/赎回/卖其他地、解锁天赋、使用安全即时道具，再直接购地
    const tileActionState: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'harbor_04',
          cash: 50,
          timber: 3,
          crystal: 5,
          items: ['harvest_surge', 'quantum_teleport', 'remote_dice'],
        },
      },
      nodes: {
        ...base.nodes,
        harbor_02: { ...base.nodes.harbor_02!, ownerId: 'human', level: 1, mortgaged: false },
        harbor_03: { ...base.nodes.harbor_03!, ownerId: 'human', level: 1, mortgaged: false },
        harbor_04: { ...base.nodes.harbor_04!, ownerId: null, level: 0, mortgaged: false },
      },
      pendingInteraction: {
        kind: 'TILE_ACTION',
        playerId: 'human',
        nodeId: 'harbor_04',
        actions: ['BUY', 'SKIP'],
      },
    };

    const sellTimber = executeCommand(
      tileActionState,
      { type: 'TRADE_MARKET', actorId: 'human', clientSeq: 1, resource: 'timber', side: 'SELL', quantity: 1 },
      config,
    );
    expect(isOk(sellTimber)).toBe(true);
    if (!isOk(sellTimber)) return;
    expect(sellTimber.value.nextState.players.human?.cash).toBe(50 + timberQuote);
    expect(sellTimber.value.nextState.pendingInteraction?.kind).toBe('TILE_ACTION');

    const buyTimber = executeCommand(
      sellTimber.value.nextState,
      { type: 'TRADE_MARKET', actorId: 'human', clientSeq: 2, resource: 'timber', side: 'BUY', quantity: 1 },
      config,
    );
    expect(isOk(buyTimber)).toBe(true);
    if (!isOk(buyTimber)) return;

    const mortgageOther = executeCommand(
      buyTimber.value.nextState,
      { type: 'MORTGAGE_PROPERTY', actorId: 'human', clientSeq: 3, nodeId: 'harbor_02' },
      config,
    );
    expect(isOk(mortgageOther)).toBe(true);
    if (!isOk(mortgageOther)) return;
    expect(mortgageOther.value.nextState.nodes.harbor_02?.mortgaged).toBe(true);
    expect(mortgageOther.value.nextState.players.human?.cash).toBeGreaterThanOrEqual(mortVal);

    // 脚下安全即时道具可用，但位移/骰子道具仍被封锁
    const useSurge = executeCommand(
      mortgageOther.value.nextState,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 4, itemId: 'harvest_surge' },
      config,
    );
    expect(isOk(useSurge)).toBe(true);
    if (!isOk(useSurge)) return;
    expect(useSurge.value.nextState.pendingInteraction?.kind).toBe('TILE_ACTION');

    const useTeleport = executeCommand(
      useSurge.value.nextState,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 5, itemId: 'quantum_teleport', targetNodeId: 'harbor_01' },
      config,
    );
    expect(isOk(useTeleport)).toBe(false);
    if (!isOk(useTeleport)) {
      expect(useTeleport.error.code).toBe('INVALID_PHASE');
    }

    const unlockTalent = executeCommand(
      useSurge.value.nextState,
      { type: 'UNLOCK_TALENT', actorId: 'human', clientSeq: 5, talentId: 'expedition_dividend' },
      config,
    );
    expect(isOk(unlockTalent)).toBe(true);
    if (!isOk(unlockTalent)) return;

    // 筹够资金后直接购买脚下地块成功
    const fundedState: GameState = {
      ...unlockTalent.value.nextState,
      players: {
        ...unlockTalent.value.nextState.players,
        human: { ...unlockTalent.value.nextState.players.human!, cash: 500 },
      },
    };
    const buyLand = executeCommand(
      fundedState,
      { type: 'BUY_PROPERTY', actorId: 'human', clientSeq: 6, nodeId: 'harbor_04' },
      config,
    );
    expect(isOk(buyLand)).toBe(true);
    if (!isOk(buyLand)) return;
    expect(buyLand.value.nextState.nodes.harbor_04?.ownerId).toBe('human');
    expect(buyLand.value.nextState.pendingInteraction).toBeNull();

    // 2. 踩在己方地等待就地升级时，禁止顺手抵押或出售脚下这格（harbor_02），但可处置其他格（harbor_03）
    const upgradePendingState: GameState = {
      ...tileActionState,
      pendingInteraction: {
        kind: 'TILE_ACTION',
        playerId: 'human',
        nodeId: 'harbor_02',
        actions: ['FREE_UPGRADE', 'SKIP'],
      },
    };
    const mortgageLocked = executeCommand(
      upgradePendingState,
      { type: 'MORTGAGE_PROPERTY', actorId: 'human', clientSeq: 1, nodeId: 'harbor_02' },
      config,
    );
    expect(isOk(mortgageLocked)).toBe(false);
    if (!isOk(mortgageLocked)) {
      expect(mortgageLocked.error.code).toBe('INVALID_TARGET_NODE');
    }
    const sellLocked = executeCommand(
      upgradePendingState,
      { type: 'SELL_PROPERTY', actorId: 'human', clientSeq: 1, nodeId: 'harbor_02' },
      config,
    );
    expect(isOk(sellLocked)).toBe(false);
    if (!isOk(sellLocked)) {
      expect(sellLocked.error.code).toBe('INVALID_TARGET_NODE');
    }
    const sellOther = executeCommand(
      upgradePendingState,
      { type: 'SELL_PROPERTY', actorId: 'human', clientSeq: 1, nodeId: 'harbor_03' },
      config,
    );
    expect(isOk(sellOther)).toBe(true);

    // 3. 特殊不可打断交互（如 JUNCTION_CHOICE / SHIELD_CHOICE）严格封锁旁路交易、抵押、天赋与道具
    const junctionBlockedState: GameState = {
      ...tileActionState,
      phase: 'MOVING',
      pendingInteraction: {
        kind: 'JUNCTION_CHOICE',
        playerId: 'human',
        nodeId: 'harbor_02',
        remainingSteps: 2,
        options: ['harbor_03', 'harbor_01'],
        lookaheads: {},
      },
    };
    const tradeDuringJunction = executeCommand(
      junctionBlockedState,
      { type: 'TRADE_MARKET', actorId: 'human', clientSeq: 1, resource: 'timber', side: 'SELL', quantity: 1 },
      config,
    );
    expect(isOk(tradeDuringJunction)).toBe(false);
    if (!isOk(tradeDuringJunction)) {
      expect(tradeDuringJunction.error.code).toBe('INVALID_PHASE');
    }
    const shieldBlockedState: GameState = {
      ...tileActionState,
      pendingInteraction: {
        kind: 'SHIELD_CHOICE',
        playerId: 'human',
        nodeId: 'harbor_04',
        rawToll: 200,
        shieldedToll: 100,
      },
    };
    const mortgageDuringShield = executeCommand(
      shieldBlockedState,
      { type: 'MORTGAGE_PROPERTY', actorId: 'human', clientSeq: 1, nodeId: 'harbor_02' },
      config,
    );
    expect(isOk(mortgageDuringShield)).toBe(false);
    if (!isOk(mortgageDuringShield)) {
      expect(mortgageDuringShield.error.code).toBe('INVALID_PHASE');
    }
  });
});
