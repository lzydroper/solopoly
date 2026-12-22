---
baseline_commit: 470fde6aa00f92eb6fee5ec2a91dc7b4160e73a5
---

# Story 2.4: 零暗箱作弊的前瞻智能 AI 决策内核

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 单机策略玩家,
I want 与会前瞻算路、懂桥头动桥与脚下布防、会用传送石脱困、懂黑市套利且绝不作弊的聪明 AI 对抗,
so that 单机对局具备真实持久的博弈张力与对手感。

## Acceptance Criteria

1. **公平性红线与绝对零作弊（`src/ai/` 纯函数依赖边界）**
   - **Given** 纯规则引擎状态 `GameState`、动态拓扑图 `GameConfig` 与 `src/ai/{types,evaluator,tactics,agent}.ts`
   - **When** 轮到任意存活 AI 行动并调用 `decideAiCommand(state, aiId, config, weights?)`
   - **Then** AI 仅读取公共棋盘状态与自身私有状态，100% 遵守与人类完全一致的费用、设施冷却、背包上限 `8` 件、每回合限 `1` 次远程升级/进化与破产淘汰规则；
   - **And** `src/ai/` 严禁 `import` React / PixiJS / Zustand / UI / renderer / storage / audio / 浏览器全局对象，**严禁调用裸 `Math.random()`**，且**严禁读取或推演 `state.rngState`**（绝不偷看未来骰点、比骰、奇遇或盲盒结果），并纳入 `tests/engine/boundaries.test.ts` 自动化静态守卫。

2. **3–6 步动态路网剪枝前瞻与遥控骰 1–6 步穷举（`src/ai/evaluator.ts`）**
   - **Given** 当前动态浮桥状态（`state.bridges`）、防回头来源（`player.lastNodeId` / `forcedNextNodeId`）、路障与机器人分布
   - **When** AI 在掷骰阶段、岔路选择（`JUNCTION_CHOICE`）或持有 `remote_dice` / `double_dice` 时执行路线评估
   - **Then** 前瞻引擎在深度 `3–6` 步内对合法分支执行剪枝评估，综合计分：
     - 未盖章外岛检查点（`checkpoint`）；
     - 携带 `1–5` 枚印章时路过/停靠起锚港湾（`harbor_01`）的爆发清算收益；
     - 未勘探首登秘境（`isSecret && !secretDiscovered`）；
     - 买地与连携抢地（相邻己方未抵押地、复合矿脉/秘晶高地、战略咽喉 `isChokepoint`）；
     - 公共设施（仅计入 `cooldownRemaining === 0` 的未冷却设施）；
     - 自动猜拳机器人（`rpsRobotPool !== null`）的精确数学期望（胜率 `5/12` 独吞奖池 vs 败率 `7/12` 缴 `42🪙` 并反向风险，含反向退入敌方高危格惩戒）；
     - 非本人路障强制停步与 `iron_defense` 额外 `220🪙` 罚金、深渊险地（含 `island_sovereignty` 反转收益）及敌方高危过路费（含 `fortress` 掠夺与破产风险加权）；
   - **And** 持有 `remote_dice` 时穷举 `diceValue = 1..6` 的最优路径评分，仅当最优指定步数明显优于常规 1d6 期望（或可规避致命高租/抢占关键目标）时施放；持有 `double_dice` 时评估 2d6 远征收益与 `+35🪙/步` 收益后择机施放。

