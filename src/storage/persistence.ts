import { SAVE_SCHEMA_VERSION, STORAGE_KEYS } from '../config/constants.ts';
import { ERROR_MESSAGE_TEMPLATES } from '../config/copyTemplates.ts';
import type { GameState } from '../engine/state.ts';
import { markCompendiumEntriesSeen } from './compendium.ts';
import { runtimeBus } from '../runtime/eventBus.ts';
import { err, ok, type GameError, type Result } from '../types/result.ts';
import { logger } from '../utils/logger.ts';
import {
  ActiveRunSummarySchema,
  createActiveRunRecord,
  createDefaultMetaCompendium,
  createDefaultUserSettings,
  parseAndMigrateActiveRun,
  parseAndMigrateMetaCompendium,
  parseAndMigrateSettings,
  type ActiveRunRecord,
  type ActiveRunSummary,
  type MetaCompendiumRecord,
  type UserSettingsRecord,
} from './schemas.ts';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface StorageNotice {
  readonly message: string;
  readonly tone: 'info' | 'warning' | 'danger' | 'success';
}

export interface PersistenceManagerOptions {
  readonly storage?: StorageLike | null;
  readonly onNotice?: (notice: StorageNotice) => void;
  readonly nowFn?: () => number;
  readonly scheduleMicrotask?: (cb: () => void) => void;
}

export interface PersistenceHealth {
  readonly memoryFallback: boolean;
  readonly lastWriteDurationMs: number;
  readonly totalActiveRunWrites: number;
}

interface DefaultStorageResolution {
  readonly storage: StorageLike | null;
  readonly initError: unknown | null;
}

function resolveDefaultStorage(): DefaultStorageResolution {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return { storage: globalThis.localStorage, initError: null };
    }
  } catch (error) {
    return { storage: null, initError: error };
  }
  return { storage: null, initError: null };
}

function nowPerfMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function defaultScheduleMicrotask(cb: () => void): void {
  if (typeof queueMicrotask === 'function') {
    queueMicrotask(cb);
    return;
  }
  void Promise.resolve().then(cb);
}

/**
 * 本地三键隔离持久化引擎（D5）：
 * - 物理三键：`dafuwen:v1:active-run` / `dafuwen:v1:meta-compendium` / `dafuwen:v1:settings`
 * - 全部方法返回 Result<T, GameError>，禁止 throw 业务/存储异常
 * - 坏档自动归档至 `<key>:corrupted` 并清理主键 + 温和非阻塞提示
 * - 无痕模式 / 配额超限（QuotaExceededError / SecurityError）无缝降级为内存 Map 并仅提示一次
 */
export class PersistenceManager {
  private readonly backend: StorageLike | null;
  private readonly onNotice: (notice: StorageNotice) => void;
  private readonly usesDefaultBusNotice: boolean;
  private readonly nowFn: () => number;
  private readonly scheduleMicrotaskFn: (cb: () => void) => void;
  private readonly memoryStore = new Map<string, string>();
  private readonly deletedInMemory = new Set<string>();
  private readonly pendingNotices: StorageNotice[] = [];

  private memoryFallback: boolean;
  private backendReadBroken = false;
  private deferredInitError: unknown | null = null;
  private fallbackNotified = false;
  private pendingActiveRunState: GameState | null = null;
  private microtaskScheduled = false;
  private lastWriteDurationMs = 0;
  private totalActiveRunWrites = 0;

  constructor(options: PersistenceManagerOptions = {}) {
    if (options.storage === undefined) {
      const resolved = resolveDefaultStorage();
      this.backend = resolved.storage;
      this.deferredInitError = resolved.initError;
    } else {
      this.backend = options.storage;
    }
    this.memoryFallback = this.backend === null;
    this.usesDefaultBusNotice = options.onNotice === undefined;
    this.onNotice =
      options.onNotice ??
      ((notice) => {
        runtimeBus.emit('ui:showToast', notice);
      });
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.scheduleMicrotaskFn = options.scheduleMicrotask ?? defaultScheduleMicrotask;
  }

  isMemoryFallback(): boolean {
    return this.memoryFallback;
  }

  getHealth(): PersistenceHealth {
    return {
      memoryFallback: this.memoryFallback,
      lastWriteDurationMs: this.lastWriteDurationMs,
      totalActiveRunWrites: this.totalActiveRunWrites,
    };
  }

  private emitNotice(notice: StorageNotice): void {
    // 默认走 runtimeBus 且 UI 尚未挂载订阅时，缓冲启动期通知避免静默丢失
    if (this.usesDefaultBusNotice && !runtimeBus.hasListeners('ui:showToast')) {
      this.pendingNotices.push(notice);
      return;
    }
    this.onNotice(notice);
  }

