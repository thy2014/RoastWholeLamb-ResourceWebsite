/* 更新公告（纯前端）：顶部公告入口 + 列表上方公告条 + 公告弹窗，已读状态保存在本机 */
(() => {
  "use strict";
  const UPDATES = [
    {
      version: "2026.12.29",
      date: "2026-12-29",
      title: "注册邀请码上线",
      items: [
        "注册新账号需要填写邀请码，没有邀请码不能注册（请向站长获取）。",
        "已清空全部旧上传文件与旧账户，需要重新注册账号。",
        "单文件上传时可单独填写简介与介绍。",
      ],
    },
    {
      version: "2026.12.27",
      date: "2026-12-27",
      title: "简介与介绍改为单文件编辑",
      items: [
        "每个文件在上传时可以单独填写自己的简介和介绍，和密码设置一样单独编辑。",
        "介绍支持 Markdown，以隐藏文件保存，不会混在文件列表里。",
      ],
    },
    {
      version: "2026.12.25",
      date: "2026-12-25",
      title: "封面与分页加载优化",
      items: [
        "图片封面直接使用原图；HTML 封面取打开后的第 10 帧。",
        "文件列表每批加载 25 个，滚动到底部自动加载下一批。",
        "4MB 以下的文件和图片不再压缩，上传更快。",
      ],
    },
    {
      version: "2026.12.24",
      date: "2026-12-24",
      title: "个人主页与文件密码",
      items: [
        "上传文件可选填密码，下载时自动校验密码。",
        "支持上传链接资源，下载时自动下载链接指向的文件。",
        "新增个人主页、头像系统，注销账号后上传的文件会保留。",
      ],
    },
    {
      version: "2026.12.23",
      date: "2026-12-23",
      title: "上传与界面体验改进",
      items: [
        "上传前可以先挑选文件、单独设置后再确认上传。",
        "支持自定义配色、画质档位和动态效果开关。",
      ],
    },
  ];

  const READ_KEY = "lamb_notice_read_v1";
  const DISMISS_KEY = "lamb_notice_dismissed_v1";
  const LATEST = UPDATES[0].version;
  const $ = (id) => document.getElementById(id);
  const read = (key) => {
    try { return String(localStorage.getItem(key) || ""); } catch (_) { return ""; }
  };
  const write = (key, value) => {
    try { localStorage.setItem(key, value); } catch (_) {}
  };
  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function injectStyle() {
    if ($("annStyle")) return;
    const st = document.createElement("style");
    st.id = "annStyle";
    st.textContent = `
      .ann-top-btn { position: relative; padding: 8px 12px; font-size: 14px; white-space: nowrap; }
      .ann-dot { position: absolute; top: 4px; right: 5px; width: 7px; height: 7px; border-radius: 50%; background: #ff5a3c; box-shadow: 0 0 0 2px var(--surface, #1b1511); }
      .ann-strip { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 0 0 16px; padding: 10px 12px; border: 1px solid rgba(255, 122, 51, .28); border-radius: 12px; background: linear-gradient(90deg, rgba(255, 122, 51, .12), rgba(255, 179, 71, .05)); }
      .ann-strip[hidden] { display: none !important; }
      .ann-strip-badge { flex: none; font-size: 11.5px; font-weight: 700; color: #ffd8bd; background: rgba(255, 122, 51, .22); border: 1px solid rgba(255, 122, 51, .35); border-radius: 999px; padding: 3px 9px; }
      .ann-strip-text { flex: 1 1 220px; min-width: 0; font-size: 13.5px; color: var(--text, #f6eadf); line-height: 1.5; }
      .ann-strip-text b { color: #ffbd8a; font-weight: 600; }
      .ann-strip-more { flex: none; font-size: 13px; }
      .ann-strip-close { flex: none; border: none; background: none; color: var(--muted, #a99684); font-size: 18px; line-height: 1; cursor: pointer; padding: 2px 5px; }
      .ann-strip-close:hover { color: var(--text, #f6eadf); }
      .ann-modal-card { max-width: 560px; max-height: 84vh; overflow: auto; padding: 24px 22px 18px; }
      .ann-intro { margin: -6px 0 6px; font-size: 13px; color: var(--muted, #a99684); }
      .ann-item { padding: 14px 0; border-top: 1px solid var(--line-soft, rgba(255,255,255,.08)); }
      .ann-item:first-of-type { border-top: none; padding-top: 8px; }
      .ann-item-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .ann-ver { font-size: 11px; font-weight: 700; letter-spacing: .2px; padding: 2px 8px; border-radius: 999px; color: #ffbd8a; background: rgba(255, 122, 51, .16); border: 1px solid rgba(255, 122, 51, .3); }
      .ann-date { font-size: 12px; color: var(--muted, #a99684); }
      .ann-item h3 { margin: 7px 0 5px; font-size: 15px; color: var(--text, #f6eadf); }
      .ann-item ul { margin: 0; padding-left: 18px; font-size: 13.5px; line-height: 1.75; color: #d8c7b8; }
      .ann-item li + li { margin-top: 2px; }
      @media (max-width: 760px) {
        .ann-top-btn { padding: 7px 9px; font-size: 13px; }
        .ann-modal-card { padding: 22px 16px 14px; }
      }
    `;
    document.head.appendChild(st);
  }

  function markRead() {
    write(READ_KEY, LATEST);
    const dot = document.querySelector(".ann-dot");
    if (dot) dot.hidden = true;
  }

  function renderModal() {
    const modal = $("annModal");
    const list = $("annList");
    if (!modal || !list) return;
    list.innerHTML = UPDATES.map((u) => `
      <article class="ann-item">
        <div class="ann-item-head">
          <span class="ann-ver">v${esc(u.version)}</span>
          <span class="ann-date">${esc(u.date)}</span>
        </div>
        <h3>${esc(u.title)}</h3>
        <ul>${u.items.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
      </article>
    `).join("");
  }

  function openModal() {
    const modal = $("annModal");
    if (!modal) return;
    markRead();
    modal.hidden = false;
    const closeBtn = modal.querySelector(".modal-close");
    if (closeBtn) closeBtn.focus();
  }

  function closeModal() {
    const modal = $("annModal");
    if (modal) modal.hidden = true;
    hideStrip();
  }

  function hideStrip() {
    const strip = $("annStrip");
    if (strip) strip.hidden = true;
    write(DISMISS_KEY, LATEST);
  }

  function buildUI() {
    if ($("annBtn")) return;
    injectStyle();

    const actions = document.querySelector(".topbar-actions");
    const uploadBtn = $("uploadBtn");
    if (actions && uploadBtn) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.id = "annBtn";
      btn.className = "btn btn-ghost ann-top-btn";
      btn.title = "查看更新公告";
      btn.innerHTML = '📢 公告<span class="ann-dot" hidden></span>';
      actions.insertBefore(btn, uploadBtn);
      btn.addEventListener("click", openModal);
      if (read(READ_KEY) !== LATEST) {
        const dot = btn.querySelector(".ann-dot");
        if (dot) dot.hidden = false;
      }
    }

    const main = document.querySelector("main.main");
    const toolbar = main && main.querySelector(".toolbar");
    if (main && toolbar && !$("annStrip")) {
      const strip = document.createElement("div");
      strip.id = "annStrip";
      strip.className = "ann-strip";
      strip.innerHTML =
        '<span class="ann-strip-badge">更新公告</span>' +
        '<span class="ann-strip-text"></span>' +
        '<button type="button" class="link-btn ann-strip-more" id="annMoreBtn">查看全部</button>' +
        '<button type="button" class="ann-strip-close" id="annCloseBtn" aria-label="关闭公告">×</button>';
      strip.querySelector(".ann-strip-text").innerHTML =
        `<b>${esc(UPDATES[0].title)}：</b>${esc(UPDATES[0].items[0])}`;
      main.insertBefore(strip, toolbar);
      strip.hidden = read(DISMISS_KEY) === LATEST;
      $("annMoreBtn").addEventListener("click", openModal);
      $("annCloseBtn").addEventListener("click", hideStrip);
    }

    if (!$("annModal")) {
      const modal = document.createElement("div");
      modal.id = "annModal";
      modal.className = "modal ann-modal";
      modal.hidden = true;
      modal.innerHTML =
        '<div class="modal-backdrop" data-ann-close="1"></div>' +
        '<div class="modal-card ann-modal-card" role="dialog" aria-modal="true" aria-labelledby="annTitle">' +
        '<button type="button" class="modal-close" data-ann-close="1" aria-label="关闭">×</button>' +
        '<h2 id="annTitle">更新公告</h2>' +
        '<p class="ann-intro">这里记录烤全羊资源站的功能更新，最新内容排在最上面。</p>' +
        '<div id="annList"></div>' +
        "</div>";
      document.body.appendChild(modal);
      renderModal();
      modal.addEventListener("click", (e) => {
        if (e.target && e.target.closest && e.target.closest("[data-ann-close]")) closeModal();
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !modal.hidden) {
          e.stopPropagation();
          closeModal();
        }
      }, true);
    }
  }

  window.__lambAnnouncements = { list: UPDATES, open: openModal };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", buildUI);
  else buildUI();
})();
