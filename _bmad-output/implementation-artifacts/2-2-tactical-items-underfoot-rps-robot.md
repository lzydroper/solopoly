---
baseline_commit: 5a062cae3a2fd5e2049a932c5e0ffff5bf4353fa
---

# Story 2.2: 12 件纯探索战术道具全集、脚下布防与「自动猜拳机器人」（S07 / S13）

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 玩家,
I want 通过地图探索收集并在脚下或全图视野施放 12 件攻防与地形改造道具（含亲身布防与自动猜拳机器人）,
so that 我能通过真实走位封锁要道、腐蚀敌方要塞、设下高回报比骰陷阱并展开针锋相对的空间博弈。

## Acceptance Criteria

1. **背包规则与满包替换/弃置确认（S07）**
   - **Given** 玩家通过遗迹补给、黑市走私摊、奇遇、印章或悬赏获得战术道具（背包上限 `MAX_INVENTORY_SIZE = 8` 件、禁止私造、无使用冷却）
   - **When** 玩家在 `PRE_ROLL_ACTION` 或 `POST_ROLL_ACTION`（无挂起交互）按快捷键 `1` 或点击底部栏打开 `S07 道具与遗物抽屉`
   - **Then** 展示当前持有道具（`items.length / 8`）、已获永久遗物列表（只读展示）、每件道具名称/简述/当前是否可施放及禁用原因；按 `1` / `Esc` / 点击关闭 / 点地图空白 / 移动端标题栏下滑可收起，且与 `S08` 浮空黑市严格互斥（同开仅保留 1 个抽屉）。
   - **And** 当人类玩家背包已满 `8/8` 且经探索/结算/奇遇/走私摊获得新道具时，挂起显式可序列化 `ITEM_OVERFLOW_CHOICE`（允许替换指定槽位 `0–7` 或放弃新道具并获得既有兜底 `80🪙`）；AI 玩家满包继续走既有 `+80🪙` 兜底不阻塞。

2. **机动与全图选点类（3 件）**
   - **`remote_dice`（遥控骰子）**：仅允许在 `PRE_ROLL_ACTION` 施放；精准指定 `steps ∈ [1, 6]`（不消耗随机掷骰），直接消耗 1 件并按指定步数触发 `advanceMovement`（进入移动与落点结算）。
   - **`double_dice`（双倍充能骰）**：仅允许在 `PRE_ROLL_ACTION` 施放；消耗 1 件并经 `state.rngState` 投掷 `2d6`（`values: [d1, d2]`, `total = d1 + d2`），且本次移动**每实际踏入 1 格**额外获得 `+35🪙`（`config.balance.doubleDiceStepGold`），即使中途遭遇岔路挂起、机器人决斗或债务赎身恢复也必须保持该步进奖金直到本次移动彻底结束。
   - **`quantum_teleport`（量子传送石）**：允许在 `PRE_ROLL_ACTION` 或 `POST_ROLL_ACTION` 施放；经 `computeTargetPreview()` + `S13` 全图自动拉远选目标，合法落点限定为**己方领地（含未抵押/已抵押）**、**6 类公共设施格（`supply/relic/market/mystery/portal/hazard`）**或**起锚港（`start`）**，且**排除当前所处格**；传送后清空 `lastNodeId = null`（防止异常回头锁）：
     - 传送至设施格时**严格遵守并触发该格冷却**（若 `cooldownRemaining > 0` 发出 `facility:cooldownSkipped` 且不发奖）；
     - 传送至起锚港时仅发放紧急补给 **`+240🪙 +1🪵`**（走 `config.balance`），**严禁**触发印章清算（玩家印章原样保留）；
     - 传送至己方领地时正常结算落点（巡视补贴与就地免费升级）。

