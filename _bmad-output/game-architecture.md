---
title: '游戏架构文档'
project: 'DaFuWen'
date: '2026-12-18'
author: 'Tlragso'
version: '1.0'
stepsCompleted: [1, 2, 3, 4, 5, 6, 7, 8, 9]
status: 'complete'
engine: 'PixiJS v8.23.0 + React v19.3 + Vite v8.4 + Tailwind CSS v4.3 + TypeScript v6.0'
platform: 'Web (Cloudflare Pages, 桌面端 & 移动端)'

# Source Documents
gdd: '_bmad-output/planning-artifacts/gdds/gdd-DaFuWen-2026-12-18/gdd.md'
epics: '_bmad-output/planning-artifacts/epics.md'
brief: null
ux_design: '_bmad-output/planning-artifacts/ux-designs/ux-DaFuWen-2026-12-18/DESIGN.md'
ux_experience: '_bmad-output/planning-artifacts/ux-designs/ux-DaFuWen-2026-12-18/EXPERIENCE.md'
---

# DaFuWen 游戏架构文档

## 文档状态

本架构文档通过 GDS 游戏架构工作流逐步共创生成。

**已完成步骤：** 9 / 9（已完成并定稿 — 可直接用于 Epic/Story 拆解与多 AI Agent 实现）

---

## 执行摘要（Executive Summary）

《浮空秘藏 · 硬核异形大富翁》（DaFuWen）采用 **TypeScript 6 + Vite 8 + React 19 + Tailwind CSS 4 + 命令式 PixiJS 8** 构建纯静态 Web 策略游戏，部署于 **Cloudflare Pages**（零外部 CDN，TTI `< 2.0s`，稳定 `60 FPS`，移动内存 `≤ 150 MB`）。架构核心以**零框架依赖的纯指令状态机（`src/engine/`）**与**四层 SSOT 配置中心（`src/config/`）**为唯一事实源，通过 Zustand 桥接 17 个双端响应式策略界面与 7 层手绘羊皮纸画布，并经由 `GameSessionTransport` 抽象平滑支撑 v1.0 单机智能 AI、E5 无头批量数值模拟与 Post-v1.0（E6）Cloudflare Durable Objects 好友房间实时联机。

---

## 项目上下文（Project Context）

### 游戏概览

**《浮空秘藏 · 硬核异形大富翁》（DaFuWen）** 是一款面向 Web 端（部署于 Cloudflare Pages，兼顾桌面端与移动端浏览器）的**回合制异形棋盘策略经营游戏**。玩家在 **64–72 格非对称六岛浮空群岛拓扑网络** 中与 `1–5` 名性格鲜明、零暗箱作弊的智能 AI 展开对抗，围绕「圈地连携蓝图 → 跨岛盖章远征 → 回港爆发清算 → 宝库晋升 / Lv.4 双分支进化 / 3×3 领主天赋」与地形改造、探索道具博弈，在高压经济压迫下体验逆势滚雪球囤积与掌控全局的核心乐趣。

### 技术范围

- **目标平台**：Web 纯静态应用（Cloudflare Pages 托管），同时覆盖桌面主流浏览器（Chrome / Edge / Safari / Firefox）与移动浏览器（iOS Safari / Android Chrome，竖屏与横屏双态）
- **游戏类型**：Strategy（回合制异形棋盘策略）
- **项目复杂度等级**：中高（Medium-High）——规则系统耦合度高、AI 需多步图前瞻、双端高信息密度矢量地图与未来实时联机边界约束明确

### 核心系统清单

| 系统模块 | 复杂度 | 设计文档依据 | 架构核心职责 |
|---|---|---|---|
| **纯规则状态引擎与指令回合流** | 高 | GDD `Core Gameplay` / `Technical Specs`、Epics `E1/E6` | 纯数据驱动的状态机与指令调度，与 UI/渲染零耦合；可注入 PRNG、单一数值配置源（SSOT），支持单机推进、无头模拟与 E6 联机复用 |
| **64–72 格动态异形拓扑路网** | 高 | GDD `Map and Terrain` / `Level Design Framework` | 声明式六岛图数据（≥60% 可购地、连续廊道、7–8 动态浮桥、可选星门、10 处首登秘境），支持实时邻接变更、连携重算、最短路与 3–6 步分支前瞻查询 |
| **多维经济、清算与交互式债务系统** | 高 | GDD `Primary Mechanics` / `Resource Systems` / `Economy` | 5 维资源、加法过路费修正池 + 封顶 `1.75×` 危机倍率、1–5 印章回港清算、5 阶累计清算宝库、Lv.4 双进化、波动黑市与人类交互式债务赎身挂起流 |
| **探索道具、遗物与空间改造系统** | 中高 | GDD `Strategic Entities & Items`、UX `S13` | 12 探索道具（背包 8 格、禁私造）、10 永久遗物、3×3 天赋与 5 环悬赏；支持脚下施放约束（路障免自拦 / 桥头动桥 / 脚下重塑）、「自动猜拳机器人」（全员比骰、平局机器人赢、反向扣 `42🪙` 入奖池、赢摧毁独吞、单次行动最多反向 2 次）、护盾可选抵伤与严格设施冷却 |
| **5 位性格分化前瞻 AI 系统** | 高 | GDD `AI Opponent`、Epics `E2` | 零暗箱作弊；3–6 步分支搜索与遥控骰穷举、局势感知动桥（困杀/脱困）、量子传送石脱困、黑市套利、5 套性格权重与固定节奏有序播演调度（已按需求移除倍速与一键快进） |
| **手绘羊皮纸云海地图渲染与镜头** | 高 | GDD `Art and Audio`、DESIGN.md、EXPERIENCE.md `S02/S06` | 明亮手绘羊皮纸画布、统一矢量 SVG 资产（禁用 Emoji）、`0.22×–2.0×` 平滑平移缩放、自动棋子追踪与选目标全景拉远、连携航线/云雾/粒子与高危过路费直读 |
| **双端响应策略 HUD 与 17 表面交互** | 中高 | DESIGN.md、EXPERIENCE.md `S01–S17` | 18 个标准化组件与严格单层互斥模态/抽屉体系；桌面键鼠快捷键 + 移动竖/横屏 `safe-area-inset` 与 `≥44×44px` 热区；全本地系统字体栈与 `tabular-nums` |
| **本地自动存读档与局外收藏图鉴** | 中 | GDD `Primary Mechanics #6`、`Technical Specs`、Epics `E4` | 关键操作 `<50ms` 异步持久化、存档 Schema 校验与损坏安全兜底、跨局图鉴解锁（道具/遗物/奇遇/奇观）与生涯战绩统计 |
| **轻量音频引擎（SFX + BGM 歌单）** | 低中 | GDD `Audio and Music`、Epics `E3` | 零延迟拟真/合成交互 SFX + 基于 `assets/audio/bgm/` 的可扩展多曲目歌单（顺序/随机轮播、手动切歌、按需流式加载、独立音量与自动播放拦截降级） |

### 技术需求与硬性约束

- **平台与部署约束**：
  - 主交付平台为 **Cloudflare Pages** 纯静态站点；**零外部 CDN 依赖**（严禁外链脚本与外链字体），支持弱网及离线缓存游玩。
  - 双端一等公民体验：桌面端完整键鼠（拖拽、滚轮、悬停浮卡、`Space`/`1–4`/`F`/`M`/`Esc`）与移动端全触控（单指平移、双指捏合缩放且屏蔽浏览器原生缩放与下拉刷新、安全区避让、热区 `≥44×44px`）。
- **性能与资源预算**：
  - 首屏可交互时间（TTI）：**`< 2.0s`**（4G / 家庭宽带）。
  - 帧率目标：中后期满建筑 + 6 棋子连续行动与全图缩放稳定 **`60 FPS`**（移动端粒子并发自动 `50%` 裁剪，支持 `prefers-reduced-motion`）。
  - 内存预算：桌面端 **`≤ 250 MB`**，移动端 **`≤ 150 MB`**（防移动 Safari 回收闪退）。
  - 持久化延迟：每步关键状态变更 **`< 50 ms`** 自动写入本地存储。
  - 资产体积：静态图像与矢量包 **`≤ 3 MB`**；交互 SFX **`≤ 500 KB`**；BGM 单首 **`≤ 8 MB`**（按需流式加载，不计入首屏体积）。
- **联机演进前瞻约束（Post-v1.0 E6）**：
  - v1.0 为纯单机本地运行，无后端依赖；
  - Post-v1.0 目标为 **形态 A 好友房间实时同步联机（2–6 人，空位补 AI，30–45s 回合倒计时，超时托管与断线重连）**，因此 v1.0 必须保证规则状态可纯 JSON 序列化、指令驱动（Command Pattern）、可注入 PRNG 且支持对称规则切换。

### 复杂度驱动因素

**高复杂度核心点：**
1. **指令驱动的可序列化规则引擎**：需同时服务固定节奏动画步进、AI 沙盒前瞻推演、无头批量模拟压测、`<50ms` 快照自动存读档以及未来 E6 服务端权威同步。
2. **动态拓扑图实时计算**：7–8 座浮桥动态开合、路障截停与地貌重塑会即时改变全图可达性、连携加成与过路费，且岔路预判卡与 AI 前瞻需高频执行 3–6 步分支探索。
3. **前瞻 AI 算力与渲染帧率平衡**：1–5 位 AI 执行多步搜索与遥控骰穷举时，须防主线程长帧卡顿，保持 60 FPS 界面响应顺滑。
4. **64–72 格高密度手绘矢量画布双端流畅度**：兼顾清晰缩放渲染（`0.22×–2.0×`）、动态高亮/连携线/高危标价牌叠加与移动浏览器严格内存预算。

