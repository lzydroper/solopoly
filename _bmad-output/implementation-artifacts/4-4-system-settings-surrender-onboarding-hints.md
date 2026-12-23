---
baseline_commit: 14c39a0b5a1d1c992b13b299c855e78a51e083e2
---

# Story 4.4: 系统菜单设置、主动认输战绩闭环与前 3 回合非侵入式新手轻引导（S16 / S17 / Toast）

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 新手与回归玩家,
I want 在前 3 回合得到不打断游玩的轻量化核心规则点拨，并随时在系统菜单调节音画、无障碍选项或安全认输结算战绩,
so that 新玩家能零门槛理解核心反直觉规则，老玩家也能顺畅管理个人偏好与终局结算。

## Acceptance Criteria

1. **前 3 回合非侵入式新手轻引导（`onboarding-hint-toast`）**
   - **Given** `src/ui/hud/onboardingHints.ts`、`src/state/uiStore.ts` 与 `dafuwen:v1:settings`
   - **When** 新局推进至第 1、2、3 回合（人类回合且未处于 `GAME_OVER`）
   - **Then** 按节奏在安全区底部浮现 3 条非阻塞 `onboarding-hint-toast`（不加全屏遮罩、不阻塞地图交互与掷骰）：
     - R1：“前往 5 座外岛踩检查点盖火漆印章，回起锚港爆发清算”
     - R2：“停留在己方领地或起锚港免除野外远征税”
     - R3：“善用岔路预判卡与探索道具反制高危要塞”
   - **And** 每条支持「知道了」（写入 `dismissedHintIds`）关闭或一键「不再提示」（设置 `onboardingHintsDisabled: true`），并实时持久化至 `dafuwen:v1:settings`；已关闭或已禁用时刷新页面不重复弹出。

2. **`S16` 系统菜单设置完整偏好与 800ms 长按主动认输**
   - **Given** `src/ui/PlayableBoardView.tsx` 与 `src/ui/lobby/LobbyView.tsx` 中的 `S16` 设置面板
   - **When** 玩家打开系统设置调节音画、无障碍、新手提示，或长按「主动认输」
   - **Then** 局内与大厅 `S16` 均提供：BGM 曲目切换与顺序/随机模式、BGM/SFX 独立音量与静音（含自动播放受限提示）、减少动态效果开关、新手引导开关（「开启/关闭」，持久化至 `dafuwen:v1:settings`）；
   - **And** 局内 `S16` 提供「返回大厅（已自动存盘）」、「重开对局（800ms 长按）」与「主动认输（800ms 长按）」，主动认输确认后取消后台 AI 调度、写入生涯战绩并清理 `active-run`，直达 `S17` 认输战报弹窗。

3. **`S17` 胜负/无尽/主动认输结算高光战报闭环**
   - **Given** `src/ui/PlayableBoardView.tsx` 的 `S17` 弹窗与 `src/state/gameStore.ts`
   - **When** 人类达成胜利、AI 率先达成现金目标、破产战败、或主动认输
   - **Then** 正确持久化本局新收录图鉴与生涯统计（复用 `gameStore` 单局防重复计入守卫）；
   - **And** `S17` 清晰呈现终局标题、胜者名称（若 AI 胜出或清场胜出）、关键战报数据（回合数、当前净现金、本局新收录图鉴数，`tabular-nums`），以及对应动作按钮：「宣告结算并结案 / 无缝转入无尽囤积模式（仅现金达标胜出）/ 再来一局 / 返回大厅」。

4. **单元测试与全量构建验收**
   - **Given** `tests/ui/onboardingHints.test.ts` 与全量测试套件
   - **When** 运行 `pnpm test` 与 `pnpm build`
   - **Then** 单测覆盖 R1–R3 轻引导匹配、单条关闭去重、全局禁用、回合超出 R3 不弹、认输战绩记录与防重复计入；
   - **And** `pnpm test`（含 `boundaries.test.ts` 零 Emoji 与单向依赖守卫）与 `pnpm build` 100% 零错误通过。

## Tasks / Subtasks

- [x] Task 1: 设计前 3 回合新手轻引导纯逻辑与 `uiStore` 偏好状态（AC: #1, #2）
  - [x] Subtask 1.1: 新建 `src/ui/hud/onboardingHints.ts`，定义 R1–R3 轻引导文案 SSOT（`ONBOARDING_HINTS`）与 `resolveActiveOnboardingHint(turn, disabled, dismissedIds)` 纯函数。
  - [x] Subtask 1.2: 更新 `src/state/uiStore.ts` 与 `src/App.tsx`：新增 `onboardingHintsDisabled`、`dismissedHintIds`、`setOnboardingHintsDisabled`、`dismissOnboardingHint` 与 `resetOnboardingHints`，并在 `App.tsx` 启动时从 `dafuwen:v1:settings` 恢复、变更时自动持久化。

