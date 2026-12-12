/**
 * Vercel 入口（Edge Function）。
 * 仓库根目录有 api/ 目录时 Vercel 会自动识别，部署后地址形如 https://xxx.vercel.app/api/health
 */
import { route } from "../shared/core.js";

export const config = { runtime: "edge" };

export default async function handler(request) {
  try {
    return await route(request, process.env);
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: String((err && err.message) || err) }),
      { status: 500, headers: { "Content-Type": "application/json; charset=utf-8" } },
    );
  }
}
