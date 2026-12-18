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