  /**
   * 冲刷启动期（UI 挂载监听 ui:showToast 之前）缓冲的存储提示。
   */
  flushPendingNotices(): readonly StorageNotice[] {
    if (this.pendingNotices.length === 0) {
      return [];
    }
    const drained = this.pendingNotices.splice(0, this.pendingNotices.length);
    for (const notice of drained) {
      this.onNotice(notice);
    }
    return drained;
  }

  private notifyDeferredInitFailureIfNeeded(key: string): void {
    if (this.deferredInitError !== null) {
      const errObj = this.deferredInitError;
      this.deferredInitError = null;
      this.enterMemoryFallback(errObj, key);
    }
  }

  private enterMemoryFallback(reason: unknown, key: string): void {
    this.memoryFallback = true;
    if (!this.fallbackNotified) {
      this.fallbackNotified = true;
      const errName = reason instanceof Error ? reason.name : 'StorageError';
      const errMessage = reason instanceof Error ? reason.message : String(reason);
      logger.warn('storage', 'Storage unavailable; falling back to in-memory persistence', {
        key,
        errName,
        errMessage,
      });
      this.emitNotice({
        message: ERROR_MESSAGE_TEMPLATES.STORAGE_UNAVAILABLE,
        tone: 'warning',
      });
    }
  }

  private readRaw(key: string): string | null {
    this.notifyDeferredInitFailureIfNeeded(key);
    if (this.memoryFallback) {
      if (this.memoryStore.has(key)) {
        return this.memoryStore.get(key) ?? null;
      }
      if (this.deletedInMemory.has(key)) {
        return null;
      }
    }
    if (!this.backend || this.backendReadBroken) {
      return null;
    }
    try {
      return this.backend.getItem(key);
    } catch (error) {
      this.backendReadBroken = true;
      this.enterMemoryFallback(error, key);
      return null;
    }
  }

  private writeRaw(key: string, payload: string): boolean {
    this.notifyDeferredInitFailureIfNeeded(key);
    if (this.memoryFallback || !this.backend) {
      this.deletedInMemory.delete(key);
      this.memoryStore.set(key, payload);
      return false;
    }
    try {
      this.backend.setItem(key, payload);
      return true;
    } catch (error) {
      this.enterMemoryFallback(error, key);
      this.deletedInMemory.delete(key);
      this.memoryStore.set(key, payload);
      return false;
    }
  }

  private removeRaw(key: string): void {
    this.notifyDeferredInitFailureIfNeeded(key);
    this.memoryStore.delete(key);
    if (this.memoryFallback || !this.backend) {
      this.deletedInMemory.add(key);
      return;
    }
    try {
      this.backend.removeItem(key);
    } catch (error) {
      this.enterMemoryFallback(error, key);
      this.deletedInMemory.add(key);
    }
  }

  private archiveAndPurgeCorrupted(key: string, rawPayload: string, reason: string): void {
    const backupKey = `${key}:corrupted`;
    logger.error('storage', 'Corrupted persistence record detected; archiving and purging key', {
      key,
      backupKey,
      reason,
    });
    // 尽力归档原始损毁内容（若配额满则静默跳过归档，仍必须清理主损坏键）
    if (this.memoryFallback || !this.backend) {
      this.deletedInMemory.delete(backupKey);
      this.memoryStore.set(backupKey, rawPayload);
    } else {
      try {
        this.backend.setItem(backupKey, rawPayload);
      } catch {
        // 归档失败不阻断主键清理
      }
    }
    this.removeRaw(key);
    this.emitNotice({
      message: ERROR_MESSAGE_TEMPLATES.SAVE_CORRUPTED,
      tone: 'warning',
    });
  }

  // ===== 键 1: dafuwen:v1:active-run =====

  saveActiveRun(state: GameState): Result<ActiveRunRecord, GameError> {
    // 清除此前排队的挂起快照，防止更早的微任务在同步写盘后以旧状态覆盖回滚
    this.pendingActiveRunState = null;
    const started = nowPerfMs();
    const record = createActiveRunRecord(state, this.nowFn());
    let serialized: string;
    try {
      serialized = JSON.stringify(record);
    } catch (error) {
      logger.error('storage', 'Failed to serialize active run state', {
        message: error instanceof Error ? error.message : String(error),
      });
      return err({ code: 'SAVE_CORRUPTED', messageKey: 'SAVE_CORRUPTED' });
    }
    this.writeRaw(STORAGE_KEYS.ACTIVE_RUN, serialized);
    this.lastWriteDurationMs = nowPerfMs() - started;
    this.totalActiveRunWrites += 1;
    return ok(record);
  }

