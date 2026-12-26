---
name: fe-mcp-freebie-radar
display_name: FE-MCP 资源雷达
display_name_en: FE-MCP Freebie Radar
description: 从自建「资源雷达」站点拉取限免、免费、游戏、优惠、兑换码等资源条目并查询个人偏好、同步反馈与曝光。当用户询问「今天有什么限免/免费资源/游戏/优惠/兑换码」「看看雷达」「拉一下雷达条目」「同步我的雷达反馈」时使用。
description_zh: 连接自建资源雷达站点，按推送口径拉取限免与免费资源条目，支持增量、翻历史、个性化选条、偏好查询与反馈回传。
description_en: Connect to a self-hosted freebie-radar instance to pull curated free offers, games, coupons and discounts, query preferences, and sync feedback.
examples_zh:
  - "今天有什么限免资源？帮我按评分挑 5 条"
  - "把最近 24 小时新增的免费游戏拉出来，带兑换码的优先"
  - "把这几条条目标成收藏，同步回雷达"
examples_en:
  - "What free offers are available today? Pick the top 5 by score"
  - "List free games added in the last 24 hours, prioritize ones with codes"
  - "Mark these items as starred and sync back to the radar"
version: 1.0.0
author: "tanko每日AI报告"
allowed-tools: Bash
---

# FE-MCP 资源雷达

本技能把自建「资源雷达」站点（freebie-radar）的既有 HTTP 接口封装为命令行调用，用于拉取限免/免费/优惠资源、查询个人偏好、回传反馈与曝光。技能只做请求转发与结果整理，采集、去重、屏蔽词、AI 定级与推送全部在雷达服务端执行。

## 一、使用前必须确认

1. 环境变量 `RADAR_URL`：雷达站点完整地址，含 `http://` 或 `https://`，例如 `https://radar.zichuanlan.top`。
2. 环境变量 `RADAR_BOT_TOKEN`：用户在雷达站点「我的 → 个人 Bot 接入」自助生成的个人凭证，形如 `frbot_` 开头。它只对 `/api/bot/*` 有效，与站长管理凭据完全隔离。
3. 自检命令：`node scripts/radar.mjs --help` 应正常输出帮助。

环境变量缺失或格式错误时，脚本会以退出码 1 返回中文原因。此时请直接告知用户需要配置哪一项，并说明获取路径；**不得**让用户把 Token 粘贴进对话、写入任何文件或提交到版本库。

## 二、命令清单

所有命令在技能目录下执行，统一前缀 `node scripts/radar.mjs`。输出为格式化 JSON，直接打印到标准输出。

| 命令 | 用途 | 关键参数 |
| --- | --- | --- |
| `items` | 拉取条目，按站点推送口径筛选去重 | `--limit` `--since` `--after` `--offset` `--sort` `--personal` |
| `prefs` | 查询绑定用户的偏好画像与曝光激活状态 | 无 |
| `feedback` | 回传收藏/点赞/打开/隐藏等反馈 | `--itemId` `--action` |
| `exposures` | 上报实际推送给用户的条目曝光 | `--itemIds` `--kind` |
| `stats` | 站点统计（受站点登录墙影响） | 无 |
| `taxonomy` | 分类与频道口径（受站点登录墙影响） | 无 |
| `digest` | 日报/周报存档（受站点登录墙影响） | `--key` |
| `search` | 外部检索源（受站点登录墙影响） | `--q` |

### 三种取数口径，游标不可混用

1. **增量**：`items --since <ISO时间>`。只返回该时间之后发布或入库的条目，日常「有什么新的」用这个。
2. **翻历史**：`items --sort id --after <上一页 next_cursor>`。按 id 倒序向更早翻页。
3. **日报选条**：`items --sort score --limit N --offset <next_offset>`。按评分取最优，`--personal 1` 叠加个性化重排。

`--sort id` 传 `--offset`、`--sort score` 传 `--after` 都会被拒绝，脚本会给出中文提示。

## 三、执行规则

1. 用户问「有什么资源」而未给时间范围时，默认 `items --limit 20 --personal 1`，按评分从高到低呈现。
2. 呈现结果时，每条至少给出：标题、分类、获取方式、评分、截止时间、领取链接、兑换码（若有）。字段为 `null` 时写「站点未提供」，不要编造。
3. 结果超过 20 条时先给评分最高的前 10 条摘要，并说明总数与分页方式，不要一次性倾倒长列表。
4. 用户要求「标记收藏/喜欢/不感兴趣」时调用 `feedback`；批量处理需逐条调用，`action` 只能取脚本支持的枚举值。
5. 用户要求「推送了哪些」或需要修正个性化分母时调用 `exposures`，`--itemIds` 最多 200 个。
6. `stats` / `taxonomy` / `digest` / `search` 返回 401 时，说明站点开启了登录墙、公开读取未开放，这不影响 `items` / `prefs` / `feedback` / `exposures` 四个 bot 命令。

## 四、红线

1. 只读转发，不得改写、缓存或再分发用户凭证；不得把 `RADAR_BOT_TOKEN` 写进技能目录、配置文件或日志。
2. 不得绕过站点鉴权：遇到 401 / 403 直接向用户说明原因，不做重试轰炸或猜测 Token。
3. 不得虚构条目、价格、截止时间或兑换码；接口未返回的字段一律视为缺失。
4. 单个技能实例只服务用户自己的站点；用户未提供 `RADAR_URL` 时，不要默认填写第三方地址。

## 五、错误对照

| 现象 | 含义 | 处理 |
| --- | --- | --- |
| 退出码 1，提示 `RADAR_URL 未设置或格式无效` | 站点地址缺失或不含协议 | 让用户提供完整地址 |
| 退出码 1，提示 `缺少环境变量 RADAR_BOT_TOKEN` | 未配置个人凭证 | 指引用户到「我的 → 个人 Bot 接入」生成 |
| 401 | Token 错误、已撤销，或公开端点被登录墙拦截 | 区分 bot 端点与公开端点后说明 |
| 403 | 账号停用或站点维护暂停 | 告知用户联系站点维护者 |
| 429 | 触发限流（绑定用户共享 120 次/分钟） | 降低频率后重试 |
| 退出码 2，`连接雷达站点超时` | 15 秒未响应 | 检查地址可达性与网络 |
| 退出码 2，`上游响应超过 256 KB` | 返回体过大 | 缩小 `--limit` |

更完整的字段与错误码说明见 `references/api.md`。
