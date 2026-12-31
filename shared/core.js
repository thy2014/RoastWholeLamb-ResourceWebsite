import { checkEmailForVerification, normalizeEmail } from "./email-policy.js";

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
 *   管理员账号固定为 thy2014（唯一），可删任何人的资源、查看注册 IP 并封禁账号
 */

const GH_API = "https://api.github.com";
const MAX_FILE_MB = 20;
const TOKEN_TTL = 1000 * 60 * 60 * 24 * 30; // 30 天
const PBKDF2_ITER = 15000;
const INDEX_PATH = "data/index.json";
const ACCOUNTS_PATH = "data/accounts.json";
const FILES_DIR = "files";
const PARTS_DIR = "files/.parts";
// 资源介绍（Markdown）存成 .md 文件，和主文件分开放在隐藏目录里
const INTRO_DIR = "files/.intros";
const DEFAULT_REPO = "thy2014/RoastWholeLamb-ResourceWebsite";
const ADMIN_USERNAME = "thy2014";
// 大文件分片上传：每片原始大小 3MB，base64 后约 4MB，留在 Netlify 6MB 请求体限制以内
const CHUNK_BYTES = 3 * 1024 * 1024;
const MAX_PARTS = 16;
// 邮箱验证码：10 分钟有效、60 秒冷却、单邮箱每日最多 8 次、单 IP 每小时最多 20 次、全站每日 400 次
const EMAIL_CODES_PATH = "data/email-codes.json";
const EMAIL_CODE_TTL = 10 * 60 * 1000;
const EMAIL_RESEND_COOLDOWN = 60 * 1000;
const EMAIL_CODE_MAX_ATTEMPTS = 5;
const EMAIL_PER_EMAIL_DAY = 8;
const EMAIL_PER_IP_HOUR = 20;
const EMAIL_DAILY_LIMIT = 400;
const INVITE_CODE = "67679178";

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

