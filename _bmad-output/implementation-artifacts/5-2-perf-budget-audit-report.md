# Story 5.2 — 零外部 CDN、离线体积/性能硬预算与架构红线实测审计报告

- **项目**：DaFuWen（浮空秘藏）
- **基线提交**：`4f6f805`
- **审计日期**：2026-12-24
- **构建工具链**：`vite v8.4.4` (Rolldown `1.5.1`) + `typescript v7.0.2` + `pixi.js v8.23.0` + `vitest v5.1.2` + Node.js `v24.18.0`
- **可重复自动化入口**：`pnpm verify` (`pnpm test && pnpm build`) & `pnpm audit:budget`

> **数据口径说明**：本报告严格区分 **(A) 自动化 CLI / 基准测试实测数据** 与 **(B) 本地 `vite preview` 真实浏览器实测观测项**；未在沙盒中暴露的指标（如浏览器受限沙盒下的 `performance.memory` 读数）如实标注，严禁虚报。体积单位口径：自动化审计 CLI（`pnpm audit:budget`）统一采用二进制单位 **`KiB` / `MiB`**（`1 KiB = 1,024 B`，`1 MiB = 1,048,576 B`）；Vite 8 构建分块明细表保留 Vite 原生十进制单位 **`kB`**（`1 kB = 1,000 B`）。

---

## 一、自动化构建产物体积、分包与 Tree-Shake 审计（`pnpm audit:budget` 实测）

| 审计维度 | 硬预算上限 | 实测结果 | 状态 |
| --- | --- | --- | --- |
| 非音频视觉/JS/CSS 静态产物总计（`dist/` 排除 `assets/audio/bgm/` 与 `sfx/`） | `≤ 3.00 MiB` | **1,432.6 KiB（1.40 MiB / gzip 390.8 KiB）**，占预算 46.6% | **PASS** |
| 首屏 S01 同步入口资源（`dist/index.html` 直接引用与 `modulepreload`） | 与 PixiJS 引擎解耦、消除 1 MiB+ 同步单块 | **688.4 KiB（gzip 185.5 KiB）**（对应 Vite 十进制口径约 `704.9 kB`，较优化前 1,078 KiB 单块 + 88.5 KiB CSS 同步路径削减 ~41%） | **PASS** |
| PixiJS 引擎与首屏 S01 解耦 | 零同步引用 `vendor-pixi` | **YES**（仅在进入战局时随 `PlayableBoardView` 动态懒加载） | **PASS** |
| JS 分块静态 import 图无环校验 | `0` 循环依赖 | **0 循环**（严格 DAG） | **PASS** |
| 交互 SFX 静态资源（`public/` + `dist/`） | `≤ 500.0 KiB` | **0.0 KiB**（全部 9 种 SFX 由 Web Audio API 轻量实时合成） | **PASS** |
| BGM 流式单首体积（`public/assets/audio/bgm/*.m4a`） | 每首 `≤ 8.00 MiB` | 4 首均达标：`2.95 MiB – 4.15 MiB`（`preload="none"` 按需流式） | **PASS** |
| DEV 调试符号 Tree-Shake（5 个符号扫描全部生产 JS） | `0` 命中 | **0 命中**（扫描 7 个生产 JS 分块） | **PASS** |
| 零外部 CDN 与 `public/_headers` CSP 合规 | `0` 外部域名 + `default-src 'self'` | **0 外部 URL**，CSP 严格锁定 `'self'` | **PASS** |

### 生产 JS / CSS 分块明细（Vite 8 `rolldownOptions.output.codeSplitting`，十进制 `kB`，`1 kB = 1,000 B`）

| 产物文件 | 原始体积（kB） | Gzip 体积（kB） | 加载时机 |
| --- | ---: | ---: | --- |
| `dist/index.html` | 0.93 kB | 0.50 kB | 首屏 S01 同步 |
| `dist/assets/index-*.css` | 88.53 kB | 14.78 kB | 首屏 S01 同步 |
| `dist/assets/rolldown-runtime-*.js` | 0.77 kB | 0.44 kB | 首屏 S01 同步 |
| `dist/assets/vite-preload-*.js` | 1.70 kB | 0.88 kB | 首屏 S01 同步 |
| `dist/assets/vendor-zod-*.js` | 91.06 kB | 25.42 kB | 首屏 S01 同步（长期缓存） |
| `dist/assets/vendor-react-*.js` | 217.83 kB | 67.88 kB | 首屏 S01 同步（长期缓存） |
| `dist/assets/index-*.js` | 305.00 kB | 81.88 kB | 首屏 S01 同步（S01 大厅与核心状态） |
| `dist/assets/PlayableBoardView-*.js` | 184.08 kB | 45.26 kB | **路由级 `React.lazy` 懒加载**（进入战局后按需拉取） |
| `dist/assets/vendor-pixi-*.js` | 576.51 kB | 165.55 kB | **随 `PlayableBoardView` 懒加载**（长期缓存） |

