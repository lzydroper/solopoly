---
baseline_commit: 4ac5aea
---

# Story 3.2: 7 层手绘羊皮纸云海画布、高危过路费直读与双端手势相机（S02 / S06）

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 桌面与移动端玩家,
I want 在 7 层明亮通透的手绘浮空群岛海图上流畅缩放平移，一眼直读高危过路费、连携光脉、浮桥开合、路障与猜拳机器人奖池,
so that 我无需翻找菜单就能从海图本身看清全局攻防态势并快速导航。

## Acceptance Criteria

1. **7 层手绘羊皮纸云海场景图（`src/renderer/layers/` + `BoardRenderer.ts`）**
   - **Given** `DESIGN.md` Z-0 至 Z-2 分层视觉契约与 Story 3.1 的 `TextureAtlasCache` 纹理管线
   - **When** `BoardRenderer` 渲染 64–72 格《浮空群岛 v2.0》航海图
   - **Then** 完整拆分并按严格 Z 序挂载 7 层场景图模块：
     1. `SkyCloudLayer.ts`（Z-0）：晴空 `#DCEEF8` 基底 + 低不透明度手绘水彩漂浮云影（在非 `prefers-reduced-motion` 下由 Pixi `Ticker` 缓动漂移，零热路径分配与零日志）；
     2. `IslandTerrainLayer.ts`（Z-1）：按 6 岛节点分布自动计算平滑有机水彩岛屿底面（`DESIGN.md` 六岛水彩令牌）、手绘等高线双层复古墨线、向东南偏移的暖褐悬崖厚度影（`rgba(58, 43, 31, 0.14)`）、衬线岛屿名称标注与海图罗盘玫瑰装饰；
     3. `TopologyOverlayLayer.ts`（Z-2）：基础虚线/实线航海路网、同属相邻未抵押领地间的 `3–4px` 鎏金连携光脉（`#D4942A`）、7–8 座木石/符文浮桥（开启态实木桥板 `#7A4F2B` / 关闭态断裂虚线 `#7C6652` 与桥墩），且点击任意浮桥可弹出/更新浮桥连通双岛名与开合状态预览；
     4. `NodeTileLayer.ts`（Z-2）：64–72 格手绘地块底板、居中地形/建筑 `Sprite`、归属玩家色边与纹章角标、常驻状态微标（`★` 等级星 / `MAX` 皇冠、`⏳` 冷却、`🔒` 已抵押凹陷斜纹与锁徽、路障放置者纹章标、自动猜拳机器人图标及实时累计过路费奖池金徽）、以及高危过路费朱红警戒；
     5. `FogSecretLayer.ts`（Z-2）：10 处未勘探秘境的 `88%` `#F7F1E3` 手绘云雾覆盖层与绛紫罗盘问号徽（`badge_secret_fog`），首登揭开后消散；
     6. `TokenLayer.ts`（Z-2）：1–6 枚玩家棋子，带暖褐椭圆接触影、活跃玩家鎏金环与专属纹章 `Sprite`，同格多棋子自动按环形均布防重叠；
     7. `VfxLayer.ts`（Z-6）：选目标合法格翡翠高亮环、多岔路分支高亮航线与可达落点光环（同时为 Story 3.4 粒子/飘字预留清晰容器）。

2. **高危敌方过路费直读（纯函数判定 + 朱红双环 + 常驻标价牌）**
   - **Given** 任意归属敌方（`ownerId !== null && ownerId !== 'human'`）且未抵押的领地节点、人类当前净现金与 `calculateNodeToll`
   - **When** 计算节点视觉警戒状态
   - **Then** 抽出纯函数 `evaluateDangerToll(state, nodeId, config)`：当且仅当该节点满足 `实时过路费 >= Math.max(1, human.cash) * 0.30`（或人类现金 `<= 0` 且过路费 `> 0`）**或**为 `Lv.4 虹吸收税要塞`（`evolution === 'fortress'`）时判定为高危；
   - **And** 高危节点在 `NodeTileLayer` 上自动亮起 `#B52B24` 朱红双环警戒，并在节点旁挂出高对比红底反白等宽过路费标价牌（`#B52B24` 底 + `#FFFDF7` 等宽数字 + 警戒标）。

