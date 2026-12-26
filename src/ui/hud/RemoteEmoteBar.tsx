import { useEffect, useState } from 'react';
import {
  ROOM_EMOTE_CATALOG,
  ROOM_EMOTE_IDS,
  type RoomEmoteId,
} from '../../runtime/roomProtocol.ts';
import { runtimeBus } from '../../runtime/eventBus.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { CloseButton } from '../primitives/CloseButton.tsx';

const CLIENT_EMOTE_COOLDOWN_MS = 4_000;
const EMOTE_DISPLAY_DURATION_MS = 3_500;

interface RemoteEmoteControlsProps {
  readonly hidden?: boolean;
  readonly onBeforeOpen?: () => void;
}

export function RemoteEmoteControls({
  hidden = false,
  onBeforeOpen,
}: RemoteEmoteControlsProps) {
  const transportMode = useGameStore((s) => s.transportMode);
  const connectionStatus = useGameStore((s) => s.remoteRoom?.connectionStatus ?? 'idle');
  const sendRemoteEmote = useGameStore((s) => s.sendRemoteEmote);
  const open = useUiStore((s) => s.activePopover === 'emote');
  const togglePopover = useUiStore((s) => s.togglePopover);
  const closePopover = useUiStore((s) => s.closePopover);

  const [cooldownUntilMs, setCooldownUntilMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const cooldownRemainingSec = Math.max(0, Math.ceil((cooldownUntilMs - nowMs) / 1000));
  const inCooldown = cooldownRemainingSec > 0;

  useEffect(() => {
    if (!inCooldown) {
      return;
    }
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => {
      window.clearInterval(timer);
    };
  }, [inCooldown]);

  if (transportMode !== 'remote' || hidden) {
    return null;
  }

  const handleSelectEmote = (emoteId: RoomEmoteId): void => {
    if (inCooldown || connectionStatus !== 'open') {
      return;
    }
    const res = sendRemoteEmote(emoteId);
    if (res.ok) {
      const now = Date.now();
      setNowMs(now);
      setCooldownUntilMs(now + CLIENT_EMOTE_COOLDOWN_MS);
      closePopover();
      runtimeBus.emit('audio:playSfx', { sfxId: 'wax_stamp' });
    }
  };

  return (
    <div className="relative" data-popover-root="true">
      <button
        type="button"
        aria-expanded={open}
        aria-label="发送快捷短语"
        disabled={connectionStatus !== 'open'}
        onClick={() => {
          if (!open) {
            onBeforeOpen?.();
          }
          togglePopover('emote');
        }}
        className={`atlas-focus-ring flex h-11 w-11 cursor-pointer flex-col items-center justify-center rounded-xl border transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
          open
            ? 'border-border-bronze bg-primary text-ink-primary shadow-(--shadow-hud)'
            : 'atlas-glass-surface text-ink-primary hover:bg-surface-parchment-alt'
        }`}
      >
        <AtlasIcon id="badge_star" size={17} />
        <span className="text-[10px] leading-none font-semibold">短语</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="快捷短语"
          className="atlas-glass-panel atlas-animate-popover absolute right-0 bottom-full z-40 mb-2 w-[min(17rem,calc(100vw-1.5rem))] rounded-xl border p-2.5"
        >
          <div className="mb-2 flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <span className="text-caption font-semibold text-ink-primary">快捷短语</span>
              {inCooldown && (
                <span className="font-numeric-badge text-[11px] text-ink-muted tabular-nums">
                  冷却 {cooldownRemainingSec}s
                </span>
              )}
            </div>
            <CloseButton size="sm" ariaLabel="关闭快捷短语" onClick={closePopover} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            {ROOM_EMOTE_IDS.map((emoteId) => {
              const def = ROOM_EMOTE_CATALOG[emoteId];
              return (
                <button
                  key={emoteId}
                  type="button"
                  disabled={inCooldown || connectionStatus !== 'open'}
                  onClick={() => handleSelectEmote(emoteId)}
                  className="atlas-focus-ring inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-border-hairline bg-surface-cloud px-2.5 py-1.5 text-left text-caption font-medium text-ink-primary transition-colors hover:border-border-bronze hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <AtlasIcon id={def.iconId} size={16} />
                  <span className="truncate">{def.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

interface RemoteEmoteToastProps {
  readonly hidden?: boolean;
}

export function RemoteEmoteToast({ hidden = false }: RemoteEmoteToastProps) {
  const transportMode = useGameStore((s) => s.transportMode);
  const activeEmote = useGameStore((s) => s.remoteRoom?.activeEmote ?? null);
  const clearActiveRemoteEmote = useGameStore((s) => s.clearActiveRemoteEmote);

  useEffect(() => {
    if (!activeEmote || hidden) {
      return;
    }
    const timer = window.setTimeout(() => {
      clearActiveRemoteEmote();
    }, EMOTE_DISPLAY_DURATION_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [activeEmote, hidden, clearActiveRemoteEmote]);

  if (transportMode !== 'remote' || hidden || !activeEmote) {
    return null;
  }

  const def = ROOM_EMOTE_CATALOG[activeEmote.emoteId];

  return (
    <div
      role="status"
      aria-live="polite"
      className="atlas-glass-surface atlas-animate-popover pointer-events-none inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-caption text-ink-primary"
    >
      <AtlasIcon id={def.iconId} size={15} />
      <span className="font-semibold text-primary-deep">{activeEmote.displayName}：</span>
      <span className="font-medium">{def.label}</span>
    </div>
  );
}