3. **脚下空间改造与布防类（4 件，严格限定当前脚下位置）**
   - **`absolute_barricade`（绝对路障）**：仅可在**当前脚下地块**施放（若当前格已有路障则禁止施放并提示原因）；写入 `barricadeOwnerId = actorId`；**绝对不会拦截放置者本人**；其他玩家经过该格时强制停步（`remainingSteps = 0`）、清除路障并结算该格落点；若放置者拥有天赋 `iron_defense`（「钢铁防线」），触发路障时额外向受害者收取 `220🪙`（`config.balance.ironDefenseBarricadePenalty`）罚金（余额不足走 `settlePaymentOrDebt`）。
   - **`bridge_decree`（建桥/断桥令）**：仅可在**当前脚下所衔接的浮桥桥头节点**施放（`getBridgesAtNode(map, player.position)` 为空时禁用并提示“当前格不是浮桥桥头”）；
     - 脚下仅衔接 `1` 座浮桥：无需进 `S13`，点击直接翻转该座浮桥开合态（`open ↔ closed`）并发出 `bridge:toggled`；
     - 脚下衔接 `≥ 2` 座浮桥：通过 `computeTargetPreview()` 进入 `S13` 高亮所有邻接浮桥对端节点/桥段供选择，选定后翻转对应浮桥并退出 `S13`。
   - **`terraform_scroll`（地貌重塑卷）**：仅可对**当前脚下地块**施放；**禁止改写** `start`（起锚港）、`portal`（星界传送门）、`checkpoint`（区域检查点）及公共设施格（仅允许可购地形 `gold/timber/crystal/compound/swamp`）；合法时挂起 `TERRAFORM_CHOICE` 弹窗供选择目标地貌 `gold | timber | crystal | swamp`（不可选与当前完全相同的地貌）；改写后保留原 `ownerId`、`level`、`evolution` 与 `mortgaged` 状态，腐蚀为 `swamp` 后基础过路费立即按 `TERRAIN_DEFINITIONS.swamp.baseToll = 55🪙` 计算。
   - **`rps_robot`（自动猜拳机器人）**：仅可在**当前脚下地块**部署（单格最多 `1` 台，若当前格 `rpsRobotPool !== null` 则禁用并提示）；部署后设 `rpsRobotPool = 0` 并发出 `robot:deployed`。此后**任何路过或停留者（含放置者本人）**踏入该格均触发比骰决斗（人类挂起 `ROBOT_DUEL` 由玩家点“比骰”确认并展示点数，或按指令 `RESOLVE_ROBOT_DUEL` 执行；AI 同步自动掷骰）：双方各通过 `state.rngState` 掷 `1d6`，**平局算机器人赢**（仅 `challengerRoll > robotRoll` 为胜）：
     - **挑战者输（含平局）**：
       - 移动方向**强制反转**（将来源方向设为本次行进的前方——若从 `fromNodeId` 进入 `toNodeId`，记 `reversedFromNodeId` 使下一步优先退回 `fromNodeId`；具体实现见 Dev Notes 状态机契约）；
       - 若有余步则沿反转方向继续走完剩余步数，若停在该格同样记录反向并在结清罚金后结算落点；
       - **防无限乒乓保护**：单次掷骰行动中 `robotReversalsThisMove` 最多连续强制反向 **`2` 次**（`config.balance.rpsRobotMaxReversalsPerMove = 2`）；**第 3 次触发**仍正常结算比骰与 `42🪙` 罚金入池，但**强制停步于当前格**（`remainingSteps = 0`）并结算落点；
       - 向机器人缴纳 **`42🪙`**（`config.balance.rpsRobotPenaltyGold`）并累计入 `node.rpsRobotPool`；若现金不足则挂起进入 `DEBT_LIQUIDATION`（`creditorId = null`，`amountDue = 42`），`resumeStep` 携带 `AFTER_ROBOT_DUEL { nodeId, remainingSteps, reversedFromNodeId, robotReversalsThisMove }`，清偿后将 `42🪙` 计入奖池并原位恢复反向余步（或 `remainingSteps === 0` 时进入落点结算）。
     - **挑战者赢（`challengerRoll > robotRoll`）**：
       - 立即摧毁移除该格机器人（`rpsRobotPool = null`）；
       - 挑战者立即独吞该机器人当前累计的全部 `rpsRobotPool` 金币，并继续原方向剩余步数或落点结算。

4. **经济与掠夺类（5 件）**
   - **`plunder_drone`（黑市掠夺蜂）**：仅当场上存在至少 1 名存活对手时可用；统一锁定当前**净现金最高**的存活对手（同分按 `playerOrder` 顺序稳定取先）；若目标 `shieldStacks > 0` 则自动消耗其 `1` 层护盾**全额免疫**本次掠夺；否则夺取目标 `Math.floor(target.cash * 0.18)` 金币 + `Math.min(target.timber, 2)` 建材 + `Math.min(target.crystal, 1)` 秘晶并转移给施放者。
   - **`damage_shield`（减伤护盾）**：使用后增加 `1` 层护盾，叠加上限 **`MAX_SHIELD_STACKS = 3`**（已达 3 层时禁用并提示）；同时补齐**险地（`hazard`）自动消耗 1 层护盾全额免罚**（保留原有 35% 秘晶探索判定或全免伤害，详见 Dev Notes），并保留既有高租自主抉择（人类 `≥ 300🪙` 减免 50% 上限 `600🪙` 或保留，AI `≥ 350🪙` 自动启用）。
   - **`market_manipulator`（市场操盘书）**：直接复用 Story 2.1 `activateMarketManipulator()`（全图物价 `+70%` 持续 `3` 回合，生效中禁止重复叠加），同时保持 `USE_MARKET_MANIPULATOR` 兼容。
   - **`harvest_surge`（丰收大爆发）**：立即按当前天气与宝库倍率结算施放者全部**未抵押可购领地**的 **`2×` 基准产出**（金/木/晶）；若施放者无任何有效未抵押领地，发放保底 **`+320🪙 +2🪵 +1💎`**（走 `config.balance`）。
   - **`buyout_coupon`（强买折价券）**：兼容既有“持有即在下次亲身强买时自动生效（金币 65 折、秘晶 `-2`）并消耗 1 张”机制；在 `S07` 中标记为被动/自动生效（或支持查看详情与生效条件提示，不因手动点击而空耗）。

5. **S13 选目标模式与地图视觉反馈（最小功能壳）**
   - `computeTargetPreview(state, playerId, itemId, config)` 为纯函数（位于 `src/engine/items.ts`），返回全图/邻接节点 `TargetNodeEvaluation`（`valid` + `reasonKey`）及桥头浮桥候选列表。
   - 在 `S07` 点击 `quantum_teleport` 或多桥头 `bridge_decree` 时：自动收起抽屉、进入 `uiStore.targetingState`、触发 `BoardRenderer` 拉远全图（或聚焦邻接桥头）、高亮合法格（翡翠环）与压暗非法格，顶部展示 `S13` 深墨选目标条 +「取消（Esc）」；无任何合法目标时红字提示且不进入空选态；按 `Esc` 或点取消原样退还道具零消耗。
   - 地图节点上清晰呈现路障微标（含归属色）与自动猜拳机器人微标及实时累计奖池金额（`tabular-nums`）。

6. **确定性 Vitest 验收与无回归**
   - 全部 12 件道具、绝对路障免自拦与「钢铁防线」罚金、桥头单/多浮桥动桥、脚下地貌重塑（含禁用地形校验与沼泽 55🪙 过路费）、自动猜拳机器人（经过与停留触发、平局判负、强制反向、防乒乓 2 次上限、第 3 次强停、`AFTER_ROBOT_DUEL` 债务挂起恢复、奖池累计、摧毁独吞）、量子传送石守冷却与回港不清算、护盾 3 层上限与险地/掠夺蜂全免、满 8/8 替换确认均由固定种子 Vitest 单测覆盖。
   - `pnpm test` 全部通过（含 `boundaries.test.ts` 与 Story 2.1 `marketWeatherMystery.test.ts`），`pnpm build` 零错误。

