# Story 5.2: 零外部 CDN 离线打包、帧率/内存/体积硬预算达标与架构红线审计

Status: done
baseline_commit: 4f6f805

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 桌面与移动端玩家,
I want 在 4G 或弱网环境下不到 2 秒即可离线秒开游戏，且中后期满建筑连玩不掉帧、手机浏览器不闪退,
so that Web 端策略游戏拥有接近原生客户端的顺滑稳定体验。

## Acceptance Criteria

1. **零外部 CDN 离线打包、分包优化与体积/Tree-Shake 硬预算**
   - **Given** 定标完成后的 v1.0 完整工程与 `pnpm build` 生产产物 `dist/`
   - **When** 对构建产物、首屏关键路径与网络请求执行体积与离线合规审计
   - **Then** 静态产物体积全部达标：
     - 视觉、矢量与非 BGM 静态产物总计（`dist/` 排除 `assets/audio/bgm/` 与 `assets/audio/sfx/` 后的全部 JS/CSS/HTML/视觉资源）`≤ 3 MB`；
     - 通过 `PlayableBoardView` 路由级 `React.lazy` 懒加载与 Vite 8 `build.rolldownOptions.output.codeSplitting`（拆分 `vendor-pixi`、`vendor-react`、`vendor-zod` 等独立缓存块），将首屏进入 S01 大厅的关键 JS 路径与 PixiJS 引擎解耦，消除同步 1 MB+ 单块阻塞；
     - 交互 SFX 静态资源（`public/assets/audio/sfx/` 及 `dist/assets/audio/sfx/`，若存在）总计 `≤ 500 KB`（当前 Web Audio 合成 0 KB 静态资源）；
     - BGM 单首 `≤ 8 MB`（现有 4 首 `2.95–4.15 MB`），严格通过 HTML5 `<audio preload="none">` 按需流式加载、不计入首屏关键加载体积、全代码库零 `decodeAudioData` 整首解码；
   - **And** 静态产物扫描（`dist/`、`index.html`、`public/`、`src/`）与本地 `vite preview` 运行时网络面板确认**零外部 CDN 请求**（零外链字体、零外链脚本、零外部域名资源加载；`public/_headers` CSP 锁定 `'self'`）；
   - **And** `src/ui/debug/` 调试抽屉及 DEV 专属符号（`DebugDrawer`、`devForcedDice`、`setDevForcedDice`、`applyDevGameState`、`findRngStateForForcedDice`）在 `dist/assets/*.js` 中 **100% Tree-Shake 剔除**。

2. **运行时帧率（60 FPS）、内存预算（桌面 `≤ 250 MB` / 移动 `≤ 150 MB`）与 `< 50 ms` 存盘硬达标**
   - **Given** 中后期满建筑（64–72 格高建筑密度 + 连携光脉 + 浮桥 + 高危标价牌）+ 6 棋子连续步进 + 拖拽缩放 + 金币粒子爆发压力场景
   - **When** 完成渲染热路径分层脏检查、GPU 纹理生命周期治理、对象池批渲染与冷启动惰性水合优化，并执行压测与基准验证
   - **Then** 彻底根治渲染热路径冗余重建与显存泄漏：
     - `BoardRenderer` 实现分层精细脏检查（纯函数可测）：棋子步进（仅 `visualTokenOverrides` 变化）与 S11 岔路悬停（仅 `hoveredJunctionOptionIndex` 变化）**跳过** `TopologyOverlayLayer`、`NodeTileLayer`、`FogSecretLayer` 重建，仅更新受影响层；`TokenLayer` 仅在激活状态或纹章纹理就绪态变更时重建棋子视觉子容器；
     - `BoardRenderer.dispose()` 完整释放全部 7 个图层（含 `SkyCloudLayer` 的 4 张自定义 Canvas GPU 纹理），消除返回大厅再开局的 GPU 显存泄漏；
     - 统一经 `detectPlatformConfig()`（`src/config/platform.ts`）管理端侧 DPR 封顶（`≤ 2`）、移动端 Pixi `Text` 光栅化分辨率收紧（避免移动端 `resolution = 4` 触发 4× GPU 纹理膨胀）与移动端 `50%` 粒子上限裁剪；
     - `VfxLayer` 粒子通道升级为 PixiJS v8 `ParticleContainer` + 固定容量 `Particle` 对象池（共享单纹理批渲染，桌面 64 / 移动 32 / `prefers-reduced-motion` 为 0，热路径 `update()` 零分配零日志）；
     - 解决 `deferred-work.md` **DF1**：`src/state/gameStore.ts` 移除模块导入期同步执行的 `gamePersistence.loadActiveRun()` 全量 Zod 校验，冷启动 S01 大厅仅经 `readActiveRunSummary()` 快速读取摘要头，点击「继续上次战局」时再全量校验与 `hydrateSavedRun()`；
   - **And** 自动存盘基准验证完整 66 格中后期满建筑状态序列化与落盘耗时持续 `< 50 ms`（P95 `< 50 ms`）；桌面与移动压测稳定维持 `60 FPS`（帧耗时 `≤ 16.6ms`）、常驻内存控制在桌面 `≤ 250 MB` / 移动 `≤ 150 MB`。