async function makeToken(env, username, tokenVersion) {
  const tv = Number(tokenVersion) || 0;
  const payload = b64urlEncode(
    new TextEncoder().encode(JSON.stringify({ u: username, exp: Date.now() + TOKEN_TTL, tv })),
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

async function verifyToken(env, token) {
  const data = await verifyTokenData(env, token);
  return data ? data.username : null;
}

function isAdmin(env, username) {
  return String(username || "").trim() === ADMIN_USERNAME;
}

/** 取访问者 IP：兼容 Netlify / Cloudflare / Vercel / 本地代理，仅管理员接口会返回 */
function clientIp(request) {
  const h = (request && request.headers) || {};
  const pick = (name) => String((typeof h.get === "function" ? h.get(name) : h[name]) || "").trim();
  const direct = pick("x-nf-client-connection-ip") || pick("cf-connecting-ip") || pick("x-real-ip");
  if (direct) return direct.slice(0, 64);
  const xff = pick("x-forwarded-for") || pick("x-vercel-forwarded-for");
  if (xff) return xff.split(",")[0].trim().slice(0, 64);
  return "";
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

/** 只取仓库文件的 sha 和 size，不下载内容（分片校验用） */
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

/** 仓库内任意路径的 raw 地址（逐段编码，保留斜杠） */
function rawUrlPath(env, repoPath) {
  const ownerRepo = repoOf(env);
  const segs = String(repoPath).split("/").map(encodeURIComponent).join("/");
  return `https://raw.githubusercontent.com/${ownerRepo}/${branchOf(env)}/${segs}`;
}

function partPath(id, index) {
  return `${PARTS_DIR}/${id}/${index}.part`;
}

function b64ByteLen(b64) {
  const s = String(b64 || "");
  const pad = s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0;
  return Math.floor((s.length * 3) / 4) - pad;
}

function cleanCategory(v) {
  const ok = ["software", "game", "doc", "image", "media", "other"];
  return ok.indexOf(v) >= 0 ? v : "other";
}

/** 简介：一行短文字，显示在文件卡片上 */
function cleanSummary(v) {
  return String(v == null ? "" : v)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

/** 介绍：Markdown 原文，保存为 .md 文件 */
function cleanIntro(v) {
  return String(v == null ? "" : v)
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .slice(0, 50000)
    .trim();
}

function introPath(id) {
  return `${INTRO_DIR}/${id}.md`;
}

/** 把简介/介绍写进记录，并把介绍存成 .md；返回 false 表示没写介绍文件 */
async function writeIntro(env, id, body, message) {
  const summary = cleanSummary(body && body.summary);
  const intro = cleanIntro(body && body.intro);
  if (!intro) return { summary, intro: false };
  await ghPut(env, introPath(id), utf8ToB64(intro + "\n"), message);
  return { summary, intro: true };
}

async function removeIntro(env, id, name) {
  try {
    const st = await ghStat(env, introPath(id));
    if (st) await ghDelete(env, introPath(id), st.sha, `删除 ${name} 的介绍`);
  } catch {}
}

/* ---------------- 接口实现 ---------------- */

/* ---------------- 邮箱验证码 ---------------- */

function emailRecordKey(purpose, email) {
  return purpose + ":" + email;
}

function shanghaiDateKey(ts) {
  return new Date(Number(ts) + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function emailCodeHash(env, purpose, email, code) {
  return hmacSign(secretOf(env), ["email-code", purpose, email, code].join("|"));
}

function randomSixDigitCode() {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / 1000000) * 1000000;
  do {
    crypto.getRandomValues(buf);
  } while (buf[0] >= limit);
  return String(buf[0] % 1000000).padStart(6, "0");
}

async function deliverVerificationMail(env, payload) {
  const sender = env && typeof env.__lambSendMail === "function" ? env.__lambSendMail : null;
  if (!sender) {
    const err = new Error("邮件发送服务未配置");
    err.code = "MAIL_NOT_CONFIGURED";
    throw err;
  }
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await sender(payload);
      return;
    } catch (err) {
      lastErr = err;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 350));
    }
  }
  throw lastErr || new Error("邮件发送失败");
}

async function handleSendEmailCode(env, body, ip) {
  const purposeRaw = String((body && body.purpose) || "register").trim().toLowerCase();
  const purpose = purposeRaw === "register" || purposeRaw === "reset" ? purposeRaw : "";
  if (!purpose) {
    return json({ ok: false, code: "INVALID_PURPOSE", error: "验证码用途不正确" }, 400, env);
  }
  const emailCheck = checkEmailForVerification(body && body.email);
  if (!emailCheck.ok) {
    return json({ ok: false, code: emailCheck.code, error: emailCheck.error }, 400, env);
  }
  const email = emailCheck.email;
  const username = String((body && body.username) || "").trim();
  const now = Date.now();

  if (purpose === "register") {
    if (!/^[\w\u4e00-\u9fa5.-]{2,20}$/.test(username)) {
      return fail("用户名 2-20 位，只能用中英文、数字、下划线、点、短横线", 400, env);
    }
    if (isAdmin(env, username)) {
      return fail("这个用户名为管理员保留，不能注册", 409, env);
    }
    const { data } = await readJson(env, ACCOUNTS_PATH, { users: {} });
    if (data.users && data.users[username]) {
      return fail("这个用户名已经有人用了", 409, env);
    }
  } else {
    if (!username) return fail("请输入用户名", 400, env);
    const { data } = await readJson(env, ACCOUNTS_PATH, { users: {} });
    const rec = data.users && data.users[username];
    if (!rec) return json({ ok: false, code: "USER_EMAIL_MISMATCH", error: "用户名或邮箱不匹配" }, 400, env);
    if (rec.banned) return fail("账号已被封禁，无法找回密码", 403, env);
    if (!rec.email) return fail("该账号尚未绑定邮箱，暂不支持找回密码", 400, env);
    if (normalizeEmail(rec.email) !== email) {
      return json({ ok: false, code: "USER_EMAIL_MISMATCH", error: "用户名或邮箱不匹配" }, 400, env);
    }
  }

  // 频率限制：同一邮箱 60 秒冷却、每日次数、同一 IP 每小时次数、全站每日上限
  const { data: codeData } = await readJson(env, EMAIL_CODES_PATH, { records: {}, sends: [] });
  const records = (codeData && codeData.records) || {};
  const key = emailRecordKey(purpose, email);
  const existing = records[key];
  if (existing && existing.sentAt && now - Number(existing.sentAt) < EMAIL_RESEND_COOLDOWN) {
    const wait = Math.ceil((EMAIL_RESEND_COOLDOWN - (now - Number(existing.sentAt))) / 1000);
    return json(
      { ok: false, code: "CODE_COOLDOWN", error: `发送太频繁，请 ${wait} 秒后再试`, retryAfter: wait },
      429,
      env,
    );
  }
  const allSends = Array.isArray(codeData && codeData.sends) ? codeData.sends : [];
  const sends = allSends.filter((s) => s && now - Number(s.t || 0) < 24 * 60 * 60 * 1000);
  const emailCount = sends.filter((s) => s.email === email).length;
  if (emailCount >= EMAIL_PER_EMAIL_DAY) {
    return json(
      { ok: false, code: "EMAIL_SEND_LIMIT", error: "这个邮箱今天发送验证码的次数太多了，请明天再试" },
      429,
      env,
    );
  }
  const ipKey = String(ip || "").slice(0, 64);
  if (ipKey) {
    const ipCount = sends.filter((s) => s.ip === ipKey && now - Number(s.t || 0) < 60 * 60 * 1000).length;
    if (ipCount >= EMAIL_PER_IP_HOUR) {
      return json({ ok: false, code: "IP_SEND_LIMIT", error: "当前网络发送验证码太频繁，请稍后再试" }, 429, env);
    }
  }
  const today = shanghaiDateKey(now);
  const dayCount = sends.filter((s) => shanghaiDateKey(s.t) === today).length;
  if (dayCount >= EMAIL_DAILY_LIMIT) {
    return json(
      { ok: false, code: "MAIL_DAILY_LIMIT", error: "今日验证码发送量已达上限，请明天再试" },
      503,
      env,
    );
  }

  const code = randomSixDigitCode();
  const codeHash = await emailCodeHash(env, purpose, email, code);
  const label = purpose === "reset" ? "找回密码" : "注册验证邮箱";
  const payload = {
    to: email,
    subject: "【烤全羊资源站】邮箱验证码",
    text:
      `你正在进行${label}，验证码：${code}\n\n` +
      "验证码 10 分钟内有效，请勿泄露给他人。如果这不是你本人操作，请忽略这封邮件。\n\n—— 烤全羊资源站",
    code,
    purpose,
  };

  let sendOk = false;
  try {
    await deliverVerificationMail(env, payload);
    sendOk = true;
  } catch (err) {
    sendOk = false;
  }

  // 无论成功失败都记录这次发送尝试，防止失败时被反复请求打爆 SMTP
  try {
    await mutateJson(
      env,
      EMAIL_CODES_PATH,
      { records: {}, sends: [] },
      (d) => {
        d.records = d.records && typeof d.records === "object" ? d.records : {};
        const kept = (Array.isArray(d.sends) ? d.sends : []).filter(
          (x) => x && now - Number(x.t || 0) < 24 * 60 * 60 * 1000,
        );
        kept.push({ t: now, email, ip: ipKey, purpose, ok: sendOk });
        if (kept.length > 2000) kept.splice(0, kept.length - 2000);
        d.sends = kept;
        if (sendOk) {
          d.records[key] = {
            purpose,
            email,
            username,
            codeHash,
            expiresAt: now + EMAIL_CODE_TTL,
            sentAt: now,
            attempts: 0,
            ip: ipKey,
          };
        }
        return d;
      },
      `记录邮箱验证码发送（${purpose}）`,
    );
  } catch (err) {
    if (sendOk) {
      return json({ ok: false, code: "MAIL_RECORD_FAILED", error: "验证码发送失败，请稍后再试" }, 500, env);
    }
  }

  if (!sendOk) {
    return json(
      { ok: false, code: "MAIL_SEND_FAILED", error: "验证码发送失败，请稍后再试或换用常用邮箱" },
      502,
      env,
    );
  }
  return json(
    { ok: true, message: "验证码已发送，请查收邮箱（10 分钟内有效）", expiresIn: 600, cooldown: 60 },
    200,
    env,
  );
}

async function verifyEmailCode(env, { purpose, email, username, code }) {
  const emailCheck = checkEmailForVerification(email);
  if (!emailCheck.ok) {
    return { ok: false, status: 400, code: emailCheck.code, error: emailCheck.error };
  }
  const cleanCode = String(code || "").trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    return { ok: false, status: 400, code: "CODE_INVALID", error: "请输入 6 位邮箱验证码" };
  }
  const normalized = emailCheck.email;
  const key = emailRecordKey(purpose, normalized);
  const { data } = await readJson(env, EMAIL_CODES_PATH, { records: {}, sends: [] });
  const rec = data && data.records && data.records[key];
  const now = Date.now();
  if (!rec || Number(rec.expiresAt) <= now) {
    return { ok: false, status: 400, code: "CODE_EXPIRED", error: "验证码不存在或已过期，请重新发送" };
  }
  if (String(rec.username || "") !== String(username || "")) {
    return { ok: false, status: 400, code: "CODE_INVALID", error: "验证码不正确" };
  }
  if ((Number(rec.attempts) || 0) >= EMAIL_CODE_MAX_ATTEMPTS) {
    return { ok: false, status: 429, code: "CODE_TOO_MANY_ATTEMPTS", error: "验证码错误次数过多，请重新发送" };
  }
  const hash = await emailCodeHash(env, purpose, normalized, cleanCode);
  if (!sameString(hash, rec.codeHash)) {
    await mutateJson(
      env,
      EMAIL_CODES_PATH,
      { records: {}, sends: [] },
      (d) => {
        d.records = d.records && typeof d.records === "object" ? d.records : {};
        if (d.records[key]) d.records[key].attempts = (Number(d.records[key].attempts) || 0) + 1;
        return d;
      },
      "记录验证码错误次数",
    );
    return { ok: false, status: 400, code: "CODE_INVALID", error: "验证码不正确" };
  }
  await mutateJson(
    env,
    EMAIL_CODES_PATH,
    { records: {}, sends: [] },
    (d) => {
      if (d.records) delete d.records[key];
      return d;
    },
    "核销邮箱验证码",
  );
  return { ok: true, email: normalized };
}

