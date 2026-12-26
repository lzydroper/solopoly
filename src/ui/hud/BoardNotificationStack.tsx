import type { ReactNode } from 'react';
import { getWeatherIconId } from '../../assets/svg/index.ts';
import {
  APP_COPY,
  ERROR_MESSAGE_TEMPLATES,
  formatTemplate,
  WEATHER_NAMES,
} from '../../config/copyTemplates.ts';
import { WEATHER_MULTIPLIERS } from '../../engine/economy.ts';
import type { GameConfig, GameState } from '../../engine/state.ts';
import type { RemoteRoomSessionState } from '../../state/gameStore.ts';
import type { BridgePreviewState, RuntimeToastItem } from '../../state/uiStore.ts';
import type { NodeId } from '../../types/ids.ts';
import type { GameError } from '../../types/result.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { CloseButton } from '../primitives/CloseButton.tsx';
import { BattleAnnouncementBanner } from './BattleTickerBar.tsx';
import { RemoteEmoteToast } from './RemoteEmoteBar.tsx';
import { RemoteTurnTimerBadge } from './RemoteTurnTimerBadge.tsx';

export interface BoardNotificationStackProps {
  readonly isCompactViewport: boolean;
  readonly primaryCenterSlot: ReactNode;
  readonly remoteAlertMessage: string | null;
  readonly isRemoteReconnecting: boolean;
  readonly isRemoteDisconnected: boolean;
  readonly remoteRoom: RemoteRoomSessionState | null;
  readonly isLocalAutopilot: boolean;
  readonly hideRemoteEmotes: boolean;
  readonly gameState: GameState;
  readonly config: GameConfig;
  readonly weatherInfoOpen: boolean;
  readonly bridgePreview: BridgePreviewState | null;
  readonly activeToast: RuntimeToastItem | null;
  readonly lastError: GameError | null;
  readonly onReconnectRemoteRoomNow: () => void;
  readonly onClearRemoteRoomError: () => void;
  readonly onReturnToLobby: () => void;
  readonly onResumeRemoteManualControl: () => void;
  readonly onCloseWeatherInfo: () => void;
  readonly onCloseBridgePreview: () => void;
  readonly onFocusNode: (nodeId: NodeId) => void;
  readonly onDismissToast: () => void;
  readonly onClearError: () => void;
}

/**
 * 顶栏下方统一非重叠通知纵列（窄屏倒计时 / 窄屏主槽位 / 联机重连与托管 / 暴涨 / 天象 / 浮桥 / 战况公告 / Toast / 错误）。
 */
