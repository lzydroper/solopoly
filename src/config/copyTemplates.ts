import type { TerrainId, WeatherId } from '../types/ids.ts';
import type { GameErrorCode } from '../types/result.ts';

/**
 * 零漂移文案模板库（FR30）：所有数值均经 {param} 动态注入，严禁在 UI 内重复硬编码规则数字。
 */
export const ERROR_MESSAGE_TEMPLATES: Readonly<Record<GameErrorCode, string>> = {
  INVALID_PHASE: '当前回合阶段不允许此操作。',
  INVALID_ACTOR: '尚未轮到该玩家行动。',
  INVALID_COMMAND: '指令参数无效，请重试。',
  INSUFFICIENT_CASH: '金币不足，还差 {shortfall} 金币。',
  INSUFFICIENT_TIMBER: '建材不足，还差 {shortfall} 木材。',
  INSUFFICIENT_CRYSTAL: '秘晶不足，还差 {shortfall} 秘晶。',
  REMOTE_UPGRADE_EXHAUSTED: '本回合远程升级额度已用尽（0/{limit}）。',
  REMOTE_EVOLUTION_REQUIRES_BLUEPRINT: '常规免费远程升级已取消，远程升级或进化需亲身巡视或消耗「远程敕建卷」。',
  INVENTORY_FULL: '行囊已满（{current}/{limit}），请先使用或替换道具。',
  MARKET_SELL_LIMIT_REACHED: '本回合该资源的常规限售额度已用尽（剩余 {remaining}/{limit}）。',
  ITEM_NOT_OWNED: '未持有该道具。',
  ITEM_ALREADY_ACTIVE: '市场操盘书已在生效中（剩余 {turns} 回合）。',
  SHIELD_MAX_STACKED: '减伤护盾已达叠加上限（{limit} 层）。',
  BARRICADE_ALREADY_EXISTS: '当前脚下地块已部署路障。',
  ROBOT_ALREADY_EXISTS: '当前脚下地块已部署自动猜拳机器人。',
  NOT_BRIDGE_HEAD: '当前格不是战略浮桥桥头，无法施放建桥/断桥令。',
  NO_VALID_TARGET: '当前没有符合条件的合法目标。',
  PASSIVE_ITEM_AUTO_APPLIED: '强买折价券会在下次亲身强买时自动生效，无需手动施放。',
  TERRAFORM_INVALID_NODE: '起锚港、星界传送门、检查点与公共设施不可重塑地貌。',
  TALENT_ALREADY_UNLOCKED: '该领主天赋已解锁。',
  TALENT_PREREQUISITE_MISSING: '请先解锁同流派的前置天赋。',
  INSUFFICIENT_RELICS: '需持有至少 {required} 件永久遗物（不消耗）。',
  PROPERTY_MAX_LEVEL: '该领地已达最高等级。',
  INVALID_TARGET_NODE: '目标节点不符合该操作规则。',
  FACILITY_ON_COOLDOWN: '该设施仍在冷却中，剩余 {turns} 回合。',
  NO_PENDING_INTERACTION: '当前没有待处理的决策交互。',
  STORAGE_UNAVAILABLE: '当前浏览器禁用本地存储，已切换为临时内存模式。',
  SAVE_CORRUPTED: '检测到旧存档格式异常，已安全归档并回退至新局配置。',
};

export const WEATHER_NAMES: Readonly<Record<WeatherId, string>> = {
  clear: '晴空',
  crystal_tide: '晶潮',
  bountiful: '丰年',
  storm_market: '雷市',
} as const;

export const TERRAIN_DESCRIPTIONS: Readonly<Record<TerrainId, string>> = {
  start: '远征起锚点（免远征税）。经过或停留时将身上全部区域印章一次性清算为巨额金币、建材与秘晶，并推进宝库阶位！',
  checkpoint: '不可购买的区域界碑（阻断跨区连携）。经过即可盖章，带印章回起锚港按倍率结算巨额地租与物资！',
  gold: '高现金产出的黄金矿脉。可购地升级，与相邻己方领地构成鎏金连携提升过路费与回港收益。',
  timber: '出产浮空建材的翡翠林海。回港清算时提供稳定建材，是升级高阶建筑与要塞的基石。',
  crystal: '蕴藏以太秘晶的晶脉高地。高过路费且回港产出稀缺秘晶，驱动 Lv.4 进化、强买与领主天赋。',
  compound: '稀有的复合高价值矿脉。兼具丰厚金币、秘晶产出与高额过路费，是兵家必争的战略咽喉。',
  swamp: '被地貌重塑腐蚀的沼泽泥潭。地价与过路费大幅降低，但仍可保有归属并产出少量建材。',
  supply: '公共补给遗址。停留可免费补给随机战术道具或物资，触发后进入短期冷却。',
  relic: '远古秘宝圣坛。停留可发掘永久生效的稀世遗物（不占道具栏），触发后进入冷却。',
  market: '浮空黑市走私摊位。停留可低价选购稀有战术道具或领取盲盒物资，触发后进入冷却。',
  mystery: '不稳定的时空奇遇裂隙。停留将触发双分支抉择事件，带来高收益机遇或险象博弈。',
  portal: '星界单向/双向跃迁传送门。停留可选择传送至其他星门并收获额外以太秘晶。',
  hazard: '危机四伏的深渊险地。停留需支付避险损金（护盾可抵消），同时有机会拾获秘晶。',
} as const;

