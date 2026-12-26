import type { AtlasIconId } from '../types/icons.ts';
import { DEFAULT_BALANCE_CONFIG, type BalanceConfig } from '../config/balance.ts';
import {
  ITEM_DEFINITIONS,
  MYSTERY_EVENTS,
  RELIC_DEFINITIONS,
  type MysteryEffect,
} from '../config/entities.ts';
import { FORTRESS_YIELD_MULTIPLIER, WONDER_YIELD_MULTIPLIER } from '../engine/economy.ts';
import type { DomainEvent } from '../engine/events.ts';
import { ALL_RELIC_IDS, type EvolutionBranch, type GameState } from '../engine/state.ts';
import {
  ITEM_IDS,
  MYSTERY_EVENT_IDS,
  type EventId,
  type ItemId,
  type PlayerId,
  type RelicId,
} from '../types/ids.ts';
import type { MetaCompendiumRecord } from './schemas.ts';

export type CompendiumTabId = 'items' | 'relics' | 'mysteries' | 'evolutions' | 'career';
export type CompendiumCategory = 'item' | 'relic' | 'mystery' | 'evolution';

export const EVOLUTION_BRANCH_IDS: readonly EvolutionBranch[] = Object.freeze([
  'fortress',
  'wonder',
] as const);

export function toCompendiumKey(category: CompendiumCategory, id: string): string {
  return `${category}:${id}`;
}

export interface CompendiumItemEntry {
  readonly id: ItemId;
  readonly key: string;
  readonly iconId: AtlasIconId;
  readonly name: string;
  readonly marketPrice: number;
  readonly description: string;
  readonly sourceHint: string;
}

export interface CompendiumRelicEntry {
  readonly id: RelicId;
  readonly key: string;
  readonly iconId: AtlasIconId;
  readonly name: string;
  readonly description: string;
  readonly sourceHint: string;
}

export interface CompendiumMysteryEntry {
  readonly id: EventId;
  readonly key: string;
  readonly iconId: AtlasIconId;
  readonly title: string;
  readonly description: string;
  readonly safeLabel: string;
  readonly safeSummary: string;
  readonly riskyLabel: string;
  readonly riskySummary: string;
  readonly sourceHint: string;
}

export interface CompendiumEvolutionEntry {
  readonly id: EvolutionBranch;
  readonly key: string;
  readonly iconId: AtlasIconId;
  readonly name: string;
  readonly subtitle: string;
  readonly effectSummary: string;
  readonly costSummary: string;
  readonly sourceHint: string;
}

export interface CompendiumCatalog {
  readonly items: readonly CompendiumItemEntry[];
  readonly relics: readonly CompendiumRelicEntry[];
  readonly mysteries: readonly CompendiumMysteryEntry[];
  readonly evolutions: readonly CompendiumEvolutionEntry[];
  readonly totalCount: number;
}

const ITEM_SOURCE_HINTS: Readonly<Record<ItemId, string>> = {
  remote_dice: '获取途径：遗迹补给、奎桑提的神秘商店、首登秘境，或解锁「命运执掌」天赋周期获赠。',
  double_dice: '获取途径：遗迹补给、奎桑提的神秘商店、首登秘境或高印章回港清算。',
  quantum_teleport: '获取途径：遗迹补给、奎桑提的神秘商店、首登秘境或悬赏奖励。',
  absolute_barricade: '获取途径：遗迹补给、奎桑提的神秘商店或首登秘境道具奖励。',
  bridge_decree: '获取途径：遗迹补给、奎桑提的神秘商店、奇遇「浮空地貌师的密卷」，或解锁「商店贵宾」立赠。',
  terraform_scroll: '获取途径：遗迹补给、奎桑提的神秘商店或奇遇「浮空地貌师的密卷」。',
  plunder_drone: '获取途径：遗迹补给、奎桑提的神秘商店、首登秘境或悬赏奖励。',
  damage_shield: '获取途径：遗迹补给、奎桑提的神秘商店或高印章回港清算。',
  market_manipulator: '获取途径：遗迹补给、奎桑提的神秘商店或首登秘境。',
  harvest_surge: '获取途径：遗迹补给、奎桑提的神秘商店或悬赏奖励。',
  buyout_coupon: '获取途径：遗迹补给、奎桑提的神秘商店或奇遇「浮空秘宝暗拍会」。',
  rps_robot: '获取途径：遗迹补给、奎桑提的神秘商店、首登秘境或高印章回港清算。',
  evolution_blueprint: '获取途径：遗迹补给、奎桑提的神秘商店、首登秘境或悬赏奖励。',
};

