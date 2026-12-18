import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOG_RING_CAPACITY, logger } from '../../src/utils/logger.ts';

describe('logger ring buffer', () => {
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    logger.clearLogs();
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('stores structured entries, formats [LEVEL][domain] prefix, and caps ring buffer at 100', () => {
    for (let i = 0; i < LOG_RING_CAPACITY + 25; i += 1) {
      logger.info('engine', `event-${i}`, { index: i });
    }

    expect(logSpy).toHaveBeenCalled();
    const firstArg = logSpy.mock.calls[0]?.[0];
    expect(firstArg).toBe('[INFO][engine] event-0');

    const recent = logger.getRecentLogs();
    expect(recent).toHaveLength(LOG_RING_CAPACITY);
    expect(recent[0]?.message).toBe('event-25');
    expect(recent[recent.length - 1]?.message).toBe(`event-${LOG_RING_CAPACITY + 24}`);
    expect(recent[recent.length - 1]?.domain).toBe('engine');
    expect(recent[recent.length - 1]?.level).toBe('INFO');
  });

  it('returns a shallow snapshot copy from getRecentLogs()', () => {
    logger.info('ui', 'snapshot-check');
    const snap = logger.getRecentLogs() as unknown[];
    snap.push({ fake: true });
    expect(logger.getRecentLogs()).toHaveLength(1);
  });
});
