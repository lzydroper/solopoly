import { useState } from 'react';
import { getItemIconId, getRelicIconId } from '../../assets/svg/index.ts';
import {
  APP_COPY,
  ERROR_MESSAGE_TEMPLATES,
  formatTemplate,
} from '../../config/copyTemplates.ts';
import {
  MAX_INVENTORY_SIZE,
  MAX_SHIELD_STACKS,
  TOTAL_RELIC_COUNT,
} from '../../config/constants.ts';
import { ITEM_DEFINITIONS, RELIC_DEFINITIONS } from '../../config/entities.ts';
import { computeTargetPreview, evaluateItemUsability } from '../../engine/items.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import type { ItemId, RelicId } from '../../types/ids.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { DrawerShell } from './DrawerShell.tsx';

const DICE_OPTIONS = [1, 2, 3, 4, 5, 6] as const;

/**
 * 道具与遗物抽屉（方案 B）：
 * - 列表极简紧凑：「图标 · 名称（点击展开完整说明） | ×数量 | 使用（一步直达）」
 * - 绝不截断描述文字，点击道具名即可在顶部查看完整无省略详情
 */
export function ItemsDrawer() {
  const config = useGameStore((state) => state.config);
  const gameState = useGameStore((state) => state.gameState);
  const localPlayerId = useGameStore((state) => state.localPlayerId);
  const dispatch = useGameStore((state) => state.dispatchCommand);
  const closeDrawer = useUiStore((state) => state.closeDrawer);
  const enterTargeting = useUiStore((state) => state.enterTargeting);

  const [pickingRemoteDice, setPickingRemoteDice] = useState(false);
  const [inspectedItemId, setInspectedItemId] = useState<ItemId | null>(null);
  const [selectedRelicId, setSelectedRelicId] = useState<RelicId | null>(null);

  const human = gameState.players[localPlayerId];
  if (!human) return null;

  const groupedItems = new Map<ItemId, number>();
  for (const itemId of human.items) {
    groupedItems.set(itemId, (groupedItems.get(itemId) ?? 0) + 1);
  }
  const itemEntries = [...groupedItems.entries()];

  const activeInspectedId =
    inspectedItemId && groupedItems.has(inspectedItemId) ? inspectedItemId : null;
  const inspectedDef = activeInspectedId ? ITEM_DEFINITIONS[activeInspectedId] : null;
  const inspectedUsability = activeInspectedId
    ? evaluateItemUsability(gameState, localPlayerId, activeInspectedId, config)
    : null;
  const inspectedDisabledReason =
    inspectedUsability && !inspectedUsability.usable && inspectedUsability.reasonCode
      ? formatTemplate(
          ERROR_MESSAGE_TEMPLATES[inspectedUsability.reasonCode],
          inspectedUsability.reasonParams,
        )
      : '';

  const handleUseItem = (itemId: ItemId) => {
    const usability = evaluateItemUsability(gameState, localPlayerId, itemId, config);
    if (!usability.usable) {
      setInspectedItemId(itemId);
      return;
    }
    if (usability.requiresTargeting) {
      const preview = computeTargetPreview(gameState, localPlayerId, itemId, config);
      enterTargeting({
        itemId,
        preview,
        bridgeOptions: usability.bridgeOptions,
      });
      return;
    }
    if (itemId === 'remote_dice') {
      setInspectedItemId(itemId);
      setPickingRemoteDice(true);
      return;
    }
    if (itemId === 'double_dice' || itemId === 'terraform_scroll') {
      closeDrawer();
    }
    dispatch({
      type: 'USE_ITEM',
      actorId: localPlayerId,
      itemId,
    });
  };

  const handleConfirmRemoteDice = (step: number) => {
    setPickingRemoteDice(false);
    setInspectedItemId(null);
    closeDrawer();
    dispatch({
      type: 'USE_ITEM',
      actorId: localPlayerId,
      itemId: 'remote_dice',
      diceValue: step,
    });
  };

  const selectedRelic = selectedRelicId ? RELIC_DEFINITIONS[selectedRelicId] : null;

  return (
    <DrawerShell
      ariaLabel={APP_COPY.itemsDrawerTitle}
      title={APP_COPY.itemsDrawerTitle}
      badges={
        <>
          <span className="font-numeric-badge inline-flex items-center gap-1 text-caption text-ink-primary">
            行囊 {human.items.length}/{MAX_INVENTORY_SIZE}
          </span>
          <span aria-hidden="true" className="h-3 w-px bg-border-hairline" />
          <span className="font-numeric-badge inline-flex items-center gap-1 text-caption text-ink-secondary">
            <AtlasIcon id="badge_shield" size={13} />
            护盾 {human.shieldStacks}/{MAX_SHIELD_STACKS}
          </span>
          <span aria-hidden="true" className="h-3 w-px bg-border-hairline" />
          <span className="font-numeric-badge inline-flex items-center gap-1 text-caption text-relic">
            遗物 {human.relics.length}/{TOTAL_RELIC_COUNT}
          </span>
        </>
      }
      onClose={closeDrawer}
    >
      {/* 遥控骰点选面板 */}
      {pickingRemoteDice && (
        <section
          aria-label="选择遥控骰步数"
          className="mb-3 rounded-xl border-2 border-primary bg-surface-cloud p-3 shadow-(--shadow-tile)"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/20">
                <AtlasIcon id="item_remote_dice" size={20} />
              </span>
              <div>
                <div className="text-label text-ink-primary">选择遥控骰步数</div>
                <div className="text-[11px] text-ink-secondary">点选任意点数即刻前进</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPickingRemoteDice(false)}
              className="atlas-focus-ring min-h-[34px] cursor-pointer rounded-lg border border-border-hairline bg-surface-parchment px-2.5 text-caption text-ink-secondary hover:text-ink-primary"
            >
              取消
            </button>
          </div>
          <div className="mt-2.5 grid grid-cols-6 gap-2">
            {DICE_OPTIONS.map((step) => (
              <button
                key={step}
                type="button"
                onClick={() => handleConfirmRemoteDice(step)}
                className="atlas-focus-ring font-numeric-hud min-h-[40px] cursor-pointer rounded-xl border border-border-bronze bg-primary text-ink-primary shadow-(--shadow-tile) transition-transform active:scale-95 hover:bg-primary-hover"
              >
                {step}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 点击道具名后展开的完整无截断说明卡 */}
      {!pickingRemoteDice && activeInspectedId && inspectedDef && (
        <section
          aria-label="道具完整说明"
          className="mb-3 rounded-xl border border-border-bronze bg-surface-cloud p-3 shadow-(--shadow-tile)"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-parchment">
                <AtlasIcon id={getItemIconId(activeInspectedId)} size={20} />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-label font-bold text-ink-primary">{inspectedDef.name}</span>
                  <span className="font-numeric-badge rounded bg-surface-parchment-alt px-1.5 py-0.5 text-[11px] text-primary-deep">
                    ×{groupedItems.get(activeInspectedId) ?? 1}
                  </span>
                </div>
              </div>
            </div>
            <button
              type="button"
              aria-label="收起道具说明"
              onClick={() => setInspectedItemId(null)}
              className="atlas-focus-ring flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-caption text-ink-secondary hover:bg-surface-parchment hover:text-ink-primary"
            >
              ×
            </button>
          </div>
          <p className="mt-1.5 text-caption leading-relaxed text-ink-secondary">
            {inspectedDef.description}
          </p>
          {inspectedDisabledReason && (
            <p role="status" className="mt-1 text-[11px] font-medium text-danger">
              {inspectedDisabledReason}
            </p>
          )}
        </section>
      )}

      {/* 极简战术道具紧凑列表：图标 · 名称（可点看详情） | ×数量 | 使用 */}
      <section>
        {itemEntries.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border-hairline bg-surface-cloud/55 px-4 py-6 text-center">
            <AtlasIcon id="tile_supply" size={26} className="opacity-70" />
            <p className="text-caption text-ink-muted">
              行囊空空如也——踩踏补给所、奇遇裂隙或黑市走私摊收集战术道具。
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {itemEntries.map(([itemId, count]) => {
              const def = ITEM_DEFINITIONS[itemId];
              const usability = evaluateItemUsability(gameState, localPlayerId, itemId, config);
              const isInspected = activeInspectedId === itemId;
              const isPassive = itemId === 'buyout_coupon';

              return (
                <div
                  key={itemId}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 shadow-(--shadow-tile) transition-colors ${
                    isInspected
                      ? 'border-primary bg-surface-parchment/90'
                      : 'border-border-hairline/90 bg-surface-cloud/95 hover:border-border-bronze/80'
                  }`}
                >
                  {/* 左侧：点击查看完整说明 */}
                  <button
                    type="button"
                    aria-expanded={isInspected}
                    onClick={() => {
                      setPickingRemoteDice(false);
                      setInspectedItemId((prev) => (prev === itemId ? null : itemId));
                    }}
                    className="atlas-focus-ring flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg text-left"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-parchment/90">
                      <AtlasIcon id={getItemIconId(itemId)} size={20} />
                    </span>
                    <span className="truncate text-label text-ink-primary">{def.name}</span>
                    <span className="font-numeric-badge shrink-0 rounded-md bg-surface-parchment-alt px-1.5 py-0.5 text-[11px] text-primary-deep">
                      ×{count}
                    </span>
                  </button>

                  {/* 右侧：一步直接施放 */}
                  <button
                    type="button"
                    disabled={!usability.usable && !isPassive}
                    onClick={() => {
                      if (isPassive) {
                        setInspectedItemId(itemId);
                        return;
                      }
                      handleUseItem(itemId);
                    }}
                    className={`atlas-focus-ring min-h-[34px] shrink-0 cursor-pointer rounded-lg border px-3 text-caption font-semibold transition-colors ${
                      isPassive
                        ? 'border-border-hairline bg-surface-parchment text-ink-secondary hover:bg-surface-parchment-alt'
                        : 'border-border-bronze bg-primary text-ink-primary enabled:hover:bg-primary-hover disabled:cursor-not-allowed disabled:border-border-hairline disabled:bg-surface-parchment-deep disabled:text-ink-muted'
                    }`}
                  >
                    {isPassive ? '自动' : '使用'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 永久遗物横向陈列架 */}
      <section className="mt-3.5 border-t border-border-hairline/70 pt-3">
        <div className="flex items-center justify-between">
          <h3 className="text-caption font-semibold text-ink-secondary">
            永久遗物陈列架（
            <span className="tabular-nums text-relic">
              {human.relics.length}/{TOTAL_RELIC_COUNT}
            </span>
            ）
          </h3>
          {selectedRelic && (
            <button
              type="button"
              onClick={() => setSelectedRelicId(null)}
              className="text-[11px] text-ink-muted hover:text-ink-primary"
            >
              收起详情
            </button>
          )}
        </div>

        {human.relics.length === 0 ? (
          <p className="mt-1.5 text-caption text-ink-muted">
            尚未发掘永久遗物——停留在秘宝圣坛可永久解锁。
          </p>
        ) : (
          <>
            <div className="atlas-scrollbar mt-2 flex flex-nowrap gap-2 overflow-x-auto pb-1">
              {human.relics.map((relicId) => {
                const relic = RELIC_DEFINITIONS[relicId];
                const isSelected = selectedRelicId === relicId;
                return (
                  <button
                    key={relicId}
                    type="button"
                    onClick={() =>
                      setSelectedRelicId((prev) => (prev === relicId ? null : relicId))
                    }
                    className={`atlas-focus-ring inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-caption transition-colors ${
                      isSelected
                        ? 'border-relic bg-relic-soft text-relic'
                        : 'border-border-hairline bg-surface-cloud text-ink-primary hover:border-relic/60'
                    }`}
                  >
                    <AtlasIcon id={getRelicIconId(relicId)} size={16} />
                    <span className="font-medium">{relic.name}</span>
                  </button>
                );
              })}
            </div>

            {selectedRelic && (
              <div className="mt-2 rounded-xl border border-relic/45 bg-relic-soft/45 p-3">
                <div className="text-label text-relic">{selectedRelic.name}</div>
                <p className="mt-1 text-caption leading-relaxed text-ink-primary">
                  {selectedRelic.description}
                </p>
              </div>
            )}
          </>
        )}
      </section>
    </DrawerShell>
  );
}
