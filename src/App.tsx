import { useEffect, useState } from 'react';
import { sharedAudioManager, type AudioSnapshot } from './audio/audioManager.ts';
import { BGM_PLAYLIST } from './config/bgmPlaylist.ts';
import { runtimeBus } from './runtime/eventBus.ts';
import { useUiStore } from './state/uiStore.ts';
import { gamePersistence } from './storage/persistence.ts';
import { LobbyView } from './ui/lobby/LobbyView.tsx';
import { PlayableBoardView } from './ui/PlayableBoardView.tsx';

interface RuntimeToastItem {
  readonly message: string;
  readonly tone: 'info' | 'warning' | 'danger' | 'success';
}

function makeAudioPersistKey(snap: AudioSnapshot): string {
  return `${snap.bgmVolume}|${snap.sfxVolume}|${String(snap.muted)}|${String(snap.bgmPaused)}|${snap.orderMode}|${snap.currentTrack?.id ?? ''}`;
}

export function App() {
  const activeScreen = useUiStore((s) => s.activeScreen);
  const boardTheme = useUiStore((s) => s.boardTheme);
  const [toastQueue, setToastQueue] = useState<readonly RuntimeToastItem[]>([]);
  const activeToast = toastQueue[0] ?? null;

  useEffect(() => {
    document.documentElement.dataset.theme = boardTheme;
  }, [boardTheme]);

  useEffect(() => {
    if (!activeToast) return;
    const timer = setTimeout(() => {
      setToastQueue((prev) => prev.slice(1));
    }, 5500);
    return () => clearTimeout(timer);
  }, [activeToast]);

  useEffect(() => {
    // 1. 先订阅全局 ui:showToast 并冲刷启动期积压通知（坏档清理/无痕降级提示零丢失）
    const unsubToast = runtimeBus.on('ui:showToast', (payload) => {
      setToastQueue((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.message === payload.message && last.tone === payload.tone) {
          return prev;
        }
        return [...prev, payload];
      });
    });
    gamePersistence.flushPendingNotices();

    // 2. 恢复持久化设置与主题
    const loadedSettings = gamePersistence.loadSettings();
    if (loadedSettings.ok) {
      const s = loadedSettings.value;
      sharedAudioManager.setBgmVolume(s.bgmVolume);
      sharedAudioManager.setSfxVolume(s.sfxVolume);
      sharedAudioManager.setMuted(s.muted);
      sharedAudioManager.setOrderMode(s.bgmOrderMode);
      if (s.bgmTrackId) {
        const idx = BGM_PLAYLIST.findIndex((t) => t.id === s.bgmTrackId);
        if (idx >= 0) {
          sharedAudioManager.selectTrack(idx, false);
        }
      }
      if (s.bgmPaused) {
        sharedAudioManager.pauseBgm();
      }
      useUiStore.getState().setReducedMotionOverride(s.reducedMotionOverride);
      useUiStore.getState().setBoardTheme(s.boardTheme);
      document.documentElement.dataset.theme = s.boardTheme;
    }

    // 3. 全局音频监听与自动起播（支持大厅与局内全场景 SFX/BGM）
    sharedAudioManager.attachBrowserListeners();
    const snapAfterLoad = sharedAudioManager.getSnapshot();
    if (!snapAfterLoad.muted && !snapAfterLoad.bgmPaused && snapAfterLoad.bgmVolume > 0) {
      void sharedAudioManager.playCurrentBgm();
    }

    let lastPersistedAudioKey = makeAudioPersistKey(sharedAudioManager.getSnapshot());
    const unsubAudio = sharedAudioManager.subscribe((snap) => {
      const nextKey = makeAudioPersistKey(snap);
      if (nextKey === lastPersistedAudioKey) {
        return;
      }
      lastPersistedAudioKey = nextKey;
      gamePersistence.saveSettings({
        bgmVolume: snap.bgmVolume,
        sfxVolume: snap.sfxVolume,
        muted: snap.muted,
        bgmPaused: snap.bgmPaused,
        bgmOrderMode: snap.orderMode,
        bgmTrackId: snap.currentTrack?.id ?? null,
      });
    });

    const unsubUiPrefs = useUiStore.subscribe(
      (s) => `${String(s.reducedMotionOverride)}:${s.boardTheme}`,
      () => {
        const ui = useUiStore.getState();
        gamePersistence.saveSettings({
          reducedMotionOverride: ui.reducedMotionOverride,
          boardTheme: ui.boardTheme,
        });
      },
    );

    const unsubSfx = runtimeBus.on('audio:playSfx', ({ sfxId, pitchShift }) => {
      sharedAudioManager.playSfx(sfxId, pitchShift);
    });

    return () => {
      unsubToast();
      unsubAudio();
      unsubUiPrefs();
      unsubSfx();
      sharedAudioManager.detachBrowserListeners();
    };
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden">
      {activeScreen === 'lobby' ? <LobbyView /> : <PlayableBoardView />}

      {/* 全局非阻塞系统 / 存储提示条（大厅与局内通用，不阻塞地图与表单交互） */}
      {activeToast && (
        <div className="safe-pad-top pointer-events-none fixed inset-x-0 top-3 z-50 flex justify-center px-3">
          <div
            role="status"
            aria-live="polite"
            className={`pointer-events-auto flex items-center gap-3 rounded-full border px-4 py-1.5 text-caption shadow-(--shadow-modal) ${
              activeToast.tone === 'danger'
                ? 'border-danger bg-danger-soft text-danger'
                : activeToast.tone === 'warning'
                  ? 'border-border-bronze bg-surface-parchment text-ink-primary'
                  : 'border-primary bg-surface-parchment text-ink-primary'
            }`}
          >
            <span>{activeToast.message}</span>
            <button
              type="button"
              onClick={() => setToastQueue((prev) => prev.slice(1))}
              className="atlas-focus-ring min-h-[44px] min-w-[44px] cursor-pointer rounded px-2 font-semibold text-primary-deep"
            >
              知道了
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