**需定制架构模式的非标准特性：**
1. **结算中途挂起式「交互式债务赎身」状态流**：交租/扣税发现资金不足时暂停结算管线、进入可逆资产筹款状态，偿清后原位恢复后续强买等分支，避免回调地狱。
2. **「全图自动拉远选目标（S13）」与「按住窥视地图（Peek Board）」联动机制**：空间道具施放联动镜头控制器拉远全景并由规则层驱动合法格过滤与差价预演。
3. **零漂移单一事实源（SSOT）规则-文案绑定**：全部公式、倍率、冷却与图鉴说明仅维护一份结构化配置，规则引擎与 17 个界面共同读取。
4. **「同步规则执行 vs 固定节奏有序播演」分离架构**：引擎同步产出离散领域事件流（Domain Events），表现层按固定步进节奏有序消费播演（已移除一键快进与倍速切换），无头模拟可直接绕过表现层。

### 技术风险识别

1. **移动端内存与首屏预算风险**：手绘纹理/大量 DOM/SVG 节点叠加粒子若选型不当，容易造成缩放掉帧或触发 iOS Safari 内存回收；且 BGM 必须严格按需延迟加载。
2. **规则与 UI 耦合导致 E6 联机重构风险**：若将 `setTimeout`/动画等待、弹窗回调或裸 `Math.random()` 混入规则层，将直接破坏存读档一致性、无头数值模拟与联机可迁移性。
3. **E5 密集数值调优（N-1 至 N-6）带来的维护风险**：64–72 格扩容后的经济通胀、过路费上限、宝库阶梯与 AI 压迫感需经多局实测校准；架构必须让数值全配置化并支持快速无头对局压测。
4. **移动触控手势冲突与本地存储异常风险**：双指捏合与浏览器原生缩放/下拉刷新冲突，无痕模式或存储损坏可能导致进度异常，需在架构层建立手势隔离与存储容错兜底。

---

## 引擎与技术框架（Engine & Framework）

### 选定技术栈

- **2D 地图渲染引擎**：**PixiJS `v8.23.0`**（WebGPU 优先 / WebGL2 自动回退双管线，命令式挂载于独立 `<canvas>` 层）
- **策略 UI 与交互框架**：**React `v19.3`** + **Tailwind CSS `v4.3`**（`@tailwindcss/vite` + CSS-first `@theme` 令牌）
- **工程构建与语言**：**Vite `v8.4`**（Rolldown）+ **TypeScript `v6.0`**（`strict: true`）+ **`pnpm`** 包管理器

**选型依据：**
1. **双层职责最优化**：DaFuWen 兼具“64–72 格 `0.22×–2.0×` 自由缩放手绘羊皮纸地图与粒子动效”及“17 个高信息密度策略面板与双端响应式布局”。以 **命令式 PixiJS v8 承载地图画布**、以 **React 19 + Tailwind v4 承载策略 HUD**，彻底隔离 React 重渲染与 60 FPS 画布 Ticker，同时轻松兑现 `DESIGN.md` 全套色彩/排版令牌与桌面/移动无障碍规范。
2. **严守 Web 轻量化与移动端预算**：零 WASM 重运行时，Vite 8 Tree-Shaking + 零外部 CDN 静态产物直出 **Cloudflare Pages**，保障首屏 TTI `< 2.0s` 与移动端内存 `≤ 150 MB`。
3. **直通 Post-v1.0（E6）联机演进**：纯 TypeScript 规则内核可直接与未来 Cloudflare Workers / Durable Objects 服务端共享代码与类型定义，无需重写规则。

### 项目初始化（Starter Setup）

采用 **官方 Vite `react-ts` 模板 + 命令式 PixiJS v8 桥接 + Tailwind CSS v4**：

```bash
# 1. 初始化 React + TypeScript 工程（pnpm）
pnpm create vite . --template react-ts

# 2. 安装核心渲染、样式与构建插件
pnpm add pixi.js
pnpm add -D tailwindcss @tailwindcss/vite
```

### 技术栈原生提供的架构能力

| 领域 | 技术栈提供方案 | 说明 |
|---|---|---|
| **2D 地图与粒子渲染** | PixiJS v8（WebGPU 优先 + WebGL2 自动回退、`ParticleContainer`） | 负责 64–72 格异形地图、连携鎏金线、浮桥开合动画、未勘探云雾、多棋子与金币粒子 |
| **策略 HUD 与响应式界面** | React 19 + Tailwind CSS v4（`@theme`） | 负责 17 个 IA 表面、18 个组件、双端安全区适配、键盘无障碍与单层互斥浮层 |
| **基础输入与事件系统** | PixiJS EventSystem + DOM 键鼠/触控事件 | 提供画布命中检测、桌面快捷键与移动触控底层事件能力 |
| **构建、打包与静态发布** | Vite 8（Rolldown） | 负责极速 HMR、ESM 按需打包、资产指纹哈希与 Cloudflare Pages 零 CDN 静态交付 |
| **音频底层运行时** | Web Audio API + HTML5 Audio | 提供低延迟 SFX 合成/解码通道与 BGM 流式播放通道 |
| **物理系统** | 无刚体物理引擎（仅离散图拓扑 + 缓动补间） | 本作为回合制棋盘策略，不引入多余物理运行时以严控包体与内存 |

### AI 辅助开发环境（已确认纳入 MCP 配置）

将在「开发环境（Development Environment）」章节中完整落地以下 MCP 配置：
- **Context7**（`upstash/context7`，`npx -y @upstash/context7-mcp`）：实时拉取 PixiJS v8、React 19、Tailwind v4、Vite 8 最新版本官方文档，杜绝过时 API 写法。
- **Chrome DevTools MCP**（`ChromeDevTools/chrome-devtools-mcp`，`npx -y chrome-devtools-mcp@latest`）：实时检视运行中页面 DOM、控制台错误、截图、移动端视口布局与帧率/内存性能分析。
- **可选增强**：`sessa/pixijs-mcp`（CDP 检视运行中 PixiJS 场景树）与官方 `pixijs/pixijs-skills` 编码规范参考。

### 需显式制定的核心架构决策清单

以下关键架构决策将在第 4 步逐项拍板：
1. React 19 UI 层与命令式 PixiJS v8 画布层的状态同步与桥接模式
2. 纯规则状态引擎架构（指令驱动、可注入 PRNG、领域事件流、单步挂起式交互债务赎身流）
3. 单一事实源（SSOT）数值配置与零漂移文案绑定架构
4. 64–72 格动态异形拓扑图数据结构与 3–6 步分支前瞻查询架构
5. 5 位智能 AI 决策调度与固定节奏有序事件播演架构
6. 手绘 SVG 矢量资产管线、镜头手势控制与移动端内存/粒子预算护栏
7. 本地自动存读档 Schema、版本迁移与损坏兜底策略（`< 50ms`）
8. 音频管理架构（轻量 SFX + 可扩展 `assets/audio/bgm/` 多曲目歌单与自动播放降级）
9. 自动化测试与无头批量 AI 数值模拟架构（支撑 E5 平衡调优）
10. Post-v1.0（E6）好友房间实时联机协议预留边界

---

## 架构决策（Architectural Decisions）

### 决策总览表

| 决策编号与领域 | 选定方案 | 核验版本（2026-12-18） | 核心理由 |
|---|---|---|---|
| **D1 · 状态管理与画布桥接** | 纯指令状态机（Command Reducer + Domain Events）+ Zustand 桥接 | `zustand v5.1.0` | 规则内核零框架依赖，显式 `PendingInteraction` 承接债务赎身/岔路挂起流；React 细粒度订阅且 PixiJS 可在 React 外直订 |
| **D2 · SSOT 配置与确定性** | 强类型 TS 配置表（SSOT）+ Mulberry32 可注入 PRNG + Zod 运行时校验 | `zod v4.6.7` | 数值与文案单一来源零漂移、零额外首屏请求；可复现随机种子；存档读取与未来联机收包强校验防崩溃 |
| **D3 · AI 调度与有序事件播演** | 主线程轻剪枝前瞻（3–6 步）+ 固定节奏 FIFO 事件播放器（已移除一键快进与倍速） | 原生 TS | 64–72 格局部剪枝计算 `< 3ms`，免去 Worker 序列化同步复杂度；单一稳定节奏彻底杜绝快进/倍速竞态，同时保持规则引擎可无头批跑 |
| **D4 · 地图渲染、SVG 与相机** | 自研统一 Pointer Events `CameraController` + SVG 源按 DPR 缓存为复用纹理（Sprite + `ParticleContainer`） | `pixi.js v8.23.0` | 100% 掌控 `0.22×–2.0×` 缩放、8px 误触抑制、双指捏合与选目标拉远；避免复杂 SVG 每帧矢量重绘，稳守 `60 FPS` 与移动 `≤150 MB` |
| **D5 · 本地存读档与局外图鉴** | `localStorage` 三键隔离 + 版本化 JSON + Zod 校验 + 内存安全降级 | Web Storage API + `zod v4.6.7` | 单局 `15–40 KB` 写入仅 `1–3ms`（远优于 `<50ms`）；战局/图鉴/设置三键解耦互不污染；无痕禁写或旧档损坏平滑降级不白屏 |
| **D6 · 音频架构（SFX + BGM）** | 自研双通道 `AudioManager`（Web Audio API 轻量合成/播放 SFX + HTML5 Audio 按需流式多曲目 BGM 歌单） | Web Audio API / HTML5 Audio | 零第三方依赖；按需流式加载 `assets/audio/bgm/*.m4a` 不占首屏且防移动 PCM 内存爆炸；支持顺序/随机轮播、手动切歌与静默降级 |
| **D7 · 测试与 E5 平衡模拟** | Vitest 单元测试 + 独立 TS 无头批量对局模拟 CLI（`pnpm sim`） | `vitest v5.1.2` | 与 Vite 8 零摩擦集成；无头引擎可数秒跑百局统计回合分布、清算率、各岛热力与胜率，数据驱动 E5（N-1 ~ N-6）调参 |
| **D8 · Post-v1.0 联机边界** | `GameSessionTransport` 抽象（`LocalTransport` → 未来 Cloudflare Durable Objects WebSocket）+ `ruleProfile` 对称开关 | 原生 TS 接口 | v1.0 零后端开销，UI 全量经 `dispatch(cmd)` 与事件订阅驱动；E6 可直接将 `src/engine/` 部署为权威房间服务端，零重写规则 |

