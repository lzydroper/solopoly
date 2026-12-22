import {
  APP_COPY,
  ERROR_MESSAGE_TEMPLATES,
  formatTemplate,
} from '../../config/copyTemplates.ts';
import { TOTAL_RELIC_COUNT } from '../../config/constants.ts';
import {
  BOUNTY_DEFINITIONS,
  BOUNTY_ORDER,
  TALENT_BRANCH_NAMES,
  TALENT_BRANCH_ORDER,
  TALENT_DEFINITIONS,
} from '../../config/entities.ts';
import { evaluateTalentUnlock, getActiveBountyId } from '../../engine/progression.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import type { TalentId } from '../../types/ids.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { DrawerShell } from './DrawerShell.tsx';

export function TalentsDrawer() {
  const gameState = useGameStore((state) => state.gameState);
  const dispatch = useGameStore((state) => state.dispatchCommand);
  const closeDrawer = useUiStore((state) => state.closeDrawer);

  const human = gameState.players.human;
  if (!human) return null;

  const activeBountyId = getActiveBountyId(gameState, 'human');
  const allBountiesDone = human.completedBounties.length >= BOUNTY_ORDER.length;
  const tierRuleSummary = ([1, 2, 3] as const)
    .map((tier) => {
      const sample = Object.values(TALENT_DEFINITIONS).find((t) => t.tier === tier);
      if (!sample) return '';
      const relicPart = sample.requiredRelics > 0 ? ` + 持有 ≥${sample.requiredRelics} 遗物` : '';
      return `${tier} 阶 ${sample.crystalCost} 秘晶${relicPart}`;
    })
    .filter(Boolean)
    .join(' · ');

  return (
    <DrawerShell
      ariaLabel={APP_COPY.talentsDrawerTitle}
      title={APP_COPY.talentsDrawerTitle}
      tall
      badges={
        <span className="font-numeric-badge inline-flex items-center gap-1.5 rounded-full border border-border-bronze bg-surface-cloud px-2.5 py-0.5 text-caption text-ink-primary">
          <AtlasIcon id="badge_crystal" size={14} />
          <span>{human.crystal}</span>
          <span>·</span>
          <span>遗物 {human.relics.length}/{TOTAL_RELIC_COUNT}</span>
        </span>
      }
      subtitle={`${tierRuleSummary}（遗物仅校验不消耗）。`}
      onClose={closeDrawer}
    >
      {/* 3×3 领主进化天赋树 */}
      <section>
        <h3 className="text-label text-ink-secondary">3×3 领主进化天赋树</h3>
        <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-3">
          {TALENT_BRANCH_ORDER.map((branchId) => {
            const branchTalents = (Object.keys(TALENT_DEFINITIONS) as TalentId[])
              .map((id) => TALENT_DEFINITIONS[id])
              .filter((t) => t.branch === branchId)
              .sort((a, b) => a.tier - b.tier);

            return (
              <div
                key={branchId}
                className="flex flex-col gap-2 rounded-lg border border-border-hairline bg-surface-cloud p-2.5"
              >
                <div className="mb-1 text-center text-title font-bold text-primary-deep">
                  {TALENT_BRANCH_NAMES[branchId]}
                </div>
                {branchTalents.map((talent, tierIdx) => {
                  const unlocked = human.talents.includes(talent.id);
                  const check = evaluateTalentUnlock(gameState, 'human', talent.id);
                  const disabledReason =
                    !unlocked && !check.canUnlock && check.reasonCode
                      ? formatTemplate(
                          ERROR_MESSAGE_TEMPLATES[check.reasonCode],
                          check.reasonParams,
                        )
                      : '';

                  return (
                    <div key={talent.id} className="flex flex-col">
                      {tierIdx > 0 && (
                        <div aria-hidden="true" className="my-0.5 flex flex-col items-center">
                          <span
                            className={`h-2 w-0.5 ${
                              unlocked ? 'bg-primary-deep' : 'bg-border-bronze/70'
                            }`}
                          />
                          <span
                            className={`h-0 w-0 border-x-[4px] border-t-[5px] border-x-transparent ${
                              unlocked ? 'border-t-primary-deep' : 'border-t-border-bronze/70'
                            }`}
                          />
                        </div>
                      )}
                      <div
                        className={`flex min-h-[132px] flex-col justify-between gap-1.5 rounded-md border px-2.5 py-2 ${
                          unlocked
                            ? 'border-border-bronze bg-surface-parchment'
                            : 'border-border-hairline bg-surface-parchment-alt/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate text-label text-ink-primary">
                            T{talent.tier} · {talent.name}
                          </span>
                          <span className="font-numeric-badge shrink-0 text-[11px] text-ink-secondary">
                            {talent.crystalCost}晶
                            {talent.requiredRelics > 0 ? `/${talent.requiredRelics}遗物` : ''}
                          </span>
                        </div>
                        <p className="line-clamp-2 text-[11px] leading-snug text-ink-secondary">
                          {talent.description}
                        </p>
                        {unlocked ? (
                          <span className="inline-flex w-fit rounded bg-primary/25 px-2 py-0.5 text-[11px] font-semibold text-primary-deep">
                            已解锁
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={!check.canUnlock}
                            title={disabledReason || undefined}
                            onClick={() =>
                              dispatch({
                                type: 'UNLOCK_TALENT',
                                actorId: 'human',
                                talentId: talent.id,
                              })
                            }
                            className="atlas-focus-ring min-h-[44px] w-full cursor-pointer rounded border border-border-bronze bg-primary px-2 text-caption font-semibold text-ink-primary enabled:hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-parchment-deep disabled:text-ink-muted"
                          >
                            {check.canUnlock
                              ? `消耗 ${talent.crystalCost} 秘晶解锁`
                              : disabledReason || `需 ${talent.crystalCost} 秘晶`}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </section>

      {/* 5 环阶段悬赏任务链 */}
      <section className="mt-4 border-t border-border-hairline pt-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-label text-ink-secondary">
            阶段悬赏任务链（
            <span className="tabular-nums">
              {human.completedBounties.length}/{BOUNTY_ORDER.length}
            </span>
            ）
          </h3>
          {allBountiesDone && (
            <span className="rounded-full border border-border-bronze bg-primary px-2.5 py-0.5 text-caption font-semibold text-ink-primary">
              悬赏全达成
            </span>
          )}
        </div>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {BOUNTY_ORDER.map((bountyId) => {
            const def = BOUNTY_DEFINITIONS[bountyId];
            const completed = human.completedBounties.includes(bountyId);
            const isCurrent = activeBountyId === bountyId;
            return (
              <div
                key={bountyId}
                className={`rounded-lg border p-2.5 ${
                  completed
                    ? 'border-border-bronze bg-surface-parchment'
                    : isCurrent
                      ? 'border-primary bg-surface-cloud'
                      : 'border-border-hairline bg-surface-cloud/60 opacity-75'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-label text-ink-primary">
                    第 {def.order} 环 · {def.name}
                  </span>
                  <span className="text-caption font-semibold text-primary-deep">
                    {completed ? '已完成' : isCurrent ? '进行中' : '待解锁'}
                  </span>
                </div>
                <p className="mt-1 text-caption text-ink-secondary">{def.requirementText}</p>
                <p className="mt-0.5 text-caption text-relic">奖励：{def.rewardText}</p>
              </div>
            );
          })}
        </div>
      </section>
    </DrawerShell>
  );
}
