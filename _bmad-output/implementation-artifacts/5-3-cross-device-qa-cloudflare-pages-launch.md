# Story 5.3: 双端全回归验收与 Cloudflare Pages 正式部署上线

Status: done
baseline_commit: cf798f1

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 玩家,
I want 通过公开的 Cloudflare Pages 网址在电脑和手机浏览器随时打开畅玩 v1.0 正式版并享受长期缓存秒开,
so that 随时随地都能分享和游玩完整的《浮空秘藏 · 硬核异形大富翁》。

## Acceptance Criteria

1. **Cloudflare Pages 静态缓存策略、零 404 图标与安全响应头加固**
   - **Given** 已通过 Story 5.1 平衡定标与 Story 5.2 硬预算审计的生产构建产物 `dist/` 与静态目录 `public/`
   - **When** 审查并加固 Cloudflare Pages 静态交付配置（`public/_headers`、`public/favicon.svg`、`index.html`）与自动化审计脚本
   - **Then** `public/_headers`（构建后原样复制到 `dist/_headers`）完整满足 Cloudflare Pages 生产交付规范：
     - 全局 `/*` 保持基础安全响应头：`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: strict-origin-when-cross-origin`、`Content-Security-Policy` 严格锁定 `default-src 'self'` 且零外部 CDN 域名；
     - HTML 入口 `/` 与 `/index.html` 配置 `Cache-Control: public, max-age=0, must-revalidate`，防止发版后边缘或浏览器缓存旧 HTML 引用已失效的哈希 JS/CSS 分块；
     - Vite 指纹产物 `/assets/*.js` 与 `/assets/*.css` 配置长期不可变缓存：`Cache-Control: public, max-age=31536000, immutable`；
     - 流式 BGM `/assets/audio/bgm/*` 配置缓存与 Range 流式响应头：`Cache-Control: public, max-age=604800` 与 `Accept-Ranges: bytes`；
   - **And** 新增轻量化手绘风格自托管站点图标 `public/favicon.svg`（`≤ 2 KiB`，遵循 `2px` `#3A2B1F` 羊皮纸墨线风格、零原生 Emoji、零外部 URL）并在 `index.html` 通过 `<link rel="icon" type="image/svg+xml" href="/favicon.svg" />` 注册，彻底消除线上环境浏览器请求 `/favicon.ico` 引发的 404 控制台报错；
   - **And** `scripts/budgetAuditCore.ts`、`scripts/audit-budget.ts` 与 `tests/audit/budgetAudit.test.ts` 新增独立的 Cloudflare Pages 交付头与图标合规审计函数 `auditCloudflareDelivery(projectRoot, distDir)`（按路径块精确解析 `_headers`，校验 `/` 与 `/index.html` 的 `must-revalidate`、`/assets/*.js` & `/assets/*.css` 的 `immutable`、`/assets/audio/bgm/*` 的 `Accept-Ranges: bytes` + `Cache-Control`、`/*` 安全响应头、以及 `public/favicon.svg` / `dist/favicon.svg` 与 `index.html` 注册），并确保 `pnpm audit:budget` 100% PASS 且不破坏既有 `auditZeroCdn` / `auditDistBudgets` 单测。