3. **架构红线与禁做回归项全量静态审计与自动化 CI 守卫**
   - **Given** 完整 `src/`、`public/`、`index.html` 与 `tests/` 代码库
   - **When** 执行全量架构红线静态审查并运行测试套件
   - **Then** 修复已识别的两处架构/SSOT 瑕疵：
     - **SSOT 净化**：`src/ui/lobby/lobbyModel.ts` 移除硬编码 `[10000, 15000, 25000]` 与 `15000`，改为直接引用 `DEFAULT_BALANCE_CONFIG.cashGoalPresets` 与 `DEFAULT_BALANCE_CONFIG.defaultCashGoal`；全量复核 `src/ui/` 与 `src/renderer/` 无其他硬编码规则数值或公式；
     - **单向依赖净化（`deferred-work.md` F2）**：将 `AtlasIconId` 及子图标联合类型下沉至 `src/types/icons.ts`（`src/assets/svg/index.ts` 保留重导出兼容），使 `src/storage/compendium.ts` 仅依赖 `src/types/` 而不触碰 `src/assets/`，并将 `assets` 加入 `tests/engine/boundaries.test.ts` 的 `src/storage/` 禁导入守卫；
   - **And** 全量红线守卫 100% 通过并固化至自动化测试：
     - `src/engine/` 与 `src/ai/` 中 `Math.random` 为 `0` 命中、无 React/Pixi/Zustand/DOM/browser 反向依赖；
     - `src/renderer/` 与 `src/ai/` 中热路径 `logger.*` 为 `0` 命中；
     - `src/ui/` 与 `src/renderer/` 中原生系统 Emoji（`\p{Extended_Pictographic}`）为 `0` 命中、无硬编码平衡数值；
     - `src/audio/` 与 `src/config/bgmPlaylist.ts` 严守 HTML5 Audio `preload = 'none'` 且全仓库 `decodeAudioData` 为 `0` 命中；
     - 全仓库零禁做回归项：无「总估值分 / 40,000 估值进度条」、无亲身强买「原主加价反制弹窗」、无「一键快进 / `1x/2x/4x` 倍速切换」按钮或 API。

4. **可重复自动化预算审计 CLI（`pnpm audit:budget`）、单测与审计报告沉淀**
   - **Given** 零新增第三方运行时依赖的纯 Node/TypeScript 工程
   - **When** 执行 `pnpm verify`（`pnpm test && pnpm build`）与 `pnpm audit:budget`
   - **Then** 新增 `scripts/budgetAuditCore.ts` 与 `scripts/audit-budget.ts`（在 `package.json` 注册 `"audit:budget": "node --experimental-strip-types scripts/audit-budget.ts"`，避免与 pnpm 内置 `pnpm audit` 命令冲突），一键输出并硬校验：
     - `dist/` 分项体积与 gzip 估算（视觉与非 BGM 包 `≤ 3 MB`、SFX `≤ 500 KB`、BGM 单首 `≤ 8 MB`、首屏大厅入口 chunk 体积）；
     - 零外部 CDN URL 扫描（`dist/` + `index.html` + `src/`）；
     - 生产包零 DEV 调试符号 Tree-Shake 检验；
     - 架构红线与禁做回归项静态扫描；
     - 66 格中后期满建筑状态自动存盘 P95 耗时基准（`< 50 ms`）；
     任一硬预算超标时脚本返回非 0 退出码；
   - **And** 新增对应 Vitest 单元测试（`tests/audit/budgetAudit.test.ts` 覆盖审计核心正常/失败分支；`tests/renderer/renderBudget.test.ts` 覆盖分层脏检查跳过率、`ParticleContainer` 桌面/移动/reduced-motion 粒子预算与平台文本分辨率策略）；
   - **And** 沉淀量化实测报告 `_bmad-output/implementation-artifacts/5-2-perf-budget-audit-report.md`（清晰区分自动化静态/基准数据与浏览器实测数据），且 `pnpm verify` 与 `pnpm audit:budget` 100% 通过。

## Tasks / Subtasks

