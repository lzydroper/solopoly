---
baseline_commit: 470fde6aa00f92eb6fee5ec2a91dc7b4160e73a5
---

# Story 2.5: 5 位差异化 AI 性格权重矩阵、固定节奏有序播演与对手/战况追踪（S04 / S05）

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 玩家,
I want 在一局中面对 1–5 位风格迥异、意图清晰可辨的 AI 对手，并以舒适稳定的节奏实时追踪它们的现金冲线与关键动作,
so that 我能看懂每位对手的策略倾向并及时展开断桥、掠夺或强买反制。

## Acceptance Criteria

1. **5 位差异化 AI 性格权重矩阵与 SSOT 配置（`src/config/aiProfiles.ts`）**
   - **Given** `AiProfileId`（`'crimson' | 'astral' | 'emerald' | 'abyss' | 'azure'`）与 GDD 6 维性格权重矩阵
   - **When** 对局配置 `1–5` 位 AI（默认 `4` 位：`crimson`、`astral`、`emerald`、`abyss`）并进入连续多回合对抗
   - **Then** `src/config/aiProfiles.ts` 作为 SSOT 完整定义 5 位 AI 的中文名、流派称号、色盲安全纹章标识、识别色令牌与 6 维权重矩阵（含 `cashReserveFloor` 与 `fortressPreference`）：
     - `crimson`（赤焰霸主 · 铁血要塞流）：咽喉/要塞 `1.6×`、秘晶/天赋 `1.0×`、黑市套利 `0.85×`（激进留现 `180🪙`）、破坏/断桥 `1.3×`、跑章机动 `1.0×`、Lv.4 要塞倾向 `85%`；颜色 `#C4322B`（锯齿火焰徽）；
     - `astral`（星穹大贤 · 秘晶天赋流）：咽喉/要塞 `1.0×`、秘晶/天赋 `1.7×`、黑市套利 `1.0×`（留现 `280🪙`）、破坏/断桥 `0.8×`、跑章机动 `1.1×`、Lv.4 奇观倾向 `75%`（要塞 `25%`）；颜色 `#6A3FA0`（环状星盘徽）；
     - `emerald`（翡翠财阀 · 黑市囤积流）：咽喉/要塞 `1.1×`、秘晶/天赋 `1.1×`、黑市套利 `1.7×`（留现 `300🪙`，中后期冲线留现）、破坏/断桥 `0.9×`、跑章机动 `1.1×`、Lv.4 奇观倾向 `65%`（要塞 `35%`）；颜色 `#1D7A52`（菱形切面徽）；
     - `abyss`（深渊刺客 · 断桥搅局流）：咽喉/要塞 `1.2×`、秘晶/天赋 `1.0×`、黑市套利 `1.0×`（留现 `240🪙`）、破坏/断桥 `1.8×`（专盯领跑者）、跑章机动 `1.3×`、Lv.4 要塞倾向 `80%`；颜色 `#3E4C59`（尖耳狐面徽）；
     - `azure`（沧澜行商 · 远征盖章流）：咽喉/要塞 `0.9×`、秘晶/天赋 `1.1×`、黑市套利 `1.3×`（留现 `240🪙`）、破坏/断桥 `1.0×`、跑章机动 `1.8×`（抢双倍充能骰/遥控骰）、Lv.4 均衡 `50% / 50%`；颜色 `#C26D18`（船锚双钩徽）；
   - **And** `createInitialGameState` 自动为 AI 绑定正式中文名，`decideAiCommand(state, aiId, config, weights?)` 未显式传 `weights` 时自动按 `aiId` 加载对应性格权重矩阵，且在确定性对照测试与多回合统计中表现出清晰可区分的行为差异（如赤焰偏咽喉要塞、星穹偏秘晶奇观、翡翠偏黑市套利留现、深渊偏领跑者断桥/设障、沧澜偏双骰/遥控骰跑章）。

2. **固定节奏有序领域事件播演器与 AI 回合自动驱动（`src/runtime/playbackController.ts` + `src/state/gameStore.ts`）**
   - **Given** 架构决策 D3/N2 与 `src/config/constants.ts` 中的 `FIXED_PLAYBACK_MS`
   - **When** 任意人类或 AI 指令经 `transport.dispatch` 产出 `DomainEvent[]`
   - **Then** `EventPlaybackController` 严格以 FIFO 顺序按统一固定节奏消费事件：
     - 人类步进 `200ms/步`（`FIXED_PLAYBACK_MS.HUMAN_STEP`）、AI 步进 `150ms/步`（`FIXED_PLAYBACK_MS.AI_STEP`）、掷骰 `380ms`（`FIXED_PLAYBACK_MS.DICE_ROLL`）、浮桥开合 `450ms`（`FIXED_PLAYBACK_MS.BRIDGE_TOGGLE`）、盖章回弹 `220ms`（`FIXED_PLAYBACK_MS.STAMP_BOUNCE`）；
     - `prefers-reduced-motion: reduce` 下所有非零播演步长统一压缩为 `120ms`（`FIXED_PLAYBACK_MS.REDUCED_MOTION`）；
     - **严禁挂载或暴露任何「一键快进」或「`1x / 2x / 4x` 倍速」控件或 API**；
   - **And** 播演步进期间同步维护视觉棋子位置覆盖（`visualTokenOverrides`）与 `camera:focusNode` 信号，让地图棋子按固定节奏逐格推进而非瞬间闪现；播演清空后若当前轮到存活 AI 且未挂起 `VICTORY_PROMPT`，由状态/运行时层自动调用 `decideAiCommand` 驱动下一条 AI 指令直到轮回人类回合或对局结束；重开战局/卸载时彻底取消挂起定时器零泄漏。