2. **双端手势/安全区加固与 `EXPERIENCE.md` 三条核心旅程（Flow 1–3）全回归验收**
   - **Given** 完整 v1.0 前端与规则引擎工程，以及 `EXPERIENCE.md` 定义的三条端到端旅程（覆盖全部 17 个 IA 表面 S01–S17）
   - **When** 完成移动端根层手势防误触与横屏安全区修复、编写 Flow 1–3 自动化回归测试套件，并在桌面端与移动端视口（竖屏与横屏双态）执行全流程回归
   - **Then** 移动端手势防护与安全区零缺陷：
     - `src/styles/theme.css` 在 `html, body, #root` 顶层补齐 `overscroll-behavior: none;`（与 `.board-canvas-surface` 的 `touch-action: none; overscroll-behavior: none;` 形成双层防线）；
     - 修复 `src/styles/theme.css` 中 `@media (max-height: 520px) and (orientation: landscape)` 下 `.hud-dock-landscape-compact` 的 `padding-bottom: 0.25rem;` 覆盖 `.safe-pad-bottom` 的真实回归缺陷，改为 `padding-bottom: calc(var(--safe-bottom) + 0.25rem);`，并在 `src/ui/PlayableBoardView.tsx` 底部栏 `<footer>` 及 `src/ui/drawers/DrawerShell.tsx` 补齐左右安全区避让（`safe-pad-left safe-pad-right`），确保横屏刘海/灵动岛与底部手势指示条零遮挡；
     - 确认移动双指捏合不触发浏览器原生缩放、下拉不触发原生下拉刷新，缩放严格锁定 `0.22×–2.0×`，拖拽位移 `> 8px` 抑制节点误点；
   - **And** 完整跑通并验证 `EXPERIENCE.md` 三条核心旅程及异常分支（以确定性自动化集成测试 `tests/e2e/flowsRegression.test.ts` + 浏览器实测双轨佐证）：
     - **Flow 1（桌面端 · 认知建立与收藏闭环）**：S01 冷启动改名与自定义新局 → S02/S03 顶栏与新手轻引导 → S06 快捷键（`M`/`F`/`Space`/`1–4`/`Esc`）与节点悬停拆解 → S12 无主购地、40% 巡视补贴与免费升级 → 相邻连携光脉与悬赏①达成 → S09 限次远程升级与 S10 天赋/悬赏查看 → S15 图鉴与 S16 设置音量 → **异常分支**：无痕模式本地存储禁写降级为内存模式并弹出非阻塞提示、不白屏不卡局；
     - **Flow 2（移动端竖/横屏 · 续玩、岔路预判、首登秘境与回港爆发）**：S01 续玩摘要卡一键恢复 → 单指平移与双指捏合缩放（位移 `> 8px` 抑制节点误点）→ S11 岔路情报预判与路径高亮 → 首登秘境 3 选 1、奇遇裂隙、星界传送门可选跃迁、黑市走私摊 → S07 发动「市场操盘书」+ S08 黑市高位限额抛售 + S10 遗物前置不消耗解锁天赋 → 回港爆发清算（4 章倍率）与宝库阶位晋升 → **异常分支**：模拟页面刷新/进程回收后跨刷新自动读档恢复率 `100%`（含中断态原位恢复）；浏览器自动播放策略拦截（`NotAllowedError`）时静默降级为纯 SFX 且首次用户手势后平滑解锁 BGM；
     - **Flow 3（双端 · 终局高压逆转、债务赎身、脚下布防反制与无缝转无尽）**：S05 领跑预警与 S04 对手镜头定位 → 固定节奏有序 AI 播演（零倍速/快进按钮）→ 高危过路费自主护盾抉择 → **S14 交互式债务赎身**（变卖建材 + 抵押地块清偿恢复；含步进中途猜拳机器人败北欠费 `AFTER_ROBOT_DUEL` 挂起恢复；及资产耗尽宣告破产直入 S17 分支）→ 脚下施放「建桥/断桥令」「自动猜拳机器人」「绝对路障（免自拦）」「地貌重塑卷」、亲身无反制强买、守冷却「量子传送石」（S13 全图选点）→ S09/S12 Lv.4 双分支进化（要塞 vs 奇观）→ **S17 胜负与无尽过渡**：回合初扣税净现金达标胜出 → 无缝转入 `♾️` 无尽囤积模式；以及 AI 净现金达标判负、S16 长按 `800ms` 主动认输写入图鉴与生涯战绩闭环。

3. **Cloudflare Pages 生产环境正式部署与线上实测验收**
   - **Given** `pnpm verify`（`pnpm test && pnpm build`）与 `pnpm audit:budget` 100% 通过的最新 `dist/` 产物
   - **When** 配置并发布至 Cloudflare Pages 生产环境（Build command: `pnpm build`，Output directory: `dist`，Node.js `22 LTS+`）
   - **Then** 线上 Cloudflare Pages 生产 URL 可公开访问，实测响应头验证通过：
     - `/` 与 `/index.html` 返回 `Cache-Control: public, max-age=0, must-revalidate` 及全部安全响应头（含 `Content-Security-Policy` 锁定 `'self'`）；
     - `/assets/*.js` 与 `/assets/*.css` 返回 `Cache-Control: public, max-age=31536000, immutable`；
     - `/assets/audio/bgm/*.m4a` 支持 HTTP `Range` 请求（返回 `206 Partial Content` 与 `Accept-Ranges: bytes`）；
     - `/favicon.svg` 返回 `200 OK`；
   - **And** 实测线上生产环境关键指标全部达标：
     - 首屏 TTI `< 2.0s`；
     - 浏览器 DevTools 控制台 **0 错误**、网络面板 **0 外部 CDN / 第三方域名请求**、首屏 S01 不预载 `vendor-pixi`；
     - 承接 `deferred-work.md` **D-7** 遗留复核项：在真实浏览器（桌面 Chrome DevTools Performance/Memory 面板及移动端真机 Chrome/Safari）复核中后期 5 分钟交互帧率稳定 `60 FPS`（帧耗时 `≤ 16.6ms`）与常驻内存（桌面 `≤ 250 MB`、移动 `≤ 150 MB`）。

