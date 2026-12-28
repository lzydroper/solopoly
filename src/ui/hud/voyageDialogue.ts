import { isAiProfileId } from '../../config/aiProfiles.ts';
import type { DomainEvent } from '../../engine/events.ts';
import type { GameState } from '../../engine/state.ts';
import type { AiProfileId } from '../../types/ids.ts';

type Scene = 'buyout' | 'fortress' | 'wonder' | 'harbor' | 'full' | 'bridge' | 'trap' | 'trade' | 'win' | 'loss';

const lines: Record<AiProfileId, Record<Scene, string>> = {
  crimson: {
    buyout: '这块地，我看中很久了。', fortress: '城门已闭，过路交钱。', wonder: '让整座岛看见我的旗。',
    harbor: '补给入库，准备扩张。', full: '五岛尽收，下一站是你的城。',
    bridge: '这条路，我说了算。', trap: '敢来闯关吗？', trade: '卖了这批货，再筑一道墙。',
    win: '清场，继续前进。', loss: '下次带援军来。',
  },
  astral: {
    buyout: '星盘指向了这里。', fortress: '这座塔，正好守住星轨。', wonder: '星光落在穹顶上了。',
    harbor: '星辰指引归途。', full: '五枚印章，刚好拼成星座。',
    bridge: '换一条星轨试试。', trap: '为这条航线留个谜题。', trade: '这点盘缠够远航了。',
    win: '果然，星象没错。', loss: '看来还得再算一遍。',
  },
  emerald: {
    buyout: '好地段，值得出价。', fortress: '今后在这里收租。', wonder: '复利从今天算起。',
    harbor: '船舱满了，账也平了。', full: '五岛的货，一次结清。',
    bridge: '绕路也要算成本。', trap: '等第一位客人上门。', trade: '这批货，卖在了好价钱。',
    win: '这笔收入记到哪一栏？', loss: '记账，意外支出。',
  },
  abyss: {
    buyout: '谢谢你替我看守。', fortress: '门开着，进来试试。', wonder: '最显眼的地方最安全。',
    harbor: '没人跟上来吧？', full: '五枚印章，没惊动谁吧？',
    bridge: '绕点远路吧。', trap: '嘘，留给下一位。', trade: '钱货两清，没见过我。',
    win: '小把戏。', loss: '这回轮到我踩坑了。',
  },
  azure: {
    buyout: '航线由我接管。', fortress: '守好这座补给站。', wonder: '远处也能认出这座地标。',
    harbor: '满帆归航！', full: '五座岛的风都吹过了。',
    bridge: '这段航线今天停航。', trap: '给追兵留份见面礼。', trade: '卸完货，趁风出港。',
    win: '航道清了，起帆！', loss: '顶风了，稳住船身。',
  },
};

function sceneFor(ev: DomainEvent): Scene | null {
  switch (ev.type) {
    case 'property:boughtOut': return 'buyout';
    case 'property:evolved': return ev.branch;
    case 'harbor:settled': return ev.stamps === 5 ? 'full' : ev.stamps >= 3 ? 'harbor' : null;
    case 'bridge:toggled': return ev.isOpen ? null : 'bridge';
    case 'barricade:placed':
    case 'robot:deployed': return 'trap';
    case 'market:traded': return ev.side === 'SELL' && ev.total >= 500 ? 'trade' : null;
    case 'robot:duelResolved': return ev.won ? 'win' : 'loss';
    default: return null;
  }
}

// 每三轮最多一句。只读取已发生的公开事件，不消耗引擎随机数。
export function voyageDialogue(state: GameState, ev: DomainEvent, lastTurn: number) {
  if (state.turn - lastTurn < 3) return null;
  const id = ev.type === 'property:boughtOut' ? ev.buyerId : 'playerId' in ev ? ev.playerId : null;
  if (!id || !isAiProfileId(id)) return null;
  const actor = state.players[id];
  if (!actor || actor.isHuman) return null;
  const scene = sceneFor(ev);
  if (!scene) return null;
  return { nodeId: actor.position, message: lines[id][scene], ping: false };
}