- [x] Task 2: 跟踪本局新收录图鉴数并打通主动认输态（AC: #3）
  - [x] Subtask 2.1: 更新 `src/state/gameStore.ts`：新增 `sessionNewUnlockCount` 计数器（新局清零，指令产生新解锁条目时累加），供 `S17` 战报直显「本局新收录图鉴数」。

- [x] Task 3: 完善 `S16` 设置面板、挂载非阻塞轻引导浮条并升级 `S17` 结算弹窗（AC: #1, #2, #3）
  - [x] Subtask 3.1: 更新 `src/ui/lobby/LobbyView.tsx`：在 `S16` 系统设置中补齐「新手提示」开关。
  - [x] Subtask 3.2: 更新 `src/ui/PlayableBoardView.tsx`：
    - 挂载非侵入式 `onboarding-hint-toast`（无全屏遮罩，不阻塞地图与掷骰，提供「知道了」与「不再提示」按钮）；
    - 在局内 `S16` 补齐「新手提示」开关与 `800ms` 长按「主动认输」按钮（触发 `recordSurrenderConclusion()` + 取消运行时 + 打开 `S17` 认输战报）；
    - 升级 `S17` 弹窗覆盖 `VICTORY_PROMPT`、`GAME_OVER`（破产/AI 霸权/结算后）与主动认输态，展示回合数、净现金、本局新收录图鉴数、胜者名称及完整操作闭环。

- [x] Task 4: 编写单元测试并完成全量回归与构建验收（AC: #4）
  - [x] Subtask 4.1: 新建 `tests/ui/onboardingHints.test.ts`，覆盖 R1–R3 匹配、单条关闭、全局禁用、重新开启与超回合静默。
  - [x] Subtask 4.2: 运行 `pnpm test` 与 `pnpm build` 验证 100% 零错误通过。

### Review Findings

- [x] [Review][Decision→Patch] D1：玩家逐条点「知道了」关闭 R1–R3 后，`S16` 新手引导开关补充一键「重置」按钮与全阅毕状态提示（按方案 1 修复） [`src/ui/PlayableBoardView.tsx`, `src/ui/lobby/LobbyView.tsx`]
- [x] [Review][Patch] P1：`GAME_OVER` 结案态 S17 胜负与胜者名称严重误判 — 已新增 `RunEndSummary` 与 `resolveRunEndFromTransition` / `resolveRunEndFromHydratedState` 精确保存现金达标胜利与 AI 胜者名 [`src/ui/PlayableBoardView.tsx`, `src/state/gameStore.ts`]
- [x] [Review][Patch] P2：`onboarding-hint-toast` 底部定位压盖浮动主行动键 — 已改为动态上移至 `calc(var(--safe-bottom, 0px) + 8.25rem)` 并自动避让地块详情卡/浮层/选目标/待决策弹窗 [`src/ui/PlayableBoardView.tsx`]
- [x] [Review][Patch] P3：认输后未拦截全局快捷键且未锁定指令派发 — 已在 `gameStore.dispatchCommand` 拦截终局派发并在 `PlayableBoardView` 终局弹窗期间屏蔽全局快捷键 [`src/ui/PlayableBoardView.tsx`, `src/state/gameStore.ts`]
- [x] [Review][Patch] P4：多 AI 对局中人类率先破产且场上剩余 >=2 名 AI 存活时未弹出 S17 且 AI 空转 — 已在破产瞬间生成 `BANKRUPT` 终局快照、清理 `active-run` 并停止 AI 调度 [`src/ui/PlayableBoardView.tsx`, `src/state/gameStore.ts`]
- [x] [Review][Patch] P5：轻引导两按钮与局内 S16 按钮低于 `44×44 px` 触控热区与 `8px` 间距 — 已统一提升至 `min-h-[44px]`、`gap-2` 并为局内 S16 补充 `max-h-[90dvh] overflow-y-auto` [`src/ui/PlayableBoardView.tsx`, `src/ui/lobby/LobbyView.tsx`]
- [x] [Review][Patch] P6：终局态下局内 S16「主动认输」未禁用且无早退保护 — 已在 `recordSurrenderConclusion()` 增加终局早退守卫并绑定 `disabled={!canSurrender}` [`src/ui/PlayableBoardView.tsx`, `src/state/gameStore.ts`]
- [x] [Review][Patch] P7：单元测试补齐认输战绩记录与防重复计入、`uiStore` 去重与重置、终局胜负快照判定与终局指令拦截 [`tests/ui/onboardingHints.test.ts`]

