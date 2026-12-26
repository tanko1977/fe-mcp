---
name: fe-mcp
description: 通过资源雷达连接器拉取限免与资源条目、游戏优惠、兑换码、日报周报，查询个性化偏好，回传反馈与曝光。当用户询问「有什么限免/免费资源/游戏/优惠/兑换码」「看看雷达」「同步雷达反馈」时使用。
---

# FE-MCP 资源雷达

依赖 `fe-mcp-freebie-radar` 连接器（内置 stdio MCP 服务）。本连接器需要用户在授权表单中填写雷达站点地址与个人 Bot Token；未授权或连接失败时停止重试，引导用户完成授权。

## 授权范围

Token 由雷达站点「我的 → 个人 Bot 接入」自助生成，只认 `/api/bot/*` 四个端点，与登录 Cookie、`ADMIN_TOKEN`、`INGEST_TOKEN` 完全隔离。凭证仅保存在本机 `~/.workbuddy` 目录。

## 工具用法

- `radar_list_items`：拉取条目。参数 `since`（增量游标，上次成功处理的最大 `published_at`，整页处理完才推进）、`after`（`sort=id` 翻历史）、`offset`（`sort=score` 按评分选日报）、`sort`（`id` / `score`）、`limit`、`personal`（附带个性化评分）。`sort=id` 与 `offset`、`sort=score` 与 `after` 不可混用。
- `radar_get_preferences`：查询偏好画像与激活状态，无入参。
- `radar_send_feedback`：同步聊天内操作。参数 `itemId`、`action`（`star` / `unstar` / `like` / `unlike` / `open` / `hide` / `restore`）。写入类操作先向用户确认。
- `radar_report_exposures`：推送后上报曝光。参数 `kind`（`daily` / `instant` / `batch` / `web` / `bot`）、`itemIds`（单次最多 200 条）。

条目核心字段：`id / title / url / category / obtain / score / expires_at / image_url / codes / ai_reason / source / published_at`。渲染时优先展示兑换码与截止时间。

## 过期与错误处理

- Token 失效或站点返回 401 / 403：不要重试，提示用户在连接器授权表单重新填写有效 Bot Token。
- 站点不可达、超时或 429 / 5xx：如实告知上游服务当前不可用，不得伪造条目或成功状态。
- 缺少 `RADAR_URL` / `RADAR_BOT_TOKEN`：提示先完成连接器授权。
- 更换自建实例时，需同时更新站点地址与对应实例签发的 Token。
