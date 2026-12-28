import { createAiBoardContext } from '../../src/ai/types.ts';
import { GameCommandSchema } from '../../src/runtime/roomProtocol.ts';
import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG } from '../../src/config/balance.ts';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import { createInitialGameState, type GameState } from '../../src/engine/state.ts';
import { executeCommand, forfeitPlayerInState } from '../../src/engine/reducer.ts';
import { previewPlayerHarborSettlement, settleHarbor } from '../../src/engine/settlement.ts';
import { activeTide, advanceVoyage, commission, commissionEnd, contest, huntedLeader, tideSchedule } from '../../src/engine/voyage.ts';
import type { VoyageMode } from '../../src/config/voyage.ts';
import { closeRound, recordMoments } from '../../src/engine/logbook.ts';
import { resolveMapDefinition } from '../../src/engine/mapGenerator.ts';
import { extractBattleLogEntries } from '../../src/runtime/battleTicker.ts';
import { buildAdjacencyMap, getNeighbors, getForwardNeighbors, computeShortestPath } from '../../src/engine/topology.ts';
import { chartName, forecastRoute, plotCourse, type Junction } from '../../src/renderer/routePlan.ts';
import { GameStateSchema } from '../../src/storage/schemas.ts';

const config = { map: ARCHIPELAGO_V2_MAP, balance: DEFAULT_BALANCE_CONFIG };
function initial(voyage: VoyageMode = 'frontier') {
  return createInitialGameState({ voyage, seed: 'test', humanName: '领主', aiPlayerIds: ['crimson'],
    ruleProfile: 'solo', pressureMode: 'standard', victoryMode: 'dual', cashGoal: 15000 }, config);
}

