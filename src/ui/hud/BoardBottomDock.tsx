import type { GameState, PendingInteraction, PlayerState } from '../../engine/state.ts';
import type { DrawerId } from '../../state/uiStore.ts';
import { shouldHideBottomDockForPending } from '../hudPolicies.ts';
import { AtlasButton } from '../primitives/AtlasButton.tsx';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import type { OnboardingHintDefinition } from './onboardingHints.ts';

export interface BoardBottomDockProps {
  readonly gameState: GameState;
  readonly human: PlayerState | undefined;
  readonly pending: PendingInteraction | null;
  readonly showHumanPending: boolean;
  readonly isCollapsiblePending: boolean;
  readonly pendingCollapsed: boolean;
  readonly settingsOpen: boolean;
  readonly compendiumOpen: boolean;
  readonly isHumanTurn: boolean;
  readonly isPlaybackBusy: boolean;
  readonly humanCanUseMarket: boolean;
  readonly activeDrawer: DrawerId | null;
  readonly hasFloatingPrimaryAction: boolean;
  readonly activeOnboardingHint: OnboardingHintDefinition | null;
  readonly showOnboardingHint: boolean;
  readonly onRollDice: () => void;
  readonly onEndTurn: () => void;
  readonly onExpandPendingModal: () => void;
  readonly onToggleDrawer: (drawer: DrawerId) => void;
  readonly onDismissOnboardingHint: (hintId: string) => void;
  readonly onDisableOnboardingHints: () => void;
}

/**
 * 底部主行动浮键、纯对称 4 键工具栏及前 3 回合非侵入式新手轻引导。
 */
