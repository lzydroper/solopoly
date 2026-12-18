---
baseline_commit: 5d79c9048189c8c429d7a1a08e88e2b88db89121
---

# Story 1.3: 掷骰步进、防回头多岔路预判、首登秘境与公共设施结算

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 玩家,
I want 投掷骰子沿异形路网防回头行进、在岔路口看到前方 3–6 步情报并触发首登秘境与 12 类地形设施,
So that 每一次移动决策都具备清晰的空间预判与开荒探索回报。

## Acceptance Criteria

1. **纯指令状态机核心模型（`state.ts` / `commands.ts` / `events.ts` / `reducer.ts`）**
   - **Given** `game-architecture.md` 定义的纯函数契约 `executeCommand(state, command, config) => Result<{ nextState, events }, GameError>`
   - **When** 创建或初始化一局对局
   - **Then** `GameState` 为 **100% 纯 JSON 可序列化对象**（无类实例、无 `Map`/`Set` 实例、无函数闭包、无 DOM/Pixi 引用）
   - **And** 使用单一互斥 `TurnPhase`（`TURN_START_TAX_AND_WIN_CHECK | PRE_ROLL_ACTION | MOVING | LANDING_SETTLEMENT | POST_ROLL_ACTION | GAME_OVER`）与显式 `PendingInteraction` 判别联合表达全部挂起决策，**严禁散落布尔 Flag 或异步 `await openModal()` 阻塞**
   - **And** 全部随机分支（掷骰点数、首登 3 选 1、随机道具、险地 40% 秘晶等）100% 消费 `state.rngState`（Mulberry32），零裸 `Math.random()`

2. **掷骰、防回头步进与多岔路 `3–6` 步预判**
   - **Given** 处于 `PRE_ROLL_ACTION` 阶段且由当前行动玩家派发 `ROLL_DICE` 指令
   - **When** 引擎通过 `state.rngState` 掷出 `1–6` 点并沿动态路网逐格推进
   - **Then** 棋子默认屏蔽上一步来源节点 `lastNodeId`（调用 `getForwardNeighbors`），仅在无其他出口的死胡同允许掉头
   - **And** 若行进途中当前节点仍有余步（`remainingSteps > 0`）且存在 **`≥ 2` 条合法前进分支**，引擎立即暂停步进并写入 `pendingInteraction: { kind: 'JUNCTION_CHOICE', playerId, nodeId, remainingSteps, options, lookaheads }`（每个分支附带 `getBranchLookahead(..., 6)` 生成的检查点、未勘探秘境、可购地、设施、咽喉、星门与险地摘要）
   - **And** 玩家提交 `CHOOSE_JUNCTION` 指令后，严格校验所选节点属于 `options`，扣减 1 步并继续推进剩余步数

3. **路过触发、截停规则与钩子预留**
   - **Given** 棋子步进经过任意节点（仍有余步或抵达终点）
   - **When** 触发路过检查管线
   - **Then** 经过区域检查点（`checkpoint`）自动点亮对应外岛印章（去重，上限 `5` 枚），产出 `stamp:collected` 事件
   - **And** 经过**非本人放置**的路障（`barricadeOwnerId !== null && barricadeOwnerId !== playerId`）立即清除路障、强制停步并将 `remainingSteps` 清零结算落点（**放置者本人经过不拦截**）
   - **And** 经过起锚港（`start`，仍有余步）自动触发回港清算钩子（本 Story 至少实现 0 章低保 `60🪙` 与清空印章占位，完整 1–5 章倍率公式在 Story 1.4 深化）
   - **And** 预留路过节点的 `rpsRobot`（自动猜拳机器人决斗，Story 2.2 实装）与遗物/天赋被动钩子接口

4. **10 处未勘探秘境首登开荒奖励**
   - **Given** `ARCHIPELAGO_V2_MAP` 中标记 `isSecret: true` 的 `10` 处节点（开局 `secretDiscovered: false`）
   - **When** 全场首位玩家踏足（停留或路过）未揭开秘境节点
   - **Then** 永久将该节点置为 `secretDiscovered: true` 并产出 `secret:discovered` 事件
   - **And** 若玩家当前停留在秘境节点（无其他高优 `pendingInteraction` 阻断），写入 `pendingInteraction: FIRST_DISCOVERY_CHOICE`（等概率 3 选 1 奖励：`+120🪙` / `+2🪵 +1💎` / `+1 随机道具`）；通过 `RESOLVE_FIRST_DISCOVERY` 指令发放奖励后恢复 `POST_ROLL_ACTION`（注：若为路过且尚有余步，直接按 `state.rngState` 发放等概率随机一项奖励并继续步进，避免打断步进流）

