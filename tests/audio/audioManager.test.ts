import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { AudioManager, type HtmlAudioEventType, type HtmlAudioLike } from '../../src/audio/audioManager.ts';
import { BGM_PLAYLIST } from '../../src/config/bgmPlaylist.ts';
import {
  computeParticleBudget,
  DESKTOP_PARTICLE_BUDGET,
  MOBILE_PARTICLE_BUDGET,
} from '../../src/renderer/layers/VfxLayer.ts';

function createMockAudio(options?: { blockPlay?: boolean; trackPausedProp?: boolean }) {
  let blocked = options?.blockPlay ?? false;
  let pausedState = true;
  const listeners: Record<HtmlAudioEventType, Set<() => void>> = {
    ended: new Set(),
    error: new Set(),
    playing: new Set(),
    pause: new Set(),
    waiting: new Set(),
  };
  const el: HtmlAudioLike = {
    src: '',
    preload: 'auto',
    volume: 1,
    muted: false,
    loop: true,
    play: vi.fn(async () => {
      if (blocked) {
        throw new Error('NotAllowedError');
      }
      pausedState = false;
    }),
    pause: vi.fn(() => {
      pausedState = true;
    }),
    addEventListener: (type, fn) => {
      listeners[type].add(fn);
    },
    removeEventListener: (type, fn) => {
      listeners[type].delete(fn);
    },
  };
  if (options?.trackPausedProp) {
    Object.defineProperty(el, 'paused', {
      configurable: true,
      get: () => pausedState,
    });
    Object.defineProperty(el, 'readyState', {
      configurable: true,
      get: () => 4,
    });
  }
  return {
    el,
    setBlocked: (v: boolean) => {
      blocked = v;
    },
    triggerEnded: () => {
      for (const fn of listeners.ended) fn();
    },
    triggerPause: () => {
      pausedState = true;
      for (const fn of listeners.pause) fn();
    },
    triggerPlaying: () => {
      pausedState = false;
      for (const fn of listeners.playing) fn();
    },
  };
}

function collectSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...collectSourceFiles(full));
    } else if (full.endsWith('.ts') || full.endsWith('.tsx')) {
      files.push(full);
    }
  }
  return files;
}

