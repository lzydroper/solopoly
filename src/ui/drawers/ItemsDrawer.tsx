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
import type { ItemId } from '../../types/ids.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { DrawerShell } from './DrawerShell.tsx';

const DICE_OPTIONS = [1, 2, 3, 4, 5, 6] as const;

export function ItemsDrawer() {
  const config = useGameStore((state) => state.config);
  const gameState = useGameStore((state) => state.gameState);
  const dispatch = useGameStore((state) => state.dispatchCommand);
  const closeDrawer = useUiStore((state) => state.closeDrawer);
  const enterTargeting = useUiStore((state) => state.enterTargeting);

  const [remoteDiceStep, setRemoteDiceStep] = useState<number>(3);

  const human = gameState.players.human;
  if (!human) return null;

  const groupedItems = new Map<ItemId, number>();
  for (const itemId of human.items) {
    groupedItems.set(itemId, (groupedItems.get(itemId) ?? 0) + 1);
  }
  const itemEntries = [...groupedItems.entries()];

  const handleUseItem = (itemId: ItemId) => {
    const usability = evaluateItemUsability(gameState, 'human', itemId, config);
    if (!usability.usable) {
      return;
    }
    if (usability.requiresTargeting) {
      const preview = computeTargetPreview(gameState, 'human', itemId, config);
      enterTargeting({
        itemId,
        preview,
        bridgeOptions: usability.bridgeOptions,
      });
      return;
    }
    if (itemId === 'remote_dice') {
      closeDrawer();
      dispatch({
        type: 'USE_ITEM',
        actorId: 'human',
        itemId: 'remote_dice',
        diceValue: remoteDiceStep,
      });
      return;
    }
    if (itemId === 'double_dice' || itemId === 'terraform_scroll') {
      closeDrawer();
    }
    dispatch({
      type: 'USE_ITEM',
      actorId: 'human',
      itemId,
    });
  };

  return (
    <DrawerShell
      ariaLabel={APP_COPY.itemsDrawerTitle}
      title={APP_COPY.itemsDrawerTitle}
      badges={
        <>
          <span className="font-numeric-badge rounded-full border border-border-bronze bg-surface-cloud px-2.5 py-0.5 text-caption text-ink-primary">
            {formatTemplate(APP_COPY.itemsBagCount, {
              count: human.items.length,
              limit: MAX_INVENTORY_SIZE,
            })}
          </span>
          <span className="font-numeric-badge inline-flex items-center gap-1 rounded-full border border-border-hairline bg-surface-cloud px-2.5 py-0.5 text-caption text-ink-secondary">
            <AtlasIcon id="badge_shield" size={14} />
            护盾 {human.shieldStacks}/{MAX_SHIELD_STACKS}
          </span>
        </>
      }
      subtitle="纯探索获取、无使用冷却；空间布防类仅作用于当前脚下地块。"
      onClose={closeDrawer}
    >
      <section>
        <h3 className="text-label text-ink-secondary">战术道具</h3>
        {itemEntries.length === 0 ? (
          <p className="mt-2 rounded-lg border border-border-hairline bg-surface-cloud px-3 py-4 text-center text-caption text-ink-muted">
            行囊空空如也——去遗迹补给、奇遇裂隙或浮空黑市走私摊收集道具吧。
          </p>
        ) : (
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {itemEntries.map(([itemId, count]) => {
              const def = ITEM_DEFINITIONS[itemId];
              const usability = evaluateItemUsability(gameState, 'human', itemId, config);
              const disabledReason =
                !usability.usable && usability.reasonCode
                  ? formatTemplate(
                      ERROR_MESSAGE_TEMPLATES[usability.reasonCode],
                      usability.reasonParams,
                    )
                  : '';

              return (
                <div
                  key={itemId}
                  className="flex flex-col justify-between gap-2 rounded-lg border border-border-hairline bg-surface-cloud p-3"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-title text-ink-primary">
                        <AtlasIcon id={getItemIconId(itemId)} size={22} />
                        {def.name}
                      </span>
                      <span className="font-numeric-badge rounded bg-surface-parchment-alt px-2 py-0.5 text-caption text-primary-deep">
                        ×{count}
                      </span>
                    </div>
                    <p className="mt-1 text-caption text-ink-secondary">{def.description}</p>
                    {disabledReason && (
                      <p role="status" className="mt-1 text-caption text-danger">
                        {disabledReason}
                      </p>
                    )}
                  </div>

                  {itemId === 'remote_dice' && (
                    <div className="flex items-center gap-2">
                      {DICE_OPTIONS.map((step) => (
                        <button
                          key={step}
                          type="button"
                          onClick={() => setRemoteDiceStep(step)}
                          aria-pressed={remoteDiceStep === step}
                          className={`atlas-focus-ring font-numeric-badge min-h-[44px] flex-1 cursor-pointer rounded border text-caption ${
                            remoteDiceStep === step
                              ? 'border-border-bronze bg-primary text-ink-primary'
                              : 'border-border-hairline bg-surface-parchment text-ink-secondary hover:bg-surface-parchment-alt'
                          }`}
                        >
                          {step}
                        </button>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={!usability.usable}
                    onClick={() => handleUseItem(itemId)}
                    className="atlas-focus-ring min-h-[44px] w-full cursor-pointer rounded-md border border-border-bronze bg-primary px-3 text-label text-ink-primary enabled:hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-parchment-deep disabled:text-ink-muted"
                  >
                    {itemId === 'buyout_coupon'
                      ? '强买时自动生效'
                      : usability.requiresTargeting
                        ? '选择地图目标'
                        : itemId === 'remote_dice'
                          ? `指定前进 ${remoteDiceStep} 步`
                          : '立即施放'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="mt-4 border-t border-border-hairline pt-3">
        <h3 className="text-label text-ink-secondary">
          永久遗物（
          <span className="tabular-nums">
            {human.relics.length}/{TOTAL_RELIC_COUNT}
          </span>
          ）
        </h3>
        {human.relics.length === 0 ? (
          <p className="mt-1 text-caption text-ink-muted">尚未获得永久遗物。</p>
        ) : (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {human.relics.map((relicId) => {
              const relic = RELIC_DEFINITIONS[relicId];
              return (
                <span
                  key={relicId}
                  title={relic.description}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border-bronze bg-surface-cloud px-2.5 py-1 text-caption text-relic"
                >
                  <AtlasIcon id={getRelicIconId(relicId)} size={16} />
                  {relic.name}
                </span>
              );
            })}
          </div>
        )}
      </section>
    </DrawerShell>
  );
}
