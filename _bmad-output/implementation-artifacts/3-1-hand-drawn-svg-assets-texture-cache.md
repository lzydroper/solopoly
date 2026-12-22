---
baseline_commit: 4ac5aea
---

# Story 3.1: 统一手绘矢量 SVG 资产体系与 PixiJS 纹理缓存管线

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 玩家,
I want 地图地形、建筑、道具、遗物、火漆印章与棋子纹章全部呈现统一精致的手绘墨线水彩风格（无杂乱系统 Emoji）,
so that 在任何操作系统和屏幕上都能获得收藏级航海桌游图册的统一视觉质感与色盲安全辨识度。

## Acceptance Criteria

1. **全量统一手绘矢量 SVG 资产体系（`src/assets/svg/`，`snake_case` 命名）**
   - **Given** `DESIGN.md` 视觉识别契约（`2px` `#3A2B1F` 复古主墨线 + 通透水彩填色）与 `src/types/ids.ts` / `src/config/entities.ts` / `src/config/aiProfiles.ts` 实体 SSOT
   - **When** 构建并注册全部手绘矢量 SVG 源文件至 `src/assets/svg/`
   - **Then** 完整交付 69 个独立 `.svg` 资产文件（严格 `snake_case` 命名，统一显式 `width`/`height` 与 `viewBox`，含 `2px` `#3A2B1F` 主描边与 `DESIGN.md` 水彩/语义色板，禁止纯黑 `#000000` 描边与外链资源）：
     - **地形（13 个，`tile_<terrain>.svg`）**：覆盖全部 `TerrainId`（`start` 起锚港湾、`checkpoint` 区域检查点、`gold` 黄金矿脉、`timber` 翡翠林海、`crystal` 秘晶高地、`swamp` 沼泽泥潭、`compound` 复合矿脉、`supply` 遗迹补给、`relic` 秘宝圣坛、`market` 浮空黑市、`mystery` 奇遇裂隙、`portal` 星界传送门、`hazard` 深渊险地）；
     - **建筑与 Lv.4 双分支进化奇观（5 个，`building_lv<1-4>_<variant>.svg`）**：`building_lv1_outpost`、`building_lv2_manor`、`building_lv3_citadel`、`building_lv4_fortress`（虹吸收税要塞）、`building_lv4_wonder`（秘藏丰饶奇观）；
     - **12 件战术道具（12 个，`item_<id>.svg`）**：1:1 覆盖 `ITEM_IDS`（含 `item_rps_robot`、`item_absolute_barricade`、`item_bridge_decree`、`item_terraform_scroll`、`item_quantum_teleport` 等全部 12 件）；
     - **10 件永久遗物（10 个，`relic_<id>.svg`）**：1:1 覆盖 `RelicId`（`golden_abacus` 至 `fate_twin_dice`）；
     - **5 枚区域火漆印章（5 个，`stamp_<island>.svg`）**：1:1 覆盖 `OUTER_ISLAND_IDS`（`glacier`、`peninsula`、`lava`、`reef`、`peak`）；
     - **6 枚色盲安全玩家专属纹章（6 个，`crest_<player>.svg`）**：1:1 覆盖人类与 5 位 AI（`crest_human` 八角罗盘 `#1B5E9E`、`crest_crimson` 锯齿火焰 `#C4322B`、`crest_astral` 环状星盘 `#6A3FA0`、`crest_emerald` 菱形切面 `#1D7A52`、`crest_abyss` 尖耳狐面 `#3E4C59`、`crest_azure` 船锚双钩 `#C26D18`）；
     - **节点微标与核心资源/状态标（18 个，`badge_<state>.svg`）**：`badge_star`（`★`）、`badge_max`（`MAX`）、`badge_cooldown`（`⏳`）、`badge_mortgage`（`🔒`）、`badge_checked`（`✅`）、`badge_barricade`（路障归属标）、`badge_rps_pool`（猜拳机器人奖池标）、`badge_danger_toll`（高危过路费警戒标）、`badge_secret_fog`（未勘探秘境问号徽）、`badge_gold`、`badge_timber`、`badge_crystal`、`badge_shield`、`badge_vault`，以及 4 种天象标（`badge_weather_clear`、`badge_weather_crystal_tide`、`badge_weather_bountiful`、`badge_weather_storm_market`）。
   - **And** 在 `src/assets/svg/index.ts` 提供强类型静态资产注册表（`AtlasIconId`、`ATLAS_ICON_IDS`、`getAtlasSvgMarkup(id)` 及领域映射辅助函数 `getTerrainIconId` / `getBuildingIconId` / `getItemIconId` / `getRelicIconId` / `getStampIconId` / `getPlayerCrestIconId` / `getWeatherIconId`），由 TypeScript 编译期保证与 `src/types/ids.ts` 实体全集 1:1 对齐，零漏配、零外部 CDN 请求。