- [x] Task 1: 架构红线与 SSOT 净化（AC: #3）
  - [x] Subtask 1.1: 新建 `src/types/icons.ts`，迁入 `TerrainIconId`、`BuildingIconId`、`ItemIconId`、`RelicIconId`、`OuterIslandId`、`StampIconId`、`CrestIconId`、`BadgeIconId`、`AtlasIconId`；在 `src/assets/svg/index.ts` 中重导出上述类型以维持既有导入兼容；更新 `src/storage/compendium.ts` 改为仅从 `../types/icons.ts` 导入 `AtlasIconId`（解决 `deferred-work.md` F2）。
  - [x] Subtask 1.2: 更新 `src/ui/lobby/lobbyModel.ts`，将 `CASH_GOAL_PRESETS` 与 `DEFAULT_LOBBY_DRAFT.cashGoal` 改为直接绑定 `DEFAULT_BALANCE_CONFIG.cashGoalPresets` 与 `DEFAULT_BALANCE_CONFIG.defaultCashGoal`，并全量复查 `src/ui/` 与 `src/renderer/` 是否残留硬编码规则数值。
  - [x] Subtask 1.3: 扩展 `tests/engine/boundaries.test.ts`：
    - 将 `assets` 加入 `src/storage/` 禁导入规则；
    - 新增全量红线守卫断言：`src/renderer/` 与 `src/ai/` 零 `logger.*`；全仓库零 `decodeAudioData` 且 `audioManager.ts` 保持 `preload = 'none'`；`src/` + `index.html` + `public/` 零外部 CDN URL（排除 SVG XML 命名空间 `http://www.w3.org/2000/svg`）；全代码库零禁做回归符号/文案（总估值分、原主加价反制、一键快进、多倍速切换 API/按钮）。

- [x] Task 2: 首屏 TTI 与离线分包优化（AC: #1, #2）
  - [x] Subtask 2.1: 更新 `src/state/gameStore.ts` 解决 `deferred-work.md` **DF1**：移除模块顶层同步调用 `gamePersistence.loadActiveRun()` 的 `resolveInitialGameState()`，改为直接以轻量 `createInitialGameState(DEFAULT_OPTIONS, DEFAULT_GAME_CONFIG)` 初始化；确保大厅通过 `LobbyView` 的 `readActiveRunSummary()` 零全量 Zod 校验展示续玩卡，仅在点击「继续上次战局」时执行 `loadActiveRun()` + `hydrateSavedRun()`，同时回归确认 `tests/storage/persistence.test.ts` 等全部测试通过。
  - [x] Subtask 2.2: 更新 `src/App.tsx`，将 `PlayableBoardView` 改为 `React.lazy(() => import('./ui/PlayableBoardView.tsx').then((m) => ({ default: m.PlayableBoardView })))` 并包裹 `<Suspense>` 与轻量羊皮纸主题兼容加载占位（零原生 Emoji、遵循 `bg-surface-sky` / `text-ink-primary` 令牌），使首屏进入 S01 大厅不再同步下载 PixiJS 与全部局内 HUD/抽屉代码。
  - [x] Subtask 2.3: 更新 `vite.config.ts`，采用 Vite 8.4 原生 `build.rolldownOptions.output.codeSplitting`（禁止使用已废弃的 `rollupOptions`/`manualChunks`）拆分 `vendor-pixi`、`vendor-react`、`vendor-zod` 缓存块，配合 `pnpm build` 验证单块体积显著下降、所有 chunk 无循环警告且 `DebugDrawer` / DEV 符号仍 100% Tree-Shake 剔除。

- [x] Task 3: PixiJS 渲染热路径分层脏检查、GPU 显存治理与 `ParticleContainer` 池化（AC: #2）
  - [x] Subtask 3.1: 在 `src/renderer/boardVisualModel.ts`（或新建轻量纯模块 `src/renderer/renderDirtyFlags.ts`）提取可单测的分层脏检查模型 `BoardRenderKeySnapshot` 与 `computeBoardLayerDirtyFlags(prev, next)`，精确划定各图层依赖切片：
    - `topology`: `mapId`, `theme`, `nodesRef`, `bridgesRef`
    - `nodes`: `mapId`, `theme`, `nodesRef`, `bridgesRef`, `turn`, `weather`, `humanCash`, `humanStampsKey`, `humanBankrupt`, `selectedNodeId`, `targetingState`, `debtDisposalOverlay`, `textureCacheVersion`
    - `fog`: `mapId`, `theme`, `secretDiscoveredMask`, `textureCacheVersion`
    - `tokens`: `playerOrder`, `activePlayerId`, `isGameOver`, `playersRef`, `visualTokenOverrides`, `textureCacheVersion`
    - `highlights`: `targetingState`, `junctionKey`, `hoveredJunctionOptionIndex`, `debtDisposalOverlay`, `debtNodesRef`（仅在 `debtDisposalOverlay !== null` 时关注 `nodesRef`）
  - [x] Subtask 3.2: 更新 `src/renderer/BoardRenderer.ts`：
    - 接入分层脏检查，使棋子多步动画（仅 `visualTokenOverrides` 变化）与 S11 岔路悬停（仅 `hoveredJunctionOptionIndex` 变化）跳过 `TopologyOverlayLayer`、`NodeTileLayer`、`FogSecretLayer` 重建；
    - 复用 `detectPlatformConfig()`（`src/config/platform.ts`）替代内联 `window.innerWidth < 768` 与 `Math.min(window.devicePixelRatio || 1, 2)`，并在 `BoardRenderer.dispose()` 中完整调用全部 7 个图层的 `.dispose()`（彻底消除 `SkyCloudLayer` 4 张自定义 Canvas GPU 纹理泄漏）；
    - 在 `preloadBoardEssentials()` 完成后递增 `textureCacheVersion` 触发一次精准刷新，同时在 `board:reset` 时重置脏检查缓存。
  - [x] Subtask 3.3: 更新 `src/renderer/layers/TokenLayer.ts` 与 `src/renderer/layers/NodeTileLayer.ts` / `IslandTerrainLayer.ts` / `VfxLayer.ts`：
    - `TokenLayer.render()` 缓存每枚棋子的 `lastRenderedActive` 与 `lastRenderedHasCrest`，仅当状态变化时重建 `bodyContainer` 子节点，普通步进仅更新 `targetX/targetY` 与 `hopProgress`；
    - 统一文本光栅化分辨率策略函数（如 `computeMapTextResolution(platform)`：移动端严格 `≤ 2`，桌面端 `≤ 3`），替换 3 处硬编码 `Math.min(4, Math.max(3, ...))` 以守住移动端 `≤ 150 MB` GPU 显存预算；
    - `VfxLayer` 粒子池迁移至 PixiJS v8 `ParticleContainer` + `Particle`（共享单枚 16×16 手绘圆形 `Texture`，无 DOM 时安全回退 `Texture.WHITE`，并在 `dispose()` 销毁自建纹理），保持桌面 64 / 移动 32（50% 裁剪）/ `reducedMotion` 为 0 的硬预算与热路径 `update()` 零分配零日志。

