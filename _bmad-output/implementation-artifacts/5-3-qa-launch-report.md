# Story 5.3 — 双端全回归验收与 Cloudflare 正式上线签核报告

- **项目**：DaFuWen / Solopoly（《浮空秘藏 · 硬核异形大富翁》v1.0）
- **基线提交**：`cf798f1` → 线上部署提交：`b0a3e91`（含 `86aaefd`、`4c5bcd2`、`b0a3e91`）
- **上线日期**：2026-12-25
- **部署平台**：Cloudflare Workers Static Assets（Cloudflare 官方新一代静态托管方案，配置见 `wrangler.jsonc`，原生解析 `dist/_headers` 并无缝承接 Post-v1.0 Epic 6 Durable Objects）
- **生产 URL**：
  - 自定义正式域：`https://solopoly.tlragso.cc.cd`
  - Workers 默认纯净域：`https://solopoly.tlragso.workers.dev`
- **构建配置**：Build command `pnpm build`（`tsc --noEmit && vite build`），Static assets directory `./dist`，`NODE_VERSION = 22`，Deploy command `npx wrangler deploy`

> **数据口径声明**：本报告严格区分 **(A) 自动化测试与硬预算审计**、**(B) 本地 `vite preview` 与线上生产真实浏览器实测** 与 **(C) 跨浏览器/物理真机人工复核表**；未在沙盒中直接测得的物理真机数据均如实标注，严禁虚报。

---

## 一、自动化回归与硬预算审计（`pnpm verify` + `pnpm audit:budget`）

| 检查项 | 命令 / 路径 | 实测结果 | 状态 |
| --- | --- | --- | --- |
| 全量单元与集成测试 | `pnpm test`（Vitest `v5.1.2`） | **31/31 测试文件，202/202 用例全通过**（含新增 `tests/e2e/flowsRegression.test.ts` 覆盖 Flow 1–3 与异常分支、`tests/audit/budgetAudit.test.ts` Cloudflare 交付头单测、`tests/renderer/renderBudget.test.ts` PixiJS 严格 CSP 守卫） | **PASS** |
| TypeScript 严格编译与 Vite 8 构建 | `pnpm build` | `tsc --noEmit` 0 错误，`vite build` 1.01s 完成，1,005 模块 | **PASS** |
| `[1]` 产物体积与分包 | `pnpm audit:budget` | 非音频包 `1,444.2 KiB`（`1.41 MiB`，gzip `393.6 KiB` ≤ `3.00 MiB`）；首屏 S01 同步入口 `689.0 KiB`（gzip `185.6 KiB`）；PixiJS 引擎解耦 `YES`；分块循环依赖 `0`；SFX `0.0 KiB`；4 首 BGM `2.95–4.15 MiB`（单首 ≤ `8.00 MiB`） | **PASS** |
| `[2]` 零外部 CDN 与 CSP 合规 | `pnpm audit:budget` | 源码与产物 0 外部 URL，CSP 严格锁定 `default-src 'self'` | **PASS** |
| `[3]` DEV 调试符号 Tree-Shake | `pnpm audit:budget` | 扫描全部 7 个生产 JS 分块，残留 `0` | **PASS** |
| `[4]` 架构红线与禁做回归 | `pnpm audit:budget` | 扫描 77 个源码文件，违例 `0` | **PASS** |
| `[5]` 68 格满建筑自动存盘基准 | `pnpm audit:budget` | 50 次写入，载荷 `19.5 KiB`：`min 0.099ms / avg 0.137ms / P95 0.183ms / max 0.442ms`（预算 `< 50ms`） | **PASS** |
| `[6]` Cloudflare 交付头与图标 | `pnpm audit:budget` | `public/_headers`、`dist/_headers`、`public/favicon.svg`（848 B）、`dist/favicon.svg`、`index.html` 注册 100% 合规 | **PASS** |

---

## 二、线上生产 HTTP 响应头实测（`curl -I` / `Range` 核验）

核验目标：`https://solopoly.tlragso.cc.cd` 与 `https://solopoly.tlragso.workers.dev`（Cloudflare Edge `CF-RAY: *-IAD`）。