2. **React 统一矢量图标组件（`<AtlasIcon id="..." />`）与既有 UI 接入**
   - **Given** `src/assets/svg/index.ts` 强类型资产注册表与 `DESIGN.md` 无障碍/双重编码规范
   - **When** React UI 渲染地形、建筑、道具、遗物、印章、玩家纹章、资源、天象或节点状态图标
   - **Then** 新增统一封装组件 `src/ui/primitives/AtlasIcon.tsx`（`<AtlasIcon id={...} size={...} label={...} className={...} />`）：默认 `aria-hidden="true"`（传入 `label` 时切 `role="img"` + `aria-label`），直接以零网络请求方式渲染手绘矢量 SVG；
   - **And** 重构 `src/ui/hud/PlayerCrestIcon.tsx` 委托 `<AtlasIcon id={getPlayerCrestIconId(playerId)} ... />`（保持既有 props 与外部调用 100% 兼容，消除重复硬编码 SVG 路径）；
   - **And** 在现有界面（`PlayableBoardView.tsx` 顶栏资源/宝库/5 印章/天气与弹窗、`ItemsDrawer.tsx` 12 道具与 10 遗物、`EstatesDrawer.tsx` 领地地形/建筑/抵押/冷却状态、`MarketDrawer.tsx` 建材/秘晶/黑市天象、`TalentsDrawer.tsx` 资源与徽章、`BattleTickerBar.tsx` / `RivalGlancePopover.tsx`）接入 `<AtlasIcon />`，全面兑现「色相 + 形状/图标 + 数字」双重编码。

3. **PixiJS v8 纹理预烘培缓存管线（`src/renderer/TextureAtlasCache.ts`）与画布 Sprite 复用**
   - **Given** PixiJS `v8.23.0`（WebGPU 优先 / WebGL2 自动回退）与 `src/assets/svg/index.ts`
   - **When** `BoardRenderer` 初始化并渲染 64–72 格《浮空群岛 v2.0》地图节点、状态微标与 1–6 枚玩家棋子
   - **Then** 新建 `src/renderer/TextureAtlasCache.ts`，按 `resolution = Math.min(devicePixelRatio || 1, 2)` 将手绘 SVG 源通过离屏 Canvas 光栅化并封装为 PixiJS v8 `CanvasSource` + `Texture` 缓存（每个 `AtlasIconId` 全局至多烘培 1 份 `Texture`，严格幂等去重）；
   - **And** 提供 `preload(ids?)` / `preloadBoardEssentials()` 异步预烘培、`get(id)` 同步取缓存（未就绪时安全回退 `Texture.EMPTY` 且不抛异常）、`has(id)`、`getStats()`（返回 `{ cachedCount, bakeResolution, estimatedBytes }` 供 E5 DEV 遥测面板复用）以及 `dispose()`（遍历调用 `texture.destroy(true)` 彻底释放底层 GPU `TextureSource`）；
   - **And** 更新 `src/renderer/BoardRenderer.ts` 持有并在 `mount()` 中预热 `TextureAtlasCache`（在 `dispose()` 中同步释放）：节点地形/建筑图标、未勘探秘境问号徽、已抵押锁徽、设施冷却标、路障标、猜拳机器人标与玩家棋子纹章改由 `Sprite` 复用缓存 `Texture` 渲染，**严禁每帧在 64–72 格上重绘复杂矢量 `Graphics` 路径**，且完整保留既有拖拽/缩放、选中、S13 选目标、逐格视觉步进与 `clearAndDestroy`（注意：`Sprite.destroy()` **不得**传入 `texture: true` 或 `textureSource: true`，避免误毁 `TextureAtlasCache` 共享纹理！）。

4. **零原生系统 Emoji、NFR6 体积预算与自动化测试门禁**
   - **Given** `DESIGN.md`、`project-context.md` 红线与 `NFR6`（静态图像与矢量包总体积 `≤ 3 MB`）
   - **When** 运行全量自动化校验与生产构建
   - **Then** 正式 UI（全 `src/ui/`）与地图渲染层（全 `src/renderer/`）**零原生系统 Emoji 渲染**（扩展 `tests/engine/boundaries.test.ts` 将 `\p{Extended_Pictographic}` 守卫从 `src/ui/hud` 扩展覆盖至整个 `src/ui/` 与 `src/renderer/`）；
   - **And** `src/assets/svg/` 全部 SVG 源文件总字节体积远低于 `≤ 3 MB`（目标 `≤ 250 KB`），且单测自动化校验：
     - 全部 69 个资产文件存在且与 `TerrainId` / `ITEM_IDS` / `RelicId` / `OUTER_ISLAND_IDS` / 6 玩家 / 建筑 / 微标完整 1:1 映射；
     - 每个 SVG 均为合法 `<svg ...>` 标记，包含 `viewBox`、显式 `width`/`height`、复古主墨线 `#3A2B1F`、无 `<script>` / 无外部 `http(s)://` 引用 / 无原生 Emoji；
     - `TextureAtlasCache` 单元测试（`tests/renderer/textureAtlasCache.test.ts`，通过可注入 rasterizer 在 Node Vitest 环境运行）完整验证 DPR 钳制（`min(dpr, 2)`）、并发去重与缓存命中、失败安全降级以及 `dispose()` 彻底销毁纹理源；
   - **And** `pnpm test` 与 `pnpm build` 零错误通过。