3. **S03 顶栏领跑 AI 徽章（含 80% 脉冲预警）与 S04 全员对手快览浮层（`src/ui/hud/RivalGlancePopover.tsx`）**
   - **Given** 对局存在 `1–5` 位 AI 对手与 `config.balance.aiWarningGoalRatio`（`0.8`）
   - **When** 玩家查看 S03 顶栏或点击领跑 AI 徽章展开 S04 全员对手快览
   - **Then** S03 顶栏实时显示领跑 AI 迷你徽章（手绘内联 SVG 纹章 + 中文名 + 等宽净现金 + 标准双轨模式下目标占比）；当任意存活 AI 在标准双轨非无尽模式下净现金达到胜利目标 `≥ 80%` 时，徽章切换琥珀脉冲预警态（`bg-warning-soft border-warning text-warning`，遵循 `prefers-reduced-motion` 停用脉冲动画）并在 S05 触发朱红高优预警；
   - **And** 点击领跑徽章展开 `S04 全员对手快览`（与底部抽屉/S05 简史单层互斥，点外部/`Esc`/再点徽章收起）：
     - 存活 AI 按净现金降序排列，已破产 AI 沉底置灰加盖「已破产」印戳且禁用点击；
     - 每行呈现色盲安全手绘 SVG 纹章（**零系统 Emoji**）、名称与流派副标、等宽净现金及目标占比进度条、已盖印章数（`X/5`）、领地数（含 Lv.4 计数）；
     - 点击任意存活 AI 行调用 `BoardRenderer.focusPlayer(aiId)` 将镜头平滑聚焦至该 AI 当前棋子并收起浮层（即使在 AI 回合播演中亦允许自由查阅）。

4. **S05 高优战况摘要条与最近 10 条简史（`src/runtime/battleTicker.ts` + `src/ui/hud/BattleTickerBar.tsx`）**
   - **Given** 领域事件流 `DomainEvent[]` 与 `GameState` 现金预警监控
   - **When** 局内发生高价值局势转折
   - **Then** S05 仅筛选并播报高价值局势转折（不刷屏无关琐事）：
     - 战略浮桥开关（`bridge:toggled`）；
     - 亲身强买易主（`property:boughtOut`）；
     - Lv.4 双分支进化（`property:evolved`）；
     - 掠夺蜂洗劫 / 要塞虹吸掠夺（`plunder:executed` / `fortress:siphoned`）；
     - 自动猜拳机器人大奖爆破（`robot:destroyed`）；
     - 玩家破产淘汰（`player:bankrupt`）；
     - AI 净现金跨过胜利目标 `≥ 80%` 朱红急报（带去重防刷屏）；
   - **And** 默认单行展示最新 1 条摘要（高优预警切 `bg-danger-soft border-danger text-danger` 朱红醒目态），点击展开/收起最近 **10 条** 简明战史，所有数值文案由 `src/config/copyTemplates.ts` 动态注入，零系统 Emoji、零快进/倍速按钮、全按钮热区 `≥ 44×44 px`、等宽数字 `tabular-nums`。

5. **架构纯度、确定性 Vitest 单测与构建全通过**
   - `tests/engine/boundaries.test.ts` 持续全绿（`src/config/` 不反向依赖 `src/ai/`、`src/ui/` 不直接调用 `executeCommand`/`decideAiCommand`）；
   - 新增单测覆盖：5 位 AI 性格权重矩阵与可区分行为差异对照、`EventPlaybackController` 固定节奏 FIFO 播演（人类 `200ms` / AI `150ms` / 掷骰 `380ms` / 浮桥 `450ms` / reduced-motion `120ms` / `cancel()` 防泄漏）、高优战况过滤 + 10 条截断 + 80% 预警去重；
   - `pnpm test` 与 `pnpm build` 零错误通过。

## Tasks / Subtasks

