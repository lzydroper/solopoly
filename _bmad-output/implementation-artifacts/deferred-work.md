# Deferred Work

## Deferred from: code review of 3-3-eighteen-hud-components-responsive-peek-a11y & 3-4-tabletop-juice-reduced-motion-dual-audio (2026-12-22)

- **W1 (`src/ui/hud/CameraControlRail.tsx:29`)**：`CameraControlRail` 外壳同时叠加 `right-3` 与内边距 `safe-pad-right`（Story 3.2 遗留），在横屏刘海区右侧内边距略宽而非整体左移。建议后续统一样式精修时改为 `right-[calc(var(--safe-right,0px)+0.75rem)]`。

## Deferred from: code review of 4-2-parchment-lobby-custom-new-game (2026-12-23)

- **D1 (`src/ui/PlayableBoardView.tsx:584,613,634,643,660`)**：局内单行顶栏 5 枚快捷按钮高度为 `h-8 / md:h-9`（32px / 36px），低于全端 `≥ 44×44px` 触控热区规范。用户决策采用 D1-B：暂保留当前紧凑视觉特例，延后统一评估。
- **DF1 (`src/state/gameStore.ts:137-145`)**：模块导入期即同步执行 `gamePersistence.loadActiveRun()` 全量 Zod 校验，略微抵消冷启动摘要头快速读取收益（Story 4.1 遗留）。建议在 Story 5.2 首屏性能优化阶段统一改为惰性水合。
- **DF2 (`tests/ai/agent.test.ts:858`)**：AI 决策 3ms P95 性能断言与 `pnpm build` 并行运行时因 CPU 争抢偶发波动；串行执行 `pnpm test` 稳定通过，后续可视需要隔离为独立性能基准脚本。

## Deferred from: code review of 4-3-compendium-career-stats-modal (2026-12-23)

- **F1 (`src/ui/PlayableBoardView.tsx:465-485`)**：`PlayableBoardView.tsx` 已达 2,380+ 行，且 `estateMapMode` 复用了名为 `debtDisposalOverlay` 的 Store 字段，建议后续重构命名（如 `propertyDisposalOverlay`）并拆分模态/地图处置子模块。
- **F2 (`src/storage/compendium.ts:1`)**：纯类型导入 `AtlasIconId` 来自 `src/assets/svg/index.ts`，建议后续将图标 ID 联合类型下沉至 `src/types/` 以进一步净化单向依赖层级。