## Tasks / Subtasks

- [x] Task 1: 设计并落盘 69 个统一 `2px` 复古墨线水彩手绘 SVG 资产与强类型注册中心（AC: #1, #4）
  - [x] Subtask 1.1: 按 `snake_case` 命名规范在 `src/assets/svg/` 创建全部 69 个独立手绘 SVG 文件（可扁平置于 `src/assets/svg/`，与架构约定 `tile_*.svg`、`building_lv*_*.svg`、`item_*.svg`、`relic_*.svg`、`stamp_*.svg`、`crest_*.svg`、`badge_*.svg` 100% 匹配）：
    - 13 个地形：`tile_start`、`tile_checkpoint`、`tile_gold`、`tile_timber`、`tile_crystal`、`tile_swamp`、`tile_compound`、`tile_supply`、`tile_relic`、`tile_market`、`tile_mystery`、`tile_portal`、`tile_hazard`；
    - 5 个建筑/奇观：`building_lv1_outpost`、`building_lv2_manor`、`building_lv3_citadel`、`building_lv4_fortress`、`building_lv4_wonder`；
    - 12 个道具：`item_remote_dice`、`item_double_dice`、`item_quantum_teleport`、`item_absolute_barricade`、`item_bridge_decree`、`item_terraform_scroll`、`item_plunder_drone`、`item_damage_shield`、`item_market_manipulator`、`item_harvest_surge`、`item_buyout_coupon`、`item_rps_robot`；
    - 10 个遗物：`relic_golden_abacus`、`relic_astral_prism`、`relic_junction_compass`、`relic_titan_wrench`、`relic_hoard_magnet`、`relic_emerald_seed`、`relic_lord_tax_seal`、`relic_dimension_satchel`、`relic_leyline_core`、`relic_fate_twin_dice`；
    - 5 枚火漆印章：`stamp_glacier`、`stamp_peninsula`、`stamp_lava`、`stamp_reef`、`stamp_peak`；
    - 6 枚色盲安全玩家纹章：`crest_human`、`crest_crimson`、`crest_astral`、`crest_emerald`、`crest_abyss`、`crest_azure`（严格对齐 `DESIGN.md` 与 `PlayerCrestIcon.tsx` 既有 6 种几何轮廓与色值）；
    - 18 枚节点微标与资源/状态标：`badge_star`、`badge_max`、`badge_cooldown`、`badge_mortgage`、`badge_checked`、`badge_barricade`、`badge_rps_pool`、`badge_danger_toll`、`badge_secret_fog`、`badge_gold`、`badge_timber`、`badge_crystal`、`badge_shield`、`badge_vault`、`badge_weather_clear`、`badge_weather_crystal_tide`、`badge_weather_bountiful`、`badge_weather_storm_market`。
  - [x] Subtask 1.2: 新建 `src/assets/svg/index.ts`：通过 Vite `import.meta.glob('./*.svg', { query: '?raw', import: 'default', eager: true })`（或静态 `?raw` 导入）导出强类型 `AtlasIconId`、`ATLAS_ICON_IDS`、`ATLAS_SVG_MARKUP`、`getAtlasSvgMarkup(id)`、`getAtlasSvgDataUri(id)` 以及编译期穷尽的领域映射函数（`getTerrainIconId`、`getBuildingIconId`、`getItemIconId`、`getRelicIconId`、`getStampIconId`、`getPlayerCrestIconId`、`getWeatherIconId`）。

