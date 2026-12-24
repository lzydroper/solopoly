# Story 6.1: 好友房间创建/房间码邀请、空位补 AI 与对称规则权威房间服务端接入

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 想和好友联机互坑的玩家,
I want 通过生成房间码或邀请链接召集 2–6 位好友实时开黑（空位自动补 AI）并启用公平的对称联机规则,
so that 我和朋友无需注册账号就能在浏览器随时来一局硬核异形大富翁。

## Acceptance Criteria

1. **多真人席位引擎泛化与 `multiplayer-symmetric` 对称规则闭环**
   - **Given** `src/engine/state.ts`、`src/engine/economy.ts`、`src/engine/progression.ts`、`src/engine/reducer.ts` 与 `src/storage/schemas.ts`
   - **When** 初始化 `ruleProfile: 'multiplayer-symmetric'` 对局（2–6 位总席位：至少 2 位真人或 1 位以上真人配合性格 AI 补足 2–6 人，且最多 6 席）
   - **Then** `createInitialGameState` 支持传入多真人席位配置（`humanSeats` / 兼容旧单机 `humanName` + `aiPlayerIds` 签名），按房主排序创建各自独立 `PlayerId`、`isHuman: true` 与初始节点位置；
   - **And** 全员严格执行对称规则：
     - 初始资源：全员（含补位 AI）一致使用 `config.balance.humanStartingResources`；
     - 黑市限售：`isMarketSellLimited` 对全员生效（`src/engine/economy.ts:520` 已有基础判定，须补齐多真人测试）；
     - 阶段悬赏：在 `GameOptions` 与 `GameState.options` 中新增 `bountiesEnabled?: boolean`（默认单机人类为 `true`；联机 `multiplayer-symmetric` 下由房主统一配置为全员开放 `true` 或全员关闭 `false`），`getActiveBountyId()`（`src/engine/progression.ts:166`）在 `bountiesEnabled === false` 时对全员返回 `null`，在 `bountiesEnabled === true` 且为 `multiplayer-symmetric` 时对全员（含补位 AI）按相同 5 环顺序开放；
     - 高危过路费评估：`evaluateDangerToll(state, nodeId, config, viewerPlayerId)`（`src/engine/economy.ts:347`）不再硬编码 `'human'`，改为按调用方传入的本地视角 `viewerPlayerId`（默认 `'human'` 保持单机兼容）判定敌方领地与现金比例；
     - 终局弹窗鉴权：`executeCommand` 处理 `RESOLVE_VICTORY_PROMPT`（`src/engine/reducer.ts:212`）时，仅允许 `winnerId`（或房主/当前 `activePlayerId` 对应控制者）提交，防止联机对局中败方抢答结案；
   - **And** `GameStateSchema`（`src/storage/schemas.ts`）对新增可选/默认字段保持向后兼容，现有 v1.0 单机存档与单测零回归。

2. **Cloudflare Workers + Durable Objects 权威房间服务端（零规则重写、零新增运行时依赖）**
   - **Given** 仓库根目录 `wrangler.jsonc`（当前托管 Cloudflare Workers Static Assets `solopoly`）、`src/engine/`、`src/ai/`、`src/config/` 与 `zod` `v4.6.7`
   - **When** 部署好友房间 Worker 入口（`workers/worker.ts`）与单房间状态协调器（`workers/RoomDurableObject.ts`）
   - **Then** 直接在原有 `wrangler.jsonc` 上扩展 Worker `main`、`assets.binding: "ASSETS"` 与 Durable Object 绑定（同源挂载 `/api/rooms`、`/api/rooms/:code` 与 `/ws/rooms/:code` WebSocket 升级），保持 `public/_headers` 安全头与零外部 CDN 红线（不引入任何第三方运行时依赖如 `socket.io`、`partykit`）；
   - **And** 服务端直接调用 `createInitialGameState`、`executeCommand`（`src/engine/reducer.ts`）与 `decideAiCommand`（`src/ai/agent.ts`）执行权威状态转移与补位 AI 回合推进（零规则重写），所有入站请求与 WebSocket 指令经 Zod Schema 校验、`actorId === seat.playerId` 鉴权与 `clientSeq` 单调去重后才更新权威 `GameState` 并广播 `DomainEvent[]` + `stateVersion`；
   - **And** 房主可创建私密好友房间并生成 6 位易读大写房间码（剔除易混淆字符 `0/O/1/I`）及同源邀请链接（`?room=CODE`），支持 2–6 席位真人凭房间码或邀请链接加入（无需账号登录），未满席位由房主配置自动补位性格 AI（从 `AI_PROFILE_ORDER` 按序或勾选填充，总人数 `2–6`），房主可统一配置 `victoryMode`、`cashGoal`、`pressureMode` 与 `bountiesEnabled` 后点击开局。

