#!/usr/bin/env node
// 资源雷达 Skill 命令行（零第三方依赖，Node >= 18）
// 只通过 HTTP 调用既有雷达端点，不内置采集器、数据库与前端。
const BASE = (process.env.RADAR_URL || "").trim().replace(/\/+$/, "");
const TOKEN = (process.env.RADAR_BOT_TOKEN || "").trim();
const MAX_BODY = 256 * 1024, TIMEOUT = 15000, VERSION = "1.0.0";

const die = (m, code = 1) => { process.stderr.write("错误：" + m + "\n"); process.exit(code); };
const baseError = () => {
  try { const u = new URL(BASE); if ((u.protocol === "http:" || u.protocol === "https:") && u.host) return null; } catch {}
  return "RADAR_URL 未设置或格式无效，需为 http:// 或 https:// 开头的完整地址，例如 https://radar.zichuanlan.top";
};

// 参数规格：t 类型，req 必填，min/max 范围，v 枚举
const F = {
  limit: { t: "n", min: 1, max: 100 },
  since: { t: "s" },
  after: { t: "n", min: 1 },
  offset: { t: "n", min: 0, max: 500 },
  sort: { t: "e", v: ["id", "score"] },
  personal: { t: "b" },
  itemId: { t: "n", min: 1, req: true },
  action: { t: "e", v: ["star", "unstar", "like", "unlike", "open", "hide", "restore"], req: true },
  kind: { t: "e", v: ["web", "daily", "bot_daily", "instant", "bot_instant", "batch", "bot"] },
  itemIds: { t: "ids", req: true },
  key: { t: "k", req: true },
  q: { t: "s", req: true },
};

const CMD = {
  items: { path: "/api/bot/items", method: "GET", bot: true, flags: ["limit", "since", "after", "offset", "sort", "personal"], desc: "拉取条目（增量用 since；翻历史用 sort=id + after；日报选条用 sort=score + offset）" },
  prefs: { path: "/api/bot/preferences", method: "GET", bot: true, flags: [], desc: "查询绑定用户的个性化偏好画像与曝光激活状态" },
  feedback: { path: "/api/bot/feedback", method: "POST", bot: true, flags: ["itemId", "action"], desc: "同步收藏/点赞/打开/隐藏等反馈回雷达" },
  exposures: { path: "/api/bot/exposures", method: "POST", bot: true, flags: ["kind", "itemIds"], desc: "上报实际推送给用户的条目曝光，供个性化算法计算分母" },
  stats: { path: "/api/stats", method: "GET", flags: [], desc: "站点统计（受站点登录墙影响，未开放时返回 401）" },
  taxonomy: { path: "/api/taxonomy", method: "GET", flags: [], desc: "分类与频道口径（受站点登录墙影响）" },
  digest: { path: "/api/digests/:key", method: "GET", flags: ["key"], desc: "日报/周报存档（受站点登录墙影响）" },
  search: { path: "/api/external/search", method: "GET", flags: ["q"], desc: "外部检索源（受站点登录墙影响，服务端自带限流）" },
};

const HELP = `资源雷达 Skill 命令行 v${VERSION}

用法：node scripts/radar.mjs <命令> [--参数 值]

命令：
${Object.entries(CMD).map(([k, c]) => "  " + k.padEnd(9) + c.desc).join("\n")}

常用参数：
  --limit 1-100          本页条数，默认 20
  --since ISO时间        增量拉取：只返回该时间之后发布或入库的条目
  --after id             仅 sort=id 可用：翻历史游标
  --offset 0-500         仅 sort=score 可用：候选池偏移
  --sort id|score        排序口径，默认 id
  --personal 1           附带个性化评分并重排
  --itemId id --action star|unstar|like|unlike|open|hide|restore
  --itemIds 1,2,3        曝光条目 id，最多 200 个
  --kind bot|daily|instant|batch|web|bot_daily|bot_instant
  --key YYYY-MM-DD 或 YYYY-MM-DD~MM-DD
  --q 关键词

环境变量：RADAR_URL（必填）、RADAR_BOT_TOKEN（bot 命令必填）
退出码：0 成功 / 1 参数或配置错误 / 2 网络或上游错误`;

