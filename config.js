/**
 * 烤全羊资源站 · 站点配置
 * 改完推到仓库，GitHub Pages 一两分钟就生效。
 */
window.SITE_CONFIG = {
  siteName: "烤全羊资源站",
  apiBase: "https://roastwholelamb-resourcewebsite.netlify.app",
  introEnabled: false,
  maxFileMB: 20,
  repo: {
    owner: "thy2014",
    name: "RoastWholeLamb-ResourceWebsite",
    branch: "main",
  },
};

// 文件密码 + 上传前挑选 + 链接资源 + 个人主页：按需挂载样式与脚本（不改 index.html）
(function () {
  // lock.js / link.js / profile.js 必须在 app.js 之前同步执行，才能拦住列表/下载/注册请求
  document.write(
    '<link rel="stylesheet" href="lock.css?v=1" />' +
    '<link rel="stylesheet" href="pick.css?v=2" />' +
    '<link rel="stylesheet" href="link.css?v=1" />' +
    '<link rel="stylesheet" href="profile.css?v=1" />' +
    '<script src="lock.js?v=7"><\/script>' +
    '<script src="link.js?v=2"><\/script>' +
    '<script src="profile.js?v=1"><\/script>'
  );
  var js = document.createElement("script");
  js.src = "pick.js?v=2";
  js.async = false;
  document.head.appendChild(js);
})();
