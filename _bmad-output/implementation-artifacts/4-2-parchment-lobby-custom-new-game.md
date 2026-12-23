---
baseline_commit: 8a2ee03dcbd3071314e6aff6a811f87af4ecb533
---

# Story 4.2: 羊皮纸航海日志开局大厅与全项自定义新局配置（S01）

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 玩家,
I want 在精致清晰的羊皮纸航海日志大厅一键继续上次战局，或按个人偏好自定义昵称、AI 数量、胜利模式与经济压力开局,
so that 无论是快速重返未完战局，还是想体验高压冲线、纯粹清场或舒缓无尽囤积都能一步到位。

## Acceptance Criteria

1. **冷启动续玩卡自适应显隐与一键原位恢复（`S01` + Story 4.1 持久化接口）**
   - **Given** `src/ui/lobby/LobbyView.tsx`（`S01`）、`src/ui/lobby/lobbyModel.ts` 与 Story 4.1 的 `gamePersistence` 三键读取接口
   - **When** 玩家冷启动打开网页、从局内返回大厅或遇到坏档清理回退
   - **Then** 无有效 `active-run` 存档时自动隐藏「继续上次战局」卡，默认聚焦「开启新航程」自定义配置表单（预填默认昵称 `'领主'`、`4` 位 AI、标准双轨 `15,000` 金币、标准硬核档）；
   - **And** 存在有效 `active-run` 存档时，顶部置顶鎏金「继续上次战局」主卡并直显上次存档的回合数、净现金（`tabular-nums`）、印章数（`x/5`）与存活 AI 数，单击立即从 `gamePersistence.loadActiveRun()` 无缝恢复战局（含中断态原位恢复）并切入 `S02` 地图画布。

2. **全项自定义新局配置表单与严禁回归项守卫**
   - **Given** `S01` 的「开启新航程」表单与 `buildNewGameOptions` 纯函数
   - **When** 玩家自定义新局参数并点击「扬帆启程」
   - **Then** 表单完整支持配置：
     - 玩家昵称（预填 `'领主'`，自动去空白/限长/空串回退）
     - AI 数量（`1–5` 位，默认 `4`，实时展示对应出战 AI 领主纹章与称号）
     - 胜利模式（「标准双轨」配 `10,000 / 15,000 / 25,000` 三档现金目标、「仅淘汰清场」、「纯无尽沙盒」）
     - 经济压力档位（「标准硬核」vs「舒缓囤积」）
   - **And** 严禁出现 AI 难度分级、英雄职业、账号登录或商城入口；
   - **And** 提交后经 `useGameStore.getState().startNewGame(options)` 启动新局、自动写入 `dafuwen:v1:active-run` 并切入 `S02` 画布。

3. **大厅直达图鉴（S15）与设置（S16）、局内返回大厅闭环及双端安全区规范**
   - **Given** `src/App.tsx`、`src/state/uiStore.ts`、`src/ui/lobby/LobbyView.tsx` 与 `src/ui/PlayableBoardView.tsx`
   - **When** 玩家在大厅打开图鉴/设置，或在局内 `S16` 设置 / `S17` 胜负弹窗点击「返回大厅」
   - **Then** 大厅提供单层互斥的直达「收藏图鉴（S15）」与「系统设置（S16）」入口（支持 `Esc` 关闭，设置页复用 `sharedAudioManager` 与 `useUiStore` 并实时持久化 `dafuwen:v1:settings`）；
   - **And** 局内 `S16` 设置与 `S17` 结算提供「返回大厅（已自动存盘）」按钮，点击先冲刷未落盘存盘快照、取消播演与 AI 调度，再返回 `S01` 大厅并即时刷新续玩卡摘要；
   - **And** 大厅兼容星海（`astral`）与羊皮纸（`parchment`）双主题，桌面宽屏与移动竖/横屏排版均遵守 `safe-pad-*` 安全区、零原生系统 Emoji、动态数字 `tabular-nums` 与全可点击热区 `≥ 44×44px` 规范。

