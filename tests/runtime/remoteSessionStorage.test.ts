import { describe, expect, it } from 'vitest';
import { STORAGE_KEYS } from '../../src/config/constants.ts';
import {
  clearRemoteSession,
  loadRemoteSession,
  REMOTE_SESSION_TTL_MS,
  saveRemoteSession,
  type StorageLike,
} from '../../src/runtime/remoteSessionStorage.ts';

class MemoryStorage implements StorageLike {
  readonly map = new Map<string, string>();
  readonly accessedKeys: string[] = [];

  getItem(key: string): string | null {
    this.accessedKeys.push(`get:${key}`);
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.accessedKeys.push(`set:${key}`);
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.accessedKeys.push(`del:${key}`);
    this.map.delete(key);
  }
}

describe('remoteSessionStorage (isolated from solo active-run)', () => {
  it('saves, loads, clears remote session using dedicated key and NEVER touches dafuwen:v1:active-run', () => {
    const session = new MemoryStorage();
    const local = new MemoryStorage();
    local.setItem(STORAGE_KEYS.ACTIVE_RUN, '{"solo":"intact"}');
    local.accessedKeys.length = 0;

    const now = 1_700_000_000_000;
    const saved = saveRemoteSession(
      {
        roomCode: 'hk9-w2m',
        seatId: 'seat_1',
        playerId: 'seat_1',
        sessionToken: 'tok_1234567890',
        displayName: '领主甲',
        savedAtMs: now,
      },
      { session, local },
    );
    expect(saved).toBe(true);
    expect(session.map.has(STORAGE_KEYS.REMOTE_SESSION)).toBe(true);
    expect(local.map.has(STORAGE_KEYS.REMOTE_SESSION)).toBe(true);

    const loaded = loadRemoteSession(now + 5_000, { session, local });
    expect(loaded).not.toBeNull();
    expect(loaded?.roomCode).toBe('HK9W2M');
    expect(loaded?.seatId).toBe('seat_1');

    // Fallback to localStorage when sessionStorage is empty (e.g. reopened tab)
    session.map.clear();
    const loadedFromLocal = loadRemoteSession(now + 10_000, { session, local });
    expect(loadedFromLocal?.roomCode).toBe('HK9W2M');

    clearRemoteSession({ session, local });
    expect(loadRemoteSession(now + 10_000, { session, local })).toBeNull();

    // Solo active-run key was NEVER touched or modified
    expect(local.map.get(STORAGE_KEYS.ACTIVE_RUN)).toBe('{"solo":"intact"}');
    expect(local.accessedKeys.some((k) => k.includes(STORAGE_KEYS.ACTIVE_RUN))).toBe(false);
    expect(session.accessedKeys.some((k) => k.includes(STORAGE_KEYS.ACTIVE_RUN))).toBe(false);
  });

  it('expires and cleans up stale credentials past REMOTE_SESSION_TTL_MS', () => {
    const session = new MemoryStorage();
    const local = new MemoryStorage();
    const savedAt = 1_700_000_000_000;

    saveRemoteSession(
      {
        roomCode: 'HK9W2M',
        seatId: 'seat_2',
        playerId: 'seat_2',
        sessionToken: 'tok_abcdefgh',
        displayName: '好友乙',
        savedAtMs: savedAt,
      },
      { session, local },
    );

    const expired = loadRemoteSession(savedAt + REMOTE_SESSION_TTL_MS + 1, { session, local });
    expect(expired).toBeNull();
    expect(session.map.has(STORAGE_KEYS.REMOTE_SESSION)).toBe(false);
    expect(local.map.has(STORAGE_KEYS.REMOTE_SESSION)).toBe(false);
  });

  it('clears only an expired sessionStorage entry without wiping a fresher localStorage session', () => {
    const session = new MemoryStorage();
    const local = new MemoryStorage();
    const oldSavedAt = 1_700_000_000_000;
    const freshSavedAt = oldSavedAt + REMOTE_SESSION_TTL_MS + 10_000;

    saveRemoteSession(
      {
        roomCode: 'OLD234',
        seatId: 'seat_1',
        playerId: 'seat_1',
        sessionToken: 'tok_old_session_1',
        displayName: '旧会话',
        savedAtMs: oldSavedAt,
      },
      { session, local: null },
    );
    saveRemoteSession(
      {
        roomCode: 'NEW567',
        seatId: 'seat_2',
        playerId: 'seat_2',
        sessionToken: 'tok_new_session_2',
        displayName: '新会话',
        savedAtMs: freshSavedAt,
      },
      { session: null, local },
    );

    const loaded = loadRemoteSession(freshSavedAt + 1_000, { session, local });
    expect(loaded?.roomCode).toBe('NEW567');
    expect(session.map.has(STORAGE_KEYS.REMOTE_SESSION)).toBe(false);
    expect(local.map.has(STORAGE_KEYS.REMOTE_SESSION)).toBe(true);
  });
});