5. **12 类地形公共设施结算与冷却管理**
   - **Given** 棋子最终停留在非可购公共设施节点
   - **When** 执行落点结算 `settleLanding`
   - **Then** 严格按 `TERRAIN_DEFINITIONS` 冷却回合执行：
     - **遗迹补给 `supply`**（CD `4`）：获 `+1 随机道具 + 1🪵`（背包满 8 件时可安全跳过道具或返小额补偿，不抛异常）
     - **秘宝圣坛 `relic`**（CD `5`）：获 1 件未拥有永久遗物（10 件集齐后溢出补偿 `+3💎 +350🪙`）
     - **浮空黑市 `market`**（CD `3`）：写入 `BLACK_MARKET_STALL` 骨架（随机 3 件道具限购 1 件或 `140🪙` 抽盲盒；金币不足保底领 `1🪵`）
     - **奇遇裂隙 `mystery`**（CD `3`）：写入 `MYSTERY_CHOICE` 骨架（基础二选一奇遇事件，Story 2.1 扩充为 10–12 事件库）
     - **星界传送门 `portal`**（无 CD）：写入 `PORTAL_CHOICE`，可选「跃迁至配对对岸并领 `+1💎`」或「留在本地继续探索（不领秘晶）」
     - **深渊险地 `hazard`**（无 CD）：扣除 `Math.round(hazardBasePenalty × crisisMultiplier)` 金币且按 `state.rngState` 以 `40%` 概率额外得 `+1💎`（护盾全免钩子预留；本 Story 若现金不足先钳制或进入后续 Story 1.5 挂起债务）
   - **And** **冷却中设施**（`cooldownRemaining > 0`）不触发奖励也不弹出空弹窗，直接产出 `facility:cooldownSkipped` 事件并进入 `POST_ROLL_ACTION`
   - **And** 每轮回合切换时，所有公共设施冷却减 `1`（最小 `0`）

6. **确定性单测与零越界验证**
   - **Given** `tests/engine/movement.test.ts`
   - **When** 运行 `pnpm test && pnpm build`
   - **Then** 覆盖：固定种子掷骰复现一致、防回头与死胡同掉头、岔路挂起与 `CHOOSE_JUNCTION` 续步、路过检查点盖章、路障截停 vs 放置者免拦、秘境首登永久揭雾与二次踏足不重复触发、6 类设施结算与冷却跳过、星门可选跃迁与留驻、深渊险地扣费与 40% 秘晶确定性触发，以及 `tests/engine/boundaries.test.ts` 零越界通过

## Tasks / Subtasks

