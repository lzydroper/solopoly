---
baseline_commit: 8b62497d8f281a1ce7de824ab968513ac8cea6c4
---

# Story 1.2: 64–72 格《浮空群岛 v2.0》六岛异形拓扑与动态路网查询

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 策略玩家,
I want 在 64–72 格六座定位鲜明的非对称浮空岛屿上探索并应对动态浮桥路网,
So that 每局游戏都拥有连片圈地空间、战略咽喉锁人与外岛远征价值，彻底摆脱传统方形棋盘的枯燥。

## Acceptance Criteria

1. **总格数与六岛分布约束**
   - **Given** 声明式地图配置文件 `src/config/mapArchipelagoV2.ts`
   - **When** 校验《浮空群岛 v2.0》的岛屿定义与节点集合
   - **Then** 全图总格数严格落在 **`64–72` 格**（推荐 `68` 格），且六岛格数分别落在 GDD 规定区间：
     - `harbor`（破碎港湾，起锚中枢）：`8–10` 格
     - `glacier`（北境冰渊峡谷）：`11–12` 格
     - `peninsula`（东海黄金半岛）：`12–14` 格
     - `lava`（南疆熔岩迷宫）：`11–12` 格
     - `reef`（西域沉船暗礁）：`11–12` 格
     - `peak`（中央浮空险峰）：`11–12` 格
   - **And** 每个节点包含唯一 `id`、`name`、`islandId`、`terrain`、`x`/`y`（非重叠画布世界坐标）、`isChokepoint`、`isSecret`、`portalPairId`（仅星门成对填写）等声明式字段
   - **And** 全图有且仅有 `1` 个 `start` 起锚港（位于 `harbor`），且 `5` 座外岛各含 `1` 个 `checkpoint` 区域检查点（共 `5` 枚）

2. **可购地占比、连续战略廊道与复合矿脉**
   - **Given** `src/config/mapArchipelagoV2.ts` 的可购领地集合（`gold | timber | crystal | compound`）
   - **When** 检查全图与各岛领地连续性
   - **Then** 全图包含 **`40–44` 块可购领地**（占比 **`≥ 60%`**）
   - **And** **每座岛屿**至少包含 `1–2` 条由 **`3–5` 块连续相邻可购地**组成的战略廊道，没有任何公共设施（`checkpoint` / `supply` / `relic` / `market` / `mystery` / `portal` / `hazard` / `start`）插在廊道中间截断连携
   - **And** 东海黄金半岛/远岛配置高价值双产 `compound` 复合矿脉

3. **咽喉要道、动态浮桥、星门与 10 处未勘探秘境**
   - **Given** 地图边集合（永久航道边 + 动态浮桥边）与秘境标记
   - **When** 校验策略要素数量与连通性
   - **Then** 全图配置 **`9–12` 处战略咽喉要道**（`isChokepoint: true`）
   - **And** 全图配置 **`7–8` 座可动态开关的战略浮桥**（含连接外岛的外环跨岛捷径），每座浮桥绑定唯一 `bridgeId`、两端桥头节点 `from`/`to`、`defaultOpen` 与显示名称
   - **And** 全图在 `5` 座外岛（`glacier` / `peninsula` / `lava` / `reef` / `peak`）深处各布置 **`2` 处未勘探秘境**（共 **`10` 处** `isSecret: true`）
   - **And** 配置成对可选星界传送门（`terrain: 'portal'`，通过 `portalPairId` 双向配对），不截断可购廊道

