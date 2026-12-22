import { useMemo, useState } from 'react';
import { getBuildingIconId, getTerrainIconId } from '../../assets/svg/index.ts';
import { APP_COPY, formatTemplate } from '../../config/copyTemplates.ts';
import { MAX_REMOTE_UPGRADES_PER_TURN } from '../../config/constants.ts';
import {
  ISLAND_DEFINITIONS,
  isBuyableTerrain,
  TERRAIN_DEFINITIONS,
} from '../../config/entities.ts';
import {
  calculateMortgageValue,
  calculateNodeToll,
  calculateNodeYield,
  calculateRedeemCost,
  calculateUpgradeCost,
  countAdjacentSameOwner,
} from '../../engine/economy.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import type { IslandId, NodeId } from '../../types/ids.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { DrawerShell } from './DrawerShell.tsx';

interface EstatesDrawerProps {
  readonly onFocusNode: (nodeId: NodeId) => void;
}

type SortMode = 'value' | 'level' | 'island';

export function EstatesDrawer({ onFocusNode }: EstatesDrawerProps) {
  const config = useGameStore((state) => state.config);
  const gameState = useGameStore((state) => state.gameState);
  const dispatch = useGameStore((state) => state.dispatchCommand);
  const selectNode = useGameStore((state) => state.selectNode);
  const closeDrawer = useUiStore((state) => state.closeDrawer);

  const [islandFilter, setIslandFilter] = useState<IslandId | 'all'>('all');
  const [sortMode, setSortMode] = useState<SortMode>('value');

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

    const sorted = filtered.sort((a, b) => {
      if (sortMode === 'level') return b.rt.level - a.rt.level || b.sortValue - a.sortValue;
      if (sortMode === 'island') return a.meta.islandId.localeCompare(b.meta.islandId);
      return b.sortValue - a.sortValue;
    });
    return { ownedNodes: sorted, totalOwnedCount: list.length };
  }, [config, gameState, human, islandFilter, sortMode]);

  if (!human) return null;

  const remoteRemaining = human.remoteUpgradeUsedThisTurn ? 0 : MAX_REMOTE_UPGRADES_PER_TURN;

  return (
    <DrawerShell
      ariaLabel={APP_COPY.estatesDrawerTitle}
      title={APP_COPY.estatesDrawerTitle}
      badges={
        <span
          className={`font-numeric-badge rounded-full border px-2.5 py-0.5 text-caption ${
            remoteRemaining > 0
              ? 'border-border-bronze bg-surface-cloud text-ink-primary'
              : 'border-danger bg-danger-soft text-danger'
          }`}
        >
          {formatTemplate(APP_COPY.remoteQuotaBadge, {
            remaining: remoteRemaining,
            limit: MAX_REMOTE_UPGRADES_PER_TURN,
          })}
        </span>
      }
      subtitle="点击领地名称可先平滑平移镜头定位，再决定远程升级、Lv.4 进化或抵押赎回。"
      onClose={closeDrawer}
    >
      {/* 岛屿筛选与排序条（移动端单行横向滚动胶囊，释放下方领地视野） */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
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

        <select
          aria-label="领地排序方式"
          value={sortMode}
          onChange={(e) => setSortMode(e.target.value as SortMode)}
          className="atlas-focus-ring h-9 shrink-0 self-end rounded-lg border border-border-bronze bg-surface-cloud px-2.5 text-caption text-ink-primary sm:self-auto"
        >
          <option value="value">按价值排序</option>
          <option value="level">按等级排序</option>
          <option value="island">按岛屿排序</option>
        </select>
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

            const canUpgrade =
              canAct &&
              !rt.mortgaged &&
              rt.level < 4 &&
              upgradeCost !== null &&
              remoteRemaining > 0 &&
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
                    <button
                      type="button"
                      disabled={!canUpgrade}
                      onClick={() =>
                        dispatch({
                          type: 'UPGRADE_PROPERTY',
                          actorId: 'human',
                          nodeId: meta.id,
                          isRemote: true,
                        })
                      }
                      className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-primary px-3 text-caption text-ink-primary enabled:hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-parchment-deep disabled:text-ink-muted"
                    >
                      {rt.level === 3 ? '远程进化 Lv.4' : `远程升 Lv.${rt.level + 1}`}
                    </button>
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
