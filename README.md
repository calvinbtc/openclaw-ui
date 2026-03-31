# OpenClaw UI

面向 **OpenClaw / OpenClaw Gateway** 的可视化控制面板：既可连接**本机部署**的 OpenClaw，也可连接**局域网或远程服务器**上的 OpenClaw，通过本仓库自带的 **Node 后端**与目标 Gateway 建立 WebSocket / RPC 连接。

> 更细的操作说明见 [`docs/使用手册.md`](docs/使用手册.md)；产品需求见 [`docs/PRD.md`](docs/PRD.md)。

## 项目简介

- **定位**：这是一个面向 OpenClaw 的统一运维与操控入口，用来连接、查看、控制、配置本地或远程 OpenClaw 实例，便于「看得见、管得住、调得动」。
- **部署关系**：控制面板和 OpenClaw 可以安装在**同一台机器**，也可以安装在**不同机器**；关键是面板能稳定连接目标 Gateway。
- **核心能力**：实时监控 OpenClaw 状态、查看 OpenClaw 宿主机资源、管理 Agent / 子代理、发起任务、追踪协作、查看日志与用量。
- **架构**：React 18 + Vite 6 + TypeScript + Tailwind；独立 Express 服务转发 `/api` 与 `/ws`，并作为控制面板连接 OpenClaw Gateway 的桥接层。
- **语言**：界面以中文为主；**系统设置 → 外观** 中可切换语言偏好（存于 localStorage）。

## 技术栈

| 层级 | 技术 |
|------|------|
| 前端 | React、React Router、Zustand、Recharts、Radix UI、Lucide |
| 构建 | Vite、TypeScript |
| 后端 | Express 5、`ws`、通过自定义客户端连接 OpenClaw Gateway |

## 前置条件

1. **Node.js**：建议 **20 LTS** 或更高（需支持原生 `fetch` 等能力）。
2. **OpenClaw Gateway**：本机、局域网或公网可达的 Gateway（默认常见端口 **18789**，以你实际环境为准）。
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

## 自动化测试

核心合并/校验与审计落库逻辑使用 **Node 内置 `node:test`** + **`tsx`** 运行（无需额外测试框架）：

```bash
npm run test
```

## 生产构建

```bash
npm run build
```

产物位于 **`dist/`**。当前后端在检测到 `dist/index.html` 时会自动托管前端静态文件，因此生产环境可直接使用**单进程**启动整套面板：

```bash
npm run start
```

默认对外提供：

- `/` → 控制面板前端
- `/api` → HTTP API
- `/ws` → 浏览器 WebSocket

若你希望长期驻留，可用 `pm2`、`systemd` 或容器编排托管上述进程。

## Docker 部署

### 1. 直接构建镜像

```bash
docker build -t openclaw-ui:latest .
docker run --rm -p 18791:18791 \
  -e OPENCLAW_GATEWAY_URL=ws://192.168.1.196:18789 \
  -e OPENCLAW_TOKEN=你的Token \
  -v ./.openclaw-panel:/app/.openclaw-panel \
  openclaw-ui:latest
```

启动后直接访问：**http://localhost:18791**

### 2. 使用 Docker Compose

先准备 `.env`（或至少导出环境变量）：

```bash
OPENCLAW_GATEWAY_URL=ws://192.168.1.196:18789
OPENCLAW_TOKEN=
SERVER_PORT=18791
```

然后执行：

```bash
docker compose up -d --build
```

说明：

- `docker-compose.yml` 已将容器内端口固定为 `18791`
- `./.openclaw-panel` 会挂载到容器内，用于持久化面板里手动保存的 Gateway 目标地址
- 若 OpenClaw Gateway 与控制面板不在同一容器内，请将 `OPENCLAW_GATEWAY_URL` 改成实际可达地址
- Compose 默认健康检查会请求 `http://127.0.0.1:18791/api/health`

### 3. 反向代理

若需要挂到 Nginx / Caddy / Traefik 后面，只需把同一域名流量全部反代到面板容器即可；无需再单独拆静态站点。若你仍想前后端分离部署，也可以继续只托管 `dist/`，再将 `/api` 与 `/ws` 指向 Node 后端。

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
