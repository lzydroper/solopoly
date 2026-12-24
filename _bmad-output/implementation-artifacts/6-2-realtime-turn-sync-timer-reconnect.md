# Story 6.2: 实时回合同步、30–45 秒倒计时、超时 AI 托管与断线原位重连

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 联机房间内的玩家,
I want 在顺滑稳定的回合倒计时下与好友实时同步行动，遇人暂离自动托管、遇断网刷新能原位重连不卡局,
so that 整局 30 分钟好友联机既节奏紧凑又绝不因个别成员掉线而崩盘。

## Acceptance Criteria

1. **权威实时回合同步与版本单调性**
   - **Given** 处于 `PLAYING` 阶段的 `RoomDurableObject` 权威好友房间、`WebSocketSessionTransport` 与 `useGameStore`
   - **When** 任意真人玩家在联机对局中提交指令、或多名玩家近同时发送操作与心跳/快照同步
   - **Then** 服务端 `RoomDurableObject` 通过串行队列（`runSerialized`）依次处理全部 HTTP / WebSocket / Alarm 变更；对每条入站 `GAME_COMMAND` 执行 Zod Schema 校验、`actorId === seat.playerId` 鉴权、恒定时间 `sessionToken` 比对与 `clientSeq` 单调幂等去重后调用 `executeCommand(state, command, GAME_CONFIG)`；
   - **And** 变更成功后严格递增 `stateVersion` 并向全员广播 `GAME_EVENTS`（携带 `stateVersion`、`serverTimeMs`、`actorId`、`clientSeq`、`events`、`nextState` 以及当前倒计时元信息 `turnDeadlineMs` / `timerOwnerId` / `isAutopilot`）；
   - **And** 客户端 `WebSocketSessionTransport` 与 `useGameStore` 严格校验 `stateVersion` 单调性：任何 `stateVersion <= currentStateVersion` 的过时 `GAME_EVENTS` 或 `GAME_SYNC` 均被忽略；仅携带在线/托管状态的 presence-only `ROOM_SNAPSHOT(gameState: null)` **绝不**覆盖 `gameState` 或推进 `stateVersion`；客户端维护 `pendingRemoteSeqs` 确保 `nextClientSeq` 跨 RTT 单调递增；各端经 `EventPlaybackController` 按固定节奏播演保持棋盘、经济与 `PendingInteraction` 状态 100% 一致；
   - **And** 未鉴权 `GET /api/rooms/:code` 始终返回 `gameState: null`（绝不泄露 `rngState` 或对局明细）。

2. **30–45 秒可配置回合倒计时与实时时钟校准**
   - **Given** `src/runtime/roomProtocol.ts` 中的 `RoomConfigSchema`、`FriendRoomPanel.tsx` 等待室、`RoomDurableObject` 与 `PlayableBoardView.tsx` 顶栏 HUD
   - **When** 房主配置回合时长并开启联机对局，或回合/挂起交互责任方轮转到任意存活真人玩家
   - **Then** `RoomConfig` 新增 `turnDurationSec`（支持 `30 | 35 | 40 | 45` 秒档位预设，Zod 校验 `30–45` 整数，默认 `40` 秒，并兼容未传该字段的旧配置回退为 `40`）；房主可在等待室调整该档位，非房主以只读徽章查看；
   - **And** 服务端通过统一的责任方解析函数 `resolveTurnResponsibility(state)` 判定当前计时归属人 `timerOwnerId`：当 `state.pendingInteraction !== null` 时取该交互责任方（`VICTORY_PROMPT` 为 `winnerId`，其余 `JUNCTION_CHOICE`、`SHIELD_CHOICE`、`PORTAL_CHOICE`、`MYSTERY_CHOICE`、`BLACK_MARKET_STALL`、`FIRST_DISCOVERY_CHOICE`、`TERRAFORM_CHOICE`、`ROBOT_DUEL`、`ITEM_OVERFLOW_CHOICE`、`DEBT_LIQUIDATION`、`TILE_ACTION`、`LV4_EVOLUTION` 均为 `pending.playerId`）；无挂起交互时取存活的 `state.activePlayerId`；
   - **And** 当 `timerOwnerId` 为真人玩家且对局未进入 `GAME_OVER` 时，服务端记录 `turnDeadlineMs = nowMs + durationMs` 并调度 Durable Object Alarm；每次 `ROOM_SNAPSHOT`、`GAME_SYNC` 与 `GAME_EVENTS` 均携带 `serverTimeMs`、`turnDeadlineMs`、`turnDurationSec` 与 `timerOwnerId`；
   - **And** 客户端计算本地时钟偏移 `serverOffsetMs = serverTimeMs - Date.now()`，在 `PlayableBoardView.tsx` 顶栏以等宽数字（`font-numeric-hud` / `font-numeric-badge` / `tabular-nums`）实时展示剩余秒数与计时归属提示；当本地玩家剩余时间 `≤ 10s` 时切换琥珀色提醒，`≤ 5s` 时切换警示高亮并在每秒跃迁时播放柔和音效提示（严格遵循静音开关与 `prefers-reduced-motion` / `reducedMotionOverride`，减少动态模式下禁止高频闪烁动画）。