function parse(argv) {
  const cmd = argv[0];
  if (!cmd || cmd === "-h" || cmd === "--help") { console.log(HELP); process.exit(0); }
  if (cmd === "-v" || cmd === "--version") { console.log(VERSION); process.exit(0); }
  const spec = CMD[cmd];
  if (!spec) die("未知命令：" + cmd + "（执行 --help 查看全部命令）");
  const args = {};
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) die("参数格式应为 --参数名 值，收到：" + a);
    const k = a.slice(2);
    if (!spec.flags.includes(k)) die("命令 " + cmd + " 不支持参数 --" + k + "（支持：" + (spec.flags.join(", ") || "无") + "）");
    const v = argv[i + 1];
    if (v === undefined || v.startsWith("--")) die("参数 --" + k + " 缺少取值");
    i++;
    const s = F[k];
    if (s.t === "n") {
      const n = Number(v);
      if (!Number.isFinite(n) || (s.min !== undefined && n < s.min) || (s.max !== undefined && n > s.max)) die(k + " 需为 " + (s.min ?? "") + "–" + (s.max ?? "无穷") + " 之间的数字，收到：" + v);
      if (k === "after" || k === "itemId") { if (!Number.isInteger(n)) die(k + " 必须是正整数"); }
      if (k === "offset" && !Number.isInteger(n)) die("offset 必须是整数");
      args[k] = n;
    } else if (s.t === "b") {
      if (v !== "0" && v !== "1" && v !== "true" && v !== "false") die(k + " 只接受 1/0");
      args[k] = v === "1" || v === "true";
    } else if (s.t === "e") {
      if (!s.v.includes(v)) die(k + " 仅支持 " + s.v.join(" / ") + "，收到：" + v);
      args[k] = v;
    } else if (s.t === "ids") {
      const ids = v.split(",").map((x) => Number(x.trim()));
      if (!ids.length || ids.length > 200 || ids.some((x) => !Number.isInteger(x) || x < 1)) die("itemIds 需为 1–200 个正整数，用英文逗号分隔");
      args[k] = ids;
    } else if (s.t === "k") {
      if (!/^\d{4}-\d{2}-\d{2}(?:~\d{2}-\d{2})?$/.test(v)) die("key 格式应为 YYYY-MM-DD 或 YYYY-MM-DD~MM-DD");
      args[k] = v;
    } else {
      if (!v.trim()) die(k + " 不能为空");
      args[k] = v;
    }
  }
  for (const k of spec.flags) if (F[k].req && args[k] === undefined) die("缺少必填参数 --" + k);
  if (args.sort === "id" && args.offset !== undefined) die("sort=id 不支持 offset，请改用 --after");
  if (args.sort === "score" && args.after !== undefined) die("sort=score 不支持 after，请改用 --offset");
  return { cmd, spec, args };
}

async function readLimited(r) {
  if (Number(r.headers.get("content-length")) > MAX_BODY) throw new Error("上游响应超过 256 KB，请缩小 limit 后重试");
  const chunks = []; let size = 0;
  for await (const c of r.body || []) {
    size += c.length;
    if (size > MAX_BODY) throw new Error("上游响应超过 256 KB，请缩小 limit 后重试");
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function upstreamError(status, text) {
  let msg = text.trim().slice(0, 300);
  try { msg = JSON.parse(text).error || msg; } catch {}
  if (status === 401) return "认证失败（401）：" + msg + "。请检查 RADAR_BOT_TOKEN 是否正确或已撤销；公开端点另受站点 LOGIN_REQUIRED 登录墙影响";
  if (status === 403) return "访问被拒绝（403）：" + msg + "。账号可能已停用或处于维护暂停期";
  if (status === 429) return "请求过于频繁（429）：" + msg + "。请稍后重试";
  return "上游返回 " + status + "：" + msg;
}

const { cmd, spec, args } = parse(process.argv.slice(2));
const urlErr = baseError();
if (urlErr) die(urlErr);
if (spec.bot && !TOKEN) die("缺少环境变量 RADAR_BOT_TOKEN，请在雷达站点「我的 → 个人 Bot 接入」自助生成");

let url = BASE + spec.path;
const qs = new URLSearchParams(), body = {};
for (const k of spec.flags) {
  const v = args[k];
  if (v === undefined) continue;
  if (spec.path.includes(":" + k)) url = url.replace(":" + k, encodeURIComponent(String(v)));
  else if (spec.method === "GET") qs.set(k, k === "personal" ? (v ? "1" : "0") : String(v));
  else body[k] = v;
}
if (qs.size) url += "?" + qs;
const headers = spec.bot ? { Authorization: "Bearer " + TOKEN, "Content-Type": "application/json" } : {};

let r;
try {
  r = await fetch(url, { method: spec.method, headers, ...(spec.method === "POST" ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(TIMEOUT) });
} catch (e) {
  if (e.name === "TimeoutError" || e.name === "AbortError") die("连接雷达站点超时（15 秒），请检查 RADAR_URL 与网络", 2);
  die("无法连接雷达站点（" + (e.cause?.code || e.message) + "），请检查 RADAR_URL 与服务状态", 2);
}
let text;
try { text = await readLimited(r); } catch (e) { die(e.message, 2); }
if (!r.ok) die(upstreamError(r.status, text), 2);
try { console.log(JSON.stringify(JSON.parse(text), null, 2)); } catch { console.log(text); }
