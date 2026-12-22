---
baseline_commit: 5a062cae3a2fd5e2049a932c5e0ffff5bf4353fa
---

# Story 2.3: 10 件永久遗物、5 阶累计清算宝库、Lv.4 双分支进化、3×3 天赋树与 5 环悬赏（S09 / S10）

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 玩家,
I want 通过收集永久遗物、累计回港清算晋升宝库、将领地进化为要塞或奇观、点亮领主天赋并达成阶段悬赏,
so that 我能在中后期构筑出差异化的滚雪球流派并享受强烈的成长正反馈。

## Acceptance Criteria

1. **10 件永久遗物全集与不可重复/溢出机制**
   - **Given** `RELIC_DEFINITIONS` 作为 10 件永久遗物的 SSOT 定义在 `src/config/entities.ts`
   - **When** 玩家通过秘宝圣坛、奇遇、5 章清算或 4 环悬赏获得遗物，并在对局各阶段触发被动
   - **Then** 10 件永久遗物不可重复获取，全部 10 件集齐后圣坛/奖励稳定发放 `+3💎 +350🪙` 溢出补偿，且各自被动在对应阶段准确生效：
     - `golden_abacus`（黄金算盘）：回港清算 `+25%`（已实现，须保持）；
     - `astral_prism`（星穹棱镜）：回港清算（`stamps > 0`）时每持有 `4` 块未抵押领地额外 `+1💎`（`Math.floor(ownedCount / 4)`）；
     - `junction_compass`（岔路罗盘）：踏入度数 `≥ 3` 的岔路节点时立得 `+80🪙 + 1🪵`；
     - `titan_wrench`（泰坦扳手）：领地升级与 Lv.4 进化成本整体 8 折（已实现，须保持）；
     - `hoard_magnet`（囤积磁石）：连携产出加成 `+20%`（已实现，须保持）；
     - `emerald_seed`（翡翠圣种）：回港清算额外 `+印章数🪵`，购买林海/金矿 85 折（已实现，须保持）；
     - `lord_tax_seal`（领主征税印）：过路费加法修正池 `+20%`（已实现，须保持）；
     - `dimension_satchel`（次元百宝袋）：每 `5` 回合（`turn % 5 === 0` 新回合开始时）自动赠 `1` 件随机道具；
     - `leyline_core`（地脉核心）：完成地貌重塑（`RESOLVE_TERRAFORM_CHOICE`）或开关浮桥（`bridge_decree`）时立得 `+260🪙 + 1💎`；
     - `fate_twin_dice`（命运双骰）：常规 `ROLL_DICE` 时有 `15%` 概率（经 `state.rngState`）触发 2d6 双骰且本次移动每踏入 1 格额外 `+35🪙`（复用 `activeMoveStepGoldBonus`）。

2. **5 阶累计清算宝库（无总估值分）**
   - **Given** `config.balance.vaultTiers` 定义 5 阶宝库阈值（`0 / 1,200 / 3,500 / 8,000 / 16,000🪙`）
   - **When** 玩家触发回港清算并累计 `cumulativeSettledGold`
   - **Then** 宝库严格按「本局累计回港清算总金币」只升不降自动晋升，提供 `+0%` 至 `+40%` 清算加成与 `1.0×` 至 `1.30×` 基准产出倍率，**不引入任何总估值分字段**，并在顶栏（`S03`）实时展示当前宝库阶数与名称。

