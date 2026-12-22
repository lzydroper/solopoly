---
baseline_commit: a1240d6
---

# Story 3.3: 18 个标准羊皮纸 HUD 组件精修、三态安全区响应式、窥视地图与键盘无障碍

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 桌面与手机端玩家,
I want 在宽屏电脑、手机竖屏与手机横屏下都享受到高对比、不遮图、单层互斥、触控舒适且键盘全可达的羊皮纸精装界面,
so that 长时间 30–45 分钟高密度策略思考眼睛不累、绝不误触，且随时能透视地图核对局势。

## Acceptance Criteria

1. **三类标准按钮原语（`AtlasButton.tsx`）与 800ms 长按不可逆确认防误触**
   - **Given** `DESIGN.md` `atlas-button-primary` / `atlas-button-secondary` / `atlas-button-danger` 规范
   - **When** 在策略面板、弹窗与危险确认操作中点击按钮
   - **Then** 新增 `src/ui/primitives/AtlasButton.tsx` 统一封装三类变体：
     - `primary`：`250ms` 防连点冷却、鎏金底 `#D4942A` + `#3A2B1F` 深墨字（对比度 `5.2:1` ≥ WCAG AA `4.5:1`）+ 黄铜边框；
     - `secondary`：象牙云雾底 `#FFFDF7` + 黄铜描边；
     - `danger`：实心朱红底 `#B52B24` + 反白象牙字 `#FFFDF7`；对「主动认输」「宣告破产」「清空本地战绩」3 项不可逆操作强制启用 `holdToConfirmMs = 800` 长按自左向右填充深墨进度条确认机制（常规动作单击即成）；
   - **And** 全按钮最小热区 `≥ 44×44 px`、`2px` `#8C5810` 键盘聚焦环，所有动态跳变数字启用 `tabular-nums`。

2. **统一 `<DrawerShell>` 抽屉隔离、`S10` 3×3 天赋树连线网格与单层互斥 UI**
   - **Given** `S07–S10` 四大策略抽屉与 `uiStore` 单层互斥纪律
   - **When** 玩家在任意时刻展开抽屉或弹出决策模态
   - **Then** `S07–S10` 共用 `DrawerShell.tsx`（统一宽度、高度、外层 `overflow-hidden` + 内层羊皮纸细轨滚动条 `.atlas-scrollbar`、独立 GPU 合成层防 WebGPU 黑影与切页残影），并严格遵循三态响应式高度限制：桌面 `≤ 38vh`（最大 `420px`）、移动竖屏 `≤ 52vh`、移动横屏 `≤ 72vh` 贴底 `44px` 导航条；
   - **And** 精修 `TalentsDrawer.tsx`（S10）3×3 天赋树为等高对齐网格，在 `T1 → T2 → T3` 间绘制清晰纵向黄铜连线与箭头指示，明确已解锁/可解锁/锁定状态；
   - **And** `uiStore` 严格保证任意时刻至多 1 个抽屉或 1 个模态弹窗或 1 个浮层（`activeDrawer` / `activePopover` / `targetingState` 互斥）。

3. **三态安全区响应式布局与 `≥ 72%` 连续地图可视面积**
   - **Given** 桌面宽屏（`≥ 1024px`）、移动竖屏（`< 768px`）与移动横屏（`height < 520px`）
   - **When** 渲染常驻 HUD 与底部行动栏
   - **Then** 在 `src/styles/theme.css` 与 `PlayableBoardView.tsx` 补齐三态响应式规则（含 `@media (max-height: 520px) and (orientation: landscape)`）：
     - 全贴边容器叠加 `env(safe-area-inset-top / right / bottom / left)`；
     - 桌面单行顶栏 `≤ 56px`、抽屉 `≤ 38vh`；
     - 移动竖屏紧凑顶栏 `≤ 76px`、高频操作沉底拇指区、抽屉 `≤ 52vh`；
     - 移动横屏单行顶栏 `44–48px`、行动/镜头条贴右侧安全区、底部 `44px` 精简抽屉条；
   - **And** 顶部 `S03` / `S05` 保持克制高度与 `pointer-events: none` 穿透，确保地图画布在三态屏幕均拥有 `≥ 72%` 连续可视面积。

