import { VoyageTicket } from './VoyageTicket.tsx';
import type { GameState, PendingInteraction, PlayerState } from '../../engine/state.ts';
import {
  resolveRunEndFromHydratedState,
  type ClientGameCommand,
  type RunEndSummary,
} from '../../state/gameStore.ts';
import type { PlayerId } from '../../types/ids.ts';

export interface RunConclusionModalProps {
  readonly gameState: GameState;
  readonly human: PlayerState | undefined;
  readonly localPlayerId: PlayerId;
  readonly pending: PendingInteraction | null;
  readonly showHumanPending: boolean;
  readonly runEndSummary: RunEndSummary | null;
  readonly sessionNewUnlockCount: number;
  readonly transportMode: 'local' | 'remote';
  readonly dispatch: (command: ClientGameCommand) => void;
  readonly onRestartGame: () => void;
  readonly onReturnToLobby: () => void;
}

/**
 * S17 胜负结算 / 无尽模式过渡 / 主动认输弹窗。
 */
export function RunConclusionModal({
  gameState,
  human,
  localPlayerId,
  pending,
  showHumanPending,
  runEndSummary,
  sessionNewUnlockCount,
  transportMode,
  dispatch,
  onRestartGame,
  onReturnToLobby,
}: RunConclusionModalProps) {
  const isVictoryPrompt = showHumanPending && pending?.kind === 'VICTORY_PROMPT';
  const humanId = human?.id ?? localPlayerId;
  const resolvedEnd =
    runEndSummary ?? resolveRunEndFromHydratedState(gameState, localPlayerId);

  const title = isVictoryPrompt
    ? pending.winnerId === humanId
      ? pending.reason === 'CASH_GOAL'
        ? '金币达标胜利'
        : '淘汰胜利'
      : '对手获胜'
    : resolvedEnd?.kind === 'SURRENDER'
      ? '主动认输'
      : resolvedEnd?.kind === 'CASH_GOAL_WIN'
        ? '金币达标 · 获胜'
        : resolvedEnd?.kind === 'ELIMINATION_WIN'
          ? '淘汰胜利'
          : resolvedEnd?.kind === 'AI_VICTORY'
            ? '对手获胜'
            : '破产离场';

  const subtitle = isVictoryPrompt
    ? `胜者：${gameState.players[pending.winnerId]?.name ?? pending.winnerId}`
    : resolvedEnd?.kind === 'SURRENDER'
      ? resolvedEnd.runOrigin === 'remote'
        ? `第 ${resolvedEnd.turn} 回合主动认输并离开房间`
        : `第 ${resolvedEnd.turn} 回合主动认输`
      : resolvedEnd?.kind === 'CASH_GOAL_WIN'
        ? resolvedEnd.winnerForfeitedDuringPrompt
          ? `对手提前退房，你在第 ${resolvedEnd.turn} 回合获胜`
          : `第 ${resolvedEnd.turn} 回合金币达标，赢得本局`
        : resolvedEnd?.kind === 'ELIMINATION_WIN'
          ? resolvedEnd.winnerForfeitedDuringPrompt
            ? `对手提前退房，你在第 ${resolvedEnd.turn} 回合获胜`
            : `第 ${resolvedEnd.turn} 回合淘汰全部对手，赢得本局`
          : resolvedEnd?.kind === 'AI_VICTORY'
            ? `${resolvedEnd.winnerName ?? '对手'} 在第 ${resolvedEnd.turn} 回合赢得本局`
            : `第 ${resolvedEnd?.turn ?? gameState.turn} 回合破产离场`;

  const reportTurn = isVictoryPrompt
    ? gameState.turn
    : (resolvedEnd?.turn ?? gameState.turn);
  const reportCash = isVictoryPrompt
    ? (human?.cash ?? 0)
    : (resolvedEnd?.humanCash ?? human?.cash ?? 0);
  const reportNewUnlocks = isVictoryPrompt
    ? sessionNewUnlockCount
    : (resolvedEnd?.sessionNewUnlocks ?? sessionNewUnlockCount);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="胜负结算"
      className="atlas-animate-backdrop safe-pad-top safe-pad-bottom safe-pad-left safe-pad-right fixed inset-0 z-50 flex items-center justify-center bg-scrim-ink/45 p-4 backdrop-blur-[3px]"
    >
      <div className="atlas-glass-panel atlas-animate-modal flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-primary/70 text-center">
        <div className="atlas-scrollbar min-h-0 overflow-y-auto p-3 sm:p-5">
          <h2 className="text-display text-primary-deep">{title}</h2>
          <p className="mt-2 text-body text-ink-secondary">{subtitle}</p>

          <div className="mt-4 grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-border-hairline bg-surface-cloud p-2.5">
              <div className="text-[11px] text-ink-secondary">结算回合</div>
              <div className="font-numeric-hud mt-0.5 text-ink-primary">R{reportTurn}</div>
            </div>
            <div className="rounded-xl border border-border-hairline bg-surface-cloud p-2.5">
              <div className="text-[11px] text-ink-secondary">当前金币</div>
              <div className="font-numeric-hud mt-0.5 text-primary-deep">
                {reportCash.toLocaleString('en-US')}
              </div>
            </div>
            <div className="rounded-xl border border-border-hairline bg-surface-cloud p-2.5">
              <div className="text-[11px] text-ink-secondary">新收录图鉴</div>
              <div className="font-numeric-hud mt-0.5 text-success">
                +{reportNewUnlocks}
              </div>
            </div>
          </div>

          <VoyageTicket state={gameState} viewer={humanId} result={title} />
        </div>
        <div className="grid shrink-0 grid-cols-2 gap-2 border-t border-border-hairline bg-surface-cloud p-3 [&>button:last-child:nth-child(odd)]:col-span-2">
          {isVictoryPrompt && (
            <>
              <button
                type="button"
                onClick={() =>
                  dispatch({
                    type: 'RESOLVE_VICTORY_PROMPT',
                    actorId: human?.id ?? gameState.activePlayerId,
                    enterEndless: false,
                  })
                }
                className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary text-label text-ink-primary hover:bg-primary-hover"
              >
                结束本局
              </button>
              {pending.winnerId === humanId && pending.reason === 'CASH_GOAL' && (
                <button
                  type="button"
                  onClick={() =>
                    dispatch({
                      type: 'RESOLVE_VICTORY_PROMPT',
                      actorId: human?.id ?? gameState.activePlayerId,
                      enterEndless: true,
                    })
                  }
                  className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud text-label text-ink-primary hover:bg-surface-parchment-alt"
                >
                  继续无尽模式
                </button>
              )}
            </>
          )}
          {!isVictoryPrompt &&
            transportMode === 'local' &&
            resolvedEnd?.runOrigin !== 'remote' && (
              <button
                type="button"
                onClick={onRestartGame}
                className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary text-label text-ink-primary hover:bg-primary-hover"
              >
                再来一局
              </button>
            )}
          <button
            type="button"
            onClick={onReturnToLobby}
            className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-parchment-alt text-label text-ink-primary hover:bg-surface-cloud"
          >
            {isVictoryPrompt && transportMode === 'remote' ? '暂离回大厅（保留选择）' : '返回大厅'}
          </button>
        </div>
      </div>
    </div>
  );
}