3. **Lv.4 双分支进化（`LV4_EVOLUTION`）与远程额度共享**
   - **Given** 玩家持有 Lv.3 未抵押可购领地，且满足成本 `2.50×基础买价 + 8🪵 + 5💎`（`titan_wrench` 整体 8 折，`island_sovereignty` 免秘晶）
   - **When** 玩家经 `S09` 远程发起 Lv.3→Lv.4 进化（`isRemote: true`），或在踩中己方 Lv.3 地块就地发起进化（`isRemote: false`）
   - **Then** 校验资源与远程额度（远程进化与常规远程升级**严格共享每回合 `1` 次 `remoteUpgradeUsedThisTurn` 额度**），挂起 `LV4_EVOLUTION` 双栏对比弹窗供二选一（支持按住窥视地图），确认后派发 `RESOLVE_LV4_EVOLUTION` 扣费、升至 `Lv.4` 并写入 `evolution`：
     - **`fortress`（虹吸收税要塞）**：过路费修正 `+55%`、产出 `1.15×`、相邻己方未抵押地过路费 `+20%`（均已在 `economy.ts`）；**新增被动**：敌方踩中并支付过路费存活后，额外从其掠夺 `1💎`（若无秘晶则掠夺最多 `2🪵`）转移给要塞领主；
     - **`wonder`（永动囤积奇观）**：产出 `2.50×`、过路费 `+25%`、建材 `+1`（上限 3）、秘晶 `+1`（上限 2，非秘晶地亦产 `1💎`，均已在 `economy.ts`）；**新增被动**：每 `5` 回合（`turn % 5 === 0` 新回合开始时）每座未抵押奇观自动赠 `1` 件随机道具。

4. **3×3 领主进化天赋树（`UNLOCK_TALENT`）**
   - **Given** 3 大流派 × 3 阶共 9 项天赋定义于 `TALENT_DEFINITIONS`（1 阶 `3💎`；2 阶 `5💎 + 持有≥1✨ + 已解锁同流派 1 阶`；3 阶 `8💎 + 持有≥2✨ + 已解锁同流派 2 阶`；遗物仅校验不消耗）
   - **When** 玩家在 `PRE_ROLL_ACTION` 或 `POST_ROLL_ACTION`（无挂起交互）解锁满足前置与秘晶条件的天赋
   - **Then** 扣除秘晶、永久写入 `player.talents`（不消耗遗物），并让全部 9 项天赋被动真实生效：
     - **囤积大亨**：`expedition_dividend`（产出 +20%、远征税 -35%，已有）→ `synergy_network`（连携产出 +25%，已有）→ `endless_granary`（回港清算产出稳定 `+25%` 且额外 `+1💎`）；
     - **地貌主宰**：`wild_exploration`（经/停无主可购地 `+35🪙` 且 25% 经 `rngState` 得 `1🪵`）→ `black_market_vip`（黑市走私摊购道具 `7` 折，且解锁瞬间立赠 `1` 张 `bridge_decree`）→ `island_sovereignty`（Lv.4 进化免秘晶，且踩深渊险地反转为 `+160🪙 + 1💎` 不扣钱不耗护盾）；
     - **博弈大师**：`opportunist_hand`（经/停与其他存活玩家同格时偷取对方最多 `120🪙`）→ `iron_defense`（受敌方过路费 -20%、己方路障额外罚敌 `220🪙`，已有）→ `master_of_fate`（每 `5` 回合自动赠 `1` 个 `remote_dice`）。

5. **5 环阶段悬赏链（顺序解锁）**
   - **Given** `BOUNTY_DEFINITIONS` 定义 5 环顺序悬赏，单机模式（`ruleProfile === 'solo'`）对人类启用，`multiplayer-symmetric` 模式下按对称配置全员开放或统一追踪
   - **When** 玩家依次达成当前激活环条件
   - **Then** 自动发放奖励、发出 `bounty:completed` 事件并推进至下一环（5 环全通后标记全达成）：
     - ① `bounty_synergy_start`（拥有至少 2 块相邻己方未抵押领地）→ `+350🪙 + 1 随机道具`
     - ② `bounty_hostile_buyout`（完成 1 次亲身强买敌地）→ `+450🪙 + 1 随机道具`
     - ③ `bounty_terraform_or_bridge`（完成 1 次地貌重塑或建桥/断桥令）→ `+400🪙 + 2💎`
     - ④ `bounty_lv4_evolution`（任意领地进化至 Lv.4）→ `+1 件永久遗物`
     - ⑤ `bounty_eliminate_ai`（令任意 1 位对手破产）→ `+1,200🪙 + 3💎`

