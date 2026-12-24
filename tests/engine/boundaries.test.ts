import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  findCspSchemeWildcards,
  findExternalUrls,
  HEADER_PROTOCOL_RELATIVE_URL_RE,
  stripComments,
} from '../../scripts/budgetAuditCore.ts';

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.mjs', '.js'];

function collectSourceFiles(dir: string, extensions: readonly string[] = SOURCE_EXTENSIONS): string[] {
  const entries = readdirSync(dir);
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...collectSourceFiles(full, extensions));
    } else if (extensions.some((ext) => full.endsWith(ext))) {
      files.push(full);
    }
  }
  return files;
}

const FORBIDDEN_PATTERNS: readonly RegExp[] = [
  /\bMath\s*\.\s*random\s*\(/,
  /\bMath\s*\[\s*['"]random['"]\s*\]/,
  /from\s+['"]react(?:\/[^'"]*)?['"]/,
  /from\s+['"]react-dom(?:\/[^'"]*)?['"]/,
  /from\s+['"]pixi\.js(?:\/[^'"]*)?['"]/,
  /from\s+['"]zustand(?:\/[^'"]*)?['"]/,
  /from\s+['"]@pixi\/react(?:\/[^'"]*)?['"]/,
  /from\s+['"](?:\.\.\/)+(?:ui|renderer|storage|audio|runtime|state)(?:\/[^'"]*)?['"]/,
  /\bimport\s*\(/,
  /\brequire\s*\(/,
  /\bglobalThis\b/,
  /\bwindow\b/,
  /\bdocument\b/,
  /\bself\b/,
  /\blocalStorage\b/,
  /\bsessionStorage\b/,
  /\bindexedDB\b/,
  /\bfetch\s*\(/,
  /\bsetTimeout\s*\(/,
  /\bsetInterval\s*\(/,
  /\brequestAnimationFrame\s*\(/,
  /\bnew\s+Audio\s*\(/,
  /\beval\s*\(/,
  /\bnew\s+Function\s*\(/,
];

const AI_EXTRA_FORBIDDEN_PATTERNS: readonly RegExp[] = [
  /\brngState\b/,
  /from\s+['"](?:\.\.\/)+engine\/rng(?:\.ts)?['"]/,
  /\bnextInt\s*\(/,
  /\bnextFloat\s*\(/,
  /\bpickOne\s*\(/,
  /from\s+['"](?:\.\.\/)+utils\/logger(?:\.ts)?['"]/,
  /\blogger\s*\./,
];

describe('src/engine dependency purity boundary', () => {
  it('contains zero React/Pixi/Zustand/DOM/browser/cross-layer/Math.random references', () => {
    const engineDir = resolve(process.cwd(), 'src/engine');
    const files = collectSourceFiles(engineDir);
    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const code = stripComments(readFileSync(file, 'utf8'));
      for (const pattern of FORBIDDEN_PATTERNS) {
        expect(pattern.test(code), `${file} matched forbidden pattern ${pattern}`).toBe(false);
      }
    }
  });
});

describe('src/ai dependency purity & fairness boundary', () => {
  it('contains zero React/Pixi/Zustand/DOM/browser/cross-layer/Math.random/rngState-peeking/logger references', () => {
    const aiDir = resolve(process.cwd(), 'src/ai');
    const files = collectSourceFiles(aiDir);
    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const code = stripComments(readFileSync(file, 'utf8'));
      for (const pattern of [...FORBIDDEN_PATTERNS, ...AI_EXTRA_FORBIDDEN_PATTERNS]) {
        expect(pattern.test(code), `${file} matched forbidden pattern ${pattern}`).toBe(false);
      }
    }
  });
});

describe('src/config, src/ui, and src/renderer unidirectional dependency boundaries', () => {
  it('keeps src/config strictly below engine/ai/runtime/state/renderer/ui layers', () => {
    const configDir = resolve(process.cwd(), 'src/config');
    const files = collectSourceFiles(configDir);
    expect(files.length).toBeGreaterThan(0);

    const configForbidden: readonly RegExp[] = [
      /from\s+['"](?:\.\.\/)+(?:ai|engine|runtime|state|renderer|ui|storage|audio)(?:\/[^'"]*)?['"]/,
      /from\s+['"](?:react|react-dom|pixi\.js|zustand)(?:\/[^'"]*)?['"]/,
    ];

    for (const file of files) {
      const code = stripComments(readFileSync(file, 'utf8'));
      for (const pattern of configForbidden) {
        expect(pattern.test(code), `${file} matched forbidden pattern ${pattern}`).toBe(false);
      }
    }
  });

  it('prevents src/ui from directly calling executeCommand/decideAiCommand and bans native Emoji in src/ui and src/renderer', () => {
    const uiDir = resolve(process.cwd(), 'src/ui');
    const files = collectSourceFiles(uiDir);
    expect(files.length).toBeGreaterThan(0);

    const uiForbidden: readonly RegExp[] = [
      /\bexecuteCommand\s*\(/,
      /\bdecideAiCommand\s*\(/,
      /from\s+['"](?:\.\.\/)+ai(?:\/[^'"]*)?['"]/,
    ];
    const emojiPattern = /\p{Extended_Pictographic}/u;
    for (const file of files) {
      const code = stripComments(readFileSync(file, 'utf8'));
      for (const pattern of uiForbidden) {
        expect(pattern.test(code), `${file} matched forbidden pattern ${pattern}`).toBe(false);
      }
      expect(emojiPattern.test(code), `${file} contains forbidden native system Emoji`).toBe(false);
    }

    const rendererDir = resolve(process.cwd(), 'src/renderer');
    const rendererFiles = collectSourceFiles(rendererDir);
    for (const file of rendererFiles) {
      const code = stripComments(readFileSync(file, 'utf8'));
      expect(emojiPattern.test(code), `${file} contains forbidden native system Emoji`).toBe(false);
    }
  });

  it('keeps src/assets strictly isolated from upper layers', () => {
    const assetsDir = resolve(process.cwd(), 'src/assets');
    const files = collectSourceFiles(assetsDir);
    expect(files.length).toBeGreaterThan(0);

    const assetsForbidden: readonly RegExp[] = [
      /from\s+['"](?:\.\.\/)+(?:ai|engine|runtime|state|renderer|ui|storage|audio)(?:\/[^'"]*)?['"]/,
      /from\s+['"](?:react|react-dom|pixi\.js|zustand)(?:\/[^'"]*)?['"]/,
    ];
    for (const file of files) {
      const code = stripComments(readFileSync(file, 'utf8'));
      for (const pattern of assetsForbidden) {
        expect(pattern.test(code), `${file} matched forbidden pattern ${pattern}`).toBe(false);
      }
    }
  });

  it('prevents src/renderer from reverse-importing src/ui or react', () => {
    const rendererDir = resolve(process.cwd(), 'src/renderer');
    const files = collectSourceFiles(rendererDir);
    expect(files.length).toBeGreaterThan(0);

    const rendererForbidden: readonly RegExp[] = [
      /from\s+['"](?:\.\.\/)+ui(?:\/[^'"]*)?['"]/,
      /from\s+['"]react(?:\/[^'"]*)?['"]/,
      /from\s+['"]react-dom(?:\/[^'"]*)?['"]/,
    ];
    for (const file of files) {
      const code = stripComments(readFileSync(file, 'utf8'));
      for (const pattern of rendererForbidden) {
        expect(pattern.test(code), `${file} matched forbidden pattern ${pattern}`).toBe(false);
      }
    }
  });

  it('keeps src/storage strictly isolated from ui/renderer/state/ai/audio/assets/react/pixi/zustand', () => {
    const storageDir = resolve(process.cwd(), 'src/storage');
    const files = collectSourceFiles(storageDir);
    expect(files.length).toBeGreaterThan(0);

    const storageForbidden: readonly RegExp[] = [
      /from\s+['"](?:\.\.\/)+(?:ui|renderer|state|ai|audio|assets)(?:\/[^'"]*)?['"]/,
      /from\s+['"](?:react|react-dom|pixi\.js|zustand)(?:\/[^'"]*)?['"]/,
    ];
    for (const file of files) {
      const code = stripComments(readFileSync(file, 'utf8'));
      for (const pattern of storageForbidden) {
        expect(pattern.test(code), `${file} matched forbidden pattern ${pattern}`).toBe(false);
      }
    }
  });
});

describe('Story 5.2 architectural redlines, audio streaming, zero-CDN, and banned regressions', () => {
  it('bans logger.* in renderer and AI hot paths', () => {
    for (const relDir of ['src/renderer', 'src/ai']) {
      const files = collectSourceFiles(resolve(process.cwd(), relDir));
      expect(files.length).toBeGreaterThan(0);
      for (const file of files) {
        const code = stripComments(readFileSync(file, 'utf8'));
        expect(/\blogger\s*\./.test(code), `${file} calls logger.* in hot path`).toBe(false);
        expect(
          /from\s+['"](?:\.\.\/)+utils\/logger(?:\.ts)?['"]/.test(code),
          `${file} imports utils/logger`,
        ).toBe(false);
      }
    }
  });

  it('enforces HTML5 streaming BGM (preload = none) and bans decodeAudioData across src/', () => {
    const srcFiles = collectSourceFiles(resolve(process.cwd(), 'src'));
    for (const file of srcFiles) {
      const code = stripComments(readFileSync(file, 'utf8'));
      expect(/\bdecodeAudioData\b/.test(code), `${file} references forbidden decodeAudioData`).toBe(
        false,
      );
    }

    const audioManagerCode = stripComments(
      readFileSync(resolve(process.cwd(), 'src/audio/audioManager.ts'), 'utf8'),
    );
    expect(/\.preload\s*=\s*['"]none['"]/.test(audioManagerCode)).toBe(true);
  });

  it('guarantees zero external CDN URLs across index.html, public/_headers, and src/', () => {
    const root = process.cwd();
    const indexHtml = readFileSync(resolve(root, 'index.html'), 'utf8');
    expect(findExternalUrls(indexHtml), 'index.html contains external URL').toEqual([]);

    const headers = readFileSync(resolve(root, 'public/_headers'), 'utf8');
    expect(headers).toContain("default-src 'self'");
    expect(findExternalUrls(headers), 'public/_headers contains external URL').toEqual([]);
    expect(
      Array.from(headers.matchAll(HEADER_PROTOCOL_RELATIVE_URL_RE), (m) => m[1]),
      'public/_headers contains protocol-relative external URL',
    ).toEqual([]);
    expect(
      findCspSchemeWildcards(headers),
      'public/_headers CSP contains bare scheme wildcard',
    ).toEqual([]);

    const srcFiles = collectSourceFiles(resolve(root, 'src'), [...SOURCE_EXTENSIONS, '.css']);
    for (const file of srcFiles) {
      const code = stripComments(readFileSync(file, 'utf8'), file.endsWith('.css'));
      const forbidden = findExternalUrls(code);
      expect(forbidden, `${file} contains external CDN/network URLs`).toEqual([]);
    }
  });

  it('prevents regressions of deprecated GDD features across src/', () => {
    const srcFiles = collectSourceFiles(resolve(process.cwd(), 'src'));
    const forbiddenRegressions: readonly RegExp[] = [
      /总估值分/,
      /原主加价反制|加价反制弹窗|\bcounterBid\b|\bCOUNTER_BID\b/,
      /一键快进|\bfastForward\b|\bFAST_FORWARD\b/,
      /1x\/2x|2x\/4x|\bplaybackSpeed\b|\bspeedMultiplier\b|\bsetPlaybackSpeed\b/,
    ];

    for (const file of srcFiles) {
      const code = stripComments(readFileSync(file, 'utf8'));
      for (const pattern of forbiddenRegressions) {
        expect(pattern.test(code), `${file} matched forbidden regression ${pattern}`).toBe(false);
      }
    }
  });
});
