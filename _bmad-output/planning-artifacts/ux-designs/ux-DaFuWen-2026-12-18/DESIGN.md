---
name: DaFuWen
description: 明亮奇幻手绘羊皮纸与云端探险航海图视觉系统，面向桌面端与移动端 Web 策略棋盘游戏《浮空秘藏 · 硬核异形大富翁》。
status: final
created: 2026-12-18
updated: 2026-12-18
sources:
  - _bmad-output/planning-artifacts/gdds/gdd-DaFuWen-2026-12-18/gdd.md
  - _bmad-output/planning-artifacts/epics.md
  - _bmad-output/planning-artifacts/gdds/gdd-DaFuWen-2026-12-18/decision-log.md
colors:
  surface-sky: '#DCEEF8'
  surface-cloud: '#FFFDF7'
  surface-parchment: '#F4EAD5'
  surface-parchment-alt: '#E8D8B9'
  surface-parchment-deep: '#D9C5A0'
  ink-primary: '#3A2B1F'
  ink-secondary: '#614B38'
  ink-muted: '#7C6652'
  ink-inverse: '#FFFDF7'
  primary: '#D4942A'
  primary-hover: '#E2A63C'
  primary-deep: '#8C5810'
  border-hairline: '#C9B491'
  border-bronze: '#9E7438'
  timber: '#7A4F2B'
  danger: '#B52B24'
  danger-soft: '#F7D9D4'
  warning: '#945105'
  warning-soft: '#F9E6C4'
  success: '#1F6E4A'
  success-soft: '#D5ECD9'
  crystal: '#286299'
  crystal-soft: '#D5E7F5'
  relic: '#6B3FA0'
  relic-soft: '#E8DCF5'
  island-harbor: '#E8DFC8'
  island-glacier: '#CBE3EE'
  island-peninsula: '#F3DFB2'
  island-lava: '#EFC9BA'
  island-reef: '#CBE0CE'
  island-peak: '#DED2E8'
  player-human: '#1B5E9E'
  player-ai-crimson: '#C4322B'
  player-ai-astral: '#6A3FA0'
  player-ai-emerald: '#1D7A52'
  player-ai-abyss: '#3E4C59'
  player-ai-azure: '#C26D18'
  scrim-ink: '#2A1E15'
  fog-cloud: '#F7F1E3'
typography:
  display:
    fontFamily: '"Songti SC", "STSong", "Noto Serif SC", "Source Han Serif SC", "SimSun", Georgia, serif'
    fontSize: 32px
    fontWeight: '700'
    lineHeight: '1.2'
    letterSpacing: 0.04em
  heading:
    fontFamily: '"Songti SC", "STSong", "Noto Serif SC", "Source Han Serif SC", "SimSun", Georgia, serif'
    fontSize: 20px
    fontWeight: '700'
    lineHeight: '1.3'
    letterSpacing: 0.02em
  title:
    fontFamily: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, -apple-system, sans-serif'
    fontSize: 16px
    fontWeight: '600'
    lineHeight: '1.35'
    letterSpacing: 0.01em
  body:
    fontFamily: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, -apple-system, sans-serif'
    fontSize: 14px
    fontWeight: '400'
    lineHeight: '1.55'
    letterSpacing: 0em
  label:
    fontFamily: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, -apple-system, sans-serif'
    fontSize: 13px
    fontWeight: '600'
    lineHeight: '1.3'
    letterSpacing: 0.03em
  caption:
    fontFamily: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, -apple-system, sans-serif'
    fontSize: 12px
    fontWeight: '400'
    lineHeight: '1.4'
    letterSpacing: 0.01em
  numeric-hud:
    fontFamily: '"SF Mono", "Cascadia Mono", "Consolas", "PingFang SC", ui-monospace, monospace'
    fontSize: 18px
    fontWeight: '700'
    lineHeight: '1.1'
    letterSpacing: 0em
  numeric-badge:
    fontFamily: '"SF Mono", "Cascadia Mono", "Consolas", "PingFang SC", ui-monospace, monospace'
    fontSize: 12px
    fontWeight: '700'
    lineHeight: '1.0'
    letterSpacing: 0em
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 10px
  lg: 14px
  xl: 20px
  full: 9999px
spacing:
  '1': 4px
  '2': 8px
  '3': 12px
  '4': 16px
  '5': 20px
  '6': 24px
  '8': 32px
  '10': 40px
  '12': 48px
  safe-margin-desktop: 16px
  safe-margin-mobile: 12px
  touch-min: 44px