3. **客户端 `WebSocketSessionTransport`、`localPlayerId` 多人视角解耦与 `S01` 好友房间大厅 UI**
   - **Given** `src/runtime/transport.ts`（`GameSessionTransport`）、`src/state/gameStore.ts`、`src/ui/lobby/LobbyView.tsx` 与 `src/ui/PlayableBoardView.tsx`（含全部 HUD/抽屉/渲染器）
   - **When** 玩家在 `S01` 大厅选择「好友联机开黑」创建房间或输入房间码 / 通过 `?room=CODE` 链接入房并开局
   - **Then** 实现 `WebSocketSessionTransport implements GameSessionTransport`（`mode = 'remote'`），连接同源 `/ws/rooms/:code` 并向 `useGameStore` 同步权威快照、增量事件与联机房间状态，前端所有对局操作继续 100% 经 `transport.dispatch(GameCommand)` 派发（不绕过传输层直调 `executeCommand`）；
   - **And** `useGameStore` 新增 `localPlayerId: PlayerId`（单机默认 `'human'`，联机为服务端分配的席位 `PlayerId`）与会话传输切换能力（`solo` 本地 `LocalSessionTransport` ↔ `remote` 远端 `WebSocketSessionTransport`）；`PlayableBoardView.tsx`、`EstatesDrawer.tsx`、`ItemsDrawer.tsx`、`MarketDrawer.tsx`、`TalentsDrawer.tsx`、`DrawerShell.tsx`、`SelectedNodeCard.tsx`、`StampProgressPopover.tsx`、`RivalGlancePopover.tsx`、`NodeTileLayer.ts` 与 `gameStore.ts` 全量将原先硬编码的 `players.human` / `isHuman` 本地视角判断切换为 `localPlayerId`，确保第 2–6 位好友客户端仅控制各自席位、准确显示各自资产/印章/高危红环与播演音效；
   - **And** 2–6 位真人棋子与领地拥有彼此可区分且不与补位 AI 冲突的色盲安全纹章/配色（复用现有 6 套手绘 SVG `crest_*` 资产与色板映射，零原生 Emoji，全按钮热区 `≥ 44×44px`，动态数字 `tabular-nums`，单层互斥弹窗纪律）；
   - **And** 严守设计边界：不包含公开天梯排位、陌生人随机匹配、商业化内购或自由文字聊天室；回合倒计时 UI/超时托管、断线重连令牌恢复与快捷表情留待 Story 6.2 扩展（协议信封预留 `sessionToken` 与 `stateVersion` 字段兼容 6.2）。

4. **自动化测试、架构边界与构建预算零回归验收**
   - **Given** `tests/`、Vitest 套件、`scripts/audit-budget.ts` 与 `pnpm verify`
   - **When** 运行 `pnpm test`、`pnpm build` 与 `pnpm audit:budget`
   - **Then** 新增覆盖以下场景的 Vitest 测试：
     - 多真人 + 补 AI `createInitialGameState`、`multiplayer-symmetric` 初始资源/黑市限售/全员开放或关闭悬赏、`evaluateDangerToll(..., viewerPlayerId)`、多真人 `RESOLVE_VICTORY_PROMPT` 权限；
     - 共享房间协议 Zod Schema 校验与 Durable Object 房态逻辑单元测试（建房、房间码/邀请加入、2–6 席上限拒绝、房主 AI 补位与对称参数变更、非房主禁止开局、开局后拒绝中途插入、`actorId` 冒充拦截与重复 `clientSeq` 幂等拒绝、AI 补位服务端自动推进）；
     - `WebSocketSessionTransport` 模拟客户端入站/出站指令派发、快照同步与错误传播测试，以及多真人席位配色纹章无碰撞测试；
   - **And** `tests/engine/boundaries.test.ts`、`pnpm verify`（`pnpm test && pnpm build`）与 `pnpm audit:budget`（`dist/` 非音频 `≤ 3 MiB`、零 CDN、零 DEV 泄漏）100% 通过。

## Tasks / Subtasks

