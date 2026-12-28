import { VOYAGE_MODES, VOYAGE_NAMES, type VoyageMode } from '../src/config/voyage.ts';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEFAULT_BALANCE_CONFIG, type BalanceConfigOverride } from '../src/config/balance.ts';
import {
  DEFAULT_MAP_ID,
  isMapId,
  MAP_IDS,
  type MapId,
} from '../src/config/mapRegistry.ts';
import {
  runHeadlessSimulation,
  type HeadlessSimReport,
} from '../src/runtime/headlessSim.ts';
import type { CashGoalPreset, PressureMode, RuleProfile, VictoryMode } from '../src/types/ids.ts';

interface CliArgs {
  voyage: VoyageMode;
  games: number;
  aiCount: number;
  seedPrefix: string;
  pressureMode: PressureMode;
  victoryMode: VictoryMode;
  cashGoal?: CashGoalPreset;
  ruleProfile: RuleProfile;
  maxTurns: number;
  mapId: MapId;
  mapSeed?: string;
  balanceOverride?: BalanceConfigOverride;
  json: boolean;
}

const USAGE = [
  '用法: pnpm sim -- [选项]',
  '  --games, -n <int>=1       模拟局数（默认 100）',
  '  --ai <1..5>               AI 对手数量（默认 4）',
  '  --seed <string>           随机种子前缀（默认 sim-v1）',
  '  --pressure <standard|relaxed>  压力档位（默认 standard）',
  `  --voyage <${VOYAGE_MODES.join('|')}>  航海规则（默认 classic）`,
  '  --victory <dual|elimination|sandbox>  胜利模式（默认 dual）',
  '  --cash-goal <10000|15000|25000>       现金目标（默认 15000）',
  '  --rule-profile <solo|multiplayer-symmetric>  规则档（默认 solo）',
  '  --max-turns <int>=20      单局最大回合上限（默认 120）',
  `  --map <${MAP_IDS.join('|')}>  选择航图（默认 ${DEFAULT_MAP_ID}）`,
  '  --map-seed <string>       过程化地图种子（仅 --map procedural 生效）',
  '  --override <json|path>    BalanceConfigOverride JSON 字符串或文件路径',
  '  --json                    以 JSON 格式输出完整报告',
  '  --help, -h                显示此帮助信息',
].join('\n');

function requireArgValue(flag: string, next: string | undefined): string {
  if (next === undefined || next.startsWith('--')) {
    throw new Error(`参数 ${flag} 缺少取值`);
  }
  return next;
}

function parseStrictInt(flag: string, raw: string, min: number, max?: number): number {
  if (!/^-?\d+$/.test(raw.trim())) {
    throw new Error(`参数 ${flag} 需要整数，收到 "${raw}"`);
  }
  const value = Number.parseInt(raw, 10);
  if (value < min || (max !== undefined && value > max)) {
    const range = max !== undefined ? `${min}..${max}` : `>= ${min}`;
    throw new Error(`参数 ${flag} 超出合法范围（要求 ${range}），收到 ${value}`);
  }
  return value;
}

