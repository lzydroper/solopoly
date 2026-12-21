import type { WeatherId } from '../types/ids.ts';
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
  REMOTE_UPGRADE_EXHAUSTED: '本回合远程升级/进化额度已用尽（0/{limit}）。',
  INVENTORY_FULL: '行囊已满（{current}/{limit}），请先使用或替换道具。',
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

export const APP_COPY = {
  gameTitle: '浮空秘藏',
  gameSubtitle: '硬核异形大富翁 · 云端航海图',
  scaffoldReadyNote: '工程脚手架、羊皮纸视觉令牌与纯规则底座已就绪。',
  harborSettlement: '携 {stamps} 枚印章回港清算：+{gold} 金币，+{timber} 建材，+{crystal} 秘晶。',
  propertyUpgradeCost: '升级至 Lv.{level}：{gold} 金币 + {timber} 建材 + {crystal} 秘晶。',
  inspectionSubsidy: '巡视领地获得 {gold} 金币补贴（基准产出 {percent}%）。',
  weatherEffect: '{name}（金 {gold}× / 木 {timber}× / 晶 {crystal}×）',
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