components:
  atlas-button-primary:
    background: '{colors.primary}'
    backgroundHover: '{colors.primary-hover}'
    text: '{colors.ink-primary}'
    border: '{colors.border-bronze}'
    radius: '{rounded.md}'
    minHeight: '{spacing.touch-min}'
    paddingX: '{spacing.5}'
    typography: '{typography.label}'
  atlas-button-secondary:
    background: '{colors.surface-cloud}'
    backgroundHover: '{colors.surface-parchment-alt}'
    text: '{colors.ink-primary}'
    border: '{colors.border-bronze}'
    radius: '{rounded.md}'
    minHeight: '{spacing.touch-min}'
    paddingX: '{spacing.4}'
    typography: '{typography.label}'
  atlas-button-danger:
    background: '{colors.danger}'
    backgroundHover: '{colors.ink-primary}'
    text: '{colors.ink-inverse}'
    border: '{colors.ink-primary}'
    radius: '{rounded.md}'
    minHeight: '{spacing.touch-min}'
    paddingX: '{spacing.4}'
    typography: '{typography.label}'
  hud-top-bar:
    background: '{colors.surface-parchment}'
    border: '{colors.border-bronze}'
    text: '{colors.ink-primary}'
    accent: '{colors.primary}'
    stampLit: '{colors.danger}'
    stampEmpty: '{colors.surface-parchment-deep}'
    paddingX: '{spacing.3}'
    paddingY: '{spacing.2}'
    numericTypography: '{typography.numeric-hud}'
  rival-glance-popover:
    background: '{colors.surface-cloud}'
    border: '{colors.border-bronze}'
    divider: '{colors.border-hairline}'
    alertTint: '{colors.warning-soft}'
    radius: '{rounded.lg}'
    padding: '{spacing.3}'
    typography: '{typography.body}'
  battle-ticker-bar:
    background: '{colors.surface-parchment-alt}'
    border: '{colors.border-hairline}'
    text: '{colors.ink-primary}'
    alertBackground: '{colors.danger-soft}'
    alertText: '{colors.danger}'
    radius: '{rounded.full}'
    paddingX: '{spacing.3}'
    typography: '{typography.caption}'
  camera-control-rail:
    background: '{colors.surface-cloud}'
    border: '{colors.border-bronze}'
    icon: '{colors.ink-primary}'
    activeBackground: '{colors.primary}'
    radius: '{rounded.lg}'
    buttonSize: '{spacing.touch-min}'
    gap: '{spacing.2}'
  map-node-tile:
    fillBase: '{colors.surface-cloud}'
    strokeInk: '{colors.ink-primary}'
    dangerRing: '{colors.danger}'
    tollTagBackground: '{colors.danger}'
    tollTagText: '{colors.ink-inverse}'
    mortgageTint: '{colors.surface-parchment-deep}'
    badgeTypography: '{typography.numeric-badge}'
    radius: '{rounded.md}'
  map-synergy-bridge:
    synergyLine: '{colors.primary}'
    bridgeOpen: '{colors.timber}'
    bridgeClosed: '{colors.ink-muted}'
    fogFill: '{colors.fog-cloud}'
    secretBadge: '{colors.relic}'
  node-hover-tooltip:
    background: '{colors.surface-cloud}'
    border: '{colors.border-bronze}'
    text: '{colors.ink-primary}'
    muted: '{colors.ink-secondary}'
    radius: '{rounded.md}'
    padding: '{spacing.3}'
    typography: '{typography.caption}'
  bottom-action-dock:
    background: '{colors.surface-parchment}'
    border: '{colors.border-bronze}'
    tabActive: '{colors.primary}'
    tabIdle: '{colors.surface-parchment-alt}'
    text: '{colors.ink-primary}'
    radius: '{rounded.lg}'
    minHeight: '{spacing.touch-min}'
    gap: '{spacing.2}'
  drawer-panel:
    background: '{colors.surface-cloud}'
    headerBackground: '{colors.surface-parchment}'
    border: '{colors.border-bronze}'
    divider: '{colors.border-hairline}'
    radius: '{rounded.xl}'
    padding: '{spacing.4}'
    titleTypography: '{typography.heading}'
  junction-lookahead-card:
    background: '{colors.surface-cloud}'
    border: '{colors.border-bronze}'
    opportunityTint: '{colors.success-soft}'
    dangerTint: '{colors.danger-soft}'
    secretTint: '{colors.relic-soft}'
    radius: '{rounded.lg}'
    padding: '{spacing.3}'
    typography: '{typography.body}'
  context-decision-modal:
    background: '{colors.surface-parchment}'
    cardInner: '{colors.surface-cloud}'
    border: '{colors.border-bronze}'
    scrim: '{colors.scrim-ink}'
    radius: '{rounded.xl}'
    padding: '{spacing.5}'
    titleTypography: '{typography.heading}'
  debt-liquidation-sheet:
    background: '{colors.surface-parchment}'
    alertHeader: '{colors.danger-soft}'
    alertText: '{colors.danger}'
    progressFill: '{colors.success}'
    border: '{colors.danger}'
    radius: '{rounded.xl}'
    padding: '{spacing.4}'
    numericTypography: '{typography.numeric-hud}'
  targeting-mode-banner:
    background: '{colors.ink-primary}'
    text: '{colors.ink-inverse}'
    accent: '{colors.primary}'
    validHighlight: '{colors.success}'
    invalidMuted: '{colors.ink-muted}'
    radius: '{rounded.full}'
    paddingX: '{spacing.4}'
    typography: '{typography.label}'
  compendium-record-modal:
    background: '{colors.surface-parchment}'
    cardUnlocked: '{colors.surface-cloud}'
    cardLocked: '{colors.surface-parchment-alt}'
    border: '{colors.border-bronze}'
    accent: '{colors.primary-deep}'
    radius: '{rounded.xl}'
    padding: '{spacing.5}'
    titleTypography: '{typography.heading}'
  onboarding-hint-toast:
    background: '{colors.surface-cloud}'
    border: '{colors.primary}'
    text: '{colors.ink-primary}'
    badge: '{colors.primary-deep}'
    radius: '{rounded.lg}'
    padding: '{spacing.3}'
    typography: '{typography.body}'