  /**
   * 微任务节流异步落盘：同一微任务周期内的多次连续变更仅落盘最后一次快照。
   */
  scheduleActiveRunSave(state: GameState): void {
    this.pendingActiveRunState = state;
    if (this.microtaskScheduled) {
      return;
    }
    this.microtaskScheduled = true;
    this.scheduleMicrotaskFn(() => {
      this.microtaskScheduled = false;
      const latest = this.pendingActiveRunState;
      this.pendingActiveRunState = null;
      if (latest !== null) {
        this.saveActiveRun(latest);
      }
    });
  }

  flushPendingActiveRunSave(): Result<ActiveRunRecord | null, GameError> {
    const latest = this.pendingActiveRunState;
    this.pendingActiveRunState = null;
    if (latest === null) {
      return ok(null);
    }
    return this.saveActiveRun(latest);
  }

  loadActiveRun(): Result<ActiveRunRecord | null, GameError> {
    const raw = this.readRaw(STORAGE_KEYS.ACTIVE_RUN);
    if (raw === null) {
      return ok(null);
    }
    let decoded: unknown;
    try {
      decoded = JSON.parse(raw);
    } catch (error) {
      this.archiveAndPurgeCorrupted(
        STORAGE_KEYS.ACTIVE_RUN,
        raw,
        error instanceof Error ? error.message : 'Invalid JSON',
      );
      return err({ code: 'SAVE_CORRUPTED', messageKey: 'SAVE_CORRUPTED' });
    }

    const parsed = parseAndMigrateActiveRun(decoded, this.nowFn());
    if (!parsed.ok) {
      this.archiveAndPurgeCorrupted(STORAGE_KEYS.ACTIVE_RUN, raw, parsed.issues);
      return err({ code: 'SAVE_CORRUPTED', messageKey: 'SAVE_CORRUPTED' });
    }

    // 若触发了旧版本迁移或裸快照升级，自动将标准 v1 格式回写存储
    const decodedObj =
      typeof decoded === 'object' && decoded !== null ? (decoded as Record<string, unknown>) : null;
    const isStandardV1 =
      decodedObj !== null &&
      decodedObj.schemaVersion === SAVE_SCHEMA_VERSION &&
      'summary' in decodedObj &&
      'state' in decodedObj;
    if (!isStandardV1) {
      this.writeRaw(STORAGE_KEYS.ACTIVE_RUN, JSON.stringify(parsed.data));
    }

    return ok(parsed.data);
  }

  /**
   * 供 Story 4.2 开局大厅「继续上次战局」卡片快速读取摘要头。
   * 对 v1 记录直接验证摘要头与 state 对象存在性；若损毁则交由完整 loadActiveRun 安全清理。
   */
  readActiveRunSummary(): Result<ActiveRunSummary | null, GameError> {
    const raw = this.readRaw(STORAGE_KEYS.ACTIVE_RUN);
    if (raw === null) {
      return ok(null);
    }
    try {
      const decoded: unknown = JSON.parse(raw);
      if (typeof decoded === 'object' && decoded !== null && !Array.isArray(decoded)) {
        const rec = decoded as Record<string, unknown>;
        if (
          rec.schemaVersion === SAVE_SCHEMA_VERSION &&
          'summary' in rec &&
          typeof rec.state === 'object' &&
          rec.state !== null &&
          !Array.isArray(rec.state)
        ) {
          const summaryRes = ActiveRunSummarySchema.safeParse(rec.summary);
          if (summaryRes.success) {
            return ok(summaryRes.data);
          }
        }
      }
    } catch {
      // 交由 loadActiveRun 统一走坏档归档与温和提示链路
    }
    const full = this.loadActiveRun();
    if (!full.ok) {
      return full;
    }
    return ok(full.value ? full.value.summary : null);
  }

  clearActiveRun(): Result<void, GameError> {
    this.pendingActiveRunState = null;
    this.removeRaw(STORAGE_KEYS.ACTIVE_RUN);
    return ok(undefined);
  }

  // ===== 键 2: dafuwen:v1:meta-compendium =====

  loadMetaCompendium(): Result<MetaCompendiumRecord, GameError> {
    const raw = this.readRaw(STORAGE_KEYS.META_COMPENDIUM);
    if (raw === null) {
      return ok(createDefaultMetaCompendium(this.nowFn()));
    }
    let decoded: unknown;
    try {
      decoded = JSON.parse(raw);
    } catch (error) {
      this.archiveAndPurgeCorrupted(
        STORAGE_KEYS.META_COMPENDIUM,
        raw,
        error instanceof Error ? error.message : 'Invalid JSON',
      );
      return err({ code: 'SAVE_CORRUPTED', messageKey: 'SAVE_CORRUPTED' });
    }

    const parsed = parseAndMigrateMetaCompendium(decoded, this.nowFn());
    if (!parsed.ok) {
      this.archiveAndPurgeCorrupted(STORAGE_KEYS.META_COMPENDIUM, raw, parsed.issues);
      return err({ code: 'SAVE_CORRUPTED', messageKey: 'SAVE_CORRUPTED' });
    }
    const rawVersion =
      typeof decoded === 'object' && decoded !== null && 'schemaVersion' in decoded
        ? (decoded as Record<string, unknown>).schemaVersion
        : undefined;
    if (rawVersion !== SAVE_SCHEMA_VERSION) {
      this.writeRaw(STORAGE_KEYS.META_COMPENDIUM, JSON.stringify(parsed.data));
    }
    return ok(parsed.data);
  }

