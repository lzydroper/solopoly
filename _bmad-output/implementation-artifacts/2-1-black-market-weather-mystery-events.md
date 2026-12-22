---
baseline_commit: 5a062cae3a2fd5e2049a932c5e0ffff5bf4353fa
---

# Story 2.1: 全局浮空黑市波动、4 种三资源天象与 10–12 个奇遇裂隙事件库

Status: done

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a 玩家,
I want 在动态波动的全局浮空黑市与轮换天象下低吸高抛套利，并在奇遇裂隙与黑市走私摊中做出高风险高回报抉择,
So that 局内经济节奏充满时机博弈与随机惊喜，不再单调机械跑图。

## Acceptance Criteria

1. **共享黑市价格模型、初始值与每轮自然漂移**
   - **Given** 已具备 Epic 1 的五维资源、设施冷却与 `GameState` 纯数据底座
   - **When** 创建新局或推进到下一个**全局回合**（`END_TURN` 回绕或破产跳过后回绕）
   - **Then** `GameState` 新增可 JSON 序列化的字段：`marketBasePrices`（常态价）、`marketPrices`（当前有效成交价）、`marketSurgeTurnsRemaining`（操盘书剩余回合）与按玩家分桶的 `marketSoldThisRoundByPlayer`（本轮常规限售已售数量）；初始值读取 `balance.market.timberInitial/crystalInitial`（默认建材 `45🪙`、秘晶 `92🪙`），操盘剩余 `0`，所有玩家已售 `0`
   - **And** 在未处于操盘书生效期时，每进入一个新的全局回合，按固定顺序消费 `state.rngState`：先建材 `nextInt(-timberDrift, +timberDrift)`，再秘晶 `nextInt(-crystalDrift, +crystalDrift)`，各自加到常态价后钳制在建材 `30–62🪙`、秘晶 `65–125🪙`（含边界）；`marketPrices` 同步等于常态价，并发射 `market:drifted` 领域事件
   - **And** 同一全局回合内仅换到下一行动玩家（未回绕）时，不漂移、不消耗 RNG、不改变价格；同一固定种子与指令序列必须复现相同价格轨迹

2. **市场交易指令、全员共享价格与人类常规限售**
   - **Given** 当前行动玩家处于 `PRE_ROLL_ACTION` 或 `POST_ROLL_ACTION`，且 `pendingInteraction === null`
   - **When** 通过 `state → runtime → executeCommand` 派发 `TRADE_MARKET`（`resource: 'timber' | 'crystal'`、`side: 'BUY' | 'SELL'`、`quantity`）或界面点击买入/卖出
   - **Then** 卖出单价取当前有效成交价 `marketPrices[resource]`，买入单价为 `Math.round(市场卖出价 × (1 + buyMarkupRatio))`（当前 `+15%`）；数量必须为正整数，非法数量返回 `INVALID_COMMAND`，现金/物资不足分别返回 `INSUFFICIENT_CASH` / `INSUFFICIENT_TIMBER` / `INSUFFICIENT_CRYSTAL`，任一失败均不修改状态
   - **And** 人类常规面板每全局回合最多卖出建材 `3`、秘晶 `2`（从 `balance.market.humanSellLimitTimber/Crystal` 读取）；超过剩余额度返回新增错误 `MARKET_SELL_LIMIT_REACHED` 并携带资源、上限、剩余额度与请求数量；买入无常规限售
   - **And** `marketSoldThisRoundByPlayer` 仅在全局回合回绕时清零；`solo` 下仅约束人类，`multiplayer-symmetric` 下对全部玩家按同一限额约束；AI 未来的黑市行为也复用同一全局价格与计数器
   - **And** 债务赎身 `RESOLVE_DEBT` 的建材/秘晶抛售**不检查也不增加常规限售计数**，继续按当前有效黑市价（操盘书生效时同样享受 `+70%`）折现；每次 `TRADE_MARKET` 成功时发射 `market:traded`
   - **And** 在通用阶段/挂起/行动者校验通过后，`TRADE_MARKET` 的校验优先级固定为：数量合法（正整数）→ SELL 的常规限售额度 → SELL 物资余额/BUY 金币余额；出现首个失败立即返回对应错误且不改状态，UI 的禁用原因也按该优先级选取

3. **市场操盘书：`+70%` 持续 3 回合、倒计时与到期复位**
   - **Given** 当前行动玩家库存中有 `market_manipulator`，处于允许的 `PRE_ROLL_ACTION` / `POST_ROLL_ACTION` 且无 `pendingInteraction`
   - **When** 经 `USE_MARKET_MANIPULATOR` 发动市场操盘书（本 Story 仅实现该件道具的激活；完整 S07 道具抽屉与其余 11 件道具在 Story 2.2 接入）
   - **Then** 消耗恰好 `1` 件 `market_manipulator`，将 `marketSurgeTurnsRemaining` 设为 `manipulatorDurationTurns`（`3`），并按 `Math.round(marketBasePrices[resource] × (1 + manipulatorSurgeRatio))`（`+70%`）重算建材与秘晶有效成交价；发射 `market:manipulatorActivated`
   - **And** 激活当回合计为 3 回合中的第 1 回合：之后每个全局回合回绕时剩余回合减 `1`；仍大于 `0` 时保持涨价后的有效价；减至 `0` 时立刻复位为 `marketBasePrices`、发射 `market:manipulatorExpired`，该次边界不再触发自然漂移，再下一个全局回合才恢复正常漂移
   - **And** 操盘书生效期间暂停自然漂移并保持 `marketBasePrices` 不变；禁止叠加/重复发动——校验优先级固定为：阶段/挂起 → **是否已生效** → 是否持有；因此已生效时即使库存已为 0 也先返回 `ITEM_ALREADY_ACTIVE`，未生效且未持有才返回 `ITEM_NOT_OWNED`；所有拒绝不消耗道具、不改变价格，不抛业务异常
   - **And** 市场有效价变化同时适用于买入价、常规卖出、债务抛售与未来 AI 交易；`marketPrices` 为唯一成交价来源。界面在 S08 顶部及顶栏展示“操盘书生效中 / `+{percent}%` / 剩余 `{turns}` 回合”动态横幅或徽标，数值全部绑定 `BalanceConfig` 与 `GameState`（不得硬编码 `70` 或 `3`）

4. **4 种三资源天象的确定性轮换与全量生效**
   - **Given** `weatherOrder` 默认 `['clear', 'crystal_tide', 'bountiful', 'storm_market']`，`weatherCycleTurns = 3`，回合以全局 `turn` 计数
   - **When** 新局初始化（R1）或任一全局回合回绕进入 `nextTurn`
   - **Then** `weather = weatherOrder[Math.floor((nextTurn - 1) / weatherCycleTurns) % weatherOrder.length]`：默认 R1–R3 `晴空`、R4–R6 `晶潮`、R7–R9 `丰年`、R10–R12 `雷市`、R13 起回到 `晴空`；初始 `weather` 由同一纯函数派生（默认 `clear`），不得继续硬编码
   - **And** 天气变化时发射 `weather:changed { turn, from, to }`；`turn:started.weather` 必须等于更新后的 `state.weather`；同一全局回合内仅换行动玩家不改天气。`END_TURN` 回绕与 `advanceTurnAfterBankruptcy` 的跳过回绕两条路径必须共用同一套新回合更新逻辑。共享函数接收 `nextTurn`，所有新回合事件（`weather:changed`、`market:drifted`、`market:manipulatorExpired`）的 `turn` 字段必须写 `nextTurn`，不能误读尚未更新的 `state.turn`；R1 初始化不得发出这些回合变更事件
   - **And** 四组倍率继续唯一来源于 `WEATHER_MULTIPLIERS`：`晴空 1/1/1`、`晶潮 1/1/2`、`丰年 1.4/1.4/1`、`雷市 1.1/1/1.2`（顺序为金/木/晶）；金、木、晶必须同时真实作用于 `calculateNodeYield` 的基准产出与 `settleHarbor` 的回港清算汇总（现有 `calculateNodeYield` 已套用天气，不得在 `settleHarbor` 中二次相乘）
   - **And** 顶栏继续通过 `APP_COPY.weatherEffect`、`WEATHER_NAMES` 与倍率动态显示当前天象，随状态切换自动更新；不得在组件中硬编码天气名或倍率

