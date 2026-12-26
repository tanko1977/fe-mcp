// 技能包回归测试：本地 mock 服务 + 子进程调用 CLI，覆盖参数校验、鉴权、错误映射与体积上限
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";

const dir = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(dir, "fe-mcp-freebie-radar", "scripts", "radar.mjs");
const seen = [];

const srv = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const u = new URL(req.url, "http://x");
    seen.push({ path: u.pathname, query: u.search, auth: req.headers.authorization, body });
    const send = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(typeof obj === "string" ? obj : JSON.stringify(obj)); };
    if (u.pathname === "/api/bot/items") {
      if (u.searchParams.get("limit") === "99") return send(500, { error: "服务端炸了" });
      if (u.searchParams.get("limit") === "98") return send(200, { items: [], pad: "x".repeat(300 * 1024) });
      return send(200, { items: [{ id: 1, title: "示例", codes: [] }], next_cursor: 1, has_more: false });
    }
    if (u.pathname === "/api/bot/preferences") return send(200, { bound: true, userId: 1, active: true });
    if (u.pathname === "/api/bot/feedback") return send(200, { ok: true });
    if (u.pathname === "/api/bot/exposures") return send(200, { ok: true, recorded: 2, skipped: 0 });
    if (u.pathname === "/api/stats") return send(401, { error: "需要登录" });
    send(404, { error: "不存在" });
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const base = "http://127.0.0.1:" + srv.address().port;

const run = (args, env = {}) =>
  new Promise((resolve) => {
    const p = spawn(process.execPath, [cli, ...args], { env: { ...process.env, RADAR_URL: base, RADAR_BOT_TOKEN: "frbot_test_token", ...env } });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => resolve({ code, out, err }));
  });

let n = 0;
const ok = (name) => console.log(`ok ${++n} - ${name}`);

// 1 帮助
let r = await run(["--help"], { RADAR_URL: "", RADAR_BOT_TOKEN: "" });
assert.equal(r.code, 0); assert.match(r.out, /资源雷达 Skill 命令行/); ok("帮助信息");

// 2 条目查询与鉴权头
seen.length = 0;
r = await run(["items", "--limit", "5", "--personal", "1"]);
assert.equal(r.code, 0);
assert.equal(JSON.parse(r.out).items[0].title, "示例");
assert.equal(seen[0].auth, "Bearer frbot_test_token");
assert.match(seen[0].query, /limit=5/); assert.match(seen[0].query, /personal=1/); ok("items 请求与鉴权");

// 3 偏好
r = await run(["prefs"]);
assert.equal(r.code, 0); assert.equal(JSON.parse(r.out).active, true); ok("prefs 请求");

// 4 反馈 POST 体
seen.length = 0;
r = await run(["feedback", "--itemId", "101", "--action", "star"]);
assert.equal(r.code, 0); assert.deepEqual(JSON.parse(seen[0].body), { itemId: 101, action: "star" }); ok("feedback 请求体");

// 5 曝光 id 解析
seen.length = 0;
r = await run(["exposures", "--kind", "daily", "--itemIds", "1,2,3"]);
assert.equal(r.code, 0); assert.deepEqual(JSON.parse(seen[0].body), { kind: "daily", itemIds: [1, 2, 3] }); ok("exposures 请求体");

// 6 参数校验
for (const [args, kw] of [[["items", "--sort", "id", "--offset", "5"], "sort=id 不支持 offset"], [["items", "--limit", "0"], "limit"], [["items", "--bogus", "1"], "不支持参数"], [["nope"], "未知命令"], [["feedback", "--itemId", "1"], "缺少必填参数"], [["exposures", "--itemIds", "1,a"], "正整数"], [["items", "--since"], "缺少取值"]]) {
  r = await run(args);
  assert.equal(r.code, 1, args.join(" ")); assert.match(r.err, new RegExp(kw)); ok("校验拒绝：" + args.join(" "));
}

// 7 配置错误
r = await run(["items"], { RADAR_BOT_TOKEN: "" });
assert.equal(r.code, 1); assert.match(r.err, /RADAR_BOT_TOKEN/); ok("缺 Token");
r = await run(["items"], { RADAR_URL: "radar.example.com" });
assert.equal(r.code, 1); assert.match(r.err, /RADAR_URL/); ok("URL 缺协议");

// 8 上游错误映射
r = await run(["items", "--limit", "99"]);
assert.equal(r.code, 2); assert.match(r.err, /上游返回 500/); ok("上游 500");
r = await run(["stats"]);
assert.equal(r.code, 2); assert.match(r.err, /401/); assert.match(r.err, /LOGIN_REQUIRED/); ok("登录墙 401");

// 9 响应体积上限
r = await run(["items", "--limit", "98"]);
assert.equal(r.code, 2); assert.match(r.err, /256 KB/); ok("响应体积上限");

// 10 未支持命令与公开端点路径
r = await run(["digest", "--key", "2026-12-26"]);
assert.equal(r.code, 2); assert.match(r.err, /上游返回 404/); ok("digest 路径拼接");

// 11 版本
r = await run(["--version"]);
assert.equal(r.code, 0); assert.equal(r.out.trim(), "1.0.0"); ok("版本号");

srv.close();
console.log(`\n全部 ${n} 项通过`);