- [x] Task 2: 封装 React `<AtlasIcon />` 统一组件并升级现有 UI 面板接入（AC: #2, #4）
  - [x] Subtask 2.1: 新建 `src/ui/primitives/AtlasIcon.tsx`，实现 `<AtlasIcon id={...} size={...} label={...} className={...} />`，支持纯装饰（`aria-hidden="true"`）与语义图标（`role="img" aria-label={label}`）双模式，零额外网络请求且自适应 `size`（px）与外层样式。
  - [x] Subtask 2.2: 重构 `src/ui/hud/PlayerCrestIcon.tsx`，内部改用 `<AtlasIcon id={getPlayerCrestIconId(playerId)} size={size} className={className} />`，保持原有 `PlayerCrestIconProps` 签名 100% 兼容。
  - [x] Subtask 2.3: 将 `<AtlasIcon />` 接入现有 UI 壳中的关键策略视觉点，确保色盲安全双重编码与零原生 Emoji：
    - `src/ui/PlayableBoardView.tsx`：顶栏金币/建材/秘晶/宝库/5 枚火漆印章/天象天气标、节点详情与落点决策弹窗中的地形/建筑/道具/遗物图标；
    - `src/ui/drawers/ItemsDrawer.tsx`：12 件战术道具卡片、护盾计数与 10 件永久遗物图标；
    - `src/ui/drawers/EstatesDrawer.tsx`：领地地形/建筑等级/抵押锁/冷却图标；
    - `src/ui/drawers/MarketDrawer.tsx`：建材/秘晶资源与当前天象图标；
    - `src/ui/drawers/TalentsDrawer.tsx`：秘晶消耗、遗物门槛与悬赏奖励资源图标。

- [x] Task 3: 实现 PixiJS v8 `TextureAtlasCache` 预烘培纹理缓存管线并接入 `BoardRenderer`（AC: #3）
  - [x] Subtask 3.1: 新建 `src/renderer/TextureAtlasCache.ts`：
    - 实现 `computeBakeResolution(dpr?: number): number`（严格钳制 `[1, 2]`，即 `Math.min(Math.max(dpr ?? 1, 1), 2)`）；
    - 默认浏览器 rasterizer 使用 `Image`（加载编码后的 SVG Data URI）绘制至离屏 `HTMLCanvasElement`（尺寸 `baseSize * resolution`），通过 PixiJS v8 `new CanvasSource({ resource: canvas, resolution, antialias: true })` 与 `new Texture({ source })` 生成高清晰度可复用 GPU 纹理；
    - 支持可选注入自定义 `SvgTextureRasterizer`（便于 Node Vitest 确定性单测）；
    - 提供 `load(id)`（含飞行中 Promise 合并防并发重复烘培）、`preload(ids)`、`preloadBoardEssentials()`、`get(id)`（同步返回缓存纹理或 `Texture.EMPTY`）、`has(id)`、`getStats()` 与 `dispose()`（遍历 `texture.destroy(true)` 释放底层 `TextureSource` 并清空缓存）。
  - [x] Subtask 3.2: 更新 `src/renderer/BoardRenderer.ts`：
    - 在类实例中持有 `private textureCache = new TextureAtlasCache(...)`，在 `mount()` 中异步调用 `void this.textureCache.preloadBoardEssentials().then(() => { if (!this.destroyed) this.scheduleRender(); })`；
    - 将 64–72 格节点中心地形/建筑图标、未勘探秘境问号徽（`badge_secret_fog`）、已抵押锁徽（`badge_mortgage`）、冷却沙漏标（`badge_cooldown`）、路障标（`badge_barricade`）、猜拳机器人标（`item_rps_robot` / `badge_rps_pool`）以及 1–6 枚玩家棋子纹章（`crest_*`）切换为 `Sprite` 复用 `textureCache.get(...)` 缓存纹理；
    - **关键内存安全防护**：确认 `clearAndDestroy(container)` 调用 `child.destroy({ children: true })` 时显式保留 `texture: false, textureSource: false`（PixiJS v8 默认不销毁 Sprite 的共享 texture，但必须明确写明并加单测/代码注释防回归！）；在 `BoardRenderer.dispose()` 中先销毁舞台再调用 `this.textureCache.dispose()` 彻底释放显存；
    - 暴露只读方法 `getTextureCacheStats()` 供后续 Story 5.1 DEV 遥测面板直接读取。