4. **双端回归验收与上线签核报告沉淀（严格诚实数据口径）**
   - **Given** 所有自动化测试、本地预览检查、Cloudflare Pages 线上观测与真机复核结果
   - **When** 整理输出上线验收归档文档
   - **Then** 沉淀 `_bmad-output/implementation-artifacts/5-3-qa-launch-report.md`，清晰分栏记录：
     - 自动化回归套件（`pnpm verify`、`pnpm audit:budget`、`tests/e2e/flowsRegression.test.ts`）结果；
     - Cloudflare Pages 部署配置、线上 URL（若未获凭据则明确标注待人工授权部署步骤，严禁编造）、HTTP 响应头核验日志与 TTI 测量记录；
     - 桌面（Chrome / Edge / Safari / Firefox）与移动（iOS Safari / Android Chrome，竖屏 + 横屏）回归矩阵（逐项标注「自动化/预览已验」与「真机人工签核」，**严禁虚报未实测真机数据**）；
     - `deferred-work.md` 全量遗留项（`D1`、`DF2`、`F1`、`D-2`、`D-6`、`D-7`、`R-1`）的 v1.0 上线处置结论（已解决 / 明确接受为 v1.0 已知权衡 / 延后至 Post-v1.0）。

## Tasks / Subtasks

- [x] Task 1: 加固 Cloudflare Pages 缓存头、零 404 Favicon 与审计守卫（AC: #1）
  - [x] Subtask 1.1: 更新 `public/_headers`，补充 `/` 与 `/index.html` 的 `Cache-Control: public, max-age=0, must-revalidate` 规则（可选补充 `/favicon.svg` 合理缓存），保持 `/*` 安全响应头（含严格 `'self'` CSP）、`/assets/*.js` & `/assets/*.css` 长期 `immutable` 缓存、以及 `/assets/audio/bgm/*` 的 `max-age=604800` 与 `Accept-Ranges: bytes`。
  - [x] Subtask 1.2: 新增轻量化手绘矢量图标 `public/favicon.svg`（`≤ 2 KiB`，采用羊皮纸暖底 `#F4EAD5` + `2px` `#3A2B1F` 墨线 + 鎏金 `#D4942A` 罗盘/浮岛徽章风格，零外部引用、零原生 Emoji，仅含标准 `xmlns="http://www.w3.org/2000/svg"`），并在 `index.html` 中注册 `<link rel="icon" type="image/svg+xml" href="/favicon.svg" />`。
  - [x] Subtask 1.3: 在 `scripts/budgetAuditCore.ts` 新增导出 `CloudflareDeliveryAuditResult` 与 `auditCloudflareDelivery(projectRoot, distDir)`（按 `_headers` 路径块精确解析校验，不修改既有 `auditZeroCdn` 夹具契约），接入 `runFullBudgetAudit()` 并在 `scripts/audit-budget.ts` 输出 `[6] Cloudflare Pages 交付头与站点图标` 分节；在 `tests/audit/budgetAudit.test.ts` 补充合规、缺 HTML `must-revalidate`、缺 `Accept-Ranges: bytes`、错误路径块归属、缺 `favicon.svg` 与 `favicon.svg` 含外链/Emoji 的完整单测。

- [x] Task 2: 移动端根层手势防护与横屏安全区缺陷修复（AC: #2）
  - [x] Subtask 2.1: 更新 `src/styles/theme.css`：
    - 在 `html, body, #root` 增加 `overscroll-behavior: none;`，确保手指在顶栏/抽屉边缘下拉或横滑时不触发浏览器原生下拉刷新或橡皮筋回弹；
    - 修复 `@media (max-height: 520px) and (orientation: landscape)` 中的 `.hud-dock-landscape-compact`，将 `padding-bottom: 0.25rem;` 改为 `padding-bottom: calc(var(--safe-bottom) + 0.25rem);`，防止覆盖 `.safe-pad-bottom` 导致横屏底部栏与手势条重叠。
  - [x] Subtask 2.2: 在 `src/ui/PlayableBoardView.tsx`（第 1424 行 `<footer>`）与 `src/ui/drawers/DrawerShell.tsx`（第 50 行外层抽屉容器）补齐左右安全区避让（`safe-pad-left safe-pad-right`），复核其余贴边 HUD（`S03` 顶栏、`S05` 战况条、`S06` 镜头条、`S04` 对手快览、模态遮罩）无响应式 utility 覆盖安全区变量的情况，确认除已决策保留的 `D1` 顶栏紧凑特例外全端交互热区均 `≥ 44×44 px`（间距 `≥ 8px`），无横/竖屏遮挡或水平溢出。

