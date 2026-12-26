import type { ReactNode } from 'react';
import { getWeatherIconId } from '../../assets/svg/index.ts';
import { APP_COPY, WEATHER_NAMES } from '../../config/copyTemplates.ts';
import type { GameState, PlayerState } from '../../engine/state.ts';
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
  return (
    <header className="hud-top-landscape-compact pointer-events-auto flex h-9 w-full max-w-[1440px] flex-nowrap items-center justify-between gap-1 rounded-2xl border border-border-bronze/80 bg-surface-parchment/95 px-1.5 shadow-(--shadow-hud) sm:pointer-events-none sm:h-auto sm:gap-2 sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none xl:grid xl:grid-cols-[1fr_auto_1fr]">
      {/* 左区/左浮岛：金币目标 + 建材/秘晶 + 可点击区域印章胶囊（图标 x/5） */}
      <div className="hud-top-landscape-compact pointer-events-auto flex min-w-0 shrink items-center gap-1 sm:h-11 sm:shrink-0 sm:gap-2 sm:rounded-2xl sm:border sm:border-border-bronze/80 sm:bg-surface-parchment/95 sm:px-2.5 sm:shadow-(--shadow-hud) md:h-12 md:gap-2.5 md:px-3.5 xl:justify-self-start">
        {/* 金币 + 桌面目标进度条 */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5" aria-label="当前净现金">
          <AtlasIcon id="badge_gold" size={14} className="shrink-0 sm:h-4 sm:w-4" />
          <span className="font-numeric-hud text-[13px] text-primary-deep sm:text-[15px] md:text-base">
            {human?.cash.toLocaleString('en-US') ?? 0}
          </span>
          {gameState.options.endlessMode ? (
            <span className="hidden rounded-full bg-relic-soft px-2 py-0.5 text-[11px] font-semibold text-relic lg:inline">
              无尽
            </span>
          ) : gameState.options.victoryMode === 'elimination' ? (
            <span className="hidden rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning lg:inline">
              清场
            </span>
          ) : (
            <div className="hidden items-center gap-1.5 lg:flex">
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

        {/* 木材 & 秘晶 */}
        <div className="font-numeric-badge flex shrink-0 items-center gap-1.5 text-[11px] text-ink-primary sm:gap-2 sm:text-[12px]">
          <span className="inline-flex items-center gap-0.5" aria-label="浮空建材">
            <AtlasIcon id="badge_timber" size={12} className="shrink-0 sm:h-[13px] sm:w-[13px]" />
            <span>{human?.timber ?? 0}</span>
          </span>
          <span className="inline-flex items-center gap-0.5" aria-label="以太秘晶">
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
          aria-label={`查看区域印章进度 ${human?.stamps.length ?? 0}/5`}
          onClick={onToggleStamps}
          className={`atlas-focus-ring font-numeric-badge inline-flex h-8 shrink-0 cursor-pointer items-center gap-0.5 rounded-xl px-1 text-[11px] transition-colors sm:gap-1 sm:px-2 sm:text-[12px] md:h-9 md:px-2.5 ${
            activePopover === 'stamps'
              ? 'bg-primary/25 text-ink-primary'
              : (human?.stamps.length ?? 0) >= 5
                ? 'bg-warning-soft text-warning ring-1 ring-primary/70'
                : (human?.stamps.length ?? 0) >= 3
                  ? 'bg-primary/15 text-primary-deep hover:bg-primary/25'
                  : 'text-ink-primary hover:bg-surface-cloud/80'
          }`}
        >
          <AtlasIcon id="tile_checkpoint" size={13} className="shrink-0 sm:h-3.5 sm:w-3.5" />
          <span>{human?.stamps.length ?? 0}/5</span>
        </button>
      </div>

      {/* 宽屏中央开放天窗：三列等权网格严格锁定视口 50% 正中心，不受左右浮岛宽度变化影响 */}
      <div className="pointer-events-none hidden items-center justify-center justify-self-center px-2 xl:flex">
        {primaryCenterSlot}
      </div>

      {/* 右区/右浮岛：变长项（局势）置最左，定宽项（R回合/天气/战况图标/设置）右锚定不抖动 */}
      <div className="hud-top-landscape-compact pointer-events-auto flex shrink-0 items-center gap-0.5 sm:h-11 sm:gap-1 sm:rounded-2xl sm:border sm:border-border-bronze/80 sm:bg-surface-parchment/95 sm:px-2 sm:shadow-(--shadow-hud) md:h-12 md:gap-1.5 md:px-3 xl:justify-self-end">
        {leaderSummary && (
          <>
            <button
              type="button"
              data-popover-root="true"
              aria-expanded={activePopover === 'rivals'}
              aria-label="查看含己方在内的全员局势排名"
              onClick={onToggleRivals}
              className={`atlas-focus-ring inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl px-1 text-caption transition-colors sm:gap-1.5 sm:px-2 md:h-9 md:px-2.5 ${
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
              <span className="hidden font-semibold md:inline">
                {leaderSummary.aliveCount === 0
                  ? APP_COPY.leaderAllBankrupt
                  : leaderSummary.leader.name}
              </span>
              <span className="font-numeric-badge hidden text-[11px] text-primary-deep sm:inline">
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
          <span className="hidden sm:inline">{WEATHER_NAMES[gameState.weather]}</span>
        </button>

        <span aria-hidden="true" className="h-3 w-px bg-border-hairline/75 sm:h-3.5" />

        {/* 战况日志入口（全端统一纯图标 + 未读重大战况右上角小红点） */}
        <button
          type="button"
          data-popover-root="true"
          aria-expanded={activePopover === 'ticker'}
          aria-label={hasUnreadMajorTicker ? '查看实时战况简史（有新的重大战况）' : '查看实时战况简史'}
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

        {/* 系统设置（含画布主题、BGM/SFX 与全局静音；静音时附极小提示红点） */}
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
              className="pointer-events-none absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-danger sm:static"
            />
          )}
        </button>
      </div>
    </header>
  );
}
