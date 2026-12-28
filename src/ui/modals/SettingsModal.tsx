import { sharedAudioManager, type AudioSnapshot } from '../../audio/audioManager.ts';
import type { BoardTheme } from '../../state/uiStore.ts';
import { ONBOARDING_HINTS } from '../hud/onboardingHints.ts';
import { AtlasButton, IRREVERSIBLE_HOLD_MS } from '../primitives/AtlasButton.tsx';
import { CloseButton } from '../primitives/CloseButton.tsx';

export interface SettingsModalInGameProps {
  readonly hideRemoteEmotes: boolean;
  readonly transportMode: 'local' | 'remote';
  readonly canSurrender: boolean;
  readonly onSetHideRemoteEmotes: (hidden: boolean) => void;
  readonly onReturnToLobby: () => void;
  readonly onSurrender: () => void;
  readonly onRestartGame: () => void;
}

export interface SettingsModalProps {
  readonly audioSnap: AudioSnapshot;
  readonly boardTheme: BoardTheme;
  readonly reducedMotionOverride: boolean | null;
  readonly onboardingHintsDisabled: boolean;
  readonly dismissedHintIds: readonly string[];
  readonly onClose: () => void;
  readonly onToggleBoardTheme: () => void;
  readonly onSetReducedMotionOverride: (value: boolean | null) => void;
  readonly onSetOnboardingHintsDisabled: (disabled: boolean) => void;
  readonly onResetOnboardingHints: () => void;
  /** 仅局内传入：显示联机快捷短语开关与返回大厅 / 认输 / 重开操作区 */
  readonly inGame?: SettingsModalInGameProps;
}

/**
 * S16 大厅与局内共享的统一系统设置弹窗（唯一术语与控件契约）。
 */
