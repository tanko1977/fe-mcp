// FE-MCP · 资源雷达通用 MCP 桥接层（零第三方依赖，Node >= 18）
// 仅通过 HTTP 调用既有雷达端点，不内置采集器、数据库与前端。
const MAX_LINE = 1024 * 1024;   // 单行 JSON-RPC 输入上限
const MAX_BODY = 256 * 1024;    // 上游响应上限，防止撑爆 Agent 上下文
const TIMEOUT = 15000;
const BASE = (process.env.RADAR_URL || "").trim().replace(/\/+$/, "");
const TOKEN = (process.env.RADAR_BOT_TOKEN || "").trim();
const EXTRA = process.env.FE_MCP_ENABLE_EXTRA === "1";
const NAME = "FE-MCP";
const VERSION = "1.0.0";
const bad = (message) => Object.assign(new Error(message), { code: -32602 });

const P = {
  limit: { type: "number", description: "本页条数 1–100，默认 20" },
  since: { type: "string", description: "ISO 时间，增量拉取用：只返回该时间之后发布或入库的条目" },
  after: { type: "number", description: "仅 sort=id 可用：id 游标，翻历史用" },
  offset: { type: "number", description: "仅 sort=score 可用：候选池偏移 0–500，配合 next_offset 翻页" },
  sort: { type: "string", enum: ["id", "score"], description: "id 用于游标增量，score 按评分选条" },
  personal: { type: "boolean", description: "为 true 时附带个性化评分并重排（personal=1）" },
  itemId: { type: "number", description: "条目 id" },
  action: { type: "string", enum: ["star", "unstar", "like", "unlike", "open", "hide", "restore"], description: "反馈动作" },
  kind: { type: "string", enum: ["web", "daily", "bot_daily", "instant", "bot_instant", "batch", "bot"], description: "曝光来源" },
  itemIds: { type: "array", items: { type: "number" }, description: "曝光条目 id 数组，单次最多 200 条" },
  key: { type: "string", description: "日报 key（YYYY-MM-DD）或周报 key（YYYY-MM-DD~MM-DD）" },
  q: { type: "string", description: "检索关键词" },
};

// 默认工具集：全部来自 /api/bot/*，loginWallExempt，凭据隔离，与站点登录墙无关。
const BOT_TOOLS = [
  { name: "radar_list_items", description: "拉取资源雷达条目。已按站点推送规则筛选去重；增量用 since，翻历史用 sort=id+after，日报选条用 sort=score+offset，二者游标不可混用。", path: "/api/bot/items", method: "GET", props: ["limit", "since", "after", "offset", "sort", "personal"] },
  { name: "radar_get_preferences", description: "查询当前 Bot 绑定用户的个性化偏好画像与曝光激活状态。", path: "/api/bot/preferences", method: "GET", props: [] },
  { name: "radar_send_feedback", description: "同步聊天内对条目的收藏/点赞/打开/隐藏等操作回雷达，与网页和 Telegram Bot 共用口径。", path: "/api/bot/feedback", method: "POST", props: ["itemId", "action"], required: ["itemId", "action"] },
  { name: "radar_report_exposures", description: "上报实际推送给用户的条目曝光，供个性化算法计算曝光分母；不消耗推送频控。", path: "/api/bot/exposures", method: "POST", props: ["kind", "itemIds"], required: ["itemIds"] },
];

// 可选扩展：受站点 LOGIN_REQUIRED 登录墙影响，仅在 FE_MCP_ENABLE_EXTRA=1 时开放。
const EXTRA_TOOLS = [
  { name: "radar_get_stats", description: "查询站点统计（需站点允许公开读取）。", path: "/api/stats", method: "GET", props: [] },
  { name: "radar_get_taxonomy", description: "查询分类与频道口径（需站点允许公开读取）。", path: "/api/taxonomy", method: "GET", props: [] },
  { name: "radar_get_digest", description: "查询日报或周报存档（需站点允许公开读取）。", path: "/api/digests/:key", method: "GET", props: ["key"], required: ["key"] },
  { name: "radar_external_search", description: "调用外部检索源（需站点允许公开读取，服务端自带限流）。", path: "/api/external/search", method: "GET", props: ["q"], required: ["q"] },
];

