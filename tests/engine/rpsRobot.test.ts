import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import { executeCommand } from '../../src/engine/reducer.ts';
import { hashSeed, nextInt } from '../../src/engine/rng.ts';
import { advanceMovement } from '../../src/engine/settlement.ts';
import {
  createInitialGameState,
  type GameConfig,
  type GameState,
} from '../../src/engine/state.ts';
import { GameStateSchema } from '../../src/storage/schemas.ts';
import { isOk } from '../../src/types/result.ts';

const config: GameConfig = {
  map: ARCHIPELAGO_V2_MAP,
  balance: DEFAULT_BALANCE_CONFIG,
};

function makeState(seed = 'rps-robot-seed'): GameState {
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

function findSeedForRolls(predicate: (challenger: number, robot: number) => boolean): number {
  for (let i = 1; i < 5000; i += 1) {
    const s0 = hashSeed(`robot-roll-${i}`);
    const r1 = nextInt(s0, 1, 6);
    const r2 = nextInt(r1.nextState, 1, 6);
    if (predicate(r1.value, r2.value)) {
      return s0;
    }
  }
  throw new Error('Could not find deterministic seed for robot duel rolls');
}

describe('Story 2.2 automatic RPS robot (deploy, pass/land, tie loss, reversal, ping-pong cap, debt resume)', () => {
  it('deploys underfoot with pool=0 and rejects second robot on same node', () => {
    const base = makeState('robot-deploy');
    const state: GameState = {
      ...base,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'glacier_02',
          items: ['rps_robot', 'rps_robot'],
        },
      },
    };

    const deployed = executeCommand(
      state,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 1, itemId: 'rps_robot' },
      config,
    );
    expect(isOk(deployed)).toBe(true);
    if (!isOk(deployed)) return;
    expect(deployed.value.nextState.nodes.glacier_02?.rpsRobotPool).toBe(0);
    expect(
      deployed.value.events.some((e) => e.type === 'robot:deployed' && e.nodeId === 'glacier_02'),
    ).toBe(true);

    const dup = executeCommand(
      deployed.value.nextState,
      { type: 'USE_ITEM', actorId: 'human', clientSeq: 2, itemId: 'rps_robot' },
      config,
    );
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error.code).toBe('ROBOT_ALREADY_EXISTS');
  });

  it('treats tie as robot win, charges 42 into pool, and reverses remaining steps (even for deployer)', () => {
    const tieRng = findSeedForRolls((c, r) => c === r);
    const base = makeState('robot-tie');
    // Move along linear corridor: peninsula_03 -> peninsula_04 (robot) -> peninsula_05
    const state: GameState = {
      ...base,
      rngState: tieRng,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'peninsula_03',
          lastNodeId: 'peninsula_02',
          cash: 500,
        },
      },
      nodes: {
        ...base.nodes,
        peninsula_04: { ...base.nodes.peninsula_04!, rpsRobotPool: 84 },
      },
    };

    const paused = advanceMovement(state, 'human', 2, config, []);
    expect(paused.pendingInteraction?.kind).toBe('ROBOT_DUEL');
    expect(paused.players.human?.position).toBe('peninsula_04');

    const resolved = executeCommand(
      paused,
      { type: 'RESOLVE_ROBOT_DUEL', actorId: 'human', clientSeq: 1 },
      config,
    );
    expect(isOk(resolved)).toBe(true);
    if (!isOk(resolved)) return;

    const duelEvt = resolved.value.events.find((e) => e.type === 'robot:duelResolved');
    expect(duelEvt?.type).toBe('robot:duelResolved');
    if (duelEvt?.type === 'robot:duelResolved') {
      expect(duelEvt.challengerRoll).toBe(duelEvt.robotRoll);
      expect(duelEvt.won).toBe(false);
      expect(duelEvt.reversed).toBe(true);
      expect(duelEvt.penaltyGold).toBe(42);
      expect(duelEvt.poolAfter).toBe(126);
    }

    // Reversed 1 remaining step back to peninsula_03
    expect(resolved.value.nextState.players.human?.position).toBe('peninsula_03');
    expect(resolved.value.nextState.players.human?.cash).toBe(500 - 42);
    expect(resolved.value.nextState.nodes.peninsula_04?.rpsRobotPool).toBe(126);
    expect(resolved.value.nextState.players.human?.robotReversalsThisMove).toBe(1);
  });

  it('destroys robot and awards full accumulated pool when challenger strictly beats robot', () => {
    const winRng = findSeedForRolls((c, r) => c > r);
    const base = makeState('robot-win');
    const state: GameState = {
      ...base,
      rngState: winRng,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'peninsula_03',
          lastNodeId: 'peninsula_02',
          cash: 500,
        },
      },
      nodes: {
        ...base.nodes,
        peninsula_04: { ...base.nodes.peninsula_04!, rpsRobotPool: 168 },
      },
    };

    const paused = advanceMovement(state, 'human', 1, config, []);
    expect(paused.pendingInteraction?.kind).toBe('ROBOT_DUEL');

    const resolved = executeCommand(
      paused,
      { type: 'RESOLVE_ROBOT_DUEL', actorId: 'human', clientSeq: 1 },
      config,
    );
    expect(isOk(resolved)).toBe(true);
    if (!isOk(resolved)) return;

    expect(resolved.value.nextState.nodes.peninsula_04?.rpsRobotPool).toBeNull();
    expect(resolved.value.nextState.players.human?.cash).toBe(500 + 168);
    expect(
      resolved.value.events.some((e) => e.type === 'robot:destroyed' && e.poolWon === 168),
    ).toBe(true);
  });

  it('enforces ping-pong cap of 2 reversals and forces stop on 3rd robot loss while still charging 42', () => {
    const lossRng = findSeedForRolls((c, r) => c <= r);
    const base = makeState('robot-pingpong');
    const state: GameState = {
      ...base,
      rngState: lossRng,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'peninsula_03',
          lastNodeId: 'peninsula_02',
          cash: 500,
          robotReversalsThisMove: 2, // Already reversed twice this move
        },
      },
      nodes: {
        ...base.nodes,
        peninsula_04: { ...base.nodes.peninsula_04!, rpsRobotPool: 42 },
      },
    };

    const paused = advanceMovement(state, 'human', 4, config, []);
    expect(paused.pendingInteraction?.kind).toBe('ROBOT_DUEL');

    const resolved = executeCommand(
      paused,
      { type: 'RESOLVE_ROBOT_DUEL', actorId: 'human', clientSeq: 1 },
      config,
    );
    expect(isOk(resolved)).toBe(true);
    if (!isOk(resolved)) return;

    const duelEvt = resolved.value.events.find((e) => e.type === 'robot:duelResolved');
    expect(duelEvt?.type).toBe('robot:duelResolved');
    if (duelEvt?.type === 'robot:duelResolved') {
      expect(duelEvt.won).toBe(false);
      expect(duelEvt.pingPongStopped).toBe(true);
      expect(duelEvt.reversed).toBe(false);
    }

    // Forced stop on peninsula_04 despite 3 remaining steps (unowned gold opens TILE_ACTION)
    expect(resolved.value.nextState.players.human?.position).toBe('peninsula_04');
    expect(resolved.value.nextState.players.human?.cash).toBe(500 - 42);
    expect(resolved.value.nextState.nodes.peninsula_04?.rpsRobotPool).toBe(84);
    expect(resolved.value.nextState.phase).toBe('LANDING_SETTLEMENT');
  });

  it('suspends into DEBT_LIQUIDATION with AFTER_ROBOT_DUEL when cash < 42 and resumes reversed remaining steps', () => {
    const lossRng = findSeedForRolls((c, r) => c <= r);
    const base = makeState('robot-debt');
    const state: GameState = {
      ...base,
      rngState: lossRng,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'peninsula_03',
          lastNodeId: 'peninsula_02',
          cash: 10,
          timber: 2, // worth 2 * 45 = 90 >= 42
        },
      },
      nodes: {
        ...base.nodes,
        peninsula_04: { ...base.nodes.peninsula_04!, rpsRobotPool: 0 },
      },
    };

    const paused = advanceMovement(state, 'human', 2, config, []);
    expect(paused.pendingInteraction?.kind).toBe('ROBOT_DUEL');

    const duel = executeCommand(
      paused,
      { type: 'RESOLVE_ROBOT_DUEL', actorId: 'human', clientSeq: 1 },
      config,
    );
    expect(isOk(duel)).toBe(true);
    if (!isOk(duel)) return;

    const pendingDebt = duel.value.nextState.pendingInteraction;
    expect(pendingDebt?.kind).toBe('DEBT_LIQUIDATION');
    if (pendingDebt?.kind !== 'DEBT_LIQUIDATION') return;
    expect(pendingDebt.amountDue).toBe(42);
    expect(pendingDebt.resumeStep.kind).toBe('AFTER_ROBOT_DUEL');
    if (pendingDebt.resumeStep.kind === 'AFTER_ROBOT_DUEL') {
      expect(pendingDebt.resumeStep.remainingSteps).toBe(1);
      expect(pendingDebt.resumeStep.reversedFromNodeId).toBe('peninsula_03');
    }

    // Pay debt by selling 1 timber (45) -> cash becomes 10 + 45 - 42 = 13, pool becomes 42, resumes 1 step back to peninsula_03
    const paid = executeCommand(
      duel.value.nextState,
      {
        type: 'RESOLVE_DEBT',
        actorId: 'human',
        clientSeq: 2,
        sellTimber: 1,
        sellCrystal: 0,
        mortgageNodeIds: [],
      },
      config,
    );
    expect(isOk(paid)).toBe(true);
    if (!isOk(paid)) return;

    expect(paid.value.nextState.nodes.peninsula_04?.rpsRobotPool).toBe(42);
    expect(paid.value.nextState.players.human?.position).toBe('peninsula_03');
    expect(paid.value.nextState.players.human?.cash).toBe(13);
  });

  it('resumes settleLanding after iron_defense barricade debt and advances turn on AI mid-move bankruptcy', () => {
    const base = makeState('barricade-debt-resume');
    // 1. Human with <220 cash hits enemy iron_defense barricade on unowned peninsula_04 -> debt -> after paying, still gets TILE_ACTION
    const humanState: GameState = {
      ...base,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'peninsula_03',
          lastNodeId: 'peninsula_02',
          cash: 50,
          timber: 5, // 5 * 45 = 225 -> 275 >= 220
        },
        crimson: {
          ...base.players.crimson!,
          talents: ['iron_defense'],
        },
      },
      nodes: {
        ...base.nodes,
        peninsula_04: { ...base.nodes.peninsula_04!, barricadeOwnerId: 'crimson' },
      },
    };
    const paused = advanceMovement(humanState, 'human', 2, config, []);
    expect(paused.pendingInteraction?.kind).toBe('DEBT_LIQUIDATION');
    if (paused.pendingInteraction?.kind === 'DEBT_LIQUIDATION') {
      expect(paused.pendingInteraction.resumeStep.kind).toBe('AFTER_BARRICADE_FINE');
    }
    const paid = executeCommand(
      paused,
      {
        type: 'RESOLVE_DEBT',
        actorId: 'human',
        clientSeq: 1,
        sellTimber: 4,
        sellCrystal: 0,
        mortgageNodeIds: [],
      },
      config,
    );
    expect(isOk(paid)).toBe(true);
    if (isOk(paid)) {
      expect(paid.value.nextState.pendingInteraction?.kind).toBe('TILE_ACTION');
      expect(paid.value.nextState.phase).toBe('LANDING_SETTLEMENT');
    }

    // 2. AI with 0 cash/assets hits enemy iron_defense barricade via remote_dice -> in 3-player game advances turn cleanly (no deadlock)
    const threePlayerBase = createInitialGameState(
      {
        seed: 'ai-3p-bankrupt',
        humanName: '领主',
        aiPlayerIds: ['crimson', 'emerald'],
        ruleProfile: 'solo',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
      },
      config,
    );
    const aiState: GameState = {
      ...threePlayerBase,
      activePlayerIndex: 1,
      activePlayerId: 'crimson',
      phase: 'PRE_ROLL_ACTION',
      players: {
        ...threePlayerBase.players,
        human: {
          ...threePlayerBase.players.human!,
          talents: ['iron_defense'],
        },
        crimson: {
          ...threePlayerBase.players.crimson!,
          position: 'peninsula_03',
          lastNodeId: 'peninsula_02',
          cash: 0,
          timber: 0,
          crystal: 0,
          items: ['remote_dice'],
        },
      },
      nodes: {
        ...threePlayerBase.nodes,
        peninsula_04: { ...threePlayerBase.nodes.peninsula_04!, barricadeOwnerId: 'human' },
      },
    };
    const aiMove = executeCommand(
      aiState,
      {
        type: 'USE_ITEM',
        actorId: 'crimson',
        clientSeq: 1,
        itemId: 'remote_dice',
        diceValue: 1,
      },
      config,
    );
    expect(isOk(aiMove)).toBe(true);
    if (isOk(aiMove)) {
      expect(aiMove.value.nextState.players.crimson?.bankrupt).toBe(true);
      expect(aiMove.value.nextState.activePlayerId).toBe('emerald');
      expect(aiMove.value.nextState.phase).toBe('PRE_ROLL_ACTION');
    }

    // 3. AFTER_ROBOT_DUEL with co-located enemy barricade still triggers barricade after paying robot debt
    const lossRng = findSeedForRolls((c, r) => c <= r);
    const comboState: GameState = {
      ...base,
      rngState: lossRng,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'peninsula_03',
          lastNodeId: 'peninsula_02',
          cash: 10,
          timber: 10, // enough to cover 42 robot + 220 iron_defense
        },
        crimson: {
          ...base.players.crimson!,
          talents: ['iron_defense'],
        },
      },
      nodes: {
        ...base.nodes,
        peninsula_04: {
          ...base.nodes.peninsula_04!,
          rpsRobotPool: 0,
          barricadeOwnerId: 'crimson',
        },
      },
    };
    const pausedCombo = advanceMovement(comboState, 'human', 3, config, []);
    expect(pausedCombo.pendingInteraction?.kind).toBe('ROBOT_DUEL');
    const duelCombo = executeCommand(
      pausedCombo,
      { type: 'RESOLVE_ROBOT_DUEL', actorId: 'human', clientSeq: 1 },
      config,
    );
    expect(isOk(duelCombo)).toBe(true);
    if (isOk(duelCombo)) {
      const debt = duelCombo.value.nextState.pendingInteraction;
      expect(debt?.kind).toBe('DEBT_LIQUIDATION');
      if (debt?.kind === 'DEBT_LIQUIDATION' && debt.resumeStep.kind === 'AFTER_ROBOT_DUEL') {
        expect(debt.resumeStep.stoppedByBarricade).toBe(true);
        expect(debt.resumeStep.remainingSteps).toBe(0);
      }
      // Pay 42 by selling 6 timber (270) -> cash = 10 + 270 - 42 = 238 >= 220 -> barricade fires immediately
      const paidCombo = executeCommand(
        duelCombo.value.nextState,
        {
          type: 'RESOLVE_DEBT',
          actorId: 'human',
          clientSeq: 2,
          sellTimber: 6,
          sellCrystal: 0,
          mortgageNodeIds: [],
        },
        config,
      );
      expect(isOk(paidCombo)).toBe(true);
      if (isOk(paidCombo)) {
        expect(paidCombo.value.nextState.nodes.peninsula_04?.rpsRobotPool).toBe(42);
        expect(paidCombo.value.nextState.nodes.peninsula_04?.barricadeOwnerId).toBeNull();
        expect(
          paidCombo.value.events.some((e) => e.type === 'barricade:fined' && e.amount === 220),
        ).toBe(true);
        expect(paidCombo.value.nextState.pendingInteraction?.kind).toBe('TILE_ACTION');
      }
    }

    // 4. Robot placed on harbor (start) with 3rd-reversal ping-pong stop triggers settleHarbor ONCE
    const harborRobotState: GameState = {
      ...base,
      rngState: lossRng,
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'harbor_02',
          lastNodeId: 'harbor_03',
          forcedNextNodeId: 'harbor_01',
          stamps: ['glacier'],
          robotReversalsThisMove: 2,
        },
      },
      nodes: {
        ...base.nodes,
        harbor_01: { ...base.nodes.harbor_01!, rpsRobotPool: 0 },
      },
    };
    const harborEvents: import('../../src/engine/events.ts').DomainEvent[] = [];
    const harborPaused = advanceMovement(harborRobotState, 'human', 3, config, harborEvents);
    expect(harborPaused.pendingInteraction?.kind).toBe('ROBOT_DUEL');
    expect(harborEvents.filter((e) => e.type === 'harbor:settled')).toHaveLength(0);
    const harborResolved = executeCommand(
      harborPaused,
      { type: 'RESOLVE_ROBOT_DUEL', actorId: 'human', clientSeq: 1 },
      config,
    );
    expect(isOk(harborResolved)).toBe(true);
    if (isOk(harborResolved)) {
      expect(harborResolved.value.events.filter((e) => e.type === 'harbor:settled')).toHaveLength(1);
    }

    // 5. AI resolves robot duel synchronously without pausing for ROBOT_DUEL
    const aiDuelState: GameState = {
      ...base,
      rngState: lossRng,
      players: {
        ...base.players,
        crimson: {
          ...base.players.crimson!,
          position: 'peninsula_03',
          lastNodeId: 'peninsula_02',
          cash: 500,
        },
      },
      nodes: {
        ...base.nodes,
        peninsula_04: { ...base.nodes.peninsula_04!, rpsRobotPool: 0 },
      },
    };
    const aiDuelEvents: import('../../src/engine/events.ts').DomainEvent[] = [];
    const afterAiDuel = advanceMovement(aiDuelState, 'crimson', 2, config, aiDuelEvents);
    expect(afterAiDuel.pendingInteraction?.kind).not.toBe('ROBOT_DUEL');
    expect(afterAiDuel.players.crimson?.position).toBe('peninsula_03');
    expect(aiDuelEvents.some((e) => e.type === 'robot:duelResolved' && e.playerId === 'crimson')).toBe(true);
    expect(afterAiDuel.nodes.peninsula_04?.rpsRobotPool).toBe(42);
  });
});

