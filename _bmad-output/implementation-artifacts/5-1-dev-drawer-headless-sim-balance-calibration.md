---
baseline_commit: 67cc3c9
---

# Story 5.1: DEV 调试抽屉、`pnpm sim` 无头百局平衡模拟与 `N-1 ~ N-6` 数值定标

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 游戏设计与调优者,
I want 通过仅开发态可见的调试工具与数秒跑完百局的无头模拟 CLI 量化验证全图经济与对抗曲线,
so that 64–72 格新图下的印章清算、过路费上限、自动猜拳机器人、宝库阈值与 AI 压迫感能精准落在 25–45 回合最佳甜点。

## Acceptance Criteria

1. **DEV 专属懒加载调试抽屉（`src/ui/debug/`）**
   - **Given** 已运行的开发环境（`import.meta.env.DEV === true`）与完整对局状态
   - **When** 开发者按下 `Ctrl + Shift + D` 或在本地开发 URL 附加 `?debug=1`
   - **Then** 通过 `React.lazy` 懒加载并切换显示 `DebugDrawer`（生产构建中经 `import.meta.env.DEV` 静态剪枝 100% 剔除），完整提供：
     - **性能与渲染遥测**：实时 FPS、Pixi 纹理缓存数（`TextureAtlasCacheStats`）、活跃粒子数（`VfxLayer`）、渲染后端标识（`webgpu` / `webgl` / `unknown`），采用低频轮询（如 500ms），热路径 Ticker 零日志零高频分配；
     - **种子与指定下次骰点**：查看/覆写当前 `rngState` 种子，指定下次掷骰点数（1–6，单次生效后自动清除，不污染生产 `GameCommand` 或存档 Schema）；
     - **一键发资源 / 道具 / 遗物**：为目标玩家一键增加金币/木材/水晶、发放 12 件道具之一、发放 10 件遗物之一；
     - **场景速测工具**：一键切换 4 种天象、瞬移至任意地图节点、直触奇遇事件（`MYSTERY_CHOICE`）、直触 Lv.4 进化（`LV4_EVOLUTION`）、直触债务赎身（`DEBT_LIQUIDATION`）；
     - **JSON 快照导入导出**：一键导出当前 `GameState` 为 JSON（复制/下载），以及粘贴 JSON 快照经 Zod 校验后无损恢复对局；
     - **环形诊断日志**：展示 `logger.getRecentLogs()` 最近 100 条结构化日志，支持一键复制与清空。

2. **Node 无头百局平衡模拟 CLI（`scripts/simulate.ts` + `src/runtime/headlessSim.ts`）**
   - **Given** 纯规则引擎（`src/engine/`）、零作弊 AI 内核（`src/ai/`）与可覆写平衡配置（`src/config/balance.ts`）
   - **When** 执行 `pnpm sim --games 100 --ai 4`（支持 `--games`、`--ai`、`--seed`、`--pressure`、`--cash-goal`、`--max-turns`、`--override`、`--json` 参数）
   - **Then** 在数秒内完成百局无头对局（支持注入 `BalanceConfigOverride` / `Partial<BalanceConfig>` 调参覆盖），并输出结构化统计报告，覆盖：
     - 稳定性哨兵：总对局数、超时/死循环局数、`NaN` 数值次数、未捕获异常数、总耗时与均局耗时；
     - 回合与胜负节奏：平均/中位/P10/P90 回合数、25–45 回合占比、胜利方式分布（现金达标 vs 清场）；
     - 回港清算：单局平均有效清算次数（`stamps >= 1`）、触发 3+ 章清算对局占比、0–5 章清算分布；
     - 六大岛屿（含东海黄金半岛 `peninsula`）访问与圈地热力分布及死区检测；
     - 过路费与宝库：单步峰值过路费（全局最大 & 均局峰值）、护盾触发次数、宝库 1–5 阶达成率；
     - 自动猜拳机器人（`N-3`）：部署数、决斗数、反向次数、防乒乓截断次数、摧毁爆奖次数与平均/最大爆奖池；
     - 5 位性格 AI 与人类代理的胜率、破产率、单局平均破产 AI 数。