const TOOLS = EXTRA ? [...BOT_TOOLS, ...EXTRA_TOOLS] : BOT_TOOLS;
const byName = new Map(TOOLS.map((t) => [t.name, t]));
const safeReply = (obj) => { try { if (obj) process.stdout.write(JSON.stringify(obj) + "\n"); } catch {} };

function baseError() {
  try {
    const u = new URL(BASE);
    if ((u.protocol === "http:" || u.protocol === "https:") && u.host) return null;
  } catch {}
  return "RADAR_URL 未设置或格式无效，需为 http:// 或 https:// 开头的完整地址，例如 https://radar.zichuanlan.top";
}

function check(args, t) {
  if (!args || typeof args !== "object" || Array.isArray(args)) throw bad("arguments 必须是对象");
  for (const k of t.props) {
    const v = args[k], s = P[k];
    if (v === undefined) continue;
    if (s.type === "number" && (typeof v !== "number" || !Number.isFinite(v))) throw bad(k + " 必须是数字");
    if (s.type === "boolean" && typeof v !== "boolean") throw bad(k + " 必须是布尔值");
    if (s.type === "string" && typeof v !== "string") throw bad(k + " 必须是字符串");
    if (s.type === "array" && (!Array.isArray(v) || v.some((x) => !Number.isInteger(x) || x < 1))) throw bad(k + " 必须是正整数数组");
    if (s.enum && !s.enum.includes(v)) throw bad(k + " 仅支持 " + s.enum.join(" / "));
  }
  for (const k of t.required || []) if (args[k] === undefined) throw bad("缺少必填参数: " + k);
  if (args.limit !== undefined && (args.limit < 1 || args.limit > 100)) throw bad("limit 必须在 1–100 之间");
  if (args.after !== undefined && (!Number.isInteger(args.after) || args.after < 1)) throw bad("after 必须是正整数");
  if (args.offset !== undefined && (!Number.isInteger(args.offset) || args.offset < 0 || args.offset > 500)) throw bad("offset 必须在 0–500 之间");
  if (args.itemId !== undefined && (!Number.isInteger(args.itemId) || args.itemId < 1)) throw bad("itemId 必须是正整数");
  if (args.itemIds !== undefined && (!args.itemIds.length || args.itemIds.length > 200)) throw bad("itemIds 需为 1–200 个正整数");
  if (args.key !== undefined && !/^\d{4}-\d{2}-\d{2}(?:~\d{2}-\d{2})?$/.test(args.key)) throw bad("key 格式应为 YYYY-MM-DD 或 YYYY-MM-DD~MM-DD");
  if (args.sort === "id" && args.offset !== undefined) throw bad("sort=id 不支持 offset，请改用 after");
  if (args.sort === "score" && args.after !== undefined) throw bad("sort=score 不支持 after，请改用 offset");
}