3. **脚下空间战术、传送石脱困、黑市套利与危机求生（`src/ai/tactics.ts`）**
   - **Given** AI 处于 `PRE_ROLL_ACTION` / `POST_ROLL_ACTION` 或响应各 `PendingInteraction`
   - **When** AI 评估道具施放、黑市买卖、领地经营与危机应对
   - **Then** 完整实现以下局势感知战术，且全部动作均经引擎合法性函数校验（零非法指令）：
     - **桥头局势动桥（`bridge_decree`）**：站在桥头节点时，对当前开启的浮桥评估“断桥困杀领跑者/高印章对手且不自困”的净收益；对当前关闭的浮桥评估“架桥抢章/回港/脱困/连携”的净收益（叠加 `leyline_core` 加成），杜绝随机盲目动桥；
     - **脚下布防（`absolute_barricade` & `rps_robot`）**：仅在咽喉、高流量岔路、己方高租地或对手必经前路部署免自拦「绝对路障」或「自动猜拳机器人」，不浪费于冷僻死角；
     - **脚下重塑（`terraform_scroll`）**：站在敌方高租/高等级非沼泽领地时施放并腐蚀为 `swamp`；站在自家 `swamp` 或低效地时施放并重塑为 `crystal` / `gold`（严禁选择与当前相同的地形）；
     - **量子传送石脱困与战略转场（`quantum_teleport`）**：身陷敌方高租口袋阵、或手握 `≥ 3` 枚印章且远离港湾（优先传至近港己方领地/设施以便下步回港爆发清算，危急时传回 `harbor_01` 应急脱困，绝不误以为传回港能触发印章清算），或抢占未冷却秘宝圣坛；严格遵守 `computeTargetPreview` 与设施冷却；
     - **攻防/经济道具与自动护盾**：高现金领跑者触发 `plunder_drone`、缺防时叠加 `damage_shield`（上限 3 层）、高产/有利天象下触发 `harvest_surge`；过路费 `≥ 350🪙`（`config.balance.aiShieldAutoMinToll`）时自动启用护盾（引擎层与 `SHIELD_CHOICE` 双路径一致）；
     - **黑市低吸高抛与操盘出货**：常态低价买入（带严密迟滞区间防买卖振荡）、高价/操盘期集中出货、高库存时激活 `market_manipulator`，严格遵守 `getRemainingMarketSellLimit`（兼容 `solo` 与 `multiplayer-symmetric`）；
     - **危机按低效到高效自动变现抵押求生**：在主动现金预警（`PRE_ROLL_ACTION` / `POST_ROLL_ACTION`）与被动偿债（`settlement.ts` AI 债务清算 + `DEBT_LIQUIDATION` 决策分支）中，优先卖建材/秘晶，再按**领地综合效率由低到高**（低等级/无连携/非咽喉/非要塞/低产出优先抵押，最后动核心要塞与高连携高产核心地）抵押求生。

4. **全状态机完备覆盖、无死锁与 `< 3ms` 硬性能预算**
   - **Given** `64–72` 格《浮空群岛 v2.0》地图与任意合法 `GameState`（涵盖全部 13 种 `PendingInteraction`、`PRE_ROLL_ACTION`、`POST_ROLL_ACTION`、死胡同、机器人连续反向、`multiplayer-symmetric` 限售、满包 `8/8` 与破产临界）
   - **When** 循环调用 `decideAiCommand` 驱动多 AI 连续推进整局对局
   - **Then** 对所有合法活跃 AI 状态均返回 100% 可通过 `executeCommand` 的合法指令（永不返回会导致买卖/抵押/进化/取消振荡的死循环指令），且在 `64–72` 格地图上单次 `decideAiCommand` 平均及 P95 耗时 **`< 3ms`**（搜索内循环零 `logger.*`、零高频重复建图）；
   - **And** 暴露可注入的 `AiPersonalityWeights` 接口与均衡默认权重 `DEFAULT_AI_WEIGHTS`，为 Story 2.5 的 5 位性格权重矩阵无缝接入做好零重构准备。

5. **确定性 Vitest 单测、性能基准与边界审计全通过**
   - 新增 `tests/ai/` 单测套件，使用固定种子全面覆盖：3–6 步前瞻与遥控骰穷举、桥头困杀/脱困、脚下路障/机器人/重塑、量子传送石脱困与冷却守卫、黑市套利与防振荡、低效到高效抵押排序、全 13 种 `PendingInteraction` 覆盖、死胡同/反向/满包/破产压力对局零死锁零非法指令，以及 `< 3ms` 性能预算断言；
   - `tests/engine/boundaries.test.ts` 扩展覆盖 `src/ai/`；`pnpm test` 与 `pnpm build` 零错误通过。

## Tasks / Subtasks

- [x] Task 1: 定义 AI 权重契约与轻量只读棋盘索引上下文（AC: #1, #4）
  - [x] Subtask 1.1: 新建 `src/ai/types.ts`，定义 `AiPersonalityWeights`（对应 GDD 6 维性格权重：咽喉/要塞、秘晶/天赋、黑市套利与现金留存线、破坏/断桥/星门、跑章远征/机动、Lv.4 要塞倾向）与均衡默认值 `DEFAULT_AI_WEIGHTS`，以及 `AiBoardContext`（每决策单次预构建的邻接表、`nodeMetaById`、敌地过路费表、至起锚港最短距离表 `distToHarbor`、领跑者与玩家威胁画像）。
  - [x] Subtask 1.2: 实现 `createAiBoardContext(state, aiId, config)`，单次 O(V + E + B) 预计算公共图索引，杜绝内层循环重复调用 `getNeighbors` / `map.nodes.find`。