3. **百局无头压测与 `N-1 ~ N-6` 数值定标**
   - **Given** `pnpm sim --games 100 --ai 4`（及 `--ai 5` 压力验证）的基线与迭代模拟数据
   - **When** 对 `N-1 ~ N-6`（印章清算表、过路费单步峰值、自动猜拳机器人 `42🪙` 罚金/奖池/防乒乓、宝库 5 阶阈值、5 位 AI 起始缓冲与压迫感、远征税上限与 `15,000🪙` 胜利线）执行定量定标与回归验证
   - **Then** 连续 100 局（4 AI）及 5 AI 压测均满足：零死循环、零 `NaN` 数值、零未捕获异常；
   - **And** 标准硬核档核心指标收敛于 GDD 目标甜点：平均单局 `25–45` 回合、单局有效清算 `≥ 4` 次且 `≥ 70%` 对局触发 3+ 章清算、六大岛屿均无无人死区、单局平均 `1–3` 位 AI 破产、人类代理胜率处于健康区间（`45%–65%` 参考区间或记录差异分析），并保留完整定标报告记录。

4. **单元测试、架构红线与构建验收**
   - **Given** 新增与修改的全部代码
   - **When** 运行 `pnpm test` 与 `pnpm build`
   - **Then** 补齐 `tests/runtime/headlessSim.test.ts`（确定性种子回放、覆盖参数注入、统计字段完整、零异常/零 NaN）与 `tests/ui/debugTools.test.ts`（强制骰点种子求解、DEV 状态补丁、JSON 快照校验导入与错误处理）；
   - **And** `pnpm test`（含 `tests/engine/boundaries.test.ts` 单向依赖与零原生 Emoji 守卫）与 `pnpm build`（含生产包验证 `DebugDrawer` 已被 Tree-Shake 剔除）100% 零错误通过。

## Tasks / Subtasks

- [x] Task 1: 扩展渲染遥测接口与 DEV 状态调试支撑（AC: #1）
  - [x] Subtask 1.1: 更新 `src/renderer/layers/VfxLayer.ts` 与 `src/renderer/BoardRenderer.ts`，新增 `getActiveParticleCount()` 与 `getTelemetry(): RendererTelemetry`（FPS、纹理缓存数、活跃粒子数、渲染后端类型），并导出轻量只读模块级快照读取函数 `getLatestBoardRendererTelemetry()`，不向热路径 Ticker 添加日志或高频分配。
  - [x] Subtask 1.2: 新建 `src/ui/debug/debugHelpers.ts`（纯工具函数，零原生 Emoji、零 `ai/` 导入），实现 `findRngStateForForcedDice()`、`buildDevStatePatch()`（发资源/道具/遗物、切天气、瞬移、直触奇遇/Lv.4 进化/债务赎身）、`serializeGameStateSnapshot()` 与 `parseGameStateSnapshot()`（复用 `src/storage/schemas.ts` 校验）。
  - [x] Subtask 1.3: 更新 `src/state/gameStore.ts`，新增 `devForcedDice` 状态与 DEV 调试动作（`setDevForcedDice`、`applyDevGameState`），在 `ROLL_DICE` 派发前若有 `devForcedDice` 则先对齐 `rngState` 再执行常规 `transport.dispatch` 并自动清空 `devForcedDice`。

- [x] Task 2: 实现 DEV 专属懒加载调试抽屉并接入 `App.tsx`（AC: #1）
  - [x] Subtask 2.1: 新建 `src/ui/debug/DebugDrawer.tsx`（遵循羊皮纸/星海可读性样式、零原生 Emoji、所有数值启用 `tabular-nums`），完整实现遥测面板、种子/指定骰点、资源/道具/遗物发放、天气/瞬移/奇遇/进化/债务速测、JSON 快照导入导出及最近 100 条诊断日志浏览与一键复制。
  - [x] Subtask 2.2: 更新 `src/App.tsx`，严格在 `if (import.meta.env.DEV)` 条件块内使用 `React.lazy(() => import('./ui/debug/DebugDrawer.tsx'))` 挂载入口，监听 `Ctrl + Shift + D` 快捷键及 `?debug=1` URL 参数切换抽屉显示，并确保生产构建 100% Tree-Shake 剔除。