---

# DESIGN.md — 《浮空秘藏 · 硬核异形大富翁》(DaFuWen)

> **视觉权威声明**：本文件为 DaFuWen v1.0 唯一视觉识别契约（Visual Identity Contract），定义色彩、排版、布局、层级、形态与组件外观；交互流程、状态流转与微文案规范见同级文档 [EXPERIENCE.md](./EXPERIENCE.md)。经确认，全部 17 个界面均采用纯脊柱文字契约（Spine-Only）交付，未生成视觉原型；后续如增补视觉草图或高保真稿，发生冲突时以本文件与 `EXPERIENCE.md` 为准。

---

## Brand & Style

DaFuWen 彻底告别原型的“暗黑纯色块 + 零散系统 Emoji”观感，确立 **「明亮奇幻手绘羊皮纸 · 云端探险航海图（Bright Fantasy Hand-Drawn Parchment & Skyward Cartography）」** 美学基调，并落点于 **「高级有趣」** 的收藏级桌游图册气质 `[ASSUMPTION]`：

- **何为「高级」**：它像一卷摊开在洒满阳光的船长室橡木桌上的鎏金古航海图。温暖的象牙羊皮纸底色取代刺眼纯白，深褐色复古墨线勾勒等高线与岛屿悬崖，克制的黄铜细边框、火漆印章浮雕感与清晰排版层级让 64–72 格高密度策略信息保持从容呼吸感，长时间 30–45 分钟思考绝不视觉疲劳。
- **何为「有趣」**：精致绝不等于沉闷的金融报表。云端之间漂浮着轻盈水彩云影，罗盘指针随视线微摆，六座浮空岛各自晕染通透的手绘水彩色调；木质骰子滚落、火漆印章压印回弹、起锚港清算的鎏金金币瀑布与手绘矢量遗物图标，让每一次囤积与断桥算计都带有桌游微缩模型般的灵动触感。
- **单主题专注 `[ASSUMPTION]`**：v1.0 专注打磨**单一明亮羊皮纸日间主题**，不提供暗色模式切换，将有限美术预算 100% 倾注于高辨识度水彩岛屿与手绘矢量资产。

---

## Colors

色彩系统以**低饱和度暖底衬托高辨识度策略信号**为核心纪律：画布保持明澈晴空与暖羊皮纸，只有玩家归属、高危过路费警戒与稀有资源允许使用高饱和色相。

### 基础画布、墨色与鎏金主色

| 角色 | Token | Hex | 用途 | 禁用场景 |
|---|---|---|---|---|
| 晴空画布底 | `surface-sky` | `#DCEEF8` | 地图外围云海天幕底色 | 禁止直接承载正文段落 |
| 云雾高光面 | `surface-cloud` | `#FFFDF7` | 浮层内卡、未抵押地节点底、悬停浮卡、抽屉主体 | 禁止作为全屏纯白刺眼背景 |
| 主羊皮纸面 | `surface-parchment` | `#F4EAD5` | 顶栏、大厅背景、弹窗主底、底部行动栏 | 禁止叠加高饱和霓虹描边 |
| 次羊皮纸面 | `surface-parchment-alt` | `#E8D8B9` | 折叠态标签、表格头、未解锁图鉴卡、战况条 | 禁止承载次级弱色小字 |
| 凹陷羊皮纸 | `surface-parchment-deep` | `#D9C5A0` | 按压态、未亮灯印章槽、已抵押地块蒙层 | 禁止承载关键数值文案 |
| 复古主墨色 | `ink-primary` | `#3A2B1F` | 主标题、正文、地图等高线、矢量图标主描边 | 禁止替换成纯黑 `#000000` |
| 次级褐墨 | `ink-secondary` | `#614B38` | 副标题、说明性元数据、辅助规则文案 | 禁止用于危险警示 |
| 弱化浅墨 | `ink-muted` | `#7C6652` | 禁用态文字、装饰性经纬刻度、已关闭浮桥虚线 | 禁止用于可读性关键的 HUD 数值 |
| 反白象牙字 | `ink-inverse` | `#FFFDF7` | 朱红危险按钮、过路费标价牌、选目标深色横幅文字 | 禁止直接置于浅黄 `primary` 之上 |
| 鎏金主强调 | `primary` | `#D4942A` | 主按钮底色（配 `ink-primary` 字）、连携鎏金航线、金币高亮 | 禁止在其上使用白色文字（对比不足） |
| 鎏金悬停态 | `primary-hover` | `#E2A63C` | 主按钮悬停/聚焦态 | 禁止用于正文文字颜色 |
| 深铜文本金 | `primary-deep` | `#8C5810` | 羊皮纸上的金色强调文字、链接、图鉴解锁徽章 | 禁止大面积铺底替代主羊皮纸 |
| 羊皮纸细框 | `border-hairline` | `#C9B491` | 卡片内部分隔线、列表行线 | 禁止作为交互按钮主边框 |
| 黄铜装帧框 | `border-bronze` | `#9E7438` | 顶栏/弹窗/抽屉外框、活动选项卡描边 | 禁止用于非交互静态图标 |
| 原木色 | `timber` | `#7A4F2B` | 建材图标、开启态木石浮桥、骰盘装饰 | 禁止与主墨色混用于正文 |

### 语义信号色（配浅色底板）