- [x] Task 2: 实现 3–6 步动态路网剪枝前瞻与遥控骰穷举引擎（`src/ai/evaluator.ts`）（AC: #1, #2, #4）
  - [x] Subtask 2.1: 实现单节点路过价值（检查点盖章、起锚港清算预测、首登秘境、岔路罗盘/荒野勘探/顺手牵羊、机器人比骰精确期望 `5/12` vs `7/12` 与反向惩罚、非本人路障强制停步）与落点价值（无主购地+连携+咽喉、己方巡视+就地升级、敌方过路费+要塞掠夺+强买修正、未冷却设施、星门、险地）纯函数评估器。
  - [x] Subtask 2.2: 实现 `evaluateForwardPaths(state, aiId, startNodeId, prevNodeId, steps, config, ctx, weights)`：支持深度 `1..6` 步（及 2d6 期望估算）的动态剪枝前瞻，正确处理死胡同回头、非本人路障截停、以及机器人反向风险。
  - [x] Subtask 2.3: 实现 `chooseBestJunctionOption`（评估 `pending.options` 剩余步数 + 余后前瞻）、`evaluateRemoteDiceChoice`（穷举 `diceValue = 1..6` 对比 1d6 基准期望）与 `shouldUseDoubleDice`。

- [x] Task 3: 实现脚下空间战术、传送石脱困、黑市套利、领地经营与危机求生（`src/ai/tactics.ts`）（AC: #2, #3, #4）
  - [x] Subtask 3.1: 实现领地综合效率评分 `evaluatePropertyEfficiency(state, nodeId, aiId, config, ctx, weights)`、抵押顺序排序 `rankLandsForMortgage` 与债务变现计划 `buildCrisisLiquidationPlan`（建材→秘晶→低效到高效领地）。同步升级 `src/engine/settlement.ts` 中 AI 被动偿债的抵押排序口径，使其优先保留要塞/咽喉/连携/高产核心地（不破坏任何现有引擎单测）。
  - [x] Subtask 3.2: 实现脚下空间道具战术：`evaluateBridgeDecreeAction`（桥头断桥困杀领跑者/高印章对手、架桥脱困/抢章/连携）、`evaluateUnderfootBarricade`（咽喉/己方高租地/高流量格）、`evaluateUnderfootRpsRobot`（高流量咽喉/对手前路）、`evaluateTerraformScrollAction`（腐蚀敌方非沼泽高租地为 `swamp` / 升级自家低效地为 `crystal`/`gold`）与 `chooseTerraformTerrain`（严格排除当前地形）。
  - [x] Subtask 3.3: 实现 `evaluateQuantumTeleportAction`（受困高租口袋阵脱困、手握 `≥ 3` 印章传至近港领地/设施准备回港清算或极危回港应急、抢占未冷却秘宝圣坛；严格经 `computeTargetPreview` 校验）及 `plunder_drone`、`damage_shield`、`harvest_surge`、`market_manipulator` 施放策略。
  - [x] Subtask 3.4: 实现黑市套利与危机缓冲交易 `evaluateMarketTradeAction`（严格遵守 `getRemainingMarketSellLimit` 与防振荡买卖迟滞区间：低吸阈值 `<<` 高抛阈值、买后留现线 `>` 卖前危机线）、远程升级/Lv.4 进化/赎回/天赋解锁策略，以及全部落点/弹窗交互决策（`TILE_ACTION`、`FIRST_DISCOVERY_CHOICE`、`PORTAL_CHOICE`、`MYSTERY_CHOICE`、`BLACK_MARKET_STALL`、`LV4_EVOLUTION`、`ITEM_OVERFLOW_CHOICE`、`SHIELD_CHOICE`）。

- [x] Task 4: 组装统一入口 `decideAiCommand` 并确保全状态无死锁（`src/ai/agent.ts`）（AC: #1, #2, #3, #4）
  - [x] Subtask 4.1: 实现 `decideAiCommand(state, aiId, config, weights = DEFAULT_AI_WEIGHTS): GameCommand | null`，统一生成 `clientSeq = (state.lastSeqByPlayer[aiId] ?? 0) + 1`，按严格优先级派发：`PendingInteraction` 穷尽分支（带 `never` 完备校验）→ `PRE_ROLL_ACTION`（危机求生/护盾/天赋/黑市/攻击与空间道具/远程升级/传送石/遥控骰/双倍骰/常规掷骰）→ `POST_ROLL_ACTION`（危机求生/黑市/天赋/安全道具/赎回/远程升级/结束回合）。
  - [x] Subtask 4.2: 内置严格的单回合防振荡与合法性收口（例如 `BLACK_MARKET_STALL` 满包 `8/8` 绝不买货、`LV4_EVOLUTION` 绝不无限取消、`TERRAFORM_CHOICE` 绝不选同地形、找不到更优行动时稳定收敛到 `ROLL_DICE` / `END_TURN`）。

