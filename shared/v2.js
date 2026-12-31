/**
 * v2 预留「精简备用端口」。
 *
 * Netlify Functions 没有独立网络端口，这里用 /api/v2/* 路由命名空间预留。
 * 当前先开放一组稳定的最小能力：健康检查、列表、登录、上传（含分片）与下载。
 * 后续即使主 API 大改，或 Netlify 因部署积分不足无法推送新功能，这部分已部署的
 * 基础能力仍可作为兜底入口。未开放的路由统一返回「新后端暂未开放」。
 */
import { route } from "./core.js";

const PREFIX = "/api/v2";

function corsHeaders(env) {
  return {
    "Access-Control-Allow-Origin": (env && env.ALLOWED_ORIGIN) || "*",
    "Access-Control-Allow-Methods": "GET,HEAD,POST,DELETE,OPTIONS",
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

function placeholder(path, env) {
  return json(
    {
      ok: false,
      error: "新后端暂未开放",
      reserved: true,
      api: "v2",
      path,
    },
    501,
    env,
  );
}

/** 把 /api/v2/xxx 转发给 core 的 /api/xxx，仅允许白名单内的最小能力 */
function targetFor(method, path) {
  if (method === "GET" && (path === PREFIX + "/list" || path === PREFIX + "/files")) {
    return "/api/list";
  }
  if (method === "POST" && path === PREFIX + "/login") return "/api/login";
  if (method === "POST" && path === PREFIX + "/upload") return "/api/upload";
  if (method === "POST" && path === PREFIX + "/upload/part") return "/api/upload/part";
  if (method === "POST" && path === PREFIX + "/upload/complete") return "/api/upload/complete";
  if (method === "GET" && /^\/api\/v2\/intro\/[^/]+$/.test(path)) {
    return "/api" + path.slice(PREFIX.length);
  }
  if ((method === "GET" || method === "HEAD") && /^\/api\/v2\/download\/[^/]+$/.test(path)) {
    return "/api" + path.slice(PREFIX.length);
  }
  if (method === "DELETE" && /^\/api\/v2\/file\/[^/]+$/.test(path)) {
    return "/api" + path.slice(PREFIX.length);
  }
  return "";
}

async function forwardCore(request, env, targetPath) {
  const source = new URL(request.url);
  const target = new URL(targetPath, source.origin);
  target.search = source.search;
  const method = String(request.method || "GET").toUpperCase();
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("content-length");

  let body;
  if (method !== "GET" && method !== "HEAD") {
    const buf = await request.arrayBuffer();
    if (buf.byteLength) body = buf;
  }
  return route(new Request(target.toString(), { method, headers, body }), env);
}

async function healthResponse(request, env) {
  const source = new URL(request.url);
  const coreReq = new Request(new URL("/api/health", source.origin).toString(), {
    method: "GET",
    headers: request.headers,
  });
  const res = await route(coreReq, env);
  let data = {};
  try {
    data = await res.json();
  } catch {}
  return json(
    {
      ...data,
      api: "v2",
      mode: "mini-fallback",
      stable: true,
      features: [
        "health",
        "list",
        "login",
        "upload",
        "upload/part",
        "upload/complete",
        "download",
        "intro",
        "file/delete",
      ],
      reserved: ["/api/v2/account", "/api/v2/newyear/presence"],
    },
    res.status,
    env,
  );
}

export async function handleV2(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = String(request.method || "GET").toUpperCase();

  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(env) });
  }
  if (path === PREFIX || path === PREFIX + "/") {
    return json(
      {
        ok: true,
        api: "v2",
        mode: "mini-fallback",
        message: "精简备用接口已开放",
        features: ["health", "list", "login", "upload", "download"],
      },
      200,
      env,
    );
  }
  if (method === "GET" && path === PREFIX + "/health") {
    return healthResponse(request, env);
  }

  const target = targetFor(method, path);
  if (target) return forwardCore(request, env, target);

  // 包括 /api/v2/newyear/presence（跨年同时在线人数）在内，后续能力先占位不开放
  return placeholder(path, env);
}
