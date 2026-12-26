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
import { CloseButton } from '../primitives/CloseButton.tsx';
import { DrawerShell } from './DrawerShell.tsx';

const DICE_OPTIONS = [1, 2, 3, 4, 5, 6] as const;

type InspectedTarget =
  | { readonly kind: 'item'; readonly id: ItemId }
  | { readonly kind: 'relic'; readonly id: RelicId }
  | null;

/**
 * 道具与遗物抽屉：
 * - 上部：战术行囊网格 + 永久遗物横向陈列架
 * - 底部常驻固定高度详情 / 遥控骰点选条（全端一致，绝不插入列表上方顶动网格）
 */
export function ItemsDrawer() {
  const config = useGameStore((state) => state.config);
  const gameState = useGameStore((state) => state.gameState);
  const localPlayerId = useGameStore((state) => state.localPlayerId);
  const dispatch = useGameStore((state) => state.dispatchCommand);
  const closeDrawer = useUiStore((state) => state.closeDrawer);
  const enterTargeting = useUiStore((state) => state.enterTargeting);

  const [pickingRemoteDice, setPickingRemoteDice] = useState(false);
  const [inspected, setInspected] = useState<InspectedTarget>(null);

  const human = gameState.players[localPlayerId];
  if (!human) return null;

  const groupedItems = new Map<ItemId, number>();
  for (const itemId of human.items) {
    groupedItems.set(itemId, (groupedItems.get(itemId) ?? 0) + 1);
  }
  const itemEntries = [...groupedItems.entries()];

  const activeInspectedItemId =
    inspected?.kind === 'item' && groupedItems.has(inspected.id) ? inspected.id : null;
  const activeInspectedRelicId =
    inspected?.kind === 'relic' && human.relics.includes(inspected.id) ? inspected.id : null;

  const inspectedItemDef = activeInspectedItemId ? ITEM_DEFINITIONS[activeInspectedItemId] : null;
  const inspectedItemUsability = activeInspectedItemId
    ? evaluateItemUsability(gameState, localPlayerId, activeInspectedItemId, config)
    : null;
  const inspectedDisabledReason =
    inspectedItemUsability && !inspectedItemUsability.usable && inspectedItemUsability.reasonCode
      ? formatTemplate(
          ERROR_MESSAGE_TEMPLATES[inspectedItemUsability.reasonCode],
          inspectedItemUsability.reasonParams,
        )
      : '';
  const inspectedRelicDef = activeInspectedRelicId
    ? RELIC_DEFINITIONS[activeInspectedRelicId]
    : null;

  const handleUseItem = (itemId: ItemId) => {
    const usability = evaluateItemUsability(gameState, localPlayerId, itemId, config);
    if (!usability.usable) {
      setPickingRemoteDice(false);
      setInspected({ kind: 'item', id: itemId });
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
      setInspected({ kind: 'item', id: itemId });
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
    setInspected(null);
    closeDrawer();
    dispatch({
      type: 'USE_ITEM',
      actorId: localPlayerId,
      itemId: 'remote_dice',
      diceValue: step,
    });
  };

  const footerContent = (
    <div className="flex h-[82px] flex-col justify-center overflow-hidden">
      {pickingRemoteDice ? (
        <div aria-label="选择遥控骰步数" className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <AtlasIcon id="item_remote_dice" size={16} />
              <span className="text-caption font-semibold text-ink-primary">选择遥控骰步数</span>
              <span className="hidden text-[11px] text-ink-muted sm:inline">点选即刻前进</span>
            </div>
            <CloseButton
              size="sm"
              label="取消"
              ariaLabel="取消遥控骰"
              onClick={() => setPickingRemoteDice(false)}
              className="h-7 px-2"
            />
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {DICE_OPTIONS.map((step) => (
              <button
                key={step}
                type="button"
                onClick={() => handleConfirmRemoteDice(step)}
                className="atlas-focus-ring font-numeric-hud h-[36px] cursor-pointer rounded-lg border border-border-bronze bg-primary text-base text-ink-primary shadow-(--shadow-tile) transition-transform active:scale-95 hover:bg-primary-hover"
              >
                {step}
              </button>
            ))}
          </div>
        </div>
      ) : inspectedItemDef && activeInspectedItemId ? (
        <div aria-label="道具完整说明" className="flex items-start justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-parchment">
              <AtlasIcon id={getItemIconId(activeInspectedItemId)} size={20} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-label font-semibold text-ink-primary">
                  {inspectedItemDef.name}
                </span>
                <span className="font-numeric-badge shrink-0 rounded bg-surface-parchment-alt px-1.5 py-0.5 text-[11px] text-primary-deep">
                  ×{groupedItems.get(activeInspectedItemId) ?? 1}
                </span>
                {inspectedDisabledReason && (
                  <span role="status" className="truncate text-[11px] font-medium text-danger">
                    · {inspectedDisabledReason}
                  </span>
                )}
              </div>
              <p className="mt-0.5 line-clamp-2 text-caption leading-snug text-ink-secondary">
                {inspectedItemDef.description}
              </p>
            </div>
          </div>
          <CloseButton
            size="sm"
            ariaLabel="收起道具说明"
            onClick={() => setInspected(null)}
          />
        </div>
      ) : inspectedRelicDef && activeInspectedRelicId ? (
        <div aria-label="遗物完整说明" className="flex items-start justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-relic-soft">
              <AtlasIcon id={getRelicIconId(activeInspectedRelicId)} size={20} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-label font-semibold text-relic">
                {inspectedRelicDef.name}
              </div>
              <p className="mt-0.5 line-clamp-2 text-caption leading-snug text-ink-secondary">
                {inspectedRelicDef.description}
              </p>
            </div>
          </div>
          <CloseButton
            size="sm"
            ariaLabel="收起遗物说明"
            onClick={() => setInspected(null)}
          />
        </div>
      ) : (
        <p className="text-center text-caption text-ink-muted">
          点击任意道具或遗物查看完整说明
        </p>
      )}
    </div>
  );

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
      footer={footerContent}
      onClose={closeDrawer}
    >
      {/* 极简战术道具紧凑列表：图标 · 名称（点击在底部条查看完整说明） | ×数量 | 使用 */}
      <section>
        {itemEntries.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border-hairline bg-surface-cloud/55 px-4 py-6 text-center">
            <AtlasIcon id="tile_supply" size={26} className="opacity-70" />
            <p className="text-caption text-ink-muted">行囊暂无道具</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {itemEntries.map(([itemId, count]) => {
              const def = ITEM_DEFINITIONS[itemId];
              const usability = evaluateItemUsability(gameState, localPlayerId, itemId, config);
              const isInspected = activeInspectedItemId === itemId;
              const isPassive = itemId === 'buyout_coupon';

              return (
                <div
                  key={itemId}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 shadow-(--shadow-tile) transition-colors ${
                    isInspected
                      ? 'border-primary/80 bg-surface-parchment/90 ring-2 ring-primary/30'
                      : 'border-border-hairline/90 bg-surface-cloud/95 hover:border-border-bronze/80'
                  }`}
                >
                  {/* 左侧：点击在底部条查看完整说明 */}
                  <button
                    type="button"
                    aria-expanded={isInspected}
                    onClick={() => {
                      setPickingRemoteDice(false);
                      setInspected((prev) =>
                        prev?.kind === 'item' && prev.id === itemId
                          ? null
                          : { kind: 'item', id: itemId },
                      );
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
                        setPickingRemoteDice(false);
                        setInspected({ kind: 'item', id: itemId });
                        return;
                      }
                      handleUseItem(itemId);
                    }}
                    className={`atlas-focus-ring min-h-[34px] shrink-0 cursor-pointer rounded-lg border px-3 text-caption font-semibold transition-colors ${
                      isPassive
                        ? 'border-border-hairline bg-surface-parchment text-ink-secondary hover:bg-surface-parchment-alt'
                        : 'border-border-bronze bg-primary text-ink-primary enabled:hover:bg-primary-hover disabled:cursor-not-allowed disabled:border-border-hairline disabled:bg-surface-parchment-deep disabled:text-ink-muted disabled:opacity-45'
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
      <section className="mt-3 border-t border-border-hairline/70 pt-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-caption font-semibold text-ink-secondary">
            永久遗物（
            <span className="font-numeric text-relic">
              {human.relics.length}/{TOTAL_RELIC_COUNT}
            </span>
            ）
          </h3>
        </div>

        {human.relics.length === 0 ? (
          <p className="mt-1.5 text-caption text-ink-muted">尚未获得永久遗物</p>
        ) : (
          <div className="atlas-scrollbar mt-2 flex flex-nowrap gap-1.5 overflow-x-auto pb-1">
            {human.relics.map((relicId) => {
              const relic = RELIC_DEFINITIONS[relicId];
              const isSelected = activeInspectedRelicId === relicId;
              return (
                <button
                  key={relicId}
                  type="button"
                  onClick={() => {
                    setPickingRemoteDice(false);
                    setInspected((prev) =>
                      prev?.kind === 'relic' && prev.id === relicId
                        ? null
                        : { kind: 'relic', id: relicId },
                    );
                  }}
                  className={`atlas-focus-ring inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-caption transition-colors ${
                    isSelected
                      ? 'border-relic bg-relic-soft text-relic ring-1 ring-relic/40'
                      : 'border-border-hairline bg-surface-cloud text-ink-primary hover:border-relic/60'
                  }`}
                >
                  <AtlasIcon id={getRelicIconId(relicId)} size={16} />
                  <span className="font-medium">{relic.name}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </DrawerShell>
  );
}
