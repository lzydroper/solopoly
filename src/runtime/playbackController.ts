import { FIXED_PLAYBACK_MS } from '../config/constants.ts';
import type { DomainEvent } from '../engine/events.ts';
import type { PlayerId } from '../types/ids.ts';

export interface PlaybackScheduler {
  readonly setTimeout: (fn: () => void, delayMs: number) => unknown;
  readonly clearTimeout: (handle: unknown) => void;
}

export interface PlaybackBatchOptions {
  readonly isHumanActor: (playerId: PlayerId) => boolean;
  readonly onEvent?: (event: DomainEvent, durationMs: number) => void;
  readonly onComplete?: () => void;
}

export interface EventPlaybackControllerOptions {
  readonly scheduler?: PlaybackScheduler;
  readonly isReducedMotion?: () => boolean;
}

interface QueuedBatch {
  readonly events: readonly DomainEvent[];
  readonly options: PlaybackBatchOptions;
}

const DEFAULT_SCHEDULER: PlaybackScheduler = {
  setTimeout: (fn, delayMs) => globalThis.setTimeout(fn, delayMs),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

function defaultReducedMotion(): boolean {
  if (typeof globalThis.matchMedia !== 'function') {
    return false;
  }
  return globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * 计算单条领域事件的固定播演时长（ms）。
 * 严格遵循架构决策 D3/N2：无任何倍速或快进因子，reduced-motion 下统一压缩为 120ms。
 */
export function resolveEventPlaybackDurationMs(
  event: DomainEvent,
  isHumanActor: (playerId: PlayerId) => boolean,
  reducedMotion: boolean,
): number {
  let baseMs = 0;
  switch (event.type) {
    case 'dice:rolled':
      baseMs = FIXED_PLAYBACK_MS.DICE_ROLL;
      break;
    case 'token:stepped':
      baseMs = isHumanActor(event.playerId)
        ? FIXED_PLAYBACK_MS.HUMAN_STEP
        : FIXED_PLAYBACK_MS.AI_STEP;
      break;
    case 'teleport:warped':
    case 'portal:warped':
      baseMs = isHumanActor(event.playerId)
        ? FIXED_PLAYBACK_MS.HUMAN_STEP
        : FIXED_PLAYBACK_MS.AI_STEP;
      break;
    case 'bridge:toggled':
      baseMs = FIXED_PLAYBACK_MS.BRIDGE_TOGGLE;
      break;
    case 'stamp:collected':
      baseMs = FIXED_PLAYBACK_MS.STAMP_BOUNCE;
      break;
    default:
      baseMs = 0;
      break;
  }

  if (baseMs <= 0) {
    return 0;
  }
  return reducedMotion ? FIXED_PLAYBACK_MS.REDUCED_MOTION : baseMs;
}

/**
 * 固定节奏有序领域事件播演队列（D3 / N2）。
 * - 严格 FIFO 顺序消费，人类 200ms/步、AI 150ms/步、掷骰 380ms、浮桥 450ms、盖章 220ms；
 * - prefers-reduced-motion 下统一 120ms；
 * - 严禁任何倍速切换或一键快进 API；
 * - cancel() / dispose() 彻底取消挂起定时器并清空队列，防重开新局旧回调泄露。
 */
export class EventPlaybackController {
  private readonly scheduler: PlaybackScheduler;
  private readonly isReducedMotionFn: () => boolean;
  private readonly batches: QueuedBatch[] = [];
  private activeBatch: QueuedBatch | null = null;
  private activeIndex = 0;
  private activeTimer: unknown = null;
  private playing = false;
  private generation = 0;

  constructor(options?: EventPlaybackControllerOptions) {
    this.scheduler = options?.scheduler ?? DEFAULT_SCHEDULER;
    this.isReducedMotionFn = options?.isReducedMotion ?? defaultReducedMotion;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  enqueue(events: readonly DomainEvent[], options: PlaybackBatchOptions): void {
    this.batches.push({ events: [...events], options });
    if (!this.playing) {
      this.startNextBatch();
    }
  }

  cancel(): void {
    this.generation += 1;
    if (this.activeTimer !== null) {
      this.scheduler.clearTimeout(this.activeTimer);
      this.activeTimer = null;
    }
    this.batches.length = 0;
    this.activeBatch = null;
    this.activeIndex = 0;
    this.playing = false;
  }

  dispose(): void {
    this.cancel();
  }

  private startNextBatch(): void {
    const next = this.batches.shift() ?? null;
    if (!next) {
      this.activeBatch = null;
      this.activeIndex = 0;
      this.playing = false;
      return;
    }
    this.activeBatch = next;
    this.activeIndex = 0;
    this.playing = true;
    this.pumpCurrentBatch(this.generation);
  }

  private pumpCurrentBatch(gen: number): void {
    while (this.activeBatch && gen === this.generation) {
      const batch = this.activeBatch;
      if (this.activeIndex >= batch.events.length) {
        const doneCallback = batch.options.onComplete;
        this.activeBatch = null;
        this.activeIndex = 0;
        if (this.batches.length === 0) {
          this.playing = false;
        }
        doneCallback?.();
        if (gen !== this.generation) {
          return;
        }
        if (this.batches.length > 0 && !this.activeBatch) {
          this.startNextBatch();
        }
        return;
      }

      const event = batch.events[this.activeIndex];
      this.activeIndex += 1;
      if (!event) {
        continue;
      }

      const durationMs = resolveEventPlaybackDurationMs(
        event,
        batch.options.isHumanActor,
        this.isReducedMotionFn(),
      );

      batch.options.onEvent?.(event, durationMs);
      if (gen !== this.generation) {
        return;
      }

      if (durationMs > 0) {
        this.activeTimer = this.scheduler.setTimeout(() => {
          this.activeTimer = null;
          if (gen !== this.generation) {
            return;
          }
          this.pumpCurrentBatch(gen);
        }, durationMs);
        return;
      }
    }
  }
}
