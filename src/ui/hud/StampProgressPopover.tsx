import { commission, commissionEnd, contest, hasVoyageRules, huntedLeader, tideNodes, tideSchedule } from '../../engine/voyage.ts';
import { useMemo } from 'react';
import { getStampIconId } from '../../assets/svg/index.ts';
import { MAX_STAMPS } from '../../config/constants.ts';
import { ISLAND_DEFINITIONS, OUTER_ISLAND_IDS } from '../../config/entities.ts';
import {
  COMMISSION_COST, COMMISSION_CRYSTAL, COMMISSION_TIMBER, DEFAULT_COMMISSION,
  CONTEST_PERIOD, CONTEST_REWARD, HUNT_REWARD, VOYAGE_NAMES, type CommissionChoice,
} from '../../config/voyage.ts';
import { canPerformSideAction } from '../../engine/state.ts';
import { SegmentedControl } from '../primitives/SegmentedControl.tsx';
import { previewPlayerHarborSettlement } from '../../engine/settlement.ts';
import { plotCourse } from '../../renderer/routePlan.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import type { NodeId } from '../../types/ids.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { CloseButton } from '../primitives/CloseButton.tsx';

interface StampProgressPopoverProps {
  readonly onFocusNode: (nodeId: NodeId) => void;
}

/**
 * 区域印章快览浮层（挂于左上角资源浮岛正下方，z-40）：
 * - 一览 5 座外岛检查点的已盖章 / 未盖章状态，点击任意检查点平滑移镜定位
 * - 实时预估当前携印章回起锚港清算的收益，支持一键定位起锚港
 */