- [x] Task 1: 建立 5 位差异化 AI 性格权重矩阵 SSOT 并贯通引擎与 AI 内核（AC: #1, #5）
  - [x] Subtask 1.1: 新建 `src/config/aiProfiles.ts`，将 `AiPersonalityWeights`、`DEFAULT_AI_WEIGHTS` 与 `AiProfileDefinition`（含 `id`、`name`、`archetype`、`crestId`、`shortGlyph`、`colorHex`、`colorToken`、`weights`）定义在 `config` 层（避免 `config → ai` 逆向依赖），提供 `AI_PROFILES`、`AI_PROFILE_ORDER`、`DEFAULT_AI_COUNT = 4`、`selectAiProfiles(count)` 与 `getAiPersonalityWeights(playerId)`。
  - [x] Subtask 1.2: 更新 `src/ai/types.ts` 从 `../config/aiProfiles.ts` 重导出 `AiPersonalityWeights` 与 `DEFAULT_AI_WEIGHTS`；更新 `src/ai/agent.ts` 让 `decideAiCommand(state, aiId, config, weights?)` 默认调用 `getAiPersonalityWeights(aiId)`；更新 `src/engine/state.ts` 让 `createInitialGameState` 为 AI 玩家自动赋值 `AI_PROFILES[id]?.name ?? id`。
  - [x] Subtask 1.3: 在 `src/config/copyTemplates.ts` 补齐 S04/S05 高优战况、80% 现金预警、领跑徽章与 AI 行动状态文案模板（全部参数化占位符，零硬编码规则数值）。

- [x] Task 2: 实现固定节奏有序事件播演器与高优战况提取器（`src/runtime/`）（AC: #2, #4）
  - [x] Subtask 2.1: 新建 `src/runtime/battleTicker.ts`，实现纯函数 `extractBattleTickerEntries(prevState, nextState, events, config, warnedAiIds)` 与 `appendTickerEntries(history, incoming, limit = 10)`，仅提取断桥/开桥、强买、Lv.4 进化、掠夺/要塞虹吸、机器人爆破、破产淘汰与 AI `≥ aiWarningGoalRatio` 现金急报（含 `warnedAiIds` 防刷屏状态迁移）。
  - [x] Subtask 2.2: 新建 `src/runtime/playbackController.ts`，实现 `EventPlaybackController`：严格按 `FIXED_PLAYBACK_MS`（`HUMAN_STEP: 200`、`AI_STEP: 150`、`DICE_ROLL: 380`、`BRIDGE_TOGGLE: 450`、`STAMP_BOUNCE: 220`、`REDUCED_MOTION: 120`）FIFO 顺序消费 `DomainEvent[]`，支持注入定时器与 `reducedMotion` 检测，触发每事件视觉回调与 `runtimeBus` 信号，提供 `cancel()` / `dispose()`，严禁快进/倍速接口。

- [x] Task 3: 将固定节奏播演、棋子逐格视觉覆盖与 AI 自动回合循环接入 `gameStore` 与 `BoardRenderer`（AC: #1, #2, #3）
  - [x] Subtask 3.1: 更新 `src/state/gameStore.ts`：默认开局改为 `selectAiProfiles(DEFAULT_AI_COUNT)`（4 位 AI）；集成 `EventPlaybackController`、`isPlaybackBusy`、`visualTokenOverrides`、`tickerEntries`（上限 10 条）与 `warnedAiIds`；在人类/AI 指令执行后启动固定节奏播演，在播演清空后自动调度下一位存活 AI（遇到人类回合、`VICTORY_PROMPT` 或 `GAME_OVER` 时自动停下）；`startNewGame()` 调用 `playbackController.cancel()` 清空旧局定时器与战况历史。
  - [x] Subtask 3.2: 更新 `src/state/uiStore.ts`：新增互斥浮层状态 `activePopover: 'rivals' | 'ticker' | null`（与 `activeDrawer`、`targetingState` 严格单层互斥，打开抽屉自动关闭浮层，打开浮层自动关闭抽屉）。
  - [x] Subtask 3.3: 更新 `src/renderer/BoardRenderer.ts`：棋子渲染优先读取 `visualTokenOverrides[playerId] ?? player.position` 实现逐格固定节奏步进；订阅 `runtimeBus` 的 `camera:focusNode` 与 `camera:fitAll`（并在 `dispose()` 正确退订）；玩家识别色统一复用 `AI_PROFILES` SSOT 色值。

