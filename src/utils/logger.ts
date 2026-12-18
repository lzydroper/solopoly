export type LogDomain = 'engine' | 'ai' | 'pixi' | 'ui' | 'storage' | 'audio';
export type LogLevel = 'ERROR' | 'WARN' | 'INFO' | 'DEBUG';

export interface LogEntry {
  readonly ts: number;
  readonly level: LogLevel;
  readonly domain: LogDomain;
  readonly message: string;
  readonly meta?: Record<string, unknown>;
}

export const LOG_RING_CAPACITY = 100;

const ringBuffer: LogEntry[] = [];

function isDevMode(): boolean {
  try {
    return Boolean(import.meta.env?.DEV);
  } catch {
    return false;
  }
}

function emit(
  level: LogLevel,
  domain: LogDomain,
  message: string,
  meta?: Record<string, unknown>,
): void {
  const entry: LogEntry = { ts: Date.now(), level, domain, message, meta };
  if (ringBuffer.length >= LOG_RING_CAPACITY) {
    ringBuffer.shift();
  }
  ringBuffer.push(entry);

  if (!isDevMode() && (level === 'DEBUG' || level === 'INFO')) {
    return;
  }

  const prefix = `[${level}][${domain}] ${message}`;
  const fn = level === 'ERROR' ? console.error : level === 'WARN' ? console.warn : console.log;
  if (meta !== undefined) {
    fn(prefix, meta);
  } else {
    fn(prefix);
  }
}

/**
 * 统一结构化日志（零外部上报）。
 * 性能铁律：严禁在 Pixi Ticker、pointermove 或 AI 3–6 步搜索内层循环调用。
 */
export const logger = {
  error: (domain: LogDomain, message: string, meta?: Record<string, unknown>): void =>
    emit('ERROR', domain, message, meta),
  warn: (domain: LogDomain, message: string, meta?: Record<string, unknown>): void =>
    emit('WARN', domain, message, meta),
  info: (domain: LogDomain, message: string, meta?: Record<string, unknown>): void =>
    emit('INFO', domain, message, meta),
  debug: (domain: LogDomain, message: string, meta?: Record<string, unknown>): void =>
    emit('DEBUG', domain, message, meta),
  getRecentLogs: (): readonly LogEntry[] => [...ringBuffer],
  clearLogs: (): void => {
    ringBuffer.length = 0;
  },
};
