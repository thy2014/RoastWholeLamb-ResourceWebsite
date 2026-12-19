/* 烤全羊资源站 · 前端逻辑（原生 JS，无依赖，不需要打包） */
(function () {
  "use strict";

  const CFG = window.SITE_CONFIG || {};
  const REPO = CFG.repo || {};
  const LS_TOKEN = "lamb_token";
  const LS_USER = "lamb_user";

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
  };

  const $ = (id) => document.getElementById(id);

  const els = {
    search: $("searchInput"),
    uploadBtn: $("uploadBtn"),
    authArea: $("authArea"),
    chips: $("chips"),
    sort: $("sortSelect"),
    refreshBtn: $("refreshBtn"),
    uploadPanel: $("uploadPanel"),
    dropZone: $("dropZone"),
    fileInput: $("fileInput"),
    uploadQueue: $("uploadQueue"),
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
      return `
      <article class="file-card" style="--i:${Math.min(i, 18)}">
        ${canDelete ? `<button class="card-del" data-del="${esc(f.id)}" title="删除">×</button>` : ""}
        <div class="file-head">
          <div class="file-icon">${ICONS[cat] || "📦"}</div>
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
        <div class="file-foot">
          <span class="file-tag">${catLabel}</span>
          <a class="dl-btn" href="${downloadHref(f)}" data-dl="${esc(f.id)}">↓ 下载</a>
        </div>
      </article>`;
    }).join("");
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
      els.uploadPanel.hidden = true;
    }
  }

  function renderDropHint() {
    const hint = els.dropZone.querySelector(".drop-hint");
    if (hint) hint.textContent = `单个文件最大 ${state.maxMB} MB · 支持多选 · 传上去别人就能下`;
  }

  function render() {
    renderChips();
    renderGrid();
    renderHero();
    renderAuth();
    renderDropHint();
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
      if (state.mode === "register") els.uploadPanel.hidden = false;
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

  function toggleUploadPanel() {
    if (!ensureLoggedIn()) return;
    els.uploadPanel.hidden = !els.uploadPanel.hidden;
    if (!els.uploadPanel.hidden) {
      els.uploadPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  // 每片 3MB：base64 后约 4MB，留在后端 6MB 请求体限制内
  const CHUNK_BYTES = 3 * 1024 * 1024;
  const SINGLE_MAX = 3 * 1024 * 1024;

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

  function queueItem(file) {
    const row = document.createElement("div");
    row.className = "up-item";
    row.innerHTML = `
      <span class="up-name" title="${esc(file.name)}">${esc(file.name)}</span>
      <span class="up-bar"><i></i></span>
      <span class="up-status">排队</span>`;
    els.uploadQueue.appendChild(row);
    return {
      row,
      bar: row.querySelector(".up-bar i"),
      status: row.querySelector(".up-status"),
    };
  }

  function setStatus(ui, text, cls, width) {
    ui.status.textContent = text;
    ui.status.className = "up-status" + (cls ? " " + cls : "");
    if (typeof width === "number") ui.bar.style.width = Math.max(0, Math.min(100, width)) + "%";
  }

  function postJson(path, body, onProgress, timeout) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", apiUrl(path), true);
      xhr.setRequestHeader("Content-Type", "application/json");
      xhr.setRequestHeader("Authorization", "Bearer " + state.token);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
      };
      xhr.onload = () => {
        let data = {};
        try { data = JSON.parse(xhr.responseText || "{}"); } catch {}
        if (xhr.status >= 200 && xhr.status < 300 && data.ok) resolve(data);
        else reject(Object.assign(new Error(data.error || `上传失败（${xhr.status}）`), { status: xhr.status }));
      };
      xhr.onerror = () => reject(new Error("网络断了，上传没成功"));
      xhr.ontimeout = () => reject(new Error("上传超时，重试一下"));
      xhr.timeout = timeout || 180000;
      xhr.send(JSON.stringify(body));
    });
  }

  async function uploadOne(file, ui) {
    if (file.size > state.maxMB * 1024 * 1024) {
      setStatus(ui, `${state.maxMB}MB 上限`, "err", 0);
      return { ok: false, error: `${file.name} 太大，单文件不能超过 ${state.maxMB} MB` };
    }

    setStatus(ui, "读取", "", 5);
    let raw;
    try {
      raw = await readAsBuffer(file, (p) => setStatus(ui, "读取", "", 5 + p * 10));
    } catch (err) {
      setStatus(ui, "读取失败", "err", 0);
      return { ok: false, error: "文件读不出来，换个文件试试" };
    }

    setStatus(ui, "压缩中", "", 16);
    const packed = await maybeGzip(raw);
    const bytes = packed.bytes;
    const gz = packed.gz;
    const type = file.type || "application/octet-stream";

    try {
      let record;
      if (bytes.length <= SINGLE_MAX) {
        const b64 = bytesToBase64(bytes);
        setStatus(ui, "上传", "", 25);
        const data = await postJson(
          "/upload",
          { name: file.name, category: categoryOf(file.name), data: b64, gz, origSize: file.size, type },
          (p) => setStatus(ui, "上传", "", 25 + p * 70),
        );
        record = data.file;
      } else {
        const id = newUploadId();
        const total = Math.ceil(bytes.length / CHUNK_BYTES);
        for (let i = 0; i < total; i++) {
          const slice = bytes.subarray(i * CHUNK_BYTES, Math.min((i + 1) * CHUNK_BYTES, bytes.length));
          const b64 = bytesToBase64(slice);
          const base = 20 + (i / total) * 70;
          setStatus(ui, `上传 ${i + 1}/${total}`, "", base);
          await postJson(
            "/upload/part",
            { id, index: i, total, data: b64 },
            (p) => setStatus(ui, `上传 ${i + 1}/${total}`, "", base + (p * 70) / total),
          );
        }
        setStatus(ui, "合并", "", 92);
        const data = await postJson("/upload/complete", {
          id,
          name: file.name,
          category: categoryOf(file.name),
          total,
          size: file.size,
          gz,
          type,
        });
        record = data.file;
      }
      setStatus(ui, gz ? "完成·已压缩" : "完成", "ok", 100);
      return { ok: true, file: record };
    } catch (err) {
      if (err.status === 401) {
        logout();
        setStatus(ui, "登录过期", "err", 0);
        return { ok: false, error: "登录状态过期了，重新登录一下" };
      }
      setStatus(ui, "失败", "err", 0);
      return { ok: false, error: err.message || "上传失败" };
    }
  }

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    if (!ensureLoggedIn()) return;
    if (!state.backendOk) {
      toast("上传接口还没接上，先看 README 部署一次", "err");
      return;
    }

    els.uploadPanel.hidden = false;
    let okCount = 0;
    const errors = [];

    for (const file of files) {
      const ui = queueItem(file);
      const r = await uploadOne(file, ui);
      if (r.ok) {
        okCount += 1;
        if (r.file) {
          state.files = state.files.filter((x) => x.id !== r.file.id);
          state.files.unshift(r.file);
        }
        renderGrid();
        renderHero();
        renderChips();
      } else if (r.error) {
        errors.push(r.error);
      }
    }

    if (okCount) toast(`传好了 ${okCount} 个`, "ok");
    if (errors.length) toast(errors[0], "err");
    els.fileInput.value = "";
    setTimeout(() => { els.uploadQueue.innerHTML = ""; }, 4000);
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

    els.uploadBtn.addEventListener("click", toggleUploadPanel);

    els.dropZone.addEventListener("click", () => els.fileInput.click());
    els.fileInput.addEventListener("change", (e) => handleFiles(e.target.files));

    ["dragenter", "dragover"].forEach((ev) =>
      els.dropZone.addEventListener(ev, (e) => {
        e.preventDefault();
        els.dropZone.classList.add("dragover");
      }),
    );
    ["dragleave", "drop"].forEach((ev) =>
      els.dropZone.addEventListener(ev, (e) => {
        e.preventDefault();
        els.dropZone.classList.remove("dragover");
      }),
    );
    els.dropZone.addEventListener("drop", (e) => {
      if (e.dataTransfer && e.dataTransfer.files) handleFiles(e.dataTransfer.files);
    });

    els.grid.addEventListener("click", (e) => {
      const del = e.target.closest("[data-del]");
      if (del) {
        e.preventDefault();
        deleteFile(del.dataset.del);
      }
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
      if (e.key === "Escape" && !els.authModal.hidden) closeAuth();
      if (e.key === "/" && document.activeElement !== els.search) {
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

  function init() {
    if (CFG.siteName) document.title = CFG.siteName;
    restoreSession();
    bind();
    renderAuth();
    renderChips();
    loadList();
    checkBackend();
    initEmbers();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
