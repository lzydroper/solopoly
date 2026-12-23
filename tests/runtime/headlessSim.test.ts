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
});
