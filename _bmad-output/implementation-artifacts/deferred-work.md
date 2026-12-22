# Deferred Work

## Deferred from: code review of 3-3-eighteen-hud-components-responsive-peek-a11y & 3-4-tabletop-juice-reduced-motion-dual-audio (2026-12-22)

- **W1 (`src/ui/hud/CameraControlRail.tsx:29`)**：`CameraControlRail` 外壳同时叠加 `right-3` 与内边距 `safe-pad-right`（Story 3.2 遗留），在横屏刘海区右侧内边距略宽而非整体左移。建议后续统一样式精修时改为 `right-[calc(var(--safe-right,0px)+0.75rem)]`。
