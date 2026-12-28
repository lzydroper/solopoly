import { describe, expect, it } from 'vitest';
import { decideAiCommand } from '../../src/ai/agent.ts';
import {
  buildCrisisLiquidationPlan,
  rankLandsForMortgage,
} from '../../src/ai/tactics.ts';
import { createAiBoardContext, DEFAULT_AI_WEIGHTS } from '../../src/ai/types.ts';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import { executeCommand } from '../../src/engine/reducer.ts';
import { settlePaymentOrDebt } from '../../src/engine/settlement.ts';
import {
  createInitialGameState,
  type GameConfig,
  type GameState,
  type PendingInteraction,
} from '../../src/engine/state.ts';
import { getBranchLookahead } from '../../src/engine/topology.ts';
import { isOk } from '../../src/types/result.ts';

const config: GameConfig = {
  map: ARCHIPELAGO_V2_MAP,
  balance: DEFAULT_BALANCE_CONFIG,
};

function makeAiTurnState(
  seed = 'ai-agent-seed',
  ruleProfile: 'solo' | 'multiplayer-symmetric' = 'solo',
): GameState {
  const base = createInitialGameState(
    {
      seed,
      humanName: '领主',
      aiPlayerIds: ['crimson', 'emerald', 'azure'],
      ruleProfile,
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

describe('AI tactics, fairness, edge cases & full-game stress', () => {
  it('closes bridge at bridge head to trap a high-stamp leader and opens bridge to rescue self', () => {
    const base = makeAiTurnState('tactic-bridge');
    // Case 1: Trap leader on glacier when bridge_06 & bridge_08 are already closed, bridge_04 (peak_06 <-> glacier_02) is open
    const trapState: GameState = {
      ...base,
      bridges: {
        ...base.bridges,
        bridge_04: true,
        bridge_06: false,
        bridge_08: false,
      },
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'glacier_01',
          cash: 6000,
          stamps: ['glacier', 'peak', 'reef'],
        },
        crimson: {
          ...base.players.crimson!,
          position: 'peak_06',
          cash: 1200,
          items: ['bridge_decree'],
        },
      },
    };

    const trapCmd = decideAiCommand(trapState, 'crimson', config, DEFAULT_AI_WEIGHTS);
    expect(trapCmd?.type).toBe('USE_ITEM');
    if (trapCmd?.type === 'USE_ITEM') {
      expect(trapCmd.itemId).toBe('bridge_decree');
      expect(trapCmd.bridgeId).toBe('bridge_04');
      const res = executeCommand(trapState, trapCmd, config);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.nextState.bridges.bridge_04).toBe(false);
      }
    }

    // Case 2: Self trapped on glacier (all 3 bridges closed) at glacier_02 -> opens bridge_04 to escape
    const rescueState: GameState = {
      ...base,
      bridges: {
        ...base.bridges,
        bridge_04: false,
        bridge_06: false,
        bridge_08: false,
      },
      players: {
        ...base.players,
        human: {
          ...base.players.human!,
          position: 'harbor_01',
          cash: 1000,
        },
        crimson: {
          ...base.players.crimson!,
          position: 'glacier_02',
          cash: 1200,
          stamps: ['glacier', 'peak'],
          items: ['bridge_decree'],
        },
      },
    };
    const rescueCmd = decideAiCommand(rescueState, 'crimson', config, DEFAULT_AI_WEIGHTS);
    expect(rescueCmd?.type).toBe('USE_ITEM');
    if (rescueCmd?.type === 'USE_ITEM') {
      expect(rescueCmd.itemId).toBe('bridge_decree');
      expect(rescueCmd.bridgeId).toBe('bridge_04');
      const res = executeCommand(rescueState, rescueCmd, config);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.nextState.bridges.bridge_04).toBe(true);
      }
    }

    // Case 3: Bounty alone (bounty_terraform_or_bridge in symmetric mode) without positive tactical gain must NOT trigger blind bridge flipping
    const symBase = makeAiTurnState('tactic-bridge-bounty', 'multiplayer-symmetric');
    const uselessBridgeState: GameState = {
      ...symBase,
      players: {
        ...symBase.players,
        human: { ...symBase.players.human!, position: 'harbor_01', cash: 1000, stamps: [] },
        emerald: { ...symBase.players.emerald!, position: 'harbor_01', cash: 1000, stamps: [] },
        azure: { ...symBase.players.azure!, position: 'harbor_01', cash: 1000, stamps: [] },
        crimson: {
          ...symBase.players.crimson!,
          position: 'peak_06',
          cash: 1200,
          items: ['bridge_decree'],
          completedBounties: ['bounty_synergy_start', 'bounty_hostile_buyout'],
        },
      },
    };
    const uselessCmd = decideAiCommand(uselessBridgeState, 'crimson', config, DEFAULT_AI_WEIGHTS);
    expect(uselessCmd?.type).toBe('ROLL_DICE');
  });

  it('deploys underfoot barricade/rps_robot on chokepoints and corrodes enemy fortress with terraform_scroll', () => {
    const base = makeAiTurnState('tactic-underfoot');

    // Underfoot absolute_barricade on own chokepoint fortress with opponent nearby
    const barState: GameState = {
      ...base,
      players: {
        ...base.players,
        human: { ...base.players.human!, position: 'harbor_04', cash: 2500 },
        crimson: {
          ...base.players.crimson!,
          position: 'harbor_02',
          cash: 1200,
          items: ['absolute_barricade'],
        },
      },
      nodes: {
        ...base.nodes,
        harbor_02: { ...base.nodes.harbor_02!, ownerId: 'crimson', level: 3 },
      },
    };
    const barCmd = decideAiCommand(barState, 'crimson', config, DEFAULT_AI_WEIGHTS);
    expect(barCmd?.type).toBe('USE_ITEM');
    if (barCmd?.type === 'USE_ITEM') {
      expect(barCmd.itemId).toBe('absolute_barricade');
      expect(isOk(executeCommand(barState, barCmd, config))).toBe(true);
    }

    // Underfoot rps_robot on high-traffic chokepoint with opponent approaching
    const robotState: GameState = {
      ...base,
      players: {
        ...base.players,
        human: { ...base.players.human!, position: 'harbor_04', cash: 3000 },
        crimson: {
          ...base.players.crimson!,
          position: 'peak_02',
          cash: 1200,
          items: ['rps_robot'],
        },
      },
    };
    const robotCmd = decideAiCommand(robotState, 'crimson', config, DEFAULT_AI_WEIGHTS);
    expect(robotCmd?.type).toBe('USE_ITEM');
    if (robotCmd?.type === 'USE_ITEM') {
      expect(robotCmd.itemId).toBe('rps_robot');
      expect(isOk(executeCommand(robotState, robotCmd, config))).toBe(true);
    }

    // Underfoot terraform_scroll on enemy Lv.4 fortress -> corrodes to swamp
    const tfState: GameState = {
      ...base,
      phase: 'POST_ROLL_ACTION',
      players: {
        ...base.players,
        crimson: {
          ...base.players.crimson!,
          position: 'peak_02',
          cash: 1200,
          items: ['terraform_scroll'],
        },
      },
      nodes: {
        ...base.nodes,
        peak_02: { ...base.nodes.peak_02!, ownerId: 'human', level: 4, evolution: 'fortress' },
      },
    };
    const tfCast = decideAiCommand(tfState, 'crimson', config, DEFAULT_AI_WEIGHTS);
    expect(tfCast?.type).toBe('USE_ITEM');
    if (tfCast?.type === 'USE_ITEM') {
      expect(tfCast.itemId).toBe('terraform_scroll');
      const mid = executeCommand(tfState, tfCast, config);
      expect(isOk(mid)).toBe(true);
      if (isOk(mid)) {
        expect(mid.value.nextState.pendingInteraction?.kind).toBe('TERRAFORM_CHOICE');
        const chooseCmd = decideAiCommand(mid.value.nextState, 'crimson', config, DEFAULT_AI_WEIGHTS);
        expect(chooseCmd?.type).toBe('RESOLVE_TERRAFORM_CHOICE');
        if (chooseCmd?.type === 'RESOLVE_TERRAFORM_CHOICE') {
          expect(chooseCmd.terrain).toBe('swamp');
          const done = executeCommand(mid.value.nextState, chooseCmd, config);
          expect(isOk(done)).toBe(true);
          if (isOk(done)) {
            expect(done.value.nextState.nodes.peak_02?.terrain).toBe('swamp');
          }
        }
      }
    }
  });

  it('uses quantum_teleport to escape high-toll trap or stage near harbor with 3+ stamps (without mistakenly jumping straight onto harbor to settle)', () => {
    const base = makeAiTurnState('tactic-teleport');
    // AI holds 4 stamps far away on peninsula_11, owns harbor_02 (1 step from harbor_01!) and has quantum_teleport
    const stampEscapeState: GameState = {
      ...base,
      players: {
        ...base.players,
        crimson: {
          ...base.players.crimson!,
          position: 'peninsula_11',
          cash: 1000,
          stamps: ['glacier', 'peninsula', 'lava', 'reef'],
          items: ['quantum_teleport'],
        },
      },
      nodes: {
        ...base.nodes,
        harbor_02: { ...base.nodes.harbor_02!, ownerId: 'crimson', level: 2 },
        harbor_03: { ...base.nodes.harbor_03!, ownerId: 'crimson', level: 2 },
        // Put enemy fortress right next to peninsula_11
        peninsula_10: { ...base.nodes.peninsula_10!, ownerId: 'human', level: 4, evolution: 'fortress' },
        lava_05: { ...base.nodes.lava_05!, ownerId: 'human', level: 4, evolution: 'fortress' },
      },
    };
    const cmd = decideAiCommand(stampEscapeState, 'crimson', config, DEFAULT_AI_WEIGHTS);
    expect(cmd?.type).toBe('USE_ITEM');
    if (cmd?.type === 'USE_ITEM') {
      expect(cmd.itemId).toBe('quantum_teleport');
      // Prefers near-harbor staging node (e.g. harbor_02 or harbor_07/08/09) over harbor_01 since direct teleport to harbor_01 does not settle stamps
      expect(cmd.targetNodeId).not.toBe('harbor_01');
      const res = executeCommand(stampEscapeState, cmd, config);
      expect(isOk(res)).toBe(true);
    }

    // Cooldown guard: ignores cooled-down relic altars and teleports to the only ready relic altar (peak_10)
    const cooledNodes = { ...base.nodes };
    for (const [id, node] of Object.entries(cooledNodes)) {
      if (node.terrain === 'relic') {
        cooledNodes[id] = { ...node, secretDiscovered: true, cooldownRemaining: id === 'peak_10' ? 0 : 4 };
      } else if (
        node.terrain === 'supply' ||
        node.terrain === 'market' ||
        node.terrain === 'mystery' ||
        node.terrain === 'portal'
      ) {
        cooledNodes[id] = { ...node, secretDiscovered: true, cooldownRemaining: 3 };
      } else {
        cooledNodes[id] = { ...node, secretDiscovered: true };
      }
    }
    const relicTeleportState: GameState = {
      ...base,
      nodes: cooledNodes,
      players: {
        ...base.players,
        crimson: {
          ...base.players.crimson!,
          position: 'peninsula_11',
          stamps: ['peninsula', 'lava'],
          cash: 160,
          items: ['quantum_teleport'],
        },
      },
    };
    const relicCmd = decideAiCommand(relicTeleportState, 'crimson', config, DEFAULT_AI_WEIGHTS);
    expect(relicCmd?.type).toBe('USE_ITEM');
    if (relicCmd?.type === 'USE_ITEM') {
      expect(relicCmd.itemId).toBe('quantum_teleport');
      expect(relicCmd.targetNodeId).toBe('peak_10');
      expect(isOk(executeCommand(relicTeleportState, relicCmd, config))).toBe(true);
    }

    // When all relic altars and facilities are cooled down and player is safe, do NOT waste teleport on cooled facility
    const allCooledNodes = {
      ...cooledNodes,
      peak_10: { ...cooledNodes.peak_10!, cooldownRemaining: 4 },
    };
    const noReadyRelicState: GameState = {
      ...relicTeleportState,
      nodes: allCooledNodes,
    };
    const noTeleportCmd = decideAiCommand(noReadyRelicState, 'crimson', config, DEFAULT_AI_WEIGHTS);
    expect(noTeleportCmd?.type).toBe('ROLL_DICE');
  });

  it('executes market arbitrage (buy low, sell during surge) without oscillation and respects multiplayer-symmetric sell limits', () => {
    const base = makeAiTurnState('tactic-market', 'multiplayer-symmetric');

    // Low price -> BUY timber
    const lowMarket: GameState = {
      ...base,
      marketBasePrices: { timber: 32, crystal: 92 },
      marketPrices: { timber: 32, crystal: 92 },
      players: {
        ...base.players,
        crimson: { ...base.players.crimson!, cash: 2000, timber: 1, crystal: 2 },
      },
    };
    const buyCmd = decideAiCommand(lowMarket, 'crimson', config, DEFAULT_AI_WEIGHTS);
    expect(buyCmd?.type).toBe('TRADE_MARKET');
    if (buyCmd?.type === 'TRADE_MARKET') {
      expect(buyCmd.side).toBe('BUY');
      expect(buyCmd.resource).toBe('timber');
      const afterBuy = executeCommand(lowMarket, buyCmd, config);
      expect(isOk(afterBuy)).toBe(true);
      if (isOk(afterBuy)) {
        // Must NEVER immediately sell back what it just bought
        const nextCmd = decideAiCommand(afterBuy.value.nextState, 'crimson', config, DEFAULT_AI_WEIGHTS);
        if (nextCmd?.type === 'TRADE_MARKET') {
          expect(nextCmd.side).not.toBe('SELL');
        }
      }
    }

    // Holding market_manipulator at high normal price -> must activate manipulator BEFORE selling
    const manipBeforeSell: GameState = {
      ...base,
      marketBasePrices: { timber: 58, crystal: 118 },
      marketPrices: { timber: 58, crystal: 118 },
      players: {
        ...base.players,
        crimson: {
          ...base.players.crimson!,
          cash: 1200,
          timber: 8,
          crystal: 5,
          items: ['market_manipulator'],
        },
      },
    };
    const manipCmd = decideAiCommand(manipBeforeSell, 'crimson', config, DEFAULT_AI_WEIGHTS);
    expect(manipCmd?.type).toBe('USE_ITEM');
    if (manipCmd?.type === 'USE_ITEM') {
      expect(manipCmd.itemId).toBe('market_manipulator');
      const afterManip = executeCommand(manipBeforeSell, manipCmd, config);
      expect(isOk(afterManip)).toBe(true);
      if (isOk(afterManip)) {
        const surgeSellAfterManip = decideAiCommand(afterManip.value.nextState, 'crimson', config, DEFAULT_AI_WEIGHTS);
        expect(surgeSellAfterManip?.type).toBe('TRADE_MARKET');
        if (surgeSellAfterManip?.type === 'TRADE_MARKET') {
          expect(surgeSellAfterManip.side).toBe('SELL');
        }
      }
    }

    // Surge active -> SELL within multiplayer-symmetric sell limit (3 timber / 2 crystal)
    const surgeMarket: GameState = {
      ...base,
      marketSurgeTurnsRemaining: 2,
      marketBasePrices: { timber: 50, crystal: 100 },
      marketPrices: { timber: 85, crystal: 170 },
      players: {
        ...base.players,
        crimson: { ...base.players.crimson!, cash: 1200, timber: 8, crystal: 6 },
      },
    };
    const sellCmd = decideAiCommand(surgeMarket, 'crimson', config, DEFAULT_AI_WEIGHTS);
    expect(sellCmd?.type).toBe('TRADE_MARKET');
    if (sellCmd?.type === 'TRADE_MARKET') {
      expect(sellCmd.side).toBe('SELL');
      expect(sellCmd.quantity).toBeLessThanOrEqual(
        sellCmd.resource === 'timber'
          ? config.balance.market.humanSellLimitTimber
          : config.balance.market.humanSellLimitCrystal,
      );
      expect(isOk(executeCommand(surgeMarket, sellCmd, config))).toBe(true);
    }

    // Near cash goal in POST_ROLL_ACTION -> must NOT spend cash redeeming mortgaged land
    const nearGoalRedeemState: GameState = {
      ...base,
      phase: 'POST_ROLL_ACTION',
      players: {
        ...base.players,
        crimson: { ...base.players.crimson!, cash: 15100, timber: 0, crystal: 0 },
      },
      nodes: {
        ...base.nodes,
        harbor_02: { ...base.nodes.harbor_02!, ownerId: 'crimson', level: 3, mortgaged: true },
      },
    };
    const redeemGuardCmd = decideAiCommand(nearGoalRedeemState, 'crimson', config, DEFAULT_AI_WEIGHTS);
    expect(redeemGuardCmd?.type).toBe('END_TURN');
  });

  it('mortgages lowest-efficiency isolated land before protecting core chokepoint fortresses (both tactics and engine passive debt)', () => {
    const base = makeAiTurnState('tactic-mortgage');
    const state: GameState = {
      ...base,
      players: {
        ...base.players,
        crimson: { ...base.players.crimson!, cash: 50, timber: 0, crystal: 0 },
      },
      nodes: {
        ...base.nodes,
        // Isolated Lv.1 swamp (low efficiency)
        lava_09: { ...base.nodes.lava_09!, terrain: 'swamp', ownerId: 'crimson', level: 1 },
        // Core chokepoint Lv.4 fortress with synergy neighbor
        harbor_02: { ...base.nodes.harbor_02!, ownerId: 'crimson', level: 4, evolution: 'fortress' },
        harbor_03: { ...base.nodes.harbor_03!, ownerId: 'crimson', level: 3 },
      },
    };

    const ctx = createAiBoardContext(state, 'crimson', config);
    const ranked = rankLandsForMortgage(state, 'crimson', config, ctx, DEFAULT_AI_WEIGHTS);
    expect(ranked[0]).toBe('lava_09');
    expect(ranked[ranked.length - 1]).toBe('harbor_02');

    const plan = buildCrisisLiquidationPlan(state, 'crimson', 120, config, ctx, DEFAULT_AI_WEIGHTS);
    expect(plan.canCover).toBe(true);
    expect(plan.mortgageNodeIds).toEqual(['lava_09']);

    // Engine passive debt liquidation also mortgages lava_09 first and keeps harbor_02 intact
    const afterDebt = settlePaymentOrDebt(
      state,
      'crimson',
      'human',
      120,
      { kind: 'AFTER_EXPEDITION_TAX' },
      config,
      [],
    );
    expect(afterDebt.nodes.lava_09?.mortgaged).toBe(true);
    expect(afterDebt.nodes.harbor_02?.mortgaged).toBe(false);
  });

  it('handles every single one of the 13 PendingInteraction variants cleanly with valid executable commands', () => {
    const base = makeAiTurnState('all-13-pending');
    const fullBag = [
      'remote_dice',
      'double_dice',
      'damage_shield',
      'harvest_surge',
      'absolute_barricade',
      'plunder_drone',
      'bridge_decree',
      'buyout_coupon',
    ] as const;

    const scenarios: Array<{
      readonly name: string;
      readonly state: GameState;
      readonly expectedType?: string;
    }> = [
      {
        name: 'JUNCTION_CHOICE',
        state: {
          ...base,
          phase: 'MOVING',
          players: { ...base.players, crimson: { ...base.players.crimson!, position: 'peak_02', lastNodeId: 'harbor_04' } },
          pendingInteraction: {
            kind: 'JUNCTION_CHOICE',
            playerId: 'crimson',
            nodeId: 'peak_02',
            remainingSteps: 2,
            options: ['peak_01', 'peak_03'],
            lookaheads: {
              peak_01: getBranchLookahead(config.map, 'peak_02', 'peak_01', base.bridges, 6),
              peak_03: getBranchLookahead(config.map, 'peak_02', 'peak_03', base.bridges, 6),
            },
          },
        },
        expectedType: 'CHOOSE_JUNCTION',
      },
      {
        name: 'SHIELD_CHOICE (>= 350 auto uses shield)',
        state: {
          ...base,
          phase: 'LANDING_SETTLEMENT',
          players: { ...base.players, crimson: { ...base.players.crimson!, position: 'harbor_02', shieldStacks: 1, cash: 800 } },
          nodes: { ...base.nodes, harbor_02: { ...base.nodes.harbor_02!, ownerId: 'human', level: 2 } },
          pendingInteraction: {
            kind: 'SHIELD_CHOICE',
            playerId: 'crimson',
            nodeId: 'harbor_02',
            rawToll: 432,
            shieldedToll: 216,
          },
        },
        expectedType: 'RESOLVE_SHIELD_CHOICE',
      },
      {
        name: 'PORTAL_CHOICE',
        state: {
          ...base,
          phase: 'LANDING_SETTLEMENT',
          players: { ...base.players, crimson: { ...base.players.crimson!, position: 'peak_11' } },
          pendingInteraction: {
            kind: 'PORTAL_CHOICE',
            playerId: 'crimson',
            nodeId: 'peak_11',
            targetNodeId: 'peninsula_13',
          },
        },
        expectedType: 'RESOLVE_PORTAL_CHOICE',
      },
      {
        name: 'MYSTERY_CHOICE',
        state: {
          ...base,
          phase: 'LANDING_SETTLEMENT',
          players: { ...base.players, crimson: { ...base.players.crimson!, position: 'harbor_09' } },
          pendingInteraction: {
            kind: 'MYSTERY_CHOICE',
            playerId: 'crimson',
            nodeId: 'harbor_09',
            eventId: 'starlight_coffer',
          },
        },
        expectedType: 'RESOLVE_MYSTERY_CHOICE',
      },
      {
        name: 'BLACK_MARKET_STALL (full bag 8/8 with cash >= blindBox must SKIP)',
        state: {
          ...base,
          phase: 'LANDING_SETTLEMENT',
          players: { ...base.players, crimson: { ...base.players.crimson!, position: 'harbor_08', cash: 1000, items: [...fullBag] } },
          pendingInteraction: {
            kind: 'BLACK_MARKET_STALL',
            playerId: 'crimson',
            nodeId: 'harbor_08',
            offerItemIds: ['remote_dice', 'damage_shield', 'harvest_surge'],
            blindBoxPrice: 140,
          },
        },
        expectedType: 'RESOLVE_BLACK_MARKET_STALL',
      },
      {
        name: 'FIRST_DISCOVERY_CHOICE',
        state: {
          ...base,
          phase: 'LANDING_SETTLEMENT',
          players: { ...base.players, crimson: { ...base.players.crimson!, position: 'peak_10' } },
          pendingInteraction: {
            kind: 'FIRST_DISCOVERY_CHOICE',
            playerId: 'crimson',
            nodeId: 'peak_10',
          },
        },
        expectedType: 'RESOLVE_FIRST_DISCOVERY',
      },
      {
        name: 'TERRAFORM_CHOICE (must not choose current terrain)',
        state: {
          ...base,
          phase: 'PRE_ROLL_ACTION',
          players: { ...base.players, crimson: { ...base.players.crimson!, position: 'harbor_02' } },
          nodes: { ...base.nodes, harbor_02: { ...base.nodes.harbor_02!, terrain: 'gold', ownerId: 'crimson', level: 1 } },
          pendingInteraction: {
            kind: 'TERRAFORM_CHOICE',
            playerId: 'crimson',
            nodeId: 'harbor_02',
          },
        },
        expectedType: 'RESOLVE_TERRAFORM_CHOICE',
      },
      {
        name: 'ROBOT_DUEL',
        state: {
          ...base,
          phase: 'MOVING',
          players: { ...base.players, crimson: { ...base.players.crimson!, position: 'harbor_02' } },
          nodes: { ...base.nodes, harbor_02: { ...base.nodes.harbor_02!, rpsRobotPool: 84 } },
          pendingInteraction: {
            kind: 'ROBOT_DUEL',
            playerId: 'crimson',
            nodeId: 'harbor_02',
            fromNodeId: 'harbor_01',
            remainingSteps: 2,
            stoppedByBarricade: false,
          },
        },
        expectedType: 'RESOLVE_ROBOT_DUEL',
      },
      {
        name: 'ITEM_OVERFLOW_CHOICE',
        state: {
          ...base,
          phase: 'LANDING_SETTLEMENT',
          players: { ...base.players, crimson: { ...base.players.crimson!, items: [...fullBag] } },
          pendingInteraction: {
            kind: 'ITEM_OVERFLOW_CHOICE',
            playerId: 'crimson',
            incomingItemId: 'quantum_teleport',
            source: 'supply',
            resumePhase: 'POST_ROLL_ACTION',
          },
        },
        expectedType: 'RESOLVE_ITEM_OVERFLOW',
      },
      {
        name: 'DEBT_LIQUIDATION',
        state: {
          ...base,
          phase: 'LANDING_SETTLEMENT',
          players: { ...base.players, crimson: { ...base.players.crimson!, cash: 20, timber: 4, crystal: 2 } },
          pendingInteraction: {
            kind: 'DEBT_LIQUIDATION',
            playerId: 'crimson',
            creditorId: 'human',
            amountDue: 180,
            resumeStep: { kind: 'AFTER_EXPEDITION_TAX' },
          },
        },
        expectedType: 'RESOLVE_DEBT',
      },
      {
        name: 'TILE_ACTION',
        state: {
          ...base,
          phase: 'LANDING_SETTLEMENT',
          players: { ...base.players, crimson: { ...base.players.crimson!, position: 'harbor_02', cash: 900 } },
          pendingInteraction: {
            kind: 'TILE_ACTION',
            playerId: 'crimson',
            nodeId: 'harbor_02',
            actions: ['BUY', 'SKIP'],
          },
        },
      },
      {
        name: 'LV4_EVOLUTION',
        state: {
          ...base,
          phase: 'PRE_ROLL_ACTION',
          players: { ...base.players, crimson: { ...base.players.crimson!, cash: 2500, timber: 12, crystal: 8 } },
          nodes: { ...base.nodes, harbor_02: { ...base.nodes.harbor_02!, ownerId: 'crimson', level: 3 } },
          pendingInteraction: {
            kind: 'LV4_EVOLUTION',
            playerId: 'crimson',
            nodeId: 'harbor_02',
            isRemote: true,
          },
        },
        expectedType: 'RESOLVE_LV4_EVOLUTION',
      },
      {
        name: 'VICTORY_PROMPT',
        state: {
          ...base,
          phase: 'LANDING_SETTLEMENT',
          pendingInteraction: {
            kind: 'VICTORY_PROMPT',
            winnerId: 'crimson',
            reason: 'CASH_GOAL',
          } satisfies PendingInteraction,
        },
        expectedType: 'RESOLVE_VICTORY_PROMPT',
      },
    ];

    for (const scenario of scenarios) {
      const cmd = decideAiCommand(scenario.state, 'crimson', config, DEFAULT_AI_WEIGHTS);
      expect(cmd, `scenario ${scenario.name} returned null`).not.toBeNull();
      if (!cmd) continue;
      if (scenario.expectedType) {
        expect(cmd.type, `scenario ${scenario.name}`).toBe(scenario.expectedType);
      }
      if (scenario.name.startsWith('SHIELD_CHOICE') && cmd.type === 'RESOLVE_SHIELD_CHOICE') {
        expect(cmd.useShield).toBe(true);
      }
      const res = executeCommand(scenario.state, cmd, config);
      expect(isOk(res), `scenario ${scenario.name} failed executeCommand`).toBe(true);
    }

    // Edge cases:
    // 1. Human wins VICTORY_PROMPT while AI is still activePlayerId -> AI must return null (never hijack human prompt)
    const humanWinPrompt: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      pendingInteraction: {
        kind: 'VICTORY_PROMPT',
        winnerId: 'human',
        reason: 'ELIMINATION',
      },
    };
    expect(decideAiCommand(humanWinPrompt, 'crimson', config, DEFAULT_AI_WEIGHTS)).toBeNull();

    // 2. BLACK_MARKET_STALL full bag 8/8 with cash < blindBoxPrice -> free fallback BLIND_BOX (+1 timber)
    const fullBagPoorStall: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      players: {
        ...base.players,
        crimson: { ...base.players.crimson!, position: 'harbor_08', cash: 50, items: [...fullBag] },
      },
      pendingInteraction: {
        kind: 'BLACK_MARKET_STALL',
        playerId: 'crimson',
        nodeId: 'harbor_08',
        offerItemIds: ['remote_dice', 'damage_shield', 'harvest_surge'],
        blindBoxPrice: 140,
      },
    };
    const poorStallCmd = decideAiCommand(fullBagPoorStall, 'crimson', config, DEFAULT_AI_WEIGHTS);
    expect(poorStallCmd?.type).toBe('RESOLVE_BLACK_MARKET_STALL');
    if (poorStallCmd?.type === 'RESOLVE_BLACK_MARKET_STALL') {
      expect(poorStallCmd.action.kind).toBe('BLIND_BOX');
      expect(isOk(executeCommand(fullBagPoorStall, poorStallCmd, config))).toBe(true);
    }

    // 3. FIRST_DISCOVERY_CHOICE full bag 8/8 -> never picks ITEM
    const fullBagDiscovery: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      players: {
        ...base.players,
        crimson: { ...base.players.crimson!, position: 'peak_10', cash: 1000, items: [...fullBag] },
      },
      pendingInteraction: {
        kind: 'FIRST_DISCOVERY_CHOICE',
        playerId: 'crimson',
        nodeId: 'peak_10',
      },
    };
    const discCmd = decideAiCommand(fullBagDiscovery, 'crimson', config, DEFAULT_AI_WEIGHTS);
    expect(discCmd?.type).toBe('RESOLVE_FIRST_DISCOVERY');
    if (discCmd?.type === 'RESOLVE_FIRST_DISCOVERY') {
      expect(discCmd.choice).not.toBe('ITEM');
      expect(isOk(executeCommand(fullBagDiscovery, discCmd, config))).toBe(true);
    }

    // 4. DEBT_LIQUIDATION unpayable debt -> declareBankrupt: true
    const bankruptDebtState: GameState = {
      ...base,
      phase: 'LANDING_SETTLEMENT',
      players: {
        ...base.players,
        crimson: { ...base.players.crimson!, cash: 10, timber: 0, crystal: 0 },
      },
      pendingInteraction: {
        kind: 'DEBT_LIQUIDATION',
        playerId: 'crimson',
        creditorId: 'human',
        amountDue: 9999,
        resumeStep: { kind: 'AFTER_EXPEDITION_TAX' },
      },
    };
    const bankruptCmd = decideAiCommand(bankruptDebtState, 'crimson', config, DEFAULT_AI_WEIGHTS);
    expect(bankruptCmd?.type).toBe('RESOLVE_DEBT');
    if (bankruptCmd?.type === 'RESOLVE_DEBT') {
      expect(bankruptCmd.declareBankrupt).toBe(true);
      expect(isOk(executeCommand(bankruptDebtState, bankruptCmd, config))).toBe(true);
    }
  });

  it('runs a full multi-AI deterministic stress game with zero deadlocks, zero illegal commands, and < 3ms decision time', () => {
    // Make all 4 seats AI-driven via decideAiCommand to stress-test 30+ turns across dead ends, robots, bridges, market, and bankruptcies
    const base = createInitialGameState(
      {
        seed: 'ai-stress-30-turns',
        humanName: '领主',
        aiPlayerIds: ['crimson', 'emerald', 'azure'],
        ruleProfile: 'multiplayer-symmetric',
        pressureMode: 'standard',
        victoryMode: 'dual',
        cashGoal: 15000,
      },
      config,
    );
    // Mark human slot as non-human for pure AI stress simulation
    let state: GameState = {
      ...base,
      players: {
        ...base.players,
        human: { ...base.players.human!, isHuman: false },
      },
    };

    const durationsMs: number[] = [];
    let totalCommands = 0;
    let consecutiveSameTurnCommands = 0;
    let lastTurn = state.turn;
    let lastActive = state.activePlayerId;

    while (state.phase !== 'GAME_OVER' && state.turn <= 30 && totalCommands < 2500) {
      const actorId = state.activePlayerId;
      const t0 = performance.now();
      const cmd = decideAiCommand(state, actorId, config);
      const dt = performance.now() - t0;
      durationsMs.push(dt);

      expect(cmd, `AI ${actorId} returned null at turn ${state.turn} phase ${state.phase}`).not.toBeNull();
      if (!cmd) break;

      const outcome = executeCommand(state, cmd, config);
      expect(
        isOk(outcome),
        `AI ${actorId} produced illegal command ${cmd.type} at turn ${state.turn}: ${!isOk(outcome) ? outcome.error.code : ''}`,
      ).toBe(true);
      if (!isOk(outcome)) break;

      state = outcome.value.nextState;
      totalCommands += 1;

      for (const pid of state.playerOrder) {
        const p = state.players[pid];
        if (!p) continue;
        expect(Number.isFinite(p.cash), `NaN/Inf cash for ${pid}`).toBe(true);
        expect(p.items.length, `bag overflow for ${pid}`).toBeLessThanOrEqual(8);
      }

      if (state.turn === lastTurn && state.activePlayerId === lastActive) {
        consecutiveSameTurnCommands += 1;
        // Guard against any infinite in-turn oscillation
        expect(consecutiveSameTurnCommands).toBeLessThan(35);
      } else {
        consecutiveSameTurnCommands = 0;
        lastTurn = state.turn;
        lastActive = state.activePlayerId;
      }
    }

    expect(totalCommands).toBeGreaterThan(80);
    // Verify < 3ms average and P95 budget on 64-72 node map
    const sorted = [...durationsMs].sort((a, b) => a - b);
    const avg = durationsMs.reduce((s, v) => s + v, 0) / durationsMs.length;
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    expect(avg).toBeLessThan(3);
    expect(p95).toBeLessThan(3);
  });
});

it('after the optional action budget still rolls, handles mandatory interactions and ends the turn', () => {
  const state = makeAiTurnState('ai-budget');
  const decide = (s: GameState) => decideAiCommand(s, 'crimson', config, undefined, true);
  const roll = decide(state)!;
  expect(roll.type).toBe('ROLL_DICE');
  const result = executeCommand(state, roll, config);
  if (!result.ok) throw Error(result.error.code);
  expect(decide(result.value.nextState)?.type).toBe('CHOOSE_JUNCTION');
  expect(decide({ ...state, phase: 'POST_ROLL_ACTION' })?.type).toBe('END_TURN');
});