## Tasks / Subtasks

- [x] Task 1: 补齐 SSOT 配置、错误码、事件与状态类型（AC: #1, #2, #3, #4）
  - [x] Subtask 1.1: 在 `src/config/balance.ts` 补齐 12 道具数值字段并接入 `resolveBalanceConfig`：`doubleDiceStepGold: 35`、`quantumTeleportHarborGold: 240`、`quantumTeleportHarborTimber: 1`、`ironDefenseBarricadePenalty: 220`、`plunderDroneCashRatio: 0.18`、`plunderDroneTimber: 2`、`plunderDroneCrystal: 1`、`harvestSurgeMultiplier: 2`、`harvestSurgeFallbackGold: 320`、`harvestSurgeFallbackTimber: 2`、`harvestSurgeFallbackCrystal: 1`。
  - [x] Subtask 1.2: 在 `src/types/result.ts` 与 `src/config/copyTemplates.ts` 补齐道具校验错误码与文案模板（如 `SHIELD_MAX_STACKED`、`BARRICADE_ALREADY_EXISTS`、`ROBOT_ALREADY_EXISTS`、`NOT_BRIDGE_HEAD`、`NO_VALID_TARGET`、`PASSIVE_ITEM_AUTO_APPLIED` 等），并补充 `APP_COPY` 道具/S07/S13/机器人/地貌文案。
  - [x] Subtask 1.3: 在 `src/engine/state.ts` 扩展：
    - `PlayerState` 新增 `activeMoveStepGoldBonus: number`（初始 `0`，用于 `double_dice` 跨挂起步进奖金，移动结束归零）；
    - `PendingInteraction` 新增 `ITEM_OVERFLOW_CHOICE`（`{ kind: 'ITEM_OVERFLOW_CHOICE'; playerId: PlayerId; incomingItemId: ItemId; source: string; resumePhase: TurnPhase }`）并核验 `ROBOT_DUEL`、`TERRAFORM_CHOICE`、`DEBT_LIQUIDATION` 的字段完整性（为 `ROBOT_DUEL` 补充 `fromNodeId: NodeId` 与 `isLanding: boolean` 以便准确反向与落点判定）。
  - [x] Subtask 1.4: 在 `src/engine/events.ts` 补充领域事件：`item:used`、`item:overflowResolved`、`bridge:toggled`、`terrain:terraformed`、`barricade:placed`、`robot:deployed`、`robot:duelResolved`、`robot:destroyed`、`plunder:executed`、`plunder:blockedByShield`、`shield:stacked`、`hazard:blockedByShield`、`harvest:surged`、`teleport:warped`。

- [x] Task 2: 新建 `src/engine/items.ts` 纯道具规则与目标预览模块（AC: #2, #3, #4, #5）
  - [x] Subtask 2.1: 实现 `computeTargetPreview(state, playerId, itemId, config)` 与 `evaluateItemUsability(state, playerId, itemId, config)`，覆盖全 12 件道具的阶段限制、脚下合法性、桥头浮桥列表（返回合法 `BridgeId[]` 与对端 `NodeId` 映射）及 `quantum_teleport` 全图合法格与禁用原因。
  - [x] Subtask 2.2: 实现脚下与即时道具纯执行函数：`applyAbsoluteBarricade`、`applyBridgeDecree`、`beginTerraformScroll`、`resolveTerraformChoice`、`deployRpsRobot`、`applyPlunderDrone`、`applyDamageShield`、`applyHarvestSurge`、`applyQuantumTeleport`；`market_manipulator` 直接复用 `economy.ts` 中的 `activateMarketManipulator`。
  - [x] Subtask 2.3: 实现 `remote_dice` 与 `double_dice` 入口逻辑：校验 `PRE_ROLL_ACTION`、消耗道具、设置 `activeMoveStepGoldBonus`、推进 `advanceMovement`。

- [x] Task 3: 升级 `src/engine/settlement.ts` 移动步进、机器人决斗、护盾免险地与债务恢复（AC: #1, #2, #3, #4）
  - [x] Subtask 3.1: 在 `stepIntoNode` 中接入 `activeMoveStepGoldBonus` 每步发金，以及移动彻底结束（落点/停步/破产）时归零。
  - [x] Subtask 3.2: 在 `stepIntoNode` 预留位 `#4` 实现「自动猜拳机器人」经过与停留触发：
    - 人类挂起 `ROBOT_DUEL` 暂停步进，AI 同步调用 `resolveRobotDuel`；
    - 实现双方 1d6 比骰、平局判负、赢则摧毁独吞奖池继续前行；
    - 实现输则 `42🪙` 入池（现金不足挂起 `DEBT_LIQUIDATION` 携带 `AFTER_ROBOT_DUEL`）、强制反转方向、`robotReversalsThisMove` 计数与第 3 次（`> 2`）防乒乓强停。
  - [x] Subtask 3.3: 完整实现 `resumeAfterDebt` 中 `AFTER_ROBOT_DUEL` 分支：偿债完成后将 `42🪙` 记入目标格 `rpsRobotPool`、恢复 `lastNodeId = reversedFromNodeId` 与 `robotReversalsThisMove`，若 `remainingSteps > 0` 则续跑 `advanceMovement`，否则进入 `settleLanding`。
  - [x] Subtask 3.4: 补齐 `stepIntoNode` 路障触发时若放置者拥有 `iron_defense` 天赋的 `220🪙` 额外罚金结算（走 `settlePaymentOrDebt`）。
  - [x] Subtask 3.5: 补齐 `settleLanding` 中 `case 'hazard'` 的护盾自动全免逻辑（`shieldStacks > 0` 时消耗 1 层护盾、发出 `hazard:blockedByShield` 并免除金币罚金）。
  - [x] Subtask 3.6: 升级 `grantRandomItem` / `grantFixedItem`：当目标为人类且背包已满 `8/8` 时挂起 `ITEM_OVERFLOW_CHOICE`（允许替换槽位或放弃领 `+80🪙`），AI 与测试兜底保持原行为不死锁。