const RELIC_SOURCE_HINT =
  '获取途径：停留在「秘宝圣坛」、达成 5 枚外岛印章回港爆发清算、完成第 4 环悬赏或奇遇高风险探宝。';

const MYSTERY_SOURCE_HINT = '获取途径：停留在任意浮空岛屿的「奇遇裂隙」节点随机遭遇。';

function formatMysteryEffects(effects: readonly MysteryEffect[]): string {
  const parts: string[] = [];
  for (const eff of effects) {
    switch (eff.kind) {
      case 'grantGold':
        parts.push(`金币 +${eff.amount.toLocaleString('en-US')}`);
        break;
      case 'grantTimber':
        parts.push(`建材 +${eff.amount}`);
        break;
      case 'grantCrystal':
        parts.push(`秘晶 +${eff.amount}`);
        break;
      case 'grantFixedItem':
        parts.push(`道具【${ITEM_DEFINITIONS[eff.itemId].name}】`);
        break;
      case 'grantRandomItem':
        parts.push(`随机道具 ×${eff.count}`);
        break;
      case 'grantRandomRelic':
        parts.push(`永久遗物 ×${eff.count}`);
        break;
      case 'loseGoldUpTo':
        parts.push(`损失至多 ${eff.amount.toLocaleString('en-US')} 金币`);
        break;
      case 'gamble': {
        const pct = Math.round(eff.chance * 100);
        const winText = formatMysteryEffects(eff.success);
        const failText = formatMysteryEffects(eff.failure);
        parts.push(`${pct}% 得 ${winText}；否则 ${failText}`);
        break;
      }
      case 'ifAffordable': {
        const thenText = formatMysteryEffects(eff.then);
        const elseText = formatMysteryEffects(eff.otherwise);
        parts.push(
          `金币够 ${eff.goldCost.toLocaleString('en-US')} 支付换 ${thenText}；不足则 ${elseText}`,
        );
        break;
      }
    }
  }
  return parts.join('、');
}