### BGM 音频流式资源明细（二进制 `MiB`，`1 MiB = 1,048,576 B`）

| 曲目文件 | 体积 | 预算上限 | 加载机制 |
| --- | ---: | ---: | --- |
| `assets/audio/bgm/cloud_gen_shin.m4a` | 2.95 MiB | ≤ 8.00 MiB | HTML5 `<audio preload="none">` Range 流式 |
| `assets/audio/bgm/skyward_cartography.m4a` | 3.18 MiB | ≤ 8.00 MiB | HTML5 `<audio preload="none">` Range 流式 |
| `assets/audio/bgm/catharsis.m4a` | 3.64 MiB | ≤ 8.00 MiB | HTML5 `<audio preload="none">` Range 流式 |
| `assets/audio/bgm/distant_horizon.m4a` | 4.15 MiB | ≤ 8.00 MiB | HTML5 `<audio preload="none">` Range 流式 |

---

## 二、运行时性能、渲染热路径治理与存盘基准

### 1. 68 格中后期满建筑自动存盘基准（`benchmarkPersistenceWrite(50)` 实测）

- **压测构造**：68 格完整群岛拓扑、42 格已占领建筑（Lv.1–Lv.4 要塞/奇观混编）、6 名玩家满编 8 道具 + 4 遗物 + 天赋 + 赏金、浮桥开合、路障、猜拳机器人奖池与 `DEBT_LIQUIDATION(AFTER_ROBOT_DUEL)` 挂起态（序列化 JSON 载荷 **19.5 KiB**）。
- **50 次连续落盘实测**（含 5 次 JIT 预热）：
  - `min`：**0.074 ms**
  - `avg`：**0.091 ms**
  - `P95`：**0.115 ms**（硬预算 `< 50 ms`，余量 > 430×）
  - `max`：**0.153 ms**（硬预算 `< 50 ms`）
- **冷启动惰性水合（DF1 已解决）**：`src/state/gameStore.ts` 已移除模块顶层同步执行的 `gamePersistence.loadActiveRun()` 全量 Zod 校验；冷启动进入 S01 大厅仅由 `LobbyView` 经 `readActiveRunSummary()` 快速读取摘要头，点击「继续上次战局」时再全量校验与 `hydrateSavedRun()`。

### 2. PixiJS v8 渲染热路径与 GPU 显存治理（自动化单测 `tests/renderer/renderBudget.test.ts` 验证）

| 优化项 | 实现位置 | 量化效果 / 单测验证 |
| --- | --- | --- |
| 分层精细脏检查 | `src/renderer/renderDirtyFlags.ts`, `src/renderer/BoardRenderer.ts` | 棋子连续 6 步步进（仅 `visualTokenOverrides` 变化）**100% 跳过** `TopologyOverlayLayer`、`NodeTileLayer`、`FogSecretLayer`、`VfxLayer.renderHighlights` 重建；S11 岔路悬停切换（仅 `hoveredJunctionOptionIndex` 变化）**100% 跳过** 全部 6 个地图层重建，仅更新高亮层。 |
| 棋子视觉缓存 | `src/renderer/layers/TokenLayer.ts` | 缓存 `lastRenderedActive` / `lastRenderedHasCrest`，普通步进零重建 `bodyContainer` 子节点；同时修正首次渲染时行动棋子 Z 序置顶。 |
| 7 图层完整 GPU 显存释放 | `src/renderer/BoardRenderer.ts` | `dispose()` 显式先脱离场景图并释放全部 7 个图层（含 `SkyCloudLayer` 4 张自定义 Canvas GPU 纹理与 `VfxLayer` 自建粒子纹理），消除往返大厅 GPU 显存泄漏，且保证二次调用幂等安全。 |
| 端侧文本光栅化分辨率封顶 | `src/renderer/renderDirtyFlags.ts`, `NodeTileLayer.ts`, `IslandTerrainLayer.ts`, `VfxLayer.ts` | 统一经 `detectPlatformConfig()` + `computeMapTextResolution()` 约束：移动端严格 `≤ 2`（消除原 `resolution = 4` 导致的 4× GPU 纹理膨胀），桌面端严格 `≤ 3`，全端 DPR 封顶 `≤ 2`。 |
| `ParticleContainer` 单 Draw Call 对象池 | `src/renderer/layers/VfxLayer.ts` | 迁移至 PixiJS v8 `ParticleContainer` + 64 个预分配 `Particle`（共享单枚 16×16 圆形纹理，无 DOM 时回退 `Texture.WHITE`）；严格执行桌面 64 / 移动 32（50% 裁剪）/ `prefers-reduced-motion` 为 0；热路径 `update()` 零分配零日志。 |

