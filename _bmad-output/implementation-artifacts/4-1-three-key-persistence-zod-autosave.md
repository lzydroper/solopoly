---
baseline_commit: 8a2ee03dcbd3071314e6aff6a811f87af4ecb533
---

# Story 4.1: 本地三键隔离持久化引擎、Zod 校验迁移与中断态零丢档自动存读档

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 玩家,
I want 每一步操作（哪怕正卡在债务赎身或岔路抉择中途）都在无感知延迟下自动保存，刷新或被手机后台杀进程后原位恢复绝不丢档,
so that 我可以随时在通勤或碎片时间安全开启和中断一局 30 分钟的策略对局。

## Acceptance Criteria

1. **三键物理隔离与强类型 Zod v4.6.7 Schema + 版本迁移（`src/storage/schemas.ts`）**
   - **Given** `src/config/constants.ts` 中已声明的 `SAVE_SCHEMA_VERSION = 1` 与三键常量 `STORAGE_KEYS`（`dafuwen:v1:active-run`、`dafuwen:v1:meta-compendium`、`dafuwen:v1:settings`）以及 `zod v4.6.7`
   - **When** 定义并校验三类本地持久化数据结构与 `schemaVersion` 迁移管线
   - **Then** 严格按架构 `D5` 物理隔离为三套独立 Schema：
     - `dafuwen:v1:active-run`：`ActiveRunRecord`（`schemaVersion`、`savedAt`、供大厅续玩卡零解析直显的摘要头 `summary`：回合数 `turn`、人类昵称 `humanName`、净现金 `humanCash`、印章数 `stampsCount`、存活 AI 数 `aliveAiCount`、总 AI 数 `totalAiCount`、胜利模式/现金目标/经济压力/无尽标志与是否处于中断态，以及完整纯 JSON `GameState`——覆盖全部 13 种 `PendingInteraction` 判别联合与 5 种 `DebtResumeStep`）
     - `dafuwen:v1:meta-compendium`：`MetaCompendiumRecord`（`schemaVersion`、`updatedAt`、道具/遗物/奇遇/Lv.4 奇观解锁集合、`unseenIds` 新收录未读集、以及四大生涯最高纪录 `career`：最高现金储备、单次最高清算额、最速清场回合数、总胜局数 + 总对局数）
     - `dafuwen:v1:settings`：`UserSettingsRecord`（`schemaVersion`、`updatedAt`、BGM/SFX 音量与静音、BGM 暂停/顺序随机模式/当前曲目 ID、减少动态覆盖 `reducedMotionOverride`、画布主题 `boardTheme`、新手轻引导开关 `onboardingHintsDisabled` 与已关闭提示 `dismissedHintIds`）
   - **And** 内置 `schemaVersion` 迁移器（支持将 v0/缺失版本号的兼容结构自动补齐默认字段并升级至 `SAVE_SCHEMA_VERSION = 1`，对不兼容未来版本或非法结构严格返回校验失败）；同时对 `GameState` 执行语义一致性检查（`playerOrder` 非空且所有成员均存在于 `players`、`activePlayerId` 存在于 `players`）。

2. **三键隔离持久化引擎、微任务节流落盘与无痕/损坏容错（`src/storage/persistence.ts`）**
   - **Given** `src/storage/persistence.ts` 支持可注入 `StorageLike`（默认 `globalThis.localStorage`）与通知回调 `onNotice`（默认触发 `runtimeBus.emit('ui:showToast', ...)`）
   - **When** 执行三键读写、关键指令自动存盘、读档遇到损坏 JSON，或无痕模式/配额超限抛出 `QuotaExceededError` / `SecurityError`
   - **Then** 全部读写方法遵循项目红线返回函数式 `Result<T, GameError>`（禁止向业务层 `throw`）；
   - **And** `scheduleActiveRunSave(state)` 使用 `queueMicrotask` 微任务节流异步落盘（同一微任务周期内连续状态变更合并为最后一次快照写入），并提供 `flushPendingActiveRunSave()` 供页面关闭（`pagehide`/`beforeunload`）或测试显式落盘，单次完整 64–72 格战局写入耗时 `< 50 ms`（典型 `1–3 ms`）；
   - **And** 读档时经 Zod Schema 严格校验与版本迁移；检测到 JSON 语法损坏或 Schema 校验失败时，自动尽力将原始损毁内容归档至 `<key>:corrupted` 备份键并删除主损坏键、记录 `logger.error('storage', ...)`、发出温和非阻塞 `ui:showToast` 提示，返回 `err({ code: 'SAVE_CORRUPTED', ... })` 供上层安全回退新局/默认值；
   - **And** 底层存储读写抛出 `QuotaExceededError`、`SecurityError` 或其他存储异常时，无缝切入内置内存 `Map` 兜底模式（`isMemoryFallback() === true`），本会话所有读写保持可用，并仅在首次降级时记录 `logger.warn('storage', ...)` 与发出一次温和非阻塞提示，绝不白屏崩溃。