---

### 状态管理与 React / PixiJS 桥接（D1）

**选定方案**：纯函数式指令状态机（`src/engine/`）+ **Zustand `v5.1.0`** 薄桥接层（`src/state/`）。

- **纯规则状态机契约**：`executeCommand(state, command, config) => { nextState, events }`。
  - `GameState` 必须为 100% 纯 JSON 可序列化对象（无类实例、无函数闭包、无 DOM/Pixi 引用）。
  - 所有中断式人类决策通过显式 `state.pendingInteraction`（联合类型：`JunctionChoice | TileAction | ShieldChoice | PortalChoice | MysteryChoice | BlackMarketStall | FirstDiscoveryChoice | Lv4EvolutionChoice | RobotDuel | TerraformChoice | DebtLiquidation | VictoryPrompt`）表达。例如踩中敌地余额不足（或步进中途自动猜拳机器人败北欠费）时，结算管线挂起并写入 `DebtLiquidation`（携带 `resumeStep`），玩家在 S14 变卖物资/抵押地块清偿后，引擎凭 `resumeStep` 原位恢复强买判定或已反向的剩余步数，彻底杜绝异步回调嵌套。
- **双端订阅边界**：
  - **React 19 HUD 层**：仅通过细粒度 selector 订阅当前 UI 所需切片（如顶栏仅订阅 `cash / goal / vaultLevel / stamps / turn / weather`），避免无关状态更新引发全树重渲染。
  - **PixiJS v8 地图层**：通过 `store.subscribe(...)` 在 React 生命周期外直接监听地图变更与 `DomainEvent` 播演队列，驱动 60 FPS 棋子起跳、连携鎏金线刷新、浮桥开合与金币粒子，零 React 重渲染开销。

### 单一事实源（SSOT）配置、确定性随机与 Schema 校验（D2）

**选定方案**：TypeScript 强类型配置中心（`src/config/`）+ **Mulberry32 可注入种子 PRNG** + **Zod `v4.6.7`**。

- **零漂移 SSOT**：全部地形基础价/过路费/产出、1–5 印章清算表、加法过路费系数、危机倍率上限、12 道具、10 遗物、3×3 天赋、5 环悬赏、4 种天象、5 位 AI 性格权重与 64–72 格《浮空群岛 v2.0》拓扑数据均集中于 `src/config/`；所有 UI 展示文案（含图鉴、悬停卡、弹窗数值）通过格式化模板函数从同一配置对象读取，**严禁在 React 组件或 Pixi 渲染器中硬编码任何规则数字**。
- **可注入确定性 PRNG**：`GameState.rngState` 保存 Mulberry32 内部 32 位状态，所有掷骰、随机道具、黑市波动、奇遇抽取与首登奖励均只从该 PRNG 取值，严禁在规则层调用裸 `Math.random()`。
- **边界校验**：使用 Zod 定义存档与指令 Schema，在读档恢复（及未来 E6 服务端收包）时执行严格校验与 `schemaVersion` 迁移。

### 5 位前瞻 AI 调度与固定节奏有序播演（D3）

**选定方案**：主线程轻剪枝前瞻评估器（`src/ai/`）+ 表现层固定节奏有序事件播放器（`src/runtime/playbackController.ts`）。

- **零作弊前瞻评估**：AI 仅读取公共状态与自身私有状态，对未来 3–6 步合法分支（叠加最新浮桥开合与路障）进行剪枝评分，并结合 5 位 AI 的性格权重矩阵决定遥控骰步数、岔路选向、动桥困杀/脱困、量子传送石脱困、黑市套利与危机抵押顺序。
- **固定节奏有序播演（范围精简决策）**：已明确移除「一键快进至我的回合」与「`1x / 2x / 4x` 倍速切换」功能（覆盖早期 GDD/UX 对应条目）。`EventPlaybackController` 统一以清晰利落的固定步进节奏（人类 `200ms/步`、AI `150ms/步`；`prefers-reduced-motion` 下统一压缩为 `120ms` 淡入淡出）顺序消费 `DomainEvent[]` 并驱动 PixiJS 动画与 SFX；S05 仅保留高优战况摘要条，不再挂载倍速或快进按钮。

### 64–72 格地图渲染、SVG 资产与双端相机手势（D4）

**选定方案**：自研统一 Pointer Events `CameraController` + 手绘 SVG 纹理化缓存复用（PixiJS v8）。

- **分层场景图（对应 `DESIGN.md` Z-0 ~ Z-2）**：
  - `SkyCloudLayer`（晴空底 + 缓动低透明云影）
  - `IslandTerrainLayer`（6 座水彩手绘岛屿轮廓、等高线、悬崖暖影、岛名与罗盘）
  - `TopologyOverlayLayer`（路网航线、动态鎏金连携线、7–8 座木石/符文浮桥开合态）
  - `NodeTileLayer`（64–72 格地块底板、地形/建筑矢量 Sprite、归属纹章、抵押斜纹、`★/MAX`/`⏳`/`🔒`/`✅` 微标、高危朱红双环与常驻过路费红牌）
  - `FogSecretLayer`（10 处未勘探秘境云雾与罗盘问号徽）
  - `TokenLayer`（1–6 枚棋子，同格自动按环形均布偏移）
  - `VfxLayer`（`ParticleContainer` 金币瀑布粒子、上浮数值飘字、选目标脉冲高亮；移动端粒子上限自动减半，`prefers-reduced-motion` 下关闭粒子与震屏）
- **SVG 纹理化策略**：全部 12 地形、Lv.1–4 建筑/奇观、12 道具、10 遗物、5 火漆印章与 6 棋子纹章均以轻量手绘 SVG 为单一艺术源（禁用系统 Emoji）；画布端按 `min(devicePixelRatio, 2)` 预烘培/缓存为 Pixi `Texture` 并由 Sprite 复用，既保持缩放清晰，又严控 GPU 顶点数与移动端显存（`< 150 MB`）。
- **统一相机与手势控制**：监听 `<canvas>` 原生 Pointer Events（配 `touch-action: none` 与 `overscroll-behavior: none` 彻底屏蔽移动端原生双指缩放/下拉刷新），实现 `0.22×–2.0×` 锚点平滑缩放、`> 8px` 位移自动判为拖拽并抑制误点与解除棋子追踪、选目标模式（S13）自动拉远全图视野、`F` 聚焦与 `M` 全图总览缓动补间。

### 本地自动存读档与局外图鉴持久化（D5）

**选定方案**：`localStorage` 三键隔离 + 版本化 JSON + Zod 校验 + 内存兜底（`src/storage/`）。

- **三键隔离命名**：
  - `dafuwen:v1:active-run`：当前对局完整 `GameState` 快照 + 元信息（回合数、净现金、印章数、存活 AI 数，供大厅「继续上次战局」卡片零解析直显）；每次关键指令提交后以微任务异步节流写入（单次 `1–3ms`，远低于 `<50ms` 上限）。
  - `dafuwen:v1:meta-compendium`：跨局永久收藏图鉴解锁集（道具/遗物/奇遇/Lv.4 奇观）与 4 项生涯最高纪录。
  - `dafuwen:v1:settings`：BGM/SFX 音量与静音、减少动态效果、新手轻引导「不再提示」偏好。
- **损坏与无痕容错**：读档经 Zod Schema 校验失败时，自动归档清理损毁键并弹出温和提示回退新局表单；无痕模式或存储配额抛出 `QuotaExceededError / SecurityError` 时无缝退化为内存态并发出非阻塞提示，绝不中断游玩。

### 轻量音频架构（D6）

**选定方案**：自研双通道原生 `AudioManager`（`src/audio/`）。

- **SFX 通道（Web Audio API）**：程序合成与轻量解码结合（总静态 SFX `≤ 500 KB`），零延迟响应羊皮纸翻页、木骰滚动、阶梯升调木棋落盘、火漆印章闷响、金币瀑布连音、石桥轰鸣、要塞号角与高危铜锣警报。
- **可扩展 BGM 歌单通道（HTML5 `<audio preload="none">`）**：通过 `src/config/bgmPlaylist.ts` 声明式注册 `public/assets/audio/bgm/` 下全部曲目（初始收录 `skyward_cartography.m4a`、`distant_horizon.m4a`、`catharsis.m4a`、`cloud_gen_shin.m4a` 共 **4 首**，支持随时增补任意数量），严格按需流式加载不计入首屏与 PCM 内存；支持顺序/随机无缝轮播、玩家手动切歌、独立音量/一键静音、移动端切后台自动暂停，以及浏览器自动播放拦截时静默降级为纯 SFX 并在首次手势交互后平滑淡入。

### 测试与 E5 数值平衡无头模拟（D7）

**选定方案**：**Vitest `v5.1.2`** 单元测试 + 独立无头模拟工具 **`pnpm sim`**（`scripts/simulate.ts`）。