5. **浮空黑市走私摊（CD 3）：3 件不重复道具 + 盲盒保底**
   - **Given** 玩家停在冷却为 `0` 的 `market` 节点
   - **When** `settleLanding` 处理落点
   - **Then** 设施进入冷却 `3` 并进入 `BLACK_MARKET_STALL`；用 `state.rngState` 从全部 12 件道具中**不放回**抽取 `3` 件不同道具作为 `offerItemIds`（每抽一件调用一次 `nextInt`，顺序确定；绝不允许重复 ID 或使用 `sort(() => …random…)`）；`blindBoxPrice` 从配置读取为 `140`
   - **And** `ITEM_DEFINITIONS` 成为 12 件道具的 SSOT 元数据（名称、`marketPrice`、简述）；道具文案与价格必须对齐最终 GDD，**不得沿用原型中已被替换的「移形换位契」或过期效果描述**
   - **And** `BUY_OFFER` 只能购买 `offerItemIds[index]` 标示的一件道具，支付其 `ITEM_DEFINITIONS[id].marketPrice`（不是 140，也不是统一盲盒价）；索引非法返回 `INVALID_COMMAND`，库存已满返回 `INVENTORY_FULL`，金币不足返回 `INSUFFICIENT_CASH`；购买后加入背包并清空挂起（本摊自然限购 1 件，不能二次购买）
   - **And** `BLIND_BOX`：金币不足 `pending.blindBoxPrice` 时保底 `+1🪵`（不扣金币、不要求背包有空位）；金币足够时**先**校验 `player.items.length < MAX_INVENTORY_SIZE`，满包返回 `INVENTORY_FULL` 且不扣费；通过预检后才扣 `blindBoxPrice` 并调用 `grantRandomItem`（因此正常调用时不会走该 helper 的满包 +80 兜底）；`SKIP`、任一 `BUY_OFFER` 或 `BLIND_BOX` 完成后都清空挂起并进入 `POST_ROLL_ACTION`，缺钱保底也视为完成摊位交互；设施冷却仍为 `3`
   - **And** 盲盒价格必须真正走 SSOT：删除 `settlement.ts` 中硬编码的 `BLACK_MARKET_BLIND_BOX_PRICE`（或改为仅由配置/挂起状态派生的导出，禁止保留独立 140 常量作为收费来源）；`settleLanding` 把 `balance.market.blindBoxPrice` 写入 `pending.blindBoxPrice`，reducer 与 UI 在该挂起中只读 `pending.blindBoxPrice`。用局部 `BalanceConfig` 覆盖盲盒价写测试，证明收费、显示、保底阈值都会随配置变化

6. **奇遇裂隙（CD 3）：10–12 个二选一事件库、可复现抽取与数据驱动结算**
   - **Given** `MYSTERY_EVENTS` / `MYSTERY_EVENT_IDS` 与 `state.rngState`
   - **When** 玩家停在冷却为 `0` 的 `mystery` 节点
   - **Then** 设施进入冷却 `3`，用 `pickOne(state.rngState, MYSTERY_EVENT_IDS)` 等概率抽取且保存本次 `eventId`（不再固定为 `starlight_coffer`），进入 `MYSTERY_CHOICE { playerId, nodeId, eventId }`；同一固定种子与状态必须抽到同一事件
   - **And** 事件库恰好包含 **12** 个唯一事件：原型 3 个经典事件（`starlight_coffer` 远古星界秘匣、`geomancer_scroll` 浮空地貌师的密卷、`relic_auction` 浮空秘宝暗拍会）与 9 个新事件；完整 ID、选项语义与效果以本文《Canonical Mystery Event Library》表为唯一事实源
   - **And** 玩家派发 `RESOLVE_MYSTERY_CHOICE` 的 `SAFE` / `RISKY` 对应表内两列；所有效果由事件定义解释执行，不允许在 reducer 或 UI 写死单一事件的数值分支；每个选项可包含确定性资源/道具授予或一次确定性概率判定
   - **And** 9 个新事件的收益必须满足可测试档位——**SAFE** 只允许：`150–300🪙`、`+1 随机道具`，或单一资源包（建材 ≤3 **或** 秘晶 ≤2），不得同时叠加多种奖励类别；**RISKY 成功** 只允许：`+1 随机遗物 + ≤2 秘晶`、`+1 随机道具`、≤300🪙，或 ≤2 秘晶；**RISKY 失败** 现金损失 ≤300🪙 且最多扣到现金为 `0`（不触发债务）。不得在同一成功分支叠加遗物+金币/道具。经典 3 事件按本表保留原型核心定位与溢出的组合（暗拍会等），不受上述新事件档位约束
   - **And** 每个随机分支只消费一次 `nextFloat(rngState)` 并用 `< chance` 判成功；随机道具/遗物继续走既有 `grantRandomItem` / `grantRandomRelic`（含 80🪙 满包兜底与满遗物 `+3💎 +350🪙` 溢出补偿）；固定道具授予同样必须尊重 8 件上限（满包时按既有 `FULL_INVENTORY_FALLBACK_GOLD = 80` 转化成金币）。满包/满遗物走兜底时 helper 按既有逻辑提前返回，**不要**为“每个奖励都推进 RNG”额外加 dummy `pickOne` 调用
   - **And** 结算完成发射 `mystery:resolved { playerId, nodeId, eventId, choice }` 及相应 `reward:granted` / `mystery:penalized` 事件，清除挂起并进入 `POST_ROLL_ACTION`；无效/缺失事件或选项必须返回 `Result` 错误而非抛出异常。事件库数据必须保持声明式配置，UI 仅从 `eventId` 查表渲染标题、描述与两个选项，不得继续显示旧的 `+180 金 / +2 晶 / -150 金` 硬编码文案

7. **S08 浮空黑市最小可用抽屉、状态反馈与动线**
   - **Given** 处于人类可交易阶段且没有挂起交互
   - **When** 玩家点击底部“浮空黑市”入口（并遵循现有单层互斥 UI 纪律）
   - **Then** 打开最小可用 S08 抽屉（视觉精修留到 Epic 3），显示建材/秘晶的当前成交价与含 `+15%` 的买入价、每轮限售已售/上限、操盘书剩余回合横幅与可交易的至少一组买 1 / 卖 1 按钮
   - **And** S08 标题区必须有一个可点击的“使用操盘书（持有 N）”按钮：当阶段允许、无挂起、操盘书未生效且人类持有 `market_manipulator` 时，点击派发 `USE_MARKET_MANIPULATOR`，消耗 1 件并立即更新横幅/剩余回合/价格；未持有时显示 `ITEM_NOT_OWNED` 对应的禁用原因，已生效时显示剩余回合原因并禁用，非人类回合/有挂起时同样禁用。该入口是 Story 2.1 的可玩闭环，Story 2.2 之后可从 S07 复用，不得删除到只剩只读倒计时
   - **And** 市场入口/抽屉的可用性只取决于“当前是否为人类可交易阶段且 `pendingInteraction === null`”，**不得**因金币不足或某一种资源为 0 而整体禁用；个别 BUY/SELL/操盘书按钮再按各自的现金、物资、限售与生效状态独立禁用并显示明确原因。所有交易与操盘书激活均通过 `gameStore.dispatchCommand` → `LocalSessionTransport` 派发，不直接调用 `executeCommand` 或修改状态
   - **And** 打开抽屉时使用 `src/state/uiStore.ts` 的单一 `activeDrawer` 枚举（至少先支持 `'market'`），不得用多个互斥布尔值；按 `Esc` / 关闭按钮关闭，桌面数字键 `2` 切换开合，点击地图空白处关闭，移动端标题栏下滑关闭（最小壳可用 pointer 事件实现）；掷骰或结束回合时关闭，出现任何 `pendingInteraction` 时自动收起；渲染门控必须同时要求 `activeDrawer === 'market' && pending === null`（不能只依赖 effect 事后关闭，避免抽屉与 S12 同屏一帧）；不遮挡/阻断既有 `Space` 等主操作
   - **And** 新控件最小点击热区 `44×44px`、动态数字使用 `tabular-nums`/现有 numeric 工具类、不渲染原生系统 Emoji、不硬编码规则数值；操盘书按钮的可用性/文案必须由持有数量、生效状态与配置动态决定

8. **S12 走私摊与奇遇选择的动态化最小壳**
   - **Given** 出现 `BLACK_MARKET_STALL` 或 `MYSTERY_CHOICE` 挂起交互
   - **When** S12 通用决策弹窗渲染相应分支
   - **Then** `BLACK_MARKET_STALL` 列出 3 个不重复道具的名称、简述、各自 `marketPrice` 与 `BUY_OFFER` 按钮。按钮可用矩阵必须严格如下：`BUY_OFFER` 在满包或金币低于该道具价格时禁用并显示具体原因；`BLIND_BOX` 在金币低于 `pending.blindBoxPrice` 时**仍保持可用**（无论背包是否已满，文案标明“保底 +1 建材”），在金币足够且背包已满时禁用并标 `INVENTORY_FULL`；`SKIP` 永远可用。不得再只提供盲盒
   - **And** `MYSTERY_CHOICE` 通过 `pending.eventId` 查 `MYSTERY_EVENTS` 渲染标题、描述、两个选项的动作名与效果预览；`SAFE` / `RISKY` 按钮派发对应选择，取消或关闭不得绕过该决策；保留现有“按住窥视地图”能力
   - **And** 选项效果预览/数值必须由事件定义中的效果数据经纯函数生成（或由同一配置模板生成），禁止在 `PlayableBoardView.tsx` 中重复写死金额、概率或道具名