3. **超时自动 AI 托管、断线加速推进与手动恢复机制**
   - **Given** 真人玩家回合或挂起交互的 `turnDeadlineMs` 到期触发 `RoomDurableObject.alarm()`
   - **When** 该真人玩家未在倒计时结束前提交合法操作，或玩家处于断线/连续托管状态
   - **Then** 服务端在 `alarm()` 内确认 `nowMs >= turnDeadlineMs` 且当前 `timerOwnerId` 仍为该真人后，将其席位标记为 `autopilot = true`（递增连续超时计数），并自动为其执行当前步：
     - 优先调用 `decideAiCommand(state, actorId, GAME_CONFIG)` 决策合法 `GameCommand`（天然覆盖全部 13 种 `PendingInteraction`、`PRE_ROLL_ACTION` 与 `POST_ROLL_ACTION`）；
     - 若 `decideAiCommand` 返回 `null` 或 `executeCommand` 拒绝，则按当前阶段执行确定性安全兜底（如 `PRE_ROLL_ACTION` 兜底 `ROLL_DICE`、`POST_ROLL_ACTION` 兜底 `END_TURN`、`VICTORY_PROMPT` 兜底 `{ type: 'RESOLVE_VICTORY_PROMPT', enterEndless: false }`、`TILE_ACTION` 兜底 `SKIP_TILE_ACTION`、`ROBOT_DUEL` 兜底 `RESOLVE_ROBOT_DUEL`、`JUNCTION_CHOICE` 兜底首个合法选项等），确保任何状态下绝不卡局；
     - 推进后递增 `stateVersion`、持久化并向全员广播 `GAME_EVENTS`（携带 `isAutopilot: true`）与最新 `ROOM_SNAPSHOT`（含 `seats[].autopilot`），随后若轮到补位 AI 则继续衔接 `runAiFillTurnsIfNeeded()`；
   - **And** 支持「断线 / 连续托管短宽限加速」：当轮到已标记 `autopilot === true` 或 `connected === false` 的真人玩家时，服务端按短宽限（如 `3,000ms`，而非再次空等 40 秒）调度 Alarm 自动推进托管；同一回合托管推进中若连续产生子交互（如掷骰后遇岔路/结算），按同样短宽限或步数预算顺滑完成该回合；
   - **And** 托管恢复：当处于 `autopilot === true` 的玩家重新提交任意合法手动 `GAME_COMMAND` 或点击 HUD「恢复手动控制」发送 `ROOM_RESUME_MANUAL` 时，服务端立即清除其 `autopilot` 标记与超时计数，若当前正轮到该玩家则刷新为完整 `turnDurationSec` 倒计时并广播最新快照；
   - **And** 防 Alarm 空转死循环：严格保留单次调用步数上限（`maxAiStepsPerInvocation` / `MAX_AI_STEPS_PER_AI_TURN`）；对局进入 `GAME_OVER` 或房间 `CLOSED` 时清除挂起计时并停止调度；2 人局对手在 `DEBT_LIQUIDATION` 期间投降/离开的债权豁免规则（`forfeitPlayerInState`）保持零回归。

4. **断线检测、独立会话持久化与原位重连恢复**
   - **Given** 联机中的客户端浏览器、`src/storage/persistence.ts`（或专用 `src/runtime/remoteSessionStorage.ts`）、`WebSocketSessionTransport` 与 `RoomDurableObject`
   - **When** 发生网络瞬断、页面刷新或关闭标签页后重新打开
   - **Then** 客户端建立联机房间会话后，将紧凑重连凭证 `{ roomCode, seatId, playerId, sessionToken, displayName, savedAtMs }` 写入独立联机凭证键（优先 `sessionStorage` + 同源 `localStorage` 专用键 `dafuwen:v1:remote-session`，**严禁**写入、读取或覆盖单机三键中的 `dafuwen:v1:active-run`）；主动退房、主动认输、对局结案或服务端返回 `401/404`（房间不存在/已关闭/令牌失效）时立即清理该凭证；
   - **And** 网络瞬断时，`WebSocketSessionTransport` 自动进入 `reconnecting` 状态并执行指数退避重连（基础间隔 `500ms`，倍增至上限 `8,000ms` 并附轻量确定性/可注入抖动，达到最大重试次数如 `6` 次后进入可手动点击重试的 `closed` 态）；`PlayableBoardView.tsx` 在顶栏下方展示温和非阻断重连提示条（含当前重连次数、手动「立即重连」按钮与「返回大厅」按钮，不遮挡棋盘）；
   - **And** 刷新页面或重开标签页回到 `LobbyView` 时，大厅自动检测本地未过期的 `dafuwen:v1:remote-session` 凭证（若 URL 携带 `?room=CODE` 且与本地凭证房间码匹配则优先走原位重连而非重复建席）：提供显眼的「重连进行中的好友房间（房间码）」入口卡片，点击后直接以原 `sessionToken` 校验重连（经 `/ws/rooms/:code?token=...` 或轻量认证探针 `POST /api/rooms/:code/reconnect`）；
   - **And** 重连握手成功后，服务端立即下发最新 `ROOM_SNAPSHOT` 与权威 `GAME_SYNC`（含完整 `GameState`、全部挂起 `PendingInteraction` 如 `DEBT_LIQUIDATION`、`JUNCTION_CHOICE`、`VICTORY_PROMPT`、`stateVersion`、`turnDeadlineMs`、`timerOwnerId` 与席位在线/托管态），客户端立即原位恢复棋盘与对应单层互斥弹窗继续操作；
   - **And** 服务端精准维护 `seats[].connected` 在线状态（闭环 `6.1-D1`：`closeSocketsForSeat()` 返回或传入待关闭 socket 集合，使 `getConnectedSeats()` 排除 pending-close 连接，避免 Cloudflare DO Hibernation 下误报仍在线）；等待室与局内 `RivalGlancePopover.tsx` 清晰展示各真人席位的「在线 / 离线 / 托管中」徽章。

5. **轻量预设桌游快捷表情 / 催促提示（严守无自由聊天边界）**
   - **Given** 联机对局中的 `PlayableBoardView.tsx`、`src/runtime/roomProtocol.ts` 与 `RoomDurableObject.ts`
   - **When** 玩家在联机局内点击快捷表情触发钮并选择预设桌游短语
   - **Then** 仅支持固定枚举预设（6 条：`hurry_up`「该你掷骰啦」、`nice_move`「好棋！」、`watch_out`「小心过路费」、`bridge_oops`「桥断啦！」、`gg`「承让承让」、`brb`「稍等一下」），每条绑定既有手绘 `AtlasIcon`（零原生系统 Emoji、**严禁**任何 `<input>`/`<textarea>` 自由文本输入框）；
   - **And** 客户端发送 `ROOM_EMOTE` 上行消息，服务端经 Zod 枚举白名单校验与单席位冷却节流（`4,000ms`/次，超频静默拒绝或返回轻量 `EMOTE_COOLDOWN` 提示）后广播 `ROOM_EMOTE_BROADCAST`（携带 `seatId`、`playerId`、`displayName`、`emoteId`、`serverTimeMs`）；
   - **And** 客户端在顶栏下方通知纵列或玩家状态旁以轻量非侵入气泡展示约 `3.5s` 后自动淡出（绝不覆盖/打断单层互斥弹窗或 `PendingInteraction`），且在系统设置中支持「隐藏联机快捷表情」开关及静音联动；全量严守无天梯、无陌生人匹配、无内购、无自由文字聊天室边界。

