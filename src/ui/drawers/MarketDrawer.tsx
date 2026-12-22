import { getWeatherIconId, type AtlasIconId } from '../../assets/svg/index.ts';
import {
  APP_COPY,
  ERROR_MESSAGE_TEMPLATES,
  formatTemplate,
  WEATHER_NAMES,
} from '../../config/copyTemplates.ts';
import {
  getMarketQuote,
  getMarketSellLimit,
  getRemainingMarketSellLimit,
} from '../../engine/economy.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import type { MarketResource } from '../../types/ids.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { DrawerShell } from './DrawerShell.tsx';

const MARKET_ROWS: readonly {
  readonly resource: MarketResource;
  readonly label: string;
  readonly subtitle: string;
  readonly iconId: AtlasIconId;
  readonly accentClass: string;
}[] = [
  {
    resource: 'timber',
    label: '浮空建材',
    subtitle: '用于领地升级与建造',
    iconId: 'badge_timber',
    accentClass: 'text-timber',
  },
  {
    resource: 'crystal',
    label: '以太秘晶',
    subtitle: '用于强买、Lv.4 进化与天赋',
    iconId: 'badge_crystal',
    accentClass: 'text-crystal',
  },
];

/**
 * S08 浮空黑市抽屉：
 * - 精简紧凑两列交易台（无需滚动）；「市场操盘书」回归道具行囊统一施放
 * - 操盘书生效中仅在顶栏徽章展示当前溢价与剩余回合
 */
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

  return (
    <DrawerShell
      ariaLabel="浮空黑市"
      title="浮空黑市"
      compact
      badges={
        <>
          <span className="inline-flex items-center gap-1 rounded-full border border-border-bronze/80 bg-surface-cloud px-2.5 py-0.5 text-caption text-crystal">
            <AtlasIcon id={getWeatherIconId(gameState.weather)} size={14} />
            <span>{WEATHER_NAMES[gameState.weather]}</span>
          </span>
          <span className="font-numeric-badge inline-flex items-center gap-1 rounded-full border border-border-hairline bg-surface-cloud px-2.5 py-0.5 text-caption text-primary-deep">
            <AtlasIcon id="badge_gold" size={14} />
            {human.cash.toLocaleString('en-US')}
          </span>
          {surgeTurns > 0 && (
            <span className="font-numeric-badge inline-flex items-center gap-1 rounded-full border border-warning bg-warning-soft px-2.5 py-0.5 text-caption text-warning">
              {formatTemplate(APP_COPY.marketSurgeBadge, {
                percent: surgePercent,
                turns: surgeTurns,
              })}
            </span>
          )}
        </>
      }
      subtitle="全员共享实时行情，低买高卖赚取差价；市场操盘书请在「道具」行囊中使用。"
      onClose={closeDrawer}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {MARKET_ROWS.map(({ resource, label, subtitle, iconId, accentClass }) => {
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
                  ? '暂无库存可售'
                  : '';

          return (
            <section
              key={resource}
              className="flex flex-col justify-between gap-3 rounded-xl border border-border-bronze/65 bg-surface-cloud p-3.5 shadow-(--shadow-tile)"
            >
              {/* 顶部：资源名 + 持有量 + 本轮限售 */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border-hairline bg-surface-parchment">
                    <AtlasIcon id={iconId} size={24} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className={`text-title ${accentClass}`}>{label}</h3>
                      <span className="font-numeric-badge rounded-full border border-border-hairline bg-surface-parchment px-2 py-0.5 text-caption text-ink-primary">
                        持有 {owned}
                      </span>
                    </div>
                    <p className="text-caption text-ink-muted">{subtitle}</p>
                  </div>
                </div>
                <span
                  className={`font-numeric-badge shrink-0 rounded-md px-2 py-1 text-caption ${
                    remaining > 0
                      ? 'bg-surface-parchment text-ink-secondary'
                      : 'bg-danger-soft text-danger'
                  }`}
                >
                  限售 {sold}/{limit}
                </span>
              </div>

              {/* 中部：双栏行情报价牌 */}
              <div className="grid grid-cols-2 gap-2">
                <div className="flex items-center justify-between rounded-lg border border-border-hairline/80 bg-surface-parchment/60 px-3 py-2">
                  <span className="text-caption text-ink-secondary">买入价</span>
                  <span className="font-numeric-hud text-base text-ink-primary">
                    {quote.buyPrice}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-border-bronze/45 bg-warning-soft/45 px-3 py-2">
                  <span className="text-caption text-ink-secondary">卖出价</span>
                  <span className="font-numeric-hud text-base text-primary-deep">
                    {quote.sellPrice}
                  </span>
                </div>
              </div>

              {/* 底部：宽大买卖操作钮 */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={buyDisabled}
                  title={buyReason || `花费 ${quote.buyPrice} 金币购入 1 ${label}`}
                  onClick={() =>
                    dispatch({
                      type: 'TRADE_MARKET',
                      actorId: 'human',
                      resource,
                      side: 'BUY',
                      quantity: 1,
                    })
                  }
                  className="atlas-focus-ring font-numeric-badge min-h-[44px] cursor-pointer rounded-lg border border-border-bronze bg-primary px-3 text-label text-ink-primary transition-colors enabled:hover:bg-primary-hover disabled:cursor-not-allowed disabled:border-border-hairline disabled:bg-surface-parchment-deep disabled:text-ink-muted"
                >
                  {buyDisabled && human.cash < quote.buyPrice && canTrade
                    ? `差 ${quote.buyPrice - human.cash} 金`
                    : `买入 1 · ${quote.buyPrice}`}
                </button>
                <button
                  type="button"
                  disabled={sellDisabled}
                  title={sellReason || `售出 1 ${label} 获得 ${quote.sellPrice} 金币`}
                  onClick={() =>
                    dispatch({
                      type: 'TRADE_MARKET',
                      actorId: 'human',
                      resource,
                      side: 'SELL',
                      quantity: 1,
                    })
                  }
                  className="atlas-focus-ring font-numeric-badge min-h-[44px] cursor-pointer rounded-lg border border-border-bronze bg-surface-parchment px-3 text-label text-ink-primary transition-colors enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:border-border-hairline disabled:bg-surface-parchment-deep disabled:text-ink-muted"
                >
                  {sellDisabled && canTrade
                    ? remaining <= 0
                      ? '本轮已限售'
                      : '暂无库存'
                    : `卖出 1 · +${quote.sellPrice}`}
                </button>
              </div>
            </section>
          );
        })}
      </div>
    </DrawerShell>
  );
}