4. **单元测试与全量构建验收（`tests/ui/lobbyModel.test.ts`）**
   - **Given** `tests/ui/lobbyModel.test.ts` 与全量测试套件
   - **When** 运行 `pnpm test` 与 `pnpm build`
   - **Then** 单测覆盖默认新局配置、AI 数量 `1–5` 钳制、3 种胜利模式 + 3 档现金目标 + 2 种经济压力档位构造、昵称规范化、无存档/有效存档/坏档续玩卡显隐决策；
   - **And** `pnpm test`（含 `boundaries.test.ts` 单向依赖与零 Emoji 守卫）与 `pnpm build` 100% 零错误通过。

## Tasks / Subtasks

- [x] Task 1: 设计大厅纯数据模型与状态路由（AC: #1, #2, #3）
  - [x] Subtask 1.1: 新建 `src/ui/lobby/lobbyModel.ts`，定义 `LobbyDraftConfig`、`DEFAULT_LOBBY_DRAFT`、胜利模式/现金目标/经济压力 SSOT 展示元数据、`normalizeHumanName`、`clampAiCount`、`buildNewGameOptions` 与 `resolveLobbyResumeCard(persistence)`。
  - [x] Subtask 1.2: 更新 `src/state/uiStore.ts`，新增 `activeScreen: 'lobby' | 'game'`（默认 `'lobby'`）与 `enterGame()` / `returnToLobby()` 方法（切回大厅时清空抽屉/浮层/选目标等局内瞬态 UI）。

- [x] Task 2: 实现 S01 羊皮纸/星海双主题开局航海日志大厅（AC: #1, #2, #3）
  - [x] Subtask 2.1: 新建 `src/ui/lobby/LobbyView.tsx`：包含顶部航海标题栏（主题切换 + S15 收藏图鉴入口 + S16 系统设置入口）、置顶鎏金「继续上次战局」主卡（无有效存档时自动隐藏，有存档时直显回合数/净现金/印章数/存活 AI 数并支持一键恢复）、以及完整「开启新航程」自定义新局表单（昵称、1–5 AI 及领主纹章预览、3 种胜利模式与 `10,000/15,000/25,000` 三档目标、标准硬核/舒缓囤积档）。
  - [x] Subtask 2.2: 在 `LobbyView.tsx` 挂载单层互斥的 `S16` 系统设置弹窗（BGM 歌单/音量/静音、减少动态、画布主题）与 `S15` 图鉴/生涯战绩预览弹窗（支持 `Esc` 关闭，热区 `≥ 44×44px`，零原生 Emoji）。

- [x] Task 3: 接线 `App.tsx` 顶层路由/全局设置恢复/Toast 与 `PlayableBoardView.tsx` 返回大厅闭环（AC: #1, #3）
  - [x] Subtask 3.1: 更新 `src/App.tsx`：统一挂载全局主题 `data-theme` 同步、`dafuwen:v1:settings` 启动恢复与变更写回、全局 `ui:showToast` 非阻塞提示条，并按 `activeScreen` 渲染 `<LobbyView />` 或 `<PlayableBoardView />`。
  - [x] Subtask 3.2: 更新 `src/ui/PlayableBoardView.tsx`：移除与 `App.tsx` 重复的全局设置恢复/Toast 订阅逻辑，并在 `S16` 系统设置弹窗与 `S17` 胜负弹窗新增「返回大厅（已自动存盘）」入口（冲刷存盘 → `cancelRuntime()` → `returnToLobby()`）。

- [x] Task 4: 编写大厅模型 Vitest 单测并完成全量测试与构建验收（AC: #4）
  - [x] Subtask 4.1: 新建 `tests/ui/lobbyModel.test.ts`，覆盖默认值、昵称规范化、1–5 AI 钳制与映射、3 胜利模式/3 现金目标/2 压力档位与 `sandbox` 无尽联动、无存档/有效存档/坏档续玩卡显隐决策。
  - [x] Subtask 4.2: 运行 `pnpm test` 与 `pnpm build` 验证 100% 零错误通过。

### Review Findings

