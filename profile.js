/* 个人主页（纯前端约定版）：注册时上传 {!0!:账户名}.txt 保存个人信息，列表隐藏该文件；卡片/密码弹窗可点上传者进主页 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const API_BASE = String(((window.SITE_CONFIG && window.SITE_CONFIG.apiBase) || "https://roastwholelamb-resourcewebsite.netlify.app")).replace(/\/+$/, "");
  const PROFILE_RE = /^\s*\{!0!:(.+?)\}\x2etxt\s*$/;
  const api = (p) => API_BASE + "/api" + p;
  const origFetch = window.fetch.bind(window);
  let visibleFiles = [];
  let fileById = new Map();
  const profileFiles = new Map();
  const infoCache = new Map();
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
  const parseProfileName = (name) => {
    const m = PROFILE_RE.exec(String(name || ""));
    return m ? { username: m[1].trim() } : null;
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
  async function uploadProfile(username, token) {
    const uname = String(username || "").trim();
    if (!uname || !token) return;
    const info = { __lamb_profile__: 1, username: uname, bio: "", createdAt: Date.now() };
    try {
      const body = {
        name: `{!0!:${uname}}.txt`,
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
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      if (data && data.ok && data.file) {
        profileFiles.set(uname, data.file);
        infoCache.set(uname, info);
      }
    } catch (_) {}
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
          const rest = [];
          data.files.forEach((f) => {
            const p = f && parseProfileName(f.name);
            if (p) profileFiles.set(p.username, f);
            else rest.push(f);
          });
          if (rest.length !== data.files.length) {
            data.files = rest;
            visibleFiles = rest.slice();
            fileById = new Map(visibleFiles.map((f) => [f.id, f]));
            decorate();
            return new Response(JSON.stringify(data), {
              status: res.status,
              statusText: res.statusText,
              headers: { "content-type": "application/json; charset=utf-8" },
            });
          }
          visibleFiles = data.files.slice();
          fileById = new Map(visibleFiles.map((f) => [f.id, f]));
          decorate();
        }
      } catch (_) {}
    }
    return res;
  };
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
      </div>
      <div class="profile-list-head">
        <span>TA 的上传</span>
        <span id="pfListCount" class="profile-list-count"></span>
      </div>
      <div id="pfList" class="profile-list"></div>
    </div>`;
  document.body.appendChild(modal);
  function closeProfile() {
    modal.hidden = true;
    document.body.classList.remove("profile-open");
    currentProfile = "";
  }
  function openProfile(username) {
    const uname = String(username || "").trim();
    if (!uname) return;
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
    const pf = profileFiles.get(uname);
    if (!infoCache.has(uname) && pf && pf.id) {
      origFetch(api("/download/" + encodeURIComponent(pf.id)))
        .then((res) => (res.ok ? res.json() : null))
        .then((info) => {
          if (info && typeof info === "object") {
            infoCache.set(uname, {
              username: info.username || uname,
              bio: info.bio || "",
              createdAt: Number(info.createdAt) || Number(pf.time) || 0,
            });
            if (currentProfile === uname) renderProfile(uname, infoCache.get(uname));
          }
        })
        .catch(() => {});
    }
  }
  function renderProfile(username, info) {
    const list = visibleFiles.filter((f) => f && String(f.uploader || "") === username)
      .slice()
      .sort((a, b) => (Number(b.time) || 0) - (Number(a.time) || 0));
    const pf = profileFiles.get(username);
    const avatar = $("pfAvatar");
    if (avatar) avatar.textContent = username.slice(0, 1).toUpperCase();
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
  function makeUploaderButton(el, username) {
    if (!el || el.querySelector(".uploader-link")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "uploader-link";
    btn.dataset.profileUser = username;
    btn.title = "查看 TA 的主页";
    btn.innerHTML = `👤 ${esc(username)}`;
    el.textContent = "";
    el.appendChild(btn);
  }
  function decorate() {
    const grid = $("fileGrid") || $("grid");
    if (grid) {
      grid.querySelectorAll(".file-card").forEach((card) => {
        if (card.dataset.profDone) return;
        const id = card.getAttribute("data-id");
        const f = fileById.get(id);
        if (!f || !f.uploader) return;
        const target = String(f.uploader);
        const spans = card.querySelectorAll(".file-sub span");
        for (const sp of spans) {
          if (sp.textContent.trim() === target) {
            makeUploaderButton(sp, target);
            card.dataset.profDone = "1";
            break;
          }
        }
      });
    }
    const head = $("detailHead");
    if (head) {
      head.querySelectorAll(".detail-meta span").forEach((sp) => {
        const txt = sp.textContent.trim();
        const f = visibleFiles.find((x) => String(x.uploader || "") === txt);
        if (f && txt) makeUploaderButton(sp, txt);
      });
    }
  }
  document.addEventListener("click", (e) => {
    const btn = e.target.closest && e.target.closest("[data-profile-user]");
    if (btn) {
      e.preventDefault();
      e.stopImmediatePropagation();
      openProfile(btn.getAttribute("data-profile-user"));
    }
  }, true);
  function start() {
    const grid = $("fileGrid") || $("grid");
    if (grid) new MutationObserver(decorate).observe(grid, { childList: true, subtree: true });
    const head = $("detailHead");
    if (head) new MutationObserver(decorate).observe(head, { childList: true, subtree: true });
    decorate();
  }
  window.__lambProfile = { open: openProfile, close: closeProfile, uploadProfile, decorate, profileFiles, infoCache };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