- [x] Task 3: 实现无头批量模拟内核与 `pnpm sim` CLI（AC: #2）
  - [x] Subtask 3.1: 新建 `src/runtime/headlessSim.ts`，基于 `createInitialGameState`、`executeCommand`、`decideAiCommand` 实现无头单局/批量模拟引擎 `runHeadlessSimulation(options)`，支持 `BalanceConfigOverride` 覆盖注入、实时 `NaN`/非法现金哨兵、步数/回合死循环保护，并完整聚合回港清算、六岛热力、峰值过路费、自动猜拳机器人（N-3）、宝库 5 阶（N-4）及各 AI/人类胜率破产率统计。
  - [x] Subtask 3.2: 新建 `scripts/simulate.ts`，解析 CLI 参数（`--games`、`--ai`、`--seed`、`--pressure`、`--cash-goal`、`--max-turns`、`--override`、`--json`），调用 `runHeadlessSimulation` 并输出清晰的中文表格化平衡报告与 GDD 指标达标判定。

- [x] Task 4: 运行百局无头压测并完成 `N-1 ~ N-6` 数值定标（AC: #3）
  - [x] Subtask 4.1: 执行 `pnpm sim --games 100 --ai 4` 与 `pnpm sim --games 50 --ai 5` 获取基线数据，诊断各项指标与 GDD 目标区间差距。
  - [x] Subtask 4.2: 依据实测数据对 `src/config/balance.ts`（`N-1 ~ N-6`）执行定量调参迭代并复跑百局压测，验证零死循环、零 `NaN`、零异常且核心平衡指标收敛于目标区间，同步核对现有单测无破坏。
  - [x] Subtask 4.3: 沉淀定标数据对比记录至 Dev Agent Record 与 `_bmad-output/implementation-artifacts/5-1-balance-calibration-report.md`。

- [x] Task 5: 补齐单元测试、全量回归与构建 Tree-Shake 验收（AC: #4）
  - [x] Subtask 5.1: 新建 `tests/runtime/headlessSim.test.ts` 与 `tests/ui/debugTools.test.ts`，覆盖确定性种子复现、覆盖参数注入、统计指标完整性、强制骰点求解、DEV 场景补丁与快照 Zod 校验。
  - [x] Subtask 5.2: 执行 `pnpm test` 与 `pnpm build`，验证全部测试 100% 通过、TypeScript 零报错，并检查 `dist/` 产物确认无 `DebugDrawer` 残留。

### Review Findings