- [x] Task 4: 实现可重复自动化预算审计脚本 `pnpm audit:budget` 与单测（AC: #1, #2, #3, #4）
  - [x] Subtask 4.1: 新建 `scripts/budgetAuditCore.ts`（纯 Node 内置模块实现，零新增依赖），导出可单测的审计函数：
    - `auditDistBudgets(distDir)`：统计并硬校验视觉与非 BGM 包 `≤ 3 MB`、SFX `≤ 500 KB`、BGM 单首 `≤ 8 MB`、首屏 HTML 入口同步引用的 JS/CSS 体积（含 raw 与 gzip 估算）；
    - `auditZeroCdn(projectRoot, distDir)`：扫描 `index.html`、`public/_headers`、`src/` 与 `dist/`（排除 SVG XMLNS 与第三方库注释许可声明，严抓 `<script src="http">`/`<link href="http">`/`@import url("http")`/`fonts.googleapis`/`cdn.`/运行时外链 URL）；
    - `auditDevTreeShake(distDir)`：验证 `dist/assets/*.js` 中 `DebugDrawer`、`devForcedDice`、`setDevForcedDice`、`applyDevGameState`、`findRngStateForForcedDice` 为 `0` 命中；
    - `auditStaticRedlines(projectRoot)`：汇总校验 `Math.random`、热路径 `logger.*`、`decodeAudioData`、HTML5 BGM `preload="none"`、原生 Emoji 与禁做回归项；
    - `benchmarkPersistenceWrite()`：构造 66 格中后期满建筑（全员 6 棋子、大量领地/进化/浮桥/道具/挂起态）`GameState`，使用内存 `StorageLike` 连续执行 50 次 `PersistenceManager.saveActiveRun()`，断言 P95 与单次最大耗时均 `< 50 ms`。
  - [x] Subtask 4.2: 新建 `scripts/audit-budget.ts` CLI 入口（支持 `--json` 与 `--help`），并在 `package.json` 中注册 `"audit:budget": "node --experimental-strip-types scripts/audit-budget.ts"`。
  - [x] Subtask 4.3: 新建 `tests/audit/budgetAudit.test.ts`（使用临时目录夹具验证通过分支与超体积/含外链 CDN/含 DEV 残留/红线违例失败分支，以及存盘 `< 50 ms` 基准）与 `tests/renderer/renderBudget.test.ts`（验证分层脏检查跳过率、`VfxLayer` `ParticleContainer` 桌面/移动 50% 裁剪/reduced-motion=0 粒子预算、文本分辨率端侧封顶与 `BoardRenderer` 显存清理）。

- [x] Task 5: 执行全量验证、运行时审计与报告沉淀（AC: #1, #2, #3, #4）
  - [x] Subtask 5.1: 串行执行 `pnpm verify`（`pnpm test && pnpm build`）与 `pnpm audit:budget`，确认全部测试、TypeScript 检查、构建与硬预算审计 100% PASS。
  - [x] Subtask 5.2: 若环境具备本地预览/浏览器检查能力，启动 `pnpm preview` 实测 `dist/` 的零外部网络请求、冷启动渲染、多棋子步进/缩放/粒子交互 FPS 与堆内存占用；无论是否执行浏览器实测，均如实记录所有可复现数据至 `_bmad-output/implementation-artifacts/5-2-perf-budget-audit-report.md`（明确区分自动化 CLI/基准测量项与实时浏览器观测项，严禁虚报未实测指标）。
  - [x] Subtask 5.3: 同步更新 `_bmad-output/implementation-artifacts/deferred-work.md`（标记 `DF1` 与 `F2` 已在 Story 5.2 解决，保留用户决策项 `D1` 与后续重构项 `F1`/`DF2`）。

## Dev Notes