describe('传送落点的机器人交互', () => {
  it.each(['harbor_07', 'harbor_01'])('先决斗再结算 %s，存读档后保留落点语义', (nodeId) => {
    const base = makeState('warp-robot');
    const state: GameState = {
      ...base,
      rngState: findSeedForRolls((c, r) => c <= r),
      players: {
        ...base.players,
        human: { ...base.players.human!, cash: 10, position: 'harbor_02',
          stamps: ['glacier'], items: ['quantum_teleport'] },
      },
      nodes: { ...base.nodes, [nodeId]: { ...base.nodes[nodeId]!, rpsRobotPool: 84 } },
    };
    const warp = executeCommand(state, {
      type: 'USE_ITEM', itemId: 'quantum_teleport', actorId: 'human', clientSeq: 1, targetNodeId: nodeId,
    }, config);
    if (!warp.ok) throw Error(warp.error.code);
    expect(warp.value.nextState.pendingInteraction?.kind).toBe('ROBOT_DUEL');
    expect(warp.value.nextState.players.human?.cash).toBe(10);
    const duel = executeCommand(GameStateSchema.parse(warp.value.nextState), {
      type: 'RESOLVE_ROBOT_DUEL', actorId: 'human', clientSeq: 2,
    }, config);
    if (!duel.ok) throw Error(duel.error.code);
    expect(duel.value.nextState.pendingInteraction?.kind).toBe('DEBT_LIQUIDATION');
    const paid = executeCommand(GameStateSchema.parse(duel.value.nextState), {
      type: 'RESOLVE_DEBT', actorId: 'human', clientSeq: 3, sellTimber: 2, sellCrystal: 0,
      mortgageNodeIds: [],
    }, config);
    if (!paid.ok) throw Error(paid.error.code);
    const { nextState, events } = paid.value;
    expect(nextState.nodes[nodeId]?.rpsRobotPool).toBe(126);
    expect(nextState.players.human?.stamps).toEqual(['glacier']);
    expect(nextState.phase).toBe('POST_ROLL_ACTION');
    expect(events.some((e) => e.type === 'harbor:settled')).toBe(false);
    if (nodeId === 'harbor_01') {
      expect(events).toContainEqual(expect.objectContaining({ type: 'reward:granted', gold: 240 }));
    } else {
      expect(nextState.nodes[nodeId]?.cooldownRemaining).toBeGreaterThan(0);
    }
  });

  it('星门出口决斗后不再开启星门，AI 也必须比骰', () => {
    const base = makeState('portal-robot');
    const [a,b] = config.map.nodes.filter((n) => n.terrain === 'portal');
    if (!a || !b) throw Error('Missing portals');
    for (const actorId of ['human', 'crimson']) {
      const state: GameState = {
        ...base, phase: 'LANDING_SETTLEMENT', activePlayerId: actorId,
        activePlayerIndex: base.playerOrder.indexOf(actorId),
        rngState: findSeedForRolls((c, r) => c > r),
        players: { ...base.players, [actorId]: { ...base.players[actorId]!, position: a.id } },
        nodes: { ...base.nodes, [b.id]: { ...base.nodes[b.id]!, rpsRobotPool: 84 } },
        pendingInteraction: { kind: 'PORTAL_CHOICE', playerId: actorId, nodeId: a.id, targetNodeId: b.id },
      };
      const warp = executeCommand(state, {
        type: 'RESOLVE_PORTAL_CHOICE', actorId, clientSeq: 1, warp: true,
      }, config);
      if (!warp.ok) throw Error(warp.error.code);
      const result = actorId === 'human' ? executeCommand(warp.value.nextState, {
        type: 'RESOLVE_ROBOT_DUEL', actorId, clientSeq: 2,
      }, config) : warp;
      if (!result.ok) throw Error(result.error.code);
      expect(result.value.nextState.nodes[b.id]?.rpsRobotPool).toBeNull();
      expect(result.value.nextState.phase).toBe('POST_ROLL_ACTION');
      expect(result.value.nextState.pendingInteraction).toBeNull();
      expect(result.value.nextState.players[actorId]?.cash).toBe(state.players[actorId]!.cash + 84);
    }
  });
});
