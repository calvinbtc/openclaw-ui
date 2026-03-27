# OpenClaw UI

面向 **OpenClaw Gateway** 用户的**本地 Web 控制面板**：用中文界面查看 Agent、频道、用量与任务，并通过本仓库自带的 **Node 后端**与 OpenClaw Gateway 建立 WebSocket / RPC 连接。

> 更细的操作说明见 [`docs/使用手册.md`](docs/使用手册.md)；产品需求见 [`docs/PRD.md`](docs/PRD.md)。

## 项目简介

- **终极目标**：① 连接**本地或远程** OpenClaw，**实时监控**网关状态与（目标意义上的）运行环境资源；② 通过面板对 **Agent / 子代理** 发起或编排**任务**。详见 [`docs/PRD.md`](docs/PRD.md) §1.5。
- **定位**：将 Gateway 侧的状态与能力以仪表盘、矩阵、列表等形式呈现，便于「看得见、管得住、调得动」。
- **架构**：React 18 + Vite 6 + TypeScript + Tailwind；独立 Express 服务转发 `/api` 与 `/ws`，与 Gateway 通信。
- **语言**：界面以中文为主；**系统设置 → 外观** 中可切换语言偏好（存于 localStorage）。

## 技术栈

| 层级 | 技术 |
|------|------|
| 前端 | React、React Router、Zustand、Recharts、Radix UI、Lucide |
| 构建 | Vite、TypeScript |
| 后端 | Express 5、`ws`、通过自定义客户端连接 OpenClaw Gateway |

## 前置条件

1. **Node.js**：建议 **20 LTS** 或更高（需支持原生 `fetch` 等能力）。
2. **OpenClaw Gateway**：本机或网络可达的 Gateway（默认常见端口 **18789**，以你实际环境为准）。
3. **配对与 Token**：首次连接可能需在 OpenClaw Control / 网关中**批准设备配对**；若网关要求鉴权，需配置 `OPENCLAW_TOKEN`。

## 安装

```bash
git clone <你的仓库地址> openclaw-ui
cd openclaw-ui
npm install
```

> 也可只开两个终端分别运行 `npm run dev` 与 `npm run dev:server`，效果与 `dev:all` 相同。

## 环境变量

复制示例文件并按环境修改：

```bash
cp .env.example .env
```

| 变量 | 说明 | 示例 |
|------|------|------|
| `OPENCLAW_GATEWAY_URL` | Gateway WebSocket 地址（未在 UI 保存覆盖时的默认值）；也可用 **系统设置 → 连接配置** 写入 `.openclaw-panel/gateway-target.json` 覆盖 | `ws://127.0.0.1:18789` |
| `OPENCLAW_TOKEN` | 网关要求的访问令牌（可选） | |
| `SERVER_PORT` | 本仓库后端 HTTP/WS 端口 | `18791` |

前端开发服务器会将 `/api`、`/ws` 代理到 `SERVER_PORT` 对应的后端（见 `vite.config.ts`）。

## 本地开发

**终端 1 — 前端（默认 <http://localhost:18790>）**

```bash
npm run dev
```

**终端 2 — 后端（默认 <http://localhost:18791>）**

```bash
npm run dev:server
```

或一条命令同时起前后端（`devDependencies` 已含 `concurrently`）：

```bash
npm run dev:all
```

浏览器访问：**http://localhost:18790**。若页面长期显示离线，请检查 `.env` 中 `OPENCLAW_GATEWAY_URL` 是否指向正在运行的 Gateway，并完成配对。

## 生产构建

```bash
npm run build
```

产物位于 **`dist/`**（静态资源）。生产环境需要**同时**提供：

1. **静态文件**：由任意 Web 服务器托管 `dist/`（Nginx、Caddy、对象存储 + CDN 等）。
2. **本仓库后端**：监听 `SERVER_PORT`，对外提供 **`/api`** 与 **`/ws`**（与开发时一致）。

典型做法是用**反向代理**把同一域名下的路径分流，例如：

- `/` → 静态 `dist/`
- `/api` → `http://127.0.0.1:18791/api`
- `/ws` → `WebSocket` 到 `127.0.0.1:18791`

> 当前仓库的 Express 未内置托管 `dist/`，部署时需按上式拆分或使用自研「静态 + API」合并服务。

**运行后端（生产）示例**（需先安装依赖并配置环境变量）：

```bash
npx tsx server/index.ts
```

若你希望长期驻留，可用 `pm2`、`systemd` 或容器编排托管上述进程。

## 端口一览

| 服务 | 默认端口 | 说明 |
|------|----------|------|
| Vite 开发服务器 | 18790 | 仅开发；代理 `/api`、`/ws` |
| 本仓库后端 | 18791 | HTTP API + WebSocket |
| OpenClaw Gateway | 因环境而异（常见 18789） | 由 `OPENCLAW_GATEWAY_URL` 指定 |

## 安全与数据说明

- 网关返回的配置可能包含**脱敏字段**；部分页面采用**本地草稿**（`localStorage`）编辑供应商/频道/矩阵设定，**避免**将脱敏后的占位符整份写回网关导致密钥被覆盖。详见使用手册中的「草稿与网关数据」。
- 勿将 `.env`、Token 提交到版本库。

## 文档索引

| 文档 | 内容 |
|------|------|
| [`docs/使用手册.md`](docs/使用手册.md) | 功能模块说明与日常操作 |
| [`docs/PRD.md`](docs/PRD.md) | 产品需求与规划 |

## 许可证

由项目维护者指定；若仓库中尚未包含许可证文件，使用前请与维护者确认授权范围。
