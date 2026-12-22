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

  const [pickingRemoteDice, setPickingRemoteDice] = useState(false);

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
      setPickingRemoteDice(true);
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

  const handleConfirmRemoteDice = (step: number) => {
    setPickingRemoteDice(false);
    closeDrawer();
    dispatch({
      type: 'USE_ITEM',
      actorId: 'human',
      itemId: 'remote_dice',
      diceValue: step,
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
      {/* 遥控骰点选浮卡：仅在点击遥控骰「使用」后出现，平时所有道具外观 100% 统一 */}
      {pickingRemoteDice && (
        <section
          aria-label="选择遥控骰步数"
          className="mb-3 rounded-xl border-2 border-primary bg-surface-cloud p-3 shadow-(--shadow-tile)"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AtlasIcon id="item_remote_dice" size={20} />
              <div>
                <div className="text-label text-ink-primary">选择遥控骰步数</div>
                <div className="text-caption text-ink-secondary">点选点数即刻前进对应步数</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPickingRemoteDice(false)}
              className="atlas-focus-ring min-h-[36px] cursor-pointer rounded-lg border border-border-hairline bg-surface-parchment px-3 text-caption text-ink-secondary hover:text-ink-primary"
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
                className="atlas-focus-ring font-numeric-hud min-h-[44px] cursor-pointer rounded-lg border border-border-bronze bg-primary text-ink-primary shadow-(--shadow-tile) transition-colors hover:bg-primary-hover"
              >
                {step}
              </button>
            ))}
          </div>
        </section>
      )}

      <section>
        <h3 className="text-label text-ink-secondary">战术道具</h3>
        {itemEntries.length === 0 ? (
          <p className="mt-2 rounded-lg border border-border-hairline bg-surface-cloud px-3 py-4 text-center text-caption text-ink-muted">
            行囊空空如也——去遗迹补给、奇遇裂隙或浮空黑市走私摊收集道具吧。
          </p>
        ) : (
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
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
                  className="flex flex-col justify-between gap-2 rounded-xl border border-border-hairline bg-surface-cloud p-2.5 sm:p-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <AtlasIcon id={getItemIconId(itemId)} size={20} className="shrink-0" />
                        <span className="truncate text-label text-ink-primary">{def.name}</span>
                      </div>
                      <span className="font-numeric-badge shrink-0 rounded bg-surface-parchment-alt px-1.5 py-0.5 text-[11px] text-primary-deep">
                        ×{count}
                      </span>
                    </div>
                    <p className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-ink-secondary sm:text-caption">
                      {def.description}
                    </p>
                    {disabledReason && (
                      <p role="status" className="mt-1 text-[11px] leading-tight text-danger">
                        {disabledReason}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={!usability.usable}
                    onClick={() => handleUseItem(itemId)}
                    className="atlas-focus-ring min-h-[38px] w-full cursor-pointer rounded-lg border border-border-bronze bg-primary px-2.5 text-caption font-semibold text-ink-primary enabled:hover:bg-primary-hover disabled:cursor-not-allowed disabled:border-border-hairline disabled:bg-surface-parchment-deep disabled:text-ink-muted sm:min-h-[40px] sm:text-label"
                  >
                    {itemId === 'buyout_coupon'
                      ? '强买生效'
                      : usability.requiresTargeting
                        ? '选择目标'
                        : '使用'}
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
