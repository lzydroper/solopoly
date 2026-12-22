import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.mjs', '.js'];

function collectSourceFiles(dir: string): string[] {
  const entries = readdirSync(dir);
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...collectSourceFiles(full));
    } else if (SOURCE_EXTENSIONS.some((ext) => full.endsWith(ext))) {
      files.push(full);
    }
  }
  return files;
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\r\n]*/g, '');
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

  it('keeps src/storage strictly isolated from ui/renderer/state/ai/audio/react/pixi/zustand', () => {
    const storageDir = resolve(process.cwd(), 'src/storage');
    const files = collectSourceFiles(storageDir);
    expect(files.length).toBeGreaterThan(0);

    const storageForbidden: readonly RegExp[] = [
      /from\s+['"](?:\.\.\/)+(?:ui|renderer|state|ai|audio)(?:\/[^'"]*)?['"]/,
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