3. **双端统一 Pointer Events 相机（`CameraController.ts`）与右侧 `S06 CameraControlRail`**
   - **Given** 画布容器与 `CameraController`
   - **When** 桌面键鼠或移动触控操作地图缩放平移，或点击右侧镜头控制条
   - **Then** 画布与宿主容器强制锁定 `touch-action: none` 与 `overscroll-behavior: none`（屏蔽移动原生双击缩放与下拉刷新）；完整支持桌面左键拖拽 + 指针锚点滚轮缩放、移动单指拖拽 + 双指中点捏合缩放；缩放硬锁 `[0.22, 2.0]`，位移 `> 8px` 自动抑制节点误点并解除自动追踪；
   - **And** 新建右侧悬浮 `src/ui/hud/CameraControlRail.tsx`（S06）：纵向排列 5 枚 `≥ 44×44px`（间距 `≥ 8px`）手绘按钮——聚焦棋子（`F`，追踪态亮鎏金 `bg-primary`）、全图总览（`M`）、放大（`+`，步进 `1.25×`，触 `2.0×` 置灰禁用）、缩小（`-`，步进 `0.8×`，触 `0.22×` 置灰禁用）、快捷图鉴入口键（当前以非阻塞轻提示预告 E4 图鉴，保持无死链）；并支持键盘 `+`/`=`、`-` 快捷键。

4. **多岔路地图直接高亮与直点行进（`JUNCTION_CHOICE`）**
   - **Given** `gameState.pendingInteraction?.kind === 'JUNCTION_CHOICE'` 且为人类回合
   - **When** 玩家面临 2–3 条岔路分支抉择
   - **Then** `VfxLayer` / `BoardRenderer` 直接在地图画布上高亮所有合法分支首步节点及其前方 3–6 步路径与可达落点，并标注清晰分支色环；
   - **And** 玩家可**直接点击地图上任意高亮分支首步节点（或沿该分支专属路径上的高亮节点）立即派发 `CHOOSE_JUNCTION` 行进**；桌面悬停方向卡或分支节点时同步强化该分支高亮。

5. **桌面悬停 `120ms` 只读 `NodeHoverTooltip`、移动轻触详情卡与浮桥双岛预览**
   - **Given** 桌面鼠标悬停与移动端触控差异
   - **When** 桌面端鼠标悬停在任意节点上达 `120ms`（非拖拽态），或点击浮桥/节点
   - **Then** 新建 `src/ui/hud/NodeHoverTooltip.tsx`：仅桌面端（`pointerType === 'mouse'`）悬停 `120ms` 后呼出只读浮卡（`pointer-events: none`、最大宽 `240px`、自动避让视口边缘防裁切），展示地块名 + 地形手绘图标、归属玩家纹章、实时过路费拆解（基准/连携/咽喉/危机倍率）、预计产出与冷却状态；移出或开始拖拽/点击立即隐藏；
   - **And** 点击浮桥时在画布顶/下方展示轻量浮桥连通预览卡（连通双岛名 + 开启/关闭状态）；移动端轻触节点沿用/优化底部紧凑详情卡；
   - **And** 新增 `tests/renderer/boardLayersAndCamera.test.ts` 覆盖高危过路费纯函数判定、岔路路径高亮归属、相机缩放边界/步进/8px 拖拽阈值；`pnpm test` 与 `pnpm build` 零错误通过。

## Tasks / Subtasks

- [x] Task 1: 抽出渲染层纯计算辅助（高危过路费判定、岛屿有机轮廓、岔路路径高亮）与 7 层场景图模块（AC: #1, #2, #4）
  - [x] Subtask 1.1: 新建 `src/renderer/boardVisualModel.ts`（纯 TS，可被 Node Vitest 零 DOM 直接单测）：实现 `evaluateDangerToll(state, nodeId, config)`、`computeIslandHullPolygon(nodes)`、`buildJunctionHighlightMap(state, config)`（计算每条合法岔路分支的前方 3–6 步边与节点映射，以及节点归属到哪条 `optionIndex` 供地图直点派发 `CHOOSE_JUNCTION`）。
  - [x] Subtask 1.2: 新建 `src/renderer/layers/` 下 7 个标准场景图类：
    - `SkyCloudLayer.ts`（Z-0 晴空与缓动云影）
    - `IslandTerrainLayer.ts`（Z-1 六岛水彩轮廓、手绘等高线、东南悬崖暖影、衬线岛名与罗盘玫瑰）
    - `TopologyOverlayLayer.ts`（Z-2 航线、鎏金连携光脉、7–8 座浮桥开合态与点击预览回调）
    - `NodeTileLayer.ts`（Z-2 64–72 格地块、Sprite、归属纹章、状态微标、高危朱红双环与常驻过路费红牌）
    - `FogSecretLayer.ts`（Z-2 10 处未勘探秘境 `88%` `#F7F1E3` 云雾与绛紫问号徽）
    - `TokenLayer.ts`（Z-2 1–6 枚棋子、接触影、环形均布与纹章 Sprite）
    - `VfxLayer.ts`（Z-6 选目标合法格脉冲环与多岔路高亮路径/落点光环）