| 角色 | Token | Hex | 浅底 Token | 浅底 Hex | 用途 |
|---|---|---|---|---|---|
| 朱红高危 | `danger` | `#B52B24` | `danger-soft` | `#F7D9D4` | 高危过路费环（≥30% 现金或 Lv.4）、火漆印章亮灯、债务缺口、断桥、破产 |
| 琥珀警戒 | `warning` | `#945105` | `warning-soft` | `#F9E6C4` | 野外远征税、AI 逼近 80% 现金预警、冷却提醒 |
| 翡翠增益 | `success` | `#1F6E4A` | `success-soft` | `#D5ECD9` | 回港清算收益、己方免税安全区、合法施放目标高亮、债务凑足进度 |
| 秘晶天蓝 | `crystal` | `#286299` | `crystal-soft` | `#D5E7F5` | 秘晶资源、星界传送门、晶潮天象、信息类提示 |
| 秘宝绛紫 | `relic` | `#6B3FA0` | `relic-soft` | `#E8DCF5` | 永久遗物、奇遇裂隙、Lv.4 奇观光晕、未勘探秘境标记 |

### 六大浮空岛水彩分区底色（地图画布专用）`[ASSUMPTION]`

| 岛屿区域 | Token | Hex | 水彩意象 |
|---|---|---|---|
| 破碎港湾（起锚中枢） | `island-harbor` | `#E8DFC8` | 暖砂石港湾 |
| 北境冰渊峡谷 | `island-glacier` | `#CBE3EE` | 冰渊青蓝水彩 |
| 东海黄金半岛 | `island-peninsula` | `#F3DFB2` | 暖阳金赭石 |
| 南疆熔岩迷宫 | `island-lava` | `#EFC9BA` | 陶土熔岩浅红 |
| 西域沉船暗礁 | `island-reef` | `#CBE0CE` | 海沫翡翠浅绿 |
| 中央浮空险峰 | `island-peak` | `#DED2E8` | 云巅淡堇紫 |

### 六位玩家棋子识别色与双重编码（颜色 + 专属纹章）`[ASSUMPTION]`

| 角色 | Token | Hex | 专属纹章形态（色盲安全） |
|---|---|---|---|
| 人类领主 | `player-human` | `#1B5E9E` | 皇家钴蓝 · 八角罗盘徽 |
| `🔥 赤焰霸主` | `player-ai-crimson` | `#C4322B` | 赤焰朱红 · 锯齿火焰徽 |
| `🔭 星穹大贤` | `player-ai-astral` | `#6A3FA0` | 星穹绛紫 · 环状星盘徽 |
| `💎 翡翠财阀` | `player-ai-emerald` | `#1D7A52` | 翡翠翠绿 · 菱形切面徽 |
| `🦊 深渊刺客` | `player-ai-abyss` | `#3E4C59` | 深渊铁青 · 尖耳狐面徽 |
| `⚓ 沧澜行商` | `player-ai-azure` | `#C26D18` | 沧澜古铜 · 船锚双钩徽 |

### 遮罩与云雾基准色

- `scrim-ink` (`#2A1E15`)：仅以透明度叠加使用——弹窗模态遮罩取 `55%` 不透明度，选目标全图压暗取 `30%` 不透明度，严禁完全涂黑遮死航海图。
- `fog-cloud` (`#F7F1E3`)：以 `88%` 不透明度渲染 10 处未勘探秘境的手绘云雾覆盖层，搭配 `{colors.relic}` 罗盘问号徽章。

### 对比度与无障碍色彩硬性指标

- **文本对比度实测达标（WCAG AA ≥ 4.5:1）**：
  - `{colors.ink-primary}` 于 `{colors.surface-parchment}`：**11.4:1**；于 `{colors.surface-parchment-alt}`：**9.7:1**；于 `{colors.surface-cloud}`：**13.3:1**。
  - `{colors.ink-secondary}` 于 `{colors.surface-parchment}`：**6.8:1**；于 `{colors.surface-parchment-alt}`：**5.8:1**。
  - `{colors.ink-primary}` 于 `{colors.primary}`（鎏金主按钮）：**5.2:1**；于 `{colors.primary-hover}`：**6.1:1**。
  - `{colors.primary-deep}` 于 `{colors.surface-parchment}`：**5.0:1**。
  - `{colors.danger}` / `{colors.warning}` / `{colors.success}` / `{colors.crystal}` / `{colors.relic}` 于 `{colors.surface-parchment}` 均介于 **5.1:1 – 6.2:1**；配 `{colors.ink-inverse}` 反白字时均介于 **6.0:1 – 7.3:1**。
- **双重编码原则**：严禁单凭色相传达核心状态。所有玩家归属绑定「色相 + 纹章轮廓」，所有高危地块绑定「朱红环 + 骷髅/警告图标 + 常驻过路费数字牌」，所有 5 类资源绑定「专属手绘矢量图标 + 色相」，保证红绿色弱玩家清晰直读。

---

## Typography

严格遵守零外部 CDN 约束（无 Google Fonts 或外链字体阻塞，保障 Cloudflare Pages `< 2.0s` 首屏秒开），采用**本地精选宋体/衬线 + 无衬线系统字体回退栈 + 等宽数字排版** `[ASSUMPTION]`：