- [x] Task 3: 编写 `EXPERIENCE.md` Flow 1–3 全旅程自动化回归套件（AC: #2）
  - [x] Subtask 3.1: 新建 `tests/e2e/flowsRegression.test.ts`（Vitest Node 环境自动扫描 `tests/**/*.test.ts`，采用固定种子 Mulberry32，零 flaky），串联 `executeCommand`、`LocalSessionTransport`、`createPersistenceManager`、`extractCompendiumProgress` / `recordRunConclusion`、`AudioManager`、`decideAiCommand`、`EventPlaybackController`、`buildNewGameOptions` / `resolveLobbyResumeCard` 与 `resolveRunEndFromTransition`，端到端覆盖 `EXPERIENCE.md` 三条核心旅程及异常分支：
    - Flow 1：新局配置 → 购地/连携/40% 巡视补贴/悬赏① → 每回合限 1 次远程升级 → 收藏图鉴写入 → 无痕存储写失败平滑切内存模式与单次非阻塞通知；
    - Flow 2：保存后模拟刷新/回收 100% 原位恢复（含 `JUNCTION_CHOICE`、`SECRET_REWARD`、`MYSTERY_EVENT`、`STARGATE_TELEPORT` 等中断态）→ 市场操盘书 + 黑市限额抛售 → 遗物前置不消耗解锁天赋 → 4 章回港爆发清算与宝库晋升 → 自动播放拦截（`NotAllowedError`）静默降级纯 SFX + 首次手势解锁；
    - Flow 3：高危过路费自主护盾 → `DEBT_LIQUIDATION` 交互清偿恢复、步进中途 `AFTER_ROBOT_DUEL` 债务挂起恢复、以及资产耗尽破产终局 → 脚下道具（动桥/猜拳机器人/免自拦路障/地貌重塑）+ 无反制亲身强买 + 守冷却量子传送石 → Lv.4 双分支进化 → 回合初扣税净现金达标胜出并无缝切入无尽模式 + AI 达标判负 + 主动认输写入图鉴与生涯战绩。
  - [x] Subtask 3.2: 串行运行 `pnpm verify`（`pnpm test && pnpm build`）与 `pnpm audit:budget`，确认全部测试文件、TypeScript 严格编译、Vite 8 构建与硬预算/Cloudflare 交付头审计 100% PASS。

- [x] Task 4: 本地生产预览（`vite preview`）多视口实测与真机/浏览器 QA 清单执行（AC: #2, #3）
  - [x] Subtask 4.1: 启动 `pnpm preview --port 4173`，分别在桌面视口（`1440×900`）、移动竖屏（`390×844`）与移动横屏（`844×390`）验证：
    - `/favicon.svg` 加载 `200 OK`，控制台 **0 错误**，网络面板 **0 外部 CDN 请求**；
    - S01 大厅不预载 `vendor-pixi`，点击「扬帆启程」后顺畅懒加载进入 S02 画布，完整验证掷骰、岔路选择、打开/关闭单层互斥抽屉、刷新页面经「继续上次战局」100% 恢复；
    - 验证 `prefers-reduced-motion` 与暗色星海主题（`astral`）切换无视觉错位，移动横屏下底部栏/抽屉无纵向或横向溢出。
  - [x] Subtask 4.2: 若环境支持桌面 Chrome DevTools Performance/Memory 采样，实测并记录中后期交互 FPS（`≤ 16.6ms`）与堆内存（桌面 `≤ 250 MB`）数据以闭环 `deferred-work.md` **D-7**；对于跨浏览器（Safari/Firefox）及物理真机（iOS Safari / Android Chrome 竖横屏手势、刘海安全区与 `≤ 150 MB` 内存）中无法在本地沙盒自动执行的部分，在验收报告中输出清晰的真机人工复核表（**严禁伪造实测结果**）。

- [x] Task 5: Cloudflare Pages 生产部署与上线验收报告归档（AC: #3, #4）
  - [x] Subtask 5.1: 检查本地部署先决条件（`git remote -v`、Cloudflare API Token / `wrangler` 登录态）。若已配置 Cloudflare 凭据，执行部署（`pnpm dlx wrangler pages deploy dist --project-name dafuwen` 或推送至已绑定 Cloudflare Pages 的远程分支），并对线上 URL 执行 `curl -I` 响应头核验（`/`、`index.html`、`/assets/*.js`、`/assets/*.css`、`/assets/audio/bgm/cloud_gen_shin.m4a` 带 `Range: bytes=0-1023`、`/favicon.svg`）与首屏 TTI `< 2.0s`、零控制台错误实测。
  - [x] Subtask 5.2: 若当前本地仓库尚未绑定 Git 远程或未配置 Cloudflare 登录凭据（需人类在 Cloudflare Dashboard 连接仓库或执行 `wrangler login` 授权），**切勿猜测或伪造线上 URL**：完成全部本地代码加固、自动化测试与 `vite preview` 多视口验证，在验收报告中清晰写明一步式部署命令与 Cloudflare Dashboard 参数（Build command: `pnpm build`，Output directory: `dist`，Node version: `22`），并在交付总结中明确指出待人类授权部署与真机签核的门禁项。
  - [x] Subtask 5.3: 沉淀 `_bmad-output/implementation-artifacts/5-3-qa-launch-report.md`，并同步审阅更新 `_bmad-output/implementation-artifacts/deferred-work.md`（若 `D-7` 已完成真机/浏览器采样则标记解决；明确记录其余遗留项 `D1`/`DF2`/`F1`/`D-2`/`D-6`/`R-1` 的 v1.0 上线处置结论）。

