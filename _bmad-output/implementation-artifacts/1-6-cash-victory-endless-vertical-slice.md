---
baseline_commit: bbcbf713e53477e9ed15d60f86e04a52d3e9ff97
---

# Story 1.6: 回合初净现金胜利/无尽模式切换与可玩垂直切片联调

Status: done

## Story

As a 玩家,
I want 在浏览器里直接看到 64–72 格浮空群岛地图并打通一局完整的买地、盖章清算、赎身求生直至净现金达标（或一键转无尽模式）的战局,
So that 在进入完整道具、AI 与手绘美术打磨前就能亲自验证核心循环的手感与趣味。

## Acceptance Criteria

1. **回合初净现金胜利 / AI 霸权判负 / 无尽模式切换**
   - **Given** 新回合开始且完成野外远征税扣缴
   - **When** 调用 `checkVictoryAtTurnStart(state, playerId, events)`
   - **Then** `dual` 模式下：若仅剩 1 名存活玩家 → 触发 `VICTORY_PROMPT(reason: 'ELIMINATION')`；若未开启 `endlessMode` 且当前玩家净现金 `≥ cashGoal`（`10k / 15k / 25k`）→ 触发 `VICTORY_PROMPT(reason: 'CASH_GOAL', winnerId)`
   - **And** `elimination` 模式下不触发净现金胜利，仅全员对手破产时获胜
   - **And** `sandbox` 模式下永不触发净现金胜利弹窗
   - **And** 通过 `RESOLVE_VICTORY_PROMPT`（`enterEndless: true`）无缝切入 `endlessMode: true`、清空弹窗、回到 `PRE_ROLL_ACTION`，后续回合不再重复弹出同一现金胜利窗

2. **命令式 PixiJS v8 画布与相机控制**
   - `src/renderer/CameraController.ts`：Pointer Events 平移/滚轮锚点缩放/双指捏合（锁定 `0.22×–2.0×`，位移 `> 8px` 抑制节点误点）、`focusNode` / `fitAll`
   - `src/renderer/BoardRenderer.ts`：WebGPU 优先 / WebGL2 自动回退，严禁 `@pixi/react`；在 React 外通过 `useGameStore.subscribe` 渲染全部 68 格节点、连线、8 座浮桥开合、10 处秘境雾标、归属色与玩家棋子（同格环形散开）

3. **Zustand 状态桥与可玩基础策略 HUD**
   - `src/state/gameStore.ts`：封装 `LocalSessionTransport` 与细粒度派生状态，严禁 UI 直接调用 `executeCommand`
   - `src/ui/PlayableBoardView.tsx`（含精简顶栏、底部掷骰/结束回合、S11 岔路卡、S12 落点/护盾/星门/秘境/黑市/奇遇弹窗、S14 债务赎身面板、S17 胜负/无尽弹窗）

4. **测试与构建全绿**
   - `tests/engine/victory.test.ts` 覆盖 `dual` / `elimination` / `sandbox` / `enterEndless` 防重复触发 / 淘汰胜利
   - `pnpm test && pnpm build` 零错误通过

## Dev Agent Record

### Agent Model Used

Gemini Helium (Medium)

### Completion Notes List

- 完成回合初净现金胜利/淘汰/无尽模式切换引擎（`checkVictoryAtTurnStart`、`RESOLVE_VICTORY_PROMPT`）。
- 完成命令式 PixiJS v8 `BoardRenderer`（WebGPU 优先 / WebGL2 自动回退，React 外订阅 Zustand）与 `CameraController`（拖拽防 `8px` 误触、滚轮锚点缩放 `0.22×–2.0×`）。
- 完成 `useGameStore` + `LocalSessionTransport`（含分布式 `ClientGameCommand` 联合类型修复）与可玩垂直切片界面 `PlayableBoardView`（S03 顶栏、S06 镜头条、S11 岔路卡、S12 落点/护盾/星门/秘境/黑市/奇遇弹窗、S14 债务赎身、S17 胜负/无尽切换）。
- `pnpm test`：9 个测试文件共 40 条用例全绿（`1.89s`）；`pnpm build` 零错误通过（`1.34s`）。

### File List

- `src/engine/commands.ts`（修改）
- `src/engine/events.ts`（修改）
- `src/engine/settlement.ts`（修改）
- `src/engine/reducer.ts`（修改）
- `src/state/gameStore.ts`（新建）
- `src/renderer/CameraController.ts`（新建）
- `src/renderer/BoardRenderer.ts`（新建）
- `src/ui/PlayableBoardView.tsx`（新建）
- `src/App.tsx`（修改）
- `tests/engine/victory.test.ts`（新建）
- `_bmad-output/implementation-artifacts/sprint-status.yaml`（修改：状态同步）