| 角色 Token | 字族方向 | 尺寸 | 字重 | 行高 | 字距 | 适用场景 |
|---|---|---|---|---|---|---|
| `typography.display` | 本地中文衬线栈 | `32px` | `700` | `1.2` | `0.04em` | 大厅主标题、胜负横幅、宝库晋升大标题 |
| `typography.heading` | 本地中文衬线栈 | `20px` | `700` | `1.3` | `0.02em` | 弹窗标题、抽屉标题、六大岛屿海图标注 |
| `typography.title` | 本地中文无衬线栈 | `16px` | `600` | `1.35` | `0.01em` | 地块详情名、奇遇事件名、AI 对手名、道具名 |
| `typography.body` | 本地中文无衬线栈 | `14px` | `400` | `1.55` | `0em` | 规则说明、航海日志微文案、事件描述、引导气泡 |
| `typography.label` | 本地中文无衬线栈 | `13px` | `600` | `1.3` | `0.03em` | 按钮文案、抽屉标签、岔路标签、快捷键帽 |
| `typography.caption` | 本地中文无衬线栈 | `12px` | `400` | `1.4` | `0.01em` | 次要统计、冷却说明、悬停浮卡副文（移动端字号下限 `12px`） |
| `typography.numeric-hud` | 等宽数字栈 | `18px` | `700` | `1.1` | `0em` | 顶栏净现金、胜利进度、黑市价格、债务缺口 |
| `typography.numeric-badge` | 等宽数字栈 | `12px` | `700` | `1.0` | `0em` | 节点等级 `★/MAX`、过路费标价牌、倒计时、上浮飘字 |

- **等宽数字铁律**：所有动态跳变数值（现金、过路费、印章倍率、黑市实时价、回合数、清算倒计）必须启用 `font-variant-numeric: tabular-nums` 并应用 `{typography.numeric-hud}` 或 `{typography.numeric-badge}`，防止数字更新时横向抖动。
- **单一事实源绑定**：UI 排版绝不硬编码任何数值文案，所有过路费、印章倍率、冷却回合与天赋门槛全部由单一规则配置动态注入。

---

## Layout & Spacing

基于 **4px / 8px 空间网格**（`spacing.1` 至 `spacing.12`），核心设计目标是**让 64–72 格《浮空群岛 v2.0》航海图在任何屏幕上都占据 ≥ 72% 的连续可视面积**。

### 桌面端布局（宽屏 `≥ 1024px`）

- **全屏地图画布**：100% 视口铺底，四边保留 `{spacing.safe-margin-desktop}`（`16px`）浮动 HUD 呼吸留白。
- **顶部常驻区**：`hud-top-bar` 居顶横贯（最大高度 `56px`），下方贴合胶囊状 `battle-ticker-bar`（高度 `32px`，仅在有战况或 AI 回合时凸显）。
- **右侧镜头区**：`camera-control-rail` 垂直悬浮于右侧中上区（距右边缘 `{spacing.safe-margin-desktop}`），不遮挡右下角岛屿。
- **底部交互区**：`bottom-action-dock` 居中悬浮于底部，左侧为 `1–4` 号抽屉开关，右侧为主掷骰/结束回合操作区；`drawer-panel` 向上展开，最大高度限定在视口 `38%`（约 `320px`）且单开互斥，绝不遮挡地图中央枢纽。

### 移动端布局（竖屏 `< 768px` 与横屏）

- **安全区硬约束**：所有贴边 HUD 容器必须应用 `env(safe-area-inset-top / bottom / left / right)` 并叠加 `{spacing.safe-margin-mobile}`（`12px`），严格避让刘海屏、灵动岛、圆角裁切与底部系统手势横条。
- **竖屏（Portrait）**：
  - 顶栏压缩为双行紧凑条（首行：现金进度条 + 宝库 + 5 印章；次行：回合/天气 + 领跑 AI 摘要 + 菜单），总高 `≤ 76px`。
  - 所有高频操作（投骰、岔路卡片、购地/强买按钮、结束回合、4 抽屉导航）严格沉底于**拇指自然可达区（屏幕下 1/3）**。
  - `drawer-panel` 呈底部半屏抽屉（最高占视口 `52%`），支持下滑或点遮罩收起。
- **横屏（Landscape）**：
  - 顶栏回归单行精简态（`≤ 48px`）；右侧保留紧贴安全区的竖向主行动键（投骰/结束回合）与镜头工具条；底部收缩为单行 `44px` 抽屉条，最大化横向六岛群览视野。
- **触控底线**：全端可点击控件最小热区 `≥ {spacing.touch-min}`（`44×44px`），相邻按钮间距 `≥ {spacing.2}`（`8px`）以杜绝误触。

---

## Elevation & Depth

本系统摒弃冷冰冰的纯黑科技投影，使用**剪纸叠层（Paper-Cut Layering）+ 暖褐墨影（Warm Sepia Shadow）+ 火漆压印浮雕**传达空间深度 `[ASSUMPTION]`：