function parseOverrideArg(raw: string): BalanceConfigOverride {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('--override 内容不能为空');
  }
  let parsed: unknown;
  try {
    if (trimmed.startsWith('{')) {
      parsed = JSON.parse(trimmed);
    } else {
      const fileContent = readFileSync(resolve(process.cwd(), trimmed), 'utf8');
      parsed = JSON.parse(fileContent);
    }
  } catch (error) {
    throw new Error(
      `--override 解析失败（${trimmed}）：${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('--override 必须为 JSON 对象（Partial<BalanceConfig>）');
  }
  validateOverrideKeys(parsed, DEFAULT_BALANCE_CONFIG, '--override');
  return parsed as BalanceConfigOverride;
}

// JSON 在运行时没有 TypeScript 的多余属性检查，拼错字段时应直接报错。
function validateOverrideKeys(value: unknown, defaults: unknown, path: string): void {
  if (Array.isArray(defaults)) {
    if (!Array.isArray(value)) throw new Error(path + ' 需要数组');
    value.forEach((entry, i) => validateOverrideKeys(entry, defaults[0], path + '[' + i + ']'));
  } else if (defaults && typeof defaults === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(path + ' 需要对象');
    for (const [key, entry] of Object.entries(value)) {
      if (!Object.hasOwn(defaults, key)) throw new Error(path + ' 未知参数 ' + key);
      validateOverrideKeys(entry, (defaults as Record<string, unknown>)[key], path + '.' + key);
    }
  } else if (typeof value !== typeof defaults) {
    throw new Error(path + ' 参数类型不匹配');
  }
}

function parseArgs(argv: readonly string[]): CliArgs | { readonly help: true } {
  const args: CliArgs = {
    voyage: 'classic',
    games: 100,
    aiCount: 4,
    seedPrefix: 'sim-v1',
    pressureMode: 'standard',
    victoryMode: 'dual',
    ruleProfile: 'solo',
    maxTurns: 120,
    mapId: DEFAULT_MAP_ID,
    json: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const next = argv[i + 1];
    switch (token) {
      case '--help':
      case '-h':
        return { help: true };
      case '--games':
      case '-n':
        args.games = parseStrictInt(token, requireArgValue(token, next), 1);
        i += 1;
        break;
      case '--ai':
        args.aiCount = parseStrictInt(token, requireArgValue(token, next), 1, 5);
        i += 1;
        break;
      case '--seed':
        args.seedPrefix = requireArgValue(token, next);
        i += 1;
        break;
      case '--pressure': {
        const val = requireArgValue(token, next);
        if (val !== 'standard' && val !== 'relaxed') {
          throw new Error(`参数 --pressure 仅支持 standard | relaxed，收到 "${val}"`);
        }
        args.pressureMode = val;
        i += 1;
        break;
      }
      case '--voyage': {
        const val = requireArgValue(token, next);
        const mode = VOYAGE_MODES.find(m => m === val);
        if (!mode) throw new Error(`参数 --voyage 仅支持 ${VOYAGE_MODES.join(' | ')}`);
        args.voyage = mode;
        i += 1;
        break;
      }
      case '--victory': {
        const val = requireArgValue(token, next);
        if (val !== 'dual' && val !== 'elimination' && val !== 'sandbox') {
          throw new Error(`参数 --victory 仅支持 dual | elimination | sandbox，收到 "${val}"`);
        }
        args.victoryMode = val;
        i += 1;
        break;
      }
      case '--cash-goal': {
        const val = parseStrictInt(token, requireArgValue(token, next), 1);
        if (val !== 10000 && val !== 15000 && val !== 25000) {
          throw new Error(`参数 --cash-goal 仅支持 10000 | 15000 | 25000，收到 ${val}`);
        }
        args.cashGoal = val;
        i += 1;
        break;
      }
      case '--rule-profile': {
        const val = requireArgValue(token, next);
        if (val !== 'solo' && val !== 'multiplayer-symmetric') {
          throw new Error(
            `参数 --rule-profile 仅支持 solo | multiplayer-symmetric，收到 "${val}"`,
          );
        }
        args.ruleProfile = val;
        i += 1;
        break;
      }
      case '--max-turns':
        args.maxTurns = parseStrictInt(token, requireArgValue(token, next), 20);
        i += 1;
        break;
      case '--map': {
        const val = requireArgValue(token, next);
        if (!isMapId(val)) {
          throw new Error(`参数 --map 仅支持 ${MAP_IDS.join(' | ')}，收到 "${val}"`);
        }
        args.mapId = val;
        i += 1;
        break;
      }
      case '--map-seed':
        args.mapSeed = requireArgValue(token, next);
        i += 1;
        break;
      case '--override':
        args.balanceOverride = parseOverrideArg(requireArgValue(token, next));
        i += 1;
        break;
      case '--json':
        args.json = true;
        break;
      case '--':
        break;
      default:
        throw new Error(`未知参数: "${token}"`);
    }
  }
  return args;
}

function formatReport(report: HeadlessSimReport): string {
  const lines: string[] = [];
  lines.push('======================================================================');
  lines.push(
    `浮空秘藏 无头批量平衡模拟报告 (${report.options.games} 局 | 地图 ${report.options.mapName} [${report.options.mapId}] | ${report.options.aiCount} AI + 1 人类代理 | ${report.options.pressureMode} | 目标 ${report.options.cashGoal})`,
  );
  lines.push('======================================================================');
  lines.push(
    `[稳定性] 完成 ${report.stability.completedGames}/${report.stability.totalGames} | 超时 ${report.stability.timedOutGames} | NaN ${report.stability.nanViolations} | 异常 ${report.stability.uncaughtExceptions} | 拒单 ${report.stability.rejectedCommands} | 耗时 ${report.stability.totalElapsedMs}ms (${report.stability.avgGameMs}ms/局)`,
  );
  lines.push(
    `[回合节奏] 均 ${report.pacing.avgTurns} | 中位 ${report.pacing.medianTurns} | P10 ${report.pacing.p10Turns} | P90 ${report.pacing.p90Turns} | 25-45回合占比 ${report.pacing.sweetSpot25To45Rate}% | 胜因 现金:${report.pacing.victoryReasons.CASH_GOAL} 清场:${report.pacing.victoryReasons.ELIMINATION} 超时:${report.pacing.victoryReasons.TIMEOUT}`,
  );
  const { commissions, contests, hunts, crossings } = report.voyage;
  lines.push(`[${VOYAGE_NAMES[report.options.voyage]}] 委托兑换 ${commissions} | 争夺奖励 ${contests} | 悬赏 ${hunts} | 潮汐通行 ${crossings}`);
  lines.push(
    `[回港清算] 有效清算(>=1章) 均 ${report.settlements.avgEffectiveSettlementsPerGame} 次/局 | 3+章清算局占比 ${report.settlements.gamesWithThreePlusStampsRate}% | 各章数分布 0:${report.settlements.stampTierCounts[0]} 1:${report.settlements.stampTierCounts[1]} 2:${report.settlements.stampTierCounts[2]} 3:${report.settlements.stampTierCounts[3]} 4:${report.settlements.stampTierCounts[4]} 5:${report.settlements.stampTierCounts[5]}`,
  );
  lines.push(
    `[经济与宝库] 全局单步峰值过路费 ${report.economy.peakSingleStepToll} | 均局峰值 ${report.economy.avgGamePeakToll} | 护盾抵伤 ${report.economy.shieldTriggerCount} 次 | 均局远征税 ${report.economy.avgTaxCollectedPerGame}`,
  );
  lines.push(
    `  宝库累计达成率(>=Lv): Lv1:${report.economy.vaultReachedTierRates[1]}% Lv2:${report.economy.vaultReachedTierRates[2]}% Lv3:${report.economy.vaultReachedTierRates[3]}% Lv4:${report.economy.vaultReachedTierRates[4]}% Lv5:${report.economy.vaultReachedTierRates[5]}%`,
  );
  lines.push(
    `  宝库终局最高阶分布:   Lv1:${report.economy.vaultMaxTierRates[1]}% Lv2:${report.economy.vaultMaxTierRates[2]}% Lv3:${report.economy.vaultMaxTierRates[3]}% Lv4:${report.economy.vaultMaxTierRates[4]}% Lv5:${report.economy.vaultMaxTierRates[5]}%`,
  );
  lines.push(
    `[自动猜拳机器人 N-3] 部署 ${report.rpsRobot.deployedCount} | 决斗 ${report.rpsRobot.duelCount} (挑战者胜 ${report.rpsRobot.challengerWinCount} / 败 ${report.rpsRobot.challengerLossCount}) | 反向 ${report.rpsRobot.reversalCount} | 防乒乓截断 ${report.rpsRobot.pingPongStoppedCount} | 摧毁爆奖 ${report.rpsRobot.destroyedCount} (均奖池 ${report.rpsRobot.avgPoolWon}, 最大 ${report.rpsRobot.maxPoolWon})`,
  );
  lines.push('');
  lines.push('[六大岛屿热力]');
  for (const island of report.islands) {
    lines.push(
      `  - ${island.name.padEnd(8, ' ')} (${island.islandId.padEnd(9, ' ')}): 访问 ${String(island.visits).padStart(6, ' ')} (${String(island.visitShare).padStart(5, ' ')}%) | 圈地 ${String(island.acquisitions).padStart(5, ' ')} (${String(island.acquisitionShare).padStart(5, ' ')}%)`,
    );
  }
  lines.push('');
  lines.push(`[玩家与 AI 战绩] 单局平均破产 AI: ${report.players.avgBankruptAisPerGame} 位`);
  for (const p of report.players.byPlayer) {
    lines.push(
      `  - ${p.name.padEnd(14, ' ')} (${p.playerId.padEnd(10, ' ')}): 胜率 ${String(p.winRate).padStart(5, ' ')}% (${p.wins}/${p.games}) | 破产率 ${String(p.bankruptcyRate).padStart(5, ' ')}% (${p.bankruptcies}/${p.games}) | 均终局现金 ${p.avgEndCash}`,
    );
  }
  lines.push('');
  lines.push('[GDD 核心指标检查]');
  for (const check of report.gddChecks) {
    const tag = check.passed ? '[PASS]' : '[WARN]';
    lines.push(`  ${tag} ${check.label}: 实测 ${check.actual} (目标: ${check.target})`);
  }
  lines.push('======================================================================');
  return lines.join('\n');
}

try {
  const parsed = parseArgs(process.argv.slice(2));
  if ('help' in parsed) {
    console.log(USAGE);
  } else {
    const report = runHeadlessSimulation(parsed);
    if (parsed.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatReport(report));
    }
    if (
      report.stability.timedOutGames > 0 ||
      report.stability.nanViolations > 0 ||
      report.stability.uncaughtExceptions > 0
    ) {
      process.exitCode = 1;
    }
  }
} catch (error) {
  console.error(`[sim 参数错误] ${error instanceof Error ? error.message : String(error)}\n`);
  console.error(USAGE);
  process.exitCode = 1;
}