- [x] Task 2: 升级 `CameraController.ts` 与 `BoardRenderer.ts` 整合 7 层画布、悬停事件与岔路直点（AC: #1, #2, #3, #4, #5）
  - [x] Subtask 2.1: 升级 `src/renderer/CameraController.ts`：补充 `getZoom()`、`getCameraSnapshot()`（含 `zoom`、`canZoomIn`、`canZoomOut`）、`onChange` 回调、画布 `overscrollBehavior = 'none'` 与防双击缩放保护；确保 `zoomBy(1.25)` / `zoomBy(0.8)` 严格钳制 `[0.22, 2.0]`。
  - [x] Subtask 2.2: 重构 `src/renderer/BoardRenderer.ts` 挂载全部 7 层（`SkyCloudLayer` → `IslandTerrainLayer` → `TopologyOverlayLayer` → `NodeTileLayer` → `FogSecretLayer` → `TokenLayer` → `VfxLayer`）：
    - 接入 Pixi `Ticker` 驱动 `SkyCloudLayer` 低开销云影缓动（检测 `prefers-reduced-motion` 自动静止，零热路径日志与分配）；
    - 节点点击在 `JUNCTION_CHOICE`（人类回合）时直接识别高亮分支并派发 `CHOOSE_JUNCTION`；
    - 桌面端 `pointerover` / `pointerout` 带 `120ms` 延迟定时器发射悬停节点屏幕坐标至 `uiStore`（拖拽/离开/卸载立即清除定时器防泄漏）；
    - 浮桥点击发射连通双岛名与开合态至 `uiStore`；
    - 同步相机状态快照（`zoom` / `canZoomIn` / `canZoomOut` / `autoFollow`）至 `uiStore`。

- [x] Task 3: 实现 `S06 CameraControlRail`、`NodeHoverTooltip`、浮桥预览卡并接入 `PlayableBoardView.tsx`（AC: #3, #4, #5）
  - [x] Subtask 3.1: 扩展 `src/state/uiStore.ts`：新增非互斥只读表现状态 `hoveredNode: { nodeId, clientX, clientY } | null`、`bridgePreview: { bridgeId, name, fromIslandName, toIslandName, isOpen } | null`、`hoveredJunctionOptionIndex: number | null` 及 `cameraUi: { zoom, canZoomIn, canZoomOut, autoFollow }`。
  - [x] Subtask 3.2: 新建 `src/ui/hud/CameraControlRail.tsx`（S06）：右侧安全区悬浮 5 键竖条（聚焦 `F` 追踪态亮鎏金、全图 `M`、放大 `+`、缩小 `-`、图鉴快捷入口），全键 `≥ 44×44px`，极限态置灰禁用，零系统 Emoji。
  - [x] Subtask 3.3: 新建 `src/ui/hud/NodeHoverTooltip.tsx`：桌面只读悬停浮卡（`pointer-events: none`、自动视口边缘防裁切、展示地形图标/归属纹章/过路费拆解/产出/冷却）。
  - [x] Subtask 3.4: 更新 `src/ui/PlayableBoardView.tsx`：挂载 `<CameraControlRail />`、`<NodeHoverTooltip />`、浮桥预览轻条；补充 `+`/`=` 与 `-` 缩放快捷键；S11 岔路提示条支持与地图高亮分支双向联动（悬停方向选项同步高亮地图分支）。

- [x] Task 4: 编写 Vitest 单测与全量回归构建验收（AC: #1–#5）
  - [x] Subtask 4.1: 新建 `tests/renderer/boardLayersAndCamera.test.ts`：覆盖 `evaluateDangerToll`（`>=30%` 现金、`<30%` 安全、己方地免警戒、已抵押免警戒、`Lv.4` 要塞无视现金比例必亮警戒）、`computeIslandHullPolygon`（6 岛均生成闭合凸包）、`buildJunctionHighlightMap`（分支节点与前瞻路径映射正确）、相机缩放钳制与极限状态。
  - [x] Subtask 4.2: 运行 `pnpm test`（含 `boundaries.test.ts`）与 `pnpm build`，确保全部单测与生产构建零错误通过。

