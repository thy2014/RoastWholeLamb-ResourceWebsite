/**
 * Netlify 入口（Functions v2，Request → Response 原生形态）。
 * 2026-12-24：在 core 路由外增加账号生命周期（最近登录、长期未登录自动注销、注销后文件保留上传者改为已注销）。
 * 通过 netlify.toml 里的 config.path 挂在 /api/* 上，内部复用 shared/core.js。
 */
import { route } from "../../shared/core.js";
import { handleRename } from "../../shared/rename.js";
import { handleV2 } from "../../shared/v2.js";
import { sendSmtpMail } from "../../shared/smtp.mjs";
import {
  maybePurgeInactive,
  recordLastLogin,
  isAccountActive,
  decodeTokenUser,
  inactiveDaysOf,
  jsonResponse,
} from "../../shared/account-lifecycle.js";

const CHECK_PURGE_PATHS = new Set([
  "/api/health",
  "/api/list",
  "/api/login",
  "/api/register",
  "/api/v2/health",
  "/api/v2/list",
  "/api/v2/files",
  "/api/v2/login",
]);
const INVITE_CODE = "67679178";

export default async (request) => {
  // 把 SMTP 发送器挂在请求级 env 上，core 不直接依赖 Node API，方便本地/Edge 复用
  const env = { ...process.env, __lambSendMail: sendSmtpMail };
  try {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = String(request.method || "GET").toUpperCase();

    if (method !== "OPTIONS" && CHECK_PURGE_PATHS.has(path)) {
      await maybePurgeInactive(env);
    }

    const needsActiveAccount =
      (method === "POST" &&
        (path === "/api/upload" ||
          path === "/api/upload/part" ||
          path === "/api/upload/complete" ||
          path === "/api/v2/upload" ||
          path === "/api/v2/upload/part" ||
          path === "/api/v2/upload/complete")) ||
      (method === "DELETE" && (/^\/api\/file\/[^/]+$/.test(path) || /^\/api\/v2\/file\/[^/]+$/.test(path)));
    if (needsActiveAccount) {
      const user = decodeTokenUser(request.headers.get("Authorization") || "");
      if (user && !(await isAccountActive(env, user))) {
        return jsonResponse({ ok: false, error: "账号不存在或已注销，请重新注册" }, 401, env);
      }
    }

    if (method === "POST" && path === "/api/register") {
      let invite = "";
      try {
        const body = await request.clone().json();
        invite = String((body && body.invite) || "").trim();
      } catch {}
      if (invite !== INVITE_CODE) {
        return jsonResponse({ ok: false, error: "邀请码不正确" }, 403, env);
      }
    }

    if (method === "POST" && path === "/api/rename") {
      return await handleRename(request, env);
    }

    if (path === "/api/v2" || path.indexOf("/api/v2/") === 0) {
      const res = await handleV2(request, env);
      if (method === "POST" && path === "/api/v2/login" && res.ok) {
        try {
          const data = await res.clone().json();
          if (data && data.ok && data.user) await recordLastLogin(env, data.user);
        } catch {}
      }
      return res;
    }

    const res = await route(request, env);

    if (method === "POST" && path === "/api/login" && res.ok) {
      try {
        const data = await res.clone().json();
        if (data && data.ok && data.user) await recordLastLogin(env, data.user);
      } catch {}
    }

    if (method === "GET" && path === "/api/health") {
      try {
        const data = await res.clone().json();
        data.inactiveDays = inactiveDaysOf(env);
        const headers = new Headers(res.headers);
        headers.set("Cache-Control", "no-store");
        return new Response(JSON.stringify(data), { status: res.status, headers });
      } catch {}
    }

    return res;
  } catch (err) {
    return jsonResponse({ ok: false, error: String((err && err.message) || err) }, 500, env);
  }
};

export const config = { path: "/api/*" };