---
baseline_commit: bbcbf713e53477e9ed15d60f86e04a52d3e9ff97
---

# Story 1.4: 五维资源、区域盖章回港爆发清算与领地购买/连携/限次远程升级

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 玩家,
I want 通过跨岛收集区域印章回起锚港一次性爆发清算，并购买、连携与升级领地,
So that 我能围绕“立蓝图 → 远征盖章 → 回港清算 → 扩张领地”的核心循环体验滚雪球囤积快感。

## Acceptance Criteria

1. **五维资源体系与 `ruleProfile` 对称初始化**
   - **Given** 一局按 `ruleProfile`（`solo` 或 `multiplayer-symmetric`）初始化的对局
   - **When** 调用 `createInitialGameState`
   - **Then** 维护五维资源：金币 `cash`、建材 `timber`、秘晶 `crystal`、永久遗物 `relics` 与区域印章 `stamps`（去重，上限 `5`）
   - **And** `solo` 模式下人类初始 `1,000🪙 / 3🪵 / 1💎`，AI 初始采用 `balance.aiStartingResources`（`1,150🪙 / 4🪵 / 1💎`，落在 `1,100–1,200🪙 / 4–5🪵 / 1–2💎` 区间）；`multiplayer-symmetric` 模式下全员初始资源完全一致

2. **单格基准产出公式与封顶上限（SSOT `src/engine/economy.ts`）**
   - **Given** 一块已归属、未抵押的可购领地及当前天象天气倍率
   - **When** 调用 `calculateNodeYield(state, nodeId, config)`
   - **Then** 严格按 GDD 公式计算并输出明细：
     - 相邻连携数 `synergyCount`：当前浮桥动态路网下，与该格相邻的**同属未抵押**可购领地数量
     - 单格产出倍率：`rawMul = (1 + (level - 1) × 0.48) × evolutionYieldMul × (1 + synergyCount × (0.22 + [hoard_magnet: 0.20] + [synergy_network: 0.25])) × vaultYieldMul × [expedition_dividend: 1.20]`
     - 金币产出：`Math.round(baseGoldYield × Math.min(4.2, rawMul) × weatherGoldMul)`（倍率严格封顶 **`4.2×`**）
     - 建材产出：`Math.round(Math.min(3, baseTimberYield + [terrain==='timber' && level>=3 ? 1 : 0] + [wonder ? 1 : 0]) × weatherTimberMul)`（**上限在天气倍率前生效**）
     - 秘晶产出：`Math.round(Math.min(2, baseCrystalYield + [wonder ? 1 : 0]) × weatherCrystalMul)`（奇观非秘晶地基础补 `1💎`，**上限在天气倍率前生效**）
   - **And** 在 `src/config/entities.ts` 或 `economy.ts` 中提供 4 种天象天气三资源倍率表（`clear: 1/1/1`、`crystal_tide: 1/1/2`、`bountiful: 1.4/1.4/1`、`storm_market: 1.1/1/1.2`），并同步至 `copyTemplates.ts` 动态文案（`FR30` 零漂移）

3. **区域盖章与 `0–5` 章起锚港爆发清算**
   - **Given** 领地不每回合自动发钱；玩家集齐 `0–5` 枚区域印章经过或停留起锚港 `start`
   - **When** 触发 `settleHarbor(state, playerId, config, events)`
   - **Then** 一次性清空玩家印章，按 `balance.stampSettlementTiers` 精确发放爆发清算收益：
     - `0` 章：统一低保 `60🪙`（经过与停留口径一致）
     - `1` 章：`0.35×` 全未抵押领地基准产出之和
     - `2` 章：`0.85× + 120🪙`
     - `3` 章：`1.50× + 280🪙 + 1💎`
     - `4` 章：`2.20× + 500🪙 + 2💎 + 1 随机道具`
     - `5` 章：`3.20× + 900🪙 + 3💎 + 1 随机道具 + 1 永久遗物`
   - **And** 同步累加 `cumulativeSettledGold` 并据此只升不降更新 `vaultLevel`（宝库阶梯预留完整阈值计算，Epic 2 深化全部交互）

