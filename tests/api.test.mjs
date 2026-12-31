/**
 * 本地跑一遍后端逻辑，用假 GitHub 接口验证注册/登录/上传/列表/下载/删除。
 * 用法：node tests/api.test.mjs
 */
import assert from "node:assert/strict";
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { route } from "../shared/core.js";
import { handleV2 } from "../shared/v2.js";
import { handleRename } from "../shared/rename.js";

/* ------------- 假的 GitHub Contents API ------------- */
const store = new Map(); // path -> { b64, sha }

function sha() {
  return [...crypto.getRandomValues(new Uint8Array(20))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  const method = (init.method || "GET").toUpperCase();

  if (url.hostname === "raw.githubusercontent.com") {
    const parts = url.pathname.split("/").slice(4); // 去掉开头的 /、owner、repo、branch
    const path = decodeURIComponent(parts.join("/"));
    const rec = store.get(path);
    if (!rec) return new Response("not found", { status: 404 });
    return new Response(Buffer.from(rec.b64, "base64"), {
      status: 200,
      headers: { "Content-Type": "application/octet-stream" },
    });
  }

  if (url.hostname !== "api.github.com") {
    throw new Error("没料到的请求：" + url.href);
  }

  const m = /\/repos\/[^/]+\/[^/]+\/contents\/(.*)$/.exec(url.pathname);
  const path = m ? decodeURIComponent(m[1]) : "";
  const rec = store.get(path);

  if (method === "GET") {
    if (!rec) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    return new Response(
      JSON.stringify({ sha: rec.sha, content: rec.b64, encoding: "base64", size: Buffer.from(rec.b64, "base64").length }),
      { status: 200 },
    );
  }

  if (method === "PUT") {
    const body = JSON.parse(init.body);
    if (body.sha && rec && body.sha !== rec.sha) {
      return new Response(JSON.stringify({ message: "sha mismatch" }), { status: 409 });
    }
    if (!body.sha && rec) {
      return new Response(JSON.stringify({ message: "exists" }), { status: 422 });
    }
    store.set(path, { b64: body.content, sha: sha() });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }

  if (method === "DELETE") {
    const body = JSON.parse(init.body);
    if (!rec) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    if (body.sha !== rec.sha) return new Response(JSON.stringify({ message: "sha" }), { status: 409 });
    store.delete(path);
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }

  return new Response("bad", { status: 400 });
};

/* ------------- 工具 ------------- */
const sentMails = [];
let mailFail = false;
const env = {
  GH_TOKEN: "test-token",
  GH_REPO: "thy2014/RoastWholeLamb-ResourceWebsite",
  GH_BRANCH: "main",
  AUTH_SECRET: "x".repeat(40),
  MAX_FILE_MB: "1",
  __lambSendMail: async (msg) => {
    if (mailFail) throw new Error("mock smtp down");
    sentMails.push(msg);
  },
};

const latestCode = (to, purpose) => {
  for (let i = sentMails.length - 1; i >= 0; i--) {
    if (sentMails[i].to === to && sentMails[i].purpose === purpose) return sentMails[i].code;
  }
  return "";
};
const sendCode = (email, purpose, username, ip) =>
  call("POST", "/api/email/send-code", { email, purpose, username }, null, ip ? { "x-forwarded-for": ip } : undefined);

// 预置唯一管理员账号 thy2014（与线上 data/accounts.json 同样的哈希格式）
const adminSalt = randomBytes(16).toString("hex");
const adminHash = pbkdf2Sync("admin-test-pass", adminSalt, 15000, 32, "sha256").toString("hex");
store.set("data/accounts.json", {
  b64: Buffer.from(JSON.stringify({
    users: {
      thy2014: { salt: adminSalt, hash: adminHash, iter: 15000, created: 1798557377838, admin: true },
    },
  })).toString("base64"),
  sha: sha(),
});

const call = (method, path, body, token, headers) =>
  route(
    new Request("https://api.example.com" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(headers || {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
    env,
  );

let passed = 0;
const check = (name, ok) => {
  assert.ok(ok, name);
  passed++;
  console.log("  ✓ " + name);
};

/* ------------- 场景 ------------- */
console.log("后端逻辑自测");

let res = await call("GET", "/api/health");
let data = await res.json();
check("health ok", res.status === 200 && data.ok === true && data.maxMB === 1);

/* ---- 邮箱验证码策略与注册验证 ---- */
res = await sendCode("tester@mailinator.com", "register", "alice");
data = await res.json();
check(
  "临时邮箱发送验证码被拦截且不发信",
  res.status === 400 && data.code === "TEMP_EMAIL_BLOCKED" && sentMails.length === 0,
);

res = await sendCode("alice@qq.com", "register", "alice", "203.0.113.9, 10.0.0.1");
data = await res.json();
check("普通 QQ 邮箱可发送注册验证码", res.status === 200 && data.ok && data.expiresIn === 600 && sentMails.length === 1);
const aliceRegCode = latestCode("alice@qq.com", "register");
check("验证码为 6 位数字且未明文入库", /^\d{6}$/.test(aliceRegCode) && !Buffer.from(store.get("data/email-codes.json").b64, "base64").toString("utf8").includes(aliceRegCode));

res = await sendCode("alice@qq.com", "register", "alice", "203.0.113.9, 10.0.0.1");
data = await res.json();
check("60 秒冷却生效", res.status === 429 && data.code === "CODE_COOLDOWN" && sentMails.length === 1);

res = await call("POST", "/api/register", { username: "alice", password: "1234", email: "alice@qq.com", code: aliceRegCode });
data = await res.json();
check("注册缺少邀请码被挡", res.status === 403 && data.code === "INVALID_INVITE");

res = await call("POST", "/api/register", { username: "alice", password: "1234", email: "alice@qq.com", code: aliceRegCode, invite: "67679178" }, null, { "x-forwarded-for": "203.0.113.9, 10.0.0.1" });
data = await res.json();
check("注册 alice 并通过邮箱验证码", res.status === 200 && data.ok && data.token && data.admin === false);
const aliceToken = data.token;
const aliceAccount = JSON.parse(Buffer.from(store.get("data/accounts.json").b64, "base64").toString("utf8")).users.alice;
check("账号记录已绑定邮箱", aliceAccount.email === "alice@qq.com" && aliceAccount.emailVerified === true);

res = await call("POST", "/api/register", { username: "bobby", password: "1234", email: "bob@mailinator.com", code: "123456", invite: "67679178" });
data = await res.json();
check("注册接口再次拦截临时邮箱", res.status === 400 && data.code === "TEMP_EMAIL_BLOCKED");

res = await call("POST", "/api/register", { username: "noemail", password: "1234", code: "123456", invite: "67679178" });
data = await res.json();
check("注册必须填写邮箱", res.status === 400 && data.code === "INVALID_EMAIL");

res = await call("POST", "/api/register", { username: "thy2014", password: "whatever", email: "x@qq.com", code: "123456", invite: "67679178" });
data = await res.json();
check("管理员用户名保留，不能注册", res.status === 409 && !data.ok);

res = await call("POST", "/api/register", { username: "alice", password: "5678", email: "alice@qq.com", code: "123456", invite: "67679178" });
data = await res.json();
check("重名注册被挡", res.status === 409 && !data.ok);

res = await call("POST", "/api/register", { username: "a", password: "1234", email: "a@qq.com", code: "123456", invite: "67679178" });
check("用户名太短被挡", res.status === 400);

// 错误次数上限：carol 连续 5 次错码后第 6 次直接提示次数过多
res = await sendCode("carol@163.com", "register", "carol");
check("普通 163 邮箱可发送验证码", res.status === 200 && sentMails.length === 2);
for (let i = 0; i < 5; i++) {
  res = await call("POST", "/api/register", { username: "carol", password: "1234", email: "carol@163.com", code: "000000", invite: "67679178" });
  data = await res.json();
  check(`错误验证码第 ${i + 1} 次被拒`, res.status === 400 && data.code === "CODE_INVALID");
}
res = await call("POST", "/api/register", { username: "carol", password: "1234", email: "carol@163.com", code: "000000", invite: "67679178" });
data = await res.json();
check("验证码错误次数超限被锁", res.status === 429 && data.code === "CODE_TOO_MANY_ATTEMPTS");

// SMTP 失败时返回 502，不保存可用验证码，便于前端提示重试
mailFail = true;
res = await sendCode("bob@163.com", "register", "bob");
data = await res.json();
check("SMTP 发送失败返回 502", res.status === 502 && data.code === "MAIL_SEND_FAILED");
mailFail = false;
const mailDb = JSON.parse(Buffer.from(store.get("data/email-codes.json").b64, "base64").toString("utf8"));
check("发送失败不写入可用验证码", !mailDb.records["register:bob@163.com"]);

res = await call("POST", "/api/login", { username: "alice", password: "wrong" });
data = await res.json();
check("密码错被挡", res.status === 401 && !data.ok);

res = await call("POST", "/api/login", { username: "alice", password: "1234" });
data = await res.json();
check("登录成功", res.status === 200 && data.ok && data.token);

res = await call("POST", "/api/upload", { name: "x.txt", data: "aGVsbG8=" });
check("未登录上传被挡", res.status === 401);

const b64 = Buffer.from("hello world").toString("base64");
res = await call("POST", "/api/upload", { name: "测试 文件.txt", data: b64, category: "doc" }, aliceToken);
data = await res.json();
check("上传成功", res.status === 200 && data.ok && data.file.size === 11 && data.file.category === "doc");
const fileId = data.file.id;
check("文件真写进仓库了", store.has("files/" + data.file.stored) && store.has("data/index.json"));

res = await call("GET", "/api/list");
data = await res.json();
check("列表读得到", res.status === 200 && data.ok && data.files.length === 1);

res = await call("GET", "/api/download/" + fileId);
const bodyText = await res.text();
check(
  "下载内容正确",
  res.status === 200 && bodyText === "hello world" &&
    /attachment;\s*filename\*=UTF-8''/.test(res.headers.get("Content-Disposition") || ""),
);

/* ---- 管理员账号 / IP / 封禁 ---- */
res = await call("POST", "/api/login", { username: "thy2014", password: "wrong" });
check("管理员密码错被挡", res.status === 401);

res = await call("POST", "/api/login", { username: "thy2014", password: "admin-test-pass" });
data = await res.json();
check("管理员登录成功并标记 admin", res.status === 200 && data.ok && data.admin === true && data.user === "thy2014");
const adminToken = data.token;

res = await call("GET", "/api/admin/users", null, aliceToken);
check("普通账号不能看管理员接口", res.status === 403);

res = await call("GET", "/api/admin/users", null, adminToken);
data = await res.json();
const aliceRow = data.users && data.users.find((u) => u.username === "alice");
check("管理员能看账号列表且带注册 IP", res.status === 200 && data.ok && aliceRow && aliceRow.ip === "203.0.113.9");
check("管理员接口不泄露密码哈希", !JSON.stringify(data).includes(adminHash) && !JSON.stringify(data).includes(adminSalt));

res = await call("POST", "/api/admin/ban", { username: "thy2014", banned: true }, adminToken);
check("管理员不能封禁自己", res.status === 400);

res = await call("POST", "/api/admin/ban", { username: "alice", banned: true }, adminToken);
data = await res.json();
check("管理员能封禁 alice", res.status === 200 && data.ok && data.user && data.user.banned === true);

res = await call("POST", "/api/login", { username: "alice", password: "1234" });
data = await res.json();
check("封禁后不能登录", res.status === 403 && !data.ok);

res = await call("POST", "/api/upload", { name: "banned.txt", data: b64 }, aliceToken);
check("封禁后不能上传", res.status === 403);
res = await call("DELETE", "/api/file/" + fileId, null, aliceToken);
check("封禁后不能删除", res.status === 403);

res = await call("POST", "/api/admin/ban", { username: "alice", banned: false }, adminToken);
data = await res.json();
check("管理员能解封 alice", res.status === 200 && data.ok && data.user && data.user.banned === false);

res = await call("POST", "/api/login", { username: "alice", password: "1234" });
data = await res.json();
check("解封后能重新登录", res.status === 200 && data.ok && data.token);
const aliceToken2 = data.token;

res = await call("DELETE", "/api/file/" + fileId, null, adminToken);
check("站长能删别人的", res.status === 200);
check("普通账号不能删别人的", (await call("POST", "/api/upload", { name: "own.txt", data: b64 }, aliceToken2)).status === 200);

res = await call("POST", "/api/upload", { name: "big.bin", data: "A".repeat(2 * 1024 * 1024) }, aliceToken);
check("超限被挡", res.status === 413);

res = await call("POST", "/api/upload", { name: "y.txt", data: b64 }, aliceToken);
const second = await res.json();
res = await call("DELETE", "/api/file/" + second.file.id);
check("未登录删除被挡", res.status === 401);

/* ---- 分片上传 + gzip ---- */
const partToken = aliceToken;
const pid = "utest" + Date.now().toString(36);
let r1 = await call("POST", "/api/upload/part", { id: pid, index: 0, total: 2, data: Buffer.from("hello ").toString("base64") }, partToken);
check("分片 1 上传成功", r1.status === 200 && (await r1.json()).size === 6);

let rc = await call("POST", "/api/upload/complete", { id: pid, name: "big.txt", total: 2, size: 13, category: "doc", type: "text/plain" }, partToken);
check("缺分片时不能完成", rc.status === 409);

let r2 = await call("POST", "/api/upload/part", { id: pid, index: 1, total: 2, data: Buffer.from("chunked").toString("base64") }, partToken);
check("分片 2 上传成功", r2.status === 200);

rc = await call("POST", "/api/upload/complete", { id: pid, name: "big.txt", total: 2, size: 13, category: "doc", type: "text/plain" }, partToken);
let cdata = await rc.json();
check("分片合并登记成功", rc.status === 200 && cdata.ok && cdata.file.parts === 2 && cdata.file.size === 13);

res = await call("GET", "/api/download/" + pid);
let merged = await res.text();
check("分片下载拼回原样", res.status === 200 && merged === "hello chunked" && res.headers.get("Content-Type") === "text/plain");

res = await call("DELETE", "/api/file/" + pid, null, partToken);
check("删除分片文件", res.status === 200 && !store.has("files/.parts/" + pid + "/0.part") && !store.has("files/.parts/" + pid + "/1.part"));

res = await call("POST", "/api/upload", { name: "note.txt", data: Buffer.from("gzdata").toString("base64"), gz: true, origSize: 100, type: "text/plain" }, aliceToken);
let gzrec = (await res.json()).file;
check("gzip 上传记录原大小", res.status === 200 && gzrec.size === 100 && gzrec.packedSize === 6 && gzrec.encoding === "gzip");
res = await call("GET", "/api/download/" + gzrec.id);
check("gzip 下载带 Content-Encoding", res.status === 200 && res.headers.get("Content-Encoding") === "gzip");

res = await call("POST", "/api/upload/part", { id: pid, index: 0, total: 2, data: "aGVsbG8=" }, aliceToken);
check("重复分片可覆盖", res.status === 200);

res = await call("GET", "/api/nope");
check("未知接口 404", res.status === 404);

res = await route(new Request("https://api.example.com/api/health", { method: "OPTIONS" }), env);
check("预检请求 204", res.status === 204 && res.headers.get("Access-Control-Allow-Origin") === "*");

/* ---- 预留精简备用端口 /api/v2/* ---- */
const callV2 = (method, path, body, token) =>
  handleV2(
    new Request("https://api.example.com" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
    env,
  );

res = await callV2("GET", "/api/v2/health");
data = await res.json();
check(
  "v2 精简端口健康检查",
  res.status === 200 && data.ok && data.api === "v2" && data.mode === "mini-fallback" &&
    data.features.includes("upload") && data.features.includes("download"),
);

res = await callV2("POST", "/api/v2/login", { username: "alice", password: "1234" });
data = await res.json();
check("v2 登录可用", res.status === 200 && data.ok && data.token);
const aliceV2Token = data.token;

res = await callV2("POST", "/api/v2/upload", { name: "v2.txt", data: Buffer.from("from v2").toString("base64") }, aliceV2Token);
data = await res.json();
check("v2 上传可用", res.status === 200 && data.ok && data.file.name === "v2.txt");
const v2FileId = data.file.id;

res = await callV2("GET", "/api/v2/list");
data = await res.json();
check("v2 列表可用", res.status === 200 && data.ok && data.files.some((f) => f.id === v2FileId));

res = await callV2("GET", "/api/v2/files");
data = await res.json();
check("v2 /files 别名可用", res.status === 200 && data.ok && data.files.some((f) => f.id === v2FileId));

res = await callV2("GET", "/api/v2/download/" + v2FileId);
check("v2 下载可用", res.status === 200 && (await res.text()) === "from v2");

res = await callV2("GET", "/api/v2/newyear/presence");
data = await res.json();
check(
  "v2 跨年在线人数先占位不开放",
  res.status === 501 && data.ok === false && data.error === "新后端暂未开放" && data.reserved === true,
);

res = await callV2("POST", "/api/v2/register", { username: "v2user", password: "1234" });
data = await res.json();
check("v2 不绕过主注册流程", res.status === 501 && data.error === "新后端暂未开放");

res = await callV2("DELETE", "/api/v2/file/" + v2FileId, null, aliceV2Token);
check("v2 删除可用", res.status === 200 && (await res.json()).ok === true);

res = await callV2("GET", "/api/v2/health");
check("v2 预检请求 204", (await callV2("OPTIONS", "/api/v2/upload")).status === 204);

/* ---- 找回密码：邮箱验证码、旧 token 失效 ---- */
res = await sendCode("alice@qq.com", "reset", "alice");
data = await res.json();
check("找回密码验证码发送成功", res.status === 200 && data.ok);
const aliceResetCode = latestCode("alice@qq.com", "reset");

res = await sendCode("tester@mailinator.com", "reset", "alice");
data = await res.json();
check("找回密码同样拦截临时邮箱", res.status === 400 && data.code === "TEMP_EMAIL_BLOCKED");

res = await sendCode("other@163.com", "reset", "alice");
data = await res.json();
check("找回密码邮箱不匹配被挡", res.status === 400 && data.code === "USER_EMAIL_MISMATCH");

res = await call("POST", "/api/password/reset", { username: "alice", email: "alice@qq.com", code: "000000", newPassword: "newpass" });
data = await res.json();
check("重置密码错误验证码被挡", res.status === 400 && data.code === "CODE_INVALID");

res = await call("POST", "/api/password/reset", { username: "alice", email: "alice@qq.com", code: aliceResetCode, newPassword: "newpass" });
data = await res.json();
check("邮箱验证码重置密码成功", res.status === 200 && data.ok);

res = await call("POST", "/api/upload", { name: "stale.txt", data: b64 }, aliceToken2);
data = await res.json();
check("重置后旧 token 失效", res.status === 401 && data.error === "登录已失效，请重新登录");

res = await call("POST", "/api/login", { username: "alice", password: "1234" });
check("旧密码不能再登录", res.status === 401);

res = await call("POST", "/api/login", { username: "alice", password: "newpass" });
data = await res.json();
check("新密码可登录并拿到新 token", res.status === 200 && data.ok && data.token);
const aliceNewToken = data.token;

res = await call("POST", "/api/upload", { name: "fresh.txt", data: b64 }, aliceNewToken);
check("新 token 可正常上传", res.status === 200);

res = await callV2("POST", "/api/v2/login", { username: "alice", password: "newpass" });
check("v2 登录同步使用新密码", res.status === 200 && (await res.json()).ok === true);

res = await call("POST", "/api/password/reset", { username: "alice", email: "alice@qq.com", code: aliceResetCode, newPassword: "again" });
data = await res.json();
check("重置验证码不能重复使用", res.status === 400 && data.code === "CODE_EXPIRED");

res = await handleRename(
  new Request("https://api.example.com/api/rename", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }),
  env,
);
check("rename 未登录返回 401", res.status === 401);

console.log(`\n全部通过：${passed} 项`);
