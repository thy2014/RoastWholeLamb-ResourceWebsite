/**
 * 烤全羊资源站 · 站点配置
 * 改完推到仓库，GitHub Pages 一两分钟就生效。
 */
window.SITE_CONFIG = {
  siteName: "烤全羊资源站",
  apiBase: "https://roastwholelamb-resourcewebsite.netlify.app",
  introEnabled: true,
  maxFileMB: 20,
  // 跨年同时在线人数：后端 /api/v2/newyear/presence 开放后再改为 true
  newYearOnlineEnabled: false,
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
    '<link rel="stylesheet" href="admin.css?v=1" />' +
    '<link rel="stylesheet" href="lock.css?v=1" />' +
    '<link rel="stylesheet" href="pick.css?v=2" />' +
    '<link rel="stylesheet" href="link.css?v=1" />' +
    '<link rel="stylesheet" href="profile.css?v=1" />' +
    '<link rel="stylesheet" href="avatar.css?v=1" />' +
    '<link rel="stylesheet" href="settings.css?v=1" />' +
    '<link rel="stylesheet" href="account.css?v=2" />' +
    '<link rel="stylesheet" href="threads.css?v=1" />' +
    '<link rel="stylesheet" href="newyear.css?v=1" />' +
    '<link rel="stylesheet" href="i18n.css?v=1" />' +
    '<link rel="stylesheet" href="email-auth.css?v=1" />' +
    '<link rel="stylesheet" href="preview.css?v=1" />' +
    '<link rel="stylesheet" href="gallery.css?v=1" />' +
    '<link rel="stylesheet" href="preview-fix.css?v=1" />' +
    '<script src="gallery.js?v=2"><\/script>' +
    '<script src="admin.js?v=1"><\/script>' +
    '<script src="lock.js?v=8"><\/script>' +
    '<script src="admin-bypass.js?v=1"><\/script>' +
    '<script src="link.js?v=2"><\/script>' +
    '<script src="profile.js?v=2"><\/script>' +
    '<script src="settings.js?v=2"><\/script>' +
    '<script src="threads.js?v=1"><\/script>' +
    '<script src="upload-opt.js?v=3"><\/script>' +
    '<script src="preview.js?v=3"><\/script>' +
    '<script src="intro-file.js?v=1"><\/script>' +
    '<script src="invite.js?v=3"><\/script>' +
    '<script src="fastdl.js?v=2"><\/script>' +
    '<script src="announcement.js?v=4"><\/script>' +
    '<script src="newyear.js?v=1"><\/script>' +
    '<script src="i18n-data-1.js?v=1"><\/script>' +
    '<script src="i18n-data-2.js?v=1"><\/script>' +
    '<script src="i18n-data-3.js?v=1"><\/script>' +
    '<script src="i18n.js?v=1"><\/script>' +
    '<script src="email-auth.js?v=1"><\/script>' +
    '<script src="account.js?v=1"><\/script>'
  );
  var js = document.createElement("script");
  js.src = "pick.js?v=3";
  js.async = false;
  document.head.appendChild(js);

  // 右上角用户名也能点开自己的主页
  try {
    var st = document.createElement("style");
    st.textContent = "#authArea .user-chip{cursor:pointer}#authArea .user-chip>span{text-decoration:underline dotted rgba(255,184,119,.55);text-underline-offset:2px}#authArea .user-chip:hover>span{color:#ffd7b0}";
    document.head.appendChild(st);
    document.addEventListener("click", function (e) {
      var t = e.target;
      var chip = t && t.closest && t.closest("#authArea .user-chip");
      if (!chip || (t.closest && t.closest("#logoutBtn"))) return;
      if (!window.__lambProfile || typeof window.__lambProfile.open !== "function") return;
      var u = localStorage.getItem("lamb_user");
      if (!u) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      window.__lambProfile.open(u);
    }, true);
    var mo = new MutationObserver(function () {
      var chip = document.querySelector("#authArea .user-chip");
      if (chip && !chip.title) chip.title = "点开看我的主页";
    });
    mo.observe(document.body, { childList: true, subtree: true });
  } catch (_) {}
})();
