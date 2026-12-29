/**
 * 账号生命周期：最近登录时间、长期未登录自动注销、注销后保留文件并把上传者改成「已注销」。
 * 只由 Netlify Functions 入口调用，不改动 shared/core.js 的现有接口逻辑。
 */

const GH_API = "https://api.github.com";
const INDEX_PATH = "data/index.json";
const ACCOUNTS_PATH = "data/accounts.json";
const FILES_DIR = "files";
const PARTS_DIR = "files/.parts";
const INTRO_DIR = "files/.intros";
const DEFAULT_REPO = "thy2014/RoastWholeLamb-ResourceWebsite";
const PROFILE_NAME_RE = /^\s*\{!0!:(.+?)\}\x2etxt\s*$/;
const DELETED_UPLOADER = "已注销";
const ADMIN_USERNAME = "thy2014";
const DEFAULT_INACTIVE_DAYS = 180;

function corsHeaders(env) {
  return {
    "Access-Control-Allow-Origin": (env && env.ALLOWED_ORIGIN) || "*",
    "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Max-Age": "86400",
  };
}

export function jsonResponse(data, status, env) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders(env),
    },
  });
}

function ghToken(env) {
  return String((env && env.GH_TOKEN) || "").trim();
}
function repoOf(env) {
  return String((env && env.GH_REPO) || DEFAULT_REPO).trim();
}
function branchOf(env) {
  return String((env && env.GH_BRANCH) || "main").trim();
}
function ghHeaders(env) {
  return {
    Authorization: "Bearer " + ghToken(env),
    Accept: "application/vnd.github+json",
    "User-Agent": "roast-lamb-resource-site",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

function b64ToUtf8(b64) {
  const bin = atob(String(b64 || "").replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
function utf8ToB64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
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

async function ghStat(env, path) {
  const url = `${GH_API}/repos/${repoOf(env)}/contents/${path}?ref=${branchOf(env)}&t=${Date.now()}`;
  const res = await fetch(url, { headers: ghHeaders(env) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`读取 ${path} 失败（GitHub ${res.status}）`);
  const data = await res.json();
  return { sha: data.sha, size: Number(data.size) || 0 };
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

export function inactiveDaysOf(env) {
  const n = Number(env && env.ACCOUNT_INACTIVE_DAYS);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_INACTIVE_DAYS;
}

function lastActiveOf(rec) {
  return Number(rec && (rec.lastLogin || rec.lastActive || rec.created)) || 0;
}

function profileUsernameOf(name) {
  const m = PROFILE_NAME_RE.exec(String(name || ""));
  return m ? m[1].trim() : "";
}

/** 带密码文件的名字里也写着上传者，账号注销时一起改成 已注销 */
export function scrubUploaderName(name, expiredSet) {
  return String(name || "").replace(
    /^(.*\[\s*-key-.+?,\s*\{?\d+\}?,\s*\{)([^}\]]*?)(\}\s*\]\s*)$/,
    (m, head, user, tail) => (expiredSet.has(String(user).trim()) ? head + DELETED_UPLOADER + tail : m),
  );
}

/**
 * 把超过 inactiveDays 没登录的账号删掉：
 * - 从 data/accounts.json 移除账号
 * - 他上传的公开文件全部保留，只把 uploader 改成「已注销」（密码后缀里的名字也一起改）
 * - 个人资料 txt 属于账号数据，一并清除，避免用户名继续留在列表里
 */
export async function purgeInactiveAccounts(env, now) {
  const stamp = Number(now) || Date.now();
  const days = inactiveDaysOf(env);
  const cutoff = stamp - days * 24 * 60 * 60 * 1000;
  const { data: accData } = await readJson(env, ACCOUNTS_PATH, { users: {} });
  const users = accData && accData.users && typeof accData.users === "object" ? accData.users : {};
  const expired = Object.keys(users).filter((name) => {
    if (String(name) === ADMIN_USERNAME) return false; // 管理员账号永不自动注销
    const last = lastActiveOf(users[name]);
    return last > 0 && last < cutoff;
  });
  if (!expired.length) return { removed: [], profiles: 0 };

  const expiredSet = new Set(expired);
  const { data: idxData } = await readJson(env, INDEX_PATH, { files: [] });
  const files = Array.isArray(idxData.files) ? idxData.files : [];
  const profileFiles = [];
  let affectsIndex = false;
  files.forEach((f) => {
    if (!f) return;
    const pUser = profileUsernameOf(f.name);
    if (pUser && expiredSet.has(pUser)) {
      profileFiles.push(f);
      affectsIndex = true;
      return;
    }
    if (f.uploader && expiredSet.has(String(f.uploader))) affectsIndex = true;
  });

  if (affectsIndex) {
    await mutateJson(
      env,
      INDEX_PATH,
      { files: [] },
      (d) => {
        const arr = Array.isArray(d.files) ? d.files : [];
        const next = [];
        arr.forEach((f) => {
          if (!f) return;
          const pUser = profileUsernameOf(f.name);
          if (pUser && expiredSet.has(pUser)) return;
          if (f.uploader && expiredSet.has(String(f.uploader))) {
            f.uploader = DELETED_UPLOADER;
            if (f.name) f.name = scrubUploaderName(f.name, expiredSet);
          }
          next.push(f);
        });
        d.files = next;
        return d;
      },
      `账号自动注销：文件保留，上传者改为${DELETED_UPLOADER}`,
    );
  }

  for (const f of profileFiles) {
    try {
      if (f.parts) {
        for (let i = 0; i < f.parts; i++) {
          const st = await ghStat(env, `${PARTS_DIR}/${f.id}/${i}.part`);
          if (st) await ghDelete(env, `${PARTS_DIR}/${f.id}/${i}.part`, st.sha, "清理已注销账号资料");
        }
      } else if (f.stored) {
        const st = await ghStat(env, `${FILES_DIR}/${f.stored}`);
        if (st) await ghDelete(env, `${FILES_DIR}/${f.stored}`, st.sha, "清理已注销账号资料");
      }
      if (f.intro) {
        const st = await ghStat(env, `${INTRO_DIR}/${f.id}.md`);
        if (st) await ghDelete(env, `${INTRO_DIR}/${f.id}.md`, st.sha, "清理已注销账号资料");
      }
    } catch {}
  }

  await mutateJson(
    env,
    ACCOUNTS_PATH,
    { users: {} },
    (d) => {
      d.users = d.users || {};
      expired.forEach((n) => { delete d.users[n]; });
      return d;
    },
    `删除 ${expired.length} 个长期未登录账号`,
  );

  return { removed: expired, profiles: profileFiles.length };
}

let lastPurgeCheck = 0;
const PURGE_CHECK_INTERVAL = 30 * 60 * 1000;
export async function maybePurgeInactive(env, force) {
  const now = Date.now();
  if (!force && now - lastPurgeCheck < PURGE_CHECK_INTERVAL) return;
  lastPurgeCheck = now;
  try {
    await purgeInactiveAccounts(env, now);
  } catch {}
}

export async function isAccountActive(env, username) {
  const name = String(username || "").trim();
  if (!name) return false;
  const { data } = await readJson(env, ACCOUNTS_PATH, { users: {} });
  return Boolean(data && data.users && Object.prototype.hasOwnProperty.call(data.users, name));
}

export async function recordLastLogin(env, username) {
  const name = String(username || "").trim();
  if (!name) return;
  await mutateJson(
    env,
    ACCOUNTS_PATH,
    { users: {} },
    (d) => {
      d.users = d.users || {};
      if (d.users[name]) d.users[name].lastLogin = Date.now();
      return d;
    },
    `记录 ${name} 最近登录`,
  );
}

/** 只解出 token 里的用户名，用于提前判断账号是否已经被注销；签名校验仍由 core 负责 */
export function decodeTokenUser(authHeader) {
  const token = String(authHeader || "").replace(/^Bearer\s+/i, "").trim();
  if (!token || token.indexOf(".") < 0) return "";
  try {
    const s = token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
    const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
    const bin = atob(s + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const data = JSON.parse(new TextDecoder().decode(bytes));
    return data && data.u ? String(data.u) : "";
  } catch {
    return "";
  }
}
