---
baseline_commit: 41ba975f2069b201e256e13783c74faf0af276dd
---
# Story 6.3: 多主题异形浮空群岛地图包与过程化异形拓扑生成器

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 深度重玩玩家,
I want 在《浮空群岛 v2.0》之外切换多张全新主题的异形地图，或输入种子生成全新随机异形拓扑群岛,
so that 游戏在百局之后依然保有新鲜的开荒、圈地与断桥博弈空间。

## Acceptance Criteria

1. **声明式地图注册表与 2 张全新主题异形浮空群岛地图**
   - **Given** 既有 `src/config/mapArchipelagoV2.ts` 的 `MapDefinition` 数据契约与 `src/engine/topology.ts` 的 `validateMapTopology()` 校验集
   - **When** 引入声明式地图注册表 `src/config/mapRegistry.ts` 并新增 2 张风格与空间几何迥异的扩展主题地图（`twin_rings_v1`《双环星轨群岛》与 `crescent_rift_v1`《新月裂谷星链》）
   - **Then** 两张新地图与《浮空群岛 v2.0》在宏观空间几何上明显不同（《双环星轨群岛》呈双环交错/对峙结构，《新月裂谷星链》呈新月弧链+内湾险峰跳板结构），并均严格满足全部 GDD 拓扑规范：
     - 总节点数 `64–72` 格，6 座岛屿（`harbor` `8–10`、`glacier` `11–12`、`peninsula` `12–14`、`lava` `11–12`、`reef` `11–12`、`peak` `11–12`）；
     - 可购地 `40–44` 格且占比 `≥ 60%`，`0` 个初始 `swamp` 节点，`peninsula` 至少 `2` 处 `compound` 复合矿脉；
     - 每座岛屿至少拥有 `1–2` 条 `3–5` 格连续相邻可购廊道，且公共设施绝不截断主干连携廊道；
     - 全图拥有 `9–12` 个咽喉节点（`isChokepoint`）、`7–8` 座动态浮桥（关闭任意单座桥后全图 100% 连通、绝不孤立起锚港）、`10` 处未勘探秘境（5 座外岛各 2 处）、`5` 座外岛检查点（各 1 处）、`1` 座位于 `harbor` 的起锚港与成对合法星门；
     - 任意两节点欧氏间距 `≥ 80px`，`validateMapTopology(map)` 返回 `[]`（零问题）。

2. **Mulberry32 确定性过程化异形拓扑生成器 `generateArchipelagoMap(seed)`**
   - **Given** `src/engine/rng.ts` 中的无状态 Mulberry32 PRNG（`hashSeed` / `nextFloat` / `nextInt` / `pickOne`）
   - **When** 调用 `src/engine/mapGenerator.ts` 的 `generateArchipelagoMap(seed)` 传入任意字符串或数字种子
   - **Then** 纯函数生成 `64–72` 格异形六岛 `MapDefinition`（`id` 为 `procedural:<normalizedSeed>`），严禁使用任何 `Math.random()` 或浏览器全局对象；
   - **And** 同一地图种子在任意设备、多次调用、客户端与 Cloudflare Durable Objects 服务端生成的节点坐标、地形、连边、动态浮桥与咽喉/秘境布局 100% 比特级一致；不同种子能稳定产生差异化的宏观岛屿构型、地形配比与浮桥拓扑；
   - **And** 任意种子生成的地图均 100% 满足与《浮空群岛 v2.0》同等的 GDD 拓扑规范（`64–72` 格、可购占比 `≥ 60%`、每岛 `3–5` 格连续廊道、`7–8` 座动态浮桥、`10` 处未勘探秘境、`≥ 80px` 节点间距、单桥断开零孤岛与 `validateMapTopology(map).length === 0`）；
   - **And** 提供统一解析入口 `resolveMapDefinition(mapId, mapSeed)`，未知 `mapId` 安全回退至 `ARCHIPELAGO_V2_MAP`。