async function handleRegister(env, body, ip) {
  const username = String((body && body.username) || "").trim();
  const password = String((body && body.password) || "");
  const code = String((body && body.code) || "").trim();

  if (!/^[\w\u4e00-\u9fa5.-]{2,20}$/.test(username)) {
    return fail("用户名 2-20 位，只能用中英文、数字、下划线、点、短横线", 400, env);
  }
  if (password.length < 4 || password.length > 64) {
    return fail("密码要 4-64 位", 400, env);
  }
  if (isAdmin(env, username)) {
    return fail("这个用户名为管理员保留，不能注册", 409, env);
  }
  const emailCheck = checkEmailForVerification(body && body.email);
  if (!emailCheck.ok) {
    return json({ ok: false, code: emailCheck.code, error: emailCheck.error }, 400, env);
  }

  const { data } = await readJson(env, ACCOUNTS_PATH, { users: {} });
  if (data.users && data.users[username]) {
    return fail("这个用户名已经有人用了", 409, env);
  }

  const verified = await verifyEmailCode(env, {
    purpose: "register",
    email: emailCheck.email,
    username,
    code,
  });
  if (!verified.ok) {
    return json({ ok: false, code: verified.code, error: verified.error }, verified.status || 400, env);
  }

  const salt = randomHex(16);
  const hash = await hashPassword(password, salt);
  const created = Date.now();
  const registerIp = String(ip || "").slice(0, 64);

  try {
    await mutateJson(
      env,
      ACCOUNTS_PATH,
      { users: {} },
      (d) => {
        d.users = d.users || {};
        if (d.users[username]) throw new Error("用户名已被占用");
        d.users[username] = {
          salt,
          hash,
          iter: PBKDF2_ITER,
          created,
          ip: registerIp,
          email: emailCheck.email,
          emailVerified: true,
          emailVerifiedAt: created,
          tokenVersion: 0,
        };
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
    { ok: true, token: await makeToken(env, username, 0), user: username, admin: isAdmin(env, username) },
    200,
    env,
  );
}

async function handlePasswordReset(env, body) {
  const username = String((body && body.username) || "").trim();
  const newPassword = String((body && (body.newPassword || body.password)) || "");
  const code = String((body && body.code) || "").trim();
  if (!username) return fail("请输入用户名", 400, env);
  if (newPassword.length < 4 || newPassword.length > 64) return fail("密码要 4-64 位", 400, env);
  const emailCheck = checkEmailForVerification(body && body.email);
  if (!emailCheck.ok) {
    return json({ ok: false, code: emailCheck.code, error: emailCheck.error }, 400, env);
  }
  const { data } = await readJson(env, ACCOUNTS_PATH, { users: {} });
  const rec = data.users && data.users[username];
  if (!rec) return json({ ok: false, code: "USER_EMAIL_MISMATCH", error: "用户名或邮箱不匹配" }, 400, env);
  if (rec.banned) return fail("账号已被封禁，无法找回密码", 403, env);
  if (!rec.email) return fail("该账号尚未绑定邮箱，暂不支持找回密码", 400, env);
  if (normalizeEmail(rec.email) !== emailCheck.email) {
    return json({ ok: false, code: "USER_EMAIL_MISMATCH", error: "用户名或邮箱不匹配" }, 400, env);
  }

  const verified = await verifyEmailCode(env, {
    purpose: "reset",
    email: emailCheck.email,
    username,
    code,
  });
  if (!verified.ok) {
    return json({ ok: false, code: verified.code, error: verified.error }, verified.status || 400, env);
  }

  const salt = randomHex(16);
  const hash = await hashPassword(newPassword, salt);
  const resetAt = Date.now();
  await mutateJson(
    env,
    ACCOUNTS_PATH,
    { users: {} },
    (d) => {
      d.users = d.users || {};
      const user = d.users[username];
      if (!user) throw new Error("账号不存在");
      user.salt = salt;
      user.hash = hash;
      user.iter = PBKDF2_ITER;
      user.passwordResetAt = resetAt;
      user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
      user.email = emailCheck.email;
      user.emailVerified = true;
      return d;
    },
    `重置 ${username} 的密码`,
  );

  return json({ ok: true, message: "密码已重置，请重新登录" }, 200, env);
}

async function handleLogin(env, body) {
  const username = String((body && body.username) || "").trim();
  const password = String((body && body.password) || "");
  const { data } = await readJson(env, ACCOUNTS_PATH, { users: {} });
  const rec = data.users && data.users[username];
  if (!rec) return fail("用户名或密码不对", 401, env);
  if (rec.banned) return fail("账号已被封禁，无法登录", 403, env);
  const hash = await hashPassword(password, rec.salt);
  if (!sameString(hash, rec.hash)) return fail("用户名或密码不对", 401, env);
  return json(
    {
      ok: true,
      token: await makeToken(env, username, Number(rec.tokenVersion) || 0),
      user: username,
      admin: isAdmin(env, username),
    },
    200,
    env,
  );
}

/** 登录校验 + 账号存在性 + 封禁检查 + 登录凭证版本检查；上传、分片、完成、删除都要过这一层 */
async function requireActiveUser(env, request) {
  const tokenData = await verifyTokenData(env, bearer(request));
  if (!tokenData) return { error: fail("请先登录", 401, env) };
  const username = tokenData.username;
  const { data } = await readJson(env, ACCOUNTS_PATH, { users: {} });
  const rec = data.users && data.users[username];
  if (!rec) return { error: fail("账号不存在或已注销，请重新注册", 401, env) };
  if (rec.banned) return { error: fail("账号已被封禁，无法继续操作", 403, env) };
  if (tokenData.tv !== (Number(rec.tokenVersion) || 0)) {
    return { error: fail("登录已失效，请重新登录", 401, env) };
  }
  return { username };
}

function accountView(name, rec, uploadCount) {
  return {
    username: name,
    created: Number(rec.created) || 0,
    ip: String(rec.ip || rec.registerIp || "").slice(0, 64),
    lastLogin: Number(rec.lastLogin || rec.lastActive || 0) || 0,
    banned: !!rec.banned,
    bannedAt: Number(rec.bannedAt) || 0,
    banReason: String(rec.banReason || "").slice(0, 120),
    admin: isAdmin(null, name),
    uploads: Number(uploadCount) || 0,
  };
}

async function handleAdminUsers(env) {
  const [{ data: accData }, { data: idxData }] = await Promise.all([
    readJson(env, ACCOUNTS_PATH, { users: {} }),
    readJson(env, INDEX_PATH, { files: [] }),
  ]);
  const users = (accData && accData.users) || {};
  const files = Array.isArray(idxData && idxData.files) ? idxData.files : [];
  const counts = {};
  files.forEach((f) => {
    if (f && f.uploader) counts[f.uploader] = (counts[f.uploader] || 0) + 1;
  });
  const list = Object.keys(users).map((name) => accountView(name, users[name], counts[name] || 0));
  list.sort((a, b) => Number(b.admin) - Number(a.admin) || Number(b.created) - Number(a.created));
  return json({ ok: true, admin: ADMIN_USERNAME, users: list }, 200, env);
}

async function handleAdminBan(env, body, actor) {
  const username = String((body && body.username) || "").trim();
  if (!username) return fail("缺少用户名", 400, env);
  if (isAdmin(env, username)) return fail("管理员账号不能被封禁", 400, env);
  const banned = !(body && body.banned === false);
  const reason = cleanSummary(body && body.reason).slice(0, 120);
  let view = null;
  try {
    await mutateJson(
      env,
      ACCOUNTS_PATH,
      { users: {} },
      (d) => {
        d.users = d.users || {};
        const rec = d.users[username];
        if (!rec) throw new Error("账号不存在");
        rec.banned = banned;
        if (banned) {
          rec.bannedAt = Date.now();
          rec.bannedBy = actor;
          if (reason) rec.banReason = reason;
        } else {
          delete rec.bannedAt;
          delete rec.bannedBy;
          delete rec.banReason;
        }
        view = accountView(username, rec, 0);
        return d;
      },
      `${banned ? "封禁" : "解封"} ${username}`,
    );
  } catch (err) {
    const msg = String((err && err.message) || "");
    if (msg.indexOf("不存在") >= 0) return fail("账号不存在", 404, env);
    throw err;
  }
  return json({ ok: true, user: view }, 200, env);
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

  const gz = body.gz === true;
  const record = {
    id,
    name,
    stored,
    size: gz ? Math.max(0, Number(body.origSize) || 0) || size : size,
    category: cleanCategory((body && body.category) || ""),
    uploader: username,
    time: Date.now(),
  };
  if (gz) {
    record.encoding = "gzip";
    record.packedSize = size;
    if (!record.size) record.size = size;
  }
  if (body.type) record.type = String(body.type).slice(0, 100);

  // 简介 + 介绍（介绍另存为 files/.intros/<id>.md）
  let introMeta = { summary: "", intro: false };
  try {
    introMeta = await writeIntro(env, id, body, `写入 ${name} 的介绍`);
    if (introMeta.summary) record.summary = introMeta.summary;
    if (introMeta.intro) {
      record.intro = true;
      record.introPath = introPath(id);
    }
  } catch (err) {
    try { await removeIntro(env, id, name); } catch {}
    try {
      const f = await ghGet(env, `${FILES_DIR}/${stored}`);
      if (f) await ghDelete(env, `${FILES_DIR}/${stored}`, f.sha, `回滚 ${name}`);
    } catch {}
    throw err;
  }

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
    await removeIntro(env, id, name);
    throw err;
  }

  return json({ ok: true, file: record }, 200, env);
}

/* ---- 分片上传：大文件先一片片存进 files/.parts/<id>/，下载时再拼起来实时流出去 ---- */

async function handleUploadPart(env, body, username) {
  const id = String((body && body.id) || "").trim();
  if (!/^[a-z0-9]{8,32}$/.test(id)) return fail("上传编号不对", 400, env);
  const total = Number(body && body.total);
  if (!Number.isInteger(total) || total < 1 || total > MAX_PARTS) return fail("分片数量不对", 400, env);
  const index = Number(body && body.index);
  if (!Number.isInteger(index) || index < 0 || index >= total) return fail("分片序号不对", 400, env);

  const dataB64 = String((body && body.data) || "").replace(/\s/g, "");
  if (!dataB64) return fail("分片内容是空的", 400, env);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(dataB64.slice(0, 400))) return fail("分片内容格式不对", 400, env);
  const partBytes = b64ByteLen(dataB64);
  if (partBytes > CHUNK_BYTES + 3) return fail("分片太大了", 413, env);

  const path = partPath(id, index);
  const old = await ghStat(env, path);
  await ghPut(env, path, dataB64, `上传分片 ${id} 第 ${index + 1}/${total} 片（${username}）`, old ? old.sha : undefined);
  return json({ ok: true, id, index, size: partBytes }, 200, env);
}

