import { BGM_PLAYLIST, type BgmTrack } from '../config/bgmPlaylist.ts';
import type { SfxId } from '../types/ids.ts';
import { SfxSynth } from './sfxSynth.ts';

export type BgmOrderMode = 'sequential' | 'shuffle';
export type HtmlAudioEventType = 'ended' | 'error' | 'playing' | 'pause' | 'waiting';

export interface HtmlAudioLike {
  src: string;
  preload: string;
  volume: number;
  muted: boolean;
  loop: boolean;
  readonly paused?: boolean;
  readonly readyState?: number;
  play: () => Promise<void>;
  pause: () => void;
  addEventListener: (type: HtmlAudioEventType, listener: () => void) => void;
  removeEventListener: (type: HtmlAudioEventType, listener: () => void) => void;
}

export interface AudioManagerOptions {
  readonly playlist?: readonly BgmTrack[];
  readonly createAudioElement?: () => HtmlAudioLike;
  readonly sfxSynth?: SfxSynth;
  readonly randomFn?: () => number;
}

export interface AudioSnapshot {
  readonly bgmVolume: number;
  readonly sfxVolume: number;
  readonly muted: boolean;
  readonly bgmPaused: boolean;
  readonly orderMode: BgmOrderMode;
  readonly currentTrack: BgmTrack | null;
  readonly isBgmPlaying: boolean;
  readonly isBgmLoading: boolean;
  readonly autoplayBlocked: boolean;
}

function defaultCreateAudioElement(): HtmlAudioLike {
  const el = new Audio();
  // 强制 HTML5 按需流式加载，绝不预载或整首解码 PCM
  el.preload = 'none';
  el.loop = false;
  return el;
}

/**
 * 双通道音频管理器（ADR-03 / D6）：
 * - SFX 通道：Web Audio API 轻量合成（零延迟）
 * - BGM 通道：HTML5 <audio preload="none"> 按需流式加载可扩展歌单
 * 支持顺序/随机轮播、手动切歌、独立音量、一键静音、后台暂停与自动播放拦截静默降级。
 */
export class AudioManager {
  private readonly playlist: readonly BgmTrack[];
  private readonly createAudioElement: () => HtmlAudioLike;
  private readonly sfx: SfxSynth;
  private readonly randomFn: () => number;
  private readonly listeners = new Set<(snap: AudioSnapshot) => void>();

  private audio: HtmlAudioLike | null = null;
  private currentIndex = 0;
  private orderMode: BgmOrderMode = 'sequential';
  private bgmVolume = 0.45;
  private sfxVolume = 0.7;
  private muted = false;
  private bgmPaused = false;
  private isBgmPlaying = false;
  private isBgmLoading = false;
  private autoplayBlocked = false;
  private gestureUnlocked = false;
  private listenersAttached = false;
  private playGeneration = 0;
  private disposed = false;

  private readonly onTrackEnded = (): void => {
    if (!this.disposed && !this.bgmPaused) {
      this.nextTrack(true);
    }
  };

  private readonly onTrackError = (): void => {
    this.isBgmPlaying = false;
    this.isBgmLoading = false;
    this.emitChange();
  };

  private readonly onTrackPlaying = (): void => {
    if (this.disposed) return;
    this.isBgmPlaying = true;
    this.isBgmLoading = false;
    this.autoplayBlocked = false;
    this.gestureUnlocked = true;
    this.detachGestureUnlockListeners();
    this.emitChange();
  };

  private readonly onTrackWaiting = (): void => {
    if (this.disposed || this.bgmPaused || this.muted) return;
    if (!this.isBgmLoading) {
      this.isBgmLoading = true;
      this.emitChange();
    }
  };

  private readonly onTrackPause = (): void => {
    if (this.disposed) return;
    if (this.isBgmPlaying || this.isBgmLoading) {
      this.isBgmPlaying = false;
      this.isBgmLoading = false;
      this.emitChange();
    }
  };

  private readonly onFirstGesture = (ev: Event): void => {
    // 点击标注 data-audio-ignore-unlock 的「设置」按钮本身不抢跑起播，便于玩家在设置面板看到真实待播状态
    if (
      typeof Element !== 'undefined' &&
      ev.target instanceof Element &&
      ev.target.closest('[data-audio-ignore-unlock="true"]') !== null
    ) {
      return;
    }
    this.unlockWithUserGesture();
  };

  constructor(options: AudioManagerOptions = {}) {
    this.playlist = options.playlist ?? BGM_PLAYLIST;
    this.createAudioElement = options.createAudioElement ?? defaultCreateAudioElement;
    this.sfx = options.sfxSynth ?? new SfxSynth();
    this.randomFn = options.randomFn ?? Math.random;
    this.sfx.setVolume(this.sfxVolume);
    this.sfx.setMuted(this.muted);
  }