export function buildCompendiumCatalog(
  balance: BalanceConfig = DEFAULT_BALANCE_CONFIG,
): CompendiumCatalog {
  const items: CompendiumItemEntry[] = ITEM_IDS.map((id) => {
    const def = ITEM_DEFINITIONS[id];
    return {
      id,
      key: toCompendiumKey('item', id),
      iconId: `item_${id}` as AtlasIconId,
      name: def.name,
      marketPrice: def.marketPrice,
      description: def.description,
      sourceHint: ITEM_SOURCE_HINTS[id],
    };
  });

  const relics: CompendiumRelicEntry[] = ALL_RELIC_IDS.map((id) => {
    const def = RELIC_DEFINITIONS[id];
    return {
      id,
      key: toCompendiumKey('relic', id),
      iconId: `relic_${id}` as AtlasIconId,
      name: def.name,
      description: def.description,
      sourceHint: RELIC_SOURCE_HINT,
    };
  });

  const mysteries: CompendiumMysteryEntry[] = MYSTERY_EVENT_IDS.map((id) => {
    const def = MYSTERY_EVENTS[id];
    return {
      id,
      key: toCompendiumKey('mystery', id),
      iconId: 'tile_mystery',
      title: def.title,
      description: def.description,
      safeLabel: def.choices.SAFE.label,
      safeSummary: formatMysteryEffects(def.choices.SAFE.effects),
      riskyLabel: def.choices.RISKY.label,
      riskySummary: formatMysteryEffects(def.choices.RISKY.effects),
      sourceHint: MYSTERY_SOURCE_HINT,
    };
  });

  const lv4GoldPct = Math.round(balance.upgradeCost.lv4GoldFactor * 100);
  const costSummary = `Lv.3 → Lv.4 造价：地价 ×${lv4GoldPct}% 金币 + ${balance.upgradeCost.lv4Timber} 建材 + ${balance.upgradeCost.lv4Crystal} 秘晶`;

  const evolutions: CompendiumEvolutionEntry[] = [
    {
      id: 'fortress',
      key: toCompendiumKey('evolution', 'fortress'),
      iconId: 'building_lv4_fortress',
      name: '战争要塞',
      subtitle: '高危封锁与资源虹吸分支',
      effectSummary: `过路费额外 +${Math.round(balance.fortressTollBonus * 100)}%，基准金币产出 ×${FORTRESS_YIELD_MULTIPLIER.toFixed(2)}，令相邻己方领地过路费再 +${Math.round(balance.adjacentFortressTollBonus * 100)}%；对手踩中时额外虹吸 ${balance.fortressSiphonCrystal} 秘晶（无秘晶则转吸 ${balance.fortressSiphonTimberFallback} 建材）。`,
      costSummary,
      sourceHint: '获取途径：将己方 Lv.3 领地升级或使用「远程敕建卷」并选择「战争要塞」分支。',
    },
    {
      id: 'wonder',
      key: toCompendiumKey('evolution', 'wonder'),
      iconId: 'building_lv4_wonder',
      name: '聚宝奇观',
      subtitle: '回港爆发与囤积增益分支',
      effectSummary: `过路费额外 +${Math.round(balance.wonderTollBonus * 100)}%，基准金币产出 ×${WONDER_YIELD_MULTIPLIER.toFixed(1)}，且额外产出 +1 建材、+1 秘晶，大幅放大回港印章清算收益。`,
      costSummary,
      sourceHint: '获取途径：将己方 Lv.3 领地升级或使用「远程敕建卷」并选择「聚宝奇观」分支。',
    },
  ];

  return {
    items,
    relics,
    mysteries,
    evolutions,
    totalCount: items.length + relics.length + mysteries.length + evolutions.length,
  };
}

export interface CompendiumTotals {
  readonly unlockedCount: number;
  readonly totalCount: number;
  readonly percent: number;
  readonly totalUnseen: number;
  readonly unseenByTab: {
    readonly items: number;
    readonly relics: number;
    readonly mysteries: number;
    readonly evolutions: number;
  };
}

export function getTabUnseenKeys(
  record: MetaCompendiumRecord,
  tab: Exclude<CompendiumTabId, 'career'>,
): readonly string[] {
  const prefix =
    tab === 'items'
      ? 'item:'
      : tab === 'relics'
        ? 'relic:'
        : tab === 'mysteries'
          ? 'mystery:'
          : 'evolution:';
  return record.unseenIds.filter((k) => k.startsWith(prefix));
}

export function computeCompendiumTotals(
  record: MetaCompendiumRecord,
  catalog: CompendiumCatalog = buildCompendiumCatalog(),
): CompendiumTotals {
  const unlockedCount =
    new Set(record.unlockedItems).size +
    new Set(record.unlockedRelics).size +
    new Set(record.unlockedMysteries).size +
    new Set(record.unlockedEvolutions).size;
  const totalCount = Math.max(1, catalog.totalCount);
  const percent = Math.min(100, Math.round((unlockedCount / totalCount) * 100));
  const unseenItems = new Set(getTabUnseenKeys(record, 'items')).size;
  const unseenRelics = new Set(getTabUnseenKeys(record, 'relics')).size;
  const unseenMysteries = new Set(getTabUnseenKeys(record, 'mysteries')).size;
  const unseenEvolutions = new Set(getTabUnseenKeys(record, 'evolutions')).size;
  return {
    unlockedCount,
    totalCount: catalog.totalCount,
    percent,
    totalUnseen: unseenItems + unseenRelics + unseenMysteries + unseenEvolutions,
    unseenByTab: {
      items: unseenItems,
      relics: unseenRelics,
      mysteries: unseenMysteries,
      evolutions: unseenEvolutions,
    },
  };
}