- [x] Task 4: 自动化资产合规测试、纹理缓存单测、依赖边界扩展与全量构建验收（AC: #1, #2, #3, #4）
  - [x] Subtask 4.1: 新建 `tests/assets/svgAssets.test.ts`：
    - 校验 69 个 SVG 资产文件完整存在、命名严格符合 `^[a-z0-9_]+$`（`snake_case`）；
    - 校验全部 `TerrainId`、`ITEM_IDS`、`RelicId`、`OUTER_ISLAND_IDS`、6 位玩家纹章、Lv.1–4 建筑/双奇观、4 种天象及节点微标均在 `ATLAS_ICON_IDS` 中 1:1 覆盖；
    - 校验每个 SVG 文件均含合法 `<svg` 根标签、`viewBox`、显式 `width`/`height`、`#3A2B1F` 墨线、零 `<script>`、零外链 `http://`/`https://`、零原生系统 Emoji；
    - 校验 `src/assets/svg/` 总字节体积严格 `< 3 * 1024 * 1024`（`NFR6` 硬预算，并断言 `< 512 KB` 警戒线）。
  - [x] Subtask 4.2: 新建 `tests/renderer/textureAtlasCache.test.ts`：
    - 使用可注入 mock rasterizer 覆盖 `computeBakeResolution`（`dpr=1/1.5/2/3/NaN/0` 边界钳制）、`load` 幂等与并发 Promise 合并、`get` 未预热回退 `Texture.EMPTY` 与预热后直接返回复用实例、`preload` 部分失败容错、`getStats()` 统计与 `dispose()` 逐一调用 `texture.destroy(true)` 释放资源。
  - [x] Subtask 4.3: 扩展 `tests/engine/boundaries.test.ts`：
    - 将原生系统 Emoji（`\p{Extended_Pictographic}`）禁止守卫从 `src/ui/hud` 扩展至全 `src/ui/` 与全 `src/renderer/`；
    - 确保 `src/assets/` 不反向依赖 `src/ui/`、`src/renderer/`、`src/state/`、`src/runtime/`、`src/ai/`、`src/engine/`（仅允许 `import type` 自 `src/types/ids.ts`）。
  - [x] Subtask 4.4: 运行 `pnpm test` 与 `pnpm build`，确保全部单测、TypeScript 类型检查与 Vite 生产构建零错误通过，并核查 `dist/` 产物无外链资源与异常体积膨胀。

### Review Findings

- [x] [Review][Patch] P7: `MarketDrawer.tsx` 缺少建材/秘晶与黑市天象 `<AtlasIcon />`，`PlayableBoardView.tsx` 选中节点简卡缺少地形/建筑与归属纹章图标 [src/ui/drawers/MarketDrawer.tsx:53]
- [x] [Review][Patch] P8: `NodeTileLayer.ts` 未复用预烘培的 `badge_star` / `badge_max` Sprite 渲染等级微标，且 `cursor` 三元表达式存在重复分支 [src/renderer/layers/NodeTileLayer.ts:145]
- [x] [Review][Patch] P10: `getStampIconId` 接收宽类型 `IslandId` 并在 `'harbor'` 时静默回退到 `'stamp_peak'`，应收敛参数为 `OuterIslandId` [src/assets/svg/index.ts:216]

## Dev Notes

### 1. 手绘矢量 SVG 视觉与技术契约（防画风割裂与浏览器光栅化坑）

- **统一视觉基准（对齐 `DESIGN.md`）**：
  - 统一 `viewBox="0 0 32 32"` 且**必须**在 `<svg>` 根元素显式声明 `width="32" height="32"`（**致命防坑**：Firefox 与部分 Safari 版本在将无显式 `width`/`height` 属性的 SVG Data URI 加载到 `HTMLImageElement` 再 `drawImage` 至离屏 Canvas 时，会得到 `0×0` 空白纹理！显式写死 `width="32" height="32"` 可 100% 规避）。
  - 主轮廓描边统一使用 `stroke="#3A2B1F"`（`ink-primary`）、`stroke-width="2"`、`stroke-linecap="round"`、`stroke-linejoin="round"`，内部细节线可用 `stroke-width="1.4"`–`1.6"`；**严禁使用纯黑 `#000000`**。
  - 填色严格取自 `DESIGN.md` 色彩令牌：鎏金 `#D4942A` / `#E2A63C` / `#F9E6C4`、象牙高光 `#FFFDF7`、羊皮纸 `#F4EAD5` / `#E8D8B9` / `#D9C5A0`、原木 `#7A4F2B`、朱红 `#B52B24` / `#F7D9D4`、琥珀 `#945105`、翡翠 `#1F6E4A` / `#D5ECD9`、秘晶 `#286299` / `#D5E7F5`、秘宝 `#6B3FA0` / `#E8DCF5`、以及 6 岛水彩与 6 玩家识别色。
  - 保持 SVG 轻量简洁（每张 `< 2 KB`，仅用基础 `<path>`/`<circle>`/`<rect>`/`<polygon>`/`<line>`/`<ellipse>`/`<polyline>`，不使用复杂 `<filter>` 或 `<text>` 元素——PixiJS/浏览器不同端对 SVG 内嵌 `<text>` 字体回退不一致，纯几何路径可确保跨平台像素级一致）。
  - 每个 SVG 顶部不放 XML `<?xml ...?>` 声明与冗余注释，确保 React 内联渲染和 Data URI 编码干净无冗余。

### 2. Vite 8 + PixiJS v8.23.0 纹理烘培管线关键技术细节