- **Vitest 覆盖重点**：纯规则状态转移（加法过路费、1–5 章清算、远征税免税条件、无反制强买、脚下路障免自拦/桥头动桥/脚下重塑校验、「自动猜拳机器人」平局判负/强制反向/奖池累计/摧毁独吞/防乒乓 2 次上限/`AFTER_ROBOT_DUEL` 债务恢复、量子传送石冷却、债务赎身挂起与恢复、存档 Zod 校验与损坏兜底）。
- **无头批量模拟器**：直接导入 `src/engine/` 与 `src/ai/`，在 Node 环境批量跑完 `N` 局（例如 `pnpm sim --games 100 --ai 4`），输出平均回合数、3+ 章清算占比、各岛圈地热力、各 AI 胜率与破产率及单步最高过路费统计，直接量化支撑 E5（`N-1 ~ N-6`）平衡定标。

### Post-v1.0（E6）好友房间实时联机边界（D8）

**选定方案**：`GameSessionTransport` 抽象接口 + `ruleProfile` 对称规则配置（对齐 **Cloudflare Workers + Durable Objects WebSocket**）。

- **统一通信边界**：v1.0 所有 UI 操作不直接修改引擎或触发 AI，而是通过 `transport.dispatch(command: GameCommand)` 发送（携带 `actorId`、`clientSeq`）；v1.0 提供零开销的 `LocalSessionTransport` 在本地执行并驱动 AI，E6 仅需替换为 `WebSocketSessionTransport` 即可接入权威房间服务端（含 30–45s 服务端回合倒计时、超时 AI 托管与断线重连快照下发）。
- **对称规则切换**：`GameConfig.ruleProfile` 支持 `'solo'`（开启单人 5 环悬赏与 AI 轻微开局缓冲）与 `'multiplayer-symmetric'`（全员一致初始资源、统一悬赏开关与统一黑市限额），避免联机改造时侵入式修改业务分支。

---

### 关键架构决策记录（ADRs）

- **ADR-01 · 为什么坚持命令式 PixiJS 桥接而非全量 `@pixi/react`**：策略棋盘的 60 FPS 缩放拖拽、相机跟随补间、多棋子环形散开与金币粒子属于连续帧更新，而 17 个 HUD 面板属于离散事件更新；命令式 PixiJS + Zustand 外部订阅可彻底切断二者重渲染耦合，并允许精确控制纹理释放，守护移动端 `≤150 MB` 内存预算。
- **ADR-02 · 为什么采用显式 `PendingInteraction` 状态机而非异步 `Promise` 弹窗回调**：债务赎身（S14）、护盾抵伤与星门跃迁均发生在落点结算链路中间；若用 `await openModal()` 阻塞，刷新页面无法从自动存档精确恢复到弹窗中断点，且无法迁移到服务端权威联机。将所有待决交互建模为可序列化状态字段，使“任意时刻自动存档、刷新原位恢复、联机断点重连”天然成立。
- **ADR-03 · 为什么 BGM 强制使用 HTML5 Audio 流式而非 Web Audio `decodeAudioData`**：4 首 `.m4a` 压缩仅约 `2.95–4.15 MB/首`，但一旦用 Web Audio 解码为未压缩浮点 PCM，单首 3 分钟立体声将瞬间膨胀至 `~60 MB` 内存，极易触发 iOS Safari 内存回收闪退；HTML5 Audio 流式播放可将音频常驻内存压至数 MB 内。

---

## 横切关注点（Cross-cutting Concerns）

本章节定义适用于全项目**所有模块**的强制性工程规范。任何 AI Agent 在实现引擎、AI、渲染、存储或 UI 时均须严格遵循，严禁私自引入替代风格。

---

### 错误处理（Error Handling）

**核心策略**：规则层与存储层采用**函数式 `Result<T, GameError>` 返回**（禁止用 `throw` 表达正常业务拒绝）；表现层与基础设施层采用 **React ErrorBoundary + 三级容错兜底**。

**错误分级与响应准则：**

| 级别 | 触发场景示例 | 处理方式 | 是否暂停游戏 |
|---|---|---|---|
| **业务拒绝（Business Rejection）** | 现金/秘晶不足、远程升级额度已用、非桥头动桥/不可重塑格、设施冷却中 | 引擎返回 `{ ok: false, error }`，状态保持不变；UI 禁用按钮或显示具体缺口提示 | 否 |
| **可恢复降级（Recoverable）** | 无痕模式 `localStorage` 禁写、旧存档 Zod 校验损毁、WebGL 上下文短暂丢失 | 清理损坏键或切换内存/重连模式，通过 `onboarding-hint-toast` 发出温和非阻塞提示 | 否 |
| **静默降级（Silent Fallback）** | 浏览器拦截 BGM 自动播放、某首 BGM 资源未就绪、设备不支持震动 API | 静默切为纯 SFX 模式并在设置页（S16）标明状态，首次用户手势后自动解锁 | 否 |
| **致命异常（Fatal）** | 未捕获渲染崩溃、核心拓扑配置损坏 | 顶层 React ErrorBoundary 拦截，暂停自动循环，提供「从最近有效存档恢复 / 返回大厅」恢复面板 | 是 |

**强制代码示例：**

```ts
// src/types/result.ts
export type GameErrorCode =
  | 'INSUFFICIENT_CASH'
  | 'INSUFFICIENT_CRYSTAL'
  | 'REMOTE_UPGRADE_EXHAUSTED'
  | 'INVALID_TARGET_NODE'
  | 'STORAGE_UNAVAILABLE'
  | 'SAVE_CORRUPTED';

export interface GameError {
  readonly code: GameErrorCode;
  readonly messageKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

export type Result<T, E = GameError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

// 规则引擎内严格返回 Result，禁止 throw 业务异常
export function validateRemoteUpgrade(state: GameState, playerId: string): Result<void> {
  const player = state.players[playerId];
  if (player.remoteUpgradeUsedThisTurn) {
    return {
      ok: false,
      error: { code: 'REMOTE_UPGRADE_EXHAUSTED', messageKey: 'err.remoteUpgradeUsed' },
    };
  }
  return { ok: true, value: undefined };
}
```

---

### 日志体系（Logging）

**输出格式**：结构化前缀 `[LEVEL][domain]` + 消息 + 可选上下文对象；同时写入内存 `100` 条环形诊断缓冲供故障一键复制。
**输出目标**：浏览器控制台（开发态） / 内存环形缓冲（全环境）；**零外部远程日志上报**（符合纯静态零外链约束）。

**日志级别使用纪律：**
- **`ERROR`**：不可忽略的故障（存档损坏、渲染上下文异常、意外状态违例）——全环境输出。
- **`WARN`**：已妥善降级的异常（无痕存储受限、BGM 加载失败、AI 兜底选路）——全环境输出。
- **`INFO`**：关键生命周期里程碑（新局创建、读档恢复、回合推进、胜负结算）——仅开发环境输出。
- **`DEBUG`**：单条指令细节、AI 评估打分拆解——仅开发环境且开启对应域过滤时输出。
- **性能铁律**：**严禁在 PixiJS 60 FPS `Ticker`、相机拖拽 `pointermove` 或 AI 内层 3–6 步分支搜索循环中调用任何日志函数**。

**强制代码示例：**

```ts
// src/utils/logger.ts
export type LogDomain = 'engine' | 'ai' | 'pixi' | 'ui' | 'storage' | 'audio';
export type LogLevel = 'ERROR' | 'WARN' | 'INFO' | 'DEBUG';

export interface LogEntry {
  readonly ts: number;
  readonly level: LogLevel;
  readonly domain: LogDomain;
  readonly message: string;
  readonly meta?: Record<string, unknown>;
}

const RING_CAPACITY = 100;
const ringBuffer: LogEntry[] = [];

function emit(level: LogLevel, domain: LogDomain, message: string, meta?: Record<string, unknown>) {
  const entry: LogEntry = { ts: Date.now(), level, domain, message, meta };
  if (ringBuffer.length >= RING_CAPACITY) ringBuffer.shift();
  ringBuffer.push(entry);

  if (!import.meta.env.DEV && (level === 'DEBUG' || level === 'INFO')) return;
  const prefix = `[${level}][${domain}] ${message}`;
  const fn = level === 'ERROR' ? console.error : level === 'WARN' ? console.warn : console.log;
  meta ? fn(prefix, meta) : fn(prefix);
}

export const logger = {
  error: (domain: LogDomain, msg: string, meta?: Record<string, unknown>) => emit('ERROR', domain, msg, meta),
  warn: (domain: LogDomain, msg: string, meta?: Record<string, unknown>) => emit('WARN', domain, msg, meta),
  info: (domain: LogDomain, msg: string, meta?: Record<string, unknown>) => emit('INFO', domain, msg, meta),
  debug: (domain: LogDomain, msg: string, meta?: Record<string, unknown>) => emit('DEBUG', domain, msg, meta),
  getRecentLogs: (): readonly LogEntry[] => ringBuffer,
};
```

---

### 配置管理（Configuration Management）

**核心原则**：单一事实源（SSOT）+ **四层强类型隔离**，所有规则引擎与 UI 文案共享配置对象，彻底杜绝数值硬编码与规则漂移。

**四层配置目录划分：**