- [x] Task 1: 泛化纯规则内核多真人支持与 `multiplayer-symmetric` 对称开关（AC: #1）
  - [x] Subtask 1.1: 在 `src/engine/state.ts` 扩展 `GameOptions` 与 `GameState.options`，新增可选 `bountiesEnabled?: boolean`（默认 `ruleProfile === 'solo' ? true : false`，或显式传入）与多真人席位输入 `seats?: readonly { id: PlayerId; name: string; isHuman: boolean }[]`（保留现有 `humanName` + `aiPlayerIds` 单机调用签名 100% 兼容）。更新 `createInitialGameState` 按席位列表构建 `playerOrder`、`players`、`activePlayerId: playerOrder[0]`、`lastSeqByPlayer` 与 `marketSoldThisRoundByPlayer`，确保 `multiplayer-symmetric` 下全员一致获得 `config.balance.humanStartingResources`。
  - [x] Subtask 1.2: 在 `src/engine/progression.ts` 更新 `getActiveBountyId(state, playerId)`：若 `state.options.bountiesEnabled === false` 则对全员返回 `null`；若 `state.options.bountiesEnabled === true` 且 `ruleProfile === 'multiplayer-symmetric'`，则对全员（含补位 AI）开放 5 环悬赏；保持 `solo` 下仅 `player.isHuman` 开放。同步更新 `src/storage/schemas.ts` 中的 `GameStateSchema`（`bountiesEnabled: z.boolean().optional()`）确保旧存档无需强制破坏性迁移。
  - [x] Subtask 1.3: 在 `src/engine/economy.ts` 为 `evaluateDangerToll(state, nodeId, config, viewerPlayerId: PlayerId = 'human')` 增加视角玩家参数，消除对 `'human'` 的硬编码。
  - [x] Subtask 1.4: 在 `src/engine/reducer.ts` 的 `RESOLVE_VICTORY_PROMPT` 权限判定中，针对 `multiplayer-symmetric` 限制仅 `pending.winnerId`（或兼容单机下 `player.isHuman`）可结案，防止敌对真人替胜方选择进入无尽模式或结束对局。

- [x] Task 2: 抽取共享席位视觉配色方案与多真人 UI `localPlayerId` 视角解耦（AC: #1, #3）
  - [x] Subtask 2.1: 在 `src/config/aiProfiles.ts` 与 `src/assets/svg/index.ts` 增加面向多席位的色盲安全纹章/色彩映射辅助函数（如根据 `playerOrder` 与已占 AI 槽位为 2–6 位真人分配互不重叠的既有 6 套 SVG 纹章 `crest_human / crest_crimson / crest_astral / crest_emerald / crest_abyss / crest_azure` 与对应色值，零新增外部图片、零原生 Emoji）。
  - [x] Subtask 2.2: 在 `src/state/gameStore.ts` 引入 `localPlayerId: PlayerId`（单机默认 `'human'`，联机为本地受控席位 ID）及 `transportMode: 'local' | 'remote'` / 注入或切换 `GameSessionTransport` 的受控方法；将 `resolveRunEndFromTransition`、`resolveRunEndFromHydratedState`、`dispatchCommand`、AI 步进触发器（`remote` 模式下禁用本地 AI 定时器，完全由权威服务端推进 AI）、`isPlaybackBusy` 锁定、自动存档（仅 `local` 模式写 `dafuwen:v1:active-run`）与音效/高危提示全部从硬编码 `players.human` / `isHuman` 切换为基于 `localPlayerId` 判定。
  - [x] Subtask 2.3: 更新 `src/renderer/layers/NodeTileLayer.ts` 与 `src/ui/` 下全部强绑定 `'human'` 的组件（`PlayableBoardView.tsx`、`EstatesDrawer.tsx`、`ItemsDrawer.tsx`、`MarketDrawer.tsx`、`TalentsDrawer.tsx`、`DrawerShell.tsx`、`SelectedNodeCard.tsx`、`StampProgressPopover.tsx`、`RivalGlancePopover.tsx`、DEV `DebugDrawer.tsx`），统一改用 `localPlayerId`（或 `viewerPlayerId`）读取本地玩家状态与高危过路费；确保等待其他真人/AI 回合时本地操作按钮处于明确等待态。

