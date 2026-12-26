import { lazy, Suspense, useEffect, useState } from 'react';
import { sharedAudioManager, type AudioSnapshot } from './audio/audioManager.ts';
import { BGM_PLAYLIST } from './config/bgmPlaylist.ts';
import { runtimeBus } from './runtime/eventBus.ts';
import { useUiStore } from './state/uiStore.ts';
import { gamePersistence } from './storage/persistence.ts';
import { LobbyView } from './ui/lobby/LobbyView.tsx';
import { CloseButton } from './ui/primitives/CloseButton.tsx';

const PlayableBoardView = lazy(() =>
  import('./ui/PlayableBoardView.tsx').then((m) => ({ default: m.PlayableBoardView })),
);

const DevDebugDrawer = import.meta.env.DEV
  ? lazy(() => import('./ui/debug/DebugDrawer.tsx'))
  : null;

function makeAudioPersistKey(snap: AudioSnapshot): string {
  return `${snap.bgmVolume}|${snap.sfxVolume}|${String(snap.muted)}|${String(snap.bgmPaused)}|${snap.orderMode}|${snap.currentTrack?.id ?? ''}`;
}

export function App() {
  const activeScreen = useUiStore((s) => s.activeScreen);
  const boardTheme = useUiStore((s) => s.boardTheme);
  const reducedMotionOverride = useUiStore((s) => s.reducedMotionOverride);
  const toastQueue = useUiStore((s) => s.toastQueue);
  const dismissToast = useUiStore((s) => s.dismissToast);
  const activeToast = toastQueue[0] ?? null;
  const [devDebugOpen, setDevDebugOpen] = useState<boolean>(() => {
    if (!import.meta.env.DEV || typeof window === 'undefined') {
      return false;
    }
    return new URLSearchParams(window.location.search).get('debug') === '1';
  });

  useEffect(() => {
    if (!import.meta.env.DEV) {
      return;
    }
    const onKeyDown = (ev: KeyboardEvent): void => {
      if ((ev.ctrlKey || ev.metaKey) && ev.shiftKey && ev.key.toLowerCase() === 'd') {
        ev.preventDefault();
        setDevDebugOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = boardTheme;
  }, [boardTheme]);

  useEffect(() => {
    document.documentElement.dataset.reducedMotion =
      reducedMotionOverride === null
        ? 'system'
        : reducedMotionOverride
          ? 'true'
          : 'false';
  }, [reducedMotionOverride]);

  useEffect(() => {
    if (!activeToast) return;
    const timer = setTimeout(() => {
      useUiStore.getState().dismissToast();
    }, 3800);
    return () => clearTimeout(timer);
  }, [activeToast]);

  useEffect(() => {
    // 1. 先订阅全局 ui:showToast 并冲刷启动期积压通知（坏档清理/无痕降级提示零丢失）
    const unsubToast = runtimeBus.on('ui:showToast', (payload) => {
      useUiStore.getState().pushToast(payload);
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
      useUiStore.getState().setOnboardingHintsDisabled(s.onboardingHintsDisabled);
      useUiStore.getState().setDismissedHintIds(s.dismissedHintIds);
      useUiStore.getState().setHideRemoteEmotes(Boolean(s.hideRemoteEmotes));
      document.documentElement.dataset.theme = s.boardTheme;
      document.documentElement.dataset.reducedMotion =
        s.reducedMotionOverride === null
          ? 'system'
          : s.reducedMotionOverride
            ? 'true'
            : 'false';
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
      (s) =>
        `${String(s.reducedMotionOverride)}:${s.boardTheme}:${String(s.onboardingHintsDisabled)}:${s.dismissedHintIds.join(',')}:${String(s.hideRemoteEmotes)}`,
      () => {
        const ui = useUiStore.getState();
        gamePersistence.saveSettings({
          reducedMotionOverride: ui.reducedMotionOverride,
          boardTheme: ui.boardTheme,
          onboardingHintsDisabled: ui.onboardingHintsDisabled,
          dismissedHintIds: ui.dismissedHintIds,
          hideRemoteEmotes: ui.hideRemoteEmotes,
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
      {activeScreen === 'lobby' ? (
        <LobbyView />
      ) : (
        <Suspense
          fallback={
            <div
              role="status"
              aria-live="polite"
              className="flex h-full w-full flex-col items-center justify-center gap-3 bg-surface-sky px-6 text-center text-ink-primary"
            >
              <div className="h-9 w-9 animate-spin rounded-full border-2 border-border-bronze border-t-primary" />
              <div className="text-title text-ink-primary">正在展开浮空群岛海图…</div>
              <div className="text-caption text-ink-secondary">
                正在初始化本地矢量地图与渲染管线
              </div>
            </div>
          }
        >
          <PlayableBoardView />
        </Suspense>
      )}

      {/* 大厅态全局轻提示（局内态由 PlayableBoardView 顶部中央统一消息槽承接，绝不互相遮挡） */}
      {activeScreen === 'lobby' && activeToast && (
        <div className="safe-pad-top pointer-events-none fixed inset-x-0 top-3 z-50 flex justify-center px-3">
          <div
            role="status"
            aria-live="polite"
            className={`pointer-events-auto flex items-center gap-2 rounded-full border py-1 pr-1.5 pl-3.5 text-caption ${
              activeToast.tone === 'danger'
                ? 'border-danger/75 bg-danger-soft/92 text-danger backdrop-blur-md shadow-(--shadow-modal)'
                : activeToast.tone === 'warning'
                  ? 'atlas-glass-surface border-warning/70 text-warning'
                  : 'atlas-glass-surface text-ink-primary'
            }`}
          >
            <span>{activeToast.message}</span>
            <CloseButton size="sm" ariaLabel="关闭提示" onClick={dismissToast} />
          </div>
        </div>
      )}

      {import.meta.env.DEV && DevDebugDrawer && devDebugOpen && (
        <Suspense fallback={null}>
          <DevDebugDrawer open={devDebugOpen} onClose={() => setDevDebugOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