- [x] Task 4: 实现 S03 领跑 AI 徽章、S04 全员对手快览与 S05 高优战况摘要条 UI 壳（AC: #2, #3, #4）
  - [x] Subtask 4.1: 新建 `src/ui/hud/PlayerCrestIcon.tsx`：纯手绘内联 SVG 色盲安全纹章组件（`2px` `#3A2B1F` 墨线 + 6 位玩家专属几何形态与色值，零原生系统 Emoji）。
  - [x] Subtask 4.2: 新建 `src/ui/hud/RivalGlancePopover.tsx`（S04）：按存活净现金降序 + 破产沉底置灰展示 1–5 位 AI 纹章、名称、流派、净现金与目标占比条（`tabular-nums`）、印章数、领地/Lv.4 数；点击存活 AI 行聚焦镜头并关闭浮层。
  - [x] Subtask 4.3: 新建 `src/ui/hud/BattleTickerBar.tsx`（S05）：单行常驻高优战况摘要条（高优告警切朱红态，无快进/倍速按钮），点击展开/收起最近 10 条简史列表。
  - [x] Subtask 4.4: 更新 `src/ui/PlayableBoardView.tsx`：在 S03 顶栏挂载领跑 AI 摘要徽章（`≥ 80%` 琥珀脉冲预警，点击切换 S04）；挂载 S05 战况摘要条（与 S13/Toast 错位防遮挡）；AI 回合或播演中锁定人类掷骰/结束回合/抽屉与 `Space`/`1–4` 快捷键，展示轻量「{aiName} 行动中…」状态胶囊，同时允许自由查阅 S04/S05 与 `Esc` 收起。

- [x] Task 5: 编写确定性 Vitest 单测与全量回归构建验收（AC: #1, #2, #3, #4, #5）
  - [x] Subtask 5.1: 新建 `tests/ai/profiles.test.ts`：校验 5 位性格配置 SSOT、1–5 位开局选取、`createInitialGameState` 中文名绑定，以及 5 位性格在相同关键局面与多局对照下的可区分行为差异（赤焰要塞 vs 星穹/翡翠奇观、翡翠黑市留现、深渊断桥设障、沧澜跑章双骰/遥控骰）。
  - [x] Subtask 5.2: 新建 `tests/runtime/playbackAndTicker.test.ts`：用可注入假时钟验证 `EventPlaybackController` 严格 FIFO 与 `FIXED_PLAYBACK_MS`（`200ms`/`150ms`/`380ms`/`450ms`/`220ms`/`120ms`）、`cancel()` 防旧局回调泄露、`visualTokenOverrides` 逐格推进，以及 `battleTicker` 高优过滤、10 条上限、80% 预警去重与跌破重触发。
  - [x] Subtask 5.3: 运行 `pnpm test`（含 `boundaries.test.ts`）与 `pnpm build`，确保全部单测与类型/生产构建零错误通过。

### Review Findings

- [x] [Review][Patch] P1：加固运行时播演与调度护栏——`onComplete` 仅在 `!playbackController.isPlaying` 时释放播演锁；`dispatchCommand` 在播演中拦截人类重复指令（返回 `INVALID_PHASE`）；`scheduleNextAiStep` 新增单回合 `MAX_AI_STEPS_PER_TURN = 32` 防死循环上限 [`src/state/gameStore.ts:43, 152, 238, 267`]
- [x] [Review][Patch] P2：解除播演自动镜头劫持——为 `camera:focusNode` 增加 `source?: 'auto' | 'manual'`；拖拽 `> 8px`、捏合或手动点击 S04/S05/全景看图时暂停当回合自动镜头追踪，切换至下一行动玩家或按 `F` 键时恢复 [`src/runtime/eventBus.ts:4`, `src/renderer/CameraController.ts:132`, `src/renderer/BoardRenderer.ts:115`, `src/state/gameStore.ts:227`]
- [x] [Review][Patch] P3：严守单层互斥 UI 与完整外部点击收起——`showHumanPending` 弹出人类决策模态时自动关闭 `activePopover` 并禁用顶栏浮层触发；补充文档级 `pointerdown` 监听，点击 `[data-popover-root="true"]` 外部任意区域即收起 S04/S05 [`src/ui/PlayableBoardView.tsx:180`, `src/ui/hud/BattleTickerBar.tsx:28`, `src/ui/hud/RivalGlancePopover.tsx:78`]
- [x] [Review][Patch] P4：消除窄屏顶栏换行遮挡并补齐安全区——将 S03 顶栏、S05 战况条、S04 对手快览、S13 选目标条与错误 Toast 收口至统一顶部纵向文档流容器；S06 镜头控制条补齐 `var(--safe-top)`，S04 继承双侧安全区边距 [`src/ui/PlayableBoardView.tsx:311, 417, 469`, `src/ui/hud/BattleTickerBar.tsx:28`, `src/ui/hud/RivalGlancePopover.tsx:76`]
- [x] [Review][Patch] P5：修复致命一击播演期间破产棋子提前消失——在 `visualTokenOverrides` 播演结束前保留渲染该玩家棋子，走完最后一步后再退场 [`src/renderer/BoardRenderer.ts:386`]
- [x] [Review][Patch] P6：消除 `battleTicker` 模块级可变状态并补全定位——移除 `let tickerSeq` 改用基于 `turn` + `lastSeqByPlayer` 合计 + 事件序号的纯确定性无碰撞 ID；为 `plunder:executed` 与 `player:bankrupt` 补全 `focusNodeId` 供 S05 简史行点击定位 [`src/runtime/battleTicker.ts:30, 146, 212`]
- [x] [Review][Patch] P7：对齐双端数值展示与等宽字体——S04 拆分文本占比（`0–999%`，对齐 S03）与进度条宽（`0–100%`）；全员 AI 破产时 S03 徽章改显 `全员已破产`（接入 `copyTemplates.ts`）；S05 战况文案补充 `tabular-nums` [`src/config/copyTemplates.ts:77`, `src/ui/hud/RivalGlancePopover.tsx:44`, `src/ui/hud/BattleTickerBar.tsx:54, 98`, `src/ui/PlayableBoardView.tsx:379`]
- [x] [Review][Patch] P8：补齐 AC #5 静态依赖边界自动化守卫——扩展 `tests/engine/boundaries.test.ts` 覆盖 `src/config`、`src/ui`、`src/renderer` 单向依赖边界与 `src/ui/hud` 零原生系统 Emoji 检查 [`tests/engine/boundaries.test.ts:94`]
- [x] [Review][Patch] P9：补齐 `useGameStore` 假时钟集成测试——覆盖 `battleTicker` 纯确定性 ID 与定位断言、播演期防重复派发、`startNewGame()` 递增 `sessionGeneration` 防旧回调泄露、以及 `VICTORY_PROMPT` 阻断 AI 自动调度 [`tests/runtime/playbackAndTicker.test.ts:273, 323`]