3. **状态层与表现层自动存读档、设置持久同步与中断态原位恢复接线（`src/state/gameStore.ts`、`src/ui/PlayableBoardView.tsx`）**
   - **Given** `src/state/gameStore.ts`、`src/state/uiStore.ts`、`src/audio/audioManager.ts` 与 `src/ui/PlayableBoardView.tsx`
   - **When** 玩家提交任意关键指令（含进入或离开 `pendingInteraction`）、开启新局、修改音画/减少动态设置，或刷新/重新打开页面
   - **Then** `gameStore` 启动初始化时自动读取 `dafuwen:v1:active-run`：若存在有效存档则原位恢复完整 `GameState` 与 `nextClientSeq`（含 `DEBT_LIQUIDATION`、`JUNCTION_CHOICE`、`SHIELD_CHOICE`、`PORTAL_CHOICE`、`LV4_EVOLUTION`、`VICTORY_PROMPT` 等任意中断态）；若无存档或坏档已清理则安全回退默认新局；
   - **And** 每次 `transport` 执行关键指令成功后立即调用 `scheduleActiveRunSave(nextState)`，并在页面 `pagehide`/`beforeunload` 时冲刷未落盘的微任务快照；提供 `hydrateSavedRun(state)` 与 `clearSavedRun()` 供 Story 4.2 大厅续玩/新局调用；
   - **And** `PlayableBoardView.tsx` 订阅 `runtimeBus.on('ui:showToast', ...)` 渲染非阻塞通知条（不遮挡地图与掷骰、零原生 Emoji、关闭按钮 `≥ 44×44px`），并实现 `dafuwen:v1:settings` 的启动恢复与变更写回（BGM/SFX 音量、静音、歌单模式、减少动态与画布主题）。

4. **全路径 Vitest 单元测试与架构边界/构建验收（`tests/storage/persistence.test.ts`）**
   - **Given** `tests/storage/persistence.test.ts` 与 `tests/engine/boundaries.test.ts`
   - **When** 运行 `pnpm test` 与 `pnpm build`
   - **Then** 单测全面覆盖：三键物理隔离读写、摘要头提取、`< 50 ms` 单次落盘性能断言、微任务节流合并、全部核心中断态（`DEBT_LIQUIDATION`[含 `AFTER_TOLL_BUYOUT` 与 `AFTER_ROBOT_DUEL`]、`JUNCTION_CHOICE`、`SHIELD_CHOICE`、`PORTAL_CHOICE`、`LV4_EVOLUTION`、`VICTORY_PROMPT`）存取及原位续跑后续指令、`schemaVersion` v0→v1 迁移与未来版本拒绝、JSON/字段损坏归档清理与温和提示回退、无痕 `SecurityError` 与 `QuotaExceededError` 内存兜底降级（且仅提示一次）；
   - **And** `pnpm test`（含 `boundaries.test.ts` 单向依赖边界守卫）与 `pnpm build`（`tsc --noEmit && vite build`）100% 零错误通过。

## Tasks / Subtasks

- [x] Task 1: 设计并实现三键 Zod v4.6.7 Schema 与 `schemaVersion` 迁移管线（AC: #1）
  - [x] Subtask 1.1: 新建 `src/storage/schemas.ts`，使用 `zod v4.6.7` 定义完整 `GameStateSchema`（覆盖 `TurnPhase`、全部 13 种 `PendingInteraction`、5 种 `DebtResumeStep`、`BranchLookaheadSummary`、`PlayerState`、`NodeRuntimeState`、`bridges`、黑市价格与计数等）与语义一致性 `superRefine` 校验。
  - [x] Subtask 1.2: 在 `src/storage/schemas.ts` 中定义 `ActiveRunSummarySchema` / `ActiveRunRecordSchema`、`MetaCompendiumRecordSchema`、`UserSettingsRecordSchema`，提供 `extractActiveRunSummary(state)`、`createDefaultMetaCompendium()`、`createDefaultUserSettings()` 及 `parseAndMigrateActiveRun` / `parseAndMigrateMetaCompendium` / `parseAndMigrateSettings`。