export function BoardNotificationStack({
  isCompactViewport,
  primaryCenterSlot,
  remoteAlertMessage,
  isRemoteReconnecting,
  isRemoteDisconnected,
  remoteRoom,
  isLocalAutopilot,
  hideRemoteEmotes,
  gameState,
  config,
  weatherInfoOpen,
  bridgePreview,
  activeToast,
  lastError,
  onReconnectRemoteRoomNow,
  onClearRemoteRoomError,
  onReturnToLobby,
  onResumeRemoteManualControl,
  onCloseWeatherInfo,
  onCloseBridgePreview,
  onFocusNode,
  onDismissToast,
  onClearError,
}: BoardNotificationStackProps) {
  return (
    <div className="relative mt-1.5 flex w-full max-w-[1440px] flex-col items-center gap-1.5">
      {isCompactViewport && <RemoteTurnTimerBadge />}
      {primaryCenterSlot && (
        <div className="flex justify-center lg:hidden">{primaryCenterSlot}</div>
      )}

      {remoteAlertMessage && (
        <div
          role="alert"
          className={`atlas-glass-surface pointer-events-auto inline-flex max-w-xl flex-wrap items-center gap-2 rounded-2xl border py-1 pr-1.5 pl-3.5 text-caption ${
            isRemoteReconnecting
              ? 'border-warning/80 text-warning'
              : 'border-danger/80 text-danger'
          }`}
        >
          <span className="font-semibold">{remoteAlertMessage}</span>
          {(isRemoteReconnecting || isRemoteDisconnected) && (
            <button
              type="button"
              onClick={onReconnectRemoteRoomNow}
              className="atlas-focus-ring min-h-[40px] shrink-0 cursor-pointer rounded-xl border border-border-bronze bg-primary px-3 text-caption font-semibold text-ink-primary hover:bg-primary-hover"
            >
              立即重连
            </button>
          )}
          {remoteRoom?.lastRoomError !== null && remoteRoom?.connectionStatus === 'open' && (
            <CloseButton
              size="sm"
              ariaLabel="关闭房间错误提示"
              onClick={onClearRemoteRoomError}
            />
          )}
          <button
            type="button"
            onClick={onReturnToLobby}
            className="atlas-focus-ring min-h-[40px] shrink-0 cursor-pointer rounded-xl border border-border-bronze bg-surface-cloud px-3 text-caption font-semibold text-ink-primary hover:bg-surface-parchment-alt"
          >
            返回大厅
          </button>
        </div>
      )}

      {isLocalAutopilot && (
        <div
          role="status"
          className="pointer-events-auto inline-flex max-w-xl items-center gap-2 rounded-2xl border border-warning/80 bg-warning-soft/95 py-1 pr-1.5 pl-3.5 text-caption text-warning backdrop-blur-md shadow-(--shadow-hud)"
        >
          <AtlasIcon id="badge_cooldown" size={14} />
          <span className="font-semibold">回合超时，当前已由 AI 托管</span>
          <button
            type="button"
            onClick={onResumeRemoteManualControl}
            className="atlas-focus-ring min-h-[40px] shrink-0 cursor-pointer rounded-xl border border-border-bronze bg-primary px-3 text-caption font-semibold text-ink-primary hover:bg-primary-hover"
          >
            恢复手动控制
          </button>
        </div>
      )}

      <RemoteEmoteToast hidden={hideRemoteEmotes} />

      {/* 操盘书黑市暴涨态轻量浮标 */}
      {gameState.marketSurgeTurnsRemaining > 0 && (
        <div
          role="status"
          className="font-numeric-badge pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-warning/65 bg-warning-soft/95 px-3 py-1 text-[11px] text-warning backdrop-blur-md shadow-(--shadow-hud)"
        >
          <AtlasIcon id="item_market_manipulator" size={13} />
          <span>
            {formatTemplate(APP_COPY.marketSurgeBadge, {
              percent: Math.round(config.balance.market.manipulatorSurgeRatio * 100),
              turns: gameState.marketSurgeTurnsRemaining,
            })}
          </span>
        </div>
      )}

      {/* 点击天气切换的轻量倍率说明条 */}
      {weatherInfoOpen && (
        <div
          role="status"
          className="atlas-glass-surface pointer-events-auto inline-flex items-center gap-2 rounded-full border border-crystal/60 py-1 pr-1.5 pl-3.5 text-caption text-ink-primary"
        >
          <AtlasIcon id={getWeatherIconId(gameState.weather)} size={14} />
          <span className="font-numeric-badge">
            {formatTemplate(APP_COPY.weatherEffect, {
              name: WEATHER_NAMES[gameState.weather],
              ...WEATHER_MULTIPLIERS[gameState.weather],
            })}
          </span>
          <CloseButton size="sm" ariaLabel="关闭天象说明" onClick={onCloseWeatherInfo} />
        </div>
      )}

      {/* 浮桥双岛连通预览条 */}
      {bridgePreview && (
        <div
          role="status"
          className="atlas-glass-surface pointer-events-auto inline-flex items-center gap-2 rounded-full border py-1 pr-1.5 pl-3.5 text-caption text-ink-primary"
        >
          <AtlasIcon id="item_bridge_decree" size={15} />
          <span>
            <strong>{bridgePreview.name}</strong>：{bridgePreview.fromIslandName} ⇄{' '}
            {bridgePreview.toIslandName}（
            <span className={bridgePreview.isOpen ? 'text-success font-semibold' : 'text-danger font-semibold'}>
              {bridgePreview.isOpen ? '通行开启' : '已断开'}
            </span>
            ）
          </span>
          <CloseButton size="sm" ariaLabel="关闭浮桥预览" onClick={onCloseBridgePreview} />
        </div>
      )}

      {/* S05 重要时刻弹出式公告 */}
      <BattleAnnouncementBanner onFocusNode={onFocusNode} />

      {/* 统一轻量 Toast */}
      {activeToast && (
        <div
          role="status"
          className={`pointer-events-auto inline-flex items-center gap-2 rounded-full border py-1 pr-1.5 pl-3.5 text-caption ${
            activeToast.tone === 'warning'
              ? 'border-warning/75 bg-warning-soft/92 text-warning backdrop-blur-md shadow-(--shadow-hud)'
              : activeToast.tone === 'danger'
                ? 'border-danger/75 bg-danger-soft/92 text-danger backdrop-blur-md shadow-(--shadow-hud)'
                : activeToast.tone === 'success'
                  ? 'atlas-glass-surface border-success/70 text-success'
                  : 'atlas-glass-surface text-ink-primary'
          }`}
        >
          <span className="font-medium">{activeToast.message}</span>
          <CloseButton size="sm" ariaLabel="关闭提示" onClick={onDismissToast} />
        </div>
      )}

      {/* 错误提示 Toast */}
      {lastError && (
        <div
          role="alert"
          className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-danger/80 bg-danger-soft/92 py-1 pr-1.5 pl-3.5 text-caption text-danger backdrop-blur-md shadow-(--shadow-hud)"
        >
          <span>{formatTemplate(ERROR_MESSAGE_TEMPLATES[lastError.code], lastError.params)}</span>
          <CloseButton size="sm" ariaLabel="关闭错误提示" onClick={onClearError} />
        </div>
      )}
    </div>
  );
}