6. **S09 领地与抵押抽屉、S10 天赋与悬赏抽屉及 LV4_EVOLUTION 弹窗**
   - **`S09`（`EstatesDrawer.tsx`，快捷键 `3`）**：展示名下全部领地，支持按「岛屿」与「价值/等级」筛选排序；点击任意领地项先调用 `BoardRenderer.focusNode(nodeId)` 平滑平移镜头定位；行内提供远程升级（Lv.1→2 / Lv.2→3）、Lv.3→Lv.4 远程进化、抵押与赎回按钮，清晰展示远程额度（`1/1` 或 `0/1`）及缺口红字。
   - **`S10`（`TalentsDrawer.tsx`，快捷键 `4`）**：展示 3×3 领主天赋树（清晰标示秘晶与遗物前置门槛及「不消耗遗物」说明）与 5 环阶段悬赏当前环/已完成环进度（全通显示「悬赏全达成」金徽）。
   - **`S12` `LV4_EVOLUTION` 双栏对比弹窗**：在 `PlayableBoardView.tsx` 完整渲染要塞 vs 奇观双栏数值对比，支持「按住窥视地图」，确认派发 `RESOLVE_LV4_EVOLUTION`，取消（仅远程进化允许取消）不扣费不耗远程额度。
   - 底部行动栏凑齐 `1/2/3/4` 四大互斥抽屉按钮与快捷键，`ItemsDrawer.tsx` 改用 SSOT `RELIC_DEFINITIONS`。

7. **确定性 Vitest 单测与构建无回归**
   - 全部 10 件遗物、5 阶宝库、Lv.4 双分支进化（含远程额度共享、要塞掠夺与奇观每 5 回合赠道具）、3×3 天赋解锁与全 9 项被动、5 环顺序悬赏链均由固定种子 Vitest 单测严格覆盖。
   - `pnpm test`（含 `boundaries.test.ts`）与 `pnpm build` 全部通过。

## Tasks / Subtasks

- [x] Task 1: 补齐 SSOT 配置、错误码、状态与领域事件（AC: #1, #2, #3, #4, #5）
  - [x] Subtask 1.1: 在 `src/config/entities.ts` 新增 `RELIC_DEFINITIONS`（10 件）、`TALENT_DEFINITIONS`（3×3 共 9 项，含 `branch`、`tier`、`crystalCost`、`requiredRelics`、`prerequisite`）与 `BOUNTY_DEFINITIONS`（5 环顺序清单）。
  - [x] Subtask 1.2: 在 `src/config/balance.ts` 补齐 Story 2.3 可调数值（遗物/天赋/要塞掠夺/奇观周期/悬赏奖励等）并接入 `resolveBalanceConfig`。
  - [x] Subtask 1.3: 在 `src/types/result.ts` 与 `src/config/copyTemplates.ts` 补齐天赋/进化错误码（`TALENT_ALREADY_UNLOCKED`、`TALENT_PREREQUISITE_MISSING`、`INSUFFICIENT_RELICS`、`PROPERTY_MAX_LEVEL`）及 S09/S10/LV4/宝库文案模板。
  - [x] Subtask 1.4: 在 `src/engine/state.ts` 扩展 `PlayerState`（新增 `completedBounties: readonly BountyId[]`）并在 `createInitialGameState` 初始化；在 `src/engine/events.ts` 补充领域事件：`property:evolved`、`fortress:siphoned`、`talent:unlocked`、`bounty:completed`、`relic:triggered`。