- [x] Task 2: 实现三键隔离持久化引擎、微任务节流落盘与坏档/无痕降级（AC: #2）
  - [x] Subtask 2.1: 新建 `src/storage/persistence.ts`，定义可注入 `StorageLike` 接口与 `PersistenceManager`，严格使用 `STORAGE_KEYS` 三键物理隔离，全部方法返回 `Result<T, GameError>`。
  - [x] Subtask 2.2: 实现 `scheduleActiveRunSave`（`queueMicrotask` 微任务合并节流）、`flushPendingActiveRunSave`、`saveActiveRun`、`loadActiveRun`、`readActiveRunSummary`、`clearActiveRun`、`loadMetaCompendium` / `saveMetaCompendium` / `resetMetaCompendium`、`loadSettings` / `saveSettings`。
  - [x] Subtask 2.3: 实现坏档自动归档（`<key>:corrupted`）+ 主键清理 + `logger.error` + 温和非阻塞提示回调；实现 `QuotaExceededError` / `SecurityError` 自动切入内存 `Map` 兜底模式 + 首次单次降级提示，并导出默认单例 `gamePersistence`。

- [x] Task 3: 接入 `gameStore` 自动存读档、`PlayableBoardView` Toast 通知与设置持久化同步（AC: #3）
  - [x] Subtask 3.1: 更新 `src/state/gameStore.ts`：启动时调用 `gamePersistence.loadActiveRun()` 自动恢复有效战局与 `nextClientSeq`；每次 `transport` 执行关键指令成功后调用 `gamePersistence.scheduleActiveRunSave(nextState)`；`startNewGame` 后调度保存；新增 `hydrateSavedRun(state)` 与 `clearSavedRun()`；注册 `pagehide` / `beforeunload` 冲刷挂起微任务存盘。
  - [x] Subtask 3.2: 更新 `src/ui/PlayableBoardView.tsx`：订阅 `runtimeBus.on('ui:showToast', ...)` 渲染非阻塞羊皮纸提示条（零原生 Emoji、热区 `≥ 44×44px`、自动消失+手动关闭）；挂载时从 `gamePersistence.loadSettings()` 恢复音频与减少动态/画布主题偏好，并在变更时同步写回 `dafuwen:v1:settings`。

- [x] Task 4: 编写全路径 Vitest 单元测试并完成全量测试与构建验收（AC: #4）
  - [x] Subtask 4.1: 新建 `tests/storage/persistence.test.ts`，覆盖三键隔离、`< 50ms` 写入耗时、微任务节流合并、6 类关键中断态存取与原位续跑、v0→v1 迁移与未来版本拒绝、坏档归档清理与温和提示、`QuotaExceededError` / `SecurityError` 内存降级单次提示。
  - [x] Subtask 4.2: 运行 `pnpm test` 与 `pnpm build` 验证全量测试与类型/构建 100% 通过且无边界违例。

### Review Findings

- [x] [Review][Patch] P11（原 D1 已确认）：补充登记工作区 3 个渲染/样式视觉精修文件（`src/renderer/layers/NodeTileLayer.ts`、`src/renderer/layers/TopologyOverlayLayer.ts`、`src/styles/theme.css`）至 Story 4.1 `File List` / `Completion Notes`，并清理冗余三元表达式 [src/renderer/layers/NodeTileLayer.ts:375]
- [x] [Review][Patch] P1：冷启动 `loadActiveRun()` 与挂载早期 `loadSettings()` 发出的 `ui:showToast` 早于监听器订阅被静默丢弃，且无痕降级 `fallbackNotified` 提前锁死导致用户永不可见提示 [src/state/gameStore.ts:135, src/storage/persistence.ts:116, src/ui/PlayableBoardView.tsx:145]
- [x] [Review][Patch] P2：冷启动读档若正好处于 AI 回合，未调用 `scheduleNextAiStep` 导致 AI 永不继续行动并死锁 [src/state/gameStore.ts:135]
- [x] [Review][Patch] P3：严格无痕/沙箱环境读取 `globalThis.localStorage` getter 直接抛出 `SecurityError` 时，被静默吞掉且永不触发 `enterMemoryFallback` 日志与降级提示 [src/storage/persistence.ts:45]
- [x] [Review][Patch] P4：同步调用 `saveActiveRun()` 未清除挂起的 `pendingActiveRunState`，可能被更早排队的微任务旧快照覆盖回滚 [src/storage/persistence.ts:199]
- [x] [Review][Patch] P5：`migrateMetaCompendiumRaw` 与 `migrateUserSettingsRaw` 对无版本号的无关垃圾 JSON 或非法字段类型静默回退默认值，绕过 `SAVE_CORRUPTED` 坏档归档清理 [src/storage/schemas.ts:579]
- [x] [Review][Patch] P6：单键触发 `QuotaExceededError` 切入内存降级模式后，`readRaw` 屏蔽了仍可读的其余两键（图鉴/设置）既有本地数据 [src/storage/persistence.ts:116]
- [x] [Review][Patch] P7：`PlayableBoardView` 在恢复 `boardTheme` 前调用 `renderer.mount(el)` 引发主题闪烁，且 `sharedAudioManager.subscribe` 首次同步回调与播放态抖动触发多余 `saveSettings` 写盘 [src/ui/PlayableBoardView.tsx:141]
- [x] [Review][Patch] P8：`GameStateSchema.superRefine` 漏检 `playerOrder[activePlayerIndex] === activePlayerId`、`playerOrder` 去重、`player.position` 与 `pendingInteraction` 节点/玩家存在性，且 `as unknown as ActiveRunRecord` 削弱编译期类型漂移守卫 [src/storage/schemas.ts:320]
- [x] [Review][Patch] P9：移动端切后台缺少 `visibilitychange` 隐藏态冲刷存盘；`loadMetaCompendium`/`loadSettings`/裸 v0 `loadActiveRun` 迁移未统一回写 v1；`readActiveRunSummary` 未校验 `state` 为非空对象 [src/state/gameStore.ts:145, src/storage/persistence.ts:269]
- [x] [Review][Patch] P10：`boundaries.test.ts` 缺少 `src/storage/` 单向依赖守卫，且 `persistence.test.ts` 需补齐上述关键回归与原位续跑断言 [tests/engine/boundaries.test.ts:157, tests/storage/persistence.test.ts:221]

