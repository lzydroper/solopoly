---
baseline_commit: a1240d6
---

# Story 3.4: 实体桌游手感动效、减少动态模式与双通道音频引擎（SFX + 可扩展 BGM 歌单）

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 玩家,
I want 感受到木质骰子滚落、火漆盖章回弹、回港金币瀑布、猜拳机器人比骰爆破等清脆桌游手感，并可自由切换轻松奇幻的多曲目 BGM 歌单,
so that 每一次博弈与囤积爆发都具备极强的沉浸满足感，同时长时间思考不产生听觉或视觉疲劳。

## Acceptance Criteria

1. **实体桌游手感动效与固定容量对象池（`VfxLayer` + `FloatingTextPool`）**
   - **Given** `src/renderer/layers/VfxLayer.ts` 与 `src/runtime/eventBus.ts`
   - **When** 播演队列驱动移动、掷骰、盖章、回港清算、动桥、猜拳机器人决斗爆破或高危交租（`≥ 30%` 现金）
   - **Then** 在 `VfxLayer.ts` 集成固定容量对象池的粒子爆发（回港 3+ 枚印章鎏金金币瀑布、机器人摧毁爆奖粒子）与等宽数字上浮飘字池（`FloatingTextPool`），移动端粒子并发上限自动裁剪为桌面端 **50%**（`maxParticles = isMobile ? 32 : 64`）；
   - **And** 在 `BoardRenderer.ts` 响应 `vfx:burstCoins`、`vfx:floatingText`、`vfx:screenFlash` 与 `dice:rolled` / `stamp:collected` / `harbor:settled` / `robot:destroyed` 表现信号；高危交租时触发朱红边缘瞬闪；
   - **And** `prefers-reduced-motion: reduce` 或 `S16` 手动开关开启后，关闭粒子喷射、震屏与弹性缩放，仅保留干净淡入淡出数值飘字与完整音效。

2. **Web Audio API 轻量拟真 SFX 合成通道（`src/audio/sfxSynth.ts`）**
   - **Given** 零外部音频资源请求（总静态 SFX `0 KB`，远低于 `≤ 500 KB` 预算）
   - **When** 触发全部 9 类交互音效（`page_flip`、`dice_roll`、`token_step`、`wax_stamp`、`coin_cascade`、`bridge_toggle`、`fortress_horn`、`danger_gong`、`robot_duel`）
   - **Then** 新建 `src/audio/sfxSynth.ts` 使用原生 Web Audio API 振荡器/包络/滤波噪声零延迟合成全部 9 类 `SfxId` 拟真桌游音效，支持独立音量缩放与静音，并在浏览器未解锁 `AudioContext` 或环境无 Web Audio API 时安全静默返回不抛异常。

3. **HTML5 `<audio preload="none">` 可扩展多曲目 BGM 流式歌单通道（`src/audio/audioManager.ts`）**
   - **Given** `src/config/bgmPlaylist.ts` 登记的全部 **4 首** Lyria 曲目（`skyward_cartography.m4a`、`distant_horizon.m4a`、`catharsis.m4a`、`cloud_gen_shin.m4a`，支持随时增补）
   - **When** 播放、切歌、调节音量/静音、切后台或遭浏览器自动播放拦截
   - **Then** 新建 `src/audio/audioManager.ts`，严格采用 **HTML5 `<audio preload="none">`** 按需流式加载 BGM（**严禁调用 `decodeAudioData` 整首解码 BGM，防移动端 PCM 内存爆炸！**）；
   - **And** 支持顺序/随机（`sequential` / `shuffle`）无缝轮播、上一首/下一首/指定曲目手动切换、独立 BGM/SFX 音量（`0–1`）与全局一键静音、`document.visibilitychange` 切后台自动暂停/回前台恢复；
   - **And** 浏览器拦截自动播放时静默降级为纯 SFX，并在首次用户手势（`pointerdown` / `keydown`）后平滑解锁并尝试恢复 BGM。

4. **双通道音频与减少动态模式接入 `S16` 设置弹窗与 `S03` 顶栏静音按钮**
   - **Given** Story 3.3 建立的 `S16` 设置弹层容器
   - **When** 玩家在局内点击顶栏一键静音键或打开 `S16` 航海日志设置
   - **Then** `S03` 顶栏提供一键静音开关（`≥ 44×44px`），`S16` 完整挂载：BGM 曲目切换（上一首 / 下一首 / 当前曲名）、顺序/随机模式切换、独立 BGM 与 SFX 音量滑块、手动「减少动态效果」开关；
   - **And** 在 `src/audio/audioManager.ts` 与 `src/runtime/eventBus.ts` 接线，确保领域事件播演时自动触发对应 SFX 与 VFX 信号；
   - **And** 新建 `tests/audio/audioManager.test.ts` 与 `tests/audio/noDecodeAudioData.test.ts`（静态守卫严禁 `decodeAudioData` 整首解码 BGM），验证歌单轮播、切歌、静音、自动播放拦截降级与粒子移动端 `50%` 预算；`pnpm test` 与 `pnpm build` 零错误通过。

