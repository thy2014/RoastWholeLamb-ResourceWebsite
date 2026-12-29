/* 管理员模式：唯一管理员账号 thy2014
 * - 无视文件密码下载 / 预览（配合 lock.js、preview.js）
 * - 管理员面板：查看所有账号的注册 IP、上传数，封禁 / 解封
 * - 点上传者头像进入个人主页后，主页里也会出现该用户的 IP 和封禁按钮
 * 注意：真正的权限校验在后端 /api/admin/*，这里只负责界面。
 */
(function () {
  "use strict";
  const ADMIN_USER = "thy2014";
  const LS_TOKEN = "lamb_token";
  const LS_USER = "lamb_user";
  const API_BASE = String(((window.SITE_CONFIG && window.SITE_CONFIG.apiBase) || "https://roastwholelamb-resourcewebsite.netlify.app")).replace(/\/+$/, "");

  let usersCache = null;
  let usersLoading = null;
  let adminModal = null;
  let adminListEl = null;
  let adminCountEl = null;
  let profileBoxEl = null;
  let profileObserverAttached = false;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const api = (p) => API_BASE + "/api" + p;

  function currentUser() {
    try { return String(localStorage.getItem(LS_USER) || "").trim(); } catch (_) { return ""; }
  }
  function currentToken() {
    try { return String(localStorage.getItem(LS_TOKEN) || "").trim(); } catch (_) { return ""; }
  }
  /** 管理员身份（本地判断；后端仍会校验 token 签名与账号） */
  function isAdmin() {
    return currentUser() === ADMIN_USER && !!currentToken();
  }

  function tip(text, isErr) {
    const lock = window.__lambLock;
    if (lock && typeof lock.tip === "function") { lock.tip(text, isErr); return; }
    let el = $("lockToast");
    if (!el) {
      el = document.createElement("div");
      el.id = "lockToast";
      el.className = "lock-toast";
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.toggle("err", !!isErr);
    el.classList.add("show");
    clearTimeout(tip._t);
    tip._t = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function fmtTime(ts) {
    const n = Number(ts) || 0;
    if (!n) return "—";
    const d = new Date(n);
    if (isNaN(d.getTime())) return "—";
    const p = (x) => String(x).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  async function adminFetch(path, opts) {
    const o = opts || {};
    const headers = { "Content-Type": "application/json", ...(o.headers || {}) };
    if (currentToken()) headers.Authorization = "Bearer " + currentToken();
    let res;
    try {
      res = await window.fetch(api(path), {
        method: o.method || "GET",
        headers,
        body: o.body ? JSON.stringify(o.body) : undefined,
        cache: "no-store",
      });
    } catch (_) {
      throw new Error("连不上后端，检查网络后再试");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data || !data.ok) {
      if (res.status === 404 && (path === "/admin/users" || path === "/admin/ban")) {
        throw new Error("管理员接口还没部署，需要先更新 Netlify 后端");
      }
      throw new Error((data && data.error) || `请求失败（${res.status}）`);
    }
    return data;
  }

  function loadUsers(force) {
    if (!isAdmin()) return Promise.reject(new Error("需要管理员账号"));
    if (!force && usersCache) return Promise.resolve(usersCache);
    if (!force && usersLoading) return usersLoading;
    usersLoading = adminFetch("/admin/users")
      .then((data) => {
        usersCache = Array.isArray(data.users) ? data.users : [];
        return usersCache;
      })
      .finally(() => { usersLoading = null; });
    return usersLoading;
  }

  function upsertUser(user) {
    if (!user || !user.username || !usersCache) return;
    const i = usersCache.findIndex((x) => x.username === user.username);
    if (i >= 0) usersCache[i] = Object.assign({}, usersCache[i], user);
    else usersCache.push(user);
  }

  /* ---------- 顶栏「管理员模式」按钮 ---------- */
  function syncAdminButton() {
    const area = $("authArea");
    if (!area) return;
    const old = $("adminModeBtn");
    if (!isAdmin()) {
      if (old) old.remove();
      return;
    }
    if (old) return;
    const btn = document.createElement("button");
    btn.id = "adminModeBtn";
    btn.type = "button";
    btn.className = "admin-mode-btn";
    btn.textContent = "🛡 管理员模式";
    btn.title = "打开管理员面板";
    area.appendChild(btn);
  }

  /* ---------- 管理员面板 ---------- */
  function buildAdminModal() {
    if ($("adminModal")) {
      adminModal = $("adminModal");
      adminListEl = $("adminUsers");
      adminCountEl = $("adminCount");
      return;
    }
    const wrap = document.createElement("div");
    wrap.id = "adminModal";
    wrap.className = "admin-modal";
    wrap.hidden = true;
    wrap.innerHTML = `
      <div class="admin-backdrop" data-admin-close="1"></div>
      <div class="admin-card" role="dialog" aria-modal="true" aria-labelledby="adminTitle">
        <button type="button" class="admin-x" data-admin-close="1" aria-label="关闭">×</button>
        <div class="admin-head">
          <div class="admin-head-icon" aria-hidden="true">🛡</div>
          <div>
            <h2 id="adminTitle">管理员模式</h2>
            <p class="admin-sub">账号 thy2014 · 无视密码下载 / 预览 · 查看注册 IP · 封禁账号</p>
          </div>
        </div>
        <div class="admin-bar">
          <span id="adminCount">加载中…</span>
          <button type="button" id="adminRefresh" class="admin-refresh">刷新</button>
        </div>
        <div id="adminUsers" class="admin-users"></div>
      </div>`;
    document.body.appendChild(wrap);
    adminModal = wrap;
    adminListEl = $("adminUsers");
    adminCountEl = $("adminCount");
  }

  function avatarHtml(u) {
    const cache = window.__lambProfile && window.__lambProfile.infoCache;
    const info = cache && cache.get(u);
    if (info && info.avatar) return `<img src="${esc(info.avatar)}" alt="" />`;
    return esc(String(u || "?").slice(0, 1).toUpperCase());
  }

  function userRow(u) {
    const name = String(u.username || "");
    const banned = !!u.banned;
    return `
      <div class="admin-user${banned ? " banned" : ""}" data-admin-user="${esc(name)}">
        <button type="button" class="admin-avatar" data-admin-profile="${esc(name)}" title="查看 ${esc(name)} 的主页">${avatarHtml(name)}</button>
        <div class="admin-user-info">
          <div class="admin-user-name">
            ${esc(name)}
            ${u.admin ? '<span class="admin-tag">管理员</span>' : ""}
            ${banned ? '<span class="admin-banned-tag">已封禁</span>' : ""}
          </div>
          <div class="admin-user-meta">注册 IP：<b>${esc(u.ip || "未记录")}</b></div>
          <div class="admin-user-meta">注册：${esc(fmtTime(u.created))} · 最近登录：${esc(fmtTime(u.lastLogin))} · 上传 ${Number(u.uploads) || 0} 个</div>
          ${banned ? `<div class="admin-user-baninfo">封禁时间：${esc(fmtTime(u.bannedAt))}${u.banReason ? " · " + esc(u.banReason) : ""}</div>` : ""}
        </div>
        <div class="admin-user-actions">
          <button type="button" class="admin-btn admin-btn-ghost" data-admin-profile="${esc(name)}">主页</button>
          ${u.admin ? "" : `<button type="button" class="admin-btn ${banned ? "admin-btn-unban" : "admin-btn-ban"}" data-admin-ban="${esc(name)}" data-banned="${banned ? "1" : "0"}">${banned ? "解封" : "封禁"}</button>`}
        </div>
      </div>`;
  }

  function renderAdminUsers(users) {
    if (!adminListEl) return;
    const list = Array.isArray(users) ? users : [];
    if (adminCountEl) adminCountEl.textContent = `共 ${list.length} 个账号`;
    if (!list.length) {
      adminListEl.innerHTML = `<div class="admin-empty">还没有账号。注册一个之后，这里会显示注册 IP。</div>`;
      return;
    }
    adminListEl.innerHTML = list.map(userRow).join("");
  }

  async function refreshAdminPanel(force) {
    if (!adminListEl) return;
    if (adminCountEl) adminCountEl.textContent = "加载中…";
    adminListEl.innerHTML = `<div class="admin-empty">正在读取账号列表…</div>`;
    try {
      const users = await loadUsers(!!force);
      renderAdminUsers(users);
    } catch (err) {
      adminListEl.innerHTML = `<div class="admin-empty error">${esc((err && err.message) || "读取失败")}</div>`;
    }
  }

  function openAdminPanel() {
    if (!isAdmin()) { tip("先用管理员账号登录", true); return; }
    buildAdminModal();
    if (!adminModal) return;
    adminModal.hidden = false;
    document.body.classList.add("admin-open");
    const x = adminModal.querySelector(".admin-x");
    if (x) setTimeout(() => x.focus({ preventScroll: true }), 40);
    refreshAdminPanel(true);
  }

  function closeAdminPanel() {
    if (!adminModal) return;
    adminModal.hidden = true;
    document.body.classList.remove("admin-open");
  }

  /* ---------- 个人主页里的管理员操作区 ---------- */
  function attachProfileBox() {
    const modal = $("profileModal");
    if (!modal) return false;
    if (profileObserverAttached) return true;
    const card = modal.querySelector(".profile-card");
    const stats = modal.querySelector(".profile-stats");
    if (!card || !stats) return false;
    if (!$("pfAdminBox")) {
      profileBoxEl = document.createElement("div");
      profileBoxEl.id = "pfAdminBox";
      profileBoxEl.className = "pf-admin-box";
      profileBoxEl.hidden = true;
      stats.insertAdjacentElement("afterend", profileBoxEl);
    } else {
      profileBoxEl = $("pfAdminBox");
    }
    const obs = new MutationObserver(() => syncProfileAdminBox(false));
    obs.observe(modal, { attributes: true, attributeFilter: ["hidden"] });
    const nameEl = $("pfName");
    if (nameEl) obs.observe(nameEl, { childList: true, characterData: true, subtree: true });
    profileObserverAttached = true;
    syncProfileAdminBox(false);
    return true;
  }

  function watchProfile() {
    if (attachProfileBox()) return;
    const timer = setInterval(() => {
      if (attachProfileBox()) clearInterval(timer);
    }, 120);
    setTimeout(() => clearInterval(timer), 8000);
  }

  async function syncProfileAdminBox(force) {
    const modal = $("profileModal");
    const box = $("pfAdminBox");
    if (!modal || !box) return;
    if (modal.hidden) {
      box.hidden = true;
      box.dataset.for = "";
      box.dataset.renderKey = "";
      return;
    }
    const nameEl = $("pfName");
    const name = String((nameEl && nameEl.textContent) || "").trim();
    if (!name || name === "加载中…" || name === ADMIN_USER || !isAdmin()) {
      box.hidden = true;
      box.dataset.for = "";
      return;
    }
    if (force) box.dataset.renderKey = "";
    if (box.dataset.for !== name) {
      box.dataset.for = name;
      box.dataset.renderKey = "";
      box.hidden = false;
      box.innerHTML = `<div class="pf-admin-loading">正在读取该账号的管理信息…</div>`;
    }
    try {
      let users = await loadUsers(false);
      if (String(($("pfName") || {}).textContent || "").trim() !== name) return;
      let u = users.find((x) => x.username === name);
      if (!u && !force) {
        users = await loadUsers(true);
        if (String(($("pfName") || {}).textContent || "").trim() !== name) return;
        u = users.find((x) => x.username === name);
      }
      const key = name + "|" + (u ? [u.banned ? "1" : "0", u.ip || "", Number(u.created) || 0, Number(u.bannedAt) || 0].join(",") : "none");
      if (!force && box.dataset.renderKey === key) return;
      box.dataset.renderKey = key;
      box.hidden = false;
      if (!u) {
        box.innerHTML = `
          <div class="pf-admin-head"><span>🛡 管理员操作</span></div>
          <div class="pf-admin-note">没有找到这个账号的记录（可能已注销，或者账号数据还没同步）。</div>`;
        return;
      }
      const banned = !!u.banned;
      box.innerHTML = `
        <div class="pf-admin-head">
          <span>🛡 管理员操作</span>
          <span class="pf-admin-status${banned ? " banned" : ""}">${banned ? "已封禁" : "正常"}</span>
        </div>
        <div class="pf-admin-line">注册 IP：<b>${esc(u.ip || "未记录")}</b></div>
        <div class="pf-admin-line">注册时间：${esc(fmtTime(u.created))} · 上传 ${Number(u.uploads) || 0} 个</div>
        ${banned ? `<div class="pf-admin-line banned">封禁时间：${esc(fmtTime(u.bannedAt))}${u.banReason ? " · " + esc(u.banReason) : ""}</div>` : ""}
        <button type="button" class="admin-btn ${banned ? "admin-btn-unban" : "admin-btn-ban"} pf-admin-ban" data-admin-ban="${esc(name)}" data-banned="${banned ? "1" : "0"}" data-in-profile="1">${banned ? "解封该用户" : "封禁该用户"}</button>`;
    } catch (err) {
      const msg = (err && err.message) || "读取失败";
      box.dataset.renderKey = "";
      box.hidden = false;
      box.innerHTML = `
        <div class="pf-admin-head"><span>🛡 管理员操作</span></div>
        <div class="pf-admin-note error">${esc(msg)}</div>`;
    }
  }

  async function setBan(username, banned, btn) {
    if (!isAdmin()) return;
    if (!username || username === ADMIN_USER) { tip("管理员账号不能被封禁", true); return; }
    const msg = banned
      ? `确定封禁「${username}」？封禁后该账号不能登录、上传或删除文件，已上传文件仍保留。`
      : `确定解封「${username}」？`;
    if (!window.confirm(msg)) return;
    const old = (usersCache || []).find((x) => x.username === username) || {};
    if (btn) { btn.disabled = true; btn.textContent = "处理中…"; }
    try {
      const data = await adminFetch("/admin/ban", {
        method: "POST",
        body: { username, banned, reason: banned ? "管理员封禁" : "" },
      });
      const merged = Object.assign({}, old, data.user || {}, { uploads: Number(old.uploads) || 0 });
      upsertUser(merged);
      tip(banned ? `已封禁 ${username}` : `已解封 ${username}`);
      if (adminModal && !adminModal.hidden && adminListEl) renderAdminUsers(usersCache || []);
      await syncProfileAdminBox(true);
    } catch (err) {
      tip((err && err.message) || "操作失败", true);
      if (btn) {
        btn.disabled = false;
        btn.textContent = banned ? "封禁" : "解封";
      }
    }
  }

  /* ---------- 事件 ---------- */
  function onClick(e) {
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.closest("#adminModeBtn")) {
      e.preventDefault();
      e.stopPropagation();
      openAdminPanel();
      return;
    }
    if (t.closest("[data-admin-close]")) {
      e.preventDefault();
      closeAdminPanel();
      return;
    }
    if (t.closest("#adminRefresh")) {
      e.preventDefault();
      refreshAdminPanel(true);
      return;
    }
    const profileBtn = t.closest("[data-admin-profile]");
    if (profileBtn) {
      e.preventDefault();
      e.stopPropagation();
      const user = profileBtn.getAttribute("data-admin-profile");
      if (!user) return;
      closeAdminPanel();
      if (window.__lambProfile && typeof window.__lambProfile.open === "function") window.__lambProfile.open(user);
      return;
    }
    const banBtn = t.closest("[data-admin-ban]");
    if (banBtn) {
      e.preventDefault();
      e.stopPropagation();
      const user = banBtn.getAttribute("data-admin-ban");
      const wasBanned = banBtn.getAttribute("data-banned") === "1";
      setBan(user, !wasBanned, banBtn);
    }
  }

  function onKeyDown(e) {
    if (e.key !== "Escape" || !adminModal || adminModal.hidden) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    closeAdminPanel();
  }

  function start() {
    buildAdminModal();
    syncAdminButton();
    const area = $("authArea");
    if (area) new MutationObserver(syncAdminButton).observe(area, { childList: true, subtree: true });
    watchProfile();
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKeyDown, true);
    // 登录 / 退出时同步按钮
    window.addEventListener("storage", syncAdminButton);
    setInterval(syncAdminButton, 1500);
  }

  // 必须同步挂载：lock.js 会立即读取 window.__lambAdmin.isAdmin()
  window.__lambAdmin = {
    isAdmin,
    open: openAdminPanel,
    close: closeAdminPanel,
    refresh: () => refreshAdminPanel(true),
    loadUsers,
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();