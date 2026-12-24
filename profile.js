/* 个人主页（纯前端约定版）：注册时上传 {!0!:账户名}.txt 保存个人信息（含头像），列表隐藏该文件；卡片/密码弹窗可点上传者进主页 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const API_BASE = String(((window.SITE_CONFIG && window.SITE_CONFIG.apiBase) || "https://roastwholelamb-resourcewebsite.netlify.app")).replace(/\/+$/, "");
  const PROFILE_RE = /^\s*\{!0!:(.+?)\}\x2etxt\s*$/;
  const DELETED_UPLOADER = "已注销";
  const AVATAR_RE = /^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
  const api = (p) => API_BASE + "/api" + p;
  const origFetch = window.fetch.bind(window);
  let visibleFiles = [];
  let fileById = new Map();
  const profileFiles = new Map();
  const infoCache = new Map();
  const loadingInfo = new Map();
  let currentProfile = "";
  let toastTimer = 0;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const b64Utf8 = (str) => {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(bin);
  };
  const currentUser = () => {
    try { return String(localStorage.getItem("lamb_user") || "").trim(); } catch (_) { return ""; }
  };
  const currentToken = () => {
    try { return String(localStorage.getItem("lamb_token") || "").trim(); } catch (_) { return ""; }
  };
  const parseProfileName = (name) => {
    const m = PROFILE_RE.exec(String(name || ""));
    return m ? { username: m[1].trim() } : null;
  };
  const safeAvatar = (v) => {
    const s = typeof v === "string" ? v.trim() : "";
    if (!s || s.length > 450000) return "";
    return AVATAR_RE.test(s) ? s : "";
  };
  const normalizeInfo = (username, raw) => {
    const info = raw && typeof raw === "object" ? raw : {};
    return {
      username: info.username || username,
      bio: typeof info.bio === "string" ? info.bio.slice(0, 500) : "",
      avatar: safeAvatar(info.avatar),
      createdAt: Number(info.createdAt) || 0,
    };
  };
  const avatarMarkup = (username, info) => {
    const src = info && info.avatar;
    if (src) return `<img src="${esc(src)}" alt="" loading="lazy" />`;
    return esc(String(username || "?").trim().slice(0, 1).toUpperCase() || "?");
  };
  const fmtSize = (bytes) => {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + " MB";
    return (n / 1024 / 1024 / 1024).toFixed(2) + " GB";
  };
  const fmtAgo = (ts) => {
    const t = Number(ts) || 0;
    const diff = Date.now() - t;
    if (!t || diff < 0) return "刚刚";
    const min = 60000, hour = 60 * min, day = 24 * hour;
    if (diff < min) return "刚刚";
    if (diff < hour) return Math.floor(diff / min) + " 分钟前";
    if (diff < day) return Math.floor(diff / hour) + " 小时前";
    if (diff < 30 * day) return Math.floor(diff / day) + " 天前";
    if (diff < 365 * day) return Math.floor(diff / (30 * day)) + " 个月前";
    return Math.floor(diff / (365 * day)) + " 年前";
  };
  const fmtDate = (ts) => {
    const d = new Date(Number(ts) || 0);
    if (!Number(ts) || isNaN(d.getTime())) return "";
    const p = (x) => String(x).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };
  const emojiFor = (f) => {
    const t = String((f && f.type) || "").toLowerCase();
    const n = String((f && f.name) || "").toLowerCase();
    if (t.indexOf("image/") === 0 || /\.(png|jpe?g|gif|webp|bmp|svg|ico)$/.test(n)) return "🖼️";
    if (t.indexOf("video/") === 0 || /\.(mp4|mkv|mov|avi|webm)$/.test(n)) return "🎬";
    if (t.indexOf("audio/") === 0 || /\.(mp3|wav|flac|ogg|m4a)$/.test(n)) return "🎵";
    if (/\.(zip|rar|7z|tar|gz|apk|exe|msi)$/.test(n)) return "📦";
    if (/\.(md|txt|pdf|docx?|xlsx?|pptx?)$/.test(n)) return "📄";
    if (/\.(html?|js|css|json|py|cpp|c|java)$/.test(n)) return "🧩";
    return "📁";
  };
  function tip(text, isErr) {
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
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2400);
  }

  /* ---------- 个人资料文件（资料 + 头像都存这里） ---------- */
  async function saveProfile(username, token, info) {
    const body = {
      name: `{!0!:${username}}.txt`,
      category: "other",
      data: b64Utf8(JSON.stringify(info, null, 2)),
      origSize: 0,
      type: "text/plain",
    };
    const res = await origFetch(api("/upload"), {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data || !data.ok || !data.file) {
      throw new Error((data && data.error) || "上传个人资料失败");
    }
    const old = profileFiles.get(username);
    profileFiles.set(username, data.file);
    if (old && old.id && old.id !== data.file.id) {
      origFetch(api("/file/" + encodeURIComponent(old.id)), {
        method: "DELETE",
        headers: { "Authorization": "Bearer " + token },
      }).catch(() => {});
    }
    return data.file;
  }

  async function uploadProfile(username, token) {
    const uname = String(username || "").trim();
    if (!uname || !token || uname === DELETED_UPLOADER) return;
    const info = { __lamb_profile__: 1, username: uname, bio: "", avatar: "", createdAt: Date.now() };
    try {
      const file = await saveProfile(uname, token, info);
      profileFiles.set(uname, file);
      infoCache.set(uname, normalizeInfo(uname, info));
      decorate();
    } catch (_) {}
  }

  function loadProfileInfo(username, force) {
    const uname = String(username || "").trim();
    if (!uname) return Promise.resolve(null);
    if (!force && infoCache.has(uname)) return Promise.resolve(infoCache.get(uname));
    if (!force && loadingInfo.has(uname)) return loadingInfo.get(uname);
    const pf = profileFiles.get(uname);
    if (!pf || !pf.id) return Promise.resolve(infoCache.get(uname) || null);
    const p = origFetch(api("/download/" + encodeURIComponent(pf.id)))
      .then((res) => (res.ok ? res.text() : ""))
      .then((txt) => {
        if (!txt) return null;
        let raw = null;
        try { raw = JSON.parse(txt); } catch (_) { return null; }
        const info = normalizeInfo(uname, raw);
        if (!info.createdAt) info.createdAt = Number(pf.time) || 0;
        infoCache.set(uname, info);
        decorate();
        if (currentProfile === uname && modal && !modal.hidden) renderProfile(uname, info);
        return info;
      })
      .catch(() => null)
      .finally(() => loadingInfo.delete(uname));
    loadingInfo.set(uname, p);
    return p;
  }

  function readImageFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("图片读取失败，换一张试试")); };
      img.src = url;
    });
  }

  async function compressAvatar(file) {
    const img = await readImageFile(file);
    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    if (!sw || !sh) throw new Error("图片读取失败，换一张试试");
    const side = Math.min(sw, sh);
    const sx = (sw - side) / 2;
    const sy = (sh - side) / 2;
    const attempts = [[192, 0.86], [144, 0.82], [112, 0.78], [80, 0.72]];
    let out = "";
    for (const [size, quality] of attempts) {
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("浏览器不支持图片处理");
      ctx.fillStyle = "#241a13";
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
      out = canvas.toDataURL("image/webp", quality);
      if (!/^data:image\/webp/i.test(out)) out = canvas.toDataURL("image/jpeg", quality);
      if (out.length <= 180000) break;
    }
    if (!safeAvatar(out)) throw new Error("图片格式不支持，换一张 png / jpg / webp 试试");
    return out;
  }

  async function changeAvatar(file) {
    const uname = currentUser();
    const token = currentToken();
    if (!uname || !token) { tip("请先登录再换头像", true); return; }
    if (!file) return;
    if (!/^image\//i.test(String(file.type || ""))) {
      tip("请选择图片文件（png / jpg / webp / gif）", true);
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      tip("图片太大了，选 10MB 以内的吧", true);
      return;
    }
    tip("正在处理头像…");
    try {
      const avatar = await compressAvatar(file);
      const cur = infoCache.get(uname) || (await loadProfileInfo(uname)) || {};
      const next = {
        __lamb_profile__: 1,
        username: uname,
        bio: cur.bio || "",
        avatar,
        createdAt: Number(cur.createdAt) || Date.now(),
      };
      await saveProfile(uname, token, next);
      infoCache.set(uname, normalizeInfo(uname, next));
      decorate();
      if (currentProfile === uname && modal && !modal.hidden) renderProfile(uname, infoCache.get(uname));
      tip("头像已更新");
    } catch (err) {
      tip((err && err.message) || "头像保存失败，稍后再试", true);
    }
  }

  function applyList(data) {
    const nextProfiles = new Map();
    const rest = [];
    data.files.forEach((f) => {
      const p = f && parseProfileName(f.name);
      if (p) nextProfiles.set(p.username, f);
      else rest.push(f);
    });
    const changed = rest.length !== data.files.length;
    if (changed) data.files = rest;
    profileFiles.clear();
    nextProfiles.forEach((v, k) => profileFiles.set(k, v));
    visibleFiles = rest.slice();
    fileById = new Map(visibleFiles.map((f) => [f.id, f]));
    decorate();
    nextProfiles.forEach((pf, uname) => {
      if (!infoCache.has(uname)) loadProfileInfo(uname);
    });
    return changed;
  }

  window.fetch = async function (input, init) {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    const method = String((init && init.method) || "GET").toUpperCase();
    const isRegister = method === "POST" && /\/api\/register(?:[?#]|$)/.test(url);
    const isList = /\/api\/list(?:[?#]|$)/.test(url);
    const res = await origFetch(input, init);
    if (isRegister) {
      try {
        const data = await res.clone().json();
        if (res.ok && data && data.ok && data.token) uploadProfile(data.user || data.username || "", data.token);
      } catch (_) {}
    }
    if (isList) {
      try {
        const data = await res.clone().json();
        if (data && Array.isArray(data.files)) {
          const changed = applyList(data);
          if (changed) {
            return new Response(JSON.stringify(data), {
              status: res.status,
              statusText: res.statusText,
              headers: { "content-type": "application/json; charset=utf-8" },
            });
          }
        }
      } catch (_) {}
    }
    return res;
  };

  /* ---------- 个人主页弹窗 ---------- */
  const modal = document.createElement("div");
  modal.id = "profileModal";
  modal.className = "profile-modal";
  modal.hidden = true;
  modal.innerHTML = `
    <div class="profile-backdrop" data-profile-close="1"></div>
    <div class="profile-card" role="dialog" aria-modal="true" aria-labelledby="pfName">
      <button type="button" class="profile-x" data-profile-close="1" aria-label="关闭">×</button>
      <div class="profile-hero">
        <div class="profile-avatar" id="pfAvatar" aria-hidden="true">👤</div>
        <div class="profile-hero-text">
          <h3 id="pfName">加载中…</h3>
          <p id="pfMeta" class="profile-meta"></p>
        </div>
      </div>
      <p id="pfBio" class="profile-bio"></p>
      <div class="profile-stats">
        <span class="profile-stat"><b id="pfCount">0</b> 个上传</span>
        <span class="profile-stat" id="pfJoin"></span>
        <button type="button" class="profile-avatar-btn" id="pfAvatarBtn" hidden>📷 更换头像</button>
      </div>
      <input id="pfAvatarInput" type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden />
      <div class="profile-list-head">
        <span>TA 的上传</span>
        <span id="pfListCount" class="profile-list-count"></span>
      </div>
      <div id="pfList" class="profile-list"></div>
    </div>`;
  document.body.appendChild(modal);

  const avatarInput = $("pfAvatarInput");
  const avatarBtn = $("pfAvatarBtn");
  const pfAvatarEl = $("pfAvatar");
  if (avatarBtn && avatarInput) {
    avatarBtn.addEventListener("click", () => { if (currentToken()) avatarInput.click(); else tip("请先登录再换头像", true); });
  }
  if (pfAvatarEl && avatarInput) {
    pfAvatarEl.addEventListener("click", () => {
      if (currentProfile && currentProfile === currentUser() && currentToken()) avatarInput.click();
    });
  }
  if (avatarInput) {
    avatarInput.addEventListener("change", () => {
      const file = avatarInput.files && avatarInput.files[0];
      avatarInput.value = "";
      if (file) changeAvatar(file);
    });
  }

  function closeProfile() {
    modal.hidden = true;
    document.body.classList.remove("profile-open");
    currentProfile = "";
  }
  function openProfile(username) {
    const uname = String(username || "").trim();
    if (!uname || uname === DELETED_UPLOADER) return;
    currentProfile = uname;
    modal.hidden = false;
    document.body.classList.add("profile-open");
    const card = modal.querySelector(".profile-card");
    if (card) {
      card.classList.remove("pop");
      void card.offsetWidth;
      card.classList.add("pop");
    }
    renderProfile(uname, infoCache.get(uname) || null);
    setTimeout(() => {
      const input = modal.querySelector(".profile-x");
      if (input) input.focus({ preventScroll: true });
    }, 60);
    if (!infoCache.has(uname)) loadProfileInfo(uname);
  }
  function renderProfile(username, info) {
    const list = visibleFiles.filter((f) => f && String(f.uploader || "") === username)
      .slice()
      .sort((a, b) => (Number(b.time) || 0) - (Number(a.time) || 0));
    const pf = profileFiles.get(username);
    const isSelf = username === currentUser() && !!currentToken();
    const avatar = $("pfAvatar");
    if (avatar) {
      const src = info && info.avatar;
      const key = src || "init:" + username.slice(0, 1).toUpperCase();
      if (avatar.dataset.avKey !== key) {
        avatar.dataset.avKey = key;
        avatar.innerHTML = avatarMarkup(username, info);
        avatar.classList.toggle("has-img", !!src);
      }
      avatar.classList.toggle("editable", isSelf);
      avatar.title = isSelf ? "点一下更换头像" : "";
    }
    const editBtn = $("pfAvatarBtn");
    if (editBtn) editBtn.hidden = !isSelf;
    const nameEl = $("pfName");
    if (nameEl) nameEl.textContent = username;
    const meta = $("pfMeta");
    if (meta) meta.textContent = info && info.bio ? info.bio : "烤全羊资源站用户";
    const bio = $("pfBio");
    if (bio) bio.textContent = info && info.bio ? info.bio : "这个人还没有写个人简介。";
    const cnt = $("pfCount");
    if (cnt) cnt.textContent = String(list.length);
    const join = $("pfJoin");
    if (join) {
      const ts = (info && info.createdAt) || (pf && pf.time) || 0;
      join.textContent = ts ? "加入于 " + fmtDate(ts) : "个人资料暂未登记";
    }
    const lc = $("pfListCount");
    if (lc) lc.textContent = list.length ? `${list.length} 个` : "";
    const body = $("pfList");
    if (!body) return;
    if (!list.length) {
      body.innerHTML = `<div class="profile-empty"><span>🍖</span><p>${esc(username)} 还没有公开的上传文件</p></div>`;
      return;
    }
    body.innerHTML = list.map((f) => {
      const id = esc(f.id);
      const isLock = window.__lambLock && window.__lambLock.isLocked && window.__lambLock.isLocked(f.id);
      const isLink = window.__lambLink && window.__lambLink.links && window.__lambLink.links.has(f.id);
      const mark = isLink ? " ↗" : (isLock ? " 🔒" : "");
      const href = API_BASE + "/api/download/" + encodeURIComponent(f.id);
      return `
        <div class="profile-file">
          <span class="pf-emoji" aria-hidden="true">${emojiFor(f)}</span>
          <div class="pf-info">
            <div class="pf-name" title="${esc(f.name)}">${esc(f.name)}${mark}</div>
            <div class="pf-sub">${fmtSize(f.size)} · ${fmtAgo(f.time)} · ${esc(f.category || "other")}</div>
          </div>
          <div class="pf-actions">
            <button type="button" class="pf-copy" data-copy="${id}" title="复制下载直链">🔗</button>
            <a class="pf-dl" href="${href}" data-dl="${id}">↓ 下载</a>
          </div>
        </div>`;
    }).join("");
  }
  modal.addEventListener("click", (e) => {
    if (e.target.closest("[data-profile-close]")) closeProfile();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.hidden) {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeProfile();
    }
  }, true);

  /* ---------- 卡片 / 详情 / 顶栏 / 密码弹窗上的头像 ---------- */
  function updateUploaderButton(btn, username) {
    const info = infoCache.get(username);
    const src = info && info.avatar;
    const key = src || "txt:" + username.slice(0, 1).toUpperCase();
    if (btn.dataset.avKey === key) return;
    btn.dataset.avKey = key;
    btn.innerHTML = `<span class="uploader-av${src ? " has-img" : ""}" aria-hidden="true">${src ? `<img src="${esc(src)}" alt="" />` : esc(username.slice(0, 1).toUpperCase())}</span><span class="uploader-name">${esc(username)}</span>`;
    btn.title = "查看 " + username + " 的主页";
  }
  function decorateAuth() {
    const av = document.querySelector("#authArea .user-avatar");
    if (!av) return;
    const uname = currentUser();
    if (!uname) return;
    const info = infoCache.get(uname);
    const src = info && info.avatar;
    const key = src || "init:" + uname.slice(0, 1).toUpperCase();
    if (av.dataset.avKey === key) return;
    av.dataset.avKey = key;
    if (src) {
      av.innerHTML = `<img src="${esc(src)}" alt="" />`;
      av.classList.add("has-img");
    } else {
      av.textContent = uname.slice(0, 1).toUpperCase();
      av.classList.remove("has-img");
    }
  }
  function decorateLockUploader() {
    const btn = $("lockUploader");
    if (!btn || btn.hidden) return;
    const up = String(btn.dataset.profileUser || "").trim();
    if (!up) return;
    if (up === DELETED_UPLOADER) {
      btn.dataset.deleted = "1";
      delete btn.dataset.profileUser;
      btn.textContent = "👤 上传者：已注销";
      btn.title = "上传者账号已注销";
      return;
    }
    if (btn.dataset.deleted) delete btn.dataset.deleted;
    const info = infoCache.get(up);
    const src = info && info.avatar;
    const key = (src || "init:" + up.slice(0, 1).toUpperCase()) + "|" + up;
    if (btn.dataset.lockAvKey === key) return;
    btn.dataset.lockAvKey = key;
    btn.innerHTML = `<span class="uploader-av${src ? " has-img" : ""}" aria-hidden="true">${src ? `<img src="${esc(src)}" alt="" />` : esc(up.slice(0, 1).toUpperCase())}</span><span>👤 上传者：${esc(up)} · 点开看 TA 的主页</span>`;
  }
  function decorate() {
    const grid = $("fileGrid") || $("grid");
    if (grid) {
      grid.querySelectorAll(".file-card").forEach((card) => {
        const id = card.getAttribute("data-id");
        const f = fileById.get(id);
        if (!f || !f.uploader) return;
        const target = String(f.uploader);
        if (target === DELETED_UPLOADER) return;
        const spans = card.querySelectorAll(".file-sub span");
        for (const sp of spans) {
          const matches = sp.dataset.uploaderSpan === target || (!sp.dataset.uploaderSpan && sp.textContent.trim() === target);
          if (!matches) continue;
          sp.dataset.uploaderSpan = target;
          let btn = sp.querySelector(".uploader-link");
          if (!btn) {
            btn = document.createElement("button");
            btn.type = "button";
            btn.className = "uploader-link";
            sp.textContent = "";
            sp.appendChild(btn);
          }
          btn.dataset.profileUser = target;
          updateUploaderButton(btn, target);
          card.dataset.profDone = "1";
          break;
        }
      });
    }
    const head = $("detailHead");
    if (head) {
      head.querySelectorAll(".detail-meta span").forEach((sp) => {
        const target = sp.dataset.uploaderSpan || sp.textContent.trim();
        if (!target || target === DELETED_UPLOADER) return;
        const f = visibleFiles.find((x) => String(x.uploader || "") === target);
        if (!f) return;
        sp.dataset.uploaderSpan = target;
        let btn = sp.querySelector(".uploader-link");
        if (!btn) {
          btn = document.createElement("button");
          btn.type = "button";
          btn.className = "uploader-link";
          sp.textContent = "";
          sp.appendChild(btn);
        }
        btn.dataset.profileUser = target;
        updateUploaderButton(btn, target);
      });
    }
    decorateAuth();
    decorateLockUploader();
  }
  document.addEventListener("click", (e) => {
    const btn = e.target.closest && e.target.closest("[data-profile-user]");
    if (btn) {
      const user = btn.getAttribute("data-profile-user");
      if (!user || user === DELETED_UPLOADER) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      openProfile(user);
    }
  }, true);

  function start() {
    const grid = $("fileGrid") || $("grid");
    if (grid) new MutationObserver(decorate).observe(grid, { childList: true, subtree: true });
    const head = $("detailHead");
    if (head) new MutationObserver(decorate).observe(head, { childList: true, subtree: true });
    const auth = $("authArea");
    if (auth) new MutationObserver(decorateAuth).observe(auth, { childList: true, subtree: true });
    const lockBtn = $("lockUploader");
    if (lockBtn) new MutationObserver(decorateLockUploader).observe(lockBtn, { attributes: true, attributeFilter: ["data-profile-user", "hidden"], childList: true, subtree: true });
    decorate();
  }
  window.__lambProfile = {
    open: openProfile,
    close: closeProfile,
    uploadProfile,
    decorate,
    changeAvatar,
    loadProfileInfo,
    profileFiles,
    infoCache,
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();