### 现有代码实查与必保行为（CRITICAL — 禁止破坏既有功能）

1. **`src/App.tsx`（UPDATE）**
   - **当前状态**：第 8 行同步静态导入 `PlayableBoardView`，导致冷启动 S01 大厅时把整个 PixiJS 引擎和全部局内 UI 打包进了 `1,078 KB` 的单一 `dist/assets/index-*.js`。同时负责全局 `boardTheme`、`toastQueue`、音频持久化监听、以及 `import.meta.env.DEV` 保护下的 `DevDebugDrawer` 懒加载。
   - **本 Story 变更**：将 `PlayableBoardView` 改为 `React.lazy(() => import('./ui/PlayableBoardView.tsx').then((m) => ({ default: m.PlayableBoardView })))`，在 `activeScreen !== 'lobby'` 分支外包裹 `<Suspense fallback={...}>`（简洁羊皮纸/星海主题加载屏，零原生 Emoji）。
   - **必须保留**：`DevDebugDrawer` 的 `import.meta.env.DEV` 守卫、`gamePersistence.flushPendingNotices()` 先于 `loadSettings()` 的启动顺序、大厅态 `activeToast` 展示与全局音频/主题监听。

2. **`vite.config.ts`（UPDATE）**
   - **当前状态**：无代码分割配置，所有第三方库与业务代码合入单块 `index-*.js`（`1,078 KB`）。
   - **本 Story 变更**：使用 **Vite 8.4（Rolldown `1.5.1`）原生 API** `build.rolldownOptions.output.codeSplitting` 拆分核心 vendor 块（例如 `vendor-pixi` 匹配 `/node_modules[\\/]pixi\.js/`，`vendor-react` 匹配 `/node_modules[\\/](react|react-dom|scheduler)/`，`vendor-zod` 匹配 `/node_modules[\\/]zod/`）。
   - **关键版本坑点**：经核验 `node_modules/vite/dist/node/index.d.ts` 与 `rolldown@1.5.1` 类型定义，Vite 8 已将 `build.rollupOptions` 标记为 `@deprecated`（改用 `build.rolldownOptions`），且 Rolldown 已将 `output.manualChunks` / `output.advancedChunks` 标记为 `@deprecated`（改用 `output.codeSplitting: { groups: [...] }`）。
   - **必须保留**：`server.allowedHosts`、`preview.allowedHosts`、`build.target: 'es2022'`、`build.sourcemap: false` 以及 `test`（Vitest `environment: 'node'`, `maxWorkers: 2`）配置。

3. **`src/state/gameStore.ts`（UPDATE — 解决 `deferred-work.md` DF1）**
   - **当前状态**：第 389–397 行模块加载期立即调用 `resolveInitialGameState()` → `gamePersistence.loadActiveRun()` 执行全量 JSON 解析与 Zod 校验；且 `compendiumUnseenCount` 在模块初始化期读取 `readCurrentCompendium()`。
   - **本 Story 变更**：移除模块顶层 `gamePersistence.loadActiveRun()` 同步读档，直接用 `createInitialGameState(DEFAULT_OPTIONS, DEFAULT_GAME_CONFIG)` 初始化占位态；冷启动大厅继续经 `LobbyView` 的 `resolveLobbyResumeCard(gamePersistence)`（走快速摘要头 `readActiveRunSummary()`）渲染续玩卡，点击续玩时调用 `loadActiveRun()` + `hydrateSavedRun()`。
   - **必须保留**：`pagehide` / `beforeunload` / `visibilitychange` 卸载冲刷钩子、`hydrateSavedRun()` 对 `nextClientSeq` / `runEndSummary` / `devForcedDice` 的完整同步重置、以及 `import.meta.env.DEV` 对 DEV 动作的 Tree-Shake 守卫（Story 5.1 P4 成果绝不可回退）。