3. **单机大厅、本地续玩、好友房间联机与渲染端全链路接入**
   - **Given** `GameOptions` / `GameState.options`、`src/storage/schemas.ts`、`src/runtime/roomProtocol.ts`、`workers/RoomDurableObject.ts`、`src/state/gameStore.ts`、`LobbyView.tsx` 与 `FriendRoomPanel.tsx`
   - **When** 玩家在单机大厅或好友房间等待室选择任意预设主题地图或输入/随机生成过程化地图种子并开局、存档续玩或联机重连
   - **Then** `GameOptions`、`GameState.options` 与 `ActiveRunSummary` 扩展向后兼容的可选字段 `mapId` 与 `mapSeed`（旧存档无此字段时默认回退 `archipelago_v2`，零破坏性迁移）；
   - **And** `RoomConfigSchema` 扩展 `mapId`（默认 `'archipelago_v2'`）与 `mapSeed`（默认 `''`，最大 `32` 字符）；`RoomDurableObject` 动态按房间配置的 `mapId` + `mapSeed` 解析权威 `GameConfig`，房主可在等待室实时切换地图与过程化种子并同步全员，开局与断线重连后客户端与服务端保持 100% 拓扑一致；
   - **And** 单机大厅（`LobbyView.tsx`）与好友房间等待室（`FriendRoomPanel.tsx`）提供清晰简洁的地图选择卡片（3 张预设主题地图 + 过程化种子随机地图，含种子输入框与随机换种子按钮），遵循触控热区 `≥ 44×44px`、按钮间距 `≥ 8px`、零原生系统 Emoji 与双主题（星海/羊皮纸）视觉规范；
   - **And** PixiJS `BoardRenderer` / `IslandTerrainLayer` 在切换预设地图或不同过程化种子时自动重建岛屿地形与节点查找表并正确自适应缩放居中，零残留旧地图节点。

4. **全量拓扑校验、`pnpm sim` 无头百局平衡校验与架构红线零回归**
   - **Given** Vitest 测试套件、`src/runtime/headlessSim.ts`、`scripts/simulate.ts` 与架构边界/预算审计套件
   - **When** 对所有新增主题地图与多组随机过程化种子地图执行拓扑连通性单测与无头百局平衡模拟
   - **Then** `HeadlessSimOptions` 与 `scripts/simulate.ts` 支持 `--map <archipelago_v2|twin_rings_v1|crescent_rift_v1|procedural>` 及 `--map-seed <seed>` 参数；
   - **And** 新增 Vitest 测试套件验证：2 张新预设主题地图全套 GDD 拓扑规范、至少 20 组不同种子下 `generateArchipelagoMap(seed)` 的确定性一致/跨种子差异性/全部拓扑红线与 `≥ 80px` 间距、单机开局与本地存读档多地图恢复、联机房间 `RoomConfig` 多地图配置与服务端权威状态一致、`HeadlessSim` 多地图无死循环/无 `NaN`/无孤岛死锁稳定性；
   - **And** 实测运行 `pnpm sim` 对 2 张新主题地图及过程化种子地图执行无头百局平衡校验（零死循环、零 `NaN`、零未捕获异常、局数与节奏达标）；
   - **And** `pnpm verify`（`pnpm test && pnpm build`）、`pnpm audit:budget`（零 CDN、零 DEV 泄漏、包体达标）、`tests/engine/boundaries.test.ts`（`src/config` 不反向依赖 `src/engine`、`src/engine` 零 `Math.random`）与 `npx tsc -p workers/tsconfig.json --noEmit` 100% 通过。

## Tasks / Subtasks

