---
name: fe-mcp
description: 通过 FE-MCP 接入资源雷达（freebie-radar），拉取限免与资源条目、游戏优惠、兑换码、日报周报，查询个性化偏好，回传反馈与曝光。当用户询问「有什么限免/免费资源/游戏/优惠/兑换码」「看看雷达」「同步雷达反馈」时使用。
---

# FE-MCP · 资源雷达接入

## 前置条件

两个环境变量，不写入任何项目配置文件：

```dotenv
RADAR_URL=https://your-host
RADAR_BOT_TOKEN=frbot_xxxxxxxx
```

Token 在雷达站点「我的 → 个人 Bot 接入」自助生成（明文只显示一次），只认 `/api/bot/*`，与登录 Cookie、ADMIN_TOKEN、INGEST_TOKEN 完全隔离。无需公网 IP、无需管理员权限。

## 工具用法

- `radar_list_items`：拉取条目。增量拉取用 `since`（上次成功处理的最大 `published_at`，整页处理完才推进）；翻历史用 `sort=id` + `after`；按评分选日报用 `sort=score` + `offset`。`sort=id` 与 `offset`、`sort=score` 与 `after` 不可混用。`personal=true` 附带个性化评分。
- `radar_get_preferences`：查看偏好画像与激活状态。
- `radar_send_feedback`：同步聊天内操作，`action` 可选 `star / unstar / like / unlike / open / hide / restore`。
- `radar_report_exposures`：推送后上报曝光，`kind` 可选 `daily / instant / batch / web / bot` 等，`itemIds` 单次最多 200 条。

条目核心字段：`id / title / url / category / obtain / score / expires_at / image_url / codes / ai_reason / source / published_at`。渲染时优先展示兑换码与截止时间。

## 扩展工具

设置 `FE_MCP_ENABLE_EXTRA=1` 后开放 `radar_get_stats`、`radar_get_taxonomy`、`radar_get_digest`、`radar_external_search`。这些端点受站点登录墙影响，仅在站点允许公开读取时可用。

## 安装

参见同目录 `README.md` 的 Codex / WorkBuddy / DSH 三端配置片段。
