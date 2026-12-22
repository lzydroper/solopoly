import { getBuildingIconId, getTerrainIconId } from '../../assets/svg/index.ts';
import { ISLAND_DEFINITIONS, TERRAIN_DEFINITIONS } from '../../config/entities.ts';
import { calculateNodeToll, calculateNodeYield, evaluateDangerToll } from '../../engine/economy.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { PlayerCrestIcon } from './PlayerCrestIcon.tsx';

const TOOLTIP_WIDTH = 240;
const TOOLTIP_EST_HEIGHT = 180;
const VIEWPORT_MARGIN = 12;

/**
 * 仅桌面端悬停 120ms 呼出的只读节点信息浮卡（DESIGN.md node-hover-tooltip）：
 * pointer-events: none、最大宽 240px、自动避让视口边缘。
 */
export function NodeHoverTooltip() {
  const hovered = useUiStore((s) => s.hoveredNode);
  const config = useGameStore((s) => s.config);
  const gameState = useGameStore((s) => s.gameState);

  if (!hovered) return null;

  const meta = config.map.nodes.find((n) => n.id === hovered.nodeId);
  const runtime = gameState.nodes[hovered.nodeId];
  if (!meta || !runtime) return null;

  const isFoggedSecret = meta.isSecret && !runtime.secretDiscovered;
  const terrainDef = TERRAIN_DEFINITIONS[runtime.terrain];
  const islandDef = ISLAND_DEFINITIONS[meta.islandId];
  const owner = runtime.ownerId ? gameState.players[runtime.ownerId] : null;
  const tollInfo = runtime.ownerId ? calculateNodeToll(gameState, meta.id, 'human', config) : null;
  const yieldInfo = runtime.ownerId ? calculateNodeYield(gameState, meta.id, config) : null;
  const danger = evaluateDangerToll(gameState, meta.id, config);

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
  const left =
    hovered.clientX + 16 + TOOLTIP_WIDTH > vw - VIEWPORT_MARGIN
      ? Math.max(VIEWPORT_MARGIN, hovered.clientX - TOOLTIP_WIDTH - 16)
      : hovered.clientX + 16;
  const top =
    hovered.clientY + 14 + TOOLTIP_EST_HEIGHT > vh - VIEWPORT_MARGIN
      ? Math.max(VIEWPORT_MARGIN, hovered.clientY - TOOLTIP_EST_HEIGHT - 14)
      : hovered.clientY + 14;

  const iconId = isFoggedSecret
    ? 'badge_secret_fog'
    : (getBuildingIconId(runtime.level, runtime.evolution) ?? getTerrainIconId(runtime.terrain));

  return (
    <div
      role="tooltip"
      style={{ left, top, maxWidth: TOOLTIP_WIDTH }}
      className="pointer-events-none fixed z-40 w-[240px] rounded-md border border-border-bronze bg-surface-cloud/98 p-3 text-caption text-ink-primary shadow-(--shadow-drawer)"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <AtlasIcon id={iconId} size={18} />
          <span className="truncate text-label text-ink-primary">
            {isFoggedSecret ? '未勘探秘境' : meta.name}
          </span>
        </div>
        <span className="shrink-0 text-[11px] text-ink-secondary">{islandDef.name}</span>
      </div>

      {isFoggedSecret ? (
        <p className="mt-1.5 text-ink-secondary">云雾笼罩中——首次踏入将揭开真实地貌并触发首登奇遇。</p>
      ) : (
        <div className="mt-1.5 space-y-1 text-ink-secondary">
          <div className="flex items-center justify-between">
            <span>{terrainDef.name}</span>
            {runtime.level > 0 && (
              <span className="font-numeric-badge text-primary-deep">
                Lv.{runtime.level}
                {runtime.evolution === 'fortress'
                  ? ' 要塞'
                  : runtime.evolution === 'wonder'
                    ? ' 奇观'
                    : ''}
              </span>
            )}
          </div>

          {owner && (
            <div className="flex items-center gap-1.5 text-ink-primary">
              <PlayerCrestIcon playerId={owner.id} size={14} />
              <span>归属：{owner.name}</span>
              {runtime.mortgaged && (
                <span className="rounded bg-surface-parchment-deep px-1 text-[10px] text-ink-secondary">
                  已抵押
                </span>
              )}
            </div>
          )}

          {tollInfo && tollInfo.total > 0 && (
            <div
              className={`rounded px-2 py-1 tabular-nums ${
                danger.isDanger
                  ? 'border border-danger bg-danger-soft text-danger'
                  : 'bg-surface-parchment text-ink-primary'
              }`}
            >
              <div className="flex items-center justify-between font-semibold">
                <span>实时过路费</span>
                <span>{tollInfo.total.toLocaleString('en-US')}</span>
              </div>
              <div className="mt-0.5 text-[11px] opacity-85">
                基准 {Math.round(tollInfo.baseToll * tollInfo.levelMultiplier)} · 加法倍率 ×
                {tollInfo.additivePool.toFixed(2)}
                {tollInfo.crisisMultiplier > 1 ? ` · 危机 ×${tollInfo.crisisMultiplier.toFixed(2)}` : ''}
              </div>
            </div>
          )}

          {yieldInfo && (yieldInfo.gold > 0 || yieldInfo.timber > 0 || yieldInfo.crystal > 0) && (
            <div className="flex flex-wrap items-center gap-2 tabular-nums">
              <span>产出：</span>
              {yieldInfo.gold > 0 && <span>{yieldInfo.gold} 金</span>}
              {yieldInfo.timber > 0 && <span>{yieldInfo.timber} 木</span>}
              {yieldInfo.crystal > 0 && <span>{yieldInfo.crystal} 晶</span>}
            </div>
          )}

          {runtime.cooldownRemaining > 0 && (
            <div className="inline-flex items-center gap-1 text-warning tabular-nums">
              <AtlasIcon id="badge_cooldown" size={13} />
              <span>设施冷却剩余 {runtime.cooldownRemaining} 回合</span>
            </div>
          )}

          {runtime.rpsRobotPool !== null && (
            <div className="inline-flex items-center gap-1 text-warning tabular-nums">
              <AtlasIcon id="item_rps_robot" size={13} />
              <span>猜拳机器人奖池：{runtime.rpsRobotPool} 金</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