- [x] Task 1: 建立声明式地图注册表与 2 张全新主题异形浮空群岛地图（AC: #1）
  - [x] Subtask 1.1: 在 `src/config/mapTwinRings.ts` 设计并实现 `TWIN_RINGS_MAP`（`id: 'twin_rings_v1'`，《双环星轨群岛》，66 格，双环交错布局，8 座动态浮桥，每岛 1–2 条 3–5 格连续可购廊道，10 秘境，零设施截断，全对间距 `≥ 80px`）。
  - [x] Subtask 1.2: 在 `src/config/mapCrescentRift.ts` 设计并实现 `CRESCENT_RIFT_MAP`（`id: 'crescent_rift_v1'`，《新月裂谷星链》，70 格，新月弧形裂谷 + 内湾险峰孤悬跳板，8 座动态浮桥，每岛 1–2 条 3–5 格连续可购廊道，10 秘境，零设施截断，全对间距 `≥ 80px`）。
  - [x] Subtask 1.3: 创建 `src/config/mapRegistry.ts`：定义 `PresetMapId`、`MapId`、`PRESET_MAP_IDS`、`MAP_IDS`、`DEFAULT_MAP_ID`、`MAX_MAP_SEED_LENGTH = 32`、`MapCatalogEntry`、`PRESET_MAPS`、`MAP_CATALOG`、`normalizeMapSeed()` 与 `generateRandomMapSeed()`（注意仅依赖 `types` 与 `config`，不 import `engine`）。

- [x] Task 2: 实现 Mulberry32 确定性过程化异形拓扑生成器与统一地图解析器（AC: #2）
  - [x] Subtask 2.1: 创建 `src/engine/mapGenerator.ts`，基于 `src/engine/rng.ts`（`hashSeed` / `nextFloat` / `nextInt` / `pickOne`）实现纯函数 `generateArchipelagoMap(seed: string | number): MapDefinition`：
    - 支持多种宏观六岛异形构型模板 + 种子驱动旋转/缩放/外岛槽位洗牌；
    - 确定性生成每岛 `checkpoint`/`start`、1–2 条 `3–5` 格连续可购廊道（总可购 40–44 格且占比 `≥ 60%`，`peninsula` ≥ 2 `compound`，0 初始 `swamp`）、外围公共设施（含 1 对跨岛 `portal` `pair_sky` 与每外岛精确 2 处 `isSecret`）、`7–8` 座动态浮桥（2-边连通骨架，闭单桥零孤岛）与 `9–12` 个咽喉节点；
    - 确定性排斥松弛保证任意两节点欧氏间距 `≥ 85px`，并由 `validateMapTopology()` 守卫确保任意种子 100% 产出零缺陷合法地图。
  - [x] Subtask 2.2: 在 `src/engine/mapGenerator.ts` 导出 `resolveMapDefinition(mapId?: string, mapSeed?: string): MapDefinition` 与 `formatMapDisplayName(mapId?: string, mapSeed?: string): string`。

- [x] Task 3: 贯通引擎状态、本地持久化 Schema、联机协议与 Cloudflare DO 服务端（AC: #3）
  - [x] Subtask 3.1: 在 `src/engine/state.ts` 为 `GameOptions` 与 `GameState.options` 补充可选 `mapId?: MapId` 与 `mapSeed?: string`，在 `createInitialGameState()` 中规范化写入（默认 `mapId: 'archipelago_v2'`）。
  - [x] Subtask 3.2: 在 `src/storage/schemas.ts` 为 `GameStateSchema.options` 与 `ActiveRunSummarySchema` 补充可选 `mapId` / `mapSeed` 校验（兼容历史旧存档），并在 `createActiveRunRecord()` 中提取摘要。
  - [x] Subtask 3.3: 在 `src/runtime/roomProtocol.ts` 为 `RoomConfigSchema` 与 `DEFAULT_ROOM_CONFIG` 补充 `mapId`（默认 `'archipelago_v2'`）与 `mapSeed`（默认 `''`，`.max(MAX_MAP_SEED_LENGTH)`）；更新 `workers/RoomDurableObject.ts` 使用动态 `resolveRoomGameConfig(record.config)` 替代写死的 `ARCHIPELAGO_V2_MAP`。
  - [x] Subtask 3.4: 在 `src/state/gameStore.ts` 更新 `startNewGame`、`hydrateSavedRun` 与 `connectRemoteRoom` / `ROOM_SNAPSHOT` / `GAME_SYNC` 同步逻辑，按 `mapId` + `mapSeed` 经 `resolveMapDefinition()` 动态切换 `config.map`（同时确保 `BoardRenderer` 在 `map.id` 变化后自动重建地图视图）。

