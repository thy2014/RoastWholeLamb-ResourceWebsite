// 由 shared/core.js 生成，改后端请改 core.js 后重新生成
/**
 * 烤全羊资源站 · 后端逻辑（Cloudflare Worker 与 Vercel Edge 共用一份）
 *
 * 必填的环境变量只有一个：
 *   GH_TOKEN    GitHub 细粒度 token，权限只需要本仓库 Contents: Read and write
 *
 * 可选的：
 *   GH_REPO         默认 thy2014/RoastWholeLamb-ResourceWebsite
 *   GH_BRANCH       默认 main
 *   AUTH_SECRET     登录凭证签名密钥，不填就用 GH_TOKEN 派生
 *   ALLOWED_ORIGIN  默认 *，建议填 https://xn--15q708eq7j.xn--0iv.gay
 *   MAX_FILE_MB     单文件上限，默认 20
 *   ADMIN_USERS     逗号分隔的站长用户名，可删任何人的资源
 */

const GH_API = "https://api.github.com";
const MAX_FILE_MB = 20;
const TOKEN_TTL = 1000 * 60 * 60 * 24 * 30; // 30 天
const PBKDF2_ITER = 15000;
const INDEX_PATH = "data/index.json";
const ACCOUNTS_PATH = "data/accounts.json";
const FILES_DIR = "files";
const DEFAULT_REPO = "thy2014/RoastWholeLamb-ResourceWebsite";

/* ---------------- 响应与 CORS ---------------- */

function corsHeaders(env) {
  return {
    "Access-Control-Allow-Origin": (env && env.ALLOWED_ORIGIN) || "*",
    "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Max-Age": "86400",
  };
}

function json(data, status, env) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders(env),
    },
  });
}

const fail = (msg, status, env) => json({ ok: false, error: msg }, status || 400, env);

/* ---------------- 编码工具 ---------------- */

function utf8ToB64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

function b64ToUtf8(b64) {
  const bin = atob(String(b64 || "").replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function b64urlEncode(bytes) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(str) {
  const s = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const bin = atob(s + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function toHex(buf) {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function randomHex(n) {
  return toHex(crypto.getRandomValues(new Uint8Array(n)));
}

function sameString(a, b) {
  const x = String(a || "");
  const y = String(b || "");
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: PBKDF2_ITER, hash: "SHA-256" },
    key,
    256,
  );
  return toHex(bits);
}

/* ---------------- 登录凭证 ---------------- */

async function hmacSign(secret, text) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
  return b64urlEncode(new Uint8Array(sig));
}

async function makeToken(env, username) {
  const payload = b64urlEncode(
    new TextEncoder().encode(JSON.stringify({ u: username, exp: Date.now() + TOKEN_TTL })),
  );
  const sig = await hmacSign(secretOf(env), payload);
  return payload + "." + sig;
}

async function verifyToken(env, token) {
  if (!token || token.indexOf(".") < 0) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const expect = await hmacSign(secretOf(env), parts[0]);
  if (!sameString(parts[1], expect)) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[0])));
    if (!data || !data.u || !data.exp || data.exp < Date.now()) return null;
    return String(data.u);
  } catch {
    return null;
  }
}

