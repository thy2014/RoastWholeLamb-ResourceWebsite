/* 链接资源：上传直链，不用把文件本体传到站里；点下载自动打开/下载目标文件 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const LS_TOKEN = "lamb_token";
  const LINK_RE = /^(.*?)\s*\[\s*-link-([a-z0-9]{4,32})\s*\]\s*$/;
  const links = new Map(); // id -> { url, clean, token }
  let base = (window.SITE_CONFIG && window.SITE_CONFIG.apiBase) || "https://roastwholelamb-resourcewebsite.netlify.app";
  base = String(base).replace(/\/+$/, "");
  const api = (p) => base + p;

  function parseMarker(name) {
    const m = LINK_RE.exec(String(name || ""));
    if (!m) return null;
    return { clean: m[1].trim() || "链接资源", token: m[2] };
  }

  function registerLinkFile(f, url) {
    if (!f || !f.id) return false;
    const p = parseMarker(f.name);
    const prev = links.get(f.id) || {};
    if (!p && !prev.token && !url) return false;
    const entry = {
      url: url || prev.url || "",
      clean: (p && p.clean) || prev.clean || f.name || "链接资源",
      token: (p && p.token) || prev.token || "",
    };
    links.set(f.id, entry);
    if (p) f.name = entry.clean;
    return true;
  }

  function transformList(json) {
    if (!json || !Array.isArray(json.files)) return json;
    let changed = false;
    json.files.forEach((f) => {
      if (!f || !f.id) return;
      const p = parseMarker(f.name);
      if (p) {
        links.set(f.id, Object.assign({ url: "" }, links.get(f.id) || {}, { clean: p.clean, token: p.token }));
        f.name = p.clean;
        changed = true;
      } else if (links.has(f.id)) {
        const l = links.get(f.id);
        if (l.clean && f.name !== l.clean) { f.name = l.clean; changed = true; }
      }
    });
    if (changed) prefetchLinkUrls();
    return json;
  }

  /* ---------- 拦截列表响应，把 -link- 标记从文件名里去掉 ---------- */
  const origFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    const res = await origFetch(input, init);
    if (/\/api\/list(?:[?#]|$)/.test(url)) {
      try {
        const data = await res.clone().json();
        const before = JSON.stringify(data);
        transformList(data);
        if (JSON.stringify(data) !== before) {
          return new Response(JSON.stringify(data), {
            status: res.status,
            statusText: res.statusText,
            headers: { "content-type": "application/json; charset=utf-8" },
          });
        }
      } catch (_) {}
    }
    return res;
  };

  /* ---------- 链接校验：上传时就判断是不是下载直链 ---------- */
  const BAD_HOSTS = [
    "pan.baidu.com", "pan.quark.cn", "aliyundrive.com", "alipan.com", "drive.google.com",
    "docs.google.com", "youtube.com", "youtu.be", "bilibili.com", "b23.tv", "zhihu.com",
    "weibo.com", "tieba.baidu.com", "mp.weixin.qq.com", "qq.com", "taobao.com", "jd.com",
  ];
  const BAD_EXT = ["html", "htm", "xhtml", "shtml", "php", "asp", "aspx", "jsp", "do", "action"];
  const OK_EXT = [
    "zip", "rar", "7z", "tar", "gz", "tgz", "bz2", "xz", "exe", "msi", "apk", "ipa", "dmg", "iso", "img", "bin",
    "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "md", "csv", "epub", "mobi",
    "mp3", "wav", "flac", "aac", "ogg", "m4a", "mp4", "mkv", "avi", "mov", "wmv", "flv", "webm",
    "jpg", "jpeg", "png", "gif", "webp", "bmp", "svg", "tif", "tiff", "psd", "jar", "deb", "rpm",
    "json", "xml", "yaml", "yml", "js", "css", "py", "cpp", "c", "h", "java", "cs", "sh", "bat",
  ];

  function filenameFromUrl(u) {
    try {
      const url = new URL(u);
      let last = url.pathname.split("/").filter(Boolean).pop() || "";
      try { last = decodeURIComponent(last); } catch (_) {}
      return last || url.hostname;
    } catch (_) { return "下载文件"; }
  }

  function extOfUrl(u) {
    const name = filenameFromUrl(u);
    const i = name.lastIndexOf(".");
    if (i < 0) return "";
    return name.slice(i + 1).toLowerCase();
  }

  function looksLikeDirectByUrl(u) {
    const ext = extOfUrl(u);
    if (ext && OK_EXT.indexOf(ext) >= 0) return true;
    try {
      const url = new URL(u);
      if (/\/releases\/download\//i.test(url.pathname)) return true;
    } catch (_) {}
    return false;
  }

  function isHtmlType(ct) {
    ct = String(ct || "").toLowerCase();
    return ct.indexOf("text/html") === 0 || ct.indexOf("application/xhtml") === 0;
  }
  function isBadType(ct) {
    ct = String(ct || "").toLowerCase();
    return ct.indexOf("text/html") === 0 || ct.indexOf("application/xhtml") === 0;
  }
  function isFileType(ct) {
    ct = String(ct || "").toLowerCase();
    if (!ct) return false;
    if (ct.indexOf("application/octet-stream") === 0) return true;
    if (ct.indexOf("application/x-") === 0) return true;
    if (ct.indexOf("application/zip") === 0 || ct.indexOf("application/pdf") === 0) return true;
    if (ct.indexOf("application/vnd.") === 0) return true;
    if (/^(image|video|audio|font)\//.test(ct)) return true;
    if (ct.indexOf("application/gzip") === 0 || ct.indexOf("application/x-tar") === 0) return true;
    return false;
  }

  async function fetchHeadOrRange(url) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 7000);
    try {
      let res;
      try {
        res = await fetch(url, { method: "HEAD", mode: "cors", redirect: "follow", cache: "no-store", signal: ctl.signal });
      } catch (e) {
        if (e && e.name === "AbortError") throw e;
        res = await fetch(url, { method: "GET", mode: "cors", redirect: "follow", cache: "no-store", headers: { Range: "bytes=0-0" }, signal: ctl.signal });
      }
      return res;
    } finally {
      clearTimeout(timer);
    }
  }

  async function checkDownloadLink(raw) {
    let url;
    try { url = new URL(String(raw || "").trim()); } catch (_) { return { ok: false, reason: "链接格式不对，要以 http:// 或 https:// 开头" }; }
    if (!/^https?:$/.test(url.protocol)) return { ok: false, reason: "只支持 http 或 https 链接" };
    const host = url.hostname.toLowerCase();
    if (BAD_HOSTS.some((h) => host === h || host.endsWith("." + h))) {
      return { ok: false, reason: "这是网盘/网页链接，不是直接下载链接" };
    }
    if (/^github\.com$/i.test(host) && /\/blob\//i.test(url.pathname)) {
      return { ok: false, reason: "这是 GitHub 文件页面，请用 releases 或 raw 直链" };
    }
    if (/\/$/.test(url.pathname) && !looksLikeDirectByUrl(url.href)) {
      return { ok: false, reason: "这是一个网页地址，不是文件下载直链" };
    }
    const ext = extOfUrl(url.href);
    if (ext && BAD_EXT.indexOf(ext) >= 0) {
      return { ok: false, reason: `这个链接是网页（.${ext}），不是文件下载直链` };
    }

    try {
      const res = await fetchHeadOrRange(url.href);
      if (!res.ok && res.status !== 206 && res.status !== 0) {
        if (res.status === 405) throw new Error("no-head");
        return { ok: false, reason: `链接打不开（HTTP ${res.status}），确认一下地址是否正确` };
      }
      const cd = res.headers.get("content-disposition") || "";
      const ct = res.headers.get("content-type") || "";
      if (/attachment/i.test(cd)) return { ok: true, url: url.href, filename: filenameFromUrl(url.href), contentType: ct };
      if (isHtmlType(ct)) return { ok: false, reason: "这个链接打开是网页（text/html），不是直接下载文件" };
      if (isBadType(ct)) return { ok: false, reason: `这个链接返回的是网页/数据接口（${ct}），不是下载文件` };
      if (isFileType(ct) || (ext && OK_EXT.indexOf(ext) >= 0)) return { ok: true, url: url.href, filename: filenameFromUrl(url.href), contentType: ct };
      return { ok: false, reason: `这个链接返回的是 ${ct || "未知类型"}，看起来不是文件下载直链` };
    } catch (e) {
      // 跨域限制读不到响应头时，只能按链接后缀判断
      if (looksLikeDirectByUrl(url.href)) return { ok: true, url: url.href, filename: filenameFromUrl(url.href), contentType: "" };
      return { ok: false, reason: "没法确认这个链接会直接下载文件（可能是网页，或链接没有文件后缀）。请换成 zip/exe/png/mp4 等结尾的直链" };
    }
  }

  /* ---------- 上传链接弹窗 ---------- */
  function injectUI() {
    if ($("linkModal")) return;
    const entry = document.createElement("div");
    entry.className = "link-entry";
    entry.innerHTML = `<button type="button" class="link-open-btn" id="linkOpenBtn">🔗 上传链接</button><span>只支持直接下载链接，网页地址上传时会提示</span>`;
    const drop = $("uploadDrop");
    if (drop && drop.parentNode) drop.parentNode.insertBefore(entry, drop.nextSibling);
    else document.body.appendChild(entry);

    const m = document.createElement("div");
    m.id = "linkModal";
    m.className = "link-modal";
    m.hidden = true;
    m.innerHTML = `
      <div class="link-backdrop" data-link-close="1"></div>
      <div class="link-card" role="dialog" aria-modal="true" aria-labelledby="linkTitle">
        <button type="button" class="link-x" data-link-close="1" aria-label="关闭">×</button>
        <div class="link-head">
          <span class="link-head-ico">🔗</span>
          <div>
            <h3 id="linkTitle">上传下载链接</h3>
            <p>上传时自动检测是不是直链，不是下载链接会提示出来</p>
          </div>
        </div>
        <form id="linkForm">
          <label class="link-field">
            <span>文件直链 <em>点开就直接下载文件，不是网页</em></span>
            <input id="linkUrl" type="url" required placeholder="https://example.com/file.zip" autocomplete="off" />
          </label>
          <label class="link-field">
            <span>资源名称 <em>留空自动用链接里的文件名</em></span>
            <input id="linkName" type="text" maxlength="80" placeholder="比如：XX 游戏安装包" autocomplete="off" />
          </label>
          <label class="link-field">
            <span>分类</span>
            <select id="linkCat">
              <option value="software">软件</option>
              <option value="game">游戏</option>
              <option value="doc">文档</option>
              <option value="image">图片</option>
              <option value="media">音视频</option>
              <option value="other" selected>其他</option>
            </select>
          </label>
          <p id="linkMsg" class="link-msg" hidden></p>
          <div class="link-actions">
            <button type="button" class="link-btn" id="linkCancel">取消</button>
            <button type="submit" class="link-btn link-go" id="linkGo">检测并上传</button>
          </div>
        </form>
      </div>`;
    document.body.appendChild(m);

    const btn = $("linkOpenBtn");
    if (btn) btn.addEventListener("click", () => {
      if (!localStorage.getItem(LS_TOKEN)) { toast("请先登录再上传链接", true); return; }
      $("linkModal").hidden = false;
      $("linkMsg").hidden = true;
      setTimeout(() => $("linkUrl") && $("linkUrl").focus(), 40);
    });
    m.addEventListener("click", (e) => {
      if (e.target.closest("[data-link-close]") || e.target.closest("#linkCancel")) closeLink();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !m.hidden) closeLink();
    });
    $("linkForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      await submitLink();
    });
  }

  function closeLink() {
    const m = $("linkModal");
    if (m) m.hidden = true;
  }

  function toast(text, isErr) {
    const el = $("toast");
    if (el) {
      el.textContent = text;
      el.hidden = false;
      el.classList.remove("show", "ok", "err");
      el.classList.add("show", isErr ? "err" : "ok");
      clearTimeout(toast._t);
      toast._t = setTimeout(() => { el.hidden = true; el.classList.remove("show"); }, 2600);
      return;
    }
    if (window.__lambLock && typeof window.__lambLock.tip === "function") window.__lambLock.tip(text, isErr);
  }

  function b64Utf8(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(bin);
  }

  function makeToken() {
    const rnd = Math.random().toString(36).slice(2, 6);
    return (Date.now().toString(36) + rnd).replace(/[^a-z0-9]/g, "").slice(0, 18);
  }

  async function submitLink() {
    const msg = $("linkMsg");
    const go = $("linkGo");
    const rawUrl = ($("linkUrl").value || "").trim();
    const rawName = ($("linkName").value || "").trim();
    const category = $("linkCat").value || "other";
    const showErr = (t) => { msg.hidden = false; msg.textContent = t; msg.className = "link-msg err"; };
    const showInfo = (t) => { msg.hidden = false; msg.textContent = t; msg.className = "link-msg info"; };

    if (!rawUrl) return showErr("先填一个链接");
    go.disabled = true;
    go.textContent = "检测链接中…";
    msg.hidden = true;

    try {
      const check = await checkDownloadLink(rawUrl);
      if (!check.ok) {
        showErr("❌ 不是下载链接：" + check.reason);
        return;
      }
      const cleanName = (rawName || check.filename || "下载文件").slice(0, 80);
      showInfo("✅ 检测通过，正在登记链接…");
      go.textContent = "上传中…";

      const token = localStorage.getItem(LS_TOKEN);
      if (!token) throw new Error("请先登录再上传链接");
      const markerName = `${cleanName} [  -link-${makeToken()}]`;
      const content = JSON.stringify({ __lamb_link__: 1, url: check.url, name: cleanName, time: Date.now() });
      const body = { name: markerName, category, data: b64Utf8(content), origSize: 0, type: "application/x-lamb-link" };
      const res = await origFetch(api("/api/upload"), {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || `上传失败（HTTP ${res.status}）`);
      if (data.file) registerLinkFile(data.file, check.url);
      closeLink();
      $("linkUrl").value = "";
      $("linkName").value = "";
      const uploadModal = $("uploadModal");
      if (uploadModal) uploadModal.hidden = true;
      toast("链接资源已上传", false);
      const refresh = $("refreshBtn");
      if (refresh) refresh.click();
    } catch (err) {
      showErr("上传失败：" + String((err && err.message) || err));
    } finally {
      go.disabled = false;
      go.textContent = "检测并上传";
    }
  }

  /* ---------- 查询并打开目标链接 ---------- */
  async function getLinkUrl(id) {
    const ent = links.get(id);
    if (!ent) return "";
    if (ent.url) return ent.url;
    const res = await origFetch(api("/api/download/" + encodeURIComponent(id)));
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    if (!data || !data.__lamb_link__ || !data.url) throw new Error("链接数据坏了");
    ent.url = data.url;
    if (data.name && !ent.clean) ent.clean = data.name;
    return ent.url;
  }

  function prefetchLinkUrls() {
    links.forEach((ent, id) => {
      if (!ent.url) getLinkUrl(id).catch(() => {});
    });
  }

  function fireExternal(url, fname) {
    const a = document.createElement("a");
    a.href = url;
    a.download = fname || "";
    a.target = "_blank";
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function openLinkResource(id, btn) {
    const ent = links.get(id);
    if (!ent) return;
    // 已经预取过链接：同步触发，避免浏览器拦截异步弹窗
    if (ent.url) { fireExternal(ent.url, ent.clean); return; }
    const old = btn ? btn.textContent : "";
    if (btn) btn.textContent = "正在解析…";
    try {
      const url = await getLinkUrl(id);
      fireExternal(url, ent.clean);
      if (btn) btn.textContent = old || "↓ 下载";
    } catch (err) {
      if (btn) btn.textContent = old || "↓ 下载";
      toast("打开链接失败，检查一下网络", true);
    }
  }

  async function copyLinkUrl(id) {
    try {
      const url = await getLinkUrl(id);
      let ok = false;
      try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(url); ok = true; } } catch (_) {}
      if (!ok) {
        const ta = document.createElement("textarea");
        ta.value = url; ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select();
        try { ok = document.execCommand("copy"); } catch (_) {}
        ta.remove();
      }
      toast(ok ? "下载直链已复制" : "复制失败，手动复制：" + url, !ok);
    } catch (_) { toast("获取链接失败", true); }
  }

  /* ---------- 卡片标记 + 拦截下载/复制 ---------- */
  function decorateCards() {
    const grid = $("fileGrid") || $("grid");
    if (!grid) return;
    grid.querySelectorAll(".file-card").forEach((card) => {
      const id = card.getAttribute("data-id");
      if (!id || !links.has(id)) return;
      const first = card.querySelector(".file-sub span");
      if (first && first.textContent !== "🔗 直链") first.textContent = "🔗 直链";
      const nameEl = card.querySelector(".file-name");
      if (nameEl && !nameEl.querySelector(".link-mark")) {
        const s = document.createElement("span");
        s.className = "link-mark";
        s.textContent = " ↗";
        s.title = "外部链接资源";
        nameEl.appendChild(s);
      }
    });
  }

  function cleanQueue() {
    const q = $("uploadQueue");
    if (!q) return;
    q.querySelectorAll(".uq-name").forEach((el) => {
      const p = parseMarker(el.textContent);
      if (p && el.textContent !== p.clean) { el.textContent = p.clean; el.title = p.clean; }
    });
  }

  document.addEventListener("click", (e) => {
    const dl = e.target.closest && e.target.closest("[data-dl],[data-detail-dl]");
    if (dl) {
      const id = dl.getAttribute("data-dl") || dl.getAttribute("data-detail-dl");
      if (id && links.has(id)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        openLinkResource(id, dl);
        return;
      }
    }
    const cp = e.target.closest && e.target.closest("[data-copy],[data-detail-copy]");
    if (cp) {
      const id = cp.getAttribute("data-copy") || cp.getAttribute("data-detail-copy");
      if (id && links.has(id)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        copyLinkUrl(id);
      }
    }
  }, true);

  function start() {
    injectUI();
    const grid = $("fileGrid") || $("grid");
    if (grid) {
      const mo = new MutationObserver(decorateCards);
      mo.observe(grid, { childList: true, subtree: true });
      decorateCards();
    }
    const q = $("uploadQueue");
    if (q) new MutationObserver(cleanQueue).observe(q, { childList: true, subtree: true, characterData: true });
  }

  window.__lambLink = { parseMarker, links, checkDownloadLink };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