4. **纯拓扑动态路网查询模块 `src/engine/topology.ts`**
   - **Given** `map: MapDefinition` 与运行时浮桥开合表 `bridgeStates: Readonly<Record<BridgeId, boolean>>`
   - **When** 调用拓扑查询纯函数
   - **Then** 提供完整纯函数接口（零副作用、零框架/DOM/全局依赖，通过 `tests/engine/boundaries.test.ts`）：
     - `getNeighbors(map, nodeId, bridgeStates, includeClosedBridges?)`：实时返回合法邻接节点 ID
     - `getForwardNeighbors(map, nodeId, prevNodeId, bridgeStates)`：默认屏蔽 `prevNodeId` 来源节点，仅死胡同允许掉头
     - `getBridgesAtNode(map, nodeId)`：返回衔接该节点的全部浮桥定义（供桥头「建桥/断桥令」判定）
     - `computeShortestPath(map, fromId, toId, bridgeStates)` 与 `computeDistanceMap(map, fromId, bridgeStates)`：BFS 实时最短路与距离表
     - `getConnectedComponent(map, startId, bridgeStates)`：返回从指定节点出发的可达集合
     - `getBranchLookahead(map, startId, prevNodeId, bridgeStates, maxDepth?)`：按 `3–6` 步（默认 `6`）BFS 探测分支前方机会/风险摘要（未盖章检查点、未勘探秘境、可购地、公共设施、咽喉、星门、险地）
   - **And** 关闭任意 **单座** 浮桥后，`start` 起锚港不会完全孤立无路可走（至少保持 `≥ 1` 条可通出口且可达节点数显著大于 1）
   - **And** 所有静态边双向对称、无自环、无悬空节点引用、无重复无向边

5. **基础实体定义 `src/config/entities.ts`（地形表 SSOT 骨架）**
   - **Given** GDD `12 类地形节点与高价值复合矿脉基准表`
   - **When** 创建 `src/config/entities.ts`
   - **Then** 定义 `TERRAIN_DEFINITIONS`（含 `start`、`checkpoint`、`gold`、`timber`、`crystal`、`swamp`、`compound`、`supply`、`relic`、`market`、`mystery`、`portal`、`hazard` 的 `buyable`、`basePrice`、`baseToll`、`baseGoldYield`、`baseTimberYield`、`baseCrystalYield`、`cooldownTurns`、`name`）与 `ISLAND_DEFINITIONS`（六岛名称、色板令牌键、定位描述），供后续 Story 1.3–1.6 与渲染层零漂移读取

6. **自动化完整性与连通性单测全绿**
   - **Given** `tests/engine/topology.test.ts`
   - **When** 执行 `pnpm test && pnpm build`
   - **Then** 全面断言：总格数 `64–72`、六岛格数区间、可购地 `40–44`（`≥ 60%`）、每岛连续廊道（`3–5` 块相邻可购地）、咽喉 `9–12`、浮桥 `7–8`、秘境 `5×2=10`、检查点 `5`、起锚港 `1`、星门成对、无自环/无重复边/无孤立节点、单桥关闭起锚港不孤立、动态开合实时改变邻接/最短路/3–6 步前瞻，以及 `boundaries.test.ts` 零越界通过

## Tasks / Subtasks