| 层级 | 模块路径 | 内容示例 | 可变性 |
|---|---|---|---|
| **① 不可变结构常量** | `src/config/constants.ts` | 背包上限 `8`、护盾叠加上限 `3`、缩放区间 `[0.22, 2.0]`、触控最小热区 `44px`、`saveSchemaVersion` | 编译期只读（`as const`） |
| **② E5 可调平衡参数** | `src/config/balance.ts` | 印章清算表（N-1）、过路费修正系数（N-2）、自动猜拳机器人罚金 `42🪙` 与防乒乓反向次数上限 `2`（N-3）、宝库阶梯（N-4）、AI 权重（N-5）、远征税与现金胜利档位（N-6） | 编译期默认只读，支持 `pnpm sim` 注入 `Partial<BalanceConfig>` 覆盖调参 |
| **③ 玩家偏好设置** | `src/storage/settingsStore.ts` | BGM/SFX 音量与静音、减少动态效果、新手提示开关 | 运行时可改，持久化于 `dafuwen:v1:settings` |
| **④ 端侧自适应参数** | `src/config/platform.ts` | 桌面 vs 移动粒子并发上限（移动端自动 `50%` 裁剪）、DPR 封顶 `2`、拖拽识别阈值 `8px` | 启动时按视口/媒体查询计算 |

---

### 事件与信号体系（Event System）

**核心模式**：**双轨强类型事件模型**——规则层纯返回 `DomainEvent[]`（零全局副作用），表现层使用 `TypedEventBus` 解耦 UI、相机与音频通信。

**强制命名规范**：统一采用 **`<domain>:<pastTenseAction>`**（规则领域事件，如 `turn:started`、`token:stepped`、`harbor:settled`、`bridge:toggled`、`debt:triggered`）与 **`<target>:<imperativeAction>`**（表现层指令信号，如 `camera:focusNode`、`ui:showToast`、`audio:playSfx`）。

**强制代码示例：**

```ts
// src/engine/events.ts — 规则引擎纯返回领域事件（可序列化、有序播演）
export type DomainEvent =
  | { readonly type: 'turn:started'; readonly turn: number; readonly playerId: string; readonly weather: WeatherId }
  | { readonly type: 'token:stepped'; readonly playerId: string; readonly fromNodeId: string; readonly toNodeId: string; readonly stepIndex: number }
  | { readonly type: 'harbor:settled'; readonly playerId: string; readonly stamps: number; readonly goldEarned: number; readonly newVaultLevel?: number }
  | { readonly type: 'bridge:toggled'; readonly actorId: string; readonly bridgeId: string; readonly isOpen: boolean }
  | { readonly type: 'debt:triggered'; readonly playerId: string; readonly creditorId: string | null; readonly amountDue: number };

// src/runtime/eventBus.ts — 表现层强类型事件总线（严禁规则层 import）
export interface RuntimeSignals {
  'camera:focusNode': { nodeId: string; zoom?: number };
  'camera:fitAll': { animated: boolean };
  'audio:playSfx': { sfxId: SfxId; pitchShift?: number };
  'ui:showToast': { message: string; tone: 'info' | 'warning' | 'danger' | 'success' };
}

type Listener<T> = (payload: T) => void;

export class TypedEventBus<Events extends Record<string, unknown>> {
  private listeners = new Map<keyof Events, Set<Listener<unknown>>>();

  on<K extends keyof Events>(event: K, fn: Listener<Events[K]>): () => void {
    const set = this.listeners.get(event) ?? new Set();
    set.add(fn as Listener<unknown>);
    this.listeners.set(event, set);
    return () => set.delete(fn as Listener<unknown>);
  }

  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    this.listeners.get(event)?.forEach((fn) => fn(payload));
  }
}
```

---

### 内置调试与开发工具（Debug Tools）

**启用与构建隔离方式**：严格包裹在 `if (import.meta.env.DEV)` 条件块中并采用动态懒加载（`lazy(() => import('./DebugDrawer'))`），**Cloudflare Pages 生产构建将通过 Vite 8 静态分析 100% 剔除全部调试代码与入口**。

**激活方式**：开发环境下按快捷键 `Ctrl + Shift + D`（或在本地开发 URL 附加 `?debug=1`）切换呼出。

**内置开发调试能力清单：**
1. **运行时性能遥测**：实时显示当前 FPS、PixiJS 纹理缓存数量、活跃粒子数与渲染后端（WebGPU / WebGL2）。
2. **规则与随机性干预**：查看当前 `rngState` 种子；指定下一次掷骰点数（1–6 或双骰）；一键发放金币/建材/秘晶、任意道具或永久遗物。
3. **局势与拓扑速测**：一键切换 4 种天象天气、瞬移测试棋子至指定节点、直接触发奇遇/Lv.4 进化/债务赎身状态，避免每次手工跑 20 回合复现后期场景。
4. **快照导出与回放**：一键导出/导入当前 `GameState` JSON 快照及最近 100 条环形诊断日志，快速复现 AI 边界 Bug。

---

## 项目结构（Project Structure）

### 组织模式

**选定模式**：**领域分层（Domain-Driven Layered Architecture）**

**选型理由：**
1. 以物理目录锁死 `src/engine/`、`src/ai/`、`src/config/` 的零框架/零浏览器依赖，使纯规则引擎同时原生运行于浏览器单机、Node 无头模拟脚本（`pnpm sim`）以及未来 Post-v1.0（E6）Cloudflare Durable Objects 权威服务端。
2. 明确划清 **PixiJS 地图渲染层（`src/renderer/`）** 与 **React 19 策略 HUD 层（`src/ui/`）** 的职责边界，杜绝多 AI Agent 并行开发时文件落点混乱或互相侵入。

---

### 完整目录树

> **初始化迁移说明**：工程初始化阶段需将工作区现有的 `assets/audio/bgm/`（`skyward_cartography.m4a`、`distant_horizon.m4a`、`catharsis.m4a`、`cloud_gen_shin.m4a` 共 **4 首**）整体迁入 `public/assets/audio/bgm/`，使 Vite 8 按原路径直出为静态流式文件，不计入首屏 JS 包体，后续新曲目直接放入该目录并在 `src/config/bgmPlaylist.ts` 登记即可。