4. **`src/renderer/BoardRenderer.ts` 与各图层（UPDATE）**
   - **当前状态**：
     - `BoardRenderer.renderFromState()` 每次触发（包括 AI/人类每 `220ms/260ms` 步进更新 `visualTokenOverrides`、或 S11 岔路悬停更新 `hoveredJunctionOptionIndex`）都会无条件调用 `topologyOverlayLayer.render()`、`nodeTileLayer.render()`（销毁并重建全部 66 个节点的 `Container`/`Graphics` 与 ~100 个 `resolution = 4` 的 Pixi `Text`！）、`fogSecretLayer.render()`、`tokenLayer.render()` 与 `vfxLayer.renderHighlights()`。
     - `BoardRenderer.dispose()` 调用 `this.app.destroy(true, { children: true, texture: false, textureSource: false })` 但**未调用 7 个图层的 `.dispose()`**，导致 `SkyCloudLayer` 持有的 4 张自定义 Canvas GPU `Texture`（512×512×2 + 256×256 + 32×32 ≈ 2.25 MB）在返回大厅后永久泄漏。
     - `NodeTileLayer.ts:18`、`IslandTerrainLayer.ts:191/286`、`VfxLayer.ts:101` 均硬编码 `Math.min(4, Math.max(3, Math.ceil(dpr * CAMERA_ZOOM_MAX)))`，在移动端产生 4× 高分辨率文本纹理压力。
     - `VfxLayer.ts:91-99` 使用 64 个独立 `Graphics` 模拟粒子，尚未迁移为 PixiJS v8 `ParticleContainer` + `Particle` 单 Draw Call 批渲染。
   - **本 Story 变更**：
     - 引入纯函数可测的分层脏检查 `computeBoardLayerDirtyFlags`；
     - `BoardRenderer.dispose()` 显式调用 7 个图层 `.dispose()`（注意在 `this.app.destroy()` 之前或安全判空后释放自定义纹理，避免重复销毁报错）；
     - 统一使用 `detectPlatformConfig()` 控制 DPR、移动判定与文本分辨率上限（移动 `≤ 2`，桌面 `≤ 3`）；
     - `VfxLayer` 粒子层切换为 PixiJS v8 `ParticleContainer` + `Particle` 对象池（已实测 `pixi.js v8.23.0` 原生导出 `ParticleContainer` 与 `Particle`，支持 `dynamicProperties: { position: true, scale: true, color: true }` 及 `x/y/scaleX/scaleY/tint/alpha`，无 DOM 时安全回退 `Texture.WHITE`）；
     - `TokenLayer` 缓存 `lastRenderedActive` 与 `lastRenderedHasCrest`，避免每步销毁重建棋子视觉树。
   - **必须保留**：7 层场景图 Z 序（`SkyCloudLayer` 独立挂 `stage` 底层，`IslandTerrainLayer → TopologyOverlayLayer → NodeTileLayer → FogSecretLayer → TokenLayer → VfxLayer` 挂 `world`）、`getTelemetry()` 接口（供 Story 5.1 DEV 抽屉消费）、`handleNodeTap` / `handleBridgeTap` / 选目标拉远 / 债务地图处置模式 / 双主题（`astral` / `parchment`）与 4 种天象联动。

5. **`src/ui/lobby/lobbyModel.ts` 与 `src/storage/compendium.ts`（UPDATE）**
   - `lobbyModel.ts` 改从 `DEFAULT_BALANCE_CONFIG` 读取 `cashGoalPresets` 与 `defaultCashGoal`，保持导出值 `[10000, 15000, 25000]` 与 `15000` 及 `tests/ui/lobbyModel.test.ts` 100% 兼容。
   - `src/types/icons.ts`（NEW）承载 `AtlasIconId` 及子图标类型，`src/assets/svg/index.ts` 重导出，`src/storage/compendium.ts` 改从 `../types/icons.ts` 导入。

6. **常见踩坑预警（DO NOT MISS）**
   - **严禁使用 `"audit"` 作为 `package.json` 脚本名**：`pnpm audit` 是 pnpm 内置安全审计命令！务必命名为 `"audit:budget"`（`pnpm audit:budget`）。
   - **禁止将 `node:fs` / `node:zlib` 等 Node 模块放进 `src/`**：所有文件系统预算审计逻辑放于 `scripts/budgetAuditCore.ts` 与 `scripts/audit-budget.ts`，确保前端构建零 Node 依赖污染。
   - **不要修改用户已拍板的延后项**：`deferred-work.md` 中的 `D1`（顶栏 5 枚快捷按钮高度保留 D1-B 紧凑特例）与 `F1`（`PlayableBoardView.tsx` 大规模拆文件）不在本 Story 范围，禁止擅自重构引入回归风险。
   - **不要忽略 `tests/ai/agent.test.ts` 并发 CPU 波动（`DF2`）**：验证时务必串行执行 `pnpm verify`（`pnpm test && pnpm build`），不要把 `pnpm test` 和 `pnpm build` 并发拉起。
   - **`auditZeroCdn` 误报防抖**：SVG 矢量资产包含标准 XML 命名空间 `http://www.w3.org/2000/svg`，Tailwind/Pixi/Zod 生产包可能含 MIT 许可或文档 URL 注释/字符串（如 `tailwindcss.com`、`pixijs.download` 注释）；审计脚本必须严格区分「真正会产生外部网络请求的 `<script>`/`<link>`/`@import`/`url(...)`/`fetch(...)`/外链字体 CDN 域名（`fonts.googleapis.com`、`fonts.gstatic.com`、`cdn.jsdelivr.net`、`unpkg.com`、`cdnjs.cloudflare.com` 等）」与无害的 XML 命名空间，确保既零漏报又零误报。
   - **`public/_headers` 现有状态**：仓库已存在 `public/_headers`（含 CSP `default-src 'self'`、`/assets/*.js` 与 `/assets/*.css` `immutable` 缓存、`/assets/audio/bgm/*` `Accept-Ranges: bytes`），本 Story 审计其零外部 CDN 与安全头合规即可，完整 Cloudflare Pages 发布流水线验收归属 Story 5.3。

### Project Structure Notes