- [x] Task 3: 定义联机房间共享协议与 `WebSocketSessionTransport`（AC: #2, #3）
  - [x] Subtask 3.1: 新建 `src/runtime/roomProtocol.ts`（纯净 TypeScript + `zod` v4.6.7，禁止引入 DOM/React/Pixi/Node），定义：
    - 房间配置与对称参数 Schema（`victoryMode`、`cashGoal`、`pressureMode`、`bountiesEnabled`、`aiFillProfiles`、`maxSeats` 2–6）；
    - 房间快照 `RoomLobbySnapshot`（`roomCode`、`phase: 'WAITING' | 'PLAYING' | 'CLOSED'`、`hostSeatId`、席位列表 `seats`、各席位 `seatId / playerId / displayName / isAi / aiProfileId / connected / ready`）；
    - 建房/加入 REST 负载与响应 Schema（含 `playerId`、`sessionToken`、`wsPath`、`invitePath`）；
    - 客户端上行与服务端下行 WebSocket 消息判别联合 Schema（`ROOM_UPDATE_CONFIG`、`ROOM_START_GAME`、`GAME_COMMAND`、`ROOM_SNAPSHOT`、`GAME_SYNC`、`GAME_EVENTS`、`COMMAND_REJECTED`、`ROOM_ERROR`），预留 `stateVersion`、`serverTimeMs` 与 `sessionToken` 供 Story 6.2 倒计时与重连平滑接入。
  - [x] Subtask 3.2: 新建 `src/runtime/webSocketTransport.ts`（并在 `src/runtime/transport.ts` 保持接口一致导出），实现 `WebSocketSessionTransport implements GameSessionTransport`：负责同源 `/ws/rooms/:code` 建连、发送 `GAME_COMMAND`（自动附加 `sessionToken` / `clientSeq`）、接收服务端 `GAME_EVENTS` 与 `GAME_SYNC` 状态快照驱动回调与订阅通知，并在 `dispose()` 时干净关闭 Socket 与清理监听器。

- [x] Task 4: 实现 Cloudflare Workers + Durable Objects 权威房间服务端与 `wrangler.jsonc` 接入（AC: #2）
  - [x] Subtask 4.1: 新建 `workers/RoomDurableObject.ts` 与 `workers/worker.ts`（配套 `workers/tsconfig.json` 供独立类型检查，不污染 `vite build` 客户端 `dist/` 打包产物），在 `wrangler.jsonc` 中增加 `"main": "workers/worker.ts"`、`assets.binding: "ASSETS"` 与 `durable_objects` 绑定及 `migrations` 配置：
    - `POST /api/rooms`：生成 6 位避歧义房间码（`ABCDEFGHJKLMNPQRSTUVWXYZ23456789`），路由至对应 Durable Object 实例初始化房主席位与配置并返回 `{ roomCode, playerId, sessionToken, snapshot }`；
    - `POST /api/rooms/:code/join` & `GET /api/rooms/:code`：校验房间存在且处于 `WAITING` 阶段及剩余空位（总真人+锁定席位上限 `<= 6`），分配新席位 ID 与 `sessionToken`；
    - `GET /ws/rooms/:code`：升级 WebSocket 连接，通过 `sessionToken` 绑定席位与连接身份，禁止未鉴权或伪造 `actorId`。
  - [x] Subtask 4.2: 在 `RoomDurableObject.ts` 内复用 `createInitialGameState`、`executeCommand`（`src/engine/reducer.ts`）与 `decideAiCommand`（`src/ai/agent.ts`）：
    - 房主更新配置（`victoryMode`、`cashGoal`、`pressureMode`、`bountiesEnabled`、AI 补位数量/性格）时校验房主身份与 `2 <= totalPlayers <= 6`；
    - 房主触发开局后，固化席位顺序与 `ruleProfile: 'multiplayer-symmetric'`，将初始权威 `GameState` 持久化到 Durable Object `ctx.storage` 并广播全员；
    - 收到客户端 `GAME_COMMAND` 时执行 Zod 校验、`actorId === seat.playerId` 校验与 `executeCommand`，成功后保存新 `GameState` + 递增 `stateVersion` 并广播 `{ events, stateVersion, stateHash/snapshot }`；
    - 若当前 `activePlayerId`（或挂起 `pendingInteraction` 责任方）为补位 AI，服务端在受控循环上限内连续调用 `decideAiCommand` + `executeCommand` 推进 AI 步并将对应 `DomainEvent[]` 广播给房间全员（保持零规则重写）。
  - [x] Subtask 4.3: 校验 `public/_headers` CSP 与 `scripts/budgetAuditCore.ts` 兼容：确认同源 `/api/*` 与 `/ws/*` 请求满足 `connect-src 'self'`（如需兼容 Safari 同源 `wss:` 可评估 `connect-src 'self' wss:` 并验证 `auditZeroCdn` 与 `boundaries.test.ts` 100% 通过），确认 `workers/` 绝不被导入到 `src/` 导致前端包体积超标或 Workers API 泄漏到浏览器端。