describe('Story 3.4 dual-channel AudioManager & VFX particle budget', () => {
  it('enforces HTML5 preload="none" streaming and cycles through all 4+ BGM tracks in sequential/shuffle mode', async () => {
    const mock = createMockAudio();
    const mgr = new AudioManager({
      playlist: BGM_PLAYLIST,
      createAudioElement: () => mock.el,
      randomFn: () => 0.75,
    });

    expect(BGM_PLAYLIST.length).toBeGreaterThanOrEqual(4);
    await mgr.playCurrentBgm();
    expect(mock.el.preload).toBe('none');
    expect(mock.el.loop).toBe(false);
    expect(mgr.getSnapshot().currentTrack?.id).toBe('skyward_cartography');
    expect(mgr.getSnapshot().isBgmPlaying).toBe(true);

    mock.triggerEnded();
    expect(mgr.getSnapshot().currentTrack?.id).toBe('distant_horizon');

    mgr.prevTrack();
    expect(mgr.getSnapshot().currentTrack?.id).toBe('skyward_cartography');

    mgr.setOrderMode('shuffle');
    mgr.nextTrack();
    expect(mgr.getSnapshot().currentTrack?.id).not.toBe('skyward_cartography');

    mgr.setBgmVolume(0.25);
    expect(mock.el.volume).toBe(0.25);
    mgr.setMuted(true);
    expect(mock.el.muted).toBe(true);
    expect(mgr.getSnapshot().isBgmPlaying).toBe(false);
    mgr.dispose();
  });

  it('gracefully falls back to SFX-only when browser blocks autoplay and unlocks on first user gesture', async () => {
    const mock = createMockAudio({ blockPlay: true });
    const mgr = new AudioManager({
      playlist: BGM_PLAYLIST,
      createAudioElement: () => mock.el,
    });

    await mgr.playCurrentBgm();
    expect(mgr.getSnapshot().autoplayBlocked).toBe(true);
    expect(mgr.getSnapshot().isBgmPlaying).toBe(false);

    mock.setBlocked(false);
    mgr.unlockWithUserGesture();
    await Promise.resolve();
    await Promise.resolve();
    expect(mgr.getSnapshot().autoplayBlocked).toBe(false);
    expect(mgr.getSnapshot().isBgmPlaying).toBe(true);
    mgr.dispose();
  });

  it('halves mobile particle budget (50% of desktop) and zeros particles under reduced-motion', () => {
    expect(computeParticleBudget(false, false)).toBe(DESKTOP_PARTICLE_BUDGET);
    expect(computeParticleBudget(true, false)).toBe(MOBILE_PARTICLE_BUDGET);
    expect(MOBILE_PARTICLE_BUDGET).toBe(DESKTOP_PARTICLE_BUDGET / 2);
    expect(computeParticleBudget(false, true)).toBe(0);
    expect(computeParticleBudget(true, true)).toBe(0);
  });

  it('handles mute-before-first-play, stale async play race, AbortError, and NaN volume safely', async () => {
    const pendingPlay: { resolve: (() => void) | null } = { resolve: null };
    const mock = createMockAudio();
    mock.el.play = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          pendingPlay.resolve = resolve;
        }),
    );

    const mgr = new AudioManager({
      playlist: BGM_PLAYLIST,
      createAudioElement: () => mock.el,
    });

    // Mute before first gesture, then unlock, then unmute: should start playback even when audio was null
    mgr.setMuted(true);
    mgr.unlockWithUserGesture();
    expect(mgr.getSnapshot().isBgmPlaying).toBe(false);
    mgr.setMuted(false);
    expect(mock.el.play).toHaveBeenCalledTimes(1);

    // Mute while play() is still pending -> stale resolve must pause and NOT mark playing
    mgr.setMuted(true);
    pendingPlay.resolve?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(mgr.getSnapshot().isBgmPlaying).toBe(false);
    expect(mock.el.pause).toHaveBeenCalled();

    // AbortError must NOT mark autoplayBlocked
    const abortErr = Object.assign(new Error('interrupted'), { name: 'AbortError' });
    mock.el.play = vi.fn(async () => {
      throw abortErr;
    });
    mgr.setMuted(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(mgr.getSnapshot().autoplayBlocked).toBe(false);

    // NaN volume inputs are ignored
    const prevBgm = mgr.getSnapshot().bgmVolume;
    const prevSfx = mgr.getSnapshot().sfxVolume;
    mgr.setBgmVolume(Number.NaN);
    mgr.setSfxVolume(Number.NaN);
    expect(mgr.getSnapshot().bgmVolume).toBe(prevBgm);
    expect(mgr.getSnapshot().sfxVolume).toBe(prevSfx);
    mgr.dispose();
  });

  it('uses original English BGM track titles and supports independent BGM pause/resume without muting SFX', async () => {
    expect(BGM_PLAYLIST.map((t) => t.title)).toEqual([
      'Skyward Cartography',
      'Distant Horizon',
      'Catharsis',
      'Cloud Gen Shin',
    ]);

    const mock = createMockAudio();
    const mgr = new AudioManager({
      playlist: BGM_PLAYLIST,
      createAudioElement: () => mock.el,
    });

    await mgr.playCurrentBgm();
    expect(mgr.getSnapshot().isBgmPlaying).toBe(true);
    expect(mgr.getSnapshot().bgmPaused).toBe(false);

    // Pausing BGM keeps global muted=false and blocks unlockWithUserGesture/unmute from auto-resuming
    mgr.pauseBgm();
    expect(mgr.getSnapshot().bgmPaused).toBe(true);
    expect(mgr.getSnapshot().isBgmPlaying).toBe(false);
    expect(mgr.getSnapshot().muted).toBe(false);

    mgr.unlockWithUserGesture();
    await Promise.resolve();
    expect(mgr.getSnapshot().isBgmPlaying).toBe(false);

    // Explicit toggle resumes playback
    mgr.toggleBgmPause();
    await Promise.resolve();
    await Promise.resolve();
    expect(mgr.getSnapshot().bgmPaused).toBe(false);
    expect(mgr.getSnapshot().isBgmPlaying).toBe(true);

    mgr.dispose();
  });

  it('syncs isBgmPlaying & isBgmLoading truthfully with native HTMLAudio pause/playing events', async () => {
    const mock = createMockAudio({ trackPausedProp: true });
    const mgr = new AudioManager({
      playlist: BGM_PLAYLIST,
      createAudioElement: () => mock.el,
    });

    // 初始未播时绝不虚报播放中
    expect(mgr.getSnapshot().isBgmPlaying).toBe(false);
    expect(mgr.getSnapshot().isBgmLoading).toBe(false);

    await mgr.playCurrentBgm();
    expect(mgr.getSnapshot().isBgmPlaying).toBe(true);
    expect(mgr.getSnapshot().isBgmLoading).toBe(false);

    // 外部（如系统媒体键/蓝牙断开）触发 <audio> pause 事件时立即同步为非播放态
    mock.triggerPause();
    expect(mgr.getSnapshot().isBgmPlaying).toBe(false);

    // 外部恢复 playing 事件时同步回到播放中
    mock.triggerPlaying();
    expect(mgr.getSnapshot().isBgmPlaying).toBe(true);
    mgr.dispose();
  });

  it('statically forbids decodeAudioData anywhere inside src/ (ADR-03 anti-PCM explosion)', () => {
    const srcDir = resolve(process.cwd(), 'src');
    const files = collectSourceFiles(srcDir);
    for (const file of files) {
      const raw = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\r\n]*/g, '');
      expect(/\bdecodeAudioData\b/.test(raw), `${file} must NOT call decodeAudioData`).toBe(false);
    }
  });
});

it('加载期间调音量不会重复播放，过期播放回调不暂停当前曲目', async () => {
  const mock = createMockAudio();
  const mgr = new AudioManager({ playlist: BGM_PLAYLIST, createAudioElement: () => mock.el });
  await mgr.playCurrentBgm();
  const resolvers: Array<() => void> = [];
  vi.mocked(mock.el.play).mockImplementation(() => new Promise<void>((resolve) => resolvers.push(resolve)));
  mgr.nextTrack();
  mgr.setBgmVolume(0.45);
  expect(resolvers).toHaveLength(1);
  const latest = mgr.playCurrentBgm();
  const pauses = vi.mocked(mock.el.pause).mock.calls.length;
  resolvers[1]!();
  await latest;
  resolvers[0]!();
  await Promise.resolve();
  expect(mock.el.pause).toHaveBeenCalledTimes(pauses);
  expect(mgr.getSnapshot().isBgmPlaying).toBe(true);
  mgr.dispose();
});
