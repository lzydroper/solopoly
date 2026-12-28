# 浮空秘藏（Solopoly）

《浮空秘藏》是一款基于手绘羊皮纸与星海双主题的硬核异形大富翁策略网页游戏，支持单机前瞻 AI 对局与基于 Cloudflare Durable Objects 的好友房间实时同步联机。

- **线上体验**：`https://solopoly.tlragso.cc.cd` / `https://solopoly.tlragso.workers.dev`

## 核心特性

- **异形六岛浮空拓扑 & 过程化地图**：内置《浮空群岛 v2.0》《双环星轨群岛》《新月裂谷星链》3 张主题异形地图（64–72 格、7–8 座动态浮桥、10 处秘境）以及基于 Mulberry32 的确定性种子过程化地图生成器。
- **深度策略闭环**：5 维资源、区域盖章回港爆发清算、连携与 Lv.4 双分支进化（要塞 / 奇观）、12 件纯探索战术道具（含脚下布防与自动猜拳机器人）、10 件永久遗物、5 阶宝库与 3×3 天赋树、交互式债务赎身。
- **公平前瞻 AI**：零暗箱作弊的 5 位差异化性格 AI（1–5 人可配），完整遵循与玩家一致的规则、费用与冷却约束。
- **好友房间实时联机**：房间码邀请（`?room=CODE`）、空位补 AI、对称规则切换、可配置回合倒计时（含不限时模式）、超时 AI 托管、指数退避断线原位重连与 6 条预设桌游快捷短语。
- **双端沉浸与零外部 CDN**：React 19 + PixiJS 8 分层画布、全套内联手绘 SVG 资产、Web Audio 合成音效 + 4 首本地流式 BGM、本地三键隔离 Zod 存读档、全量严格 CSP（`default-src 'self'`）。

## 航海玩法与操作

- 在大厅展开「自定义规则」选择航海规则。好友房由房主设置。默认「经典」兼容原有存档。「群岛争夺」每 6 轮开启潮汐航线，「星海风暴」每 4 轮开启，并加快天气轮换。两种模式都提前 1 轮预告，开通 2 轮。
- 点击地块设为目的地。岔路中悬停或点方向按钮预览，再点「出发」。实线表示确定路段，虚线表示后续分支。点地图亮圈或按对应数字键可直接选路。遇到机器人或敌方路障时，预览止于该格。
- 点击顶栏印章查看回港步数和预估收益。扩展规则要求恰好带着本期两枚指定印章回港。默认用 100 金币兑换 1 秘晶，也可在自己的回合掷骰前或结算后改选 3 建材或保留金币。每 3 轮末，持有指定未抵押地块可获 2 建材。双胜利下，成功强买达到目标 80% 的首富领地可获 1 建材，全场每轮一次。
- 在其他玩家行动时可以查看道具、黑市、领地和天赋。数字键 1 至 4 打开相应面板，F 聚焦棋子，M 查看全图，空格掷骰或结束回合。「收藏图鉴」的道具页收录了组合用法。
- 好友局选中地块后可发送标记，接收方可以点击定位。标记与快捷短语共用 4 秒冷却。结算时可点名场面回看金币曲线，或将纪念票保存为本地 PNG。曲线保留最近 120 个完整轮次及当前轮，旧存档从升级后开始记录。

[查看 1,440 局模拟结果和复现步骤](docs/voyage-playtest.md)

## 技术栈

| 层级 | 技术选型 |
| --- | --- |
| 前端与状态 | React 19, TypeScript, Tailwind CSS v4, Zustand v5, Zod v4 |
| 地图渲染与音频 | PixiJS v8 (`pixi.js/unsafe-eval`), 自研 Web Audio SFX + HTMLAudio BGM |
| 构建与测试 | Vite v8 (Rolldown), Vitest v5 |
| 联机与托管 | Cloudflare Workers Static Assets + Durable Objects (SQLite Storage) |

## 本地开发与常用命令

环境要求：**Node.js >= 22.18**、**pnpm**。

```bash
# 安装依赖
pnpm install

# 启动本地前端开发服务器
pnpm dev

# 运行全量单元测试（Vitest）
pnpm test

# 严格类型检查 + 生产构建（输出至 dist/）
pnpm build

# 全量验收门禁（测试 + 构建）
pnpm verify

# 体积、零 CDN、DEV Tree-Shake 与架构红线硬预算审计（需先执行 pnpm build）
pnpm audit:budget

# Cloudflare Worker / Durable Object 独立类型检查
pnpm exec tsc -p workers/tsconfig.json --noEmit

# 无头百局平衡模拟（支持指定地图与过程化种子）
pnpm sim
pnpm sim --map twin_rings_v1 --games 100
pnpm sim --map procedural --map-seed sky-voyage-1 --games 100
pnpm sim --voyage storm --map archipelago_v2 --games 24 --ai 4 --seed voyage-matrix-v1 --json
```

## 架构分层

项目严格遵循单向依赖边界（由 `tests/engine/boundaries.test.ts` 与 `pnpm audit:budget` 静态守卫）：

```text
src/ui & src/renderer -> src/state -> src/runtime -> src/ai -> src/engine -> src/config -> src/types
```

- `src/engine/` 与 `src/ai/` 保持 100% 纯函数与确定性 PRNG（零 `Math.random()`、零 DOM/网络依赖），在客户端与 `workers/RoomDurableObject.ts` 权威服务端之间直接复用。
- `workers/worker.ts` 负责 `/api/*` 与 `/ws/*` 路由转发及请求体大小守卫，其余静态资源交由 Workers Static Assets（`dist/` + `public/_headers`）托管。

## 部署说明

项目通过 `wrangler.jsonc` 配置为 Cloudflare Workers Static Assets + SQLite Durable Objects（绑定 `ROOMS` -> `RoomDurableObject`）。推送至主分支后由 Cloudflare Git 集成自动执行 `pnpm build` 并部署。