- [x] Task 5: 扩展依赖边界守卫并编写全量 Vitest 单测与 `< 3ms` 性能/压测验证（AC: #1, #4, #5）
  - [x] Subtask 5.1: 更新 `tests/engine/boundaries.test.ts`，新增 `src/ai` 依赖纯度守卫（除禁止 React/Pixi/Zustand/DOM/browser/cross-layer/`Math.random` 外，额外禁止 `logger` 调用与 `rngState`/`nextInt`/`nextFloat`/`pickOne` 偷看随机数）。
  - [x] Subtask 5.2: 新建 `tests/ai/evaluator.test.ts` 与 `tests/ai/agent.test.ts`：覆盖 3–6 步前瞻评分、遥控骰 1–6 步穷举、桥头断桥困杀/架桥脱困、脚下路障/机器人/重塑、传送石脱困与守冷却、黑市低吸高抛/操盘出货/`multiplayer-symmetric` 限售、低效到高效抵押排序、全 13 种 `PendingInteraction`、死胡同/反向/满包/破产边界、多 AI 完整多回合零死锁零非法指令压测，以及单次决策 `< 3ms` 性能断言。
  - [x] Subtask 5.3: 运行 `pnpm test` 与 `pnpm build` 确认全部测试与类型/生产构建零错误通过。

### Review Findings

- [x] [Review][Decision] 跨 Story 衔接默认权重契约（采用 D1-A）— 保留 `src/ai/agent.ts` 默认按 `getAiPersonalityWeights(aiId)` 加载性格权重（对齐 Story 2.5 并在 `src/ai/types.ts` 从 `src/config/aiProfiles.ts` 重导出 `DEFAULT_AI_WEIGHTS` / `AiPersonalityWeights`，符合 `ai → engine → config → types` 单向依赖边界）；`tests/ai/agent.test.ts` 通用内核单测显式传入 `DEFAULT_AI_WEIGHTS` 解除性格耦合。
- [x] [Review][Patch] P1：`VICTORY_PROMPT` 越权结算保护（人类获胜时返回 `null`，绝不抢关人类胜利弹窗） [`src/ai/agent.ts:186`]
- [x] [Review][Patch] P2：修正市场操盘书与黑市常态高抛优先级倒置（抽出 `shouldActivateMarketManipulator` 并提前至卖货前） [`src/ai/agent.ts:51`, `src/ai/tactics.ts:628`]
- [x] [Review][Patch] P3：桥头动桥拆分纯拓扑 `tacticalScore`（要求 `>= 60`）与悬赏/地脉核加分，杜绝盲目动桥与双卷振荡 [`src/ai/tactics.ts:247`]
- [x] [Review][Patch] P4：`evaluateRedeemAction` 补齐 `nearCashGoal` 冲线保现守卫 [`src/ai/tactics.ts:893`]
- [x] [Review][Patch] P5：2d6 余步 `> 6` 地平线截断不再误调 `evaluateLandingNode` 结算第 6 步途经格过路费/设施 [`src/ai/evaluator.ts:519`]
- [x] [Review][Patch] P6：移除起锚港过路清算对 `rt.rpsRobotPool === null` 的错误屏蔽，与引擎 `settlement.ts` 行为一致 [`src/ai/evaluator.ts:212`]
- [x] [Review][Patch] P7：热路径优化——`AiBoardContext` 预建 `portalPairByNode`、全局零克隆复用 `countAdjacentOwnedFast`、`PRE_ROLL_ACTION` 共享单次 `eval1d6` 缓存 [`src/ai/types.ts:52`, `src/ai/agent.ts:404`]
- [x] [Review][Patch] P8：孤岛 `nextOptions.length === 0` 早退分支补齐 `evaluatePositionalBonus` 惩罚 [`src/ai/evaluator.ts:588`]
- [x] [Review][Patch] P9：补齐 AC #5 缺失单测（高危规避 `double_dice`、传送石冷却守卫、悬赏防盲动桥、操盘书优先、冲线禁赎回、人类胜利不越权、满包穷人盲盒、满包首登禁选道具、债务破产、超 6 步截断、港上机器人清算与压测 `isFinite(cash)` / 背包 `<= 8` 不变量） [`tests/ai/evaluator.test.ts`, `tests/ai/agent.test.ts`]
- [x] [Review][Patch] P10：修正 Story 2.4 frontmatter `baseline_commit` 为真实基线 `470fde6aa00f92eb6fee5ec2a91dc7b4160e73a5` [`2-4-fair-lookahead-ai-decision-kernel.md:2`]

## Dev Notes

### 现有代码审计与必须复用的 SSOT 模块（严禁重复造轮子！）