---

## 三、架构红线与禁做回归全量审计（`tests/engine/boundaries.test.ts` + `auditStaticRedlines`）

- **扫描范围**：77 个 `src/` 源码文件、`index.html`、`public/_headers`。
- **Story 5.2 修复的两处架构/SSOT 瑕疵**：
  1. **SSOT 净化**：`src/ui/lobby/lobbyModel.ts` 移除硬编码 `[10000, 15000, 25000]` 与 `15000`，改为直连 `DEFAULT_BALANCE_CONFIG.cashGoalPresets` 与 `DEFAULT_BALANCE_CONFIG.defaultCashGoal`（并同步净化 `src/state/gameStore.ts` 的 `defaultCashGoal` 与 `dangerTollCashRatio` 引用）；全量核查 `src/ui/` 与 `src/renderer/` 无其他硬编码平衡数值。
  2. **单向依赖净化（`deferred-work.md` F2 已解决）**：新建 `src/types/icons.ts` 下沉 `AtlasIconId` 及子图标联合类型，`src/assets/svg/index.ts` 保留重导出兼容，`src/storage/compendium.ts` 改为仅依赖 `../types/icons.ts`，`tests/engine/boundaries.test.ts` 已将 `assets` 纳入 `src/storage/` 禁导入守卫。
- **全量红线检验结果（0 违例）**：
  - `src/engine/` & `src/ai/`：`Math.random` 为 `0` 命中，无 React/Pixi/Zustand/DOM/browser 反向依赖。
  - `src/renderer/` & `src/ai/`：热路径 `logger.*` 与 `utils/logger` 导入为 `0` 命中。
  - `src/ui/` & `src/renderer/`：原生系统 Emoji（`\p{Extended_Pictographic}`）为 `0` 命中。
  - `src/` 全仓库：`decodeAudioData` 为 `0` 命中，`src/audio/audioManager.ts` 强制 `preload = 'none'`。
  - 禁做回归项：全仓库零「总估值分 / 40,000 估值进度条」、零亲身强买「原主加价反制弹窗」、零「一键快进 / `1x/2x/4x` 倍速切换」按钮或 API。

---

## 四、本地 `vite preview` 真实浏览器实测观测（`http://localhost:4173/`）

通过本地生产静态预览服务（`pnpm preview --port 4173`）实测 `dist/` 运行时行为：

1. **S01 冷启动大厅验证（点击「扬帆启程」前）**：
   - 页面正常渲染，标题 `浮空秘藏 · 硬核异形大富翁`，**控制台错误数：0**。
   - 全部网络请求均来自同源 `http://localhost:4173/`，**外部 CDN / 第三方域名请求数：0**。
   - 已加载资源仅包含 `/`、`index-*.js`、`rolldown-runtime-*.js`、`vendor-react-*.js`、`vendor-zod-*.js`、`vite-preload-*.js`、`index-*.css` 以及按需 `206 Partial Content` 流式试探的 BGM；**`vendor-pixi-*.js` 与 `PlayableBoardView-*.js` 均未在大厅首屏下载或预载**。
2. **进入战局与懒加载验证（点击「扬帆启程」后）**：
   - 浏览器按需动态加载同源 `PlayableBoardView-*.js` 与 `vendor-pixi-*.js`，PixiJS `<canvas>`（`862.4 × 722.4`）成功挂载渲染 6 座浮空岛与完整地图节点，**无任何错误边界崩溃，控制台错误数：0，外部域名请求数：0**。
3. **掷骰交互响应验证**：
   - 点击「掷骰行动」成功掷出 `6` 点，战况计数由 `0` 更新至 `1`，画布顺畅渲染起锚港岔路动态引导箭头等待分支选择，**控制台错误数：0**。
4. **受限沙盒说明（诚实声明）**：
   - 当前自动化浏览器沙盒不开放页面上下文任意 JS 注入（`page.evaluate` 受限），故未在本轮自动化浏览器中采集原始 `window.performance.memory` 字节数与实时 rAF FPS 采样曲线；帧率与显存保障已通过「分层脏检查 100% 跳过重层重建 + `ParticleContainer` 单 Draw Call 对象池 + 端侧 DPR/Text 分辨率封顶 + 7 层完整显存释放」落地并以自动化单测固化，建议在 Story 5.3 Cloudflare Pages 预发真机（桌面 Chrome DevTools Memory/Performance 面板 + iOS/Android 真机 Safari/Chrome）做最终上线前体感复核。
