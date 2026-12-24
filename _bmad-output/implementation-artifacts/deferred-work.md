# Deferred Work

## Deferred from: code review of 3-3-eighteen-hud-components-responsive-peek-a11y & 3-4-tabletop-juice-reduced-motion-dual-audio (2026-12-22)

- **W1 (`src/ui/hud/CameraControlRail.tsx:29`)**：`CameraControlRail` 外壳同时叠加 `right-3` 与内边距 `safe-pad-right`（Story 3.2 遗留），在横屏刘海区右侧内边距略宽而非整体左移。建议后续统一样式精修时改为 `right-[calc(var(--safe-right,0px)+0.75rem)]`。

## Deferred from: code review of 4-2-parchment-lobby-custom-new-game (2026-12-23)

- **D1 (`src/ui/PlayableBoardView.tsx:584,613,634,643,660`)**：局内单行顶栏 5 枚快捷按钮高度为 `h-8 / md:h-9`（32px / 36px），低于全端 `≥ 44×44px` 触控热区规范。用户决策采用 D1-B：暂保留当前紧凑视觉特例，延后统一评估。
- ~~**DF1 (`src/state/gameStore.ts:137-145`)**~~ **[已于 Story 5.2 解决]**：已移除 `gameStore.ts` 模块加载期同步执行的 `gamePersistence.loadActiveRun()` 全量 Zod 校验，改为冷启动轻量占位态 + `LobbyView` 经 `readActiveRunSummary()` 快速读取摘要头，点击「继续上次战局」时再执行全量校验与 `hydrateSavedRun()`。
- **DF2 (`tests/ai/agent.test.ts:858`)**：AI 决策 3ms P95 性能断言与 `pnpm build` 并行运行时因 CPU 争抢偶发波动；串行执行 `pnpm test` 稳定通过，后续可视需要隔离为独立性能基准脚本。

## Deferred from: code review of 4-3-compendium-career-stats-modal (2026-12-23)

- **F1 (`src/ui/PlayableBoardView.tsx:465-485`)**：`PlayableBoardView.tsx` 已达 2,380+ 行，且 `estateMapMode` 复用了名为 `debtDisposalOverlay` 的 Store 字段，建议后续重构命名（如 `propertyDisposalOverlay`）并拆分模态/地图处置子模块。
- ~~**F2 (`src/storage/compendium.ts:1`)**~~ **[已于 Story 5.2 解决]**：已将 `AtlasIconId` 及子图标联合类型下沉至 `src/types/icons.ts`（`src/assets/svg/index.ts` 保留重导出兼容），`src/storage/compendium.ts` 改为仅依赖 `../types/icons.ts`，并在 `tests/engine/boundaries.test.ts` 将 `assets` 加入 `src/storage/` 禁导入守卫。

## Deferred from: code review of 5-2-zero-cdn-bundle-perf-budget-audit (2026-12-24)

- **D-1 (`scripts/budgetAuditCore.ts:368,499,535`; `tests/engine/boundaries.test.ts:233`)**：SVG namespace allowlist uses substring `!u.includes('w3.org/2000/svg')` instead of an anchored regex `/^https?:\/\/www\.w3\.org\/2000\/svg\/?$/i`, and URL scans do not catch protocol-relative URLs (e.g., `//cdn.jsdelivr.net/...`). Also `cleanRel = ref.replace(/^\/+/, '')` would not strip a leading `./` if `index.html` ever switched to relative asset paths. Current repo has zero matching URLs; non-blocking hardening.
- **D-2 (`scripts/budgetAuditCore.ts:132-279`)**：JS/TS `stripComments()` does not tokenize regex literals, so a future regex literal containing `//` or quotes (e.g. `/https?:\/\//`) could cause trailing code to be stripped during static scans. Verified zero files in `src/` currently contain such regex literals.
- ~~**D-3 (`_bmad-output/implementation-artifacts/sprint-status.yaml:85`)**~~ **[已于 Story 5.2 结项归档解决]**：`5-2-zero-cdn-bundle-perf-budget-audit` 已同步更新为 `done`，与 Story 文件头 `Status: done` 保持一致。
- **D-4 (`_bmad-output/implementation-artifacts/5-2-perf-budget-audit-report.md:17-39`; `scripts/audit-budget.ts:75`)**：Report chunk table mixes decimal `kB` (1000 B from Vite, summing entry assets to `704.9 kB`) with binary `KB` (1024 B from CLI, `688.4 KB`). Also the benchmark label says `66 格` while `ARCHIPELAGO_V2_MAP` actually contains `68 格`. Clarifying units and label would remove minor ambiguity.
- **D-5 (`src/runtime/headlessSim.ts:208`)**：Pre-existing fallback `rawOptions.cashGoal ?? 15000` is outside `src/ui/` and `src/renderer/`; optionally align with `DEFAULT_BALANCE_CONFIG.defaultCashGoal` for complete SSOT consistency.
- **D-6 (`src/renderer/layers/VfxLayer.ts:23-24,43-63`; `src/config/platform.ts:12-13`)**：`VfxLayer` enforces stricter caps (`64` desktop / `32` mobile particles, `16` floating texts) than `platform.ts` (`120/60`, `24/12`), leaving those `PlatformConfig` fields unused. Also the shared 16×16 particle canvas texture bakes a `#3A2B1F` stroke that gets slightly tinted alongside the fill color (minor visual nuance).
- **D-7 (`scripts/budgetAuditCore.ts:603-678`; `_bmad-output/implementation-artifacts/5-2-perf-budget-audit-report.md:99-103`)**：`auditStaticRedlines` covers `Math.random`, hot-path `logger.*`, Emoji, `src/storage/` deps, `decodeAudioData`, `preload='none'`, and banned regressions, while framework/DOM bans on `src/engine/` and `src/ai/` live in `tests/engine/boundaries.test.ts` (already passing). `findRngStateForForcedDice` could be mangled by minification if ever leaked (though Zustand keys `devForcedDice`/`setDevForcedDice`/`applyDevGameState` would remain literal). Real-device `performance.memory` and rAF FPS sampling remain pending for Story 5.3 pre-launch QA, as honestly disclosed in the report.