- [x] Task 4: 接入单机大厅与好友房间等待室多地图/种子选择 UI（AC: #3）
  - [x] Subtask 4.1: 在 `src/ui/lobby/lobbyModel.ts` 为 `LobbyDraftConfig`、`DEFAULT_LOBBY_DRAFT` 与 `buildNewGameOptions()` 增加 `mapId` 与 `mapSeed` 字段及格式化辅助函数。
  - [x] Subtask 4.2: 在 `src/ui/lobby/LobbyView.tsx` 新增航图选择器（3 张预设主题地图 + 过程化种子地图卡片，选中过程化时显示种子输入框与「随机种子」按钮，续玩卡补充地图名展示）。
  - [x] Subtask 4.3: 在 `src/ui/lobby/FriendRoomPanel.tsx` 等待室新增房主可编辑、非房主只读的航图与过程化种子配置（经 `updateRemoteRoomConfig` 实时同步房间全员，满足 `≥ 44×44px` 热区与 `gap-2` 间距，零原生 Emoji）。

- [x] Task 5: 扩展无头平衡模拟器与编写全量自动化测试与百局平衡校验（AC: #4）
  - [x] Subtask 5.1: 在 `src/runtime/headlessSim.ts` 与 `scripts/simulate.ts` 接入 `mapId` / `mapSeed` / `map` 参数及 `--map` / `--map-seed` CLI 选项，并在报告中输出地图名称与种子。
  - [x] Subtask 5.2: 新建/扩充 Vitest 测试：
    - `tests/engine/multiMapsAndGenerator.test.ts`：校验 `TWIN_RINGS_MAP`、`CRESCENT_RIFT_MAP` 以及 24 组不同种子下 `generateArchipelagoMap(seed)` 全部满足 GDD 节点数/岛屿分布/可购占比/连携廊道/咽喉/浮桥/秘境/单桥断开零孤岛/`≥ 80px` 间距/`validateMapTopology === []`，并校验同种子 100% 一致性与跨种子结构差异性；
    - 扩充 `tests/storage/persistence.test.ts`、`tests/ui/lobbyModel.test.ts`、`tests/runtime/roomProtocol.test.ts` 与 `tests/server/roomDurableObject.test.ts` 覆盖多地图存档恢复、大厅配置构建、房间多地图配置同步与过程化种子联机开局一致性；
    - 在测试中对新主题地图与过程化地图执行无头模拟稳定性校验（无死循环、无 `NaN`、无异常）。
  - [x] Subtask 5.3: 运行 `pnpm sim` 对 `twin_rings_v1`、`crescent_rift_v1` 与 `procedural` 执行百局无头平衡验证，并运行 `pnpm verify`、`pnpm audit:budget` 与 `npx tsc -p workers/tsconfig.json --noEmit` 确认全部 100% 通过。

### Review Findings