## Dev Notes

### 现有代码逐文件实查（CRITICAL — 实现前必读，防止破坏既有功能）

1. **`public/_headers`（UPDATE）**
   - **当前状态**：第 1–15 行已配置 `/*`（`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: strict-origin-when-cross-origin`、`Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'`）、`/assets/*.js` & `/assets/*.css`（`Cache-Control: public, max-age=31536000, immutable`）与 `/assets/audio/bgm/*`（`Cache-Control: public, max-age=604800` + `Accept-Ranges: bytes`）。
   - **本 Story 变更**：补齐 `/` 与 `/index.html` 两个路径块，均声明 `Cache-Control: public, max-age=0, must-revalidate`（可选同时为 `/favicon.svg` 配置 `Cache-Control: public, max-age=604800`）。
   - **必须保留**：严禁放宽 `/*` 的 `default-src 'self'` CSP 或引入任何外部域名/协议相对 URL（`tests/engine/boundaries.test.ts` 与 `auditZeroCdn` 已启用 `HEADER_PROTOCOL_RELATIVE_URL_RE` 强守卫）。

2. **`public/favicon.svg`（NEW）与 `index.html`（UPDATE）**
   - **当前状态**：`public/` 下仅有 `_headers` 与 4 首 BGM（`catharsis.m4a`、`cloud_gen_shin.m4a`、`distant_horizon.m4a`、`skyward_cartography.m4a`），无任何站点图标；`index.html`（16 行）未声明 `<link rel="icon">`。
   - **本 Story 变更**：新增手绘风格矢量 `public/favicon.svg`（`≤ 2 KiB`，参考 `src/assets/svg/` 的羊皮纸 `#F4EAD5` 底 + `#3A2B1F` `2px` 墨线 + `#D4942A` 鎏金罗盘/浮岛徽章，仅用标准 `xmlns="http://www.w3.org/2000/svg"`，零原生 Emoji，零外链），并在 `index.html` `<head>` 插入 `<link rel="icon" type="image/svg+xml" href="/favicon.svg" />`。
   - **必须保留**：`index.html` 既有 `<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />` 与 `<meta name="theme-color" content="#F4EAD5" />`。

3. **`scripts/budgetAuditCore.ts`（UPDATE）、`scripts/audit-budget.ts`（UPDATE）与 `tests/audit/budgetAudit.test.ts`（UPDATE）**
   - **当前状态**：`runFullBudgetAudit()` 运行 5 项审计（`distBudgets`、`zeroCdn`、`devTreeShake`、`staticRedlines`、`persistenceBenchmark`）；`tests/audit/budgetAudit.test.ts` 对 `auditZeroCdn` 使用了最小化临时夹具（仅含 `/* \n Content-Security-Policy: default-src 'self'`，不含缓存头与 `favicon.svg`）。
   - **关键防坑**：**切勿把 Cloudflare Pages 缓存头或 `favicon.svg` 校验塞进现有 `auditZeroCdn()`**，否则会破坏已有 4 个 `auditZeroCdn` 夹具测试！应新增独立导出函数 `auditCloudflareDelivery(projectRoot: string, distDir: string): CloudflareDeliveryAuditResult`，按 `_headers` 路径块精确解析（过滤 `#` 注释与空行，逐块归集 `Header: Value`）分别校验 `public/_headers` 与 `dist/_headers`（若存在）、`public/favicon.svg` 与 `dist/favicon.svg`（存在性、大小 `≤ 4 KiB`、零外链、零原生 Emoji）及 `index.html` / `dist/index.html` 的 `<link rel="icon" ... href="/favicon.svg">`，将其并入 `FullBudgetAuditReport.cloudflareDelivery` 与 `passed` 汇总，并同步在 `scripts/audit-budget.ts` 打印 `[6] Cloudflare Pages 交付头与站点图标`。

