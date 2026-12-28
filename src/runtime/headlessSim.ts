import { decideAiCommand } from '../ai/agent.ts';
import { getAiDisplayName, selectAiProfiles } from '../config/aiProfiles.ts';
import {
  resolveBalanceConfig,
  type BalanceConfigOverride,
} from '../config/balance.ts';
import { ISLAND_DEFINITIONS } from '../config/entities.ts';
import type { VoyageMode } from '../config/voyage.ts';
import { activeTide } from '../engine/voyage.ts';
import type { MapDefinition } from '../config/mapArchipelagoV2.ts';
import {
  DEFAULT_MAP_ID,
  resolveEffectiveProceduralSeed,
  type MapId,
} from '../config/mapRegistry.ts';
import type { GameCommand } from '../engine/commands.ts';
import type { DomainEvent } from '../engine/events.ts';
import { resolveMapDefinition } from '../engine/mapGenerator.ts';
import { executeCommand } from '../engine/reducer.ts';
import {
  createInitialGameState,
  type GameConfig,
  type GameState,
} from '../engine/state.ts';
import type {
  CashGoalPreset,
  IslandId,
  NodeId,
  PlayerId,
  PressureMode,
  RuleProfile,
  VictoryMode,
} from '../types/ids.ts';

const ALL_ISLAND_IDS: readonly IslandId[] = [
  'harbor',
  'glacier',
  'peninsula',
  'lava',
  'reef',
  'peak',
];

export interface HeadlessSimOptions {
  readonly voyage?: VoyageMode;
  readonly games: number;
  readonly aiCount: number;
  readonly seedPrefix?: string;
  readonly pressureMode?: PressureMode;
  readonly victoryMode?: VictoryMode;
  readonly cashGoal?: CashGoalPreset;
  readonly ruleProfile?: RuleProfile;
  readonly maxTurns?: number;
  readonly maxStepsPerGame?: number;
  readonly balanceOverride?: BalanceConfigOverride;
  readonly mapId?: MapId;
  readonly mapSeed?: string;
  readonly map?: MapDefinition;
}

export interface IslandHeatmapStat {
  readonly islandId: IslandId;
  readonly name: string;
  readonly visits: number;
  readonly visitShare: number;
  readonly acquisitions: number;
  readonly acquisitionShare: number;
}

export interface PlayerSimStat {
  readonly playerId: PlayerId;
  readonly name: string;
  readonly isHumanProxy: boolean;
  readonly games: number;
  readonly wins: number;
  readonly winRate: number;
  readonly bankruptcies: number;
  readonly bankruptcyRate: number;
  readonly avgEndCash: number;
}

export interface RpsRobotSimStat {
  readonly deployedCount: number;
  readonly duelCount: number;
  readonly challengerWinCount: number;
  readonly challengerLossCount: number;
  readonly reversalCount: number;
  readonly pingPongStoppedCount: number;
  readonly destroyedCount: number;
  readonly totalPoolWon: number;
  readonly avgPoolWon: number;
  readonly maxPoolWon: number;
}

export interface GddTargetCheck {
  readonly id: string;
  readonly label: string;
  readonly target: string;
  readonly actual: string;
  readonly passed: boolean;
}