- [x] [Review][Patch] 过程化地图外围公共设施（星门、秘境等）补充第二条非截断支路，消除度-1 死胡同折返（源自 Decision #1 确认）[src/engine/mapGenerator.ts:356-381]
- [x] [Review][Patch] `PlayableBoardView.restartGame()`「再来一局」遗漏透传 `mapId` 与 `mapSeed`，导致重开静默回退至 `archipelago_v2` [src/ui/PlayableBoardView.tsx:211-219]
- [x] [Review][Patch] `generateArchipelagoMap` 重试守卫未校验 `≥ 80px` 间距、节点数 `64–72`、可购占比 `≥ 60%`、咽喉 `9–12` 与 `7–8` 浮桥数量，且耗尽重试后返回已失败的第 0 次候选而非确定性合法兜底；同步修正 `pickAnchor` 选取逻辑与咽喉数量注释 [src/engine/mapGenerator.ts:569-654]
- [x] [Review][Patch] `createInitialGameState` 在 `options.mapSeed` 为空字符串 `""` 时未回退解析 `config.map.id` 中的过程化种子；`gameStore.startNewGame` 空串 `mapSeed` 未回退 `override.seed` 且切预设图时可能残留旧 `mapSeed` [src/engine/state.ts:372-380, src/state/gameStore.ts:1089-1099]
- [x] [Review][Patch] `normalizeMapSeed` 按码点截断 32 字符，遇代理对字符时 UTF-16 长度超 32 会触发 Zod `max(32)` 校验失败 [src/config/mapRegistry.ts:83-92]
- [x] [Review][Patch] `RoomDurableObject` 使用模块级全局单槽缓存 `cachedRoomMapKey`/`cachedRoomGameConfig`，在同 isolate 多房间并发下反复失效重算，应改为实例字段 [workers/RoomDurableObject.ts:37-59]
- [x] [Review][Patch] `BoardRenderer` 未订阅 `config` 变更且在已进入棋盘态切图时未自动重置 `tokenLayer` 与调用 `fitAll(false)` [src/renderer/BoardRenderer.ts:248-274, 564-641]
- [x] [Review][Patch] `FriendRoomPanel` 过程化种子输入框缺少回车提交、切预设图清空草稿、未应用直接开局存在配置竞态且快照刷新可能覆盖编辑中文本；`LobbyView` 受控输入框需防御性回退 `draft.mapSeed ?? ''` [src/ui/lobby/FriendRoomPanel.tsx:106-110, 793-888, src/ui/lobby/LobbyView.tsx:472]
- [x] [Review][Patch] 补齐多地图联机与旧存档回归测试：覆盖 `ROOM_UPDATE_CONFIG` 切图、`ROOM_START_GAME`（含空种子自动固化）、`GAME_SYNC` 一致性、过程化地图指令执行及旧版无 `mapId/mapSeed` 存档读档回退 [tests/engine/multiMapsAndGenerator.test.ts, tests/storage/persistence.test.ts, tests/runtime/roomProtocol.test.ts, tests/server/roomDurableObject.test.ts]

## Dev Notes

### 架构与依赖红线（已核验代码库）
- **单向依赖铁律（`tests/engine/boundaries.test.ts`）**：
  - `src/config/` **严禁 import** `src/engine/`、`src/ai/`、`src/runtime/`、`src/state/`、`src/ui/`、`src/renderer/`；因此地图注册表放 `src/config/mapRegistry.ts`（仅存声明式预设地图和元信息），而依赖 Mulberry32 (`src/engine/rng.ts`) 和 `validateMapTopology` (`src/engine/topology.ts`) 的过程化生成器 `generateArchipelagoMap(seed)` 与 `resolveMapDefinition()` 必须放在 `src/engine/mapGenerator.ts`。
  - `src/engine/` **严禁**出现 `Math.random()` 或任何浏览器全局对象；`generateArchipelagoMap(seed)` 只允许消费 `src/engine/rng.ts` 中的无状态 PRNG。
  - `src/ui/` 严禁原生系统 Emoji，全部图标走 `AtlasIcon`，按钮热区 `≥ 44×44px`，按钮间距 `≥ 8px`（`gap-2`）。
- **保持 6 岛语义键兼容**：
  - `IslandId = 'harbor' | 'glacier' | 'peninsula' | 'lava' | 'reef' | 'peak'` 与 5 章盖章回港、双主题 `IslandTerrainLayer` 配色、`schemas.ts` 及 `headlessSim.ts` 热力图深度绑定；新主题地图与过程化地图复用这 6 个语义 `IslandId`，通过迥异的空间几何布局、节点命名、地形组合与浮桥拓扑实现截然不同的策略体验，做到零回归。
