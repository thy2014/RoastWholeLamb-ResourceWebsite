/**
 * Netlify 入口（Functions v2，Request → Response 原生形态）。
 * 通过 netlify.toml 里的 config.path 挂在 /api/* 上，内部复用 shared/core.js。
 */
import { route } from "../../shared/core.js";

export default async (request) => {
  try {
    return await route(request, process.env);
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: String((err && err.message) || err) }),
      { status: 500, headers: { "Content-Type": "application/json; charset=utf-8" } },
    );
  }
};

export const config = { path: "/api/*" };