  attachBrowserListeners(): void {
    if (this.listenersAttached || this.disposed) return;
    this.listenersAttached = true;
    // 不监听 visibilitychange 暂停，允许背景音乐在切后台/切标签页时继续播放；
    // 使用可重试的 click/keydown 监听直至真正解锁成功，避免单次无效手势后锁死
    if (typeof window !== 'undefined' && !this.gestureUnlocked) {
      window.addEventListener('click', this.onFirstGesture, { passive: true });
      window.addEventListener('keydown', this.onFirstGesture, { passive: true });
    }
  }

  detachBrowserListeners(): void {
    this.detachGestureUnlockListeners();
  }

  private detachGestureUnlockListeners(): void {
    if (!this.listenersAttached) return;
    this.listenersAttached = false;
    if (typeof window !== 'undefined') {
      window.removeEventListener('click', this.onFirstGesture);
      window.removeEventListener('keydown', this.onFirstGesture);
    }
  }

  unlockWithUserGesture(): void {
    this.gestureUnlocked = true;
    this.sfx.unlock();
    if (
      !this.bgmPaused &&
      !this.isBgmLoading &&
      (this.autoplayBlocked || !this.isBgmPlaying) &&
      !this.muted &&
      this.bgmVolume > 0
    ) {
      void this.playCurrentBgm();
    } else if (this.bgmPaused || this.muted || this.isBgmPlaying) {
      this.detachGestureUnlockListeners();
    }
  }