- [x] Task 4: 在 `src/engine/commands.ts` 与 `src/engine/reducer.ts` 接入新指令（AC: #1, #2, #3, #4）
  - [x] Subtask 4.1: 扩展 `GameCommand`：`USE_ITEM`（携带可选 `targetNodeId`、`bridgeId`、`diceValue`）、`RESOLVE_TERRAFORM_CHOICE`（`terrain: 'gold' | 'timber' | 'crystal' | 'swamp'`）、`RESOLVE_ROBOT_DUEL`、`RESOLVE_ITEM_OVERFLOW`（`replaceIndex: number | null`）。
  - [x] Subtask 4.2: 在 `reducer.ts` 接入上述 4 个指令处理，并保留 `USE_MARKET_MANIPULATOR` 转发至同一激活函数；确保 `ROLL_DICE` / `END_TURN` 正确重置 `robotReversalsThisMove = 0` 与 `activeMoveStepGoldBonus = 0`。

- [x] Task 5: 构建 S07 抽屉、S13 选目标联动、弹窗与地图微标（AC: #1, #5）
  - [x] Subtask 5.1: 扩展 `src/state/uiStore.ts`：新增 `targetingState`（`{ itemId: ItemId; preview: Readonly<Record<NodeId, TargetNodeEvaluation>>; bridgeOptions?: readonly { bridgeId: BridgeId; otherNodeId: NodeId }[] } | null`）以及 `enterTargeting` / `exitTargeting`（进入时自动 `activeDrawer: null`）。
  - [x] Subtask 5.2: 新建 `src/ui/drawers/ItemsDrawer.tsx`（S07 最小功能壳）：展示 `背包 N/8` 列表与永久遗物栏、每件道具的合法状态与禁用原因、`remote_dice` 步数选择（1–6）、即时脚下道具施放按钮，以及点击 `quantum_teleport`/多桥头 `bridge_decree` 触发 `enterTargeting`。
  - [x] Subtask 5.3: 在 `src/ui/PlayableBoardView.tsx` 接入：
    - 底部栏新增 `1` 键「道具与遗物」抽屉入口（与 `2` 键黑市互斥，支持键盘 `1` 切换、`Esc` 优先退出 `targetingState` 再关抽屉、`startNewGame`/挂起弹窗时同步清理 `targetingState`）；
    - 新增顶部 `S13` 选目标取消条（`targeting-mode-banner`），显示当前道具名、生效提示与「取消（Esc）」按钮；
    - 补齐 `TERRAFORM_CHOICE`、`ROBOT_DUEL`、`ITEM_OVERFLOW_CHOICE` 三类 S12 决策弹窗（遵守单层互斥 UI 纪律、无系统 Emoji、`tabular-nums`）。
  - [x] Subtask 5.4: 更新 `src/renderer/BoardRenderer.ts`：订阅 `useUiStore` 的 `targetingState`——进入 `quantum_teleport` 自动 `fitAll()`、进入多桥头 `bridge_decree` 聚焦当前节点；渲染合法格翡翠高亮环与非法格压暗，点击合法格派发 `USE_ITEM` 并退出选目标态；在节点上渲染路障归属微标与自动猜拳机器人微标 + 奖池金币数。

- [x] Task 6: 全面固定种子 Vitest 单元测试与构建回归（AC: #6）
  - [x] Subtask 6.1: 新建 `tests/engine/items.test.ts` 与 `tests/engine/rpsRobot.test.ts`，覆盖全部 12 件道具、所有边界与错误码、固定种子复现性、`computeTargetPreview` 校验矩阵。
  - [x] Subtask 6.2: 运行 `pnpm test` 验证全量单测（含 `boundaries.test.ts`、`movement.test.ts`、`tollAndDebt.test.ts`、`marketWeatherMystery.test.ts`）与 `pnpm build` 零错误。

### Review Findings