export interface HeadlessSimReport {
  readonly options: {
    readonly voyage: VoyageMode;
    readonly games: number;
    readonly aiCount: number;
    readonly seedPrefix: string;
    readonly pressureMode: PressureMode;
    readonly victoryMode: VictoryMode;
    readonly cashGoal: CashGoalPreset;
    readonly ruleProfile: RuleProfile;
    readonly maxTurns: number;
    readonly mapId: string;
    readonly mapName: string;
    readonly mapSeed?: string;
  };
  readonly voyage: {
    readonly commissions: number;
    readonly contests: number;
    readonly hunts: number;
    readonly crossings: number;
  };
  readonly stability: {
    readonly totalGames: number;
    readonly completedGames: number;
    readonly timedOutGames: number;
    readonly nanViolations: number;
    readonly uncaughtExceptions: number;
    readonly firstExceptionMessage?: string;
    readonly rejectedCommands: number;
    readonly firstRejectedCommand?: string;
    readonly totalElapsedMs: number;
    readonly avgGameMs: number;
  };
  readonly pacing: {
    readonly avgTurns: number;
    readonly medianTurns: number;
    readonly p10Turns: number;
    readonly p90Turns: number;
    readonly sweetSpot25To45Count: number;
    readonly sweetSpot25To45Rate: number;
    readonly victoryReasons: {
      readonly CASH_GOAL: number;
      readonly ELIMINATION: number;
      readonly TIMEOUT: number;
    };
  };
  readonly settlements: {
    readonly totalEffectiveSettlements: number;
    readonly avgEffectiveSettlementsPerGame: number;
    readonly gamesWithThreePlusStamps: number;
    readonly gamesWithThreePlusStampsRate: number;
    readonly stampTierCounts: Readonly<Record<number, number>>;
  };
  readonly islands: readonly IslandHeatmapStat[];
  readonly economy: {
    readonly peakSingleStepToll: number;
    readonly avgGamePeakToll: number;
    readonly shieldTriggerCount: number;
    readonly avgTaxCollectedPerGame: number;
    readonly vaultMaxTierCounts: Readonly<Record<number, number>>;
    readonly vaultMaxTierRates: Readonly<Record<number, number>>;
    readonly vaultReachedTierCounts: Readonly<Record<number, number>>;
    readonly vaultReachedTierRates: Readonly<Record<number, number>>;
  };
  readonly rpsRobot: RpsRobotSimStat;
  readonly players: {
    readonly avgBankruptAisPerGame: number;
    readonly byPlayer: readonly PlayerSimStat[];
  };
  readonly gddChecks: readonly GddTargetCheck[];
}