4. **按住窥视地图（Peek Board）、`S11` 岔路让位与三级 `Esc` 键盘无障碍**
   - **Given** `S11`（岔路）、`S12`（落点抉择）、`S14`（债务赎身）与轻量 `S16` 设置壳
   - **When** 玩家按下键盘快捷键或点击「按住窥视地图」
   - **Then** `S12` 与 `S14` 右上角「按住窥视地图」按钮最小热区 `≥ 44×44px`，按住时弹窗降至 `opacity: 0.12` + `pointer-events: none`，松手/取消即刻恢复；`S14` 「宣告破产」按钮接入 `AtlasButton` `danger` `800ms` 长按确认；
   - **And** `S11 岔路抉择` 期间自动隐藏底部行动栏，以地图直接高亮选路为主、仅辅以极简提示条（无任何原始调试数字）；
   - **And** 键盘 `Esc` 严格执行三级退场优先级函数 `resolveEscapeAction(...)`：
     1. 取消选目标（`S13`）
     2. 关闭当前抽屉 / 顶栏浮层 / 浮桥预览 / 轻量设置窗（`S07–S10` / `S04` / `S05` / `S16`）
     3. 若当前无任何可关浮层且非 `S11` / `S14` / `S17` 强决策模态，呼出/关闭轻量 `S16` 系统设置菜单（`S11` 与 `S14` **严禁**被 `Esc` 跳过）；
   - **And** `tests/ui/hudPolicies.test.ts` 单测完整验证三级 `Esc` 状态机与 `AtlasButton` `250ms` 防连点 / `800ms` 长按策略，`pnpm test` 与 `pnpm build` 零错误通过。

## Tasks / Subtasks

- [x] Task 1: 封装 `AtlasButton` 三类标准按钮原语与三级 `Esc` 纯逻辑模块（AC: #1, #4）
  - [x] Subtask 1.1: 新建 `src/ui/primitives/AtlasButton.tsx`（含 `primary` `250ms` 防连点、`secondary`、`danger` 可选 `holdToConfirmMs` `800ms` 长按填充进度条、最小 `44×44px` 热区与 `2px` `#8C5810` 聚焦环）。
  - [x] Subtask 1.2: 新建 `src/ui/hudPolicies.ts`（纯 TS，可被 Node Vitest 零 DOM 单测）：实现 `resolveEscapeAction(input)` 严格三级退场决策函数与 `shouldHideBottomDockForPending(pendingKind)`。

- [x] Task 2: 精修 `DrawerShell`、`TalentsDrawer` 3×3 天赋树连线网格与三态安全区样式（AC: #2, #3）
  - [x] Subtask 2.1: 更新 `src/styles/theme.css`，补充三态响应式工具类（桌面 `38vh` / 竖屏 `52vh` / 横屏紧凑单行顶栏 `44–48px` 与右侧行动区安全区规则）及 `tabular-nums` / `.atlas-focus-ring` / `.atlas-hold-progress` 样式。
  - [x] Subtask 2.2: 更新 `src/ui/drawers/DrawerShell.tsx` 对齐三态高度上限并保证独立 GPU 合成层与 `overflow-hidden`。
  - [x] Subtask 2.3: 更新 `src/ui/drawers/TalentsDrawer.tsx` 为等高对齐 3 列 `T1 → T2 → T3` 纵向黄铜连线树形结构。

- [x] Task 3: 在 `PlayableBoardView.tsx` 接入 `S14` 长按破产、`S12`/`S14` `44px` 窥视地图、`S11` 隐藏底栏与三级 `Esc`（AC: #1, #3, #4）
  - [x] Subtask 3.1: 更新 `src/ui/PlayableBoardView.tsx`：接入 `resolveEscapeAction` 与轻量 `S16` 设置弹层开关（音频静音/减少动态预告将在 Story 3.4 接入完整双通道音频控件）；`S11` 期间自动隐藏底部行动栏；`S12` 与 `S14` 窥视地图按钮热区提升至 `≥ 44×44px`；`S14`「宣告破产」按钮接入 `AtlasButton variant="danger" holdToConfirmMs={800}`。
  - [x] Subtask 3.2: 在 `src/ui/PlayableBoardView.tsx` 顶部 `S03` 增加精简「菜单」入口（`≥ 44×44px`）打开轻量 `S16` 设置卡。

- [x] Task 4: 编写 Vitest 单测与全量回归构建验收（AC: #1–#4）
  - [x] Subtask 4.1: 新建 `tests/ui/hudPolicies.test.ts` 覆盖三级 `Esc` 全分支（含 `S11`/`S14` 不可被 `Esc` 跳过）与 `shouldHideBottomDockForPending`。
  - [x] Subtask 4.2: 运行 `pnpm test` 与 `pnpm build` 零错误通过。

### Review Findings

