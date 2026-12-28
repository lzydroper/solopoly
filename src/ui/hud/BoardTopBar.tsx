import type { ReactNode } from 'react';
import { getWeatherIconId } from '../../assets/svg/index.ts';
import { APP_COPY, WEATHER_NAMES } from '../../config/copyTemplates.ts';
import type { GameState, PlayerState } from '../../engine/state.ts';
import { hasVoyageRules, matchesCommission, tideSchedule } from '../../engine/voyage.ts';
import type { PopoverId } from '../../state/uiStore.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { PlayerCrestIcon } from './PlayerCrestIcon.tsx';
import { RemoteTurnTimerBadge } from './RemoteTurnTimerBadge.tsx';

export interface LeaderSummary {
  readonly leader: PlayerState;
  readonly aliveCount: number;
  readonly totalCount: number;
  readonly showGoalPct: boolean;
  readonly pct: number;
  readonly anyWarning: boolean;
}

export interface BoardTopBarProps {
  readonly gameState: GameState;
  readonly human: PlayerState | undefined;
  readonly goalProgress: number;
  readonly leaderSummary: LeaderSummary | null;
  readonly activePopover: PopoverId | null;
  readonly isCompactViewport: boolean;
  readonly weatherInfoOpen: boolean;
  readonly hasUnreadMajorTicker: boolean;
  readonly settingsOpen: boolean;
  readonly audioMuted: boolean;
  readonly primaryCenterSlot: ReactNode;
  readonly onToggleStamps: () => void;
  readonly onToggleRivals: () => void;
  readonly onToggleWeatherInfo: () => void;
  readonly onToggleTicker: () => void;
  readonly onToggleSettings: () => void;
}

/**
 * 顶部 HUD（手机端紧凑单行一体胶囊零折行，sm 以上双浮岛敞开中央视野）。
 */
