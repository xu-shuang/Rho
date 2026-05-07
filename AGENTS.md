# Rho 项目说明

## 项目概览

这是一个本地运行的 Rho 多账号 Funding 自动化调度项目。根目录使用 npm workspaces 管理 `backend` 和 `frontend` 两个子项目，并保留一个兼容旧 CLI 用法的 `rho-funding-bot.mjs`。

主要能力：

- 管理多个 Rho 账号。
- 用启动时输入的主密码加密保存 API Key 和 Secret。
- 统一配置每日执行时间和下单名义金额。
- 支持每个账号单独配置本地 SOCKS5 代理。
- 支持手动执行全部启用账号或单个账号。
- 保存每个账号的执行历史和后端运行日志。

## 目录结构

- `backend/`：本地 Node.js 后端服务，提供 REST API、账号存储、调度、交易编排和 Rho API 请求逻辑。
- `backend/src/app.mjs`：Express 应用入口，注册 API 路由、中间件、错误响应和调度器。
- `backend/src/server.mjs`：后端服务启动入口，读取主密码并监听端口。
- `backend/src/services/`：后端核心服务模块。
- `backend/data/`：默认数据目录，保存配置、账号、历史和日志 JSON 文件。
- `frontend/`：Vue 3 + Vite 前端控制台。
- `frontend/src/App.vue`：前端主界面，包含调度配置、账号管理、代理检测和日志页签。
- `frontend/src/api.js`：前端 API 客户端，固定请求 `http://localhost:3010/api`。
- `rho-funding-bot.mjs`：兼容 CLI 包装器，复用后端的 Rho 交易核心能力。
- `history.json`：旧 CLI 包装器使用的根目录历史文件。

## 技术栈

- Node.js ESM 模块。
- 根目录 npm workspaces：`backend`、`frontend`。
- 后端：Express、CORS、`socks-proxy-agent`。
- 前端：Vue 3、Vite。
- 测试：直接用 Node 执行测试入口文件，没有单独测试框架配置。

## 常用命令

在项目根目录执行：

```powershell
npm install
npm run dev:backend
npm run dev:frontend
npm run test:backend
npm run test:frontend
npm test
npm run build:frontend
```

默认端口：

- 后端：`http://localhost:3010`
- 前端：`http://localhost:5173`

后端启动时会提示输入主密码。这个主密码用于解密 `backend/data/accounts.json` 中保存的账号凭据。

## 后端 API

后端 API 前缀为 `/api`：

- `GET /api/config`：读取全局配置、调度状态和账号列表。
- `PUT /api/config`：更新全局下单金额和每日执行时间。
- `GET /api/accounts`：读取账号列表。
- `POST /api/accounts`：创建账号。
- `PUT /api/accounts/:id`：更新账号。
- `DELETE /api/accounts/:id`：删除账号。
- `POST /api/run`：手动执行全部启用账号。
- `POST /api/accounts/:id/run`：手动执行单个账号。
- `POST /api/proxy/check`：检测 SOCKS5 代理出口信息。
- `GET /api/logs`：读取近期运行日志。

## 数据和安全模型

- 默认数据目录由 `backend/src/services/paths.mjs` 定义，为 `backend/data/`。
- 可通过环境变量 `RHO_DATA_DIR` 覆盖数据目录。
- `config.json` 保存全局配置，默认字段为 `notional` 和 `scheduleTime`。
- `accounts.json` 保存账号元数据和加密后的凭据。
- `histories.json` 按账号保存历史交易记录。
- `logs.json` 保存账号执行和批量执行日志。
- 凭据加密逻辑在 `backend/src/services/crypto-store.mjs`，使用 `aes-256-gcm`，密钥通过 `crypto.scrypt` 从主密码派生。
- API 返回账号时会用 `toPublicAccount` 隐藏 API Key，只暴露掩码值，不返回 Secret。

## 核心执行流程

1. `DailyScheduler` 根据 `scheduleTime` 计算下一次本地时间执行点。
2. 调度触发或手动触发后，`TradingOrchestrator` 串行执行启用账号。
3. 每个账号执行前通过 `AccountStore` 解密 API Key 和 Secret。
4. `rho-runner.mjs` 获取交易候选、选择标的、读取买卖盘口。
5. 先按最优卖价构建买单并提交。
6. 如果买单有成交数量，再按最优买价构建卖单并提交。
7. 执行结果写入账号历史和日志。

`TradingOrchestrator` 使用 `isRunning` 防止全局批量任务重入。批量执行时账号是串行处理的。

## Rho API 相关模块

- `backend/src/services/rho-core.mjs`：签名、订单 payload、候选标的筛选、精度和数量计算等纯逻辑。
- `backend/src/services/rho-client.mjs`：HTTP/HTTPS 请求、Rho API 签名请求、公共 API 请求、SOCKS5 agent、HTML/非 JSON 响应诊断。
- `backend/src/services/rho-runner.mjs`：把候选选择、盘口读取、买入和卖出串起来。

可用环境变量：

- `PORT`：覆盖后端监听端口，默认 `3010`。
- `RHO_API_BASE_URL`：覆盖 Rho API 基础地址。
- `RHO_DATA_DIR`：覆盖后端数据目录。
- `RHO_NOTIONAL`：旧 CLI 包装器默认下单名义金额，默认 `100`。
- `RHO_API_KEY`、`RHO_API_SECRET`：旧 CLI 非 dry-run 模式使用的凭据。

## 前端说明

- 前端 API 基础地址目前硬编码为 `http://localhost:3010/api`。
- Vite 开发服务器固定端口 `5173`。
- 主界面包含全局调度配置、账号表单、账号列表、单账号执行、全部执行、SOCKS5 代理检测和日志页签。
- 当前部分中文界面文案在源码中呈现乱码，修改 UI 文案时需要注意文件编码和实际浏览器显示效果。

## 测试说明

- 后端测试入口：`backend/test/all.test.mjs`。
- 前端测试入口：`frontend/src/test-entry.js`。
- 根目录兼容测试：`rho-funding-bot.test.mjs` 只导入后端 `rho-core` 测试。
- 根目录 `npm test` 会先运行后端测试，再运行前端测试。

## 维护注意事项

- 优先沿用现有 ESM、函数拆分和 JSON store 风格。
- 后端 store 模块都通过 `readJsonFile` 和 `writeJsonFile` 读写 JSON，写文件会自动创建父目录。
- 账号更新时如果要更新凭据，必须同时提供 API Key 和 Secret；留空表示保留原凭据。
- SOCKS5 代理启用时必须校验 host 和 1 到 65535 范围内的端口。
- 调度时间格式必须是 `HH:MM` 的 24 小时本地时间。
- 交易相关改动应优先补充或更新 `backend/test/rho-core.test.mjs`、`backend/test/api.test.mjs`、`backend/test/schedule.test.mjs` 等相关测试。
- 不要把真实 API Key、Secret 或主密码写入源码、测试、日志或文档。

## 文件操作约束

禁止批量删除文件、删除文件夹或目录。

不要使用：

- `del /s`
- `rd /s`
- `rmdir /s`
- `Remove-Item -Recurse`
- `rm -rf`

需要删除文件时，只能一次删除一个明确路径的文件，例如：

```powershell
Remove-Item "C:\path\to\file.txt"
```

如果需要批量删除文件，应停止操作，并让用户手动删除。