4. **`src/styles/theme.css`（UPDATE）、`src/ui/PlayableBoardView.tsx`（UPDATE）与 `src/ui/drawers/DrawerShell.tsx`（UPDATE）**
   - **实查发现的真实安全区/手势缺陷（必须修复）**：
     1. `src/styles/theme.css:139-151`：`html, body, #root` 缺少 `overscroll-behavior: none;`（当前仅 `.board-canvas-surface` 有设置），导致在画布外边缘（顶栏/抽屉边缘）下拉时可能触发移动端浏览器原生下拉刷新/橡皮筋回弹。
     2. `src/styles/theme.css:300-303`（经实测编译产物 `dist/assets/index-*.css` 顺序确认：`.safe-pad-bottom` 位于字节偏移 `83589`，而 `.hud-dock-landscape-compact` 位于 `84122`）：在 `@media (max-height: 520px) and (orientation: landscape)` 下，`.hud-dock-landscape-compact` 的 `padding-bottom: 0.25rem;` 直接覆盖了 `PlayableBoardView.tsx:1424` `<footer>` 上的 `.safe-pad-bottom`！必须改为 `padding-bottom: calc(var(--safe-bottom) + 0.25rem);`。（注：`.hud-top-landscape-compact` 挂在 `PlayableBoardView.tsx:900` 的内层胶囊，而非外层 `safe-pad-top` 容器 `897` 行，故未覆盖顶部安全区。）
     3. `src/ui/PlayableBoardView.tsx:1424` 的 `<footer>` 与 `src/ui/drawers/DrawerShell.tsx:50` 的抽屉外层容器目前只有 `safe-pad-bottom`，在移动横屏（刘海/灵动岛位于左右侧）时缺少 `safe-pad-left safe-pad-right`，需补齐。
   - **必须保留**：`.atlas-scrollbar` 抽屉内部垂直滚动行为、`PlayableBoardView.tsx` 既有单层互斥抽屉/模态与热区结构（`D1` 顶栏 5 枚紧凑快捷按钮为已决策保留项，本 Story 不改动）。

5. **`src/audio/audioManager.ts` 与 `src/renderer/CameraController.ts`（VERIFY ONLY — 非回归发现缺陷不重写）**
   - `AudioManager` 已实现 HTML5 `<audio preload="none">`、自动播放策略捕获（`autoplayBlocked = true` 静默降级纯 SFX）与可重试的 `click` / `keydown` 首次手势解锁（支持 `data-audio-ignore-unlock="true"` 防止点设置按钮抢跑起播）。
   - `CameraController` 已实现统一 Pointer Events 单指拖拽、双指捏合缩放（`CAMERA_ZOOM_MIN = 0.22` 至 `CAMERA_ZOOM_MAX = 2.0`）、`> 8px` 拖拽阈值抑制节点误点、`wheel` `passive: false` 及 `dblclick` 防双击放大。
   - 若多视口/浏览器实测发现真实缺陷再做精准最小修复并附带单测。

6. **`tests/e2e/flowsRegression.test.ts`（NEW）编写要点**
   - Vitest 运行环境为 `node`（见 `vite.config.ts`: `environment: 'node'`, `include: ['tests/**/*.test.ts']`, `maxWorkers: 2`），无需引入 Playwright/jsdom 等任何第三方依赖。
   - 直接串联真实模块验证端到端数据流：
     - 纯规则引擎：`createInitialGameState`（`src/engine/state.ts`）、`executeCommand`（`src/engine/reducer.ts`）、`ARCHIPELAGO_V2_MAP`（`src/config/mapArchipelagoV2.ts`）、`DEFAULT_BALANCE_CONFIG`（`src/config/balance.ts`）；
     - 传输与播演：`LocalSessionTransport`（`src/runtime/transport.ts`）、`EventPlaybackController`（`src/runtime/playbackController.ts`）、`decideAiCommand`（`src/ai/agent.ts`）；
     - 持久化与图鉴：`createPersistenceManager`（`src/storage/persistence.ts`，支持注入内存/抛错 `StorageLike` 模拟无痕禁写与跨刷新重载）、`extractCompendiumProgress` / `recordRunConclusion`（`src/storage/compendium.ts`）；
     - 大厅与终局模型：`buildNewGameOptions` / `resolveLobbyResumeCard`（`src/ui/lobby/lobbyModel.ts`）、`resolveRunEndFromTransition`（`src/state/gameStore.ts`）；
     - 音频降级：`AudioManager`（`src/audio/audioManager.ts`，注入 mock `HtmlAudioLike` 模拟 `NotAllowedError` 自动播放拦截与 `unlockWithUserGesture()` 恢复）。
   - **严格确定性**：所有随机种子固定传入字符串种子，禁用裸 `Math.random()`；涉及 AI 性能的测试注意串行运行 `pnpm verify`（避免 `DF2` CPU 争抢波动）。
   - 注意 `src/config/constants.ts` 中 `TOTAL_ITEM_COUNT = 13`（含自动猜拳机器人）、`FIXED_PLAYBACK_MS` 为 `HUMAN_STEP: 260` / `AI_STEP: 220` / `REDUCED_MOTION: 120`（均经 Story 3.4 / 5.1 定标），测试断言直接引用 SSOT 常量，不硬编码旧数值。

