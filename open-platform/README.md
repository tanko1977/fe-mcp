# FE-MCP 资源雷达 · 开放平台提审包

作者：tanko每日AI报告　|　项目：FE-MCP　|　日期：2026-12-26　|　版本：1.0.0

## 服务说明

- **服务提供方**：资源雷达（freebie-radar），公开实例 `https://radar.zichuanlan.top`，亦支持用户自建实例。
- **可调用能力**：4 个 `/api/bot/*` 只读与反馈工具 —— `radar_list_items`、`radar_get_preferences`、`radar_send_feedback`、`radar_report_exposures`。
- **认证方式**：`auth_mode: "token"`，用户在表单填写站点地址与个人 Bot Token，凭证仅存本机 `~/.workbuddy`，只认 `/api/bot/*`，与管理员凭据隔离。
- **必要条件**：用户需拥有雷达站点账号并在「我的 → 个人 Bot 接入」自助生成 Token；Windows / macOS / Linux 均可，需 Node.js >= 18。
- **主要限制**：本连接器为远程客户端，不内置采集与数据库；不提供主动推送；不含管理类工具。

## 数据流向

`WorkBuddy Agent → 本地 stdio 子进程 server.mjs → HTTPS 请求 RADAR_URL/api/bot/* → 返回 JSON 工具结果`。Token 只作为 `Authorization: Bearer` 请求头发送至用户指定的雷达站点，不经过任何中间服务器。

## 测试方式

在包根目录执行 `node test.mjs`（使用 `../test.mjs` 或随附协议自测脚本），覆盖协议协商、工具清单、4 端点转发、鉴权头、参数校验、并发串行、上游故障中文化、响应体积上限。真实凭证联调：取得个人 Bot Token 后，在 WorkBuddy 连接器授权表单填入并点击连接，再询问「看看今天有什么限免」。

## 反馈方式

通过开放平台评论/反馈渠道或项目仓库 Issues 提交缺陷与建议。

## 提审前需确认

`mcp.json` 中 `args: ["server.mjs"]` 采用相对路径，需按开放平台打包上传后的实际工作目录规则确认；若平台以包根目录为子进程工作目录则直接生效，否则应按平台提示调整路径或改用 Node 包方式分发。
