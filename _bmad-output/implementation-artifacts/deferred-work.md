# Deferred Work

## Deferred from: code review of 3-3-eighteen-hud-components-responsive-peek-a11y & 3-4-tabletop-juice-reduced-motion-dual-audio (2026-12-22)

- ~~**W1 (`src/ui/hud/CameraControlRail.tsx:29`)**~~ **[已解决]**：`CameraControlRail.tsx` 桌面端与移动端外层 `<aside>` 均已统一使用 `right-[calc(var(--safe-right,0px)+0.75rem)]` 并移除冗余 `safe-pad-right`。

## Deferred from: code review of 4-2-parchment-lobby-custom-new-game (2026-12-23)

- **D1 (`src/ui/PlayableBoardView.tsx:584,613,634,643,660`)**：局内单行顶栏 5 枚快捷按钮高度为 `h-8 / md:h-9`（32px / 36px），低于全端 `≥ 44×44px` 触控热区规范。用户决策采用 D1-B：暂保留当前紧凑视觉特例，延后统一评估。
- ~~**DF1 (`src/state/gameStore.ts:137-145`)**~~ **[已于 Story 5.2 解决]**：已移除 `gameStore.ts` 模块加载期同步执行的 `gamePersistence.loadActiveRun()` 全量 Zod 校验，改为冷启动轻量占位态 + `LobbyView` 经 `readActiveRunSummary()` 快速读取摘要头，点击「继续上次战局」时再执行全量校验与 `hydrateSavedRun()`。
- **DF2 (`tests/ai/agent.test.ts:858`)**：AI 决策 3ms P95 性能断言与 `pnpm build` 并行运行时因 CPU 争抢偶发波动；串行执行 `pnpm test` 稳定通过，后续可视需要隔离为独立性能基准脚本。

## Deferred from: code review of 4-3-compendium-career-stats-modal (2026-12-23)

- ~~**F1 (`src/ui/PlayableBoardView.tsx:465-485`)**~~ **[已解决 (2026-12-26)]**：已将 `uiStore` 与渲染层的 `debtDisposalOverlay` 重构命名为 `propertyDisposalOverlay`，并将 `PlayableBoardView.tsx`（原 2,855 行）拆分为 `src/ui/hud/BoardTopBar.tsx`、`BoardNotificationStack.tsx`、`BoardBottomDock.tsx` 及 `src/ui/modals/PendingInteractionModal.tsx`、`DebtLiquidationModal.tsx`、`BoardSettingsModal.tsx`、`RunConclusionModal.tsx` 共 7 个独立子模块。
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
- ~~**R-2 (`tests/engine/boundaries.test.ts:227-232`)**~~ **[已解决 (`7b30c49` / `a0baff1`)]**：已从 `scripts/budgetAuditCore.ts` 导出 `HEADER_PROTOCOL_RELATIVE_URL_RE` 并在 `tests/engine/boundaries.test.ts` 单源复用，消除重复正则。
- ~~**R-3 (`scripts/budgetAuditCore.ts:20-22,355,388,393`)**~~ **[已解决 (`7b30c49` / `a0baff1`)]**：已将 `budgetAuditCore.ts` 二进制 1024 阈值注释与违规提示统一标注为 `MiB`/`KiB` 并同步单测断言。
- ~~**R-4 (`src/runtime/headlessSim.ts:209-215`)**~~ **[已解决 (`38d8e13` / `2fccac9`)]**：已调整为先执行 `resolveBalanceConfig(rawOptions.balanceOverride)` 再以 `balance.defaultCashGoal` 作为 `cashGoal` 兜底，并补充确定性回归单测。
- ~~**R-5 (`tests/audit/budgetAudit.test.ts:243-319`)**~~ **[已解决 (`7b30c49` / `a0baff1`)]**：已在 `tests/audit/budgetAudit.test.ts` 补齐 `public/_headers` 协议相对外链、`dist/index.html` 伪造 SVG 外链及 `w3.org/2000/svg?x=1` / `/extra` 后缀拦截回归测试。

## v1.0 Launch Disposition (Story 5.3 — 2026-12-25)

