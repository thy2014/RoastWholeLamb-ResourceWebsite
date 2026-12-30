/* 更新公告（纯前端）：顶部公告入口 + 列表上方公告条 + 公告弹窗，已读状态保存在本机 */
(() => {
  "use strict";
  const PINNED = {
    pinned: true,
    version: "2.3",
    date: "2026-12-30",
    title: "烤全羊资源站自定义源码许可协议 v2.3（最新版）",
    items: [
      "本协议为作者自定义源码许可协议（v2.3，2026-12-30 生效），禁止商用、禁止搬运部署到其他网站，仅可参考学习，不得照搬。",
      "3.12：经作者明确提醒不得使用，且相关账号及 IP 已被封禁后，仍通过技术或非技术手段上传、注册、盗用账号、转载、使用的，应支付违约金（罚款）人民币 50 元以上 1000 元以下；拒不支付的，作者有权向公安机关报案或通过其他合法渠道维权。",
      "未经授权不得获取、泄露或利用项目私有部分；作品为 AI 制作，署名 thy2014，特定受限主体不得使用。",
      "作者有权基于合理理由拒绝或撤销特定个人或实体的使用许可，收到通知后应立即停止使用并删除全部副本。",
      "完整条款见下方协议全文；访问或使用本项目即视为已阅读并同意全部条款。",
    ],
    license: true,
  };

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
  const ALL = [PINNED, ...UPDATES];
  const LATEST = `${PINNED.version}|${UPDATES[0].version}`;
  const LICENSE_FILE = "【最新版】烤全羊资源站许可协议.md";
  const AGREE_VERSION = PINNED.version;
  const AGREE_ACK_KEY = "lamb_agreement_ack_v1";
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
      .ann-item.ann-pinned { margin-bottom: 4px; padding: 14px 14px 12px; border: 1px solid rgba(255, 122, 51, .32); border-radius: 14px; background: linear-gradient(180deg, rgba(255, 122, 51, .09), rgba(255, 122, 51, .02)); }
      .ann-pin-badge { color: #fff0e0; background: linear-gradient(180deg, #ff8a3d, #ff5a1a); border-color: rgba(255, 190, 140, .55); }
      .ann-license { margin-top: 12px; padding-top: 10px; border-top: 1px dashed rgba(255, 122, 51, .25); }
      .ann-license-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 7px; font-size: 12px; font-weight: 700; color: #ffd0a0; }
      .ann-license-head a { color: #ffbd8a; font-weight: 500; text-decoration: underline dotted rgba(255, 189, 138, .55); text-underline-offset: 2px; }
      .ann-license-text { margin: 0; white-space: pre-wrap; word-break: break-word; padding: 11px 12px; border-radius: 10px; border: 1px solid rgba(255, 255, 255, .08); background: rgba(0, 0, 0, .24); color: #d8c7b8; font: 12.5px/1.7 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
      .ann-confirm { position: absolute; inset: 0; z-index: 5; display: flex; align-items: center; justify-content: center; padding: 16px; border-radius: 20px; background: rgba(10, 7, 5, .88); backdrop-filter: blur(4px); }
      .ann-confirm[hidden] { display: none !important; }
      .ann-confirm-inner { width: 100%; max-width: 420px; padding: 16px; border-radius: 14px; border: 1px solid rgba(255, 122, 51, .38); background: linear-gradient(180deg, #2a1d14, #1a120d); color: #f6eadf; box-shadow: 0 18px 46px rgba(0, 0, 0, .55); }
      .ann-confirm-inner strong { display: block; margin-bottom: 7px; font-size: 15px; color: #ffe2c9; }
      .ann-confirm-inner p { margin: 0 0 10px; font-size: 13px; line-height: 1.7; color: #d2beac; }
      .ann-confirm-check { display: flex; align-items: flex-start; gap: 8px; padding: 9px 10px; border-radius: 10px; border: 1px solid rgba(255, 255, 255, .09); background: rgba(255, 255, 255, .04); font-size: 12.5px; line-height: 1.5; color: #e9d8c8; cursor: pointer; }
      .ann-confirm-check input { margin-top: 3px; accent-color: #ff7a33; }
      .ann-confirm-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
      .ann-confirm-actions button { min-width: 96px; }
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
    list.innerHTML = ALL.map((u) => `
      <article class="ann-item${u.pinned ? " ann-pinned" : ""}">
        <div class="ann-item-head">
          ${u.pinned ? '<span class="ann-ver ann-pin-badge">置顶</span>' : ""}
          <span class="ann-ver">v${esc(u.version)}</span>
          <span class="ann-date">${esc(u.date)}</span>
        </div>
        <h3>${esc(u.title)}</h3>
        <ul>${u.items.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
        ${u.license ? `
          <div class="ann-license">
            <div class="ann-license-head">
              <span>协议全文</span>
              <a href="${esc(LICENSE_FILE)}" target="_blank" rel="noopener">在新页面打开</a>
            </div>
            <pre class="ann-license-text" id="annLicenseText">正在加载协议全文…</pre>
          </div>` : ""}
      </article>
    `).join("");
  }

  let licenseLoading = null;
  function loadLicense() {
    const pre = $("annLicenseText");
    if (!pre || pre.dataset.loaded === "1" || licenseLoading) return;
    licenseLoading = fetch(encodeURIComponent(LICENSE_FILE) + "?v=" + encodeURIComponent(AGREE_VERSION), { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.text();
      })
      .then((text) => {
        const t = String(text || "").trim();
        if (!t) throw new Error("empty");
        pre.textContent = t;
        pre.dataset.loaded = "1";
      })
      .catch(() => {
        pre.textContent = "协议全文加载失败，请点上方「在新页面打开」查看。";
      })
      .finally(() => { licenseLoading = null; });
  }

  function ensureConfirmUI() {
    const card = document.querySelector("#annModal .ann-modal-card");
    if (!card) return null;
    let box = $("annConfirm");
    if (box) return box;
    box = document.createElement("div");
    box.id = "annConfirm";
    box.className = "ann-confirm";
    box.hidden = true;
    box.innerHTML =
      '<div class="ann-confirm-inner">' +
        '<strong>关闭前请确认</strong>' +
        '<p>请确认你已经知道并完整看过《烤全羊资源站自定义源码许可协议》的全部内容。</p>' +
        '<label class="ann-confirm-check"><input type="checkbox" id="annConfirmCheck" /><span>我已经知道并看过协议全文</span></label>' +
        '<div class="ann-confirm-actions">' +
          '<button type="button" class="btn btn-ghost" id="annConfirmCancel">继续查看</button>' +
          '<button type="button" class="btn btn-primary" id="annConfirmOk" disabled>确认并关闭</button>' +
        '</div>' +
      '</div>';
    card.appendChild(box);
    box.querySelector("#annConfirmCheck").addEventListener("change", function (e) {
      const ok = $("annConfirmOk");
      if (ok) ok.disabled = !e.target.checked;
    });
    box.querySelector("#annConfirmCancel").addEventListener("click", hideCloseConfirm);
    box.querySelector("#annConfirmOk").addEventListener("click", function () {
      const chk = $("annConfirmCheck");
      if (!chk || !chk.checked) return;
      write(AGREE_ACK_KEY, AGREE_VERSION);
      hideCloseConfirm();
      forceCloseModal();
    });
    return box;
  }

  function showCloseConfirm() {
    const box = ensureConfirmUI();
    if (!box) { forceCloseModal(); return; }
    const chk = $("annConfirmCheck");
    const ok = $("annConfirmOk");
    if (chk) chk.checked = false;
    if (ok) ok.disabled = true;
    box.hidden = false;
    if (chk) setTimeout(function () { try { chk.focus(); } catch (_) {} }, 30);
  }

  function hideCloseConfirm() {
    const box = $("annConfirm");
    if (box) box.hidden = true;
  }

  function forceCloseModal() {
    const modal = $("annModal");
    if (modal) modal.hidden = true;
    hideCloseConfirm();
  }

  function openModal() {
    const modal = $("annModal");
    if (!modal) return;
    markRead();
    hideCloseConfirm();
    modal.hidden = false;
    loadLicense();
    const closeBtn = modal.querySelector(".modal-close");
    if (closeBtn) closeBtn.focus();
  }

  function closeModal() {
    const modal = $("annModal");
    if (!modal || modal.hidden) return;
    showCloseConfirm();
  }

  function autoPopupEnabled() {
    try {
      if (window.__lambSettings && typeof window.__lambSettings.get === "function") {
        const s = window.__lambSettings.get();
        if (s && typeof s.agreementPopup === "boolean") return s.agreementPopup;
      }
      const raw = localStorage.getItem("lamb_ui_settings_v1");
      if (raw) {
        const data = JSON.parse(raw);
        if (data && typeof data.agreementPopup === "boolean") return data.agreementPopup;
      }
    } catch (_) {}
    return true;
  }

  function isRegisterMode() {
    const auth = $("authModal");
    const title = $("authTitle");
    return Boolean(auth && !auth.hidden && title && String(title.textContent || "").trim() === "注册");
  }

  let autoOpened = false;
  function maybeAutoOpen() {
    if (autoOpened) return;
    autoOpened = true;
    if (!autoPopupEnabled()) return;
    setTimeout(function () {
      if (!autoPopupEnabled()) return;
      const modal = $("annModal");
      if (!modal || !modal.hidden) return;
      openModal();
    }, 450);
  }

  function watchRegistration() {
    const auth = $("authModal");
    const title = $("authTitle");
    if (!auth || !title || title.dataset.annWatched === "1") return;
    title.dataset.annWatched = "1";
    const check = function () {
      if (!isRegisterMode()) return;
      if (!autoPopupEnabled()) return;
      const modal = $("annModal");
      if (!modal || !modal.hidden) return;
      openModal();
    };
    new MutationObserver(check).observe(title, { childList: true, characterData: true, subtree: true });
    new MutationObserver(function () { setTimeout(check, 40); }).observe(auth, { attributes: true, attributeFilter: ["hidden"] });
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
      strip.querySelector(".ann-strip-badge").textContent = "置顶公告";
      strip.querySelector(".ann-strip-text").innerHTML =
        `<b>${esc(PINNED.title)}：</b>${esc(PINNED.items[0])}`;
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
        '<p class="ann-intro">置顶为最新版许可协议，下面记录烤全羊资源站的功能更新。</p>' +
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
          const box = $("annConfirm");
          if (box && !box.hidden) { hideCloseConfirm(); return; }
          closeModal();
        }
      }, true);
    }
    loadLicense();
    watchRegistration();
    maybeAutoOpen();
  }

  window.__lambAnnouncements = { list: ALL, open: openModal };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", buildUI);
  else buildUI();
})();