- [x] [Review][Decision→Patch: A2] `PRE_ROLL_ACTION` 施放「量子传送石」落点触发弹窗后吞掉本回合掷骰权 — 经确认统一消耗本回合移动阶段，结算后一律进入 `POST_ROLL_ACTION` [src/engine/items.ts:executeUseItem]
- [x] [Review][Patch] AI 在移动/道具/落点阶段破产时未切回合且不判淘汰胜利，状态机永久死锁 [src/engine/reducer.ts:executeCommand]
- [x] [Review][Patch] 「钢铁防线」路障罚金触发债务时复用 `AFTER_HAZARD`，跳过落点结算并覆写秘境首登奖励 [src/engine/settlement.ts:applyBarricadeTrigger]
- [x] [Review][Patch] 「自动猜拳机器人」战败进 `AFTER_ROBOT_DUEL` 债务时丢失 `stoppedByBarricade`，同格敌方路障未清除且免罚 [src/engine/settlement.ts:resolveRobotDuel]
- [x] [Review][Patch] 起锚港停靠满包时 `settleHarbor` 的 `state.phase !== 'MOVING'` 恒为 `false`，人类满包替包弹窗不可达 [src/engine/settlement.ts:settleHarbor]
- [x] [Review][Patch] 奇遇、首登秘境与悬赏获得道具时未接入人类 8/8 满包 `ITEM_OVERFLOW_CHOICE` 挂起 [src/engine/mystery.ts:applyMysteryEffect]
- [x] [Review][Patch] 路过带 `rps_robot` 的起锚港并触发第 3 次防乒乓强停时，单步内重复触发两次 `settleHarbor` [src/engine/settlement.ts:stepIntoNode]
- [x] [Review][Patch] 机器人败北欠债破产时 `robot:duelResolved` 提前上报虚假 `poolAfter`，且停步时误报 `reversed: true` [src/engine/settlement.ts:resolveRobotDuel]
- [x] [Review][Patch] 全局 `Space` 快捷键拦截已聚焦 `<button>`，并在抽屉/弹窗/选目标态下误触掷骰或结束回合 [src/ui/PlayableBoardView.tsx:keydown]
- [x] [Review][Patch] 瞬态 UI（`activeDrawer`/`targetingState`）仅在 `pending !== null` 时清理，回合/阶段切换或卸载会滞留；选目标确认先 `dispatchCommand` 后 `exitTargeting` 导致同步双次全图重建 [src/renderer/BoardRenderer.ts]
- [x] [Review][Patch] `BoardRenderer` 节点 `pointertap` 未过滤鼠标非左键，S13 选目标态右键点击合法节点会误施放消耗道具 [src/renderer/BoardRenderer.ts:renderFromState]
- [x] [Review][Patch] S13 选目标顶部条未叠加 `env(safe-area-inset-top)` 安全区，且与 `lastError` Toast 定位重合遮挡 [src/ui/PlayableBoardView.tsx]
- [x] [Review][Patch] S13 取消按钮、`ItemsDrawer` `1–6` 步数按钮与地图机器人奖池微标存在热区不足 `44px`/间距不足 `8px` 或缺失等宽数字的问题 [src/ui/drawers/ItemsDrawer.tsx]
- [x] [Review][Patch] `items.test.ts` 补齐绝对路障放置者免自拦、`remote_dice` 错误码、`terraform_scroll` 全禁地形/同地貌校验，以及起锚港停留/路过与 `FIRST_DISCOVERY_CHOICE` 满包 `ITEM_OVERFLOW_CHOICE` 链路测试 [tests/engine/items.test.ts]
- [x] [Review][Patch] `rpsRobot.test.ts` 补齐 3 人局 AI 移动破产切回合、`AFTER_ROBOT_DUEL` 同格路障串联、起锚港机器人防乒乓不重复清算、AI 同步比骰与 0→1→2→3 连续防乒乓测试 [tests/engine/rpsRobot.test.ts]

## Dev Notes

### 当前基线（2026-12-21）

- Epic 1（Story 1.1–1.6）已全部完成并合入 `master`；Story 2.1（黑市波动、4 天象、12 奇遇、S08 `MarketDrawer`、`uiStore`）代码已在当前工作区落地并处于 `review` 状态。
- 关键预留字段已在代码底座中就绪，**严禁重复造轮子**：
  - `src/types/ids.ts` 已定义全部 12 个 `ITEM_IDS`；
  - `src/config/entities.ts` 已定义完整的 `ITEM_DEFINITIONS`（名称、市场价、描述）与 `TERRAIN_DEFINITIONS.swamp`（`baseToll: 55`）；
  - `src/engine/state.ts` 已包含 `NodeRuntimeState.barricadeOwnerId`、`NodeRuntimeState.rpsRobotPool`、`PlayerState.shieldStacks`、`PlayerState.robotReversalsThisMove`、`DebtResumeStep` 的 `AFTER_ROBOT_DUEL` 以及 `PendingInteraction` 的 `TERRAFORM_CHOICE` / `ROBOT_DUEL`；
  - `src/engine/topology.ts` 已导出 `getBridgesAtNode(map, nodeId)`、`isBridgeOpen`、`getNeighbors`、`getForwardNeighbors`。

### 需要修改/新建的文件与必须保留的行为

| 文件 | 操作 | 当前状态 | 本 Story 变更 | 必须保留的行为 |
|---|---|---|---|---|
| `src/config/balance.ts` | UPDATE | 已有 `rpsRobotPenaltyGold: 42`、`rpsRobotMaxReversalsPerMove: 2`、护盾/强买/黑市参数 | 补齐双倍骰、传送石回港、钢铁防线罚金、掠夺蜂、丰收大爆发参数并同步 `resolveBalanceConfig` | 严禁破坏既有参数名与 `deepFreeze` 行为 |
| `src/types/result.ts` & `src/config/copyTemplates.ts` | UPDATE | 已有 16 个错误码与黑市文案 | 新增道具校验错误码与 S07/S13/机器人/重塑文案模板 | 保留全部已有 `GameErrorCode` 与 `formatTemplate` |
| `src/engine/state.ts` | UPDATE | 已有 `barricadeOwnerId`、`rpsRobotPool`、`ROBOT_DUEL`、`TERRAFORM_CHOICE` | 新增 `PlayerState.activeMoveStepGoldBonus`、`PendingInteraction.ITEM_OVERFLOW_CHOICE`、完善 `ROBOT_DUEL` 字段 | 100% 纯 JSON 可序列化，工厂 `createInitialGameState` 同步初始化 |
| `src/engine/items.ts` | **NEW** | 不存在 | 12 件道具合法性评估、`computeTargetPreview` 与各道具纯执行函数 | 严格遵守 `engine → config → types` 单向依赖，零浏览器/框架 import |
| `src/engine/settlement.ts` | UPDATE | `stepIntoNode` 预留了 `#4` 机器人钩子；`hazard` 未判护盾；`AFTER_ROBOT_DUEL` 为占位 | 实装机器人决斗/反向/防乒乓/债务恢复、双倍骰步进发金、路障天赋罚金、险地护盾免疫、人类满包替换挂起 | 保留既有检查点盖章、起锚港单次清算、秘境首登 3 选 1、路障免自拦与 `AFTER_TOLL_BUYOUT` |
| `src/engine/commands.ts` & `src/engine/reducer.ts` | UPDATE | 已有 `USE_MARKET_MANIPULATOR`、`HOSTILE_BUYOUT` 自动消 `buyout_coupon` | 新增 `USE_ITEM`、`RESOLVE_TERRAFORM_CHOICE`、`RESOLVE_ROBOT_DUEL`、`RESOLVE_ITEM_OVERFLOW` | 保留 `USE_MARKET_MANIPULATOR` 与 `HOSTILE_BUYOUT` 既有行为不破坏旧单测 |
| `src/state/uiStore.ts` | UPDATE | 仅有 `activeDrawer` | 新增 `targetingState`、`enterTargeting`、`exitTargeting` | 单层互斥纪律：进入选目标自动关抽屉；开抽屉自动退选目标 |
| `src/ui/drawers/ItemsDrawer.tsx` | **NEW** | 不存在 | S07 道具与遗物抽屉最小功能壳 | 无系统 Emoji、44px 热区、`tabular-nums`、仅通过 `useGameStore.dispatchCommand` 派发 |
| `src/ui/PlayableBoardView.tsx` | UPDATE | 已接 S08 抽屉、`2`/`Esc`/`Space` 快捷键与 S11/S12/S14/S17 弹窗 | 接入 S07 抽屉与 `1` 键、S13 顶部取消条、`TERRAFORM_CHOICE`/`ROBOT_DUEL`/`ITEM_OVERFLOW_CHOICE` 弹窗 | 保留 `Space` 掷骰/结束回合、`Esc` 关浮层、S14 窥视地图与 `restartGame` 清理 UI 瞬态 |
| `src/renderer/BoardRenderer.ts` | UPDATE | 订阅 `useGameStore` 渲染节点与棋子 | 增订 `useUiStore.targetingState`：自动 `fitAll()`/高亮合法格/压暗非法格/点击合法格触发施放；节点加路障与机器人奖池微标 | 保留拖拽防误点（`wasDragGesture`）、多棋子环形偏移、连携金线 |