## Dev Notes

### 现有代码审计与 UPDATE 文件防回归清单（严禁跳过！）

1. **`src/ai/types.ts` & `src/ai/agent.ts`（Story 2.4 交付）**
   - **当前状态**：`AiPersonalityWeights` 与 `DEFAULT_AI_WEIGHTS` 定义在 `src/ai/types.ts`，`decideAiCommand` 默认参数为 `weights = DEFAULT_AI_WEIGHTS`。
   - **本 Story 变更**：将 `AiPersonalityWeights` 与 `DEFAULT_AI_WEIGHTS` 定义上移至 `src/config/aiProfiles.ts`，`src/ai/types.ts` 保留 `export { DEFAULT_AI_WEIGHTS, type AiPersonalityWeights } from '../config/aiProfiles.ts'`（确保既有 `tests/ai/*.test.ts` 导入零破坏）；`decideAiCommand` 默认改用 `weights ?? getAiPersonalityWeights(aiId)`。
   - **必须保留**：单向依赖 `ai → engine → config → types` 绝对不能倒置（`src/config/` 严禁 import `src/ai/`！）；Story 2.4 全部 12 条 AI 单测与 `< 3ms` 性能预算保持全绿。

2. **`src/engine/state.ts`（L271–274）**
   - **当前状态**：`createInitialGameState` 将非人类玩家 `name` 设为 `playerId`（例如 `'crimson'`）。
   - **本 Story 变更**：改为 `isHuman ? options.humanName : getAiDisplayName(playerId)`（从 `src/config/aiProfiles.ts` 读取，未知 ID 回退 `playerId`）。
   - **必须保留**：`src/engine/` 依赖纯度不变（仅 import `../config/aiProfiles.ts`）；已审计 `tests/` 全部 15 个测试文件，无任何用例断言 `players.crimson.name === 'crimson'`。

3. **`src/state/gameStore.ts`（L23–123）**
   - **当前状态**：`DEFAULT_OPTIONS.aiPlayerIds` 写死为 `['crimson', 'emerald']`（仅 2 位）；`dispatchCommand` 同步执行 `executeCommand` 后直接更新 `gameState`，没有任何播演队列、棋子逐格覆盖、战况摘要历史或 AI 自动回合驱动。
   - **本 Story 变更**：
     - `DEFAULT_OPTIONS.aiPlayerIds` 升级为 `selectAiProfiles(DEFAULT_AI_COUNT)`（默认 4 位：`crimson`、`astral`、`emerald`、`abyss`）；
     - 挂载 `EventPlaybackController` 实例，每次 `dispatchCommand` 成功后：
       1. 立即同步提交新 `gameState`（保证后续 E4 自动存档永不丢状态），同时在开始播演前将涉及 `token:stepped` / `teleport:warped` / `portal:warped` 的玩家起点写入 `visualTokenOverrides`；
       2. 经 `extractBattleTickerEntries` 提取高优战况并追加至 `tickerEntries`（截断至最新 10 条），更新 `warnedAiIds`；
       3. 启动 `playbackController.enqueue(events, onComplete)`，逐事件更新 `visualTokenOverrides` 并发射 `runtimeBus.emit('camera:focusNode', ...)`；
       4. 队列清空后清空 `visualTokenOverrides` 与 `isPlaybackBusy = false`；若当前 `phase !== 'GAME_OVER'`、未挂起 `VICTORY_PROMPT` 且 `activePlayer` 为存活 AI，则经 `decideAiCommand(state, activePlayerId, config)` 自动派发下一条指令（使用微任务/短间隔防止深递归栈溢出，且带 `sessionGeneration` 版本号防止 `startNewGame` 后旧局回调误触发！）。
     - **致命防坑**：当 `pendingInteraction?.kind === 'VICTORY_PROMPT'` 时（无论胜者是人类还是 AI），**必须停止 AI 自动调度**，将胜负与无尽切换弹窗交由人类玩家操作！
   - **必须保留**：`dispatchCommand` 返回 `Result<void, GameError>` 契约不变，所有指令继续经 `LocalSessionTransport.dispatch` 派发（守卫 D8 联机传输边界）。