6. **自动化测试、6.1 遗留项闭环与硬预算零回归**
   - **Given** `_bmad-output/implementation-artifacts/deferred-work.md` 中的 `6.1-D1` ~ `6.1-D5`、Vitest 套件与构建预算脚本
   - **When** 完成 Story 6.2 实现并运行全量验证命令
   - **Then** 显式闭环全部 5 项 6.1 遗留项：
     - `6.1-D1`：`RoomDurableObject` 排除 pending-close sockets 且将 `runAiFillTurnsIfNeeded()` 中的逐微步 `saveRecord()` 优化为循环末批量单次持久化（异常中断前亦确保已生效状态落盘）；
     - `6.1-D2`：`src/runtime/roomProtocol.ts` 对齐 Unicode 码点长度校验与 `normalizeRoomDisplayName`、为 `_AssertGameCommandSchemaAligns` 增加双向可赋值编译期断言、为 `RESOLVE_DEBT` 节点数组（`.max(72)`）与 `clientSeq`（`.max(Number.MAX_SAFE_INTEGER)`）加上界；
     - `6.1-D3`：`workers/worker.ts` 与 `RoomDurableObject` 补齐 HTTP 请求体字节上限（`16 KiB`）、`WAITING` 房间 TTL 自动清理（默认 `30` 分钟无活跃经 Alarm 置为 `CLOSED`）与恒定时间 `timingSafeEqual` 令牌比对；
     - `6.1-D4`：`FriendRoomPanel.tsx` 支持 `?room=CODE` 自动聚焦并在离开房间后用 `history.replaceState` 清理 URL `?room=` 查询参数、`TalentsDrawer.tsx` 在 `bountiesEnabled === false` 时清晰展示「本房已关闭对称悬赏」、等待室按钮组间距由 `gap-1.5` 统一提升至 `gap-2`（8px）；
     - `6.1-D5`：`src/state/gameStore.ts` 与 `src/ui/PlayableBoardView.tsx` 对齐联机局图鉴/生涯统计口径、主动认输/退房文案一致性，以及 `VICTORY_PROMPT` 期间胜者主动退房时对手端的结案提示文案；
   - **And** 新增并跑通覆盖以下场景的 Vitest 测试：协议新字段与 Unicode/边界校验、WebSocket 指数退避重连与手动重连、DO Alarm 多路复用（回合倒计时超时托管、托管后手动指令恢复、断线短宽限加速、多 AI 接续、WAITING 房间 TTL 清理）、断线含 `DEBT_LIQUIDATION`/`JUNCTION_CHOICE`/`VICTORY_PROMPT` 原位恢复、并发序列化与 `stateVersion` 单调性、快捷表情节流与安全边界（恒定时间 token 校验、16 KiB 请求体超限拒绝）；
   - **And** `pnpm verify`（`pnpm test && pnpm build`）、`pnpm audit:budget`（`dist/` 非音频 `≤ 3 MiB`、零 CDN、零 DEV 泄漏）与 `npx tsc -p workers/tsconfig.json --noEmit` 100% 通过，`public/_headers` 维持严格 `connect-src 'self'`，零新增第三方运行时依赖。

## Tasks / Subtasks

- [x] Task 1: 扩展共享联机协议 `src/runtime/roomProtocol.ts` 并闭环 `6.1-D2`（AC: #1, #2, #3, #5, #6）
  - [x] Subtask 1.1: 在 `src/runtime/roomProtocol.ts` 定义回合倒计时常量与 Schema：`TURN_DURATION_PRESETS = [30, 35, 40, 45] as const`、`MIN_TURN_DURATION_SEC = 30`、`MAX_TURN_DURATION_SEC = 45`、`DEFAULT_TURN_DURATION_SEC = 40`；在 `RoomConfigSchema` 新增 `turnDurationSec: z.number().int().min(30).max(45).default(40)` 并更新 `DEFAULT_ROOM_CONFIG`。
  - [x] Subtask 1.2: 扩展 `RoomSeatSchema` 新增 `autopilot: z.boolean().default(false)`；扩展 `RoomLobbySnapshotSchema`、`GAME_SYNC` 与 `GAME_EVENTS` 新增同步计时字段 `turnDeadlineMs: z.number().int().min(0).nullable().optional()`、`timerOwnerId: z.string().min(1).nullable().optional()`、`turnDurationSec: z.number().int().min(30).max(45).optional()`；在 `GAME_EVENTS` 新增 `isAutopilot: z.boolean().optional()`。
  - [x] Subtask 1.3: 定义轻量预设快捷表情枚举 `ROOM_EMOTE_IDS = ['hurry_up', 'nice_move', 'watch_out', 'bridge_oops', 'gg', 'brb'] as const` 与元数据映射（固定文案 + 既有 `AtlasIconId`）；在 `ClientWsMessageSchema` 新增 `ROOM_RESUME_MANUAL` 与 `ROOM_EMOTE`，在 `ServerWsMessageSchema` 新增 `ROOM_EMOTE_BROADCAST`；定义 `ReconnectRoomRequestSchema`（`{ sessionToken: string }`）用于刷新页重连校验。
  - [x] Subtask 1.4: 闭环 `6.1-D2`：为 `displayName` 增加按 Unicode 码点计数校验（`Array.from(v).length <= MAX_ROOM_DISPLAY_NAME_LENGTH`）与 `normalizeRoomDisplayName` 严格对齐；将 `_AssertGameCommandSchemaAligns` 升级为双向可赋值编译期断言（`GameCommand` ↔ `z.infer<typeof GameCommandSchema>`）；为 `CommandBaseShape.clientSeq` 增加 `.max(Number.MAX_SAFE_INTEGER)` 上界，为 `RESOLVE_DEBT` 的 `mortgageNodeIds` 与 `sellNodeIds` 增加 `.max(72)` 上界。

