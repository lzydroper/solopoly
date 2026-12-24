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
  calculateNodeToll,
  calculateNodeYield,
  countAdjacentSameOwner,
} from '../../engine/economy.ts';
import { previewPlayerHarborSettlement } from '../../engine/settlement.ts';
import { canPerformSideAction, isNodeLockedByTileAction } from '../../engine/state.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import type { IslandId, NodeId } from '../../types/ids.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { DrawerShell } from './DrawerShell.tsx';

interface EstatesDrawerProps {
  readonly onFocusNode: (nodeId: NodeId) => void;
  readonly onEnterSellMode: () => void;
}

export function EstatesDrawer({ onFocusNode, onEnterSellMode }: EstatesDrawerProps) {
  const config = useGameStore((state) => state.config);
  const gameState = useGameStore((state) => state.gameState);
  const localPlayerId = useGameStore((state) => state.localPlayerId);
  const selectNode = useGameStore((state) => state.selectNode);
  const closeDrawer = useUiStore((state) => state.closeDrawer);

  const [islandFilter, setIslandFilter] = useState<IslandId | 'all'>('all');

  const human = gameState.players[localPlayerId];
  const canAct = canPerformSideAction(gameState, localPlayerId);

  const { ownedNodes, totalOwnedCount, disposableCount } = useMemo(() => {
    if (!human) return { ownedNodes: [], totalOwnedCount: 0, disposableCount: 0 };
    const list = config.map.nodes
      .map((meta) => {
        const rt = gameState.nodes[meta.id];
        if (!rt || rt.ownerId !== localPlayerId || !isBuyableTerrain(rt.terrain)) return null;
        const def = TERRAIN_DEFINITIONS[rt.terrain];
        const yieldInfo = calculateNodeYield(gameState, meta.id, config);
        const tollInfo = calculateNodeToll(gameState, meta.id, null, config);
        const synergy = countAdjacentSameOwner(gameState, meta.id, config);
        return {
          meta,
          rt,
          def,
          yieldInfo,
          tollInfo,
          synergy,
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
    const disposable = list.filter((item) => !isNodeLockedByTileAction(gameState, item.meta.id)).length;
    return { ownedNodes: sorted, totalOwnedCount: list.length, disposableCount: disposable };
  }, [config, gameState, human, islandFilter, localPlayerId]);

  const vaultSummary = useMemo(() => {
    if (!human) return null;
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
    const settlement = previewPlayerHarborSettlement(gameState, localPlayerId, config);
    return {
      currentTier,
      nextTier,
      progressPct,
      settlement,
    };
  }, [config, gameState, human, localPlayerId]);

  if (!human || !vaultSummary) return null;

  return (
    <DrawerShell
      ariaLabel={APP_COPY.estatesDrawerTitle}
      title={APP_COPY.estatesDrawerTitle}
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

      {/* 岛屿筛选条 + 右侧「出售」入口（直入地图高亮抵押/抛售/赎回界面） */}
      <div className="flex items-center justify-between gap-2">
        <div className="atlas-scrollbar flex min-w-0 flex-1 flex-nowrap gap-1.5 overflow-x-auto pb-1 sm:pb-0">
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

        <button
          type="button"
          disabled={!canAct || disposableCount === 0}
          onClick={onEnterSellMode}
          className="atlas-focus-ring min-h-[44px] shrink-0 cursor-pointer rounded-lg border border-danger/65 bg-danger-soft px-3.5 text-caption font-semibold text-danger transition-colors enabled:hover:bg-danger enabled:hover:text-ink-inverse disabled:cursor-not-allowed disabled:border-border-hairline disabled:bg-surface-parchment-deep/60 disabled:text-ink-muted"
        >
          出售
        </button>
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
        /* 紧凑 3 列领地速览小卡片：点击自动收起抽屉、镜头定位该地皮并呼出完整地皮信息卡 */
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
          {ownedNodes.map((item) => {
            const { meta, rt, yieldInfo, tollInfo, synergy } = item;
            const yieldParts = [
              yieldInfo.gold > 0 ? `${yieldInfo.gold}金` : '',
              yieldInfo.timber > 0 ? `${yieldInfo.timber}木` : '',
              yieldInfo.crystal > 0 ? `${yieldInfo.crystal}晶` : '',
            ].filter(Boolean);
            const evolutionShort =
              rt.evolution === 'fortress' ? '要塞' : rt.evolution === 'wonder' ? '奇观' : '';

            return (
              <button
                key={meta.id}
                type="button"
                onClick={() => {
                  closeDrawer();
                  selectNode(meta.id);
                  onFocusNode(meta.id);
                }}
                className={`atlas-focus-ring group flex cursor-pointer flex-col gap-1.5 rounded-xl border p-2.5 text-left transition-colors ${
                  rt.mortgaged
                    ? 'border-crystal/55 bg-crystal-soft/35 hover:border-crystal hover:bg-crystal-soft/55'
                    : 'border-border-hairline bg-surface-cloud hover:border-border-bronze hover:bg-surface-parchment-alt'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <AtlasIcon
                      id={getBuildingIconId(rt.level, rt.evolution) ?? getTerrainIconId(rt.terrain)}
                      size={18}
                    />
                    <span className="truncate text-label font-semibold text-ink-primary group-hover:text-primary-deep">
                      {meta.name}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {rt.mortgaged ? (
                      <span className="rounded bg-crystal-soft px-1.5 py-0.5 text-[10px] font-semibold text-crystal">
                        已抵押
                      </span>
                    ) : evolutionShort ? (
                      <span className="rounded bg-primary/20 px-1.5 py-0.5 text-[10px] font-semibold text-primary-deep">
                        {evolutionShort}
                      </span>
                    ) : null}
                    <span className="font-numeric-badge rounded bg-surface-parchment px-1.5 py-0.5 text-[11px] font-semibold text-ink-primary">
                      Lv.{rt.level}
                    </span>
                  </div>
                </div>

                <div className="font-numeric-badge flex items-center justify-between gap-2 text-[11px] text-ink-secondary">
                  <span className="truncate">
                    {rt.mortgaged ? (
                      <span className="text-crystal">已抵押 · 停收</span>
                    ) : (
                      <>
                        过路 <strong className="text-ink-primary">{tollInfo.total}</strong>
                        {synergy > 0 && (
                          <span className="ml-1 text-primary-deep">· 连×{synergy}</span>
                        )}
                      </>
                    )}
                  </span>
                  <span className="shrink-0 text-primary-deep">
                    {rt.mortgaged ? '无产' : yieldParts.join(' ') || '无产'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </DrawerShell>
  );
}
