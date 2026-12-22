import { useMemo } from 'react';
import { getAiProfile } from '../../config/aiProfiles.ts';
import { MAX_STAMPS } from '../../config/constants.ts';
import { APP_COPY } from '../../config/copyTemplates.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import type { PlayerId } from '../../types/ids.ts';
import { PlayerCrestIcon } from './PlayerCrestIcon.tsx';

interface RivalGlancePopoverProps {
  readonly onFocusPlayer: (playerId: PlayerId) => void;
  readonly onOpenBattleLog?: () => void;
}

/**
 * S04 全员局势一览浮层（位于 z-40 顶层，压在右侧镜头条之上绝不被遮挡）：
 * - 包含玩家自己与全部 AI 对手，按存活净现金降序排名（#1..#N），便于横向比对
 * - 底部附带最新 4 条实时战况速览，并支持一键切入完整实时战况日志流
 */
export function RivalGlancePopover({ onFocusPlayer, onOpenBattleLog }: RivalGlancePopoverProps) {
  const gameState = useGameStore((s) => s.gameState);
  const config = useGameStore((s) => s.config);
  const battleLogs = useGameStore((s) => s.battleLogs);
  const closePopover = useUiStore((s) => s.closePopover);

  const showGoalProgress =
    gameState.options.victoryMode === 'dual' && !gameState.options.endlessMode;
  const warningThreshold = Math.round(
    gameState.options.cashGoal * config.balance.aiWarningGoalRatio,
  );

  const standings = useMemo(() => {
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
      .filter((p): p is NonNullable<typeof p> => p !== undefined)
      .map((p) => {
        const profile = p.isHuman ? undefined : getAiProfile(p.id);
        const lands = landCounts.get(p.id) ?? { total: 0, lv4: 0 };
        const pct =
          gameState.options.cashGoal > 0
            ? Math.min(999, Math.round((p.cash / gameState.options.cashGoal) * 100))
            : 0;
        const barPct = Math.max(0, Math.min(100, pct));
        const isWarning = !p.isHuman && showGoalProgress && !p.bankrupt && p.cash >= warningThreshold;
        return {
          player: p,
          archetype: p.isHuman ? '人类玩家' : (profile?.archetype ?? '独立领主'),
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
      if (a.player.isHuman !== b.player.isHuman) {
        return a.player.isHuman ? -1 : 1;
      }
      return a.player.id.localeCompare(b.player.id);
    });

    return list;
  }, [
    gameState.nodes,
    gameState.options.cashGoal,
    gameState.playerOrder,
    gameState.players,
    showGoalProgress,
    warningThreshold,
  ]);

  const recentLogs = battleLogs.slice(0, 4);

  return (
    <section
      role="dialog"
      data-popover-root="true"
      aria-label="全员局势一览"
      className="pointer-events-auto fixed right-[calc(var(--safe-right,0px)+0.85rem)] top-[calc(var(--safe-top,0px)+4.6rem)] z-40 flex max-h-[calc(100dvh-6.2rem)] w-[min(420px,calc(100vw-var(--safe-right,0px)-1.7rem))] flex-col overflow-hidden rounded-2xl border border-border-bronze bg-surface-cloud/98 backdrop-blur-md shadow-(--shadow-modal)"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border-hairline bg-surface-parchment/90 px-4 py-3">
        <div>
          <h2 className="text-title text-ink-primary">全员局势一览</h2>
          <p className="text-caption text-ink-secondary">
            含己方在内的实时净现金排名 · 点击任意领主聚焦棋子
          </p>
        </div>
        <button
          type="button"
          onClick={closePopover}
          className="atlas-focus-ring min-h-[44px] min-w-[44px] shrink-0 cursor-pointer rounded-lg border border-border-hairline bg-surface-cloud px-3 text-caption text-ink-primary hover:bg-surface-parchment-alt"
        >
          关闭
        </button>
      </div>

      <div className="atlas-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
        <div className="flex flex-col gap-2">
          {standings.map(
            ({ player, archetype, landsTotal, landsLv4, pct, barPct, isWarning }, index) => {
              const isActive = gameState.activePlayerId === player.id && !player.bankrupt;
              const isHuman = player.isHuman;
              const rank = index + 1;

              return (
                <button
                  key={player.id}
                  type="button"
                  disabled={player.bankrupt}
                  onClick={() => {
                    onFocusPlayer(player.id);
                    closePopover();
                  }}
                  className={`atlas-focus-ring flex min-h-[56px] w-full flex-col gap-1.5 rounded-xl border p-2.5 text-left transition-colors ${
                    player.bankrupt
                      ? 'cursor-not-allowed border-border-hairline bg-surface-parchment-deep/60 opacity-65'
                      : isHuman
                        ? 'cursor-pointer border-primary bg-primary/14 hover:bg-primary/20'
                        : isWarning
                          ? 'cursor-pointer border-warning bg-warning-soft/75 hover:bg-warning-soft'
                          : isActive
                            ? 'cursor-pointer border-primary-deep bg-surface-parchment hover:bg-surface-parchment-alt'
                            : 'cursor-pointer border-border-hairline bg-surface-parchment/65 hover:bg-surface-parchment-alt'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`font-numeric-badge inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] ${
                          rank === 1 && !player.bankrupt
                            ? 'bg-primary text-ink-primary'
                            : 'bg-surface-parchment-alt text-ink-secondary'
                        }`}
                      >
                        #{rank}
                      </span>
                      <PlayerCrestIcon playerId={player.id} size={22} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-label text-ink-primary">
                            {player.name}
                          </span>
                          {isHuman && (
                            <span className="rounded bg-primary-deep px-1.5 py-0.5 text-[10px] font-semibold text-ink-inverse">
                              你
                            </span>
                          )}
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
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-parchment-deep/80">
                      <div
                        className={`h-full transition-all ${
                          isHuman ? 'bg-success' : isWarning ? 'bg-danger' : 'bg-primary'
                        }`}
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
            },
          )}
        </div>

        {/* 底部附带近期实时战况速览（仿原型局势 + 实时战况一体化体验） */}
        <div className="mt-3 rounded-xl border border-border-hairline bg-surface-parchment/55 p-2.5">
          <div className="flex items-center justify-between gap-2 pb-1.5">
            <span className="text-caption font-semibold text-ink-primary">实时战况速览</span>
            {onOpenBattleLog && (
              <button
                type="button"
                onClick={onOpenBattleLog}
                className="atlas-focus-ring min-h-[32px] cursor-pointer rounded px-2 text-caption font-semibold text-primary-deep hover:bg-surface-parchment-alt"
              >
                全部日志（{battleLogs.length}）→
              </button>
            )}
          </div>
          {recentLogs.length === 0 ? (
            <p className="py-1 text-caption text-ink-muted">开局伊始，等待各位领主展开远征…</p>
          ) : (
            <ul className="space-y-1">
              {recentLogs.map((log) => (
                <li
                  key={log.id}
                  className="flex items-start gap-1.5 text-caption leading-snug text-ink-secondary"
                >
                  <span className="font-numeric-badge mt-0.5 shrink-0 text-[11px] text-primary-deep">
                    [R{log.turn}]
                  </span>
                  <span className="min-w-0 flex-1 tabular-nums">{log.message}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