4. **`src/state/uiStore.ts`（L1–43）**
   - **当前状态**：仅含 `activeDrawer: DrawerId | null` 与 `targetingState: TargetingState | null`。
   - **本 Story 变更**：新增 `activePopover: 'rivals' | 'ticker' | null` 及 `togglePopover` / `closePopover`；打开抽屉或进入选目标态自动清空 `activePopover`，打开浮层自动清空 `activeDrawer`，`clearTransientUi` 一并清空三者，结构化保证单层互斥 UI 纪律。
   - **必须保留**：现有 `openDrawer` / `closeDrawer` / `toggleDrawer` / `enterTargeting` / `exitTargeting` 行为不变。

5. **`src/renderer/BoardRenderer.ts`（L18–25, L127–197, L354–384）**
   - **当前状态**：硬编码 `PLAYER_COLORS`；订阅 `gameState` 与 `selectedNodeId` 重绘；未订阅 `runtimeBus`；棋子直接画在 `p.position`。
   - **本 Story 变更**：
     - 玩家色值改为从 `AI_PROFILES`（叠加 `HUMAN_PLAYER_COLOR_HEX`）读取，消除双处维护；
     - 额外订阅 `useGameStore` 的 `visualTokenOverrides`（浅引用比较），绘制棋子时取 `visualTokenOverrides[playerId] ?? p.position`；
     - 在 `mount()` 中订阅 `runtimeBus.on('camera:focusNode', ...)` 与 `runtimeBus.on('camera:fitAll', ...)`，在 `dispose()` 完整退订防内存泄漏。
   - **必须保留**：WebGPU 优先 / WebGL2 回退、`clearAndDestroy` 防 GPU 泄漏、S13 选目标点击派发与拖拽 `> 8px` 抑制误点完全不变。

6. **`src/ui/PlayableBoardView.tsx`（L63–160, L226–480）**
   - **当前状态**：顶栏仅显示「当前：{activePlayer.name}」，无领跑 AI 徽章、无 S04、无 S05；底部 `ROLL_DICE` / `END_TURN` 按钮与 `Space` 快捷键未校验 `activePlayer?.isHuman && !isPlaybackBusy`，导致 AI 回合可能误露人类按钮。
   - **本 Story 变更**：
     - 在 S03 顶栏挂载领跑 AI 迷你徽章（含 `≥ 80%` 琥珀预警）与 S04 `RivalGlancePopover` 锚定浮层；
     - 在顶栏下方挂载 S05 `BattleTickerBar`（无任何倍速/快进控件！S13 选目标条与错误 Toast 下移避让防重叠）；
     - 仅当 `activePlayer?.isHuman === true && !isPlaybackBusy` 时才启用底部 `ROLL_DICE` / `END_TURN`、`1–4` 抽屉与 `Space` 快捷键；AI 回合或播演中底部显示只读状态提示胶囊（如「赤焰霸主 行动中…」），但**允许人类自由点击 S04 对手快览与 S05 战况简史**；
     - `Esc` 优先关闭 `targetingState` → `activePopover` → `activeDrawer`。
   - **必须保留**：所有 4 个互斥抽屉（S07/S08/S09/S10）、S11 岔路、S12 各类决策弹窗（含 LV4_EVOLUTION 窥视地图）、S13 选目标、S14 债务赎身与 S17 胜负弹窗完全正常。

### 关键架构红线与防坑指南

1. **严禁出现任何快进/倍速功能（D3 红线）**：
   - 不要添加 `1x / 2x / 4x` 按钮，不要添加「一键快进至我的回合」按钮，也不要在 `EventPlaybackController` 里加 `speedMultiplier` 或 `skipToEnd`。全局统一固定节奏（人类 `200ms/步`、AI `150ms/步`、掷骰 `380ms`、浮桥 `450ms`、盖章 `220ms`；`prefers-reduced-motion` 下 `120ms`）。
2. **零原生系统 Emoji（`DESIGN.md` & `project-context.md` 红线）**：
   - 文档中用 `🔥` / `🔭` / `💎` / `🦊` / `⚓` 指代 5 位 AI，但渲染到 UI/Canvas 时**严禁输出系统 Emoji 字符**，必须全部使用 `PlayerCrestIcon.tsx` 的手绘内联 SVG（`2px` `#3A2B1F` 墨线 + 专属色盲安全几何纹章）。