function isAdmin(env, username) {
  const list = String(env.ADMIN_USERS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return list.indexOf(username) >= 0;
}

/* ---------------- GitHub 读写 ---------------- */

function ghToken(env) {
  return String(env.GH_TOKEN || "").trim();
}

function repoOf(env) {
  return String(env.GH_REPO || DEFAULT_REPO).trim();
}

/** 登录凭证的签名密钥：没配 AUTH_SECRET 就用 token 派生，效果一样，少填一个变量 */
function secretOf(env) {
  return String(env.AUTH_SECRET || "lamb|" + ghToken(env) + "|" + repoOf(env));
}

function ghHeaders(env) {
  return {
    Authorization: "Bearer " + ghToken(env),
    Accept: "application/vnd.github+json",
    "User-Agent": "roast-lamb-resource-site",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

function branchOf(env) {
  return String(env.GH_BRANCH || "main").trim();
}

/** 读一个仓库文件，返回 { sha, text }，不存在返回 null */
async function ghGet(env, path) {
  const url = `${GH_API}/repos/${repoOf(env)}/contents/${path}?ref=${branchOf(env)}&t=${Date.now()}`;
  const res = await fetch(url, { headers: ghHeaders(env) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`读取 ${path} 失败（GitHub ${res.status}）`);
  const data = await res.json();
  // 超过 1MB 的文件 contents 接口不给内容，只能走 download_url
  if (data.encoding === "base64" && data.content) {
    return { sha: data.sha, text: b64ToUtf8(data.content) };
  }
  if (data.download_url) {
    const raw = await fetch(data.download_url, { headers: ghHeaders(env) });
    if (!raw.ok) throw new Error(`读取 ${path} 失败（raw ${raw.status}）`);
    return { sha: data.sha, text: await raw.text() };
  }
  return { sha: data.sha, text: "" };
}

async function ghPut(env, path, contentB64, message, sha) {
  const body = { message, content: contentB64, branch: branchOf(env) };
  if (sha) body.sha = sha;
  const res = await fetch(`${GH_API}/repos/${repoOf(env)}/contents/${path}`, {
    method: "PUT",
    headers: { ...ghHeaders(env), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`写入 ${path} 失败（GitHub ${res.status}）${t.slice(0, 120)}`);
  }
  return res.json();
}

async function ghDelete(env, path, sha, message) {
  const res = await fetch(`${GH_API}/repos/${repoOf(env)}/contents/${path}`, {
    method: "DELETE",
    headers: { ...ghHeaders(env), "Content-Type": "application/json" },
    body: JSON.stringify({ message, sha, branch: branchOf(env) }),
  });
  if (!res.ok && res.status !== 404) {
    const t = await res.text();
    throw new Error(`删除 ${path} 失败（GitHub ${res.status}）${t.slice(0, 120)}`);
  }
}

async function readJson(env, path, fallback) {
  const file = await ghGet(env, path);
  if (!file) return { data: fallback, sha: null };
  try {
    const parsed = JSON.parse(file.text);
    return { data: parsed && typeof parsed === "object" ? parsed : fallback, sha: file.sha };
  } catch {
    return { data: fallback, sha: file.sha };
  }
}

/** 读-改-写；别人同时在写会撞 sha，自动重来 */
async function mutateJson(env, path, fallback, mutator, message) {
  let lastErr = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const cur = await readJson(env, path, fallback);
    const next = mutator(cur.data);
    try {
      await ghPut(env, path, utf8ToB64(JSON.stringify(next, null, 2)), message, cur.sha);
      return next;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
    }
  }
  throw lastErr || new Error(`更新 ${path} 失败`);
}

/* ---------------- 业务工具 ---------------- */

function maxBytes(env) {
  const mb = Number(env.MAX_FILE_MB) || MAX_FILE_MB;
  return Math.max(1, mb) * 1024 * 1024;
}

function safeName(name) {
  const cleaned = String(name || "file")
    .replace(/[\\/:*?"<>|\r\n\t]/g, "_")
    .replace(/^\.+/, "")
    .trim();
  const cut = cleaned.length > 90 ? cleaned.slice(cleaned.length - 90) : cleaned;
  return cut || "file";
}

function newId() {
  return Date.now().toString(36) + randomHex(3);
}

function rawUrl(env, stored) {
  const ownerRepo = repoOf(env);
  return `https://raw.githubusercontent.com/${ownerRepo}/${branchOf(env)}/${FILES_DIR}/${encodeURIComponent(stored)}`;
}

function cleanCategory(v) {
  const ok = ["software", "game", "doc", "image", "media", "other"];
  return ok.indexOf(v) >= 0 ? v : "other";
}

/* ---------------- 接口实现 ---------------- */

async function handleRegister(env, body) {
  const username = String((body && body.username) || "").trim();
  const password = String((body && body.password) || "");

  if (!/^[\w\u4e00-\u9fa5.-]{2,20}$/.test(username)) {
    return fail("用户名 2-20 位，只能用中英文、数字、下划线、点、短横线", 400, env);
  }
  if (password.length < 4 || password.length > 64) {
    return fail("密码要 4-64 位", 400, env);
  }

  const { data } = await readJson(env, ACCOUNTS_PATH, { users: {} });
  if (data.users && data.users[username]) {
    return fail("这个用户名已经有人用了", 409, env);
  }

  const salt = randomHex(16);
  const hash = await hashPassword(password, salt);
  const created = Date.now();

  try {
    await mutateJson(
      env,
      ACCOUNTS_PATH,
      { users: {} },
      (d) => {
        d.users = d.users || {};
        if (d.users[username]) throw new Error("用户名已被占用");
        d.users[username] = { salt, hash, iter: PBKDF2_ITER, created };
        return d;
      },
      `注册 ${username}`,
    );
  } catch (err) {
    const msg = String(err.message || "");
    if (msg.indexOf("占用") >= 0) return fail("这个用户名已经有人用了", 409, env);
    throw err;
  }

  return json(
    { ok: true, token: await makeToken(env, username), user: username, admin: isAdmin(env, username) },
    200,
    env,
  );
}

async function handleLogin(env, body) {
  const username = String((body && body.username) || "").trim();
  const password = String((body && body.password) || "");
  const { data } = await readJson(env, ACCOUNTS_PATH, { users: {} });
  const rec = data.users && data.users[username];
  if (!rec) return fail("用户名或密码不对", 401, env);
  const hash = await hashPassword(password, rec.salt);
  if (!sameString(hash, rec.hash)) return fail("用户名或密码不对", 401, env);
  return json(
    { ok: true, token: await makeToken(env, username), user: username, admin: isAdmin(env, username) },
    200,
    env,
  );
}

async function handleUpload(env, body, username) {
  const name = String((body && body.name) || "").trim().slice(0, 120);
  if (!name) return fail("缺少文件名", 400, env);

  const dataB64 = String((body && body.data) || "").replace(/\s/g, "");
  if (!dataB64) return fail("文件内容是空的", 400, env);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(dataB64.slice(0, 400))) return fail("文件内容格式不对", 400, env);

  const pad = dataB64.endsWith("==") ? 2 : dataB64.endsWith("=") ? 1 : 0;
  const size = Math.floor((dataB64.length * 3) / 4) - pad;
  if (size > maxBytes(env)) {
    return fail(`单个文件不能超过 ${Math.round(maxBytes(env) / 1024 / 1024)} MB`, 413, env);
  }

  const id = newId();
  const stored = `${id}__${safeName(name)}`;

  await ghPut(env, `${FILES_DIR}/${stored}`, dataB64, `上传 ${name}（${username}）`);

  const record = {
    id,
    name,
    stored,
    size,
    category: cleanCategory((body && body.category) || ""),
    uploader: username,
    time: Date.now(),
  };

  try {
    await mutateJson(
      env,
      INDEX_PATH,
      { files: [] },
      (d) => {
        d.files = Array.isArray(d.files) ? d.files : [];
        d.files.unshift(record);
        return d;
      },
      `登记 ${name}`,
    );
  } catch (err) {
    // 登记失败就把刚传的文件删掉，别留孤儿
    try {
      const f = await ghGet(env, `${FILES_DIR}/${stored}`);
      if (f) await ghDelete(env, `${FILES_DIR}/${stored}`, f.sha, `回滚 ${name}`);
    } catch {}
    throw err;
  }

  return json({ ok: true, file: record }, 200, env);
}

async function handleDelete(env, id, username) {
  const { data } = await readJson(env, INDEX_PATH, { files: [] });
  const files = Array.isArray(data.files) ? data.files : [];
  const target = files.find((f) => f.id === id);
  if (!target) return fail("没找到这个资源", 404, env);
  if (target.uploader !== username && !isAdmin(env, username)) {
    return fail("只能删自己传的", 403, env);
  }

  await mutateJson(
    env,
    INDEX_PATH,
    { files: [] },
    (d) => {
      d.files = (d.files || []).filter((f) => f.id !== id);
      return d;
    },
    `移除 ${target.name}`,
  );

  if (target.stored) {
    try {
      const file = await ghGet(env, `${FILES_DIR}/${target.stored}`);
      if (file) await ghDelete(env, `${FILES_DIR}/${target.stored}`, file.sha, `删除 ${target.name}`);
    } catch {}
  }

  return json({ ok: true }, 200, env);
}

async function handleDownload(env, id) {
  const { data } = await readJson(env, INDEX_PATH, { files: [] });
  const files = Array.isArray(data.files) ? data.files : [];
  const target = files.find((f) => f.id === id);
  if (!target || !target.stored) return fail("文件不存在", 404, env);

  const upstream = await fetch(rawUrl(env, target.stored), { headers: ghHeaders(env) });
  if (!upstream.ok) return fail(`源文件取不到（${upstream.status}）`, 502, env);

  const headers = {
    "Content-Type": upstream.headers.get("Content-Type") || "application/octet-stream",
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(target.name)}`,
    "Cache-Control": "public, max-age=600",
    ...corsHeaders(env),
  };
  const len = upstream.headers.get("Content-Length");
  if (len) headers["Content-Length"] = len;
  return new Response(upstream.body, { status: 200, headers });
}

/* ---------------- 路由 ---------------- */

function bearer(request) {
  const auth = request.headers.get("Authorization") || "";
  return auth.replace(/^Bearer\s+/i, "").trim();
}

export async function route(request, env) {
  const url = new URL(request.url);
  let path = url.pathname.replace(/\/+$/, "") || "/";

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(env) });
  }

  // Vercel 的 catch-all 会带上 /api 前缀，本地或 Worker 可能不带，统一补上
  if (path.indexOf("/api/") !== 0 && path !== "/api") path = "/api" + (path === "/" ? "" : path);

  if (path === "/api" || path === "/api/") {
    return json({ ok: true, service: "烤全羊资源站 API" }, 200, env);
  }

  if (path === "/api/health") {
    const ready = Boolean(ghToken(env));
    return json(
      { ok: ready, repo: repoOf(env), maxMB: Math.round(maxBytes(env) / 1024 / 1024) },
      200,
      env,
    );
  }

  if (path === "/api/list" && request.method === "GET") {
    const { data } = await readJson(env, INDEX_PATH, { files: [] });
    return json({ ok: true, files: Array.isArray(data.files) ? data.files : [] }, 200, env);
  }

  if (path === "/api/register" && request.method === "POST") {
    return handleRegister(env, await request.json().catch(() => ({})));
  }

  if (path === "/api/login" && request.method === "POST") {
    return handleLogin(env, await request.json().catch(() => ({})));
  }

  if (path === "/api/upload" && request.method === "POST") {
    const username = await verifyToken(env, bearer(request));
    if (!username) return fail("请先登录再上传", 401, env);
    return handleUpload(env, await request.json().catch(() => ({})), username);
  }

  const dl = /^\/api\/download\/([^/]+)$/.exec(path);
  if (dl && (request.method === "GET" || request.method === "HEAD")) {
    return handleDownload(env, decodeURIComponent(dl[1]));
  }

  const del = /^\/api\/file\/([^/]+)$/.exec(path);
  if (del && request.method === "DELETE") {
    const username = await verifyToken(env, bearer(request));
    if (!username) return fail("请先登录", 401, env);
    return handleDelete(env, decodeURIComponent(del[1]), username);
  }

  return fail("接口不存在", 404, env);
}

/**
 * Cloudflare Worker 入口。
 * 这个文件本身就是完整的 Worker：在 Cloudflare 里新建 Worker，
 * 把整个文件粘进去、点 Deploy 就能用，不需要配模块或构建步骤。
 */

/** Deno Deploy 入口：整份文件直接粘进 console.deno.com 的 Playground 即可运行 */
Deno.serve(async (request) => {
  try {
    return await route(request, Deno.env.toObject());
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: String((err && err.message) || err) }),
      { status: 500, headers: { "Content-Type": "application/json; charset=utf-8" } },
    );
  }
});