- **Z-0 晴空与云海画布**：`{colors.surface-sky}` 基底 + 低不透明度漂浮云影（无投影）。
- **Z-1 浮空岛屿与悬崖**：六大水彩岛屿边缘带有手绘双层墨线与向东南偏移的暖褐悬崖厚度层（`rgba(58, 43, 31, 0.14)`），营造浮空漂浮感。
- **Z-2 地图节点、连携线与棋子**：节点自带轻纸片阴影（`0 2px 6px rgba(58, 43, 31, 0.16)`）；棋子底部带椭圆接触影；高危地块叠加脉动朱红警戒环（`{colors.danger}`）。
- **Z-3 常驻悬浮 HUD（顶栏、镜头条、战况条、底部行动栏）**：`{colors.surface-parchment}` 配 `1.5px` `{colors.border-bronze}` 边框 + 柔和暖影（`0 4px 14px rgba(58, 43, 31, 0.16)`）+ 内侧 `1px` 象牙高光（`{colors.surface-cloud}`），呈精装航海图册页片质感。
- **Z-4 展开抽屉、悬停浮卡、对手快览与岔路预判卡**：升浮于 `{colors.surface-cloud}`，中等暖影（`0 10px 24px rgba(58, 43, 31, 0.22)`），与底图形成清晰前后分离。
- **Z-5 模态决策弹窗、债务赎身面板与图鉴**：背景覆以 `55%` 不透明度 `{colors.scrim-ink}` 暖暗纱罩（仍可隐约透视下方地图局势），主体带深度装帧阴影（`0 18px 40px rgba(42, 30, 21, 0.34)`）。**严格单层互斥，禁止双层弹窗堆叠**。
- **Z-6 瞬时反馈层**：新手轻引导气泡、上浮数值飘字与回港清算金币粒子，永不拦截关键操作之外的视野。

---

## Shapes

形体语言平衡**古籍装帧的克制折角**与**桌游配件的圆润手感** `[ASSUMPTION]`：

- **圆角梯度**：
  - `{rounded.sm}`（`4px`）：快捷键帽、过路费标价签、进度条内部填充条。
  - `{rounded.DEFAULT}` / `{rounded.md}`（`8px` / `10px`）：地图节点牌、主/次/危险按钮、悬停浮卡。
  - `{rounded.lg}`（`14px`）：岔路预判卡、对手快览浮层、右侧镜头条、新手引导气泡。
  - `{rounded.xl}`（`20px`）：模态弹窗、图鉴大窗、底部抽屉上圆角（移动端底部贴边处取 `0px`）。
  - `{rounded.full}`（`9999px`）：火漆印章圆徽（外缘配手绘波浪锯齿装饰）、玩家棋子底座、战况胶囊条、选目标横幅。
- **航海图特征装饰**：模态弹窗与图鉴标题栏四角允许点缀极轻的 `1px` 黄铜角饰（L 型细线，占比 `< 12px`），传递精装航海日志辨识度，但不侵占文字排版区。
- **统一手绘矢量图标纪律**：全部 12 类地形、Lv.1–4 建筑与双分支奇观、12 件道具、10 件遗物、5 枚印章与 6 枚棋子纹章均采用统一 `2px` `{colors.ink-primary}` 墨线描边 + 通透水彩填色的 SVG 手绘矢量资产，**严格禁止混用原生系统 Emoji**（文档中为便于文字指代保留的图标符号，在渲染层全部映射为对应手绘 SVG 资产）。

---

## Components

以下 18 个组件覆盖全部屏幕与地图 HUD，组件名与 YAML Frontmatter `components` 及 `EXPERIENCE.md` `## Component Patterns` 保持严格 1:1 一致：

