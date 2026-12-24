import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { gzipSync } from 'node:zlib';
import { selectAiProfiles } from '../src/config/aiProfiles.ts';
import { DEFAULT_BALANCE_CONFIG } from '../src/config/balance.ts';
import { isBuyableTerrain } from '../src/config/entities.ts';
import { ARCHIPELAGO_V2_MAP } from '../src/config/mapArchipelagoV2.ts';
import {
  ALL_RELIC_IDS,
  createInitialGameState,
  type GameConfig,
  type GameState,
  type NodeRuntimeState,
  type PlayerState,
} from '../src/engine/state.ts';
import { createPersistenceManager, type StorageLike } from '../src/storage/persistence.ts';
import { ITEM_IDS, type ItemId, type NodeId, type PlayerId } from '../src/types/ids.ts';

export const NON_AUDIO_DIST_BUDGET_BYTES = 3 * 1024 * 1024; // 3 MiB
export const SFX_BUDGET_BYTES = 500 * 1024; // 500 KiB
export const BGM_TRACK_BUDGET_BYTES = 8 * 1024 * 1024; // 8 MiB per track
export const FAVICON_MAX_BYTES = 4 * 1024; // 4 KiB
export const PERSISTENCE_P95_BUDGET_MS = 50;

export const FORBIDDEN_DEV_SYMBOLS: readonly string[] = Object.freeze([
  'DebugDrawer',
  'devForcedDice',
  'setDevForcedDice',
  'applyDevGameState',
  'findRngStateForForcedDice',
]);

const KNOWN_EXTERNAL_CDN_HOSTS: readonly string[] = Object.freeze([
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'cdn.jsdelivr.net',
  'unpkg.com',
  'cdnjs.cloudflare.com',
  'esm.sh',
  'skypack.dev',
  'ajax.googleapis.com',
  'use.typekit.net',
  'cdn.tailwindcss.com',
  'polyfill.io',
]);

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.mjs', '.js', '.css'];

export const ALLOWED_SVG_NAMESPACE_RE = /^https?:\/\/www\.w3\.org\/2000\/svg\/?$/i;

const HTTP_URL_RE = /https?:\/\/[^\s'"`<>)\]]+/gi;
const PROTOCOL_RELATIVE_URL_RE =
  /(?:['"`(]|(?:src|href)\s*=\s*['"]?)\s*(\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?:[:/][^\s'"`<>)\]]*)?)/gi;
export const HEADER_PROTOCOL_RELATIVE_URL_RE =
  /(?:^|[\s'"(])(\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?:[:/][^\s'"`<>)\];]*)?)/gi;
export const HEADER_CSP_SCHEME_WILDCARD_RE = /(?:^|[\s;])((?:wss?|https?):)(?=$|[\s;])/gi;

export function findCspSchemeWildcards(headersContent: string): string[] {
  const found: string[] = [];
  for (const line of headersContent.split(/\r?\n/)) {
    if (/^\s*Content-Security-Policy\s*:/i.test(line)) {
      const colonIdx = line.indexOf(':');
      const cspValue = colonIdx >= 0 ? line.slice(colonIdx + 1) : line;
      for (const match of cspValue.matchAll(HEADER_CSP_SCHEME_WILDCARD_RE)) {
        if (match[1]) {
          found.push(match[1]);
        }
      }
    }
  }
  return found;
}

export function findExternalUrls(content: string): string[] {
  const found: string[] = [];
  const httpMatches = content.match(HTTP_URL_RE) ?? [];
  for (const u of httpMatches) {
    if (!ALLOWED_SVG_NAMESPACE_RE.test(u)) {
      found.push(u);
    }
  }
  for (const match of content.matchAll(PROTOCOL_RELATIVE_URL_RE)) {
    const u = match[1];
    if (u) {
      found.push(u);
    }
  }
  return found;
}

export interface FileSizeRecord {
  readonly path: string;
  readonly rawBytes: number;
  readonly gzipBytes: number;
}

export interface DistBudgetAuditResult {
  readonly passed: boolean;
  readonly distExists: boolean;
  readonly nonAudioTotalBytes: number;
  readonly nonAudioGzipBytes: number;
  readonly nonAudioBudgetBytes: number;
  readonly sfxTotalBytes: number;
  readonly sfxBudgetBytes: number;
  readonly bgmTracks: readonly FileSizeRecord[];
  readonly bgmTrackBudgetBytes: number;
  readonly entrySyncAssets: readonly FileSizeRecord[];
  readonly entrySyncTotalBytes: number;
  readonly entrySyncGzipBytes: number;
  readonly pixiDecoupledFromEntry: boolean;
  readonly circularChunkCycles: readonly string[];
  readonly jsChunks: readonly FileSizeRecord[];
  readonly violations: readonly string[];
}

export interface ZeroCdnAuditResult {
  readonly passed: boolean;
  readonly cspHasSelf: boolean;
  readonly violations: readonly string[];
}

export interface DevTreeShakeAuditResult {
  readonly passed: boolean;
  readonly scannedJsFiles: number;
  readonly matches: ReadonlyArray<{ readonly file: string; readonly symbol: string }>;
}

export interface StaticRedlineAuditResult {
  readonly passed: boolean;
  readonly scannedSourceFiles: number;
  readonly violations: readonly string[];
}