- 新增文件：
  - `src/types/icons.ts`（图标 ID 联合类型下沉，净化 `storage → types` 单向边界）
  - `scripts/budgetAuditCore.ts`（纯导出预算与红线审计核心，供 CLI 与 Vitest 共用）
  - `scripts/audit-budget.ts`（`pnpm audit:budget` 命令行入口）
  - `tests/audit/budgetAudit.test.ts`（预算审计核心正常/异常夹具与 `< 50 ms` 存盘基准单测）
  - `tests/renderer/renderBudget.test.ts`（分层脏检查跳过率、`ParticleContainer` 对象池与端侧文本分辨率单测）
  - `_bmad-output/implementation-artifacts/5-2-perf-budget-audit-report.md`（Story 5.2 硬预算与架构红线实测报告）
- 修改文件：
  - `src/assets/svg/index.ts`（改为从 `../../types/icons.ts` 导入并重导出图标类型）
  - `src/storage/compendium.ts`（改为从 `../types/icons.ts` 导入 `AtlasIconId`）
  - `src/ui/lobby/lobbyModel.ts`（现金目标预设直连 `DEFAULT_BALANCE_CONFIG`）
  - `src/state/gameStore.ts`（冷启动惰性水合，消除模块导入期同步 `loadActiveRun()`）
  - `src/App.tsx`（`PlayableBoardView` 改为 `React.lazy` 懒加载）
  - `vite.config.ts`（Vite 8 `build.rolldownOptions.output.codeSplitting` 分包优化）
  - `src/renderer/boardVisualModel.ts`（或 `src/renderer/renderDirtyFlags.ts`：分层脏检查与端侧文本分辨率计算）
  - `src/renderer/BoardRenderer.ts`（接入分层脏检查、`detectPlatformConfig()`、完整释放 7 层资源）
  - `src/renderer/layers/NodeTileLayer.ts`、`src/renderer/layers/IslandTerrainLayer.ts`、`src/renderer/layers/TokenLayer.ts`、`src/renderer/layers/VfxLayer.ts`（端侧文本分辨率上限、棋子视觉缓存、`ParticleContainer` 粒子对象池）
  - `tests/engine/boundaries.test.ts`（补齐 `storage` 禁导 `assets`、热路径零日志、零 `decodeAudioData`、零外部 CDN、零禁做回归项守卫）
  - `package.json`（新增 `"audit:budget"` 脚本，不增任何第三方依赖）
  - `_bmad-output/implementation-artifacts/deferred-work.md`（标记 `DF1` 与 `F2` 已闭环）

### Project Context Rules