## Dev Notes

- **架构红线与单向依赖**：
  - `src/engine/` 与 `src/ai/` **严禁** import `src/storage/` 或 `localStorage`（由 `tests/engine/boundaries.test.ts` 强制守卫）。
  - `src/storage/` 仅可依赖 `zod`、`src/config/`、`src/types/`、`src/engine/state.ts`（纯类型）、`src/runtime/eventBus.ts`、`src/utils/logger.ts`。
  - 禁止用 `throw` 表达业务或存储失败，统一返回 `Result<T, GameError>`（复用 `src/types/result.ts` 中已有的 `'STORAGE_UNAVAILABLE'` 与 `'SAVE_CORRUPTED'` 错误码以及 `src/config/copyTemplates.ts` 中的对应文案模板）。
- **Zod v4.6.7 关键 API 注意事项**：
  - 项目已安装 `zod@^4.6.7`。在 Zod v4 中，`z.record(keySchema, valueSchema)` 必须传两个参数（例如 `z.record(z.string(), z.boolean())`）。
  - 所有可选字段和联合类型应尽量使用 `z.discriminatedUnion('kind', [...])` 以提升解析速度（保持完整 `GameState` 校验在 `1–3ms` 内）。
- **现有被修改文件现状与保留约束**：
  - `src/state/gameStore.ts`：当前直接以 `createInitialGameState(DEFAULT_OPTIONS, DEFAULT_GAME_CONFIG)` 初始化并在 `transport.setHandler` 中调用 `executeCommand` 与 `playbackController.enqueue`。修改时必须**完整保留**现有 `EventPlaybackController` 固定节奏播演、AI 自动步进调度、`battleTicker` / `battleLogs` 与 `sessionGeneration` 防竞态逻辑；注意 `hydrateSavedRun` 时需同步 `nextClientSeq` 为 `lastSeqByPlayer[id] + 1`，并清除旧的 `playbackController` / `aiStepTimer`。
  - `src/ui/PlayableBoardView.tsx`：当前仅展示 `lastError` 错误条，尚未订阅 `runtimeBus.on('ui:showToast', ...)`，且音频/减少动态设置未落盘。新增 Toast 与设置同步时，严禁破坏单层互斥弹窗纪律、严禁引入原生系统 Emoji、所有可点击按钮维持 `≥ 44×44px`。
- **为 Story 4.2 / 4.3 / 4.4 预留干净接口**：
  - `readActiveRunSummary()` 供 Story 4.2 大厅续玩卡零开销读取摘要；
  - `loadMetaCompendium()` / `saveMetaCompendium()` / `resetMetaCompendium()` 与 `MetaCompendiumRecord` 结构直接对齐 Story 4.3 的 5 大图鉴标签与四大生涯最高纪录；
  - `UserSettingsRecord` 的 `onboardingHintsDisabled` 与 `dismissedHintIds` 直接对齐 Story 4.4 的前 3 回合非侵入式新手轻引导。

### Project Structure Notes

- 新增文件：
  - `src/storage/schemas.ts`
  - `src/storage/persistence.ts`
  - `tests/storage/persistence.test.ts`
