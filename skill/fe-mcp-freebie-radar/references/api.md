# 资源雷达 Bot 接口参考

鉴权：`Authorization: Bearer <RADAR_BOT_TOKEN>`，仅 `/api/bot/*` 使用；其余端点为公开端点，站点开启 `LOGIN_REQUIRED` 时返回 401。

## 一、GET /api/bot/items

| 参数 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `limit` | number | 20 | 本页条数，1–100，超出夹紧 |
| `since` | ISO 时间 | 无 | 只返回该时间之后发布或入库的条目，增量拉取用 |
| `after` | number | 无 | 仅 `sort=id` 可用：只返回 `id < after` 的条目，按 id 倒序翻历史 |
| `offset` | number | 0 | 仅 `sort=score` 可用：候选池偏移 0–500，配合 `next_offset` 翻页 |
| `sort` | `id` \| `score` | `id` | `id` 用于游标增量；`score` 按评分降序召回 |
| `personal` | `0` \| `1` | `0` | 传 `1` 附带 `personal_score` / `personal_multiplier` 与顶层 `personal_active` |

候选池上限：`sort=score` 先取评分最高的前 500 行再做过滤与重排；`offset` 超过候选池返回空数组且 `next_offset: null`。需要更早历史请走 `sort=id` + `after`。

响应：

```json
{
  "items": [
    {
      "id": 123,
      "title": "示例标题",
      "url": "https://example.com/claim",
      "category": "game",
      "obtain": "free",
      "score": 82.5,
      "expires_at": "2026-12-30T00:00:00.000Z",
      "image_url": "https://example.com/cover.png",
      "codes": ["ABCD-EFGH"],
      "ai_reason": "限时免费，可永久保留",
      "source": "epic-free",
      "published_at": "2026-12-22T09:00:00.000Z"
    }
  ],
  "next_cursor": 118,
  "has_more": true
}
```

字段说明：

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `id` | number | 条目 id，也是 `after` 游标 |
| `title` | string | 标题 |
| `url` | string | 领取链接 |
| `category` | string \| null | 小类 key |
| `obtain` | string \| null | 获取方式：free / paid / conditional / lottery 等 |
| `score` | number | 综合评分 |
| `expires_at` | string \| null | 截止时间（ISO） |
| `image_url` | string \| null | 封面图 |
| `codes` | string[] | 抽取到的兑换码，恒为数组 |
| `ai_reason` | string \| null | AI 推荐理由，仅已验真条目有 |
| `source` | string | 数据源 id |
| `published_at` | string \| null | 发布时间（ISO） |
| `personal_score` | number | 仅 `personal=1` 返回，个性化加权分 |
| `personal_multiplier` | number | 仅 `personal=1` 返回，综合偏好倍率 |

不返回的字段：`summary` / `tags` / `raw` / `status` / `starred` / `liked` / `read` / `ai` 等网页专用字段。

## 二、GET /api/bot/preferences

返回绑定用户的个性化激活状态、近 60 天曝光与互动进度、自动倍率、手动分类微调与来源门控。

```json
{
  "bound": true,
  "userId": 1,
  "active": true,
  "bayesianActive": true,
  "reason": "ok",
  "exposureCount": 42,
  "minExposures": 20,
  "totalActivity": 1.5,
  "minActivity": 0.5,
  "bounds": { "autoMin": 0.85, "autoMax": 1.15, "manualMin": 0.7, "manualMax": 1.3, "combinedMin": 0.65, "combinedMax": 1.35 },
  "categories": [],
  "manualOverrides": {},
  "sourceClusterGates": []
}
```

`reason` 取值：`ok` / `manual_only` / `cold_start` / `no_activity` / `no_spread` / `unbound`（公开站未绑定用户的 Bot 凭证返回固定结构与 `bound: false`）。

## 三、POST /api/bot/feedback

```json
{ "itemId": 101, "action": "star" }
```

`action`：`star` / `unstar` / `like` / `unlike` / `open` / `hide` / `restore`，与网页和 Telegram Bot 共用口径。

## 四、POST /api/bot/exposures

```json
{ "kind": "daily", "itemIds": [101, 102, 103] }
```

- `itemIds` 非空正整数数组，单次最多 200 条；
- `kind` 缺省 `"bot"`，可选：`web` / `daily` / `bot_daily` / `instant` / `bot_instant` / `batch` / `bot`，其它值返回 400；
- 响应：`{ "ok": true, "recorded": 2, "skipped": 0, "userId": 1 }`；
- 写入独立表 `user_exposures`，不消耗推送频控配额。

## 五、公开端点（受站点登录墙影响）

| 端点 | 说明 |
| --- | --- |
| `GET /api/stats` | 站点统计 |
| `GET /api/taxonomy` | 分类与频道口径 |
| `GET /api/digests/:key` | 日报 `YYYY-MM-DD` 或周报 `YYYY-MM-DD~MM-DD` |
| `GET /api/external/search?q=` | 外部检索源，服务端自带限流 |

## 六、错误与限流

| 状态 | 含义 |
| --- | --- |
| 401 | Token 缺失/错误/已撤销，或公开端点被登录墙拦截 |
| 403 | 绑定账号被停用或处于维护暂停期 |
| 429 | 超出配额：绑定用户的 bot token 按 `userId` 共享 120 次/分钟，响应带 `Retry-After` |
| 400 | 参数非法，响应体 `error` 字段给出中文原因 |

脚本侧约束：连接超时 15 秒，响应体上限 256 KB，超限与超时均以中文错误与退出码 2 结束。
