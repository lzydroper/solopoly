import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { MAX_INVENTORY_SIZE, MAX_SHIELD_STACKS } from '../../src/config/constants.ts';
import { ARCHIPELAGO_V2_MAP, type MapDefinition } from '../../src/config/mapArchipelagoV2.ts';
import { calculateNodeToll, calculateNodeYield } from '../../src/engine/economy.ts';
import { computeTargetPreview, evaluateItemUsability } from '../../src/engine/items.ts';
import { executeCommand } from '../../src/engine/reducer.ts';
import {
  advanceMovement,
  FULL_INVENTORY_FALLBACK_GOLD,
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

function makeState(seed = 'story-2-2-items'): GameState {
  return createInitialGameState(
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
}

describe('Story 2.2 tactical items (all 12 items, target preview, overflow)', () => {
  it('supports remote_dice in PRE_ROLL_ACTION only and rejects invalid steps', () => {
    const base = makeState('remote-dice-seed');
    const state: GameState = {
      ...base,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'glacier_02',
          lastNodeId: 'peak_06',
          items: ['remote_dice'],
        },
      },
    };

    const badStep = executeCommand(
      state,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 1, itemId: 'remote_dice', diceValue: 7 },
      config,
    );
    expect(badStep.ok).toBe(false);
    if (!badStep.ok) expect(badStep.error.code).toBe('INVALID_COMMAND');

    const postRoll = executeCommand(
      { ...state, phase: 'POST_ROLL_ACTION' },
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 2, itemId: 'remote_dice', diceValue: 1 },
      config,
    );
    expect(postRoll.ok).toBe(false);
    if (!postRoll.ok) expect(postRoll.error.code).toBe('INVALID_PHASE');

    const okRes = executeCommand(
      state,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 3, itemId: 'remote_dice', diceValue: 1 },
      config,
    );
    expect(isOk(okRes)).toBe(true);
    if (isOk(okRes)) {
      expect(okRes.value.nextState.players.human?.items).toEqual([]);
      expect(
        okRes.value.events.some(
          (e) => e.type === 'dice:rolled' && e.total === 1 && e.values.length === 1,
        ),
      ).toBe(true);
    }
  });

  it('rolls 2d6 for double_dice and preserves +35 gold per step across junction pause', () => {
    const base = makeState('double-dice-seed');
    const state: GameState = {
      ...base,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'harbor_01',
          items: ['double_dice'],
        },
      },
    };

    const used = executeCommand(
      state,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 1, itemId: 'double_dice' },
      config,
    );
    expect(isOk(used)).toBe(true);
    if (!isOk(used)) return;

    const rollEvent = used.value.events.find((e) => e.type === 'dice:rolled');
    expect(rollEvent?.type).toBe('dice:rolled');
    if (rollEvent?.type === 'dice:rolled') {
      expect(rollEvent.values).toHaveLength(2);
      expect(rollEvent.total).toBeGreaterThanOrEqual(2);
      expect(rollEvent.total).toBeLessThanOrEqual(12);
    }

    // Harbor_01 is a junction; activeMoveStepGoldBonus must survive into CHOOSE_JUNCTION
    expect(used.value.nextState.pendingInteraction?.kind).toBe('JUNCTION_CHOICE');
    expect(used.value.nextState.players.human?.activeMoveStepGoldBonus).toBe(
      DEFAULT_BALANCE_CONFIG.doubleDiceStepGold,
    );

    if (used.value.nextState.pendingInteraction?.kind === 'JUNCTION_CHOICE') {
      const cashBefore = used.value.nextState.players.human!.cash;
      const opt = used.value.nextState.pendingInteraction.options[0]!;
      const chosen = executeCommand(
        used.value.nextState,
        { type: 'CHOOSE_JUNCTION', actorId: 'human', clientSeq: 2, nextNodeId: opt },
        config,
      );
      expect(isOk(chosen)).toBe(true);
      if (isOk(chosen)) {
        const stepsCount = chosen.value.events.filter((e) => e.type === 'token:stepped').length;
        expect(stepsCount).toBeGreaterThanOrEqual(1);
        const stepGoldEvents = chosen.value.events.filter(
          (e) => e.type === 'reward:granted' && e.gold === DEFAULT_BALANCE_CONFIG.doubleDiceStepGold,
        );
        expect(stepGoldEvents.length).toBeGreaterThanOrEqual(stepsCount);
        expect(chosen.value.nextState.players.human!.cash).toBeGreaterThanOrEqual(
          cashBefore + stepsCount * DEFAULT_BALANCE_CONFIG.doubleDiceStepGold,
        );
      }
    }
  });

  it('validates quantum_teleport targets, respects facility cooldowns, and skips harbor settlement', () => {
    const base = makeState('teleport-seed');
    const state: GameState = {
      ...base,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'harbor_02',
          stamps: ['glacier', 'peninsula'],
          items: ['quantum_teleport', 'quantum_teleport', 'quantum_teleport'],
        },
      },
      nodes: {
        ...base.nodes,
        harbor_04: { ...base.nodes.harbor_04!, ownerId: 'human', level: 1 },
        harbor_06: { ...base.nodes.harbor_06!, ownerId: 'crimson', level: 1 },
        harbor_07: { ...base.nodes.harbor_07!, cooldownRemaining: 2 },
      },
    };

    const preview = computeTargetPreview(state, 'human', 'quantum_teleport', config);
    expect(preview.harbor_01?.valid).toBe(true); // start
    expect(preview.harbor_04?.valid).toBe(true); // own land
    expect(preview.harbor_07?.valid).toBe(true); // facility
    expect(preview.harbor_02?.valid).toBe(false); // current node
    expect(preview.harbor_06?.valid).toBe(false); // enemy land

    // 1. Teleport to harbor: +240 gold +1 timber, NO stamp settlement
    const toHarbor = executeCommand(
      state,
      {
        type: 'USE_ITEM',
        actorId: 'human',
        clientSeq: 1,
        itemId: 'quantum_teleport',
        targetNodeId: 'harbor_01',
      },
      config,
    );
    expect(isOk(toHarbor)).toBe(true);
    if (!isOk(toHarbor)) return;
    expect(toHarbor.value.nextState.players.human?.position).toBe('harbor_01');
    expect(toHarbor.value.nextState.players.human?.stamps).toEqual(['glacier', 'peninsula']);
    expect(toHarbor.value.nextState.players.human?.cash).toBe(1000 + 240);
    expect(toHarbor.value.nextState.players.human?.timber).toBe(3 + 1);
    expect(toHarbor.value.events.some((e) => e.type === 'harbor:settled')).toBe(false);

    // 2. Teleport to supply on cooldown: skips reward, emits facility:cooldownSkipped
    const toCooldownSupply = executeCommand(
      toHarbor.value.nextState,
      {
        type: 'USE_ITEM',
        actorId: 'human',
        clientSeq: 2,
        itemId: 'quantum_teleport',
        targetNodeId: 'harbor_07',
      },
      config,
    );
    expect(isOk(toCooldownSupply)).toBe(true);
    if (!isOk(toCooldownSupply)) return;
    expect(
      toCooldownSupply.value.events.some((e) => e.type === 'facility:cooldownSkipped'),
    ).toBe(true);
    expect(toCooldownSupply.value.nextState.nodes.harbor_07?.cooldownRemaining).toBe(2);

    // 3. Teleport to ready supply: triggers reward (+1 timber, +1 item) and exact cooldown
    const timberBeforeSupply = toCooldownSupply.value.nextState.players.human!.timber;
    const itemsBeforeSupply = toCooldownSupply.value.nextState.players.human!.items.length;
    const toReadySupply = executeCommand(
      toCooldownSupply.value.nextState,
      {
        type: 'USE_ITEM',
        actorId: 'human',
        clientSeq: 3,
        itemId: 'quantum_teleport',
        targetNodeId: 'lava_11',
      },
      config,
    );
    expect(isOk(toReadySupply)).toBe(true);
    if (isOk(toReadySupply)) {
      expect(toReadySupply.value.nextState.nodes.lava_11?.cooldownRemaining).toBe(4);
      expect(toReadySupply.value.nextState.players.human?.timber).toBe(timberBeforeSupply + 1);
      // Consumed 1 quantum_teleport, gained 1 random item -> net length unchanged
      expect(toReadySupply.value.nextState.players.human?.items).toHaveLength(itemsBeforeSupply);
    }
  });

  it('places absolute_barricade underfoot, bypasses owner, stops enemy, and fines 220 with iron_defense', () => {
    const base = makeState('barricade-item-seed');
    const state: GameState = {
      ...base,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'peninsula_04',
          talents: ['iron_defense'],
          items: ['absolute_barricade', 'absolute_barricade'],
        },
        crimson: {
          ...base.players.crimson!,
          position: 'peninsula_03',
          lastNodeId: 'peninsula_02',
        },
      },
    };

    const placed = executeCommand(
      state,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 1, itemId: 'absolute_barricade' },
      config,
    );
    expect(isOk(placed)).toBe(true);
    if (!isOk(placed)) return;
    expect(placed.value.nextState.nodes.peninsula_04?.barricadeOwnerId).toBe('human');

    // Duplicate barricade on same node rejected
    const dup = executeCommand(
      placed.value.nextState,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 2, itemId: 'absolute_barricade' },
      config,
    );
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error.code).toBe('BARRICADE_ALREADY_EXISTS');

    // Owner passing through own barricade is NOT stopped and barricade remains intact
    const ownerPassState: GameState = {
      ...placed.value.nextState,
      players: {
        ...placed.value.nextState.players,
        human: {
          ...placed.value.nextState.players.human!,
          position: 'peninsula_03',
          lastNodeId: 'peninsula_02',
        },
      },
    };
    const ownerPassEvents: import('../../src/engine/events.ts').DomainEvent[] = [];
    const afterOwnerPass = advanceMovement(ownerPassState, 'human', 2, config, ownerPassEvents);
    expect(afterOwnerPass.players.human?.position).not.toBe('peninsula_04');
    expect(afterOwnerPass.nodes.peninsula_04?.barricadeOwnerId).toBe('human');
    expect(ownerPassEvents.some((e) => e.type === 'barricade:triggered')).toBe(false);

    // Enemy passing through is stopped and fined 220 by iron_defense
    const humanCashBefore = placed.value.nextState.players.human!.cash;
    const crimsonCashBefore = placed.value.nextState.players.crimson!.cash;
    const events: import('../../src/engine/events.ts').DomainEvent[] = [];
    const afterEnemy = advanceMovement(placed.value.nextState, 'crimson', 3, config, events);
    expect(afterEnemy.players.crimson?.position).toBe('peninsula_04');
    expect(afterEnemy.nodes.peninsula_04?.barricadeOwnerId).toBeNull();
    expect(events.some((e) => e.type === 'barricade:fined' && e.amount === 220)).toBe(true);
    expect(afterEnemy.players.crimson?.cash).toBe(crimsonCashBefore - 220);
    expect(afterEnemy.players.human?.cash).toBe(humanCashBefore + 220);
  });

  it('enforces bridgehead restriction on bridge_decree for both single and multi-bridge nodes', () => {
    const base = makeState('bridge-decree-seed');
    // harbor_01 has no bridges
    const nonHead: GameState = {
      ...base,
      players: {
        ...base.players,
        human: { ...base.players.human!, position: 'harbor_01', items: ['bridge_decree'] },
      },
    };
    const rej = executeCommand(
      nonHead,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 1, itemId: 'bridge_decree' },
      config,
    );
    expect(rej.ok).toBe(false);
    if (!rej.ok) expect(rej.error.code).toBe('NOT_BRIDGE_HEAD');

    // harbor_04 is bridgehead for bridge_01 (single bridge -> no targeting required)
    const singleHead: GameState = {
      ...base,
      players: {
        ...base.players,
        human: { ...base.players.human!, position: 'harbor_04', items: ['bridge_decree'] },
      },
    };
    const usabilitySingle = evaluateItemUsability(singleHead, 'human', 'bridge_decree', config);
    expect(usabilitySingle.usable).toBe(true);
    expect(usabilitySingle.requiresTargeting).toBe(false);

    const toggled = executeCommand(
      singleHead,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 2, itemId: 'bridge_decree' },
      config,
    );
    expect(isOk(toggled)).toBe(true);
    if (isOk(toggled)) {
      expect(toggled.value.nextState.bridges.bridge_01).toBe(false);
      expect(
        toggled.value.events.some(
          (e) => e.type === 'bridge:toggled' && e.bridgeId === 'bridge_01' && !e.isOpen,
        ),
      ).toBe(true);
    }

    // Multi-bridge node fixture -> requiresTargeting = true and computeTargetPreview highlights both
    const multiMap: MapDefinition = {
      ...ARCHIPELAGO_V2_MAP,
      bridges: [
        ...ARCHIPELAGO_V2_MAP.bridges,
        { id: 'bridge_extra', name: '临时测试桥', from: 'harbor_04', to: 'harbor_06', defaultOpen: false },
      ],
    };
    const multiConfig: GameConfig = { map: multiMap, balance: DEFAULT_BALANCE_CONFIG };
    const multiState = createInitialGameState(
      {
        seed: 'multi-bridge',
        humanName: '领主',
        aiPlayerIds: ['crimson'],
        ruleProfile: 'solo',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
      },
      multiConfig,
    );
    const readyMulti: GameState = {
      ...multiState,
      players: {
        ...multiState.players,
        human: { ...multiState.players.human!, position: 'harbor_04', items: ['bridge_decree'] },
      },
    };
    const usabilityMulti = evaluateItemUsability(readyMulti, 'human', 'bridge_decree', multiConfig);
    expect(usabilityMulti.requiresTargeting).toBe(true);
    const preview = computeTargetPreview(readyMulti, 'human', 'bridge_decree', multiConfig);
    expect(preview.peak_02?.valid).toBe(true);
    expect(preview.harbor_06?.valid).toBe(true);
    expect(preview.harbor_06?.bridgeId).toBe('bridge_extra');

    const toggleExtra = executeCommand(
      readyMulti,
      {
        type: 'USE_ITEM',
        actorId: 'human',
        clientSeq: 1,
        itemId: 'bridge_decree',
        targetNodeId: 'harbor_06',
      },
      multiConfig,
    );
    expect(isOk(toggleExtra)).toBe(true);
    if (isOk(toggleExtra)) {
      expect(toggleExtra.value.nextState.bridges.bridge_extra).toBe(true);
    }
  });

  it('enforces underfoot terraform_scroll rules and lowers swamp base toll to 55 while keeping owner/level', () => {
    const base = makeState('terraform-seed');
    // On start -> rejected
    const atStart: GameState = {
      ...base,
      players: {
        ...base.players,
        human: { ...base.players.human!, position: 'harbor_01', items: ['terraform_scroll'] },
      },
    };
    const rej = executeCommand(
      atStart,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 1, itemId: 'terraform_scroll' },
      config,
    );
    expect(rej.ok).toBe(false);
    if (!rej.ok) expect(rej.error.code).toBe('TERRAFORM_INVALID_NODE');

    // On enemy Lv.2 gold land -> opens TERRAFORM_CHOICE, corroding to swamp drops toll
    const atGold: GameState = {
      ...base,
      players: {
        ...base.players,
        human: { ...base.players.human!, position: 'harbor_04', items: ['terraform_scroll'] },
      },
      nodes: {
        ...base.nodes,
        harbor_04: { ...base.nodes.harbor_04!, ownerId: 'crimson', level: 2, evolution: null },
      },
    };
    const tollBefore = calculateNodeToll(atGold, 'harbor_04', 'human', config).total;
    const opened = executeCommand(
      atGold,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 2, itemId: 'terraform_scroll' },
      config,
    );
    expect(isOk(opened)).toBe(true);
    if (!isOk(opened)) return;
    expect(opened.value.nextState.pendingInteraction?.kind).toBe('TERRAFORM_CHOICE');

    const resolved = executeCommand(
      opened.value.nextState,
      { type: 'RESOLVE_TERRAFORM_CHOICE', actorId: 'human', clientSeq: 3, terrain: 'swamp' },
      config,
    );
    expect(isOk(resolved)).toBe(true);
    if (!isOk(resolved)) return;
    const mutated = resolved.value.nextState.nodes.harbor_04!;
    expect(mutated.terrain).toBe('swamp');
    expect(mutated.ownerId).toBe('crimson');
    expect(mutated.level).toBe(2);
    const tollAfter = calculateNodeToll(resolved.value.nextState, 'harbor_04', 'human', config).total;
    expect(tollAfter).toBeLessThan(tollBefore);
    expect(tollAfter).toBe(Math.round(55 * DEFAULT_BALANCE_CONFIG.tollLevelMultipliers[1]));
  });

  it('executes plunder_drone against richest opponent, respects shield block, and caps shields at 3 + blocks hazard', () => {
    const base = makeState('plunder-shield-seed');
    const state: GameState = {
      ...base,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          items: ['plunder_drone', 'damage_shield', 'damage_shield', 'damage_shield', 'damage_shield'],
        },
        crimson: { ...base.players.crimson!, cash: 2000, timber: 4, crystal: 3, shieldStacks: 0 },
        emerald: { ...base.players.emerald!, cash: 1200, timber: 5, crystal: 5, shieldStacks: 0 },
      },
    };

    // Plunder targets crimson (richest)
    const plundered = executeCommand(
      state,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 1, itemId: 'plunder_drone' },
      config,
    );
    expect(isOk(plundered)).toBe(true);
    if (!isOk(plundered)) return;
    expect(plundered.value.nextState.players.crimson?.cash).toBe(2000 - Math.floor(2000 * 0.18));
    expect(plundered.value.nextState.players.crimson?.timber).toBe(2);
    expect(plundered.value.nextState.players.crimson?.crystal).toBe(2);
    expect(plundered.value.nextState.players.human?.cash).toBe(1000 + Math.floor(2000 * 0.18));

    // Shield blocks plunder_drone completely
    const shieldedState: GameState = {
      ...state,
      players: {
        ...state.players,
        crimson: { ...state.players.crimson!, shieldStacks: 1 },
      },
    };
    const blocked = executeCommand(
      shieldedState,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 1, itemId: 'plunder_drone' },
      config,
    );
    expect(isOk(blocked)).toBe(true);
    if (isOk(blocked)) {
      expect(blocked.value.nextState.players.crimson?.shieldStacks).toBe(0);
      expect(blocked.value.nextState.players.crimson?.cash).toBe(2000);
      expect(blocked.value.events.some((e) => e.type === 'plunder:blockedByShield')).toBe(true);
    }

    // Shield stacks cap at 3
    let cur = plundered.value.nextState;
    for (let i = 1; i <= MAX_SHIELD_STACKS; i += 1) {
      const res = executeCommand(
        cur,
        { type: 'USE_ITEM', actorId: 'human', clientSeq: 1 + i, itemId: 'damage_shield' },
        config,
      );
      expect(isOk(res)).toBe(true);
      if (isOk(res)) cur = res.value.nextState;
    }
    expect(cur.players.human?.shieldStacks).toBe(MAX_SHIELD_STACKS);
    const overCap = executeCommand(
      cur,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 10, itemId: 'damage_shield' },
      config,
    );
    expect(overCap.ok).toBe(false);
    if (!overCap.ok) expect(overCap.error.code).toBe('SHIELD_MAX_STACKED');

    // Hazard automatically consumes 1 shield stack and negates penalty
    const atHazard: GameState = {
      ...cur,
      players: {
        ...cur.players,
        human: { ...cur.players.human!, position: 'glacier_11' },
      },
    };
    const cashBeforeHazard = atHazard.players.human!.cash;
    const hazardEvents: import('../../src/engine/events.ts').DomainEvent[] = [];
    const afterHazard = settleLanding(atHazard, 'human', config, hazardEvents);
    expect(afterHazard.players.human?.shieldStacks).toBe(MAX_SHIELD_STACKS - 1);
    expect(afterHazard.players.human?.cash).toBe(cashBeforeHazard);
    expect(hazardEvents.some((e) => e.type === 'hazard:blockedByShield')).toBe(true);
  });

  it('handles harvest_surge (with & without owned land), market_manipulator, buyout_coupon, and 8/8 overflow prompt', () => {
    const base = makeState('econ-items-seed');
    // Harvest surge fallback when no land owned
    const noLand: GameState = {
      ...base,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          items: ['harvest_surge', 'market_manipulator', 'buyout_coupon'],
        },
      },
    };
    const surgedFallback = executeCommand(
      noLand,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 1, itemId: 'harvest_surge' },
      config,
    );
    expect(isOk(surgedFallback)).toBe(true);
    if (!isOk(surgedFallback)) return;
    expect(surgedFallback.value.nextState.players.human?.cash).toBe(1000 + 320);
    expect(surgedFallback.value.nextState.players.human?.timber).toBe(3 + 2);
    expect(surgedFallback.value.nextState.players.human?.crystal).toBe(1 + 1);

    // Harvest surge with owned land -> 2x yield
    const withLand: GameState = {
      ...base,
      players: {
        ...base.players,
        human: { ...base.players.human!, items: ['harvest_surge'] },
      },
      nodes: {
        ...base.nodes,
        harbor_04: { ...base.nodes.harbor_04!, ownerId: 'human', level: 2 },
      },
    };
    const expectedYield = calculateNodeYield(withLand, 'harbor_04', config);
    const surgedOwned = executeCommand(
      withLand,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 1, itemId: 'harvest_surge' },
      config,
    );
    expect(isOk(surgedOwned)).toBe(true);
    if (isOk(surgedOwned)) {
      expect(surgedOwned.value.nextState.players.human?.cash).toBe(1000 + expectedYield.gold * 2);
    }

    // market_manipulator via USE_ITEM
    const manip = executeCommand(
      surgedFallback.value.nextState,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 2, itemId: 'market_manipulator' },
      config,
    );
    expect(isOk(manip)).toBe(true);
    if (isOk(manip)) {
      expect(manip.value.nextState.marketSurgeTurnsRemaining).toBe(3);
    }

    // buyout_coupon returns PASSIVE_ITEM_AUTO_APPLIED on manual USE_ITEM
    const couponManual = executeCommand(
      noLand,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 10, itemId: 'buyout_coupon' },
      config,
    );
    expect(couponManual.ok).toBe(false);
    if (!couponManual.ok) expect(couponManual.error.code).toBe('PASSIVE_ITEM_AUTO_APPLIED');

    // 8/8 overflow prompt on supply landing -> replace slot OR discard for +80
    const fullBag = Array.from({ length: MAX_INVENTORY_SIZE }, () => 'remote_dice' as const);
    const atSupply: GameState = {
      ...base,
      players: {
        ...base.players,
        human: { ...base.players.human!, position: 'harbor_07', items: fullBag },
      },
    };
    const prompted = settleLanding(atSupply, 'human', config, []);
    expect(prompted.pendingInteraction?.kind).toBe('ITEM_OVERFLOW_CHOICE');
    if (prompted.pendingInteraction?.kind === 'ITEM_OVERFLOW_CHOICE') {
      const incoming = prompted.pendingInteraction.incomingItemId;
      const replaced = executeCommand(
        prompted,
        { type: 'RESOLVE_ITEM_OVERFLOW', actorId: 'human', clientSeq: 1, replaceIndex: 0 },
        config,
      );
      expect(isOk(replaced)).toBe(true);
      if (isOk(replaced)) {
        expect(replaced.value.nextState.players.human?.items[0]).toBe(incoming);
        expect(replaced.value.nextState.pendingInteraction).toBeNull();
      }

      const discarded = executeCommand(
        prompted,
        { type: 'RESOLVE_ITEM_OVERFLOW', actorId: 'human', clientSeq: 2, replaceIndex: null },
        config,
      );
      expect(isOk(discarded)).toBe(true);
      if (isOk(discarded)) {
        expect(discarded.value.nextState.players.human?.cash).toBe(
          prompted.players.human!.cash + FULL_INVENTORY_FALLBACK_GOLD,
        );
      }
    }

    // Harbor landing vs pass-through full-bag overflow behavior
    const atHarborFull: GameState = {
      ...base,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'harbor_01',
          stamps: ['glacier', 'peninsula', 'lava', 'reef'],
          items: fullBag,
        },
      },
    };
    const harborLanded = settleLanding(atHarborFull, 'human', config, []);
    expect(harborLanded.pendingInteraction?.kind).toBe('ITEM_OVERFLOW_CHOICE');
    expect(harborLanded.phase).toBe('LANDING_SETTLEMENT');
    if (harborLanded.pendingInteraction?.kind === 'ITEM_OVERFLOW_CHOICE') {
      expect(harborLanded.pendingInteraction.source).toBe('harbor');
    }

    // Pass-through harbor with remaining steps falls back to +80 without pausing
    const passHarborState: GameState = {
      ...base,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'harbor_02',
          lastNodeId: 'harbor_03',
          forcedNextNodeId: 'harbor_01',
          stamps: ['glacier', 'peninsula', 'lava', 'reef'],
          items: fullBag,
        },
      },
    };
    const passHarborEvents: import('../../src/engine/events.ts').DomainEvent[] = [];
    const afterPassHarbor = advanceMovement(passHarborState, 'human', 2, config, passHarborEvents);
    expect(afterPassHarbor.pendingInteraction?.kind).not.toBe('ITEM_OVERFLOW_CHOICE');
    expect(
      passHarborEvents.some(
        (e) => e.type === 'reward:granted' && e.gold === FULL_INVENTORY_FALLBACK_GOLD,
      ),
    ).toBe(true);

    // FIRST_DISCOVERY_CHOICE -> ITEM with 8/8 full bag -> ITEM_OVERFLOW_CHOICE -> resumes settleLanding (BLACK_MARKET_STALL)
    const secretNode = config.map.nodes.find((n) => n.isSecret && n.terrain === 'market')!;
    const firstDiscFull: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      pendingInteraction: {
        kind: 'FIRST_DISCOVERY_CHOICE',
        playerId: 'human',
        nodeId: secretNode.id,
      },
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: secretNode.id,
          items: fullBag,
        },
      },
    };
    const chooseItem = executeCommand(
      firstDiscFull,
      { type: 'RESOLVE_FIRST_DISCOVERY', actorId: 'human', clientSeq: 1, choice: 'ITEM' },
      config,
    );
    expect(isOk(chooseItem)).toBe(true);
    if (isOk(chooseItem)) {
      expect(chooseItem.value.nextState.pendingInteraction?.kind).toBe('ITEM_OVERFLOW_CHOICE');
      if (chooseItem.value.nextState.pendingInteraction?.kind === 'ITEM_OVERFLOW_CHOICE') {
        expect(chooseItem.value.nextState.pendingInteraction.source).toBe('first_discovery');
      }
      const afterOverflow = executeCommand(
        chooseItem.value.nextState,
        { type: 'RESOLVE_ITEM_OVERFLOW', actorId: 'human', clientSeq: 2, replaceIndex: null },
        config,
      );
      expect(isOk(afterOverflow)).toBe(true);
      if (isOk(afterOverflow)) {
        // Resumed settleLanding on unowned secret node -> TILE_ACTION or facility
        expect(afterOverflow.value.nextState.players.human?.cash).toBe(
          firstDiscFull.players.human!.cash + FULL_INVENTORY_FALLBACK_GOLD,
        );
        expect(afterOverflow.value.nextState.pendingInteraction?.kind).not.toBe('ITEM_OVERFLOW_CHOICE');
      }
    }

    // terraform_scroll rejects portal, checkpoint, facility, and same-terrain choice
    const portalNode = config.map.nodes.find((n) => n.terrain === 'portal')!;
    const checkpointNode = config.map.nodes.find((n) => n.terrain === 'checkpoint')!;
    for (const forbiddenId of [portalNode.id, checkpointNode.id, 'harbor_07']) {
      const forbiddenState: GameState = {
        ...base,
        players: {
          ...base.players,
          human: { ...base.players.human!, position: forbiddenId, items: ['terraform_scroll'] },
        },
      };
      const res = executeCommand(
        forbiddenState,
        { type: 'USE_ITEM', actorId: 'human', clientSeq: 1, itemId: 'terraform_scroll' },
        config,
      );
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe('TERRAFORM_INVALID_NODE');
    }
    const sameTerrainState: GameState = {
      ...base,
      pendingInteraction: { kind: 'TERRAFORM_CHOICE', playerId: 'human', nodeId: 'harbor_02' },
    };
    const sameRes = executeCommand(
      sameTerrainState,
      {
        type: 'RESOLVE_TERRAFORM_CHOICE',
        actorId: 'human',
        clientSeq: 1,
        terrain: base.nodes.harbor_02!.terrain as 'gold' | 'timber' | 'crystal' | 'swamp',
      },
      config,
    );
    expect(sameRes.ok).toBe(false);
    if (!sameRes.ok) expect(sameRes.error.code).toBe('INVALID_COMMAND');
  });
});