### Review Findings

- [x] [Review][Patch] P1: `BoardRenderer.ts` 的 `onTickerUpdate` 每帧调用 `window.matchMedia(...)`，违反热路径零分配红线，应缓存 `MediaQueryList` 并监听 `change` 事件 [src/renderer/BoardRenderer.ts:60]
- [x] [Review][Patch] P2: `CameraController.ts` 在 `pointermove` 热路径中高频创建临时数组与坐标对象，且滚轮缩放未清除残留悬停浮卡 [src/renderer/CameraController.ts:170]
- [x] [Review][Patch] P3: 未勘探秘境（Fog of War）在 `NodeTileLayer` 下方标签与 `PlayableBoardView` 选中节点简卡中泄露真实地块名与地貌 [src/renderer/layers/NodeTileLayer.ts:355]
- [x] [Review][Patch] P4: `NodeHoverTooltip.tsx` 直接 import `src/renderer/boardVisualModel.ts` 造成 `ui -> renderer` 跨层耦合，应将 `evaluateDangerToll` 下沉至 `src/engine/economy.ts` 并由 `boardVisualModel.ts` 重导出 [src/ui/hud/NodeHoverTooltip.tsx:4]
- [x] [Review][Patch] P5: `TopologyOverlayLayer.ts` 连携光脉判定漏校验 `isBuyableTerrain` 且未覆盖开启态浮桥两端的同属领地连携 [src/renderer/layers/TopologyOverlayLayer.ts:44]
- [x] [Review][Patch] P6: 浮桥预览条与图鉴预告条关闭按钮为 `min-h-[36px]`，低于 `>= 44×44px` 触控热区红线，且 `Escape` 未关闭这两类瞬态提示 [src/ui/PlayableBoardView.tsx:514]
- [x] [Review][Patch] P9: `BoardRenderer.ts` 的 `useGameStore.subscribe` 漏订阅 `isPlaybackBusy`，导致棋子步进播演结束时 S11 岔路地图高亮可能不自动刷新 [src/renderer/BoardRenderer.ts:168]

## Dev Notes

### 现有代码审计与 UPDATE 文件防回归清单

1. **`src/renderer/BoardRenderer.ts`（Story 3.1 后为 510 行左右）**
   - **当前状态**：已接入 `TextureAtlasCache` 与 Sprite 复用，但仅有 3 个裸 `Container`（`edgesLayer` / `nodesLayer` / `tokensLayer`），无晴空云影、无 6 岛水彩底面与等高线、无高危过路费红环/红牌、无云雾层、无岔路路径高亮与悬停提示。
   - **本 Story 变更**：完整重构为 7 层场景图模块（`src/renderer/layers/*.ts`），保留 `TextureAtlasCache` 预烘培、共享纹理零误毁策略（`texture: false, textureSource: false`）、`visualTokenOverrides` 逐格步进与 S13 选目标点击。
   - **必须保留**：`src/renderer/` 严禁反向 import `src/ui/` 或 `react`（与 UI 通信一律通过 `useUiStore` 或 `runtimeBus`）；热路径（Pixi `Ticker` / `pointermove`）严禁调用 `logger.*` 或高频 `new` 对象。

2. **`src/renderer/CameraController.ts`（208 行）**
   - **当前状态**：已实现基础 Pointer Events 拖拽、`> 8px` 阈值、双指捏合与滚轮锚点缩放，但未暴露当前缩放比/极限态，也未设置 `overscrollBehavior = 'none'`。
   - **本 Story 变更**：补齐 `overscrollBehavior = 'none'`、`getCameraSnapshot()`、`onStateChange` 回调，支持 `S06` 按钮 `1.25×` / `0.8×` 步进缩放并在极限值禁用。
   - **必须保留**：`wasDragGesture()` 防拖拽后误触节点、`onManualControl` 解除自动追踪、`pointercancel` / `blur` 清理防指针卡死。

3. **`src/state/uiStore.ts`（63 行）**
   - **当前状态**：管理 `activeDrawer` / `activePopover` / `targetingState` 单层互斥。
   - **本 Story 变更**：新增只读表现态 `hoveredNode`、`bridgePreview`、`hoveredJunctionOptionIndex`、`cameraUi`（不影响抽屉/浮层单层互斥逻辑，打开弹窗或清场时一并清零瞬态预览）。

