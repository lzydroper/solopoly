import { isBuyableTerrain, TERRAIN_DEFINITIONS } from '../../config/entities.ts';
import {
  calculateMortgageValue,
  calculatePropertySellValue,
  countAdjacentSameOwner,
} from '../../engine/economy.ts';
import type {
  GameConfig,
  GameState,
  NodeRuntimeState,
  PendingInteraction,
  PlayerState,
} from '../../engine/state.ts';
import type { ClientGameCommand } from '../../state/gameStore.ts';
import type { NodeId, TerrainId } from '../../types/ids.ts';
import { AtlasButton, IRREVERSIBLE_HOLD_MS } from '../primitives/AtlasButton.tsx';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { CloseButton } from '../primitives/CloseButton.tsx';

export type DebtLiquidationPending = Extract<PendingInteraction, { readonly kind: 'DEBT_LIQUIDATION' }>;

export interface DebtOwnedCandidate {
  readonly nodeId: NodeId;
  readonly name: string;
  readonly terrain: TerrainId;
  readonly terrainName: string;
  readonly level: number;
  readonly evolution: NodeRuntimeState['evolution'];
  readonly mortgaged: boolean;
  readonly synergy: number;
  readonly mortgageValue: number;
  readonly sellValue: number;
}

export interface DebtPreview {
  readonly debtor: PlayerState;
  readonly shortfall: number;
  readonly ownedCandidates: readonly DebtOwnedCandidate[];
  readonly canDeclareBankrupt: boolean;
}

export function computeDebtPreview(
  pending: DebtLiquidationPending,
  gameState: GameState,
  config: GameConfig,
): DebtPreview | null {
  const debtor = gameState.players[pending.playerId];
  if (!debtor) return null;
  const ownedCandidates = Object.values(gameState.nodes)
    .filter((n) => n.ownerId === pending.playerId && isBuyableTerrain(n.terrain))
    .map((n) => {
      const meta = config.map.nodes.find((m) => m.id === n.nodeId);
      const def = TERRAIN_DEFINITIONS[n.terrain];
      const mortgageValue = n.mortgaged
        ? 0
        : calculateMortgageValue(def.basePrice, n.level, config);
      const sellValue = calculatePropertySellValue(def.basePrice, n.level, n.mortgaged, config);
      return {
        nodeId: n.nodeId,
        name: meta?.name ?? n.nodeId,
        terrain: n.terrain,
        terrainName: def.name,
        level: n.level,
        evolution: n.evolution,
        mortgaged: n.mortgaged,
        synergy: n.mortgaged ? 0 : countAdjacentSameOwner(gameState, n.nodeId, config),
        mortgageValue,
        sellValue,
      };
    });

  const maxLiquidCash =
    debtor.cash +
    debtor.timber * gameState.marketPrices.timber +
    debtor.crystal * gameState.marketPrices.crystal +
    ownedCandidates.reduce((sum, c) => sum + Math.max(c.mortgageValue, c.sellValue), 0);
  const shortfall = Math.max(0, pending.amountDue - debtor.cash);
  const canDeclareBankrupt = maxLiquidCash < pending.amountDue;
  return {
    debtor,
    shortfall,
    ownedCandidates,
    canDeclareBankrupt,
  };
}

export function buildAutoFillDebtCommand(
  pending: DebtLiquidationPending,
  debtPreview: DebtPreview,
  marketPrices: GameState['marketPrices'],
): ClientGameCommand {
  let remaining = Math.max(0, pending.amountDue - debtPreview.debtor.cash);
  const timberPrice = Math.max(1, marketPrices.timber);
  const crystalPrice = Math.max(1, marketPrices.crystal);

  const nextTimber =
    remaining > 0
      ? Math.min(debtPreview.debtor.timber, Math.ceil(remaining / timberPrice))
      : 0;
  remaining = Math.max(0, remaining - nextTimber * timberPrice);

  const nextCrystal =
    remaining > 0
      ? Math.min(debtPreview.debtor.crystal, Math.ceil(remaining / crystalPrice))
      : 0;
  remaining = Math.max(0, remaining - nextCrystal * crystalPrice);

  const mortgageIds: string[] = [];
  const sellIds: string[] = [];
  const unmortgaged = debtPreview.ownedCandidates
    .filter((c) => !c.mortgaged)
    .sort((a, b) => a.level - b.level || a.synergy - b.synergy || a.mortgageValue - b.mortgageValue);

  if (remaining > 0) {
    for (const cand of unmortgaged) {
      if (remaining <= 0) break;
      mortgageIds.push(cand.nodeId);
      remaining = Math.max(0, remaining - cand.mortgageValue);
    }
  }

  if (remaining > 0) {
    const alreadyMortgaged = debtPreview.ownedCandidates
      .filter((c) => c.mortgaged && c.sellValue > 0)
      .sort((a, b) => a.level - b.level || a.sellValue - b.sellValue);
    for (const cand of alreadyMortgaged) {
      if (remaining <= 0) break;
      sellIds.push(cand.nodeId);
      remaining = Math.max(0, remaining - cand.sellValue);
    }
    for (const cand of unmortgaged) {
      if (remaining <= 0) break;
      const extra = cand.sellValue - cand.mortgageValue;
      if (extra > 0) {
        const idx = mortgageIds.indexOf(cand.nodeId);
        if (idx >= 0) mortgageIds.splice(idx, 1);
        sellIds.push(cand.nodeId);
        remaining = Math.max(0, remaining - extra);
      }
    }
  }

  return {
    type: 'RESOLVE_DEBT',
    actorId: pending.playerId,
    sellTimber: nextTimber,
    sellCrystal: nextCrystal,
    mortgageNodeIds: mortgageIds,
    sellNodeIds: sellIds,
  };
}