describe('远征规则', () => {
  it('只有指定双章在扩展模式下兑换，结算、预估一致', () => {
    const s = initial();
    const pair: GameState = { ...s, players: { ...s.players, human: { ...s.players.human!, stamps: ['lava','glacier'] } } };
    const plain = previewPlayerHarborSettlement({ ...pair, options: initial('classic').options }, 'human', config);
    const preview = previewPlayerHarborSettlement(pair,'human',config);
    expect(preview.goldEarned).toBe(plain.goldEarned - 100);
    expect(preview.crystalEarned).toBe(plain.crystalEarned + 1);
    const paid = settleHarbor(pair,'human',config,[]).players.human!;
    expect(paid.cash).toBe(pair.players.human!.cash + preview.goldEarned);
    expect(paid.crystal).toBe(pair.players.human!.crystal + preview.crystalEarned);
    expect(previewPlayerHarborSettlement({ ...pair, turn: 7 }, 'human', config)).toEqual(plain);
  });

  it.each(['cash', 'timber', 'crystal'] as const)('委托偏好 %s 跟随玩家保存，AI 估值与实付一致', reward => {
    const s = initial();
    const pair: GameState = {
      ...s, players: { ...s.players, human: { ...s.players.human!, stamps: ['glacier', 'lava'] } },
    };
    const cmd = { type: 'SET_COMMISSION_REWARD', actorId: 'human', clientSeq: 1, reward } as const;
    const result = executeCommand(pair, GameCommandSchema.parse(cmd), config);
    if (!result.ok) throw Error(result.error.code);
    const saved = GameStateSchema.parse(result.value.nextState);
    const p = saved.players.human!;
    expect(p.commissionReward).toBe(reward);
    const preview = createAiBoardContext(saved, p.id, config).harborPreview;
    const paid = settleHarbor(saved, p.id, config, []).players.human!;
    expect([paid.cash - p.cash, paid.timber - p.timber, paid.crystal - p.crystal])
      .toEqual([preview.gold, preview.timber, preview.crystal]);
    expect(preview.gold).toBe(reward === 'cash' ? 180 : 80);
    expect(preview.timber).toBe(reward === 'timber' ? 3 : 0);
    expect(executeCommand(initial('classic'), cmd, config).ok).toBe(false);
    expect(executeCommand({ ...pair, phase: 'MOVING' }, cmd, config).ok).toBe(false);
    expect(executeCommand(pair, { ...cmd, actorId: 'crimson' }, config).ok).toBe(false);
    expect(GameCommandSchema.safeParse({ ...cmd, reward: 'invalid' }).success).toBe(false);
  });

  it('提前一轮预告，开放两轮后消失，永久桥保留，路径与存档一致', () => {
    const s = initial();
    expect(tideSchedule(5,'frontier')?.warning).toBe(true);
    expect(tideSchedule(4,'storm')?.warning).toBe(false);
    expect(activeTide(config.map,advanceVoyage(initial('classic'),config.map,6,[]).bridges)).toBeNull();
    const active = advanceVoyage({ ...s, turn: 5 }, config.map,6,[]);
    const { from, to } = activeTide(config.map,active.bridges)!;
    expect(commission(5)).toEqual([from.islandId, to.islandId]);
    expect(commissionEnd(5)).toBe(10);
    expect(commission(10)).toEqual(commission(5));
    expect(commission(11)).not.toEqual(commission(5));
    expect(getForwardNeighbors(config.map,from.id,null,active.bridges)).toContain(to.id);
    expect(computeShortestPath(config.map,from.id,to.id,active.bridges)).toEqual([from.id,to.id]);
    expect(GameStateSchema.safeParse({ ...s, turn: 6 }).success).toBe(false);
    expect(GameStateSchema.safeParse({ ...initial('classic'), bridges: active.bridges }).success).toBe(false);
    expect(createAiBoardContext(active, 'human', config).adjacency.get(from.id))
      .toEqual(getForwardNeighbors(config.map, from.id, null, active.bridges));
    expect(GameStateSchema.parse({ ...active, turn: 6 }).bridges).toEqual(active.bridges);
    expect(advanceVoyage({ ...active, turn: 7 },config.map,8,[]).bridges).toEqual(s.bridges);
  });

  it('轮末持有未抵押争夺地块才有奖励，结算轮记录现金', () => {
    const s = initial();
    const id = contest(config.map,3)!.id;
    for (const mortgaged of [false,true]) {
      const state: GameState = { ...s, phase:'POST_ROLL_ACTION', turn:3, activePlayerIndex:1, activePlayerId:'crimson',
        nodes:{ ...s.nodes,[id]:{ ...s.nodes[id]!, ownerId:'human',level:1,mortgaged } } };
      const result = executeCommand(state,{type:'END_TURN',actorId:'crimson',clientSeq:1},config);
      if (!result.ok) throw Error(result.error.code);
      const next = result.value.nextState;
      expect(next.players.human!.timber).toBe(s.players.human!.timber + (mortgaged ? 0 : 2));
      expect(next.logbook?.rounds[0]?.cash[0]).toBe(s.players.human!.cash);
    }
  });

  it('最后一席认输跨轮时记录争夺奖励，战况指向上一轮的目标地块', () => {
    const s = createInitialGameState({
      seed: 'last-seat', humanName: '领主', aiPlayerIds: ['crimson', 'astral'],
      voyage: 'frontier', ruleProfile: 'solo', pressureMode: 'standard',
      victoryMode: 'dual', cashGoal: 15000,
    }, config);
    const id = contest(config.map, 3)!.id;
    const before: GameState = {
      ...s, activePlayerId: 'astral', activePlayerIndex: 2, turn: 3,
      nodes: { ...s.nodes, [id]: { ...s.nodes[id]!, ownerId: 'human', level: 1 } },
    };
    const { nextState, events } = forfeitPlayerInState(before, 'astral', config)!;
    expect(nextState.turn).toBe(4);
    expect(nextState.logbook?.records.human?.contests).toBe(1);
    expect(nextState.players.human!.timber).toBe(before.players.human!.timber + 2);
    const entry = extractBattleLogEntries(before, nextState, events, config)
      .find(log => log.message.includes('守住争夺地'));
    expect(entry).toMatchObject({ turn: 3, focusNodeId: id });
  });

  it('潮汐预告、开通、关闭各记一次，轮内换人不重复', () => {
    let state = { ...initial('storm'), turn: 2 };
    const notices: string[] = [];
    for (let turn = 3; turn <= 6; turn++) {
      const next = { ...advanceVoyage(state, config.map, turn, []), turn };
      const logs = extractBattleLogEntries(state, next, [], config);
      for (const log of logs) {
        expect(log.focusNodeId).toBeDefined();
        notices.push(log.message.split(' · ')[0]!);
      }
      expect(extractBattleLogEntries(next, next, [], config)).toEqual([]);
      state = next;
    }
    expect(notices).toEqual(['潮汐航线下轮开通', '潮汐航线已开通', '潮汐航线已关闭']);
  });

  it('按强买前余额判定，领先者悬赏每轮仅一次', () => {
    const s = initial();
    const id = 'harbor_02';
    const state: GameState = { ...s, phase:'LANDING_SETTLEMENT',
      players:{human:{...s.players.human!,position:id,cash:5000,crystal:10},crimson:{...s.players.crimson!,cash:12000}},
      nodes:{...s.nodes,[id]:{...s.nodes[id]!,ownerId:'crimson',level:1}},
      pendingInteraction:{kind:'TILE_ACTION',playerId:'human',nodeId:id,actions:['HOSTILE_BUYOUT','SKIP']} };
    expect(huntedLeader(state)?.id).toBe('crimson');
    const res = executeCommand(state,{type:'HOSTILE_BUYOUT',actorId:'human',clientSeq:1,nodeId:id},config);
    if (!res.ok) throw Error(res.error.code);
    expect(res.value.nextState.players.human!.timber).toBe(s.players.human!.timber + 1);
    expect(huntedLeader(res.value.nextState)).toBeNull();
    expect(huntedLeader({ ...res.value.nextState,turn:2 })?.id).toBe('crimson');
  });

  it('纪念票记录峰值、次数及最近 120 轮，不修改先前快照', () => {
    let state = initial('classic');
    for (let turn=1;turn<=125;turn++) state = { ...state, turn:turn+1,logbook:closeRound({...state,turn}) };
    const after = recordMoments(state,126,[
      {type:'harbor:settled',playerId:'human',goldEarned:6000,timberEarned:3,crystalEarned:3,stamps:5},
      {type:'harbor:settled',playerId:'human',goldEarned:200,timberEarned:1,crystalEarned:0,stamps:1},
    ]);
    expect(state.logbook?.records.human).toBeUndefined();
    expect(after.logbook?.rounds).toHaveLength(120);
    expect(after.logbook?.records.human).toMatchObject({best:6000,bestTurn:126,full:1});
    expect(GameStateSchema.parse(after).logbook).toEqual(after.logbook);
  });
});

