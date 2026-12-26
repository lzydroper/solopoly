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
import { CloseButton } from '../primitives/CloseButton.tsx';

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
  const collapseBtn = (
    <CloseButton
      size="sm"
      label="收起"
      ariaLabel="收起决策弹窗"
      onClick={onCollapse}
    />
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="atlas-animate-backdrop safe-pad-top safe-pad-bottom safe-pad-left safe-pad-right fixed inset-0 z-[45] flex items-center justify-center bg-scrim-ink/45 p-4 backdrop-blur-[3px]"
    >
      <div className="atlas-glass-panel atlas-animate-modal atlas-scrollbar max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border p-5">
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
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-heading text-ink-primary">{meta.name}（{def.name}）</h2>
                {collapseBtn}
              </div>
              <div className="mt-4 flex flex-col gap-2">
                {pending.actions.includes('BUY') && (
                  <button
                    type="button"
                    onClick={() =>
                      dispatch({ type: 'BUY_PROPERTY', actorId: pending.playerId, nodeId: pending.nodeId })
                    }
                    className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary px-4 text-label text-ink-primary transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-45"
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
                    className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary px-4 text-label text-ink-primary transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    就地升级（{upCost.gold} 金币 / {upCost.timber} 建材 / {upCost.crystal} 秘晶）
                  </button>
                )}
                {pending.actions.includes('HOSTILE_BUYOUT') && (
                  <button
                    type="button"
                    onClick={() =>
                      dispatch({ type: 'HOSTILE_BUYOUT', actorId: pending.playerId, nodeId: pending.nodeId })
                    }
                    className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-danger/70 bg-danger px-4 text-label text-ink-inverse transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    强买接管（{buyoutCost.gold} 金币 / {buyoutCost.crystal} 秘晶）
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => dispatch({ type: 'SKIP_TILE_ACTION', actorId: pending.playerId })}
                  className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-hairline bg-surface-cloud px-4 text-label text-ink-primary transition-colors hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-45"
                >
                  跳过
                </button>
              </div>
            </>
          );
        })()}

        {pending.kind === 'SHIELD_CHOICE' && (
          <>
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-heading text-danger">高额过路费：是否启用护盾？</h2>
              {collapseBtn}
            </div>
            <p className="mt-2 text-body text-ink-secondary">
              原价 <span className="font-numeric font-semibold text-ink-primary">{pending.rawToll}</span> 金币；消耗 1 层护盾降至{' '}
              <span className="font-numeric font-semibold text-success">{pending.shieldedToll}</span> 金币。
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() =>
                  dispatch({ type: 'RESOLVE_SHIELD_CHOICE', actorId: pending.playerId, useShield: true })
                }
                className="atlas-focus-ring min-h-[44px] flex-1 cursor-pointer rounded-md border border-border-bronze bg-primary text-label text-ink-primary transition-colors hover:bg-primary-hover"
              >
                使用护盾
              </button>
              <button
                type="button"
                onClick={() =>
                  dispatch({ type: 'RESOLVE_SHIELD_CHOICE', actorId: pending.playerId, useShield: false })
                }
                className="atlas-focus-ring min-h-[44px] flex-1 cursor-pointer rounded-md border border-border-hairline bg-surface-cloud text-label text-ink-primary transition-colors hover:bg-surface-parchment-alt"
              >
                全额支付
              </button>
            </div>
          </>
        )}

        {pending.kind === 'PORTAL_CHOICE' && (
          <>
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-heading text-ink-primary">传送门</h2>
              {collapseBtn}
            </div>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() =>
                  dispatch({ type: 'RESOLVE_PORTAL_CHOICE', actorId: pending.playerId, warp: true })
                }
                className="atlas-focus-ring min-h-[44px] flex-1 cursor-pointer rounded-md border border-border-bronze bg-primary text-label text-ink-primary transition-colors hover:bg-primary-hover"
              >
                跃迁并领 +1 秘晶
              </button>
              <button
                type="button"
                onClick={() =>
                  dispatch({ type: 'RESOLVE_PORTAL_CHOICE', actorId: pending.playerId, warp: false })
                }
                className="atlas-focus-ring min-h-[44px] flex-1 cursor-pointer rounded-md border border-border-hairline bg-surface-cloud text-label text-ink-primary transition-colors hover:bg-surface-parchment-alt"
              >
                留在本地
              </button>
            </div>
          </>
        )}

        {pending.kind === 'FIRST_DISCOVERY_CHOICE' && (
          <>
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-heading text-relic">首登秘境奖励（3 选 1）</h2>
              {collapseBtn}
            </div>
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={() =>
                  dispatch({ type: 'RESOLVE_FIRST_DISCOVERY', actorId: pending.playerId, choice: 'GOLD' })
                }
                className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary text-label text-ink-primary transition-colors hover:bg-primary-hover"
              >
                +120 金币
              </button>
              <button
                type="button"
                onClick={() =>
                  dispatch({ type: 'RESOLVE_FIRST_DISCOVERY', actorId: pending.playerId, choice: 'MATERIALS' })
                }
                className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-hairline bg-surface-cloud text-label text-ink-primary transition-colors hover:bg-surface-parchment-alt"
              >
                +2 建材 +1 秘晶
              </button>
              <button
                type="button"
                onClick={() =>
                  dispatch({ type: 'RESOLVE_FIRST_DISCOVERY', actorId: pending.playerId, choice: 'ITEM' })
                }
                className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-hairline bg-surface-cloud text-label text-ink-primary transition-colors hover:bg-surface-parchment-alt"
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
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-heading text-ink-primary">奎桑提的神秘商店</h2>
                  <p className="mt-1 text-caption text-ink-secondary">
                    {formatTemplate(APP_COPY.marketStallPurchaseLimit, {
                      limit: config.balance.market.stallPurchaseLimit,
                    })}
                  </p>
                </div>
                {collapseBtn}
              </div>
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
                      className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-lg border border-border-hairline bg-surface-cloud p-3 text-left text-label text-ink-primary transition-colors enabled:hover:border-border-bronze enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-45"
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
                  className="atlas-focus-ring font-numeric-badge min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary px-3 text-label text-ink-primary transition-colors enabled:hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {actor.cash < pending.blindBoxPrice
                    ? formatTemplate(APP_COPY.marketBlindBoxFallback, {
                        timber: config.balance.market.blindBoxFallbackTimber,
                      })
                    : `抽盲盒 · ${pending.blindBoxPrice} 金币`}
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
                  className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-hairline bg-surface-cloud text-label text-ink-primary transition-colors hover:bg-surface-parchment-alt"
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
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-heading text-ink-primary">地貌重塑 · {meta.name}</h2>
                {collapseBtn}
              </div>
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
                      className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-lg border border-border-hairline bg-surface-cloud p-3 text-left text-label text-ink-primary transition-colors enabled:hover:border-border-bronze enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-45"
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
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-heading text-danger">
                  自动猜拳机器人 · {meta?.name ?? pending.nodeId}
                </h2>
                {collapseBtn}
              </div>
              <p className="mt-2 text-body text-ink-secondary">
                {formatTemplate(APP_COPY.robotDuelPrompt, {
                  pool,
                  penalty: config.balance.rpsRobotPenaltyGold,
                })}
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
                  className="atlas-focus-ring min-h-[44px] w-full cursor-pointer rounded-md border border-border-bronze bg-primary px-4 text-label text-ink-primary transition-colors hover:bg-primary-hover"
                >
                  掷骰决斗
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
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-heading text-ink-primary">行囊已满 · 选择替换或弃置</h2>
                {collapseBtn}
              </div>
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
                    className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-lg border border-border-hairline bg-surface-cloud px-3 py-2 text-left text-caption text-ink-primary transition-colors hover:border-border-bronze hover:bg-surface-parchment-alt"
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
                  className="atlas-focus-ring font-numeric-badge min-h-[44px] w-full cursor-pointer rounded-md border border-border-hairline bg-surface-cloud px-4 text-label text-ink-primary transition-colors hover:bg-surface-parchment-alt"
                >
                  弃置换 +{FULL_INVENTORY_FALLBACK_GOLD} 金币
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
              <div className="flex items-start justify-between gap-2">
                <div>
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
                </div>
                {collapseBtn}
              </div>
              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() =>
                    dispatch({
                      type: 'RESOLVE_LV4_EVOLUTION',
                      actorId: pending.playerId,
                      branch: 'fortress',
                    })
                  }
                  className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-lg border border-danger/60 bg-surface-cloud p-3 text-left transition-colors hover:bg-surface-parchment-alt"
                >
                  <span className="block text-title text-danger">战争要塞</span>
                  <div className="mt-2 space-y-1 text-caption text-ink-secondary">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="shrink-0 text-ink-muted">产出</span>
                      <span className="font-numeric-badge text-right text-ink-primary">
                        基准 ×{FORTRESS_YIELD_MULTIPLIER.toFixed(2)}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="shrink-0 text-ink-muted">过路费</span>
                      <span className="font-numeric-badge text-right text-ink-primary">
                        +{Math.round(config.balance.fortressTollBonus * 100)}%（邻格 +
                        {Math.round(config.balance.adjacentFortressTollBonus * 100)}%）
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="shrink-0 text-ink-muted">特性</span>
                      <span className="text-right text-ink-primary">
                        踩中虹吸 {config.balance.fortressSiphonCrystal} 秘晶（或{' '}
                        {config.balance.fortressSiphonTimberFallback} 建材）
                      </span>
                    </div>
                  </div>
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
                  className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-lg border border-border-bronze/75 bg-surface-cloud p-3 text-left transition-colors hover:bg-surface-parchment-alt"
                >
                  <span className="block text-title text-primary-deep">聚宝奇观</span>
                  <div className="mt-2 space-y-1 text-caption text-ink-secondary">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="shrink-0 text-ink-muted">产出</span>
                      <span className="font-numeric-badge text-right text-ink-primary">
                        ×{WONDER_YIELD_MULTIPLIER.toFixed(2)} · +1 建材（限 {MAX_TIMBER_OUTPUT_BASE}）· +1 秘晶（限{' '}
                        {MAX_CRYSTAL_OUTPUT_BASE}）
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="shrink-0 text-ink-muted">过路费</span>
                      <span className="font-numeric-badge text-right text-ink-primary">
                        +{Math.round(config.balance.wonderTollBonus * 100)}%
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="shrink-0 text-ink-muted">特性</span>
                      <span className="text-right text-ink-primary">
                        每 {config.balance.periodicRewardIntervalTurns} 回合赠 1 随机道具
                      </span>
                    </div>
                  </div>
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
                  className="atlas-focus-ring min-h-[44px] w-full cursor-pointer rounded-md border border-border-hairline bg-surface-cloud px-4 text-label text-ink-secondary transition-colors hover:text-ink-primary"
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
            return (
              <div className="flex items-start justify-between gap-2">
                <p className="text-body text-danger">奇遇事件数据缺失。</p>
                {collapseBtn}
              </div>
            );
          }
          return (
            <>
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-heading text-relic">{event.title}</h2>
                {collapseBtn}
              </div>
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
                    className="atlas-focus-ring min-h-[44px] flex-1 cursor-pointer rounded-lg border border-border-hairline bg-surface-cloud p-3 text-left text-label text-ink-primary transition-colors hover:border-border-bronze hover:bg-surface-parchment-alt"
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