3. **单次 AI 回合多指令安全上限与会话版本号（`sessionGeneration`）**：
   - 浏览器中重开新局（`startNewGame`）时递增 `sessionGeneration` 并调用 `playbackController.cancel()`，确保任何飞行中的异步播演回调检测到版本号过期后立即安静退出，绝不向新局派发旧局 AI 指令。
   - 人类玩家在 `Space` 连点或播演未完时被 `isPlaybackBusy` 拦截，防双掷骰。
4. **S05 80% 现金预警口径**：
   - 仅在 `gameState.options.victoryMode === 'dual' && !gameState.options.endlessMode` 时生效；
   - 阈值公式：`const threshold = Math.round(state.options.cashGoal * config.balance.aiWarningGoalRatio)`（默认 `15000 * 0.8 = 12000`）；
   - 仅对存活且非人类的 AI（`!p.isHuman && !p.bankrupt`）判定；跨过阈值发 1 次急报，跌破后再跨过才再次触发。
5. **Story 2.5 与 Epic 3 边界**：
   - 本 Story 交付功能完整、样式干净的 S03 领跑徽章 + S04 对手快览 + S05 高优战况条最小羊皮纸 UI 壳（遵守 44px 热区、`tabular-nums`、安全区边距、零 Emoji、单层互斥）；全套 7 层 Pixi 水彩岛屿、SVG 纹理图集缓存与音效合成留给 Epic 3。

### Project Structure Notes

- **新建**：
  - `src/config/aiProfiles.ts`
  - `src/runtime/battleTicker.ts`
  - `src/runtime/playbackController.ts`
  - `src/ui/hud/PlayerCrestIcon.tsx`
  - `src/ui/hud/RivalGlancePopover.tsx`
  - `src/ui/hud/BattleTickerBar.tsx`
  - `tests/ai/profiles.test.ts`
  - `tests/runtime/playbackAndTicker.test.ts`
- **修改**：
  - `src/ai/types.ts`、`src/ai/agent.ts`
  - `src/engine/state.ts`
  - `src/config/copyTemplates.ts`
  - `src/state/gameStore.ts`、`src/state/uiStore.ts`
  - `src/renderer/BoardRenderer.ts`
  - `src/ui/PlayableBoardView.tsx`

### Project Context Rules