## Tasks / Subtasks

- [x] Task 1: 实现 `VfxLayer` 固定容量粒子池/上浮等宽飘字池与移动端 `50%` 预算（AC: #1）
  - [x] Subtask 1.1: 更新 `src/renderer/layers/VfxLayer.ts`：新增 `computeParticleBudget(isMobile, reducedMotion)`（桌面 `64` / 移动 `32` / 减少动态 `0`）、固定容量金币瀑布/爆奖粒子池与等宽数字 `FloatingTextPool`（`update(dt)` 热路径零分配与零日志）。
  - [x] Subtask 1.2: 扩展 `src/runtime/eventBus.ts` 补充 `vfx:burst` 与 `vfx:floatingText` 表现信号，并在 `BoardRenderer.ts` 订阅驱动 `VfxLayer` 与 `Ticker` 更新。

- [x] Task 2: 实现 Web Audio SFX 合成器 `sfxSynth.ts` 与 HTML5 流式 `audioManager.ts`（AC: #2, #3）
  - [x] Subtask 2.1: 新建 `src/audio/sfxSynth.ts`：覆盖全部 9 种 `SfxId` 合成音效，无浏览器环境/未解锁安全降级。
  - [x] Subtask 2.2: 新建 `src/audio/audioManager.ts`：严格使用 HTML5 `<audio preload="none">`（支持可注入 audio factory 便于 Node Vitest 单测），实现 4 首 BGM 顺序/随机轮播、上一首/下一首/指定切歌、独立音量/静音、切后台暂停、自动播放拦截静默降级与首次用户手势解锁。

- [x] Task 3: 将双通道音频、手动「减少动态模式」与 SFX 触发接入 `uiStore`、`gameStore` 与 `PlayableBoardView.tsx`（AC: #1, #3, #4）
  - [x] Subtask 3.1: 在 `src/state/uiStore.ts` 增设 `reducedMotionOverride: boolean | null`（`null` 跟随系统 `prefers-reduced-motion`），并在 `src/runtime/playbackController.ts` 事件映射中发出对应 `audio:playSfx` 与 `vfx` 信号。
  - [x] Subtask 3.2: 在 `src/ui/PlayableBoardView.tsx` 顶栏新增一键静音键（`≥ 44×44px`），并在 `S16` 设置弹层接入完整 BGM 歌单控制、BGM/SFX 独立音量滑块与「减少动态效果」切换开关。

- [x] Task 4: 编写音频/动效 Vitest 单测（含禁 `decodeAudioData` 静态守卫）与全量构建验收（AC: #4）
  - [x] Subtask 4.1: 新建 `tests/audio/audioManager.test.ts` 覆盖顺序/随机轮播、上一首/下一首、音量/静音、自动播放拦截降级、首次手势解锁、静态严禁 `decodeAudioData` 以及 `computeParticleBudget` 移动端 `50%` 上限。
  - [x] Subtask 4.2: 运行 `pnpm test` 与 `pnpm build` 零错误通过。

### Review Findings