- 修改文件：
  - `src/state/gameStore.ts`
  - `src/ui/PlayableBoardView.tsx`

### Project Context Rules

- 遵循 `_bmad-output/project-context.md` 全部 23 条红线：单向依赖铁律、三键隔离、`Result<T, GameError>` 返回、禁止裸 `Math.random()`、禁止原生系统 Emoji、`≥ 44×44px` 触控热区、关键状态存盘 `< 50ms`、确定性种子测试。

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 4.1]
- [Source: _bmad-output/game-architecture.md#D5 · 本地自动存读档与局外图鉴持久化]
- [Source: _bmad-output/game-architecture.md#ADR-02 / N1 · 挂起恢复式结算管线]
- [Source: _bmad-output/game-architecture.md#错误处理（Error Handling）]
- [Source: _bmad-output/project-context.md]

## Dev Agent Record

### Agent Model Used

Gemini

### Debug Log References

- `pnpm test`：23/23 测试文件、141/141 测试用例全部通过（含 `tests/storage/persistence.test.ts` 8 项全路径/边界单测与 `tests/engine/boundaries.test.ts` 7 项单向依赖边界守卫）。
- `pnpm build`：`tsc --noEmit && vite build` 零错误通过（含 `GameStateSchema` 双向编译期类型漂移守卫，built in 926ms）。

### Completion Notes List

- 新建 `src/storage/schemas.ts`：基于 `zod v4.6.7` 定义完整 `GameStateSchema`（覆盖全部 13 种 `PendingInteraction` 判别联合、5 种 `DebtResumeStep`、深度 `superRefine` 语义一致性校验及编译期双向类型守卫）、`ActiveRunRecordSchema`（含大厅续玩卡摘要头 `ActiveRunSummary`）、`MetaCompendiumRecordSchema`（5 大收藏维度与四大生涯最高纪录）及 `UserSettingsRecordSchema`，并提供严格拒收垃圾 JSON/非法字段类型的 v0→v1 自动迁移管线。
- 新建 `src/storage/persistence.ts`：实现严格物理三键隔离（`dafuwen:v1:active-run` / `dafuwen:v1:meta-compendium` / `dafuwen:v1:settings`）的 `PersistenceManager`，支持 `queueMicrotask` 微任务合并节流、同步写盘取消挂起旧快照、`< 50ms` 异步落盘与卸载前 `flushPendingActiveRunSave` 冲刷、启动期无监听者通知缓冲（`flushPendingNotices`）、坏档自动归档至 `<key>:corrupted` 并清理主键与温和提示、`QuotaExceededError` / `SecurityError`（含 `localStorage` getter 抛错）无缝退化内存模式并保留未写坏的其余两键既有数据，全链路返回 `Result<T, GameError>` 零异常抛出。
- 接入 `src/runtime/eventBus.ts`、`src/state/gameStore.ts` 与 `src/ui/PlayableBoardView.tsx`：新增 `hasListeners` 与 `resumeActiveTurn()` 修复冷启动 AI 回合恢复；新增 `visibilitychange`（`hidden`）冲刷挂起存盘；挂载先订阅 `ui:showToast` + 冲刷积压通知队列，并在 `renderer.mount` 前恢复主题消除首帧闪烁，同时对音频持久化指纹去重避免冗余写盘。
- 同步纳入工作区地块归属辨识度与暗色主题对比度视觉精修（`src/renderer/layers/NodeTileLayer.ts`、`src/renderer/layers/TopologyOverlayLayer.ts`、`src/styles/theme.css`），并清理冗余三元表达式。
- 补全 `tests/engine/boundaries.test.ts`（新增 `src/storage/` 单向依赖守卫）与 `tests/storage/persistence.test.ts`（覆盖三键隔离、`< 50ms` 写入性能、微任务竞态、全部核心中断态存取及原位续跑、v0→v1 迁移回写与垃圾 JSON 拒收、配额降级保留他键、启动通知缓冲与 AI 回合恢复）。

### File List

- `src/storage/schemas.ts`
- `src/storage/persistence.ts`
- `src/runtime/eventBus.ts`
- `src/state/gameStore.ts`
- `src/ui/PlayableBoardView.tsx`
- `src/renderer/layers/NodeTileLayer.ts`
- `src/renderer/layers/TopologyOverlayLayer.ts`
- `src/styles/theme.css`
- `tests/storage/persistence.test.ts`
- `tests/engine/boundaries.test.ts`
- `_bmad-output/implementation-artifacts/4-1-three-key-persistence-zod-autosave.md`
- `_bmad-output/implementation-artifacts/sprint-status.yaml`
