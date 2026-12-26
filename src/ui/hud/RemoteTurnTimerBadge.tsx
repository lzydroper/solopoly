import { useEffect, useRef, useState } from 'react';
import { runtimeBus } from '../../runtime/eventBus.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';

export function RemoteTurnTimerBadge() {
  const transportMode = useGameStore((s) => s.transportMode);
  const remoteRoom = useGameStore((s) => s.remoteRoom);
  const localPlayerId = useGameStore((s) => s.localPlayerId);
  const players = useGameStore((s) => s.gameState.players);
  const phase = useGameStore((s) => s.gameState.phase);
  const reducedMotionOverride = useUiStore((s) => s.reducedMotionOverride);
  const reducedMotion =
    reducedMotionOverride !== null
      ? reducedMotionOverride
      : typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const [nowMs, setNowMs] = useState(() => Date.now());
  const lastBeepSecRef = useRef<number | null>(null);

  const turnDeadlineMs = remoteRoom?.turnDeadlineMs ?? null;
  const turnDurationSec = remoteRoom?.turnDurationSec ?? 0;
  const timerOwnerId = remoteRoom?.timerOwnerId ?? null;
  const serverOffsetMs = remoteRoom?.serverOffsetMs ?? 0;

  useEffect(() => {
    if (
      transportMode !== 'remote' ||
      turnDurationSec <= 0 ||
      turnDeadlineMs === null ||
      phase === 'GAME_OVER'
    ) {
      return;
    }
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => {
      window.clearInterval(timer);
    };
  }, [transportMode, turnDurationSec, turnDeadlineMs, phase]);

  const isVisible =
    transportMode === 'remote' &&
    remoteRoom !== null &&
    phase !== 'GAME_OVER' &&
    turnDurationSec > 0 &&
    turnDeadlineMs !== null &&
    timerOwnerId !== null;

  const remainingMs = isVisible
    ? Math.max(0, turnDeadlineMs - (nowMs + serverOffsetMs))
    : 0;
  const remainingSec = isVisible ? Math.ceil(remainingMs / 1000) : 0;
  const isLocalOwner = isVisible && timerOwnerId === localPlayerId;
  const isUrgent = isLocalOwner && remainingSec > 0 && remainingSec <= 5;
  const isWarning = isLocalOwner && remainingSec > 5 && remainingSec <= 10;

  useEffect(() => {
    if (!isUrgent) {
      lastBeepSecRef.current = null;
      return;
    }
    if (lastBeepSecRef.current !== remainingSec) {
      lastBeepSecRef.current = remainingSec;
      runtimeBus.emit('audio:playSfx', { sfxId: 'token_step' });
    }
  }, [isUrgent, remainingSec]);

  if (!isVisible) {
    return null;
  }

  const ownerName = isLocalOwner
    ? '你'
    : (players[timerOwnerId]?.name ?? '好友');

  const toneClass = isUrgent
    ? `border-danger bg-danger-soft text-danger${reducedMotion ? '' : ' motion-safe:animate-pulse'}`
    : isWarning
      ? 'border-warning bg-warning-soft text-warning'
      : isLocalOwner
        ? 'border-primary-deep/60 bg-primary/20 text-ink-primary'
        : 'border-border-hairline bg-surface-cloud/90 text-ink-secondary';

  return (
    <div
      role="timer"
      aria-live="off"
      aria-label={`${ownerName}剩余操作时间 ${remainingSec} 秒`}
      className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-xl border px-2 text-caption font-semibold transition-colors md:h-9 md:px-2.5 ${toneClass}`}
    >
      <AtlasIcon id="badge_cooldown" size={14} />
      <span className="hidden max-w-[72px] truncate text-[11px] sm:inline">{ownerName}</span>
      <span className="font-numeric-badge min-w-[26px] text-center text-[12px] tabular-nums">
        {remainingSec}s
      </span>
    </div>
  );
}