- [x] [Review][Patch] D2-A（已裁决）：保留舒缓桌游节奏并校准 `FIXED_PLAYBACK_MS.AI_STEP` 为 `220`（`HUMAN_STEP: 260 / AI_STEP: 220`），同步更新 `project-context.md`、`src/runtime/playbackController.ts` 注释与 Story 3.4 File List（补齐 `constants.ts` / `CameraController.ts` / `TokenLayer.ts` 等变更记录） [`src/config/constants.ts:34-41`, `src/runtime/playbackController.ts:82`, `_bmad-output/project-context.md:37`]
- [x] [Review][Patch] P7：`AudioManager` 异步竞态与生命周期缺陷：全局监听未做幂等与卸载解绑、`playCurrentBgm()` 缺少播放代际校验导致切歌 `AbortError` 或首点静音写脏 `isBgmPlaying`/`autoplayBlocked`、`setMuted(false)` 在 `audio === null` 时不续播、音量未防 `NaN` [`src/audio/audioManager.ts:104-242`, `src/ui/PlayableBoardView.tsx:120-141`]
- [x] [Review][Patch] P8：手动「减少动态效果（`reducedMotionOverride`）」未接入 `EventPlaybackController` 播演步长压缩；`vfx:dangerFlash` 仅判断 `override === true`，未处理 `override === null` 时系统 `prefers-reduced-motion: reduce` 生效的情况 [`src/state/gameStore.ts:97`, `src/ui/PlayableBoardView.tsx:126-133`]
- [x] [Review][Patch] P9：`stamp:collected` 与 `harbor:settled` 播演时取 `nextState.players[id].position`（整步终末落点）而非 `visualTokenOverrides[id]`，导致路过盖章/回港时金币瀑布与飘字错位生成在数格之外；`toll:paid` 在 AI 互交高危租时也触发全屏 `vfx:dangerFlash` [`src/state/gameStore.ts:237-274`]
- [x] [Review][Patch] P10：`page_flip` SFX 全项目零调用（抽屉/设置切页无音效）；猜拳机器人决斗落败分支（`robot:duelResolved` 且 `!ev.won`）缺少 `robot_duel` 音效与扣款飘字反馈 [`src/state/gameStore.ts:254-263`, `src/ui/PlayableBoardView.tsx`]
- [x] [Review][Patch] P11：`CameraController.update()` 在平滑缩放插值到达终点时未调用 `emitZoomChange()`，导致动画 `fitAll`/`focusPoint` 后 `cameraUi.zoom` 与 `canZoomIn`/`canZoomOut` 永久停留在旧值 [`src/renderer/CameraController.ts:90-121,154,175`]
- [x] [Review][Patch] P12：`TokenLayer` 重开新局时未重置 `animMap` 导致棋子从上局旧坐标跨岛抛物线飞回起锚港；`VfxLayer.update` 未在切开减少动态时即时清掉在飞粒子，且飘字池满时固定覆盖槽位 `[0]` [`src/renderer/layers/TokenLayer.ts:77-103`, `src/renderer/layers/VfxLayer.ts:137-195`]

## Dev Notes

- 严格遵守 `ADR-03` 与 `project-context.md`：BGM 必须使用 HTML5 `<audio preload="none">` 流式加载，**绝对禁止**使用 Web Audio `decodeAudioData` 整首解码 `.m4a` 文件。
- 所有 `src/audio/` 模块均零第三方依赖，可注入 mock audio element 供 Node Vitest 100% 确定性测试。
- 严格遵循 `project-context.md`：零原生系统 Emoji、全可点击热区 `≥ 44×44 px`、动态数字启用 `tabular-nums`。

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 3.4]
- [Source: _bmad-output/game-architecture.md#D6 · 音频架构（SFX + BGM） / ADR-03]
- [Source: _bmad-output/project-context.md#性能与内存规则 / 平台与构建规则]

## Dev Agent Record

### Agent Model Used

Gemini

### Debug Log References

- `pnpm test`：22/22 测试文件、128/128 测试用例全部通过（新增 `tests/audio/audioManager.test.ts`，含 `decodeAudioData` 静态禁止守卫）。
- `pnpm build`：`tsc --noEmit && vite build` 零错误通过。

### Completion Notes List

- 交付 `VfxLayer` 固定容量金币瀑布/爆奖粒子池与 `FloatingTextPool` 等宽飘字池（桌面 `64` / 移动 `32` / 减少动态 `0`，热路径零分配零日志）
- 交付 Web Audio API 轻量拟真 9 类 SFX 合成器 `src/audio/sfxSynth.ts` 与严格 HTML5 `<audio preload="none">` 流式 BGM 歌单管理器 `src/audio/audioManager.ts`（支持 4 首曲目顺序/随机轮播、切歌、独立音量、静音、后台暂停与自动播放拦截静默降级）
- 在 `gameStore.ts` 播演回调中接入全量 SFX/VFX/高危朱红边缘瞬闪事件分发，并在 `PlayableBoardView.tsx` 顶栏新增一键静音键、在 `S16` 设置弹窗挂载完整音画与手动「减少动态效果」控件

### File List

- `src/config/constants.ts`
- `src/audio/sfxSynth.ts`
- `src/audio/audioManager.ts`
- `src/runtime/eventBus.ts`
- `src/runtime/playbackController.ts`
- `src/renderer/CameraController.ts`
- `src/renderer/layers/TokenLayer.ts`
- `src/renderer/layers/VfxLayer.ts`
- `src/renderer/BoardRenderer.ts`
- `src/state/uiStore.ts`
- `src/state/gameStore.ts`
- `src/ui/PlayableBoardView.tsx`
- `tests/audio/audioManager.test.ts`
- `_bmad-output/project-context.md`
