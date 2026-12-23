import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG, resolveBalanceConfig } from '../../src/config/balance.ts';
import {
  ITEM_DEFINITIONS,
  MYSTERY_EVENTS,
  type MysteryEffect,
} from '../../src/config/entities.ts';
import { MAX_INVENTORY_SIZE } from '../../src/config/constants.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import type { GameCommand } from '../../src/engine/commands.ts';
import {
  calculateNodeYield,
  getMarketQuote,
  getRemainingMarketSellLimit,
  resolveWeatherForTurn,
} from '../../src/engine/economy.ts';
import type { DomainEvent } from '../../src/engine/events.ts';
import { executeCommand, type CommandOutcome } from '../../src/engine/reducer.ts';
import { hashSeed, nextFloat, nextInt } from '../../src/engine/rng.ts';
import { settleHarbor, settleLanding } from '../../src/engine/settlement.ts';
import {
  ALL_RELIC_IDS,
  createInitialGameState,
  type GameConfig,
  type GameState,
  type PlayerState,
} from '../../src/engine/state.ts';
import type { EventId, MysteryOptionChoice, PlayerId, WeatherId } from '../../src/types/ids.ts';
import { ITEM_IDS, MYSTERY_EVENT_IDS } from '../../src/types/ids.ts';
import { isOk } from '../../src/types/result.ts';

const defaultConfig: GameConfig = {
  map: ARCHIPELAGO_V2_MAP,
  balance: DEFAULT_BALANCE_CONFIG,
};

type CommandWithoutSeq = GameCommand extends infer C
  ? C extends GameCommand
    ? Omit<C, 'clientSeq'>
    : never
  : never;

function makeState(
  seed = 'story-2-1-seed',
  gameConfig: GameConfig = defaultConfig,
  aiIds: readonly PlayerId[] = ['crimson'],
): GameState {
  return createInitialGameState(
    {
      seed,
      humanName: '领主',
      aiPlayerIds: aiIds,
      ruleProfile: 'solo',
      pressureMode: 'standard',
      victoryMode: 'dual',
      cashGoal: 15000,
    },
    gameConfig,
  );
}

function patchPlayer<T extends PlayerId>(
  state: GameState,
  playerId: T,
  patch: Partial<PlayerState>,
): GameState {
  const player = state.players[playerId];
  if (!player) return state;
  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: { ...player, ...patch },
    },
  };
}

function withHuman(state: GameState, patch: Partial<PlayerState>): GameState {
  return patchPlayer(state, 'human', patch);
}

function withOwner(
  state: GameState,
  nodeId: string,
  ownerId: PlayerId = 'human',
  level = 1,
): GameState {
  const node = state.nodes[nodeId];
  if (!node) return state;
  return {
    ...state,
    nodes: {
      ...state.nodes,
      [nodeId]: { ...node, ownerId, level },
    },
  };
}

function run(
  state: GameState,
  command: CommandWithoutSeq,
  gameConfig: GameConfig = defaultConfig,
) {
  const fullCommand = {
    ...command,
    clientSeq: (state.lastSeqByPlayer[command.actorId] ?? 0) + 1,
  } as GameCommand;
  return executeCommand(state, fullCommand, gameConfig);
}

function runOk(
  state: GameState,
  command: CommandWithoutSeq,
  gameConfig: GameConfig = defaultConfig,
): CommandOutcome {
  const result = run(state, command, gameConfig);
  if (!isOk(result)) {
    throw new Error(`expected success, got ${result.error.code}`);
  }
  return result.value;
}

function endTurn(state: GameState, gameConfig: GameConfig = defaultConfig): CommandOutcome {
  const ready =
    state.phase === 'PRE_ROLL_ACTION' ? { ...state, phase: 'POST_ROLL_ACTION' as const } : state;
  return runOk(ready, { type: 'END_TURN', actorId: ready.activePlayerId }, gameConfig);
}

function finishRound(
  state: GameState,
  gameConfig: GameConfig = defaultConfig,
): { state: GameState; events: DomainEvent[] } {
  let current = state;
  const events: DomainEvent[] = [];
  const startTurn = state.turn;
  let guard = 0;
  while (current.turn === startTurn && guard < state.playerOrder.length + 1) {
    const outcome = endTurn(current, gameConfig);
    events.push(...outcome.events);
    current = outcome.nextState;
    guard += 1;
    if (current.pendingInteraction || current.phase === 'GAME_OVER') break;
  }
  if (current.turn !== startTurn + 1 || current.pendingInteraction) {
    throw new Error('finishRound did not cleanly advance one global turn');
  }
  return { state: current, events };
}

function withPendingMystery(
  state: GameState,
  eventId: EventId,
  humanPatch: Partial<PlayerState> = {},
): GameState {
  const patched = withHuman(state, humanPatch);
  return {
    ...patched,
    phase: 'LANDING_SETTLEMENT',
    pendingInteraction: {
      kind: 'MYSTERY_CHOICE',
      playerId: 'human',
      nodeId: 'harbor_09',
      eventId,
    },
  };
}

function resolveMystery(
  state: GameState,
  eventId: EventId,
  choice: MysteryOptionChoice,
  seed: string | number = 'mystery-resolve-seed',
): CommandOutcome {
  const pendingState: GameState = {
    ...withPendingMystery(state, eventId),
    rngState: hashSeed(seed),
  };
  return runOk(pendingState, {
    type: 'RESOLVE_MYSTERY_CHOICE',
    actorId: 'human',
    choice,
  });
}

function findRiskSeed(eventId: EventId, wantSuccess: boolean): number {
  const effect = MYSTERY_EVENTS[eventId].choices.RISKY.effects[0];
  if (!effect || effect.kind !== 'gamble') {
    throw new Error(`event ${eventId} has no gamble effect`);
  }
  for (let seed = 1; seed < 10000; seed += 1) {
    const roll = nextFloat(hashSeed(seed)).value;
    if ((roll < effect.chance) === wantSuccess) {
      return seed;
    }
  }
  throw new Error(`could not find a ${wantSuccess ? 'success' : 'failure'} seed`);
}

interface AtomicSummary {
  gold: number;
  timber: number;
  crystal: number;
  randomItems: number;
  randomRelics: number;
  fixedItems: number;
  loseUpTo: number;
}

function emptyAtomicSummary(): AtomicSummary {
  return {
    gold: 0,
    timber: 0,
    crystal: 0,
    randomItems: 0,
    randomRelics: 0,
    fixedItems: 0,
    loseUpTo: 0,
  };
}

function summarizeAtomic(effects: readonly MysteryEffect[]): AtomicSummary {
  const summary = emptyAtomicSummary();
  for (const effect of effects) {
    switch (effect.kind) {
      case 'grantGold':
        summary.gold += effect.amount;
        break;
      case 'grantTimber':
        summary.timber += effect.amount;
        break;
      case 'grantCrystal':
        summary.crystal += effect.amount;
        break;
      case 'grantFixedItem':
        summary.fixedItems += 1;
        break;
      case 'grantRandomItem':
        summary.randomItems += effect.count;
        break;
      case 'grantRandomRelic':
        summary.randomRelics += effect.count;
        break;
      case 'loseGoldUpTo':
        summary.loseUpTo += effect.amount;
        break;
      default:
        throw new Error(`nested effect ${effect.kind} in atomic context`);
    }
  }
  return summary;
}

function expectEmptyExcept(summary: AtomicSummary, keys: readonly (keyof AtomicSummary)[]): void {
  for (const key of Object.keys(summary) as (keyof AtomicSummary)[]) {
    if (!keys.includes(key)) {
      expect(summary[key], `expected ${key} to be zero`).toBe(0);
    }
  }
}

