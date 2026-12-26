# FE-MCP

资源雷达（freebie-radar）的通用智能体 MCP 插件。零第三方依赖，通过 stdio MCP 协议把既有雷达的 `/api/bot/*` 端点暴露为工具；不内置采集器、数据库、Web 前端或桌面端，不改动原项目文件。

- 运行环境：Node.js >= 18（已验证 Node 24）
- 体积：`server.mjs` 11,162 B（约 10.9 KB），minify 10,192 B，gzip 3,989 B；无 `node_modules`
- 适用：Codex、WorkBuddy、DSH（DeepSeek Harness）等支持 stdio MCP 的智能体
- 许可：MIT（见 `LICENSE`）

## 获取

```sh
git clone https://github.com/tanko1977/fe-mcp.git
cd fe-mcp
node test.mjs   # 可选：本地自测，不访问真实站点
```

零第三方依赖，无需 `npm install`。

## 快速开始（自然人用户 5 步）

1. **准备雷达站点**：使用公开实例 `https://radar.zichuanlan.top`，或自行部署 freebie-radar。
2. **获取个人 Bot Token**：登录站点 →「我的」→「个人 Bot 接入」→「生成 Token」。明文只显示一次，请立即保存；每个账号最多 3 个有效 Token。
3. **设置环境变量**（不要写入任何配置文件）：

   ```dotenv
   RADAR_URL=https://your-host
   RADAR_BOT_TOKEN=frbot_xxxxxxxx
   # 可选：FE_MCP_ENABLE_EXTRA=1（开放 4 个受站点登录墙影响的公开只读工具）
   ```

4. **注册到智能体**：按下方三端表格复制对应配置片段，把路径改为 `server.mjs` 的实际位置。
5. **验证**：在智能体中说「看看雷达里有什么限免」，或直接询问已加载的工具列表。

## 三端安装

| 平台 | 注册位置 | 配置片段 |
|---|---|---|
| Codex | `~/.codex/config.toml` | `install/codex.toml`（用 `env_vars` 转发环境变量） |
| WorkBuddy | `~/.workbuddy/mcp.json` | `install/workbuddy.json`（合并进 `mcpServers`，环境变量由宿主提供） |
| DSH | `$DSH_HOME/profiles/<name>/cordis.patch.yml`（合并，勿覆盖已有条目） | `install/dsh-cordis.yml`（`@deepseek-ai/dsh-mcp-client` 覆盖层） |

技能提示词共用 `SKILL.md`：Codex 放 `.agents/skills/fe-mcp/`，WorkBuddy 放 `~/.workbuddy/skills/fe-mcp/`，DSH 放 `.agents/commands/` 或 `.dsh/commands/`（斜杠命令形式）。

配置模板均**不含明文 Token**，避免凭据落入配置文件；`RADAR_BOT_TOKEN` 只认 `/api/bot/*`，与登录 Cookie、`ADMIN_TOKEN`、`INGEST_TOKEN` 完全隔离。

**DSH 特别说明**：stdio 桥接在启动子进程前会剥离名称含 `TOKEN` / `KEY` / `SECRET` 的环境变量，因此 `install/dsh-cordis.yml` 通过 `config.env` 的 `!!js process.env.RADAR_BOT_TOKEN` 从宿主环境透传；接入后工具名为 `mcp__fe_radar__<工具名>`。

## 工具清单

默认 4 个（与站点登录墙无关）：

| 工具 | 对应端点 | 说明 |
|---|---|---|
| `radar_list_items` | `GET /api/bot/items` | 增量用 `since`，翻历史 `sort=id`+`after`，评分选条 `sort=score`+`offset` |
| `radar_get_preferences` | `GET /api/bot/preferences` | 个性化偏好画像 |
| `radar_send_feedback` | `POST /api/bot/feedback` | 收藏/点赞/打开/隐藏同步 |
| `radar_report_exposures` | `POST /api/bot/exposures` | 曝光回传，不消耗推送频控 |

可选 4 个（`FE_MCP_ENABLE_EXTRA=1` 开启，受站点 `LOGIN_REQUIRED` 登录墙影响）：`radar_get_stats`、`radar_get_taxonomy`、`radar_get_digest`、`radar_external_search`。

## 安全与边界

- **数据流向**：请求参数与 `Authorization: Bearer <RADAR_BOT_TOKEN>` 仅发往 `RADAR_URL` 指向的雷达站点；插件不写本地文件、不发起其他网络请求、不收集遥测。
- **响应上限**：单次上游响应限制 256 KB，超出时返回中文提示，避免撑爆智能体上下文；请求超时 15 秒。
- **输入校验**：工具参数在发送前完成类型、范围与枚举校验，非法参数直接返回 `-32602` 中文提示；单行输入上限 1 MB。
- **必须有可达的 `RADAR_URL`**：不能脱离雷达服务端独立采集。
- **无主动推送**：stdio MCP 为请求-响应模型，新条目需轮询 `radar_list_items`；主动推送仍走 Telegram / Webhook / App WS。
- **无管理权限**：采集触发、AI 回填、推送设置不纳入本插件，避免 `ADMIN_TOKEN` 进入智能体配置。

## 故障排查

| 现象 | 原因与处理 |
|---|---|
| 「RADAR_URL 未设置或格式无效」 | 需填完整 `https://...` 或 `http://...` 地址，不带路径后缀 |
| 「认证失败（401）」 | Token 错误、已轮换或已撤销；到站点「我的 → 个人 Bot 接入」重新生成 |
| 「无法连接雷达站点」 | 检查网络、站点状态与 `RADAR_URL` 端口 |
| 「上游返回 403」 | 账号停用或处于维护暂停期 |
| 「请求过于频繁（429）」 | 绑定用户的 Bot Token 共享 120 次/分钟配额，稍后重试 |
| 「上游响应超过 256 KB」 | 调小 `radar_list_items` 的 `limit` |
| 工具列表为空或找不到插件 | 确认 MCP 已注册、环境变量已由宿主进程继承，并重启智能体 |

## 验证

```sh
node test.mjs
```

用本地 mock 服务做端到端协议、异常与配置自测，不访问真实站点、不需要 Token。覆盖协议版本协商、工具清单、4 端点转发、鉴权头、参数校验、JSON-RPC 错误码、并发串行、上游故障中文化、响应体积上限、扩展模式与配置模板安全。

## 技能版（个人主体可发布）

同仓库另有技能版，位于 `skill/`，用于个人主体在 WorkBuddy 开放平台发布（连接器需企业主体）：

```
skill/fe-mcp-freebie-radar/
├── SKILL.md               技能定义（官方 frontmatter 字段）
├── scripts/radar.mjs      零依赖命令行，Node >= 18，8 个命令
└── references/api.md      端点、字段、错误码、限流口径
```

- 提审包：`FE-MCP-skill-1.0.0.zip`（10,142 B，上限 3MB）
- 自测：`cd skill && node test.mjs`（19 项断言全通过）
- 能力等价：4 个 bot 端点 + 4 个公开端点；凭据同样只走环境变量

两版共用同一套参数校验、鉴权头、超时与错误映射口径，按宿主形态择一启用即可。
