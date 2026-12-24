# Deferred Work

## Deferred from: code review of 3-3-eighteen-hud-components-responsive-peek-a11y & 3-4-tabletop-juice-reduced-motion-dual-audio (2026-12-22)

- ~~**W1 (`src/ui/hud/CameraControlRail.tsx:29`)**~~ **[已解决]**：`CameraControlRail.tsx` 桌面端与移动端外层 `<aside>` 均已统一使用 `right-[calc(var(--safe-right,0px)+0.75rem)]` 并移除冗余 `safe-pad-right`。

## Deferred from: code review of 4-2-parchment-lobby-custom-new-game (2026-12-23)

- **D1 (`src/ui/PlayableBoardView.tsx:584,613,634,643,660`)**：局内单行顶栏 5 枚快捷按钮高度为 `h-8 / md:h-9`（32px / 36px），低于全端 `≥ 44×44px` 触控热区规范。用户决策采用 D1-B：暂保留当前紧凑视觉特例，延后统一评估。
- ~~**DF1 (`src/state/gameStore.ts:137-145`)**~~ **[已于 Story 5.2 解决]**：已移除 `gameStore.ts` 模块加载期同步执行的 `gamePersistence.loadActiveRun()` 全量 Zod 校验，改为冷启动轻量占位态 + `LobbyView` 经 `readActiveRunSummary()` 快速读取摘要头，点击「继续上次战局」时再执行全量校验与 `hydrateSavedRun()`。
- **DF2 (`tests/ai/agent.test.ts:858`)**：AI 决策 3ms P95 性能断言与 `pnpm build` 并行运行时因 CPU 争抢偶发波动；串行执行 `pnpm test` 稳定通过，后续可视需要隔离为独立性能基准脚本。

## Deferred from: code review of 4-3-compendium-career-stats-modal (2026-12-23)

- **F1 (`src/ui/PlayableBoardView.tsx:465-485`)**：`PlayableBoardView.tsx` 已达 2,380+ 行，且 `estateMapMode` 复用了名为 `debtDisposalOverlay` 的 Store 字段，建议后续重构命名（如 `propertyDisposalOverlay`）并拆分模态/地图处置子模块。
- ~~**F2 (`src/storage/compendium.ts:1`)**~~ **[已于 Story 5.2 解决]**：已将 `AtlasIconId` 及子图标联合类型下沉至 `src/types/icons.ts`（`src/assets/svg/index.ts` 保留重导出兼容），`src/storage/compendium.ts` 改为仅依赖 `../types/icons.ts`，并在 `tests/engine/boundaries.test.ts` 将 `assets` 加入 `src/storage/` 禁导入守卫。

## Deferred from: code review of 5-2-zero-cdn-bundle-perf-budget-audit (2026-12-24)