4. **无主购地、己方 `40%` 巡视补贴与免费就地升级**
   - **Given** 玩家停留在可购地节点
   - **When** 落点为无主地或己方未抵押地
   - **Then** 踩中无主可购地：写入 `TILE_ACTION`（`['BUY', 'SKIP']`）；派发 `BUY_PROPERTY` 扣基础买价（预留 `emerald_seed` 购林海/金矿 85 折钩子），设置 `ownerId`、`level = 1` 并发射 `property:bought` 事件；现金不足返回 `err('INSUFFICIENT_CASH')`
   - **And** 踩中己方未抵押地：自动先发放该地**基准金币产出 `40%`** 的巡视补贴（`Math.round(yield.gold × 0.40)`，发射 `inspection:paid` 事件）；若 `level < 3`（或后续 `level < 4`），写入 `TILE_ACTION`（`['FREE_UPGRADE', 'SKIP']`），就地升级**不消耗** `remoteUpgradeUsedThisTurn`

5. **严格限次远程升级（每回合限 `1` 次）与成本校验**
   - **Given** 玩家在己方回合 `PRE_ROLL_ACTION` 或 `POST_ROLL_ACTION`（无挂起 `pendingInteraction`）
   - **When** 派发 `UPGRADE_PROPERTY`（`isRemote: true`）
   - **Then** 严格校验 `remoteUpgradeUsedThisTurn === false`（已用则返回 `err('REMOTE_UPGRADE_EXHAUSTED')`）
   - **And** 升级成本严格按 `balance.upgradeCost` 计算（持有 `titan_wrench` 全体 8 折，四舍五入）：
     - `Lv.1 → 2`：`Math.round(basePrice × 0.95)` 金币 + `3🪵`
     - `Lv.2 → 3`：`Math.round(basePrice × 1.45)` 金币 + `5🪵` + `1💎`
     -（预留 `Lv.3 → 4` 成本计算函数 `calculateUpgradeCost` 供 Epic 2 `LV4_EVOLUTION` 共用 `remoteUpgradeUsedThisTurn`）
   - **And** 金币/建材/秘晶任一不足时返回对应 `Result` 错误码（`INSUFFICIENT_CASH` / `INSUFFICIENT_TIMBER` / `INSUFFICIENT_CRYSTAL`），**绝不抛业务异常**，状态保持不变
   - **And** 远程升级成功后置 `remoteUpgradeUsedThisTurn = true`，发射 `property:upgraded` 事件；己方回合切换时由 `END_TURN` 重置为 `false`

6. **确定性单测与零越界验证**
   - **Given** `tests/engine/economy.test.ts`
   - **When** 运行 `pnpm test && pnpm build`
   - **Then** 覆盖：单机 vs 对称初始资源、`0–5` 章全档回港清算（含 3–5 章道具与遗物发放）、单格金币倍率 `4.2×` 封顶、建材 `3`/秘晶 `2` 上限**先于天气倍率生效**、无主购地与资金不足拒绝、己方 `40%` 巡视补贴与就地升级不耗远程额度、远程升级限 `1` 次与 `titan_wrench` 8 折与材料不足 `Result` 错误码，以及 `boundaries.test.ts` 零越界通过

## Tasks / Subtasks