### 关键机制实现口径与防坑细节

#### 1. 「自动猜拳机器人」完整状态机（核心防坑）
- **触发时机**：在 `stepIntoNode` 中，位于 `1. 检查点盖章`、`2. 路过起锚港`、`3. 首登秘境` 之后、`5. 非本人路障停步` 之前（即原 L446 预留位 `#4`）。
- **单格约束**：部署时若 `node.rpsRobotPool !== null` 返回 `ROBOT_ALREADY_EXISTS`。
- **比骰口径**：无论经过还是停留、无论是否放置者本人，只要 `nodeState.rpsRobotPool !== null` 即触发。双方各调一次 `nextInt(state.rngState, 1, 6)`（先 `challengerRoll`，再 `robotRoll`），`won = challengerRoll > robotRoll`（平局 `challengerRoll === robotRoll` 算机器人赢）。
- **反向方向计算（关键！）**：
  - 玩家正常从 `A (fromNodeId)` 踏入 `B (toNodeId)` 后，`player.lastNodeId` 已被设为 `A`。
  - 若玩家在 `B` 输给机器人需要**强制反向**（下一步必须退回 `A`）：
    - 在无向图拓扑里，`getForwardNeighbors(map, B, lastNodeId, bridges)` 会排除 `lastNodeId`。
    - 因此，若想让下一步**朝 `A` 退回**，不能再把 `lastNodeId` 设为 `A`！正确的做法是：
      - 若 `B` 原本的前进方向有唯一后继 `C`（`neighbors.filter(n => n !== A)` 的唯一/首个节点），将 `reversedFromNodeId = C`（这样 `getForwardNeighbors(map, B, C, bridges)` 就会把 `A` 放进前进选项，排除 `C`）；
      - 若 `B` 在 `A` 之外有多条分支（岔路），则可直接设置 `reversedFromNodeId` 为非 `A` 的分支，或在 `advanceMovement` 中支持一步强制指向 `A`（更稳妥的做法：在 `PlayerState` 或 `stepOutcome` 中携带一次性的 `forcedNextNodeId = fromNodeId` 或当 `reversed` 时直接第一步走 `fromNodeId`，随后 `lastNodeId` 自然变为 `B`，后续余步正常向前！）。
    - **推荐实现**：在 `PlayerState` 增加可序列化字段 `forcedNextNodeId: NodeId | null`（默认 `null`）。机器人战败且 `nextReversals <= 2` 时，置 `forcedNextNodeId = fromNodeId`、`lastNodeId = null`；`advanceMovement` 每步先检查 `player.forcedNextNodeId`——若该节点当前仍与 `player.position` 连通，则直接走入该格并清零 `forcedNextNodeId`（无需弹岔路）；若已被断桥不连通，则清零并回退到 `getForwardNeighbors`。这样在岔路、桥头、死胡同上都 100% 确定反向回退且绝不会卡死。
- **防无限乒乓 2 次上限**：
  - 玩家每次 `ROLL_DICE` / `remote_dice` / `double_dice` 开步前重置 `robotReversalsThisMove = 0`。
  - 输给机器人时：`nextReversals = player.robotReversalsThisMove + 1`。
  - 若 `nextReversals > config.balance.rpsRobotMaxReversalsPerMove`（即第 3 次触发）：仍正常结算 `42🪙` 罚金入池（缺钱仍进 `DEBT_LIQUIDATION`），但强制将 `effectiveRemainingSteps = 0`（停步于当前格，不再反向继续走）。
