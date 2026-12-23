import { useMemo, useState } from 'react';
import { getBuildingIconId, getTerrainIconId } from '../../assets/svg/index.ts';
import { MAX_STAMPS } from '../../config/constants.ts';
import { APP_COPY } from '../../config/copyTemplates.ts';
import {
  ISLAND_DEFINITIONS,
  isBuyableTerrain,
  TERRAIN_DEFINITIONS,
  VAULT_LEVEL_NAMES,
} from '../../config/entities.ts';
import {
  calculateMortgageValue,
  calculateNodeToll,
  calculateNodeYield,
  calculateRedeemCost,
  calculateUpgradeCost,
  countAdjacentSameOwner,
} from '../../engine/economy.ts';
import { previewPlayerHarborSettlement } from '../../engine/settlement.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import type { IslandId, NodeId } from '../../types/ids.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { DrawerShell } from './DrawerShell.tsx';

interface EstatesDrawerProps {
  readonly onFocusNode: (nodeId: NodeId) => void;
}

export function EstatesDrawer({ onFocusNode }: EstatesDrawerProps) {
  const config = useGameStore((state) => state.config);
  const gameState = useGameStore((state) => state.gameState);
  const dispatch = useGameStore((state) => state.dispatchCommand);
  const selectNode = useGameStore((state) => state.selectNode);
  const closeDrawer = useUiStore((state) => state.closeDrawer);

  const [islandFilter, setIslandFilter] = useState<IslandId | 'all'>('all');

  const human = gameState.players.human;
  const activePlayer = gameState.players[gameState.activePlayerId];
  const canAct =
    gameState.pendingInteraction === null &&
    activePlayer?.isHuman === true &&
    (gameState.phase === 'PRE_ROLL_ACTION' || gameState.phase === 'POST_ROLL_ACTION');

  const { ownedNodes, totalOwnedCount } = useMemo(() => {
    if (!human) return { ownedNodes: [], totalOwnedCount: 0 };
    const list = config.map.nodes
      .map((meta) => {
        const rt = gameState.nodes[meta.id];
        if (!rt || rt.ownerId !== 'human' || !isBuyableTerrain(rt.terrain)) return null;
        const def = TERRAIN_DEFINITIONS[rt.terrain];
        const yieldInfo = calculateNodeYield(gameState, meta.id, config);
        const tollInfo = calculateNodeToll(gameState, meta.id, null, config);
        const synergy = countAdjacentSameOwner(gameState, meta.id, config);
        const mortgageVal = calculateMortgageValue(def.basePrice, rt.level, config);
        const redeemCost = calculateRedeemCost(def.basePrice, rt.level, config);
        const upgradeCost =
          rt.level < 4 ? calculateUpgradeCost(def.basePrice, rt.level, human, config) : null;
        return {
          meta,
          rt,
          def,
          yieldInfo,
          tollInfo,
          synergy,
          mortgageVal,
          redeemCost,
          upgradeCost,
          sortValue: def.basePrice * Math.max(1, rt.level) + yieldInfo.gold,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    const filtered =
      islandFilter === 'all' ? list : list.filter((item) => item.meta.islandId === islandFilter);

    const sorted = filtered.sort(
      (a, b) =>
        Number(a.rt.mortgaged) - Number(b.rt.mortgaged) ||
        b.rt.level - a.rt.level ||
        b.sortValue - a.sortValue,
    );
    return { ownedNodes: sorted, totalOwnedCount: list.length };
  }, [config, gameState, human, islandFilter]);

  if (!human) return null;

  const blueprintCount = human.items.filter((id) => id === 'evolution_blueprint').length;

  const vaultSummary = useMemo(() => {
    const tiers = config.balance.vaultTiers;
    const currentTier = tiers.find((t) => t.level === human.vaultLevel) ?? tiers[0]!;
    const nextTier = tiers.find((t) => t.level === human.vaultLevel + 1) ?? null;
    const curFloor = currentTier.cumulativeCashThreshold;
    const progressPct = nextTier
      ? Math.max(
          0,
          Math.min(
            100,
            Math.round(
              ((human.cumulativeSettledGold - curFloor) /
                Math.max(1, nextTier.cumulativeCashThreshold - curFloor)) *
                100,
            ),
          ),
        )
      : 100;
    const settlement = previewPlayerHarborSettlement(gameState, 'human', config);
    return {
      currentTier,
      nextTier,
      progressPct,
      settlement,
    };
  }, [config, gameState, human.cumulativeSettledGold, human.vaultLevel]);

  return (
    <DrawerShell
      ariaLabel={APP_COPY.estatesDrawerTitle}
      title={APP_COPY.estatesDrawerTitle}
      badges={
        blueprintCount > 0 ? (
          <span className="font-numeric-badge inline-flex items-center gap-1 rounded-full border border-border-bronze bg-surface-cloud px-2.5 py-0.5 text-caption text-primary-deep">
            <AtlasIcon id="item_evolution_blueprint" size={13} />
            远程敕建卷 ×{blueprintCount}
          </span>
        ) : undefined
      }
      onClose={closeDrawer}
    >
      {/* 宝库阶位 & 回港清算预估紧凑横幅卡 */}
      <section className="mb-3 rounded-xl border border-border-bronze/80 bg-surface-cloud/95 px-3.5 py-2.5 shadow-(--shadow-tile)">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-parchment">
              <AtlasIcon id="badge_vault" size={18} />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-label font-bold text-primary-deep">
                  宝库 Lv.{vaultSummary.currentTier.level} ·{' '}
                  {VAULT_LEVEL_NAMES[vaultSummary.currentTier.level] ?? '行囊'}
                </span>
                <span className="font-numeric-badge rounded-md bg-surface-parchment px-1.5 py-0.5 text-[11px] text-ink-primary">
                  产值 ×{vaultSummary.currentTier.baseYieldMultiplier.toFixed(1)}
                </span>
                <span className="font-numeric-badge rounded-md bg-warning-soft/80 px-1.5 py-0.5 text-[11px] text-warning">
                  回港分红 +{Math.round(vaultSummary.currentTier.settlementBonusRatio * 100)}%
                </span>
              </div>
              <div className="font-numeric-badge mt-0.5 text-[11px] text-ink-secondary">
                {vaultSummary.nextTier ? (
                  <>
                    累计清算 {human.cumulativeSettledGold.toLocaleString('en-US')} /{' '}
                    {vaultSummary.nextTier.cumulativeCashThreshold.toLocaleString('en-US')}（距
                    Lv.{vaultSummary.nextTier.level}{' '}
                    {VAULT_LEVEL_NAMES[vaultSummary.nextTier.level] ?? ''} 差{' '}
                    {Math.max(
                      0,
                      vaultSummary.nextTier.cumulativeCashThreshold - human.cumulativeSettledGold,
                    ).toLocaleString('en-US')}
                    ）
                  </>
                ) : (
                  <>
                    累计清算 {human.cumulativeSettledGold.toLocaleString('en-US')} · 已达最高阶宝库
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="font-numeric-badge flex flex-wrap items-center gap-1.5 text-[11px] text-ink-primary">
            <span className="rounded-md bg-surface-parchment px-2 py-0.5 text-ink-secondary">
              有效领地 {vaultSummary.settlement.ownedUnmortgagedCount}
            </span>
            <span className="inline-flex items-center gap-1 rounded-md bg-surface-parchment px-2 py-0.5 text-primary-deep">
              <AtlasIcon id="tile_checkpoint" size={12} />
              <span>
                {human.stamps.length}/{MAX_STAMPS} 回港预计 +
                {vaultSummary.settlement.goldEarned.toLocaleString('en-US')}金
                {vaultSummary.settlement.timberEarned > 0
                  ? ` +${vaultSummary.settlement.timberEarned}木`
                  : ''}
                {vaultSummary.settlement.crystalEarned > 0
                  ? ` +${vaultSummary.settlement.crystalEarned}晶`
                  : ''}
              </span>
            </span>
          </div>
        </div>

        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-parchment-deep/85">
          <div
            className="h-full rounded-full bg-primary transition-all"
            style={{ width: `${vaultSummary.progressPct}%` }}
          />
        </div>
      </section>

      {/* 岛屿筛选条（固定默认智能排序：未抵押优先 → 等级降序 → 价值降序） */}
      <div className="atlas-scrollbar flex flex-nowrap gap-1.5 overflow-x-auto pb-1 sm:pb-0">
        <button
          type="button"
          onClick={() => setIslandFilter('all')}
          aria-pressed={islandFilter === 'all'}
          className={`atlas-focus-ring shrink-0 cursor-pointer whitespace-nowrap rounded-full border px-3 py-1.5 text-caption font-medium transition-colors ${
            islandFilter === 'all'
              ? 'border-border-bronze bg-primary text-ink-primary'
              : 'border-border-hairline bg-surface-cloud text-ink-secondary hover:bg-surface-parchment-alt'
          }`}
        >
          全部
        </button>
        {(Object.keys(ISLAND_DEFINITIONS) as IslandId[]).map((islandId) => (
          <button
            key={islandId}
            type="button"
            onClick={() => setIslandFilter(islandId)}
            aria-pressed={islandFilter === islandId}
            className={`atlas-focus-ring shrink-0 cursor-pointer whitespace-nowrap rounded-full border px-3 py-1.5 text-caption font-medium transition-colors ${
              islandFilter === islandId
                ? 'border-border-bronze bg-primary text-ink-primary'
                : 'border-border-hairline bg-surface-cloud text-ink-secondary hover:bg-surface-parchment-alt'
            }`}
          >
            {ISLAND_DEFINITIONS[islandId].name.slice(0, 4)}
          </button>
        ))}
      </div>

      {totalOwnedCount === 0 ? (
        <p className="mt-3 rounded-lg border border-border-hairline bg-surface-cloud px-3 py-4 text-center text-caption text-ink-muted">
          尚未圈占领地，快去抢占连续廊道吧。
        </p>
      ) : ownedNodes.length === 0 ? (
        <div className="mt-3 flex flex-col items-center gap-2 rounded-lg border border-border-hairline bg-surface-cloud px-3 py-4 text-center text-caption text-ink-muted">
          <p>该岛屿暂无己方领地。</p>
          <button
            type="button"
            onClick={() => setIslandFilter('all')}
            className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-parchment px-4 text-caption text-ink-primary hover:bg-surface-parchment-alt"
          >
            查看全部岛屿
          </button>
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-2">
          {ownedNodes.map((item) => {
            const { meta, rt, def, yieldInfo, tollInfo, synergy, mortgageVal, redeemCost, upgradeCost } =
              item;
            const evolutionLabel =
              rt.evolution === 'fortress'
                ? '虹吸收税要塞'
                : rt.evolution === 'wonder'
                  ? '永动囤积奇观'
                  : '';

            const shortages: string[] = [];
            if (upgradeCost) {
              if (human.cash < upgradeCost.gold) {
                shortages.push(`缺 ${upgradeCost.gold - human.cash} 金`);
              }
              if (human.timber < upgradeCost.timber) {
                shortages.push(`缺 ${upgradeCost.timber - human.timber} 木`);
              }
              if (human.crystal < upgradeCost.crystal) {
                shortages.push(`缺 ${upgradeCost.crystal - human.crystal} 晶`);
              }
            }

            const canBlueprintUpgrade =
              canAct &&
              !rt.mortgaged &&
              rt.level < 4 &&
              blueprintCount > 0 &&
              upgradeCost !== null &&
              shortages.length === 0;

            return (
              <div
                key={meta.id}
                className="flex flex-col gap-2 rounded-lg border border-border-hairline bg-surface-cloud p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      selectNode(meta.id);
                      onFocusNode(meta.id);
                    }}
                    className="atlas-focus-ring inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-left text-title text-ink-primary underline-offset-2 hover:underline"
                  >
                    <AtlasIcon
                      id={getBuildingIconId(rt.level, rt.evolution) ?? getTerrainIconId(rt.terrain)}
                      size={20}
                    />
                    <span>
                      {meta.name} · Lv.{rt.level}
                      {evolutionLabel ? `（${evolutionLabel}）` : ''}
                      {rt.mortgaged ? ' [已抵押]' : ''}
                    </span>
                    {rt.mortgaged && <AtlasIcon id="badge_mortgage" size={16} />}
                  </button>
                  <p className="mt-0.5 text-caption text-ink-secondary">
                    {ISLAND_DEFINITIONS[meta.islandId].name} · {def.name} · 连携{' '}
                    <span className="font-numeric-badge">{synergy}</span> · 基准产{' '}
                    <span className="font-numeric-badge">
                      {yieldInfo.gold}金/{yieldInfo.timber}木/{yieldInfo.crystal}晶
                    </span>{' '}
                    · 过路费 <span className="font-numeric-badge">{tollInfo.total}</span>
                  </p>
                  {rt.level < 4 && !rt.mortgaged && upgradeCost && (
                    <p className="mt-0.5 text-caption text-ink-secondary">
                      {rt.level === 3 ? 'Lv.4 进化' : `升 Lv.${rt.level + 1}`}：
                      <span className="font-numeric-badge">
                        {upgradeCost.gold}金 + {upgradeCost.timber}木 + {upgradeCost.crystal}晶
                      </span>
                      {shortages.length > 0 && (
                        <span className="font-numeric-badge ml-2 text-danger">
                          （{shortages.join(' / ')}）
                        </span>
                      )}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {!rt.mortgaged && rt.level < 4 && (
                    blueprintCount > 0 ? (
                      <button
                        type="button"
                        disabled={!canBlueprintUpgrade}
                        onClick={() => {
                          if (rt.level === 3) {
                            closeDrawer();
                          }
                          dispatch({
                            type: 'USE_ITEM',
                            actorId: 'human',
                            itemId: 'evolution_blueprint',
                            targetNodeId: meta.id,
                          });
                        }}
                        className="atlas-focus-ring inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-md border border-border-bronze bg-primary px-3 text-caption font-semibold text-ink-primary enabled:hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-parchment-deep disabled:text-ink-muted"
                      >
                        <AtlasIcon id="item_evolution_blueprint" size={14} />
                        <span>{rt.level === 3 ? '敕建进化 Lv.4' : `敕建升 Lv.${rt.level + 1}`}</span>
                      </button>
                    ) : (
                      <span className="inline-flex min-h-[44px] items-center rounded-md border border-border-hairline bg-surface-parchment/70 px-2.5 text-[11px] text-ink-muted">
                        亲身巡视或用敕建卷升级
                      </span>
                    )
                  )}

                  {!rt.mortgaged ? (
                    <button
                      type="button"
                      disabled={!canAct}
                      onClick={() =>
                        dispatch({
                          type: 'MORTGAGE_PROPERTY',
                          actorId: 'human',
                          nodeId: meta.id,
                        })
                      }
                      className="atlas-focus-ring font-numeric-badge min-h-[44px] cursor-pointer rounded-md border border-border-hairline bg-surface-parchment px-3 text-caption text-ink-secondary enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      抵押 +{mortgageVal}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!canAct || human.cash < redeemCost}
                      onClick={() =>
                        dispatch({
                          type: 'REDEEM_PROPERTY',
                          actorId: 'human',
                          nodeId: meta.id,
                        })
                      }
                      className="atlas-focus-ring font-numeric-badge min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-parchment px-3 text-caption text-ink-primary enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      赎回 -{redeemCost}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </DrawerShell>
  );
}
