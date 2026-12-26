# 浮空秘藏（Solopoly）

《浮空秘藏》是一款基于手绘羊皮纸与星海双主题的硬核异形大富翁策略网页游戏，支持单机前瞻 AI 对局与基于 Cloudflare Durable Objects 的好友房间实时同步联机。

- **线上体验**：`https://solopoly.tlragso.cc.cd` / `https://solopoly.tlragso.workers.dev`

## 核心特性

- **异形六岛浮空拓扑 & 过程化地图**：内置《浮空群岛 v2.0》《双环星轨群岛》《新月裂谷星链》3 张主题异形地图（64–72 格、7–8 座动态浮桥、10 处秘境）以及基于 Mulberry32 的确定性种子过程化地图生成器。
- **深度策略闭环**：5 维资源、区域盖章回港爆发清算、连携与 Lv.4 双分支进化（要塞 / 奇观）、12 件纯探索战术道具（含脚下布防与自动猜拳机器人）、10 件永久遗物、5 阶宝库与 3×3 天赋树、交互式债务赎身。
- **公平前瞻 AI**：零暗箱作弊的 5 位差异化性格 AI（1–5 人可配），完整遵循与玩家一致的规则、费用与冷却约束。
- **好友房间实时联机**：房间码邀请（`?room=CODE`）、空位补 AI、对称规则切换、可配置回合倒计时（含不限时模式）、超时 AI 托管、指数退避断线原位重连与 6 条预设桌游快捷短语。
- **双端沉浸与零外部 CDN**：React 19 + PixiJS 8 7 层画布、全套内联手绘 SVG 资产、Web Audio 合成音效 + 4 首本地流式 BGM、本地三键隔离 Zod 存读档、全量严格 CSP（`default-src 'self'`）。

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
