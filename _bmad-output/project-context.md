---
project_name: 'DaFuWen'
user_name: 'Tlragso'
date: '2026-12-18'
sections_completed: ['technology_stack', 'engine_rules', 'performance_rules', 'organization_rules', 'testing_rules', 'platform_rules', 'anti_patterns']
status: 'complete'
rule_count: 23
optimized_for_llm: true
existing_patterns_found: 7
source_architecture: '_bmad-output/game-architecture.md'
---

# DaFuWen — AI Agent 项目上下文速查规范（Project Context）

_本文件专为后续参与开发的 AI Agent 编写，仅浓缩容易被遗漏的硬性架构红线、引擎坑点、性能护栏与编码约定。完整设计详见 `_bmad-output/game-architecture.md`、`gdd.md`、`DESIGN.md` 与 `EXPERIENCE.md`。_

---

## 技术栈与核验版本（Technology Stack & Versions）

- **渲染引擎**：`pixi.js` `v8.23.0`（命令式挂载，WebGPU 优先 / WebGL2 自动回退，不使用 `@pixi/react`）
- **UI 框架与样式**：`react` `v19.3` + `tailwindcss` `v4.3`（`@tailwindcss/vite` + CSS-first `@theme`）
- **构建与语言**：`vite` `v8.4`（Rolldown）+ `typescript` `v7.0.2`（`strict: true`，已于 Story 1.1 评审确认升级）+ `pnpm` + Node.js `22 LTS+`
- **状态 / 校验 / 测试**：`zustand` `v5.1.0`、`zod` `v4.6.7`、`vitest` `v5.1.2`
- **目标交付平台**：Cloudflare Pages 纯静态站点（桌面键鼠 + 移动竖/横屏全触控，零外部 CDN）

---

## 关键实现规则（Critical Implementation Rules）

### 引擎与框架铁律（Engine & Framework Rules）

- **PixiJS v8 命令式隔离**：地图画布通过 `src/renderer/BoardRenderer.ts` 独立挂载与运行 `Application.init({ preference: 'webgpu' })`（自动回退 WebGL2），**严禁引入 `@pixi/react` 或用 React 状态驱动每帧动画**；Pixi 端在 React 外部直接通过 `useGameStore.subscribe(...)` 监听状态切片与 `TypedEventBus`。
- **显式 `PendingInteraction` 中断流**：岔路、护盾抵伤、债务赎身（S14，含步进中途机器人决斗败北欠费 `AFTER_ROBOT_DUEL` 恢复反向与余步）、星门、奇遇、地貌选择、机器人比骰、Lv.4 进化与胜负转无尽全部建模为可序列化 `GameState.pendingInteraction`，**严禁使用 `await openModal()` 异步回调阻塞结算管线**，确保任意节点自动存档后刷新可原位恢复。
- **单层互斥 UI 纪律**：React 19 侧通过 `uiStore` 单一枚举字段严格保证至多同时存在 1 个抽屉或 1 个模态弹窗，**严禁双层弹窗叠加**；S12/S14 弹窗需保留「按住窥视地图（`opacity: 0.12` + `pointer-events: none`）」瞬态。
- **Tailwind v4 CSS-First 令牌**：在 `src/styles/theme.css` 通过 `@import "tailwindcss";` 与 `@theme` 1:1 映射 `DESIGN.md` 全量色彩/排版/圆角令牌，不使用旧版 `tailwind.config.js`，不引入外部字体 CDN。
- **固定节奏有序事件播演**：引擎同步返回 `DomainEvent[]`，由 `src/runtime/playbackController.ts` 按固定步进节奏（人类 `200ms/步`、AI `150ms/步`；`prefers-reduced-motion` 下 `120ms` 淡入淡出）顺序播演；**已移除一键快进与 `1x/2x/4x` 倍速，S05 仅保留高优战况摘要条**。

### 性能与内存规则（Performance & Memory Rules）