- **`src/engine/` 已有纯函数（必须直接导入复用，严禁重写公式）**：
  - `src/engine/economy.ts`：`calculateNodeYield`、`calculateNodeToll`、`calculateBuyPrice`、`calculateUpgradeCost`、`calculateBuyoutCost`、`calculateMortgageValue`、`calculateRedeemCost`、`calculateExpeditionTax`、`calculateCrisisMultiplier`、`countAdjacentSameOwner`、`getVaultSettlementBonusRatio`、`getMarketQuote`、`getMarketSellLimit`、`getRemainingMarketSellLimit`、`getWeatherMultipliers`
  - `src/engine/items.ts`：`computeTargetPreview`、`evaluateItemUsability`、`getBridgeOptionsAtNode`、`TERRAFORM_TARGET_TERRAINS`
  - `src/engine/progression.ts`：`evaluateTalentUnlock`、`getBlackMarketStallItemPrice`
  - `src/engine/topology.ts`：`getBridgesAtNode`、`isBridgeOpen`、`getConnectedComponent`、`computeDistanceMap`（注：仅在低频战术如 `bridge_decree` 困杀评估时按需调用；高频 3–6 步搜索必须使用 `AiBoardContext` 的预建邻接表！）
  - `src/config/entities.ts`：`TERRAIN_DEFINITIONS`、`ITEM_DEFINITIONS`、`MYSTERY_EVENTS`、`TALENT_DEFINITIONS`、`isBuyableTerrain`、`isPublicFacilityTerrain`
  - `src/config/constants.ts`：`MAX_INVENTORY_SIZE`（8）、`MAX_SHIELD_STACKS`（3）、`MAX_STAMPS`（5）、`TOTAL_RELIC_COUNT`（10）

### 需修改的现有文件审计（UPDATE 清单 — 严禁回归！）

1. **`src/engine/settlement.ts`（L1195–L1216，AI 被动偿债抵押排序）**
   - **当前状态**：`settlePaymentOrDebt` 中当 `!payer.isHuman` 余额不足时，先全卖建材与秘晶，随后按 `calculateMortgageValue` 升序抵押未抵押领地（仅按抵押金从低到高，未区分咽喉、连携、要塞与综合产出效率）。
   - **本 Story 变更**：在 `settlement.ts` 内部实现纯引擎侧的“领地综合效率评分”排序（严禁从 `src/engine/` import `src/ai/`！），综合考虑 `calculateNodeYield` 产出、`calculateNodeToll` 威慑、`countAdjacentSameOwner` 连携、`isChokepoint` 与 `evolution === 'fortress' | 'wonder'` 保护加权，按**效率由低到高**（同分再按抵押金升序）挑选抵押领地。
   - **必须保留**：`!payer.isHuman` 在 `settlePaymentOrDebt` 中仍保持同步自动变现求生与破产流转（不可改为挂起 `DEBT_LIQUIDATION`，否则会破坏既有 `tests/engine/tollAndDebt.test.ts` 与 `tests/engine/rpsRobot.test.ts` 的引擎契约！）。

2. **`tests/engine/boundaries.test.ts`**
   - **当前状态**：仅扫描 `src/engine/` 禁止 React/Pixi/Zustand/DOM/browser/cross-layer/`Math.random()`。
   - **本 Story 变更**：新增针对 `src/ai/` 的 `describe('src/ai dependency purity & fairness boundary', ...)` 测试套件：
     - 复用全部 `FORBIDDEN_PATTERNS`（含禁止 import `ui/renderer/storage/audio/runtime/state`）；
     - 额外断言 `src/ai/` 零 `rngState`、零 `nextInt`/`nextFloat`/`pickOne`（从 `rng.ts` 导入视为作弊偷看随机数！）、零 `logger` 调用（守卫热路径零日志红线）。
   - **必须保留**：原有 `src/engine` 边界测试完全不变。

### 关键防坑与防死锁硬性不变量（DISASTER PREVENTION）