  saveMetaCompendium(record: MetaCompendiumRecord): Result<MetaCompendiumRecord, GameError> {
    const normalized: MetaCompendiumRecord = {
      ...record,
      schemaVersion: SAVE_SCHEMA_VERSION,
      updatedAt: Math.max(0, Math.floor(this.nowFn())),
    };
    const parsed = parseAndMigrateMetaCompendium(normalized, this.nowFn());
    if (!parsed.ok) {
      return err({ code: 'SAVE_CORRUPTED', messageKey: 'SAVE_CORRUPTED' });
    }
    this.writeRaw(STORAGE_KEYS.META_COMPENDIUM, JSON.stringify(parsed.data));
    return ok(parsed.data);
  }

  // 只在最新记录上清除已读项，避免覆盖弹窗打开后到达的解锁和战绩。
  markCompendiumSeen(keys: readonly string[]): Result<MetaCompendiumRecord, GameError> {
    const latest = this.loadMetaCompendium();
    if (!latest.ok) return latest;
    const { nextRecord, changed } = markCompendiumEntriesSeen(latest.value, keys, this.nowFn());
    return changed ? this.saveMetaCompendium(nextRecord) : latest;
  }

  resetMetaCompendium(): Result<MetaCompendiumRecord, GameError> {
    const fresh = createDefaultMetaCompendium(this.nowFn());
    this.writeRaw(STORAGE_KEYS.META_COMPENDIUM, JSON.stringify(fresh));
    return ok(fresh);
  }

  // ===== 键 3: dafuwen:v1:settings =====

  loadSettings(): Result<UserSettingsRecord, GameError> {
    const raw = this.readRaw(STORAGE_KEYS.SETTINGS);
    if (raw === null) {
      return ok(createDefaultUserSettings(this.nowFn()));
    }
    let decoded: unknown;
    try {
      decoded = JSON.parse(raw);
    } catch (error) {
      this.archiveAndPurgeCorrupted(
        STORAGE_KEYS.SETTINGS,
        raw,
        error instanceof Error ? error.message : 'Invalid JSON',
      );
      return err({ code: 'SAVE_CORRUPTED', messageKey: 'SAVE_CORRUPTED' });
    }

    const parsed = parseAndMigrateSettings(decoded, this.nowFn());
    if (!parsed.ok) {
      this.archiveAndPurgeCorrupted(STORAGE_KEYS.SETTINGS, raw, parsed.issues);
      return err({ code: 'SAVE_CORRUPTED', messageKey: 'SAVE_CORRUPTED' });
    }
    const rawVersion =
      typeof decoded === 'object' && decoded !== null && 'schemaVersion' in decoded
        ? (decoded as Record<string, unknown>).schemaVersion
        : undefined;
    if (rawVersion !== SAVE_SCHEMA_VERSION) {
      this.writeRaw(STORAGE_KEYS.SETTINGS, JSON.stringify(parsed.data));
    }
    return ok(parsed.data);
  }

  saveSettings(
    patch: Partial<Omit<UserSettingsRecord, 'schemaVersion' | 'updatedAt'>>,
  ): Result<UserSettingsRecord, GameError> {
    const currentRes = this.loadSettings();
    const base = currentRes.ok ? currentRes.value : createDefaultUserSettings(this.nowFn());
    const merged: UserSettingsRecord = {
      ...base,
      ...patch,
      schemaVersion: SAVE_SCHEMA_VERSION,
      updatedAt: Math.max(0, Math.floor(this.nowFn())),
    };
    const parsed = parseAndMigrateSettings(merged, this.nowFn());
    if (!parsed.ok) {
      return err({ code: 'SAVE_CORRUPTED', messageKey: 'SAVE_CORRUPTED' });
    }
    this.writeRaw(STORAGE_KEYS.SETTINGS, JSON.stringify(parsed.data));
    return ok(parsed.data);
  }
}

export function createPersistenceManager(
  options: PersistenceManagerOptions = {},
): PersistenceManager {
  return new PersistenceManager(options);
}

export const gamePersistence = createPersistenceManager();