export function SettingsModal({
  audioSnap,
  boardTheme,
  reducedMotionOverride,
  onboardingHintsDisabled,
  dismissedHintIds,
  onClose,
  onToggleBoardTheme,
  onSetReducedMotionOverride,
  onSetOnboardingHintsDisabled,
  onResetOnboardingHints,
  inGame,
}: SettingsModalProps) {
  const isPausedOrIdle =
    audioSnap.bgmPaused || (!audioSnap.isBgmPlaying && !audioSnap.isBgmLoading);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="系统设置"
      className="atlas-animate-backdrop safe-pad-top safe-pad-bottom safe-pad-left safe-pad-right fixed inset-0 z-50 flex items-center justify-center bg-scrim-ink/45 p-4 backdrop-blur-[3px]"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="atlas-glass-panel atlas-animate-modal atlas-scrollbar max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border p-4">
        <div className="flex items-center justify-between border-b border-border-hairline/75 pb-2.5">
          <h2 className="text-heading text-ink-primary">系统设置</h2>
          <CloseButton ariaLabel="关闭设置" onClick={onClose} />
        </div>

        <div className="mt-3 space-y-2.5 text-body text-ink-secondary">
          {/* 音频控制卡 */}
          <div className="space-y-2.5 rounded-xl border border-border-hairline bg-surface-cloud p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    audioSnap.muted
                      ? 'bg-danger-soft text-danger'
                      : audioSnap.isBgmPlaying
                        ? 'bg-success-soft text-success'
                        : audioSnap.isBgmLoading
                          ? 'bg-warning-soft text-warning'
                          : 'bg-surface-parchment-alt text-ink-secondary'
                  }`}
                >
                  {audioSnap.muted
                    ? '已静音'
                    : audioSnap.bgmPaused
                      ? '已暂停'
                      : audioSnap.isBgmPlaying
                        ? '播放中'
                        : audioSnap.isBgmLoading
                          ? '加载中'
                          : '待播放'}
                </span>
                <p className="min-w-0 flex-1 truncate text-label text-ink-primary">
                  {audioSnap.currentTrack?.title ?? '暂无曲目'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => sharedAudioManager.toggleOrderMode()}
                className="atlas-focus-ring h-8 shrink-0 cursor-pointer rounded-lg border border-border-hairline bg-surface-parchment px-2.5 text-caption text-ink-primary hover:bg-surface-parchment-alt"
              >
                {audioSnap.orderMode === 'shuffle' ? '随机播放' : '顺序播放'}
              </button>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              <AtlasButton
                variant="secondary"
                className="h-9 min-h-[36px] whitespace-nowrap px-1.5 text-caption"
                onClick={() => sharedAudioManager.prevTrack()}
              >
                上一首
              </AtlasButton>
              <AtlasButton
                variant={isPausedOrIdle ? 'primary' : 'secondary'}
                className="h-9 min-h-[36px] whitespace-nowrap px-1.5 text-caption"
                onClick={() => sharedAudioManager.toggleBgmPause()}
              >
                {isPausedOrIdle ? '播放' : '暂停'}
              </AtlasButton>
              <AtlasButton
                variant="secondary"
                className="h-9 min-h-[36px] whitespace-nowrap px-1.5 text-caption"
                onClick={() => sharedAudioManager.nextTrack()}
              >
                下一首
              </AtlasButton>
              <AtlasButton
                variant={audioSnap.muted ? 'danger' : 'secondary'}
                className="h-9 min-h-[36px] whitespace-nowrap px-1.5 text-caption"
                onClick={() => sharedAudioManager.toggleMute()}
              >
                {audioSnap.muted ? '取消静音' : '静音'}
              </AtlasButton>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-0.5">
              <label className="flex flex-col gap-1 text-caption">
                <span className="flex justify-between tabular-nums">
                  <span>音乐音量</span>
                  <span>{Math.round(audioSnap.bgmVolume * 100)}%</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(audioSnap.bgmVolume * 100)}
                  onChange={(e) => sharedAudioManager.setBgmVolume(Number(e.target.value) / 100)}
                  className="atlas-focus-ring h-7 accent-primary"
                />
              </label>
              <label className="flex flex-col gap-1 text-caption">
                <span className="flex justify-between tabular-nums">
                  <span>音效音量</span>
                  <span>{Math.round(audioSnap.sfxVolume * 100)}%</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(audioSnap.sfxVolume * 100)}
                  onChange={(e) => sharedAudioManager.setSfxVolume(Number(e.target.value) / 100)}
                  className="atlas-focus-ring h-7 accent-primary"
                />
              </label>
            </div>

            {audioSnap.autoplayBlocked && (
              <p className="text-[11px] text-warning">
                浏览器已拦截自动播放，点击页面任意位置即可开启背景音乐。
              </p>
            )}
          </div>

          {/* 主题与减少动态 */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-2.5">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border-hairline bg-surface-cloud px-3 py-2">
              <span className="whitespace-nowrap text-label text-ink-primary">画布主题</span>
              <button
                type="button"
                onClick={onToggleBoardTheme}
                className="atlas-focus-ring min-h-[44px] shrink-0 cursor-pointer whitespace-nowrap rounded-md border border-border-bronze bg-surface-parchment px-3 text-caption font-semibold text-primary-deep hover:bg-surface-parchment-alt"
              >
                {boardTheme === 'astral' ? '星海星象' : '古卷云海'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg border border-border-hairline bg-surface-cloud px-3 py-2">
              <span className="whitespace-nowrap text-label text-ink-primary">减少动态</span>
              <button
                type="button"
                onClick={() => {
                  const next =
                    reducedMotionOverride === null
                      ? true
                      : reducedMotionOverride === true
                        ? false
                        : null;
                  onSetReducedMotionOverride(next);
                }}
                className="atlas-focus-ring min-h-[44px] shrink-0 cursor-pointer whitespace-nowrap rounded-md border border-border-bronze bg-surface-parchment px-3 text-caption text-ink-primary hover:bg-surface-parchment-alt"
              >
                {reducedMotionOverride === null
                  ? '跟随系统'
                  : reducedMotionOverride
                    ? '已开启'
                    : '已关闭'}
              </button>
            </div>
          </div>

          {/* 新手引导提示 */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border-hairline bg-surface-cloud px-3 py-2">
            <div>
              <div className="text-label text-ink-primary">新手引导提示</div>
              <div className="text-[11px] text-ink-secondary">
                {!onboardingHintsDisabled && dismissedHintIds.length >= ONBOARDING_HINTS.length
                  ? '已完成前 3 回合引导'
                  : '新局前 3 回合显示基础提示'}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {!onboardingHintsDisabled && dismissedHintIds.length > 0 && (
                <button
                  type="button"
                  onClick={onResetOnboardingHints}
                  className="atlas-focus-ring min-h-[44px] min-w-[44px] shrink-0 cursor-pointer rounded-md border border-border-hairline bg-surface-parchment px-3 text-caption text-ink-secondary hover:bg-surface-parchment-alt hover:text-ink-primary"
                >
                  重置
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (onboardingHintsDisabled) {
                    onResetOnboardingHints();
                  } else {
                    onSetOnboardingHintsDisabled(true);
                  }
                }}
                className="atlas-focus-ring min-h-[44px] min-w-[44px] shrink-0 cursor-pointer rounded-md border border-border-bronze bg-surface-parchment px-3 text-caption text-ink-primary hover:bg-surface-parchment-alt"
              >
                {onboardingHintsDisabled ? '已关闭' : '已开启'}
              </button>
            </div>
          </div>

          {/* 局内联机快捷短语开关 */}
          {inGame && inGame.transportMode === 'remote' && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border-hairline bg-surface-cloud px-3 py-2">
              <div>
                <div className="text-label text-ink-primary">快捷短语</div>
                <div className="text-[11px] text-ink-secondary">
                  隐藏后不再显示好友发送的快捷短语气泡
                </div>
              </div>
              <button
                type="button"
                onClick={() => inGame.onSetHideRemoteEmotes(!inGame.hideRemoteEmotes)}
                className="atlas-focus-ring min-h-[44px] min-w-[44px] shrink-0 cursor-pointer rounded-md border border-border-bronze bg-surface-parchment px-3 text-caption text-ink-primary hover:bg-surface-parchment-alt"
              >
                {inGame.hideRemoteEmotes ? '已隐藏' : '已开启'}
              </button>
            </div>
          )}

          {inGame?.transportMode === 'remote' && (
            <p className="text-caption text-ink-secondary">
              暂离会保留席位，可从大厅重连。不限时房间会等待你，限时房间仍会倒计时。
            </p>
          )}
          {/* 局内底栏操作区 */}
          {inGame && (
            <div className="grid grid-cols-3 gap-2 pt-1">
              <AtlasButton
                variant="secondary"
                className="min-h-[44px] w-full px-2 text-caption"
                onClick={inGame.onReturnToLobby}
              >
                {inGame.transportMode === 'remote' ? '暂离回大厅' : '返回大厅'}
              </AtlasButton>
              <AtlasButton
                variant="danger"
                disabled={!inGame.canSurrender}
                holdToConfirmMs={IRREVERSIBLE_HOLD_MS}
                holdHint={
                  inGame.transportMode === 'remote'
                    ? '长按 0.8 秒确认主动认输并离开好友房间'
                    : '长按 0.8 秒确认主动认输并结算战绩'
                }
                className="min-h-[44px] w-full px-2 text-caption"
                onClick={inGame.onSurrender}
              >
                {inGame.transportMode === 'remote' ? '认输退房' : '主动认输'}
              </AtlasButton>
              <AtlasButton
                variant="danger"
                disabled={inGame.transportMode === 'remote'}
                holdToConfirmMs={IRREVERSIBLE_HOLD_MS}
                holdHint="长按 0.8 秒确认重开对局"
                className="min-h-[44px] w-full px-2 text-caption"
                onClick={() => {
                  onClose();
                  inGame.onRestartGame();
                }}
              >
                重开对局
              </AtlasButton>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