export function BoardTopBar({
  gameState,
  human,
  goalProgress,
  leaderSummary,
  activePopover,
  isCompactViewport,
  weatherInfoOpen,
  hasUnreadMajorTicker,
  settingsOpen,
  audioMuted,
  primaryCenterSlot,
  onToggleStamps,
  onToggleRivals,
  onToggleWeatherInfo,
  onToggleTicker,
  onToggleSettings,
}: BoardTopBarProps) {
  const tide = tideSchedule(gameState.turn, gameState.options.voyage);
  const ready = human && matchesCommission(gameState, human) && human.commissionReward !== 'cash';
  const voyageLabel = ready ? '可交付' : tide?.warning ? '潮汐预告' : tide ? '潮汐' : hasVoyageRules(gameState) ? '委托' : '';
  const detail = voyageLabel && (ready ? '回港交付委托'
    : tide?.warning ? '下轮开启潮汐航线' : tide ? '潮汐航线剩余 ' + tide.remaining + ' 轮' : '查看港口委托');
  return (
    <header className="board-top-bar hud-top-landscape-compact max-sm:atlas-glass-surface pointer-events-auto flex h-9 w-full max-w-[1440px] flex-nowrap items-center justify-between gap-1 rounded-2xl border px-1.5 sm:pointer-events-none sm:h-auto sm:gap-2 sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
      {/* 左区/左浮岛：金币目标 + 建材/秘晶 + 可点击区域印章胶囊（图标 x/5） */}
      <div className="hud-top-landscape-compact pointer-events-auto flex min-w-0 shrink items-center gap-1 sm:atlas-glass-surface sm:h-11 sm:shrink-0 sm:gap-2 sm:rounded-2xl sm:border sm:px-2.5 md:h-12 md:gap-2.5 md:px-3 lg:justify-self-start">
        {/* 金币 + 宽屏目标进度条（xl 起展示完整进度条，确保 lg 1024px 下三列不溢出） */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5" aria-label="当前金币">
          <AtlasIcon id="badge_gold" size={14} className="shrink-0 sm:h-4 sm:w-4" />
          <span className="font-numeric-hud min-w-[38px] text-[13px] text-primary-deep sm:min-w-[60px] sm:text-[15px] md:text-base">
            {human?.cash.toLocaleString('en-US') ?? 0}
          </span>
          {gameState.options.endlessMode ? (
            <span className="hidden rounded-full bg-relic-soft px-2 py-0.5 text-[11px] font-semibold text-relic xl:inline">
              无尽
            </span>
          ) : gameState.options.victoryMode === 'elimination' ? (
            <span className="hidden rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning xl:inline">
              淘汰
            </span>
          ) : (
            <div className="hidden items-center gap-1.5 xl:flex">
              <div className="h-1.5 w-14 overflow-hidden rounded-full bg-surface-parchment-deep/90">
                <div
                  className="h-full rounded-full bg-success transition-all"
                  style={{ width: `${goalProgress}%` }}
                />
              </div>
              <span className="font-numeric-badge text-[11px] text-ink-muted">
                /{gameState.options.cashGoal.toLocaleString('en-US')}
              </span>
            </div>
          )}
        </div>

        <span aria-hidden="true" className="h-3 w-px shrink-0 bg-border-hairline/75 sm:h-3.5" />

        {/* 建材 & 秘晶 */}
        <div className="font-numeric-badge flex shrink-0 items-center gap-1.5 text-[11px] text-ink-primary sm:gap-2 sm:text-[12px]">
          <span className="inline-flex min-w-[22px] items-center gap-0.5 sm:min-w-[26px]" aria-label="建材">
            <AtlasIcon id="badge_timber" size={12} className="shrink-0 sm:h-[13px] sm:w-[13px]" />
            <span>{human?.timber ?? 0}</span>
          </span>
          <span className="inline-flex min-w-[22px] items-center gap-0.5 sm:min-w-[26px]" aria-label="秘晶">
            <AtlasIcon id="badge_crystal" size={12} className="shrink-0 sm:h-[13px] sm:w-[13px]" />
            <span>{human?.crystal ?? 0}</span>
          </span>
        </div>

        <span aria-hidden="true" className="h-3 w-px shrink-0 bg-border-hairline/75 sm:h-3.5" />

        {/* 区域印章精简胶囊（图标 x/5，点击弹出 5 岛清单与定位） */}
        <button
          type="button"
          data-popover-root="true"
          aria-expanded={activePopover === 'stamps'}
          aria-label={`查看区域印章进度 ${human?.stamps.length ?? 0}/5${detail ? '，' + detail : ''}`}
          title={detail || '区域印章与回港收益'}
          onClick={onToggleStamps}
          className={`atlas-focus-ring font-numeric-badge relative inline-flex h-8 shrink-0 cursor-pointer items-center gap-0.5 rounded-xl px-1 text-[11px] transition-colors sm:gap-1 sm:px-2 sm:text-[12px] md:h-9 md:px-2.5 ${
            activePopover === 'stamps'
              ? 'bg-primary/25 text-ink-primary'
              : (human?.stamps.length ?? 0) >= 5
                ? 'bg-warning-soft text-warning ring-1 ring-primary/70'
                : ready
                  ? 'bg-success-soft text-success ring-1 ring-success/60'
                  : (human?.stamps.length ?? 0) >= 3
                    ? 'bg-primary/15 text-primary-deep hover:bg-primary/25'
                    : 'text-ink-primary hover:bg-surface-cloud/80'
          }`}
        >
          <AtlasIcon id="tile_checkpoint" size={13} className="shrink-0 sm:h-3.5 sm:w-3.5" />
          <span className="flex flex-col items-center leading-tight xl:flex-row xl:gap-1.5">
            <span>{human?.stamps.length ?? 0}/5</span>
            {voyageLabel && (
              <span className={`hidden sm:inline ${ready ? 'text-success' : 'text-primary-deep'}`}>
                {voyageLabel}
              </span>
            )}
          </span>
          {voyageLabel && (
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute top-1 right-0.5 h-1.5 w-1.5 rounded-full ring-1 ring-surface-parchment sm:hidden ${
                ready ? 'bg-success' : tide ? 'bg-crystal' : 'bg-primary'
              }`}
            />
          )}
        </button>
      </div>

      {/* 中央开放天窗（lg 1024px 起直接回归顶栏正中央，限制最大宽避免挤压左右浮岛） */}
      <div className="pointer-events-none hidden max-w-[260px] items-center justify-center justify-self-center px-1.5 lg:flex xl:max-w-[380px]">
        {primaryCenterSlot}
      </div>

      {/* 右区/右浮岛：变长项（局势）置最左，定宽项（R回合/天气/战况图标/设置）右锚定不抖动 */}
      <div className="hud-top-landscape-compact pointer-events-auto flex shrink-0 items-center gap-0.5 sm:atlas-glass-surface sm:h-11 sm:gap-1 sm:rounded-2xl sm:border sm:px-2 md:h-12 md:gap-1.5 md:px-2.5 lg:justify-self-end">
        {leaderSummary && (
          <>
            <button
              type="button"
              data-popover-root="true"
              aria-expanded={activePopover === 'rivals'}
              aria-label="查看全员局势"
              onClick={onToggleRivals}
              className={`atlas-focus-ring inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl px-1 text-caption transition-colors sm:gap-1.5 sm:px-2 md:h-9 md:px-2 ${
                leaderSummary.anyWarning
                  ? 'bg-warning-soft text-warning motion-safe:animate-pulse'
                  : activePopover === 'rivals'
                    ? 'bg-primary/25 text-ink-primary'
                    : 'text-ink-primary hover:bg-surface-cloud/80'
              }`}
            >
              <PlayerCrestIcon
                playerId={leaderSummary.leader.id}
                playerOrder={gameState.playerOrder}
                size={15}
              />
              <span className="hidden max-w-[84px] truncate font-semibold xl:inline">
                {leaderSummary.aliveCount === 0
                  ? APP_COPY.leaderAllBankrupt
                  : leaderSummary.leader.name}
              </span>
              <span className="font-numeric-badge hidden min-w-[42px] text-right text-[11px] text-primary-deep sm:inline">
                {leaderSummary.aliveCount === 0
                  ? `${leaderSummary.aliveCount}/${leaderSummary.totalCount}`
                  : leaderSummary.leader.cash.toLocaleString('en-US')}
              </span>
            </button>
            <span aria-hidden="true" className="h-3 w-px bg-border-hairline/75 sm:h-3.5" />
          </>
        )}

        {/* 联机同步回合倒计时胶囊（宽屏置于右浮岛，手机窄屏移至顶栏正下方通知槽，保持单实例） */}
        {!isCompactViewport && <RemoteTurnTimerBadge />}

        {/* 回合与天象（定宽锚定，稳固不漂移） */}
        <span className="font-numeric-badge min-w-[22px] text-center text-[11px] text-ink-secondary sm:min-w-[26px] sm:text-[12px]">
          R{gameState.turn}
        </span>
        <button
          type="button"
          aria-expanded={weatherInfoOpen}
          aria-label="查看当前天象倍率"
          onClick={onToggleWeatherInfo}
          className={`atlas-focus-ring inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl px-1 text-caption font-medium text-crystal transition-colors sm:px-1.5 md:h-9 md:px-2 ${
            weatherInfoOpen ? 'bg-crystal-soft' : 'hover:bg-surface-cloud/80'
          }`}
        >
          <AtlasIcon id={getWeatherIconId(gameState.weather)} size={14} />
          <span className="hidden xl:inline">{WEATHER_NAMES[gameState.weather]}</span>
        </button>

        <span aria-hidden="true" className="h-3 w-px bg-border-hairline/75 sm:h-3.5" />

        {/* 战况日志入口（全端统一纯图标 + 未读重大战况右上角小红点） */}
        <button
          type="button"
          data-popover-root="true"
          aria-expanded={activePopover === 'ticker'}
          aria-label={hasUnreadMajorTicker ? '战况日志（有新的重大战况）' : '战况日志'}
          onClick={onToggleTicker}
          className={`atlas-focus-ring relative inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl transition-colors md:h-9 md:w-9 ${
            activePopover === 'ticker'
              ? 'bg-primary/25 text-ink-primary'
              : 'text-ink-primary hover:bg-surface-cloud/80'
          }`}
        >
          <AtlasIcon id="item_terraform_scroll" size={15} />
          {hasUnreadMajorTicker && (
            <span
              aria-hidden="true"
              title="有新的重大战况"
              className="pointer-events-none absolute top-1 right-1 h-2 w-2 rounded-full bg-danger ring-1 ring-surface-parchment"
            />
          )}
        </button>

        {/* 系统设置（含画布主题、音乐/音效音量与静音；静音时附极小提示红点） */}
        <button
          type="button"
          data-audio-ignore-unlock="true"
          aria-expanded={settingsOpen}
          aria-label={audioMuted ? '打开系统设置（当前已静音）' : '打开系统设置'}
          onClick={onToggleSettings}
          className="atlas-focus-ring relative inline-flex h-8 cursor-pointer items-center justify-center gap-1 rounded-xl px-1.5 text-caption font-medium text-ink-primary transition-colors hover:bg-surface-cloud/80 sm:px-2 md:h-9 md:px-2.5"
        >
          <AtlasIcon id="relic_titan_wrench" size={14} />
          <span className="hidden sm:inline">设置</span>
          {audioMuted && (
            <span
              aria-hidden="true"
              title="当前已静音"
              className="pointer-events-none absolute top-1 right-1 h-2 w-2 rounded-full bg-danger ring-1 ring-surface-parchment"
            />
          )}
        </button>
      </div>
    </header>
  );
}