- [x] [Review][Patch] D1-A（已裁决）：保留 `S10 天赋抽屉` `tall` 一屏展示特例，同步在 Story 3.3 AC/Dev Notes 与 File List 明确记载该特例，并配合 P1 确保卡内按钮仍满足 `≥ 44px` [`src/ui/drawers/DrawerShell.tsx:35`, `src/ui/drawers/TalentsDrawer.tsx:45`]
- [x] [Review][Patch] P1：`TalentsDrawer` 天赋解锁按钮高度从 `min-h-[44px]` 退化为 `min-h-[34px]`，违反全端触控热区 `≥ 44×44 px` 约束 [`src/ui/drawers/TalentsDrawer.tsx:137`]
- [x] [Review][Patch] P2：`AtlasButton` 缺少 `min-w-[44px]`、多重触发 `startHold` 泄漏 RAF、长按中途 `disabled` 或 `onBlur` 失焦仍继续读条误触发 `onClick`、右键也可触发长按 [`src/ui/primitives/AtlasButton.tsx:46-156`]
- [x] [Review][Patch] P3：单层互斥与热键隔离缺口：`S16`（`settingsOpen`）未与抽屉/浮层/选目标及 `S12/S14/S17` 强决策模态互斥，打开 `S16` 时 `Space`/`1–4` 仍穿透触发游戏操作；`S16` 内「重新开启对局」为单击 `secondary` 按钮，绕过 `800ms` 长按保护 [`src/ui/PlayableBoardView.tsx:86,166-238,527,1604-1613`]
- [x] [Review][Patch] P4：`S12` / `S14`「按住窥视地图」按钮缺少 `setPointerCapture` 与 `window` `pointerup`/`blur` 兜底，松手漂移时可能永久卡在 `opacity-12 + pointer-events-none` 软锁态，且不支持键盘长按 [`src/ui/PlayableBoardView.tsx:871-880,1367-1376`]
- [x] [Review][Patch] P5：`S11 岔路抉择` 仅剩画布点击导致键盘不可达；且 `boardVisualModel.ts` 仍将 2–6 步未高亮节点映射为 `clickableNodeToOption`，误点远格看地价时会直接提交岔路移动 [`src/ui/PlayableBoardView.tsx:848-858`, `src/renderer/boardVisualModel.ts:137-159`]
- [x] [Review][Patch] P6：`.hud-top-landscape-compact` 未挂载到 `<header>`，`RivalGlancePopover` 漏叠 `var(--safe-right)`，底栏主按钮未接入 `AtlasButton variant="primary"`（250ms 防连点），且 `tests/ui/hudPolicies.test.ts` 缺少 AC #4 要求的 250ms/800ms 策略单测 [`src/styles/theme.css:256`, `src/ui/PlayableBoardView.tsx:396,788-810`, `src/ui/hud/RivalGlancePopover.tsx:79`, `tests/ui/hudPolicies.test.ts`]
- [x] [Review][Defer] W1：`CameraControlRail` 外壳同时叠加 `right-3` 与内边距 `safe-pad-right`（Story 3.2 遗留），横屏刘海区右侧内边距偏宽而非整体左移 [`src/ui/hud/CameraControlRail.tsx:29`] — deferred, pre-existing

## Dev Notes

- 与 Story 3.4 的衔接：本 Story 在 `PlayableBoardView.tsx` 中建立轻量 `S16` 设置弹层容器（含 `Esc` 三级退场闭环）；Story 3.4 会将双通道 `AudioManager`（BGM 歌单切歌/音量/静音、SFX 音量）与手动「减少动态模式」开关直接接入该 `S16` 设置弹层。
- 严格遵循 `project-context.md`：零原生系统 Emoji、全可点击热区 `≥ 44×44 px`、单层互斥 UI、动态数字 `tabular-nums`。
- Review 裁决特例（D1-A）：`S10 天赋树抽屉`（`TalentsDrawer.tsx`）采用 `DrawerShell` `tall` 变体（`min(74vh, 640px)`）以保证 3×3 天赋树连线一屏直读；其余 `S07–S09` 抽屉严格遵循 `.atlas-drawer-height`（桌面 `≤ 38vh` / 竖屏 `≤ 52vh` / 横屏 `≤ 72vh`）。

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 3.3]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-DaFuWen-2026-12-18/DESIGN.md#Layout & Spacing / Elevation & Depth / Components]
- [Source: _bmad-output/project-context.md#引擎与框架铁律 / 平台与构建规则]

## Dev Agent Record

### Agent Model Used

Gemini

### Debug Log References

- `pnpm test`：21/21 测试文件、124/124 测试用例全部通过（新增 `tests/ui/hudPolicies.test.ts`）。
- `pnpm build`：`tsc --noEmit && vite build` 零错误通过。

### Completion Notes List

- 交付三类标准按钮原语 `AtlasButton.tsx`（含 `primary` `250ms` 防连点、`danger` `800ms` 长按填充进度条）与三级 `Esc` 纯逻辑模块 `hudPolicies.ts`
- 完成 `DrawerShell` 三态高度纪律（桌面 `38vh` / 竖屏 `52vh` / 横屏 `72vh`）与 `TalentsDrawer` 3×3 天赋树 `T1 → T2 → T3` 纵向黄铜连线网格
- 在 `PlayableBoardView.tsx` 接入 `S14` 长按宣告破产、`S12`/`S14` `44px` 窥视地图、`S11` 隐藏底栏、顶栏「菜单」与轻量 `S16` 设置弹层

### File List

- `src/ui/primitives/AtlasButton.tsx`
- `src/ui/hudPolicies.ts`
- `src/styles/theme.css`
- `src/ui/drawers/DrawerShell.tsx`
- `src/ui/drawers/TalentsDrawer.tsx`
- `src/ui/hud/RivalGlancePopover.tsx`
- `src/ui/PlayableBoardView.tsx`
- `src/renderer/BoardRenderer.ts`
- `tests/ui/hudPolicies.test.ts`
