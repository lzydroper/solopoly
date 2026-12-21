---
baseline_commit: bbcbf713e53477e9ed15d60f86e04a52d3e9ff97
---

# Story 1.5: 收敛加法过路费、无反制亲身强买、远征税与挂起恢复式债务赎身

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 玩家,
I want 在可控不秒杀的高压过路费与野外远征税下经营领地、对敌地发起干脆的亲身强买，并在现金不足时自主抉择变卖与抵押保住核心要塞,
So that 中后期既有生死存亡的战略压迫感，又能通过精细资产管理死里逃生并反击破局。

## Acceptance Criteria

1. **收敛式加法过路费与双档危机倍率（`src/engine/economy.ts`）**
   - **Given** 一块已归属敌方且未抵押的可购领地
   - **When** 调用 `calculateNodeToll(state, nodeId, config)`
   - **Then** 严格按 GDD 公式计算并输出拆解：
     - `基础过路费 × 等级系数[1.0, 1.8, 2.9, 4.2] × (1 + 加法修正池) × 危机倍率`
     - 加法修正池包含：Lv.4 要塞 `+0.55` / 奇观 `+0.25`、相邻同属连携数 `× 0.20`、咽喉 `+0.20`、相邻同属要塞数 `× 0.20`、原主持有 `lord_tax_seal` `+0.20`
     - 危机倍率：`standard` R13 起每 5 回合 `+15%` 封顶 **`1.75×`**；`relaxed` R17 起每 6 回合 `+10%` 封顶 **`1.30×`**
     - 支付方持有 `iron_defense` 天赋时最终先 `-20%`
   - **And** 若过路费 `≥ 300🪙` 且人类持有 `shieldStacks > 0`，挂起 `SHIELD_CHOICE` 由玩家自选是否消耗 `1` 层护盾抵消 `50%`（单次最高减免 **`600🪙`**）；AI 在 `≥ 350🪙` 自动启用护盾

2. **回合初野外远征税与免税条件**
   - **Given** 新回合开始切入某存活玩家
   - **When** 计算并征收野外远征税 `calculateExpeditionTax(state, playerId, config)`
   - **Then** 标准硬核：`Math.min(142, Math.min(10, turn)² + 42)`（R1=43，R10+=142）；舒缓囤积：`Math.round(standard × 0.5)`（封顶 `71🪙`）
   - **And** 若玩家当前停留在**己方领地**或**起锚港 `start`**，远征税完全免除为 **`0`**

3. **无反制亲身恶意强买与 `100%` 金币赔偿**
   - **Given** 玩家亲身踩中敌方领地并支付过路费存活
   - **When** 落点结算完成且满足存活条件
   - **Then** 写入 `TILE_ACTION`（`['HOSTILE_BUYOUT', 'SKIP']`）；派发 `HOSTILE_BUYOUT` 严格按公式扣费并立即转移归属（**无原主加价反制弹窗**）：
     - 金币 = `Math.round(basePrice × (2.6 + level × 1.45)) + (level === 4 ? 1900 : 0)`
     - 秘晶 = `[0, 1, 3, 6][level - 1]`
     - 若持有 `buyout_coupon`（强买折价券），金币 `× 0.65` 且秘晶 `-2`（最小 `0`），成功后消耗 1 张券
   - **And** 原主获得 **`100%` 金币赔偿**（不含秘晶），发射 `property:boughtOut` 事件

4. **主动抵押赎回与挂起恢复式债务赎身（`N1` 模式）**
   - **Given** 玩家主动抵押/赎回，或在交租/远征税/险地罚金（或预留 `AFTER_ROBOT_DUEL`）时现金不足
   - **When** 触发抵押、赎回或债务挂起
   - **Then** 主动抵押返还 `Math.round((basePrice × (1 + (level - 1) × 0.65) + (level === 4 ? 450 : 0)) × 0.58)`，主动赎回需 `Math.round(mortgageValue × 1.12)`；提供 `MORTGAGE_PROPERTY` / `REDEEM_PROPERTY` 指令
   - **And** 人类现金不足偿债时引擎不抛异常也不阻塞异步回调，写入 `pendingInteraction: DEBT_LIQUIDATION`（含 `creditorId`、`amountDue`、`resumeStep`：`AFTER_TOLL_BUYOUT | AFTER_EXPEDITION_TAX | AFTER_HAZARD | AFTER_ROBOT_DUEL`）
   - **And** 提交原子指令 `RESOLVE_DEBT`（自由组合抛售 `sellTimber`/`sellCrystal` 按当前黑市价且不受常规限售 + 勾选 `mortgageNodeIds`）；若凑足则立即偿债并按 `resumeStep` 原位恢复后续流程（如强买判定或回合开始）；若全资产变卖仍不足则允许 `declareBankrupt: true` 宣告破产，致死债主获 **`500🪙`** 赏金（无个人债主直接破产），破产者全部领地归零变无主，发射 `player:bankrupt` 事件
   - **And** AI 现金不足时按价值由低到高自动变现求生，仍不足则宣告破产

