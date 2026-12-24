import { getBuildingIconId, getTerrainIconId } from '../../assets/svg/index.ts';
import { TERRAIN_DESCRIPTIONS } from '../../config/copyTemplates.ts';
import { ISLAND_DEFINITIONS, isBuyableTerrain, TERRAIN_DEFINITIONS } from '../../config/entities.ts';
import {
  calculateBuyoutCost,
  calculateBuyPrice,
  calculateNodeToll,
  calculateNodeYield,
  countAdjacentSameOwner,
  evaluateDangerToll,
} from '../../engine/economy.ts';
import { useGameStore } from '../../state/gameStore.ts';
import type { NodeId } from '../../types/ids.ts';
import { AtlasButton } from '../primitives/AtlasButton.tsx';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { PlayerCrestIcon } from './PlayerCrestIcon.tsx';

export interface SelectedNodeDebtActions {
  readonly mortgageValue: number;
  readonly sellValue: number;
  readonly canMortgage: boolean;
  readonly isMortgaged: boolean;
  readonly redeemCost?: number;
  readonly canRedeem?: boolean;
  readonly onMortgage: () => void;
  readonly onSell: () => void;
  readonly onRedeem?: () => void;
}

interface SelectedNodeCardProps {
  /** 当底栏上方存在浮动主按钮或收起胶囊时略微上移，避免重影 */
  readonly elevated?: boolean;
  /** 地图抵债模式复用同一张详情卡时传入目标节点 ID */
  readonly overrideNodeId?: NodeId | null;
  readonly onCloseOverride?: () => void;
  /** 地图抵债模式下追加在卡片底部的即时抵押 / 永久抛售操作区 */
  readonly debtActions?: SelectedNodeDebtActions | null;
}

/**
 * 底部居中地皮信息介绍卡（点击地图任意格呼出，点画布空白处或 × 关闭）：
 * - 展示地形/建筑图标、地块名、所属浮空岛标签、完整机制介绍
 * - 动态展示归属、等级/进化分支、购地价或实时过路费、强买价、回港产出、相邻连携、冷却与路障/猜拳机器人奖池
 * - 地图抵债模式下完全复用本卡，仅在底部追加即时抵押 / 抛售按钮
 */