- **技术栈与核验版本**：`pixi.js v8.23.0`（命令式，禁 `@pixi/react`）、`react v19.3`、`tailwindcss v4.3`、`vite v8.4`（Rolldown）、`typescript v7.0.2`（`strict: true`）、`zustand v5.1.0`、`zod v4.6.7`、`vitest v5.1.2`。
- **硬预算红线**：Cloudflare Pages 零外部 CDN，首屏 TTI `< 2.0s`；中后期满建筑稳定 `60 FPS`（帧预算 `≤ 16.6ms`）；常驻内存桌面 `≤ 250 MB`、移动 `≤ 150 MB`；关键状态自动存盘 `< 50 ms`；视觉/矢量静态包 `≤ 3 MB`、SFX `≤ 500 KB`、BGM 单首 `≤ 8 MB` 且 HTML5 `<audio preload="none">` 按需流式加载（严禁 `decodeAudioData`）。
- **物理单向依赖铁律**：`ui / renderer → state → runtime → ai → engine → config → types`，`storage / audio → engine / config / types`；`src/engine/` 与 `src/ai/` 严禁 `Math.random()` 及框架/浏览器全局对象；`src/ui/` 严禁直接调用 `executeCommand` 或 `decideAiCommand`；`src/renderer/` 严禁反向 import `src/ui/` 或 `react`。
- **热路径零日志、零分配**：Pixi `Ticker`、`pointermove` 与 AI 搜索内层循环严禁 `logger.*` 与高频 `new`；金币粒子与飘字必须使用 `ParticleContainer` + 固定容量对象池（移动端上限自动为桌面 `50%`）。
- **DEV 调试代码隔离**：`src/ui/debug/` 与 DEV 状态能力必须包裹在 `import.meta.env.DEV` 且懒加载，生产包 100% Tree-Shake 剔除。
- **零原生 Emoji 与严防禁做回归**：全量 UI/渲染禁止原生系统 Emoji，动态数字启用 `tabular-nums`；严禁恢复“40,000 总估值分进度条”、亲身强买“原主加价反制弹窗”或“一键快进 / `1x/2x/4x` 倍速按钮”。

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 5.2]
- [Source: _bmad-output/game-architecture.md#技术需求与硬性约束]
- [Source: _bmad-output/game-architecture.md#强制架构依赖边界（Architectural Boundaries）]
- [Source: _bmad-output/game-architecture.md#关键架构决策记录（ADRs）]
- [Source: _bmad-output/project-context.md]
- [Source: _bmad-output/implementation-artifacts/deferred-work.md]
- [Source: _bmad-output/implementation-artifacts/5-1-dev-drawer-headless-sim-balance-calibration.md]

## Dev Agent Record

### Agent Model Used

Antigravity Implementation Engineer

### Debug Log References

- `pnpm verify && pnpm audit:budget` — 全量 30 组测试文件（190 个测试用例）、`tsc --noEmit`、`vite build` 与 `pnpm audit:budget` 100% PASS。
- 生产分块调试记录：初版 `codeSplitting` 因 `vite/preload-helper` 被 `vendor-pixi` 吸纳导致首页 `modulepreload` 误引入 `vendor-pixi`；尝试 `includeDependenciesRecursively: false` 时经本地 `vite preview` 实测捕获 `lru-cache` 跨块循环引用引发的 `TypeError: H is not a constructor` 崩溃；最终改为默认递归聚合 + 将 `vite/preload-helper` 独立拆出为 `1.70 kB` 的 `vite-preload` 块，实现严格无环 DAG 且首屏 S01 100% 解耦 `vendor-pixi`，并将静态 JS 分块循环依赖检测固化至 `scripts/budgetAuditCore.ts`。

### Completion Notes List

- **架构与 SSOT 净化**：新建 `src/types/icons.ts` 下沉 `AtlasIconId` 系列联合类型并保留 `src/assets/svg/index.ts` 重导出，净化 `src/storage/compendium.ts` 单向边界（闭环 `deferred-work.md` F2）；`src/ui/lobby/lobbyModel.ts` 与 `src/state/gameStore.ts` 绑定 `DEFAULT_BALANCE_CONFIG`；扩展 `tests/engine/boundaries.test.ts` 全量固化依赖边界、热路径零日志、零 `decodeAudioData`、HTML5 BGM `preload="none"`、零外部 CDN 与禁做回归项守卫。
- **离线分包与首屏优化**：`src/state/gameStore.ts` 移除模块加载期同步 `loadActiveRun()`（闭环 `deferred-work.md` DF1）；`src/App.tsx` 改为 `React.lazy` 懒加载 `PlayableBoardView`；`vite.config.ts` 启用 Vite 8 原生 `build.rolldownOptions.output.codeSplitting`（拆出 `vite-preload`、`vendor-pixi`、`vendor-react`、`vendor-zod`），首屏 S01 同步加载体积降至 688.4 KB（gzip 185.5 KB），非音频总包 1.40 MB（≤ 3 MB），DEV 调试符号 0 残留。
- **渲染热路径与显存治理**：新增 `src/renderer/renderDirtyFlags.ts` 实现 7 层精细脏检查与端侧文本分辨率封顶（移动 ≤ 2、桌面 ≤ 3）；`BoardRenderer` 接入脏检查与 `detectPlatformConfig()` 并在 `dispose()` 完整释放 7 层资源；`TokenLayer` 缓存棋子视觉并修正首次行动棋子置顶；`VfxLayer` 升级为 PixiJS v8 `ParticleContainer` + 64/32/0 固定对象池。
- **自动化硬预算审计与实测报告**：新增 `scripts/budgetAuditCore.ts`、`scripts/audit-budget.ts`（`pnpm audit:budget`）、`tests/audit/budgetAudit.test.ts`、`tests/renderer/renderBudget.test.ts` 与 `_bmad-output/implementation-artifacts/5-2-perf-budget-audit-report.md`，并经本地 `vite preview` 真实浏览器端到端验证 S01 零外部 CDN、零控制台报错、`vendor-pixi` 懒加载与进局掷骰渲染闭环。

### File List

- `src/types/icons.ts` (NEW)
- `src/assets/svg/index.ts` (MODIFIED)
- `src/storage/compendium.ts` (MODIFIED)
- `src/ui/lobby/lobbyModel.ts` (MODIFIED)
- `src/state/gameStore.ts` (MODIFIED)
- `src/App.tsx` (MODIFIED)
- `vite.config.ts` (MODIFIED)
- `src/renderer/renderDirtyFlags.ts` (NEW)
- `src/renderer/BoardRenderer.ts` (MODIFIED)
- `src/renderer/layers/NodeTileLayer.ts` (MODIFIED)
- `src/renderer/layers/IslandTerrainLayer.ts` (MODIFIED)
- `src/renderer/layers/TokenLayer.ts` (MODIFIED)
- `src/renderer/layers/VfxLayer.ts` (MODIFIED)
- `scripts/budgetAuditCore.ts` (NEW)
- `scripts/audit-budget.ts` (NEW)
- `package.json` (MODIFIED)
- `tests/engine/boundaries.test.ts` (MODIFIED)
- `tests/audit/budgetAudit.test.ts` (NEW)
- `tests/renderer/renderBudget.test.ts` (NEW)
- `_bmad-output/implementation-artifacts/5-2-perf-budget-audit-report.md` (NEW)
- `_bmad-output/implementation-artifacts/deferred-work.md` (MODIFIED)
- `_bmad-output/implementation-artifacts/5-2-zero-cdn-bundle-perf-budget-audit.md` (MODIFIED)