- [x] Task 1: 建立纯经济计算引擎 `src/engine/economy.ts` (AC: #2, #3, #4, #5)
  - [x] 1.1 定义 `WEATHER_MULTIPLIERS`（4 种天象三资源倍率 SSOT）并导出 `getWeatherMultipliers(weather)`
  - [x] 1.2 实现 `countAdjacentSameOwner(state, nodeId, config)`（基于动态路网 `getNeighbors`）
  - [x] 1.3 实现 `calculateNodeYield(state, nodeId, config)`（严格落实 `4.2×` 金币倍率上限与建材/秘晶上限先于天气倍率）
  - [x] 1.4 实现 `calculateUpgradeCost(basePrice, currentLevel, player, config)`（`Lv.1→2` / `Lv.2→3` / `Lv.3→4` 及 `titan_wrench` 8 折、`island_sovereignty` 免 Lv.4 秘晶）
  - [x] 1.5 实现 `computeVaultLevel(cumulativeSettledGold, config)` 与 `calculateInspectionSubsidy(state, nodeId, config)`

- [x] Task 2: 接入完整 `0–5` 章回港清算、购地、巡视补贴与远程升级指令 (AC: #1, #3, #4, #5)
  - [x] 2.1 在 `src/engine/events.ts` 补充 `property:bought`、`property:upgraded`、`inspection:paid`、`vault:promoted` 事件（并扩展 `harbor:settled` 可选字段 `timberEarned` / `newVaultLevel`）
  - [x] 2.2 在 `src/engine/commands.ts` 补充 `BUY_PROPERTY`、`UPGRADE_PROPERTY`（`nodeId`, `isRemote`）指令
  - [x] 2.3 在 `src/engine/settlement.ts` 将 `settleHarborBasic` 升级为完整 `settleHarbor`（计算全未抵押领地基准产出之和、`0–5` 章倍率与额外金/晶/道具/遗物、宝库晋升）；在可购地落点接入无主 `['BUY', 'SKIP']` 与己方未抵押地自动 `40%` 巡视补贴 + `['FREE_UPGRADE', 'SKIP']`
  - [x] 2.4 在 `src/engine/reducer.ts` 实现 `BUY_PROPERTY` 与 `UPGRADE_PROPERTY`（严格校验阶段、归属、未抵押、`level < 3`、远程额度与金/木/晶余额，返回精确 `Result` 错误码）

- [x] Task 3: 补充 `src/config/copyTemplates.ts` 动态模板并编写单测 (AC: #6)
  - [x] 3.1 在 `src/config/copyTemplates.ts` 增补回港清算与领地升级零漂移格式化模板
  - [x] 3.2 创建 `tests/engine/economy.test.ts` 完整覆盖 AC #1–#6 全部数值与边界
  - [x] 3.3 运行 `pnpm test && pnpm build`，确认全绿

## Dev Notes

- **天气与上限取整顺序（来自 `implementation-readiness-report` 确认）**：`Math.round(Math.min(cap, base + bonus) * weatherMul)` —— **上限必须在乘以天气倍率之前生效**，例如 `timber` 基础 `1` + Lv.3 `+1` + 奇观 `+1` = `3`，乘以 `bountiful` `1.4×` 后为 `Math.round(3 * 1.4) = 4`。
- **己方未抵押地才计入连携与回港产出**：`mortgaged: true` 的领地不产生回港清算收益，也不为相邻己方地提供连携加成。
- **范围控制**：本 Story `UPGRADE_PROPERTY` 先支持 `Lv.1 → 2` 与 `Lv.2 → 3`（`Lv.3 → 4` 双分支进化留待 Story 2.3），但成本计算函数提前支持 Lv.4 并在 `remoteUpgradeUsedThisTurn` 上共用额度。
- **纯度红线**：`src/engine/economy.ts` 必须 100% 通过 `tests/engine/boundaries.test.ts`。

### Project Structure Notes

- 新建：`src/engine/economy.ts`、`tests/engine/economy.test.ts`
- 更新：`src/engine/events.ts`、`src/engine/commands.ts`、`src/engine/settlement.ts`、`src/engine/reducer.ts`、`src/config/copyTemplates.ts`

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 1.4]
- [Source: _bmad-output/planning-artifacts/gdds/gdd-DaFuWen-2026-12-18/gdd.md#Economy and Resources]
- [Source: _bmad-output/planning-artifacts/implementation-readiness-report-2026-12-18.md#GDD Completeness Assessment]

## Dev Agent Record

### Agent Model Used

Gemini Helium (Medium)

### Debug Log References

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- 完成 [economy.ts](file:///e:/Code/Other/DaFuWen/src/engine/economy.ts)（4 种天象三资源倍率、动态路网连携、`4.2×` 金币倍率上限与建材/秘晶上限先于天气倍率、升级成本与折扣、5 阶宝库晋升与 `40%` 巡视补贴）。
- 完成 `0–5` 章完整 `settleHarbor`、购地 `BUY_PROPERTY`、己方 `40%` 巡视补贴与限次 `UPGRADE_PROPERTY`（就地升级不耗远程额度，远程升级严格限 `1` 次）。
- `pnpm test`：7 个测试文件共 33 条用例一次全绿（`787ms`）；`pnpm build` 零错误通过（`439ms`）。

### File List

- `src/engine/economy.ts`（新建）
- `src/engine/events.ts`（修改）
- `src/engine/commands.ts`（修改）
- `src/engine/settlement.ts`（修改）
- `src/engine/reducer.ts`（修改）
- `src/config/copyTemplates.ts`（修改）
- `tests/engine/economy.test.ts`（新建）
- `_bmad-output/implementation-artifacts/sprint-status.yaml`（修改：状态同步）

### Change Log

- 2026-12-19: 完成 Story 1.4 五维资源、0–5 章爆发清算、购地/连携/40% 巡视补贴与限次远程升级实现及验证，状态更新为 `review`。
- 2026-12-19: 完成 3 路并行对抗式代码审查并直接应用修复（`calculateBuyPrice` 强类型 `TerrainId`、`calculateUpgradeCost` 单次取整、`harbor:settled.timberEarned` 必填、防零步原地起锚港自结算、负累计防钳制、`copyTemplates.ts` 天象天气动态模板、补齐 0–5 全档/秘晶上限/抵押/错误码/`END_TURN` 重置单测），复测全绿（33/33），状态更新为 `done`。