- [x] [Review][Decision] D1: DEV「指定下次骰点 (`devForcedDice`)」在 AI 行动轮的归属范围 — 已确认 **D1-A**：仅作用于人类玩家（`actor?.isHuman === true`），AI 回合不消耗并已补单测验证 [src/state/gameStore.ts:813-843]
- [x] [Review][Patch] P1: `applyDevTriggerDebt` 错误设置 `phase: 'TURN_START_TAX_AND_WIN_CHECK'` 导致直触债务赎身弹窗后所有变现/还债/破产操作被 reducer 拒绝死锁 — 已改为 `LANDING_SETTLEMENT` 并补齐 `executeCommand` 闭环单测 [src/ui/debug/debugHelpers.ts:218]
- [x] [Review][Patch] P2: `applyDevGrantItem` 硬编码背包上限 `3 / 5`（违背 SSOT `MAX_INVENTORY_SIZE = 8` 且会静默截断玩家已有道具） — 已复用 `MAX_INVENTORY_SIZE` 并补单测 [src/ui/debug/debugHelpers.ts:75-83]
- [x] [Review][Patch] P3: `gameStore.dispatchCommand` 在命令校验前即覆写 `rngState` 并消费 `devForcedDice`，且 `startNewGame` / `hydrateSavedRun` 未清空 `devForcedDice`、`applyDevGameState` 未同步 `runConclusionRecorded` — 已全部修复并加入拒单回滚保护 [src/state/gameStore.ts:813-956]
- [x] [Review][Patch] P4: 生产包 `dist/assets/index-*.js` 仍残留 `devForcedDice` / `setDevForcedDice` / `applyDevGameState` 与 `findRngStateForForcedDice` — 已在 `gameStore.ts` 中补齐 `import.meta.env.DEV` 守卫，实测 `dist/assets/*.js` 零 DEV 符号残留 [src/state/gameStore.ts:305-312,813-956]
- [x] [Review][Patch] P5: `DebugDrawer` 与 `debugHelpers` 防范已破产/AI 玩家直触弹窗假死或被抢答、支持 `0x...` 十六进制种子解析、对齐债务提示数值、延迟释放快照下载 Blob URL 并提升抽屉层级至 `z-[60]` — 已全部修复 [src/ui/debug/debugHelpers.ts:34-54,109-234;src/ui/debug/DebugDrawer.tsx:114-141,173-184,200,480-575]
- [x] [Review][Patch] P6: `headlessSim.ts` 隔离超时/NaN/异常局对回合甜点率与均值分母的污染、补全 `hasInvalidNumbers`（负资源与 `rpsRobotPool`）、修正 `winReason` 兜底并记录 `firstRejectedCommand` — 已修复 [src/runtime/headlessSim.ts:153-190,420-565]
- [x] [Review][Patch] P7: `headlessSim.ts` 宝库 1–5 阶统计补齐累计达成率（`vaultReachedTierCounts` / `vaultReachedTierRates`，达到 `>= Lv.k` 对局占比）并在 CLI 报告与单测中清晰验证 — 已修复 [src/runtime/headlessSim.ts:498-545;scripts/simulate.ts:181-186]
- [x] [Review][Patch] P8: `scripts/simulate.ts` CLI 参数严格校验（非法数字/枚举/未知标志/`--override` 解析失败均友好报错并设 `exitCode = 1`，新增 `--help`） — 已修复并实测通过 [scripts/simulate.ts:23-163,215-238]
- [x] [Review][Patch] P9: `5-1-balance-calibration-report.md` 补充人类代理胜率（24%）与 GDD 真人参考区间（45%–65%）的定量差异分析及宝库 1–5 阶累计达成率 — 已更新 [_bmad-output/implementation-artifacts/5-1-balance-calibration-report.md]

## Dev Notes

- **现有已就绪基础设施（禁止重复造轮子）**：
  - `package.json` 已预配 `"sim": "node --experimental-strip-types scripts/simulate.ts"`。
  - `src/config/balance.ts` 已导出 `BalanceConfigOverride` 与 `resolveBalanceConfig(override)`，专为 `pnpm sim` 覆盖调参设计。
  - `src/utils/logger.ts` 已实现 `LOG_RING_CAPACITY = 100` 的 `ringBuffer` 与 `logger.getRecentLogs()` / `logger.clearLogs()`。
  - `src/renderer/TextureAtlasCache.ts` 已提供 `getStats(): TextureAtlasCacheStats`（返回 `cachedCount`、`bakeResolution`、`baseSize`、`estimatedBytes`）。
  - `src/storage/schemas.ts` 已导出 `ActiveRunRecordSchema` 与 `parseAndMigrateActiveRun`，可直接复用进行快照 JSON 校验。
  - `src/state/gameStore.ts` 已提供 `hydrateSavedRun(savedState: GameState)` 用于无损恢复整个对局快照。
- **修改现有文件要点（必须保留的既有行为）**：
  - `src/renderer/BoardRenderer.ts`：当前仅负责 7 层 Pixi 渲染与相机控制；新增遥测读取时必须零每帧对象分配、零 `logger.*`，且 `destroy()` 时清理当前活跃实例引用。
  - `src/state/gameStore.ts`：当前通过 `transport.dispatch` 与 `executeCommand` 驱动全部指令并自动持久化；新增 `devForcedDice` 仅在 `ROLL_DICE` 且 `devForcedDice !== null` 时调整 `rngState`，不得影响正常生产对局流程或破坏 `runEndSummary` 判定。
  - `src/App.tsx`：当前负责全局主题、音频、Toast 订阅与大厅/棋盘切换；接入 DEV 调试抽屉必须严格位于 `import.meta.env.DEV` 保护下，确保生产构建完全 Tree-Shake。