describe('Story 2.1 SSOT registries and rules', () => {
  it('exposes canonical 13-item and 12-event registries with complete metadata', () => {
    expect(ITEM_IDS).toHaveLength(13);
    expect(new Set(ITEM_IDS).size).toBe(13);
    expect([...ITEM_IDS].sort()).toEqual(Object.keys(ITEM_DEFINITIONS).sort());

    expect(MYSTERY_EVENT_IDS).toHaveLength(12);
    expect(new Set(MYSTERY_EVENT_IDS).size).toBe(12);
    expect([...MYSTERY_EVENT_IDS].sort()).toEqual(Object.keys(MYSTERY_EVENTS).sort());
    expect(MYSTERY_EVENT_IDS.slice(0, 3)).toEqual([
      'starlight_coffer',
      'geomancer_scroll',
      'relic_auction',
    ]);

    expect(
      Object.fromEntries(ITEM_IDS.map((id) => [id, ITEM_DEFINITIONS[id].marketPrice])),
    ).toEqual({
      remote_dice: 280,
      double_dice: 240,
      quantum_teleport: 320,
      absolute_barricade: 220,
      bridge_decree: 360,
      terraform_scroll: 340,
      plunder_drone: 300,
      damage_shield: 310,
      market_manipulator: 260,
      harvest_surge: 380,
      buyout_coupon: 350,
      rps_robot: 440,
      evolution_blueprint: 380,
    });

    const emojiPattern = /\p{Extended_Pictographic}/u;
    for (const id of ITEM_IDS) {
      const item = ITEM_DEFINITIONS[id];
      expect(item.id).toBe(id);
      expect(item.name.length).toBeGreaterThan(0);
      expect(item.description.length).toBeGreaterThan(0);
      expect(item.description).not.toMatch(emojiPattern);
      expect(item.description).not.toContain('移形换位');
    }

    for (const id of MYSTERY_EVENT_IDS) {
      const event = MYSTERY_EVENTS[id];
      expect(event.id).toBe(id);
      expect(event.title.length).toBeGreaterThan(0);
      expect(event.description.length).toBeGreaterThan(0);
      expect(event.title).not.toMatch(emojiPattern);
      expect(event.description).not.toMatch(emojiPattern);
      expect(Object.keys(event.choices).sort()).toEqual(['RISKY', 'SAFE']);
      for (const choice of ['SAFE', 'RISKY'] as const) {
        expect(event.choices[choice].label.length).toBeGreaterThan(0);
        expect(event.choices[choice].effects.length).toBeGreaterThan(0);
      }
    }
  });

  it('keeps the 9 new events inside the canonical safe / risky reward tiers', () => {
    const classic = new Set<EventId>(['starlight_coffer', 'geomancer_scroll', 'relic_auction']);
    const newIds = MYSTERY_EVENT_IDS.filter((id) => !classic.has(id));
    expect(newIds).toHaveLength(9);

    for (const id of newIds) {
      const event = MYSTERY_EVENTS[id];
      const safe = summarizeAtomic(event.choices.SAFE.effects);
      expect(safe.randomRelics).toBe(0);
      expect(safe.fixedItems).toBe(0);
      expect(safe.loseUpTo).toBe(0);
      const safeCategories = (['gold', 'timber', 'crystal', 'randomItems'] as const).filter(
        (key) => safe[key] > 0,
      );
      expect(safeCategories).toHaveLength(1);
      switch (safeCategories[0]) {
        case 'gold':
          expect(safe.gold).toBeGreaterThanOrEqual(150);
          expect(safe.gold).toBeLessThanOrEqual(300);
          break;
        case 'timber':
          expect(safe.timber).toBeGreaterThanOrEqual(1);
          expect(safe.timber).toBeLessThanOrEqual(3);
          break;
        case 'crystal':
          expect(safe.crystal).toBeGreaterThanOrEqual(1);
          expect(safe.crystal).toBeLessThanOrEqual(2);
          break;
        case 'randomItems':
          expect(safe.randomItems).toBe(1);
          break;
        default:
          throw new Error(`unexpected safe category for ${id}`);
      }

      const risky = event.choices.RISKY.effects[0];
      expect(risky?.kind).toBe('gamble');
      if (!risky || risky.kind !== 'gamble') continue;
      expect(risky.chance).toBeGreaterThan(0);
      expect(risky.chance).toBeLessThan(1);

      const failure = summarizeAtomic(risky.failure);
      expect(failure.loseUpTo).toBeGreaterThan(0);
      expect(failure.loseUpTo).toBeLessThanOrEqual(300);
      expectEmptyExcept(failure, ['loseUpTo']);

      const success = summarizeAtomic(risky.success);
      expect(success.fixedItems).toBe(0);
      expect(success.timber).toBe(0);
      if (success.randomRelics > 0) {
        expect(success.randomRelics).toBe(1);
        expect(success.randomItems).toBe(0);
        expect(success.gold).toBe(0);
        expect(success.crystal).toBeGreaterThanOrEqual(1);
        expect(success.crystal).toBeLessThanOrEqual(2);
      } else if (success.randomItems > 0) {
        expect(success.randomItems).toBe(1);
        expect(success.crystal).toBe(0);
        expect(success.gold).toBe(0);
      } else if (success.gold > 0) {
        expect(success.gold).toBeLessThanOrEqual(300);
        expect(success.crystal).toBe(0);
      } else {
        expect(success.crystal).toBeGreaterThanOrEqual(1);
        expect(success.crystal).toBeLessThanOrEqual(2);
      }
    }
  });
});