- [x] Task 5: 实现 `S01` 大厅好友开黑建房 / 邀请链接入房 / 等待室 UI（AC: #2, #3）
  - [x] Subtask 5.1: 在 `src/ui/lobby/lobbyModel.ts` 扩展好友房间模型与辅助函数：解析 URL `?room=CODE` 参数、房间码规范化校验（去空格转大写 6 位）、一键生成同源分享邀请链接、AI 补位席位计算（`1–5` 真人时可选补 0–N 个 AI，确保总人数 `2–6`）。
  - [x] Subtask 5.2: 在 `src/ui/lobby/LobbyView.tsx`（及拆分轻量组件如 `src/ui/lobby/FriendRoomPanel.tsx`）新增「好友房间联机」入口页签或互斥面板（不新增账号登录、天梯排位、随机匹配、内购或自由聊天框）：
    - 未入房态：支持输入玩家昵称并「创建好友房间」，或输入 6 位房间码「加入房间」（若携带 `?room=CODE` URL 打开则自动聚焦并预填房间码一键入房）；
    - 等待室态：展示 6 位房间码与一键「复制邀请链接」（支持 Clipboard API 及降级复制提示），实时展示已加入真人席位与拟补位 AI 性格徽章列表（`2–6` 席）；房主可配置补位 AI 数量、胜利模式、`10,000 / 15,000 / 25,000` 现金目标、经济压力档位及「对称阶段悬赏开关（全员开放 / 全员关闭）」，并点击「开启联机航程」同步切入 `PlayableBoardView`；非房主显示只读规则面板与等待提示。

- [x] Task 6: 编写自动化测试并执行全量验证（AC: #4）
  - [x] Subtask 6.1: 新建/扩充测试文件：
    - `tests/engine/multiplayerSymmetric.test.ts`：覆盖 2–6 人混合席位初始化、`multiplayer-symmetric` 初始资源对称、黑市全员限售、悬赏全员开放与统一关闭、`evaluateDangerToll` 多视角判定、`RESOLVE_VICTORY_PROMPT` 权限隔离；
    - `tests/runtime/roomProtocol.test.ts` & `tests/runtime/webSocketTransport.test.ts`：覆盖 Zod 协议校验、Mock WebSocket 收发与 `GameSessionTransport` 状态同步、防伪造与幂等去重；
    - `tests/server/roomDurableObject.test.ts`（使用内存 Mock `DurableObjectState` / WebSocket 对）：覆盖建房、房间码加入、满员拒绝、房主 AI 补位开局、权威命令执行与 AI 补位自动推进；
    - `tests/ui/lobbyModel.test.ts` 增补好友房间 URL `?room=` 解析、房间码规范化、2–6 席 AI 补位计算与多真人席位纹章不碰撞测试。
  - [x] Subtask 6.2: 运行 `pnpm verify`（`pnpm test && pnpm build`）、`pnpm audit:budget` 及 Worker 类型检查（`tsc -p workers/tsconfig.json --noEmit`），确保 100% 通过无警告/红线违例。

## Dev Notes

### 现有代码现状与关键改动约束（已核验）

1. **硬编码 `'human'` 与 `player.isHuman` 的历史假设必须解除**：
   - `src/engine/state.ts:242-347`：`createInitialGameState` 当前固定构造 `playerOrder = ['human', ...aiPlayerIds]`、`const isHuman = playerId === 'human'`、`activePlayerId: 'human'`。扩展多真人席位时，必须保留 `options.humanName + options.aiPlayerIds` 默契兼容（未传 `seats` 时退化为原单机 `'human'` 行为），以免破坏已有全部 `tests/engine/` 与 `tests/ai/` 用例及 `scripts/simulate.ts`。
   - `src/engine/economy.ts:347-377`：`evaluateDangerToll` 硬编码 `runtime.ownerId === 'human'` 与 `state.players.human?.cash`。须新增可选第 4 参数 `viewerPlayerId: PlayerId = 'human'`，并在 `src/renderer/layers/NodeTileLayer.ts:252` 与 `src/ui/hud/SelectedNodeCard.tsx:93` 传入 `localPlayerId`。
   - `src/engine/reducer.ts:212-218`：`RESOLVE_VICTORY_PROMPT` 当前允许任意 `player.isHuman` 结算胜利弹窗；联机模式下必须收紧为仅 `command.actorId === state.pendingInteraction.winnerId`（或当 AI 获胜需要房主确认回看时仅房主/首个真人，推荐仅 `winnerId`，AI 获胜时由权威服务端直接或按主机策略处理），防止其他真人替胜方点击进入无尽模式。
   - **前端全面替换 `players.human` 为 `localPlayerId`**：已核验存在以下直接读取 `gameState.players.human` 或用 `isHuman` 代表"我自己"的位置，Dev 实现时必须逐一检查替换：
     - `src/state/gameStore.ts`（第 83、219、417、428、442、454、551、696、720、802、817、888、932、986 行）
     - `src/ui/PlayableBoardView.tsx`（第 116、118、128、197、319 行）
     - `src/ui/drawers/{EstatesDrawer,ItemsDrawer,MarketDrawer,TalentsDrawer,DrawerShell}.tsx`
     - `src/ui/hud/{SelectedNodeCard,StampProgressPopover,RivalGlancePopover}.tsx`
     - `src/ui/debug/DebugDrawer.tsx`（第 115–126 行）
     - 特别注意：`src/engine/settlement.ts` 与 `src/engine/mystery.ts` 中使用 `player.isHuman` 判断是否弹出交互（`FIRST_DISCOVERY_CHOICE` / `ITEM_OVERFLOW_CHOICE` / `SHIELD_CHOICE`）属于**正确的引擎席位语义**（所有真人席位均应由各自人类玩家交互决策，仅 AI 席位自动决策），**不要**将引擎内部的 `player.isHuman` 改为单机专有，而应保留引擎对所有真人席位的统一交互挂起能力！