- [x] Task 2: 新建 `src/engine/progression.ts` 纯成长与周期规则模块（AC: #1, #3, #4, #5）
  - [x] Subtask 2.1: 实现天赋解锁校验与执行 `evaluateTalentUnlock` / `executeUnlockTalent`（校验秘晶、遗物门槛、同流派前阶前置；`black_market_vip` 解锁立赠 `bridge_decree`）。
  - [x] Subtask 2.2: 实现 5 环顺序悬赏检测与发奖 `checkAndAdvanceBounties(state, playerId, trigger, config, events)`（支持按 `ruleProfile` 控制启用范围；逐环按顺序校验，达成即发奖并推进下一环）。
  - [x] Subtask 2.3: 实现每 5 回合（`turn % 5 === 0`）周期触发器 `applyPeriodicTurnTriggers(state, playerId, config, events)`：`dimension_satchel`（+1 随机道具）、`master_of_fate`（+1 `remote_dice`）、每座未抵押 `wonder`（+1 随机道具）。
  - [x] Subtask 2.4: 实现 `beginLv4Evolution` / `resolveLv4Evolution`（校验 Lv.3、未抵押、远程额度/就地权限、成本；确认后扣费、设置 `level: 4, evolution: branch`、扣减 `remoteUpgradeUsedThisTurn` 并触发悬赏检测）。

- [x] Task 3: 将剩余遗物、天赋、要塞掠夺与悬赏钩子接入 `settlement.ts`、`items.ts`、`reducer.ts`（AC: #1, #3, #4, #5）
  - [x] Subtask 3.1: `settlement.ts` — `settleHarbor` 接入 `astral_prism`（每 4 块未抵押地 `+1💎`）与 `endless_granary`（清算 `+25%` 且额外 `+1💎`）。
  - [x] Subtask 3.2: `settlement.ts` — `stepIntoNode` 接入 `junction_compass`（踏入总邻居数 `≥ 3` 节点 `+80🪙 + 1🪵`）、`wild_exploration`（经/停无主可购地 `+35🪙` + 25% 得 `1🪵`）与 `opportunist_hand`（经/停他方存活玩家同格偷取最多 `120🪙`）。
  - [x] Subtask 3.3: `settlement.ts` — `settleLanding` 接入 `island_sovereignty` 反转 `hazard` 为 `+160🪙 + 1💎`（优先于护盾与罚金）；己方 Lv.3 地块 `FREE_UPGRADE` 允许触发就地 `LV4_EVOLUTION`（`isRemote: false`）。
  - [x] Subtask 3.4: `settlement.ts` — `applyEnemyToll` / `resumeAfterDebt(AFTER_TOLL_BUYOUT)` 接入 `fortress` 存活后额外掠夺 `1💎`（无秘晶夺最多 `2🪵`）。
  - [x] Subtask 3.5: `items.ts` — `bridge_decree` 与 `resolveTerraformChoice` 接入 `leyline_core`（`+260🪙 + 1💎`）及 `bounty_terraform_or_bridge` 检测。
  - [x] Subtask 3.6: `commands.ts` & `reducer.ts` — 新增 `UNLOCK_TALENT`、`RESOLVE_LV4_EVOLUTION`（含 `cancel?: boolean`）；升级 `ROLL_DICE` 接入 `fate_twin_dice` 15% 双骰 + 每步 `+35🪙`；升级 `RESOLVE_BLACK_MARKET_STALL` 接入 `black_market_vip` 7 折；在 `BUY_PROPERTY` / `HOSTILE_BUYOUT` / `declarePlayerBankruptcy` 后触发对应悬赏检测；在 `END_TURN` 切新回合开始时调用 `applyPeriodicTurnTriggers`。