- **单一艺术源加载（零网络请求、Node/浏览器双端可测）**：
  - 在 `src/assets/svg/index.ts` 使用 Vite 原生 `import.meta.glob<string>('./*.svg', { query: '?raw', import: 'default', eager: true })` 收集全部 `.svg` 源码字符串。
  - 注意：`vite.config.ts` 中 Vitest 默认使用 Vite 转换管线，因此 `import.meta.glob` 在 `pnpm test`（Vitest Node 环境）与 `pnpm build`（Vite 8 Rolldown）中均可原生工作；同时 `src/vite-env.d.ts` 已引入 `/// <reference types="vite/client" />`，无需额外插件。
- **为什么 `TextureAtlasCache` 选用离屏 Canvas + `CanvasSource` 而不是直接 `Texture.from(dataUrl)` 或 `Graphics().svg()`**：
  1. 在 PixiJS v8 中，`Texture.from()` 仅同步读取缓存而不自动解码异步图片；而 `Assets.load()` 对 `data:image/svg+xml` 字符串缺少 `.svg` 文件后缀，且在部分移动端 WebView 中 `createImageBitmap` 不支持 SVG Blob。
  2. 通过 `HTMLImageElement` 解码 `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}` → 绘制到 `width = baseSize * resolution, height = baseSize * resolution` 的离屏 `HTMLCanvasElement` → `new Texture({ source: new CanvasSource({ resource: canvas, resolution, antialias: true }) })`，在 WebGPU 与 WebGL2 下均 100% 稳定，且 `resolution` 精确锁定 `Math.min(devicePixelRatio || 1, 2)`。
  3. 基准尺寸建议 `baseSize = 64`（在 `dpr = 2` 下光栅化为 `128×128` 像素）：在 `0.22×–2.0×` 地图缩放全区间内清晰锐利，同时 69 张纹理全量常驻显存仅约 `69 × 128 × 128 × 4B ≈ 4.5 MB`（远低于移动端 `≤ 150 MB` 内存红线）。
  4. **绝对防坑 — 禁止误销毁共享纹理**：在 `BoardRenderer.ts` 的 `clearAndDestroy(container)` 中调用 `child.destroy({ children: true, texture: false, textureSource: false })`，确保每次重绘 `nodesLayer` / `tokensLayer` 销毁旧 `Sprite` 实例时，**绝不**销毁 `TextureAtlasCache` 中缓存的共享 `Texture`！只有 `BoardRenderer.dispose()` 才调用 `this.textureCache.dispose()` 统一释放 GPU 纹理源。
  5. **React `<AtlasIcon />` 渲染方式**：使用 `<span className="inline-flex shrink-0 items-center justify-center [&>svg]:h-full [&>svg]:w-full" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svgMarkup }} />`（所有 `svgMarkup` 均来自编译期静态打包的受控 `src/assets/svg/*.svg` 常量，非用户输入，且单测强制断言零 `<script>` 与零 `on*` 事件属性，安全无 XSS 风险），或解析静态属性渲染；用 `width`/`height` 配合 `[&>svg]:h-full [&>svg]:w-full` 可完美覆盖 SVG 固有 `32×32` 尺寸，任意 `size` 下不裁切、不变形。

### 3. 现有代码审计与 UPDATE 文件防回归清单（严禁跳过！）

1. **`src/ui/hud/PlayerCrestIcon.tsx`（Story 2.5 交付，129 行）**
   - **当前状态**：手写了 6 位玩家（`compass` / `flame` / `astrolabe` / `gem` / `fox` / `anchor`）的内联 `<svg>` 路径，被 `PlayableBoardView.tsx` 与 `RivalGlancePopover.tsx` 导入使用。
   - **本 Story 变更**：将 6 套手绘纹章提取为正式源文件 `src/assets/svg/crest_{human,crimson,astral,emerald,abyss,azure}.svg`，并将 `PlayerCrestIcon.tsx` 简化为委托 `<AtlasIcon id={getPlayerCrestIconId(playerId)} size={size} className={className} />`。
   - **必须保留**：导出名 `PlayerCrestIcon` 与 props 签名 `{ playerId, size?, className? }` 保持 100% 不变，6 种纹章几何轮廓与 `DESIGN.md` 色值保持一致。