- [x] Task 2: 强化 `workers/worker.ts` 与 `workers/RoomDurableObject.ts` 权威倒计时、超时托管、重连与安全边界（AC: #1, #2, #3, #4, #5, #6）
  - [x] Subtask 2.1: 在 `workers/worker.ts` 闭环 `6.1-D3` 并接入重连接口：
    - 为 `POST /api/rooms`、`POST /api/rooms/:code/join` 与新增 `POST /api/rooms/:code/reconnect` 统一实施请求体字节上限守卫（`MAX_HTTP_BODY_BYTES = 16 * 1024`，超限返回 `413 PAYLOAD_TOO_LARGE`）；
    - 新增 `POST /api/rooms/:code/reconnect` 路由转发至 DO `/internal/reconnect`（用于刷新页面后凭原房间码 + `sessionToken` 校验席位仍有效并获取最新权威 `RoomJoinResult` 快照，绝不暴露给未鉴权 `GET /api/rooms/:code`）。
  - [x] Subtask 2.2: 在 `workers/RoomDurableObject.ts` 实现恒定时间令牌比对 `constantTimeEqual(a, b)`（避免逐字符提前返回泄漏），应用于 WebSocket 握手鉴权、消息级 `sessionToken` 校验与 `/internal/reconnect`。
  - [x] Subtask 2.3: 实现统一责任方解析 `resolveTurnResponsibility(state: GameState)` 与多路复用 Alarm 调度器 `syncTurnTimerAndAlarm()`：
    - 在 `PersistedRoomRecord` 新增 `turnDeadlineMs: number | null`、`timerOwnerId: PlayerId | null`、`waitingExpiresAtMs: number | null`、`lastActivityMs: number`，在 `HumanSeatRecord` 新增 `autopilot: boolean`、`consecutiveTimeouts: number`、`lastEmoteAtMs: number`；
    - 建房时设置 `waitingExpiresAtMs = nowMs + WAITING_ROOM_TTL_MS`（`30 * 60 * 1000`）并调度 Alarm；`alarm()` 统一按优先级处理：① `WAITING` 超时自动关闭（`phase = 'CLOSED'` 并广播/关连接）；② 若当前责任方为补位 AI 则执行 `runAiFillTurnsIfNeeded()`；③ 若当前责任方为真人且 `turnDeadlineMs !== null && nowMs >= turnDeadlineMs` 则执行超时托管 `executeAutopilotStep()`；最后统一重新计算下一次最早 Alarm 时间（AI 50ms 续跑 / 真人 `turnDeadlineMs` / WAITING TTL）。
  - [x] Subtask 2.4: 实现超时 AI 托管与安全兜底 `executeAutopilotStep(actorId)` 及恢复逻辑：
    - 调用 `decideAiCommand(state, actorId, GAME_CONFIG)`，若返回空或 `executeCommand` 失败则按 `pendingInteraction` / `phase` 走确定性兜底指令（确保绝不卡局）；
    - 标记该席位 `autopilot = true`、`consecutiveTimeouts += 1`；当轮到已 `autopilot` 或 `connected === false` 的真人时采用短宽限（`AUTOPILOT_GRACE_MS = 3000`）；
    - 当该席位提交合法手动 `GAME_COMMAND` 或发送 `ROOM_RESUME_MANUAL` 时，立即重置 `autopilot = false`、`consecutiveTimeouts = 0` 并刷新正常 `turnDurationSec` 倒计时；
    - 闭环 `6.1-D1`：改造 `closeSocketsForSeat()` 返回被关闭的 `Set<WorkerWebSocketLike>` 并结合 `closingSockets` 传入 `getConnectedSeats(excludeSockets)` 精准排除；将 `runAiFillTurnsIfNeeded()` 中的逐微步 `saveRecord()` 改为 `try/finally` 批次结束后单次持久化并在持久化后统一广播。
  - [x] Subtask 2.5: 处理 `ROOM_EMOTE` 上行消息：校验房间处于 `PLAYING`、校验 `emoteId` 在白名单内、校验 `nowMs - seat.lastEmoteAtMs >= EMOTE_COOLDOWN_MS`（`4000ms`），通过后更新 `lastEmoteAtMs` 并广播 `ROOM_EMOTE_BROADCAST`；保持 `forfeitPlayerInState` 2 人局 `DEBT_LIQUIDATION` 债权豁免零回归。

- [x] Task 3: 升级 `WebSocketSessionTransport` 指数退避重连与本地联机凭证存储隔离（AC: #1, #2, #4, #5）
  - [x] Subtask 3.1: 在 `src/config/constants.ts` 新增 `STORAGE_KEYS.REMOTE_SESSION = 'dafuwen:v1:remote-session'`（与 `ACTIVE_RUN` / `META_COMPENDIUM` / `SETTINGS` 物理隔离），并新建轻量模块 `src/runtime/remoteSessionStorage.ts`（封装 Zod 校验的读/写/清接口，优先 `sessionStorage` 并同步受 TTL 约束的 `localStorage` 副本以支持关闭标签页重开恢复，异常时安全静默降级，严禁触碰 `dafuwen:v1:active-run`）。
  - [x] Subtask 3.2: 扩展 `src/runtime/webSocketTransport.ts`：
    - `WebSocketConnectionStatus` 新增 `'reconnecting'`；
    - 当非主动 `dispose()` 触发 `close`/`error`（且关闭码非永久拒绝如 `4001/4004/1000 leave`）时，启动可注入调度器的指数退避重连（`500ms → 1000ms → 2000ms → 4000ms → 8000ms`，最多 6 次，暴露 `reconnectNow()` 手动立即重连方法与 `onReconnectAttempt(attempt, maxAttempts)` 回调）；
    - 新增 `resumeManualControl()`（发送 `ROOM_RESUME_MANUAL`）与 `sendEmote(emoteId)`（发送 `ROOM_EMOTE`）；扩展回调透传 `turnDeadlineMs`、`timerOwnerId`、`turnDurationSec`、`isAutopilot` 与 `onEmoteBroadcast`。

- [x] Task 4: 更新 `src/state/gameStore.ts` 同步计时偏移、重连生命周期、托管状态与 `6.1-D5`（AC: #1, #2, #3, #4, #5, #6）
  - [x] Subtask 4.1: 扩展 `RemoteRoomSessionState` 新增：`turnDeadlineMs: number | null`、`turnDurationSec: number`、`timerOwnerId: PlayerId | null`、`serverOffsetMs: number`、`reconnectAttempt: number`、`maxReconnectAttempts: number`、`activeEmote: { id: string; playerId: PlayerId; displayName: string; emoteId: RoomEmoteId; receivedAtMs: number } | null`。
  - [x] Subtask 4.2: 在 `connectRemoteRoom` 接入凭证持久化（写入 `remoteSessionStorage`）、时钟偏移更新（每次收到带 `serverTimeMs` 消息更新 `serverOffsetMs = serverTimeMs - Date.now()`）、托管与倒计时状态同步、以及 `ROOM_EMOTE_BROADCAST` 消费；新增 `reconnectRemoteRoomNow()`、`resumeRemoteManualControl()`、`sendRemoteEmote(emoteId)` 与 `clearActiveRemoteEmote()` 动作。
  - [x] Subtask 4.3: 闭环 `6.1-D5`：确保联机局主动退出/认输/收到 `401/404` 房间关闭时自动清理 `remoteSessionStorage`；复核联机局图鉴与生涯统计写入边界（不把其他玩家操作误记为本地解锁，明确联机认输与本地单机认输的文案区分）；细化 `VICTORY_PROMPT` 期间胜者主动退房时对手端 `resolveRunEndFromTransition` / `resolveRunEndFromHydratedState` 的结算提示文案。