function hasInvalidNumbers(state: GameState): boolean {
  if (
    !Number.isFinite(state.turn) ||
    state.turn < 1 ||
    !Number.isFinite(state.rngState) ||
    !Number.isFinite(state.marketPrices.timber) ||
    state.marketPrices.timber <= 0 ||
    !Number.isFinite(state.marketPrices.crystal) ||
    state.marketPrices.crystal <= 0
  ) {
    return true;
  }
  for (const pid of state.playerOrder) {
    const p = state.players[pid];
    if (!p) return true;
    if (
      !Number.isFinite(p.cash) ||
      p.cash < 0 ||
      !Number.isFinite(p.timber) ||
      p.timber < 0 ||
      !Number.isFinite(p.crystal) ||
      p.crystal < 0 ||
      !Number.isFinite(p.cumulativeSettledGold) ||
      p.cumulativeSettledGold < 0
    ) {
      return true;
    }
  }
  for (const node of Object.values(state.nodes)) {
    if (
      node.rpsRobotPool !== null &&
      (!Number.isFinite(node.rpsRobotPool) || node.rpsRobotPool < 0)
    ) {
      return true;
    }
  }
  return false;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx] ?? 0;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function runHeadlessSimulation(rawOptions: HeadlessSimOptions): HeadlessSimReport {
  const games = Math.max(1, Math.trunc(rawOptions.games));
  const aiCount = Math.max(1, Math.min(5, Math.trunc(rawOptions.aiCount)));
  const seedPrefix = rawOptions.seedPrefix ?? 'sim-v1';
  const pressureMode: PressureMode = rawOptions.pressureMode ?? 'standard';
  const victoryMode: VictoryMode = rawOptions.victoryMode ?? 'dual';
  const balance = resolveBalanceConfig(rawOptions.balanceOverride);
  const cashGoal: CashGoalPreset = rawOptions.cashGoal ?? balance.defaultCashGoal;
  const ruleProfile: RuleProfile = rawOptions.ruleProfile ?? 'solo';
  const maxTurns = Math.max(20, Math.trunc(rawOptions.maxTurns ?? 120));
  const maxStepsPerGame = Math.max(200, Math.trunc(rawOptions.maxStepsPerGame ?? 4000));

  const mapId: MapId = rawOptions.mapId ?? DEFAULT_MAP_ID;
  const mapSeed =
    mapId === 'procedural' ? resolveEffectiveProceduralSeed(rawOptions.mapSeed) : undefined;
  const resolvedMap = rawOptions.map ?? resolveMapDefinition(mapId, mapSeed);

  const config: GameConfig = {
    map: resolvedMap,
    balance,
  };

  const nodeToIsland = new Map<NodeId, IslandId>();
  for (const node of config.map.nodes) {
    nodeToIsland.set(node.id, node.islandId);
  }

  const aiIds = selectAiProfiles(aiCount);

  let completedGames = 0;
  let timedOutGames = 0;
  let nanViolations = 0;
  let uncaughtExceptions = 0;
  let firstExceptionMessage: string | undefined;
  let rejectedCommands = 0;
  let firstRejectedCommand: string | undefined;
  let settledGames = 0;

  const turnList: number[] = [];
  let sweetSpot25To45Count = 0;
  const victoryReasons = { CASH_GOAL: 0, ELIMINATION: 0, TIMEOUT: 0 };

  let totalEffectiveSettlements = 0;
  let gamesWithThreePlusStamps = 0;
  const stampTierCounts: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };

  const islandVisits: Record<IslandId, number> = {
    harbor: 0,
    glacier: 0,
    peninsula: 0,
    lava: 0,
    reef: 0,
    peak: 0,
  };
  const islandAcquisitions: Record<IslandId, number> = {
    harbor: 0,
    glacier: 0,
    peninsula: 0,
    lava: 0,
    reef: 0,
    peak: 0,
  };

  let peakSingleStepToll = 0;
  let sumGamePeakToll = 0;
  let shieldTriggerCount = 0;
  let totalTaxCollected = 0;
  const vaultMaxTierCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const vaultReachedTierCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };

  const voyage = { commissions: 0, contests: 0, hunts: 0, crossings: 0 };
  let rpsDeployed = 0;
  let rpsDuels = 0;
  let rpsChallengerWins = 0;
  let rpsChallengerLosses = 0;
  let rpsReversals = 0;
  let rpsPingPongStopped = 0;
  let rpsDestroyed = 0;
  let rpsTotalPoolWon = 0;
  let rpsMaxPoolWon = 0;

  let totalBankruptAis = 0;
  const playerAgg = new Map<
    PlayerId,
    {
      name: string;
      isHumanProxy: boolean;
      games: number;
      wins: number;
      bankruptcies: number;
      sumEndCash: number;
    }
  >();

  const ensurePlayerAgg = (pid: PlayerId, isHumanProxy: boolean) => {
    let rec = playerAgg.get(pid);
    if (!rec) {
      rec = {
        name: isHumanProxy ? '人类代理(均衡)' : getAiDisplayName(pid),
        isHumanProxy,
        games: 0,
        wins: 0,
        bankruptcies: 0,
        sumEndCash: 0,
      };
      playerAgg.set(pid, rec);
    }
    return rec;
  };

  const t0 = Date.now();

  for (let g = 0; g < games; g += 1) {
    try {
      let state = createInitialGameState(
        {
          seed: `${seedPrefix}-${g + 1}`,
          humanName: '人类代理',
          aiPlayerIds: aiIds,
          ruleProfile,
          pressureMode,
          victoryMode,
          cashGoal,
          voyage: rawOptions.voyage,
        },
        config,
      );

      let gameHasThreePlusStamp = false;
      let gamePeakToll = 0;
      let winnerId: PlayerId | null = null;
      let winReason: 'CASH_GOAL' | 'ELIMINATION' | null = null;
      let steps = 0;
      let consecutiveRejects = 0;
      let gameHadNan = false;

      const processEvents = (events: readonly DomainEvent[]): void => {
        for (let i = 0; i < events.length; i += 1) {
          const ev = events[i];
          if (!ev) continue;
          switch (ev.type) {
            case 'reward:granted':
              if (ev.reason === 'hunt') voyage.hunts++;
              if (ev.reason === 'contest') voyage.contests++;
              break;
            case 'harbor:settled': {
              if (ev.commission) voyage.commissions++;
              const clampedTier = Math.max(0, Math.min(5, ev.stamps));
              stampTierCounts[clampedTier] = (stampTierCounts[clampedTier] ?? 0) + 1;
              if (ev.stamps >= 1) {
                totalEffectiveSettlements += 1;
              }
              if (ev.stamps >= 3) {
                gameHasThreePlusStamp = true;
              }
              break;
            }
            case 'token:stepped':
            case 'teleport:warped':
            case 'portal:warped': {
              if (ev.type === 'token:stepped') {
                const tide = activeTide(resolvedMap, state.bridges);
                if (tide && ((ev.fromNodeId === tide.from.id && ev.toNodeId === tide.to.id) ||
                    (ev.fromNodeId === tide.to.id && ev.toNodeId === tide.from.id))) {
                  voyage.crossings++;
                }
              }
              const island = nodeToIsland.get(ev.toNodeId);
              if (island) {
                islandVisits[island] += 1;
              }
              break;
            }
            case 'property:bought':
            case 'property:boughtOut': {
              const island = nodeToIsland.get(ev.nodeId);
              if (island) {
                islandAcquisitions[island] += 1;
              }
              break;
            }
            case 'toll:paid': {
              if (ev.amount > gamePeakToll) gamePeakToll = ev.amount;
              if (ev.amount > peakSingleStepToll) peakSingleStepToll = ev.amount;
              if (ev.shieldUsed) shieldTriggerCount += 1;
              break;
            }
            case 'tax:collected': {
              totalTaxCollected += ev.amount;
              break;
            }
            case 'robot:deployed': {
              rpsDeployed += 1;
              break;
            }
            case 'robot:duelResolved': {
              rpsDuels += 1;
              if (ev.won) rpsChallengerWins += 1;
              else rpsChallengerLosses += 1;
              if (ev.reversed) rpsReversals += 1;
              if (ev.pingPongStopped) rpsPingPongStopped += 1;
              break;
            }
            case 'robot:destroyed': {
              rpsDestroyed += 1;
              rpsTotalPoolWon += ev.poolWon;
              if (ev.poolWon > rpsMaxPoolWon) rpsMaxPoolWon = ev.poolWon;
              break;
            }
            case 'victory:triggered': {
              winnerId = ev.winnerId;
              winReason = ev.reason;
              break;
            }
            default:
              break;
          }
        }
      };

      // 胜利已判定，关闭提示不消耗模拟决策预算。
      while (
        state.phase !== 'GAME_OVER' &&
        (state.pendingInteraction?.kind === 'VICTORY_PROMPT' ||
          (state.turn <= maxTurns && steps < maxStepsPerGame))
      ) {
        steps += 1;

        const actorId: PlayerId =
          state.pendingInteraction?.kind === 'VICTORY_PROMPT'
            ? state.pendingInteraction.winnerId
            : state.pendingInteraction
              ? state.pendingInteraction.playerId
              : state.activePlayerId;

        const nextSeq = (state.lastSeqByPlayer[actorId] ?? 0) + 1;

        let command: GameCommand | null;
        if (state.pendingInteraction?.kind === 'VICTORY_PROMPT') {
          winnerId = state.pendingInteraction.winnerId;
          winReason = state.pendingInteraction.reason;
          command = {
            type: 'RESOLVE_VICTORY_PROMPT',
            actorId,
            clientSeq: nextSeq,
            enterEndless: false,
          };
        } else {
          command = decideAiCommand(state, actorId, config);
        }

        if (!command) {
          break;
        }

        const res = executeCommand(state, command, config);
        if (!res.ok) {
          rejectedCommands += 1;
          if (!firstRejectedCommand) {
            firstRejectedCommand = `game#${g + 1} R${state.turn} ${actorId} ${command.type} -> ${res.error.code}`;
          }
          consecutiveRejects += 1;
          if (consecutiveRejects >= 5) {
            break;
          }
          const fallback: GameCommand =
            state.pendingInteraction?.kind === 'TILE_ACTION'
              ? { type: 'SKIP_TILE_ACTION', actorId, clientSeq: nextSeq }
              : { type: 'END_TURN', actorId, clientSeq: nextSeq };
          const fbRes = executeCommand(state, fallback, config);
          if (!fbRes.ok) {
            break;
          }
          state = fbRes.value.nextState;
          processEvents(fbRes.value.events);
        } else {
          consecutiveRejects = 0;
          state = res.value.nextState;
          processEvents(res.value.events);
        }

        if (hasInvalidNumbers(state)) {
          nanViolations += 1;
          gameHadNan = true;
          break;
        }
      }

      if (gameHadNan) {
        continue;
      }

      settledGames += 1;

      if (state.phase === 'GAME_OVER') {
        completedGames += 1;
        const alivePlayers = state.playerOrder.filter((pid) => !state.players[pid]?.bankrupt);
        const resolvedReason =
          winReason ?? (alivePlayers.length <= 1 ? 'ELIMINATION' : 'CASH_GOAL');
        if (resolvedReason === 'ELIMINATION') {
          victoryReasons.ELIMINATION += 1;
        } else {
          victoryReasons.CASH_GOAL += 1;
        }
        turnList.push(state.turn);
        if (state.turn >= 25 && state.turn <= 45) {
          sweetSpot25To45Count += 1;
        }
      } else {
        timedOutGames += 1;
        victoryReasons.TIMEOUT += 1;
      }

      if (gameHasThreePlusStamp) {
        gamesWithThreePlusStamps += 1;
      }
      sumGamePeakToll += gamePeakToll;

      let maxVaultInGame = 1;
      for (const pid of state.playerOrder) {
        const p = state.players[pid];
        if (!p) continue;
        if (p.vaultLevel > maxVaultInGame) {
          maxVaultInGame = p.vaultLevel;
        }
        const agg = ensurePlayerAgg(pid, p.isHuman);
        agg.games += 1;
        agg.sumEndCash += p.cash;
        if (p.bankrupt) {
          agg.bankruptcies += 1;
          if (!p.isHuman) {
            totalBankruptAis += 1;
          }
        }
        if (state.phase === 'GAME_OVER' && winnerId === pid) {
          agg.wins += 1;
        }
      }
      const clampedVault = Math.max(1, Math.min(5, maxVaultInGame));
      vaultMaxTierCounts[clampedVault] = (vaultMaxTierCounts[clampedVault] ?? 0) + 1;
      for (let lv = 1; lv <= clampedVault; lv += 1) {
        vaultReachedTierCounts[lv] = (vaultReachedTierCounts[lv] ?? 0) + 1;
      }
    } catch (error) {
      uncaughtExceptions += 1;
      if (!firstExceptionMessage) {
        firstExceptionMessage = error instanceof Error ? error.stack ?? error.message : String(error);
      }
    }
  }

  const totalElapsedMs = Math.max(1, Date.now() - t0);
  const completedDenom = completedGames > 0 ? completedGames : 1;
  const settledDenom = settledGames > 0 ? settledGames : 1;
  const sortedTurns = [...turnList].sort((a, b) => a - b);
  const avgTurns =
    turnList.length > 0
      ? round2(turnList.reduce((acc, v) => acc + v, 0) / turnList.length)
      : 0;
  const medianTurns = percentile(sortedTurns, 0.5);
  const p10Turns = percentile(sortedTurns, 0.1);
  const p90Turns = percentile(sortedTurns, 0.9);
  const sweetSpot25To45Rate =
    completedGames > 0 ? round2((sweetSpot25To45Count / completedDenom) * 100) : 0;

  const avgEffectiveSettlementsPerGame = round2(totalEffectiveSettlements / settledDenom);
  const gamesWithThreePlusStampsRate =
    settledGames > 0 ? round2((gamesWithThreePlusStamps / settledDenom) * 100) : 0;

  const totalVisits = ALL_ISLAND_IDS.reduce((acc, id) => acc + islandVisits[id], 0) || 1;
  const totalAcq = ALL_ISLAND_IDS.reduce((acc, id) => acc + islandAcquisitions[id], 0) || 1;

  const islands: IslandHeatmapStat[] = ALL_ISLAND_IDS.map((id) => ({
    islandId: id,
    name: ISLAND_DEFINITIONS[id].name,
    visits: islandVisits[id],
    visitShare: round2((islandVisits[id] / totalVisits) * 100),
    acquisitions: islandAcquisitions[id],
    acquisitionShare: round2((islandAcquisitions[id] / totalAcq) * 100),
  }));

  const vaultMaxTierRates: Record<number, number> = {};
  const vaultReachedTierRates: Record<number, number> = {};
  for (let lv = 1; lv <= 5; lv += 1) {
    vaultMaxTierRates[lv] =
      settledGames > 0 ? round2(((vaultMaxTierCounts[lv] ?? 0) / settledDenom) * 100) : 0;
    vaultReachedTierRates[lv] =
      settledGames > 0 ? round2(((vaultReachedTierCounts[lv] ?? 0) / settledDenom) * 100) : 0;
  }

  const byPlayer: PlayerSimStat[] = [...playerAgg.entries()].map(([pid, rec]) => ({
    playerId: pid,
    name: rec.name,
    isHumanProxy: rec.isHumanProxy,
    games: rec.games,
    wins: rec.wins,
    winRate: rec.games > 0 ? round2((rec.wins / rec.games) * 100) : 0,
    bankruptcies: rec.bankruptcies,
    bankruptcyRate: rec.games > 0 ? round2((rec.bankruptcies / rec.games) * 100) : 0,
    avgEndCash: rec.games > 0 ? Math.round(rec.sumEndCash / rec.games) : 0,
  }));

  const avgBankruptAisPerGame = round2(totalBankruptAis / settledDenom);
  const outerIslands = islands.filter((i) => i.islandId !== 'harbor');
  const minOuterVisitShare = Math.min(...outerIslands.map((i) => i.visitShare));
  const minOuterAcqShare = Math.min(...outerIslands.map((i) => i.acquisitionShare));
  const noDeadZone = minOuterVisitShare >= 5 && minOuterAcqShare >= 4;

  const gddChecks: GddTargetCheck[] = [
    {
      id: 'stability',
      label: '零死循环 / 零 NaN / 零异常',
      target: '0 超时, 0 NaN, 0 异常',
      actual: `${timedOutGames} 超时, ${nanViolations} NaN, ${uncaughtExceptions} 异常`,
      passed: timedOutGames === 0 && nanViolations === 0 && uncaughtExceptions === 0,
    },
    {
      id: 'turns',
      label: '平均单局回合数',
      target: '25 – 45 回合',
      actual: `${avgTurns} 回合（中位 ${medianTurns}）`,
      passed: avgTurns >= 25 && avgTurns <= 45,
    },
    {
      id: 'settlements',
      label: '单局有效回港清算次数',
      target: '>= 4.0 次/局',
      actual: `${avgEffectiveSettlementsPerGame} 次/局`,
      passed: avgEffectiveSettlementsPerGame >= 4,
    },
    {
      id: 'three_plus_stamps',
      label: '3+ 印章回港清算对局占比',
      target: '>= 70%',
      actual: `${gamesWithThreePlusStampsRate}%`,
      passed: gamesWithThreePlusStampsRate >= 70,
    },
    {
      id: 'island_heatmap',
      label: '六大岛屿无无人死区',
      target: '外岛访问 >= 5% 且圈地 >= 4%',
      actual: `最低外岛访问 ${minOuterVisitShare}% / 圈地 ${minOuterAcqShare}%`,
      passed: noDeadZone,
    },
    {
      id: 'bankrupt_ais',
      label: '单局平均破产 AI 数',
      target: '1.0 – 3.0 位/局',
      actual: `${avgBankruptAisPerGame} 位/局`,
      passed: avgBankruptAisPerGame >= 1 && avgBankruptAisPerGame <= 3,
    },
  ];

  return {
    voyage,
    options: {
      voyage: rawOptions.voyage ?? 'classic',
      games,
      aiCount,
      seedPrefix,
      pressureMode,
      victoryMode,
      cashGoal,
      ruleProfile,
      maxTurns,
      mapId: resolvedMap.id,
      mapName: resolvedMap.name,
      ...(mapSeed ? { mapSeed } : {}),
    },
    stability: {
      totalGames: games,
      completedGames,
      timedOutGames,
      nanViolations,
      uncaughtExceptions,
      ...(firstExceptionMessage ? { firstExceptionMessage } : {}),
      rejectedCommands,
      ...(firstRejectedCommand ? { firstRejectedCommand } : {}),
      totalElapsedMs,
      avgGameMs: round2(totalElapsedMs / games),
    },
    pacing: {
      avgTurns,
      medianTurns,
      p10Turns,
      p90Turns,
      sweetSpot25To45Count,
      sweetSpot25To45Rate,
      victoryReasons,
    },
    settlements: {
      totalEffectiveSettlements,
      avgEffectiveSettlementsPerGame,
      gamesWithThreePlusStamps,
      gamesWithThreePlusStampsRate,
      stampTierCounts,
    },
    islands,
    economy: {
      peakSingleStepToll,
      avgGamePeakToll: Math.round(sumGamePeakToll / settledDenom),
      shieldTriggerCount,
      avgTaxCollectedPerGame: Math.round(totalTaxCollected / settledDenom),
      vaultMaxTierCounts,
      vaultMaxTierRates,
      vaultReachedTierCounts,
      vaultReachedTierRates,
    },
    rpsRobot: {
      deployedCount: rpsDeployed,
      duelCount: rpsDuels,
      challengerWinCount: rpsChallengerWins,
      challengerLossCount: rpsChallengerLosses,
      reversalCount: rpsReversals,
      pingPongStoppedCount: rpsPingPongStopped,
      destroyedCount: rpsDestroyed,
      totalPoolWon: rpsTotalPoolWon,
      avgPoolWon: rpsDestroyed > 0 ? Math.round(rpsTotalPoolWon / rpsDestroyed) : 0,
      maxPoolWon: rpsMaxPoolWon,
    },
    players: {
      avgBankruptAisPerGame,
      byPlayer,
    },
    gddChecks,
  };
}