## Dev Notes

- **现有已就绪能力（避免重复造轮子）**：
  - `src/storage/schemas.ts` 的 `UserSettingsRecord` 已包含 `onboardingHintsDisabled: boolean` 与 `dismissedHintIds: readonly string[]`。
  - `src/storage/persistence.ts` 的 `saveSettings(partial)` 已支持局部更新并自动保留其余字段。
  - `src/state/gameStore.ts` 已于 Story 4.3 实现 `recordSurrenderConclusion()` 与 `runConclusionRecorded` 单局防重复计入守卫。
- **架构与 UX 红线**：
  - 严禁原生系统 Emoji（`tests/engine/boundaries.test.ts` 强制拦截），图标一律使用 `AtlasIcon`。
  - 主动认输按钮必须使用 `<AtlasButton variant="danger" holdToConfirmMs={IRREVERSIBLE_HOLD_MS} ...>`（800ms 长按填充防误触）。
  - 轻引导浮条严禁使用遮罩或阻塞点击，必须支持 `safe-pad-*` 与 `pointer-events-none` 外层 + `pointer-events-auto` 卡片。

### Project Structure Notes

- 新增文件：
  - `src/ui/hud/onboardingHints.ts`
  - `tests/ui/onboardingHints.test.ts`
- 修改文件：
  - `src/state/uiStore.ts`
  - `src/state/gameStore.ts`
  - `src/App.tsx`
  - `src/ui/lobby/LobbyView.tsx`
  - `src/ui/PlayableBoardView.tsx`

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 4.4]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-DaFuWen-2026-12-18/EXPERIENCE.md#S16 / S17]
- [Source: _bmad-output/implementation-artifacts/4-3-compendium-career-stats-modal.md]

## Dev Agent Record

### Agent Model Used

Gemini

### Debug Log References

- 初版验收：`pnpm test`（26/26 文件、160/160 用例）与 `pnpm build`（built in 724ms）通过。
- Review 修复后终验：`pnpm test`（26/26 测试文件、164/164 测试用例全部通过，含 `tests/ui/onboardingHints.test.ts` 6 组用例与 `tests/engine/boundaries.test.ts` 架构红线守卫）；`pnpm build`（`tsc --noEmit && vite build` 零错误通过，built in 709ms）。

### Completion Notes List

- 新建 `src/ui/hud/onboardingHints.ts`：定义 R1–R3 核心反直觉规则非阻塞轻引导 SSOT 与 `resolveActiveOnboardingHint` 纯函数。
- 更新 `src/state/uiStore.ts`、`src/App.tsx` 与 `src/ui/lobby/LobbyView.tsx`：打通 `onboardingHintsDisabled` 与 `dismissedHintIds` 的全局恢复与 `dafuwen:v1:settings` 自动持久化，并在大厅与局内 `S16` 均补齐「新手引导提示」开关（重新开启时会清空已关闭列表）。
- 更新 `src/state/gameStore.ts`：新增 `sessionNewUnlockCount` 计数器（新局/续玩归零，局内发现新图鉴条目时实时累加），供 `S17` 高光战报直显。
- 更新 `src/ui/PlayableBoardView.tsx`：挂载无遮罩不阻塞的 `onboarding-hint-toast`（「知道了」/「不再提示」），在局内 `S16` 补齐 `800ms` 长按「主动认输」按钮，并升级 `S17` 弹窗完整覆盖 `VICTORY_PROMPT`、`GAME_OVER`（破产/AI 霸权/结算后）与主动认输战报闭环。
- 新建 `tests/ui/onboardingHints.test.ts` 完成单元测试覆盖。

### File List

- `src/ui/hud/onboardingHints.ts`
- `src/state/uiStore.ts`
- `src/state/gameStore.ts`
- `src/App.tsx`
- `src/ui/lobby/LobbyView.tsx`
- `src/ui/PlayableBoardView.tsx`
- `tests/ui/onboardingHints.test.ts`
- `_bmad-output/implementation-artifacts/4-4-system-settings-surrender-onboarding-hints.md`
- `_bmad-output/implementation-artifacts/sprint-status.yaml`
