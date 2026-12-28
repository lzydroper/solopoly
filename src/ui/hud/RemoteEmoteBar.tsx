import { useEffect, useState } from 'react';
import {
  ROOM_EMOTE_CATALOG,
  ROOM_EMOTE_IDS,
  type RoomEmoteId,
} from '../../runtime/roomProtocol.ts';
import { chartName } from '../../renderer/routePlan.ts';
import { runtimeBus } from '../../runtime/eventBus.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { CloseButton } from '../primitives/CloseButton.tsx';

const EMOTE_DISPLAY_DURATION_MS = 3_500;

// 地图标记与短语走同一条房间消息通道，切换面板也保留冷却。
export function useEmoteCooldown() {
  const readyAt = useGameStore(s => s.remoteRoom?.emoteReadyAtMs ?? 0);
  const [remaining, setRemaining] = useState(0);
  useEffect(() => {
    if (!readyAt) {
      setRemaining(0);
      return;
    }
    let timer: number | undefined;
    const refresh = () => {
      const delta = Math.max(0, readyAt - Date.now());
      setRemaining(Math.ceil(delta / 1000));
      if (delta > 0) timer = window.setTimeout(refresh, Math.min(1000, delta));
    };
    refresh();
    return () => window.clearTimeout(timer);
  }, [readyAt]);
  return remaining;
}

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

  const cooldownRemainingSec = useEmoteCooldown();
  const inCooldown = cooldownRemainingSec > 0;

  if (transportMode !== 'remote' || hidden) {
    return null;
  }

  const handleSelectEmote = (emoteId: RoomEmoteId): void => {
    if (inCooldown || connectionStatus !== 'open') {
      return;
    }
    const res = sendRemoteEmote(emoteId);
    if (res.ok) {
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
    const state = useGameStore.getState().gameState;
    const nodeId = activeEmote.nodeId ?? state.players[activeEmote.playerId]?.position;
    if (nodeId && Date.now() - activeEmote.receivedAtMs < EMOTE_DISPLAY_DURATION_MS) {
      runtimeBus.emit('board:signal', {
        nodeId,
        ping: !!activeEmote.nodeId,
        iconId: activeEmote.nodeId ? 'relic_junction_compass' : ROOM_EMOTE_CATALOG[activeEmote.emoteId].iconId,
        message: activeEmote.nodeId ? activeEmote.displayName + ' 的标记' : ROOM_EMOTE_CATALOG[activeEmote.emoteId].label,
      });
    }
    const timer = window.setTimeout(() => {
      clearActiveRemoteEmote();
    }, Math.max(0, EMOTE_DISPLAY_DURATION_MS - (Date.now() - activeEmote.receivedAtMs)));
    return () => {
      window.clearTimeout(timer);
    };
  }, [activeEmote, hidden, clearActiveRemoteEmote]);

  if (transportMode !== 'remote' || hidden || !activeEmote) {
    return null;
  }

  const def = ROOM_EMOTE_CATALOG[activeEmote.emoteId];
  const { config, gameState } = useGameStore.getState();
  const ping = activeEmote.nodeId && config.map.nodes.find(node => node.id === activeEmote.nodeId);
  if (ping) {
    return (
      <button
        type="button"
        className="atlas-glass-surface atlas-focus-ring pointer-events-auto flex min-h-11 max-w-[90vw] cursor-pointer items-center gap-1.5 rounded-full border px-3 text-caption text-ink-primary"
        onClick={() => {
          runtimeBus.emit('camera:focusNode', { nodeId: ping.id, source: 'manual' });
          clearActiveRemoteEmote();
        }}
      >
        <AtlasIcon id="relic_junction_compass" size={17} />
        <span className="truncate">{activeEmote.displayName} 标记了 {chartName(gameState, ping)}</span>
        <strong className="shrink-0 text-primary-deep">定位</strong>
      </button>
    );
  }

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