- [x] Task 4: 构建 S09 领地与抵押抽屉、S10 天赋与悬赏抽屉与 LV4_EVOLUTION 弹窗（AC: #2, #6）
  - [x] Subtask 4.1: 新建 `src/ui/drawers/EstatesDrawer.tsx`（S09）：岛屿/价值筛选、点击定位镜头、远程升级/进化/抵押/赎回与远程额度/缺口展示。
  - [x] Subtask 4.2: 新建 `src/ui/drawers/TalentsDrawer.tsx`（S10）：3×3 领主天赋树卡片网格（展示秘晶/遗物前置门槛与解锁按钮）+ 5 环悬赏进度链。
  - [x] Subtask 4.3: 更新 `src/ui/drawers/ItemsDrawer.tsx` 使用 SSOT `RELIC_DEFINITIONS` 展示遗物名与效果说明。
  - [x] Subtask 4.4: 更新 `src/ui/PlayableBoardView.tsx`：顶栏新增 5 阶宝库徽章；底部栏补齐 `领地（3）`、`天赋（4）` 按钮与 `1/2/3/4` 键盘快捷键；S12 补齐 `LV4_EVOLUTION` 双栏对比弹窗（含按住窥视地图）。

- [x] Task 5: 编写固定种子 Vitest 单测并完成全量回归验收（AC: #7）
  - [x] Subtask 5.1: 新建 `tests/engine/progression.test.ts`，覆盖全部 10 件遗物、5 阶宝库晋升、Lv.4 双分支进化（远程额度共享、要塞掠夺、奇观周期赠道具）、3×3 天赋树解锁与全部 9 项被动、5 环顺序悬赏链。
  - [x] Subtask 5.2: 运行 `pnpm test`（全量单测 + `boundaries.test.ts`）与 `pnpm build` 零错误通过。

### Review Findings

- [x] [Review][Decision→Patch: B1] 就地升级 Lv.3 领地弹出 `LV4_EVOLUTION` 后取消，永久丢失免费就地升级机会 — 经确认改为退回 `TILE_ACTION(['FREE_UPGRADE', 'SKIP'])` [src/engine/progression.ts:resolveLv4Evolution]
- [x] [Review][Patch] 破产切回合（`advanceTurnAfterBankruptcy`）漏调 `applyPeriodicTurnTriggers` 且未清零步进瞬态字段 [src/engine/reducer.ts:advanceTurnAfterBankruptcy]
- [x] [Review][Patch] 使用「建桥/断桥令」开启浮桥连通两块己方领地时，未推进第 1 环悬赏「连携起步」 [src/engine/progression.ts:checkAndAdvanceBounties]
- [x] [Review][Patch] S09 `EstatesDrawer` 计算己方领地过路费时误传 `'human'` 作为 `payerId`，解锁「钢铁防线」后展示虚低 20% [src/ui/drawers/EstatesDrawer.tsx:ownedNodes]
- [x] [Review][Patch] UI 层多处硬编码规则数值（Lv.4 进化对比文案、VIP 7 折、遗物/悬赏总数与天赋阶梯说明），违背 SSOT 红线 [src/ui/PlayableBoardView.tsx]
- [x] [Review][Patch] `EstatesDrawer` 岛屿筛选/排序/领地定位按钮热区低于 `44px`（间距不足 `8px`）、动态金额缺失 `tabular-nums`，且按岛屿筛选无结果时误提示“尚未圈占领地” [src/ui/drawers/EstatesDrawer.tsx]
- [x] [Review][Patch] `progression.test.ts` 补齐 `bridge_decree` 推进 1 环连携悬赏、5 环不跳环与前 3 环奖励、`solo`/`multiplayer-symmetric` 悬赏对照、遗物/天赋/5 阶宝库/要塞降级夺木/客观过路费（`payerId=null`）与破产跨第 5 回合周期奖励断言 [tests/engine/progression.test.ts]

## Dev Notes

### 当前基线与已实现代码审计（避免重复造轮子！）