- [x] [Review][Patch] P1：`GAME_OVER` 结案战局在 `gameStore` 与 `handleReturnToLobby` 自动清理 `active-run`，避免返回大厅误显终局续玩卡 [`src/state/gameStore.ts:263`, `src/ui/PlayableBoardView.tsx:142`]
- [x] [Review][Patch] P2：`restartGame()` 继承当前局自定义配置（昵称、AI 列表、规则、胜利模式、现金目标、压力档位）并生成新随机种子 [`src/ui/PlayableBoardView.tsx:123`]
- [x] [Review][Patch] P3：大厅 S16 设置弹窗对齐 BGM 状态标签、`isBgmLoading` 播放/暂停判定、补齐 `data-audio-ignore-unlock="true"` 与画布主题开关 [`src/ui/lobby/LobbyView.tsx:164,578`]
- [x] [Review][Patch] P4：移除 `useMemo` 内带存储副作用的 `loadMetaCompendium()`，改为打开图鉴弹窗时按需刷新 [`src/ui/lobby/LobbyView.tsx:59,97`]
- [x] [Review][Patch] P5：为大厅 S15/S16 与局内 S16/S17 弹窗补齐 `safe-pad-*` 与 `max-h-[90dvh] overflow-y-auto atlas-scrollbar` 防横屏裁切 [`src/ui/lobby/LobbyView.tsx:467,561`, `src/ui/PlayableBoardView.tsx:1686,1890`]
- [x] [Review][Patch] P6：补齐大厅与局内 S16 音量滑块 `min-h-[44px]` 触控热区，以及 S17 弹窗 ARIA 对话框属性与 `atlas-focus-ring` [`src/ui/lobby/LobbyView.tsx:644`, `src/ui/PlayableBoardView.tsx:1790,1886`]
- [x] [Review][Patch] P7：`PlayableBoardView` 卸载时调用 `cancelRuntime()` 防止后台 AI 调度残留；大厅开局/续玩提交增加防重入锁 `submittingRef` [`src/ui/PlayableBoardView.tsx:194`, `src/ui/lobby/LobbyView.tsx:65,107`]
- [x] [Review][Patch] P8：数字格式化统一显式指定 `'en-US'` 防止区域漂移，昵称截断改用 `Array.from(trimmed)` 避免代理对劈裂 [`src/ui/lobby/lobbyModel.ts:86,157`, `src/ui/lobby/LobbyView.tsx:221,402`]
- [x] [Review][Patch] P9：局内顶栏为「无尽」与「清场」自定义开局模式补齐单行紧凑模式徽章 [`src/ui/PlayableBoardView.tsx:491`]
- [x] [Review][Patch] P10：补全 `elimination` 模式、`15,000` 目标、代理对昵称截断、`formatVictoryModeBadge` 全分支、`useUiStore` 切屏清空瞬态与结案清理续玩卡回归单测 [`tests/ui/lobbyModel.test.ts:56`]
- [x] [Review][Defer] D1：局内顶栏 5 枚快捷按钮 `h-8 / md:h-9` 紧凑高度与 `≥ 44×44px` 热区规范冲突 [`src/ui/PlayableBoardView.tsx:584`] — deferred（用户确认采用 D1-B：当前保留紧凑单行视觉特例，后续统一评估）
- [x] [Review][Defer] DF1：`gameStore` 模块导入期同步执行全量 `loadActiveRun()` 校验 [`src/state/gameStore.ts:137`] — deferred, pre-existing（Story 4.1 遗留，建议于 Story 5.2 首屏性能优化阶段改为惰性水合）
- [x] [Review][Defer] DF2：`tests/ai/agent.test.ts:858` 3ms P95 性能断言与 `pnpm build` 并行时因 CPU 争抢偶发波动 [`tests/ai/agent.test.ts:858`] — deferred, pre-existing（串行 `pnpm test` 稳定通过）

## Dev Notes

- **单向依赖与 UI 纪律**：
  - `src/ui/lobby/` 严禁直接调用 `executeCommand` 或 `decideAiCommand`，严禁 import `src/ai/`；开局与恢复一律通过 `useGameStore`（`startNewGame` / `hydrateSavedRun`）与 `gamePersistence` 完成。
  - 严禁出现原生系统 Emoji（由 `tests/engine/boundaries.test.ts` 强制拦截），所有图标一律使用 `AtlasIcon`（`src/assets/svg/`）。
  - 严禁出现 AI 难度分级、英雄职业、账号登录或商城入口。
  - 全可点击控件 `min-h-[44px]` / `min-w-[44px]`，动态数字统一使用 `tabular-nums` / `font-numeric-badge` / `font-numeric-hud`。