export function SelectedNodeCard({
  elevated = false,
  overrideNodeId,
  onCloseOverride,
  debtActions = null,
}: SelectedNodeCardProps) {
  const config = useGameStore((s) => s.config);
  const gameState = useGameStore((s) => s.gameState);
  const localPlayerId = useGameStore((s) => s.localPlayerId);
  const storeSelectedNodeId = useGameStore((s) => s.selectedNodeId);
  const selectNode = useGameStore((s) => s.selectNode);

  const selectedNodeId = overrideNodeId !== undefined ? overrideNodeId : storeSelectedNodeId;
  if (!selectedNodeId) return null;

  const meta = config.map.nodes.find((n) => n.id === selectedNodeId);
  const rt = gameState.nodes[selectedNodeId];
  if (!meta || !rt) return null;

  const isFoggedSecret = meta.isSecret && !rt.secretDiscovered;
  const islandDef = ISLAND_DEFINITIONS[meta.islandId];
  const terrainDef = TERRAIN_DEFINITIONS[rt.terrain];
  const buyable = isBuyableTerrain(rt.terrain);
  const owner = rt.ownerId ? gameState.players[rt.ownerId] : null;
  const human = gameState.players[localPlayerId];

  const iconId = isFoggedSecret
    ? 'badge_secret_fog'
    : (getBuildingIconId(rt.level, rt.evolution) ?? getTerrainIconId(rt.terrain));

  const buyPrice =
    !isFoggedSecret && buyable && !owner && human
      ? calculateBuyPrice(terrainDef.basePrice, rt.terrain, human)
      : null;
  const tollInfo =
    !isFoggedSecret && owner && !rt.mortgaged
      ? calculateNodeToll(gameState, meta.id, localPlayerId, config)
      : null;
  const buyoutCost =
    !isFoggedSecret && owner && owner.id !== localPlayerId && human && !rt.mortgaged && rt.level < 4
      ? calculateBuyoutCost(terrainDef.basePrice, rt.level, human, config)
      : null;
  const yieldInfo =
    !isFoggedSecret && buyable ? calculateNodeYield(gameState, meta.id, config) : null;
  const synergyCount =
    !isFoggedSecret && owner && !rt.mortgaged
      ? countAdjacentSameOwner(gameState, meta.id, config)
      : 0;
  const danger = !isFoggedSecret
    ? evaluateDangerToll(gameState, meta.id, config, localPlayerId)
    : null;

  const description = isFoggedSecret
    ? '云雾深锁的未勘探秘境。首次踏入此格将自动揭开隐藏地貌，并立即触发丰厚的首登秘境奇遇！'
    : TERRAIN_DESCRIPTIONS[rt.terrain];

  return (
    <aside
      role="region"
      aria-label="地块详情"
      className={`safe-pad-bottom pointer-events-none fixed inset-x-0 z-30 flex justify-center px-3 ${
        elevated ? 'bottom-[124px]' : 'bottom-[74px]'
      }`}
    >
      <div className="pointer-events-auto w-full max-w-lg rounded-2xl border border-border-bronze/90 bg-surface-parchment/95 px-4 py-3.5 backdrop-blur-md shadow-(--shadow-modal)">
        {/* 顶行：图标 + 地名 + 所属岛徽标 + 关闭钮 */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-bronze/65 bg-surface-cloud">
              <AtlasIcon id={iconId} size={24} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="truncate text-title font-bold text-primary-deep">
                  {isFoggedSecret ? '未勘探秘境' : meta.name}
                </h3>
                <span className="rounded-md border border-border-hairline bg-surface-cloud px-1.5 py-0.5 text-[11px] text-ink-secondary">
                  {islandDef.name}
                </span>
                {!isFoggedSecret && (
                  <span className="rounded-md bg-surface-parchment-alt px-1.5 py-0.5 text-[11px] font-medium text-ink-primary">
                    {terrainDef.name}
                  </span>
                )}
                {!isFoggedSecret && meta.isChokepoint && (
                  <span className="rounded-md border border-warning/60 bg-warning-soft px-1.5 py-0.5 text-[11px] font-semibold text-warning">
                    咽喉要道
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            aria-label="关闭地块详情"
            onClick={() => (onCloseOverride ? onCloseOverride() : selectNode(null))}
            className="atlas-focus-ring flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border-hairline bg-surface-cloud text-label text-ink-secondary hover:bg-surface-parchment-alt hover:text-ink-primary"
          >
            ×
          </button>
        </div>

        {/* 中段：机制介绍说明 */}
        <p className="mt-2 text-body leading-relaxed text-ink-secondary">{description}</p>

        {/* 底行：动态状态与数值胶囊 */}
        {!isFoggedSecret && (
          <div className="font-numeric-badge mt-2.5 flex flex-wrap items-center gap-1.5 text-caption">
            {/* 归属胶囊 */}
            {buyable ? (
              owner ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-border-bronze/75 bg-surface-cloud px-2.5 py-1 text-ink-primary">
                  <PlayerCrestIcon
                    playerId={owner.id}
                    playerOrder={gameState.playerOrder}
                    size={14}
                  />
                  <span>
                    归属：{owner.name} · Lv.{rt.level}
                    {rt.evolution === 'fortress'
                      ? ' 要塞'
                      : rt.evolution === 'wonder'
                        ? ' 奇观'
                        : ''}
                  </span>
                  {rt.mortgaged && <span className="text-danger">（已抵押）</span>}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-lg border border-border-hairline bg-surface-cloud px-2.5 py-1 text-ink-secondary">
                  归属：无主可购
                </span>
              )
            ) : (
              <span className="inline-flex items-center gap-1 rounded-lg border border-border-hairline bg-surface-cloud px-2.5 py-1 text-ink-secondary">
                归属：公共设施
              </span>
            )}

            {/* 区域检查点盖章状态 */}
            {!buyable && rt.terrain === 'checkpoint' && human && (
              <span
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold ${
                  human.stamps.includes(meta.islandId)
                    ? 'border-success/55 bg-success-soft text-success'
                    : 'border-danger/45 bg-danger-soft text-danger'
                }`}
              >
                {human.stamps.includes(meta.islandId) ? (
                  <>
                    <AtlasIcon id="badge_checked" size={13} />
                    <span>本轮已盖章</span>
                  </>
                ) : (
                  <span>未盖章 · 经过即可采集</span>
                )}
              </span>
            )}

            {/* 设施冷却状态 */}
            {!buyable && terrainDef.cooldownTurns > 0 && (
              <span
                className={`rounded-lg border px-2.5 py-1 ${
                  rt.cooldownRemaining > 0
                    ? 'border-warning/60 bg-warning-soft text-warning'
                    : 'border-success/45 bg-success-soft text-success'
                }`}
              >
                {rt.cooldownRemaining > 0 ? `冷却中：剩 ${rt.cooldownRemaining} 回合` : '当前可用'}
              </span>
            )}

            {/* 无主购地价 */}
            {buyPrice !== null && (
              <span className="rounded-lg border border-primary/55 bg-surface-cloud px-2.5 py-1 text-primary-deep">
                购地价 {buyPrice} 金
              </span>
            )}

            {/* 有主过路费 */}
            {tollInfo && tollInfo.total > 0 && (
              <span
                className={`rounded-lg border px-2.5 py-1 ${
                  danger?.isDanger
                    ? 'border-danger bg-danger-soft text-danger'
                    : 'border-border-bronze/70 bg-surface-cloud text-ink-primary'
                }`}
              >
                过路费 {tollInfo.total.toLocaleString('en-US')} 金
                {synergyCount > 0 ? ` · ${synergyCount} 连携` : ''}
              </span>
            )}

            {/* 敌方非 Lv.4 强买参考价 */}
            {buyoutCost && (
              <span className="rounded-lg border border-crystal/45 bg-crystal-soft/60 px-2.5 py-1 text-crystal">
                强买 {buyoutCost.gold} 金
                {buyoutCost.crystal > 0 ? ` + ${buyoutCost.crystal} 晶` : ''}
              </span>
            )}

            {/* 可购地回港产出 */}
            {yieldInfo && (yieldInfo.gold > 0 || yieldInfo.timber > 0 || yieldInfo.crystal > 0) && (
              <span className="rounded-lg border border-border-hairline bg-surface-cloud px-2.5 py-1 text-ink-secondary">
                回港产出：
                {[
                  yieldInfo.gold > 0 ? `${yieldInfo.gold}金` : '',
                  yieldInfo.timber > 0 ? `${yieldInfo.timber}木` : '',
                  yieldInfo.crystal > 0 ? `${yieldInfo.crystal}晶` : '',
                ]
                  .filter(Boolean)
                  .join(' / ')}
              </span>
            )}

            {/* 路障与猜拳机器人动态部署 */}
            {rt.barricadeOwnerId && (
              <span className="rounded-lg border border-warning/60 bg-warning-soft px-2.5 py-1 text-warning">
                已布防路障（{gameState.players[rt.barricadeOwnerId]?.name ?? rt.barricadeOwnerId}）
              </span>
            )}
            {rt.rpsRobotPool !== null && (
              <span className="rounded-lg border border-warning bg-warning-soft px-2.5 py-1 text-warning">
                猜拳机器人 · 奖池 {rt.rpsRobotPool} 金
              </span>
            )}
          </div>
        )}

        {/* 地图处置模式复用（负债赎身 & 领地出售）：在完整介绍下方直接提供即时抵押 / 赎回 / 长按永久抛售按钮 */}
        {debtActions && (
          <div className="mt-3 flex items-center gap-2 border-t border-border-hairline/80 pt-3">
            {debtActions.canMortgage && (
              <button
                type="button"
                onClick={debtActions.onMortgage}
                className="atlas-focus-ring flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border-bronze bg-primary px-3 text-label font-semibold text-ink-primary shadow-(--shadow-tile) hover:bg-primary-hover"
              >
                <span>抵押</span>
                <span className="font-numeric-badge">+{debtActions.mortgageValue}</span>
              </button>
            )}
            {debtActions.isMortgaged && debtActions.onRedeem && debtActions.redeemCost !== undefined && (
              <button
                type="button"
                disabled={!debtActions.canRedeem}
                onClick={debtActions.onRedeem}
                className="atlas-focus-ring flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border-bronze bg-surface-cloud px-3 text-label font-semibold text-ink-primary enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-45"
              >
                <span>赎回</span>
                <span className="font-numeric-badge">-{debtActions.redeemCost}</span>
              </button>
            )}
            {debtActions.sellValue > 0 && (
              <AtlasButton
                variant="danger"
                holdToConfirmMs={500}
                holdHint="长按 0.5 秒永久抛售变现"
                onClick={debtActions.onSell}
                className="min-h-[44px] flex-1 rounded-xl px-3 text-label"
              >
                <span>{debtActions.isMortgaged ? '长按抛售补差' : '长按永久抛售'}</span>
                <span className="font-numeric-badge">+{debtActions.sellValue}</span>
              </AtlasButton>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