- **已完成的前置代码（必须直接复用，严禁重写）**：
  - `src/engine/economy.ts` 已完整实现：
    - `computeVaultLevel` / `getVaultYieldMultiplier` / `getVaultSettlementBonusRatio`（5 阶宝库阈值 `0 / 1200 / 3500 / 8000 / 16000`）；
    - `calculateNodeYield` 已包含 `hoard_magnet`（`+0.20` 连携）、`synergy_network`（`+0.25` 连携）、`expedition_dividend`（`1.2×` 产出）、`fortress`（`1.15×`）、`wonder`（`2.50×`、建材 `+1` 限 3、秘晶 `+1` 限 2）；
    - `calculateBuyPrice` 已包含 `emerald_seed`（购林海/金矿 85 折）；
    - `calculateUpgradeCost` 已包含 `Lv.3 → Lv.4` 成本公式、`titan_wrench`（8 折）与 `island_sovereignty`（免 Lv.4 秘晶）；
    - `calculateNodeToll` 已包含 `fortress`（`+0.55`）、`wonder`（`+0.25`）、相邻己方要塞（`+0.20`）、`lord_tax_seal`（`+0.20`）、`iron_defense`（`-20%`）；
    - `calculateExpeditionTax` 已包含 `expedition_dividend`（`-35%`）。
  - `src/engine/settlement.ts` 已实现 `golden_abacus`（清算 `+25%`）、`emerald_seed`（清算 `+印章数🪵`）、`vaultLevel` 只升不降晋升、`iron_defense` 路障额外罚敌 `220🪙`。
  - `src/engine/reducer.ts` 已实现 `MORTGAGE_PROPERTY` / `REDEEM_PROPERTY` 与 `UPGRADE_PROPERTY`（L738 明确预留了 `// Lv.3 -> Lv.4 双分支进化将在 Story 2.3 接入`）。
  - `src/engine/state.ts` 已预留 `PendingInteraction` 的 `LV4_EVOLUTION` 联合分支，以及 `PlayerState.relics / talents / vaultLevel / cumulativeSettledGold / remoteUpgradeUsedThisTurn`。

### 关键设计细节与防坑指南

1. **Lv.4 进化与远程额度共享**
   - 当 `UPGRADE_PROPERTY` 收到 `node.level === 3` 时：先校验阶段、远程额度（`isRemote && player.remoteUpgradeUsedThisTurn`）、资源是否足够，通过后**不立即扣费**，而是挂起 `pendingInteraction: { kind: 'LV4_EVOLUTION', playerId, nodeId, isRemote }`。
   - 在 `RESOLVE_LV4_EVOLUTION` 收到 `branch: 'fortress' | 'wonder'` 时再原子扣费、设置 `level = 4, evolution = branch`，若 `pending.isRemote === true` 则同时将 `remoteUpgradeUsedThisTurn = true`；若收到 `cancel: true`，清空 `pendingInteraction` 且不扣费不耗远程额度（若 `!pending.isRemote`，取消后回到 `POST_ROLL_ACTION`）。
   - `settleLanding` 踩中己方未抵押地时，把 `nodeState.level < 3` 放宽为 `nodeState.level < 4`，使踩中己方 Lv.3 地块也能触发免费就地升级/进化（不耗远程额度）。

2. **要塞掠夺时机（`fortress:siphoned`）**
   - 仅当踩中者支付敌方 `fortress` 过路费**且存活（`!payer.bankrupt`）**后触发；若踩中者在 `DEBT_LIQUIDATION` 破产则不掠夺。
   - 在 `resumeAfterDebt` 的 `AFTER_TOLL_BUYOUT` 分支入口处（无论是当场付清还是 S14 偿债后恢复，都会经过此处！）检查 `node.evolution === 'fortress'` 且 `!player.bankrupt`，若有秘晶则掠夺 `1💎`，否则掠夺 `Math.min(2, player.timber)🪵` 并转移给 `ownerId`，发出 `fortress:siphoned`。这样现金足够与债务恢复两条路径天然一致，绝不漏发也不双发！