2. **单机本地自动存盘与联机状态隔离**：
   - `src/state/gameStore.ts` 在 `transportMode === 'remote'`（好友联机）时，**严禁**将联机战局写入 `dafuwen:v1:active-run`（否则会覆盖玩家本地单机续玩存档或引发跨模式误续玩），且不在客户端运行 `scheduleNextAiStep` 定时器（联机 AI 由 Durable Object 服务端统一决策并下发 `DomainEvent[]`）。
   - `recordSurrenderConclusion` 与图鉴统计：联机局中主动退房/认输不应错误覆盖单机 `active-run`，按设计边界仅做本地安全清理并切回大厅即可；是否计入局外图鉴需保证不因他方播演事件误解锁本地图鉴。

3. **Cloudflare Workers + Durable Objects 与严格 CSP / 打包体积兼容**：
   - 根目录 `wrangler.jsonc` 当前配置了 `"name": "solopoly"`、`"compatibility_date": "2025-12-01"` 与 `"assets": { "directory": "./dist", "not_found_handling": "single-page-application" }`（部署在 Cloudflare Workers Static Assets，详见 `.agents/project-memory/2026-12-25-cloudflare-workers-csp-pixi.md`）。
   - 接入后端时将 `"main": "workers/worker.ts"` 与 `"assets": { "directory": "./dist", "binding": "ASSETS", "not_found_handling": "single-page-application", "run_worker_first": ["/api/*", "/ws/*"] }` 配入 `wrangler.jsonc`，并配置 `durable_objects.bindings`（如 `ROOMS` -> `RoomDurableObject`）与 `migrations`（`new_sqlite_classes` 或 `new_classes`）。
   - **关键护栏**：
     - `public/_headers` 目前锁定 `Content-Security-Policy: default-src 'self'; script-src 'self'; ... connect-src 'self';`。采用同源 `/api/rooms` 与 `/ws/rooms/:code` 时无需任何外部域名。注意部分 Safari 版本对 `connect-src 'self'` 校验 `wss://` 较严格，若调整为 `connect-src 'self' wss:`（不含 `//` 域名），须同时确认 `scripts/budgetAuditCore.ts` 的 `auditZeroCdn()` 与 `tests/engine/boundaries.test.ts` 保持 100% 通过。
     - `src/renderer/BoardRenderer.ts` 必须继续保留 `import 'pixi.js/unsafe-eval';`（严格 CSP 下 PixiJS v8 必需）。
     - **严禁**将 `workers/` 目录放入 `src/` 或被 `src/main.tsx` 导入，防止污染 `dist/` 非音频 3 MiB 包体预算及触发 `tests/engine/boundaries.test.ts` 的浏览器全局变量/跨层依赖扫描；同时**严禁**在 `package.json` `dependencies` 中新增第三方运行时依赖。

4. **Story 6.1 与 Story 6.2 的清晰切分边界**：
   - **本 Story（6.1）交付**：建房/房间码与 `?room=` 邀请链接、2–6 人席位管理、空位性格 AI 补位、全员对称规则配置与开关、Cloudflare Workers + Durable Objects 权威状态转移与 `WebSocketSessionTransport` 基础联机闭环。
   - **留待 Story 6.2 交付（切勿在本 Story 越界实现，但需在 `roomProtocol.ts` 预留字段）**：30–45s 回合倒计时顶栏 UI 与服务端 Alarm 超时托管、断线/关标签页后凭 `sessionToken` 重连恢复中断 `PendingInteraction` 的完整断线恢复流、以及桌游快捷表情/催促提示。

### Project Structure Notes