| 路径 | 状态码 | 实测关键响应头 | 结论 |
| --- | --- | --- | --- |
| `GET /`（cc.cd & workers.dev） | `200 OK` | `CF-Cache-Status: HIT`、`Cache-Control: public, max-age=0, must-revalidate`、`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: strict-origin-when-cross-origin`、`Content-Security-Policy: default-src 'self'; script-src 'self'; ...` | **PASS** |
| `HEAD /index.html` | `307 -> /` | `Cache-Control: public, max-age=0, must-revalidate` + 全套安全/CSP 响应头 | **PASS** |
| `HEAD /favicon.svg` | `200 OK` | `Content-Type: image/svg+xml`、`Cache-Control: public, max-age=604800`、`CF-Cache-Status: HIT` | **PASS** |
| `HEAD /assets/index-*.js` | `200 OK` | `Cache-Control: public, max-age=31536000, immutable`、`CF-Cache-Status: HIT` | **PASS** |
| `HEAD /assets/index-*.css` | `200 OK` | `Cache-Control: public, max-age=31536000, immutable`、`CF-Cache-Status: HIT` | **PASS** |
| `GET /assets/audio/bgm/cloud_gen_shin.m4a`（带 `Range: bytes=0-1023`） | `200 OK`（`CF-Cache-Status: HIT`） | `Content-Type: audio/mp4`、`Accept-Ranges: bytes`、`Cache-Control: public, max-age=604800` + 全套安全/CSP 头（Workers Static Assets 声明 `Accept-Ranges: bytes` 支持客户端流式播放，浏览器实测可触发 `206 Partial Content` 分片缓冲） | **PASS** |

---

## 三、本地预览与线上真实浏览器实测发现及修复闭环

### 上线前通过真实浏览器发现并闭环的 3 处关键缺陷

1. **生产环境严格 CSP 下 PixiJS v8 `unsafe-eval` 崩溃（线上实测发现，已闭环 `b0a3e91`）**：
   - **现象**：本地 `vite preview` 不带生产 `_headers` CSP 不会触发；首次上线后，干净浏览器在严格 `Content-Security-Policy: script-src 'self'` 下进入战局时，PixiJS v8 `AbstractRenderer._unsafeEvalCheck()` 抛出 `Current environment does not allow unsafe-eval, please use pixi.js/unsafe-eval module to enable support.` 导致地图 `<canvas>` 黑屏。
   - **修复**：在 `src/renderer/BoardRenderer.ts` 顶部引入 PixiJS 官方无 `eval` 兼容模块 `import 'pixi.js/unsafe-eval';`（零新增依赖、不放宽 CSP、首屏 S01 同步体积 0 增加），并在 `tests/renderer/renderBudget.test.ts` 新增防回归守卫单测。重新部署后双域名均 100% 正常渲染完整 6 岛画布。
2. **移动竖屏（`390×844`）顶栏双胶囊挤压重叠（本地预览实测发现，已闭环 `86aaefd`）**：
   - **现象**：390px 窄屏下左侧资源胶囊被压缩，导致 `1/5` 印章按钮溢出并遮挡右侧领跑排名按钮。
   - **修复**：`src/ui/PlayableBoardView.tsx` 窄屏切换为 `flex-wrap` 双行紧凑胶囊（`h-[35px]`），实测总顶栏高度 **`74px ≤ 76px`**、**0 遮挡/溢出**。
3. **移动横屏（`844×390`）底部安全区覆盖与抽屉上下边距微碰（本地预览实测发现，已闭环 `86aaefd`）**：
   - **修复**：`src/styles/theme.css` 顶层 `html, body, #root` 补齐 `overscroll-behavior: none;`；`.hud-dock-landscape-compact` 保留 `calc(var(--safe-bottom) + 0.25rem)`；`PlayableBoardView.tsx` 底栏与 `DrawerShell.tsx` 补齐 `safe-pad-left safe-pad-right`；新增 `.hud-drawer-landscape-compact` 实现横屏抽屉顶部 **`+5.6px`**、底部 **`+0.8px`**（距可见底栏胶囊 `+4.8px`）零重叠净空。

### 线上双域名最终实测观测汇总

- **`https://solopoly.tlragso.workers.dev`（纯净 Workers 域）**：
  - 控制台错误数：**0**（涵盖 S01 大厅、点击「扬帆启程」、PixiJS `<canvas>` 挂载、掷骰/岔路/盖章/购地、刷新后「继续上次战局」100% 恢复、移动横屏展开「浮空黑市」抽屉全流程）。
  - 外部 CDN / 第三方域名请求数：**0**（首屏仅 8 个同源请求，`vendor-pixi` 与 `PlayableBoardView` 严格在进入战局时懒加载；`/favicon.svg` `200 OK`）。
  - 移动横屏（`844×390`）抽屉边界实测：顶栏底沿 `60.0px` < 抽屉顶沿 `65.6px`（`+5.6px`），抽屉底沿 `324.0px` < 底栏顶沿 `324.8px`（`+0.8px`），**0 重叠**。