- **与 `AFTER_ROBOT_DUEL` 债务挂起的衔接**：
  - 输给机器人需付 `42🪙`：
    - 若现金足够：扣 `42🪙`、`node.rpsRobotPool += 42`，然后若 `effectiveRemainingSteps > 0` 续跑 `advanceMovement`，否则进入 `settleLanding`（注意：若该格同时有非本人路障，也在停步时清除并触发路障事件）。
    - 若人类现金不足：挂起 `DEBT_LIQUIDATION`，`creditorId: null`，`amountDue: 42`，`resumeStep: { kind: 'AFTER_ROBOT_DUEL', nodeId: toNodeId, remainingSteps: effectiveRemainingSteps, reversedFromNodeId: fromNodeId, robotReversalsThisMove: nextReversals }`。
    - 在 `RESOLVE_DEBT` 清偿后调用 `resumeAfterDebt`：`node.rpsRobotPool += 42`（需确认未破产且机器人仍在），更新 `robotReversalsThisMove` 与 `forcedNextNodeId`（当 `remainingSteps > 0` 时），然后若 `remainingSteps > 0` 立即调用 `advanceMovement(nextState, playerId, resumeStep.remainingSteps, config, events)`，否则调用 `settleLanding(nextState, playerId, config, events)`！
    - 注意：`resumeAfterDebt` 需要接收 `events: DomainEvent[]` 参数（目前签名缺少 `events`，本 Story 顺手补上）才能在续跑 `advanceMovement` / `settleLanding` 时正常产出领域事件。

#### 2. `quantum_teleport` 落点规则与防漏洞
- 合法目标节点：`node.nodeId !== player.position` 且满足其一：
  1. `node.ownerId === playerId`（己方领地）；
  2. `isPublicFacilityTerrain(node.terrain)`（6 类公共设施：`supply/relic/market/mystery/portal/hazard`）；
  3. `node.terrain === 'start'`（起锚港）。
- 传送至起锚港：**绝不能调用 `settleHarbor`**！直接给玩家 `+240🪙 +1🪵`（`config.balance.quantumTeleportHarborGold / Timber`），发出 `teleport:warped` 与 `reward:granted`，保留玩家全部 `stamps`，进入 `POST_ROLL_ACTION`（若在 `PRE_ROLL_ACTION` 施放，保持 `PRE_ROLL_ACTION` 允许本回合继续掷骰；若在 `POST_ROLL_ACTION` 施放则保持 `POST_ROLL_ACTION`）。
- 传送至设施格：直接走 `settleLanding` 的设施分支（自动校验 `cooldownRemaining > 0` 跳过或触发并写入冷却）。**阶段保持注意**：若玩家在 `PRE_ROLL_ACTION` 用传送石传送到非挂起设施/起锚港，结束后应恢复原阶段（或在 `PRE_ROLL_ACTION` 传送后保持可掷骰、或明确传送后阶段策略并在单测中锁定）。按 GDD 常规回合体验，传送石可在掷骰前用完再掷骰，或在掷骰后用完结束回合；若传送落点触发挂起弹窗（如 `BLACK_MARKET_STALL` / `MYSTERY_CHOICE` / `PORTAL_CHOICE` / `TILE_ACTION`），结算完回到 `POST_ROLL_ACTION`（或保留 `returnPhase`）。建议在 `Dev Notes` 中统一约定：**传送石在 `PRE_ROLL_ACTION` 或 `POST_ROLL_ACTION` 均可使用；传送结算落点后进入 `POST_ROLL_ACTION`（与常规落点结算一致），避免单回合双落点无限刷**——如果希望掷骰前传送后还能掷骰，则仅在起锚港/无弹窗落点保持 `PRE_ROLL_ACTION`。最稳且无漏洞的口径：**传送石属于位移行动，若在 `PRE_ROLL_ACTION` 使用，传送并结算落点后仍允许本回合掷骰（`returnPhase`），仅当传送触发的是 `start` 或冷却中设施时直接回原阶段**——请在单测中明确断言所选口径并在 UI 提示清晰。

#### 3. 满 8/8 背包与既有测试兼容
- 现有 `movement.test.ts` 与 `marketWeatherMystery.test.ts` 存在测试断言：玩家满 8 件道具时调用 `grantRandomItem` 获得 `+80🪙` 兜底，或走私摊买道具返回 `INVENTORY_FULL`。
- 为同时满足 AC #1（人类满 8/8 获新道具触发替换/弃置确认）且不破坏既有回归：
  - **黑市走私摊 `BUY_OFFER` 与 `BLIND_BOX`**：保持 Story 2.1 既有预检逻辑（满包时允许触发替换确认，或走私摊购买明确走替换流程；注意先检查 `movement.test.ts` 中对满包的具体断言，避免无意打碎旧测试）；
  - **`grantRandomItem` / `grantFixedItem`**：对人类玩家，若无当前挂起交互且 `items.length >= MAX_INVENTORY_SIZE`，挂起 `ITEM_OVERFLOW_CHOICE`（附带 `incomingItemId`），玩家选择 `replaceIndex: 0..7` 替换对应槽位，或 `replaceIndex: null` 弃置新道具并领 `+80🪙`；对 AI 玩家直接发 `+80🪙`。若触发时已有其他挂起交互（例如单步同时触发多个奖励），直接兜底发 `+80🪙` 避免覆盖前一个 `pendingInteraction`。

#### 4. `buyout_coupon`（强买折价券）兼容性
- `src/engine/economy.ts` L376 与 `src/engine/reducer.ts` L752 已实现：只要 `buyer.items.includes('buyout_coupon')`，`calculateBuyoutCost` 自动应用 65 折与秘晶 `-2`，`HOSTILE_BUYOUT` 自动消耗 1 张。
- Story 2.2 **不要破坏此自动生效逻辑**；在 `S07` 抽屉中将 `buyout_coupon` 标记为「被动生效：下次亲身强买自动抵扣」，点击禁用并显示提示文案 `PASSIVE_ITEM_AUTO_APPLIED`，`USE_ITEM` 收到 `buyout_coupon` 时返回 `err({ code: 'PASSIVE_ITEM_AUTO_APPLIED', ... })`。

