---
baseline_commit: ea4be5e91b9e696b4ca94ee0263d5ceb18d461b5
---

# Story 4.3: 局内/局外统一收藏图鉴与四大生涯最高纪录（S15）

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 喜欢收集与囤积的玩家,
I want 在大厅和对局中随时翻阅全量道具、遗物、奇遇与奇观的图鉴解锁进度及个人生涯纪录,
so that 跨局游玩拥有持久的收集正反馈，同时局内也能随时查阅道具克制与遗物来源。

## Acceptance Criteria

1. **局内/局外统一入口、非中断打开与 5 大选项卡 + 总收集进度条（`S15`）**
   - **Given** `src/ui/compendium/CompendiumModal.tsx`（`S15 compendium-record-modal`）、`LobbyView.tsx`、`PlayableBoardView.tsx` 与 `CameraControlRail.tsx`
   - **When** 玩家从大厅顶栏或局内右侧镜头条（`S06`，含移动端折叠入口未读红点）打开收藏图鉴（局内顶栏已精简移除重复入口）
   - **Then** 局内打开图鉴严格单层互斥（自动收起其他抽屉/浮层/设置，存在人类待决交互时仅折叠不丢弃），绝不中断或丢失当前回合状态与 `pendingInteraction`，支持点击遮罩或按 `Esc` 关闭；
   - **And** 面板顶部提供总收集进度条（已解锁数 / 总条目数与完成百分比，`tabular-nums`）与 5 大选项卡：`道具`（SSOT 全量探索战术道具，含自动猜拳机器人与远程敕建卷共 13 件）/ `遗物`（10 件）/ `奇遇`（12 项）/ `Lv.4 奇观`（2 分支）/ `生涯战绩`。

2. **SSOT 动态绑定条目详情、已解锁/未解锁双态呈现与「新收录」徽标**
   - **Given** `src/storage/compendium.ts` 与 `ITEM_DEFINITIONS` / `RELIC_DEFINITIONS` / `MYSTERY_EVENTS` / `BalanceConfig`
   - **When** 玩家浏览任意收集选项卡
   - **Then** 已解锁条目以象牙云雾卡底（`surface-cloud`）展示彩色手绘矢量图标（`AtlasIcon`）、直接绑定 SSOT 配置的动态效果与数值详情（含道具黑市价、奇遇双选项说明、Lv.4 要塞/奇观过路费加成与进化造价）及获取途径；
   - **And** 首次查阅新解锁条目时展示「新收录」徽标，并在查阅后持久化清除对应条目的 `unseenIds`（下次打开不再重复提示）；
   - **And** 未解锁条目以次羊皮纸卡底（`surface-parchment-alt`）展示羊皮纸剪影图标与清晰的获取途径线索，不泄露隐藏数值细节。

3. **局内实时发现与终局战绩自动持久化及四大生涯最高纪录（`dafuwen:v1:meta-compendium`）**
   - **Given** `src/storage/compendium.ts`、`src/state/gameStore.ts` 与 `gamePersistence`
   - **When** 人类玩家在局内首次获得/触发/使用道具、遗物、奇遇事件或建成 Lv.4 奇观，刷新最高净现金或回港单次清算额，或完成对局（胜利、进入无尽胜利、破产战败、AI 达标战败或主动认输）
   - **Then** 变更立即去重合并并持久化写入 `dafuwen:v1:meta-compendium`（同时刷新局内/大厅图鉴未读徽标计数）；
   - **And** 生涯战绩页在首局零纪录前展示友好引导文「尚待书写首份航海纪录」，有纪录后以 2×2 精装铭牌（`tabular-nums`）展示四大最高纪录：最高现金储备、单次最高清算额、最速清场回合数、总胜局数（附累计完赛局数）。