1. **防买卖/抵押振荡（数学互斥迟滞区间）**：
   - **黑市**：买入价为 `Math.round(sellPrice * 1.15)`。AI 仅在 `marketSurgeTurnsRemaining === 0`、低吸价（如建材 `≤ 36` / 秘晶 `≤ 76`）、库存低于目标上限且交易后现金仍高于 `buyCashReserve` 时 `BUY`；常规高抛仅在 `marketPrices` 达到高抛线（如建材 `≥ 54` / 秘晶 `≥ 108`）或 `marketSurgeTurnsRemaining > 0` 时 `SELL`；危机变现仅在 `cash < crisisCashFloor`（严格低于 `buyCashReserve` 至少 `300🪙` 以上）时 `SELL`。保证 BUY 与 SELL 条件永不重叠！
   - **抵押与赎回**：主动危机抵押仅在 `cash < crisisCashFloor` 时触发；主动赎回（`REDEEM_PROPERTY`）仅在 `cash - redeemCost >= redeemCashReserve`（严格高于 `crisisCashFloor + 300🪙`）时触发。保证永不“抵押→赎回→再抵押”死循环！
   - **每回合卖出限额**：所有 `TRADE_MARKET(SELL)` 必须以 `Math.min(desiredQty, getRemainingMarketSellLimit(state, aiId, resource, config))` 截断，且单次 `quantity` 必须是正整数 `>= 1`（否则不发该指令）。

2. **全部 13 种 `PendingInteraction` 穷尽处理表（零遗漏、零非法指令）**：
   - `JUNCTION_CHOICE` → `CHOOSE_JUNCTION`：用 `evaluateForwardPaths` 评估 `pending.options` 中每条分支（消耗 1 步后余 `pending.remainingSteps - 1` 步，若余步 `< 3` 则追加额外前瞻深度至至少 `4` 步以看清前方风险/检查点），选分最高项（必在 `pending.options` 内）。
   - `TILE_ACTION` → `BUY_PROPERTY` / `HOSTILE_BUYOUT` / `UPGRADE_PROPERTY(isRemote: false)` / `SKIP_TILE_ACTION`：必须先精确校验 `pending.actions.includes(...)` 与真实资金/资源是否够付；不足或留现线不满足时稳定返回 `SKIP_TILE_ACTION`。
   - `FIRST_DISCOVERY_CHOICE` → `RESOLVE_FIRST_DISCOVERY`：满包 `8/8` 时不选 `'ITEM'`（改按缺口在 `'GOLD'` / `'MATERIALS'` 间择优）；缺秘晶/建材且现金充足优先 `'MATERIALS'`；否则对比 `'ITEM'` 与 `'GOLD'` 价值。
   - `PORTAL_CHOICE` → `RESOLVE_PORTAL_CHOICE`：对比星门 `+1💎` + 目标岛 4 步前瞻值 vs 当前节点 4 步前瞻值，择优决定 `warp: true | false`。
   - `MYSTERY_CHOICE` → `RESOLVE_MYSTERY_CHOICE`：直接读取 `MYSTERY_EVENTS[pending.eventId].choices` 的 `MysteryEffect[]` 计算 `SAFE` 与 `RISKY` 的期望收益（处理 `gamble` 概率期望与 `ifAffordable` 当前现金分支，严禁硬编码事件名！）。
   - `BLACK_MARKET_STALL` → `RESOLVE_BLACK_MARKET_STALL`：
     - **致命坑注意**：当 `player.items.length >= MAX_INVENTORY_SIZE` 时，`BUY_OFFER` 和有钱抽 `BLIND_BOX` 都会被 `reducer.ts` 拒绝（`INVENTORY_FULL`）！此时若 `cash < pending.blindBoxPrice` 选 `BLIND_BOX` 白嫖保底 `+1🪵`，否则必须选 `SKIP`！
     - 背包未满时，用 `getBlackMarketStallItemPrice` 计算各展品实际售价（兼容 `black_market_vip` 7 折），在买后不跌破现金安全线前提下择优 `BUY_OFFER`、`BLIND_BOX` 或 `SKIP`。
   - `TERRAFORM_CHOICE` → `RESOLVE_TERRAFORM_CHOICE`：必须从 `TERRAFORM_TARGET_TERRAINS.filter((t) => t !== node.terrain)` 中选择（`reducer` 拒绝同地形！）；敌地优先 `'swamp'`，己地优先 `'crystal'` / `'gold'`。
   - `LV4_EVOLUTION` → `RESOLVE_LV4_EVOLUTION`：必传 `branch: 'fortress' | 'wonder'`（绝不传 `cancel: true` 防止触发循环）；结合地块特征（咽喉/邻接己地多/高流量偏 `'fortress'`；复合矿/秘晶高地偏 `'wonder'`）与 `weights.fortressPreference` 决策。
   - `SHIELD_CHOICE` → `RESOLVE_SHIELD_CHOICE`：`useShield: player.shieldStacks > 0 && pending.rawToll >= config.balance.aiShieldAutoMinToll`。
   - `ROBOT_DUEL` → `RESOLVE_ROBOT_DUEL`：直接提交。
   - `ITEM_OVERFLOW_CHOICE` → `RESOLVE_ITEM_OVERFLOW`：比较 `incomingItemId` 与背包中价值最低的道具，仅在严格更优时替换该索引，否则 `replaceIndex: null` 折现 `+80🪙`。
   - `DEBT_LIQUIDATION` → `RESOLVE_DEBT`：调用 `buildCrisisLiquidationPlan` 筹款；若最大可变现额仍 `< pending.amountDue` 则返回 `declareBankrupt: true`。
   - `VICTORY_PROMPT` → `RESOLVE_VICTORY_PROMPT`：返回 `enterEndless: false`（供无头模拟与单测正常收尾）。