| 组件名 | 结构组成 | 色彩与排版令牌 | 尺寸与视觉状态 |
|---|---|---|---|
| `atlas-button-primary` | 实心鎏金底 + `1.5px` 黄铜框 + 顶部 `1px` 内高光 + 可选左侧矢量图标 | 底 `{colors.primary}`，悬停 `{colors.primary-hover}`，字 `{colors.ink-primary}`，`{typography.label}` | 最小高 `{spacing.touch-min}`，左右内距 `{spacing.5}`，圆角 `{rounded.md}`；按下下沉 `1px`；禁用降为 `{colors.surface-parchment-deep}` + `{colors.ink-muted}` |
| `atlas-button-secondary` | 象牙羊皮纸底 + `1.5px` 黄铜描边 | 底 `{colors.surface-cloud}`，悬停 `{colors.surface-parchment-alt}`，字 `{colors.ink-primary}`，`{typography.label}` | 最小高 `{spacing.touch-min}`，圆角 `{rounded.md}`；聚焦显 `2px` `{colors.primary-deep}` 外轮廓环 |
| `atlas-button-danger` | 实心朱红底 + 深墨描边，专用于破坏性/高危不可逆操作 | 底 `{colors.danger}`，字 `{colors.ink-inverse}`，框 `{colors.ink-primary}`，`{typography.label}` | 最小高 `{spacing.touch-min}`，圆角 `{rounded.md}`；长按确认时内部自左向右填充深墨进度条 |
| `hud-top-bar` | 现金储备/胜利目标条（带当前现金与目标额）、宝库阶数徽章、5 枚火漆印章槽、回合与天象天气牌、领跑 AI 迷你徽章、菜单按钮 | 底 `{colors.surface-parchment}`，框 `{colors.border-bronze}`，数值 `{typography.numeric-hud}`，亮灯印章 `{colors.danger}`，未亮 `{colors.surface-parchment-deep}` | 桌面单行 `52–56px`；移动竖屏紧凑双行 `≤ 76px`；领跑 AI 现金 ≥ 80% 时其徽章切换 `{colors.warning-soft}` 底 + `{colors.warning}` 脉冲描边 |
| `rival-glance-popover` | 顶栏下方锚定卡片，列举 1–5 位 AI 性格纹章、净现金（含目标占比条）、已盖印章数、领地数与破产淘汰灰章 | 底 `{colors.surface-cloud}`，框 `{colors.border-bronze}`，分隔 `{colors.border-hairline}`，`{typography.body}` + `{typography.numeric-badge}` | 宽 `280–340px`（移动满宽减双倍安全边距），圆角 `{rounded.lg}`；破产 AI 降为 `55%` 不透明度并加盖「已破产」墨戳 |
| `battle-ticker-bar` | 单行关键战况摘要（图标 + 简讯，点击展开最近 10 条简明战史；遵循固定播演节奏，不挂载倍速或一键快进控件） | 常态 `{colors.surface-parchment-alt}` + `{colors.ink-primary}`；高优警戒（80% 现金/被掠夺/断桥/机器人爆奖）切 `{colors.danger-soft}` + `{colors.danger}`，`{typography.caption}` | 高 `32px`，圆角 `{rounded.full}`；无高优消息时可轻隐至仅留最近一条日志 |
| `camera-control-rail` | 纵向排列 4–5 枚图标按钮：聚焦棋子（`F`）、全图总览（`M`）、放大（`+`）、缩小（`-`）、快捷图鉴 | 底 `{colors.surface-cloud}`，框 `{colors.border-bronze}`，图标 `{colors.ink-primary}`，激活追踪态底 `{colors.primary}` | 单键 `{spacing.touch-min}`（`44×44px`），间距 `{spacing.2}`，外框圆角 `{rounded.lg}`；缩放至极限 `0.22×` / `2.0×` 时对应键置灰禁用 |
| `map-node-tile` | 异形地图节点基底（按所属岛屿水彩着底）、居中手绘地形/建筑矢量图、归属玩家色边与纹章角标、常驻状态微标（`★/MAX`、`⏳`、`🔒`、`✅`、路障归属标、自动猜拳机器人图标及实时奖池金徽）、高危朱红环与外置过路费红牌、多棋子环形扇开锚点 | 基底 `{colors.surface-cloud}`，描边 `{colors.ink-primary}`，高危环 `{colors.danger}`，标价牌底 `{colors.danger}` + 字 `{colors.ink-inverse}`，`{typography.numeric-badge}` | 节点标准径 `48–56px`（随缩放清晰矢量化）；已抵押覆 `{colors.surface-parchment-deep}` 斜纹与锁徽；高危条件（过路费 ≥ 现金 30% 或 Lv.4 要塞）触发朱红双环与常驻价格牌；机器人奖池牌采用 `{colors.warning-soft}` 底 + `{colors.warning}` 描边 + 等宽数字 |
| `map-synergy-bridge` | 三类地图拓扑叠加层：① 同属相邻领地间鎏金连携光脉；② 7–8 座木石/符文浮桥（开启实木桥板 / 关闭断裂虚线与桥墩）；③ 10 处未勘探秘境云雾与罗盘问号徽 | 连携线 `{colors.primary}`，开桥 `{colors.timber}`，断桥 `{colors.ink-muted}`，云雾 `{colors.fog-cloud}`（88% 不透明），问号徽 `{colors.relic}` | 连携线宽 `3–4px` 带轻微流光（减少动态模式下改为静态实金线）；首登揭开后云雾消散露地貌 |
| `node-hover-tooltip` | 仅桌面端悬停显示：地块名 + 地形标、归属玩家纹章、实时过路费拆解（基准/连携/咽喉/危机倍率）、预计产出、冷却状态 | 底 `{colors.surface-cloud}`，框 `{colors.border-bronze}`，主字 `{colors.ink-primary}`，次字 `{colors.ink-secondary}`，`{typography.caption}` | 最大宽 `240px`，内距 `{spacing.3}`，圆角 `{rounded.md}`；自动避让视口边缘，绝不拦截点击 |
| `bottom-action-dock` | 左侧 4 枚带快捷键角标（`1–4`）的抽屉按钮（道具与遗物 / 浮空黑市 / 领地与抵押 / 天赋与悬赏，含红点或数量徽标）+ 右侧主行动区（投骰 / 结束回合按钮） | 底 `{colors.surface-parchment}`，框 `{colors.border-bronze}`，激活抽屉标签 `{colors.primary}`，常态 `{colors.surface-parchment-alt}` | 最小高 `56px`，每项热区 `≥ {spacing.touch-min}`，圆角 `{rounded.lg}`；AI 回合时主投骰键自动切换为只读等待态 |
| `drawer-panel` | 标题栏（标题 + 关键计数如 `背包 5/8` 或 `远程升级 1/1` + 关闭键）+ 内部滚动网格/列表区 | 标题底 `{colors.surface-parchment}`，内容底 `{colors.surface-cloud}`，框 `{colors.border-bronze}`，分隔 `{colors.border-hairline}`，`{typography.heading}` | 上圆角 `{rounded.xl}`，内距 `{spacing.4}`；桌面最大高 `38vh`，移动竖屏最大高 `52vh`；空态展示暖墨引导插文 |
| `junction-lookahead-card` | 底部悬浮岔路抉择组：含标题「选择行进方向（剩余 N 步）」与 2–3 张并排/纵向方向卡，每张卡含方向箭标 + 前方 3–6 步核心标签（检查点、未勘探秘境、高危过路费标价、公共设施） | 底 `{colors.surface-cloud}`，框 `{colors.border-bronze}`，机会标签 `{colors.success-soft}`/`{colors.success}`，危险标签 `{colors.danger-soft}`/`{colors.danger}`，秘境标签 `{colors.relic-soft}`/`{colors.relic}` | 圆角 `{rounded.lg}`，单卡内距 `{spacing.3}`，点击热区全卡覆盖（高 `≥ 64px`）；桌面悬停或移动选中时地图同步高亮该分支前方路径 |
| `context-decision-modal` | 居中羊皮纸装帧卡：图标徽章 + 衬线标题 + 关键数值对比块（内置 `{colors.surface-cloud}` 子卡）+ 底部主/次决策按钮组 | 主底 `{colors.surface-parchment}`，内卡 `{colors.surface-cloud}`，框 `{colors.border-bronze}`，遮罩 `{colors.scrim-ink}`（55%），`{typography.heading}` | 最大宽 `460px`（移动 `92vw`），圆角 `{rounded.xl}`，内距 `{spacing.5}`；Lv.4 进化与奇遇二选一采用双栏并排对比卡（移动竖屏自动叠排） |
| `debt-liquidation-sheet` | 顶部朱红警戒头（应付债务 / 当前现金 / 仍缺金额）+ 绿色偿债达标进度条 + 物资抛售区（建材/秘晶步进器）+ 可抵押领地勾选表（标注要塞保护提示）+ 底部「完成清偿」/「宣告破产」按钮 | 主底 `{colors.surface-parchment}`，警示头 `{colors.danger-soft}` + `{colors.danger}`，进度条 `{colors.success}`，外框 `2px` `{colors.danger}`，`{typography.numeric-hud}` | 圆角 `{rounded.xl}`，内距 `{spacing.4}`；缺口未清零前「完成清偿」禁用，一旦 `当前现金 ≥ 债务` 立即亮起翡翠绿可点击态 |
| `targeting-mode-banner` | 顶部居中深墨胶囊条：当前施放道具图标与名 + 生效规则简述（量子传送石全图选落点 / 多桥头建桥或断桥令选择邻接浮桥）+ 右侧「取消（Esc）」键 | 底 `{colors.ink-primary}`，字 `{colors.ink-inverse}`，高亮数值 `{colors.primary}`；地图上合法格描 `{colors.success}` 脉冲环，非法格降为 `{colors.ink-muted}` 半透明 | 圆角 `{rounded.full}`，横内距 `{spacing.4}`，高 `≥ 44px`；进入该模式时底图自动缩放至全景视野（多桥头态聚焦邻接桥头） |
| `compendium-record-modal` | 顶部 5 选项卡（道具 / 遗物 / 奇遇 / Lv.4 奇观 / 生涯战绩）+ 收集进度条 + 卡片网格（已解锁彩色矢量详解 / 未解锁羊皮纸剪影 + 获取线索） | 主底 `{colors.surface-parchment}`，已解锁卡 `{colors.surface-cloud}`，未解锁卡 `{colors.surface-parchment-alt}`，强调 `{colors.primary-deep}`，`{typography.heading}` | 最大宽 `760px`（移动全屏圆角抽屉），圆角 `{rounded.xl}`，内距 `{spacing.5}`；生涯战绩以 2×2 精装铭牌展示四大纪录 |
| `onboarding-hint-toast` | 顶部/底部非阻塞轻浮卡：罗盘图标 + 单句核心提示（如“己方领地与起锚港免远征税”）+「知道了」与「不再提示」小按钮 | 底 `{colors.surface-cloud}`，左竖条与外框 `{colors.primary}`，主字 `{colors.ink-primary}`，徽章 `{colors.primary-deep}`，`{typography.body}` | 最大宽 `360px`，圆角 `{rounded.lg}`，内距 `{spacing.3}`；不加全屏遮罩，不阻塞地图点击与掷骰 |