5. **确定性单测与零越界验证**
   - **Given** `tests/engine/tollAndDebt.test.ts`
   - **When** 运行 `pnpm test && pnpm build`
   - **Then** 覆盖：加法过路费与 `1.75×`/`1.30×` 封顶、护盾 `300🪙` 提示与 `600🪙` 减免上限、远征税免税条件、无反制亲身强买与 100% 赔偿、主动抵押/赎回、债务挂起后 `RESOLVE_DEBT` 原位恢复 `AFTER_TOLL_BUYOUT` / `AFTER_EXPEDITION_TAX` / `AFTER_HAZARD` 及 `AFTER_ROBOT_DUEL` 结构兼容、破产清地归零与 `500🪙` 击杀赏金，以及 `boundaries.test.ts` 零越界通过

## Tasks / Subtasks

- [x] Task 1: 在 `src/engine/economy.ts` 扩展过路费、远征税、强买与抵押计算 (AC: #1, #2, #3, #4)
  - [x] 1.1 实现 `calculateNodeToll(state, nodeId, payerId, config)`（加法修正池 + 双档危机倍率 + `iron_defense` `-20%`）
  - [x] 1.2 实现 `calculateExpeditionTax(state, playerId, config)`（双档公式 + 己方地/起锚港免税）
  - [x] 1.3 实现 `calculateBuyoutCost(node, player, config)`（基础公式 + `Lv.4` 附加 `1,900` + `buyout_coupon` 65 折/秘晶 `-2`）
  - [x] 1.4 实现 `calculateMortgageValue(basePrice, level, config)` 与 `calculateRedeemCost(basePrice, level, config)`

- [x] Task 2: 接入命令、事件与挂起恢复式债务管线 (AC: #1, #2, #3, #4)
  - [x] 2.1 在 `src/engine/state.ts` 补齐 `marketPrices`（初始建材 `45` / 秘晶 `92`，供 Story 1.5 债务变卖与 Story 2.1 黑市波动复用）
  - [x] 2.2 在 `src/engine/commands.ts` 新增 `RESOLVE_SHIELD_CHOICE`、`HOSTILE_BUYOUT`、`MORTGAGE_PROPERTY`、`REDEEM_PROPERTY`、`RESOLVE_DEBT`
  - [x] 2.3 在 `src/engine/events.ts` 新增 `toll:paid`、`tax:collected`、`property:boughtOut`、`property:mortgaged`、`property:redeemed`、`debt:triggered`、`debt:resolved`、`player:bankrupt`
  - [x] 2.4 在 `src/engine/settlement.ts` 与 `src/engine/reducer.ts` 完整实现：敌地交租/护盾挂起/债务挂起恢复、回合初远征税扣缴/债务挂起恢复、无反制亲身强买、主动抵押/赎回、AI 自动变现求生与破产清地归零

- [x] Task 3: 编写确定性单测并验收构建 (AC: #5)
  - [x] 3.1 创建 `tests/engine/tollAndDebt.test.ts` 覆盖 AC #1–#5 全部边界
  - [x] 3.2 运行 `pnpm test && pnpm build`，确认全部测试（含 `boundaries.test.ts`）与构建全绿

## Dev Notes

- **绝无原主加价反制弹窗**：强买付清即成交，原主获 `100%` 金币赔偿。
- **挂起恢复契约**：严禁使用 `await openModal()`；债务挂起必须写入可序列化 `state.pendingInteraction`（含 `resumeStep`），`AFTER_ROBOT_DUEL` 保留供 Story 2.2 接入。
- **不破坏既有测试**：`END_TURN` 切换至下一玩家时，若新玩家无远征税或现金充足则直接进入 `PRE_ROLL_ACTION`（与现有 Story 1.3/1.4 测试期望完全兼容）。

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 1.5]
- [Source: _bmad-output/game-architecture.md#N1 挂起恢复式结算管线]
- [Source: _bmad-output/project-context.md]

## Dev Agent Record

### Agent Model Used

Gemini Helium (Medium)

### Debug Log References

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- 完成 [economy.ts](file:///e:/Code/Other/DaFuWen/src/engine/economy.ts) 加法过路费、双档危机倍率（`1.75×`/`1.30×`）、远征税（己方地/起锚港免除）、强买价（含 `buyout_coupon`）与抵押/赎回公式。
- 完成 [settlement.ts](file:///e:/Code/Other/DaFuWen/src/engine/settlement.ts) 与 [reducer.ts](file:///e:/Code/Other/DaFuWen/src/engine/reducer.ts) 挂起恢复式债务赎身（`N1`：`AFTER_TOLL_BUYOUT | AFTER_EXPEDITION_TAX | AFTER_HAZARD | AFTER_ROBOT_DUEL`）、护盾选择、无反制亲身强买（100% 金币赔偿）、AI 自动变现求生与破产清地归零 + `500🪙` 击杀赏金。
- `pnpm test`：8 个测试文件共 37 条用例一次全绿（`1.03s`）；`pnpm build` 零错误通过（`513ms`）。

### File List

- `src/engine/economy.ts`（修改）
- `src/engine/state.ts`（修改：新增 `marketPrices`）
- `src/engine/commands.ts`（修改）
- `src/engine/events.ts`（修改）
- `src/engine/settlement.ts`（修改）
- `src/engine/reducer.ts`（修改）
- `tests/engine/tollAndDebt.test.ts`（新建）
- `_bmad-output/implementation-artifacts/sprint-status.yaml`（修改：状态同步）

### Change Log

- 2026-12-19: 完成 Story 1.5 加法过路费、远征税、无反制强买、挂起恢复债务赎身与破产清算实现及测试验证，状态更新为 `review`。