describe('Story 2.1 black market prices, trading and manipulator', () => {
  it('initializes shared prices, per-player sell counters and JSON-safe state', () => {
    const state = makeState('market-initial');
    expect(state.weather).toBe('clear');
    expect(state.marketBasePrices).toEqual({ timber: 45, crystal: 92 });
    expect(state.marketPrices).toEqual({ timber: 45, crystal: 92 });
    expect(state.marketSurgeTurnsRemaining).toBe(0);
    for (const id of state.playerOrder) {
      expect(state.marketSoldThisRoundByPlayer[id]).toEqual({ timber: 0, crystal: 0 });
    }
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);

    expect(getMarketQuote(state, 'timber', defaultConfig)).toEqual({
      resource: 'timber',
      sellPrice: 45,
      buyPrice: 52,
    });
    expect(getMarketQuote(state, 'crystal', defaultConfig)).toEqual({
      resource: 'crystal',
      sellPrice: 92,
      buyPrice: 106,
    });
  });

  it('uses seeded timber-then-crystal drift only on global round rollover', () => {
    const state = makeState('market-drift-seed');
    const afterHuman = endTurn(state);
    expect(afterHuman.nextState.activePlayerId).toBe('crimson');
    expect(afterHuman.nextState.rngState).toBe(state.rngState);
    expect(afterHuman.nextState.marketBasePrices).toEqual(state.marketBasePrices);
    expect(afterHuman.nextState.marketPrices).toEqual(state.marketPrices);
    expect(afterHuman.events.some((event) => event.type === 'market:drifted')).toBe(false);

    const timberRoll = nextInt(state.rngState, -7, 7);
    const crystalRoll = nextInt(timberRoll.nextState, -11, 11);
    const expectedBase = {
      timber: Math.min(62, Math.max(30, state.marketBasePrices.timber + timberRoll.value)),
      crystal: Math.min(125, Math.max(65, state.marketBasePrices.crystal + crystalRoll.value)),
    };

    const advanced = finishRound(state);
    expect(advanced.state.turn).toBe(2);
    expect(advanced.state.rngState).toBe(crystalRoll.nextState);
    expect(advanced.state.marketBasePrices).toEqual(expectedBase);
    expect(advanced.state.marketPrices).toEqual(expectedBase);

    const drifted = advanced.events.find((event) => event.type === 'market:drifted');
    expect(drifted).toEqual({
      type: 'market:drifted',
      turn: 2,
      timber: expectedBase.timber,
      crystal: expectedBase.crystal,
    });
    expect(advanced.events.some((event) => event.type === 'weather:changed')).toBe(false);
    const started = advanced.events.find(
      (event) => event.type === 'turn:started' && event.turn === 2,
    );
    expect(started?.type).toBe('turn:started');
    if (started?.type === 'turn:started') {
      expect(started.weather).toBe('clear');
    }
  });

  it('keeps drifted prices inside 30-62 and 65-125 across many seeded rounds', () => {
    let state = makeState('market-drift-bounds');
    for (let round = 0; round < 36; round += 1) {
      state = finishRound(state).state;
      expect(state.marketBasePrices.timber).toBeGreaterThanOrEqual(30);
      expect(state.marketBasePrices.timber).toBeLessThanOrEqual(62);
      expect(state.marketBasePrices.crystal).toBeGreaterThanOrEqual(65);
      expect(state.marketBasePrices.crystal).toBeLessThanOrEqual(125);
      expect(state.marketPrices).toEqual(state.marketBasePrices);
    }
  });

  it('buys and sells at SSOT quotes and enforces human per-round sell limits', () => {
    const initial = makeState('market-trade-seed');
    const bought = runOk(initial, {
      type: 'TRADE_MARKET',
      actorId: 'human',
      resource: 'timber',
      side: 'BUY',
      quantity: 2,
    });
    expect(bought.nextState.players.human?.cash).toBe(1000 - 52 * 2);
    expect(bought.nextState.players.human?.timber).toBe(5);
    expect(bought.nextState.marketSoldThisRoundByPlayer.human).toEqual({
      timber: 0,
      crystal: 0,
    });
    expect(bought.events).toContainEqual({
      type: 'market:traded',
      playerId: 'human',
      resource: 'timber',
      side: 'BUY',
      quantity: 2,
      unitPrice: 52,
      total: 104,
    });

    let state = withHuman(makeState('market-limits'), { timber: 10, crystal: 5 });
    const timberSale = runOk(state, {
      type: 'TRADE_MARKET',
      actorId: 'human',
      resource: 'timber',
      side: 'SELL',
      quantity: 3,
    });
    state = timberSale.nextState;
    expect(state.players.human?.cash).toBe(1000 + 45 * 3);
    expect(state.players.human?.timber).toBe(7);
    expect(state.marketSoldThisRoundByPlayer.human?.timber).toBe(3);
    expect(getRemainingMarketSellLimit(state, 'human', 'timber', defaultConfig)).toBe(0);

    const overTimber = run(state, {
      type: 'TRADE_MARKET',
      actorId: 'human',
      resource: 'timber',
      side: 'SELL',
      quantity: 1,
    });
    expect(overTimber.ok).toBe(false);
    if (!overTimber.ok) {
      expect(overTimber.error.code).toBe('MARKET_SELL_LIMIT_REACHED');
      expect(overTimber.error.params).toMatchObject({ remaining: 0, limit: 3, requested: 1 });
    }

    const crystalSale = runOk(state, {
      type: 'TRADE_MARKET',
      actorId: 'human',
      resource: 'crystal',
      side: 'SELL',
      quantity: 2,
    });
    state = crystalSale.nextState;
    expect(state.players.human?.crystal).toBe(3);
    expect(state.marketSoldThisRoundByPlayer.human?.crystal).toBe(2);
    const overCrystal = run(state, {
      type: 'TRADE_MARKET',
      actorId: 'human',
      resource: 'crystal',
      side: 'SELL',
      quantity: 1,
    });
    expect(overCrystal.ok).toBe(false);
    if (!overCrystal.ok) {
      expect(overCrystal.error.code).toBe('MARKET_SELL_LIMIT_REACHED');
    }

    const humanEnded = endTurn(state);
    state = humanEnded.nextState;
    expect(state.activePlayerId).toBe('crimson');
    expect(state.marketSoldThisRoundByPlayer.human).toEqual({ timber: 3, crystal: 2 });
    const blockedHuman = run(state, {
      type: 'TRADE_MARKET',
      actorId: 'human',
      resource: 'timber',
      side: 'SELL',
      quantity: 1,
    });
    expect(blockedHuman.ok).toBe(false);
    if (!blockedHuman.ok) {
      expect(blockedHuman.error.code).toBe('INVALID_ACTOR');
    }

    const aiRich = patchPlayer(state, 'crimson', { timber: 10 });
    const aiSale = runOk(aiRich, {
      type: 'TRADE_MARKET',
      actorId: 'crimson',
      resource: 'timber',
      side: 'SELL',
      quantity: 5,
    });
    expect(aiSale.nextState.players.crimson?.timber).toBe(5);
    expect(aiSale.nextState.marketSoldThisRoundByPlayer.crimson?.timber).toBe(5);

    const wrapped = finishRound(aiSale.nextState);
    expect(wrapped.state.turn).toBe(2);
    expect(wrapped.state.marketSoldThisRoundByPlayer.human).toEqual({ timber: 0, crystal: 0 });
    expect(wrapped.state.marketSoldThisRoundByPlayer.crimson).toEqual({
      timber: 0,
      crystal: 0,
    });
    const sellAgain = runOk(wrapped.state, {
      type: 'TRADE_MARKET',
      actorId: 'human',
      resource: 'timber',
      side: 'SELL',
      quantity: 3,
    });
    expect(sellAgain.nextState.marketSoldThisRoundByPlayer.human?.timber).toBe(3);
  });

  it('returns the documented errors in precedence order without mutating state', () => {
    for (const quantity of [0, -1, 1.5, Number.NaN]) {
      const state = makeState('market-invalid-qty');
      const snapshot = structuredClone(state);
      const result = run(state, {
        type: 'TRADE_MARKET',
        actorId: 'human',
        resource: 'timber',
        side: 'BUY',
        quantity,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('INVALID_COMMAND');
      expect(state).toEqual(snapshot);
    }

    const exhaustedNoTimber: GameState = {
      ...withHuman(makeState('market-limit-precedence'), { timber: 0 }),
      marketSoldThisRoundByPlayer: {
        ...makeState('market-limit-precedence').marketSoldThisRoundByPlayer,
        human: { timber: 3, crystal: 0 },
      },
    };
    const exhaustedSnapshot = structuredClone(exhaustedNoTimber);
    const limitFirst = run(exhaustedNoTimber, {
      type: 'TRADE_MARKET',
      actorId: 'human',
      resource: 'timber',
      side: 'SELL',
      quantity: 1,
    });
    expect(limitFirst.ok).toBe(false);
    if (!limitFirst.ok) expect(limitFirst.error.code).toBe('MARKET_SELL_LIMIT_REACHED');
    expect(exhaustedNoTimber).toEqual(exhaustedSnapshot);

    const poor = withHuman(makeState('market-poor'), { cash: 10 });
    const poorSnapshot = structuredClone(poor);
    const noCash = run(poor, {
      type: 'TRADE_MARKET',
      actorId: 'human',
      resource: 'timber',
      side: 'BUY',
      quantity: 1,
    });
    expect(noCash.ok).toBe(false);
    if (!noCash.ok) {
      expect(noCash.error.code).toBe('INSUFFICIENT_CASH');
      expect(noCash.error.params?.shortfall).toBe(42);
    }
    expect(poor).toEqual(poorSnapshot);

    const noTimber = withHuman(makeState('market-no-timber'), { timber: 0 });
    const noTimberSnapshot = structuredClone(noTimber);
    const sellError = run(noTimber, {
      type: 'TRADE_MARKET',
      actorId: 'human',
      resource: 'timber',
      side: 'SELL',
      quantity: 1,
    });
    expect(sellError.ok).toBe(false);
    if (!sellError.ok) {
      expect(sellError.error.code).toBe('INSUFFICIENT_TIMBER');
    }
    expect(noTimber).toEqual(noTimberSnapshot);

    const noCrystal = withHuman(makeState('market-no-crystal'), { crystal: 0 });
    const noCrystalSnapshot = structuredClone(noCrystal);
    const crystalError = run(noCrystal, {
      type: 'TRADE_MARKET',
      actorId: 'human',
      resource: 'crystal',
      side: 'SELL',
      quantity: 1,
    });
    expect(crystalError.ok).toBe(false);
    if (!crystalError.ok) {
      expect(crystalError.error.code).toBe('INSUFFICIENT_CRYSTAL');
    }
    expect(noCrystal).toEqual(noCrystalSnapshot);

    // multiplayer-symmetric 模式下 AI 同样受限售约束
    const symBase = createInitialGameState(
      {
        seed: 'market-sym-ai-limit',
        humanName: '领主',
        aiPlayerIds: ['crimson'],
        ruleProfile: 'multiplayer-symmetric',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
      },
      defaultConfig,
    );
    const symAiTurn: GameState = {
      ...symBase,
      activePlayerIndex: 1,
      activePlayerId: 'crimson',
      phase: 'PRE_ROLL_ACTION',
      players: {
        ...symBase.players,
        crimson: { ...symBase.players.crimson!, timber: 10 },
      },
    };
    const aiSell3 = runOk(symAiTurn, {
      type: 'TRADE_MARKET',
      actorId: 'crimson',
      resource: 'timber',
      side: 'SELL',
      quantity: 3,
    });
    const aiSellOver = run(aiSell3.nextState, {
      type: 'TRADE_MARKET',
      actorId: 'crimson',
      resource: 'timber',
      side: 'SELL',
      quantity: 1,
    });
    expect(aiSellOver.ok).toBe(false);
    if (!aiSellOver.ok) expect(aiSellOver.error.code).toBe('MARKET_SELL_LIMIT_REACHED');
  });

  it('exempts RESOLVE_DEBT from regular sell limits and uses effective current prices', () => {
    const base = withHuman(makeState('market-debt'), {
      cash: 0,
      timber: 3,
      crystal: 2,
    });
    const debtState: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      marketSoldThisRoundByPlayer: {
        ...base.marketSoldThisRoundByPlayer,
        human: { timber: 3, crystal: 2 },
      },
      pendingInteraction: {
        kind: 'DEBT_LIQUIDATION',
        playerId: 'human',
        creditorId: null,
        amountDue: 100,
        resumeStep: { kind: 'AFTER_EXPEDITION_TAX' },
      },
    };
    const resolved = runOk(debtState, {
      type: 'RESOLVE_DEBT',
      actorId: 'human',
      sellTimber: 3,
      sellCrystal: 2,
      mortgageNodeIds: [],
    });
    expect(resolved.nextState.players.human?.cash).toBe(3 * 45 + 2 * 92 - 100);
    expect(resolved.nextState.players.human?.timber).toBe(0);
    expect(resolved.nextState.players.human?.crystal).toBe(0);
    expect(resolved.nextState.marketSoldThisRoundByPlayer.human).toEqual({
      timber: 3,
      crystal: 2,
    });
    expect(resolved.nextState.pendingInteraction).toBeNull();

    const surgedDebt: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      marketBasePrices: { timber: 45, crystal: 92 },
      marketPrices: { timber: 77, crystal: 156 },
      marketSurgeTurnsRemaining: 3,
      pendingInteraction: {
        kind: 'DEBT_LIQUIDATION',
        playerId: 'human',
        creditorId: null,
        amountDue: 50,
        resumeStep: { kind: 'AFTER_EXPEDITION_TAX' },
      },
    };
    const surgedResolved = runOk(surgedDebt, {
      type: 'RESOLVE_DEBT',
      actorId: 'human',
      sellTimber: 1,
      sellCrystal: 1,
      mortgageNodeIds: [],
    });
    expect(surgedResolved.nextState.players.human?.cash).toBe(77 + 156 - 50);
    expect(surgedResolved.nextState.marketSurgeTurnsRemaining).toBe(3);
  });

  it('activates the manipulator with +70% quotes, rejects stacking, and respects error precedence', () => {
    let state = withHuman(makeState('market-manipulator'), {
      items: ['market_manipulator', 'market_manipulator'],
      cash: 500,
      timber: 1,
      crystal: 1,
    });
    const activated = runOk(state, {
      type: 'USE_MARKET_MANIPULATOR',
      actorId: 'human',
    });
    state = activated.nextState;
    expect(state.players.human?.items).toEqual(['market_manipulator']);
    expect(state.marketSurgeTurnsRemaining).toBe(3);
    expect(state.marketPrices).toEqual({ timber: 77, crystal: 156 });
    expect(state.marketBasePrices).toEqual({ timber: 45, crystal: 92 });
    expect(getMarketQuote(state, 'timber', defaultConfig).buyPrice).toBe(89);
    expect(getMarketQuote(state, 'crystal', defaultConfig).buyPrice).toBe(179);
    expect(activated.events).toContainEqual({
      type: 'market:manipulatorActivated',
      playerId: 'human',
      turnsRemaining: 3,
    });

    const repeat = run(state, { type: 'USE_MARKET_MANIPULATOR', actorId: 'human' });
    expect(repeat.ok).toBe(false);
    if (!repeat.ok) {
      expect(repeat.error.code).toBe('ITEM_ALREADY_ACTIVE');
      expect(repeat.error.params?.turns).toBe(3);
    }

    const activeWithoutCopies = withHuman(state, { items: [] });
    const activeEmpty = run(activeWithoutCopies, {
      type: 'USE_MARKET_MANIPULATOR',
      actorId: 'human',
    });
    expect(activeEmpty.ok).toBe(false);
    if (!activeEmpty.ok) expect(activeEmpty.error.code).toBe('ITEM_ALREADY_ACTIVE');

    const inactiveNoItem = withHuman(makeState('market-manipulator-none'), { items: [] });
    const noItem = run(inactiveNoItem, {
      type: 'USE_MARKET_MANIPULATOR',
      actorId: 'human',
    });
    expect(noItem.ok).toBe(false);
    if (!noItem.ok) expect(noItem.error.code).toBe('ITEM_NOT_OWNED');

    const buy = runOk(state, {
      type: 'TRADE_MARKET',
      actorId: 'human',
      resource: 'timber',
      side: 'BUY',
      quantity: 1,
    });
    expect(buy.nextState.players.human?.cash).toBe(500 - 89);
    const sell = runOk(buy.nextState, {
      type: 'TRADE_MARKET',
      actorId: 'human',
      resource: 'crystal',
      side: 'SELL',
      quantity: 1,
    });
    expect(sell.nextState.players.human?.cash).toBe(500 - 89 + 156);
    expect(sell.events).toContainEqual({
      type: 'market:traded',
      playerId: 'human',
      resource: 'crystal',
      side: 'SELL',
      quantity: 1,
      unitPrice: 156,
      total: 156,
    });
  });

  it('counts three active rounds, freezes drift, expires without RNG, then resumes drifting', () => {
    const activated = runOk(
      withHuman(makeState('market-expiry', defaultConfig), {
        items: ['market_manipulator'],
      }),
      { type: 'USE_MARKET_MANIPULATOR', actorId: 'human' },
    );
    const rngAtActivation = activated.nextState.rngState;
    const baseAtActivation = activated.nextState.marketBasePrices;
    const surgedPrices = activated.nextState.marketPrices;
    let state = activated.nextState;

    for (const expectedRemaining of [2, 1]) {
      const advanced = finishRound(state);
      state = advanced.state;
      expect(state.marketSurgeTurnsRemaining).toBe(expectedRemaining);
      expect(state.marketPrices).toEqual(surgedPrices);
      expect(state.marketBasePrices).toEqual(baseAtActivation);
      expect(state.rngState).toBe(rngAtActivation);
      expect(advanced.events.some((event) => event.type === 'market:drifted')).toBe(false);
    }

    const expired = finishRound(state);
    expect(expired.state.turn).toBe(4);
    expect(expired.state.marketSurgeTurnsRemaining).toBe(0);
    expect(expired.state.marketPrices).toEqual(baseAtActivation);
    expect(expired.state.marketBasePrices).toEqual(baseAtActivation);
    expect(expired.state.rngState).toBe(rngAtActivation);
    expect(expired.events.some((event) => event.type === 'market:drifted')).toBe(false);
    expect(expired.events).toContainEqual({
      type: 'market:manipulatorExpired',
      turn: 4,
    });
    expect(expired.events.some((event) => event.type === 'weather:changed')).toBe(true);

    const resumed = finishRound(expired.state);
    expect(resumed.state.turn).toBe(5);
    expect(resumed.state.rngState).not.toBe(rngAtActivation);
    expect(resumed.events.some((event) => event.type === 'market:drifted' && event.turn === 5)).toBe(
      true,
    );
  });

  it('expires the manipulator at the documented turn when activated in R3', () => {
    let state = withHuman(makeState('market-r3-activation'), {
      items: ['market_manipulator'],
    });
    state = { ...state, turn: 3 };
    const activated = runOk(state, { type: 'USE_MARKET_MANIPULATOR', actorId: 'human' });
    let current = activated.nextState;

    for (const expected of [2, 1, 0]) {
      const advanced = finishRound(current);
      current = advanced.state;
      expect(current.marketSurgeTurnsRemaining).toBe(expected);
      if (expected === 0) {
        expect(current.turn).toBe(6);
        expect(advanced.events).toContainEqual({
          type: 'market:manipulatorExpired',
          turn: 6,
        });
        expect(current.marketPrices).toEqual(current.marketBasePrices);
      }
    }
  });
});