async function handleUploadComplete(env, body, username) {
  const id = String((body && body.id) || "").trim();
  if (!/^[a-z0-9]{8,32}$/.test(id)) return fail("上传编号不对", 400, env);
  const name = String((body && body.name) || "").trim().slice(0, 120);
  if (!name) return fail("缺少文件名", 400, env);
  const total = Number(body && body.total);
  if (!Number.isInteger(total) || total < 1 || total > MAX_PARTS) return fail("分片数量不对", 400, env);
  const declaredSize = Number(body && body.size);
  if (!(declaredSize > 0)) return fail("缺少文件大小", 400, env);
  if (declaredSize > maxBytes(env)) {
    return fail(`单个文件不能超过 ${Math.round(maxBytes(env) / 1024 / 1024)} MB`, 413, env);
  }

  // 把每片确认一遍，所有分片都到了才登记
  let packed = 0;
  for (let i = 0; i < total; i++) {
    let st = null;
    try {
      st = await ghStat(env, partPath(id, i));
    } catch {}
    if (!st) return fail(`第 ${i + 1}/${total} 片还没传上去，重试一下`, 409, env);
    packed += st.size;
  }
  if (packed > maxBytes(env)) {
    return fail(`单个文件不能超过 ${Math.round(maxBytes(env) / 1024 / 1024)} MB`, 413, env);
  }

  const gz = body.gz === true;
  const record = {
    id,
    name,
    parts: total,
    size: declaredSize,
    category: cleanCategory((body && body.category) || ""),
    uploader: username,
    time: Date.now(),
  };
  if (gz) {
    record.encoding = "gzip";
    record.packedSize = packed;
  }
  if (body.type) record.type = String(body.type).slice(0, 100);

  // 简介 + 介绍（介绍另存为 files/.intros/<id>.md）
  try {
    const introMeta = await writeIntro(env, id, body, `写入 ${name} 的介绍`);
    if (introMeta.summary) record.summary = introMeta.summary;
    if (introMeta.intro) {
      record.intro = true;
      record.introPath = introPath(id);
    }
  } catch (err) {
    await removeIntro(env, id, name);
    throw err;
  }

  try {
    await mutateJson(
      env,
      INDEX_PATH,
      { files: [] },
      (d) => {
        d.files = Array.isArray(d.files) ? d.files : [];
        if (d.files.some((f) => f.id === id)) throw new Error("这个上传已经登记过了");
        d.files.unshift(record);
        return d;
      },
      `登记 ${name}`,
    );
  } catch (err) {
    if (String((err && err.message) || "").indexOf("登记过了") >= 0) {
      const { data } = await readJson(env, INDEX_PATH, { files: [] });
      const exist = (data.files || []).find((f) => f.id === id);
      if (exist) return json({ ok: true, file: exist }, 200, env);
    }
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

  if (target.intro) await removeIntro(env, target.id, target.name);

  if (target.parts) {
    for (let i = 0; i < target.parts; i++) {
      try {
        const st = await ghStat(env, partPath(target.id, i));
        if (st) await ghDelete(env, partPath(target.id, i), st.sha, `删除 ${target.name}`);
      } catch {}
    }
  } else if (target.stored) {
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
  if (!target || (!target.stored && !target.parts)) return fail("文件不存在", 404, env);

  const gz = target.encoding === "gzip";
  const headers = {
    "Content-Type": target.type || "application/octet-stream",
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(target.name)}`,
    "Cache-Control": "public, max-age=600",
    ...corsHeaders(env),
  };
  if (gz) headers["Content-Encoding"] = "gzip";
  const packedSize = Number(target.packedSize) || Number(target.size) || 0;

  // 分片文件：按顺序把每片从 GitHub 拉下来，边拉边吐给浏览器
  if (target.parts) {
    const total = Number(target.parts) || 0;
    if (packedSize) headers["Content-Length"] = String(packedSize);
    let index = 0;
    let reader = null;
    const stream = new ReadableStream({
      async pull(controller) {
        try {
          for (;;) {
            if (!reader) {
              if (index >= total) {
                controller.close();
                return;
              }
              const res = await fetch(rawUrlPath(env, partPath(target.id, index)), { headers: ghHeaders(env) });
              if (!res.ok || !res.body) {
                controller.error(new Error(`第 ${index + 1} 片取不到（${res.status}）`));
                return;
              }
              reader = res.body.getReader();
            }
            const { done, value } = await reader.read();
            if (done) {
              reader = null;
              index += 1;
              continue;
            }
            controller.enqueue(value);
            return;
          }
        } catch (err) {
          controller.error(err);
        }
      },
      cancel() {
        try {
          if (reader) reader.cancel();
        } catch {}
      },
    });
    return new Response(stream, { status: 200, headers });
  }

  const upstream = await fetch(rawUrl(env, target.stored), { headers: ghHeaders(env) });
  if (!upstream.ok) return fail(`源文件取不到（${upstream.status}）`, 502, env);

  if (packedSize) {
    headers["Content-Length"] = String(packedSize);
  } else {
    const len = upstream.headers.get("Content-Length");
    if (len) headers["Content-Length"] = len;
  }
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
    const body = await request.json().catch(() => ({}));
    if (String((body && body.invite) || "").trim() !== INVITE_CODE) {
      return json({ ok: false, code: "INVALID_INVITE", error: "邀请码不正确" }, 403, env);
    }
    return handleRegister(env, body, clientIp(request));
  }

  if (path === "/api/email/send-code" && request.method === "POST") {
    return handleSendEmailCode(env, await request.json().catch(() => ({})), clientIp(request));
  }

  if (path === "/api/password/reset" && request.method === "POST") {
    return handlePasswordReset(env, await request.json().catch(() => ({})));
  }

  if (path === "/api/login" && request.method === "POST") {
    return handleLogin(env, await request.json().catch(() => ({})));
  }

  if (path === "/api/admin/users" && request.method === "GET") {
    const actor = await verifyToken(env, bearer(request));
    if (!actor || !isAdmin(env, actor)) return fail("需要管理员账号", 403, env);
    return handleAdminUsers(env);
  }

  if (path === "/api/admin/ban" && request.method === "POST") {
    const actor = await verifyToken(env, bearer(request));
    if (!actor || !isAdmin(env, actor)) return fail("需要管理员账号", 403, env);
    return handleAdminBan(env, await request.json().catch(() => ({})), actor);
  }

  if (path === "/api/upload" && request.method === "POST") {
    const auth = await requireActiveUser(env, request);
    if (auth.error) return auth.error;
    return handleUpload(env, await request.json().catch(() => ({})), auth.username);
  }

  if (path === "/api/upload/part" && request.method === "POST") {
    const auth = await requireActiveUser(env, request);
    if (auth.error) return auth.error;
    return handleUploadPart(env, await request.json().catch(() => ({})), auth.username);
  }

  if (path === "/api/upload/complete" && request.method === "POST") {
    const auth = await requireActiveUser(env, request);
    if (auth.error) return auth.error;
    return handleUploadComplete(env, await request.json().catch(() => ({})), auth.username);
  }

  const introMatch = /^\/api\/intro\/([^/]+)$/.exec(path);
  if (introMatch && request.method === "GET") {
    const id = decodeURIComponent(introMatch[1]);
    const { data } = await readJson(env, INDEX_PATH, { files: [] });
    const target = (data.files || []).find((f) => f.id === id);
    if (!target) return fail("资源不存在", 404, env);
    if (!target.intro) return json({ ok: true, md: "", summary: target.summary || "" }, 200, env);
    const file = await ghGet(env, introPath(id));
    if (!file) return json({ ok: true, md: "", summary: target.summary || "" }, 200, env);
    return json({ ok: true, md: file.text, summary: target.summary || "" }, 200, env);
  }

  const dl = /^\/api\/download\/([^/]+)$/.exec(path);
  if (dl && (request.method === "GET" || request.method === "HEAD")) {
    return handleDownload(env, decodeURIComponent(dl[1]));
  }

  const del = /^\/api\/file\/([^/]+)$/.exec(path);
  if (del && request.method === "DELETE") {
    const auth = await requireActiveUser(env, request);
    if (auth.error) return auth.error;
    return handleDelete(env, decodeURIComponent(del[1]), auth.username);
  }

  return fail("接口不存在", 404, env);
}

/**
 * Cloudflare Worker 入口。
 * 这个文件本身就是完整的 Worker：在 Cloudflare 里新建 Worker，
 * 把整个文件粘进去、点 Deploy 就能用，不需要配模块或构建步骤。
 */
export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (err) {
      return json({ ok: false, error: String((err && err.message) || err) }, 500, env);
    }
  },
};