- [x] Task 5: 升级局内 HUD 倒计时/重连/托管/快捷表情 UI 与大厅体验闭环 `6.1-D4`（AC: #2, #3, #4, #5, #6）
  - [x] Subtask 5.1: 在 `src/ui/lobby/FriendRoomPanel.tsx` 与 `src/ui/lobby/LobbyView.tsx` 实现：
    - 等待室新增「每回合倒计时」档位选择器（`30s / 35s / 40s / 45s`，按钮间距统一 `gap-2` ≥ 8px，热区 `≥ 44×44px`）；
    - 未入房态检测本地 `remoteSessionStorage` 有效凭证：若存在进行中/等待中房间凭证，置顶展示「重连进行中的好友房间（房间码）」卡片（支持「原位重连」调 `POST /api/rooms/:code/reconnect` + `connectRemoteRoom`，或「放弃凭证」清除）；若 URL 含 `?room=CODE` 且匹配本地凭证房间码，直接提示原位重连；
    - 闭环 `6.1-D4`：`?room=CODE` 进入大厅时自动聚焦入房输入框或加入按钮；离开联机房间返回大厅时若 URL 存在 `?room=` 则用 `window.history.replaceState` 清理 query 参数；将等待室全部选项按钮组间距从 `gap-1.5` 调整为 `gap-2`。
  - [x] Subtask 5.2: 在 `src/ui/PlayableBoardView.tsx`（及抽离 `src/ui/hud/RemoteTurnTimerBadge.tsx`、`src/ui/hud/RemoteEmoteBar.tsx`）实现：
    - 顶栏联机回合倒计时胶囊：基于 `turnDeadlineMs` 与 `serverOffsetMs` 每 `250ms` 刷新显示 `tabular-nums` 剩余秒数，标注当前计时归属人；`≤ 10s` 琥珀预警、`≤ 5s` 警示态并在每秒递减时触发柔和音效（遵守静音与减少动态模式）；
    - 当本地玩家处于 `autopilot === true` 时，在通知纵列展示非阻断「当前已由 AI 托管」提示条与「恢复手动控制」按钮（热区 `≥ 44×44px`）；
    - 当 `connectionStatus === 'reconnecting'` 或断开时，升级 `remoteAlertMessage` 为温和非阻断重连状态条（展示重连进度 +「立即重试」+「返回大厅」）；
    - 联机局顶栏轻量快捷表情弹出选择器（6 枚手绘 `AtlasIcon` + 固定短语，并入 `uiStore.activePopover` 单层互斥管理，冷却倒计时禁用态，零 `<input>` 聊天框）与非侵入气泡展示（`3.5s` 自动消失，系统设置中新增「隐藏联机快捷表情」开关持久化至 `dafuwen:v1:settings`）。
  - [x] Subtask 5.3: 在 `src/ui/hud/RivalGlancePopover.tsx` 为联机真人席位补充「离线 / 托管中」状态微标；在 `src/ui/drawers/TalentsDrawer.tsx` 闭环 `6.1-D4`：当 `gameState.options.bountiesEnabled === false` 时，在 5 环悬赏子页签明确展示「本房已关闭对称悬赏」空态说明。

- [x] Task 6: 编写全量自动化测试与硬预算/类型零回归验证（AC: #6）
  - [x] Subtask 6.1: 扩充/新建 Vitest 测试套件：
    - `tests/runtime/roomProtocol.test.ts`：覆盖 `turnDurationSec` 30–45 校验与默认回退、Unicode 码点昵称边界（含非 BMP 字符）、`RESOLVE_DEBT` 数组上限与 `clientSeq` 上界、`ROOM_EMOTE` 白名单校验与新消息 Schema；
    - `tests/runtime/webSocketTransport.test.ts`：覆盖指数退避重连调度、重连成功后退避重置、永久关闭码不重连、`reconnectNow()` 与 `sendEmote()` / `resumeManualControl()`；
    - `tests/runtime/remoteSessionStorage.test.ts`：覆盖独立键读写/TTL 过期/多标签页孤立清理，并断言绝对不读写 `dafuwen:v1:active-run`；
    - `tests/server/roomDurableObject.test.ts`：覆盖 DO Alarm 倒计时到期自动 AI 托管（含 `DEBT_LIQUIDATION` / `JUNCTION_CHOICE` / `VICTORY_PROMPT` 挂起态）、托管后手动指令/恢复按钮解除托管与防刷倒计时守卫、断线短宽限加速、多 AI 批量持久化（验证 storage `putCount` = 1）、`closeSocketsForSeat()` + `closingSockets` 精确下线广播、`/internal/reconnect` 原位恢复与 `GAME_OVER` 404 拒绝、`WAITING` 房间 TTL 清理、恒定时间令牌拒绝、16 KiB 请求体超限 `413`、快捷表情 4s 冷却节流与 2 人局债务期退房债权豁免零回归；
    - `tests/state/remoteSessionStore.test.ts`：覆盖 `serverOffsetMs` 时钟偏移校准、presence-only `ROOM_SNAPSHOT` 不推进 `stateVersion`、断线重连后含 `PendingInteraction` 状态恢复、`VICTORY_PROMPT` 胜者退房对手端文案与联机图鉴隔离。
  - [x] Subtask 6.2: 执行全量验证：`pnpm verify`、`pnpm audit:budget` 与 `npx tsc -p workers/tsconfig.json --noEmit`，确认全部 100% 通过、零新增第三方运行时依赖且 `public/_headers` 维持 `connect-src 'self'`。

### Review Findings

