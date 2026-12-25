/* 烤全羊资源站 · HTML 预览与文件封面
 * - HTML：卡片封面取「直接打开 HTML 的第 10 帧」；点击可全屏沙箱预览
 * - 图片：卡片封面就是图片本身
 * - 带密码的文件：不解锁、不抓取、不预览
 */
(() => {
  "use strict";

  const CFG = window.SITE_CONFIG || {};
  const API_BASE = String(CFG.apiBase || "").replace(/\/+$/, "");
  const HTML_EXTS = ["html", "htm", "xhtml"];
  const IMAGE_EXTS = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif"];
  const COVER_W = 1280;
  const COVER_H = 720;

  const htmlTextCache = new Map();   // id -> 原始 HTML 文本
  const coverUrlCache = new Map();   // id -> 第 10 帧封面用 blob URL
  const imageUrlCache = new Map();   // id -> 图片 blob URL
  const imagePending = new Map();
  const storedCoverCache = new Map(); // 封面记录 id -> blob URL
  const storedCoverPending = new Map();

  let previewModal = null;
  let previewFrame = null;
  let previewLoading = null;
  let previewTitle = null;
  let previewDownload = null;
  let previewUrl = null;
  let previewSeq = 0;

  let gridObserver = null;
  let coverObserver = null;
  let coverResizeObserver = null;
  const coverQueue = [];
  let activeCoverJobs = 0;
  const MAX_COVER_JOBS = 3;

  /* ---------------- 小工具 ---------------- */

  function apiUrl(path) {
    return (API_BASE || "") + "/api" + path;
  }

  function downloadUrl(id) {
    return apiUrl("/download/" + encodeURIComponent(id));
  }

  function extOf(name) {
    const m = /\.([a-z0-9]+)$/i.exec(String(name || ""));
    return m ? m[1].toLowerCase() : "";
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  function isLocked(id) {
    const lock = window.__lambLock;
    return !!(lock && typeof lock.isLocked === "function" && lock.isLocked(id));
  }

  function tip(text, isErr) {
    const lock = window.__lambLock;
    if (lock && typeof lock.tip === "function") {
      lock.tip(text, !!isErr);
      return;
    }
    const old = document.getElementById("pvTip");
    if (old) old.remove();
    const el = document.createElement("div");
    el.id = "pvTip";
    el.className = "toast show" + (isErr ? " err" : " ok");
    el.textContent = text;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2400);
  }

  /* ---------------- 第 10 帧封面脚本 ---------------- */

  // 插到 HTML 最前面：只放行前 10 帧 rAF，然后暂停 CSS 动画和音视频，让封面停在打开后的第 10 帧。
  const FREEZE_SCRIPT =
    "<script>(function(){" +
    "if(window.__lambCoverFreeze)return;window.__lambCoverFreeze=true;" +
    "var frames=0,seen={},orig=window.requestAnimationFrame,frozen=false;" +
    "function freeze(){if(frozen)return;frozen=true;" +
    "try{if(document.getAnimations)document.getAnimations().forEach(function(a){try{a.pause();}catch(e){}});}catch(e){}" +
    "try{document.querySelectorAll('video,audio').forEach(function(m){try{m.pause();}catch(e){}});}catch(e){}}" +
    "if(orig){window.requestAnimationFrame=function(cb){return orig.call(window,function(t){" +
    "var k=String(t);if(!seen[k]){seen[k]=1;frames+=1;}" +
    "if(frames>10)return;" +
    "if(frames===10){orig.call(window,function(){setTimeout(freeze,0);});}" +
    "return cb(t);});};}else{setTimeout(freeze,200);}" +
    "})();<\/script>";

  function injectFreeze(html) {
    const s = String(html || "");
    const head = /<head(?:\s[^>]*)?>/i.exec(s);
    if (head) {
      const idx = head.index + head[0].length;
      return s.slice(0, idx) + FREEZE_SCRIPT + s.slice(idx);
    }
    const doctype = /^\s*<!doctype[^>]*>/i.exec(s);
    const idx = doctype ? doctype[0].length : 0;
    return s.slice(0, idx) + FREEZE_SCRIPT + s.slice(idx);
  }

  /* ---------------- 文件抓取 ---------------- */

  async function fetchHtmlText(id) {
    if (htmlTextCache.has(id)) return htmlTextCache.get(id);
    const res = await fetch(downloadUrl(id), { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const text = await res.text();
    htmlTextCache.set(id, text);
    return text;
  }

  function getCoverUrl(id, text) {
    if (coverUrlCache.has(id)) return coverUrlCache.get(id);
    const url = URL.createObjectURL(new Blob([injectFreeze(text)], { type: "text/html;charset=utf-8" }));
    coverUrlCache.set(id, url);
    return url;
  }

  function getImageUrl(id) {
    if (imageUrlCache.has(id)) return Promise.resolve(imageUrlCache.get(id));
    if (imagePending.has(id)) return imagePending.get(id);
    const p = fetch(downloadUrl(id), { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.blob();
      })
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        imageUrlCache.set(id, url);
        imagePending.delete(id);
        return url;
      })
      .catch((err) => {
        imagePending.delete(id);
        throw err;
      });
    imagePending.set(id, p);
    return p;
  }

  function galleryApi() {
    return window.__lambGallery || null;
  }

  async function getStoredCoverUrl(record, type) {
    if (!record || !record.id) throw new Error("没有封面记录");
    const cacheKey = record.id;
    if (storedCoverCache.has(cacheKey)) return storedCoverCache.get(cacheKey);
    if (storedCoverPending.has(cacheKey)) return storedCoverPending.get(cacheKey);
    const gallery = galleryApi();
    const urls = gallery && gallery.coverUrls ? gallery.coverUrls(record) : [downloadUrl(record.id)];
    const p = (async () => {
      let lastErr = null;
      for (const url of urls) {
        try {
          // 先走 GitHub raw/CDN，失败再回退 /api/download；封面记录自带 type，避免无扩展名被 nosniff 拦
          const res = await fetch(url, { cache: "force-cache" });
          if (!res.ok) throw new Error("HTTP " + res.status);
          const buf = await res.arrayBuffer();
          if (!buf || !buf.byteLength) throw new Error("封面为空");
          const mime = record.type || (type === "html" ? "image/png" : "image/jpeg");
          const blob = new Blob([buf], { type: mime });
          const obj = URL.createObjectURL(blob);
          storedCoverCache.set(cacheKey, obj);
          return obj;
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr || new Error("封面加载失败");
    })();
    storedCoverPending.set(cacheKey, p);
    p.then(() => storedCoverPending.delete(cacheKey)).catch(() => storedCoverPending.delete(cacheKey));
    return p;
  }

  /* ---------------- 封面 ---------------- */

  function fitIframe(cover, iframe) {
    const w = cover.clientWidth;
    if (!w || !iframe) return;
    const scale = w / COVER_W;
    iframe.style.transform = "scale(" + scale.toFixed(5) + ")";
    iframe.style.width = COVER_W + "px";
    iframe.style.height = COVER_H + "px";
  }

  function makeCover(type, id, locked, storedCover) {
    const cover = document.createElement("div");
    cover.className = "file-cover " + type + "-cover";
    cover.dataset.coverId = id;
    cover.dataset.coverType = type;

    if (locked) {
      cover.classList.add("locked");
      const label = type === "html" ? "带密码，无法预览封面" : "带密码，封面已锁定";
      cover.innerHTML = '<div class="cover-locked"><span>🔒</span><b>' + label + "</b></div>";
      return cover;
    }

    if (storedCover && storedCover.id) {
      cover.classList.add("stored-cover");
      cover.dataset.storedCover = storedCover.id;
      if (type === "image") {
        cover.dataset.prev = id;
        cover.title = "点一下预览大图";
      } else {
        cover.title = "点一下预览 HTML";
      }
      cover.innerHTML =
        '<div class="cover-loading"><span class="cover-spin"></span>加载封面…</div>' +
        '<img class="cover-img" alt="" draggable="false" />';
      return cover;
    }

    if (type === "image") {
      cover.dataset.prev = id;
      cover.title = "点一下预览大图";
      cover.innerHTML =
        '<div class="cover-loading"><span class="cover-spin"></span>加载封面…</div>' +
        '<img class="cover-img" alt="" draggable="false" />';
    } else {
      cover.title = "点一下预览 HTML";
      cover.innerHTML =
        '<div class="cover-loading"><span class="cover-spin"></span>抓取第 10 帧…</div>' +
        '<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" tabindex="-1" aria-hidden="true" title="HTML 封面"></iframe>';
    }
    return cover;
  }

  function observeCover(cover) {
    if (cover.classList.contains("locked")) return;
    if (!("IntersectionObserver" in window)) {
      queueCover(cover);
      return;
    }
    if (!coverObserver) {
      coverObserver = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            coverObserver.unobserve(entry.target);
            queueCover(entry.target);
          }
        });
      }, { rootMargin: "280px 0px" });
    }
    coverObserver.observe(cover);
  }

  function queueCover(cover) {
    if (cover.dataset.coverQueued === "1") return;
    cover.dataset.coverQueued = "1";
    coverQueue.push(cover);
    pumpCovers();
  }

  function pumpCovers() {
    while (activeCoverJobs < MAX_COVER_JOBS && coverQueue.length) {
      const cover = coverQueue.shift();
      if (!cover || !cover.isConnected) continue;
      activeCoverJobs += 1;
      loadCover(cover)
        .catch((err) => failCover(cover, err && err.message))
        .finally(() => {
          activeCoverJobs -= 1;
          pumpCovers();
        });
    }
  }

  function failCover(cover, detail) {
    if (!cover || !cover.isConnected) return;
    cover.classList.add("error");
    const loading = cover.querySelector(".cover-loading");
    if (loading) {
      loading.innerHTML = '<span class="cover-err">封面加载失败' + (detail ? "（" + esc(detail) + "）" : "") + "</span>";
    }
  }

  async function loadCover(cover) {
    const id = cover.dataset.coverId;
    const type = cover.dataset.coverType;
    if (!id) return;

    if (cover.dataset.storedCover) {
      const img = cover.querySelector(".cover-img");
      if (!img) return;
      const gallery = galleryApi();
      const rec = (gallery && gallery.getCover && gallery.getCover(id)) || { id: cover.dataset.storedCover };
      try {
        const url = await getStoredCoverUrl(rec, type);
        if (!cover.isConnected) return;
        img.onload = () => { cover.classList.add("ready"); };
        img.onerror = () => failCover(cover, "封面读取失败");
        img.src = url;
      } catch (err) {
        failCover(cover, (err && err.message) || "封面读取失败");
      }
      return;
    }

    if (type === "image") {
      const img = cover.querySelector(".cover-img");
      if (!img) return;
      const url = await getImageUrl(id);
      if (!cover.isConnected) return;
      img.onload = () => { cover.classList.add("ready"); };
      img.onerror = () => failCover(cover, "图片读取失败");
      img.src = url;
      return;
    }

    const text = await fetchHtmlText(id);
    if (!cover.isConnected) return;
    const iframe = cover.querySelector("iframe");
    if (!iframe) return;
    fitIframe(cover, iframe);
    const url = getCoverUrl(id, text);

    await new Promise((resolve) => {
      let done = false;
      const finish = () => { if (done) return; done = true; resolve(); };
      iframe.addEventListener("load", finish, { once: true });
      iframe.addEventListener("error", finish, { once: true });
      iframe.src = url;
      setTimeout(finish, 9000);
    });

    if (!cover.isConnected) return;
    // iframe 加载完成后再等 10 个绘制帧，再把封面显出来
    let n = 0;
    const tick = () => {
      if (!cover.isConnected) return;
      n += 1;
      if (n >= 10) {
        cover.classList.add("ready");
      } else {
        requestAnimationFrame(tick);
      }
    };
    requestAnimationFrame(tick);
  }

  /* ---------------- 卡片增强 ---------------- */

  function enhanceCard(card) {
    if (!card || card.nodeType !== 1 || card.dataset.pvDone === "1") return;
    const id = card.dataset.id;
    if (!id) return;
    const nameEl = card.querySelector(".file-name");
    if (!nameEl) return;
    const name = nameEl.getAttribute("title") || nameEl.textContent || "";
    const ext = extOf(name);
    const type = HTML_EXTS.indexOf(ext) >= 0 ? "html" : (IMAGE_EXTS.indexOf(ext) >= 0 ? "image" : "");
    if (!type) {
      card.dataset.pvDone = "1";
      return;
    }

    const locked = isLocked(id);
    const gallery = galleryApi();
    const storedCover = !locked && gallery && gallery.getCover ? gallery.getCover(id) : null;

    // 刚上传完、预存封面还在后台生成：先别退回实时封面，等 lamb:cover-ready 再决定
    if (!locked && !storedCover && gallery && gallery.isCoverPending && gallery.isCoverPending(id)) {
      card.dataset.pvWait = id;
      return;
    }

    delete card.dataset.pvWait;
    card.dataset.pvDone = "1";
    card.classList.add("has-cover");

    // 封面插到文件信息上方
    const cover = makeCover(type, id, locked, storedCover);
    const head = card.querySelector(".file-head");
    if (head) card.insertBefore(cover, head);
    else card.insertBefore(cover, card.firstChild);
    if (coverResizeObserver) coverResizeObserver.observe(cover);
    observeCover(cover);

    if (type === "html") {
      const actions = card.querySelector(".file-actions");
      if (!actions || actions.querySelector(".pv-html-btn, .pv-locked-btn")) return;
      const btn = document.createElement("button");
      btn.type = "button";
      if (locked) {
        btn.className = "icon-btn pv-locked-btn";
        btn.dataset.htmlLocked = id;
        btn.title = "带密码的 HTML 不能预览";
        btn.setAttribute("aria-label", "带密码的 HTML 不能预览");
        btn.textContent = "🔒";
      } else {
        btn.className = "icon-btn pv-html-btn";
        btn.dataset.htmlPrev = id;
        btn.title = "预览 HTML";
        btn.setAttribute("aria-label", "预览 HTML");
        btn.textContent = "▶";
      }
      actions.insertBefore(btn, actions.firstChild);
    }
  }

  function scanGrid() {
    document.querySelectorAll("#fileGrid .file-card").forEach((card) => {
      if (card.classList.contains("feed-hidden")) return;
      enhanceCard(card);
    });
  }

  function refreshStoredCover(card, id) {
    if (!card || !card.isConnected) return;
    const gallery = galleryApi();
    const cover = gallery && gallery.getCover ? gallery.getCover(id) : null;
    if (!cover) return;
    const old = card.querySelector(".file-cover");
    if (old && old.classList.contains("stored-cover")) return;
    if (old) old.remove();
    delete card.dataset.pvDone;
    enhanceCard(card);
  }

  window.addEventListener("lamb:cover-ready", (e) => {
    const id = e && e.detail && e.detail.id;
    if (!id) return;
    const cards = document.querySelectorAll("#fileGrid .file-card");
    cards.forEach((card) => {
      if (card.dataset.id !== String(id)) return;
      if (card.classList.contains("feed-hidden")) return;
      if (e.detail.cover) refreshStoredCover(card, id);
      else if (card.dataset.pvWait) {
        delete card.dataset.pvWait;
        enhanceCard(card);
      }
    });
  });

  window.addEventListener("lamb:cards-shown", () => {
    scanGrid();
  });

  /* ---------------- 全屏 HTML 预览 ---------------- */

  function ensureModal() {
    if (previewModal) return;
    const modal = document.createElement("div");
    modal.id = "htmlPreviewModal";
    modal.className = "html-preview-modal";
    modal.hidden = true;
    modal.innerHTML =
      '<div class="pv-backdrop" data-pv-close="1"></div>' +
      '<div class="pv-card" role="dialog" aria-modal="true" aria-label="HTML 预览">' +
        '<div class="pv-head">' +
          '<div class="pv-head-info">' +
            '<span class="pv-dot" aria-hidden="true"></span>' +
            '<div><b id="pvTitle">HTML 预览</b><small>隔离沙箱运行 · 不连接本站登录信息</small></div>' +
          '</div>' +
          '<button type="button" class="pv-close" data-pv-close="1" aria-label="关闭">×</button>' +
        '</div>' +
        '<div class="pv-stage">' +
          '<div class="pv-loading" id="pvLoading"><span class="cover-spin"></span>正在准备预览…</div>' +
          '<iframe id="pvFrame" sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads allow-pointer-lock" allow="fullscreen" referrerpolicy="no-referrer"></iframe>' +
        '</div>' +
        '<div class="pv-foot">' +
          '<span>部分依赖外网资源或本地文件的 HTML 可能显示不全</span>' +
          '<a class="dl-btn" id="pvDownload" href="#">↓ 下载 HTML</a>' +
        '</div>' +
      '</div>';
    document.body.appendChild(modal);

    previewModal = modal;
    previewFrame = modal.querySelector("#pvFrame");
    previewLoading = modal.querySelector("#pvLoading");
    previewTitle = modal.querySelector("#pvTitle");
    previewDownload = modal.querySelector("#pvDownload");

    modal.addEventListener("click", (e) => {
      if (e.target.closest("[data-pv-close]")) closeHtmlPreview();
    });
  }

  function closeHtmlPreview() {
    if (!previewModal || previewModal.hidden) return;
    previewSeq += 1;
    previewModal.hidden = true;
    document.body.classList.remove("pv-open");
    if (previewFrame) previewFrame.removeAttribute("src");
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = null;
    }
  }

  async function openHtmlPreview(id, name) {
    if (isLocked(id)) {
      tip("带密码的 HTML 不能预览，请下载后打开", true);
      return;
    }
    ensureModal();
    previewSeq += 1;
    const seq = previewSeq;
    previewTitle.textContent = name || "HTML 预览";
    previewLoading.hidden = false;
    previewLoading.innerHTML = '<span class="cover-spin"></span>正在准备预览…';
    previewFrame.removeAttribute("src");
    previewDownload.href = downloadUrl(id);
    previewDownload.setAttribute("download", name || "preview.html");
    previewModal.hidden = false;
    document.body.classList.add("pv-open");
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = null;
    }

    try {
      const text = await fetchHtmlText(id);
      if (seq !== previewSeq || previewModal.hidden) return;
      previewUrl = URL.createObjectURL(new Blob([text], { type: "text/html;charset=utf-8" }));
      let loaded = false;
      const onLoad = () => {
        if (loaded) return;
        loaded = true;
        if (seq !== previewSeq) return;
        previewLoading.hidden = true;
      };
      previewFrame.addEventListener("load", onLoad, { once: true });
      previewFrame.src = previewUrl;
      setTimeout(() => {
        if (!loaded && seq === previewSeq) {
          loaded = true;
          previewLoading.hidden = true;
        }
      }, 10000);
    } catch (err) {
      if (seq !== previewSeq) return;
      previewLoading.hidden = false;
      previewLoading.innerHTML = '<span class="cover-err">预览加载失败：' + esc((err && err.message) || "网络错误") + "</span>";
    }
  }

  /* ---------------- 事件 ---------------- */

  document.addEventListener("click", (e) => {
    const t = e.target;
    if (!t || !t.closest) return;

    // 锁定的 HTML 封面 / 锁按钮
    const lockBtn = t.closest("[data-html-locked]");
    const lockedCover = t.closest(".file-cover.locked");
    if (lockBtn || lockedCover) {
      e.preventDefault();
      e.stopImmediatePropagation();
      tip("带密码的文件不能预览，请下载后查看", true);
      return;
    }

    const htmlBtn = t.closest("[data-html-prev]");
    const htmlCover = t.closest(".file-cover.html-cover");
    if (!htmlBtn && !htmlCover) return;

    const id = (htmlBtn && htmlBtn.dataset.htmlPrev) || (htmlCover && htmlCover.dataset.coverId);
    if (!id) return;
    e.preventDefault();
    e.stopImmediatePropagation();

    if (isLocked(id)) {
      tip("带密码的 HTML 不能预览，请下载后打开", true);
      return;
    }
    const card = t.closest(".file-card");
    const nameEl = card && card.querySelector(".file-name");
    const name = nameEl && (nameEl.getAttribute("title") || nameEl.textContent) || "HTML 预览";
    openHtmlPreview(id, name);
  }, true);

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && previewModal && !previewModal.hidden) {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeHtmlPreview();
    }
  }, true);

  /* ---------------- 启动 ---------------- */

  if (typeof ResizeObserver !== "undefined") {
    coverResizeObserver = new ResizeObserver((entries) => {
      entries.forEach((entry) => {
        const cover = entry.target;
        const iframe = cover.querySelector("iframe");
        if (iframe) fitIframe(cover, iframe);
      });
    });
  }

  function init() {
    ensureModal();
    const grid = document.getElementById("fileGrid");
    if (!grid) return;
    scanGrid();
    if (gridObserver) gridObserver.disconnect();
    gridObserver = new MutationObserver(scanGrid);
    gridObserver.observe(grid, { childList: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }

  window.__lambPreview = {
    openHtml: openHtmlPreview,
    close: closeHtmlPreview,
    isLocked,
  };
})();
