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
}

/**
 * S04 全员局势一览浮层（位于 z-40 顶层，压在右侧镜头条之上绝不被遮挡）：
 * - 包含玩家自己与全部 AI 对手，按存活净现金降序排名（#1..#N），便于横向比对
 * - 紧凑无冗余布局，常规视口一屏尽览免滚动；采用高不透明实底 + contain 隔离合成，避免叠在 60FPS 画布上触发全屏高斯模糊掉帧
 */
export function RivalGlancePopover({ onFocusPlayer }: RivalGlancePopoverProps) {
  const gameState = useGameStore((s) => s.gameState);
  const localPlayerId = useGameStore((s) => s.localPlayerId);
  const transportMode = useGameStore((s) => s.transportMode);
  const remoteSeats = useGameStore((s) => s.remoteRoom?.snapshot?.seats ?? null);
  const config = useGameStore((s) => s.config);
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
        const isWarning =
          p.id !== localPlayerId && showGoalProgress && !p.bankrupt && p.cash >= warningThreshold;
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
      if ((a.player.id === localPlayerId) !== (b.player.id === localPlayerId)) {
        return a.player.id === localPlayerId ? -1 : 1;
      }
      return a.player.id.localeCompare(b.player.id);
    });

    return list;
  }, [
    gameState.nodes,
    gameState.options.cashGoal,
    gameState.playerOrder,
    gameState.players,
    localPlayerId,
    showGoalProgress,
    warningThreshold,
  ]);

  return (
    <section
      role="dialog"
      data-popover-root="true"
      aria-label="全员局势一览"
      className="pointer-events-auto fixed right-[calc(var(--safe-right,0px)+0.75rem)] top-[calc(var(--safe-top,0px)+3.85rem)] z-40 flex max-h-[calc(100dvh-5.5rem)] w-[min(410px,calc(100vw-var(--safe-right,0px)-1.5rem))] flex-col overflow-hidden rounded-2xl border border-border-bronze bg-surface-cloud shadow-(--shadow-modal) [contain:layout_paint]"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border-hairline bg-surface-parchment px-3.5 py-2.5">
        <div>
          <h2 className="text-title text-ink-primary">全员局势一览</h2>
          <p className="text-caption text-ink-secondary">
            实时净现金排名 · 点击任意领主聚焦棋子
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

      <div className="atlas-scrollbar min-h-0 flex-1 overflow-y-auto p-2.5">
        <div className="flex flex-col gap-1.5">
          {standings.map(
            ({ player, archetype, landsTotal, landsLv4, pct, barPct, isWarning }, index) => {
              const isActive = gameState.activePlayerId === player.id && !player.bankrupt;
              const isSelf = player.id === localPlayerId;
              const rank = index + 1;
              const remoteSeat =
                transportMode === 'remote' && player.isHuman && remoteSeats
                  ? remoteSeats.find((s) => s.playerId === player.id) ?? null
                  : null;

              return (
                <button
                  key={player.id}
                  type="button"
                  disabled={player.bankrupt}
                  onClick={() => {
                    onFocusPlayer(player.id);
                    closePopover();
                  }}
                  className={`atlas-focus-ring flex min-h-[44px] w-full flex-col gap-1 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                    player.bankrupt
                      ? 'cursor-not-allowed border-border-hairline bg-surface-parchment-deep/60 opacity-65'
                      : isSelf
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
                        className={`font-numeric-badge inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] ${
                          rank === 1 && !player.bankrupt
                            ? 'bg-primary text-ink-primary'
                            : 'bg-surface-parchment-alt text-ink-secondary'
                        }`}
                      >
                        #{rank}
                      </span>
                      <PlayerCrestIcon
                        playerId={player.id}
                        playerOrder={gameState.playerOrder}
                        size={20}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-label text-ink-primary">
                            {player.name}
                          </span>
                          {isSelf && (
                            <span className="shrink-0 whitespace-nowrap rounded bg-primary-deep px-1.5 py-0.5 text-[10px] font-semibold text-ink-inverse">
                              你
                            </span>
                          )}
                          {isActive && (
                            <span className="shrink-0 whitespace-nowrap rounded bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-ink-primary">
                              行动中
                            </span>
                          )}
                          {remoteSeat && !player.bankrupt && remoteSeat.autopilot && (
                            <span className="shrink-0 whitespace-nowrap rounded bg-warning-soft px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                              托管中
                            </span>
                          )}
                          {remoteSeat && !player.bankrupt && !remoteSeat.connected && (
                            <span className="shrink-0 whitespace-nowrap rounded bg-danger-soft px-1.5 py-0.5 text-[10px] font-semibold text-danger">
                              离线
                            </span>
                          )}
                          <span
                            className={`truncate text-caption text-ink-secondary ${
                              isSelf ? 'hidden sm:inline' : ''
                            }`}
                          >
                            · {archetype}
                          </span>
                        </div>
                      </div>
                    </div>

                    {player.bankrupt ? (
                      <span className="rounded border border-danger bg-danger-soft px-2 py-0.5 text-caption font-semibold text-danger">
                        {APP_COPY.rivalsBankruptStamp}
                      </span>
                    ) : (
                      <div className="flex shrink-0 items-baseline gap-1.5 text-right">
                        <span
                          className={`font-numeric-hud text-sm ${
                            isWarning ? 'text-danger' : 'text-primary-deep'
                          }`}
                        >
                          {player.cash.toLocaleString('en-US')}
                        </span>
                        {showGoalProgress && (
                          <span className="font-numeric-badge text-caption text-ink-secondary">
                            {pct}%
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {showGoalProgress && !player.bankrupt && (
                    <div className="h-1 w-full overflow-hidden rounded-full bg-surface-parchment-deep/80">
                      <div
                        className={`h-full transition-all ${
                          isSelf ? 'bg-success' : isWarning ? 'bg-danger' : 'bg-primary'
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
      </div>
    </section>
  );
}
