import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE_CONFIG, resolveBalanceConfig } from '../../src/config/balance.ts';
import { BGM_PLAYLIST } from '../../src/config/bgmPlaylist.ts';
import { ERROR_MESSAGE_TEMPLATES, formatTemplate } from '../../src/config/copyTemplates.ts';
import { detectPlatformConfig } from '../../src/config/platform.ts';
import { LocalSessionTransport } from '../../src/runtime/transport.ts';
import { err, isErr, isOk, ok } from '../../src/types/result.ts';

describe('foundation contracts', () => {
  it('supports Result ok/err constructors without throwing', () => {
    const success = ok(42);
    const failure = err({ code: 'INSUFFICIENT_CASH', messageKey: 'err.cash', params: { shortfall: 100 } });

    expect(isOk(success)).toBe(true);
    expect(isErr(failure)).toBe(true);
    if (isOk(success)) expect(success.value).toBe(42);
    if (isErr(failure)) expect(failure.error.code).toBe('INSUFFICIENT_CASH');
  });

  it('merges partial and nested balance overrides immutably and deep-freezes result', () => {
    const custom = resolveBalanceConfig({
      defaultCashGoal: 25000,
      rpsRobotPenaltyGold: 50,
      upgradeCost: { lv2Timber: 2 },
      market: { timberInitial: 40 },
    });

    expect(custom.defaultCashGoal).toBe(25000);
    expect(custom.rpsRobotPenaltyGold).toBe(50);
    expect(custom.upgradeCost.lv2Timber).toBe(2);
    expect(custom.upgradeCost.lv3Crystal).toBe(DEFAULT_BALANCE_CONFIG.upgradeCost.lv3Crystal);
    expect(custom.market.timberInitial).toBe(40);
    expect(Object.isFrozen(custom)).toBe(true);
    expect(Object.isFrozen(DEFAULT_BALANCE_CONFIG)).toBe(true);
    expect(DEFAULT_BALANCE_CONFIG.defaultCashGoal).toBe(15000);
    expect(DEFAULT_BALANCE_CONFIG.rpsRobotPenaltyGold).toBe(42);
  });

  it('registers all 4 migrated BGM files under public/assets/audio/bgm/', () => {
    expect(BGM_PLAYLIST).toHaveLength(4);
    const expectedIds = [
      'skyward_cartography',
      'distant_horizon',
      'catharsis',
      'cloud_gen_shin',
    ];
    expect(BGM_PLAYLIST.map((t) => t.id)).toEqual(expectedIds);

    for (const track of BGM_PLAYLIST) {
      const diskPath = resolve(process.cwd(), 'public', track.src.replace(/^\//, ''));
      expect(existsSync(diskPath), `missing BGM file: ${diskPath}`).toBe(true);
      const sizeBytes = statSync(diskPath).size;
      expect(sizeBytes).toBeGreaterThan(0);
      expect(sizeBytes).toBeLessThanOrEqual(8 * 1024 * 1024);
    }
  });

  it('formats SSOT copy templates safely and normalizes platform config edge cases', () => {
    const text = formatTemplate(ERROR_MESSAGE_TEMPLATES.REMOTE_UPGRADE_EXHAUSTED, { limit: 1 });
    expect(text).toContain('0/1');
    expect(formatTemplate('safe {toString}', {})).toBe('safe {toString}');

    const desktop = detectPlatformConfig(1440, 900, 3);
    const mobile = detectPlatformConfig(390, 844, 3);
    const invalid = detectPlatformConfig(0, -10, Number.NaN);
    const landscape = detectPlatformConfig(844, 390, 2);
    expect(desktop.dprCap).toBe(2);
    expect(mobile.maxParticles).toBe(Math.round(desktop.maxParticles * 0.5));
    expect(invalid.dprCap).toBe(1);
    expect(invalid.isMobile).toBe(false);
    expect(landscape.isLandscapeCompact).toBe(true);
  });

  it('routes commands through LocalSessionTransport and notifies subscribers', () => {
    const seen: boolean[] = [];
    const transport = new LocalSessionTransport();
    const unsub = transport.subscribe((meta) => seen.push(meta.accepted));

    const unbound = transport.dispatch({ type: 'TEST', actorId: 'human', clientSeq: 1 });
    expect(unbound.ok).toBe(false);

    transport.setHandler(() => ok(undefined));
    const bound = transport.dispatch({ type: 'TEST', actorId: 'human', clientSeq: 2 });
    expect(bound.ok).toBe(true);
    expect(seen).toEqual([false, true]);

    unsub();
    transport.dispose();
  });
});
