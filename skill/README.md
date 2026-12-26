# FE-MCP 技能包（fe-mcp-freebie-radar）

把「资源雷达」的 Bot HTTP 接口封装为技能脚本，供 WorkBuddy 等 Agent 宿主以 Bash 工具调用。与同目录下的 MCP 版（`server.mjs`）能力等价：同样调用 `/api/bot/items`、`/preferences`、`/feedback`、`/exposures` 四个端点，并额外提供受站点登录墙影响的公开端点命令。

## 目录结构

```
fe-mcp-freebie-radar/
├── SKILL.md               技能定义与执行指令（官方技能规范 frontmatter）
├── scripts/radar.mjs      零依赖命令行，Node >= 18
└── references/api.md      端点、字段、错误码与限流口径
```

## 配置

| 环境变量 | 必填 | 说明 |
| --- | --- | --- |
| `RADAR_URL` | 是 | 雷达站点完整地址，含 `http://` 或 `https://` |
| `RADAR_BOT_TOKEN` | bot 命令必填 | 「我的 → 个人 Bot 接入」生成，仅对 `/api/bot/*` 有效 |

Token 只走环境变量，不写入任何文件。

## 快速自检

```sh
node scripts/radar.mjs --help
node scripts/radar.mjs items --limit 5 --personal 1
node scripts/radar.mjs prefs
```

## 与 MCP 版的关系

| 项 | MCP 版 `server.mjs` | 技能版 `scripts/radar.mjs` |
| --- | --- | --- |
| 协议 | stdio JSON-RPC（MCP） | 命令行 + JSON 输出 |
| 适用宿主 | 支持 MCP 的客户端 | 支持 Bash 工具的技能宿主 |
| 端点覆盖 | 4 个 bot 端点（可选 4 个公开端点） | 4 个 bot 端点 + 4 个公开端点 |
| 体积 | 约 11 KB | 约 9 KB |

两版共用同一套参数校验、鉴权头、超时与错误映射口径，任选其一即可，不必同时启用。

## 许可

MIT，作者 tanko每日AI报告。