- [x] Task 1: 建立纯指令状态机核心类型与开局工厂 (AC: #1)
  - [x] 1.1 创建 `src/engine/state.ts`：定义 `TurnPhase`、`DebtResumeStep`、`PendingInteraction`、`PlayerState`、`NodeRuntimeState`、`GameOptions`、`GameState`、`createInitialGameState`（100% 纯 JSON 可序列化，无 `Map`/`Set`）
  - [x] 1.2 创建 `src/engine/commands.ts`：定义 `GameCommand` 判别联合（含 `actorId`、`clientSeq`）
  - [x] 1.3 创建 `src/engine/events.ts`：定义 `DomainEvent` 判别联合（命名遵循 `<domain>:<pastTenseAction>`）

- [x] Task 2: 实现掷骰、防回头步进与路过触发管线 (AC: #2, #3, #4)
  - [x] 2.1 在 `src/engine/settlement.ts` 中实现 `advanceMovement`：逐格防回头步进、岔路 `JUNCTION_CHOICE`（含 `getBranchLookahead` 摘要）、经过检查点盖章、经过敌方路障截停（放置者本人不拦）、经过起锚港触发基础清算、首登秘境揭雾与奖励触发、预留 `rpsRobot` 钩子
  - [x] 2.2 实现 `settleLanding` 与设施冷却递减逻辑：覆盖 `supply` / `relic` / `market` / `mystery` / `portal` / `hazard` 及冷却跳过事件；预留可购地落点基础 `TILE_ACTION` 占位供 Story 1.4/1.5 深化

- [x] Task 3: 实现统一纯函数入口 `src/engine/reducer.ts` (AC: #1, #2, #4, #5)
  - [x] 3.1 实现 `executeCommand(state, command, config): Result<CommandOutcome, GameError>`（零 `throw`，纯不可变克隆更新）
  - [x] 3.2 完整处理 `ROLL_DICE`、`CHOOSE_JUNCTION`、`RESOLVE_FIRST_DISCOVERY`、`RESOLVE_PORTAL_CHOICE`、`RESOLVE_BLACK_MARKET_STALL`、`RESOLVE_MYSTERY_CHOICE`、`END_TURN`
  - [x] 3.3 严格校验 `actorId === state.activePlayerId`、阶段 `TurnPhase` 匹配与 `pendingInteraction` 类型匹配，非法操作一律返回 `Result` 错误码

- [x] Task 4: 编写确定性单测并验收构建 (AC: #6)
  - [x] 4.1 创建 `tests/engine/movement.test.ts`，使用固定种子覆盖 AC #1–#5 全部分支与边界
  - [x] 4.2 运行 `pnpm test && pnpm build`，确认全部测试（含 `tests/engine/boundaries.test.ts`）与构建零错误通过

### Review Findings

- [x] [Review][Patch] `BUY_OFFER` 未校验 `MAX_INVENTORY_SIZE = 8`，且 `BLIND_BOX` 满包时仍扣 `140🪙` 无奖励 [`src/engine/reducer.ts:145-176`]
- [x] [Review][Patch] `executeCommand` 未校验 `clientSeq` 单调递增（重放/重复/非有限整数防护） [`src/engine/reducer.ts:38-45`]
- [x] [Review][Patch] 路过起锚港同格触发敌方路障时会导致 `harbor:settled` 双重结算 [`src/engine/settlement.ts:336-376,414-417`]
- [x] [Review][Patch] 路过未勘探秘境同格遇敌方路障时应先判停步再决定三选一 vs 随机奖励 [`src/engine/settlement.ts:341-376`]
- [x] [Review][Patch] `RESOLVE_FIRST_DISCOVERY` 选 `'ITEM'` 满包或 `supply` 满包时静默吞奖，需满包补偿或禁止 [`src/engine/settlement.ts:84-87`]
- [x] [Review][Patch] `RESOLVE_FIRST_DISCOVERY` 完成后应续跑该格 `settleLanding`（如圣坛/险地/补给秘境） [`src/engine/reducer.ts:96-109`]
- [x] [Review][Patch] 各交互解析命令补齐 `pending.playerId === command.actorId` 与 `state.phase` 守卫 [`src/engine/reducer.ts:64-220`]
- [x] [Review][Patch] `END_TURN` 防空 `playerOrder`（防 `NaN` 索引）并跳过 `bankrupt: true` 玩家 [`src/engine/reducer.ts:228-257`]
- [x] [Review][Patch] `createInitialGameState` 对 `aiPlayerIds` 去重并过滤 `'human'` [`src/engine/state.ts:228-262`]
- [x] [Review][Patch] `RESOLVE_MYSTERY_CHOICE` 的 `RISKY` 失败扣款发射领域事件 [`src/engine/reducer.ts:194-208`]
- [x] [Review][Patch] `hazard` 扣费防负现金反向加钱（`Math.max(0, ...)`） [`src/engine/settlement.ts:523-545`]
- [x] [Review][Patch] `PORTAL_CHOICE` 跃迁后将 `lastNodeId` 置为 `null`（避免非相邻来源节点） [`src/engine/reducer.ts:116-129`]
- [x] [Review][Patch] 补齐 `tests/engine/movement.test.ts` 缺失核心断言（防回头/死胡同、路过港湾、秘境二访与路过、黑市满包/保底、奇遇、`relic` 溢出、星门留驻、`hazard`、`clientSeq`） [`tests/engine/movement.test.ts`]

## Dev Notes

### 前序 Story 学习沉淀与红线

- **纯 JSON 纪律**：`GameState` 必须用 `Record<NodeId, NodeRuntimeState>` 与 `Record<PlayerId, PlayerState>`（严禁 `Map`/`Set`），以便后续 `<50ms` 自动存读档与 E6 Durable Objects 联机直接 `JSON.stringify`。
- **TypeScript `7.0.2` 严格选项**：保持 `import type`、注意 `noUncheckedIndexedAccess` 下数组/Record 访问的显式 `undefined` 判定。
- **纯净度边界**：`src/engine/` 全部文件必须通过 `tests/engine/boundaries.test.ts`（零 `Math.random`、零 React/Pixi/Zustand/DOM/跨层导入）。
- **道具/遗物最小 ID 池**：本 Story 可定义精简只读 `ALL_ITEM_IDS` / `ALL_RELIC_IDS` 数组（基于 `src/types/ids.ts` 联合类型）供 `supply`/`relic`/`secret` 随机抽取使用，完整 12 道具与 10 遗物效果规则留待 Epic 2 实现。

### Project Structure Notes

严格对齐 `_bmad-output/game-architecture.md`：
- `src/engine/state.ts`（新建）
- `src/engine/commands.ts`（新建）
- `src/engine/events.ts`（新建）
- `src/engine/settlement.ts`（新建）
- `src/engine/reducer.ts`（新建）
- `tests/engine/movement.test.ts`（新建）

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 1.3]
- [Source: _bmad-output/game-architecture.md#D1 状态管理与画布桥接]
- [Source: _bmad-output/game-architecture.md#N1 挂起恢复式结算管线]
- [Source: _bmad-output/game-architecture.md#P3 状态流转模式]
- [Source: _bmad-output/planning-artifacts/gdds/gdd-DaFuWen-2026-12-18/gdd.md#Strategic Entities & Items]

## Dev Agent Record

### Agent Model Used

Gemini Helium (Medium)

### Debug Log References

- 首次 `tsc --noEmit` 提示 `tests/engine/movement.test.ts` 中局部空事件数组缺少显式 `: DomainEvent[]` 类型注解；已补齐并将路障测试改为直接断言 `stepIntoNode` 的敌方截停/清除与己方免拦行为。

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- 完成 100% 纯 JSON 状态机底座：[state.ts](file:///e:/Code/Other/DaFuWen/src/engine/state.ts)、[commands.ts](file:///e:/Code/Other/DaFuWen/src/engine/commands.ts)、[events.ts](file:///e:/Code/Other/DaFuWen/src/engine/events.ts)。
- 完成步进与公共设施管线：[settlement.ts](file:///e:/Code/Other/DaFuWen/src/engine/settlement.ts)（防回头步进、岔路 `JUNCTION_CHOICE` 预判、检查点盖章、非本人路障截停/己方免拦、起锚港基础清算钩子、10 处秘境首登奖励、6 类公共设施与冷却跳过、回合末冷却递减）。
- 完成统一纯函数入口：[reducer.ts](file:///e:/Code/Other/DaFuWen/src/engine/reducer.ts)（`executeCommand` 零 `throw`，返回 `Result`）。
- `pnpm test`：6 个测试文件共 28 条用例全部通过（`725ms`），含 `boundaries.test.ts` 纯净度检查；`pnpm build` 零错误通过（`485ms`）。

### File List

- `src/engine/state.ts`（新建）
- `src/engine/commands.ts`（新建）
- `src/engine/events.ts`（新建）
- `src/engine/settlement.ts`（新建）
- `src/engine/reducer.ts`（新建）
- `tests/engine/movement.test.ts`（新建）
- `_bmad-output/implementation-artifacts/sprint-status.yaml`（修改：状态同步）

### Change Log

- 2026-12-19: 完成 Story 1.3 纯指令状态机、掷骰步进、岔路预判、秘境首登与公共设施结算实现及测试验证，状态更新为 `review`。
- 2026-12-19: 完成 3 路并行对抗式代码审查并修复全部 13 项 Patch（背包上限/盲盒扣费、clientSeq 防重放、路障+港湾/秘境顺序、END_TURN 跳过破产与空列表防护、交互阶段/actorId 守卫、满包补偿、神秘扣款事件、强化单测），复测全绿（29/29），状态更新为 `done`。