4. **「清空本地战绩」800ms 长按防误触与全量测试/构建验收**
   - **Given** `AtlasButton`（`variant="danger"` + `holdToConfirmMs={IRREVERSIBLE_HOLD_MS}`）与 `tests/storage/compendium.test.ts`
   - **When** 玩家在生涯战绩页操作「清空本地战绩」按钮，以及运行全量测试与构建
   - **Then** 「清空本地战绩」严格启用 `800ms` 长按自左向右填充防误触（单点不触发），长按满 `800ms` 后调用 `gamePersistence.resetMetaCompendium()` 重置图鉴与生涯纪录并弹出非阻塞确认提示；
   - **And** 遵循零原生系统 Emoji、`≥ 44×44px` 触控热区、`tabular-nums`、`safe-pad-*` 与单向依赖边界，`tests/storage/compendium.test.ts`、`pnpm test` 与 `pnpm build` 100% 零错误通过。

## Tasks / Subtasks

- [x] Task 1: 构建收藏图鉴 SSOT 目录与实时发现/战绩纯逻辑模块（AC: #2, #3）
  - [x] Subtask 1.1: 新建 `src/storage/compendium.ts`，定义 5 大选项卡元数据、基于 `ITEM_IDS`/`ITEM_DEFINITIONS`/`ALL_RELIC_IDS`/`RELIC_DEFINITIONS`/`MYSTERY_EVENT_IDS`/`MYSTERY_EVENTS`/`BalanceConfig` 的零漂移 SSOT 图鉴目录构建器（含手绘图标 ID、动态数值文案、未解锁获取线索与总条目统计）。
  - [x] Subtask 1.2: 在 `src/storage/compendium.ts` 实现纯函数 `extractCompendiumProgress(current, prevState, nextState, events, now)`、`recordRunConclusion(current, outcome, now)` 与 `markCompendiumEntriesSeen(current, seenKeys, now)`，完整覆盖道具/遗物/奇遇/Lv.4 进化去重收录、`unseenIds` 管理、最高现金/单次最高清算实时刷新、胜负/清场最速回合/主动认输战绩累加及防重复计数。

- [x] Task 2: 接线 `gameStore.ts` 局内实时收录、终局战绩落盘与未读计数（AC: #3）
  - [x] Subtask 2.1: 更新 `src/state/gameStore.ts`：新增 `compendiumUnseenCount` 状态、`syncCompendiumFromPersistence()` 与 `recordSurrenderConclusion()` 动作，并在 `transport.setHandler` 指令执行后自动调用 `extractCompendiumProgress` 与 `gamePersistence.saveMetaCompendium` 实时落盘（处理胜利、`game:endlessEntered`、破产与 AI 达标，且每局终局胜负仅计入一次避免重复累加）。

- [x] Task 3: 实现统一 `S15` 收藏图鉴与生涯战绩弹窗组件（AC: #1, #2, #3, #4）
  - [x] Subtask 3.1: 新建 `src/ui/compendium/CompendiumModal.tsx`：实现顶部总收集进度条、5 大选项卡（含各标签未读提示点）、已解锁彩色矢量详解卡（含「新收录」徽标与首次查阅自动清除持久化）、未解锁羊皮纸剪影 + 获取线索卡、生涯战绩 2×2 精装铭牌（零纪录前展示友好引导文），以及启用 `800ms` 长按填充防误触的「清空本地战绩」`AtlasButton`（`variant="danger"`）。

- [x] Task 4: 接线大厅（`S01`）、局内顶栏与右侧镜头条（`S06`）统一入口（AC: #1, #3）
  - [x] Subtask 4.1: 更新 `src/ui/lobby/LobbyView.tsx`，用统一 `<CompendiumModal />` 替换临时图鉴预览弹窗，并在顶栏「收藏图鉴」按钮展示未读红点。
  - [x] Subtask 4.2: 更新 `src/ui/PlayableBoardView.tsx` 与 `src/ui/hud/CameraControlRail.tsx`：移除临时 `compendiumNotice` 占位条，接入统一 `<CompendiumModal />`；局内统一通过右侧镜头条 `S06` 入口（含桌面与移动端折叠红点提示）打开图鉴（顶栏精简不放重复入口），确保单层互斥、不中断当前回合状态且支持 `Esc` 关闭。