9. **确定性单测、回归与构建验收**
   - **Given** 现有 9 个测试文件 40 条用例与 `pnpm build`
   - **When** 新增测试并执行 `pnpm test && pnpm build`
   - **Then** 至少覆盖：初始价格与字段、固定种子漂移顺序/边界/回绕才刷新、买入取整与买卖余额校验、校验优先级、限售 3/2 与回绕重置、债务抛售豁免、操盘书激活/错误优先级/剩余 3 回合/冻结漂移/到期复位、4 种天象的完整轮换与 `turn:started.weather`、天气倍率在单格产出与回港清算中的三资源结果、走私摊 3 件不重复与道具原价/盲盒保底/库存满、12 个事件定义完整性与每事件两选项关键结果、经典 3 事件与至少各新事件的成功/失败路径、满背包固定道具兜底、满遗物溢出兜底、无效指令不修改状态
   - **And** 具名用例必须包含：`remaining === 1` 回绕时发出 `market:manipulatorExpired`、复位到 base、**不消费市场漂移 RNG**，下一次回绕才正常漂移；R1 与 R3 激活分别覆盖三个生效回合和到期回合；下一玩家因回合初远征税破产时的 `advanceTurnAfterBankruptcy` 回绕路径也验证冷却只递减一次、天气/市场/限售计数只更新一次、事件顺序为“若天气发生变化则 `weather:changed` 在最前，随后 `market:* → turn:started`；若没有变化则直接从 `market:*` 开始”，且各新回合事件 `turn` 等于新回合。数据不变量测试逐项验证 9 个新事件的 SAFE/RISKY 档位与经典 3 事件存在性
   - **And** `tests/engine/boundaries.test.ts` 继续通过：`src/engine/` 零 `Math.random`、零 React/Pixi/DOM/跨层依赖；`pnpm test` 全部通过（原有 40 条不得回归），`pnpm build`（`tsc --noEmit && vite build`）零错误通过
   - **And** 手工冒烟：`pnpm dev` 中打开 S08 完成至少一次买入与一次卖出，点击“使用操盘书”看到剩余回合/横幅/价格变化并验证禁用态；按 `2` 开合抽屉、按 `Esc` 关闭；踩到黑市/奇遇节点看到 3 件道具、各自价格与随事件变化的标题/选项文案；如无浏览器自动化条件，至少在 Dev Agent Record 记录未执行的手工步骤与原因

## Tasks / Subtasks