describe('航线预览', () => {
  const fork: Junction = { kind:'JUNCTION_CHOICE',playerId:'human',nodeId:'harbor_01',
    options:['harbor_02','harbor_06','harbor_07'],remainingSteps:2,lookaheads:{} };
  it.each(['archipelago_v2', 'twin_rings_v1', 'crescent_rift_v1', 'procedural'])(
    '%s 逐格寻路与整图索引在实体桥和潮汐航线变更后仍保序一致',
    mapId => {
      const map = resolveMapDefinition(mapId, 'sky-voyage-1');
      const state = initial('storm');
      const bridges = Object.fromEntries(map.bridges.map((b, i) => [b.id, i % 2 === 0]));
      for (const turn of [3, 4, 6, 8, 12, 16, 20]) {
        const next = advanceVoyage({ ...state, bridges, turn: turn - 1 }, map, turn, []);
        for (const all of [false, true]) {
          const graph = buildAdjacencyMap(map, next.bridges, all);
          const neighbors = map.nodes.map(node => getNeighbors(map, node.id, next.bridges, all));
          expect([...graph.values()]).toEqual(neighbors);
          expect(neighbors.every(list => list.length === new Set(list).size)).toBe(true);
        }
      }
    },
  );

  it('后续选择以虚线标出，断桥排除，方向遵循防回头', () => {
    const s = initial();
    const route = forecastRoute(config,s,fork,'harbor_02');
    expect(route.branches).toBe(true);
    expect(route.segments.filter(seg => seg.certain)).toHaveLength(1);
    expect(route.ends.has('reef_02')).toBe(true);
    const closed = { ...s,bridges:{ ...s.bridges, bridge_03:false } };
    expect(forecastRoute(config,closed,fork,'harbor_02').ends.has('reef_02')).toBe(false);
    const p = { ...s.players.human!, lastNodeId:'harbor_02' };
    expect(plotCourse(config,{...s, players:{...s.players,human:p}},'human','harbor_02')?.[1]).not.toBe('harbor_02');
  });
  it('遇机器人或敌方路障停止推演，本人路障放行，秘境不揭名', () => {
    const s = initial();
    const plan = (barricadeOwnerId: string|null,rpsRobotPool: number|null) => forecastRoute(config,
      { ...s,nodes:{...s.nodes,harbor_02:{...s.nodes.harbor_02!,barricadeOwnerId,rpsRobotPool}} },fork,'harbor_02');
    expect(plan(null,0).hints).toContain('机器人决斗');
    expect(plan(null,0).segments).toHaveLength(1);
    expect(plan('crimson',null).hints).toContain('路障拦停');
    expect(plan('human',null).branches).toBe(true);
    expect(chartName(s,config.map.nodes.find(n=>n.isSecret)!)).toBe('未勘探秘境');
  });
});