- [x] Task 5: 编写图鉴与生涯战绩单元测试并完成全量回归与构建验收（AC: #4）
  - [x] Subtask 5.1: 新建 `tests/storage/compendium.test.ts`，覆盖 SSOT 目录完整性（13 道具含自动猜拳机器人、10 遗物、12 奇遇、2 Lv.4 分支）、局内事件/状态发现去重与 `unseenIds` 清除、最高现金与单次清算刷新、胜负/最速清场/无尽切换/主动认输战绩统计与防重复计数、清空重置闭环。
  - [x] Subtask 5.2: 运行 `pnpm test`（含 `tests/engine/boundaries.test.ts` 与 `tests/ui/hudPolicies.test.ts`）与 `pnpm build` 验证 100% 零错误通过。

### Review Findings

- [x] [Review][Decision] D1 局内顶栏图鉴入口去留 — 已确认采用优化后的单入口方案（D1-A：保留大厅顶栏 + 局内右侧镜头条 `S06`，移动端折叠态补齐未读红点），并同步 AC #1 / Task 4.2 文档。
- [x] [Review][Decision] D2 主动认输 UI 接线边界 — 已确认采用 D2-A：保留 `recordSurrenderConclusion()` 供 Story 4.4 挂载 S16 认输按钮，本 Story 保持纯逻辑与持久化闭环。
- [x] [Review][Patch] P1 修复 `CompendiumModal` 因内联回调重渲染被强行重置回道具页并提前清掉「新收录」徽标 [`src/ui/compendium/CompendiumModal.tsx:50-86`, `src/ui/PlayableBoardView.tsx:1161`, `src/ui/lobby/LobbyView.tsx:469`]
- [x] [Review][Patch] P2 修复 AI 达标触发 `VICTORY_PROMPT` 后人类进入无尽模式被错记为人类胜局并补单测 [`src/storage/compendium.ts:470-496`, `tests/storage/compendium.test.ts`]
- [x] [Review][Patch] P3 修复焦点落在按钮/选项卡上时局内 `Esc` 关闭图鉴失效 [`src/ui/PlayableBoardView.tsx:240-260`]
- [x] [Review][Patch] P4 修复 `EstatesDrawer` 在早退 `if (!human) return null` 之后调用 `useMemo` 违反 Rules of Hooks [`src/ui/drawers/EstatesDrawer.tsx:76-106`]
- [x] [Review][Patch] P5 补齐单层互斥与快捷键屏蔽（图鉴/设置开启屏蔽 `f/m/+/-/1-4`、`pendingInstanceKey` 变更自动关闭图鉴、折叠按钮补 `!compendiumOpen`） [`src/ui/PlayableBoardView.tsx:253-270, 413-423, 1290`]
- [x] [Review][Patch] P6 修复多 AI 存活时人类破产漏计完赛局数及无 AI 时 `allAisBankrupt` 虚真问题并补单测 [`src/storage/compendium.ts:498-534`, `src/state/gameStore.ts:590-597`, `tests/storage/compendium.test.ts`]
- [x] [Review][Patch] P7 在 `gameStore.ts` 为 `meta-compendium` 引入模块级缓存避免指令热路径重复同步 `localStorage` + `Zod` 解析 [`src/state/gameStore.ts:130-141, 270-275, 627-652`]
- [x] [Review][Patch] P8 绑定 `FORTRESS_YIELD_MULTIPLIER` / `WONDER_YIELD_MULTIPLIER` 至 Lv.4 图鉴动态文案并对 `computeCompendiumTotals` 去重防御 [`src/storage/compendium.ts:196-283`, `src/ui/compendium/CompendiumModal.tsx:136-159`]
- [x] [Review][Patch] P9 恢复 `EstatesDrawer` / `SelectedNodeCard` 交互按钮为 `min-h-[44px]` 并补齐移动端 `CameraControlRail` 折叠态未读红点 [`src/ui/drawers/EstatesDrawer.tsx:218,234`, `src/ui/hud/SelectedNodeCard.tsx:275,286,298`, `src/ui/hud/CameraControlRail.tsx:124-147`]
- [x] [Review][Defer] F1 `PlayableBoardView.tsx` 体积过大及 `estateMapMode` 复用 `debtDisposalOverlay` 命名重构 [`src/ui/PlayableBoardView.tsx:465-485`] — deferred, pre-existing
- [x] [Review][Defer] F2 `AtlasIconId` 类型下沉至 `src/types/` 以进一步净化分层 [`src/storage/compendium.ts:1`] — deferred, pre-existing

