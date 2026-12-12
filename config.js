/**
 * 烤全羊资源站 · 站点配置
 * 改完推到仓库，GitHub Pages 一两分钟就生效。
 */
window.SITE_CONFIG = {
  siteName: "烤全羊资源站",

  /**
   * 后端地址：留空表示页面和接口在同一个域名下。
   * 页面在 GitHub Pages、后端在 Cloudflare 或 Vercel 时，这里要填后端的根地址，
   * 例如 "https://roast-lamb-api.你的名字.workers.dev"，末尾不要带斜杠。
   */
  apiBase: "",

  // 单文件上限（MB）。后端也用 MAX_FILE_MB 限制，两边最好填一样。
  maxFileMB: 20,

  // 数据仓库（文件、清单、账号都存在这里）
  repo: {
    owner: "thy2014",
    name: "RoastWholeLamb-ResourceWebsite",
    branch: "main",
  },
};
