// FE-MCP 端到端与异常路径自测：本地 mock 雷达 + 子进程 stdio MCP 协议
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const seen = [];
let mockStatus = 200, mockBody = null;
const http = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    seen.push({ path: req.url, method: req.method, auth: req.headers.authorization, body });
    res.setHeader("Content-Type", "application/json");
    res.statusCode = mockStatus;
    res.end(mockBody ?? JSON.stringify({ ok: true, items: [{ id: 1, title: "测试条目" }], next_cursor: 1, has_more: false }));
  });
});
await new Promise((r) => http.listen(0, "127.0.0.1", r));
const port = http.address().port;
const BASE = `http://127.0.0.1:${port}`;

function start(env = {}) {
  const child = spawn(process.execPath, ["server.mjs"], {
    env: { ...process.env, RADAR_URL: BASE, RADAR_BOT_TOKEN: "frbot_test", ...env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let out = "";
  const pending = new Map();
  child.stdout.on("data", (c) => {
    out += c;
    let i;
    while ((i = out.indexOf("\n")) >= 0) {
      const m = JSON.parse(out.slice(0, i));
      out = out.slice(i + 1);
      pending.get(m.id)?.(m);
      pending.delete(m.id);
    }
  });
  let seq = 0;
  return {
    child,
    send: (msg) => new Promise((r) => { const id = ++seq; pending.set(id, r); child.stdin.write(JSON.stringify({ ...msg, id }) + "\n"); }),
    raw: (s) => child.stdin.write(s + "\n"),
    kill: () => child.kill(),
  };
}

const c = start();
const init = await c.send({ method: "initialize", params: { protocolVersion: "2025-03-26" } });
assert.equal(init.result.protocolVersion, "2025-03-26", "应回显客户端协议版本");
assert.equal(init.result.serverInfo.name, "FE-MCP");

const list = await c.send({ method: "tools/list" });
assert.deepEqual(list.result.tools.map((t) => t.name), ["radar_list_items", "radar_get_preferences", "radar_send_feedback", "radar_report_exposures"]);

const items = await c.send({ method: "tools/call", params: { name: "radar_list_items", arguments: { limit: 3, sort: "id" } } });
assert.equal(items.result.isError, false);
assert.equal(seen.at(-1).path, "/api/bot/items?limit=3&sort=id");
assert.equal(seen.at(-1).auth, "Bearer frbot_test");

await c.send({ method: "tools/call", params: { name: "radar_send_feedback", arguments: { itemId: 101, action: "star" } } });
assert.equal(seen.at(-1).method, "POST");
assert.equal(seen.at(-1).body, '{"itemId":101,"action":"star"}');

await c.send({ method: "tools/call", params: { name: "radar_report_exposures", arguments: { kind: "daily", itemIds: [101, 102] } } });
assert.equal(seen.at(-1).path, "/api/bot/exposures");

// 参数校验与 JSON-RPC 错误码
const cases = [
  [{ name: "radar_get_stats", arguments: {} }, -32602, "未知工具"],
  [{ name: "radar_list_items", arguments: { sort: "id", offset: 10 } }, -32602, "不支持 offset"],
  [{ name: "radar_list_items", arguments: { limit: "abc" } }, -32602, "必须是数字"],
  [{ name: "radar_list_items", arguments: { limit: 101 } }, -32602, "1–100"],
  [{ name: "radar_send_feedback", arguments: { itemId: 1 } }, -32602, "缺少必填参数"],
  [{ name: "radar_send_feedback", arguments: { itemId: 1, action: "delete" } }, -32602, "仅支持"],
  [{ name: "radar_report_exposures", arguments: { itemIds: [0] } }, -32602, "正整数数组"],
];
for (const [params, code, hint] of cases) {
  const r = await c.send({ method: "tools/call", params });
  assert.equal(r.error.code, code, "错误码应为 " + code);
  assert.ok(r.error.message.includes(hint), "提示应含「" + hint + "」");
}
assert.equal((await c.send({ method: "unknown/method" })).error.code, -32601);
c.raw("{bad json");
assert.equal((await c.send({ method: "ping" })).result && true, true, "非法 JSON 不应中断服务");

// 并发请求：一次写入多行，验证串行处理无重入
const batch = await Promise.all([
  c.send({ method: "tools/call", params: { name: "radar_list_items", arguments: { limit: 1, since: "2026-01-01T00:00:00.000Z" } } }),
  c.send({ method: "tools/call", params: { name: "radar_get_preferences", arguments: {} } }),
  c.send({ method: "tools/call", params: { name: "radar_list_items", arguments: { limit: 2, personal: true } } }),
]);
assert.ok(batch.every((r) => r.result.isError === false));

// 上游故障中文化
mockStatus = 401; mockBody = JSON.stringify({ error: "bot token 无效或已撤销" });
let r = await c.send({ method: "tools/call", params: { name: "radar_list_items", arguments: {} } });
assert.equal(r.result.isError, true);
assert.ok(r.result.content[0].text.includes("认证失败（401）") && r.result.content[0].text.includes("RADAR_BOT_TOKEN"));
mockStatus = 429; mockBody = JSON.stringify({ error: "请求过于频繁" });
r = await c.send({ method: "tools/call", params: { name: "radar_list_items", arguments: {} } });
assert.ok(r.result.content[0].text.includes("429"));
mockStatus = 500; mockBody = "<html>502 Bad Gateway</html>";
r = await c.send({ method: "tools/call", params: { name: "radar_list_items", arguments: {} } });
assert.ok(r.result.content[0].text.includes("上游返回 500"));

// 响应体积上限
mockStatus = 200; mockBody = JSON.stringify({ blob: "x".repeat(300 * 1024) });
r = await c.send({ method: "tools/call", params: { name: "radar_list_items", arguments: {} } });
assert.equal(r.result.isError, true);
assert.ok(r.result.content[0].text.includes("超过 256 KB"));
mockBody = null;
c.kill();

// 扩展模式与路径参数校验
const e = start({ FE_MCP_ENABLE_EXTRA: "1" });
assert.equal((await e.send({ method: "tools/list" })).result.tools.length, 8);
const badKey = await e.send({ method: "tools/call", params: { name: "radar_get_digest", arguments: { key: "../etc/passwd" } } });
assert.equal(badKey.error.code, -32602);
const digest = await e.send({ method: "tools/call", params: { name: "radar_get_digest", arguments: { key: "2026-12-26" } } });
assert.equal(digest.result.isError, false);
assert.equal(seen.at(-1).path, "/api/digests/2026-12-26");
e.kill();

// 开放平台提审包规范校验
const meta = JSON.parse(readFileSync("connector-meta.json", "utf8"));
const mcp = JSON.parse(readFileSync("mcp.json", "utf8"));
const tok = JSON.parse(readFileSync("token-schema.json", "utf8"));
assert.equal(meta.auth_mode, "token");
assert.equal(Object.keys(mcp.mcpServers).length, 1);
for (const f of tok.fields) assert.equal(mcp.mcpServers[meta.source].env[f.key], "${" + f.key + "}");
http.close();
console.log("FE-MCP 全面自测通过：协议协商 / 清单 / 端点转发 / 鉴权 / 参数校验 / 规范错误码 / 并发 / 上游故障 / 体积上限 / 扩展模式 / 配置安全");