3. **黑市走私摊 `black_market_vip` 7 折**
   - 在 `reducer.ts` `RESOLVE_BLACK_MARKET_STALL` 的 `BUY_OFFER` 分支中，计算实际售价：`const unitPrice = player.talents.includes('black_market_vip') ? Math.round(itemDef.marketPrice * 0.7) : itemDef.marketPrice;`；同时在 `PlayableBoardView.tsx` 走私摊弹窗中复用同一纯函数展示折后价，消除 UI/引擎价格漂移。

4. **每 5 回合周期触发防重防漏**
   - 仅在 `turn >= 5 && turn % 5 === 0` 且轮到该玩家回合开始（`END_TURN` 切换到 `nextPlayerId` 时，在 `turn:started` 之后、远征税之前）对 `nextPlayerId` 触发一次 `applyPeriodicTurnTriggers`。
   - 触发项：`dimension_satchel`（1 随机道具）、`master_of_fate`（1 `remote_dice`）、每座归属该玩家且未抵押的 `wonder`（各 1 随机道具）。注意：周期赠送道具若遇人类满包 `8/8`，为了避免阻塞回合初远征税与胜负判定，直接走 `+80🪙` 兜底（不挂起 `ITEM_OVERFLOW_CHOICE`）。

5. **5 环悬赏顺序解锁与联机对称兼容**
   - 悬赏严格按 `BOUNTY_IDS` 顺序（0 → 4）逐环判定：只有当前激活环 `BOUNTY_IDS[player.completedBounties.length]` 满足条件时才结算并推入 `completedBounties`；**不跳环**。
   - 在 `ruleProfile === 'solo'` 下仅对 `player.isHuman === true` 生效；在 `ruleProfile === 'multiplayer-symmetric'` 下对所有存活玩家对称生效。
   - 触发点：
     - ① `bounty_synergy_start`：`BUY_PROPERTY`、`HOSTILE_BUYOUT`、`REDEEM_PROPERTY` 后检查是否存在任意己方未抵押地 `countAdjacentSameOwner >= 1`；
     - ② `bounty_hostile_buyout`：`HOSTILE_BUYOUT` 成功后；
     - ③ `bounty_terraform_or_bridge`：`RESOLVE_TERRAFORM_CHOICE` 或 `bridge_decree` 成功后；
     - ④ `bounty_lv4_evolution`：`RESOLVE_LV4_EVOLUTION` 成功后；
     - ⑤ `bounty_eliminate_ai`：`declarePlayerBankruptcy` 中 `creditorId` 存在时对 `creditorId` 检查。

6. **架构合规与质量护栏**
   - `src/engine/progression.ts` 位于 `src/engine/`，严禁 import React/Pixi/Zustand/UI/renderer/浏览器全局对象；严禁裸 `Math.random()`。
   - `S09`（`EstatesDrawer.tsx`）点击领地项定位镜头通过回调函数 `onFocusNode(nodeId)`（由 `PlayableBoardView` 透传 `rendererRef.current?.focusNode(nodeId, 1.15)`）实现，保持 `ui` 与 `renderer` 整洁解耦。
   - 零系统 Emoji、零外链 CDN、44px 最小触控热区、`tabular-nums` 等宽数字、单层互斥 UI。

### Project Structure Notes

- **新建**：
  - `src/engine/progression.ts`
  - `src/ui/drawers/EstatesDrawer.tsx`
  - `src/ui/drawers/TalentsDrawer.tsx`
  - `tests/engine/progression.test.ts`
- **修改**：
  - `src/config/entities.ts`、`src/config/balance.ts`、`src/config/copyTemplates.ts`
  - `src/types/result.ts`
  - `src/engine/state.ts`、`src/engine/events.ts`、`src/engine/commands.ts`、`src/engine/items.ts`、`src/engine/settlement.ts`、`src/engine/reducer.ts`
  - `src/ui/drawers/ItemsDrawer.tsx`、`src/ui/PlayableBoardView.tsx`

### Project Context Rules