- **渲染器热切换验证**：
  - `src/renderer/renderDirtyFlags.ts` 与 `src/renderer/layers/IslandTerrainLayer.ts` 均以 `map.id` 作为地形重建脏键；`src/renderer/BoardRenderer.ts` 使用 `cachedNodeLookupMapId !== map.id` 重建节点表；因此过程化地图将 `map.id` 设为 `procedural:${normalizedSeed}` 即可在换种子时自动触发全量重绘与 `fitAll()` 视角自适应。

### Project Structure Notes
- 新增文件：
  - `src/config/mapTwinRings.ts`
  - `src/config/mapCrescentRift.ts`
  - `src/config/mapRegistry.ts`
  - `src/engine/mapGenerator.ts`
  - `tests/engine/multiMapsAndGenerator.test.ts`
- 修改文件：
  - `src/engine/state.ts`
  - `src/storage/schemas.ts`
  - `src/runtime/roomProtocol.ts`
  - `workers/RoomDurableObject.ts`
  - `src/state/gameStore.ts`
  - `src/ui/lobby/lobbyModel.ts`
  - `src/ui/lobby/LobbyView.tsx`
  - `src/ui/lobby/FriendRoomPanel.tsx`
  - `src/runtime/headlessSim.ts`
  - `scripts/simulate.ts`
  - 相关测试文件（`tests/storage/persistence.test.ts`、`tests/ui/lobbyModel.test.ts`、`tests/runtime/roomProtocol.test.ts`、`tests/server/roomDurableObject.test.ts`）

### Project Context Rules
- 遵守 `_bmad-output/project-context.md` 全部 23 条红线：零 `Math.random()`、零外部 CDN、零原生 Emoji、`tabular-nums` 等宽数字、单向依赖、Zod v4.6.7 校验、Vitest v5.1.2 确定性种子测试、`pnpm build` 含 `tsc --noEmit`。