2. **`src/renderer/BoardRenderer.ts`（Story 1.2–2.5 迭代，425 行）**
   - **当前状态**：当前为 3 层简化场景图（`edgesLayer` / `nodesLayer` / `tokensLayer`）；每个节点仅画基础 `Graphics` 圆环 + 文字，未勘探秘境画紫色圆点，路障画“障”字方块，猜拳机器人画 `机N` 文本牌，玩家棋子仅画彩色实心圆（无纹章识别！）。
   - **本 Story 变更**：
     - 实例化 `TextureAtlasCache`，在 `mount()` 启动 `preloadBoardEssentials()` 并在就绪后 `scheduleRender()`；
     - 在 `nodesLayer` 中为节点叠加复用 `Sprite`（地形/Lv.1–4 建筑或奇观居中图标、未勘探秘境 `badge_secret_fog`、已抵押 `badge_mortgage`、设施冷却 `badge_cooldown`、路障 `badge_barricade`、猜拳机器人 `item_rps_robot` + 奖池数字牌）；
     - 在 `tokensLayer` 中为 1–6 枚玩家棋子叠加 `crest_*` 纹章 `Sprite`（保持同格环形均布与活跃玩家高亮金边），让地图棋子立即可实现色盲安全双重编码；
     - `clearAndDestroy` 显式传 `{ children: true, texture: false, textureSource: false }`；`dispose()` 中销毁 `textureCache`；暴露 `getTextureCacheStats()`。
   - **必须保留**：WebGPU 优先 / WebGL2 回退、`CameraController` 拖拽/缩放与 `> 8px` 误触抑制、S13 选目标高亮与点击派发、`visualTokenOverrides` 逐格固定节奏步进、破产棋子播演期间保留展示、`runtimeBus` `camera:focusNode` / `camera:fitAll` 订阅与退订。
   - **边界提醒（不越界至 Story 3.2）**：本 Story 聚焦 SVG 资产与 `TextureAtlasCache` Sprite 复用接入，**不要**在本 Story 提前把 `BoardRenderer.ts` 拆分为完整的 7 层 `src/renderer/layers/*.ts`（7 层手绘云海/岛屿轮廓/等高线/高危过路费红牌/岔路地图路径高亮/桌面悬停浮卡属于 Story 3.2）。

3. **`src/ui/PlayableBoardView.tsx` & `src/ui/drawers/{Items,Estates,Market,Talents}Drawer.tsx`**
   - **当前状态**：Story 1.6 / 2.2 / 2.3 / 2.5 交付的功能完整 UI 壳，目前仅在领跑 AI 与对手快览处有 `PlayerCrestIcon`，其余资源（金币/建材/秘晶/宝库/印章/天气）、道具、遗物、地形与状态标签均为纯文字。
   - **本 Story 变更**：在现有布局中自然嵌入 `<AtlasIcon />`（不破坏既有交互与响应式结构），全面消除纯色块/纯文字无图标辨识问题，并为 Story 3.3 的 18 个标准羊皮纸组件精修打好组件底座。
   - **必须保留**：全部现有交互（掷骰、岔路、购买/升级/进化/强买、4 抽屉单层互斥、S04/S05 浮层互斥、S13 选目标、S14 债务赎身、S17 胜负与无尽切换、快捷键 `Space`/`1–4`/`F`/`M`/`Esc`）100% 零回归。

4. **`tests/engine/boundaries.test.ts`（157 行）**
   - **当前状态**：检查 `src/engine/`、`src/ai/`、`src/config/`、`src/ui/`、`src/renderer/` 单向依赖边界，以及 `src/ui/hud/` 零原生 Emoji。
   - **本 Story 变更**：将 `\p{Extended_Pictographic}` 零原生 Emoji 守卫扩展至整个 `src/ui/` 与整个 `src/renderer/`；同时确保 `src/assets/` 严格遵守单向依赖（不反向 import 上层模块）。
   - **必须保留**：全部既有 5 个边界测试用例持续全绿。

### Project Structure Notes

- 新增目录与文件（与 `game-architecture.md` 目录树 100% 对齐）：
  - `src/assets/svg/*.svg`（69 个手绘矢量 SVG 源文件，`snake_case` 命名）
  - `src/assets/svg/index.ts`（强类型资产注册表与领域 ID 映射辅助函数）
  - `src/ui/primitives/AtlasIcon.tsx`（React 统一矢量图标组件）
  - `src/renderer/TextureAtlasCache.ts`（PixiJS v8 DPR 纹理预烘培缓存管线）
  - `tests/assets/svgAssets.test.ts`（SVG 资产完整性、合规性与体积预算自动化门禁）
  - `tests/renderer/textureAtlasCache.test.ts`（PixiJS 纹理缓存管线单元测试）
- 修改文件：
  - `src/ui/hud/PlayerCrestIcon.tsx`（委托 `<AtlasIcon />`）
  - `src/renderer/BoardRenderer.ts`（接入 `TextureAtlasCache` 与 Sprite 复用）
  - `src/ui/PlayableBoardView.tsx`（顶栏/弹窗接入 `<AtlasIcon />`）
  - `src/ui/drawers/ItemsDrawer.tsx`、`src/ui/drawers/EstatesDrawer.tsx`、`src/ui/drawers/MarketDrawer.tsx`、`src/ui/drawers/TalentsDrawer.tsx`（抽屉卡片接入 `<AtlasIcon />`）
  - `tests/engine/boundaries.test.ts`（全 `src/ui/` 与 `src/renderer/` 零 Emoji 守卫与 `src/assets/` 边界守卫）