## Dev Notes

- **现有持久化契约（已于 Story 4.1 就绪，无需修改 schema 版本）**：
  - `src/storage/schemas.ts` 已定义 `MetaCompendiumRecord`（`unlockedItems`, `unlockedRelics`, `unlockedMysteries`, `unlockedEvolutions`, `unseenIds`, `career: { highestCash, highestSingleSettlement, fastestEliminationTurns, totalWins, totalGamesPlayed }`）。
  - `src/storage/persistence.ts` 已实现 `loadMetaCompendium()`, `saveMetaCompendium(record)`, `resetMetaCompendium()`，并自带损坏归档恢复与内存降级保护。
- **SSOT 数量事实（避免硬编码偏差）**：
  - 当前 `src/types/ids.ts` 中 `ITEM_IDS` 为 **13 件**（含 `rps_robot`「自动猜拳机器人」与 `evolution_blueprint`「远程敕建卷」），`ALL_RELIC_IDS` 为 **10 件**，`MYSTERY_EVENT_IDS` 为 **12 项**，`EvolutionBranch` 为 **2 分支**（`fortress` / `wonder`），总计 **37 项**。所有总数与详情必须直接从 SSOT 导出动态计算，严禁硬编码数字。
- **现有被修改文件现状与保留约束**：
  - `src/state/gameStore.ts`：当前仅负责 `active-run` 存盘与清理；接入 `meta-compendium` 实时更新时，必须确保读/写轻量化且不阻塞回放，在单局内通过模块级 `runConclusionRecorded` 标记避免「先触发 `VICTORY_PROMPT` 转入无尽模式、后续又破产/认输」时重复增加 `totalWins` / `totalGamesPlayed`。
  - `src/ui/lobby/LobbyView.tsx`：当前内联了临时 `S15` 预览弹窗（L471–L558）；替换为 `<CompendiumModal />` 后保持单层互斥与 `Esc` 关闭行为。
  - `src/ui/PlayableBoardView.tsx`：当前使用 `compendiumNotice` 渲染预告轻提示并在 `resolveEscapeAction` 中传递 `hasCompendiumNotice: compendiumNotice`。将 `compendiumNotice` 升级为 `compendiumOpen` 渲染 `<CompendiumModal />`，保留 `resolveEscapeAction` 的 `hasCompendiumNotice` 接口字段以保持 `tests/ui/hudPolicies.test.ts` 100% 兼容。
  - `src/ui/hud/CameraControlRail.tsx`：保留全部现有镜头按钮与移动端折叠逻辑，仅增加可选的 `hasUnseenCompendium?: boolean` 红点提示。
- **架构与 UX 红线**：
  - 严禁在 `src/ui/` 或 `src/renderer/` 中使用任何原生系统 Emoji（`tests/engine/boundaries.test.ts` 强制拦截），所有图标一律通过 `AtlasIcon` 渲染。
  - 所有数字（进度、价格、战绩）使用 `tabular-nums` / `font-numeric-badge` / `font-numeric-hud` 并显式调用 `.toLocaleString('en-US')`。
  - 弹窗使用 `safe-pad-*` 与 `max-h-[90dvh]` 防横屏/刘海裁切，可点击控件保持 `min-h-[44px]`（顶栏紧凑按钮沿用 Story 4.2 D1-B 约定）。
  - 「清空本地战绩」必须使用 `<AtlasButton variant="danger" holdToConfirmMs={IRREVERSIBLE_HOLD_MS} ...>`（800ms 长按填充）。

### Project Structure Notes

- 新增文件：
  - `src/storage/compendium.ts`
  - `src/ui/compendium/CompendiumModal.tsx`
  - `tests/storage/compendium.test.ts`