- [x] Task 1: 补齐 SSOT 配置、类型与文案骨架 (AC: #1, #2, #3, #4, #5, #6)
  - [x] 1.1 在 `src/config/balance.ts` 增加 `weatherOrder`（默认四天象顺序）及 `market.blindBoxPrice=140`、`market.stallOfferCount=3`（按需增加 `stallPurchaseLimit=1`）；保留并核对既有 `timber*` / `crystal*` / `humanSellLimit*` / `manipulator*` 字段，保持 `resolveBalanceConfig` 可局部覆盖与深冻结
  - [x] 1.2 在 `src/types/ids.ts` 建立唯一的冻结常量元组 `ITEM_IDS`（12 个，保持既有 `ALL_ITEM_IDS` 顺序）、`MYSTERY_EVENT_IDS`（12 个，按事件表顺序）与 `MARKET_RESOURCES = ['timber', 'crystal']`，由它们派生 `ItemId` / `EventId` / `MarketResource` 类型，并增加共享 `MysteryOptionChoice` 类型；不要在其他文件再抄一份 ID 清单
  - [x] 1.3 在 `src/config/entities.ts` 消费上述元组，增加 `ITEM_DEFINITIONS: Readonly<Record<ItemId, ItemDefinition>>` 与 `MYSTERY_EVENTS: Readonly<Record<EventId, MysteryEventDefinition>>`（可再导出 `MYSTERY_EVENT_IDS` 供引擎/UI 使用）；用 `Record` 键约束 + 测试保证定义键与元组一一对应；所有数值来自本 Story 规范，不使用原型中废弃道具
  - [x] 1.4 在 `src/types/result.ts` 与 `src/config/copyTemplates.ts` 增加 `MARKET_SELL_LIMIT_REACHED`、`ITEM_NOT_OWNED`、`ITEM_ALREADY_ACTIVE` 等业务错误码及模板；确保模板与错误码联合类型完整对应
  - [x] 1.5 保持 `WEATHER_MULTIPLIERS` 与 `WEATHER_NAMES` 的既有唯一来源不改名；只为轮换逻辑补 `weatherOrder`，不复制一套倍率

- [x] Task 2: 扩展 `GameState`、指令与领域事件 (AC: #1–#6)
  - [x] 2.1 在 `src/engine/state.ts` 增加 `marketBasePrices`、`marketPrices`、`marketSurgeTurnsRemaining`、`marketSoldThisRoundByPlayer`（所有玩家初始 `0/0`），在 `createInitialGameState` 按配置初始化；`weather` 由 R1 天气解析函数派生；把 `state.ts` 现有 `ALL_ITEM_IDS` 改为从 `types/ids.ts` 的 `ITEM_IDS` 导入/再导出，保证 `grantRandomItem` 的抽取顺序不变且无第二份清单
  - [x] 2.2 在 `src/engine/commands.ts` 增加 `TRADE_MARKET` 与 `USE_MARKET_MANIPULATOR`（均带 `actorId` / `clientSeq`）；`MysteryOptionChoice` 改为从共享类型文件导入或导出
  - [x] 2.3 在 `src/engine/events.ts` 增加 `weather:changed`、`market:drifted`、`market:traded`、`market:manipulatorActivated`、`market:manipulatorExpired`、`mystery:resolved`；保持既有 `domain:pastTense` 命名
  - [x] 2.4 确保所有新状态字段为纯 JSON 值、无函数/类实例/DOM 引用，并让既有从 `createInitialGameState` 派生的测试夹具自动获得新字段

- [x] Task 3: 在纯经济引擎实现定价、交易与操盘书 (AC: #1, #2, #3)
  - [x] 3.1 在 `src/engine/economy.ts` 增加有效价/买入价/限售剩余量等纯查询函数（例如 `getMarketQuote`、`calculateMarketBuyPrice`、`getRemainingMarketSellLimit`）与自然漂移/操盘推进纯函数；所有取整、钳制、RNG 顺序写在一个地方
  - [x] 3.2 在 `src/engine/reducer.ts` 实现 `TRADE_MARKET`：阶段/挂起校验 → 正整数数量 → SELL 限售额度 → SELL 资源量/BUY 余额，统一更新资源与计数器并发射事件；实现 `USE_MARKET_MANIPULATOR` 的优先级（阶段/挂起 → 已生效 → 是否持有）并调用纯激活函数
  - [x] 3.3 保持 `RESOLVE_DEBT` 的 `sellTimber` / `sellCrystal` 路径只读 `marketPrices`，不加限额检查、不改变计数器；不改变既有强买、抵押、远征税与破产结果

- [x] Task 4: 天象轮换与统一新回合推进 (AC: #1, #3, #4)
  - [x] 4.1 在 `src/engine/economy.ts` 实现 `resolveWeatherForTurn(turn, config)`（以及必要的下一轮倒计时纯函数），使用 `weatherOrder` + `weatherCycleTurns` 确定性派生，禁止随机天气；初始状态改用该函数
  - [x] 4.2 在 `src/engine/reducer.ts` 抽取/接入共享的新回合推进逻辑，确保 `END_TURN` 回绕与 `advanceTurnAfterBankruptcy` 回绕**都**按固定顺序执行：冷却递减 → 天气解析（变化时 `weather:changed`）→ 操盘/漂移推进（`market:*` 事件）→ 清空所有玩家本轮限售计数；随后各路径按既有规则设置下一行动者并只重置**该玩家**的回合标记，再发射带新天气的 `turn:started` → 征税/胜负检查（不要顺手重置全员远程额度）。该 helper 内置一次 `tickFacilityCooldowns` 并**替换**两处旧调用，禁止 helper 内 tick 后外层再 tick 一次
  - [x] 4.3 复核天气乘区只在 `calculateNodeYield` 的单格产出中应用一次，`settleHarbor` 只汇总已含天气的结果；用四种天气对已知领地做数值对照，并验证 `turn:started.weather === state.weather`

- [x] Task 5: 修正黑市走私摊并接入道具元数据 (AC: #5, #8)
  - [x] 5.1 在 `src/engine/settlement.ts` 的 `market` 分支改为使用完整 `ITEM_DEFINITIONS` 元数据与不放回抽取的 3 个不同 `offerItemIds`；把 `balance.market.blindBoxPrice` 写入 `pending.blindBoxPrice`，并删除/移除 `BLACK_MARKET_BLIND_BOX_PRICE` 硬编码收费来源（导出兼容别名也只能指向配置）
  - [x] 5.2 在 `src/engine/reducer.ts` 的 `RESOLVE_BLACK_MARKET_STALL` 中把 `BUY_OFFER` 价格改为 `ITEM_DEFINITIONS[itemId].marketPrice`，补齐索引/库存/现金校验；`BLIND_BOX` 用 `pending.blindBoxPrice`，先判断缺钱（不足则 `+1🪵`，无论背包是否满），足够时先判满包 `INVENTORY_FULL`，通过后再扣费并调用 `grantRandomItem`；`SKIP`/任一购买/缺钱保底都清空挂起并进入 `POST_ROLL_ACTION`，保持一次性限购
  - [x] 5.3 更新/保留 `tests/engine/movement.test.ts` 中已有的黑市断言，并新增道具报价与三件不重复的回归覆盖；不得改动设施冷却 3 或秘境/星门/圣坛既有行为

- [x] Task 6: 建立 12 事件库、效果解释器与奇遇结算 (AC: #6, #8)
  - [x] 6.1 在 `src/config/entities.ts` 按《Canonical Mystery Event Library》逐条录入 12 个事件（ID、标题、描述、两个选项动作名、结构化效果数组）；确认固定事件数、选项数、ID 唯一、数值档位
  - [x] 6.2 新建纯引擎模块 `src/engine/mystery.ts`（只依赖 config/types/engine 内部工具）：解释效果数组（授予资源/固定/随机道具/随机遗物、扣金上限、可负担条件、概率分支）并格式化效果预览；禁止在模块中使用裸 `Math.random`、DOM 或 UI 依赖。可复用 `settlement.ts` 已导出的奖励 helper，但 `settlement.ts` 不得反向 import `mystery.ts`（避免循环依赖）
  - [x] 6.3 在 `src/engine/settlement.ts` 的 `mystery` 分支直接用 `pickOne(state.rngState, MYSTERY_EVENT_IDS)` 抽取事件并写入 `MYSTERY_CHOICE`；在 `src/engine/reducer.ts` 的 `RESOLVE_MYSTERY_CHOICE` 中查表并调用 `mystery.ts` 执行 SAFE/RISKY、处理满包/满遗物兜底、发射 `mystery:resolved` 与奖励/惩罚事件后回到 `POST_ROLL_ACTION`
  - [x] 6.4 保持 `mystery` 与 `market` 冷却各自为 `3`、冷却中不弹空窗；不得把奇遇失败实现成债务挂起或负现金

- [x] Task 7: 落地 S08 最小抽屉、顶栏倒计时与 S12 动态界面 (AC: #7, #8)
  - [x] 7.1 新建 `src/state/uiStore.ts`，以单一 `activeDrawer` 枚举管理抽屉开关（至少 `'market'`），导出给 `PlayableBoardView`/`MarketDrawer` 使用；不要污染 `gameStore` 的领域状态
  - [x] 7.2 新建 `src/ui/drawers/MarketDrawer.tsx`（最小可用、响应式安全区），展示有效卖价/含加价买价、本轮已售/上限、操盘书横幅、买卖按钮与“使用操盘书（持有 N）”按钮（调用 `USE_MARKET_MANIPULATOR` 并处理禁用原因）；用引擎/配置 helper 计算所有数字
  - [x] 7.3 在 `src/ui/PlayableBoardView.tsx` 接入“浮空黑市”入口、桌面 `2` 开合、`Esc`/关闭按钮/地图空白点击/移动标题栏下滑关闭、掷骰/结束回合/挂起自动收起、顶栏操盘书倒计时徽标；所有操作走 `dispatchCommand`，不直接导入/调用 `executeCommand`；抽屉渲染以 `activeDrawer === 'market' && pending === null` 门控，Space/点击/重开路径同步关闭或清空抽屉。注意现有 Space handler 的依赖/闭包，确保不会漏关
  - [x] 7.4 重写 `BLACK_MARKET_STALL` 与 `MYSTERY_CHOICE` 两个 S12 分支为动态渲染（3 件道具、价格、禁用原因、事件标题/描述/选项与效果预览），保留窥视地图与单层互斥结构，移除旧硬编码文案
  - [x] 7.5 检查可达性：按钮热区 `≥44px`、动态数字 `tabular-nums`、无原生系统 Emoji、无外部 CDN/新依赖；手工冒烟 S08 与 S12 两种交互

- [x] Task 8: 编写确定性测试并完成回归验收 (AC: #9)
  - [x] 8.1 新建 `tests/engine/marketWeatherMystery.test.ts`（或按主题拆分）覆盖 AC #1–#6 的价格、限售、校验优先级、债务豁免、操盘书生命周期、天气轮换/倍率、走私摊、12 事件及边界；所有随机路径使用固定种子，不写 flaky 断言；具名覆盖 `remaining=1` 到期边界、R1/R3 激活三回合、`advanceTurnAfterBankruptcy` 回绕与新回合事件 `turn === nextTurn`
  - [x] 8.2 覆盖数据不变量（新 9 事件 SAFE/RISKY 档位、经典 3 事件存在、事件/道具元组与定义键一致性）、满背包固定道具转化 80🪙、满遗物溢出（确认兜底不额外消耗 RNG）、可负担条件（暗拍会现金不足/足够）、概率分支两种结果、无效事件/选项/数量/多余购买与状态不变性；另用局部 `BalanceConfig` 覆盖 `blindBoxPrice` 验证挂起/收费/保底阈值跟随配置
  - [x] 8.3 运行 `pnpm test`（含原有 40 条与 `boundaries.test.ts`）、`pnpm build`（`tsc --noEmit && vite build`）；修复类型和回归问题后记录最终测试数量与构建结果

### Review Findings

- [x] [Review][Patch] `USE_ITEM` 路径下 `market_manipulator` 校验优先级与 Story 2.1 AC #3 矛盾（已生效且库存为 0 时误报 `ITEM_NOT_OWNED` 而非 `ITEM_ALREADY_ACTIVE`） [src/engine/items.ts:evaluateItemUsability]
- [x] [Review][Patch] `MarketDrawer` 市场操盘书禁用原因优先级与引擎校验顺序相反（未优先校验可交易阶段） [src/ui/drawers/MarketDrawer.tsx:manipulatorDisabledReason]
- [x] [Review][Patch] 四个抽屉移动端标题栏下拉关闭手势缺少 `touch-none` 与指针捕获，触屏下滑失效并残留 `dragStartY` [src/ui/drawers/MarketDrawer.tsx]
- [x] [Review][Patch] `MarketDrawer` 与 `BLACK_MARKET_STALL` 多处动态市价/倒计时/金额缺失 `tabular-nums` 等宽字体 [src/ui/drawers/MarketDrawer.tsx]
- [x] [Review][Patch] `marketWeatherMystery.test.ts` 补齐失败不可变快照、`INSUFFICIENT_CRYSTAL`、单玩家结束不切天气、天象倍率独立字面量、破产同天象无 `weather:changed`、`multiplayer-symmetric` AI 限售及走私摊成功购买关窗断言 [tests/engine/marketWeatherMystery.test.ts]

## Dev Notes

### 当前基线（2026-12-21）

- 基线提交：`5a062cae3a2fd5e2049a932c5e0ffff5bf4353fa`（`5a062ca story1-4&5&6`）；工作区在创建 Story 前干净。
- 现有测试：9 个文件、40 条用例全部通过；基线 `pnpm build` 也已验证通过（Vite 8.4.4，仅既有 chunk `>500 kB` 警告，不属错误）。
- 现有引擎已有本 Story 可复用的骨架：`WEATHER_MULTIPLIERS` 与 `calculateNodeYield` 的天气乘区、`settleHarbor` 通过单格产出汇总结算、`marketPrices` 字段、`BLACK_MARKET_STALL`/`MYSTERY_CHOICE` 挂起类型、`RESOLVE_DEBT` 按当前 `marketPrices` 抛售、Mulberry32 PRNG、`grantRandomItem`/`grantRandomRelic`。
- **现有骨架尚不满足本 Story**：`weather` 固定初始为 `'clear'` 且没有轮换；没有 `marketBasePrices`/操盘剩余/已售计数/漂移/价格改写；`market` 落点抽 3 件时会重复，`BUY_OFFER` 错误地按 140 收费且 UI 只显示盲盒；`mystery` 固定抽取 `starlight_coffer`，reducer 内写死 `+180` / 50% `+2💎` / 50% `-150🪙`；S08 抽屉与 `uiStore` 尚不存在。
- `src/engine/reducer.ts` 的 `END_TURN` 与 `advanceTurnAfterBankruptcy` 各自调用 `tickFacilityCooldowns`；本 Story 的市场漂移/天气轮换必须抽成共享的新回合更新，避免两条路径产生状态分叉。
- `RESOLVE_DEBT` 已实现为按 `state.marketPrices.timber/crystal` 抛售，且不受任何出售计数约束；新增常规限售时必须保持这一点，并让操盘书溢价自动作用于债务抛售。

### 需要修改/新增的文件与必须保留的行为

| 文件 | 当前状态 / 本 Story 变更 | 必须保留 |
|---|---|---|
| `src/config/balance.ts` | 已有 `market.*` 与 `weatherCycleTurns`；新增 `weatherOrder`、`market.blindBoxPrice`、`market.stallOfferCount`（建议 `stallPurchaseLimit`） | `resolveBalanceConfig` 的局部覆盖、深冻结、现有 `N-1`～`N-6` 字段与默认数值不变 |
| `src/config/entities.ts` | 目前只有地形/岛屿/桥；消费 ID 元组新增 `ITEM_DEFINITIONS`（12 件）与 12 事件配置、相关类型 | `TERRAIN_DEFINITIONS`、冷却 `market/mystery=3`、`isBuyableTerrain` 等导出不要改动 |
| `src/types/ids.ts` | 定义唯一冻结元组 `ITEM_IDS`/`MYSTERY_EVENT_IDS`/`MARKET_RESOURCES` 并派生 `ItemId`/`EventId`/`MarketResource`；新增共享 `MysteryOptionChoice` | 既有 `ItemId` 的 12 个成员、`RelicId`/`WeatherId` 字面量不变；`ITEM_IDS` 顺序兼容 `ALL_ITEM_IDS` |
| `src/types/result.ts` + `src/config/copyTemplates.ts` | 新增限售/未持有/已生效错误码与中文模板 | 既有错误码、`ERROR_MESSAGE_TEMPLATES` 完整映射与安全 `formatTemplate` |
| `src/engine/state.ts` | 增加 4 个市场字段并初始化；`weather` 由 R1 解析；`ALL_ITEM_IDS` 改为引用 `ITEM_IDS` 的再导出 | `GameState` 保持纯 JSON、`pendingInteraction` 联合类型与全部旧字段；别动 `DebtResumeStep` 既有分支 |
| `src/engine/commands.ts` | 新增 `TRADE_MARKET`、`USE_MARKET_MANIPULATOR` | 既有命令形状与 `clientSeq`/`actorId` 校验不变 |
| `src/engine/events.ts` | 新增市场/天气/奇遇事件 | 既有事件类型字段保持向后兼容（只增可选字段；不要重命名已有事件） |
| `src/engine/economy.ts` | 增加天气解析、报价/限售/漂移/操盘纯函数；保留现有公式 | `calculateNodeYield` 的 `4.2×` 金封顶、木 3/晶 2 上限（在天气前生效）、过路费/强买/抵押/远征税公式不变；不要在 `settleHarbor` 再乘天气 |
| `src/engine/mystery.ts`（新建） | 纯事件效果解释与预览格式化 | 不得 import React/Pixi/UI/DOM；不得裸 `Math.random`；通过边界测试 |
| `src/engine/settlement.ts` | 修正 market 抽 3 件与定价、移除盲盒硬编码常量、mystery 用 `MYSTERY_EVENT_IDS` 抽取事件；**不要**反向 import `mystery.ts`（该模块可复用本文件导出的奖励 helper） | 圣坛/补给/星门/险地/巡视频率/秘境首登、冷却跳过、步进与落点顺序不变 |
| `src/engine/reducer.ts` | 增加命令分支、奇遇结算、共享新回合更新（天气+市场+限售清零） | 命令顺序校验、失败不改状态、`RESOLVE_DEBT` 不限售、胜负/远征税顺序不变；`END_TURN` 与破产跳过必须都调用共享更新 |
| `src/state/uiStore.ts`（新建） | 单一 `activeDrawer` 状态 | 不反向依赖 engine；只服务 UI 显示态 |
| `src/ui/drawers/MarketDrawer.tsx`（新建） | S08 最小可用抽屉 | 不直接改状态/调用 `executeCommand`；使用 store action；不硬编码配置数字 |
| `src/ui/PlayableBoardView.tsx` | 接入市场入口/抽屉/倒计时徽标；S12 两个分支改为数据驱动 | 既有 roll/end turn、Space/F/M/Esc、债务面板、胜负弹窗、窥视地图、`LocalSessionTransport` 派发路径不变 |
| `tests/engine/*.test.ts` | 新增市场/天气/奇遇测试；按需更新既有黑市断言 | 现有 40 条全部继续通过；固定种子、`boundaries.test.ts` 保持通过 |

### 状态模型与公式（实现口径）

- 新增纯数据结构建议：
  ```ts
  // MarketResource 由 src/types/ids.ts 导出；state.ts 增加：
  export interface MarketPricePair { readonly timber: number; readonly crystal: number; }
  export interface MarketSoldCounters { readonly timber: number; readonly crystal: number; }
  // GameState 新增
  readonly marketBasePrices: MarketPricePair;
  readonly marketPrices: MarketPricePair;
  readonly marketSurgeTurnsRemaining: number;
  readonly marketSoldThisRoundByPlayer: Readonly<Record<PlayerId, MarketSoldCounters>>;
  ```
- `marketPrices` 永远是当前有效成交价（含操盘书溢价）；UI/债务/未来 AI 都只从它取卖价。`marketBasePrices` 保留常态随机游走结果，操盘书生效期间不变。
- 每轮自然漂移（仅全局 `turn` 回绕且回绕前操盘剩余为 `0`）：
  - `dt = nextInt(rngState, -timberDrift, +timberDrift)` → `timber = clamp(base.timber + dt, timberMin, timberMax)`
  - 再 `dc = nextInt(rngState, -crystalDrift, +crystalDrift)` → `crystal = clamp(base.crystal + dc, crystalMin, crystalMax)`
  - 然后 `marketPrices = marketBasePrices`，并发射 `market:drifted`；不要在同一轮手工写 `Math.random` 或打乱顺序。
- 有效价（操盘书生效时）：`Math.round(base × (1 + manipulatorSurgeRatio))`。以初始 45/92 为例：操盘时卖价 `77/156`；买入价再取 `Math.round(77 × 1.15)=89`、`Math.round(156 × 1.15)=179`。这些示例只用于测试理解，规则值必须读冻结配置。
- 依赖图说明：若把 `resolveWeatherForTurn` 放在 `economy.ts`，`state.ts` 为 R1 初始天气而导入它是运行时依赖，但 `economy.ts` 对 `state.ts` 只有 `import type`（会被擦除），不形成运行时循环。为遵守既有目录树，本 Story 采用该做法；如代码审查仍要求零类型级环，可把纯天气 helper 移到叶子模块（属等价实现，不改变验收）。
- 新增领域事件建议字段：`weather:changed { turn, from, to }`、`market:drifted { turn, timber, crystal }`、`market:traded { playerId, resource, side, quantity, unitPrice, total }`、`market:manipulatorActivated { playerId, turnsRemaining }`、`market:manipulatorExpired { turn }`、`mystery:resolved { playerId, nodeId, eventId, choice }`；字段全部为纯数据，`turn` 均指新回合 `nextTurn`（激活事件可选带当前 turn）。
- 交易：`SELL` 增加金币 `marketPrices[res] × quantity` 并减少对应资源、增加 actor 的已售计数；`BUY` 减少金币 `buyPrice × quantity` 并增加对应资源。通用校验通过后按“数量（`Number.isInteger(q) && q > 0`）→ SELL 常规限售 → SELL 资源量/BUY 现金”返回首个错误并携带 `shortfall`；`solo` 只对 `isHuman` 执行限售，`multiplayer-symmetric` 对全部玩家执行限售；无论是否受限，成功交易都记录到 actor 的计数器中。
- 限售仅在全局回合回绕时清零（`marketSoldThisRoundByPlayer` 对每个 PlayerId 重置为 `{timber:0,crystal:0}`）。在人类回合之间切换 AI 时不清零。
- 操盘书时间线（示例）：
  - R3 激活：剩余 `3`，生效价 `round(base×1.7)`；当回合计数为第 1 回合。
  - 进入 R4：剩余 `2`，价格仍为生效价；不漂移、不消耗市场漂移 RNG。
  - 进入 R5：剩余 `1`，仍生效；不漂移。
  - 进入 R6：剩余 `0`，恢复 `marketPrices = marketBasePrices`，发射 expired；本次边界不漂移。
  - 进入 R7：恢复正常自然漂移。
  - 若在生效时再次派发 `USE_MARKET_MANIPULATOR`：返回 `ITEM_ALREADY_ACTIVE`，不扣道具不重置回合。
- 使用 `USE_MARKET_MANIPULATOR` 的校验顺序：阶段/无挂起 → 是否**已生效** → 是否持有至少 1 件 → 扣 1 件 + 激活。这样已生效时库存为 0 也稳定返回 `ITEM_ALREADY_ACTIVE`；`ITEM_NOT_OWNED` / `ITEM_ALREADY_ACTIVE` 的错误模板需能从 `ERROR_MESSAGE_TEMPLATES` 查到。

### 新回合推进顺序（防止两条路径分叉）

1. `tickFacilityCooldowns(state)`（既有）；
2. 用 `resolveWeatherForTurn(nextTurn, config)` 得出新天象，与旧值不同则发出 `weather:changed { turn: nextTurn, from, to }` 并写入；
3. 推进市场：若旧 `marketSurgeTurnsRemaining > 0` → 减 1；若仍 > 0，保持生效价；若变成 0，恢复 `marketBasePrices` 并发出 `market:manipulatorExpired { turn: nextTurn }`；否则执行自然漂移（消费 timber/crystal 两个 RNG）并发出 `market:drifted { turn: nextTurn, … }`；
4. 重置所有玩家的 `marketSoldThisRoundByPlayer` 为 0/0；
5. 各路径按既有规则设置下一行动者、重置该玩家的回合标记与 `turn = nextTurn`，发射 `turn:started`（`weather` 必须是新值），随后按既有顺序征收远征税并判定胜负。共享新回合函数只负责第 1–4 步；不要把下一玩家标记重置扩大为重置全员远程额度。

- 上述逻辑应封装为单一共享函数（如 `advanceGlobalRound`），在 `END_TURN` 的 `wrappedRound === true` 分支及 `advanceTurnAfterBankruptcy` 的每次回绕分支调用；不要在任一分支手写第二套天气/漂移代码，也不要在 helper 之外保留原有 `tickFacilityCooldowns` 调用（必须替换，而不是叠加）。
- `advanceGlobalRound(state, nextTurn, config, events)` 必须把 `nextTurn` 显式传给所有新回合事件；不要先读取 `state.turn` 再在事件之后才更新回合数，否则 `weather:changed` / `market:*` 的 `turn` 会落后一轮。测试直接断言事件顺序及各事件的 `turn`。
- 初始 R1 的市场首次初始化不调用回绕逻辑，不预先漂移；初始天气由 `resolveWeatherForTurn(1, config)` 得出（默认 `clear`）。
- 现有 `tickFacilityCooldowns` 由共享函数在每次回绕时统一调用一次；星门/险地等无冷却设施不受影响。不要改变远征税的免税逻辑或回合初胜利检测顺序。

### Canonical Mystery Event Library

以下 12 个事件必须原样作为 `MYSTERY_EVENTS` 的数据依据。`SAFE` 为第一项、`RISKY` 为第二项（内部枚举用于命令，UI 显示每项的动作名、简短描述字段与自动生成的效果预览）。概率为 `nextFloat(rngState) < chance` 的百分比（即 0.55 表示 55% 成功）；效果按表格从左到右执行。

| ID | 标题 | SAFE：动作 → 效果 | RISKY：动作 → 效果 |
|---|---|---|---|
| `starlight_coffer` | 远古星界秘匣 | 稳妥搜刮 → `+200 金币`，`+1 随机道具` | 深挖核心 → **55%** 成功：`+1 随机遗物`，`+2 秘晶`；否则损失至多 `240 金币` |
| `geomancer_scroll` | 浮空地貌师的密卷 | 领取建桥/断桥令 → `+1 bridge_decree`，`+1 建材` | 领取地貌重塑卷 → `+1 terraform_scroll`，`+1 秘晶` |
| `relic_auction` | 浮空秘宝暗拍会 | 出价 480 拍下 → 若现金 ≥480：`-480 金币`、`+2 秘晶`、`+1 随机遗物`、`+1 随机道具`；否则 `+180 金币` | 放弃竞拍 → `+1 buyout_coupon`，`+2 建材` |
| `skywhale_stranding` | 云鲸搁浅的馈赠 | 收集浮晶碎屑 → `+2 秘晶` | 钻进旧货舱寻宝 → **50%**：`+1 随机遗物`，`+2 秘晶`；否则损失至多 `300 金币` |
| `thunder_forge` | 雷匠的熔炉 | 帮忙鼓风 → `+220 金币` | 以余火淬炉 → **50%**：`+1 随机道具`；否则损失至多 `260 金币` |
| `lost_cartographer` | 迷航制图师 | 收下备份航图 → `+1 随机道具` | 押注藏宝点 → **45%**：`+280 金币`；否则损失至多 `220 金币` |
| `smuggler_ledger` | 走私账本 | 把账本交给商会 → `+230 金币` | 照账本追债 → **55%**：`+2 秘晶`；否则损失至多 `200 金币` |
| `fog_market` | 雾中鬼市 | 取走摊上的秘晶 → `+2 秘晶` | 替摊主守夜试胆 → **50%**：`+1 随机道具`；否则损失至多 `180 金币` |
| `echoing_well` | 枯井下的回声 | 打捞井口木料 → `+3 建材` | 顺绳下井 → **45%**：`+1 随机道具`；否则损失至多 `160 金币` |
| `astral_tidepool` | 星潮浅滩 | 采集星砂 → `+2 秘晶` | 踏潮捞宝 → **45%**：`+1 随机遗物`，`+1 秘晶`；否则损失至多 `300 金币` |
| `bone_dice_gambit` | 骨骰赌局 | 见好就收 → `+180 金币` | 与守隙人对赌 → **50%**：`+280 金币`；否则损失至多 `300 金币` |
| `sunken_bell_altar` | 沉钟下的供台 | 敲钟祈福 → `+1 随机道具` | 取走供台遗物 → **40%**：`+1 随机遗物`，`+2 秘晶`；否则损失至多 `280 金币` |

- 标题/描述/动作名可用简短中文文案，但 `ID`、两列效果、概率与金额必须与本表一致；建议把本表下方列出的 `MysteryEffect` 存为数据数组，由 `src/engine/mystery.ts` 统一解释，并在 UI 经由同一解释器生成效果预览。
- 9 个新事件必须通过数据不变量测试，分档按互斥优先级判定（避免“遗物+秘晶”同时命中两个谓词）：**SAFE** 只允许一个非零奖励类别——`gold∈[150,300]`，或 `randomItem=1` 且其它资源/金币为 0，或 `timber∈[1,3]` 且其它奖励为 0，或 `crystal∈[1,2]` 且其它奖励为 0；**RISKY 成功态** 先按 `randomRelic>0` 归类为“`randomRelic=1` 且 `crystal∈[1,2]`、无金币/道具”，否则若 `randomItem>0` 则必须 `randomItem=1` 且无金币/结晶/遗物，否则若 `gold>0` 则必须 `gold≤300` 且无其它奖励，否则只能为 `crystal∈[1,2]` 且无其它奖励；失败态必须只有 `loseGoldUpTo≤300`。经典 3 个事件按表保留原型设定，不受新事件档位断言约束。
- `gdd.md` 的早期简写“3 选 1 二选一奇遇事件”是历史口径；以 `gdd.md` 第 200 行与 `epics.md` Epic 2 Story 2.1 的“10–12 个事件库、每个事件二选一”作为本 Story 的最终口径。
- “损失至多 N 金币”= 扣 `min(玩家当前 cash, N)`，绝不进入 `DEBT_LIQUIDATION`、绝不产生负现金；`ifAffordable` 的现金判断只看条件发生时的 `cash`，暗拍会资金不足直接走 `else +180`，不先扣 480。
- “`+1 随机道具/遗物`”沿用现有 helper（背包满时随机道具转 `80🪙`；10 遗物齐全时随机遗物转 `+3💎 +350🪙`）。固定道具也必须在授予瞬间检查 8 件上限；满包时该件转 `80🪙`，同选项的其它资源仍正常发放。
- 结算顺序建议：`gold → timber → crystal → 固定道具 → 随机道具 → 随机遗物`（按每项效果数组实际顺序执行）；概率分支只调用一次 `nextFloat`，再执行成功/失败子数组。事件抽取与随机奖励的 helper 调用会按实际分支推进 `state.rngState`，禁止 `Math.random`；满包/满遗物兜底不进入 `pickOne`、不要补 dummy RNG 调用。
- 类型建议：
  ```ts
  export type MysteryEffect =
    | { readonly kind: 'grantGold'; readonly amount: number }
    | { readonly kind: 'grantTimber'; readonly amount: number }
    | { readonly kind: 'grantCrystal'; readonly amount: number }
    | { readonly kind: 'grantFixedItem'; readonly itemId: ItemId }
    | { readonly kind: 'grantRandomItem'; readonly count: number }
    | { readonly kind: 'grantRandomRelic'; readonly count: number }
    | { readonly kind: 'loseGoldUpTo'; readonly amount: number }
    | { readonly kind: 'gamble'; readonly chance: number; readonly success: readonly MysteryEffect[]; readonly failure: readonly MysteryEffect[] }
    | { readonly kind: 'ifAffordable'; readonly goldCost: number; readonly then: readonly MysteryEffect[]; readonly otherwise: readonly MysteryEffect[] };
  ```
  `ifAffordable` 在现金足够时先扣 `goldCost`，再执行 `then`；否则执行 `otherwise` 且不扣费。`grantRandomItem`/`grantRandomRelic` 的 `count` 逐次调用现有 helper，保持这些 helper 的满包/满遗物行为。

### 道具元数据（`ITEM_DEFINITIONS` 的 12 个 ID 与市场价）

| ItemId | 名称 | 市场价 | 备注（简述必须对齐最终 GDD） |
|---|---|---:|---|
| `remote_dice` | 遥控骰子 | 280 | 指定 1–6 步（不含随机掷骰） |
| `double_dice` | 双倍充能骰 | 240 | 投 2d6，每经过 1 格 `+35🪙` |
| `quantum_teleport` | 量子传送石 | 320 | 选己方领地/设施/起锚港；遵循设施冷却；回港 `+240🪙+1🪵` 且不触发印章清算 |
| `absolute_barricade` | 绝对路障 | 220 | 仅当前脚下；截停其他经过者；不拦放置者本人 |
| `bridge_decree` | 建桥/断桥令 | 360 | 仅当前脚下所衔接的浮桥桥头开关该浮桥 |
| `terraform_scroll` | 地貌重塑卷 | 340 | 仅当前脚下；可改金/林/晶/沼泽；不可改起锚港/星门/检查点 |
| `plunder_drone` | 黑市掠夺蜂 | 300 | 锁定净现金最高对手；夺 18% 金币 `+2🪵 +1💎`；护盾可挡 |
| `damage_shield` | 减伤护盾 | 310 | 上限 3 层；高租可减免 50%（上限 600🪙）或保留；险地/掠夺蜂全免 |
| `market_manipulator` | 市场操盘书 | 260 | 全图建材/秘晶物价 `+70%` 持续 3 回合；本 Story 实现其激活效果 |
| `harvest_surge` | 丰收大爆发 | 380 | 2× 基准产出；无地保底 `+320🪙 +2🪵 +1💎` |
| `buyout_coupon` | 强买折价券 | 350 | 下次强买金币 65 折、秘晶 -2 |
| `rps_robot` | 自动猜拳机器人 | 440 | 仅脚下部署；任何路过/停留者比骰；平局机器人赢；输者反向缴 42🪙 入奖池，赢者摧毁并独吞 |

- 只新增元数据；**不要在 Story 2.1 实现其余 11 件道具的行为、S07 完整背包或使用指令**（Story 2.2 负责）。本 Story 通过 `USE_MARKET_MANIPULATOR` 提供操盘书的最小可玩入口；后续可在统一 `USE_ITEM` 中复用同一纯激活函数，不得重复写价格/回合逻辑。
- 黑市走私摊道具价格不乘操盘书 `+70%`（操盘书在本作口径中是建材/秘晶实时市价溢价）；「黑市 VIP」7 折属于 Story 2.3 的天赋，本 Story 不实现折扣。

### 架构合规与质量护栏（必须遵守）

- **物理单向依赖**：本次新增的 `mystery.ts` 属于 `src/engine/`，只能依赖 `config/types` 与引擎内部纯模块；不得 import React/Pixi/Zustand/UI/renderer/storage/audio/DOM/`window`/`localStorage`/`setTimeout`；不得新增 `Math.random`、`fetch`、动态 import。
- **Result 而非 throw**：所有规则层拒绝返回 `Result<T, GameError>`；`nextInt`/`nextFloat` 只接收合法范围，事件/命令校验不能依赖会抛异常的越界调用。UI 只展示 `lastError` 的模板格式化结果。
- **纯状态**：`GameState` 新字段全部为 plain JSON；更新保持不可变（spread 新对象），不保存 `Date`、Set、Map 或函数。沿用 `state.rngState` 的显式推进；新激活/漂移/事件抽取/概率分支都必须在同一指令序列下可复现。
- **单一事实源**：市场初始值、漂移幅度、区间、加价、限售、操盘倍率/时长、天气周期/顺序、盲盒价格、道具价格、事件效果与概率全部放 `src/config/`；UI 不硬编码数字或效果。数值显示使用现有 `formatTemplate` 与 numeric token。
- **单层 UI 纪律**：抽屉只由 `uiStore.activeDrawer` 控制；任何 `pendingInteraction` 仍由既有 S12/S14 等单层结构承接。打开市场抽屉后若派发掷骰/结束回合或出现挂起，自动收起。
- **无原生系统 Emoji、无外链 CDN、无新依赖**：沿用现有 React `19.3.1`、PixiJS `8.23.0`、Tailwind `4.3.5`、Vite `8.4.4`、TypeScript `7.0.2`、Zustand `5.1.0`、Zod `4.6.7`、Vitest `5.1.2`；本 Story 无需安装包。
- **开发环境 MCP**：若当前开发环境提供了 Context7 或 Chrome DevTools MCP，可用来核对 API/进行手工 UI 验证；它们不是运行时依赖，不得将 MCP 配置或外部脚本带入生产包。

### Previous Story Intelligence / Git Intelligence

- 直接前序 Story 1.6 已完成可玩垂直切片：`PlayableBoardView` 已接入 `useGameStore`、`LocalSessionTransport`、现有 S11/S12/S14/S17 弹窗；`BoardRenderer` 与相机在 React 外订阅 store。不要重做 UI 架构或直接调用引擎。
- Story 1.5 已明确：`RESOLVE_DEBT` 的抛售不受常规限售，且 `marketPrices` 同时服务债务与后续黑市；保留这一语义并让它自动吃到操盘书有效价。挂起恢复契约 `PendingInteraction` 不要被本 Story 的新交互破坏。
- Story 1.4 已实现天气对 `calculateNodeYield` 的三资源乘区与 `settleHarbor` 汇总；本 Story 只新增轮换/解析，不要在 harbor 层再次乘天气。
- 最近提交：`5a062ca story1-4&5&6`（19 文件、规则/测试/UI 一起落地）、`bbcbf71 story1-3`、`5d79c90 story1-2`、`8b62497 story1-1`；项目一贯做法是同一 Story 内补齐纯引擎、命令、事件、Vitest 与（若需要）UI，然后把 `sprint-status.yaml` 从 `backlog` 推进到 `ready-for-dev`→后续开发状态。保持现有命名/缩进/测试 `makeState` 风格；新增必填 `GameState` 字段只改工厂，不要让旧测试夹具手写不完整对象。
- 现有 `movement.test.ts` 中黑市测试主要断言库存满、盲盒缺钱保底与奇遇事件类型；改代码后这些回归必须继续通过，并补上“报价按道具原价、3 件不重复”的新断言。
- 现有一处盲盒价格双源：`settlement.ts` 导出硬编码 `BLACK_MARKET_BLIND_BOX_PRICE = 140`，reducer 也直接引用它。新增配置项后必须同步移除/改写这处常量及 reducer 中的引用，并让 `pending.blindBoxPrice` 成为挂起期间的唯一显示与收费口径；否则自定义 `BalanceConfig` 会出现“横幅显示新价、实际仍收 140”的漂移。默认 140 只是配置值，不是代码常量。
- 盲盒的“满包”处理与奇遇奖励不同：奇遇随机道具走 `grantRandomItem` 的既有满包 `+80🪙` 兜底，但黑市盲盒必须在收费前预检 `items.length >= MAX_INVENTORY_SIZE` 并返回 `INVENTORY_FULL`、不扣费；不要先扣 140 再调用 helper 导致返回 80 金币。缺钱（`cash < pending.blindBoxPrice`）分支优先，即使满包也发 `+1🪵` 并关闭摊位。
- 既有 `END_TURN` 与 `advanceTurnAfterBankruptcy` 都各自调用 `tickFacilityCooldowns`；接入共享新回合函数时必须**替换**这两处调用，不能在保留旧调用的同时在 helper 里再 tick 一次，否则所有设施冷却每轮递减两次。共享函数只负责一轮递减，`END_TURN` 和破产跳过路径都只调用它一次。
- React 接线必须避免闭包/首帧漏关：现有全局 `Space` 监听在 `PlayableBoardView.tsx`；掷骰/结束回合的点击与 `Space` 路径都要先关闭 `activeDrawer`（或将抽屉状态纳入 handler 的依赖/读取 `useUiStore.getState()`），并给抽屉渲染加 `pending === null` 门控。`startNewGame` 时也要清空 `activeDrawer`（可在按钮 handler 中调用 `useUiStore.getState().closeDrawer()` 或由 `uiStore` 订阅新局动作），避免旧抽屉带入下一局。
- Story 2.1 的 S08 必须能独立玩到操盘书效果：抽屉标题区提供“使用操盘书（持有 N）”按钮并派发 `USE_MARKET_MANIPULATOR`，不是只读倒计时；完整 S07 留到 Story 2.2。桌面 `2` 切换、点地图空白/移动标题栏下滑/`Esc`/关闭按钮都应关闭抽屉，且开合不阻止 `Space` 操作。

### 最新技术核验（2026-12-21，仅用于避免过时用法）

- 本 Story 不引入新库；现有版本在 `package.json` / `pnpm-lock.yaml` 中已锁定。网络核验确认 Vitest 当前 5.1 系列（本仓库 `5.1.2`，参考[Vitest 5.1 发布说明](https://vitest.dev/blog/vitest-5-1)）、React 19.3 系列官方发布（本仓库 `19.3.1`，参考[React 19.3](https://react.dev/blog/2026/09/09/react-19-3)）、Tailwind v4.3 系列（本仓库 `4.3.5`，参考[Tailwind CSS v4.3](https://tailwindcss.com/blog/tailwindcss-v4-3)）以及 PixiJS `8.23.0` 发布页（[PixiJS v8.23.0](https://github.com/pixijs/pixijs/releases/tag/v8.23.0)）。
- 继续使用现有 `pnpm test`（Vitest run）与 `pnpm build`（`tsc --noEmit && vite build`）；不要为本 Story 升级依赖、改造测试框架或引入新的随机/状态库。Vitest 的 `--changed`/`--since-last-run` 等增量选项不需要启用，验收仍以完整 `pnpm test` 为准。
- 规则/UI 的交互仍用现有 React 19 + Zustand + Tailwind v4；没有新的浏览器 API 依赖。状态随机性继续使用项目自有 Mulberry32，不引入 `crypto`/`Math.random`。

### Project Structure Notes

- 新建：`src/engine/mystery.ts`（纯奇遇解释器）、`src/state/uiStore.ts`（最小抽屉状态）、`src/ui/drawers/MarketDrawer.tsx`（S08 最小壳）、`tests/engine/marketWeatherMystery.test.ts`（或按主题拆成两个测试文件）。
- 修改：`src/config/{balance,entities,copyTemplates}.ts`、`src/types/{ids,result}.ts`、`src/engine/{state,commands,events,economy,settlement,reducer}.ts`、`src/ui/PlayableBoardView.tsx`、`tests/engine/movement.test.ts`（仅黑市相关补齐）。
- **架构偏差说明**：`game-architecture.md` 目录树未单独列出 `engine/mystery.ts`；把 12 事件解释器单独成纯模块是低风险单一职责拆分，仍属 engine→config→types 方向，不新增层、不引入框架依赖，优先于把大量数值分支塞进 `reducer.ts`。`uiStore.ts` 与 `ui/drawers/` 已在架构目录树中预留。
- 不要修改 `src/config/mapArchipelagoV2.ts`、地形/路径/浮桥结构或本 Story 无关的结算模块；不要为本 Story新增存档 schema（持久化 Story 4.1 再接）。

### Project Context Rules

- 必读 `_bmad-output/project-context.md`，尤其：`src/engine/`/`src/ai/` 禁 import React/Pixi/Zustand/UI/renderer/storage/audio/浏览器全局；UI 只经 `state → runtime/transport.ts` 派发。
- `GameState` 必须 100% 纯 JSON 可序列化；`PendingInteraction` 是显式可序列化挂起，不得用 `await openModal()` 或回调阻塞结算。
- 四层 SSOT：结构常量 `constants.ts`、可调平衡 `balance.ts`、端侧参数 `platform.ts`、玩家偏好 settings；禁止在 UI/渲染硬编码规则数值/文案，价格/天气/事件数值全部走 config + 纯函数。
- 禁止裸 `Math.random()`（含新 `mystery.ts`）；所有随机分支用 `state.rngState` 并写固定种子单测。
- 规则/存储层以 `Result<T, GameError>` 表达拒绝，不 throw；错误模板从 `copyTemplates.ts` 读。
- 单层互斥 UI；抽屉与模态最多一个，新 `uiStore` 用单一枚举；保留现有 S12/S14 的窥视地图与 `Space`/`Esc` 行为。
- Tailwind v4 CSS-first 令牌、本地字体栈、数字 `tabular-nums`、44px 热区、安全区辅助类；正式 UI 不渲染系统 Emoji、不引入外链 CDN。
- 测试用 Vitest 5.1.2 Node 环境；随机测试固定种子；`boundaries.test.ts` 必须继续通过。
- 不引入 `@pixi/react`、不写旧 `tailwind.config.js`、不使用 `Math.random` 或新第三方依赖；不改动与 Story 2.1 无关的过路费/强买/远征税/胜负规则。

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 2.1：全局浮空黑市波动、4 种三资源天象与 10–12 个奇遇裂隙事件库]
- [Source: _bmad-output/planning-artifacts/gdds/gdd-DaFuWen-2026-12-18/gdd.md#Resource Systems（全局浮空黑市行情）]
- [Source: _bmad-output/planning-artifacts/gdds/gdd-DaFuWen-2026-12-18/gdd.md#战略实体与地形节点（12 类地形与 12 件道具）]
- [Source: _bmad-output/planning-artifacts/gdds/gdd-DaFuWen-2026-12-18/gdd.md#Core Gameplay（4 种天象天气与回港清算口径）]
- [Source: _bmad-output/game-architecture.md#状态管理与 React / PixiJS 桥接（D1）；单一事实源（D2）；测试与无头模拟（D7）]
- [Source: _bmad-output/game-architecture.md#N1 · 挂起恢复式结算管线（Suspendable Settlement & Debt Continuation）]
- [Source: _bmad-output/game-architecture.md#强制架构依赖边界（Architectural Boundaries）]
- [Source: _bmad-output/project-context.md]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-DaFuWen-2026-12-18/DESIGN.md#Components（drawer-panel / context-decision-modal）]
- [Source: _bmad-output/planning-artifacts/ux-designs/ux-DaFuWen-2026-12-18/EXPERIENCE.md#S08 浮空黑市；State Patterns]
- [Source: code_artifact.html#openBlackMarketShopModal / openMysteryModal（仅作原型参考，最终以本 Story 与 GDD 口径为准）]
- [Source: _bmad-output/implementation-artifacts/1-4-resources-stamps-harbor-settlement-buy-upgrade.md；1-5-additive-toll-buyout-tax-debt-liquidation.md；1-6-cash-victory-endless-vertical-slice.md]
- [Source: _bmad-output/implementation-artifacts/sprint-status.yaml#Epic 2]
- Web: [Vitest 5.1 release notes](https://vitest.dev/blog/vitest-5-1) · [React 19.3](https://react.dev/blog/2026/09/09/react-19-3) · [Tailwind CSS v4.3](https://tailwindcss.com/blog/tailwindcss-v4-3) · [PixiJS v8.23.0](https://github.com/pixijs/pixijs/releases/tag/v8.23.0)

## Dev Agent Record

### Agent Model Used

DeepSeek Harness — deepseek-v4.1-flash-1214

### Debug Log References

- `pnpm test`：10 个测试文件、65 条用例全部通过（Story 2.1 新增 25 条，原有 40 条无回归）。
- `pnpm build`：`tsc --noEmit && vite build` 通过；Vite 8.4.4，787 个模块转换；仅沿用既有的 `>500 kB` chunk 体积警告。
- 无头浏览器烟雾测试（Chrome headless + CDP，本地 Vite `http://127.0.0.1:5174`，30 项断言全部通过）：覆盖 S08 开合、键盘 `2`/`Esc`、地图空白 `pointerdown` 关闭、买卖成交与 15% 加价、操盘书按钮/倒计时/价格切换、S12 三件报价购买，以及 S12 奇遇标题、选项和 SAFE 结算。为隔离验证，烟雾脚本通过 store 注入操盘书与两个挂起态；DOM 点击与 `dispatchCommand` 路径为真实执行。
- `pnpm sim` 未执行：仓库当前不存在 `scripts/simulate.ts`（Story 5.1 范围）；本 Story 只新增配置字段与默认值，未调整既有 `N-1`～`N-6` 数值。

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created
- 建立唯一冻结元组 `ITEM_IDS`/`MYSTERY_EVENT_IDS`/`MARKET_RESOURCES`，补齐 12 件道具元数据与 12 个奇遇事件（3 经典 + 9 新）；事件效果由 `engine/mystery.ts` 的声明式解释器执行，并生成动态选项预览。
- 完成黑市常态/有效价双轨、每轮种子漂移、+15% 买入价、人类 3🪵/2💎 限售、债务抛售豁免、`TRADE_MARKET` 与 `USE_MARKET_MANIPULATOR` 指令，以及操盘书 +70%/3 回合生命周期与到期不消费漂移 RNG 的边界。
- 完成每 3 全局回合确定性天气轮换、`weather:changed` 与 `turn:started.weather` 同步；`END_TURN` 与 `advanceTurnAfterBankruptcy` 共用 `advanceGlobalRound`，替换原先两处独立冷却 tick。
- 完成走私摊 3 件不放回抽取、道具原价购买、盲盒价格/保底均走 `BalanceConfig`（删除硬编码收费常量）、满包 `INVENTORY_FULL` 与缺钱保底优先语义。
- 完成 S08 `MarketDrawer`、`uiStore` 单一抽屉、顶栏操盘书徽标、键盘/点击/下滑/挂起自动关闭，并将 S12 走私摊与奇遇弹窗改为配置驱动；保留既有窥视地图、Space/F/M、债务与胜负交互。
- 新增 `tests/engine/marketWeatherMystery.test.ts` 25 条确定性测试，覆盖价格/交易/限售/操盘书/天气/走私摊/12 事件与数据不变量；全量 65 条测试与生产构建通过。

### File List

- `_bmad-output/implementation-artifacts/2-1-black-market-weather-mystery-events.md`（修改：Status、Tasks、Dev Agent Record）
- `_bmad-output/implementation-artifacts/sprint-status.yaml`（修改：Story 2.1 → review）
- `src/config/balance.ts`（修改）
- `src/config/copyTemplates.ts`（修改）
- `src/config/entities.ts`（修改）
- `src/types/ids.ts`（修改）
- `src/types/result.ts`（修改）
- `src/engine/commands.ts`（修改）
- `src/engine/events.ts`（修改）
- `src/engine/state.ts`（修改）
- `src/engine/economy.ts`（修改）
- `src/engine/mystery.ts`（新建）
- `src/engine/settlement.ts`（修改）
- `src/engine/reducer.ts`（修改）
- `src/state/uiStore.ts`（新建）
- `src/ui/PlayableBoardView.tsx`（修改）
- `src/ui/drawers/MarketDrawer.tsx`（新建）
- `tests/engine/marketWeatherMystery.test.ts`（新建）

### Change Log

- 2026-12-21: 实现 Story 2.1 黑市波动、市场操盘书、4 种天象轮换、黑市走私摊、12 个奇遇事件库与 S08/S12 数据驱动 UI；`pnpm test` 65/65、`pnpm build` 与 30 项无头浏览器烟雾检查通过，状态更新为 `review`。