export interface ExtractCompendiumOptions {
  readonly now?: number;
  readonly conclusionAlreadyRecorded?: boolean;
  readonly localPlayerId?: PlayerId;
}

export interface ExtractCompendiumResult {
  readonly nextRecord: MetaCompendiumRecord;
  readonly changed: boolean;
  readonly newlyUnlockedKeys: readonly string[];
  readonly recordedConclusion: boolean;
}

function findHumanId(state: GameState): string | null {
  if (state.players.human?.isHuman) {
    return 'human';
  }
  for (const pid of state.playerOrder) {
    if (state.players[pid]?.isHuman) {
      return pid;
    }
  }
  return null;
}

export function extractCompendiumProgress(
  current: MetaCompendiumRecord,
  prevState: GameState,
  nextState: GameState,
  events: readonly DomainEvent[],
  options: ExtractCompendiumOptions = {},
): ExtractCompendiumResult {
  const now = options.now ?? Date.now();
  const humanId = options.localPlayerId ?? findHumanId(nextState) ?? findHumanId(prevState);
  if (!humanId) {
    return {
      nextRecord: current,
      changed: false,
      newlyUnlockedKeys: [],
      recordedConclusion: options.conclusionAlreadyRecorded ?? false,
    };
  }

  const nextItems = [...current.unlockedItems];
  const nextRelics = [...current.unlockedRelics];
  const nextMysteries = [...current.unlockedMysteries];
  const nextEvolutions = [...current.unlockedEvolutions];
  const nextUnseen = [...current.unseenIds];

  const itemSet = new Set<ItemId>(nextItems);
  const relicSet = new Set<RelicId>(nextRelics);
  const mysterySet = new Set<EventId>(nextMysteries);
  const evolutionSet = new Set<EvolutionBranch>(nextEvolutions);
  const unseenSet = new Set<string>(nextUnseen);
  const newlyUnlockedKeys: string[] = [];

  let changed = false;

  const unlockItem = (id: ItemId) => {
    if (itemSet.has(id)) return;
    itemSet.add(id);
    nextItems.push(id);
    const key = toCompendiumKey('item', id);
    if (!unseenSet.has(key)) {
      unseenSet.add(key);
      nextUnseen.push(key);
    }
    newlyUnlockedKeys.push(key);
    changed = true;
  };

  const unlockRelic = (id: RelicId) => {
    if (relicSet.has(id)) return;
    relicSet.add(id);
    nextRelics.push(id);
    const key = toCompendiumKey('relic', id);
    if (!unseenSet.has(key)) {
      unseenSet.add(key);
      nextUnseen.push(key);
    }
    newlyUnlockedKeys.push(key);
    changed = true;
  };

  const unlockMystery = (id: EventId) => {
    if (mysterySet.has(id)) return;
    mysterySet.add(id);
    nextMysteries.push(id);
    const key = toCompendiumKey('mystery', id);
    if (!unseenSet.has(key)) {
      unseenSet.add(key);
      nextUnseen.push(key);
    }
    newlyUnlockedKeys.push(key);
    changed = true;
  };

  const unlockEvolution = (branch: EvolutionBranch) => {
    if (evolutionSet.has(branch)) return;
    evolutionSet.add(branch);
    nextEvolutions.push(branch);
    const key = toCompendiumKey('evolution', branch);
    if (!unseenSet.has(key)) {
      unseenSet.add(key);
      nextUnseen.push(key);
    }
    newlyUnlockedKeys.push(key);
    changed = true;
  };

  const human = nextState.players[humanId];
  if (human) {
    for (const itemId of human.items) {
      unlockItem(itemId);
    }
    for (const relicId of human.relics) {
      unlockRelic(relicId);
    }
  }

  for (const node of Object.values(nextState.nodes)) {
    if (node.ownerId === humanId && node.evolution !== null) {
      unlockEvolution(node.evolution);
    }
  }

  if (
    nextState.pendingInteraction?.kind === 'MYSTERY_CHOICE' &&
    nextState.pendingInteraction.playerId === humanId
  ) {
    unlockMystery(nextState.pendingInteraction.eventId);
  }
  if (
    nextState.pendingInteraction?.kind === 'ITEM_OVERFLOW_CHOICE' &&
    nextState.pendingInteraction.playerId === humanId
  ) {
    unlockItem(nextState.pendingInteraction.incomingItemId);
  }

  let highestCash = current.career.highestCash;
  let highestSingleSettlement = current.career.highestSingleSettlement;
  let fastestEliminationTurns = current.career.fastestEliminationTurns;
  let totalWins = current.career.totalWins;
  let totalGamesPlayed = current.career.totalGamesPlayed;

  if (human) {
    const safeCash = Math.max(0, Math.floor(human.cash));
    if (safeCash > highestCash) {
      highestCash = safeCash;
      changed = true;
    }
  }

  let victoryEvent: Extract<DomainEvent, { type: 'victory:triggered' }> | null = null;
  let endlessEnteredByHuman = false;

  for (const ev of events) {
    if (ev.type === 'reward:granted' && ev.playerId === humanId) {
      if (ev.itemId) unlockItem(ev.itemId);
      if (ev.relicId) unlockRelic(ev.relicId);
    } else if (ev.type === 'relic:triggered' && ev.playerId === humanId) {
      unlockRelic(ev.relicId);
      if (ev.itemId) unlockItem(ev.itemId);
    } else if (ev.type === 'item:used' && ev.playerId === humanId) {
      unlockItem(ev.itemId);
    } else if (ev.type === 'item:overflowResolved' && ev.playerId === humanId) {
      unlockItem(ev.incomingItemId);
    } else if (ev.type === 'mystery:resolved' && ev.playerId === humanId) {
      unlockMystery(ev.eventId);
    } else if (ev.type === 'property:evolved' && ev.playerId === humanId) {
      unlockEvolution(ev.branch);
    } else if (ev.type === 'harbor:settled' && ev.playerId === humanId) {
      const settled = Math.max(0, Math.floor(ev.goldEarned));
      if (settled > highestSingleSettlement) {
        highestSingleSettlement = settled;
        changed = true;
      }
    } else if (ev.type === 'victory:triggered') {
      victoryEvent = ev;
    } else if (ev.type === 'game:endlessEntered' && ev.playerId === humanId) {
      endlessEnteredByHuman = true;
    }
  }

  let recordedConclusion = options.conclusionAlreadyRecorded ?? false;
  const prevHuman = prevState.players[humanId];
  const humanJustBankrupted =
    prevHuman !== undefined &&
    !prevHuman.bankrupt &&
    human !== undefined &&
    human.bankrupt === true;

  if (!recordedConclusion) {
    if (endlessEnteredByHuman) {
      const promptWin =
        prevState.pendingInteraction?.kind === 'VICTORY_PROMPT'
          ? prevState.pendingInteraction
          : null;
      const humanWon =
        promptWin !== null
          ? promptWin.winnerId === humanId
          : victoryEvent !== null
            ? victoryEvent.winnerId === humanId
            : human !== undefined && !human.bankrupt;
      const reason = promptWin?.reason ?? victoryEvent?.reason ?? 'CASH_GOAL';
      totalGamesPlayed += 1;
      if (humanWon) {
        totalWins += 1;
        if (reason === 'ELIMINATION') {
          const turn = Math.max(1, Math.floor(nextState.turn));
          fastestEliminationTurns =
            fastestEliminationTurns === null ? turn : Math.min(fastestEliminationTurns, turn);
        }
      }
      recordedConclusion = true;
      changed = true;
    } else if (prevState.phase !== 'GAME_OVER' && nextState.phase === 'GAME_OVER') {
      const promptWin =
        prevState.pendingInteraction?.kind === 'VICTORY_PROMPT'
          ? prevState.pendingInteraction
          : null;
      const rivalIds = nextState.playerOrder.filter((pid) => pid !== humanId);
      const allRivalsBankrupt =
        rivalIds.length > 0 && rivalIds.every((pid) => nextState.players[pid]?.bankrupt === true);

      const explicitWinnerId = victoryEvent?.winnerId ?? promptWin?.winnerId ?? null;
      const humanWon =
        explicitWinnerId !== null
          ? explicitWinnerId === humanId
          : human !== undefined && !human.bankrupt && allRivalsBankrupt;

      const winReason: 'CASH_GOAL' | 'ELIMINATION' | null = humanWon
        ? victoryEvent?.reason ?? promptWin?.reason ?? (allRivalsBankrupt ? 'ELIMINATION' : 'CASH_GOAL')
        : null;

      totalGamesPlayed += 1;
      if (humanWon) {
        totalWins += 1;
        if (winReason === 'ELIMINATION') {
          const turn = Math.max(1, Math.floor(nextState.turn));
          fastestEliminationTurns =
            fastestEliminationTurns === null ? turn : Math.min(fastestEliminationTurns, turn);
        }
      }
      recordedConclusion = true;
      changed = true;
    } else if (humanJustBankrupted) {
      // 场上仍有 >=2 名 AI 存活时人类破产不会立刻切 GAME_OVER，须在破产当下记入战败并封口防重复
      totalGamesPlayed += 1;
      recordedConclusion = true;
      changed = true;
    }
  }

  if (!changed) {
    return {
      nextRecord: current,
      changed: false,
      newlyUnlockedKeys: [],
      recordedConclusion,
    };
  }

  return {
    nextRecord: {
      ...current,
      updatedAt: Math.max(0, Math.floor(now)),
      unlockedItems: nextItems,
      unlockedRelics: nextRelics,
      unlockedMysteries: nextMysteries,
      unlockedEvolutions: nextEvolutions,
      unseenIds: nextUnseen,
      career: {
        highestCash,
        highestSingleSettlement,
        fastestEliminationTurns,
        totalWins,
        totalGamesPlayed,
      },
    },
    changed: true,
    newlyUnlockedKeys,
    recordedConclusion,
  };
}