- 修改文件：
  - `src/state/gameStore.ts`
  - `src/ui/lobby/LobbyView.tsx`
  - `src/ui/PlayableBoardView.tsx`
  - `src/ui/hud/CameraControlRail.tsx`

### Project Context Rules

- 遵循单向依赖边界：`ui → state → storage → config / engine / types`，`src/ui/` 严禁直接调用 `executeCommand` 或 import `src/ai/`。
- 严格遵循三键隔离（`dafuwen:v1:active-run` / `dafuwen:v1:meta-compendium` / `dafuwen:v1:settings`），清空战绩仅重置 `meta-compendium`，绝不影响 `active-run` 或 `settings`。

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 4.3]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-DaFuWen-2026-12-18/EXPERIENCE.md#S15]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-DaFuWen-2026-12-18/DESIGN.md#compendium-record-modal]
- [Source: _bmad-output/implementation-artifacts/4-2-parchment-lobby-custom-new-game.md]

## Dev Agent Record

### Agent Model Used

Gemini

### Debug Log References

- `pnpm test`（Review 修复后全量回归）：25/25 测试文件、158/158 测试用例全部通过（含 `tests/storage/compendium.test.ts` 8 项单测及 `tests/engine/boundaries.test.ts` 零 Emoji 与单向依赖守卫）。
- `pnpm build`（Review 修复后构建）：`tsc --noEmit && vite build` 零错误通过（built in 751ms）。

### Completion Notes List

- 新建 `src/storage/compendium.ts`：实现直接绑定 `ITEM_IDS`/`ITEM_DEFINITIONS`（13 件，含自动猜拳机器人与远程敕建卷）、`ALL_RELIC_IDS`/`RELIC_DEFINITIONS`（10 件）、`MYSTERY_EVENT_IDS`/`MYSTERY_EVENTS`（12 项）及 `BalanceConfig`（Lv.4 战争要塞 / 聚宝奇观 2 分支）的零漂移 SSOT 图鉴目录构建器，以及 `extractCompendiumProgress`、`recordRunConclusion`、`markCompendiumEntriesSeen`、`computeCompendiumTotals` 纯函数。
- 更新 `src/state/gameStore.ts`：在每次指令状态跃迁后自动提取人类玩家的新收录条目与最高现金/单次清算/胜负/最速清场回合，实时落盘至 `dafuwen:v1:meta-compendium`（防止进入无尽模式后再结算重复计数），并暴露 `compendiumUnseenCount`、`refreshCompendiumUnseenCount` 与 `recordSurrenderConclusion`。
- 新建 `src/ui/compendium/CompendiumModal.tsx`（`S15`）：实现总收集进度条、5 大选项卡（含各页未读红点）、已解锁彩色矢量详解卡（带「新收录」徽标并于首次查阅后持久化清除）、未解锁羊皮纸剪影与获取线索卡、2×2 精装生涯铭牌（首局零纪录前展示友好引导文），以及启用 `800ms` 长按填充防误触的「清空本地战绩」`AtlasButton`（`variant="danger"`）。
- 更新 `src/ui/lobby/LobbyView.tsx`、`src/ui/PlayableBoardView.tsx` 与 `src/ui/hud/CameraControlRail.tsx`：打通大厅顶栏、局内顶栏右浮岛与右侧镜头条三处统一入口（均带未读提示点），单层互斥不中断当前回合状态，支持点击遮罩与 `Esc` 关闭，且图鉴开启时屏蔽空格键误掷骰。
- 新建 `tests/storage/compendium.test.ts` 完成全路径单元测试覆盖。

### File List

- `src/storage/compendium.ts`
- `src/state/gameStore.ts`
- `src/ui/compendium/CompendiumModal.tsx`
- `src/ui/lobby/LobbyView.tsx`
- `src/ui/PlayableBoardView.tsx`
- `src/ui/hud/CameraControlRail.tsx`
- `tests/storage/compendium.test.ts`
- `_bmad-output/implementation-artifacts/4-3-compendium-career-stats-modal.md`
- `_bmad-output/implementation-artifacts/sprint-status.yaml`
