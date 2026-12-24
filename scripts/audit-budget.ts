import { resolve } from 'node:path';
import { runFullBudgetAudit, type FullBudgetAuditReport } from './budgetAuditCore.ts';

const USAGE = [
  '用法: pnpm audit:budget [-- --json | --dist <path> | --help]',
  '  --dist <path>   指定构建产物目录（默认 ./dist）',
  '  --json          以 JSON 格式输出完整审计报告',
  '  --help, -h      显示此帮助信息',
].join('\n');

function formatKb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KiB`;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function formatReport(report: FullBudgetAuditReport): string {
  const lines: string[] = [];
  const d = report.distBudgets;
  const p = report.persistenceBenchmark;

  lines.push('======================================================================');
  lines.push('浮空秘藏 Story 5.2 离线体积、零外部 CDN 与架构红线硬预算审计报告');
  lines.push('======================================================================');
  lines.push(
    `[1] 产物体积与分包: ${d.passed ? 'PASS' : 'FAIL'}`,
  );
  lines.push(
    `    - 非音频视觉/JS/CSS 总计: ${formatKb(d.nonAudioTotalBytes)} (${formatMb(d.nonAudioTotalBytes)}, gzip ${formatKb(d.nonAudioGzipBytes)}) / 预算 <= ${formatMb(d.nonAudioBudgetBytes)}`,
  );
  lines.push(
    `    - 首屏 S01 同步入口资源: ${formatKb(d.entrySyncTotalBytes)} (gzip ${formatKb(d.entrySyncGzipBytes)}) | PixiJS 引擎解耦: ${d.pixiDecoupledFromEntry ? 'YES' : 'NO'} | 分块循环依赖: ${d.circularChunkCycles.length}`,
  );
  lines.push(
    `    - 交互 SFX 静态资源: ${formatKb(d.sfxTotalBytes)} / 预算 <= ${formatKb(d.sfxBudgetBytes)}`,
  );
  lines.push(
    `    - BGM 流式曲目 (${d.bgmTracks.length} 首，单首预算 <= ${formatMb(d.bgmTrackBudgetBytes)}):`,
  );
  for (const track of d.bgmTracks) {
    lines.push(`        * ${track.path}: ${formatMb(track.rawBytes)}`);
  }
  lines.push('    - JS 分块明细:');
  for (const chunk of d.jsChunks) {
    lines.push(
      `        * ${chunk.path}: ${formatKb(chunk.rawBytes)} (gzip ${formatKb(chunk.gzipBytes)})`,
    );
  }
  for (const v of d.violations) {
    lines.push(`    ! VIOLATION: ${v}`);
  }

  lines.push(
    `[2] 零外部 CDN 与 CSP 合规: ${report.zeroCdn.passed ? 'PASS' : 'FAIL'} (CSP default-src 'self': ${report.zeroCdn.cspHasSelf ? 'YES' : 'NO'})`,
  );
  for (const v of report.zeroCdn.violations) {
    lines.push(`    ! VIOLATION: ${v}`);
  }

  lines.push(
    `[3] DEV 调试符号 Tree-Shake: ${report.devTreeShake.passed ? 'PASS' : 'FAIL'} (扫描 ${report.devTreeShake.scannedJsFiles} 个 JS 产物, 残留 ${report.devTreeShake.matches.length})`,
  );
  for (const m of report.devTreeShake.matches) {
    lines.push(`    ! LEAK: ${m.file} -> ${m.symbol}`);
  }

  lines.push(
    `[4] 架构红线与禁做回归静态扫描: ${report.staticRedlines.passed ? 'PASS' : 'FAIL'} (扫描 ${report.staticRedlines.scannedSourceFiles} 个源码文件, 违例 ${report.staticRedlines.violations.length})`,
  );
  for (const v of report.staticRedlines.violations) {
    lines.push(`    ! VIOLATION: ${v}`);
  }

  lines.push(
    `[5] 68 格中后期满建筑自动存盘基准: ${p.passed ? 'PASS' : 'FAIL'} (${p.iterations} 次写入, ${p.nodeCount} 格/${p.ownedNodeCount} 占领格, 载荷 ${formatKb(p.payloadBytes)})`,
  );
  lines.push(
    `    - min ${p.minMs}ms | avg ${p.avgMs}ms | P95 ${p.p95Ms}ms | max ${p.maxMs}ms / 预算 < ${p.budgetMs}ms`,
  );

  const cf = report.cloudflareDelivery;
  lines.push(
    `[6] Cloudflare Pages 交付头与站点图标: ${cf.passed ? 'PASS' : 'FAIL'} (已检 ${cf.checkedHeadersFiles.join(', ') || '无'}, favicon.svg ${cf.faviconPublicBytes} B)`,
  );
  for (const v of cf.violations) {
    lines.push(`    ! VIOLATION: ${v}`);
  }
  lines.push('----------------------------------------------------------------------');
  lines.push(`总结论: ${report.passed ? 'ALL HARD BUDGETS PASSED' : 'BUDGET AUDIT FAILED'}`);
  lines.push('======================================================================');
  return lines.join('\n');
}

let jsonMode = false;
let distPath = resolve(process.cwd(), 'dist');
let showHelp = false;

const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 1) {
  const token = argv[i];
  if (token === '--json') {
    jsonMode = true;
  } else if (token === '--help' || token === '-h') {
    showHelp = true;
  } else if (token === '--dist') {
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      console.error('参数 --dist 缺少路径');
      process.exit(1);
    }
    distPath = resolve(process.cwd(), next);
    i += 1;
  } else if (token === '--') {
    continue;
  } else {
    console.error(`未知参数: ${token}\n${USAGE}`);
    process.exit(1);
  }
}

if (showHelp) {
  console.log(USAGE);
} else {
  const report = runFullBudgetAudit(process.cwd(), distPath);
  if (jsonMode) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatReport(report));
  }
  if (!report.passed) {
    process.exitCode = 1;
  }
}