- **关键坑点预警**：
  - `node --experimental-strip-types` 运行 `scripts/simulate.ts` 时，所有相对路径 import 均须带显式 `.ts` 后缀（本项目 `src/` 已全量遵守 `.ts` 后缀，保持一致即可）。
  - `src/ai/agent.ts` 中的 `decideAiCommand` 接受任意 `playerId`，因此无头模拟中可以为 `'human'` 席位配置公平代理调用 `decideAiCommand`（零暗箱作弊），同时统计人类代理与 5 位性格 AI 的对局表现。
  - 注意 `VICTORY_PROMPT` 在无头模拟中的处理：当人类代理触发 `VICTORY_PROMPT` 时应派发 `RESOLVE_VICTORY_PROMPT { enterEndless: false }` 正常结案，避免进入无限无尽模式。
  - `tests/engine/boundaries.test.ts` 会扫描整个 `src/ui/` 目录禁止原生系统 Emoji（`\p{Extended_Pictographic}`）及禁止调用 `executeCommand` / `decideAiCommand` / 导入 `src/ai/`，编写 `src/ui/debug/` 时务必严格遵守！

### Project Structure Notes

- 新增文件：
  - `src/ui/debug/debugHelpers.ts`
  - `src/ui/debug/DebugDrawer.tsx`
  - `src/runtime/headlessSim.ts`
  - `scripts/simulate.ts`
  - `tests/runtime/headlessSim.test.ts`
  - `tests/ui/debugTools.test.ts`
  - `_bmad-output/implementation-artifacts/5-1-balance-calibration-report.md`
- 修改文件：
  - `src/renderer/layers/VfxLayer.ts`
  - `src/renderer/BoardRenderer.ts`
  - `src/state/gameStore.ts`
  - `src/App.tsx`
  - `src/config/balance.ts`（依据百局定标结果按需校准）

### Project Context Rules