- **单向依赖红线**：`ui / renderer → state → runtime → ai → engine → config → types`。`src/config/aiProfiles.ts` 位于 `config` 层，只能 import `../types/*`；`src/ui/` 严禁直接调用 `executeCommand` 或 `decideAiCommand`；`src/renderer/` 严禁反向 import `src/ui/`。
- **固定节奏有序播演（D3）**：直接读取 `FIXED_PLAYBACK_MS`，零倍速、零快进；`prefers-reduced-motion` 压缩为 `120ms`。
- **视觉与无障碍红线**：零原生系统 Emoji、零外链 CDN、全动态数值 `tabular-nums`、全端按钮热区 `≥ 44×44 px`（间距 `≥ 8px`）、单层互斥 UI 浮层、贴边叠加 `env(safe-area-inset-*)`。
- **确定性测试**：所有含随机分支的测试传入固定种子，播演单测注入假时钟杜绝 flaky 延迟。

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 2.5：5 位差异化 AI 性格权重矩阵、固定节奏有序播演与对手/战况追踪（S04 / S05）]
- [Source: _bmad-output/planning-artifacts/gdds/gdd-DaFuWen-2026-12-18/gdd.md#AI Opponent]
- [Source: _bmad-output/game-architecture.md#5 位前瞻 AI 调度与固定节奏有序播演（D3）；N2 · 固定节奏有序领域事件播演队列；完整目录树]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-DaFuWen-2026-12-18/DESIGN.md#六位玩家棋子识别色与双重编码；hud-top-bar / rival-glance-popover / battle-ticker-bar]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-DaFuWen-2026-12-18/EXPERIENCE.md#S03 / S04 / S05；Flow 3]
- [Source: _bmad-output/project-context.md]
- [Source: _bmad-output/implementation-artifacts/2-4-fair-lookahead-ai-decision-kernel.md]

## Dev Agent Record

### Agent Model Used

Gemini (via Gemini Local Master Hub)

### Debug Log References

- 首次运行 `tests/ai/profiles.test.ts` 破坏倾向对照用例时，因测试夹具将 `abyss` 与 `astral` 同场现金均设为 `1000`，导致切换到 `astral` 视角时 `abyss` 成为 `1000` 现金领跑者（超出星穹 `725` 触发线）— 将二者现金统一调为 `450` 使 `human`（`500`）成为共同领跑者后，深渊刺客果断出击而星穹大贤保持观望，差异断言全绿。

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- 新建 `src/config/aiProfiles.ts`：建立 5 位差异化 AI（赤焰霸主、星穹大贤、翡翠财阀、深渊刺客、沧澜行商）6 维性格权重矩阵、流派称号、色盲安全纹章与识别色 SSOT；`src/ai/types.ts` 重导出保持单向依赖，`src/ai/agent.ts` 自动按 `aiId` 注入性格权重，`src/engine/state.ts` 自动绑定 AI 正式中文名
- 新建 `src/runtime/battleTicker.ts` 与 `src/runtime/playbackController.ts`：实现 D3/N2 固定节奏 FIFO 领域事件播演队列（人类 `200ms` / AI `150ms` / 掷骰 `380ms` / 浮桥 `450ms` / 盖章 `220ms` / `prefers-reduced-motion` `120ms`，零快进、零倍速、`cancel()` 防泄漏）及高优战况提取器（仅收录 7 类高优转折 + `≥ 80%` 现金急报去重，保留最近 10 条）
- 更新 `src/state/gameStore.ts`、`src/state/uiStore.ts`、`src/renderer/BoardRenderer.ts`：默认 4 AI 开局，接入逐格 `visualTokenOverrides`、带 `sessionGeneration` 防竞态的 AI 自动调度循环（遇 `VICTORY_PROMPT` / 人类回合 / `GAME_OVER` 立即停止）、单层互斥 `activePopover` 以及 `runtimeBus` 相机信号订阅
- 新建 `src/ui/hud/PlayerCrestIcon.tsx`（6 枚 `2px` 墨线手绘内联 SVG 纹章，零系统 Emoji）、`src/ui/hud/RivalGlancePopover.tsx`（S04，按净现金降序、破产沉底置灰、点击平滑聚焦棋子）、`src/ui/hud/BattleTickerBar.tsx`（S05，单行常驻 + 最近 10 条展开简史，无快进/倍速按钮）并完整接入 `src/ui/PlayableBoardView.tsx`（S03 领跑徽章 + `≥ 80%` 琥珀脉冲预警 + AI 回合锁定人类交互但开放 S04/S05 查阅）
- 新建 `tests/ai/profiles.test.ts`（3 用例）与 `tests/runtime/playbackAndTicker.test.ts`（4 用例，含假时钟 FIFO/reduced-motion/`cancel()`/逐格覆盖与战况过滤/10 条上限/80% 预警去重）
- 全量验收通过：`pnpm test`（17 文件 / 105 用例全绿，总耗时 1.14s，含 `boundaries.test.ts`）及 `pnpm build`（`tsc --noEmit && vite build` 零错误，耗时 587ms）

### File List

- `src/config/aiProfiles.ts`（新建）
- `src/config/copyTemplates.ts`（修改）
- `src/ai/types.ts`（修改）
- `src/ai/agent.ts`（修改）
- `src/engine/state.ts`（修改）
- `src/runtime/battleTicker.ts`（新建）
- `src/runtime/eventBus.ts`（修改）
- `src/runtime/playbackController.ts`（新建）
- `src/state/gameStore.ts`（修改）
- `src/state/uiStore.ts`（修改）
- `src/renderer/BoardRenderer.ts`（修改）
- `src/renderer/CameraController.ts`（修改）
- `src/ui/hud/PlayerCrestIcon.tsx`（新建）
- `src/ui/hud/RivalGlancePopover.tsx`（新建）
- `src/ui/hud/BattleTickerBar.tsx`（新建）
- `src/ui/PlayableBoardView.tsx`（修改）
- `tests/engine/boundaries.test.ts`（修改）
- `tests/ai/profiles.test.ts`（新建）
- `tests/runtime/playbackAndTicker.test.ts`（新建）

### Change Log

- 2026-12-22：完成 Story 2.5 全部 5 项任务（5 位 AI 性格权重矩阵 SSOT、D3/N2 固定节奏 FIFO 播演队列与逐格视觉推进、AI 自动回合驱动、S03 领跑徽章与 80% 预警、S04 全员对手快览与手绘 SVG 纹章、S05 高优战况摘要条与 10 条简史、`pnpm test` 17 文件 105 用例全绿与 `pnpm build` 零错误），状态推进至 `review`。
- 2026-12-22：完成对抗式代码审查（`gds-code-review`），落地全部 9 项补丁 P1–P9（播演多批次锁与单回合 AI 步数护栏、手动拖拽/看图解除自动镜头追踪、单层互斥 UI 与文档级外部点击收起、顶部 HUD 纵向文档流防窄屏换行遮挡与安全区补齐、致命步进播演期破产棋子保留渲染、`battleTicker` 纯确定性 ID 与掠夺/破产定位、S03/S04 占比与全员破产口径统一及 S05 `tabular-nums`、扩展 `boundaries.test.ts` 至 `config/ui/renderer/hud`、新增 `useGameStore` 假时钟 `sessionGeneration`/`VICTORY_PROMPT` 集成测试），`pnpm test`（17 文件 111 用例全绿）与 `pnpm build` 零错误通过，状态更新为 `done`。