```text
DaFuWen/
├── public/
│   ├── assets/
│   │   ├── audio/
│   │   │   ├── bgm/                  # 可扩展 Lyria 多曲目歌单（.m4a/.mp3/.ogg，按需流式加载）
│   │   │   └── sfx/                  # 轻量可选采样 SFX（总计 ≤ 500 KB）
│   │   └── textures/                 # 可选羊皮纸纸纹与云海静态纹理
│   └── _headers                      # Cloudflare Pages 缓存与安全响应头
├── src/
│   ├── main.tsx                      # 应用入口（挂载 React + 顶层 ErrorBoundary）
│   ├── App.tsx                       # 顶层视图切换（S01 大厅 ↔ S02 主战局）
│   ├── styles/
│   │   └── theme.css                 # Tailwind v4 @import + DESIGN.md 全量 @theme 令牌与安全区变量
│   ├── types/
│   │   ├── result.ts                 # Result<T, GameError> 与统一错误码
│   │   └── ids.ts                    # NodeId / PlayerId / BridgeId / ItemId / RelicId 等强类型 ID
│   ├── config/                       # 【SSOT 单一事实源】零运行时副作用
│   │   ├── constants.ts              # ① 不可变结构常量（背包8 / 护盾3 / 缩放0.22–2.0 / 热区44px）
│   │   ├── balance.ts                # ② E5 可调平衡参数（N-1 ~ N-6 全集中，支持模拟覆盖）
│   │   ├── platform.ts               # ④ 端侧自适应参数（移动粒子 50% 裁剪 / DPR 上限 2 / 8px 拖拽）
│   │   ├── mapArchipelagoV2.ts       # 64–72 格《浮空群岛 v2.0》六岛拓扑、廊道、浮桥、星门、10 处秘境
│   │   ├── entities.ts               # 12 地形、12 道具、10 遗物、3×3 天赋、5 悬赏、4 天象、10–12 奇遇
│   │   ├── aiProfiles.ts             # 5 位 AI 性格权重矩阵与色盲安全纹章定义
│   │   ├── bgmPlaylist.ts            # 可扩展 BGM 歌单元数据清单
│   │   └── copyTemplates.ts          # 零漂移航海日志与图鉴文案模板（动态注入配置数值）
│   ├── engine/                       # 【纯规则内核 — 禁 import react/pixi/window/DOM】
│   │   ├── state.ts                  # GameState、PendingInteraction 联合类型与开局工厂
│   │   ├── commands.ts               # GameCommand 联合类型（含 actorId / clientSeq）
│   │   ├── events.ts                 # DomainEvent 联合类型
│   │   ├── rng.ts                    # Mulberry32 确定性可注入 PRNG
│   │   ├── topology.ts               # 邻接查询、浮桥开合、连携重算、最短路与 3–6 步分支前瞻
│   │   ├── economy.ts                # 加法过路费、1–5 章清算、远征税、宝库晋升、黑市波动与抵押
│   │   ├── items.ts                  # 12 道具合法性过滤与执行（脚下路障免自拦/桥头动桥/重塑/自动猜拳机器人/守冷却传送石）
│   │   ├── settlement.ts             # 落点结算、债务赎身挂起/原位恢复、破产与回合初胜负判定
│   │   └── reducer.ts                # 统一入口 executeCommand(state, cmd, config)
│   ├── ai/                           # 【纯 AI 决策内核 — 禁 import react/pixi/window/DOM】
│   │   ├── evaluator.ts              # 3–6 步分支前瞻评估与遥控骰穷举
│   │   ├── tactics.ts                # 局势感知动桥、量子传送石脱困、黑市套利与危机抵押排序
│   │   └── agent.ts                  # decideAiCommand(state, aiId, config)
│   ├── runtime/                      # 【会话调度与事件桥接层】
│   │   ├── transport.ts              # GameSessionTransport 接口 + LocalSessionTransport（E6 预留）
│   │   ├── eventBus.ts               # 表现层强类型 TypedEventBus
│   │   └── playbackController.ts     # 固定节奏有序领域事件播演队列（不含快进与倍速）
│   ├── state/                        # 【Zustand v5.1.0 视图状态桥】
│   │   ├── gameStore.ts              # 当前 GameState 快照、细粒度派生 selector 与指令派发
│   │   └── uiStore.ts                # 纯 UI 瞬态（互斥抽屉/弹窗、S13 选目标态、按住窥视地图态）
│   ├── renderer/                     # 【命令式 PixiJS v8 地图与动效层】
│   │   ├── BoardRenderer.ts          # PixiJS Application 生命周期、7 层场景图与外部 Store 订阅
│   │   ├── CameraController.ts       # Pointer Events 平移/捏合缩放、防误触、自动追踪与选目标拉远
│   │   ├── TextureAtlasCache.ts      # 手绘 SVG 源按 DPR 烘培缓存与纹理显存管理
│   │   └── layers/
│   │       ├── SkyCloudLayer.ts      # Z-0 晴空底与漂浮云影
│   │       ├── IslandTerrainLayer.ts # Z-1 六岛水彩轮廓、等高线、悬崖暖影与罗盘
│   │       ├── TopologyOverlayLayer.ts # Z-2 路网连线、鎏金连携光脉与 7–8 座浮桥开合动画
│   │       ├── NodeTileLayer.ts      # Z-2 64–72 格节点、徽章、高危朱红双环与常驻过路费红牌
│   │       ├── FogSecretLayer.ts     # Z-2 10 处未勘探秘境云雾与问号徽
│   │       ├── TokenLayer.ts         # Z-2 1–6 枚玩家棋子（同格环形散开）
│   │       └── VfxLayer.ts           # Z-6 ParticleContainer 金币瀑布、飘字与合法格脉冲环
│   ├── assets/
│   │   └── svg/                      # 统一 2px 墨线手绘 SVG 源（地形/建筑/道具/遗物/印章/棋子）
│   ├── ui/                           # 【React 19 + Tailwind v4 策略界面层（S01–S17）】
│   │   ├── primitives/               # AtlasButton / DrawerPanel / ModalFrame / OnboardingToast 等
│   │   ├── lobby/                    # S01 开局航海日志大厅（续玩卡 + 自定义新局表单）
│   │   ├── hud/                      # S03 顶栏 / S04 对手快览 / S05 高优战况摘要条 / S06 镜头条 / 底栏
│   │   ├── drawers/                  # S07 道具遗物 / S08 浮空黑市 / S09 领地抵押 / S10 天赋悬赏
│   │   ├── modals/                   # S11 岔路卡 / S12 落点抉择 / S13 选目标条 / S14 债务赎身 / S15 图鉴 / S16 设置 / S17 胜负
│   │   └── debug/                    # DEV 专属懒加载调试抽屉（生产构建 Tree-Shake 剔除）
│   ├── storage/                      # 【本地三键持久化与 Zod 校验】
│   │   ├── schemas.ts                # Zod v4.6.7 战局/图鉴/设置 Schema 与 schemaVersion 迁移
│   │   └── persistence.ts            # localStorage 三键读写、微任务节流与无痕/损坏降级
│   ├── audio/                        # 【原生双通道音频管理】
│   │   ├── sfxSynth.ts               # Web Audio API 轻量拟真/合成交互 SFX
│   │   └── audioManager.ts           # SFX + HTML5 Audio 可扩展 BGM 歌单与自动播放降级
│   └── utils/                        # logger.ts、formatters.ts、math.ts 等纯工具函数
├── scripts/
│   └── simulate.ts                   # `pnpm sim` 无头批量 AI 对局模拟脚本（支撑 E5）
├── tests/
│   ├── engine/                       # 规则、拓扑、经济、道具、债务与胜负单测
│   ├── ai/                           # AI 前瞻、动桥、脱困与无死锁单测
│   └── storage/                      # Zod 校验、迁移与损坏降级单测
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

---

### 系统与目录映射表

| 核心系统 | 归属路径 | 核心职责 |
|---|---|---|
| 单一事实源配置（SSOT） | `src/config/` | 集中定义地图、数值、实体、AI 权重、歌单与文案模板 |
| 纯规则状态引擎 | `src/engine/` | 状态机、指令执行、确定性 PRNG、动态拓扑、经济公式、道具与结算 |
| 5 位性格智能 AI | `src/ai/` | 3–6 步剪枝评估、遥控骰穷举、动桥、传送石脱困、黑市套利与危机求生 |
| 会话传输与播演调度 | `src/runtime/` | `LocalSessionTransport`（E6 预留）、表现层事件总线、固定节奏有序领域事件播演 |
| 状态桥接（Zustand） | `src/state/` | 隔离 `GameState` 领域快照与 `UIState` 瞬态，同时供 React 与 Pixi 订阅 |
| 手绘羊皮纸地图画布 | `src/renderer/` + `src/assets/svg/` | 7 层 PixiJS v8 场景图、统一手势相机、SVG 纹理缓存与移动端粒子预算 |
| 17 表面双端策略 HUD | `src/ui/` + `src/styles/theme.css` | 18 个 DESIGN.md 组件、单层互斥浮层、键盘快捷键与移动安全区适配 |
| 本地存读档与局外图鉴 | `src/storage/` | 三键隔离持久化（`<50ms`）、Zod 校验、版本迁移与无痕/损坏容错 |
| 双通道音频系统 | `src/audio/` + `public/assets/audio/` | Web Audio SFX + HTML5 Audio 按需流式多曲目 BGM 歌单 |
| 测试与无头平衡模拟 | `tests/` + `scripts/simulate.ts` | Vitest 核心规则/AI 回归测试 + 百局无头统计调参（E5） |

---

### 命名规范

#### 文件命名
- **React 组件**：`PascalCase.tsx`（例：`HudTopBar.tsx`、`DebtLiquidationSheet.tsx`）
- **Pixi 渲染器 / 控制器类**：`PascalCase.ts`（例：`BoardRenderer.ts`、`CameraController.ts`）
- **引擎 / AI / 配置 / 工具 / 样式 / 测试**：`camelCase.ts` / `camelCase.test.ts`（例：`mapArchipelagoV2.ts`、`economy.test.ts`）
- **静态图像、SVG 与音频资产**：`snake_case`（例：`tile_crystal_highland.svg`、`icon_relic_abacus.svg`、`skyward_cartography.m4a`）

#### 代码元素命名

| 代码元素 | 规范 | 示例 |
|---|---|---|
| 类 / 接口 / 联合类型 / 枚举 | `PascalCase` | `GameState`, `PendingInteraction`, `BoardRenderer` |
| 函数 / 方法 / 局部变量 | `camelCase` | `executeCommand`, `calculateToll`, `focusNode` |
| 编译期常量 | `UPPER_SNAKE_CASE` | `MAX_INVENTORY_SIZE`, `CRISIS_MULTIPLIER_CAP` |
| 规则领域事件 | `domain:pastTense` | `harbor:settled`, `bridge:toggled`, `debt:triggered` |
| 表现层指令信号 | `target:imperative` | `camera:focusNode`, `audio:playSfx`, `ui:showToast` |
| Zustand Selector Hook | `use<Slice>` | `useActivePlayer`, `useTopBarSnapshot` |

#### 游戏资产命名
- **地形与建筑**：`tile_<terrain>.svg`、`building_lv<1-4>_<variant>.svg`
- **道具与遗物**：`item_<id>.svg`、`relic_<id>.svg`
- **玩家纹章与状态标**：`crest_<player>.svg`、`badge_<state>.svg`
- **BGM 与 SFX**：`public/assets/audio/bgm/<track_slug>.m4a`、`public/assets/audio/sfx/<sfx_id>.ogg`

---

### 强制架构依赖边界（Architectural Boundaries）

为确保可测试性、无头模拟能力与 E6 联机平滑迁移，全项目严格执行**单向依赖铁律**：

```text
ui (React) ──┐
             ├──▶ state (Zustand) ──▶ runtime (Transport/Bus) ──▶ ai ──▶ engine ──▶ config ──▶ types
renderer ────┘                                                      ▲
  (PixiJS)            storage / audio ──────────────────────────────┘
```

**严禁越界规则（AI Agent 代码审查红线）：**
1. `src/engine/` 与 `src/ai/` **严禁 import** `react`、`pixi.js`、`zustand`、`src/ui/`、`src/renderer/`、`src/storage/`、`src/audio/` 及任何浏览器全局对象（`window` / `document` / `localStorage` / `Audio`）。
2. `src/ui/` **严禁直接调用** `executeCommand` 或 `decideAiCommand`，所有玩家操作必须经由 `src/state/` → `src/runtime/transport.ts` 派发。
3. `src/renderer/` **严禁反向 import** `src/ui/` React 组件，与 UI 交互一律通过 `uiStore` 或 `TypedEventBus` 信号通信。
4. `src/ui/` 与 `src/renderer/` **严禁硬编码**任何游戏平衡数值或原生系统 Emoji，全部经 `src/config/` 与 `src/assets/svg/` 读取。

---

## 实现模式与编码约定（Implementation Patterns）

本章节定义所有 AI Agent 在编码阶段必须共同遵守的**专属定制模式**与**标准工程模式**，消除不同模块因实现风格迥异导致的集成冲突。

---

### 专属定制模式（Novel Patterns）

#### N1 · 挂起恢复式结算管线（Suspendable Settlement & Debt Continuation）

**解决的问题**：人类玩家在踩中敌地交租、扣缴野外远征税或触发深渊险地时若现金不足，须强制挂起当前结算流程、切入 S14「交互式债务赎身面板」（自由抛售物资与勾选抵押保核心要塞），筹足清偿后再原位恢复后续步骤（如继续弹出亲身强买抉择），且整个中断态须可随时自动存档并在刷新后原位恢复。

**参与组件**：
- `src/engine/settlement.ts`：检测余额不足并写入 `GameState.pendingInteraction`（附带 `resumeStep`）。
- `src/ui/modals/DebtLiquidationSheet.tsx`（S14）：基于当前 `GameState` 与黑市价做纯函数筹款预演，凑足后派发原子 `RESOLVE_DEBT` 指令。
- `src/engine/reducer.ts`：原子执行资产变卖/抵押与偿债，然后按 `resumeStep` 续跑原结算链路。

**数据流**：
`SETTLE_LANDING → 余额不足 → state.pendingInteraction = DebtLiquidation(resumeStep) → 自动存档 → S14 玩家勾选预演 → dispatch(RESOLVE_DEBT) → 原子扣款并清空 pendingInteraction → 按 resumeStep 续跑强买/结束回合`

**实现范本：**

```ts
// src/engine/state.ts
export type DebtResumeStep =
  | { readonly kind: 'AFTER_TOLL_BUYOUT'; readonly nodeId: NodeId; readonly ownerId: PlayerId }
  | { readonly kind: 'AFTER_EXPEDITION_TAX' }
  | { readonly kind: 'AFTER_HAZARD'; readonly nodeId: NodeId }
  | {
      readonly kind: 'AFTER_ROBOT_DUEL';
      readonly nodeId: NodeId;
      readonly remainingSteps: number;
      readonly reversedFromNodeId: NodeId | null;
      readonly robotReversalsThisMove: number; // 防无限乒乓上限 2 次，第 3 次强制停步
    };