export interface PersistenceBenchmarkResult {
  readonly passed: boolean;
  readonly iterations: number;
  readonly nodeCount: number;
  readonly ownedNodeCount: number;
  readonly payloadBytes: number;
  readonly minMs: number;
  readonly avgMs: number;
  readonly p95Ms: number;
  readonly maxMs: number;
  readonly budgetMs: number;
}

export interface CloudflareDeliveryAuditResult {
  readonly passed: boolean;
  readonly checkedHeadersFiles: readonly string[];
  readonly faviconPublicBytes: number;
  readonly faviconDistBytes: number | null;
  readonly violations: readonly string[];
}

export interface FullBudgetAuditReport {
  readonly passed: boolean;
  readonly generatedAt: string;
  readonly distBudgets: DistBudgetAuditResult;
  readonly zeroCdn: ZeroCdnAuditResult;
  readonly devTreeShake: DevTreeShakeAuditResult;
  readonly staticRedlines: StaticRedlineAuditResult;
  readonly persistenceBenchmark: PersistenceBenchmarkResult;
  readonly cloudflareDelivery: CloudflareDeliveryAuditResult;
}

function normalizePosix(p: string): string {
  return p.replace(/\\/g, '/');
}

function walkFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const entries = readdirSync(dir);
  const out: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walkFiles(full));
    } else {
      out.push(full);
    }
  }
  return out.sort();
}

/**
 * 字符串字面量感知注释剥离器：
 * - JS/TS 模式保留单引号、双引号与嵌套模板字面量中的 `//` 与 `/*`（防 `"https://..."` 被误删）；
 * - CSS 模式仅剥离 `/* ... *\/` 块注释，绝不误伤未加引号的 `url(https://...)`。
 */
export function stripComments(source: string, isCss = false): string {
  let out = '';
  const len = source.length;
  let i = 0;

  if (isCss) {
    while (i < len) {
      const ch = source[i]!;
      const next = source[i + 1];
      if (ch === "'" || ch === '"') {
        const quote = ch;
        out += ch;
        i += 1;
        while (i < len) {
          const c = source[i]!;
          out += c;
          i += 1;
          if (c === '\\' && i < len) {
            out += source[i]!;
            i += 1;
          } else if (c === quote) {
            break;
          }
        }
        continue;
      }
      if (ch === '/' && next === '*') {
        i += 2;
        out += ' ';
        while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
          if (source[i] === '\n') out += '\n';
          i += 1;
        }
        if (i < len) i += 2;
        continue;
      }
      out += ch;
      i += 1;
    }
    return out;
  }

  const templateBraceStack: number[] = [];
  let inTemplateText = false;

  while (i < len) {
    if (inTemplateText) {
      const ch = source[i]!;
      if (ch === '\\' && i + 1 < len) {
        out += ch + source[i + 1]!;
        i += 2;
        continue;
      }
      if (ch === '`') {
        out += ch;
        i += 1;
        inTemplateText = false;
        continue;
      }
      if (ch === '$' && source[i + 1] === '{') {
        out += '${';
        i += 2;
        templateBraceStack.push(0);
        inTemplateText = false;
        continue;
      }
      out += ch;
      i += 1;
      continue;
    }

    const ch = source[i]!;
    const next = source[i + 1];

    if (ch === "'" || ch === '"') {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < len) {
        const c = source[i]!;
        out += c;
        i += 1;
        if (c === '\\' && i < len) {
          out += source[i]!;
          i += 1;
        } else if (c === quote) {
          break;
        }
      }
      continue;
    }

    if (ch === '`') {
      out += ch;
      i += 1;
      inTemplateText = true;
      continue;
    }

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n' && source[i] !== '\r') {
        i += 1;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      out += ' ';
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i += 1;
      }
      if (i < len) i += 2;
      continue;
    }

    if (templateBraceStack.length > 0) {
      if (ch === '{') {
        templateBraceStack[templateBraceStack.length - 1] =
          templateBraceStack[templateBraceStack.length - 1]! + 1;
      } else if (ch === '}') {
        const depth = templateBraceStack[templateBraceStack.length - 1]!;
        if (depth === 0) {
          templateBraceStack.pop();
          out += ch;
          i += 1;
          inTemplateText = true;
          continue;
        }
        templateBraceStack[templateBraceStack.length - 1] = depth - 1;
      }
    }

    out += ch;
    i += 1;
  }

  return out;
}

function measureFile(rootDir: string, fullPath: string, includeGzip: boolean): FileSizeRecord {
  const buf = readFileSync(fullPath);
  return {
    path: normalizePosix(relative(rootDir, fullPath)),
    rawBytes: buf.byteLength,
    gzipBytes: includeGzip ? gzipSync(buf, { level: 6 }).byteLength : buf.byteLength,
  };
}