3. **性能 `< 3ms` 硬约束实现指引**：
   - 在 `createAiBoardContext` 中将 67 个节点一次性映射为邻接数组 `ReadonlyMap<NodeId, readonly NodeId[]>` 与 `ReadonlyMap<NodeId, MapNode>`，同时单次 BFS 计算 `distToHarbor` 与每个敌方未抵押节点的有效过路费 `enemyTollByNode`。
   - 3–6 步搜索使用轻量递归（无 `Set`/`Map` 在叶节点层反复克隆），仅对“单步分叉处”做分支遍历；在《浮空群岛 v2.0》67 格路网下（平均度 `≈ 2.7`，防回头后平均分支 `≈ 1.7`），6 步总访问状态数通常 `< 60`，实测耗时可在 `0.1–0.6ms` 区间，远优于 `< 3ms` 红线。
   - 若单步有多项候选自由动作（如市场、道具、远程升级），按固定优先级顺序逐一快速剪枝评估，首个触发动作即返回指令。

4. **Story 2.4 与 Story 2.5 职责切分（严防范围蔓延）**：
   - **Story 2.4 交付**：纯 AI 决策内核 `src/ai/{types,evaluator,tactics,agent}.ts`、`settlement.ts` 低效到高效抵押排序、`tests/engine/boundaries.test.ts` AI 守卫、`tests/ai/` 全量单测与性能压测。
   - **留给 Story 2.5**：`src/config/aiProfiles.ts`（5 位性格权重矩阵与色盲纹章配置）、`src/runtime/playbackController.ts`（固定节奏有序事件播演器）、游戏主循环 AI 自动调度、以及 `S03/S04/S05` 领跑/对手快览/战况摘要条 UI。

### Project Structure Notes

- **新建**：
  - `src/ai/types.ts`
  - `src/ai/evaluator.ts`
  - `src/ai/tactics.ts`
  - `src/ai/agent.ts`
  - `tests/ai/evaluator.test.ts`
  - `tests/ai/agent.test.ts`
- **修改**：
  - `src/engine/settlement.ts`（优化 AI 被动偿债抵押排序为按综合效率由低到高，不破坏既有契约）
  - `tests/engine/boundaries.test.ts`（扩展覆盖 `src/ai/` 依赖纯度、零 `Math.random`、零 `rngState` 偷看与零 `logger` 红线）

### Project Context Rules