- 严格遵守 `_bmad-output/project-context.md` 全部 23 条红线（物理单向依赖、显式 `PendingInteraction`、四层 SSOT、确定性 `rngState`、零系统 Emoji / 零 CDN、不引入总估值分）。

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 2.3：10 件永久遗物、5 阶累计清算宝库、Lv.4 双分支进化、3×3 天赋树与 5 环悬赏（S09 / S10）]
- [Source: _bmad-output/planning-artifacts/gdds/gdd-DaFuWen-2026-12-18/gdd.md#Strategic Entities & Items；Technology and Progression]
- [Source: _bmad-output/game-architecture.md#N1 · 挂起恢复式结算管线；SSOT]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-DaFuWen-2026-12-18/EXPERIENCE.md#S03 / S09 / S10 / S12]
- [Source: _bmad-output/project-context.md]
- [Source: _bmad-output/implementation-artifacts/2-2-tactical-items-underfoot-rps-robot.md]

## Dev Agent Record

### Agent Model Used

Gemini 4 Neon (via Gemini Local Master Hub)

### Debug Log References

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- 补齐 10 件永久遗物、3×3 领主天赋树与 5 环阶段悬赏 SSOT 定义（`src/config/entities.ts`、`balance.ts`、`copyTemplates.ts`）
- 新建 `src/engine/progression.ts` 纯成长引擎模块，实现 `UNLOCK_TALENT`（校验秘晶与遗物前置且不消耗遗物，`black_market_vip` 解锁立赠 `bridge_decree`）、`RESOLVE_LV4_EVOLUTION`（与远程升级共享每回合 1 次 `remoteUpgradeUsedThisTurn`）、5 环顺序悬赏链与每 5 回合周期奖励触发器
- 补齐全部剩余遗物与天赋被动（`astral_prism`、`junction_compass`、`dimension_satchel`、`leyline_core`、`fate_twin_dice`、`endless_granary`、`wild_exploration`、`black_market_vip` 走私摊 7 折、`island_sovereignty` 反转险地、`opportunist_hand` 同格偷钱、`master_of_fate`）及 Lv.4 虹吸收税要塞存活掠夺（`1💎` 或最多 `2🪵`）
- 落地 S09 领地与抵押抽屉（`EstatesDrawer.tsx`，快捷键 `3`，点击先平滑聚焦镜头）、S10 天赋与悬赏抽屉（`TalentsDrawer.tsx`，快捷键 `4`）、顶栏 5 阶宝库徽章及 S12 `LV4_EVOLUTION` 双栏对比弹窗
- 全量验收通过：`pnpm test`（13 文件 / 83 用例全绿，含新增 `progression.test.ts` 5 组集成用例与 `boundaries.test.ts`）及 `pnpm build`（`tsc --noEmit && vite build` 零错误）

### File List

- `src/config/entities.ts`
- `src/config/balance.ts`
- `src/config/copyTemplates.ts`
- `src/types/result.ts`
- `src/engine/state.ts`
- `src/engine/events.ts`
- `src/engine/commands.ts`
- `src/engine/progression.ts`（新建）
- `src/engine/items.ts`
- `src/engine/settlement.ts`
- `src/engine/reducer.ts`
- `src/ui/drawers/EstatesDrawer.tsx`（新建）
- `src/ui/drawers/TalentsDrawer.tsx`（新建）
- `src/ui/drawers/ItemsDrawer.tsx`
- `src/ui/PlayableBoardView.tsx`
- `tests/engine/progression.test.ts`（新建）

### Change Log

- 2026-12-21：完成 Story 2.3 全部 5 项任务（10 永久遗物、5 阶宝库、Lv.4 双分支进化、3×3 领主天赋树、5 环顺序悬赏链、S09/S10 抽屉与 LV4_EVOLUTION 弹窗、全量固定种子 Vitest 与生产构建验收），状态推进至 `review`。