---

## Do's and Don'ts

| 必须做（Do） | 严禁做（Don't） |
|---|---|
| 全部地图实体、建筑、道具、遗物、印章与棋子使用统一墨线手绘矢量 SVG 资产 | 严禁在正式 UI 或地图节点中直接渲染操作系统原生 Emoji |
| 所有动态数值（现金、过路费、市价、倍率）使用等宽数字令牌与 `tabular-nums` | 严禁使用比例字体展示频繁跳变的金币或倒计时数字导致排版抖动 |
| 坚持单层清晰净现金进度与高危过路费朱红直读，让玩家一眼判别生死线 | 严禁展示任何隐性“总估值分”进度条、段位天梯或杂乱数据仪表盘 |
| 全部文本字体使用本地零 CDN 系统字体栈，保证 `< 2.0s` 首屏离线可用 | 严禁引入外部 Google Fonts / CDN 字体或第三方运行时脚本 |
| 保持地图画布明亮通透、常驻 HUD 与弹窗遮罩保留暖羊皮纸透视感 | 严禁用不透明纯黑背景或深色霓虹面板遮蔽 64–72 格航海图廊道 |
| 所有状态指示遵循“色相 + 形状/图标 + 数字”双重编码 | 严禁仅靠红绿颜色区分敌我领地、高危地块或资源类型 |
| 保持模态弹窗严格单层互斥，移动端高频操作落在底部 `≥ 44×44px` 拇指区 | 严禁双层弹窗叠加或在刘海/底部系统手势安全区内放置可点击按钮 |