export const APP_COPY = {
  gameTitle: '浮空秘藏',
  gameSubtitle: '硬核异形大富翁 · 云端航海图',
  scaffoldReadyNote: '工程脚手架、羊皮纸视觉令牌与纯规则底座已就绪。',
  harborSettlement: '携 {stamps} 枚印章回港清算：+{gold} 金币，+{timber} 建材，+{crystal} 秘晶。',
  propertyUpgradeCost: '升级至 Lv.{level}：{gold} 金币 + {timber} 建材 + {crystal} 秘晶。',
  inspectionSubsidy: '巡视领地获得 {gold} 金币补贴（基准产出 {percent}%）。',
  weatherEffect: '{name}（金 {gold}× / 木 {timber}× / 晶 {crystal}×）',
  marketSurgeBadge: '操盘书 +{percent}% · 剩余 {turns} 回合',
  marketSurgeActive: '市场操盘书生效中：建材与秘晶价格 +{percent}%，剩余 {turns} 回合。',
  marketSellQuota: '本轮已售 {sold}/{limit}',
  marketUseManipulator: '使用操盘书（持有 {count}）',
  marketStallPurchaseLimit: '本摊限购 {limit} 件',
  marketBlindBoxFallback: '金币不足：保底领取 {timber} 建材',
  marketUnavailable: '当前不是你的可交易阶段。',
  itemsDrawerTitle: '道具与遗物',
  itemsBagCount: '行囊 {count}/{limit}',
  itemsUnavailable: '当前阶段不可施放此道具。',
  itemsPreRollOnly: '仅可在掷骰前施放。',
  targetingQuantumHint: '请选择己方领地、公共设施或起锚港作为传送落点（Esc 取消，不消耗道具）。',
  targetingBridgeHint: '当前桥头衔接多座浮桥，请点击高亮对端节点以翻转对应浮桥（Esc 取消）。',
  targetingEvolutionBlueprintHint:
    '请选择名下资源充足且未抵押的 Lv.1–Lv.3 领地，消耗 1 张「远程敕建卷」升级或进化（Esc 取消，不消耗道具）。',
  robotDuelPrompt: '遭遇自动猜拳机器人（当前奖池 {pool} 金币）：双方各掷 1d6，平局算机器人赢！',
  terraformPrompt: '选择要将当前脚下地块重塑成的目标地貌（保留原归属与等级）：',
  itemOverflowPrompt: '行囊已满（{limit}/{limit}），获得新道具「{name}」：请选择要替换的槽位，或弃置新道具折现 +{gold} 金币。',
  estatesDrawerTitle: '领地与抵押',
  talentsDrawerTitle: '天赋与悬赏',
  remoteQuotaBadge: '远程升级 {remaining}/{limit}',
  vaultBadge: '宝库 Lv.{level} · {name}',
  lv4EvolutionTitle: 'Lv.4 双分支进化 · {name}',
  lv4EvolutionSubtitle: '择一永久进化（消耗 {gold} 金币 + {timber} 建材 + {crystal} 秘晶）',
  aiTurnActing: '{name} 行动中…',
  victoryPromptWaiting: '{name} 已达成胜利，正在选择结案或转入无尽模式…',
  playbackBusy: '棋盘结算播演中…',
  leaderBadgeLabel: '领跑：{name}',
  leaderAllBankrupt: '全员已破产',
  rivalsPopoverTitle: '全员对手快览',
  rivalsPopoverSubtitle: '点击存活对手可平滑聚焦其当前棋子',
  rivalsBankruptStamp: '已破产',
  rivalsEmpty: '本局未配置 AI 对手。',
  tickerQuiet: '风平浪静，暂无重大战况转折。',
  tickerHistoryTitle: '近期高优战况（最近 {count} 条）',
  tickerBridgeClosed: '{actor} 斩断了「{bridge}」，航路已封！',
  tickerBridgeOpened: '{actor} 重新架通了「{bridge}」。',
  tickerHostileBuyout: '{buyer} 斥资 {gold} 金币强买接管了 {target} 的「{node}」！',
  tickerLv4Evolved: '{actor} 将「{node}」进化为 Lv.4 {branch}！',
  tickerPlunderExecuted: '{attacker} 派出掠夺蜂洗劫 {target}（+{gold} 金 / +{timber} 木 / +{crystal} 晶）！',
  tickerFortressSiphoned: '{owner} 的要塞「{node}」虹吸掠夺了 {victim} 的 {loot}！',
  tickerRobotJackpot: '{actor} 击碎「{node}」自动猜拳机器人，独吞 {pool} 金币奖池！',
  tickerRobotDestroyed: '{actor} 击碎了「{node}」的自动猜拳机器人。',
  tickerBankruptByCreditor: '{victim} 资金链断裂宣告破产！{creditor} 获 {bounty} 金币收割赏金。',
  tickerBankruptGeneral: '{victim} 资金链断裂，遗憾破产淘汰。',
  tickerAiWarning80: '急报：{aiName} 净现金已达目标 {pct}%（{cash} 金币），请及时断桥或反制！',
} as const;

export function formatTemplate(
  template: string,
  params?: Readonly<Record<string, string | number>>,
): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    if (!Object.hasOwn(params, key)) {
      return match;
    }
    const value = params[key];
    return value !== undefined ? String(value) : match;
  });
}
