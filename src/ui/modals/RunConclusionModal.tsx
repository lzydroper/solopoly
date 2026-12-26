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
        ? '净现金达标胜利'
        : '群岛清场胜利'
      : '对手达成霸权'
    : resolvedEnd?.kind === 'SURRENDER'
      ? '航程主动中止'
      : resolvedEnd?.kind === 'CASH_GOAL_WIN'
        ? '净现金达标 · 航程凯旋'
        : resolvedEnd?.kind === 'ELIMINATION_WIN'
          ? '群岛清场 · 航程凯旋'
          : resolvedEnd?.kind === 'AI_VICTORY'
            ? '对手达成霸权'
            : '资金链断裂 · 战败';

  const subtitle = isVictoryPrompt
    ? `胜者：${gameState.players[pending.winnerId]?.name ?? pending.winnerId}`
    : resolvedEnd?.kind === 'SURRENDER'
      ? resolvedEnd.runOrigin === 'remote'
        ? `于第 ${resolvedEnd.turn} 回合主动认输并离开好友房间，本局图鉴进度已同步。`
        : `于第 ${resolvedEnd.turn} 回合主动认输，本局图鉴与生涯纪录已保存。`
      : resolvedEnd?.kind === 'CASH_GOAL_WIN' || resolvedEnd?.kind === 'ELIMINATION_WIN'
        ? resolvedEnd.winnerForfeitedDuringPrompt
          ? `原胜出方在结算阶段主动退出房间，你作为最后存活领主于第 ${resolvedEnd.turn} 回合获胜！`
          : `胜者：${resolvedEnd.winnerName ?? human?.name ?? '领主'} · 于第 ${resolvedEnd.turn} 回合圆满完赛，生涯战绩已铭刻。`
        : resolvedEnd?.kind === 'AI_VICTORY'
          ? `胜者：${resolvedEnd.winnerName ?? '对手'} · 于第 ${resolvedEnd.turn} 回合结束本局远征，本局图鉴与纪录已保存。`
          : `于第 ${resolvedEnd?.turn ?? gameState.turn} 回合破产离场，本局图鉴与纪录已保存。`;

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
      className="safe-pad-top safe-pad-bottom safe-pad-left safe-pad-right fixed inset-0 z-50 flex items-center justify-center bg-scrim-ink/55 p-4"
    >
      <div className="atlas-scrollbar max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border-2 border-primary bg-surface-parchment p-6 text-center shadow-(--shadow-modal)">
        <h2 className="text-display text-primary-deep">{title}</h2>
        <p className="mt-2 text-body text-ink-secondary">{subtitle}</p>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <div className="rounded-xl border border-border-hairline bg-surface-cloud p-2.5">
            <div className="text-[11px] text-ink-secondary">结算回合</div>
            <div className="font-numeric-hud mt-0.5 text-ink-primary">R{reportTurn}</div>
          </div>
          <div className="rounded-xl border border-border-hairline bg-surface-cloud p-2.5">
            <div className="text-[11px] text-ink-secondary">当前净现金</div>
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

        <div className="mt-5 flex flex-col gap-2">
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
                宣告结算并结案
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
                  无缝转入无尽囤积模式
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
            返回大厅
          </button>
        </div>
      </div>
    </div>
  );
}