export type PendingInteraction =
  | { readonly kind: 'JUNCTION_CHOICE'; readonly playerId: PlayerId; readonly remainingSteps: number; readonly options: readonly NodeId[] }
  | { readonly kind: 'SHIELD_CHOICE'; readonly playerId: PlayerId; readonly nodeId: NodeId; readonly rawToll: number; readonly shieldedToll: number }
  | { readonly kind: 'PORTAL_CHOICE'; readonly playerId: PlayerId; readonly nodeId: NodeId; readonly targetNodeId: NodeId }
  | { readonly kind: 'MYSTERY_CHOICE'; readonly playerId: PlayerId; readonly nodeId: NodeId; readonly eventId: string }
  | { readonly kind: 'BLACK_MARKET_STALL'; readonly playerId: PlayerId; readonly nodeId: NodeId; readonly offerItemIds: readonly ItemId[] }
  | { readonly kind: 'FIRST_DISCOVERY_CHOICE'; readonly playerId: PlayerId; readonly nodeId: NodeId }
  | { readonly kind: 'TERRAFORM_CHOICE'; readonly playerId: PlayerId; readonly nodeId: NodeId }
  | { readonly kind: 'ROBOT_DUEL'; readonly playerId: PlayerId; readonly nodeId: NodeId; readonly remainingSteps: number }
  | { readonly kind: 'DEBT_LIQUIDATION'; readonly playerId: PlayerId; readonly creditorId: PlayerId | null; readonly amountDue: number; readonly resumeStep: DebtResumeStep }
  | { readonly kind: 'TILE_ACTION'; readonly playerId: PlayerId; readonly nodeId: NodeId; readonly actions: readonly ('BUY' | 'HOSTILE_BUYOUT' | 'FREE_UPGRADE' | 'SKIP')[] }
  | { readonly kind: 'LV4_EVOLUTION'; readonly playerId: PlayerId; readonly nodeId: NodeId; readonly isRemote: boolean }
  | { readonly kind: 'VICTORY_PROMPT'; readonly winnerId: PlayerId; readonly reason: 'CASH_GOAL' | 'ELIMINATION' };
```

**适用场景**：所有会中途等待人类输入并影响后续流程的结算节点（岔路、护盾抵伤、债务赎身、星门跃迁、奇遇二选一、Lv.4 进化、胜负转无尽）。

---

#### N2 · 固定节奏有序领域事件播演队列（Ordered Domain Event Playback）

**解决的问题**：规则引擎（`src/engine/`）必须在零计时器、零动画等待的前提下同步产出新状态（以便支撑单元测试、`pnpm sim` 无头模拟与 E6 联机），而浏览器表现层又需要按清晰的实体桌游节奏逐帧演绎棋子跳步、盖章回弹、浮桥开合与金币瀑布（取消一键快进与多倍速切换，全局保持单一稳定节奏，杜绝状态竞态与快进中断边界 Bug）。

**参与组件**：
- `src/engine/reducer.ts`：同步返回 `{ nextState, events: DomainEvent[] }`。
- `src/runtime/playbackController.ts`：维护 FIFO 事件播放队列，按固定时长节奏（人类步进 `200ms/步`、AI 步进 `150ms/步`、掷骰 `380ms`、浮桥 `450ms`；`prefers-reduced-motion` 下统一压缩为 `120ms` 淡入淡出）驱动渲染层与音频层，全部播完后解锁下一条指令或触发下一位 AI 决策。
- `src/renderer/BoardRenderer.ts` & `src/audio/audioManager.ts`：消费单条动画/音效信号。

**数据流**：
`dispatch(cmd) → executeCommand() 同步落盘存档 → events 入队 PlaybackController → 顺序执行单步动画 + SFX → 队列清空 → 若当前为 AI 回合则触发下一条 decideAiCommand()`

**实现范本：**

```ts
// src/runtime/playbackController.ts
export class EventPlaybackController {
  private queue: DomainEvent[] = [];
  private isPlaying = false;

  enqueue(events: readonly DomainEvent[], onComplete: () => void): void {
    this.queue.push(...events);
    if (!this.isPlaying) {
      void this.drain(onComplete);
    }
  }

  private async drain(onComplete: () => void): Promise<void> {
    this.isPlaying = true;
    while (this.queue.length > 0) {
      const ev = this.queue.shift()!;
      await this.playSingleEvent(ev); // 严格按固定节奏或 reduced-motion 时长等待
    }
    this.isPlaying = false;
    onComplete();
  }
}
```

**适用场景**：所有人类与 AI 行动产生的地图视觉动画与 SFX 演绎；无头模拟（`pnpm sim`）直接忽略该层。

---

#### N3 · 全图/邻接选目标联动与按住窥视（Targeting Overlay & Peek Board）

**解决的问题**：「量子传送石」（全图选落点）与多浮桥桥头「建桥/断桥令」（选择邻接浮桥）需要规则合法性校验、UI 顶部取消条、Pixi 相机自动拉远/聚焦与合法格脉冲高亮四层协同；脚下即时施放道具（绝对路障、自动猜拳机器人、地貌重塑卷、单桥头建桥/断桥令）直接校验当前格执行或弹目标地貌选择（无需进入 S13）；同时关键模态弹窗（S12/S14）需支持「按住窥视地图」瞬态透明化查看全局。

**参与组件**：
- `src/engine/items.ts`：纯函数 `computeTargetPreview(state, playerId, itemId)` 计算全图/邻接节点的合法态与禁用原因。
- `src/state/uiStore.ts`：管理 `targetingState`（激活时自动收起抽屉）与 `isPeekingBoard`（按住时弹窗容器降为 `opacity: 0.12` 且 `pointer-events: none`）。
- `src/renderer/CameraController.ts` & `VfxLayer.ts`：监听 `targetingState` 自动执行 `fitAll(true)` 拉远全图（多桥头聚焦邻接桥头）并渲染合法格翡翠脉冲环与非法格半透明压暗。

**数据流**：
`S07 点击量子传送石/多桥头桥令 → computeTargetPreview() → uiStore.enterTargeting() → 收起抽屉 + camera:fitAll + Pixi 高亮合法格 → 点击合法格 → dispatch(USE_ITEM) → 退出选目标态`（任意时刻按 `Esc` 零消耗取消）。

**实现范本：**

```ts
// src/engine/items.ts
export interface TargetNodeEvaluation {
  readonly nodeId: NodeId;
  readonly valid: boolean;
  readonly reasonKey?: string;
}

export function computeTargetPreview(
  state: GameState,
  playerId: PlayerId,
  itemId: ItemId,
  config: GameConfig
): Readonly<Record<NodeId, TargetNodeEvaluation>> {
  // 校验量子传送石合法落点 / 当前桥头节点所衔接的邻接浮桥等
  ...
}
```

**适用场景**：需在地图上指定目标的道具施放（S13：量子传送石 / 多桥头动桥令），以及强买/进化/奇遇/债务弹窗的地图窥视交互。

---

### 标准工程模式（Standard Patterns）

#### P1 · 模块间通信模式（Communication Pattern）

**选定模式**：规则层**显式依赖注入**；表现层**Zustand 细粒度订阅 + `TypedEventBus`**（严禁模块间直接互相持有实例引用）。

```ts
// React HUD：仅订阅所需最小切片，避免无关状态触发重渲染
const cash = useGameStore((s) => s.state.players[s.humanId].cash);

// PixiJS BoardRenderer：在 React 外部直接订阅领域状态变更与表现信号
const unsubState = useGameStore.subscribe(
  (s) => s.state.bridges,
  (bridges) => this.topologyLayer.syncBridges(bridges)
);
const unsubCamera = runtimeBus.on('camera:focusNode', ({ nodeId, zoom }) => {
  this.camera.focusOnNode(nodeId, zoom);
});
```

---

#### P2 · 实体与高频视觉对象创建模式（Entity & Pool Pattern）

**选定模式**：领域实体采用**纯数据工厂函数**；高频特效（金币粒子、上浮飘字）采用**固定容量对象池（Object Pool）**防 GC 抖动并按端侧平台参数裁剪上限。

```ts
// 领域实体：纯 JSON 工厂，无类实例方法
export function createInitialGameState(options: NewGameOptions, config: GameConfig): GameState {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    turn: 1,
    rngState: hashSeed(options.seed),
    players: createPlayers(options, config),
    nodes: createNodesFromMap(config.map),
    bridges: createInitialBridges(config.map),
    pendingInteraction: null,
    ...
  };
}