  subscribe(listener: (snap: AudioSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): AudioSnapshot {
    return {
      bgmVolume: this.bgmVolume,
      sfxVolume: this.sfxVolume,
      muted: this.muted,
      bgmPaused: this.bgmPaused,
      orderMode: this.orderMode,
      currentTrack: this.playlist[this.currentIndex] ?? null,
      isBgmPlaying: this.isBgmPlaying,
      isBgmLoading: this.isBgmLoading,
      autoplayBlocked: this.autoplayBlocked,
    };
  }

  playSfx(sfxId: SfxId, pitchShift = 0): void {
    this.sfx.play(sfxId, pitchShift);
  }

  setBgmVolume(volume: number): void {
    if (!Number.isFinite(volume)) return;
    this.bgmVolume = Math.max(0, Math.min(1, volume));
    if (this.audio) {
      this.audio.volume = this.muted ? 0 : this.bgmVolume;
    }
    if (this.bgmVolume <= 0) {
      this.pauseBgmInternal();
    } else if (!this.bgmPaused && !this.muted && this.gestureUnlocked && !this.isBgmPlaying && !this.isBgmLoading) {
      void this.playCurrentBgm();
    }
    this.emitChange();
  }

  setSfxVolume(volume: number): void {
    if (!Number.isFinite(volume)) return;
    this.sfxVolume = Math.max(0, Math.min(1, volume));
    this.sfx.setVolume(this.sfxVolume);
    this.emitChange();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.sfx.setMuted(muted);
    if (this.audio) {
      this.audio.muted = muted;
      this.audio.volume = muted ? 0 : this.bgmVolume;
    }
    if (muted) {
      this.pauseBgmInternal();
    } else if (!this.bgmPaused && this.gestureUnlocked && this.bgmVolume > 0) {
      void this.playCurrentBgm();
    }
    this.emitChange();
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setOrderMode(mode: BgmOrderMode): void {
    this.orderMode = mode;
    this.emitChange();
  }

  toggleOrderMode(): BgmOrderMode {
    this.orderMode = this.orderMode === 'sequential' ? 'shuffle' : 'sequential';
    this.emitChange();
    return this.orderMode;
  }

  selectTrack(index: number, autoPlay = true): void {
    if (this.playlist.length === 0) return;
    const len = this.playlist.length;
    this.currentIndex = ((index % len) + len) % len;
    this.playGeneration += 1;
    this.applyTrackSource();
    if (autoPlay && !this.muted && this.bgmVolume > 0) {
      this.bgmPaused = false;
      void this.playCurrentBgm();
    } else {
      this.emitChange();
    }
  }

  nextTrack(autoPlay = true): void {
    if (this.playlist.length === 0) return;
    if (this.orderMode === 'shuffle' && this.playlist.length > 1) {
      let candidate = Math.floor(this.randomFn() * this.playlist.length);
      if (candidate === this.currentIndex) {
        candidate = (candidate + 1) % this.playlist.length;
      }
      this.selectTrack(candidate, autoPlay);
      return;
    }
    this.selectTrack(this.currentIndex + 1, autoPlay);
  }

  prevTrack(autoPlay = true): void {
    if (this.playlist.length === 0) return;
    this.selectTrack(this.currentIndex - 1, autoPlay);
  }

  async playCurrentBgm(): Promise<void> {
    if (
      this.disposed ||
      this.playlist.length === 0 ||
      this.muted ||
      this.bgmPaused ||
      this.bgmVolume <= 0
    ) {
      return;
    }
    const el = this.ensureAudio();
    if (!el) return;
    if (!el.src) {
      this.applyTrackSource();
    }
    el.muted = this.muted;
    el.volume = this.bgmVolume;
    const gen = ++this.playGeneration;
    this.isBgmLoading = true;
    this.emitChange();
    try {
      await el.play();
      // 新请求复用同一个元素，旧回调不能暂停它或覆盖新状态。
      if (gen !== this.playGeneration || this.disposed) return;
      if (
        this.muted ||
        this.bgmPaused ||
        this.bgmVolume <= 0
      ) {
        el.pause();
        this.isBgmLoading = false;
        this.isBgmPlaying = false;
        this.emitChange();
        return;
      }
      const actuallyPlaying = typeof el.paused === 'boolean' ? !el.paused : true;
      this.isBgmPlaying = actuallyPlaying;
      this.isBgmLoading = !actuallyPlaying && (el.readyState ?? 4) < 3;
      this.autoplayBlocked = false;
      if (actuallyPlaying) {
        this.gestureUnlocked = true;
        this.detachGestureUnlockListeners();
      }
    } catch (error) {
      if (gen !== this.playGeneration || this.disposed) {
        return;
      }
      this.isBgmLoading = false;
      const isAbort =
        typeof error === 'object' &&
        error !== null &&
        'name' in error &&
        (error as { name?: string }).name === 'AbortError';
      if (isAbort) {
        this.emitChange();
        return;
      }
      // 浏览器拦截自动播放：静默降级为纯 SFX，等待用户真实交互手势后平滑开启
      this.isBgmPlaying = false;
      this.autoplayBlocked = true;
    }
    this.emitChange();
  }

  pauseBgm(): void {
    this.bgmPaused = true;
    this.pauseBgmInternal();
    this.emitChange();
  }

  resumeBgm(): void {
    this.bgmPaused = false;
    this.gestureUnlocked = true;
    if (!this.muted && this.bgmVolume > 0) {
      void this.playCurrentBgm();
    } else {
      this.emitChange();
    }
  }

  toggleBgmPause(): boolean {
    if (this.bgmPaused || (!this.isBgmPlaying && !this.isBgmLoading)) {
      this.resumeBgm();
    } else {
      this.pauseBgm();
    }
    return this.bgmPaused;
  }

  dispose(): void {
    this.disposed = true;
    this.playGeneration += 1;
    this.detachBrowserListeners();
    if (this.audio) {
      this.audio.pause();
      this.audio.removeEventListener('ended', this.onTrackEnded);
      this.audio.removeEventListener('error', this.onTrackError);
      this.audio.removeEventListener('playing', this.onTrackPlaying);
      this.audio.removeEventListener('pause', this.onTrackPause);
      this.audio.removeEventListener('waiting', this.onTrackWaiting);
      this.audio = null;
    }
    this.isBgmPlaying = false;
    this.isBgmLoading = false;
    this.sfx.dispose();
    this.listeners.clear();
  }

  private pauseBgmInternal(): void {
    this.playGeneration += 1;
    if (this.audio) {
      this.audio.pause();
    }
    this.isBgmPlaying = false;
    this.isBgmLoading = false;
  }

  private ensureAudio(): HtmlAudioLike | null {
    if (this.audio) {
      return this.audio;
    }
    if (typeof Audio === 'undefined' && this.createAudioElement === defaultCreateAudioElement) {
      return null;
    }
    const el = this.createAudioElement();
    el.preload = 'none';
    el.loop = false;
    el.addEventListener('ended', this.onTrackEnded);
    el.addEventListener('error', this.onTrackError);
    el.addEventListener('playing', this.onTrackPlaying);
    el.addEventListener('pause', this.onTrackPause);
    el.addEventListener('waiting', this.onTrackWaiting);
    this.audio = el;
    return el;
  }

  private applyTrackSource(): void {
    const el = this.ensureAudio();
    const track = this.playlist[this.currentIndex];
    if (!el || !track) return;
    el.src = track.src;
    el.preload = 'none';
  }

  private emitChange(): void {
    const snap = this.getSnapshot();
    for (const fn of this.listeners) {
      fn(snap);
    }
  }
}

export const sharedAudioManager = new AudioManager();
