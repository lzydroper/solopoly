import { useMemo } from 'react';
import { getAiProfile } from '../../config/aiProfiles.ts';
import { MAX_STAMPS } from '../../config/constants.ts';
import { APP_COPY } from '../../config/copyTemplates.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import type { PlayerId } from '../../types/ids.ts';
import { PlayerCrestIcon } from './PlayerCrestIcon.tsx';

interface RivalGlancePopoverProps {
  readonly onFocusAi: (aiId: PlayerId) => void;
}

/**
 * S04 全员对手快览浮层（按存活净现金降序，破产沉底置灰；点击存活行聚焦该 AI 棋子）。
 */
export function RivalGlancePopover({ onFocusAi }: RivalGlancePopoverProps) {
  const gameState = useGameStore((s) => s.gameState);
  const config = useGameStore((s) => s.config);
  const closePopover = useUiStore((s) => s.closePopover);

  const showGoalProgress =
    gameState.options.victoryMode === 'dual' && !gameState.options.endlessMode;
  const warningThreshold = Math.round(
    gameState.options.cashGoal * config.balance.aiWarningGoalRatio,
  );

  const rivals = useMemo(() => {
    const landCounts = new Map<PlayerId, { total: number; lv4: number }>();
    for (const node of Object.values(gameState.nodes)) {
      if (!node.ownerId) continue;
      const entry = landCounts.get(node.ownerId) ?? { total: 0, lv4: 0 };
      entry.total += 1;
      if (node.level >= 4) entry.lv4 += 1;
      landCounts.set(node.ownerId, entry);
    }

    const list = gameState.playerOrder
      .map((id) => gameState.players[id])
      .filter((p): p is NonNullable<typeof p> => p !== undefined && !p.isHuman)
      .map((p) => {
        const profile = getAiProfile(p.id);
        const lands = landCounts.get(p.id) ?? { total: 0, lv4: 0 };
        const pct =
          gameState.options.cashGoal > 0
            ? Math.min(999, Math.round((p.cash / gameState.options.cashGoal) * 100))
            : 0;
        const barPct = Math.max(0, Math.min(100, pct));
        const isWarning = showGoalProgress && !p.bankrupt && p.cash >= warningThreshold;
        return {
          player: p,
          archetype: profile?.archetype ?? '独立领主',
          landsTotal: lands.total,
          landsLv4: lands.lv4,
          pct,
          barPct,
          isWarning,
        };
      });

    list.sort((a, b) => {
      if (a.player.bankrupt !== b.player.bankrupt) {
        return a.player.bankrupt ? 1 : -1;
      }
      if (a.player.cash !== b.player.cash) {
        return b.player.cash - a.player.cash;
      }
      return a.player.id.localeCompare(b.player.id);
    });

    return list;
  }, [gameState.nodes, gameState.options.cashGoal, gameState.playerOrder, gameState.players, showGoalProgress, warningThreshold]);

  return (
    <section
      role="dialog"
      data-popover-root="true"
      aria-label={APP_COPY.rivalsPopoverTitle}
      className="pointer-events-auto absolute right-0 top-0 z-30 w-full max-w-sm rounded-xl border border-border-bronze bg-surface-cloud p-3 shadow-(--shadow-drawer)"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border-hairline pb-2">
        <div>
          <h2 className="text-title text-ink-primary">{APP_COPY.rivalsPopoverTitle}</h2>
          <p className="text-caption text-ink-secondary">{APP_COPY.rivalsPopoverSubtitle}</p>
        </div>
        <button
          type="button"
          onClick={closePopover}
          className="atlas-focus-ring min-h-[44px] min-w-[44px] cursor-pointer rounded-md border border-border-hairline bg-surface-parchment px-2.5 text-caption text-ink-primary hover:bg-surface-parchment-alt"
        >
          关闭
        </button>
      </div>

      {rivals.length === 0 ? (
        <p className="py-4 text-center text-caption text-ink-muted">{APP_COPY.rivalsEmpty}</p>
      ) : (
        <div className="mt-2 flex max-h-[55vh] flex-col gap-2 overflow-y-auto pr-0.5">
          {rivals.map(({ player, archetype, landsTotal, landsLv4, pct, barPct, isWarning }) => {
            const isActive = gameState.activePlayerId === player.id && !player.bankrupt;
            return (
              <button
                key={player.id}
                type="button"
                disabled={player.bankrupt}
                onClick={() => {
                  onFocusAi(player.id);
                  closePopover();
                }}
                className={`atlas-focus-ring flex min-h-[52px] w-full flex-col gap-1.5 rounded-lg border p-2.5 text-left transition-colors ${
                  player.bankrupt
                    ? 'cursor-not-allowed border-border-hairline bg-surface-parchment-deep/60 opacity-65'
                    : isWarning
                      ? 'cursor-pointer border-warning bg-warning-soft/75 hover:bg-warning-soft'
                      : isActive
                        ? 'cursor-pointer border-primary-deep bg-surface-parchment hover:bg-surface-parchment-alt'
                        : 'cursor-pointer border-border-hairline bg-surface-parchment/70 hover:bg-surface-parchment-alt'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <PlayerCrestIcon playerId={player.id} size={22} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-label text-ink-primary">{player.name}</span>
                        {isActive && (
                          <span className="rounded bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-ink-primary">
                            行动中
                          </span>
                        )}
                      </div>
                      <span className="text-caption text-ink-secondary">{archetype}</span>
                    </div>
                  </div>
                  {player.bankrupt ? (
                    <span className="rounded border border-danger bg-danger-soft px-2 py-0.5 text-caption font-semibold text-danger">
                      {APP_COPY.rivalsBankruptStamp}
                    </span>
                  ) : (
                    <div className="text-right">
                      <div
                        className={`font-numeric-hud text-sm ${
                          isWarning ? 'text-danger' : 'text-primary-deep'
                        }`}
                      >
                        {player.cash.toLocaleString('en-US')}
                      </div>
                      {showGoalProgress && (
                        <div className="font-numeric-badge text-caption text-ink-secondary">
                          {pct}%
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {showGoalProgress && !player.bankrupt && (
                  <div className="h-1.5 w-full overflow-hidden rounded-sm bg-surface-parchment-deep">
                    <div
                      className={`h-full transition-all ${isWarning ? 'bg-danger' : 'bg-primary'}`}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                )}

                <div className="font-numeric-badge flex items-center justify-between text-caption text-ink-secondary">
                  <span>
                    印章 {player.stamps.length}/{MAX_STAMPS}
                  </span>
                  <span>
                    领地 {landsTotal}
                    {landsLv4 > 0 ? `（Lv.4 ×${landsLv4}）` : ''}
                  </span>
                  <span>
                    木 {player.timber} · 晶 {player.crystal}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