export interface RunConclusionInput {
  readonly won: boolean;
  readonly reason: 'CASH_GOAL' | 'ELIMINATION' | 'BANKRUPT' | 'AI_VICTORY' | 'SURRENDER';
  readonly turn: number;
  readonly humanCash: number;
}

export function recordRunConclusion(
  current: MetaCompendiumRecord,
  outcome: RunConclusionInput,
  now: number = Date.now(),
): MetaCompendiumRecord {
  const safeCash = Math.max(0, Math.floor(outcome.humanCash));
  const safeTurn = Math.max(1, Math.floor(outcome.turn));
  const nextFastest =
    outcome.won && outcome.reason === 'ELIMINATION'
      ? current.career.fastestEliminationTurns === null
        ? safeTurn
        : Math.min(current.career.fastestEliminationTurns, safeTurn)
      : current.career.fastestEliminationTurns;

  return {
    ...current,
    updatedAt: Math.max(0, Math.floor(now)),
    career: {
      highestCash: Math.max(current.career.highestCash, safeCash),
      highestSingleSettlement: current.career.highestSingleSettlement,
      fastestEliminationTurns: nextFastest,
      totalWins: current.career.totalWins + (outcome.won ? 1 : 0),
      totalGamesPlayed: current.career.totalGamesPlayed + 1,
    },
  };
}

export function markCompendiumEntriesSeen(
  current: MetaCompendiumRecord,
  seenKeys: readonly string[],
  now: number = Date.now(),
): { readonly nextRecord: MetaCompendiumRecord; readonly changed: boolean } {
  if (seenKeys.length === 0 || current.unseenIds.length === 0) {
    return { nextRecord: current, changed: false };
  }
  const removeSet = new Set(seenKeys);
  const nextUnseen = current.unseenIds.filter((id) => !removeSet.has(id));
  if (nextUnseen.length === current.unseenIds.length) {
    return { nextRecord: current, changed: false };
  }
  return {
    nextRecord: {
      ...current,
      updatedAt: Math.max(0, Math.floor(now)),
      unseenIds: nextUnseen,
    },
    changed: true,
  };
}