async function readLimited(r) {
  if (Number(r.headers.get("content-length")) > MAX_BODY) throw new Error("上游响应超过 256 KB，请缩小 limit 后重试");
  const chunks = [];
  let size = 0;
  for await (const c of r.body || []) {
    size += c.length;
    if (size > MAX_BODY) throw new Error("上游响应超过 256 KB，请缩小 limit 后重试");
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function upstreamError(r, text) {
  let msg = text.trim().slice(0, 300);
  try { msg = JSON.parse(text).error || msg; } catch {}
  if (r.status === 401) return "认证失败（401）：" + msg + "。请检查 RADAR_BOT_TOKEN 是否正确或已撤销";
  if (r.status === 403) return "访问被拒绝（403）：" + msg + "。账号可能已停用或处于维护暂停期";
  if (r.status === 429) return "请求过于频繁（429）：" + msg + "。请稍后重试";
  return "上游返回 " + r.status + "：" + msg;
}

async function invoke(name, args) {
  const t = typeof name === "string" ? byName.get(name) : null;
  if (!t) throw bad("未知工具: " + String(name));
  const urlErr = baseError();
  if (urlErr) throw new Error(urlErr);
  if (t.path.startsWith("/api/bot/") && !TOKEN) throw new Error("缺少环境变量 RADAR_BOT_TOKEN，请在雷达站点「我的 → 个人 Bot 接入」自助生成");
  check(args, t);
  let url = BASE + t.path;
  const qs = new URLSearchParams(), body = {};
  for (const k of t.props) {
    const v = args[k];
    if (v === undefined) continue;
    if (t.path.includes(":" + k)) url = url.replace(":" + k, encodeURIComponent(String(v)));
    else if (t.method === "GET") qs.set(k, String(v));
    else body[k] = v;
  }
  if (qs.size) url += "?" + qs;
  const headers = t.path.startsWith("/api/bot/") ? { Authorization: "Bearer " + TOKEN, "Content-Type": "application/json" } : {};
  let r;
  try {
    r = await fetch(url, { method: t.method, headers, ...(t.method === "POST" ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(TIMEOUT) });
  } catch (e) {
    if (e.name === "TimeoutError" || e.name === "AbortError") throw new Error("连接雷达站点超时（15 秒），请检查 RADAR_URL 与网络");
    throw new Error("无法连接雷达站点（" + (e.cause?.code || e.message) + "），请检查 RADAR_URL 与服务状态");
  }
  let text;
  try { text = await readLimited(r); }
  catch (e) { return { content: [{ type: "text", text: e.message }], isError: true }; }
  return { content: [{ type: "text", text: r.ok ? text : upstreamError(r, text) }], isError: !r.ok };
}

async function handle(line) {
  let msg;
  try { msg = JSON.parse(line); } catch { return { id: null, error: { code: -32700, message: "无效的 JSON 请求" } }; }
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) return { id: null, error: { code: -32600, message: "无效的 JSON-RPC 请求" } };
  const { id, method, params } = msg;
  const out = (result, error) => id === undefined ? null : { jsonrpc: "2.0", id, ...(error ? { error } : { result }) };
  if (method === "initialize") return out({ protocolVersion: params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: NAME, version: VERSION } });
  if (method === "ping") return out({});
  if (method === "tools/list") return out({ tools: TOOLS.map(({ name, description, props, required }) => ({ name, description, inputSchema: { type: "object", properties: Object.fromEntries(props.map((k) => [k, P[k]])), ...(required ? { required } : {}) } })) });
  if (method === "tools/call") {
    try {
      if (!params || typeof params !== "object") throw bad("tools/call 缺少 params");
      return out(await invoke(params.name, params.arguments));
    } catch (e) { return out(null, { code: e.code || -32603, message: e.message }); }
  }
  return out(null, { code: -32601, message: "不支持的方法: " + method });
}

// 串行队列：避免 async 处理期间 stdin 新数据重入导致行边界错乱。
let buf = "", running = false;
const queue = [];
async function drain() {
  if (running) return;
  running = true;
  while (queue.length) safeReply(await handle(queue.shift()));
  running = false;
}
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (line) queue.push(line);
  }
  if (buf.length > MAX_LINE) {
    buf = "";
    safeReply({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "请求行超过 1 MB 上限" } });
  }
  drain();
});
const cfgErr = baseError();
if (cfgErr || !TOKEN) process.stderr.write("FE-MCP 提示：" + [cfgErr, !TOKEN ? "请设置 RADAR_BOT_TOKEN" : ""].filter(Boolean).join("；") + "\n");