describe('Story 2.1 weather rotation and yield application', () => {
  it('resolves the deterministic 12-turn weather schedule', () => {
    const sequence = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((turn) =>
      resolveWeatherForTurn(turn, defaultConfig),
    );
    expect(sequence).toEqual([
      'clear',
      'clear',
      'clear',
      'crystal_tide',
      'crystal_tide',
      'crystal_tide',
      'bountiful',
      'bountiful',
      'bountiful',
      'storm_market',
      'storm_market',
      'storm_market',
      'clear',
    ]);
    expect(makeState('weather-initial').weather).toBe('clear');
  });

  it('rotates weather only at global round boundaries and emits exact event turn/weather data', () => {
    let state = makeState('weather-rotation');
    let previousWeather: WeatherId = state.weather;
    for (let turn = 2; turn <= 13; turn += 1) {
      // 同回合内单玩家结束回合不得提前切换天气
      const midRound = endTurn(state);
      expect(midRound.nextState.turn).toBe(turn - 1);
      expect(midRound.nextState.weather).toBe(previousWeather);
      expect(midRound.events.filter((e) => e.type === 'weather:changed')).toEqual([]);

      const wrapped = endTurn(midRound.nextState);
      state = wrapped.nextState;
      const expected = resolveWeatherForTurn(turn, defaultConfig);
      expect(state.turn).toBe(turn);
      expect(state.weather).toBe(expected);

      const changed = wrapped.events.filter((event) => event.type === 'weather:changed');
      if (expected !== previousWeather) {
        expect(changed).toEqual([
          { type: 'weather:changed', turn, from: previousWeather, to: expected },
        ]);
      } else {
        expect(changed).toEqual([]);
      }

      const started = wrapped.events.find(
        (event) => event.type === 'turn:started' && event.turn === turn,
      );
      expect(started?.type).toBe('turn:started');
      if (started?.type === 'turn:started') {
        expect(started.weather).toBe(expected);
      }
      previousWeather = expected;
    }
  });

  it('applies all three weather multipliers to node yields without double-applying in harbor settlement', () => {
    // 独立字面量核对四组天象倍率（不自引用 WEATHER_MULTIPLIERS）
    const expectedLiterals: Record<WeatherId, { gold: number; timber: number; crystal: number }> = {
      clear: { gold: 1, timber: 1, crystal: 1 },
      crystal_tide: { gold: 1, timber: 1, crystal: 2 },
      bountiful: { gold: 1.4, timber: 1.4, crystal: 1 },
      storm_market: { gold: 1.1, timber: 1, crystal: 1.2 },
    };
    const timberTile = withOwner(makeState('weather-yield-timber'), 'harbor_03');
    for (const weather of Object.keys(expectedLiterals) as WeatherId[]) {
      const state: GameState = { ...timberTile, weather };
      const literal = expectedLiterals[weather];
      const yieldValue = calculateNodeYield(state, 'harbor_03', defaultConfig);
      expect(yieldValue.gold).toBe(Math.round(25 * literal.gold));
      expect(yieldValue.timber).toBe(Math.round(1 * literal.timber));
    }

    const crystalTile = withOwner(makeState('weather-yield-crystal'), 'peak_02');
    for (const weather of Object.keys(expectedLiterals) as WeatherId[]) {
      const state: GameState = { ...crystalTile, weather };
      const yieldValue = calculateNodeYield(state, 'peak_02', defaultConfig);
      expect(yieldValue.crystal).toBe(Math.round(1 * expectedLiterals[weather].crystal));
    }

    const goldBase = withOwner(
      withHuman(makeState('weather-settle-gold'), { stamps: ['glacier'] }),
      'harbor_02',
    );
    const goldState: GameState = { ...goldBase, weather: 'bountiful' };
    const goldYield = calculateNodeYield(goldState, 'harbor_02', defaultConfig);
    const goldSettled = settleHarbor(goldState, 'human', defaultConfig, []);
    const tier1 = defaultConfig.balance.stampSettlementTiers[1]!;
    expect(goldSettled.players.human?.cash).toBe(
      goldBase.players.human!.cash + Math.round(goldYield.gold * tier1.multiplier) + tier1.bonusGold,
    );

    const timberSettleBase = withOwner(
      withHuman(makeState('weather-settle-timber'), { stamps: ['glacier'] }),
      'harbor_03',
      'human',
      3,
    );
    const timberSettleState: GameState = { ...timberSettleBase, weather: 'bountiful' };
    const timberSettleYield = calculateNodeYield(timberSettleState, 'harbor_03', defaultConfig);
    const timberSettled = settleHarbor(timberSettleState, 'human', defaultConfig, []);
    expect(timberSettled.players.human?.timber).toBe(
      timberSettleBase.players.human!.timber + timberSettleYield.timber,
    );

    const crystalSettleBase = withOwner(
      withHuman(makeState('weather-settle-crystal'), { stamps: ['glacier'] }),
      'peak_02',
    );
    const crystalSettleState: GameState = { ...crystalSettleBase, weather: 'crystal_tide' };
    const crystalSettleYield = calculateNodeYield(
      crystalSettleState,
      'peak_02',
      defaultConfig,
    );
    const crystalSettled = settleHarbor(crystalSettleState, 'human', defaultConfig, []);
    expect(crystalSettled.players.human?.crystal).toBe(
      crystalSettleBase.players.human!.crystal + crystalSettleYield.crystal,
    );
  });

  it('uses the shared new-round update from the bankruptcy-skip wrap path exactly once', () => {
    const base = createInitialGameState(
      {
        seed: 'weather-bankruptcy-wrap',
        humanName: '领主',
        aiPlayerIds: ['crimson', 'emerald'],
        ruleProfile: 'solo',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
      },
      defaultConfig,
    );
    let state: GameState = {
      ...base,
      turn: 3,
      activePlayerIndex: 2,
      activePlayerId: 'emerald',
      phase: 'LANDING_SETTLEMENT',
      nodes: {
        ...base.nodes,
        harbor_07: { ...base.nodes.harbor_07!, cooldownRemaining: 4 },
      },
      players: {
        ...base.players,
        emerald: { ...base.players.emerald!, cash: 0, timber: 0, crystal: 0 },
      },
      pendingInteraction: {
        kind: 'DEBT_LIQUIDATION',
        playerId: 'emerald',
        creditorId: null,
        amountDue: 9999,
        resumeStep: { kind: 'AFTER_EXPEDITION_TAX' },
      },
    };
    state = {
      ...state,
      marketSoldThisRoundByPlayer: Object.fromEntries(
        state.playerOrder.map((id) => [id, { timber: 1, crystal: 1 }]),
      ),
    };

    const outcome = runOk(state, {
      type: 'RESOLVE_DEBT',
      actorId: 'emerald',
      sellTimber: 0,
      sellCrystal: 0,
      mortgageNodeIds: [],
      declareBankrupt: true,
    });
    const next = outcome.nextState;
    expect(next.players.emerald?.bankrupt).toBe(true);
    expect(next.turn).toBe(4);
    expect(next.activePlayerId).toBe('human');
    expect(next.weather).toBe('crystal_tide');
    expect(next.nodes.harbor_07?.cooldownRemaining).toBe(3);
    for (const id of next.playerOrder) {
      expect(next.marketSoldThisRoundByPlayer[id]).toEqual({ timber: 0, crystal: 0 });
    }

    const weatherIndex = outcome.events.findIndex((event) => event.type === 'weather:changed');
    const marketIndex = outcome.events.findIndex((event) => event.type === 'market:drifted');
    const turnIndex = outcome.events.findIndex(
      (event) => event.type === 'turn:started' && event.turn === 4,
    );
    expect(weatherIndex).toBeGreaterThanOrEqual(0);
    expect(marketIndex).toBeGreaterThan(weatherIndex);
    expect(turnIndex).toBeGreaterThan(marketIndex);
    const weatherEvent = outcome.events[weatherIndex];
    const marketEvent = outcome.events[marketIndex];
    expect(weatherEvent).toMatchObject({
      type: 'weather:changed',
      turn: 4,
      from: 'clear',
      to: 'crystal_tide',
    });
    expect(marketEvent).toMatchObject({
      type: 'market:drifted',
      turn: 4,
      timber: next.marketBasePrices.timber,
      crystal: next.marketBasePrices.crystal,
    });
  });
});