7. **Cloudflare Pages 工具链现状与诚实交付门禁（OPERATIONAL NOTE）**
   - 本地环境已核验：`node v24.18.0`、`pnpm 11.21.0`、`git 2.46.2`；`vite.config.ts` 已配置 `allowedHosts: ['.tlragso.cc.cd', '.trycloudflare.com']`，构建命令 `pnpm build`（`tsc --noEmit && vite build`），输出目录 `dist/`。
   - 当前仓库实查：`git remote -v` 为空（尚未绑定 Git 远程），本地未检测到全局 `wrangler` 或 Cloudflare API Token。
   - **诚实原则**：若执行部署时无 Cloudflare 授权凭据/远程仓库，**严禁伪造线上 URL、响应头日志或真机 FPS/内存数值**；应完成全部本地加固、`pnpm verify`、`pnpm audit:budget` 与 `pnpm preview` 实测，把完整的一步式部署参数/命令与待人类签核清单沉淀至 `_bmad-output/implementation-artifacts/5-3-qa-launch-report.md`，明确交由人类完成 Cloudflare 授权发布与物理真机签核。

8. **`deferred-work.md` 遗留项对接（截至 `cf798f1`）**
   - **已闭环（无需重做）**：`W1`、`DF1`、`F2`、`D-1`、`D-3`、`D-4`、`D-5`、`R-2`、`R-3`、`R-4`、`R-5`；
   - **本 Story 重点推进**：`D-7`（桌面 Chrome DevTools / 真机 `performance.memory` 与 rAF FPS 复核，实测后闭环或诚实记录待真机签核）；
   - **明确不纳入本 Story 重构范围（记录于上线报告处置结论）**：
     - `D1`（顶栏 5 枚紧凑快捷按钮 `h-8 / md:h-9`，已由用户决策 D1-B 保留）；
     - `F1`（`PlayableBoardView.tsx` 拆分与 `debtDisposalOverlay` 重命名，Post-v1.0 技术债）；
     - `DF2`（`tests/ai/agent.test.ts` 与 `pnpm build` 并行 CPU 争抢，串行 `pnpm verify` 稳定通过）；
     - `D-2` / `D-6` / `R-1`（低风险审计/微调备注，保持观察）。

### Project Structure Notes

- 新增文件：
  - `public/favicon.svg`（轻量化手绘羊皮纸墨线站点图标，`≤ 2 KiB`）
  - `tests/e2e/flowsRegression.test.ts`（`EXPERIENCE.md` Flow 1–3 全旅程与异常分支确定性自动化回归套件）
  - `_bmad-output/implementation-artifacts/5-3-qa-launch-report.md`（双端回归验收、Cloudflare Pages 部署配置/核验与遗留项签核报告）
- 修改文件：
  - `public/_headers`（补齐 `/` 与 `/index.html` 的 `Cache-Control: public, max-age=0, must-revalidate`）
  - `index.html`（注册 `<link rel="icon" type="image/svg+xml" href="/favicon.svg" />`）
  - `src/styles/theme.css`（`html, body, #root` 补齐 `overscroll-behavior: none;`；修复 `.hud-dock-landscape-compact` 保留 `var(--safe-bottom)`）
  - `src/ui/PlayableBoardView.tsx`（底部栏 `<footer>` 补齐 `safe-pad-left safe-pad-right`）
  - `src/ui/drawers/DrawerShell.tsx`（抽屉外层补齐 `safe-pad-left safe-pad-right`）
  - `scripts/budgetAuditCore.ts`（新增 `auditCloudflareDelivery()` 并纳入 `runFullBudgetAudit()`）
  - `scripts/audit-budget.ts`（输出 `[6] Cloudflare Pages 交付头与站点图标` 审计结果）
  - `tests/audit/budgetAudit.test.ts`（新增 `auditCloudflareDelivery()` 正向与违规分支单测）
  - `_bmad-output/implementation-artifacts/deferred-work.md`（同步记录 `D-7` 及全量遗留项 v1.0 处置状态）
- 严禁触碰 `src/engine/` 或 `src/ai/` 的纯规则逻辑（除非 Flow 1–3 回归暴露真实缺陷，且修复必须附带固定种子回归单测与 `pnpm sim` 复验）；严禁新增任何第三方运行时依赖。

### Project Context Rules