- **现有被修改文件现状与保留约束**：
  - `src/App.tsx`：当前仅直接渲染 `<PlayableBoardView />`。改造为顶层外壳后，须保持 `AppErrorBoundary` 正常包裹（在 `main.tsx` 中）。
  - `src/ui/PlayableBoardView.tsx`：已于 Story 4.1 接入 `ui:showToast` 与 `dafuwen:v1:settings` 同步；将这些全局生命周期提升到 `src/App.tsx` 后，冷启动停留在 `LobbyView` 时也能第一时间接收坏档/无痕提示并应用已保存的星海/羊皮纸主题与音频设置，避免重复订阅和双份 Toast。
  - `src/state/uiStore.ts`：保留全部现有抽屉/浮层/相机/主题状态与行为，仅新增 `activeScreen` 与导航方法。

### Project Structure Notes

- 新增文件：
  - `src/ui/lobby/lobbyModel.ts`
  - `src/ui/lobby/LobbyView.tsx`
  - `tests/ui/lobbyModel.test.ts`
- 修改文件：
  - `src/state/uiStore.ts`
  - `src/App.tsx`
  - `src/ui/PlayableBoardView.tsx`

### Project Context Rules

- 遵循 `_bmad-output/project-context.md` 全部 23 条红线：单层互斥 UI、三键隔离、零原生 Emoji、`≥ 44×44px` 触控热区、`tabular-nums`、安全区 `safe-pad-*`、单向依赖边界。

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 4.2]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-DaFuWen-2026-12-18/EXPERIENCE.md#S01]
- [Source: _bmad-output/game-architecture.md#D5 / UI 表面映射]
- [Source: _bmad-output/project-context.md]

## Dev Agent Record

### Agent Model Used

Gemini

### Debug Log References

- `pnpm test`：24/24 测试文件、148/148 测试用例全部通过（`tests/ui/lobbyModel.test.ts` 扩展至 6 项单测，含 `boundaries.test.ts` 零 Emoji 与单向依赖守卫）。
- `pnpm build`：`tsc --noEmit && vite build` 零错误通过（built in 899ms）。

### Completion Notes List

- 新建 `src/ui/lobby/lobbyModel.ts`：定义开局大厅默认配置、昵称规范化、1–5 AI 钳制与领主预览、3 种胜利模式（含标准双轨 10,000/15,000/25,000 三档现金目标）、2 档经济压力配置构造与无存档/有效存档/坏档续玩卡决策逻辑。
- 新建 `src/ui/lobby/LobbyView.tsx`（`S01`）：实现星海/羊皮纸双主题航海日志大厅，内置置顶鎏金「继续上次战局」主卡（无有效存档自动隐藏）、全项自定义「开启新航程」表单（严禁 AI 难度分级/英雄职业/账号/商城），以及单层互斥的 `S15` 图鉴概览与 `S16` 系统设置弹窗。
- 更新 `src/state/uiStore.ts`、`src/App.tsx` 与 `src/ui/PlayableBoardView.tsx`：打通 `lobby` ↔ `game` 路由、全应用级 `dafuwen:v1:settings` 恢复与写回、全局 `ui:showToast` 队列提示条，并在局内 `S16` 设置、`GAME_OVER` 与 `S17` 胜负弹窗接入「返回大厅（已自动存盘）」闭环。
- 新建 `tests/ui/lobbyModel.test.ts` 完成全路径单元测试覆盖。

### File List

- `src/ui/lobby/lobbyModel.ts`
- `src/ui/lobby/LobbyView.tsx`
- `src/state/gameStore.ts`
- `src/state/uiStore.ts`
- `src/App.tsx`
- `src/ui/PlayableBoardView.tsx`
- `tests/ui/lobbyModel.test.ts`
- `_bmad-output/implementation-artifacts/4-2-parchment-lobby-custom-new-game.md`
- `_bmad-output/implementation-artifacts/deferred-work.md`
- `_bmad-output/implementation-artifacts/sprint-status.yaml`