- **上线环境**：已部署至 Cloudflare Workers Static Assets（`https://solopoly.tlragso.cc.cd` & `https://solopoly.tlragso.workers.dev`，`wrangler.jsonc` + `b0a3e91`），详细验收记录见 `_bmad-output/implementation-artifacts/5-3-qa-launch-report.md`。
- **明确接受为 v1.0 已知权衡 / 延后至 Post-v1.0**：`D1`（用户拍板 D1-B 紧凑顶栏特例）、`DF2`（串行 `pnpm verify` 稳定通过）、`F1`（`PlayableBoardView.tsx` 结构拆分与命名重构）、`D-2` / `R-1`（低风险静态扫描边界备注）、`D-6`（`VfxLayer` 更严格粒子预算上限）。
- **`D-7`（真机 `performance.memory` 与 rAF 60 FPS 采样）**：线上双域名及用户桌面 Chrome 实测渲染流畅且全部自动化性能/预算守卫通过；物理真机（iOS Safari / Android Chrome）内存与长时帧率数值留作 `_bmad-output/implementation-artifacts/5-3-qa-launch-report.md` 中的物理真机人工复核表项。

## Deferred from: code review of 6-1-friend-room-invite-ai-fill-symmetric-server (2026-12-25)

- ~~**6.1-D1 (`workers/RoomDurableObject.ts:204-219, 933-996`)**~~ **[已于 Story 6.2 解决]**：`closeSocketsForSeat()` 返回待关闭 socket 集合并传入 `getConnectedSeats()` / `buildSnapshot()` / `broadcast()` 排除；`runAiFillTurnsIfNeeded()` 已改为 `try/finally` 批次结束后单次持久化，消除 5-AI 逐微步 DO storage 写放大。
- ~~**6.1-D2 (`src/runtime/roomProtocol.ts:36-42, 129-135, 238-241`)**~~ **[已于 Story 6.2 解决]**：`SeatDisplayNameSchema` / `RequestDisplayNameSchema` 已改为按 Unicode 码点校验与 `normalizeRoomDisplayName` 对齐；`_AssertGameCommandSchemaAligns` 已升级为双向可赋值编译期断言；`RESOLVE_DEBT` 节点数组（`.max(72)`）与 `clientSeq`（`.max(Number.MAX_SAFE_INTEGER)`）已加上界。
- ~~**6.1-D3 (`workers/worker.ts:72-94`)**~~ **[已于 Story 6.2 解决]**：公开 HTTP 接口 `/api/rooms`、`/join`、`/reconnect` 已加 16 KiB 请求体字节上限（超限 `413`）；`WAITING` 房间已接入 30 分钟 TTL 自动关闭 Alarm；令牌校验已切换为恒定时间 `constantTimeEqual()`。
- ~~**6.1-D4 (`src/ui/lobby/FriendRoomPanel.tsx` / `src/ui/drawers/TalentsDrawer.tsx` / `src/ui/lobby/LobbyView.tsx`)**~~ **[已于 Story 6.2 解决]**：`?room=CODE` 进入后自动聚焦输入框、离开房间后经 `history.replaceState` 清理 `?room=` query、`bountiesEnabled === false` 时悬赏抽屉展示「本房已关闭对称悬赏」、等待室按钮组间距统一为 `gap-2`（8px）。
- ~~**6.1-D5 (`src/state/gameStore.ts` / `src/ui/PlayableBoardView.tsx`)**~~ **[已于 Story 6.2 解决]**：联机认输与退房文案已与单机区分并同步清理联机凭证；`resolveRunEndFromTransition` 已修正 `VICTORY_PROMPT` 期间胜者主动退房的胜者归属与对手端结案提示文案（`winnerForfeitedDuringPrompt`）。

## Deferred from: code review of 6-2-realtime-turn-sync-timer-reconnect (2026-12-24)

- ~~**6.2-D1 (`workers/RoomDurableObject.ts:550-559`)**~~ **[已解决 (2026-12-26)]**：联机对局进入 `GAME_OVER` 后自动调度延迟清理 Alarm（`GAME_OVER_CLEANUP_TTL_MS = 10` 分钟），到期后自动关闭残留连接并经 `purgeStoredRecord()` 回收 DO storage 记录，避免结案数据长期堆积；已补充 `tests/server/roomDurableObject.test.ts` 回归单测。
