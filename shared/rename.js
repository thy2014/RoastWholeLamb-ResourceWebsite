/**
 * 烤全羊资源站 · 重命名账号用户名（POST /api/rename）
 * 独立模块，不修改 shared/core.js；由 netlify/functions/api.mjs 在路由前调用。
 * 需要和 core.js 使用相同的 GH_TOKEN / AUTH_SECRET / GH_REPO / GH_BRANCH 环境变量。
 */

const GH_API = "https://api.github.com";
const TOKEN_TTL = 1000 * 60 * 60 * 24 * 30;
const INDEX_PATH = "data/index.json";
const ACCOUNTS_PATH = "data/accounts.json";
const FILES_DIR = "files";
const DEFAULT_REPO = "thy2014/RoastWholeLamb-ResourceWebsite";
const ADMIN_USERNAME = "thy2014";
const PROFILE_NAME_RE = /^\s*\{!0!:(.+?)\}\x2etxt\s*$/;
const LOCKED_NAME_RE = /^(.*\[\s*-key-.+?,\s*\{?\d+\}?,\s*\{)([^}\]]*?)(\}\s*\]\s*)$/;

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

function sameString(a, b) {
  const x = String(a || "");
  const y = String(b || "");
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

function ghToken(env) {
  return String(env.GH_TOKEN || "").trim();
}

function repoOf(env) {
  return String(env.GH_REPO || DEFAULT_REPO).trim();
}

function branchOf(env) {
  return String(env.GH_BRANCH || "main").trim();
}

function secretOf(env) {
  return String(env.AUTH_SECRET || "lamb|" + ghToken(env) + "|" + repoOf(env));
}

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

async function makeToken(env, username, tokenVersion) {
  const payload = b64urlEncode(
    new TextEncoder().encode(JSON.stringify({ u: username, exp: Date.now() + TOKEN_TTL, tv: Number(tokenVersion) || 0 })),
  );
  const sig = await hmacSign(secretOf(env), payload);
  return payload + "." + sig;
}

async function verifyTokenData(env, token) {
  if (!token || token.indexOf(".") < 0) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const expect = await hmacSign(secretOf(env), parts[0]);
  if (!sameString(parts[1], expect)) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[0])));
    if (!data || !data.u || !data.exp || data.exp < Date.now()) return null;
    return { username: String(data.u), tv: Number(data.tv) || 0 };
  } catch {
    return null;
  }
}