- **预计新增文件**：
  - `src/runtime/roomProtocol.ts`（客户端与 Workers 共享的 Zod 联机协议与房间快照类型）
  - `src/runtime/webSocketTransport.ts`（`WebSocketSessionTransport implements GameSessionTransport`）
  - `src/ui/lobby/FriendRoomPanel.tsx`（或并入 `LobbyView.tsx` 保持模块清晰，单文件不臃肿）
  - `workers/worker.ts`（Cloudflare Worker HTTP + WebSocket 路由入口，静态资源回退 `env.ASSETS.fetch(request)`）
  - `workers/RoomDurableObject.ts`（单房间权威状态机 + DO Storage + AI 补位自动执行器）
  - `workers/tsconfig.json`（Workers 类型检查配置，隔离 DOM 与 Cloudflare Workers 类型）
  - `tests/engine/multiplayerSymmetric.test.ts`
  - `tests/runtime/roomProtocol.test.ts`
  - `tests/runtime/webSocketTransport.test.ts`
  - `tests/server/roomDurableObject.test.ts`
- **预计修改文件**：
  - `wrangler.jsonc`（接入 `main`、`assets.binding`、`run_worker_first` 与 Durable Objects 绑定）
  - `public/_headers`（如需 `wss:` 兼容时微调 `connect-src` 并保持无外链）
  - `src/engine/state.ts`、`src/engine/progression.ts`、`src/engine/economy.ts`、`src/engine/reducer.ts`
  - `src/storage/schemas.ts`（兼容 `bountiesEnabled`）
  - `src/config/aiProfiles.ts`、`src/assets/svg/index.ts`（多真人席位配色/纹章不碰撞分配）
  - `src/runtime/transport.ts`、`src/state/gameStore.ts`
  - `src/renderer/layers/NodeTileLayer.ts`
  - `src/ui/lobby/lobbyModel.ts`、`src/ui/lobby/LobbyView.tsx`
  - `src/ui/PlayableBoardView.tsx`、`src/ui/drawers/*.tsx`、`src/ui/hud/{SelectedNodeCard,StampProgressPopover,RivalGlancePopover}.tsx`、`src/ui/debug/DebugDrawer.tsx`
  - `tests/ui/lobbyModel.test.ts`

### Project Context Rules