describe('Story 2.1 black-market stall and blind box', () => {
  it('offers three distinct items, buys one at its own market price, and keeps cooldown at 3', () => {
    const atMarket = withHuman(makeState('stall-offers'), { position: 'harbor_08' });
    const settled = settleLanding(atMarket, 'human', defaultConfig, []);
    expect(settled.phase).toBe('LANDING_SETTLEMENT');
    expect(settled.nodes.harbor_08?.cooldownRemaining).toBe(3);
    const pending = settled.pendingInteraction;
    expect(pending?.kind).toBe('BLACK_MARKET_STALL');
    if (!pending || pending.kind !== 'BLACK_MARKET_STALL') return;
    expect(pending.offerItemIds).toHaveLength(3);
    expect(new Set(pending.offerItemIds).size).toBe(3);
    expect(pending.blindBoxPrice).toBe(140);
    for (const itemId of pending.offerItemIds) {
      expect(ITEM_IDS).toContain(itemId);
    }

    const offerId = pending.offerItemIds[0]!;
    const expectedPrice = ITEM_DEFINITIONS[offerId].marketPrice;
    expect(expectedPrice).not.toBe(140);
    const bought = runOk(settled, {
      type: 'RESOLVE_BLACK_MARKET_STALL',
      actorId: 'human',
      action: { kind: 'BUY_OFFER', index: 0 },
    });
    expect(bought.nextState.players.human?.items).toContain(offerId);
    expect(bought.nextState.players.human?.cash).toBe(1000 - expectedPrice);
    expect(bought.nextState.pendingInteraction).toBeNull();
    expect(bought.nextState.phase).toBe('POST_ROLL_ACTION');
    expect(bought.events).toContainEqual({
      type: 'reward:granted',
      playerId: 'human',
      itemId: offerId,
    });

    const again = run(bought.nextState, {
      type: 'RESOLVE_BLACK_MARKET_STALL',
      actorId: 'human',
      action: { kind: 'BUY_OFFER', index: 0 },
    });
    expect(again.ok).toBe(false);

    const skip = runOk(settled, {
      type: 'RESOLVE_BLACK_MARKET_STALL',
      actorId: 'human',
      action: { kind: 'SKIP' },
    });
    expect(skip.nextState.pendingInteraction).toBeNull();
    expect(skip.nextState.phase).toBe('POST_ROLL_ACTION');
  });

  it('enforces cash and inventory checks and closes the stall after purchasing', () => {
    const settled = settleLanding(
      withHuman(makeState('stall-errors'), { position: 'harbor_08' }),
      'human',
      defaultConfig,
      [],
    );
    const poor = withHuman(settled, { cash: 0, items: [] });
    const noCash = run(poor, {
      type: 'RESOLVE_BLACK_MARKET_STALL',
      actorId: 'human',
      action: { kind: 'BUY_OFFER', index: 0 },
    });
    expect(noCash.ok).toBe(false);
    if (!noCash.ok) expect(noCash.error.code).toBe('INSUFFICIENT_CASH');

    const fullItems = Array.from(
      { length: MAX_INVENTORY_SIZE },
      () => 'remote_dice' as const,
    );
    const full = withHuman(settled, { cash: 5000, items: fullItems });
    const fullOffer = run(full, {
      type: 'RESOLVE_BLACK_MARKET_STALL',
      actorId: 'human',
      action: { kind: 'BUY_OFFER', index: 0 },
    });
    expect(fullOffer.ok).toBe(false);
    if (!fullOffer.ok) expect(fullOffer.error.code).toBe('INVENTORY_FULL');

    const blindFull = run(full, {
      type: 'RESOLVE_BLACK_MARKET_STALL',
      actorId: 'human',
      action: { kind: 'BLIND_BOX' },
    });
    expect(blindFull.ok).toBe(false);
    if (!blindFull.ok) expect(blindFull.error.code).toBe('INVENTORY_FULL');
    expect(full.players.human?.cash).toBe(5000);

    // 成功购买 1 件报价道具后关闭摊位且不可二次购买
    const richOpen = withHuman(settled, { cash: 5000, items: [] });
    const bought = runOk(richOpen, {
      type: 'RESOLVE_BLACK_MARKET_STALL',
      actorId: 'human',
      action: { kind: 'BUY_OFFER', index: 0 },
    });
    expect(bought.nextState.pendingInteraction).toBeNull();
    expect(bought.nextState.phase).toBe('POST_ROLL_ACTION');
    expect(bought.nextState.players.human?.items).toHaveLength(1);
    const secondBuy = run(bought.nextState, {
      type: 'RESOLVE_BLACK_MARKET_STALL',
      actorId: 'human',
      action: { kind: 'BUY_OFFER', index: 1 },
    });
    expect(secondBuy.ok).toBe(false);
    if (!secondBuy.ok) expect(secondBuy.error.code).toBe('NO_PENDING_INTERACTION');
  });

  it('gives 1 timber for a poor blind box even with a full bag, otherwise charges and grants an item', () => {
    const settled = settleLanding(
      withHuman(makeState('stall-blind'), { position: 'harbor_08' }),
      'human',
      defaultConfig,
      [],
    );
    const fullItems = Array.from(
      { length: MAX_INVENTORY_SIZE },
      () => 'remote_dice' as const,
    );
    const poorFull = withHuman(settled, { cash: 100, items: fullItems });
    const fallback = runOk(poorFull, {
      type: 'RESOLVE_BLACK_MARKET_STALL',
      actorId: 'human',
      action: { kind: 'BLIND_BOX' },
    });
    expect(fallback.nextState.players.human?.timber).toBe(
      poorFull.players.human!.timber + 1,
    );
    expect(fallback.nextState.players.human?.cash).toBe(100);
    expect(fallback.nextState.players.human?.items).toHaveLength(MAX_INVENTORY_SIZE);
    expect(fallback.nextState.pendingInteraction).toBeNull();
    expect(fallback.nextState.phase).toBe('POST_ROLL_ACTION');

    const enough = withHuman(settled, { cash: 140, items: [] });
    const boxed = runOk(enough, {
      type: 'RESOLVE_BLACK_MARKET_STALL',
      actorId: 'human',
      action: { kind: 'BLIND_BOX' },
    });
    expect(boxed.nextState.players.human?.cash).toBe(0);
    expect(boxed.nextState.players.human?.items).toHaveLength(1);
    expect(ITEM_IDS).toContain(boxed.nextState.players.human?.items[0]);
    expect(boxed.nextState.pendingInteraction).toBeNull();
    expect(boxed.nextState.phase).toBe('POST_ROLL_ACTION');
  });

  it('reads blind-box price and offer count from an overridden BalanceConfig', () => {
    const customBalance = resolveBalanceConfig({
      market: { blindBoxPrice: 175, stallOfferCount: 2 },
    });
    const customConfig: GameConfig = { map: ARCHIPELAGO_V2_MAP, balance: customBalance };
    const atMarket = withHuman(makeState('stall-custom', customConfig), {
      position: 'harbor_08',
    });
    const settled = settleLanding(atMarket, 'human', customConfig, []);
    const pending = settled.pendingInteraction;
    expect(pending?.kind).toBe('BLACK_MARKET_STALL');
    if (!pending || pending.kind !== 'BLACK_MARKET_STALL') return;
    expect(pending.offerItemIds).toHaveLength(2);
    expect(pending.blindBoxPrice).toBe(175);

    const poor = withHuman(settled, { cash: 174, items: [] });
    const fallback = runOk(
      poor,
      { type: 'RESOLVE_BLACK_MARKET_STALL', actorId: 'human', action: { kind: 'BLIND_BOX' } },
      customConfig,
    );
    expect(fallback.nextState.players.human?.cash).toBe(174);
    expect(fallback.nextState.players.human?.timber).toBe(poor.players.human!.timber + 1);

    const enough = withHuman(settled, { cash: 175, items: [] });
    const boxed = runOk(
      enough,
      { type: 'RESOLVE_BLACK_MARKET_STALL', actorId: 'human', action: { kind: 'BLIND_BOX' } },
      customConfig,
    );
    expect(boxed.nextState.players.human?.cash).toBe(0);
    expect(boxed.nextState.players.human?.items).toHaveLength(1);
  });
});