### Project Context Rules

- **PixiJS v8 命令式隔离**：地图画布通过 `src/renderer/BoardRenderer.ts` 独立挂载与运行 `Application.init({ preference: 'webgpu' })`（自动回退 WebGL2），严禁引入 `@pixi/react` 或用 React 状态驱动每帧动画。
- **SVG 预烘培纹理缓存**：手绘 SVG 源由 `TextureAtlasCache` 按 `min(devicePixelRatio, 2)` 烘培为有限数量 Pixi `Texture` 并由 `Sprite` 复用，**禁止在 64–72 格上每帧重绘复杂矢量 `Graphics` 路径**。
- **禁止原生系统 Emoji 与比例跳动数字**：地图与正式 UI 全部使用 `src/assets/svg/` 手绘矢量图标（`2px` `#3A2B1F` 墨线），严禁渲染系统 Emoji；动态跳变数值继续保持 `tabular-nums`。
- **物理单向依赖铁律**：`ui / renderer → state → runtime → ai → engine → config → types`；`src/renderer/` 严禁反向 import `src/ui/`；`src/assets/svg/` 仅可 `import type` 自 `src/types/ids.ts`，严禁反向依赖上层模块。
- **零外部 CDN 与 NFR6 体积红线**：严禁引入任何外部图标库/CDN URL；全部静态图像与矢量包总体积严格 `≤ 3 MB`。
- **命名约定**：React 组件 `PascalCase.tsx`；Pixi 渲染/缓存类 `PascalCase.ts`；SVG 静态资产 `snake_case.svg`。

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Epic 3：明亮手绘羊皮纸云端美术重塑、双端交互与音画沉浸体验 / Story 3.1]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-DaFuWen-2026-12-18/DESIGN.md#Colors / Shapes / Components / Do's and Don'ts]
- [Source: _bmad-output/game-architecture.md#D4 · 地图渲染、SVG 与相机 / 项目目录结构 / 游戏资产命名 / 强制架构依赖边界]
- [Source: _bmad-output/project-context.md#性能与内存规则 / 代码组织与依赖边界 / 绝不能踩的坑与反模式]
- [Source: src/types/ids.ts, src/config/entities.ts, src/config/aiProfiles.ts, src/renderer/BoardRenderer.ts, src/ui/hud/PlayerCrestIcon.tsx]
- [Source: PixiJS v8 SVG & Texture Guides (pixijs.com/8.x/guides/components/assets/svg)]

## Dev Agent Record

### Agent Model Used

Gemini

### Debug Log References

- `pnpm test`：19/19 测试文件、117/117 测试用例全部通过（新增 `tests/assets/svgAssets.test.ts`、`tests/renderer/textureAtlasCache.test.ts`，扩展 `tests/engine/boundaries.test.ts`）。
- `pnpm build`：`tsc --noEmit && vite build` 零错误通过；69 个手绘 SVG 总计 29.25 KB（远低于 NFR6 `≤ 3 MB` 预算）。

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- 交付 69 个统一 `2px` `#3A2B1F` 复古墨线 + `DESIGN.md` 水彩手绘 SVG 资产及 `src/assets/svg/index.ts` 编译期强类型注册表
- 封装 `src/ui/primitives/AtlasIcon.tsx`，重构 `PlayerCrestIcon.tsx` 并将 `<AtlasIcon />` 接入顶栏与四大抽屉
- 交付 `src/renderer/TextureAtlasCache.ts`（`min(dpr, 2)` 离屏 Canvas + `CanvasSource` 预烘培、幂等去重、`dispose()` 显存释放）并接入 `BoardRenderer.ts` 实现节点/棋子/徽标 Sprite 复用

### File List

- `src/assets/svg/*.svg`（69 个手绘矢量 SVG 文件）
- `src/assets/svg/index.ts`
- `src/ui/primitives/AtlasIcon.tsx`
- `src/ui/hud/PlayerCrestIcon.tsx`
- `src/ui/PlayableBoardView.tsx`
- `src/ui/drawers/ItemsDrawer.tsx`
- `src/ui/drawers/EstatesDrawer.tsx`
- `src/ui/drawers/MarketDrawer.tsx`
- `src/ui/drawers/TalentsDrawer.tsx`
- `src/renderer/TextureAtlasCache.ts`
- `src/renderer/BoardRenderer.ts`
- `tests/assets/svgAssets.test.ts`
- `tests/renderer/textureAtlasCache.test.ts`
- `tests/engine/boundaries.test.ts`