export interface DebtLiquidationModalProps {
  readonly pending: DebtLiquidationPending;
  readonly debtPreview: DebtPreview;
  readonly marketPrices: GameState['marketPrices'];
  readonly dispatch: (command: ClientGameCommand) => void;
  readonly onAutoFillDebt: () => void;
  readonly onEnterDebtMapMode: () => void;
  readonly onCollapse: () => void;
}

/**
 * S14 紧凑恒定结构清偿债务面板（每步操作即时结算并同步左上角金币，零高度跳动）。
 */
export function DebtLiquidationModal({
  pending,
  debtPreview,
  marketPrices,
  dispatch,
  onAutoFillDebt,
  onEnterDebtMapMode,
  onCollapse,
}: DebtLiquidationModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="清偿债务面板"
      className="atlas-animate-backdrop safe-pad-top safe-pad-bottom safe-pad-left safe-pad-right fixed inset-0 z-[45] flex items-center justify-center bg-scrim-ink/45 p-4 backdrop-blur-[3px]"
    >
      <div className="atlas-glass-panel atlas-animate-modal w-full max-w-md rounded-2xl border border-danger/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <h2 className="shrink-0 text-heading text-danger">清偿债务</h2>
            <span className="font-numeric inline-block min-w-[68px] text-caption text-ink-secondary">
              应付 <strong className="text-ink-primary">{pending.amountDue.toLocaleString('en-US')}</strong>
            </span>
            <span
              className={`font-numeric inline-block min-w-[68px] text-caption font-semibold ${
                debtPreview.shortfall > 0 ? 'text-danger' : 'text-success'
              }`}
            >
              {debtPreview.shortfall > 0
                ? `缺口 ${debtPreview.shortfall.toLocaleString('en-US')}`
                : '已凑足'}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              disabled={debtPreview.canDeclareBankrupt || debtPreview.shortfall <= 0}
              onClick={onAutoFillDebt}
              className={`atlas-focus-ring h-8 cursor-pointer whitespace-nowrap rounded-lg border border-border-bronze bg-primary px-2.5 text-caption font-semibold text-ink-primary transition-colors hover:bg-primary-hover disabled:pointer-events-none disabled:opacity-0`}
            >
              一键凑齐
            </button>
            <CloseButton
              size="sm"
              ariaLabel="收起债务面板"
              onClick={onCollapse}
            />
          </div>
        </div>

        <div className="mt-3 space-y-2">
          {/* 即时抛售建材 */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border-hairline bg-surface-cloud px-3 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <AtlasIcon id="badge_timber" size={16} />
              <div className="min-w-0">
                <div className="text-label text-ink-primary">建材</div>
                <div className="font-numeric-badge text-[11px] text-ink-secondary">
                  单价 {marketPrices.timber} · 余 {debtPreview.debtor.timber}
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={debtPreview.debtor.timber <= 0}
                onClick={() =>
                  dispatch({
                    type: 'LIQUIDATE_RESOURCE',
                    actorId: pending.playerId,
                    resource: 'timber',
                    quantity: 1,
                  })
                }
                className="atlas-focus-ring font-numeric-badge h-9 cursor-pointer rounded-lg border border-border-bronze bg-surface-parchment px-2.5 text-caption font-medium text-ink-primary enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-45"
              >
                卖 1 (+{marketPrices.timber})
              </button>
              <button
                type="button"
                disabled={debtPreview.debtor.timber <= 0}
                onClick={() =>
                  dispatch({
                    type: 'LIQUIDATE_RESOURCE',
                    actorId: pending.playerId,
                    resource: 'timber',
                    quantity: debtPreview.debtor.timber,
                  })
                }
                className="atlas-focus-ring h-9 cursor-pointer rounded-lg border border-border-hairline bg-surface-parchment px-2.5 text-caption font-medium text-ink-primary enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-45"
              >
                全卖
              </button>
            </div>
          </div>

          {/* 即时抛售秘晶 */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border-hairline bg-surface-cloud px-3 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <AtlasIcon id="badge_crystal" size={16} />
              <div className="min-w-0">
                <div className="text-label text-ink-primary">秘晶</div>
                <div className="font-numeric-badge text-[11px] text-ink-secondary">
                  单价 {marketPrices.crystal} · 余 {debtPreview.debtor.crystal}
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={debtPreview.debtor.crystal <= 0}
                onClick={() =>
                  dispatch({
                    type: 'LIQUIDATE_RESOURCE',
                    actorId: pending.playerId,
                    resource: 'crystal',
                    quantity: 1,
                  })
                }
                className="atlas-focus-ring font-numeric-badge h-9 cursor-pointer rounded-lg border border-border-bronze bg-surface-parchment px-2.5 text-caption font-medium text-ink-primary enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-45"
              >
                卖 1 (+{marketPrices.crystal})
              </button>
              <button
                type="button"
                disabled={debtPreview.debtor.crystal <= 0}
                onClick={() =>
                  dispatch({
                    type: 'LIQUIDATE_RESOURCE',
                    actorId: pending.playerId,
                    resource: 'crystal',
                    quantity: debtPreview.debtor.crystal,
                  })
                }
                className="atlas-focus-ring h-9 cursor-pointer rounded-lg border border-border-hairline bg-surface-parchment px-2.5 text-caption font-medium text-ink-primary enabled:hover:bg-surface-parchment-alt disabled:cursor-not-allowed disabled:opacity-45"
              >
                全卖
              </button>
            </div>
          </div>

          {/* 领地资产处置行（恒定常驻，0 块地皮时置灰不可点，绝不改变弹窗高度） */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border-hairline bg-surface-cloud px-3 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <AtlasIcon id="building_lv2_manor" size={16} />
              <div className="min-w-0">
                <div className="text-label text-ink-primary">领地处置</div>
                <div className="font-numeric-badge text-[11px] text-ink-secondary">
                  {debtPreview.ownedCandidates.length > 0
                    ? `共 ${debtPreview.ownedCandidates.length} 块 · 点击地图地块抵押或抛售`
                    : '暂无可处置领地'}
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={debtPreview.ownedCandidates.length === 0}
              onClick={onEnterDebtMapMode}
              className="atlas-focus-ring h-9 shrink-0 cursor-pointer rounded-lg border border-border-bronze bg-primary px-3 text-caption font-semibold text-ink-primary enabled:hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-parchment-deep disabled:text-ink-muted disabled:opacity-45"
            >
              地图选地
            </button>
          </div>
        </div>

        <div className="mt-3.5 flex gap-2">
          <button
            type="button"
            disabled={debtPreview.shortfall > 0}
            onClick={() =>
              dispatch({
                type: 'RESOLVE_DEBT',
                actorId: pending.playerId,
                sellTimber: 0,
                sellCrystal: 0,
                mortgageNodeIds: [],
                sellNodeIds: [],
              })
            }
            className="atlas-focus-ring font-numeric-badge min-h-[42px] flex-1 cursor-pointer rounded-lg border border-border-bronze bg-success text-label text-ink-inverse disabled:cursor-not-allowed disabled:bg-surface-parchment-deep disabled:text-ink-muted disabled:opacity-45"
          >
            {debtPreview.shortfall > 0
              ? `仍差 ${debtPreview.shortfall.toLocaleString('en-US')}`
              : `立即清偿 ${pending.amountDue.toLocaleString('en-US')}`}
          </button>
          <AtlasButton
            variant="danger"
            disabled={!debtPreview.canDeclareBankrupt}
            holdToConfirmMs={debtPreview.canDeclareBankrupt ? IRREVERSIBLE_HOLD_MS : undefined}
            holdHint="长按 0.8 秒确认宣告破产"
            className="min-h-[42px]"
            onClick={() =>
              dispatch({
                type: 'RESOLVE_DEBT',
                actorId: pending.playerId,
                sellTimber: 0,
                sellCrystal: 0,
                mortgageNodeIds: [],
                sellNodeIds: [],
                declareBankrupt: true,
              })
            }
          >
            {debtPreview.canDeclareBankrupt ? '宣告破产' : '仍可偿债'}
          </AtlasButton>
        </div>
      </div>
    </div>
  );
}