describe('Story 2.1 mystery events', () => {
  it('selects events from the 12-entry library deterministically at a mystery node', () => {
    const seen = new Set<EventId>();
    for (let index = 0; index < 32; index += 1) {
      const state = withHuman(makeState(`mystery-landing-${index}`), {
        position: 'harbor_09',
      });
      const first = settleLanding(state, 'human', defaultConfig, []);
      const second = settleLanding(state, 'human', defaultConfig, []);
      expect(first.rngState).toBe(second.rngState);
      expect(first.nodes.harbor_09?.cooldownRemaining).toBe(3);
      const pending = first.pendingInteraction;
      expect(pending?.kind).toBe('MYSTERY_CHOICE');
      if (pending?.kind === 'MYSTERY_CHOICE') {
        expect(pending.eventId).toBe(
          second.pendingInteraction?.kind === 'MYSTERY_CHOICE'
            ? second.pendingInteraction.eventId
            : undefined,
        );
        expect(MYSTERY_EVENT_IDS).toContain(pending.eventId);
        seen.add(pending.eventId);
      }
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('resolves the three classic events with their prototype semantics', () => {
    const starlightSafe = resolveMystery(makeState('mystery-classic'), 'starlight_coffer', 'SAFE');
    expect(starlightSafe.nextState.players.human?.cash).toBe(1200);
    expect(starlightSafe.nextState.players.human?.items).toHaveLength(1);
    expect(starlightSafe.events).toContainEqual({
      type: 'mystery:resolved',
      playerId: 'human',
      nodeId: 'harbor_09',
      eventId: 'starlight_coffer',
      choice: 'SAFE',
    });
    expect(starlightSafe.events).toContainEqual({
      type: 'reward:granted',
      playerId: 'human',
      gold: 200,
    });

    const starlightSuccess = resolveMystery(
      makeState('mystery-classic-star'),
      'starlight_coffer',
      'RISKY',
      findRiskSeed('starlight_coffer', true),
    );
    expect(starlightSuccess.nextState.players.human?.relics).toHaveLength(1);
    expect(starlightSuccess.nextState.players.human?.crystal).toBe(3);

    const starlightFailure = resolveMystery(
      makeState('mystery-classic-star'),
      'starlight_coffer',
      'RISKY',
      findRiskSeed('starlight_coffer', false),
    );
    expect(starlightFailure.nextState.players.human?.cash).toBe(760);
    expect(starlightFailure.nextState.players.human?.relics).toHaveLength(0);
    expect(starlightFailure.events).toContainEqual({
      type: 'mystery:penalized',
      playerId: 'human',
      nodeId: 'harbor_09',
      goldLost: 240,
    });

    const geomancerSafe = resolveMystery(
      makeState('mystery-classic-geo'),
      'geomancer_scroll',
      'SAFE',
    );
    expect(geomancerSafe.nextState.players.human?.items).toEqual(['bridge_decree']);
    expect(geomancerSafe.nextState.players.human?.timber).toBe(4);
    const geomancerRisky = resolveMystery(
      makeState('mystery-classic-geo'),
      'geomancer_scroll',
      'RISKY',
    );
    expect(geomancerRisky.nextState.players.human?.items).toEqual(['terraform_scroll']);
    expect(geomancerRisky.nextState.players.human?.crystal).toBe(2);

    const auctionAffordable = resolveMystery(
      makeState('mystery-classic-auction'),
      'relic_auction',
      'SAFE',
    );
    expect(auctionAffordable.nextState.players.human?.cash).toBe(520);
    expect(auctionAffordable.nextState.players.human?.crystal).toBe(3);
    expect(auctionAffordable.nextState.players.human?.relics).toHaveLength(1);
    expect(auctionAffordable.nextState.players.human?.items).toHaveLength(1);

    const auctionPoorState = withHuman(makeState('mystery-classic-auction-poor'), { cash: 100 });
    const auctionPoor = resolveMystery(auctionPoorState, 'relic_auction', 'SAFE');
    expect(auctionPoor.nextState.players.human?.cash).toBe(280);
    expect(auctionPoor.nextState.players.human?.relics).toHaveLength(0);
    expect(auctionPoor.nextState.players.human?.items).toHaveLength(0);

    const auctionRisky = resolveMystery(
      makeState('mystery-classic-auction'),
      'relic_auction',
      'RISKY',
    );
    expect(auctionRisky.nextState.players.human?.items).toEqual(['buyout_coupon']);
    expect(auctionRisky.nextState.players.human?.timber).toBe(5);
  });

  it('resolves every new event safe branch to its table result', () => {
    const expected: Partial<
      Record<EventId, { gold?: number; timber?: number; crystal?: number; items?: number }>
    > = {
      skywhale_stranding: { crystal: 2 },
      thunder_forge: { gold: 220 },
      lost_cartographer: { items: 1 },
      smuggler_ledger: { gold: 230 },
      fog_market: { crystal: 2 },
      echoing_well: { timber: 3 },
      astral_tidepool: { crystal: 2 },
      bone_dice_gambit: { gold: 180 },
      sunken_bell_altar: { items: 1 },
    };
    for (const [id, delta] of Object.entries(expected) as [
      EventId,
      { gold?: number; timber?: number; crystal?: number; items?: number },
    ][]) {
      const before = makeState(`mystery-safe-${id}`);
      const result = resolveMystery(before, id, 'SAFE', 'mystery-safe-seed');
      const actor = result.nextState.players.human;
      expect(actor?.cash).toBe(before.players.human!.cash + (delta.gold ?? 0));
      expect(actor?.timber).toBe(before.players.human!.timber + (delta.timber ?? 0));
      expect(actor?.crystal).toBe(before.players.human!.crystal + (delta.crystal ?? 0));
      expect(actor?.items).toHaveLength((delta.items ?? 0) + before.players.human!.items.length);
      expect(result.nextState.phase).toBe('POST_ROLL_ACTION');
      expect(result.nextState.pendingInteraction).toBeNull();
    }
  });

  it('resolves every new event risk branch in both seeded success and failure outcomes', () => {
    const expectedSuccess: Partial<
      Record<
        EventId,
        { gold?: number; crystal?: number; items?: number; relics?: number }
      >
    > = {
      skywhale_stranding: { relics: 1, crystal: 2 },
      thunder_forge: { items: 1 },
      lost_cartographer: { gold: 280 },
      smuggler_ledger: { crystal: 2 },
      fog_market: { items: 1 },
      echoing_well: { items: 1 },
      astral_tidepool: { relics: 1, crystal: 1 },
      bone_dice_gambit: { gold: 280 },
      sunken_bell_altar: { relics: 1, crystal: 2 },
    };
    const newIds = MYSTERY_EVENT_IDS.slice(3);
    for (const id of newIds) {
      const gamble = MYSTERY_EVENTS[id].choices.RISKY.effects[0];
      if (!gamble || gamble.kind !== 'gamble') throw new Error('missing gamble');
      const failureEffect = gamble.failure[0];
      if (!failureEffect || failureEffect.kind !== 'loseGoldUpTo') {
        throw new Error('missing failure');
      }
      const delta = expectedSuccess[id]!;

      const before = makeState(`mystery-risk-${id}`);
      const success = resolveMystery(before, id, 'RISKY', findRiskSeed(id, true));
      const actor = success.nextState.players.human;
      expect(actor?.cash).toBe(before.players.human!.cash + (delta.gold ?? 0));
      expect(actor?.crystal).toBe(before.players.human!.crystal + (delta.crystal ?? 0));
      expect(actor?.items).toHaveLength((delta.items ?? 0) + before.players.human!.items.length);
      expect(actor?.relics).toHaveLength((delta.relics ?? 0) + before.players.human!.relics.length);
      expect(success.events.some((event) => event.type === 'mystery:resolved')).toBe(true);

      const failure = resolveMystery(before, id, 'RISKY', findRiskSeed(id, false));
      expect(failure.nextState.players.human?.cash).toBe(
        before.players.human!.cash - failureEffect.amount,
      );
      expect(failure.nextState.players.human?.crystal).toBe(before.players.human!.crystal);
      expect(failure.nextState.players.human?.items).toHaveLength(0);
      expect(failure.nextState.players.human?.relics).toHaveLength(0);
      expect(failure.nextState.phase).toBe('POST_ROLL_ACTION');
      expect(failure.nextState.pendingInteraction).toBeNull();
      expect(failure.events).toContainEqual({
        type: 'mystery:penalized',
        playerId: 'human',
        nodeId: 'harbor_09',
        goldLost: failureEffect.amount,
      });
    }
  });

  it('prompts human overflow on full bag, falls back for AI, and handles relic overflow without extra RNG consumption', () => {
    const fullItems = Array.from(
      { length: MAX_INVENTORY_SIZE },
      () => 'remote_dice' as const,
    );
    // 人类满包奇遇（Story 2.2 AC #1）：挂起 ITEM_OVERFLOW_CHOICE，放弃新道具后获 +80 兜底
    const fullSafeState = withHuman(makeState('mystery-full-safe'), { items: fullItems });
    const fullSafe = resolveMystery(fullSafeState, 'starlight_coffer', 'SAFE');
    expect(fullSafe.nextState.players.human?.items).toHaveLength(MAX_INVENTORY_SIZE);
    expect(fullSafe.nextState.pendingInteraction?.kind).toBe('ITEM_OVERFLOW_CHOICE');
    const discardSafe = executeCommand(
      fullSafe.nextState,
      {
        type: 'RESOLVE_ITEM_OVERFLOW',
        actorId: 'human',
        clientSeq: (fullSafe.nextState.lastSeqByPlayer.human ?? 0) + 1,
        replaceIndex: null,
      },
      defaultConfig,
    );
    expect(isOk(discardSafe)).toBe(true);
    if (isOk(discardSafe)) {
      expect(discardSafe.value.nextState.players.human?.cash).toBe(1000 + 200 + 80);
      expect(discardSafe.value.nextState.phase).toBe('POST_ROLL_ACTION');
    }

    const fullFixedState = withHuman(makeState('mystery-full-fixed'), { items: fullItems });
    const fullFixed = resolveMystery(fullFixedState, 'geomancer_scroll', 'SAFE');
    expect(fullFixed.nextState.players.human?.items).toHaveLength(MAX_INVENTORY_SIZE);
    expect(fullFixed.nextState.pendingInteraction?.kind).toBe('ITEM_OVERFLOW_CHOICE');
    expect(fullFixed.nextState.players.human?.timber).toBe(4);
    expect(fullFixed.nextState.rngState).toBe(hashSeed('mystery-resolve-seed'));
    const discardFixed = executeCommand(
      fullFixed.nextState,
      {
        type: 'RESOLVE_ITEM_OVERFLOW',
        actorId: 'human',
        clientSeq: (fullFixed.nextState.lastSeqByPlayer.human ?? 0) + 1,
        replaceIndex: null,
      },
      defaultConfig,
    );
    expect(isOk(discardFixed)).toBe(true);
    if (isOk(discardFixed)) {
      expect(discardFixed.value.nextState.players.human?.cash).toBe(1000 + 80);
    }

    // AI 满包直接 +80 兜底且不额外消耗 RNG
    const aiBase = makeState('mystery-full-ai');
    const aiFullState: GameState = {
      ...aiBase,
      activePlayerIndex: 1,
      activePlayerId: 'crimson',
      phase: 'LANDING_SETTLEMENT',
      rngState: hashSeed('mystery-resolve-seed'),
      pendingInteraction: {
        kind: 'MYSTERY_CHOICE',
        playerId: 'crimson',
        nodeId: 'harbor_09',
        eventId: 'starlight_coffer',
      },
      players: {
        ...aiBase.players,
        crimson: { ...aiBase.players.crimson!, items: fullItems },
      },
    };
    const aiFull = executeCommand(
      aiFullState,
      {
        type: 'RESOLVE_MYSTERY_CHOICE',
        actorId: 'crimson',
        clientSeq: (aiFullState.lastSeqByPlayer.crimson ?? 0) + 1,
        choice: 'SAFE',
      },
      defaultConfig,
    );
    expect(isOk(aiFull)).toBe(true);
    if (isOk(aiFull)) {
      expect(aiFull.value.nextState.players.crimson?.cash).toBe(
        aiBase.players.crimson!.cash + 200 + 80,
      );
      expect(aiFull.value.nextState.pendingInteraction).toBeNull();
      expect(aiFull.value.nextState.rngState).toBe(hashSeed('mystery-resolve-seed'));
    }

    const allRelicsState = withHuman(makeState('mystery-relic-overflow'), {
      relics: [...ALL_RELIC_IDS],
    });
    const overflowSeed = findRiskSeed('starlight_coffer', true);
    const overflow = resolveMystery(
      allRelicsState,
      'starlight_coffer',
      'RISKY',
      overflowSeed,
    );
    expect(overflow.nextState.players.human?.relics).toHaveLength(ALL_RELIC_IDS.length);
    expect(overflow.nextState.players.human?.cash).toBe(1000 + 350);
    expect(overflow.nextState.players.human?.crystal).toBe(1 + 3 + 2);
    expect(overflow.nextState.rngState).toBe(
      nextFloat(hashSeed(overflowSeed)).nextState,
    );
  });

  it('rejects unknown events/choices and never produces negative cash on failed penalties', () => {
    const base = makeState('mystery-invalid');
    const badEventState: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      pendingInteraction: {
        kind: 'MYSTERY_CHOICE',
        playerId: 'human',
        nodeId: 'harbor_09',
        eventId: 'not_an_event' as EventId,
      },
    };
    const badEvent = run(badEventState, {
      type: 'RESOLVE_MYSTERY_CHOICE',
      actorId: 'human',
      choice: 'SAFE',
    });
    expect(badEvent.ok).toBe(false);
    if (!badEvent.ok) expect(badEvent.error.code).toBe('INVALID_COMMAND');

    const pendingGood: GameState = withPendingMystery(base, 'starlight_coffer');
    const badChoice = run(pendingGood, {
      type: 'RESOLVE_MYSTERY_CHOICE',
      actorId: 'human',
      choice: 'NOT_A_CHOICE' as MysteryOptionChoice,
    });
    expect(badChoice.ok).toBe(false);
    if (!badChoice.ok) expect(badChoice.error.code).toBe('INVALID_COMMAND');

    const poor = withHuman(base, { cash: 100 });
    const failState: GameState = {
      ...withPendingMystery(poor, 'starlight_coffer'),
      rngState: hashSeed(findRiskSeed('starlight_coffer', false)),
    };
    const failed = runOk(failState, {
      type: 'RESOLVE_MYSTERY_CHOICE',
      actorId: 'human',
      choice: 'RISKY',
    });
    expect(failed.nextState.players.human?.cash).toBe(0);
    expect(failed.nextState.pendingInteraction).toBeNull();
    expect(failed.events).toContainEqual({
      type: 'mystery:penalized',
      playerId: 'human',
      nodeId: 'harbor_09',
      goldLost: 100,
    });
  });
});
