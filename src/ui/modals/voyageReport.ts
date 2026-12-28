import { getPlayerColorCss } from '../../config/aiProfiles.ts';
import { VOYAGE_NAMES } from '../../config/voyage.ts';
import { cashSample, type VoyageRecord } from '../../engine/logbook.ts';
import { formatMapDisplayName } from '../../engine/mapGenerator.ts';
import type { GameState } from '../../engine/state.ts';

function titleFor(rec?: VoyageRecord) {
  if (rec?.full) return '五域征服者';
  if (rec?.hunts) return '赏金猎人';
  if (rec && rec.robots >= 2) return '机器人终结者';
  if (rec && rec.bridges >= 2) return '浮桥破坏王';
  if (rec && rec.lands >= 10) return '群岛大领主';
  if (rec && rec.sales > rec.best) return '黑市操盘手';
  if (rec && rec.best >= 1000) return '星海贸易大亨';
  if (rec?.commissions) return '港口信使';
  return '云海探险家';
}

interface Moment {
  readonly turn: number;
  readonly caption: string;
  readonly detail: string;
  readonly amount: number;
}

export function voyageReport(state: GameState, viewer: string, result: string) {
  const rows = [...(state.logbook?.rounds ?? []), cashSample(state)];
  const seats = state.playerOrder.map(id => ({
    id, name: state.players[id]?.name ?? id, color: getPlayerColorCss(id, state.playerOrder),
  }));
  const rec = state.logbook?.records[viewer];
  const player = state.players[viewer];
  const peak = Math.max(1, ...rows.flatMap(r => r.cash));
  const { mapId, mapSeed, voyage, pressureMode } = state.options;
  const map = formatMapDisplayName(mapId, mapSeed);
  const rules = VOYAGE_NAMES[voyage ?? 'classic'] + ' · ' + (pressureMode === 'standard' ? '标准硬核' : '舒缓囤积');
  const stats = [
    ['最高回港', rec?.best ?? 0], ['满印归航', rec?.full ?? 0], ['购入领地', rec?.lands ?? 0],
    ['击破机器人', rec?.robots ?? 0], ['切断浮桥', rec?.bridges ?? 0], ['市场卖出', rec?.sales ?? 0],
  ] as const;

  // 取各类别最突出的事件，避免三个名场面全被大额回港占据。
  const moments = new Map<string, Moment>();
  function best(caption: string, turn: number, detail: string, amount: number) {
    if (turn < 1 || amount <= (moments.get(caption)?.amount ?? 0)) return;
    moments.set(caption, { caption, turn, detail, amount });
  }
  for (const { id, name } of seats) {
    const r = state.logbook?.records[id];
    if (!r) continue;
    const recipient = r.tollRecipient && state.players[r.tollRecipient]?.name;
    best('满载而归', r.bestTurn, name + ' 回港获得 ' + r.best + ' 金币', r.best);
    best('最贵的一步', r.tollTurn, name + (recipient ? ' 向 ' + recipient : '') + ' 支付过路费 ' + r.toll, r.toll);
    best('决斗大奖', r.prizeTurn ?? 0, name + ' 赢走机器人奖池 ' + r.prize, r.prize ?? 0);
    if (r.firstFullTurn) best('五域齐印', r.firstFullTurn, name + ' 首次集齐五章回港', 1 / r.firstFullTurn);
  }
  return {
    name: player?.name ?? viewer, title: titleFor(rec), viewer, result, turn: state.turn, cash: player?.cash ?? 0,
    map, rules, seats, peak, stats, rows, moments: [...moments.values()].sort((a, b) => a.turn - b.turn),
    orders: rec?.commissions ?? 0, contests: rec?.contests ?? 0, hunts: rec?.hunts ?? 0,
    expanded: voyage === 'frontier' || voyage === 'storm',
  };
}

export type VoyageReport = ReturnType<typeof voyageReport>;