export function BoardBottomDock({
  gameState,
  human,
  pending,
  showHumanPending,
  isCollapsiblePending,
  pendingCollapsed,
  settingsOpen,
  compendiumOpen,
  isHumanTurn,
  isPlaybackBusy,
  humanCanUseMarket,
  activeDrawer,
  hasFloatingPrimaryAction,
  activeOnboardingHint,
  showOnboardingHint,
  onRollDice,
  onEndTurn,
  onExpandPendingModal,
  onToggleDrawer,
  onDismissOnboardingHint,
  onDisableOnboardingHints,
}: BoardBottomDockProps) {
  return (
    <>
      {/* 新局前 3 回合非侵入式新手轻引导 */}
      {showOnboardingHint && activeOnboardingHint && (
        <div
          role="status"
          aria-live="polite"
          style={{
            bottom: hasFloatingPrimaryAction
              ? 'calc(var(--safe-bottom, 0px) + 8.25rem)'
              : 'calc(var(--safe-bottom, 0px) + 5rem)',
          }}
          className="safe-pad-left safe-pad-right pointer-events-none fixed inset-x-0 z-20 flex justify-center px-3"
        >
          <div className="pointer-events-auto flex w-full max-w-xl flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/80 bg-surface-parchment/96 px-3.5 py-2 shadow-(--shadow-hud)">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <AtlasIcon id="relic_junction_compass" size={18} />
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-primary-deep">
                  {activeOnboardingHint.title}
                </div>
                <p className="text-caption text-ink-primary">{activeOnboardingHint.message}</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => onDismissOnboardingHint(activeOnboardingHint.id)}
                className="atlas-focus-ring min-h-[44px] min-w-[44px] cursor-pointer rounded-lg border border-border-bronze bg-primary px-3 text-caption font-semibold text-ink-primary hover:bg-primary-hover"
              >
                知道了
              </button>
              <button
                type="button"
                onClick={onDisableOnboardingHints}
                className="atlas-focus-ring min-h-[44px] min-w-[44px] cursor-pointer rounded-lg border border-border-hairline bg-surface-cloud px-3 text-caption text-ink-secondary hover:bg-surface-parchment-alt hover:text-ink-primary"
              >
                不再提示
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 浮动主行动键 */}
      {hasFloatingPrimaryAction && (
        <div className="safe-pad-bottom pointer-events-none fixed inset-x-0 bottom-[66px] z-20 flex justify-center px-3 md:bottom-[74px]">
          <div className="pointer-events-auto flex items-center gap-2">
            {isHumanTurn && !isPlaybackBusy && gameState.phase === 'PRE_ROLL_ACTION' && !pending && (
              <AtlasButton
                variant="primary"
                onClick={onRollDice}
                className="h-11 rounded-full px-7 text-label font-semibold shadow-(--shadow-modal)"
              >
                掷骰行动
              </AtlasButton>
            )}
            {isHumanTurn && !isPlaybackBusy && gameState.phase === 'POST_ROLL_ACTION' && !pending && (
              <AtlasButton
                variant="primary"
                onClick={onEndTurn}
                className="h-11 rounded-full px-7 text-label font-semibold shadow-(--shadow-modal)"
              >
                结束回合
              </AtlasButton>
            )}
            {showHumanPending &&
              isCollapsiblePending &&
              pendingCollapsed &&
              !settingsOpen &&
              !compendiumOpen && (
                <button
                  type="button"
                  onClick={onExpandPendingModal}
                  className={`atlas-focus-ring h-11 cursor-pointer whitespace-nowrap rounded-full border-2 px-6 text-label font-semibold shadow-(--shadow-modal) transition-colors ${
                    pending?.kind === 'DEBT_LIQUIDATION'
                      ? 'border-danger bg-danger text-ink-inverse hover:opacity-90'
                      : 'border-border-bronze bg-primary text-ink-primary hover:bg-primary-hover'
                  }`}
                >
                  {pending?.kind === 'DEBT_LIQUIDATION' ? '展开抵债' : '展开决策'}
                </button>
              )}
          </div>
        </div>
      )}

      {/* 底部纯对称 4 键工具栏 */}
      {!shouldHideBottomDockForPending(showHumanPending ? (pending?.kind ?? null) : null) && (
        <footer className="safe-pad-bottom safe-pad-left safe-pad-right hud-dock-landscape-compact pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-2 pb-2 md:px-3 md:pb-3">
          <div className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-border-bronze/85 bg-surface-parchment/96 px-2 py-1.5 shadow-(--shadow-hud) sm:gap-1.5 sm:px-2.5">
            <button
              type="button"
              disabled={!humanCanUseMarket}
              aria-pressed={activeDrawer === 'items'}
              aria-label="打开道具与遗物"
              onClick={() => onToggleDrawer('items')}
              className={`atlas-focus-ring relative flex h-11 min-w-[54px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[10px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[82px] sm:flex-row sm:gap-1.5 sm:px-3.5 sm:text-label ${
                activeDrawer === 'items'
                  ? 'bg-primary text-ink-primary shadow-(--shadow-tile)'
                  : 'text-ink-primary enabled:hover:bg-surface-cloud/85'
              }`}
            >
              <AtlasIcon id="item_remote_dice" size={17} />
              <span>道具</span>
              {(human?.items.length ?? 0) > 0 && (
                <span
                  aria-label={`拥有 ${human?.items.length ?? 0} 件道具`}
                  className="font-numeric-badge pointer-events-none absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1 text-[10px] leading-none text-ink-inverse ring-2 ring-surface-parchment"
                >
                  {human?.items.length ?? 0}
                </span>
              )}
            </button>

            <button
              type="button"
              disabled={!humanCanUseMarket}
              aria-pressed={activeDrawer === 'market'}
              aria-label="打开浮空黑市"
              onClick={() => onToggleDrawer('market')}
              className={`atlas-focus-ring flex h-11 min-w-[54px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[10px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[82px] sm:flex-row sm:gap-1.5 sm:px-3.5 sm:text-label ${
                activeDrawer === 'market'
                  ? 'bg-primary text-ink-primary shadow-(--shadow-tile)'
                  : 'text-ink-primary enabled:hover:bg-surface-cloud/85'
              }`}
            >
              <AtlasIcon id="tile_market" size={17} />
              <span>黑市</span>
            </button>

            <button
              type="button"
              disabled={!humanCanUseMarket}
              aria-pressed={activeDrawer === 'estates'}
              aria-label="打开领地与抵押"
              onClick={() => onToggleDrawer('estates')}
              className={`atlas-focus-ring flex h-11 min-w-[54px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[10px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[82px] sm:flex-row sm:gap-1.5 sm:px-3.5 sm:text-label ${
                activeDrawer === 'estates'
                  ? 'bg-primary text-ink-primary shadow-(--shadow-tile)'
                  : 'text-ink-primary enabled:hover:bg-surface-cloud/85'
              }`}
            >
              <AtlasIcon id="building_lv2_manor" size={17} />
              <span>领地</span>
            </button>

            <button
              type="button"
              disabled={!humanCanUseMarket}
              aria-pressed={activeDrawer === 'talents'}
              aria-label="打开天赋与悬赏"
              onClick={() => onToggleDrawer('talents')}
              className={`atlas-focus-ring flex h-11 min-w-[54px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[10px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[82px] sm:flex-row sm:gap-1.5 sm:px-3.5 sm:text-label ${
                activeDrawer === 'talents'
                  ? 'bg-primary text-ink-primary shadow-(--shadow-tile)'
                  : 'text-ink-primary enabled:hover:bg-surface-cloud/85'
              }`}
            >
              <AtlasIcon id="relic_astral_prism" size={17} />
              <span>天赋</span>
            </button>
          </div>
        </footer>
      )}
    </>
  );
}