- **技术栈与版本**：`pixi.js v8.23.0`（命令式隔离，禁 `@pixi/react`）、`react v19.3`、`tailwindcss v4.3`（CSS-first `@theme`）、`vite v8.4`（Rolldown）、`typescript v7.0.2`（`strict: true`）、`zustand v5.1.0`、`zod v4.6.7`、`vitest v5.1.2`、Node.js `22 LTS+`。
- **Cloudflare Pages 零 CDN 交付**：构建命令 `pnpm build` 输出 `dist/`；零外部字体/脚本/CDN 依赖；`public/_headers` 锁定 CSP `default-src 'self'`、HTML `must-revalidate`、静态指纹 `immutable`、BGM `Accept-Ranges: bytes`；BGM 强制 HTML5 `<audio preload="none">` 流式加载（严禁 `decodeAudioData`）。
- **硬预算与 DEV 隔离**：首屏 TTI `< 2.0s`；中后期满建筑稳定 `60 FPS`（`≤ 16.6ms`）；内存桌面 `≤ 250 MB`、移动 `≤ 150 MB`；自动存盘 `< 50 ms`；`src/ui/debug/` 与 DEV 符号在 `dist/assets/*.js` 保持 `0` 残留。
- **双端交互与安全区**：画布 `touch-action: none` + 顶层/画布双层 `overscroll-behavior: none`；缩放锁定 `0.22×–2.0×`、拖拽 `> 8px` 抑点；全贴边 HUD 叠加 `env(safe-area-inset-*)`；音频拦截静默降级纯 SFX 且首次手势解锁。
- **物理单向依赖与反模式红线**：严守 `ui / renderer → state → runtime → ai → engine → config → types`；引擎/AI 禁裸 `Math.random()`；热路径禁 `logger.*`；UI/渲染/SVG 禁原生系统 Emoji、动态数字启用 `tabular-nums`；严禁恢复“40,000 总估值分”、亲身强买“原主加价反制弹窗”或“一键快进 / `1x/2x/4x` 倍速按钮”。

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 5.3：双端全回归验收与 Cloudflare Pages 正式部署上线]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-DaFuWen-2026-12-18/EXPERIENCE.md#Key Flows]
- [Source: _bmad-output/game-architecture.md#Cloudflare Pages 部署配置]
- [Source: _bmad-output/project-context.md]
- [Source: _bmad-output/implementation-artifacts/5-2-zero-cdn-bundle-perf-budget-audit.md]
- [Source: _bmad-output/implementation-artifacts/5-2-perf-budget-audit-report.md]
- [Source: _bmad-output/implementation-artifacts/deferred-work.md]

## Dev Agent Record

### Agent Model Used

Antigravity Orchestrator (with Dev Autopilot Spec & Gemini Desktop initial implementation, direct verification, multi-viewport browser QA, and live Cloudflare production verification)

### Debug Log References

- `pnpm verify` (`vitest run` 31/31 files, 202/202 tests PASS; `tsc --noEmit && vite build` PASS)
- `pnpm audit:budget` (ALL 6 HARD BUDGETS PASSED, including `[6] Cloudflare Pages 交付头与站点图标`)
- Live HTTP header audit on `https://solopoly.tlragso.cc.cd` & `https://solopoly.tlragso.workers.dev`
- Multi-viewport real browser QA on local `vite preview` & live Cloudflare Workers Static Assets (`1440×900`, `390×844`, `844×390`)

### Completion Notes List

- Completed Cloudflare static delivery hardening (`public/_headers`, `public/favicon.svg`, `index.html`, `wrangler.jsonc`, and `auditCloudflareDelivery()` in `scripts/budgetAuditCore.ts` + `scripts/audit-budget.ts`).
- Fixed mobile gesture/safe-area/layout defects caught in real multi-viewport browser QA: top-level `overscroll-behavior: none`, landscape bottom/left/right safe-area preservation, `390×844` two-row top HUD wrapping (`74px <= 76px`, 0 occluded controls), and `844×390` landscape drawer top/bottom clearance (`+5.6px` / `+0.8px`).
- Added deterministic `tests/e2e/flowsRegression.test.ts` covering `EXPERIENCE.md` Flow 1–3 and error/fallback branches.
- Caught and resolved a critical production-only strict-CSP (`script-src 'self'`) PixiJS v8 `unsafe-eval` crash by importing `pixi.js/unsafe-eval` in `src/renderer/BoardRenderer.ts` with a regression guard in `tests/renderer/renderBudget.test.ts`.
- Verified live production deployment on `https://solopoly.tlragso.workers.dev` (0 console errors, 0 external CDN requests, rendered PixiJS board, 100% reload resume) and `https://solopoly.tlragso.cc.cd` (800 ms warm first-screen load, 0 app/PixiJS errors).
- Archived `_bmad-output/implementation-artifacts/5-3-qa-launch-report.md` and updated `deferred-work.md` & `sprint-status.yaml`.

### File List

- `public/_headers` (updated)
- `public/favicon.svg` (new)
- `index.html` (updated)
- `wrangler.jsonc` (new)
- `src/renderer/BoardRenderer.ts` (updated)
- `src/styles/theme.css` (updated)
- `src/ui/PlayableBoardView.tsx` (updated)
- `src/ui/drawers/DrawerShell.tsx` (updated)
- `scripts/budgetAuditCore.ts` (updated)
- `scripts/audit-budget.ts` (updated)
- `tests/audit/budgetAudit.test.ts` (updated)
- `tests/renderer/renderBudget.test.ts` (updated)
- `tests/e2e/flowsRegression.test.ts` (new)
- `_bmad-output/implementation-artifacts/5-3-cross-device-qa-cloudflare-pages-launch.md` (new/updated)
- `_bmad-output/implementation-artifacts/5-3-qa-launch-report.md` (new)
- `_bmad-output/implementation-artifacts/deferred-work.md` (updated)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (updated)
