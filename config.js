/**
 * 烤全羊资源站 · 站点配置
 * 改完推到仓库，GitHub Pages 一两分钟就生效。
 */
window.SITE_CONFIG = {
  siteName: "烤全羊资源站",

  /**
   * 后端地址（Netlify Functions）。末尾不要带斜杠。
   * 以后绑了独立子域，把这里换成新域名就行。
   */
  apiBase: "https://roastwholelamb-resourcewebsite.netlify.app",

  // 单文件上限（MB）。后端 MAX_FILE_MB 也要设成一样，两边保持一致。
  maxFileMB: 20,

  // 数据仓库（文件、清单、账号都存在这里）
  repo: {
    owner: "thy2014",
    name: "RoastWholeLamb-ResourceWebsite",
    branch: "main",
  },
};