- **硬预算红线**：Cloudflare Pages 首屏 TTI `< 2.0s`；中后期满建筑稳定 `60 FPS`（帧预算 `≤ 16.6ms`）；常驻内存桌面 `≤ 250 MB`、移动 `≤ 150 MB`；关键状态自动存盘 `< 50ms`。
- **SVG 预烘培纹理缓存**：手绘 SVG 源由 `TextureAtlasCache` 按 `min(devicePixelRatio, 2)` 烘培为有限数量 Pixi `Texture` 并由 `Sprite` 复用，**禁止在 64–72 格上每帧重绘复杂矢量 `Graphics` 路径**。
- **BGM 强制流式防 PCM 爆炸**：`public/assets/audio/bgm/*.m4a` 必须使用 HTML5 `<audio preload="none">` 按需流式加载，**严禁用 Web Audio `decodeAudioData` 整首解码 BGM**（防移动端内存暴涨触发 Safari 闪退）；仅轻量 SFX（`≤ 500 KB`）走 Web Audio API。
- **热路径零日志、零分配**：Pixi `Ticker`、`pointermove` 与 AI 3–6 步搜索内层循环**严禁调用 `logger.*` 或高频 `new` 对象**；金币瀑布与上浮飘字必须使用 `ParticleContainer` + 固定容量对象池（移动端粒子并发上限自动为桌面 `50%`）。

### 代码组织与依赖边界（Code Organization Rules）

- **物理单向依赖铁律**：`ui / renderer → state → runtime → ai → engine → config → types`。
  - `src/engine/` 与 `src/ai/` **严禁 import** `react`、`pixi.js`、`zustand`、`ui/`、`renderer/`、`storage/`、`audio/` 及任何浏览器全局对象（`window` / `document` / `localStorage` / `Audio`）。
  - `src/ui/` **严禁直接调用** `executeCommand` 或 `decideAiCommand`，所有操作必须经 `state → runtime/transport.ts` 派发。
  - `src/renderer/` **严禁反向 import** `src/ui/` 组件。
- **四层 SSOT 配置隔离**：不可变结构常量放 `src/config/constants.ts`，E5 可调数值放 `src/config/balance.ts`，端侧参数放 `src/config/platform.ts`，玩家偏好存 `dafuwen:v1:settings`；**严禁在 UI/渲染代码里硬编码规则数值或公式**。
- **命名约定**：React 组件 `PascalCase.tsx`；Pixi 渲染/控制器类 `PascalCase.ts`；引擎/AI/配置/单测 `camelCase.ts`；SVG 与音频静态资源 `snake_case`；领域事件 `domain:pastTense`，表现信号 `target:imperative`。

### 测试与数值模拟规则（Testing & Simulation Rules）

- **确定性种子单测**：`tests/engine/`、`tests/ai/` 与 `tests/storage/` 使用 `vitest v5.1.2`（`pnpm test`）；所有含随机分支的测试**必须传入固定种子**（Mulberry32），禁止编写非确定性 flaky 测试。
- **核心必测边界**：加法过路费修正池 + `1.75×` 危机封顶、1–5 章清算倍率、己方地/起锚港免远征税、无反制直买强买、脚下施放约束（绝对路障免自拦 / 建桥断桥令仅桥头 / 地貌重塑卷仅脚下）、「自动猜拳机器人」（全员经过/停留比骰、平局机器人赢、输反向缴 `42🪙` 入奖池、赢摧毁独吞、单次行动连续反向防乒乓上限 `2` 次、`AFTER_ROBOT_DUEL` 债务挂起恢复）、量子传送石严格触发冷却且回港不触发清算、债务赎身挂起后原位恢复强买、以及 Zod 存档损坏与无痕禁写降级。
- **无头平衡压测（`pnpm sim`）**：任何修改 `src/config/balance.ts` 或 `src/ai/` 的变更均须通过 `scripts/simulate.ts` 批量无头模拟验证无死循环、无 `NaN` 现金且指标收敛于 GDD 目标区间。