// 视觉飘字/粒子：固定容量对象池（移动端上限自动为桌面 50%）
export class FloatingTextPool {
  private readonly pool: BitmapText[] = [];
  constructor(capacity: number, factory: () => BitmapText) {
    for (let i = 0; i < capacity; i++) this.pool.push(factory());
  }
  acquire(): BitmapText | null {
    return this.pool.find((item) => !item.visible) ?? null;
  }
}
```

---

#### P3 · 状态流转模式（State Transition Pattern）

**选定模式**：**显式判别联合有限状态机（`TurnPhase` + `PendingInteraction`）**，严禁使用散落的多个布尔 Flag 组合表达流程状态。

```ts
// 严禁：isRolling / isMoving / isChoosingJunction / isInDebt 等互不相斥的散落布尔值
// 必须：单一互斥 phase + 显式 pendingInteraction
export type TurnPhase =
  | 'TURN_START_TAX_AND_WIN_CHECK'
  | 'PRE_ROLL_ACTION'
  | 'MOVING'
  | 'LANDING_SETTLEMENT'
  | 'POST_ROLL_ACTION'
  | 'GAME_OVER';
```

---

#### P4 · 数据与配置访问模式（Data Access Pattern）

**选定模式**：**集中只读 SSOT 配置模块（`src/config/`）+ 纯派生查询函数（Selectors）**。所有展示数值（过路费、产出、印章倍率、升级费用）必须经由引擎公式函数实时算出，严禁在 UI 组件内手写重复计算或写死文案数字。

```ts
// src/engine/economy.ts — 唯一过路费计算口径（规则结算、高危红环、悬停浮卡、AI 评估共用）
export function calculateNodeToll(state: GameState, nodeId: NodeId, config: GameConfig): TollBreakdown {
  const baseToll = config.entities.terrains[node.terrain].baseToll;
  const levelMul = config.balance.tollLevelMultipliers[node.level - 1];
  const additivePool = computeAdditiveTollBonus(state, nodeId, config);
  const crisisMul = computeCrisisMultiplier(state.turn, state.options.pressureMode, config);
  return {
    total: Math.round(baseToll * levelMul * (1 + additivePool) * crisisMul),
    baseToll,
    levelMul,
    additivePool,
    crisisMul,
  };
}
```

---

### AI Agent 一致性审查红线表（Consistency Rules）

| 维度 | 强制约定 | 违例检查方式 |
|---|---|---|
| **随机性来源** | 规则与 AI 中 100% 使用 `state.rngState`（Mulberry32），零裸 `Math.random()` | 代码搜索 `Math.random` 在 `src/engine/`、`src/ai/` 中必须为 0 命中 |
| **数值单一来源** | 一切价格、过路费、倍率、冷却与图鉴说明均读取 `src/config/` 与 `src/engine/` 派生函数 | PR / 审查中发现 `src/ui/` 或 `src/renderer/` 硬编码规则数字即打回 |
| **视觉无原生 Emoji** | 地图与正式 UI 全部使用 `src/assets/svg/` 手绘矢量资产，严禁渲染操作系统 Emoji | UI/渲染层图标统一走 `<AtlasIcon id="..." />` 与 `TextureAtlasCache` |
| **模态单层互斥** | 任意时刻至多存在 1 个打开的抽屉或 1 个模态弹窗，严禁双层弹窗叠加 | 由 `uiStore` 单一 `activeDrawer` / `activeModal` 枚举字段结构化保证 |
| **动态数字等宽** | 现金、过路费、市价、回合、倒计时必须使用 `tabular-nums` 等宽字体令牌 | Tailwind 统一提供 `font-numeric-hud` / `font-numeric-badge` 工具类 |
| **状态变更入口** | 一切对局状态修改仅允许通过 `transport.dispatch(GameCommand)` 触发 | 禁止 `src/ui/` 直接修改 `gameStore.state` 或直接调用 `executeCommand` |
| **热路径零日志/零分配** | Pixi `Ticker`、`pointermove` 与 AI 搜索内循环禁止 `logger.*` 与频繁对象创建 | 高频粒子/飘字走对象池，渲染同步按变更切片触发 |
| **AI 节奏简化口径** | 取消一键快进与 `1x/2x/4x` 倍速，统一由 `EventPlaybackController` 按固定节奏播演 | S05 仅承载高优战况摘要条，不再挂载倍速/快进按钮 |

---

## 开发与部署环境（Development & Deployment Environment）

### 基础工具链与常用脚本

- **运行环境**：Node.js `22 LTS+`、`pnpm` 包管理器
- **标准 `package.json` 脚本约定**：
  - `pnpm dev`：启动 Vite 8 本地开发服（自动启用 DEV 调试抽屉 `Ctrl+Shift+D`）
  - `pnpm build`：TypeScript 类型检查（`tsc --noEmit`）+ Vite 8 Rolldown 生产构建（自动 Tree-Shake 剔除调试工具）
  - `pnpm test`：运行 Vitest `v5.1.2` 规则/AI/存档单元测试
  - `pnpm sim`：运行 `scripts/simulate.ts` 无头批量 AI 对局模拟，输出 E5 平衡统计报告

### 工程初始化与首步操作清单（First Steps）

```bash
# 1. 初始化 React + TypeScript 工程（pnpm）
pnpm create vite . --template react-ts

# 2. 安装核心运行依赖与构建/测试依赖
pnpm add pixi.js zustand zod
pnpm add -D tailwindcss @tailwindcss/vite vitest

# 3. 迁移现有 Lyria BGM 歌单至 Vite 静态流式目录
mkdir -p public/assets/audio/bgm
mv assets/audio/bgm/*.m4a public/assets/audio/bgm/
```

**启动顺序：**
1. 执行上述初始化与依赖安装命令，并在 `vite.config.ts` 启用 `@tailwindcss/vite`、在 `src/styles/theme.css` 导入 `DESIGN.md` 全量 `@theme` 令牌。
2. 迁移现有 4 首 `.m4a` BGM（含 `cloud_gen_shin.m4a`）至 `public/assets/audio/bgm/` 并登记至 `src/config/bgmPlaylist.ts`。
3. 按下方配置接入 **Context7** 与 **Chrome DevTools MCP**，确保 AI Agent 编码期始终查询最新版本 API 与真机视口表现。
4. 按 Epic 顺序从 **E1（`src/config/` + `src/engine/` + `tests/engine/`）** 起步，先跑通纯规则单测与 64–72 格可玩垂直切片。

### Cloudflare Pages 部署配置

- **Build command**：`pnpm build`
- **Build output directory**：`dist`
- **静态缓存头（`public/_headers`）**：对 Vite 指纹产物 `/assets/*.js|css` 配置长期不可变缓存（`Cache-Control: public, max-age=31536000, immutable`）；对流式 BGM `/assets/audio/bgm/*` 配置合理缓存并支持 Range 流式请求。

### AI 辅助开发 MCP 配置（第 3 步已确认）

1. **Context7（`upstash/context7`）**——实时拉取 PixiJS v8、React 19、Tailwind v4、Vite 8、Zustand v5、Zod v4 最新官方 API 文档：
   ```json
   {
     "mcpServers": {
       "context7": {
         "command": "npx",
         "args": ["-y", "@upstash/context7-mcp"]
       }
     }
   }
   ```
2. **Chrome DevTools MCP（`ChromeDevTools/chrome-devtools-mcp`）**——实时调试运行中页面 DOM、控制台、移动端视口截图与性能分析：
   ```json
   {
     "mcpServers": {
       "chrome-devtools": {
         "command": "npx",
         "args": ["-y", "chrome-devtools-mcp@latest"]
       }
     }
   }
   ```
3. **可选增强**：`sessa/pixijs-mcp`（基于 CDP 检视运行中 PixiJS 场景树）及 `pixijs/pixijs-skills` 编码规范参考。

---

## 架构验证（Architecture Validation）

### 验证总览表

| 核验维度 | 结果 | 备注 |
|---|---|---|
| 决策兼容性（Decision Compatibility） | **PASS** | 技术栈、横切规范、目录结构与模式间零冲突 |
| GDD / UX 覆盖度（GDD Coverage） | **PASS** | 9/9 核心系统与全部性能/平台指标覆盖；已记录“移除一键快进与倍速”的范围精简 |
| 实现模式完整性（Pattern Completeness） | **PASS** | 覆盖 3 项定制模式（N1–N3）、4 项标准模式（P1–P4）与 8 条一致性红线 |
| Epic 映射（Epic Mapping） | **PASS** | v1.0（E1–E5）与 Post-v1.0（E6）全部映射至明确目录与模式 |
| 文档完整性（Document Completeness） | **PASS** | 补齐执行摘要与开发/部署/MCP 环境章节，无占位符与未决项 |

### 覆盖率统计

- **覆盖核心系统**：`9 / 9`
- **核验通过的核心决策**：`8` 项（D1–D8）+ `3` 项关键 ADR
- **定义实现模式**：`3` 项专属定制模式 + `4` 项标准工程模式 + `5` 项横切规范

### 本次验证已解决的问题

1. 同步清理第 2、3、4、5、6 步中「一键快进」与「`1x/2x/4x` 倍速」的残留引用，统一 S05 为纯高优战况摘要条、统一 `src/runtime/playbackController.ts` 文件名。
2. 补齐文首「执行摘要（Executive Summary）」与「开发与部署环境（Development & Deployment Environment）」章节（含 MCP 配置、Cloudflare Pages 构建参数与 `pnpm` 脚本）。

### 验证日期

2026-12-18
