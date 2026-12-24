import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ARCHIPELAGO_V2_MAP } from '../../src/config/mapArchipelagoV2.ts';
import {
  auditCloudflareDelivery,
  auditDevTreeShake,
  auditDistBudgets,
  auditStaticRedlines,
  auditZeroCdn,
  benchmarkPersistenceWrite,
  NON_AUDIO_DIST_BUDGET_BYTES,
  PERSISTENCE_P95_BUDGET_MS,
  SFX_BUDGET_BYTES,
} from '../../scripts/budgetAuditCore.ts';

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('Story 5.2 — budgetAuditCore 自动化硬预算与红线审计单测', () => {
  it('auditDistBudgets 在合规产物夹具下通过，且验证首屏与 PixiJS 懒加载解耦', () => {
    const root = createTempDir('dafuwen-dist-ok-');
    const dist = join(root, 'dist');
    mkdirSync(join(dist, 'assets/audio/bgm'), { recursive: true });

    writeFileSync(
      join(dist, 'index.html'),
      '<!doctype html><html><head><link rel="stylesheet" href="/assets/index.css"><script type="module" src="/assets/index.js"></script></head><body></body></html>',
    );
    writeFileSync(join(dist, 'assets/index.css'), 'body{color:#3a2b1f}');
    writeFileSync(join(dist, 'assets/index.js'), 'console.log("lobby-entry");');
    writeFileSync(join(dist, 'assets/vendor-pixi-abc.js'), '/* lazy pixi chunk */');
    writeFileSync(join(dist, 'assets/audio/bgm/track.m4a'), Buffer.alloc(1024 * 128));

    const res = auditDistBudgets(dist);
    expect(res.passed).toBe(true);
    expect(res.pixiDecoupledFromEntry).toBe(true);
    expect(res.nonAudioTotalBytes).toBeLessThan(NON_AUDIO_DIST_BUDGET_BYTES);
    expect(res.sfxTotalBytes).toBe(0);
    expect(res.bgmTracks).toHaveLength(1);
    expect(res.violations).toEqual([]);
  });

  it('auditDistBudgets 在非音频包超 3 MiB、SFX 超 500 KiB 或首屏同步引入 Pixi 时精准失败', () => {
    const root = createTempDir('dafuwen-dist-fail-');
    const dist = join(root, 'dist');
    mkdirSync(join(dist, 'assets/audio/sfx'), { recursive: true });

    writeFileSync(
      join(dist, 'index.html'),
      '<!doctype html><html><head><script type="module" src="/assets/vendor-pixi-bad.js"></script></head><body></body></html>',
    );
    writeFileSync(join(dist, 'assets/vendor-pixi-bad.js'), Buffer.alloc(NON_AUDIO_DIST_BUDGET_BYTES + 2048));
    writeFileSync(join(dist, 'assets/audio/sfx/heavy.wav'), Buffer.alloc(SFX_BUDGET_BYTES + 1024));

    const res = auditDistBudgets(dist);
    expect(res.passed).toBe(false);
    expect(res.pixiDecoupledFromEntry).toBe(false);
    expect(res.violations.length).toBeGreaterThanOrEqual(3);
    expect(res.violations.some((v) => v.includes('3 MiB'))).toBe(true);
    expect(res.violations.some((v) => v.includes('500 KiB'))).toBe(true);
  });

  it('auditDistBudgets 检出 JS 分块间的静态循环依赖以防止运行时 TDZ 崩溃', () => {
    const root = createTempDir('dafuwen-dist-cycle-');
    const dist = join(root, 'dist');
    mkdirSync(join(dist, 'assets'), { recursive: true });

    writeFileSync(
      join(dist, 'index.html'),
      '<!doctype html><html><head><script type="module" src="/assets/index.js"></script></head><body></body></html>',
    );
    writeFileSync(join(dist, 'assets/index.js'), 'export const app = 1;');
    writeFileSync(join(dist, 'assets/chunk-a.js'), 'import{b}from"./chunk-b.js";export const a=b;');
    writeFileSync(join(dist, 'assets/chunk-b.js'), 'import{a}from"./chunk-a.js";export const b=a;');

    const res = auditDistBudgets(dist);
    expect(res.passed).toBe(false);
    expect(res.circularChunkCycles.length).toBeGreaterThanOrEqual(1);
    expect(res.violations.some((v) => v.includes('Circular static JS chunk dependency'))).toBe(true);
  });

  it('auditDistBudgets 检出入口块通过 from 或副作用 import 传递引入 vendor-pixi 与副作用循环依赖', () => {
    // 1. 传递 `from "./vendor-pixi-*.js"`（index.html 未直接引用 vendor-pixi）
    const rootTransitive = createTempDir('dafuwen-dist-trans-pixi-');
    const distTransitive = join(rootTransitive, 'dist');
    mkdirSync(join(distTransitive, 'assets'), { recursive: true });
    writeFileSync(
      join(distTransitive, 'index.html'),
      '<!doctype html><html><head><script type="module" src="/assets/index.js"></script></head><body></body></html>',
    );
    writeFileSync(join(distTransitive, 'assets/index.js'), 'import{h}from"./helper.js";console.log(h);');
    writeFileSync(join(distTransitive, 'assets/helper.js'), 'import{p}from"./vendor-pixi-1.js";export const h=p;');
    writeFileSync(join(distTransitive, 'assets/vendor-pixi-1.js'), 'export const p=1;');

    const transitiveRes = auditDistBudgets(distTransitive);
    expect(transitiveRes.passed).toBe(false);
    expect(transitiveRes.pixiDecoupledFromEntry).toBe(false);
    expect(
      transitiveRes.violations.some((v) => v.includes('transitively imports Pixi chunk')),
    ).toBe(true);

    // 2. 副作用 `import"./vendor-pixi-2.js"`（无空格、无 from）
    const rootSideEffect = createTempDir('dafuwen-dist-sideeffect-pixi-');
    const distSideEffect = join(rootSideEffect, 'dist');
    mkdirSync(join(distSideEffect, 'assets'), { recursive: true });
    writeFileSync(
      join(distSideEffect, 'index.html'),
      '<!doctype html><html><head><script type="module" src="/assets/index.js"></script></head><body></body></html>',
    );
    writeFileSync(join(distSideEffect, 'assets/index.js'), 'import"./vendor-pixi-2.js";export const x=1;');
    writeFileSync(join(distSideEffect, 'assets/vendor-pixi-2.js'), 'console.log("pixi");');

    const sideEffectRes = auditDistBudgets(distSideEffect);
    expect(sideEffectRes.passed).toBe(false);
    expect(sideEffectRes.pixiDecoupledFromEntry).toBe(false);

    // 3. 副作用循环依赖 `import"./b.js"` <-> `import"./a.js"`
    const rootSideCycle = createTempDir('dafuwen-dist-sidecycle-');
    const distSideCycle = join(rootSideCycle, 'dist');
    mkdirSync(join(distSideCycle, 'assets'), { recursive: true });
    writeFileSync(
      join(distSideCycle, 'index.html'),
      '<!doctype html><html><head><script type="module" src="/assets/index.js"></script></head><body></body></html>',
    );
    writeFileSync(join(distSideCycle, 'assets/index.js'), 'export const ok=1;');
    writeFileSync(join(distSideCycle, 'assets/a.js'), 'import"./b.js";');
    writeFileSync(join(distSideCycle, 'assets/b.js'), 'import"./a.js";');

    const sideCycleRes = auditDistBudgets(distSideCycle);
    expect(sideCycleRes.passed).toBe(false);
    expect(sideCycleRes.circularChunkCycles.length).toBeGreaterThanOrEqual(1);
  });

  it('auditDistBudgets 兼容 index.html 中的相对 ./assets/... 资源引用并精准识别首屏 Pixi 违规', () => {
    const okRoot = createTempDir('dafuwen-dist-rel-ok-');
    const okDist = join(okRoot, 'dist');
    mkdirSync(join(okDist, 'assets'), { recursive: true });
    writeFileSync(
      join(okDist, 'index.html'),
      '<!doctype html><html><head><link rel="stylesheet" href="./assets/index.css"><script type="module" src="./assets/index.js"></script></head><body></body></html>',
    );
    writeFileSync(join(okDist, 'assets/index.css'), 'body{color:#3a2b1f}');
    writeFileSync(join(okDist, 'assets/index.js'), 'console.log("relative-entry");');

    const okRes = auditDistBudgets(okDist);
    expect(okRes.passed).toBe(true);
    expect(okRes.pixiDecoupledFromEntry).toBe(true);
    expect(okRes.entrySyncAssets.map((a) => a.path).sort()).toEqual([
      'assets/index.css',
      'assets/index.js',
    ]);
    expect(okRes.entrySyncTotalBytes).toBeGreaterThan(0);

    const badRoot = createTempDir('dafuwen-dist-rel-pixi-');
    const badDist = join(badRoot, 'dist');
    mkdirSync(join(badDist, 'assets'), { recursive: true });
    writeFileSync(
      join(badDist, 'index.html'),
      '<!doctype html><html><head><script type="module" src="./assets/vendor-pixi-bad.js"></script></head><body></body></html>',
    );
    writeFileSync(join(badDist, 'assets/vendor-pixi-bad.js'), 'export const p = 1;');

    const badRes = auditDistBudgets(badDist);
    expect(badRes.passed).toBe(false);
    expect(badRes.pixiDecoupledFromEntry).toBe(false);
    expect(badRes.violations.some((v) => v.includes('assets/vendor-pixi-bad.js'))).toBe(true);
  });

  it('auditZeroCdn 检出外链 CDN、外链字体与缺失 CSP，并对 SVG XMLNS 零误报', () => {
    const cleanRoot = createTempDir('dafuwen-cdn-ok-');
    const cleanDist = join(cleanRoot, 'dist');
    mkdirSync(join(cleanRoot, 'public'), { recursive: true });
    mkdirSync(join(cleanRoot, 'src'), { recursive: true });
    mkdirSync(join(cleanDist, 'assets'), { recursive: true });

    writeFileSync(
      join(cleanRoot, 'public/_headers'),
      "/*\n  Content-Security-Policy: default-src 'self'; script-src 'self'\n",
    );
    writeFileSync(join(cleanRoot, 'index.html'), '<!doctype html><html><body></body></html>');
    writeFileSync(
      join(cleanRoot, 'src/icon.ts'),
      'export const ns = "http://www.w3.org/2000/svg";',
    );
    writeFileSync(join(cleanDist, 'index.html'), '<!doctype html><html><body></body></html>');
    writeFileSync(join(cleanDist, 'assets/app.js'), 'export const x = 1;');

    const okRes = auditZeroCdn(cleanRoot, cleanDist);
    expect(okRes.passed).toBe(true);
    expect(okRes.cspHasSelf).toBe(true);
    expect(okRes.violations).toEqual([]);

    // 注入外链字体 CDN 到 dist/assets/app.css 应直接触发失败
    writeFileSync(
      join(cleanDist, 'assets/app.css'),
      '@import url("https://fonts.googleapis.com/css2?family=Inter");',
    );
    const badRes = auditZeroCdn(cleanRoot, cleanDist);
    expect(badRes.passed).toBe(false);
    expect(badRes.violations.some((v) => v.includes('fonts.googleapis.com'))).toBe(true);

    // 回归 B1: 注入外链 URL 到 src/*.ts 与 src/*.css（含引号及无引号 url()）必须被字符串感知剥离器精准检出
    const srcLeakRoot = createTempDir('dafuwen-cdn-src-leak-');
    const srcLeakDist = join(srcLeakRoot, 'dist');
    mkdirSync(join(srcLeakRoot, 'public'), { recursive: true });
    mkdirSync(join(srcLeakRoot, 'src'), { recursive: true });
    mkdirSync(join(srcLeakDist, 'assets'), { recursive: true });
    writeFileSync(
      join(srcLeakRoot, 'public/_headers'),
      "/*\n  Content-Security-Policy: default-src 'self'\n",
    );
    writeFileSync(join(srcLeakRoot, 'index.html'), '<!doctype html><html><body></body></html>');
    writeFileSync(join(srcLeakDist, 'index.html'), '<!doctype html><html><body></body></html>');
    writeFileSync(join(srcLeakDist, 'assets/app.js'), 'export const x = 1;');
    writeFileSync(
      join(srcLeakRoot, 'src/leak.ts'),
      'export const font = "https://fonts.googleapis.com/css2?family=Inter";\n// https://comment-only.example.com',
    );
    writeFileSync(
      join(srcLeakRoot, 'src/leak.css'),
      '@import url("https://cdn.jsdelivr.net/npm/foo/bar.css");\n.bg { background: url(https://unpkg.com/bg.png); }',
    );

    const srcLeakRes = auditZeroCdn(srcLeakRoot, srcLeakDist);
    expect(srcLeakRes.passed).toBe(false);
    expect(srcLeakRes.violations.some((v) => v.includes('src/leak.ts') && v.includes('fonts.googleapis.com'))).toBe(true);
    expect(srcLeakRes.violations.some((v) => v.includes('src/leak.css') && v.includes('cdn.jsdelivr.net'))).toBe(true);
    expect(srcLeakRes.violations.some((v) => v.includes('src/leak.css') && v.includes('unpkg.com'))).toBe(true);
    expect(srcLeakRes.violations.some((v) => v.includes('comment-only.example.com'))).toBe(false);
  });

  it('auditZeroCdn 拦截伪造 SVG 命名空间与协议相对外链，且对普通 // 注释与合法 SVG xmlns 零误报', () => {
    const cleanRoot = createTempDir('dafuwen-cdn-d1-ok-');
    const cleanDist = join(cleanRoot, 'dist');
    mkdirSync(join(cleanRoot, 'public'), { recursive: true });
    mkdirSync(join(cleanRoot, 'src'), { recursive: true });
    mkdirSync(join(cleanDist, 'assets'), { recursive: true });

    writeFileSync(
      join(cleanRoot, 'public/_headers'),
      "/*\n  Content-Security-Policy: default-src 'self'\n",
    );
    writeFileSync(
      join(cleanRoot, 'index.html'),
      '<!doctype html><html><body><svg xmlns="http://www.w3.org/2000/svg"></svg></body></html>',
    );
    writeFileSync(
      join(cleanDist, 'index.html'),
      '<!doctype html><html><body><svg xmlns="https://www.w3.org/2000/svg/"></svg></body></html>',
    );
    writeFileSync(
      join(cleanRoot, 'src/safe.ts'),
      '// foo.bar/baz\nexport const svgNs = "http://www.w3.org/2000/svg";\nexport const note = "// not-a-domain";\n',
    );
    writeFileSync(join(cleanDist, 'assets/app.js'), 'export const ns = "http://www.w3.org/2000/svg";');

    const cleanRes = auditZeroCdn(cleanRoot, cleanDist);
    expect(cleanRes.passed).toBe(true);
    expect(cleanRes.violations).toEqual([]);

    const badRoot = createTempDir('dafuwen-cdn-d1-bad-');
    const badDist = join(badRoot, 'dist');
    mkdirSync(join(badRoot, 'public'), { recursive: true });
    mkdirSync(join(badRoot, 'src'), { recursive: true });
    mkdirSync(join(badDist, 'assets'), { recursive: true });

    writeFileSync(
      join(badRoot, 'public/_headers'),
      "/*\n  Content-Security-Policy: default-src 'self'\n",
    );
    writeFileSync(
      join(badRoot, 'index.html'),
      '<!doctype html><html><head><script src="//cdn.jsdelivr.net/npm/foo.js"></script></head><body></body></html>',
    );
    writeFileSync(join(badDist, 'index.html'), '<!doctype html><html><body></body></html>');
    writeFileSync(
      join(badRoot, 'src/spoof.ts'),
      'export const spoof = "https://evil.example/?ns=w3.org/2000/svg";\nexport const proto = "//cdn.jsdelivr.net/npm/foo.js";\n// foo.bar/baz\n',
    );
    writeFileSync(
      join(badDist, 'assets/app.css'),
      '.x { background: url("https://evil.example/?ns=w3.org/2000/svg"); }',
    );

    const badRes = auditZeroCdn(badRoot, badDist);
    expect(badRes.passed).toBe(false);
    expect(
      badRes.violations.some(
        (v) => v.includes('src/spoof.ts') && v.includes('https://evil.example/?ns=w3.org/2000/svg'),
      ),
    ).toBe(true);
    expect(
      badRes.violations.some(
        (v) => v.includes('src/spoof.ts') && v.includes('//cdn.jsdelivr.net/npm/foo.js'),
      ),
    ).toBe(true);
    expect(
      badRes.violations.some(
        (v) => v.includes('index.html') && v.includes('//cdn.jsdelivr.net/npm/foo.js'),
      ),
    ).toBe(true);
    expect(
      badRes.violations.some(
        (v) => v.includes('dist/assets/app.css') && v.includes('https://evil.example/?ns=w3.org/2000/svg'),
      ),
    ).toBe(true);
    expect(badRes.violations.some((v) => v.includes('foo.bar/baz'))).toBe(false);
  });

  it('auditZeroCdn 拦截 public/_headers 协议相对外链、dist/index.html 伪造 SVG 外链与 SVG 后缀欺骗', () => {
    const root = createTempDir('dafuwen-cdn-r5-');
    const dist = join(root, 'dist');
    mkdirSync(join(root, 'public'), { recursive: true });
    mkdirSync(join(root, 'src'), { recursive: true });
    mkdirSync(join(dist, 'assets'), { recursive: true });

    writeFileSync(
      join(root, 'public/_headers'),
      "/*\n  Content-Security-Policy: default-src 'self' //cdn.example.com/assets;\n",
    );
    writeFileSync(join(root, 'index.html'), '<!doctype html><html><body></body></html>');
    writeFileSync(
      join(dist, 'index.html'),
      '<!doctype html><html><head><script src="https://evil.example/?ns=w3.org/2000/svg"></script></head><body></body></html>',
    );
    writeFileSync(
      join(root, 'src/suffixSpoof.ts'),
      'export const q = "https://www.w3.org/2000/svg?x=1";\nexport const p = "https://www.w3.org/2000/svg/extra";\n',
    );
    writeFileSync(join(dist, 'assets/app.js'), 'export const ok = 1;');

    const res = auditZeroCdn(root, dist);
    expect(res.passed).toBe(false);
    expect(
      res.violations.some(
        (v) => v.includes('public/_headers') && v.includes('//cdn.example.com/assets'),
      ),
    ).toBe(true);
    expect(
      res.violations.some(
        (v) => v.includes('dist/index.html') && v.includes('https://evil.example/?ns=w3.org/2000/svg'),
      ),
    ).toBe(true);
    expect(
      res.violations.some(
        (v) => v.includes('src/suffixSpoof.ts') && v.includes('https://www.w3.org/2000/svg?x=1'),
      ),
    ).toBe(true);
    expect(
      res.violations.some(
        (v) => v.includes('src/suffixSpoof.ts') && v.includes('https://www.w3.org/2000/svg/extra'),
      ),
    ).toBe(true);

    // 拦截 CSP 裸协议通配符 (wss: / ws: / https: / http:)，同时允许 img-src data: blob:
    const cspWildcardRoot = createTempDir('dafuwen-csp-wildcard-');
    const cspWildcardDist = join(cspWildcardRoot, 'dist');
    mkdirSync(join(cspWildcardRoot, 'public'), { recursive: true });
    mkdirSync(join(cspWildcardRoot, 'src'), { recursive: true });
    mkdirSync(join(cspWildcardDist, 'assets'), { recursive: true });
    writeFileSync(
      join(cspWildcardRoot, 'public/_headers'),
      "/*\n  Content-Security-Policy: default-src 'self'; img-src 'self' data: blob:; connect-src 'self' wss: https:;\n",
    );
    writeFileSync(join(cspWildcardRoot, 'index.html'), '<!doctype html><html><body></body></html>');
    writeFileSync(join(cspWildcardDist, 'index.html'), '<!doctype html><html><body></body></html>');
    writeFileSync(join(cspWildcardDist, 'assets/app.js'), 'export const ok = 1;');

    const cspWildcardRes = auditZeroCdn(cspWildcardRoot, cspWildcardDist);
    expect(cspWildcardRes.passed).toBe(false);
    expect(cspWildcardRes.violations.some((v) => v.includes('wss:'))).toBe(true);
    expect(cspWildcardRes.violations.some((v) => v.includes('https:'))).toBe(true);
  });

  it('auditDevTreeShake 在生产 JS 干净时通过，存在任意 DEV 调试符号残留时失败', () => {
    const root = createTempDir('dafuwen-treeshake-');
    const dist = join(root, 'dist');
    mkdirSync(join(dist, 'assets'), { recursive: true });

    writeFileSync(join(dist, 'assets/index.js'), 'export function main() { return 42; }');
    expect(auditDevTreeShake(dist).passed).toBe(true);

    writeFileSync(
      join(dist, 'assets/leaked.js'),
      'export const x = { setDevForcedDice: () => {}, DebugDrawer: true };',
    );
    const failed = auditDevTreeShake(dist);
    expect(failed.passed).toBe(false);
    expect(failed.matches.map((m) => m.symbol)).toContain('DebugDrawer');
    expect(failed.matches.map((m) => m.symbol)).toContain('setDevForcedDice');
  });

  it('auditStaticRedlines 对当前真实工程 100% 通过，并对违规夹具精准报错', () => {
    const realRes = auditStaticRedlines(resolve(process.cwd()));
    expect(realRes.violations).toEqual([]);
    expect(realRes.passed).toBe(true);

    const badRoot = createTempDir('dafuwen-redline-fail-');
    mkdirSync(join(badRoot, 'src/engine'), { recursive: true });
    mkdirSync(join(badRoot, 'src/renderer'), { recursive: true });
    mkdirSync(join(badRoot, 'src/audio'), { recursive: true });
    writeFileSync(join(badRoot, 'src/engine/bad.ts'), 'export const r = () => Math.random();');
    writeFileSync(
      join(badRoot, 'src/engine/sneaky.ts'),
      'const s = "http://a"; export const sneaky = () => Math.random();',
    );
    writeFileSync(join(badRoot, 'src/renderer/bad.ts'), 'logger.info("hot");');
    writeFileSync(
      join(badRoot, 'src/audio/audioManager.ts'),
      'export function load(ctx: AudioContext, buf: ArrayBuffer) { return ctx.decodeAudioData(buf); }',
    );

    const badRes = auditStaticRedlines(badRoot);
    expect(badRes.passed).toBe(false);
    expect(badRes.violations.length).toBeGreaterThanOrEqual(5);
    expect(
      badRes.violations.some((v) => v.includes('src/engine/sneaky.ts') && v.includes('Math.random')),
    ).toBe(true);
  });

  it('benchmarkPersistenceWrite 实测全图满建筑中后期存盘 P95 与单次最大耗时均 < 50 ms', () => {
    const bench = benchmarkPersistenceWrite(50);
    expect(bench.nodeCount).toBe(ARCHIPELAGO_V2_MAP.nodes.length);
    expect(bench.nodeCount).toBeGreaterThanOrEqual(64);
    expect(bench.nodeCount).toBeLessThanOrEqual(72);
    expect(bench.ownedNodeCount).toBeGreaterThanOrEqual(30);
    expect(bench.payloadBytes).toBeGreaterThan(2000);
    expect(bench.p95Ms).toBeLessThan(PERSISTENCE_P95_BUDGET_MS);
    expect(bench.maxMs).toBeLessThan(PERSISTENCE_P95_BUDGET_MS);
    expect(bench.passed).toBe(true);
  });

  describe('Story 5.3 — auditCloudflareDelivery 交付头与站点图标守卫', () => {
    const VALID_HEADERS = [
      '/*',
      '  X-Content-Type-Options: nosniff',
      '  X-Frame-Options: DENY',
      '  Referrer-Policy: strict-origin-when-cross-origin',
      "  Content-Security-Policy: default-src 'self'; script-src 'self'",
      '',
      '/',
      '  Cache-Control: public, max-age=0, must-revalidate',
      '',
      '/index.html',
      '  Cache-Control: public, max-age=0, must-revalidate',
      '',
      '/assets/*.js',
      '  Cache-Control: public, max-age=31536000, immutable',
      '',
      '/assets/*.css',
      '  Cache-Control: public, max-age=31536000, immutable',
      '',
      '/assets/audio/bgm/*',
      '  Cache-Control: public, max-age=604800',
      '  Accept-Ranges: bytes',
    ].join('\n');

    const VALID_SVG =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#F4EAD5" stroke="#3A2B1F" stroke-width="2"/></svg>';

    const VALID_HTML =
      '<!doctype html><html><head><link rel="icon" type="image/svg+xml" href="/favicon.svg" /></head><body></body></html>';

    it('合规夹具（含 public 与 dist）全部通过', () => {
      const root = createTempDir('dafuwen-cf-ok-');
      const dist = join(root, 'dist');
      mkdirSync(join(root, 'public'), { recursive: true });
      mkdirSync(dist, { recursive: true });

      writeFileSync(join(root, 'public/_headers'), VALID_HEADERS);
      writeFileSync(join(root, 'public/favicon.svg'), VALID_SVG);
      writeFileSync(join(root, 'index.html'), VALID_HTML);
      writeFileSync(join(dist, '_headers'), VALID_HEADERS);
      writeFileSync(join(dist, 'favicon.svg'), VALID_SVG);
      writeFileSync(join(dist, 'index.html'), VALID_HTML);

      const res = auditCloudflareDelivery(root, dist);
      expect(res.violations).toEqual([]);
      expect(res.passed).toBe(true);
      expect(res.checkedHeadersFiles).toEqual(['public/_headers', 'dist/_headers']);
      expect(res.faviconPublicBytes).toBeGreaterThan(0);
      expect(res.faviconDistBytes).toBe(res.faviconPublicBytes);
    });

    it('缺失 HTML must-revalidate、缺失 BGM Accept-Ranges 或路径块归属错位时精准失败', () => {
      const root = createTempDir('dafuwen-cf-bad-headers-');
      const dist = join(root, 'dist-missing');
      mkdirSync(join(root, 'public'), { recursive: true });

      // 故意把 immutable 放到 /，且把 Accept-Ranges 放到 /*，同时缺失 /index.html 与 /assets/*.js
      const misplacedHeaders = [
        '/*',
        '  X-Content-Type-Options: nosniff',
        '  X-Frame-Options: DENY',
        '  Referrer-Policy: strict-origin-when-cross-origin',
        "  Content-Security-Policy: default-src 'self'",
        '  Accept-Ranges: bytes',
        '',
        '/',
        '  Cache-Control: public, max-age=31536000, immutable',
        '',
        '/assets/*.css',
        '  Cache-Control: public, max-age=31536000, immutable',
        '',
        '/assets/audio/bgm/*',
        '  Cache-Control: public, max-age=604800',
      ].join('\n');

      writeFileSync(join(root, 'public/_headers'), misplacedHeaders);
      writeFileSync(join(root, 'public/favicon.svg'), VALID_SVG);
      writeFileSync(join(root, 'index.html'), VALID_HTML);

      const res = auditCloudflareDelivery(root, dist);
      expect(res.passed).toBe(false);
      expect(res.violations.some((v) => v.includes('[/]') && v.includes('must-revalidate'))).toBe(true);
      expect(res.violations.some((v) => v.includes('[/index.html]') && v.includes('must-revalidate'))).toBe(true);
      expect(res.violations.some((v) => v.includes('[/assets/*.js]') && v.includes('immutable'))).toBe(true);
      expect(res.violations.some((v) => v.includes('[/assets/audio/bgm/*]') && v.includes('Accept-Ranges'))).toBe(true);
    });

    it('缺失 favicon.svg、缺 index.html 注册或 favicon.svg 含外链/原生 Emoji 时精准失败', () => {
      const missingRoot = createTempDir('dafuwen-cf-no-icon-');
      mkdirSync(join(missingRoot, 'public'), { recursive: true });
      writeFileSync(join(missingRoot, 'public/_headers'), VALID_HEADERS);
      writeFileSync(join(missingRoot, 'index.html'), '<!doctype html><html><head></head><body></body></html>');

      const missingRes = auditCloudflareDelivery(missingRoot, join(missingRoot, 'dist-absent'));
      expect(missingRes.passed).toBe(false);
      expect(missingRes.violations.some((v) => v.includes('public/favicon.svg not found'))).toBe(true);
      expect(missingRes.violations.some((v) => v.includes('index.html missing <link rel="icon"'))).toBe(true);

      const badIconRoot = createTempDir('dafuwen-cf-bad-svg-');
      mkdirSync(join(badIconRoot, 'public'), { recursive: true });
      writeFileSync(join(badIconRoot, 'public/_headers'), VALID_HEADERS);
      writeFileSync(join(badIconRoot, 'index.html'), VALID_HTML);
      writeFileSync(
        join(badIconRoot, 'public/favicon.svg'),
        '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://cdn.example.com/a.png"/><text>🧭</text></svg>',
      );

      const badIconRes = auditCloudflareDelivery(badIconRoot, join(badIconRoot, 'dist-absent'));
      expect(badIconRes.passed).toBe(false);
      expect(badIconRes.violations.some((v) => v.includes('external URL'))).toBe(true);
      expect(badIconRes.violations.some((v) => v.includes('native Emoji'))).toBe(true);
    });
  });
});
