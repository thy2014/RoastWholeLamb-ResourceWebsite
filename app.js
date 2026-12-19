/* 烤全羊资源站 · 前端逻辑（原生 JS，无依赖，不需要打包） */
(function () {
  "use strict";

  const CFG = window.SITE_CONFIG || {};
  const REPO = CFG.repo || {};
  const LS_TOKEN = "lamb_token";
  const LS_USER = "lamb_user";
  // 简介 / 介绍功能开关（config.js 的 introEnabled），后端 /api/intro 上线前先关着
  const INTRO_ON = CFG.introEnabled === true;

  const state = {
    files: [],
    user: null,
    token: null,
    category: "all",
    query: "",
    sort: "new",
    mode: "login",
    backendOk: false,
    admin: false,
    maxMB: CFG.maxFileMB || 20,
    booted: false,
    selected: new Set(),
  };

  const $ = (id) => document.getElementById(id);

  const els = {
    search: $("searchInput"),
    uploadBtn: $("uploadBtn"),
    authArea: $("authArea"),
    chips: $("chips"),
    sort: $("sortSelect"),
    refreshBtn: $("refreshBtn"),
    // 上传中心（重做版）
    uploadModal: $("uploadModal"),
    uploadClose: $("uploadClose"),
    uploadDrop: $("uploadDrop"),
    fileInput: $("fileInput"),
    uploadAddBtn: $("uploadAddBtn"),
    uploadDoneBtn: $("uploadDoneBtn"),
    uploadCancelAll: $("uploadCancelAll"),
    uploadClearDone: $("uploadClearDone"),
    uploadStatus: $("uploadStatus"),
    uploadRingFg: $("uploadRingFg"),
    uploadRingText: $("uploadRingText"),
    uploadStatText: $("uploadStatText"),
    uploadBatchCount: $("uploadBatchCount"),
    uploadSpeed: $("uploadSpeed"),
    uploadEta: $("uploadEta"),
    uploadDoneCount: $("uploadDoneCount"),
    uploadListHead: $("uploadListHead"),
    uploadListCount: $("uploadListCount"),
    uploadQueue: $("uploadQueue"),
    uploadListEmpty: $("uploadListEmpty"),
    uploadSub: $("uploadSub"),
    uploadMini: $("uploadMini"),
    uploadMiniText: $("uploadMiniText"),
    grid: $("fileGrid"),
    empty: $("emptyState"),
    loading: $("loadingState"),
    heroStats: $("heroStats"),
    backendState: $("backendState"),
    banner: $("banner"),
    authModal: $("authModal"),
    authTitle: $("authTitle"),
    authSub: $("authSub"),
    authForm: $("authForm"),
    username: $("usernameInput"),
    password: $("passwordInput"),
    authError: $("authError"),
    authSubmit: $("authSubmit"),
    switchText: $("switchText"),
    switchMode: $("switchMode"),
    toast: $("toast"),
    selBar: $("selBar"),
    selCount: $("selCount"),
    selDownload: $("selDownload"),
    selClear: $("selClear"),
    dropOverlay: $("dropOverlay"),
    lightbox: $("lightbox"),
    lightboxImg: $("lightboxImg"),
    summaryInput: $("summaryInput"),
    introInput: $("introInput"),
    introPreview: $("introPreview"),
    introPreviewBtn: $("introPreviewBtn"),
    detailModal: $("detailModal"),
    detailHead: $("detailHead"),
    detailBody: $("detailBody"),
  };

  const CATEGORIES = [
    { key: "all", label: "全部" },
    { key: "software", label: "软件" },
    { key: "game", label: "游戏" },
    { key: "doc", label: "文档" },
    { key: "image", label: "图片" },
    { key: "media", label: "音视频" },
    { key: "other", label: "其他" },
  ];

  const EXT_MAP = {
    software: ["exe", "msi", "zip", "rar", "7z", "tar", "gz", "apk", "deb", "rpm", "dmg", "iso", "jar"],
    game: ["mcworld", "mrpack", "litemod", "pak", "wad", "rom", "nbt"],
    doc: ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "md", "csv", "epub", "json"],
    image: ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "ico", "psd"],
    media: ["mp3", "wav", "flac", "ogg", "m4a", "mp4", "mkv", "avi", "mov", "webm"],
  };

  const ICONS = {
    software: "💾",
    game: "🎮",
    doc: "📄",
    image: "🖼️",
    media: "🎬",
    other: "📦",
  };

  /* ---------------- 小工具 ---------------- */

  function apiUrl(path) {
    const base = String(CFG.apiBase || "").replace(/\/+$/, "");
    return base + "/api" + path;
  }

  function extOf(name) {
    const m = /\.([a-z0-9]+)$/i.exec(String(name || ""));
    return m ? m[1].toLowerCase() : "";
  }

  function categoryOf(name) {
    const ext = extOf(name);
    for (const key of Object.keys(EXT_MAP)) {
      if (EXT_MAP[key].indexOf(ext) >= 0) return key;
    }
    return "other";
  }

  function fmtSize(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + " MB";
    return (n / 1024 / 1024 / 1024).toFixed(2) + " GB";
  }

  function fmtTime(ts) {
    const d = new Date(Number(ts) || 0);
    if (isNaN(d.getTime())) return "";
    const p = (x) => String(x).padStart(2, "0");
    const now = Date.now();
    const diff = now - d.getTime();
    if (diff < 60 * 1000) return "刚刚";
    if (diff < 60 * 60 * 1000) return Math.floor(diff / 60000) + " 分钟前";
    if (diff < 24 * 60 * 60 * 1000) return Math.floor(diff / 3600000) + " 小时前";
    return `${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  let toastTimer = null;
  function toast(msg, kind) {
    els.toast.textContent = msg;
    els.toast.className = "toast show" + (kind ? " " + kind : "");
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.className = "toast";
      setTimeout(() => { els.toast.hidden = true; }, 220);
    }, 2800);
  }

  /* ---------------- 后端探测 & 列表 ---------------- */

  function setBackend(ok, text) {
    state.backendOk = ok;
    els.backendState.textContent = text;
    els.backendState.style.color = ok ? "var(--green)" : "var(--muted)";
    els.banner.hidden = ok;
    if (!ok) {
      els.banner.innerHTML =
        '上传接口还没接上，现在只能浏览和下载。把 <b>worker/worker.js</b> 部署一次，' +
        '再把地址填到 <b>config.js</b> 的 <code>apiBase</code> 就行了，步骤在 README 里。';
    }
  }

  async function checkBackend() {
    if (location.protocol === "file:") {
      setBackend(false, "本地预览，上传不可用");
      return;
    }
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 7000);
      const res = await fetch(apiUrl("/health"), { signal: ctl.signal, cache: "no-store" });
      clearTimeout(timer);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      if (!data || data.ok !== true) throw new Error("未配置");
      if (Number(data.maxMB) > 0) state.maxMB = Number(data.maxMB);
      setBackend(true, "上传已连接");
    } catch (err) {
      setBackend(false, "上传未接入后端");
    }
    renderDropHint();
  }

  async function loadList() {
    if (!state.booted) els.loading.hidden = false;
    let files = [];
    let fromApi = false;

    if (state.backendOk) {
      try {
        const res = await fetch(apiUrl("/list"), { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (data && data.ok && Array.isArray(data.files)) {
            files = data.files;
            fromApi = true;
          }
        }
      } catch (err) {
        console.warn("接口读列表失败，改用静态索引", err);
      }
    }

    if (!fromApi) {
      try {
        const res = await fetch(`data/index.json?t=${Date.now()}`, { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.files)) files = data.files;
        }
      } catch (err) {
        console.warn("读取资源索引失败", err);
      }
    }

    state.files = files;
    const ids = new Set(files.map((f) => f.id));
    Array.from(state.selected).forEach((id) => { if (!ids.has(id)) state.selected.delete(id); });
    state.booted = true;
    els.loading.hidden = true;
    render();
  }

  /* ---------------- 渲染 ---------------- */

  function renderChips() {
    els.chips.innerHTML = CATEGORIES.map(
      (c) => `<button class="chip${state.category === c.key ? " active" : ""}" data-cat="${c.key}">${c.label}</button>`,
    ).join("");
  }

  function visibleFiles() {
    let list = state.files.slice();
    if (state.category !== "all") {
      list = list.filter((f) => (f.category || categoryOf(f.name)) === state.category);
    }
    const q = state.query.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (f) =>
          String(f.name || "").toLowerCase().indexOf(q) >= 0 ||
          String(f.uploader || "").toLowerCase().indexOf(q) >= 0,
      );
    }
    const sort = state.sort;
    list.sort((a, b) => {
      if (sort === "hot") return (b.downloads || 0) - (a.downloads || 0);
      if (sort === "size") return (b.size || 0) - (a.size || 0);
      if (sort === "name") return String(a.name || "").localeCompare(String(b.name || ""), "zh");
      return (b.time || 0) - (a.time || 0);
    });
    return list;
  }

  function downloadHref(f) {
    if (state.backendOk && f.id) return apiUrl("/download/" + encodeURIComponent(f.id));
    return "files/" + encodeURIComponent(f.stored || f.name || "");
  }

  function renderGrid() {
    const list = visibleFiles();
    if (!list.length) {
      els.grid.innerHTML = "";
      els.empty.hidden = false;
      const hasAny = state.files.length > 0;
      els.empty.querySelector(".empty-title").textContent = hasAny ? "没找到匹配的资源" : "这里还空着";
      els.empty.querySelector(".empty-hint").textContent = hasAny
        ? "换个关键词，或者切回「全部」"
        : "登录之后点右上角「上传资源」，第一个放上来吧";
      return;
    }
    els.empty.hidden = true;
    els.grid.innerHTML = list.map((f, i) => {
      const cat = f.category || categoryOf(f.name);
      const catLabel = (CATEGORIES.find((c) => c.key === cat) || { label: "其他" }).label;
      const canDelete = state.user && (f.uploader === state.user || state.admin);
      const picked = state.selected.has(f.id);
      const isImage = /^image\//i.test(String(f.type || "")) || ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"].indexOf(extOf(f.name)) >= 0;
      return `
      <article class="file-card${INTRO_ON ? " detailable" : ""}${picked ? " picked" : ""}" style="--i:${Math.min(i, 18)}" data-id="${esc(f.id)}"${INTRO_ON ? ` title="${f.summary || f.intro ? "点开看简介和介绍" : "点开看文件信息"}"` : ""}>
        <button class="pick${picked ? " on" : ""}" data-pick="${esc(f.id)}" title="${picked ? "取消选择" : "选择"}">${picked ? "✓" : ""}</button>
        ${canDelete ? `<button class="card-del" data-del="${esc(f.id)}" title="删除">×</button>` : ""}
        <div class="file-head">
          <div class="file-icon${isImage ? " previewable" : ""}"${isImage ? ` data-prev="${esc(f.id)}" title="点一下预览图片"` : ""}>${ICONS[cat] || "📦"}</div>
          <div class="file-meta">
            <div class="file-name" title="${esc(f.name)}">${esc(f.name)}</div>
            <div class="file-sub">
              <span>${fmtSize(f.size)}</span>
              <span>·</span>
              <span>${esc(f.uploader || "匿名")}</span>
              <span>·</span>
              <span>${fmtTime(f.time)}</span>
            </div>
          </div>
        </div>
        ${INTRO_ON && f.summary ? `<div class="file-summary" title="${esc(f.summary)}">${esc(f.summary)}</div>` : ""}
        ${INTRO_ON && !f.summary && f.intro ? `<div class="file-summary file-summary-hint">📖 有介绍，点开卡片看看</div>` : ""}
        <div class="file-foot">
          <span class="file-tag">${catLabel}</span>
          <div class="file-actions">
            ${isImage ? `<button class="icon-btn" data-prev="${esc(f.id)}" title="预览图片">👁</button>` : ""}
            <button class="icon-btn" data-copy="${esc(f.id)}" title="复制下载直链">🔗</button>
            <a class="dl-btn" href="${downloadHref(f)}" data-dl="${esc(f.id)}">↓ 下载</a>
          </div>
        </div>
      </article>`;
    }).join("");
    renderSelBar();
  }

  function renderHero() {
    const totalSize = state.files.reduce((s, f) => s + (Number(f.size) || 0), 0);
    const users = new Set(state.files.map((f) => f.uploader).filter(Boolean)).size;
    els.heroStats.innerHTML = `
      <div class="stat"><b>${state.files.length}</b><span>个资源</span></div>
      <div class="stat"><b>${fmtSize(totalSize)}</b><span>总体积</span></div>
      <div class="stat"><b>${users}</b><span>位上传者</span></div>`;
  }

  function renderAuth() {
    if (state.user) {
      const initial = state.user.slice(0, 1).toUpperCase();
      els.authArea.innerHTML = `
        <div class="user-chip">
          <div class="user-avatar">${esc(initial)}</div>
          <span>${esc(state.user)}</span>
          <button class="user-logout" id="logoutBtn">退出</button>
        </div>`;
      $("logoutBtn").addEventListener("click", logout);
      els.uploadBtn.textContent = "上传资源";
    } else {
      els.authArea.innerHTML = `<button class="btn" id="loginBtn">登录 / 注册</button>`;
      $("loginBtn").addEventListener("click", () => openAuth("login"));
      els.uploadBtn.textContent = "上传资源";
    }
  }

  function renderDropHint() {
    if (els.uploadSub) {
      els.uploadSub.textContent = `单文件最大 ${state.maxMB} MB · 支持多选、分片与自动压缩`;
    }
  }

  function render() {
    renderChips();
    renderGrid();
    renderHero();
    renderAuth();
    renderDropHint();
  }

  /* ---------------- 下载 / 分享 / 选择 ---------------- */

  function absUrl(path) {
    try { return new URL(path, location.href).href; } catch { return path; }
  }

  async function fetchDownload(f, btn) {
    const url = downloadHref(f);
    try {
      const res = await fetch(url);
      if (!res.ok || !res.body) throw new Error("HTTP " + res.status);
      const total = Number(res.headers.get("Content-Length")) || Number(f.size) || 0;
      const reader = res.body.getReader();
      const chunks = [];
      let loaded = 0;
      let lastTick = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.length;
        if (btn && total) {
          const now = Date.now();
          if (now - lastTick > 100) {
            lastTick = now;
            btn.textContent = `↓ ${Math.min(99, Math.round((loaded / total) * 100))}%`;
            btn.classList.add("downloading");
          }
        }
      }
      const blob = new Blob(chunks, { type: res.headers.get("Content-Type") || "application/octet-stream" });
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = f.name || "download";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 15000);
      if (btn) { btn.textContent = "↓ 下载"; btn.classList.remove("downloading"); }
      return true;
    } catch (err) {
      if (btn) { btn.textContent = "↓ 下载"; btn.classList.remove("downloading"); }
      // 兜底：退回浏览器原生下载
      try {
        const a = document.createElement("a");
        a.href = url;
        a.download = f.name || "";
        document.body.appendChild(a);
        a.click();
        a.remove();
        return true;
      } catch (e) {
        toast("下载失败，检查一下网络", "err");
        return false;
      }
    }
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {}
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch { return false; }
  }

  async function copyLink(f) {
    const url = absUrl(downloadHref(f));
    const ok = await copyText(url);
    if (ok) toast("下载直链已复制，发给别人就能下", "ok");
    else toast("复制失败，手动复制：" + url, "err");
  }

  let lightboxUrl = null;
  async function openLightbox(f) {
    els.lightboxImg.alt = f.name || "";
    els.lightboxImg.removeAttribute("src");
    els.lightbox.hidden = false;
    try {
      // 下载接口带 attachment 响应头，<img> 直接引用加载不出来，先取成 blob 再预览
      const res = await fetch(downloadHref(f));
      if (!res.ok) throw new Error("HTTP " + res.status);
      const blob = await res.blob();
      if (els.lightbox.hidden) return;
      if (lightboxUrl) URL.revokeObjectURL(lightboxUrl);
      lightboxUrl = URL.createObjectURL(blob);
      els.lightboxImg.src = lightboxUrl;
    } catch (err) {
      closeLightbox();
      toast("图片预览加载失败", "err");
    }
  }

  function closeLightbox() {
    els.lightbox.hidden = true;
    els.lightboxImg.removeAttribute("src");
    if (lightboxUrl) { URL.revokeObjectURL(lightboxUrl); lightboxUrl = null; }
  }

  /* ---------------- Markdown 渲染（轻量、安全：先转义再排版） ---------------- */

  function escHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function safeHref(u) {
    const v = String(u || "").trim();
    if (/^(https?:\/\/|\/\/)/i.test(v)) return v;
    if (/^mailto:/i.test(v)) return v;
    if (/^(\/|\.\/|#)/.test(v)) return v;
    return "";
  }

  function renderInline(raw) {
    let s = escHtml(raw);
    const slots = [];
    const keep = (html) => { slots.push(html); return "\u0000" + (slots.length - 1) + "\u0000"; };

    // 行内代码
    s = s.replace(/`([^`]+)`/g, (m, c) => keep("<code>" + c + "</code>"));
    // 图片 ![alt](url)
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, url) => {
      const u = safeHref(url);
      if (!u) return m;
      return keep(`<img class="md-img" src="${u}" alt="${alt}" loading="lazy" />`);
    });
    // 链接 [text](url)
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text, url) => {
      const u = safeHref(url);
      if (!u) return m;
      return keep(`<a href="${u}" target="_blank" rel="noopener noreferrer">${text}</a>`);
    });
    // 裸链接自动变链接
    s = s.replace(/(^|[\s(])((?:https?:\/\/|\/\/)[^\s<)\u0000]+)/g, (m, pre, url) => {
      const clean = url.replace(/[.,;:!?]+$/, "");
      const tail = url.slice(clean.length);
      return pre + keep(`<a href="${clean}" target="_blank" rel="noopener noreferrer">${clean}</a>`) + tail;
    });
    // 粗体 / 斜体 / 删除线
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/__([^_]+)__/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*])\*([^*\s][^*]*?)\*/g, "$1<em>$2</em>");
    s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
    // 还原占位
    s = s.replace(/\u0000(\d+)\u0000/g, (m, i) => slots[Number(i)] || "");
    return s;
  }

  function renderMarkdown(src) {
    const lines = String(src || "").replace(/\r\n?/g, "\n").split("\n");
    const out = [];
    let i = 0;
    const isBlockStart = (l) =>
      /^\s*```/.test(l) || /^\s{0,3}#{1,6}\s+/.test(l) || /^\s{0,3}>/.test(l) ||
      /^\s{0,3}([-*+]|\d+\.)\s+/.test(l) || /^\s{0,3}(-{3,}|\*{3,}|_{3,})\s*$/.test(l);

    while (i < lines.length) {
      const line = lines[i];

      // 围栏代码块 ```lang
      const fence = /^\s*```(\S*)\s*$/.exec(line);
      if (fence) {
        const lang = fence[1] || "";
        const buf = [];
        i += 1;
        while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) { buf.push(lines[i]); i += 1; }
        i += 1;
        out.push(`<pre class="md-pre"${lang ? ` data-lang="${escHtml(lang)}"` : ""}><code>${escHtml(buf.join("\n"))}</code></pre>`);
        continue;
      }

      // 空行
      if (!line.trim()) { i += 1; continue; }

      // 标题
      const h = /^\s{0,3}(#{1,6})\s+(.*)$/.exec(line);
      if (h) {
        const level = Math.min(4, h[1].length);
        out.push(`<h${level}>${renderInline(h[2].replace(/\s+#+\s*$/, ""))}</h${level}>`);
        i += 1;
        continue;
      }

      // 分割线
      if (/^\s{0,3}(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { out.push("<hr />"); i += 1; continue; }

      // 引用
      if (/^\s{0,3}>/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s{0,3}>/.test(lines[i])) { buf.push(lines[i].replace(/^\s{0,3}>\s?/, "")); i += 1; }
        out.push(`<blockquote>${renderMarkdown(buf.join("\n"))}</blockquote>`);
        continue;
      }

      // 列表（无序 / 有序）
      const li = /^\s{0,3}([-*+]|\d+\.)\s+(.*)$/.exec(line);
      if (li) {
        const ordered = /\d+\./.test(li[1]);
        const items = [];
        while (i < lines.length) {
          const m = /^\s{0,3}([-*+]|\d+\.)\s+(.*)$/.exec(lines[i]);
          if (!m || /\d+\./.test(m[1]) !== ordered) break;
          items.push(`<li>${renderInline(m[2])}</li>`);
          i += 1;
        }
        out.push(ordered ? `<ol>${items.join("")}</ol>` : `<ul>${items.join("")}</ul>`);
        continue;
      }

      // 段落（连续非空行合并，行内换行保留为 <br>）
      const para = [];
      while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) { para.push(renderInline(lines[i])); i += 1; }
      if (para.length) out.push(`<p>${para.join("<br />")}</p>`);
      else { i += 1; }
    }
    return out.join("\n");
  }

  /* ---------------- 资源详情弹窗 ---------------- */

  const introCache = new Map();

  function renderDetailHead(f) {
    const cat = f.category || categoryOf(f.name);
    const catLabel = (CATEGORIES.find((c) => c.key === cat) || { label: "其他" }).label;
    const isImage = /^image\//i.test(String(f.type || "")) || ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"].indexOf(extOf(f.name)) >= 0;
    els.detailHead.innerHTML = `
      <div class="detail-top">
        <div class="file-icon${isImage ? " previewable" : ""}"${isImage ? ` data-prev="${esc(f.id)}" title="点一下预览图片"` : ""}>${ICONS[cat] || "📦"}</div>
        <div class="detail-title">
          <h2>${esc(f.name)}</h2>
          <div class="detail-meta">
            <span class="file-tag">${catLabel}</span>
            <span>${fmtSize(f.size)}</span>
            <span>·</span>
            <span>${esc(f.uploader || "匿名")}</span>
            <span>·</span>
            <span>${fmtTime(f.time)}</span>
          </div>
        </div>
      </div>
      ${f.summary ? `<p class="detail-summary">${esc(f.summary)}</p>` : ""}
      <div class="detail-actions">
        <a class="dl-btn" href="${downloadHref(f)}" data-detail-dl="${esc(f.id)}">↓ 下载</a>
        <button type="button" class="btn btn-ghost detail-copy" data-detail-copy="${esc(f.id)}">🔗 复制直链</button>
      </div>`;
  }

  async function openDetail(f) {
    renderDetailHead(f);
    els.detailBody.innerHTML = "";
    els.detailModal.hidden = false;
    if (!f.intro) {
      els.detailBody.innerHTML = f.summary
        ? `<p class="md-empty">作者没写详细介绍，只有上面这句简介。</p>`
        : `<p class="md-empty">作者没写简介和介绍。</p>`;
      return;
    }
    let md = introCache.get(f.id);
    if (md == null) {
      els.detailBody.innerHTML = `<p class="md-empty">介绍加载中…</p>`;
      try {
        const res = await fetch(apiUrl("/intro/" + encodeURIComponent(f.id)), { cache: "no-store" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data.error || `读取失败（${res.status}）`);
        md = String(data.md || "");
        introCache.set(f.id, md);
      } catch (err) {
        if (!els.detailModal.hidden) els.detailBody.innerHTML = `<p class="md-empty">介绍加载失败：${esc(err.message || "网络问题")}</p>`;
        return;
      }
    }
    if (els.detailModal.hidden) return;
    els.detailBody.innerHTML = md.trim()
      ? renderMarkdown(md)
      : `<p class="md-empty">作者没写详细介绍。</p>`;
    // 正文里的图片也走 blob 预览（接口带 attachment 头）
    Array.from(els.detailBody.querySelectorAll("img.md-img")).forEach((img) => {
      img.addEventListener("error", () => { img.classList.add("md-img-broken"); img.alt = (img.alt || "图片") + "（加载失败）"; }, { once: true });
    });
  }

  function closeDetail() {
    els.detailModal.hidden = true;
    els.detailBody.innerHTML = "";
    els.detailHead.innerHTML = "";
  }

  function renderSelBar() {
    const n = state.selected.size;
    els.selBar.hidden = n === 0;
    els.selCount.textContent = `已选 ${n} 个`;
  }

  async function batchDownload() {
    const ids = Array.from(state.selected);
    const files = ids.map((id) => state.files.find((f) => f.id === id)).filter(Boolean);
    if (!files.length) return;
    els.selDownload.disabled = true;
    els.selDownload.textContent = "下载中…";
    toast(`开始批量下载 ${files.length} 个文件`, "ok");
    for (const f of files) {
      await fetchDownload(f, null);
      await new Promise((r) => setTimeout(r, 350));
    }
    els.selDownload.disabled = false;
    els.selDownload.textContent = "批量下载";
  }

  /* ---------------- 登录 / 注册 ---------------- */

  function openAuth(mode) {
    state.mode = mode || "login";
    applyAuthMode();
    els.authError.hidden = true;
    els.authModal.hidden = false;
    setTimeout(() => els.username.focus(), 60);
  }

  function closeAuth() {
    els.authModal.hidden = true;
  }

  function applyAuthMode() {
    const isLogin = state.mode === "login";
    els.authTitle.textContent = isLogin ? "登录" : "注册";
    els.authSub.textContent = isLogin
      ? "用户名和密码就行，没账号先注册一个"
      : "起个名字设个密码就完事，不用邮箱不用验证";
    els.authSubmit.textContent = isLogin ? "登录" : "注册并登录";
    els.switchText.textContent = isLogin ? "还没有账号？" : "已经有账号？";
    els.switchMode.textContent = isLogin ? "注册一个" : "去登录";
    els.password.autocomplete = isLogin ? "current-password" : "new-password";
  }

  function showAuthError(msg) {
    els.authError.textContent = msg;
    els.authError.hidden = false;
  }

  async function submitAuth(e) {
    e.preventDefault();
    const username = els.username.value.trim();
    const password = els.password.value;
    if (username.length < 2) return showAuthError("用户名至少 2 个字符");
    if (password.length < 4) return showAuthError("密码至少 4 位");

    if (!state.backendOk) {
      showAuthError("上传接口还没接上，先按 README 部署后端");
      return;
    }

    els.authSubmit.disabled = true;
    els.authSubmit.textContent = state.mode === "login" ? "登录中…" : "注册中…";
    els.authError.hidden = true;

    try {
      const path = state.mode === "login" ? "/login" : "/register";
      const res = await fetch(apiUrl(path), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || `请求失败（${res.status}）`);

      state.token = data.token;
      state.user = data.user || username;
      state.admin = Boolean(data.admin);
      localStorage.setItem(LS_TOKEN, state.token);
      localStorage.setItem(LS_USER, state.user);
      closeAuth();
      render();
      toast(state.mode === "login" ? "登录好了" : "注册成功，欢迎", "ok");
      els.password.value = "";
      // 刚才是点「上传资源」被拦下来登录的，登完直接把上传中心打开
      openUpload();
    } catch (err) {
      showAuthError(err.message || "出错了，稍后再试");
    } finally {
      els.authSubmit.disabled = false;
      applyAuthMode();
    }
  }

  function logout() {
    state.token = null;
    state.user = null;
    state.admin = false;
    localStorage.removeItem(LS_TOKEN);
    localStorage.removeItem(LS_USER);
    render();
    resetUploadAll();
    toast("已退出");
  }

  function restoreSession() {
    const token = localStorage.getItem(LS_TOKEN);
    const user = localStorage.getItem(LS_USER);
    if (token && user) {
      state.token = token;
      state.user = user;
    }
  }

  /* ---------------- 上传 ---------------- */

  function ensureLoggedIn() {
    if (state.user) return true;
    toast("先登录才能上传", "err");
    openAuth("login");
    return false;
  }

/* ---------- 上传中心：打开 / 收起 / 后台胶囊 ---------- */

  function openUpload() {
    if (!ensureLoggedIn()) return;
    els.uploadModal.hidden = false;
    refreshMini();
    setTimeout(() => {
      if (els.uploadDrop && !els.uploadModal.hidden) els.uploadDrop.focus({ preventScroll: true });
    }, 80);
  }

  function hasActiveJobs() {
    return uploadJobs.some((j) => j.state === "queued" || j.state === "running");
  }

  function minimizeUpload() {
    els.uploadModal.hidden = true;
    refreshMini();
  }

  function closeUpload() {
    if (hasActiveJobs()) { minimizeUpload(); return; }
    els.uploadModal.hidden = true;
    clearFinishedJobs();
    refreshMini();
  }

  function resetUploadAll() {
    uploadJobs.forEach((j) => {
      j.aborted = true;
      if (j.xhr) { try { j.xhr.abort(); } catch {} }
    });
    uploadJobs.splice(0, uploadJobs.length);
    els.uploadQueue.innerHTML = "";
    els.uploadModal.hidden = true;
    els.uploadMini.hidden = true;
    updateEmptyState();
    refreshOverall();
  }

  /* ---------- 格式化小工具 ---------- */

  function fmtSpeed(bps) {
    const n = Number(bps) || 0;
    if (n < 1024) return Math.round(n) + " B/s";
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + " KB/s";
    return (n / 1024 / 1024).toFixed(1) + " MB/s";
  }

  function fmtEta(sec) {
    if (!isFinite(sec) || sec <= 0) return "—";
    if (sec < 1) return "马上";
    if (sec < 60) return Math.ceil(sec) + " 秒";
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return `${m} 分 ${s} 秒`;
  }

  // 每片 3MB：base64 后约 4MB，留在后端 6MB 请求体限制内
  const CHUNK_BYTES = 3 * 1024 * 1024;
  const SINGLE_MAX = 3 * 1024 * 1024;
  const RING_CIRC = 2 * Math.PI * 34;

  function readAsBuffer(file, onProgress) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onprogress = (e) => {
        if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
      };
      reader.onload = () => resolve(new Uint8Array(reader.result));
      reader.onerror = () => reject(new Error("读取文件失败"));
      reader.readAsArrayBuffer(file);
    });
  }

  function bytesToBase64(bytes) {
    let bin = "";
    const STEP = 0x8000;
    for (let i = 0; i < bytes.length; i += STEP) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + STEP, bytes.length)));
    }
    return btoa(bin);
  }

  // 上传前先用浏览器自带的 gzip 压一遍；压完没小多少（zip / 图片 / 视频等）就不压
  async function maybeGzip(bytes) {
    if (typeof CompressionStream === "undefined" || bytes.length < 32 * 1024) return { bytes, gz: false };
    try {
      const packed = new Uint8Array(
        await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer(),
      );
      if (packed.length < bytes.length * 0.92) return { bytes: packed, gz: true };
    } catch {}
    return { bytes, gz: false };
  }

  function newUploadId() {
    const rand = new Uint8Array(6);
    crypto.getRandomValues(rand);
    return "u" + Date.now().toString(36) + Array.from(rand, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  /* ---------- 队列状态 ---------- */

  const uploadJobs = [];
  const speedSamples = [];
  let pumping = false;
  let batchOk = 0;
  let batchErrors = [];

  function updateEmptyState() {
    const n = uploadJobs.length;
    els.uploadListEmpty.hidden = n > 0;
    els.uploadListHead.hidden = n === 0;
    els.uploadStatus.hidden = n === 0;
  }

  function createJob(file, meta) {
    const cat = categoryOf(file.name);
    const row = document.createElement("div");
    row.className = "uq-item queued";
    row.dataset.state = "queued";
    row.innerHTML = `
      <div class="uq-icon">${ICONS[cat] || "📦"}</div>
      <div class="uq-main">
        <div class="uq-top">
          <span class="uq-name" title="${esc(file.name)}">${esc(file.name)}</span>
          <span class="uq-size">${fmtSize(file.size)}</span>
          <span class="uq-pct">0%</span>
        </div>
        <div class="uq-track"><i></i></div>
        <div class="uq-bottom">
          <span class="uq-state">排队中</span>
          <span class="uq-extra"></span>
        </div>
      </div>
      <div class="uq-actions">
        <button type="button" class="uq-btn stop" title="取消上传">✕</button>
      </div>`;
    els.uploadQueue.appendChild(row);
    const job = {
      row,
      pct: row.querySelector(".uq-pct"),
      bar: row.querySelector(".uq-track i"),
      stateEl: row.querySelector(".uq-state"),
      extraEl: row.querySelector(".uq-extra"),
      btn: row.querySelector(".uq-btn"),
      file,
      meta: meta || { summary: "", intro: "" },
      state: "queued",
      progress: 0,
      stage: "排队中",
      extra: "",
      gz: false,
      aborted: false,
      xhr: null,
    };
    job.btn.addEventListener("click", () => onJobAction(job));
    return job;
  }

  function updateJobDom(job) {
    const st = job.state;
    if (job.row.dataset.state !== st) {
      job.row.dataset.state = st;
      job.row.className = "uq-item " + st;
    }
    const pct = Math.max(0, Math.min(100, Math.round(job.progress)));
    job.pct.textContent = pct + "%";
    job.bar.style.width = pct + "%";
    job.stateEl.textContent = job.stage || "";
    job.extraEl.textContent = job.extra || "";
    if (st === "queued" || st === "running") {
      job.btn.className = "uq-btn stop";
      job.btn.textContent = "✕";
      job.btn.title = "取消上传";
    } else if (st === "failed" || st === "cancelled") {
      job.btn.className = "uq-btn retry";
      job.btn.textContent = "↻";
      job.btn.title = "重试";
    } else {
      job.btn.className = "uq-btn";
      job.btn.textContent = "✕";
      job.btn.title = "移除记录";
    }
  }

  function setStatus(job, text, cls, width, extra) {
    job.stage = text;
    if (extra !== undefined) job.extra = extra;
    if (typeof width === "number") job.progress = Math.max(0, Math.min(100, width));
    updateJobDom(job);
    refreshOverall();
  }

  function removeJob(job) {
    const i = uploadJobs.indexOf(job);
    if (i >= 0) uploadJobs.splice(i, 1);
    job.row.remove();
    updateEmptyState();
    refreshOverall();
  }

  function clearFinishedJobs() {
    for (let i = uploadJobs.length - 1; i >= 0; i--) {
      const j = uploadJobs[i];
      if (j.state === "ok" || j.state === "failed" || j.state === "cancelled") {
        j.row.remove();
        uploadJobs.splice(i, 1);
      }
    }
    updateEmptyState();
    refreshOverall();
  }

  function onJobAction(job) {
    const st = job.state;
    if (st === "queued" || st === "running") {
      job.aborted = true;
      if (job.xhr) { try { job.xhr.abort(); } catch {} }
      if (st === "queued") {
        job.state = "cancelled";
        job.stage = "已取消";
        job.progress = 0;
        updateJobDom(job);
        refreshOverall();
      }
      return;
    }
    if (st === "failed" || st === "cancelled") {
      job.state = "queued";
      job.progress = 0;
      job.stage = "排队中";
      job.extra = "";
      job.error = "";
      job.gz = false;
      job.aborted = false;
      updateJobDom(job);
      refreshOverall();
      pumpQueue();
      return;
    }
    removeJob(job);
  }

  function cancelAllJobs() {
    uploadJobs.forEach((j) => {
      if (j.state === "running" || j.state === "queued") {
        j.aborted = true;
        if (j.xhr) { try { j.xhr.abort(); } catch {} }
        if (j.state === "queued") {
          j.state = "cancelled";
          j.stage = "已取消";
          j.progress = 0;
          updateJobDom(j);
        }
      }
    });
    refreshOverall();
  }

  /* ---------- 总进度 / 速度 / 胶囊 ---------- */

  function refreshOverall() {
    const total = uploadJobs.length;
    updateEmptyState();
    if (!total) {
      els.uploadRingFg.style.strokeDashoffset = String(RING_CIRC);
      els.uploadRingText.textContent = "0%";
      els.uploadMini.hidden = true;
      return;
    }

    let sumPct = 0;
    let loadedBytes = 0;
    let totalBytes = 0;
    let ok = 0, failed = 0, cancelled = 0, running = 0, queued = 0;
    for (const j of uploadJobs) {
      const size = (j.file && j.file.size) || 0;
      totalBytes += size;
      loadedBytes += (j.progress / 100) * size;
      if (j.state === "ok") { ok += 1; sumPct += 100; }
      else if (j.state === "failed") { failed += 1; sumPct += j.progress || 0; }
      else if (j.state === "cancelled") { cancelled += 1; sumPct += j.progress || 0; }
      else if (j.state === "running") { running += 1; sumPct += j.progress || 0; }
      else { queued += 1; sumPct += j.progress || 0; }
    }
    const active = running > 0 || queued > 0;
    const pct = Math.round(sumPct / total);
    const finished = ok + failed + cancelled;

    // 速度采样：只保留最近 3 秒
    const now = Date.now();
    if (active) {
      speedSamples.push({ t: now, b: loadedBytes });
      while (speedSamples.length > 2 && now - speedSamples[0].t > 3000) speedSamples.shift();
    } else {
      speedSamples.length = 0;
    }
    let speed = 0;
    if (active && speedSamples.length >= 2) {
      const dt = (speedSamples[speedSamples.length - 1].t - speedSamples[0].t) / 1000;
      const db = speedSamples[speedSamples.length - 1].b - speedSamples[0].b;
      if (dt > 0.15 && db > 0) speed = db / dt;
    }

    els.uploadRingFg.style.strokeDashoffset = String(RING_CIRC * (1 - pct / 100));
    els.uploadRingText.textContent = pct + "%";
    els.uploadBatchCount.textContent = `${finished} / ${total}`;
    els.uploadDoneCount.textContent = String(ok);
    els.uploadListCount.textContent = active ? `共 ${total} 个` : `共 ${total} 个 · 成功 ${ok}`;

    let stat;
    if (active) stat = running ? "正在上传" : "准备上传";
    else if (ok === total) stat = "全部传好了";
    else if (failed && ok) stat = "部分完成";
    else if (failed) stat = "上传失败";
    else if (cancelled) stat = "已取消";
    else stat = "准备上传";
    els.uploadStatText.textContent = stat;

    if (active) {
      els.uploadSpeed.textContent = speed > 0 ? fmtSpeed(speed) : "—";
      const remain = Math.max(0, totalBytes - loadedBytes);
      els.uploadEta.textContent = speed > 0 ? fmtEta(remain / speed) : "—";
    } else {
      els.uploadSpeed.textContent = "—";
      els.uploadEta.textContent = ok === total ? "已完成" : "—";
    }

    els.uploadCancelAll.hidden = !active;
    els.uploadClearDone.hidden = finished === 0 || active;
    els.uploadDoneBtn.textContent = active ? "后台继续" : "完成";
    els.uploadClose.title = active ? "收起，后台上传" : "关闭";

    refreshMini(pct, total, active);
  }

  function refreshMini(pct, total, active) {
    if (pct === undefined) {
      total = uploadJobs.length;
      const sum = uploadJobs.reduce((a, j) => a + (j.state === "ok" ? 100 : j.progress || 0), 0);
      pct = total ? Math.round(sum / total) : 0;
      active = hasActiveJobs();
    }
    if (!active || !els.uploadModal.hidden) {
      els.uploadMini.hidden = true;
      return;
    }
    const okCount = uploadJobs.filter((j) => j.state === "ok").length;
    const runningIdx = uploadJobs.findIndex((j) => j.state === "running");
    const cur = runningIdx >= 0 ? runningIdx + 1 : Math.min(okCount + 1, total);
    els.uploadMiniText.textContent = `第 ${cur}/${total} 个 · ${pct}%`;
    els.uploadMini.hidden = false;
  }

  /* ---------- 网络请求 ---------- */

  function postJson(path, body, onProgress, timeout, job) {
    return new Promise((resolve, reject) => {
      if (job && job.aborted) return reject(Object.assign(new Error("已取消"), { cancelled: true }));
      const xhr = new XMLHttpRequest();
      if (job) job.xhr = xhr;
      xhr.open("POST", apiUrl(path), true);
      xhr.setRequestHeader("Content-Type", "application/json");
      xhr.setRequestHeader("Authorization", "Bearer " + state.token);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
      };
      xhr.onload = () => {
        if (job) job.xhr = null;
        let data = {};
        try { data = JSON.parse(xhr.responseText || "{}"); } catch {}
        if (xhr.status >= 200 && xhr.status < 300 && data.ok) resolve(data);
        else reject(Object.assign(new Error(data.error || `上传失败（${xhr.status}）`), { status: xhr.status }));
      };
      xhr.onerror = () => { if (job) job.xhr = null; reject(new Error("网络断了，上传没成功")); };
      xhr.ontimeout = () => { if (job) job.xhr = null; reject(new Error("上传超时，重试一下")); };
      xhr.onabort = () => { if (job) job.xhr = null; reject(Object.assign(new Error("已取消"), { cancelled: true })); };
      xhr.timeout = timeout || 180000;
      xhr.send(JSON.stringify(body));
    });
  }

  async function uploadOne(file, job) {
    setStatus(job, "读取中", "", 3);
    let raw;
    try {
      raw = await readAsBuffer(file, (p) => setStatus(job, `读取 ${Math.round(p * 100)}%`, "", 3 + p * 11));
    } catch (err) {
      setStatus(job, "读取失败", "err", 0);
      return { ok: false, error: "文件读不出来，换个文件试试" };
    }
    if (job.aborted) return { ok: false, cancelled: true };

    setStatus(job, "压缩中", "", 16);
    const packed = await maybeGzip(raw);
    const bytes = packed.bytes;
    const gz = packed.gz;
    const type = file.type || "application/octet-stream";
    // 只有开关打开才带简介 / 介绍，后端没升级前多传字段没意义
    const metaBody = INTRO_ON
      ? { summary: (job.meta && job.meta.summary) || "", intro: (job.meta && job.meta.intro) || "" }
      : {};

    try {
      let record;
      if (bytes.length <= SINGLE_MAX) {
        const b64 = bytesToBase64(bytes);
        setStatus(job, "上传中", "", 25);
        const data = await postJson(
          "/upload",
          { name: file.name, category: categoryOf(file.name), data: b64, gz, origSize: file.size, type, ...metaBody },
          (p) => setStatus(job, "上传中", "", 25 + p * 70),
          180000,
          job,
        );
        record = data.file;
      } else {
        const id = newUploadId();
        const total = Math.ceil(bytes.length / CHUNK_BYTES);
        for (let i = 0; i < total; i++) {
          if (job.aborted) return { ok: false, cancelled: true };
          const slice = bytes.subarray(i * CHUNK_BYTES, Math.min((i + 1) * CHUNK_BYTES, bytes.length));
          const b64 = bytesToBase64(slice);
          const base = 20 + (i / total) * 70;
          const stage = `上传中 · 第 ${i + 1}/${total} 片`;
          setStatus(job, stage, "", base, `${total} 片`);
          await postJson(
            "/upload/part",
            { id, index: i, total, data: b64 },
            (p) => setStatus(job, stage, "", base + (p * 70) / total, `${total} 片`),
            180000,
            job,
          );
        }
        setStatus(job, "合并分片", "", 92);
        const data = await postJson("/upload/complete", {
          id,
          name: file.name,
          category: categoryOf(file.name),
          total,
          size: file.size,
          gz,
          type,
          ...metaBody,
        }, null, 180000, job);
        record = data.file;
      }
      return { ok: true, file: record, gz };
    } catch (err) {
      if (err && err.cancelled) return { ok: false, cancelled: true };
      if (err.status === 401) {
        logout();
        return { ok: false, error: "登录状态过期了，重新登录一下" };
      }
      return { ok: false, error: err.message || "上传失败" };
    }
  }

  async function runJob(job) {
    job.aborted = false;
    job.state = "running";
    job.progress = 0;
    job.stage = "准备中";
    job.extra = "";
    updateJobDom(job);
    refreshOverall();

    const r = await uploadOne(job.file, job);
    if (r.ok) {
      job.state = "ok";
      job.progress = 100;
      job.stage = r.gz ? "完成 · 已 gzip 压缩" : "完成";
      job.extra = r.gz ? "省流上传" : "";
      job.gz = !!r.gz;
      updateJobDom(job);
      if (r.file) {
        state.files = state.files.filter((x) => x.id !== r.file.id);
        state.files.unshift(r.file);
      }
      renderGrid();
      renderHero();
      renderChips();
      batchOk += 1;
      refreshOverall();
      return true;
    }
    if (r.cancelled) {
      job.state = "cancelled";
      job.stage = "已取消";
      job.progress = 0;
      job.extra = "";
      updateJobDom(job);
      refreshOverall();
      return false;
    }
    job.state = "failed";
    job.stage = r.error || "上传失败";
    job.extra = "";
    updateJobDom(job);
    refreshOverall();
    batchErrors.push(r.error || "上传失败");
    return false;
  }

  async function pumpQueue() {
    if (pumping) return;
    if (!uploadJobs.some((j) => j.state === "queued")) return;
    pumping = true;
    batchOk = 0;
    batchErrors = [];
    speedSamples.length = 0;
    while (true) {
      const next = uploadJobs.find((j) => j.state === "queued");
      if (!next) break;
      await runJob(next);
    }
    pumping = false;
    refreshOverall();

    if (batchOk) {
      toast(`传好了 ${batchOk} 个`, "ok");
      // 传完清空简介/介绍，免得下一批误带上
      if (INTRO_ON) {
        if (els.summaryInput) els.summaryInput.value = "";
        if (els.introInput) els.introInput.value = "";
        if (els.introPreview) { els.introPreview.hidden = true; els.introPreview.innerHTML = ""; }
        if (els.introPreviewBtn) els.introPreviewBtn.textContent = "预览介绍";
      }
    }
    if (batchErrors.length) toast(batchErrors[0], "err");
    // 后台传完后再通知一次（此时弹窗可能收起了）
    if (batchOk || batchErrors.length) {
      const lastOk = batchOk;
      setTimeout(() => {
        if (!hasActiveJobs() && els.uploadModal.hidden) {
          els.uploadMini.hidden = true;
          if (lastOk && !batchErrors.length) toast(`后台上传完成，共 ${lastOk} 个`, "ok");
        }
      }, 50);
    }
  }

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []);
    if (els.fileInput) els.fileInput.value = "";
    if (!files.length) return;
    if (!ensureLoggedIn()) return;
    if (!state.backendOk) {
      toast("上传接口还没接上，先看 README 部署一次", "err");
      return;
    }

    els.uploadModal.hidden = false;
    const batchMeta = INTRO_ON
      ? { summary: (els.summaryInput && els.summaryInput.value.trim()) || "", intro: (els.introInput && els.introInput.value) || "" }
      : { summary: "", intro: "" };
    const limit = state.maxMB * 1024 * 1024;
    let over = 0;

    for (const file of files) {
      const job = createJob(file, batchMeta);
      uploadJobs.push(job);
      if (file.size > limit) {
        over += 1;
        job.state = "failed";
        job.stage = `超过 ${state.maxMB} MB 上限，已跳过`;
        job.progress = 0;
        updateJobDom(job);
      } else if (file.size === 0) {
        job.state = "failed";
        job.stage = "空文件，已跳过";
        job.progress = 0;
        updateJobDom(job);
      }
    }
    if (over) toast(`有 ${over} 个文件超过 ${state.maxMB}MB，已跳过`, "err");
    updateEmptyState();
    refreshOverall();
    if (hasActiveJobs()) pumpQueue();
  }

  function deleteFile(id) {
    const f = state.files.find((x) => x.id === id);
    if (!f) return;
    if (!confirm(`确定删掉「${f.name}」？删了就找不回来了。`)) return;
    fetch(apiUrl("/file/" + encodeURIComponent(id)), {
      method: "DELETE",
      headers: { Authorization: "Bearer " + state.token },
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data.error || "删除失败");
        state.files = state.files.filter((x) => x.id !== id);
        state.selected.delete(id);
        renderGrid();
        renderHero();
        toast("删掉了", "ok");
      })
      .catch((err) => toast(err.message || "删除失败", "err"));
  }

  /* ---------------- 事件 ---------------- */

  function bind() {
    els.search.addEventListener("input", () => {
      state.query = els.search.value;
      renderGrid();
    });

    els.chips.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cat]");
      if (!btn) return;
      state.category = btn.dataset.cat;
      renderChips();
      renderGrid();
    });

    els.sort.addEventListener("change", () => {
      state.sort = els.sort.value;
      renderGrid();
    });

    els.refreshBtn.addEventListener("click", async () => {
      await checkBackend();
      await loadList();
      toast("刷新好了");
    });

    els.uploadBtn.addEventListener("click", openUpload);

    // 上传中心：拖拽区 / 选择文件 / 底部按钮 / 背景点击
    els.uploadDrop.addEventListener("click", () => els.fileInput.click());
    els.uploadDrop.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); els.fileInput.click(); }
    });
    els.fileInput.addEventListener("change", (e) => handleFiles(e.target.files));
    els.uploadAddBtn.addEventListener("click", () => els.fileInput.click());
    els.uploadDoneBtn.addEventListener("click", closeUpload);
    els.uploadClose.addEventListener("click", closeUpload);
    els.uploadMini.addEventListener("click", openUpload);
    els.uploadCancelAll.addEventListener("click", cancelAllJobs);
    els.uploadClearDone.addEventListener("click", clearFinishedJobs);
    els.uploadModal.addEventListener("click", (e) => {
      if (e.target && e.target.dataset && e.target.dataset.uploadMin) closeUpload();
    });

    // 全页面拖拽：文件拖到窗口任意位置都能传
    const hasFiles = (e) => {
      const dt = e.dataTransfer;
      if (!dt) return false;
      return Array.from(dt.types || []).indexOf("Files") >= 0;
    };
    let dragDepth = 0;
    window.addEventListener("dragenter", (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth += 1;
      els.dropOverlay.hidden = false;
    });
    window.addEventListener("dragover", (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      const overZone = els.uploadDrop && els.uploadDrop.contains(e.target);
      els.uploadDrop.classList.toggle("dragover", overZone);
    });
    window.addEventListener("dragleave", (e) => {
      if (!hasFiles(e)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) {
        els.dropOverlay.hidden = true;
        els.uploadDrop.classList.remove("dragover");
      }
    });
    window.addEventListener("drop", (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth = 0;
      els.dropOverlay.hidden = true;
      els.uploadDrop.classList.remove("dragover");
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        handleFiles(e.dataTransfer.files);
      }
    });

    // Ctrl+V 粘贴文件 / 截图 直接上传
    document.addEventListener("paste", (e) => {
      const cd = e.clipboardData;
      if (!cd) return;
      const files = cd.files && cd.files.length ? cd.files : null;
      if (files) {
        e.preventDefault();
        handleFiles(files);
      }
    });

    els.grid.addEventListener("click", (e) => {
      const del = e.target.closest("[data-del]");
      if (del) {
        e.preventDefault();
        deleteFile(del.dataset.del);
        return;
      }
      const pick = e.target.closest("[data-pick]");
      if (pick) {
        e.preventDefault();
        const id = pick.dataset.pick;
        let on;
        if (state.selected.has(id)) { state.selected.delete(id); on = false; }
        else { state.selected.add(id); on = true; }
        pick.classList.toggle("on", on);
        pick.textContent = on ? "✓" : "";
        pick.title = on ? "取消选择" : "选择";
        const card = pick.closest(".file-card");
        if (card) card.classList.toggle("picked", on);
        renderSelBar();
        return;
      }
      const copy = e.target.closest("[data-copy]");
      if (copy) {
        e.preventDefault();
        const f = state.files.find((x) => x.id === copy.dataset.copy);
        if (f) copyLink(f);
        return;
      }
      const prev = e.target.closest("[data-prev]");
      if (prev) {
        e.preventDefault();
        const f = state.files.find((x) => x.id === prev.dataset.prev);
        if (f) openLightbox(f);
        return;
      }
      const dl = e.target.closest("[data-dl]");
      if (dl) {
        e.preventDefault();
        const f = state.files.find((x) => x.id === dl.dataset.dl);
        if (f) fetchDownload(f, dl);
        return;
      }
      // 点卡片空白处：弹出简介 + 介绍（开关关着时不弹）
      const card = INTRO_ON ? e.target.closest(".file-card") : null;
      if (card) {
        const f = state.files.find((x) => x.id === card.dataset.id);
        if (f) openDetail(f);
      }
    });

    if (els.introPreviewBtn) {
      els.introPreviewBtn.addEventListener("click", () => {
        const on = els.introPreview.hidden;
        if (!on) {
          els.introPreview.hidden = true;
          els.introPreviewBtn.textContent = "预览介绍";
          return;
        }
        const md = (els.introInput.value || "").trim();
        els.introPreview.innerHTML = md
          ? renderMarkdown(md)
          : `<p class="md-empty">还没写介绍，上面文本框里写点什么再点预览。</p>`;
        els.introPreview.hidden = false;
        els.introPreviewBtn.textContent = "收起预览";
      });
    }

    els.detailModal.addEventListener("click", (e) => {
      if (e.target.dataset && e.target.dataset.detailClose) { closeDetail(); return; }
      const dl2 = e.target.closest("[data-detail-dl]");
      if (dl2) {
        e.preventDefault();
        const f = state.files.find((x) => x.id === dl2.dataset.detailDl);
        if (f) fetchDownload(f, null);
        return;
      }
      const cp = e.target.closest("[data-detail-copy]");
      if (cp) {
        e.preventDefault();
        const f = state.files.find((x) => x.id === cp.dataset.detailCopy);
        if (f) copyLink(f);
        return;
      }
      const pv = e.target.closest("[data-prev]");
      if (pv) {
        e.preventDefault();
        const f = state.files.find((x) => x.id === pv.dataset.prev);
        if (f) openLightbox(f);
      }
    });

    els.selDownload.addEventListener("click", batchDownload);
    els.selClear.addEventListener("click", () => {
      state.selected.clear();
      renderGrid();
    });
    els.lightbox.addEventListener("click", (e) => {
      if (e.target.dataset.lightboxClose) closeLightbox();
    });

    els.authForm.addEventListener("submit", submitAuth);

    els.switchMode.addEventListener("click", () => {
      state.mode = state.mode === "login" ? "register" : "login";
      applyAuthMode();
      els.authError.hidden = true;
      els.username.focus();
    });

    els.authModal.addEventListener("click", (e) => {
      if (e.target.dataset.close) closeAuth();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !els.lightbox.hidden) { closeLightbox(); return; }
      if (e.key === "Escape" && !els.detailModal.hidden) { closeDetail(); return; }
      if (e.key === "Escape" && !els.uploadModal.hidden) { closeUpload(); return; }
      if (e.key === "Escape" && !els.authModal.hidden) closeAuth();
      const ae = document.activeElement;
      const typing = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || "");
      if (e.key === "/" && !typing && els.uploadModal.hidden && ae !== els.search) {
        e.preventDefault();
        els.search.focus();
      }
    });
  }

  /* ---------------- 炭火粒子背景 ---------------- */
  function initEmbers() {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (document.getElementById("embers")) return;
    const canvas = document.createElement("canvas");
    canvas.id = "embers";
    canvas.setAttribute("aria-hidden", "true");
    document.body.prepend(canvas);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let w = 0, h = 0, dpr = 1, raf = 0;
    const parts = [];
    const COUNT = 46;

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function make(initial) {
      return {
        x: Math.random() * w,
        y: initial ? Math.random() * h : h + 12,
        r: 0.7 + Math.random() * 1.9,
        vy: 0.18 + Math.random() * 0.42,
        vx: (Math.random() - 0.5) * 0.28,
        wob: Math.random() * Math.PI * 2,
        wobS: 0.004 + Math.random() * 0.01,
        a: 0.25 + Math.random() * 0.5,
        hue: 16 + Math.random() * 26,
      };
    }

    function frame() {
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        p.wob += p.wobS;
        p.y -= p.vy;
        p.x += p.vx + Math.sin(p.wob) * 0.35;
        if (p.y < -20 || p.x < -30 || p.x > w + 30) {
          parts[i] = make(false);
          continue;
        }
        const fade = Math.min(1, p.y / (h * 0.25)) * Math.min(1, (h - p.y) / (h * 0.2) + 0.15);
        const alpha = p.a * Math.max(0, Math.min(1, fade)) * (0.75 + 0.25 * Math.sin(p.wob * 3));
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 5);
        g.addColorStop(0, `hsla(${p.hue}, 100%, 68%, ${alpha})`);
        g.addColorStop(0.35, `hsla(${p.hue}, 100%, 55%, ${alpha * 0.45})`);
        g.addColorStop(1, `hsla(${p.hue}, 100%, 50%, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = "source-over";
      raf = requestAnimationFrame(frame);
    }

    resize();
    for (let i = 0; i < COUNT; i++) parts.push(make(true));
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        cancelAnimationFrame(raf);
      } else {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(frame);
      }
    });
    raf = requestAnimationFrame(frame);
  }

  // 开关关闭时把「简介」「介绍」输入区藏起来，代码保留，改 config.js 的 introEnabled 就恢复
  function applyIntroSwitch() {
    const meta = document.querySelector(".upload-meta");
    if (meta) meta.hidden = !INTRO_ON;
  }

  async function init() {
    if (CFG.siteName) document.title = CFG.siteName;
    restoreSession();
    bind();
    applyIntroSwitch();
    renderAuth();
    renderChips();
    initEmbers();
    // 先探测后端再拉列表：否则 backendOk 还是 false，会退回静态索引导致列表为空
    await checkBackend();
    await loadList();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