- [x] [Review][Patch] `ROOM_RESUME_MANUAL` 与 `handleWebSocketUpgrade` 允许无限重置回合倒计时 [workers/RoomDurableObject.ts:868-874, 1200-1218]
- [x] [Review][Patch] `runAiFillTurnsIfNeeded()` 在 DO `saveRecord()` 持久化前先广播 `GAME_EVENTS`，存储异常时存在状态版本分裂脑风险 [workers/RoomDurableObject.ts:1475-1518]
- [x] [Review][Patch] `RemoteEmoteControls` 使用局部 state 绕过 `uiStore.activePopover`，破坏单层互斥 UI 纪律且点击外部/Esc 无法关闭 [src/ui/hud/RemoteEmoteBar.tsx:23, 60-112]
- [x] [Review][Patch] 指数退避重连与 `EMOTE_COOLDOWN` 触发 `danger` Toast 刷屏/红色持久警报条，且重连期间 `openSocket`→`handleError` 存在 `error` 闪烁态 [src/ui/PlayableBoardView.tsx:268-290, src/runtime/webSocketTransport.ts:241-247]
- [x] [Review][Patch] 等待室离开 `?room=CODE` 房间后 `FriendRoomPanel` 因旧 `initialInviteCode` 再次回填房间码并抢夺焦点 [src/ui/lobby/FriendRoomPanel.tsx:76-83, 432-437]
- [x] [Review][Patch] `loadRemoteSession()` 遇到过期 `sessionStorage` 凭证时直接清空 `localStorage`，多标签页场景会误删有效新会话 [src/runtime/remoteSessionStorage.ts:108-131]
- [x] [Review][Patch] `handleReconnectRoom` 对已 `GAME_OVER` 房间仍返回 `200 OK` 并允许重连写入凭证 [workers/RoomDurableObject.ts:801-827]
- [x] [Review][Patch] Story 6.2 任务勾选与 Dev Agent Record 未更新，且 AC #6 缺少 `PendingInteraction` 超时托管、断线 3s 短宽限、AI 批量持久化写次数与 Hibernation 下线广播测试 [tests/server/roomDurableObject.test.ts:1007-1171, _bmad-output/implementation-artifacts/6-2-realtime-turn-sync-timer-reconnect.md:72-125]
- [x] [Review][Defer] `GAME_OVER` 结案房间在 DO storage 中的延迟归档/清理 TTL [workers/RoomDurableObject.ts:550-559] — deferred, pre-existing

## Dev Notes

### 关键架构与算法设计（已核验代码库）

1. **统一责任方解析 `resolveTurnResponsibility(state: GameState)`**
   - 现有 `workers/RoomDurableObject.ts:817-827` 的 `resolveAiActorId` 仅检查 `VICTORY_PROMPT` 和 `activePlayerId`。在 Story 6.2 中，真人回合倒计时与超时托管必须覆盖全部 13 种 `PendingInteraction`（定义见 `src/engine/state.ts:71-154`）：
     ```ts
     function resolveTurnResponsibility(state: GameState): {
       readonly actorId: PlayerId;
       readonly isHuman: boolean;
     } | null {
       if (state.phase === 'GAME_OVER') return null;
       const pending = state.pendingInteraction;
       const actorId =
         pending === null
           ? state.activePlayerId
           : pending.kind === 'VICTORY_PROMPT'
             ? pending.winnerId
             : pending.playerId;
       const player = state.players[actorId];
       if (!player || (player.bankrupt && pending === null)) return null;
       return { actorId: player.id, isHuman: player.isHuman };
     }
     ```
   - 注意：`resolveAiActorId(state)` 可直接复用 `resolveTurnResponsibility(state)`，当 `!resp.isHuman` 时返回 `resp.actorId`，消除两套逻辑分叉。

2. **Cloudflare Durable Object `alarm()` 多路复用调度**
   - Cloudflare DO 每个实例同一时刻仅维护**单一** Alarm 时间戳（`ctx.storage.setAlarm(scheduledTime)`）。
   - 因此 `RoomDurableObject` 必须通过单一调度函数 `scheduleNextAlarm()` 计算下一个最早到期时间：
     - **情况 A（`phase === 'WAITING'`）**：调度至 `record.waitingExpiresAtMs`（默认 `createdAtMs + 30 * 60 * 1000`，每次有新成员加入/改配置时刷新 `lastActivityMs` 与 `waitingExpiresAtMs`）。
     - **情况 B（`phase === 'PLAYING'` 且 `resolveTurnResponsibility(gameState)` 为 AI）**：保留既有 50ms 续跑机制（`nowMs + 50`），防止单次调用步数超限。
     - **情况 C（`phase === 'PLAYING'` 且 `resolveTurnResponsibility(gameState)` 为真人）**：
       - 若责任方发生变化、或刚开局、或托管解除：计算 `durationMs = (seat.autopilot || !seat.connected) ? AUTOPILOT_GRACE_MS (3000) : record.config.turnDurationSec * 1000`，设置 `record.turnDeadlineMs = nowMs + durationMs`、`record.timerOwnerId = actorId`；
       - 调度 `ctx.storage.setAlarm(record.turnDeadlineMs)`。
     - **情况 D（`phase === 'CLOSED'` 或 `gameState.phase === 'GAME_OVER'`）**：清空 `turnDeadlineMs = null`、`timerOwnerId = null`，不再调度新 Alarm（如 `ctx.storage.deleteAlarm` 可用则显式清除）。
   - `alarm()` 入口仍包裹在 `this.runSerialized(async () => { await this.ensureLoaded(); ... })` 中，避免与并发 WS 消息产生竞态。

3. **超时 AI 托管与安全兜底策略**
   - `src/ai/agent.ts:250-485` 的 `decideAiCommand(state, actorId, config)` 已完整支持全部 13 种 `PendingInteraction`、`PRE_ROLL_ACTION` 与 `POST_ROLL_ACTION`（且不依赖 `player.isHuman === false`，可直接对真人 `actorId` 调用，请实现前再次确认 `decideAiCommand` 头部守卫是否检查 `!player.isHuman`——若检查了 `isHuman`，须增加可选参数或允许托管模式调用，切勿破坏单机 AI 测试）。
   - 若因极端边缘态导致 `decideAiCommand` 返回 `null` 或 `executeCommand` 返回 `err`，必须按 `state.pendingInteraction?.kind` / `state.phase` 提供确定性兜底指令（例如 `VICTORY_PROMPT` → `RESOLVE_VICTORY_PROMPT(enterEndless: false)`、`DEBT_LIQUIDATION` → 自动清算或 `declareBankrupt: true`、`PRE_ROLL_ACTION` → `ROLL_DICE`、`POST_ROLL_ACTION` → `END_TURN`），彻底杜绝超时卡局。
   - 托管执行的事件必须广播 `GAME_EVENTS` 并附 `isAutopilot: true`，让全员客户端清晰播演并知晓该步由超时托管代打。

4. **客户端时钟偏移校准公式**
   - 避免玩家设备系统时钟快/慢导致倒计时跳变或提前归零：
     - 每次收到服务端携带 `serverTimeMs` 的 `ROOM_SNAPSHOT`、`GAME_SYNC`、`GAME_EVENTS` 时更新 `serverOffsetMs = serverTimeMs - Date.now()`（可在首次直接赋值，后续若差值变化过大或常规更新直接采用最新样本）；
     - HUD 渲染时计算：`remainingMs = Math.max(0, turnDeadlineMs - (Date.now() + serverOffsetMs))`，`remainingSec = Math.ceil(remainingMs / 1000)`；
     - 使用 `font-numeric-hud` / `font-numeric-badge`（`tabular-nums`）确保数字等宽零抖动。

