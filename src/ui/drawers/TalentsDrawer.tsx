import { Fragment, useState } from 'react';
import { APP_COPY } from '../../config/copyTemplates.ts';
import { TOTAL_RELIC_COUNT } from '../../config/constants.ts';
import {
  BOUNTY_DEFINITIONS,
  BOUNTY_ORDER,
  TALENT_BRANCH_NAMES,
  TALENT_BRANCH_ORDER,
  TALENT_DEFINITIONS,
  type TalentDefinition,
} from '../../config/entities.ts';
import { evaluateTalentUnlock, getActiveBountyId } from '../../engine/progression.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import type { TalentId } from '../../types/ids.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { SegmentedControl } from '../primitives/SegmentedControl.tsx';
import { DrawerShell } from './DrawerShell.tsx';

type TalentsSubTab = 'tree' | 'bounties';

const TALENT_TIERS = [1, 2, 3] as const;

export function TalentsDrawer() {
  const gameState = useGameStore((state) => state.gameState);
  const localPlayerId = useGameStore((state) => state.localPlayerId);
  const dispatch = useGameStore((state) => state.dispatchCommand);
  const closeDrawer = useUiStore((state) => state.closeDrawer);

  const [subTab, setSubTab] = useState<TalentsSubTab>('tree');
  const [mobileBranchIdx, setMobileBranchIdx] = useState(0);

  const human = gameState.players[localPlayerId];
  if (!human) return null;

  const activeBountyId = getActiveBountyId(gameState, localPlayerId);
  const allBountiesDone = human.completedBounties.length >= BOUNTY_ORDER.length;

  const allTalents = (Object.keys(TALENT_DEFINITIONS) as TalentId[]).map(
    (id) => TALENT_DEFINITIONS[id],
  );

  const getTalentByBranchAndTier = (
    branchId: (typeof TALENT_BRANCH_ORDER)[number],
    tier: 1 | 2 | 3,
  ): TalentDefinition | undefined =>
    allTalents.find((t) => t.branch === branchId && t.tier === tier);

  const renderTalentCard = (talent: TalentDefinition) => {
    const unlocked = human.talents.includes(talent.id);
    const check = evaluateTalentUnlock(gameState, localPlayerId, talent.id);
    const disabledReason = (() => {
      if (unlocked || check.canUnlock) return '';
      if (check.reasonCode === 'TALENT_PREREQUISITE_MISSING') return '需前置天赋';
      if (check.reasonCode === 'INSUFFICIENT_RELICS') {
        return `需 ${check.reasonParams?.required ?? talent.requiredRelics} 件遗物`;
      }
      if (check.reasonCode === 'INSUFFICIENT_CRYSTAL') return '秘晶不足';
      return '暂不可解锁';
    })();

    return (
      <div
        className={`flex h-full flex-col justify-between gap-1 rounded-xl border px-2.5 py-1.5 transition-colors ${
          unlocked
            ? 'border-primary/80 bg-surface-parchment shadow-(--shadow-tile)'
            : check.canUnlock
              ? 'border-border-bronze bg-surface-cloud'
              : 'border-border-hairline/75 bg-surface-cloud/85'
        }`}
      >
        <div>
          <div className="flex items-center justify-between gap-1.5">
            <span className="truncate text-caption font-semibold text-ink-primary">
              T{talent.tier} · {talent.name}
            </span>
            <span className="font-numeric-badge shrink-0 rounded bg-surface-parchment/85 px-1.5 py-0.5 text-[10px] text-crystal">
              {talent.crystalCost} 秘晶
              {talent.requiredRelics > 0 ? ` · ${talent.requiredRelics} 遗物` : ''}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] leading-snug text-ink-secondary">
            {talent.description}
          </p>
        </div>

        {unlocked ? (
          <span className="inline-flex w-fit items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-semibold text-success">
            已解锁
          </span>
        ) : (
          <button
            type="button"
            disabled={!check.canUnlock}
            onClick={() =>
              dispatch({
                type: 'UNLOCK_TALENT',
                actorId: localPlayerId,
                talentId: talent.id,
              })
            }
            className="atlas-focus-ring min-h-[28px] w-full cursor-pointer rounded-lg border border-border-bronze bg-primary px-2 text-[11px] font-semibold text-ink-primary transition-colors enabled:hover:bg-primary-hover disabled:cursor-not-allowed disabled:border-border-hairline disabled:bg-surface-parchment-deep disabled:text-ink-muted disabled:opacity-45"
          >
            {check.canUnlock
              ? `消耗 ${talent.crystalCost} 秘晶解锁`
              : disabledReason || `需 ${talent.crystalCost} 秘晶`}
          </button>
        )}
      </div>
    );
  };

  const renderConnectorArrow = (unlocked: boolean) => (
    <div aria-hidden="true" className="flex flex-col items-center justify-center py-0.5">
      <span className={`h-1.5 w-0.5 ${unlocked ? 'bg-primary-deep' : 'bg-border-bronze/60'}`} />
      <span
        className={`h-0 w-0 border-x-[3.5px] border-t-[4px] border-x-transparent ${
          unlocked ? 'border-t-primary-deep' : 'border-t-border-bronze/60'
        }`}
      />
    </div>
  );

  const mobileBranchId = TALENT_BRANCH_ORDER[mobileBranchIdx] ?? TALENT_BRANCH_ORDER[0]!;

  return (
    <DrawerShell
      ariaLabel={APP_COPY.talentsDrawerTitle}
      title={APP_COPY.talentsDrawerTitle}
      badges={
        <>
          <span className="font-numeric-badge inline-flex items-center gap-1 text-caption text-crystal">
            <AtlasIcon id="badge_crystal" size={13} />
            秘晶 {human.crystal}
          </span>
          <span aria-hidden="true" className="h-3 w-px bg-border-hairline" />
          <span className="font-numeric-badge text-caption text-relic">
            遗物 {human.relics.length}/{TOTAL_RELIC_COUNT}
          </span>
          <span aria-hidden="true" className="h-3 w-px bg-border-hairline" />
          <span className="font-numeric-badge text-caption text-primary-deep">
            {gameState.options.bountiesEnabled === false
              ? '悬赏 已关闭'
              : `悬赏 ${human.completedBounties.length}/${BOUNTY_ORDER.length}`}
          </span>
        </>
      }
      onClose={closeDrawer}
    >
      {/* 顶部子视图切换：领主天赋 vs 5 环悬赏 */}
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <SegmentedControl
          ariaLabel="天赋与悬赏切换"
          size="sm"
          value={subTab}
          onChange={setSubTab}
          options={[
            { value: 'tree', label: '领主天赋', countText: `${human.talents.length}/9` },
            {
              value: 'bounties',
              label: '5 环悬赏',
              countText:
                gameState.options.bountiesEnabled === false
                  ? '已关闭'
                  : `${human.completedBounties.length}/${BOUNTY_ORDER.length}`,
            },
          ]}
        />
        {gameState.options.bountiesEnabled !== false && allBountiesDone && (
          <span className="rounded-full bg-success-soft px-2.5 py-0.5 text-[11px] font-semibold text-success">
            悬赏全达成
          </span>
        )}
      </div>

      {subTab === 'tree' ? (
        <section>
          {/* 移动端：3 大流派横向分段切换 */}
          <div className="mb-2.5 md:hidden">
            <SegmentedControl
              ariaLabel="天赋流派切换"
              size="sm"
              fullWidth
              value={mobileBranchId}
              onChange={(branchId) => {
                const idx = TALENT_BRANCH_ORDER.indexOf(branchId);
                if (idx >= 0) setMobileBranchIdx(idx);
              }}
              options={TALENT_BRANCH_ORDER.map((branchId) => ({
                value: branchId,
                label: TALENT_BRANCH_NAMES[branchId],
              }))}
            />
          </div>
          <div className="flex flex-col md:hidden">
            {TALENT_TIERS.map((tier, idx) => {
              const talent = getTalentByBranchAndTier(mobileBranchId, tier);
              if (!talent) return null;
              return (
                <Fragment key={talent.id}>
                  {idx > 0 && renderConnectorArrow(human.talents.includes(talent.id))}
                  {renderTalentCard(talent)}
                </Fragment>
              );
            })}
          </div>

          {/* 桌面端：单一 CSS Grid 按「阶位行」矩阵排布，在 520px 抽屉内一屏看全 3 阶零滚动 */}
          <div className="hidden grid-cols-3 gap-x-2.5 md:grid">
            {/* Row 1: 3 个流派标题 */}
            {TALENT_BRANCH_ORDER.map((branchId) => (
              <div
                key={`header-${branchId}`}
                className="mb-1.5 rounded-lg bg-surface-cloud/75 py-1 text-center text-caption font-bold text-primary-deep"
              >
                {TALENT_BRANCH_NAMES[branchId]}
              </div>
            ))}

            {/* Row 2..6: 按 T1 → 箭头 → T2 → 箭头 → T3 逐行铺开 */}
            {TALENT_TIERS.map((tier, tierIdx) => (
              <Fragment key={`tier-row-${tier}`}>
                {tierIdx > 0 &&
                  TALENT_BRANCH_ORDER.map((branchId) => {
                    const talent = getTalentByBranchAndTier(branchId, tier);
                    const unlocked = talent ? human.talents.includes(talent.id) : false;
                    return (
                      <div key={`arrow-${branchId}-${tier}`}>{renderConnectorArrow(unlocked)}</div>
                    );
                  })}
                {TALENT_BRANCH_ORDER.map((branchId) => {
                  const talent = getTalentByBranchAndTier(branchId, tier);
                  if (!talent) return <div key={`empty-${branchId}-${tier}`} />;
                  return (
                    <div key={talent.id} className="h-full">
                      {renderTalentCard(talent)}
                    </div>
                  );
                })}
              </Fragment>
            ))}
          </div>
        </section>
      ) : gameState.options.bountiesEnabled === false ? (
        <section className="rounded-xl border border-border-hairline bg-surface-cloud/85 p-5 text-center">
          <p className="text-label font-semibold text-ink-primary">本房已关闭 5 环悬赏</p>
          <p className="mt-1.5 text-caption text-ink-secondary">
            本局不触发阶段悬赏奖励，可专注于领主天赋与领地扩张。
          </p>
        </section>
      ) : (
        <section className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {BOUNTY_ORDER.map((bountyId) => {
            const def = BOUNTY_DEFINITIONS[bountyId];
            const completed = human.completedBounties.includes(bountyId);
            const isCurrent = activeBountyId === bountyId;
            return (
              <div
                key={bountyId}
                className={`rounded-xl border p-3 transition-colors ${
                  completed
                    ? 'border-success/50 bg-surface-parchment'
                    : isCurrent
                      ? 'border-primary bg-surface-cloud shadow-(--shadow-tile)'
                      : 'border-border-hairline/75 bg-surface-cloud/55 opacity-75'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-label text-ink-primary">
                    第 {def.order} 环 · {def.name}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      completed
                        ? 'bg-success-soft text-success'
                        : isCurrent
                          ? 'bg-primary/25 text-primary-deep'
                          : 'bg-surface-parchment-alt text-ink-muted'
                    }`}
                  >
                    {completed ? '已完成' : isCurrent ? '进行中' : '待解锁'}
                  </span>
                </div>
                <p className="mt-1.5 text-caption text-ink-secondary">{def.requirementText}</p>
                <p className="mt-1 text-caption font-medium text-relic">奖励：{def.rewardText}</p>
              </div>
            );
          })}
        </section>
      )}
    </DrawerShell>
  );
}