- **单向依赖红线**：`ui / renderer → state → runtime → ai → engine → config → types`。`src/ai/` 只能 import `../engine/*`、`../config/*`、`../types/*`，严禁 import `react`、`pixi.js`、`zustand`、`ui/`、`renderer/`、`storage/`、`audio/`、`runtime/`、`state/` 或任何浏览器全局对象。
- **零作弊与确定性**：严禁裸 `Math.random()`，严禁读取/推演 `state.rngState` 偷看未来随机结果；所有测试使用固定种子。
- **热路径零日志、零高频分配**：AI 3–6 步搜索内循环严禁调用 `logger.*` 或重复全图建表；单次决策耗时 `< 3ms`。
- **严格遵守 GDD 废弃项**：不引入总估值分、不添加原主强买反制、不给予 AI 任何规则豁免或隐性经济作弊（仅保留配置化的开局轻微起始缓冲）。
- **命名约定**：`src/ai/` 与 `tests/ai/` 全部文件使用 `camelCase.ts` / `camelCase.test.ts`。

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 2.4：零暗箱作弊的前瞻智能 AI 决策内核]
- [Source: _bmad-output/planning-artifacts/gdds/gdd-DaFuWen-2026-12-18/gdd.md#AI Opponent]
- [Source: _bmad-output/game-architecture.md#5 位前瞻 AI 调度与固定节奏有序播演（D3）；强制架构依赖边界；完整目录树]
- [Source: _bmad-output/project-context.md]
- [Source: _bmad-output/implementation-artifacts/2-3-relics-vault-lv4-evolution-talents-bounties.md]

## Dev Agent Record

### Agent Model Used

Gemini (via Gemini Local Master Hub)

### Debug Log References

- 首次运行 `pnpm test` + `pnpm build` 发现 2 处问题并当场根治：
  1. `src/ai/tactics.ts` 中 `decideLv4EvolutionBranch` 存在未使用的 `aiId` 参数触发 TS6133 — 已移除该参数并同步 `src/ai/agent.ts` 调用点；
  2. `src/ai/evaluator.ts` 前瞻 DFS 发现单次移动经死胡同往返时可能重复计入同一未勘探秘境或起锚港印章清算 — 已在 `AiBoardContext` 新增 `secretBitByNode` 位掩码并在 DFS 中维护 `secretsMask` 与 `stampsCleared` 防重计分；同步收紧 `tests/ai/evaluator.test.ts` 遥控骰用例的浮桥拓扑（关闭 `bridge_04`/`bridge_05` 以避免 6 步穿岛叠加北境检查点+圣坛超越 2 步直达 `peak_10`）。

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- 新建 `src/ai/types.ts`：定义 6 维 `AiPersonalityWeights` 性格权重契约、`DEFAULT_AI_WEIGHTS` 与单次 O(V+E+B) 预计算只读索引 `createAiBoardContext`（含邻接表、至起锚港最短距离、敌地过路费、回港清算预览、领跑者画像与秘境位掩码 `secretBitByNode`）
- 新建 `src/ai/evaluator.ts`：实现 3–6 步动态路网剪枝前瞻（含 `secretsMask` 与 `stampsCleared` 防重计分、自动猜拳机器人 `5/12` vs `7/12` 精确期望与反向高租惩罚、未冷却设施校验）、`chooseBestJunctionOption`、`evaluateRemoteDiceChoice`（1–6 步穷举）与 `shouldUseDoubleDice`
- 新建 `src/ai/tactics.ts` 与 `src/ai/agent.ts`：实现桥头局势动桥（断桥困杀/架桥脱困）、脚下免自拦路障/机器人/地貌重塑卷、量子传送石脱困与携 3+ 印章近港转场、攻防/经济道具、互斥迟滞区间的黑市低吸高抛与操盘出货（兼容 `multiplayer-symmetric` 限售）、低效到高效领地抵押排序、全 13 种 `PendingInteraction` 穷尽分支与统一入口 `decideAiCommand`
- 更新 `src/engine/settlement.ts`：同步将 AI 被动偿债抵押排序升级为按领地综合效率由低到高（保留原有同步自动变现与破产契约，零引擎回归）
- 更新 `tests/engine/boundaries.test.ts`：新增 `src/ai/` 依赖纯度、零 `Math.random()`、零 `rngState`/`rng.ts` 偷看随机数与热路径零 `logger.*` 静态守卫
- 新建 `tests/ai/evaluator.test.ts`（5 用例）与 `tests/ai/agent.test.ts`（7 用例，含全 13 种 `PendingInteraction` 完备性及 4 AI 30 回合零死锁/零非法指令/`< 3ms` 平均与 P95 性能压测）
- 全量验收通过：`pnpm test`（15 文件 / 98 用例全绿，总耗时 1.17s）及 `pnpm build`（`tsc --noEmit && vite build` 零错误）

### File List

- `src/ai/types.ts`（新建）
- `src/ai/evaluator.ts`（新建）
- `src/ai/tactics.ts`（新建）
- `src/ai/agent.ts`（新建）
- `src/engine/settlement.ts`（修改）
- `tests/engine/boundaries.test.ts`（修改）
- `tests/ai/evaluator.test.ts`（新建）
- `tests/ai/agent.test.ts`（新建）

### Change Log

- 2026-12-22：完成 Story 2.4 全部 5 项任务（零暗箱作弊前瞻智能 AI 决策内核 `src/ai/{types,evaluator,tactics,agent}.ts`、`settlement.ts` 低效到高效被动抵押排序、`boundaries.test.ts` AI 纯度与防偷看随机数守卫、`tests/ai/` 全量单测与 30 回合 `< 3ms` 性能压测、`pnpm test` 15 文件 98 用例全绿与 `pnpm build` 零错误），状态推进至 `review`。
- 2026-12-22：完成对抗式代码审查（`gds-code-review`），落地决策项 D1-A 与补丁 P1–P10（人类 `VICTORY_PROMPT` 越权保护、操盘书优先出货、桥头纯拓扑收益门槛防盲动、赎回冲线保现、超 6 步截断不误算落点、港上机器人过港清算对齐引擎、热路径预建 `portalPairByNode`/零克隆邻接/1d6 缓存复用、孤岛早退补扣位置惩罚、补齐全部缺失边界测试与压测不变量、修正 `baseline_commit`），`pnpm test`（17 文件 106 用例全绿）与 `pnpm build` 零错误通过，状态更新为 `done`。