5. **重连凭证持久化与单机三键严格隔离**
   - 现有 `src/config/constants.ts:6-10` 定义了单机三键：`ACTIVE_RUN: 'dafuwen:v1:active-run'`、`META_COMPENDIUM: 'dafuwen:v1:meta-compendium'`、`SETTINGS: 'dafuwen:v1:settings'`。
   - Story 6.2 新增独立键 `REMOTE_SESSION: 'dafuwen:v1:remote-session'`，仅保存极小 JSON（`roomCode`, `seatId`, `playerId`, `sessionToken`, `displayName`, `savedAtMs`，TTL 默认 `4 小时`）。
   - 写入时同时写 `sessionStorage` 与 `localStorage`（兼容同标签刷新与关闭标签重开），读取优先 `sessionStorage` 再回退 `localStorage`；主动退房、认输、结案或重连收到 `401/404` 时双端同步清理。**严禁**任何联机路径读写 `dafuwen:v1:active-run`。

6. **代码库高危护栏（Auto-Lessons 防回归清单）**
   - **并发串行化**：`RoomDurableObject` 的 `fetch`、`webSocketMessage`、`webSocketClose`、`webSocketError`、`alarm` 必须全部经 `runSerialized()`，不可绕过。
   - **未鉴权 GET 剥离**：`GET /api/rooms/:code`（`/internal/state`）永远传 `{ includeGameState: false }`，绝不返回 `gameState`（含 `rngState`）。
   - **`localPlayerId` 视角隔离**：所有 UI/Store 判断“是否轮到我”必须对比 `localPlayerId`，绝不写死 `'human'` 或 `isHuman`。
   - **远端认输隔离**：`recordSurrenderConclusion()` 在 `transportMode === 'remote'` 时严禁清理单机 `dafuwen:v1:active-run`，并需同步清理 `dafuwen:v1:remote-session`。
   - **2 人局债权豁免**：`src/engine/reducer.ts:187-230` 的 `forfeitPlayerInState` 在 2 人局对手处于 `DEBT_LIQUIDATION` 期间退房时的豁免行为必须保持零回归。
   - **版本与序号单调性**：`src/state/gameStore.ts:1150-1293` 已建立 `stateVersion` 单调守卫与 `pendingRemoteSeqs` 机制；Story 6.2 扩展 presence-only `ROOM_SNAPSHOT(gameState: null)` 更新 `seats[].connected / autopilot` 与 `turnDeadlineMs` 时，**绝对不能**用 presence-only 快照覆盖 `gameState` 或推进 `stateVersion`。
   - **严格 CSP 与零依赖**：`public/_headers:5` 维持 `connect-src 'self'`；`workers/` 绝不被 `src/` 导入；`package.json` `dependencies` 零新增第三方运行时依赖。
   - **既有 `AtlasIconId` 复用（零原生 Emoji）**：快捷表情与倒计时/重连图标直接复用 `src/types/icons.ts:10-46` 中已有手绘图标（如 `badge_cooldown` 倒计时、`item_double_dice` 催促掷骰、`badge_star` 好棋、`badge_danger_toll` 小心过路费、`item_bridge_decree` 桥断啦、`badge_vault` 承让、`badge_shield` 稍等），无需新增外部图片。

### 现有代码核验锚点（Exact Verified Touchpoints）

- `workers/RoomDurableObject.ts`:
  - `L36-38`：存储键与 AI 步数常量（新增 `WAITING_ROOM_TTL_MS`、`AUTOPILOT_GRACE_MS`、`EMOTE_COOLDOWN_MS`）
  - `L71-90`：`HumanSeatRecord` & `PersistedRoomRecord`（新增倒计时、托管、表情冷却、TTL 字段）
  - `L203-227`：`saveRecord` & `getConnectedSeats`（闭环 `6.1-D1` 排除待关闭 socket 集合与批量落盘）
  - `L477-533`：`handleWebSocketUpgrade`（改用恒定时间 token 校验，重连下发含倒计时元信息的 `GAME_SYNC`）
  - `L605-614`：消息级 `sessionToken` 校验（改用恒定时间比对）
  - `L810-917`：`alarm()`、`resolveAiActorId()`、`runAiFillTurnsIfNeeded()`（升级为多路复用 Alarm + 超时托管 + 批量落盘）
  - `L933-1052`：`closeSocketsForSeat()`、`handleLeaveRoom()`、`handleDisconnectInternal()`（精确在线状态与断线后触发短宽限 Alarm）
- `workers/worker.ts`:
  - `L73-136`：HTTP 路由（闭环 `6.1-D3` 16 KiB 请求体上限，新增 `POST /api/rooms/:code/reconnect`）
- `src/runtime/roomProtocol.ts`:
  - `L35-41, 66-96, 98-125, 127-153, 198-205, 245-322`：闭环 `6.1-D2` 并扩展 `turnDurationSec`、`autopilot`、倒计时字段、`ROOM_RESUME_MANUAL`、`ROOM_EMOTE`、`ROOM_EMOTE_BROADCAST`
- `src/runtime/webSocketTransport.ts`:
  - `L13-39, 58-281`：新增 `reconnecting` 状态、指数退避自动重连、`reconnectNow()`、`resumeManualControl()`、`sendEmote()`
- `src/state/gameStore.ts`:
  - `L88-97, 322-361, 1150-1345, 1413-1474`：扩展 `RemoteRoomSessionState`、时钟偏移、重连凭证联动、托管/表情动作与 `6.1-D5`
- `src/ui/PlayableBoardView.tsx`:
  - `L215-258, 1060-1188`：顶栏倒计时胶囊、非阻断重连/托管状态条、快捷表情触发与气泡、以及 `6.1-D5` 文案一致
- `src/ui/lobby/FriendRoomPanel.tsx` & `src/ui/lobby/LobbyView.tsx`:
  - `FriendRoomPanel.tsx:41-63, 283-580, 690-705`：倒计时档位选择、本地凭证原位重连卡、`6.1-D4` 自动聚焦/URL 清理/`gap-2`
- `src/ui/hud/RivalGlancePopover.tsx`（`L114-180`）：联机席位在线/离线/托管徽章
- `src/ui/drawers/TalentsDrawer.tsx`（`L139-177`）：闭环 `6.1-D4` `bountiesEnabled === false` 提示

### Project Structure Notes

- **预计新增文件**：
  - `src/runtime/remoteSessionStorage.ts`（独立联机重连凭证存储与 Zod 校验）
  - `src/ui/hud/RemoteTurnTimerBadge.tsx`（顶栏联机倒计时等宽胶囊，避免 `PlayableBoardView.tsx` 膨胀）
  - `src/ui/hud/RemoteEmoteBar.tsx`（6 枚预设桌游快捷表情选择器与轻量气泡，零自由文本输入）
  - `tests/runtime/remoteSessionStorage.test.ts`（联机凭证隔离与 TTL 单元测试）
