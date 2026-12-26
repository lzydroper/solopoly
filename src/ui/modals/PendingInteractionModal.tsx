import {
  APP_COPY,
  formatTemplate,
} from '../../config/copyTemplates.ts';
import {
  MAX_CRYSTAL_OUTPUT_BASE,
  MAX_INVENTORY_SIZE,
  MAX_TIMBER_OUTPUT_BASE,
} from '../../config/constants.ts';
import {
  ITEM_DEFINITIONS,
  MYSTERY_EVENTS,
  TERRAIN_DEFINITIONS,
} from '../../config/entities.ts';
import {
  calculateBuyoutCost,
  calculateBuyPrice,
  calculateUpgradeCost,
  FORTRESS_YIELD_MULTIPLIER,
  WONDER_YIELD_MULTIPLIER,
} from '../../engine/economy.ts';
import { TERRAFORM_TARGET_TERRAINS } from '../../engine/items.ts';
import { describeMysteryChoice } from '../../engine/mystery.ts';
import { getBlackMarketStallItemPrice } from '../../engine/progression.ts';
import { FULL_INVENTORY_FALLBACK_GOLD } from '../../engine/settlement.ts';
import type { GameConfig, GameState, PendingInteraction } from '../../engine/state.ts';
import type { ClientGameCommand } from '../../state/gameStore.ts';

export type CollapsibleDecisionPending = Exclude<
  PendingInteraction,
  | { readonly kind: 'JUNCTION_CHOICE' }
  | { readonly kind: 'VICTORY_PROMPT' }
  | { readonly kind: 'DEBT_LIQUIDATION' }
>;

export interface PendingInteractionModalProps {
  readonly pending: CollapsibleDecisionPending;
  readonly gameState: GameState;
  readonly config: GameConfig;
  readonly dispatch: (command: ClientGameCommand) => void;
  readonly onCollapse: () => void;
}

/**
 * S12 通用落点与关键抉择弹窗（支持一键收起查看地图与日志）。
 */