function ghHeaders(env) {
  return {
    Authorization: "Bearer " + ghToken(env),
    Accept: "application/vnd.github+json",
    "User-Agent": "roast-lamb-resource-site",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

async function ghGet(env, path) {
  const url = `${GH_API}/repos/${repoOf(env)}/contents/${path}?ref=${branchOf(env)}&t=${Date.now()}`;
  const res = await fetch(url, { headers: ghHeaders(env) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`读取 ${path} 失败（GitHub ${res.status}）`);
  const data = await res.json();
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

function renameUploaderInLockedName(name, oldUsername, newUsername) {
  return String(name || "").replace(LOCKED_NAME_RE, (m, head, user, tail) =>
    String(user).trim() === oldUsername ? head + newUsername + tail : m
  );
}

export async function handleRename(request, env) {
  try {
    const auth = String(request.headers.get("Authorization") || "");
    const token = auth.replace(/^Bearer\s+/i, "").trim();
    const tokenData = await verifyTokenData(env, token);
    if (!tokenData) return fail("请先登录", 401, env);
    const oldUsername = tokenData.username;

    const { data: accData } = await readJson(env, ACCOUNTS_PATH, { users: {} });
    const current = accData.users && accData.users[oldUsername];
    if (!current) return fail("账号不存在或已注销，请重新注册", 401, env);
    if (current.banned) return fail("账号已被封禁，无法继续操作", 403, env);
    if (tokenData.tv !== (Number(current.tokenVersion) || 0)) {
      return fail("登录已失效，请重新登录", 401, env);
    }

    const body = await request.json().catch(() => ({}));
    const newUsername = String((body && body.newUsername) || "").trim();
    if (!/^[\w\u4e00-\u9fa5.-]{2,20}$/.test(newUsername)) {
      return fail("用户名 2-20 位，只能用中英文、数字、下划线、点、短横线", 400, env);
    }
    if (String(oldUsername).trim() === ADMIN_USERNAME) {
      return fail("管理员账号不能重命名", 403, env);
    }
    if (newUsername === oldUsername) {
      return fail("新用户名和当前用户名一样", 400, env);
    }
    if (newUsername === ADMIN_USERNAME) {
      return fail("这个用户名为管理员保留，不能使用", 409, env);
    }
    if (newUsername === "已注销") {
      return fail("这个用户名不可用", 409, env);
    }

    try {
      await mutateJson(
        env,
        ACCOUNTS_PATH,
        { users: {} },
        (d) => {
          d.users = d.users || {};
          if (!d.users[oldUsername]) throw new Error("账号不存在");
          if (d.users[newUsername]) throw new Error("用户名已被占用");
          d.users[newUsername] = d.users[oldUsername];
          delete d.users[oldUsername];
          return d;
        },
        `重命名账号 ${oldUsername} → ${newUsername}`,
      );
    } catch (err) {
      const msg = String((err && err.message) || "");
      if (msg.indexOf("占用") >= 0) return fail("这个用户名已经有人用了", 409, env);
      if (msg.indexOf("不存在") >= 0) return fail("账号不存在或已注销，请重新登录", 401, env);
      throw err;
    }

    let profileFile = null;
    try {
      await mutateJson(
        env,
        INDEX_PATH,
        { files: [] },
        (d) => {
          const arr = Array.isArray(d.files) ? d.files : [];
          arr.forEach((f) => {
            if (!f || typeof f !== "object") return;
            if (f.uploader === oldUsername) f.uploader = newUsername;
            if (!f.name) return;
            const m = PROFILE_NAME_RE.exec(String(f.name));
            if (m && m[1].trim() === oldUsername) {
              f.name = `{!0!:${newUsername}}.txt`;
              profileFile = f;
            } else {
              f.name = renameUploaderInLockedName(f.name, oldUsername, newUsername);
            }
          });
          d.files = arr;
          return d;
        },
        `重命名账号：迁移 ${oldUsername} 的上传记录`,
      );
    } catch (err) {
      try {
        await mutateJson(
          env,
          ACCOUNTS_PATH,
          { users: {} },
          (d) => {
            d.users = d.users || {};
            if (d.users[newUsername] && !d.users[oldUsername]) {
              d.users[oldUsername] = d.users[newUsername];
              delete d.users[newUsername];
            }
            return d;
          },
          `回滚账号重命名 ${newUsername} → ${oldUsername}`,
        );
      } catch (_) {}
      throw err;
    }

    if (profileFile && profileFile.stored) {
      try {
        const path = `${FILES_DIR}/${profileFile.stored}`;
        const file = await ghGet(env, path);
        if (file) {
          let info = null;
          try { info = JSON.parse(file.text); } catch (_) {}
          if (info && typeof info === "object" && info.username === oldUsername) {
            info.username = newUsername;
            await ghPut(
              env,
              path,
              utf8ToB64(JSON.stringify(info, null, 2)),
              `更新 ${newUsername} 的个人资料`,
              file.sha,
            );
          }
        }
      } catch (_) {}
    }

    return json(
      {
        ok: true,
        token: await makeToken(env, newUsername, Number(current.tokenVersion) || 0),
        user: newUsername,
        admin: false,
        renamedFrom: oldUsername,
      },
      200,
      env,
    );
  } catch (err) {
    return fail(String((err && err.message) || err), 500, env);
  }
}
