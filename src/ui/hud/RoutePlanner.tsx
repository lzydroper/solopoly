import { useEffect, useMemo } from 'react';
import { getNodeById } from '../../engine/topology.ts';
import { chartName, forecastRoute, plotCourse, type Junction } from '../../renderer/routePlan.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';

export function RoutePlanner({ fork }: { fork: Junction | null }) {
  const config = useGameStore(s => s.config);
  const state = useGameStore(s => s.gameState);
  const viewer = useGameStore(s => s.localPlayerId);
  const destination = useUiStore(s => s.destination);
  const option = useUiStore(s => s.hoveredJunctionOptionIndex);
  const preview = useUiStore(s => s.setHoveredJunctionOptionIndex);
  useEffect(() => () => preview(null), [fork, preview]);
  const path = useMemo(() => destination ? plotCourse(config, state, viewer, destination) : null,
    [config, state, viewer, destination]);
  const target = destination && getNodeById(config.map, destination);
  const goal = target && `${chartName(state, target)} · ${path ? path.length === 1 ? '已抵达' : path.length - 1 + ' 步' : '不可达'}`;
  if (!fork) return goal ? (
    <button type="button" title="取消目的地" onClick={() => useUiStore.getState().setDestination(null)}
      className="atlas-glass-surface atlas-focus-ring fixed bottom-[calc(var(--safe-bottom,0px)+8.25rem)] left-2 z-20 min-h-11 max-w-[75vw] truncate rounded-xl border px-3 text-caption font-bold text-primary-deep md:bottom-4">
      {goal}　×
    </button>
  ) : null;
  const name = (id: string) => chartName(state, getNodeById(config.map, id)!);
  const first = option === null ? null : fork.options[option];
  const plan = first && forecastRoute(config, state, fork, first);
  const stop = plan ? [...plan.ends.keys()][0] : null;
  return (
    <section data-route-planner aria-label="岔路规划" className="safe-pad-bottom pointer-events-none fixed inset-x-0 bottom-1 z-20 flex justify-center px-2">
      <div className="atlas-glass-surface pointer-events-auto w-full max-w-lg rounded-2xl border p-1.5 text-caption text-ink-primary">
        <div className="flex min-h-10 items-center gap-2 px-1.5">
          <AtlasIcon id="relic_junction_compass" size={20} />
          <div className="min-w-0 flex-1" aria-live="polite">
            <div className="font-bold text-primary-deep">{plan && stop ?
              plan.branches ? `后续岔路 · ${plan.ends.size} 个可能去向` : `预计抵达 ${name(stop)}`
              : goal || '选择方向预览航线'}</div>
            <div className="text-[11px] text-ink-secondary">{plan
              ? (plan.branches ? '虚线为可能路径' : '沿途') + ' · ' + (plan.hints.join(' · ') || '无已知风险')
              : '也可直接点地图亮圈或按数字键出发'}</div>
          </div>
        </div>
        <div className="mt-1 flex flex-wrap gap-1">
          {fork.options.map((id, i) => (
            <button key={id} type="button" title={name(id)} aria-keyshortcuts={String(i + 1)} aria-pressed={first === id} onFocus={() => preview(i)}
              onPointerEnter={e => { if (e.pointerType === 'mouse') preview(i); }} onClick={() => preview(i)}
              className="atlas-focus-ring min-h-11 min-w-14 flex-1 cursor-pointer rounded-xl border border-border-hairline bg-surface-cloud px-1 aria-pressed:border-primary aria-pressed:bg-surface-parchment-alt">
              <div className="text-[11px] font-bold text-primary-deep">{i + 1}{path?.[1] === id && ' · 推荐'}</div>
              <div className="truncate">{name(id)}</div>
            </button>
          ))}
          <button type="button" disabled={!first} onClick={() => {
            if (!first || useGameStore.getState().gameState.pendingInteraction !== fork) return;
            preview(null);
            useGameStore.getState().dispatchCommand({ type: 'CHOOSE_JUNCTION', actorId: viewer, nextNodeId: first });
          }} className="atlas-focus-ring min-h-11 min-w-12 cursor-pointer rounded-xl bg-primary px-2 font-bold text-ink-primary disabled:opacity-50">出发</button>
        </div>
      </div>
    </section>
  );
}