### 平台与构建规则（Platform & Build Rules）

- **Cloudflare Pages 零 CDN 交付**：构建命令 `pnpm build`（先 `tsc --noEmit` 再 Vite 8 构建，产物输出 `dist/`）；**严禁任何外链字体、外链脚本或 CDN 依赖**；4 首现有 Lyria BGM（含 `cloud_gen_shin.m4a`）统一迁入 `public/assets/audio/bgm/` 并在 `src/config/bgmPlaylist.ts` 注册。
- **双端交互与安全区硬约束**：
  - 画布强制 `touch-action: none` + `overscroll-behavior: none`，由 `CameraController` 统一处理桌面拖拽/滚轮与移动单指拖拽/双指捏合（缩放锁定 `0.22×–2.0×`，位移 `> 8px` 抑制节点误点并解除棋子追踪）。
  - 全部贴边 HUD 必须叠加 `env(safe-area-inset-top / bottom / left / right)`，全端按钮点击热区 `≥ 44×44 px`（间距 `≥ 8px`）。
  - 音频首次加载受浏览器自动播放策略拦截时**必须静默降级为纯 SFX**，首次用户手势后平滑淡入 BGM。
- **DEV 调试代码严格隔离**：开发调试抽屉（`Ctrl+Shift+D`）必须包裹在 `if (import.meta.env.DEV)` 且使用 `React.lazy` 懒加载，确保生产包 100% Tree-Shake 剔除。

### 绝不能踩的坑与反模式（Critical Don't-Miss Rules）

- **禁止裸 `Math.random()`**：`src/engine/` 与 `src/ai/` 中任何随机抽取（掷骰、道具、黑市波动、奇遇、首登奖）必须只消费 `state.rngState`，违例直接破坏存读档复现、无头压测与未来 E6 联机。
- **禁止原生系统 Emoji 与比例跳动数字**：地图与正式 UI 全部使用 `src/assets/svg/` 手绘矢量图标（`2px` `#3A2B1F` 墨线），严禁渲染系统 Emoji；所有动态跳变数值（现金、过路费、市价、回合）必须启用 `tabular-nums` 等宽字体。
- **禁止用 `throw` 表达业务拒绝**：规则层与存储层一律返回 `Result<T, GameError>`；仅基础设施未捕获异常交由顶层 React ErrorBoundary 兜底。
- **严防 GDD 明确废弃/禁做的回归坑**：
  - **不要**恢复“40,000 总估值分”进度条（胜利以回合初扣完远征税后的真实净现金为准）；
  - **不要**添加亲身强买时的“原主加价反制弹窗”（强买付清即成交）；
  - **不要**添加“一键快进”或“`1x/2x/4x` 倍速”按钮（已明确精简为固定节奏播演）；
  - **不要**在常规远程升级/进化时忘记扣减“每回合限 1 次远程额度”，或让量子传送石绕过设施冷却/触发回港清算；
  - **不要**做暗箱作弊 AI（AI 仅允许配置化的轻微开局初始缓冲，局内规则与人类 100% 对等）。
- **本地存储三键隔离与容错**：严禁把战局、图鉴、设置塞进同一个 `localStorage` 键；读档必须先经 Zod `v4.6.7` 校验，损坏时温和清理回退新局，无痕模式写失败切内存模式不白屏。

---

## 使用指南（Usage Guidelines）

**致 AI Agent：**
- 编写任何游戏代码前先通读本文件并严格遵守全部 23 条红线。
- 遇到模糊边界时，一律优先选择更严格、更解耦、对 E6 联机更友好的实现。
- 如实现过程中沉淀出新的反直觉约定，同步更新本文件。

**致项目维护者：**
- 保持本文件精简高密度，仅保留 AI 容易踩坑的非显而易见规则。
- 技术栈升级、平衡机制变更或范围调整时及时同步更新，定期剔除过时条目。

Last Updated: 2026-12-19