export function PendingInteractionModal({
  pending,
  gameState,
  config,
  dispatch,
  onCollapse,
}: PendingInteractionModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      className="safe-pad-top safe-pad-bottom safe-pad-left safe-pad-right fixed inset-0 z-30 flex items-center justify-center bg-scrim-ink/55 p-4"
    >
      <div className="atlas-scrollbar max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-xl border border-border-bronze bg-surface-parchment p-5 shadow-(--shadow-modal)">
        <div className="mb-2 flex justify-end">
          <button
            type="button"
            onClick={onCollapse}
            className="atlas-focus-ring min-h-[44px] min-w-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud px-3.5 text-caption font-medium text-ink-primary hover:bg-surface-parchment-alt"
          >
            收起
          </button>
        </div>

        {pending.kind === 'TILE_ACTION' && (() => {
          const actor = gameState.players[pending.playerId];
          const rt = gameState.nodes[pending.nodeId];
          const meta = config.map.nodes.find((n) => n.id === pending.nodeId);
          if (!actor || !rt || !meta) return null;
          const def = TERRAIN_DEFINITIONS[rt.terrain];
          const buyPrice = calculateBuyPrice(def.basePrice, rt.terrain, actor);
          const upCost = calculateUpgradeCost(def.basePrice, rt.level, actor, config);
          const buyoutCost = calculateBuyoutCost(def.basePrice, rt.level, actor, config);
          return (
            <>
              <h2 className="text-heading">{meta.name}（{def.name}）</h2>
              <div className="mt-4 flex flex-col gap-2">
                {pending.actions.includes('BUY') && (
                  <button
                    type="button"
                    onClick={() =>
                      dispatch({ type: 'BUY_PROPERTY', actorId: pending.playerId, nodeId: pending.nodeId })
                    }
                    className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary px-4 text-label text-ink-primary hover:bg-primary-hover"
                  >
                    购买领地（{buyPrice} 金币）
                  </button>
                )}
                {pending.actions.includes('FREE_UPGRADE') && upCost && (
                  <button
                    type="button"
                    onClick={() =>
                      dispatch({
                        type: 'UPGRADE_PROPERTY',
                        actorId: pending.playerId,
                        nodeId: pending.nodeId,
                        isRemote: false,
                      })
                    }
                    className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary px-4 text-label text-ink-primary hover:bg-primary-hover"
                  >
                    就地升级（{upCost.gold}金 / {upCost.timber}木 / {upCost.crystal}晶）
                  </button>
                )}
                {pending.actions.includes('HOSTILE_BUYOUT') && (
                  <button
                    type="button"
                    onClick={() =>
                      dispatch({ type: 'HOSTILE_BUYOUT', actorId: pending.playerId, nodeId: pending.nodeId })
                    }
                    className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-danger px-4 text-label text-ink-inverse"
                  >
                    强买接管（{buyoutCost.gold}金 / {buyoutCost.crystal}晶）
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => dispatch({ type: 'SKIP_TILE_ACTION', actorId: pending.playerId })}
                  className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud px-4 text-label text-ink-primary"
                >
                  跳过
                </button>
              </div>
            </>
          );
        })()}

        {pending.kind === 'SHIELD_CHOICE' && (
          <>
            <h2 className="text-heading text-danger">高额过路费：是否启用护盾？</h2>
            <p className="mt-2 text-body text-ink-secondary">
              原价 {pending.rawToll} 金币；消耗 1 层护盾降至 {pending.shieldedToll} 金币。
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() =>
                  dispatch({ type: 'RESOLVE_SHIELD_CHOICE', actorId: pending.playerId, useShield: true })
                }
                className="min-h-[44px] flex-1 cursor-pointer rounded-md border border-border-bronze bg-primary text-label"
              >
                使用护盾
              </button>
              <button
                type="button"
                onClick={() =>
                  dispatch({ type: 'RESOLVE_SHIELD_CHOICE', actorId: pending.playerId, useShield: false })
                }
                className="min-h-[44px] flex-1 cursor-pointer rounded-md border border-border-bronze bg-surface-cloud text-label"
              >
                保留护盾全额支付
              </button>
            </div>
          </>
        )}

        {pending.kind === 'PORTAL_CHOICE' && (
          <>
            <h2 className="text-heading">星界传送门</h2>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() =>
                  dispatch({ type: 'RESOLVE_PORTAL_CHOICE', actorId: pending.playerId, warp: true })
                }
                className="min-h-[44px] flex-1 cursor-pointer rounded-md border border-border-bronze bg-primary text-label"
              >
                跃迁并领 +1 秘晶
              </button>
              <button
                type="button"
                onClick={() =>
                  dispatch({ type: 'RESOLVE_PORTAL_CHOICE', actorId: pending.playerId, warp: false })
                }
                className="min-h-[44px] flex-1 cursor-pointer rounded-md border border-border-bronze bg-surface-cloud text-label"
              >
                留在本地
              </button>
            </div>
          </>
        )}

        {pending.kind === 'FIRST_DISCOVERY_CHOICE' && (
          <>
            <h2 className="text-heading text-relic">首登秘境奖励（3 选 1）</h2>
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={() =>
                  dispatch({ type: 'RESOLVE_FIRST_DISCOVERY', actorId: pending.playerId, choice: 'GOLD' })
                }
                className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary text-label"
              >
                +120 金币
              </button>
              <button
                type="button"
                onClick={() =>
                  dispatch({ type: 'RESOLVE_FIRST_DISCOVERY', actorId: pending.playerId, choice: 'MATERIALS' })
                }
                className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud text-label"
              >
                +2 建材 +1 秘晶
              </button>
              <button
                type="button"
                onClick={() =>
                  dispatch({ type: 'RESOLVE_FIRST_DISCOVERY', actorId: pending.playerId, choice: 'ITEM' })
                }
                className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud text-label"
              >
                +1 随机道具
              </button>
            </div>
          </>
        )}

        {pending.kind === 'BLACK_MARKET_STALL' && (() => {
          const actor = gameState.players[pending.playerId];
          if (!actor) return null;
          const inventoryFull = actor.items.length >= MAX_INVENTORY_SIZE;
          const canUseBlindBox = actor.cash < pending.blindBoxPrice || !inventoryFull;
          return (
            <>
              <h2 className="text-heading">浮空黑市走私摊</h2>
              <p className="mt-1 text-caption text-ink-secondary">
                {formatTemplate(APP_COPY.marketStallPurchaseLimit, {
                  limit: config.balance.market.stallPurchaseLimit,
                })}
              </p>
              <div className="mt-4 flex flex-col gap-2">
                {pending.offerItemIds.map((itemId, index) => {
                  const item = ITEM_DEFINITIONS[itemId];
                  const price = getBlackMarketStallItemPrice(itemId, actor, config);
                  const shortfall = Math.max(0, price - actor.cash);
                  const disabled = inventoryFull || shortfall > 0;
                  return (
                    <button
                      key={itemId}
                      type="button"
                      disabled={disabled}
                      onClick={() =>
                        dispatch({
                          type: 'RESOLVE_BLACK_MARKET_STALL',
                          actorId: pending.playerId,
                          action: { kind: 'BUY_OFFER', index },
                        })
                      }
                      className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud p-3 text-left text-label text-ink-primary enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-title">{item.name}</span>
                        <span className="font-numeric-badge">
                          {price} 金币
                          {price < item.marketPrice
                            ? `（VIP ${Math.round(config.balance.blackMarketVipDiscountFactor * 10)}折）`
                            : ''}
                        </span>
                      </span>
                      <span className="mt-1 block text-caption text-ink-secondary">
                        {item.description}
                      </span>
                      {disabled && (
                        <span className="font-numeric-badge mt-1 block text-caption text-danger">
                          {inventoryFull
                            ? `行囊已满（${actor.items.length}/${MAX_INVENTORY_SIZE}）`
                            : `金币不足，还差 ${shortfall}`}
                        </span>
                      )}
                    </button>
                  );
                })}
                <button
                  type="button"
                  disabled={!canUseBlindBox}
                  onClick={() =>
                    dispatch({
                      type: 'RESOLVE_BLACK_MARKET_STALL',
                      actorId: pending.playerId,
                      action: { kind: 'BLIND_BOX' },
                    })
                  }
                  className="atlas-focus-ring font-numeric-badge min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary px-3 text-label text-ink-primary enabled:hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-parchment-deep disabled:text-ink-muted"
                >
                  盲盒（{pending.blindBoxPrice} 金币）
                  {actor.cash < pending.blindBoxPrice && (
                    <>
                      {' · '}
                      {formatTemplate(APP_COPY.marketBlindBoxFallback, {
                        timber: config.balance.market.blindBoxFallbackTimber,
                      })}
                    </>
                  )}
                </button>
                {!canUseBlindBox && (
                  <p className="text-caption text-danger">
                    行囊已满，无法再抽取道具。
                  </p>
                )}
                <button
                  type="button"
                  onClick={() =>
                    dispatch({
                      type: 'RESOLVE_BLACK_MARKET_STALL',
                      actorId: pending.playerId,
                      action: { kind: 'SKIP' },
                    })
                  }
                  className="min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud text-label"
                >
                  离开
                </button>
              </div>
            </>
          );
        })()}

        {pending.kind === 'TERRAFORM_CHOICE' && (() => {
          const rt = gameState.nodes[pending.nodeId];
          const meta = config.map.nodes.find((n) => n.id === pending.nodeId);
          if (!rt || !meta) return null;
          return (
            <>
              <h2 className="text-heading">地貌重塑 · {meta.name}</h2>
              <p className="mt-2 text-body text-ink-secondary">{APP_COPY.terraformPrompt}</p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                {TERRAFORM_TARGET_TERRAINS.map((terrainId) => {
                  const def = TERRAIN_DEFINITIONS[terrainId];
                  const isSame = rt.terrain === terrainId;
                  return (
                    <button
                      key={terrainId}
                      type="button"
                      disabled={isSame}
                      onClick={() =>
                        dispatch({
                          type: 'RESOLVE_TERRAFORM_CHOICE',
                          actorId: pending.playerId,
                          terrain: terrainId,
                        })
                      }
                      className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud p-3 text-left text-label text-ink-primary enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span className="block text-title">{def.name}</span>
                      <span className="font-numeric-badge mt-1 block text-caption text-ink-secondary">
                        基础过路费 {def.baseToll}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          );
        })()}

        {pending.kind === 'ROBOT_DUEL' && (() => {
          const rt = gameState.nodes[pending.nodeId];
          const meta = config.map.nodes.find((n) => n.id === pending.nodeId);
          const pool = rt?.rpsRobotPool ?? 0;
          return (
            <>
              <h2 className="text-heading text-danger">
                自动猜拳机器人 · {meta?.name ?? pending.nodeId}
              </h2>
              <p className="mt-2 text-body text-ink-secondary">
                {formatTemplate(APP_COPY.robotDuelPrompt, { pool })}
              </p>
              <p className="mt-1 text-caption text-ink-secondary">
                胜：摧毁机器人并独吞{' '}
                <span className="font-numeric-badge text-primary-deep">{pool}</span> 金币；
                负（含平局）：强制反向并缴{' '}
                <span className="font-numeric-badge text-danger">
                  {config.balance.rpsRobotPenaltyGold}
                </span>{' '}
                金币入奖池。
              </p>
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() =>
                    dispatch({
                      type: 'RESOLVE_ROBOT_DUEL',
                      actorId: pending.playerId,
                    })
                  }
                  className="atlas-focus-ring min-h-[44px] w-full cursor-pointer rounded-md border border-border-bronze bg-primary px-4 text-label text-ink-primary hover:bg-primary-hover"
                >
                  投掷 1d6 决斗
                </button>
              </div>
            </>
          );
        })()}

        {pending.kind === 'ITEM_OVERFLOW_CHOICE' && (() => {
          const actor = gameState.players[pending.playerId];
          const incomingDef = ITEM_DEFINITIONS[pending.incomingItemId];
          if (!actor) return null;
          return (
            <>
              <h2 className="text-heading">行囊已满 · 选择替换或弃置</h2>
              <p className="mt-2 text-body text-ink-secondary">
                {formatTemplate(APP_COPY.itemOverflowPrompt, {
                  limit: MAX_INVENTORY_SIZE,
                  name: incomingDef.name,
                  gold: FULL_INVENTORY_FALLBACK_GOLD,
                })}
              </p>
              <div className="mt-3 grid max-h-56 grid-cols-2 gap-2 overflow-y-auto">
                {actor.items.map((itemId, index) => (
                  <button
                    key={`${itemId}-${index}`}
                    type="button"
                    onClick={() =>
                      dispatch({
                        type: 'RESOLVE_ITEM_OVERFLOW',
                        actorId: pending.playerId,
                        replaceIndex: index,
                      })
                    }
                    className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-cloud px-3 py-2 text-left text-caption text-ink-primary hover:bg-surface-parchment-alt"
                  >
                    替换 #{index + 1}：{ITEM_DEFINITIONS[itemId].name}
                  </button>
                ))}
              </div>
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() =>
                    dispatch({
                      type: 'RESOLVE_ITEM_OVERFLOW',
                      actorId: pending.playerId,
                      replaceIndex: null,
                    })
                  }
                  className="atlas-focus-ring font-numeric-badge min-h-[44px] w-full cursor-pointer rounded-md border border-border-bronze bg-surface-cloud px-4 text-label text-ink-primary hover:bg-surface-parchment-alt"
                >
                  弃置「{incomingDef.name}」并折现 +{FULL_INVENTORY_FALLBACK_GOLD} 金币
                </button>
              </div>
            </>
          );
        })()}

        {pending.kind === 'LV4_EVOLUTION' && (() => {
          const actor = gameState.players[pending.playerId];
          const rt = gameState.nodes[pending.nodeId];
          const meta = config.map.nodes.find((n) => n.id === pending.nodeId);
          if (!actor || !rt || !meta) return null;
          const cost = calculateUpgradeCost(
            TERRAIN_DEFINITIONS[rt.terrain].basePrice,
            3,
            actor,
            config,
          );
          if (!cost) return null;
          return (
            <>
              <h2 className="text-heading text-ink-primary">
                {formatTemplate(APP_COPY.lv4EvolutionTitle, { name: meta.name })}
              </h2>
              <p className="font-numeric-badge mt-1 text-caption text-ink-secondary">
                {formatTemplate(APP_COPY.lv4EvolutionSubtitle, {
                  gold: cost.gold,
                  timber: cost.timber,
                  crystal: cost.crystal,
                })}
              </p>
              <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() =>
                    dispatch({
                      type: 'RESOLVE_LV4_EVOLUTION',
                      actorId: pending.playerId,
                      branch: 'fortress',
                    })
                  }
                  className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-lg border border-danger bg-surface-cloud p-3 text-left hover:bg-surface-parchment-alt"
                >
                  <span className="block text-title text-danger">虹吸收税要塞</span>
                  <span className="font-numeric-badge mt-1 block text-caption text-ink-secondary">
                    过路费修正 +{Math.round(config.balance.fortressTollBonus * 100)}% · 产出{' '}
                    {FORTRESS_YIELD_MULTIPLIER.toFixed(2)}× · 敌踩存活掠夺{' '}
                    {config.balance.fortressSiphonCrystal} 秘晶（或{' '}
                    {config.balance.fortressSiphonTimberFallback} 建材）· 相邻己方地过路费 +
                    {Math.round(config.balance.adjacentFortressTollBonus * 100)}%
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    dispatch({
                      type: 'RESOLVE_LV4_EVOLUTION',
                      actorId: pending.playerId,
                      branch: 'wonder',
                    })
                  }
                  className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-lg border border-border-bronze bg-surface-cloud p-3 text-left hover:bg-surface-parchment-alt"
                >
                  <span className="block text-title text-primary-deep">永动囤积奇观</span>
                  <span className="font-numeric-badge mt-1 block text-caption text-ink-secondary">
                    产出 {WONDER_YIELD_MULTIPLIER.toFixed(2)}× · 过路费 +
                    {Math.round(config.balance.wonderTollBonus * 100)}% · 建材 +1（限{' '}
                    {MAX_TIMBER_OUTPUT_BASE}）· 秘晶 +1（限 {MAX_CRYSTAL_OUTPUT_BASE}）· 每{' '}
                    {config.balance.periodicRewardIntervalTurns} 回合赠 1 随机道具
                  </span>
                </button>
              </div>
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() =>
                    dispatch({
                      type: 'RESOLVE_LV4_EVOLUTION',
                      actorId: pending.playerId,
                      cancel: true,
                    })
                  }
                  className="atlas-focus-ring min-h-[44px] w-full cursor-pointer rounded-md border border-border-hairline bg-surface-cloud px-4 text-label text-ink-secondary hover:text-ink-primary"
                >
                  {pending.isRemote ? '暂不进化（退还远程敕建卷）' : '暂不进化（不消耗资源）'}
                </button>
              </div>
            </>
          );
        })()}

        {pending.kind === 'MYSTERY_CHOICE' && (() => {
          const event = MYSTERY_EVENTS[pending.eventId];
          if (!event) {
            return <p className="text-body text-danger">奇遇事件数据缺失。</p>;
          }
          return (
            <>
              <h2 className="text-heading text-relic">{event.title}</h2>
              <p className="mt-2 text-body text-ink-secondary">{event.description}</p>
              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                {(['SAFE', 'RISKY'] as const).map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    onClick={() =>
                      dispatch({
                        type: 'RESOLVE_MYSTERY_CHOICE',
                        actorId: pending.playerId,
                        choice,
                      })
                    }
                    className="atlas-focus-ring min-h-[44px] flex-1 cursor-pointer rounded-md border border-border-bronze bg-surface-cloud p-3 text-left text-label text-ink-primary hover:bg-surface-parchment-alt"
                  >
                    <span className="block text-title">
                      {event.choices[choice].label}
                    </span>
                    <span className="mt-1 block text-caption text-ink-secondary">
                      {describeMysteryChoice(pending.eventId, choice)}
                    </span>
                  </button>
                ))}
              </div>
            </>
          );
        })()}
      </div>
    </div>
  );
}