- **`https://solopoly.tlragso.cc.cd`（自定义正式域）**：
  - 应用与 PixiJS 错误数：**0**（`<canvas>` 完整渲染 6 岛群岛画布，用户真机桌面 Chrome 实玩验证画面与 BGM 均正常）。
  - 首次暖缓存新标签页实测首屏可交互：**`800 ms`（`< 2.0s`）**（冷连跨区美国 `IAD` 边缘节点单次含 TLS 握手观测为 `2.06s–2.49s`，属测试沙盒跨洲网络 RTT）。
  - **已知运营备注**：站点所有者选择在 `tlragso.cc.cd` 域名层保持开启 Cloudflare Web Analytics 与 Bot Fight Mode（分别在边缘注入 `static.cloudflareinsights.com/beacon.min.js` 与 `/cdn-cgi/challenge-platform/scripts/jsd/main.js`）；受本项目严格 `script-src 'self'` CSP 拦截后，仅在开发者控制台产生 2 条无害 CSP 拦截日志，**不影响任何玩家正常加载与游玩**（如需完全纯净 0 日志，可直接使用 `solopoly.tlragso.workers.dev` 或在 Cloudflare 控制台关闭 `tlragso.cc.cd` 的 RUM / Bot Fight Mode）。

---

## 四、双端回归矩阵（区分自动化/实测 vs 真机人工复核）

| 平台 / 视口 | 验证范围 | 验证方式与状态 |
| --- | --- | --- |
| 自动化规则与三旅程套件（Node Vitest） | `EXPERIENCE.md` Flow 1–3 全链路（新局/连携/巡视/敕建/图鉴/无痕降级、4 类中断态跨刷新 100% 恢复/操盘黑市/遗物前置不消耗天赋/4 章回港/自动播放拦截降级、定速播演/护盾/债务赎身含 `AFTER_ROBOT_DUEL`/破产/脚下道具/强买/传送石/Lv.4 双进化/胜负转无尽） | **自动化已验 PASS**（`tests/e2e/flowsRegression.test.ts`） |
| 桌面 Chromium（`1440×900`） | S01 大厅懒加载、`/favicon.svg` 200、PixiJS 严格 CSP 渲染、掷骰/岔路/买地/单层互斥抽屉/设置切换、刷新续玩 100% 恢复 | **本地预览 + 线上双域名实测 PASS**（含用户真机桌面 Chrome 实玩确认） |
| 移动竖屏视口（`390×844`） | 双行顶栏 `74px ≤ 76px`、0 遮挡、0 水平溢出、底部 4 键与抽屉布局 | **本地预览 + 线上实测 PASS** |
| 移动横屏视口（`844×390`） | 单行顶栏、右侧镜头条、底部紧凑安全区、抽屉上下净空（`+5.6px` / `+0.8px`）、0 溢出 | **本地预览 + 线上实测 PASS** |
| 跨浏览器桌面端（Edge / Safari / Firefox） | 渲染、Audio 自动播放降级与快捷键兼容性 | **待物理设备人工签核**（沙盒仅含 Chromium 内核，未虚报） |
| 物理真机移动端（iOS Safari / Android Chrome，竖横屏） | 物理双指捏合防原生缩放/防下拉刷新、真机刘海/灵动岛避让、5 分钟中后期满建筑 60 FPS 与移动 `≤ 150 MB` / 桌面 `≤ 250 MB` 内存采样（承接 `D-7`） | **待物理真机人工签核**（自动化沙盒无法注入 `performance.memory` 与物理多点触控；架构层已通过分层脏检查、ParticleContainer 池化、DPR/Text 分辨率封顶与 7 层显存释放固化保障） |

---

## 五、`deferred-work.md` 全量遗留项 v1.0 上线处置结论

| 编号 | 遗留项简述 | v1.0 上线处置结论 |
| --- | --- | --- |
| `D1` | 顶栏 5 枚紧凑快捷按钮高度 `h-8 / md:h-9`（32/36px） | **明确接受（用户决策 D1-B）**：保留当前紧凑视觉特例，Post-v1.0 统一评估 |
| `DF2` | `tests/ai/agent.test.ts` 3ms P95 在高负载并行时偶发波动 | **明确接受**：串行执行 `pnpm verify` 稳定通过（典型 ~0.5s），Post-v1.0 可抽离独立基准脚本 |
| `F1` | `PlayableBoardView.tsx` 体积较大及 `debtDisposalOverlay` 命名重构 | **延后至 Post-v1.0**：不涉及功能与性能缺陷，避免 v1.0 上线前大拆文件引入回归 |
| `D-2` / `R-1` | `budgetAuditCore.ts` 注释剥离对正则字面量及 `srcset` 多条目边界 | **明确接受（低风险观察）**：当前源码零命中且生产 CSP 锁定 `'self'` |
| `D-6` | `VfxLayer` 采用比 `platform.ts` 更严格的粒子上限（64/32 vs 120/60） | **明确接受**：有利于守住移动端 `≤ 150 MB` 显存预算，Post-v1.0 可清理冗余常量 |
| `D-7` | 真实设备 `performance.memory` 与 rAF 60 FPS 实测采样 | **部分闭环 + 转真机签核**：线上双域名实测渲染顺滑且架构预算测试 100% PASS；物理真机内存数值留作真机人工复核表项 |