4. **`src/ui/PlayableBoardView.tsx`**
   - **当前状态**：右侧有简陋的 3 个硬编码相机按钮，无 `S06 CameraControlRail`，无 `NodeHoverTooltip`，无浮桥预览，S11 岔路仅靠文字按钮。
   - **本 Story 变更**：替换为标准 `<CameraControlRail />`，挂载 `<NodeHoverTooltip />` 与浮桥连通预览条，S11 岔路增加「可直接点击地图高亮分支行进」提示与悬停联动。

### Project Structure Notes

- 新增文件：
  - `src/renderer/boardVisualModel.ts`
  - `src/renderer/layers/SkyCloudLayer.ts`
  - `src/renderer/layers/IslandTerrainLayer.ts`
  - `src/renderer/layers/TopologyOverlayLayer.ts`
  - `src/renderer/layers/NodeTileLayer.ts`
  - `src/renderer/layers/FogSecretLayer.ts`
  - `src/renderer/layers/TokenLayer.ts`
  - `src/renderer/layers/VfxLayer.ts`
  - `src/ui/hud/CameraControlRail.tsx`
  - `src/ui/hud/NodeHoverTooltip.tsx`
  - `tests/renderer/boardLayersAndCamera.test.ts`
- 修改文件：
  - `src/renderer/CameraController.ts`
  - `src/renderer/BoardRenderer.ts`
  - `src/state/uiStore.ts`
  - `src/ui/PlayableBoardView.tsx`

### Project Context Rules

- PixiJS v8 命令式隔离，严禁 `@pixi/react`，严禁 `src/renderer/` 反向 import `src/ui/`。
- 热路径（`Ticker` / `pointermove`）零日志、零高频 `new` 分配。
- 画布锁定 `touch-action: none` + `overscroll-behavior: none`，缩放 `[0.22, 2.0]`，位移 `> 8px` 抑制误点并解除追踪。
- 全按钮热区 `≥ 44×44 px`（间距 `≥ 8px`），贴边 HUD 叠加安全区，零原生系统 Emoji，动态数字启用 `tabular-nums`。

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 3.2]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-DaFuWen-2026-12-18/DESIGN.md#Elevation & Depth / Components (camera-control-rail, map-node-tile, map-synergy-bridge, node-hover-tooltip)]
- [Source: _bmad-output/game-architecture.md#D4 · 地图渲染、SVG 与相机 / 项目目录结构]
- [Source: _bmad-output/project-context.md#性能与内存规则 / 平台与构建规则]

## Dev Agent Record

### Agent Model Used

Gemini

### Debug Log References

- `pnpm test`：20/20 测试文件、121/121 测试用例全部通过（新增 `tests/renderer/boardLayersAndCamera.test.ts`）。
- `pnpm build`：`tsc --noEmit && vite build` 零错误通过。

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- 完成 7 层手绘羊皮纸云海场景图拆分（`SkyCloudLayer` / `IslandTerrainLayer` / `TopologyOverlayLayer` / `NodeTileLayer` / `FogSecretLayer` / `TokenLayer` / `VfxLayer`）并接入 `BoardRenderer.ts`
- 实现高危敌方过路费直读（`evaluateDangerToll` 纯函数 + `#B52B24` 朱红双环 + 常驻红底反白等宽标价牌）
- 升级 `CameraController.ts`（`touch-action: none`、`overscroll-behavior: none`、`0.22×–2.0×` 缩放与极限态同步）并交付右侧 `S06 CameraControlRail`
- 实现 S11 多岔路地图分支高亮与直点行进、桌面端 `120ms` 只读 `NodeHoverTooltip` 及浮桥双岛连通预览

### File List

- `src/renderer/boardVisualModel.ts`
- `src/renderer/layers/SkyCloudLayer.ts`
- `src/renderer/layers/IslandTerrainLayer.ts`
- `src/renderer/layers/TopologyOverlayLayer.ts`
- `src/renderer/layers/NodeTileLayer.ts`
- `src/renderer/layers/FogSecretLayer.ts`
- `src/renderer/layers/TokenLayer.ts`
- `src/renderer/layers/VfxLayer.ts`
- `src/renderer/CameraController.ts`
- `src/renderer/BoardRenderer.ts`
- `src/state/uiStore.ts`
- `src/ui/hud/CameraControlRail.tsx`
- `src/ui/hud/NodeHoverTooltip.tsx`
- `src/ui/PlayableBoardView.tsx`
- `tests/renderer/boardLayersAndCamera.test.ts`