- **绝对单向依赖铁律**：`ui / renderer → state → runtime → ai → engine → config → types`。`src/engine/` 与 `src/ai/` 严禁 import `react`、`pixi.js`、`zustand`、`ui/`、`renderer/`、`storage/`、`audio/` 及任何浏览器/Network API（`WebSocket`、`fetch`、`window`、`localStorage`）；规则层与传输层继续使用 `Result<T, GameError>` 而非 `throw` 表达业务拒绝。
- **确定性 PRNG 与禁止裸 `Math.random()`**：房间随机种子生成可在服务端边缘/建房时生成后注入 `GameOptions.seed`，进入 `src/engine/` 与 `src/ai/` 后一切摇骰、奇遇、黑市漂移必须 100% 消费 `state.rngState`。
- **视觉与 UI 红线**：零原生系统 Emoji（全量复用 `AtlasIcon`）、全端点击热区 `≥ 44×44px`、安全区 `safe-pad-*`、动态数字 `tabular-nums` / `font-numeric-hud` / `font-numeric-badge`、单层互斥弹窗纪律。
- **禁止回归项**：严禁出现天梯排位、陌生人匹配、账号登录、商城内购、自由聊天室、总估值分进度条、强买反制弹窗、快进/倍速按钮、暗箱作弊 AI。

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Epic 6（Post-v1.0）]
- [Source: _bmad-output/planning-artifacts/gdds/gdd-DaFuWen-2026-12-18/gdd.md#Technical Specs & 联机演进前瞻约束]
- [Source: _bmad-output/game-architecture.md#Post-v1.0（E6）好友房间实时联机边界（D8）]
- [Source: _bmad-output/project-context.md]
- [Source: _bmad-output/implementation-artifacts/deferred-work.md]
- [Source: .agents/project-memory/2026-12-25-cloudflare-workers-csp-pixi.md]
- [Source: src/runtime/transport.ts]
- [Source: src/engine/state.ts]
- [Source: src/engine/economy.ts]
- [Source: src/engine/progression.ts]
- [Source: src/engine/reducer.ts]
- [Source: src/state/gameStore.ts]
- [Source: wrangler.jsonc]

## Dev Agent Record

### Agent Model Used

Gemini 2.5 Pro + Antigravity Supervisor

### Debug Log References

- `pnpm verify` (`vitest run` 36 files / 231 tests + `tsc --noEmit` + `vite build`): PASS
- `pnpm audit:budget`: ALL HARD BUDGETS PASSED (1.44 MiB / 3.00 MiB non-audio, 0 external CDN, 0 DEV symbol leaks, 0 architecture violations)
- `npx tsc -p workers/tsconfig.json --noEmit`: PASS

### Completion Notes List

1. 泛化 `src/engine/state.ts`、`src/engine/progression.ts`、`src/engine/economy.ts`、`src/engine/reducer.ts` 与 `src/storage/schemas.ts`，支持 2–6 席位混合真人 + 性格 AI 开局、`multiplayer-symmetric` 全员对等初始资源、黑市全员限售、`bountiesEnabled` 对称悬赏开关、`evaluateDangerToll(..., viewerPlayerId)` 多视角判定与 `RESOLVE_VICTORY_PROMPT` 胜方鉴权，且完全向后兼容 v1.0 单机签名与存档。
2. 在 `src/config/aiProfiles.ts` 与 `src/assets/svg/index.ts` 实现 `resolveSeatVisualSlot` 6 席零碰撞配色与纹章映射，并将 `src/state/gameStore.ts`、`src/runtime/battleTicker.ts`、`src/storage/compendium.ts`、`src/renderer/` 与 `src/ui/` 全部本地视角判断从硬编码 `'human'` 解耦至 `localPlayerId` / `viewerPlayerId`。
3. 新增共享联机协议 `src/runtime/roomProtocol.ts` 与 `WebSocketSessionTransport`（`src/runtime/webSocketTransport.ts`），并在根目录 `wrangler.jsonc`、`workers/worker.ts` 与 `workers/RoomDurableObject.ts` 接入 Cloudflare Workers + Durable Objects 权威房间服务端（零规则重写、零第三方运行时依赖；`public/_headers` 保持严格 `connect-src 'self'` 未放宽通配符）。
4. 在 `src/ui/lobby/lobbyModel.ts`、`src/ui/lobby/FriendRoomPanel.tsx` 与 `src/ui/lobby/LobbyView.tsx` 实现 `S01` 好友房间建房、6 位避歧义房间码、`?room=` 邀请链接入房、2–6 席空位性格 AI 补位及对称规则等待室，并补齐引擎/协议/传输/服务端/大厅全套自动化测试。

### File List

- `wrangler.jsonc`
- `workers/tsconfig.json`
- `workers/worker.ts`
- `workers/RoomDurableObject.ts`
- `src/engine/state.ts`
- `src/engine/progression.ts`
- `src/engine/economy.ts`
- `src/engine/reducer.ts`
- `src/storage/schemas.ts`
- `src/storage/compendium.ts`
- `src/config/aiProfiles.ts`
- `src/assets/svg/index.ts`
- `src/runtime/roomProtocol.ts`
- `src/runtime/webSocketTransport.ts`
- `src/runtime/transport.ts`
- `src/runtime/battleTicker.ts`
- `src/state/gameStore.ts`
- `src/renderer/boardVisualModel.ts`
- `src/renderer/renderDirtyFlags.ts`
- `src/renderer/BoardRenderer.ts`
- `src/renderer/layers/NodeTileLayer.ts`
- `src/renderer/layers/TokenLayer.ts`
- `src/renderer/layers/TopologyOverlayLayer.ts`
- `src/renderer/layers/VfxLayer.ts`
- `src/ui/PlayableBoardView.tsx`
- `src/ui/debug/DebugDrawer.tsx`
- `src/ui/drawers/DrawerShell.tsx`
- `src/ui/drawers/EstatesDrawer.tsx`
- `src/ui/drawers/ItemsDrawer.tsx`
- `src/ui/drawers/MarketDrawer.tsx`
- `src/ui/drawers/TalentsDrawer.tsx`
- `src/ui/hud/PlayerCrestIcon.tsx`
- `src/ui/hud/RivalGlancePopover.tsx`
- `src/ui/hud/SelectedNodeCard.tsx`
- `src/ui/hud/StampProgressPopover.tsx`
- `src/ui/lobby/lobbyModel.ts`
- `src/ui/lobby/FriendRoomPanel.tsx`
- `src/ui/lobby/LobbyView.tsx`
- `tests/engine/multiplayerSymmetric.test.ts`
- `tests/runtime/roomProtocol.test.ts`
- `tests/runtime/webSocketTransport.test.ts`
- `tests/server/roomDurableObject.test.ts`
- `tests/state/remoteSessionStore.test.ts`
- `tests/ui/lobbyModel.test.ts`
- `_bmad-output/implementation-artifacts/sprint-status.yaml`
- `_bmad-output/implementation-artifacts/6-1-friend-room-invite-ai-fill-symmetric-server.md`
