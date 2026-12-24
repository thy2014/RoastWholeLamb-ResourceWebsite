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

  // 简介 / 介绍（Markdown）功能开关。
  // 后端 Netlify 重新部署、/api/intro/:id 上线之后改成 true，上传区会重新出现「简介」「介绍」，
  // 点卡片也会重新弹出详情窗口。现在是 false：相关代码都留着，只是不启用，上传照常。
  introEnabled: false,

  // 单文件上限（MB）。后端 MAX_FILE_MB 也要设成一样，两边保持一致。
  maxFileMB: 20,

  // 数据仓库（文件、清单、账号都存在这里）
  repo: {
    owner: "thy2014",
    name: "RoastWholeLamb-ResourceWebsite",
    branch: "main",
  },
};

// 文件密码 + 上传前挑选 + 链接资源：按需挂载样式与脚本（不改 index.html）
(function () {
  // lock.js / link.js 必须在 app.js 之前同步执行，才能拦住列表/下载请求
  document.write(
    '<link rel="stylesheet" href="lock.css?v=1" />' +
    '<link rel="stylesheet" href="pick.css?v=2" />' +
    '<link rel="stylesheet" href="link.css?v=1" />' +
    '<script src="lock.js?v=5"><\/script>' +
    '<script src="link.js?v=2"><\/script>'
  );
  var js = document.createElement("script");
  js.src = "pick.js?v=2";
  js.async = false;
  document.head.appendChild(js);
})();
