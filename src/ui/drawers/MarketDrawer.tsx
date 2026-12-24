import { getWeatherIconId, type AtlasIconId } from '../../assets/svg/index.ts';
import {
  APP_COPY,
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
 * - 双行情仪表卡（直显相对基准价涨跌幅、实时买卖价、本轮限售进度条）
 */
export function MarketDrawer() {
  const config = useGameStore((state) => state.config);
  const gameState = useGameStore((state) => state.gameState);
  const localPlayerId = useGameStore((state) => state.localPlayerId);
  const dispatch = useGameStore((state) => state.dispatchCommand);
  const closeDrawer = useUiStore((state) => state.closeDrawer);

  const human = gameState.players[localPlayerId];
  const activePlayer = gameState.players[gameState.activePlayerId];
  if (!human) return null;

  const canTrade =
    gameState.pendingInteraction === null &&
    activePlayer?.id === localPlayerId &&
    (gameState.phase === 'PRE_ROLL_ACTION' || gameState.phase === 'POST_ROLL_ACTION');
  const surgeTurns = gameState.marketSurgeTurnsRemaining;
  const surgePercent = Math.round(config.balance.market.manipulatorSurgeRatio * 100);

  return (
    <DrawerShell
      ariaLabel="浮空黑市"
      title="浮空黑市"
      compact
      badges={
        <>
          <span className="inline-flex items-center gap-1 text-caption font-medium text-crystal">
            <AtlasIcon id={getWeatherIconId(gameState.weather)} size={13} />
            {WEATHER_NAMES[gameState.weather]}
          </span>
          <span aria-hidden="true" className="h-3 w-px bg-border-hairline" />
          <span className="font-numeric-badge inline-flex items-center gap-1 text-caption text-primary-deep">
            <AtlasIcon id="badge_gold" size={13} />
            {human.cash.toLocaleString('en-US')}
          </span>
          {surgeTurns > 0 && (
            <>
              <span aria-hidden="true" className="h-3 w-px bg-border-hairline" />
              <span className="font-numeric-badge rounded-full bg-warning-soft px-2 py-0.5 text-[11px] text-warning">
                {formatTemplate(APP_COPY.marketSurgeBadge, {
                  percent: surgePercent,
                  turns: surgeTurns,
                })}
              </span>
            </>
          )}
        </>
      }
      onClose={closeDrawer}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {MARKET_ROWS.map(({ resource, label, subtitle, iconId, accentClass }) => {
          const quote = getMarketQuote(gameState, resource, config);
          const initialPrice =
            resource === 'timber'
              ? config.balance.market.timberInitial
              : config.balance.market.crystalInitial;
          const deltaPct = Math.round(((quote.sellPrice - initialPrice) / initialPrice) * 100);
          const sold = gameState.marketSoldThisRoundByPlayer[localPlayerId]?.[resource] ?? 0;
          const limit = getMarketSellLimit(resource, config);
          const remaining = getRemainingMarketSellLimit(
            gameState,
            localPlayerId,
            resource,
            config,
          );
          const limitPct = limit > 0 ? Math.min(100, Math.round((sold / limit) * 100)) : 0;
          const owned = resource === 'timber' ? human.timber : human.crystal;
          const buyDisabled = !canTrade || human.cash < quote.buyPrice;
          const sellDisabled = !canTrade || remaining <= 0 || owned <= 0;

          return (
            <section
              key={resource}
              className="flex flex-col justify-between gap-3 rounded-xl border border-border-hairline/90 bg-surface-cloud/95 p-3.5 shadow-(--shadow-tile)"
            >
              {/* 顶部：资源头 + 涨跌幅 + 库存 */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-parchment">
                    <AtlasIcon id={iconId} size={24} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className={`text-title ${accentClass}`}>{label}</h3>
                      <span
                        className={`font-numeric-badge rounded-md px-1.5 py-0.5 text-[11px] ${
                          deltaPct > 0
                            ? 'bg-success-soft text-success'
                            : deltaPct < 0
                              ? 'bg-danger-soft text-danger'
                              : 'bg-surface-parchment text-ink-muted'
                        }`}
                      >
                        {deltaPct > 0 ? `+${deltaPct}%` : `${deltaPct}%`}
                      </span>
                    </div>
                    <p className="text-[11px] text-ink-muted">{subtitle}</p>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-ink-muted">持有</div>
                  <div className="font-numeric-hud text-base text-ink-primary">{owned}</div>
                </div>
              </div>

              {/* 中部：双栏报价 + 本轮限售进度条 */}
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex items-center justify-between rounded-lg bg-surface-parchment/75 px-3 py-2">
                    <span className="text-caption text-ink-secondary">买入</span>
                    <span className="font-numeric-hud text-base text-ink-primary">
                      {quote.buyPrice}
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-warning-soft/45 px-3 py-2">
                    <span className="text-caption text-ink-secondary">卖出</span>
                    <span className="font-numeric-hud text-base text-primary-deep">
                      {quote.sellPrice}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-ink-secondary">
                  <span className="shrink-0">本轮限售</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-parchment-deep/80">
                    <div
                      className={`h-full rounded-full transition-all ${
                        remaining > 0 ? 'bg-primary' : 'bg-danger'
                      }`}
                      style={{ width: `${limitPct}%` }}
                    />
                  </div>
                  <span
                    className={`font-numeric-badge shrink-0 ${
                      remaining > 0 ? 'text-ink-primary' : 'text-danger'
                    }`}
                  >
                    {sold}/{limit}
                  </span>
                </div>
              </div>

              {/* 底部：宽大买卖操作钮 */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={buyDisabled}
                  onClick={() =>
                    dispatch({
                      type: 'TRADE_MARKET',
                      actorId: localPlayerId,
                      resource,
                      side: 'BUY',
                      quantity: 1,
                    })
                  }
                  className="atlas-focus-ring font-numeric-badge min-h-[42px] cursor-pointer rounded-xl border border-border-bronze bg-primary px-3 text-caption font-semibold text-ink-primary transition-colors enabled:hover:bg-primary-hover disabled:cursor-not-allowed disabled:border-border-hairline disabled:bg-surface-parchment-deep disabled:text-ink-muted"
                >
                  {buyDisabled && human.cash < quote.buyPrice && canTrade
                    ? `差 ${quote.buyPrice - human.cash} 金`
                    : `买入 1 · ${quote.buyPrice}`}
                </button>
                <button
                  type="button"
                  disabled={sellDisabled}
                  onClick={() =>
                    dispatch({
                      type: 'TRADE_MARKET',
                      actorId: localPlayerId,
                      resource,
                      side: 'SELL',
                      quantity: 1,
                    })
                  }
                  className="atlas-focus-ring font-numeric-badge min-h-[42px] cursor-pointer rounded-xl border border-border-bronze bg-surface-parchment px-3 text-caption font-semibold text-ink-primary transition-colors enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:border-border-hairline disabled:bg-surface-parchment-deep disabled:text-ink-muted"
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