export function auditDistBudgets(
  distDir: string,
  publicDir?: string,
): DistBudgetAuditResult {
  const violations: string[] = [];
  if (!existsSync(distDir)) {
    return {
      passed: false,
      distExists: false,
      nonAudioTotalBytes: 0,
      nonAudioGzipBytes: 0,
      nonAudioBudgetBytes: NON_AUDIO_DIST_BUDGET_BYTES,
      sfxTotalBytes: 0,
      sfxBudgetBytes: SFX_BUDGET_BYTES,
      bgmTracks: [],
      bgmTrackBudgetBytes: BGM_TRACK_BUDGET_BYTES,
      entrySyncAssets: [],
      entrySyncTotalBytes: 0,
      entrySyncGzipBytes: 0,
      pixiDecoupledFromEntry: false,
      circularChunkCycles: [],
      jsChunks: [],
      violations: [`dist directory does not exist: ${distDir}`],
    };
  }

  const files = walkFiles(distDir);
  let nonAudioTotalBytes = 0;
  let nonAudioGzipBytes = 0;
  let sfxTotalBytes = 0;
  const bgmTracks: FileSizeRecord[] = [];
  const jsChunks: FileSizeRecord[] = [];

  for (const fullPath of files) {
    const rel = normalizePosix(relative(distDir, fullPath));
    if (rel.startsWith('assets/audio/bgm/')) {
      const rec = measureFile(distDir, fullPath, false);
      bgmTracks.push(rec);
      if (rec.rawBytes > BGM_TRACK_BUDGET_BYTES) {
        violations.push(
          `BGM track ${rel} exceeds 8 MiB budget (${rec.rawBytes} > ${BGM_TRACK_BUDGET_BYTES})`,
        );
      }
      continue;
    }
    if (rel.startsWith('assets/audio/sfx/')) {
      const rec = measureFile(distDir, fullPath, false);
      sfxTotalBytes += rec.rawBytes;
      continue;
    }

    const rec = measureFile(distDir, fullPath, true);
    nonAudioTotalBytes += rec.rawBytes;
    nonAudioGzipBytes += rec.gzipBytes;
    if (rel.startsWith('assets/') && rel.endsWith('.js')) {
      jsChunks.push(rec);
    }
  }

  // 若 public/assets/audio/sfx 存在而 dist 中尚未出现，亦纳入 SFX 体积上限检查
  if (publicDir) {
    const publicSfxDir = resolve(publicDir, 'assets/audio/sfx');
    if (existsSync(publicSfxDir)) {
      let publicSfxBytes = 0;
      for (const fullPath of walkFiles(publicSfxDir)) {
        publicSfxBytes += statSync(fullPath).size;
      }
      sfxTotalBytes = Math.max(sfxTotalBytes, publicSfxBytes);
    }
  }

  if (nonAudioTotalBytes > NON_AUDIO_DIST_BUDGET_BYTES) {
    violations.push(
      `Non-audio dist bundle exceeds 3 MiB budget (${nonAudioTotalBytes} > ${NON_AUDIO_DIST_BUDGET_BYTES})`,
    );
  }
  if (sfxTotalBytes > SFX_BUDGET_BYTES) {
    violations.push(
      `SFX assets exceed 500 KiB budget (${sfxTotalBytes} > ${SFX_BUDGET_BYTES})`,
    );
  }

  // 解析 dist/index.html 首屏同步入口资源与 Pixi 解耦验证
  const entrySyncAssets: FileSizeRecord[] = [];
  const entryJsChunkNames = new Set<string>();
  let entrySyncTotalBytes = 0;
  let entrySyncGzipBytes = 0;
  let pixiDecoupledFromEntry = true;

  const indexHtmlPath = resolve(distDir, 'index.html');
  if (!existsSync(indexHtmlPath)) {
    violations.push('dist/index.html is missing');
    pixiDecoupledFromEntry = false;
  } else {
    const html = readFileSync(indexHtmlPath, 'utf8');
    const assetRefs = new Set<string>();
    const scriptRe = /<script\b[^>]*\bsrc=['"]([^'"]+)['"][^>]*>/gi;
    const linkRe = /<link\b[^>]*\brel=['"](?:stylesheet|modulepreload)['"][^>]*>/gi;
    let m: RegExpExecArray | null;

    while ((m = scriptRe.exec(html)) !== null) {
      if (m[1]) assetRefs.add(m[1]);
    }
    while ((m = linkRe.exec(html)) !== null) {
      const hrefMatch = /\bhref=['"]([^'"]+)['"]/i.exec(m[0]);
      if (hrefMatch?.[1]) assetRefs.add(hrefMatch[1]);
    }

    for (const ref of assetRefs) {
      if (/^(?:https?:)?\/\//i.test(ref)) continue;
      const cleanRel = ref.replace(/^(?:\.\/|\/)+/, '');
      if (cleanRel.toLowerCase().includes('vendor-pixi')) {
        pixiDecoupledFromEntry = false;
        violations.push(`First-paint index.html synchronously references Pixi chunk: ${cleanRel}`);
      }
      if (cleanRel.startsWith('assets/') && cleanRel.endsWith('.js')) {
        entryJsChunkNames.add(cleanRel.replace(/^assets\//, ''));
      }
      const targetPath = resolve(distDir, cleanRel);
      if (existsSync(targetPath)) {
        const rec = measureFile(distDir, targetPath, true);
        entrySyncAssets.push(rec);
        entrySyncTotalBytes += rec.rawBytes;
        entrySyncGzipBytes += rec.gzipBytes;
      }
    }
  }

  // 构建 JS 分块静态 import 图（同时覆盖 `from "./..."` 与副作用 `import "./..."` / `import"./..."`）
  const chunkAdj = new Map<string, string[]>();
  const chunkContentMap = new Map<string, string>();
  for (const chunk of jsChunks) {
    const fileName = chunk.path.replace(/^assets\//, '');
    const content = readFileSync(resolve(distDir, chunk.path), 'utf8');
    chunkContentMap.set(fileName, content);
    const deps = new Set<string>();
    const staticFromRe = /\bfrom\s*['"]\.\/([^'"]+\.js)['"]/g;
    const sideEffectImportRe = /\bimport\s*['"]\.\/([^'"]+\.js)['"]/g;
    let im: RegExpExecArray | null;
    while ((im = staticFromRe.exec(content)) !== null) {
      if (im[1] && im[1] !== fileName) {
        deps.add(im[1]);
      }
    }
    while ((im = sideEffectImportRe.exec(content)) !== null) {
      if (im[1] && im[1] !== fileName) {
        deps.add(im[1]);
      }
    }
    chunkAdj.set(fileName, [...deps]);
  }

  // 从首屏入口 JS 分块出发做静态可达性遍历，验证首屏同步图绝不传递引入 vendor-pixi 或内联 PixiJS
  const reachableFromEntry = new Set<string>();
  const bfsQueue: string[] = [...entryJsChunkNames];
  for (let i = 0; i < bfsQueue.length; i += 1) {
    const current = bfsQueue[i]!;
    if (reachableFromEntry.has(current)) continue;
    reachableFromEntry.add(current);
    for (const dep of chunkAdj.get(current) ?? []) {
      if (!reachableFromEntry.has(dep)) {
        bfsQueue.push(dep);
      }
    }
  }

  for (const chunkName of reachableFromEntry) {
    if (chunkName.toLowerCase().includes('vendor-pixi')) {
      pixiDecoupledFromEntry = false;
      if (!entryJsChunkNames.has(chunkName)) {
        violations.push(
          `First-paint entry chunk transitively imports Pixi chunk: assets/${chunkName}`,
        );
      }
      continue;
    }
    const content = chunkContentMap.get(chunkName);
    if (content && (content.includes('PixiJS') || content.includes('ParticleContainer'))) {
      pixiDecoupledFromEntry = false;
      violations.push(
        `PixiJS appears bundled into entry-reachable chunk assets/${chunkName}`,
      );
    }
  }

  const circularChunkCycles: string[] = [];
  const visitState = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const dfs = (node: string): void => {
    visitState.set(node, 1);
    stack.push(node);
    for (const next of chunkAdj.get(node) ?? []) {
      const st = visitState.get(next) ?? 0;
      if (st === 1) {
        const startIdx = stack.indexOf(next);
        const cycle = [...stack.slice(startIdx), next].join(' -> ');
        if (!circularChunkCycles.includes(cycle)) {
          circularChunkCycles.push(cycle);
          violations.push(`Circular static JS chunk dependency detected: ${cycle}`);
        }
      } else if (st === 0 && chunkAdj.has(next)) {
        dfs(next);
      }
    }
    stack.pop();
    visitState.set(node, 2);
  };
  for (const node of chunkAdj.keys()) {
    if ((visitState.get(node) ?? 0) === 0) {
      dfs(node);
    }
  }

  return {
    passed: violations.length === 0,
    distExists: true,
    nonAudioTotalBytes,
    nonAudioGzipBytes,
    nonAudioBudgetBytes: NON_AUDIO_DIST_BUDGET_BYTES,
    sfxTotalBytes,
    sfxBudgetBytes: SFX_BUDGET_BYTES,
    bgmTracks,
    bgmTrackBudgetBytes: BGM_TRACK_BUDGET_BYTES,
    entrySyncAssets,
    entrySyncTotalBytes,
    entrySyncGzipBytes,
    pixiDecoupledFromEntry,
    circularChunkCycles,
    jsChunks,
    violations,
  };
}

export function auditZeroCdn(projectRoot: string, distDir: string): ZeroCdnAuditResult {
  const violations: string[] = [];
  let cspHasSelf = false;

  const checkHeadersFile = (filePath: string, label: string): void => {
    if (!existsSync(filePath)) return;
    const content = readFileSync(filePath, 'utf8');
    if (content.includes("default-src 'self'")) {
      cspHasSelf = true;
    }
    const urlMatches = content.match(/https?:\/\/[^\s'"]+/gi) ?? [];
    for (const url of urlMatches) {
      violations.push(`${label} contains external URL: ${url}`);
    }
    for (const match of content.matchAll(HEADER_PROTOCOL_RELATIVE_URL_RE)) {
      if (match[1]) {
        violations.push(`${label} contains external URL: ${match[1]}`);
      }
    }
    for (const wildcard of findCspSchemeWildcards(content)) {
      violations.push(`${label} CSP contains forbidden bare scheme wildcard: ${wildcard}`);
    }
  };

  const publicHeaders = resolve(projectRoot, 'public/_headers');
  const distHeaders = resolve(distDir, '_headers');
  checkHeadersFile(publicHeaders, 'public/_headers');
  if (existsSync(distHeaders)) {
    checkHeadersFile(distHeaders, 'dist/_headers');
  }
  if (!cspHasSelf) {
    violations.push("Missing Content-Security-Policy default-src 'self' in _headers");
  }

  const checkHtmlFile = (filePath: string, label: string): void => {
    if (!existsSync(filePath)) return;
    const html = readFileSync(filePath, 'utf8');
    for (const u of findExternalUrls(html)) {
      violations.push(`${label} references external URL: ${u}`);
    }
  };

  checkHtmlFile(resolve(projectRoot, 'index.html'), 'index.html');
  checkHtmlFile(resolve(distDir, 'index.html'), 'dist/index.html');

  // 扫描 src/（使用字符串字面量感知注释剥离，保留引号与 CSS url() 中的 https:// 与协议相对 //，仅排除精确 SVG XMLNS）
  const srcDir = resolve(projectRoot, 'src');
  if (existsSync(srcDir)) {
    for (const file of walkFiles(srcDir)) {
      if (!SOURCE_EXTENSIONS.some((ext) => file.endsWith(ext))) continue;
      const code = stripComments(readFileSync(file, 'utf8'), file.endsWith('.css'));
      for (const u of findExternalUrls(code)) {
        violations.push(`${normalizePosix(relative(projectRoot, file))} contains external URL: ${u}`);
      }
    }
  }

  // 扫描 dist/assets/*.css 与 *.js
  if (existsSync(distDir)) {
    const activeNetworkRe =
      /(?:@import\s+(?:url\()?['"]?|url\(\s*['"]?|\bfetch\s*\(\s*['"`]|\bnew\s+Audio\s*\(\s*['"`]|(?:src|href)\s*=\s*['"])((?:https?:\/\/[^\s'"`<>)\]]+|\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?:[:/][^\s'"`<>)\]]*)?))/gi;
    for (const file of walkFiles(distDir)) {
      const rel = normalizePosix(relative(distDir, file));
      if (!rel.endsWith('.js') && !rel.endsWith('.css')) continue;
      const content = readFileSync(file, 'utf8');
      const lower = content.toLowerCase();
      for (const host of KNOWN_EXTERNAL_CDN_HOSTS) {
        if (lower.includes(host)) {
          violations.push(`dist/${rel} references known external CDN host: ${host}`);
        }
      }
      for (const match of content.matchAll(activeNetworkRe)) {
        const url = match[1];
        if (url && !ALLOWED_SVG_NAMESPACE_RE.test(url)) {
          violations.push(`dist/${rel} contains active external URL pattern: ${match[0]}`);
        }
      }
    }
  }

  return {
    passed: violations.length === 0,
    cspHasSelf,
    violations,
  };
}

export function auditDevTreeShake(distDir: string): DevTreeShakeAuditResult {
  const matches: Array<{ readonly file: string; readonly symbol: string }> = [];
  if (!existsSync(distDir)) {
    return {
      passed: false,
      scannedJsFiles: 0,
      matches: [{ file: 'dist', symbol: 'DIST_MISSING' }],
    };
  }
  const assetsDir = resolve(distDir, 'assets');
  const jsFiles = walkFiles(existsSync(assetsDir) ? assetsDir : distDir).filter((f) =>
    f.endsWith('.js'),
  );

  for (const file of jsFiles) {
    const content = readFileSync(file, 'utf8');
    const rel = normalizePosix(relative(distDir, file));
    for (const symbol of FORBIDDEN_DEV_SYMBOLS) {
      if (content.includes(symbol)) {
        matches.push({ file: rel, symbol });
      }
    }
  }

  return {
    passed: jsFiles.length > 0 && matches.length === 0,
    scannedJsFiles: jsFiles.length,
    matches,
  };
}

export function auditStaticRedlines(projectRoot: string): StaticRedlineAuditResult {
  const violations: string[] = [];
  const srcDir = resolve(projectRoot, 'src');
  if (!existsSync(srcDir)) {
    return {
      passed: false,
      scannedSourceFiles: 0,
      violations: [`src directory not found at ${srcDir}`],
    };
  }

  const files = walkFiles(srcDir).filter((f) =>
    ['.ts', '.tsx', '.mts', '.mjs', '.js'].some((ext) => f.endsWith(ext)),
  );

  const emojiRe = /\p{Extended_Pictographic}/u;
  const forbiddenRegressionChecks: ReadonlyArray<{ readonly label: string; readonly re: RegExp }> = [
    { label: 'deprecated valuation score bar (总估值分)', re: /总估值分/ },
    {
      label: 'deprecated buyout counter-bid modal',
      re: /原主加价反制|加价反制弹窗|\bcounterBid\b|\bCOUNTER_BID\b/,
    },
    { label: 'deprecated fast-forward control', re: /一键快进|\bfastForward\b|\bFAST_FORWARD\b/ },
    {
      label: 'deprecated playback speed toggle',
      re: /1x\/2x|2x\/4x|\bplaybackSpeed\b|\bspeedMultiplier\b|\bsetPlaybackSpeed\b/,
    },
  ];

  for (const file of files) {
    const rel = normalizePosix(relative(projectRoot, file));
    const code = stripComments(readFileSync(file, 'utf8'));

    if (rel.startsWith('src/engine/') || rel.startsWith('src/ai/')) {
      if (/\bMath\s*\.\s*random\s*\(/.test(code) || /\bMath\s*\[\s*['"]random['"]\s*\]/.test(code)) {
        violations.push(`${rel}: forbidden Math.random() in engine/ai`);
      }
    }

    if (rel.startsWith('src/renderer/') || rel.startsWith('src/ai/')) {
      if (/\blogger\s*\./.test(code) || /from\s+['"](?:\.\.\/)+utils\/logger(?:\.ts)?['"]/.test(code)) {
        violations.push(`${rel}: forbidden logger.* in hot path`);
      }
    }

    if (rel.startsWith('src/ui/') || rel.startsWith('src/renderer/')) {
      if (emojiRe.test(code)) {
        violations.push(`${rel}: forbidden native Emoji`);
      }
    }

    if (rel.startsWith('src/storage/')) {
      if (/from\s+['"](?:\.\.\/)+(?:ui|renderer|state|ai|audio|assets)(?:\/[^'"]*)?['"]/.test(code)) {
        violations.push(`${rel}: forbidden reverse/assets dependency in src/storage`);
      }
    }

    if (/\bdecodeAudioData\b/.test(code)) {
      violations.push(`${rel}: forbidden decodeAudioData usage`);
    }

    for (const check of forbiddenRegressionChecks) {
      if (check.re.test(code)) {
        violations.push(`${rel}: matched ${check.label}`);
      }
    }
  }

  const audioManagerPath = resolve(projectRoot, 'src/audio/audioManager.ts');
  if (existsSync(audioManagerPath)) {
    const audioCode = stripComments(readFileSync(audioManagerPath, 'utf8'));
    if (!/\.preload\s*=\s*['"]none['"]/.test(audioCode)) {
      violations.push("src/audio/audioManager.ts: missing HTML5 Audio preload = 'none'");
    }
  } else {
    violations.push('src/audio/audioManager.ts not found');
  }

  return {
    passed: violations.length === 0,
    scannedSourceFiles: files.length,
    violations,
  };
}

class InMemoryBenchmarkStorage implements StorageLike {
  private readonly store = new Map<string, string>();
  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
}

/**
 * 构造 68 格中后期高密度满建筑战局状态（6 名玩家、满编道具、大量 Lv.1–Lv.4 要塞/奇观、
 * 浮桥开合、路障、猜拳机器人奖池、遗物与挂起交互），用于复现真实重负载存盘耗时基准。
 */
export function buildDenseLateGameState(): { readonly state: GameState; readonly ownedCount: number } {
  const config: GameConfig = {
    map: ARCHIPELAGO_V2_MAP,
    balance: DEFAULT_BALANCE_CONFIG,
  };
  const aiIds = selectAiProfiles(5);
  const base = createInitialGameState(
    {
      seed: 'budget-audit-late-game-66',
      humanName: '满建压测领主',
      aiPlayerIds: aiIds,
      ruleProfile: 'solo',
      pressureMode: 'standard',
      victoryMode: 'dual',
      cashGoal: 25000,
    },
    config,
  );

  const playerIds = base.playerOrder;
  const nextNodes: Record<NodeId, NodeRuntimeState> = {};
  let ownedCount = 0;
  let buyableIdx = 0;

  for (const mapNode of ARCHIPELAGO_V2_MAP.nodes) {
    const rt = base.nodes[mapNode.id]!;
    if (isBuyableTerrain(rt.terrain)) {
      const ownerId: PlayerId = playerIds[buyableIdx % playerIds.length]!;
      const level = (buyableIdx % 4) + 1;
      const evolution =
        level === 4 ? (buyableIdx % 2 === 0 ? 'fortress' : 'wonder') : null;
      nextNodes[mapNode.id] = {
        ...rt,
        ownerId,
        level,
        evolution,
        mortgaged: buyableIdx % 9 === 0,
        secretDiscovered: true,
        barricadeOwnerId: buyableIdx % 7 === 0 ? ownerId : null,
        rpsRobotPool: buyableIdx % 11 === 0 ? 168 : null,
      };
      ownedCount += 1;
      buyableIdx += 1;
    } else {
      nextNodes[mapNode.id] = {
        ...rt,
        secretDiscovered: true,
        cooldownRemaining: mapNode.terrain === 'supply' ? 2 : 0,
      };
    }
  }

  const fullItems: readonly ItemId[] = ITEM_IDS.slice(0, 8);
  const nextPlayers: Record<PlayerId, PlayerState> = {};
  for (let i = 0; i < playerIds.length; i += 1) {
    const pid = playerIds[i]!;
    const p = base.players[pid]!;
    nextPlayers[pid] = {
      ...p,
      position: ARCHIPELAGO_V2_MAP.nodes[(i * 11) % ARCHIPELAGO_V2_MAP.nodes.length]!.id,
      cash: 8200 + i * 1350,
      timber: 14 + i * 2,
      crystal: 6 + i,
      stamps: ['glacier', 'peninsula', 'lava', 'reef'].slice(0, (i % 4) + 1) as PlayerState['stamps'],
      cumulativeSettledGold: 4800 + i * 1600,
      vaultLevel: Math.min(5, 2 + (i % 4)),
      items: fullItems,
      relics: ALL_RELIC_IDS.slice(i % 3, (i % 3) + 4),
      shieldStacks: 2,
      talents: ['endless_granary', 'wild_exploration', 'iron_defense'],
      completedBounties: [
        'bounty_synergy_start',
        'bounty_hostile_buyout',
        'bounty_lv4_evolution',
      ],
    };
  }

  const nextBridges: Record<string, boolean> = { ...base.bridges };
  ARCHIPELAGO_V2_MAP.bridges.forEach((b, idx) => {
    nextBridges[b.id] = idx % 2 === 0;
  });

  const state: GameState = {
    ...base,
    turn: 34,
    weather: 'storm_market',
    players: nextPlayers,
    nodes: nextNodes,
    bridges: nextBridges,
    pendingInteraction: {
      kind: 'DEBT_LIQUIDATION',
      playerId: 'human',
      creditorId: aiIds[0]!,
      amountDue: 1840,
      resumeStep: {
        kind: 'AFTER_ROBOT_DUEL',
        nodeId: 'lava_02',
        remainingSteps: 3,
        reversedFromNodeId: 'lava_01',
        robotReversalsThisMove: 1,
      },
    },
  };

  return { state, ownedCount };
}

export function benchmarkPersistenceWrite(iterations = 50): PersistenceBenchmarkResult {
  const safeIters = Math.max(5, Math.floor(iterations));
  const { state, ownedCount } = buildDenseLateGameState();
  const storage = new InMemoryBenchmarkStorage();
  const persistence = createPersistenceManager({ storage });

  // Warmup JIT & Zod schema caches
  for (let i = 0; i < 5; i += 1) {
    persistence.saveActiveRun(state);
  }

  const samples: number[] = [];
  for (let i = 0; i < safeIters; i += 1) {
    const start = performance.now();
    const res = persistence.saveActiveRun(state);
    const elapsed = performance.now() - start;
    if (!res.ok) {
      throw new Error(`Persistence benchmark failed during saveActiveRun: ${res.error.code}`);
    }
    samples.push(elapsed);
  }

  const sorted = [...samples].sort((a, b) => a - b);
  const p95Index = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  const minMs = Number((sorted[0] ?? 0).toFixed(3));
  const avgMs = Number(
    (samples.reduce((sum, v) => sum + v, 0) / Math.max(1, samples.length)).toFixed(3),
  );
  const p95Ms = Number((sorted[p95Index] ?? 0).toFixed(3));
  const maxMs = Number((sorted[sorted.length - 1] ?? 0).toFixed(3));
  const payload = storage.getItem('dafuwen:v1:active-run') ?? '';
  const payloadBytes = Buffer.byteLength(payload, 'utf8');

  return {
    passed: p95Ms < PERSISTENCE_P95_BUDGET_MS && maxMs < PERSISTENCE_P95_BUDGET_MS,
    iterations: safeIters,
    nodeCount: Object.keys(state.nodes).length,
    ownedNodeCount: ownedCount,
    payloadBytes,
    minMs,
    avgMs,
    p95Ms,
    maxMs,
    budgetMs: PERSISTENCE_P95_BUDGET_MS,
  };
}

export function parseCloudflareHeaders(content: string): Map<string, Map<string, string[]>> {
  const blocks = new Map<string, Map<string, string[]>>();
  let currentPath: string | null = null;
  const lines = content.split(/\r?\n/);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const isIndented = rawLine.startsWith(' ') || rawLine.startsWith('\t');
    if (!isIndented) {
      currentPath = trimmed;
      if (!blocks.has(currentPath)) {
        blocks.set(currentPath, new Map());
      }
      continue;
    }

    if (!currentPath) continue;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) continue;

    const headerName = trimmed.slice(0, colonIdx).trim().toLowerCase();
    const headerValue = trimmed.slice(colonIdx + 1).trim();
    const map = blocks.get(currentPath)!;
    const list = map.get(headerName) ?? [];
    list.push(headerValue);
    map.set(headerName, list);
  }

  return blocks;
}

export function auditCloudflareDelivery(
  projectRoot: string,
  distDir: string,
): CloudflareDeliveryAuditResult {
  const violations: string[] = [];
  const checkedHeadersFiles: string[] = [];
  const emojiRe = /\p{Extended_Pictographic}/u;

  const verifyHeadersFile = (filePath: string, label: string): void => {
    if (!existsSync(filePath)) {
      violations.push(`${label} not found`);
      return;
    }
    checkedHeadersFiles.push(label);
    const content = readFileSync(filePath, 'utf8');
    const blocks = parseCloudflareHeaders(content);

    const getHeaderValues = (pathKey: string, headerKey: string): string[] => {
      const block = blocks.get(pathKey);
      if (!block) return [];
      return block.get(headerKey.toLowerCase()) ?? [];
    };

    const requireBlockHeader = (
      pathKey: string,
      headerKey: string,
      predicate: (val: string) => boolean,
      desc: string,
    ): void => {
      const vals = getHeaderValues(pathKey, headerKey);
      if (vals.length === 0 || !vals.some(predicate)) {
        violations.push(`${label} [${pathKey}] missing or invalid ${headerKey} (${desc})`);
      }
    };

    // 1. /* global security headers
    requireBlockHeader(
      '/*',
      'X-Content-Type-Options',
      (v) => v.toLowerCase() === 'nosniff',
      'nosniff',
    );
    requireBlockHeader(
      '/*',
      'X-Frame-Options',
      (v) => v.toUpperCase() === 'DENY',
      'DENY',
    );
    requireBlockHeader(
      '/*',
      'Referrer-Policy',
      (v) => v.toLowerCase() === 'strict-origin-when-cross-origin',
      'strict-origin-when-cross-origin',
    );
    requireBlockHeader(
      '/*',
      'Content-Security-Policy',
      (v) => v.includes("default-src 'self'"),
      "default-src 'self'",
    );

    // 2. HTML entrypoints must-revalidate
    for (const htmlPath of ['/', '/index.html']) {
      requireBlockHeader(
        htmlPath,
        'Cache-Control',
        (v) => /\bmax-age=0\b/i.test(v) && /\bmust-revalidate\b/i.test(v),
        'max-age=0, must-revalidate',
      );
    }

    // 3. Immutable hashed JS/CSS assets
    for (const assetPath of ['/assets/*.js', '/assets/*.css']) {
      requireBlockHeader(
        assetPath,
        'Cache-Control',
        (v) => /\bmax-age=31536000\b/i.test(v) && /\bimmutable\b/i.test(v),
        'max-age=31536000, immutable',
      );
    }

    // 4. Streaming BGM cache + Range support
    requireBlockHeader(
      '/assets/audio/bgm/*',
      'Cache-Control',
      (v) => /\bmax-age=\d+\b/i.test(v),
      'Cache-Control max-age',
    );
    requireBlockHeader(
      '/assets/audio/bgm/*',
      'Accept-Ranges',
      (v) => v.toLowerCase() === 'bytes',
      'bytes',
    );
  };

  verifyHeadersFile(resolve(projectRoot, 'public/_headers'), 'public/_headers');
  const distExists = existsSync(distDir);
  if (distExists) {
    verifyHeadersFile(resolve(distDir, '_headers'), 'dist/_headers');
  }

  const verifyFaviconFile = (filePath: string, label: string): number | null => {
    if (!existsSync(filePath)) {
      violations.push(`${label} not found`);
      return null;
    }
    const buf = readFileSync(filePath);
    const bytes = buf.byteLength;
    if (bytes === 0) {
      violations.push(`${label} is empty`);
    } else if (bytes > FAVICON_MAX_BYTES) {
      violations.push(`${label} exceeds ${FAVICON_MAX_BYTES} B limit (${bytes} B)`);
    }
    const text = buf.toString('utf8');
    if (!/<svg\b/i.test(text)) {
      violations.push(`${label} does not contain a valid <svg> root`);
    }
    for (const u of findExternalUrls(text)) {
      violations.push(`${label} contains external URL: ${u}`);
    }
    if (emojiRe.test(text)) {
      violations.push(`${label} contains forbidden native Emoji`);
    }
    return bytes;
  };

  const faviconPublicBytes =
    verifyFaviconFile(resolve(projectRoot, 'public/favicon.svg'), 'public/favicon.svg') ?? 0;
  const faviconDistBytes = distExists
    ? verifyFaviconFile(resolve(distDir, 'favicon.svg'), 'dist/favicon.svg')
    : null;

  const verifyHtmlFaviconLink = (filePath: string, label: string): void => {
    if (!existsSync(filePath)) {
      violations.push(`${label} not found`);
      return;
    }
    const html = readFileSync(filePath, 'utf8');
    const linkTags = html.match(/<link\b[^>]*>/gi) ?? [];
    const hasIconLink = linkTags.some(
      (tag) =>
        /\brel\s*=\s*['"]icon['"]/i.test(tag) &&
        /\bhref\s*=\s*['"]\.?\/favicon\.svg['"]/i.test(tag),
    );
    if (!hasIconLink) {
      violations.push(`${label} missing <link rel="icon" ... href="/favicon.svg"> registration`);
    }
  };

  verifyHtmlFaviconLink(resolve(projectRoot, 'index.html'), 'index.html');
  if (distExists) {
    verifyHtmlFaviconLink(resolve(distDir, 'index.html'), 'dist/index.html');
  }

  return {
    passed: violations.length === 0,
    checkedHeadersFiles,
    faviconPublicBytes,
    faviconDistBytes,
    violations,
  };
}

export function runFullBudgetAudit(
  projectRoot: string,
  distDir: string = resolve(projectRoot, 'dist'),
): FullBudgetAuditReport {
  const publicDir = resolve(projectRoot, 'public');
  const distBudgets = auditDistBudgets(distDir, publicDir);
  const zeroCdn = auditZeroCdn(projectRoot, distDir);
  const devTreeShake = auditDevTreeShake(distDir);
  const staticRedlines = auditStaticRedlines(projectRoot);
  const persistenceBenchmark = benchmarkPersistenceWrite(50);
  const cloudflareDelivery = auditCloudflareDelivery(projectRoot, distDir);

  const passed =
    distBudgets.passed &&
    zeroCdn.passed &&
    devTreeShake.passed &&
    staticRedlines.passed &&
    persistenceBenchmark.passed &&
    cloudflareDelivery.passed;

  return {
    passed,
    generatedAt: new Date().toISOString(),
    distBudgets,
    zeroCdn,
    devTreeShake,
    staticRedlines,
    persistenceBenchmark,
    cloudflareDelivery,
  };
}
