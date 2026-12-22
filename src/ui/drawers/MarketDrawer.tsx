import {
  APP_COPY,
  ERROR_MESSAGE_TEMPLATES,
  formatTemplate,
} from '../../config/copyTemplates.ts';
import { ITEM_DEFINITIONS } from '../../config/entities.ts';
import {
  getMarketQuote,
  getMarketSellLimit,
  getRemainingMarketSellLimit,
} from '../../engine/economy.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import type { MarketResource } from '../../types/ids.ts';
import { DrawerShell } from './DrawerShell.tsx';

const MARKET_ROWS: readonly { readonly resource: MarketResource; readonly label: string }[] = [
  { resource: 'timber', label: '建材' },
  { resource: 'crystal', label: '秘晶' },
];

export function MarketDrawer() {
  const config = useGameStore((state) => state.config);
  const gameState = useGameStore((state) => state.gameState);
  const dispatch = useGameStore((state) => state.dispatchCommand);
  const closeDrawer = useUiStore((state) => state.closeDrawer);

  const human = gameState.players.human;
  const activePlayer = gameState.players[gameState.activePlayerId];
  if (!human) return null;

  const canTrade =
    gameState.pendingInteraction === null &&
    activePlayer?.isHuman === true &&
    (gameState.phase === 'PRE_ROLL_ACTION' || gameState.phase === 'POST_ROLL_ACTION');
  const unavailableReason = canTrade ? '' : APP_COPY.marketUnavailable;
  const surgeTurns = gameState.marketSurgeTurnsRemaining;
  const surgePercent = Math.round(config.balance.market.manipulatorSurgeRatio * 100);
  const manipulatorName = ITEM_DEFINITIONS.market_manipulator.name;
  const manipulatorCount = human.items.filter((itemId) => itemId === 'market_manipulator').length;

  const manipulatorDisabledReason = !canTrade
    ? unavailableReason
    : surgeTurns > 0
      ? formatTemplate(ERROR_MESSAGE_TEMPLATES.ITEM_ALREADY_ACTIVE, { turns: surgeTurns })
      : manipulatorCount <= 0
        ? ERROR_MESSAGE_TEMPLATES.ITEM_NOT_OWNED
        : '';
  const canUseManipulator = manipulatorDisabledReason === '';

  return (
    <DrawerShell
      ariaLabel="浮空黑市"
      title="浮空黑市"
      subtitle="全员共享实时行情；操盘书期间仅建材与秘晶市价大幅上涨。"
      onClose={closeDrawer}
    >
      {surgeTurns > 0 && (
        <div className="font-numeric-badge mb-3 rounded-md border border-warning bg-warning-soft px-3 py-2 text-caption text-warning">
          {formatTemplate(APP_COPY.marketSurgeActive, {
            percent: surgePercent,
            turns: surgeTurns,
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-hairline bg-surface-cloud px-3 py-2">
        <div>
          <p className="text-caption text-ink-secondary">
            {manipulatorName} · 生效期间市价{' '}
            <span className="font-numeric-badge">+{surgePercent}%</span>，持续{' '}
            <span className="font-numeric-badge">
              {config.balance.market.manipulatorDurationTurns}
            </span>{' '}
            回合
          </p>
          {!canUseManipulator && (
            <p role="status" className="mt-1 text-caption text-danger">
              {manipulatorDisabledReason}
            </p>
          )}
        </div>
        <button
          type="button"
          disabled={!canUseManipulator}
          onClick={() =>
            dispatch({
              type: 'USE_MARKET_MANIPULATOR',
              actorId: 'human',
            })
          }
          className="atlas-focus-ring font-numeric-badge min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary px-4 text-label text-ink-primary enabled:hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-parchment-deep disabled:text-ink-muted"
        >
          {formatTemplate(APP_COPY.marketUseManipulator, { count: manipulatorCount })}
        </button>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {MARKET_ROWS.map(({ resource, label }) => {
          const quote = getMarketQuote(gameState, resource, config);
          const sold = gameState.marketSoldThisRoundByPlayer.human?.[resource] ?? 0;
          const limit = getMarketSellLimit(resource, config);
          const remaining = getRemainingMarketSellLimit(gameState, 'human', resource, config);
          const owned = resource === 'timber' ? human.timber : human.crystal;
          const buyDisabled = !canTrade || human.cash < quote.buyPrice;
          const sellDisabled = !canTrade || remaining <= 0 || owned <= 0;
          const buyReason =
            !canTrade && unavailableReason
              ? unavailableReason
              : human.cash < quote.buyPrice
                ? `金币不足，还差 ${quote.buyPrice - human.cash}`
                : '';
          const sellReason =
            !canTrade && unavailableReason
              ? unavailableReason
              : remaining <= 0
                ? formatTemplate(ERROR_MESSAGE_TEMPLATES.MARKET_SELL_LIMIT_REACHED, {
                    remaining,
                    limit,
                  })
                : owned <= 0
                  ? '物资不足'
                  : '';
          const reasons = [...new Set([buyReason, sellReason].filter(Boolean))];

          return (
            <section
              key={resource}
              className="rounded-lg border border-border-hairline bg-surface-cloud p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-title text-ink-primary">{label}</h3>
                  <p className="font-numeric-badge mt-1 text-caption text-ink-secondary">
                    {formatTemplate(APP_COPY.marketSellQuota, { sold, limit })}
                  </p>
                </div>
                <div className="font-numeric-badge grid grid-cols-2 gap-x-3 text-right text-caption">
                  <span className="text-ink-muted">买入</span>
                  <span className="text-ink-primary">{quote.buyPrice}</span>
                  <span className="text-ink-muted">卖出</span>
                  <span className="text-primary-deep">{quote.sellPrice}</span>
                </div>
              </div>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={buyDisabled}
                  title={buyReason || undefined}
                  onClick={() =>
                    dispatch({
                      type: 'TRADE_MARKET',
                      actorId: 'human',
                      resource,
                      side: 'BUY',
                      quantity: 1,
                    })
                  }
                  className="atlas-focus-ring font-numeric-badge min-h-[44px] flex-1 cursor-pointer rounded-md border border-border-bronze bg-primary px-3 text-label text-ink-primary enabled:hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-parchment-deep disabled:text-ink-muted"
                >
                  买入 1（{quote.buyPrice}）
                </button>
                <button
                  type="button"
                  disabled={sellDisabled}
                  title={sellReason || undefined}
                  onClick={() =>
                    dispatch({
                      type: 'TRADE_MARKET',
                      actorId: 'human',
                      resource,
                      side: 'SELL',
                      quantity: 1,
                    })
                  }
                  className="atlas-focus-ring font-numeric-badge min-h-[44px] flex-1 cursor-pointer rounded-md border border-border-bronze bg-surface-cloud px-3 text-label text-ink-primary enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:bg-surface-parchment-deep disabled:text-ink-muted"
                >
                  卖出 1（{quote.sellPrice}）
                </button>
              </div>
              {reasons.length > 0 && (
                <p className="mt-2 text-caption text-danger">{reasons.join('；')}</p>
              )}
            </section>
          );
        })}
      </div>
    </DrawerShell>
  );
}