### References
- [Source: _bmad-output/planning-artifacts/epics.md#Story 6.3]
- [Source: _bmad-output/project-context.md]
- [Source: src/config/mapArchipelagoV2.ts]
- [Source: src/engine/topology.ts]
- [Source: tests/engine/topology.test.ts]
- [Source: _bmad-output/implementation-artifacts/6-2-realtime-turn-sync-timer-reconnect.md]

## Dev Agent Record

### Agent Model Used

Gemini

### Debug Log References

### Completion Notes List

- 完成 2 张全新空间几何主题地图（`twin_rings_v1`《双环星轨群岛》66 格 / 42 可购 63.6%；`crescent_rift_v1`《新月裂谷星链》70 格 / 43 可购 61.4%）与纯配置层声明式注册表 `src/config/mapRegistry.ts`（零反向依赖 `src/engine`）。
- 完成基于 Mulberry32 无状态 PRNG 的过程化异形拓扑生成器 `src/engine/mapGenerator.ts`（`generateArchipelagoMap(seed)` 与 `resolveMapDefinition(mapId, mapSeed)`），支持 4 种宏观异形构型模板、种子驱动旋转/外岛洗牌/浮桥弦桥与全对排斥松弛，24 组字符串/数字种子 100% 通过 GDD 全量拓扑与单桥断开零孤岛校验。
- 全链路贯通引擎状态（`src/engine/state.ts`）、本地三键持久化 Schema（`src/storage/schemas.ts`，向后兼容旧存档）、联机协议（`src/runtime/roomProtocol.ts`）、Cloudflare DO 权威房间服务端（`workers/RoomDurableObject.ts` 动态按房间地图配置解析并固化过程化种子）、客户端状态层（`src/state/gameStore.ts`）以及单机大厅（`LobbyView.tsx`）和好友房间等待室（`FriendRoomPanel.tsx`）航图与种子选择 UI。
- 扩展无头平衡模拟器（`src/runtime/headlessSim.ts`、`scripts/simulate.ts`）支持 `--map` 与 `--map-seed`，并完成三张新图各 100 局实测：
  - `twin_rings_v1`：100/100 完成，0 超时/NaN/异常/拒单，均 39.25 回合（中位 38），六岛访问 13.94%–21.78% 零死区；
  - `crescent_rift_v1`：100/100 完成，0 超时/NaN/异常/拒单，均 38.30 回合（中位 36），六岛访问 13.15%–19.37% 零死区；
  - `procedural:sky-voyage-1`：100/100 完成，0 超时/NaN/异常/拒单，均 36.95 回合（中位 36），六岛访问 12.01%–20.87% 零死区。
- 全量质量门禁 100% 通过：`pnpm test`、`pnpm build`、`npx tsc -p workers/tsconfig.json --noEmit`、`pnpm audit:budget`（非音频产物 1.47 MiB ≤ 3.00 MiB，0 外部 CDN，0 DEV 泄漏，0 架构违例）。

### File List

- 新增：
  - `src/config/mapTwinRings.ts`
  - `src/config/mapCrescentRift.ts`
  - `src/config/mapRegistry.ts`
  - `src/engine/mapGenerator.ts`
  - `tests/engine/multiMapsAndGenerator.test.ts`
  - `_bmad-output/implementation-artifacts/6-3-multi-theme-maps-procedural-generator.md`
- 修改：
  - `src/engine/state.ts`
  - `src/storage/schemas.ts`
  - `src/runtime/roomProtocol.ts`
  - `workers/RoomDurableObject.ts`
  - `src/state/gameStore.ts`
  - `src/renderer/BoardRenderer.ts`
  - `src/ui/PlayableBoardView.tsx`
  - `src/ui/lobby/lobbyModel.ts`
  - `src/ui/lobby/LobbyView.tsx`
  - `src/ui/lobby/FriendRoomPanel.tsx`
  - `src/runtime/headlessSim.ts`
  - `scripts/simulate.ts`
  - `tests/storage/persistence.test.ts`
  - `tests/ui/lobbyModel.test.ts`
  - `tests/runtime/roomProtocol.test.ts`
  - `tests/server/roomDurableObject.test.ts`
  - `_bmad-output/implementation-artifacts/sprint-status.yaml`

### Senior Developer Review (AI)

- **Reviewer:** Tlragso (via `gds-code-review`) on 2026-12-25
- **Outcome:** Approved (`done`) — 1 `decision_needed` resolved (converted to patch), 9 `patch` applied and verified, 0 `defer`, 2 dismissed as noise.
- **Post-Patch Verification:**
  - `pnpm verify` (`pnpm test` + `tsc --noEmit && vite build`): PASS
  - `npx tsc -p workers/tsconfig.json --noEmit`: PASS
  - `pnpm audit:budget`: PASS（非音频 `1.51 MiB ≤ 3.00 MiB`，0 外部 CDN，0 DEV 泄漏，0 架构违例）
  - `pnpm sim --map procedural --map-seed sky-voyage-1 --games 100`: PASS（消除度-1 死胡同后 100/100 完成，0 超时/NaN/异常/拒单，均 37.05 回合，中位 36，六岛访问 12.91%–20.90% 零死区）

### Change Log

- 2026-12-24: 完成 Story 6.3 规格创建与全链路开发（2 张扩展主题异形地图、Mulberry32 过程化异形拓扑生成器、单机/存档/联机/DO 服务端/大厅 UI 接入与 3×100 局无头平衡验证），状态推进至 `review`。
- 2026-12-25: 完成 Story 6.3 对抗式代码审查并修复全部 9 项 Patch（外围设施零死胡同、全量 GDD 过程化守卫与确定性兜底、「再来一局」保留地图与种子、`normalizeMapSeed` UTF-16 安全截断、空 `mapSeed` 回退、DO 实例级缓存隔离、`BoardRenderer` 运行态切图自适配、`FriendRoomPanel`/`LobbyView` 交互加固及联机/旧存档回归单测），全量门禁与百局模拟重验通过，状态推进至 `done`。