#### 5. 架构合规与质量护栏
- **物理单向依赖**：`ui / renderer → state → runtime → ai → engine → config → types`。`src/engine/items.ts` 严禁 import React/Pixi/Zustand/UI/renderer/DOM/`window`。
- **禁止裸 `Math.random()`**：`double_dice`（2d6）与 `rps_robot`（双方 1d6）全部消费 `state.rngState`。
- **Result 而非 throw**：所有非法道具/目标/阶段均返回 `Result<T, GameError>`。
- **单层互斥 UI**：`uiStore` 保证 `activeDrawer` 与 `targetingState` 互斥，且 `pendingInteraction !== null` 时自动关闭抽屉与选目标态。
- **无系统 Emoji / 无外链 CDN**：S07、S13、机器人弹窗、地貌弹窗与 `BoardRenderer` 微标全部使用纯文本徽章或几何矢量，严禁渲染系统 Emoji，所有数字带 `tabular-nums`。

### Project Structure Notes

- **新建**：
  - `src/engine/items.ts`
  - `src/ui/drawers/ItemsDrawer.tsx`
  - `tests/engine/items.test.ts`
  - `tests/engine/rpsRobot.test.ts`
- **修改**：
  - `src/config/balance.ts`、`src/config/copyTemplates.ts`
  - `src/types/result.ts`
  - `src/engine/state.ts`、`src/engine/events.ts`、`src/engine/commands.ts`、`src/engine/settlement.ts`、`src/engine/reducer.ts`
  - `src/state/uiStore.ts`
  - `src/ui/PlayableBoardView.tsx`
  - `src/renderer/BoardRenderer.ts`
- 保持 `src/config/mapArchipelagoV2.ts` 与 Story 2.1 `src/engine/mystery.ts` 稳定，不引入任何新 npm 依赖。

### Project Context Rules

- 严格遵守 `_bmad-output/project-context.md` 全部 23 条红线：
  - PixiJS v8 命令式隔离，不使用 `@pixi/react`；`BoardRenderer` 在 React 外订阅 `useGameStore` 与 `useUiStore`。
  - 显式 `PendingInteraction` 中断流（`ROBOT_DUEL`、`TERRAFORM_CHOICE`、`ITEM_OVERFLOW_CHOICE`、`DEBT_LIQUIDATION`），严禁 `await openModal()`。
  - 物理单向依赖：`src/engine/` 零框架/浏览器全局依赖；`src/ui/` 仅经 `useGameStore.dispatchCommand` 派发。
  - 四层 SSOT 配置隔离，所有道具数值/文案模板走 `src/config/`。
  - 确定性 Mulberry32 种子单测（Vitest `v5.1.2`），`tests/engine/boundaries.test.ts` 必须通过。
  - 双端 44×44px 触控热区、安全区辅助类、`tabular-nums`、零原生系统 Emoji、零外链 CDN。
  - 严防废弃规则回归：不引入「移形换位契」、不加原主强买反制弹窗、不加一键快进/倍速。

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 2.2：12 件纯探索战术道具全集、脚下布防与「自动猜拳机器人」（S07 / S13）]
- [Source: _bmad-output/planning-artifacts/gdds/gdd-DaFuWen-2026-12-18/gdd.md#Core Gameplay & Strategic Entities & Items]
- [Source: _bmad-output/game-architecture.md#N1 · 挂起恢复式结算管线；N3 · 全图/邻接选目标联动与按住窥视]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-DaFuWen-2026-12-18/EXPERIENCE.md#S07 / S12 / S13 / S14]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-DaFuWen-2026-12-18/DESIGN.md#Components（drawer-panel / targeting-mode-banner / map-node-tile）]
- [Source: _bmad-output/project-context.md]
- [Source: _bmad-output/implementation-artifacts/2-1-black-market-weather-mystery-events.md]
- [Source: _bmad-output/implementation-artifacts/sprint-status.yaml]

## Dev Agent Record

### Agent Model Used

Gemini 4 Neon (via Gemini Local Master Hub)

### Debug Log References

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- 完整实现 12 件纯探索战术道具（`src/engine/items.ts`）与 `computeTargetPreview` / `evaluateItemUsability`
- 完整实现「自动猜拳机器人」经过/停留比骰、平局判负、防岔路卡死反向（`forcedNextNodeId`）、防乒乓 2 次上限与第 3 次强停、以及 `AFTER_ROBOT_DUEL` 债务挂起恢复
- 补齐双倍充能骰跨挂起步进发金（`+35🪙`）、路障放置者「钢铁防线」`220🪙` 罚金、深渊险地护盾自动全免与人类满 `8/8` 背包 `ITEM_OVERFLOW_CHOICE` 替换/弃置确认
- 落地 S07 道具与遗物抽屉（`ItemsDrawer.tsx`）、S13 全图/多桥头选目标取消条与 `BoardRenderer` 高亮/压暗/路障与机器人奖池微标
- `pnpm test`（12 文件 / 78 用例全绿，含新增 `items.test.ts` 8 用例、`rpsRobot.test.ts` 5 用例及 `boundaries.test.ts`）与 `pnpm build`（`tsc --noEmit && vite build`）全通过

### File List

- `src/config/balance.ts`
- `src/config/copyTemplates.ts`
- `src/types/result.ts`
- `src/engine/state.ts`
- `src/engine/events.ts`
- `src/engine/commands.ts`
- `src/engine/items.ts`（新建）
- `src/engine/settlement.ts`
- `src/engine/reducer.ts`
- `src/state/uiStore.ts`
- `src/ui/drawers/ItemsDrawer.tsx`（新建）
- `src/ui/PlayableBoardView.tsx`
- `src/renderer/BoardRenderer.ts`
- `tests/engine/items.test.ts`（新建）
- `tests/engine/rpsRobot.test.ts`（新建）

### Change Log

- 2026-12-21：完成 Story 2.2 全部 6 项任务（12 件探索战术道具、脚下布防、自动猜拳机器人、S07/S13 UI 与地图微标、全量固定种子 Vitest 与生产构建验收），状态推进至 `review`。
