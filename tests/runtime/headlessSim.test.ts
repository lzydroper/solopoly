import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runHeadlessSimulation } from '../../src/runtime/headlessSim.ts';

describe('headlessSim balance simulation runner', () => {
  it('runs deterministic seeded games with zero timeouts, zero NaN, and zero exceptions', () => {
    const r1 = runHeadlessSimulation({
      games: 3,
      aiCount: 4,
      seedPrefix: 'unit-sim-det',
      pressureMode: 'standard',
      cashGoal: 15000,
    });
    const r2 = runHeadlessSimulation({
      games: 3,
      aiCount: 4,
      seedPrefix: 'unit-sim-det',
      pressureMode: 'standard',
      cashGoal: 15000,
    });

    expect(r1.stability.completedGames).toBe(3);
    expect(r1.stability.timedOutGames).toBe(0);
    expect(r1.stability.nanViolations).toBe(0);
    expect(r1.stability.uncaughtExceptions).toBe(0);
    expect(r1.pacing.avgTurns).toBe(r2.pacing.avgTurns);
    expect(r1.settlements.totalEffectiveSettlements).toBe(
      r2.settlements.totalEffectiveSettlements,
    );
    expect(r1.islands).toHaveLength(6);
    expect(r1.players.byPlayer).toHaveLength(5);
    expect(r1.gddChecks.length).toBeGreaterThanOrEqual(6);
    // P7: cumulative vault attainment rates are monotonic non-increasing from Lv.1 (100%) to Lv.5
    expect(r1.economy.vaultReachedTierRates[1]).toBe(100);
    expect(r1.economy.vaultReachedTierRates[2]).toBeGreaterThanOrEqual(
      r1.economy.vaultReachedTierRates[3] ?? 0,
    );
    expect(r1.economy.vaultReachedTierRates[3]).toBeGreaterThanOrEqual(
      r1.economy.vaultReachedTierRates[4] ?? 0,
    );
    expect(r1.economy.vaultReachedTierRates[4]).toBeGreaterThanOrEqual(
      r1.economy.vaultReachedTierRates[5] ?? 0,
    );
  });

  it('supports BalanceConfigOverride injection and reflects parameter changes', () => {
    const fastRun = runHeadlessSimulation({
      games: 2,
      aiCount: 2,
      seedPrefix: 'unit-sim-override',
      cashGoal: 10000,
      balanceOverride: {
        humanStartingResources: { cash: 4000, timber: 6, crystal: 3 },
        aiStartingResources: { cash: 4000, timber: 6, crystal: 3 },
      },
    });

    expect(fastRun.stability.completedGames).toBe(2);
    expect(fastRun.stability.nanViolations).toBe(0);
    expect(fastRun.stability.uncaughtExceptions).toBe(0);
    expect(fastRun.pacing.avgTurns).toBeGreaterThan(0);
    expect(fastRun.pacing.avgTurns).toBeLessThan(60);
  });

  it('honors balanceOverride.defaultCashGoal when cashGoal is omitted (R-4)', () => {
    const overridden = runHeadlessSimulation({
      games: 2,
      aiCount: 2,
      seedPrefix: 'unit-sim-r4-cash-goal',
      balanceOverride: {
        defaultCashGoal: 10000,
      },
    });
    const explicit = runHeadlessSimulation({
      games: 2,
      aiCount: 2,
      seedPrefix: 'unit-sim-r4-cash-goal',
      cashGoal: 10000,
      balanceOverride: {
        defaultCashGoal: 10000,
      },
    });

    expect(overridden.options.cashGoal).toBe(10000);
    expect(overridden.stability.completedGames).toBe(2);
    expect(overridden.stability.nanViolations).toBe(0);
    expect(overridden.stability.uncaughtExceptions).toBe(0);
    expect(overridden.pacing.avgTurns).toBe(explicit.pacing.avgTurns);
    expect(overridden.pacing.victoryReasons).toEqual(explicit.pacing.victoryReasons);
    expect(overridden.settlements.totalEffectiveSettlements).toBe(
      explicit.settlements.totalEffectiveSettlements,
    );
  });
});

it('finishes a victory reached exactly at the decision limit', () => {
  const report = runHeadlessSimulation({ games: 1, aiCount: 1, maxStepsPerGame: 567 });
  expect(report.stability.completedGames).toBe(1);
  expect(report.stability.timedOutGames).toBe(0);
  expect(report.players.byPlayer.reduce((sum, p) => sum + p.wins, 0)).toBe(1);
});

it('CLI passes the storm rules through to the simulator and reports reproducible voyage counters', () => {
  const expected = runHeadlessSimulation({ games: 1, aiCount: 2, voyage: 'storm', seedPrefix: 'unit-storm' });
  const raw = execFileSync(process.execPath, [
    '--experimental-strip-types', 'scripts/simulate.ts', '--games', '1',
    '--ai', '2', '--voyage', 'storm', '--seed', 'unit-storm', '--json',
  ], { encoding: 'utf8' });
  const report = JSON.parse(raw);
  expect(report.options.voyage).toBe('storm');
  expect(report.voyage).toEqual(expected.voyage);
  expect(report.voyage.crossings).toBeGreaterThan(0);
  expect(report.stability.completedGames).toBe(1);
});

it('CLI accepts the same balance overrides from JSON or file as the typed simulator', () => {
  const balanceOverride = { humanStartingResources: { cash: 99999 } };
  const expected = runHeadlessSimulation({ games: 1, aiCount: 4, balanceOverride });
  const raw = JSON.stringify(balanceOverride);
  const dir = mkdtempSync(join(tmpdir(), 'dafuwen-sim-'));
  const path = join(dir, 'balance.json');
  writeFileSync(path, raw);
  try {
    for (const input of [raw, path]) {
      const result = execFileSync(process.execPath, [
        '--experimental-strip-types', 'scripts/simulate.ts', '--games', '1',
        '--override', input, '--json',
      ], { encoding: 'utf8' });
      expect(JSON.parse(result).pacing).toEqual(expected.pacing);
    }
  } finally {
    unlinkSync(path);
    rmdirSync(dir);
  }
});