- **物理单向依赖铁律**：`ui / renderer → state → runtime → ai → engine → config → types`；`src/ui/` 严禁直接调用 `executeCommand` 或 `decideAiCommand`；`src/engine/` 与 `src/ai/` 严禁 `Math.random()` 及浏览器全局对象。
- **DEV 调试代码隔离**：`src/ui/debug/` 必须包裹于 `if (import.meta.env.DEV)` 并经 `React.lazy` 懒加载，生产包 100% Tree-Shake 剔除。
- **零原生 Emoji 与等宽数字**：`src/ui/` 与 `src/renderer/` 严禁原生系统 Emoji；动态数值全部使用 `tabular-nums`。
- **热路径零日志、零分配**：Pixi `Ticker` 与 AI 搜索内层循环严禁调用 `logger.*` 或高频 `new` 对象。
- **确定性种子与无头压测**：所有随机测试必须传入固定种子；修改 `src/config/balance.ts` 后必须经 `pnpm sim` 百局模拟验证无死循环、无 `NaN`。

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 5.1]
- [Source: _bmad-output/game-architecture.md#内置调试与开发工具（Debug Tools）]
- [Source: _bmad-output/planning-artifacts/gdds/gdd-DaFuWen-2026-12-18/gdd.md#Open Designer Notes N-1 ~ N-6]
- [Source: _bmad-output/project-context.md]
- [Source: _bmad-output/implementation-artifacts/4-4-system-settings-surrender-onboarding-hints.md]

## Dev Agent Record

### Agent Model Used

Gemini

### Debug Log References

- `pnpm sim -- --games 100 --ai 4`（定标后）：100/100 完成，0 超时 / 0 NaN / 0 异常 / 0 拒单，均回合 `42.7`（中位 `43`，25–45 回合占比 `64%`），均有效清算 `17.84` 次/局，3+ 章清算局占比 `100%`，六岛最低外岛访问 `15.27%` / 圈地 `14.27%`，单局均破产 AI `1.01` 位，GDD 6/6 核心检查全 PASS。
- `pnpm sim -- --games 50 --ai 5`（定标后）：50/50 完成，0 超时 / 0 NaN / 0 异常 / 0 拒单，中位 `44` 回合（均 `45.1`），单局均破产 AI `1.46` 位，宝库 Lv.5 达成率 `42%`。
- `pnpm test`：28/28 测试文件、169/169 测试用例 100% 通过（含 `tests/engine/boundaries.test.ts` 依赖与零 Emoji 守卫）。
- `pnpm build`：`tsc --noEmit && vite build` 零错误通过（built in 752ms），且验证 `dist/assets/*.js` 中零 `DebugDrawer` 残留（100% Tree-Shake 剔除）。

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- 扩展 `VfxLayer` 与 `BoardRenderer` 轻量只读遥测快照（FPS、Pixi 纹理数与显存估算、活跃粒子/飘字数、WebGPU/WebGL 后端），热路径 Ticker 零日志零高频分配。
- 在 `src/engine/rng.ts` 新增 `findRngStateForForcedDice` 确定性求解器，并在 `gameStore` 支持 `devForcedDice` 与 `applyDevGameState`，不污染生产指令或存档 Schema。
- 新建 `src/ui/debug/debugHelpers.ts` 与 `src/ui/debug/DebugDrawer.tsx`，严格在 `src/App.tsx` 的 `import.meta.env.DEV` + `React.lazy` 守卫下由 `Ctrl + Shift + D` 或 `?debug=1` 呼出，覆盖遥测、种子/指定骰点、资源/道具/遗物发放、天气/瞬移/奇遇/Lv.4 进化/债务直触、JSON 快照 Zod 校验导入导出及最近 100 条诊断日志一键复制。
- 新建 `src/runtime/headlessSim.ts` 与 `scripts/simulate.ts`（`pnpm sim`），支持 `BalanceConfigOverride` 覆写与全维度经济/岛屿/机器人/AI 统计及 GDD 达标检查。
- 经两轮百局压测定标 `src/config/balance.ts` 的 `N-1`（1–5 章回港清算表）与 `N-4`（宝库 5 阶阈值与加成），并同步更新 `tests/engine/economy.test.ts`、`tests/engine/marketWeatherMystery.test.ts` 及沉淀 `5-1-balance-calibration-report.md`。
- 新建 `tests/runtime/headlessSim.test.ts` 与 `tests/ui/debugTools.test.ts` 完成单测闭环。

### File List

- `src/engine/rng.ts`
- `src/renderer/layers/VfxLayer.ts`
- `src/renderer/BoardRenderer.ts`
- `src/state/gameStore.ts`
- `src/ui/debug/debugHelpers.ts`
- `src/ui/debug/DebugDrawer.tsx`
- `src/App.tsx`
- `src/runtime/headlessSim.ts`
- `scripts/simulate.ts`
- `src/config/balance.ts`
- `tests/engine/economy.test.ts`
- `tests/engine/marketWeatherMystery.test.ts`
- `tests/runtime/headlessSim.test.ts`
- `tests/ui/debugTools.test.ts`
- `_bmad-output/implementation-artifacts/5-1-dev-drawer-headless-sim-balance-calibration.md`
- `_bmad-output/implementation-artifacts/5-1-balance-calibration-report.md`
- `_bmad-output/implementation-artifacts/sprint-status.yaml`

### Change Log

- 2026-12-23：完成 Story 5.1 规格创建与全量开发实现（DEV 懒加载调试抽屉、`pnpm sim` 无头百局平衡模拟 CLI、`N-1 ~ N-6` 数值定标与全量测试/Tree-Shake 验收），状态推进至 `review`。
- 2026-12-23：完成 Story 5.1 三层对抗性代码审查并落地 D1-A 与 P1–P9 全部修复（债务直触相位修复、背包上限 SSOT 对齐、`gameStore` DEV 守卫彻底 Tree-Shake 零残留、无头模拟哨兵与宝库累计达成率、CLI 严格校验与定标报告补充），经 `pnpm test`（28/28 文件、172/172 用例）、`pnpm build`（0 DEV 符号残留）与 `pnpm sim -- --games 100 --ai 4`（6/6 PASS）回归验收通过，状态推进至 `done`。