- ~~**D-1 (`scripts/budgetAuditCore.ts:368,499,535`; `tests/engine/boundaries.test.ts:233`)**~~ **[已解决]**：SVG 命名空间白名单已收紧为锚定正则 `ALLOWED_SVG_NAMESPACE_RE`（`/^https?:\/\/www\.w3\.org\/2000\/svg\/?$/i`），`auditZeroCdn()` 与 `boundaries.test.ts` 已新增协议相对外链（`//domain/...`）检出并兼容 `index.html` 中 `./assets/...` 相对路径归一化，且补充了伪造 SVG URL、协议相对外链与 `./assets/` 回归单测。
- **D-2 (`scripts/budgetAuditCore.ts:132-279`)**：JS/TS `stripComments()` does not tokenize regex literals, so a future regex literal containing `//` or quotes (e.g. `/https?:\/\//`) could cause trailing code to be stripped during static scans. Verified zero files in `src/` currently contain such regex literals.
- ~~**D-3 (`_bmad-output/implementation-artifacts/sprint-status.yaml:85`)**~~ **[已于 Story 5.2 结项归档解决]**：`5-2-zero-cdn-bundle-perf-budget-audit` 已同步更新为 `done`，与 Story 文件头 `Status: done` 保持一致。
- ~~**D-4 (`_bmad-output/implementation-artifacts/5-2-perf-budget-audit-report.md:17-39`; `scripts/audit-budget.ts:75`)**~~ **[已解决]**：已统一 `scripts/audit-budget.ts` 与审计报告中的二进制 `KiB/MiB` 与 Vite 十进制 `kB` 单位标注，并将存盘基准标签由 `66 格` 更正为 `68 格` 以匹配 `ARCHIPELAGO_V2_MAP`。
- ~~**D-5 (`src/runtime/headlessSim.ts:208`)**~~ **[已解决]**：`headlessSim.ts` 的默认现金目标回退已改为 `DEFAULT_BALANCE_CONFIG.defaultCashGoal`，消除硬编码 `15000`。
- **D-6 (`src/renderer/layers/VfxLayer.ts:23-24,43-63`; `src/config/platform.ts:12-13`)**：`VfxLayer` enforces stricter caps (`64` desktop / `32` mobile particles, `16` floating texts) than `platform.ts` (`120/60`, `24/12`), leaving those `PlatformConfig` fields unused. Also the shared 16×16 particle canvas texture bakes a `#3A2B1F` stroke that gets slightly tinted alongside the fill color (minor visual nuance).
- **D-7 (`scripts/budgetAuditCore.ts:603-678`; `_bmad-output/implementation-artifacts/5-2-perf-budget-audit-report.md:99-103`)**：`auditStaticRedlines` covers `Math.random`, hot-path `logger.*`, Emoji, `src/storage/` deps, `decodeAudioData`, `preload='none'`, and banned regressions, while framework/DOM bans on `src/engine/` and `src/ai/` live in `tests/engine/boundaries.test.ts` (already passing). `findRngStateForForcedDice` could be mangled by minification if ever leaked (though Zustand keys `devForcedDice`/`setDevForcedDice`/`applyDevGameState` would remain literal). Real-device `performance.memory` and rAF FPS sampling remain pending for Story 5.3 pre-launch QA, as honestly disclosed in the report.

## Deferred from: code review of cleanup-5-2-deferred (2026-12-25)

- **R-1 (`scripts/budgetAuditCore.ts:51-55`)**：`PROTOCOL_RELATIVE_URL_RE` covers quotes, backticks, parentheses, and `src=`/`href=` attributes, which handles standard JS/TS/HTML/CSS URL contexts; however, a subsequent entry in a comma-separated `srcset` (e.g. `srcset="local.png 1x, //cdn.example.com/b.png 2x"`) or unquoted `src=`/`href=` inside `dist/`'s `activeNetworkRe` (line 605) would not be matched. Low risk given current CSP and repo contents; consider tightening if `srcset` or dynamic HTML strings are added later.
- **R-2 (`tests/engine/boundaries.test.ts:227-232`)**：The protocol-relative URL check for `public/_headers` duplicates an inline regex instead of reusing `HEADER_PROTOCOL_RELATIVE_URL_RE` (or a shared helper) exported from `scripts/budgetAuditCore.ts`. Exporting and reusing it would keep the header scan single-sourced.
- **R-3 (`scripts/budgetAuditCore.ts:20-22,355,388,393`)**：While `scripts/audit-budget.ts` and `5-2-perf-budget-audit-report.md` now cleanly distinguish binary `KiB`/`MiB` from Vite decimal `kB`, internal comments and violation strings in `budgetAuditCore.ts` still read `3 MB`, `500 KB`, and `8 MB` for binary byte thresholds (`3 * 1024 * 1024`, `500 * 1024`, `8 * 1024 * 1024`). Also report line 18 labels the pre-optimization baseline CSS as `88.5 KiB` while Vite's decimal table reports `88.53 kB` (~2.4% unit nuance).
- **R-4 (`src/runtime/headlessSim.ts:209-215`)**：`cashGoal` matches the spec by falling back to `DEFAULT_BALANCE_CONFIG.defaultCashGoal`. As an optional future improvement, resolving `balance = resolveBalanceConfig(rawOptions.balanceOverride)` first and using `balance.defaultCashGoal` would also respect `balanceOverride.defaultCashGoal` when injected in headless simulations.
- **R-5 (`tests/audit/budgetAudit.test.ts:243-319`)**：Regression tests cover all three requested D-1 scenarios (spoofed `w3.org/2000/svg` query URL, protocol-relative `//cdn.jsdelivr.net/npm/foo.js`, and `./assets/...` refs in `index.html`). Optional extra coverage could assert `public/_headers` with a protocol-relative URL, `dist/index.html` with a spoofed SVG URL, and `https://www.w3.org/2000/svg?x=1` / `/extra` suffix rejections.