- [x] Task 1: 建立地形与六岛 SSOT 基准配置 `src/config/entities.ts` (AC: #5)
  - [x] 1.1 定义 `IslandDefinition`、`ISLAND_DEFINITIONS`（6 座浮空岛，关联 `DESIGN.md` 水彩色彩令牌）
  - [x] 1.2 定义 `TerrainDefinition`、`TERRAIN_DEFINITIONS`（精确录入 GDD 基准表全部 13 行含 `compound`：`gold` 280/200/55、`timber` 240/165/25+1木、`crystal` 360/245/30+1晶、`swamp` 180/55/25+1木、`compound` 420/260/45+1晶、`supply` CD4、`relic` CD5、`market` CD3、`mystery` CD3、`portal` 无CD、`hazard` 无CD、`start`、`checkpoint`）
  - [x] 1.3 导出辅助函数 `isBuyableTerrain(terrain)`、`createDefaultBridgeStates(map)`（不放进 UI）

- [x] Task 2: 设计声明式《浮空群岛 v2.0》68 格六岛异形拓扑 `src/config/mapArchipelagoV2.ts` (AC: #1, #2, #3)
  - [x] 2.1 定义 `MapNode`、`MapEdge`、`BridgeDefinition`、`MapDefinition` 强类型接口（全部纯 JSON 可序列化）
  - [x] 2.2 编排 6 座浮空岛共 `68` 格节点（`harbor: 9`, `glacier: 12`, `peninsula: 13`, `lava: 11`, `reef: 11`, `peak: 12`），规划合理非重叠 `(x, y)` 世界坐标（方便后续 Pixi 渲染与相机 `fitAll`）
  - [x] 2.3 确认全图 `42` 块可购领地（`61.8%`），每座岛至少 `1–2` 条 `3–5` 块连续相邻可购廊道，公共设施置于枢纽或支线末端不截断廊道，东海黄金半岛等远岛布置 `compound` 双产复合矿脉
  - [x] 2.4 标记 `10` 处战略咽喉（`isChokepoint: true`）、`5` 座外岛各 `2` 处未勘探秘境（共 `10` 处）、`5` 处外岛检查点、`1` 处起锚港、成对星界传送门（`portalPairId`）
  - [x] 2.5 配置 `8` 座可动态开关战略浮桥（含连接外岛的外环跨岛捷径），确保全部开启时全图强连通，且关闭任意单座浮桥时 `start` 起锚港不会孤立

- [x] Task 3: 实现零依赖纯拓扑查询引擎 `src/engine/topology.ts` (AC: #4)
  - [x] 3.1 实现 `getNeighbors`、`getForwardNeighbors`（防回头，死胡同允许掉头）、`getBridgesAtNode`、`isBridgeOpen`
  - [x] 3.2 实现 BFS 算法：`computeDistanceMap`、`computeShortestPath`、`getConnectedComponent`
  - [x] 3.3 实现 `getBranchLookahead`（`3–6` 步探索，返回分支上的节点集合与按类别统计的检查点/秘境/可购地/设施/咽喉/星门/险地摘要）
  - [x] 3.4 实现 `findBuyableCorridors`（供测试及后续连携/AI 分析复用，按岛屿找出连续可购地连通分量）
  - [x] 3.5 实现 `validateMapTopology(map)` 纯校验函数，供单元测试与后续 E6 地图包加载复用

- [x] Task 4: 编写拓扑完整性、连通性与动态浮桥单测 (AC: #6)
  - [x] 4.1 创建 `tests/engine/topology.test.ts`，覆盖 AC #1–#4 全部硬性数值区间与图论不变量
  - [x] 4.2 重点验证：动态关闭/开启每座浮桥对邻接、最短路与 `getBranchLookahead` 的实时影响；关闭任意单桥不导致起锚港孤立；防回头与死胡同掉头逻辑
  - [x] 4.3 验证 `src/config/entities.ts` 中 `TERRAIN_DEFINITIONS` 基准数值与 GDD 一致且 `swamp` 仅由重塑产生（不作为初始节点出现）
  - [x] 4.4 运行 `pnpm test && pnpm build`，确认全部测试（含 `tests/engine/boundaries.test.ts`）与构建零错误通过

### Review Findings

- [x] [Review][Patch] `bridge_04` 垂直贯穿 `peak_10 (0, -205)` 并完全重叠 `peak_06 -> peak_10` 边，需偏移 `peak_10` 坐标 [`src/config/mapArchipelagoV2.ts:55,59,65,210`]
- [x] [Review][Patch] `peninsula_10 -> peninsula_11` 交叉主廊道且距 `peninsula_04` 仅 `7.2px`，需调整 `peninsula_11` 坐标避开交叉 [`src/config/mapArchipelagoV2.ts:81,87,88,165,168,174`]
- [x] [Review][Patch] `peninsula_02` 与 `peninsula_13` 坐标间距仅 `62.6px`，需微调拉开至 `≥ 85px` [`src/config/mapArchipelagoV2.ts:79,90`]
- [x] [Review][Patch] `getBranchLookahead` 未防御 `maxDepth = NaN`（退化为全图 BFS）且未校验 `firstStepNodeId` 与 `startNodeId` 邻接关系 [`src/engine/topology.ts:233-317`]
- [x] [Review][Patch] `isBridgeOpen` 改用 `Object.hasOwn` 防原型键碰撞，`getNeighbors`/BFS 引入预构建邻接表优化至 `O(V+E+B)` [`src/engine/topology.ts:33-94`]
- [x] [Review][Patch] `validateMapTopology` 修复 `START_ISOLATED` 假校验（改为检查关单桥后 `getConnectedComponent` 规模），并补齐 `defaultOpen`、每岛 `checkpoint`、`start` 归属、`swamp`、坐标过近检测 [`src/engine/topology.ts:380-481`]
- [x] [Review][Patch] `findBuyableCorridors` 邻接表使用 `Set` 去重并过滤自环 [`src/engine/topology.ts:333-344`]
- [x] [Review][Patch] `entities.ts` 注释同步实际地形数、`createInitialBridgeStateMap` 冻结返回值，导出 `createDefaultBridgeStates` 别名对齐 Task 1.3 [`src/config/entities.ts:69,243-251`]
- [x] [Review][Patch] 强化 `tests/engine/topology.test.ts`（关单桥 `68/68` 连通断言、`validateMapTopology` 负面用例、`maxDepth` 边界、节点间距与清理调试注释） [`tests/engine/topology.test.ts`]
- [x] [Review][Patch] Story `File List` 补充注明 `sprint-status.yaml` 状态更新 [`1-2-archipelago-v2-topology-dynamic-bridges.md`]

## Dev Notes

### 关键架构约束与前序 Story 学习沉淀（Previous Story Intelligence）

- **Story 1.1 已确立的技术底座与审查红线**：
  - `typescript` 为 **`7.0.2`**（`strict: true`, `noUncheckedIndexedAccess: true`, `verbatimModuleSyntax: true`）——注意使用 `import type`、避免隐式 `undefined` 索引访问。
  - `tests/engine/boundaries.test.ts` 会自动剥离注释并扫描 `src/engine/` 全部源码：禁止出现 `Math.random`、`react`、`pixi.js`、`zustand`、`window`、`document`、`globalThis`、`self`、`fetch`、`setTimeout`、动态 `import()` 及跨层相对导入（`../ui`、`../renderer`、`../runtime`、`../state`、`../storage`、`../audio`）。**允许** `src/engine/` 导入 `../config/` 与 `../types/`。
  - 所有配置对象使用只读类型（`readonly` / `as const` 或 `Object.freeze`），严禁在运行时 mutate 全局地图或实体表。
- **GDD 已知细微一致性确认（来自 `implementation-readiness-report-2026-12-18.md`）**：
  - 起锚港 0 枚印章低保统一为 `60🪙`（不采用旧表格残留的“停留 80🪙”）。
  - `compound`（复合矿脉）已在 `src/types/ids.ts` 中作为独立 `TerrainId` 成员定义（买价 `420` / 过路费 `260` / 产出 `45🪙 + 1💎`），直接复用即可。
  - `swamp`（沼泽泥潭）仅由后续道具「地貌重塑卷」腐蚀产生，**不要**将其放入《浮空群岛 v2.0》初始节点中。
- **不要过度实现**：
  - 本 Story 仅完成声明式地图拓扑、地形/岛屿 SSOT 配置与纯拓扑查询函数，**不实现**掷骰移动指令、首登奖励结算、设施冷却逻辑（Story 1.3）或 PixiJS 渲染（Story 1.6 / Epic 3）。

### 地图坐标与命名建议（供渲染层无痛对接）

- 建议世界坐标以 `(0, 0)` 为 `peak`（中央浮空险峰）中心，其余 5 岛环绕排布在约 `[-900, 900] × [-650, 650]` 范围内，相邻节点间距约 `90–140px`，避免重叠，便于 Story 1.6 `CameraController.fitAll()` 居中自适应。
- 推荐 `NodeId` 命名清晰可读：`<island>_<nn>`（例如 `harbor_01`、`glacier_01`、`peninsula_01`），`BridgeId` 命名：`bridge_<nn>`（例如 `bridge_01`..`bridge_08`）。

### Project Structure Notes

- 新建文件严格对齐 `_bmad-output/game-architecture.md`：
  - `src/config/entities.ts`
  - `src/config/mapArchipelagoV2.ts`
  - `src/engine/topology.ts`
  - `tests/engine/topology.test.ts`
- 不修改现有 Story 1.1 底座文件（仅复用 `src/types/ids.ts` 中的 `NodeId`、`BridgeId`、`IslandId`、`TerrainId`）。

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 1.2]
- [Source: _bmad-output/planning-artifacts/gdds/gdd-DaFuWen-2026-12-18/gdd.md#Strategic Entities & Items]
- [Source: _bmad-output/planning-artifacts/gdds/gdd-DaFuWen-2026-12-18/gdd.md#Map and Terrain]
- [Source: _bmad-output/planning-artifacts/implementation-readiness-report-2026-12-18.md#GDD Completeness Assessment]
- [Source: _bmad-output/game-architecture.md#完整目录树]
- [Source: _bmad-output/project-context.md]

## Dev Agent Record

### Agent Model Used

Gemini Helium (Medium)

### Debug Log References

- 首次测试发现 `glacier` 内部边 `glacier_02 <-> glacier_07` 将两条可购廊道合并为 7 格连通分量，不满足单条 `3–5` 格约束；已改接至界碑枢纽 `glacier_01 <-> glacier_07`，拆回独立 4 格与 3 格廊道。

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- 完成 [entities.ts](file:///e:/Code/Other/DaFuWen/src/config/entities.ts)（六岛定义 + 13 行地形 SSOT 基准表与辅助函数 `createInitialBridgeStateMap` / `isBuyableTerrain` / `isPublicFacilityTerrain`）。
- 完成 68 格《浮空群岛 v2.0》声明式地图 [mapArchipelagoV2.ts](file:///e:/Code/Other/DaFuWen/src/config/mapArchipelagoV2.ts)：`harbor: 9 / peak: 12 / glacier: 12 / peninsula: 13 / lava: 11 / reef: 11`；可购地 `42` 块（`61.8%`）、每岛 `1–2` 条 `3–5` 格连续廊道、咽喉 `10` 处、动态浮桥 `8` 座、外岛秘境 `5×2=10` 处、检查点 `5` 处、起锚港 `1` 处、成对星门 `pair_sky`、`0` 初始沼泽。
- 完成零依赖纯拓扑模块 [topology.ts](file:///e:/Code/Other/DaFuWen/src/engine/topology.ts)（通过强化版 `boundaries.test.ts` 零越界检查）。
- `pnpm test`：5 个测试文件共 20 条用例全绿（`860ms`）；`pnpm build`：`tsc --noEmit && vite build` 零错误通过（`494ms`）。

### File List

- `src/config/entities.ts`（新建）
- `src/config/mapArchipelagoV2.ts`（新建）
- `src/engine/topology.ts`（新建）
- `tests/engine/topology.test.ts`（新建）
- `_bmad-output/implementation-artifacts/sprint-status.yaml`（修改：状态同步）

### Change Log

- 2026-12-19: 完成 Story 1.2 六岛 68 格异形拓扑、地形 SSOT 与动态路网纯引擎实现及单测验证，状态更新为 `review`。
- 2026-12-19: 完成 3 路并行对抗式代码审查并修复全部 10 项 Patch（坐标交叉/间距、NaN 深度防御、BFS O(V+E+B) 优化、`Object.hasOwn`、强化校验器与测试），复测全绿（23/23），状态更新为 `done`。
