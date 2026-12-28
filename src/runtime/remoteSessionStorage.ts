import { z } from '../utils/zod.ts';
import { STORAGE_KEYS } from '../config/constants.ts';
import { isValidRoomCode, normalizeRoomCode } from './roomProtocol.ts';

export const REMOTE_SESSION_TTL_MS = 4 * 60 * 60 * 1000;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface RemoteSessionStorageOverride {
  readonly session?: StorageLike | null;
  readonly local?: StorageLike | null;
}

export const RemoteSessionRecordSchema = z.object({
  roomCode: z.string().min(1).refine((v) => isValidRoomCode(normalizeRoomCode(v))),
  seatId: z.string().min(1),
  playerId: z.string().min(1),
  sessionToken: z.string().min(8),
  displayName: z.string().min(1),
  savedAtMs: z.number().int().min(0),
});

export type RemoteSessionRecord = z.infer<typeof RemoteSessionRecordSchema>;

function resolveStorages(override?: RemoteSessionStorageOverride): {
  readonly session: StorageLike | null;
  readonly local: StorageLike | null;
} {
  if (override !== undefined) {
    return {
      session: override.session ?? null,
      local: override.local ?? null,
    };
  }
  const g = globalThis as {
    readonly sessionStorage?: StorageLike;
    readonly localStorage?: StorageLike;
  };
  let session: StorageLike | null = null;
  let local: StorageLike | null = null;
  try {
    session = g.sessionStorage ?? null;
  } catch {
    session = null;
  }
  try {
    local = g.localStorage ?? null;
  } catch {
    local = null;
  }
  return { session, local };
}

function tryReadRaw(storage: StorageLike | null): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(STORAGE_KEYS.REMOTE_SESSION);
  } catch {
    return null;
  }
}

function tryWriteRaw(storage: StorageLike | null, serialized: string): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEYS.REMOTE_SESSION, serialized);
  } catch {
    // Ignore storage quota / private-browsing write errors
  }
}

function tryRemoveRaw(storage: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.removeItem(STORAGE_KEYS.REMOTE_SESSION);
  } catch {
    // Ignore storage access errors
  }
}

export function saveRemoteSession(
  record: RemoteSessionRecord,
  storageOverride?: RemoteSessionStorageOverride,
): boolean {
  const parsed = RemoteSessionRecordSchema.safeParse({
    ...record,
    roomCode: normalizeRoomCode(record.roomCode),
  });
  if (!parsed.success) {
    return false;
  }
  const serialized = JSON.stringify(parsed.data);
  const { session, local } = resolveStorages(storageOverride);
  tryWriteRaw(session, serialized);
  tryWriteRaw(local, serialized);
  return session !== null || local !== null;
}

export function loadRemoteSession(
  nowMs: number = Date.now(),
  storageOverride?: RemoteSessionStorageOverride,
): RemoteSessionRecord | null {
  const { session, local } = resolveStorages(storageOverride);
  const sources: ReadonlyArray<{ readonly storage: StorageLike | null; readonly raw: string | null }> = [
    { storage: session, raw: tryReadRaw(session) },
    { storage: local, raw: tryReadRaw(local) },
  ];

  for (const { storage, raw } of sources) {
    if (!raw) continue;
    try {
      const json: unknown = JSON.parse(raw);
      const parsed = RemoteSessionRecordSchema.safeParse(json);
      if (!parsed.success) {
        tryRemoveRaw(storage);
        continue;
      }
      if (
        nowMs - parsed.data.savedAtMs > REMOTE_SESSION_TTL_MS ||
        parsed.data.savedAtMs > nowMs + 60_000
      ) {
        tryRemoveRaw(storage);
        continue;
      }
      return parsed.data;
    } catch {
      tryRemoveRaw(storage);
      continue;
    }
  }

  return null;
}

export function clearRemoteSession(storageOverride?: RemoteSessionStorageOverride): void {
  const { session, local } = resolveStorages(storageOverride);
  tryRemoveRaw(session);
  tryRemoveRaw(local);
}