export function StampProgressPopover({ onFocusNode }: StampProgressPopoverProps) {
  const config = useGameStore((s) => s.config);
  const gameState = useGameStore((s) => s.gameState);
  const localPlayerId = useGameStore((s) => s.localPlayerId);
  const closePopover = useUiStore((s) => s.closePopover);

  const busy = useGameStore(s => s.isPlaybackBusy);
  const dispatch = useGameStore(s => s.dispatchCommand);
  const human = gameState.players[localPlayerId];
  const canChoose = !busy && gameState.pendingInteraction === null && canPerformSideAction(gameState, localPlayerId);

  const checkpointRows = useMemo(() => {
    const byIsland = new Map<string, { nodeId: NodeId; name: string }>();
    for (const node of config.map.nodes) {
      if (node.terrain === 'checkpoint') {
        byIsland.set(node.islandId, { nodeId: node.id, name: node.name });
      }
    }
    return OUTER_ISLAND_IDS.map((islandId) => {
      const cp = byIsland.get(islandId);
      const stamped = human?.stamps.includes(islandId) ?? false;
      return {
        islandId,
        islandName: ISLAND_DEFINITIONS[islandId].name,
        checkpointNodeId: cp?.nodeId ?? null,
        checkpointName: cp?.name ?? '检查点',
        stamped,
      };
    });
  }, [config.map.nodes, human?.stamps]);

  const harborNodeId = useMemo(
    () => config.map.nodes.find((n) => n.terrain === 'start')?.id ?? null,
    [config.map.nodes],
  );

  const course = harborNodeId && plotCourse(config, gameState, localPlayerId, harborNodeId);
  const settlementPreview = useMemo(
    () => previewPlayerHarborSettlement(gameState, localPlayerId, config),
    [config, gameState, localPlayerId],
  );

  if (!human) return null;

  const target = hasVoyageRules(gameState) && contest(config.map, gameState.turn);
  const order = commission(gameState.turn, gameState.options.voyage);
  const orderEnd = commissionEnd(gameState.turn, gameState.options.voyage);
  const contestEnd = Math.ceil(gameState.turn / CONTEST_PERIOD) * CONTEST_PERIOD;
  const hunt = huntedLeader(gameState);
  const schedule = tideSchedule(gameState.turn, gameState.options.voyage);
  const tide = schedule && tideNodes(config.map, schedule.index);
  const stampCount = human.stamps.length;

  return (
    <section
      role="dialog"
      data-popover-root="true"
      aria-label="区域印章"
      className="atlas-glass-panel atlas-animate-popover pointer-events-auto fixed left-[calc(var(--safe-left,0px)+0.75rem)] top-[calc(var(--safe-top,0px)+3.85rem)] z-40 flex max-h-[calc(100dvh-5.5rem)] w-[min(340px,calc(100vw-var(--safe-left,0px)-1.5rem))] flex-col overflow-hidden rounded-xl border [contain:layout_paint]"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border-hairline/75 px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <AtlasIcon id="tile_checkpoint" size={16} />
            <h2 className="text-title text-ink-primary">
              区域印章 · <span className="font-numeric-badge">{stampCount}/{MAX_STAMPS}</span>
            </h2>
          </div>
          <p className="text-caption text-ink-secondary">
            {course ? `步行回港最短 ${course.length - 1} 步` : '暂无回港航线'} · 点击检查点定位
          </p>
        </div>
        <CloseButton ariaLabel="关闭区域印章" onClick={closePopover} />
      </div>

      <div className="atlas-scrollbar min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
        {hasVoyageRules(gameState) && (
          <section className="space-y-1.5 rounded-xl border border-primary p-2 text-caption text-ink-primary">
            <div className="flex justify-between font-bold text-primary-deep">
              <span>{VOYAGE_NAMES[gameState.options.voyage!]} · 港口委托</span>
              <span>至第 {orderEnd} 轮</span>
            </div>
            <div className="flex gap-2">
              {order.map(id => (
                <span key={id} className="flex min-w-0 items-center gap-1">
                  <AtlasIcon id={getStampIconId(id)} size={17} />
                  <span className="truncate">{ISLAND_DEFINITIONS[id].name}</span>
                  {human.stamps.includes(id) && <AtlasIcon id="badge_checked" size={14} />}
                </span>
              ))}
            </div>
            <p>只携这两章回港，可从收益中拿出 {COMMISSION_COST} 金币兑换物资。</p>
            <SegmentedControl<CommissionChoice>
              ariaLabel="委托奖励" role="radiogroup" fullWidth size="sm"
              disabled={!canChoose} value={human.commissionReward ?? DEFAULT_COMMISSION}
              onChange={reward => dispatch({ type: 'SET_COMMISSION_REWARD', actorId: localPlayerId, reward })}
              options={[
                { value: 'cash', label: '留金币' },
                { value: 'timber', label: COMMISSION_TIMBER + ' 建材' },
                { value: 'crystal', label: COMMISSION_CRYSTAL + ' 秘晶' },
              ]}
            />
            <p className="text-[11px] text-ink-secondary">{canChoose ? '选择会保留到下次更改' : '在你的回合掷骰前或结算后更改'}
              {settlementPreview.commission && ' · 已计入回港预估'}</p>
            {target && (
              <button type="button" className="atlas-focus-ring min-h-11 w-full cursor-pointer rounded-xl bg-surface-cloud text-primary-deep"
                onClick={() => { useUiStore.getState().setDestination(target.id); onFocusNode(target.id); closePopover(); }}>
                争夺 {target.name} · 第 {contestEnd} 轮末 +{CONTEST_REWARD} 建材
              </button>
            )}
            {hunt && <p>悬赏 {hunt.name} · 成功强买其领地 +{HUNT_REWARD} 建材</p>}
            {schedule && tide && <p>潮汐 · {tide.from.name} 至 {tide.to.name} · {schedule.warning ? '下轮开启' : '剩余 ' + schedule.remaining + ' 轮'}</p>}
          </section>
        )}
        {checkpointRows.map((row) => (
          <button
            key={row.islandId}
            type="button"
            disabled={!row.checkpointNodeId}
            onClick={() => {
              if (row.checkpointNodeId) {
                onFocusNode(row.checkpointNodeId);
              }
              closePopover();
            }}
            className={`atlas-focus-ring flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
              row.stamped
                ? 'border-success/45 bg-success-soft/55 hover:bg-success-soft/80'
                : 'border-border-hairline bg-surface-parchment/60 hover:border-border-bronze hover:bg-surface-parchment'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                  row.stamped
                    ? 'bg-success-soft ring-1 ring-success/60'
                    : 'bg-surface-parchment-deep/65 opacity-60 grayscale'
                }`}
              >
                <AtlasIcon id={getStampIconId(row.islandId)} size={16} />
              </span>
              <div className="min-w-0">
                <div className="truncate text-label text-ink-primary">{row.islandName}</div>
                <div className="truncate text-[11px] text-ink-secondary">{row.checkpointName}</div>
              </div>
            </div>
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                row.stamped
                  ? 'bg-success-soft text-success'
                  : 'bg-danger-soft/80 text-danger'
              }`}
            >
              {row.stamped ? (
                <>
                  <AtlasIcon id="badge_checked" size={12} />
                  <span>已盖章</span>
                </>
              ) : (
                <span>未盖章 · 定位</span>
              )}
            </span>
          </button>
        ))}

        {/* 当前回港清算实时预估 */}
        <div className="mt-2 rounded-xl border border-border-bronze/75 bg-surface-parchment/90 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-caption font-semibold text-primary-deep">
              {stampCount === 0
                ? '回港预估（无印章仅发低保）'
                : `现在回港清算预估（${settlementPreview.stampMultiplier}×）`}
            </span>
            {harborNodeId && (
              <button
                type="button"
                onClick={() => {
                  onFocusNode(harborNodeId);
                  closePopover();
                }}
                className="atlas-focus-ring cursor-pointer rounded-md border border-border-bronze/70 bg-surface-cloud px-2 py-0.5 text-[11px] font-semibold text-primary-deep hover:bg-surface-parchment-alt"
              >
                定位起锚港
              </button>
            )}
          </div>
          <div className="font-numeric-badge mt-2 flex flex-wrap items-center gap-2 text-caption text-ink-primary">
            <span className="inline-flex items-center gap-1 rounded-md bg-surface-cloud px-2 py-0.5 text-primary-deep">
              <AtlasIcon id="badge_gold" size={13} />
              +{settlementPreview.goldEarned.toLocaleString('en-US')}
            </span>
            {settlementPreview.timberEarned > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md bg-surface-cloud px-2 py-0.5 text-timber">
                <AtlasIcon id="badge_timber" size={12} />
                +{settlementPreview.timberEarned}
              </span>
            )}
            {settlementPreview.crystalEarned > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md bg-surface-cloud px-2 py-0.5 text-crystal">
                <AtlasIcon id="badge_crystal" size={12} />
                +{settlementPreview.crystalEarned}
              </span>
            )}
            {settlementPreview.bonusItems > 0 && (
              <span className="rounded-md bg-warning-soft px-2 py-0.5 text-[11px] text-warning">
                +{settlementPreview.bonusItems} 随机道具
              </span>
            )}
            {settlementPreview.bonusRelics > 0 && (
              <span className="rounded-md bg-relic-soft px-2 py-0.5 text-[11px] text-relic">
                +{settlementPreview.bonusRelics} 永久遗物
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