- **预计修改文件**：
  - `src/config/constants.ts`（新增 `STORAGE_KEYS.REMOTE_SESSION`）
  - `src/storage/schemas.ts`（`UserSettingsRecordSchema` / `UserSettingsRecord` / `createDefaultUserSettings` 可选新增 `hideRemoteEmotes?: boolean` 默认 `false`，保持向后兼容）
  - `src/ai/agent.ts`（若 `decideAiCommand` 顶部限制 `!player.isHuman`，允许托管显式调用且不破坏既有单机测试）
  - `src/runtime/roomProtocol.ts`、`src/runtime/webSocketTransport.ts`、`src/runtime/transport.ts`
  - `workers/worker.ts`、`workers/RoomDurableObject.ts`
  - `src/state/gameStore.ts`
  - `src/ui/PlayableBoardView.tsx`、`src/ui/hud/RivalGlancePopover.tsx`、`src/ui/drawers/TalentsDrawer.tsx`
  - `src/ui/lobby/FriendRoomPanel.tsx`、`src/ui/lobby/LobbyView.tsx`、`src/ui/lobby/lobbyModel.ts`
  - `tests/runtime/roomProtocol.test.ts`、`tests/runtime/webSocketTransport.test.ts`、`tests/server/roomDurableObject.test.ts`、`tests/state/remoteSessionStore.test.ts`
  - `_bmad-output/implementation-artifacts/deferred-work.md`（实现完成后标记 `6.1-D1` ~ `6.1-D5` 已解决）

### Project Context Rules

- **绝对单向依赖铁律**：`ui / renderer → state → runtime → ai → engine → config → types`。`src/engine/` 与 `src/ai/` 严禁 import `react`、`pixi.js`、`zustand`、`ui/`、`renderer/`、`storage/`、`audio/` 及任何浏览器/网络 API。
- **固定节奏事件播演**：继续复用 `EventPlaybackController` 固定节奏，**严禁**添加倍速或一键快进；`prefers-reduced-motion` 下关闭高频闪烁与粒子。
- **硬预算与零 CDN 红线**：`dist/` 非音频产物 `≤ 3 MiB`，零外部 CDN/字体，`public/_headers` 维持 `connect-src 'self'`，DEV 代码严格受 `import.meta.env.DEV` 隔离。
- **视觉与交互红线**：零原生系统 Emoji（全量使用 `AtlasIcon`）、全端交互按钮热区 `≥ 44×44px` 且间距 `≥ 8px`（`gap-2`）、动态数字 `tabular-nums`、单层互斥 UI 纪律（重连条/托管条/快捷表情气泡均为非阻断轻提示，不与模态弹窗叠加）。
- **设计边界红线**：严禁引入天梯排位、陌生人匹配、账号登录、商业化内购或自由打字聊天室。

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 6.2：实时回合同步、30–45 秒倒计时、超时 AI 托管与断线原位重连]
- [Source: _bmad-output/implementation-artifacts/6-1-friend-room-invite-ai-fill-symmetric-server.md]
- [Source: _bmad-output/implementation-artifacts/deferred-work.md#Deferred from: code review of 6-1-friend-room-invite-ai-fill-symmetric-server]
- [Source: _bmad-output/project-context.md]
- [Source: workers/RoomDurableObject.ts]
- [Source: workers/worker.ts]
- [Source: src/runtime/roomProtocol.ts]
- [Source: src/runtime/webSocketTransport.ts]
- [Source: src/state/gameStore.ts]
- [Source: src/engine/state.ts]
- [Source: src/engine/reducer.ts]
- [Source: src/ai/agent.ts]
- [Source: src/ui/PlayableBoardView.tsx]
- [Source: src/ui/lobby/FriendRoomPanel.tsx]
- [Source: public/_headers]
- [Source: wrangler.jsonc]

## Dev Agent Record

### Agent Model Used

Gemini (gds-code-review + patch verification)

### Debug Log References

- `pnpm test` (Vitest): PASS
- `npx tsc -p workers/tsconfig.json --noEmit`: PASS
- `pnpm build` (`tsc --noEmit && vite build`): PASS
- `pnpm audit:budget`: PASS (非音频 1.47 MiB ≤ 3.00 MiB，零外部 CDN，零 DEV 泄漏，架构红线 0 违例)

### Completion Notes List

- 完成 Story 6.2 实时回合同步、30–45 秒可配置倒计时、超时 AI 托管与断线原位重连全量实现，并闭环 6.1-D1 ~ 6.1-D5。
- Senior Developer Review (AI) 发现并修复 8 项 Patch（含防无限重置倒计时守卫、DO AI 批量先落盘后广播、Hibernation `closingSockets` 持续排除、`GAME_OVER` 重连 404 拒绝、`RemoteEmoteControls` 并入 `uiStore.activePopover` 互斥、重连/表情冷却防 Toast 刷屏、`?room=` 离开后防回填、多标签页 `sessionStorage` 过期不误删 `localStorage`、以及 4 组 DO 关键单测），1 项结案房间 DO 存储延迟清理 TTL 登记为 `6.2-D1`。

### File List

- `src/config/constants.ts`
- `src/runtime/roomProtocol.ts`
- `src/runtime/remoteSessionStorage.ts`
- `src/runtime/transport.ts`
- `src/runtime/webSocketTransport.ts`
- `src/storage/schemas.ts`
- `src/state/gameStore.ts`
- `src/state/uiStore.ts`
- `src/App.tsx`
- `src/ui/PlayableBoardView.tsx`
- `src/ui/hud/RemoteTurnTimerBadge.tsx`
- `src/ui/hud/RemoteEmoteBar.tsx`
- `src/ui/hud/RivalGlancePopover.tsx`
- `src/ui/drawers/TalentsDrawer.tsx`
- `src/ui/lobby/FriendRoomPanel.tsx`
- `src/ui/lobby/LobbyView.tsx`
- `workers/worker.ts`
- `workers/RoomDurableObject.ts`
- `tests/runtime/roomProtocol.test.ts`
- `tests/runtime/remoteSessionStorage.test.ts`
- `tests/runtime/webSocketTransport.test.ts`
- `tests/server/roomDurableObject.test.ts`
- `tests/state/remoteSessionStore.test.ts`
- `_bmad-output/implementation-artifacts/deferred-work.md`
- `_bmad-output/implementation-artifacts/sprint-status.yaml`
