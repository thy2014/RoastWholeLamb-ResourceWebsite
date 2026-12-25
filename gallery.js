/* 烤全羊资源站 · 预存封面 + 25 个一批展示（纯前端，不改后端）
 *
 * 1) 列表通道：/api/list 拿最新数据，20 秒内同一会话用 sessionStorage 缓存；
 *    同时把隐藏的封面文件（<原文件id>:<原文件名>   67679178）从列表里拆出来，存成 id -> 封面记录 的映射。
 * 2) 封面：上传完图片 / HTML 后，后台用现有 /api/upload 存一份不 gzip 的封面文件：
 *    - 图片：原图字节原样存一份（无压缩、不重新编码）
 *    - HTML：在沙箱 iframe 里跑到第 10 帧，转成一张 PNG（无 gzip）
 * 3) 展示：网格每次只放 25 个卡片出来，滚到底再放下一批；隐藏卡片不会去请求封面。
 */
(() => {
  "use strict";

  const CFG = window.SITE_CONFIG || {};
  const API_BASE = String(CFG.apiBase || "").replace(/\/+$/, "");
  const REPO = CFG.repo || {};
  const RAW_BASE = REPO.owner && REPO.name
    ? `https://raw.githubusercontent.com/${REPO.owner}/${REPO.name}/${REPO.branch || "main"}`
    : "";
  const COVER_SUFFIX = "   67679178";
  // <文件id>:<原文件名>   67679178（中间是三个空格；兼容一个或多个空格）
  const COVER_RE = /^([a-z0-9]{6,32}):([\s\S]*?)\s+67679178$/;
  const HTML_EXTS = /\.(html?|xhtml)$/i;
  const IMAGE_EXTS = /\.(png|jpe?g|gif|webp|bmp|svg|avif|ico|heic|heif|tiff?)$/i;
  const PAGE_SIZE = 25;
  const SINGLE_MAX = 3 * 1024 * 1024;
  const CHUNK_BYTES = 3 * 1024 * 1024;
  const MAX_COVER_BYTES = 20 * 1024 * 1024;

  // 拿未被打过补丁的原生 fetch：之后 lock.js 会包 window.fetch，但这里要绕过密码提示去取封面素材
  const pristineFetch = window.fetch.bind(window);
  window.__lambPristineFetch = pristineFetch;

  const coverMap = new Map();   // 原文件 id -> 封面记录
  const coverPending = new Set(); // 正在生成封面的原文件 id
  let coverQueue = [];
  let coverWorking = false;
  let lastIndexWrite = 0;

  /* ---------------- 基础工具 ---------------- */

  function apiUrl(path) {
    return (API_BASE || "") + "/api" + path;
  }

  function downloadUrl(id) {
    return apiUrl("/download/" + encodeURIComponent(id));
  }

  function rawFileUrl(record) {
    if (!RAW_BASE || !record || !record.stored) return "";
    return RAW_BASE + "/files/" + encodeURIComponent(record.stored);
  }

  function getCover(id) {
    return coverMap.get(String(id || "")) || null;
  }

  function coverUrls(record) {
    const urls = [];
    if (!record) return urls;
    const raw = rawFileUrl(record);
    if (raw) urls.push(raw);
    if (record.id) urls.push(downloadUrl(record.id));
    return urls;
  }

  function isCoverPending(id) {
    return coverPending.has(String(id || ""));
  }

  function kindOf(record) {
    const name = String((record && record.name) || "");
    const type = String((record && record.type) || "").toLowerCase();
    if (HTML_EXTS.test(name) || type === "text/html") return "html";
    if (IMAGE_EXTS.test(name) || type.indexOf("image/") === 0) return "image";
    return "";
  }

  function isLocked(id) {
    const lock = window.__lambLock;
    return !!(lock && typeof lock.isLocked === "function" && lock.isLocked(id));
  }

  function token() {
    try { return String(localStorage.getItem("lamb_token") || "").trim(); } catch (_) { return ""; }
  }

  function bytesToBase64(u8) {
    const chunks = [];
    const step = 0x8000;
    for (let i = 0; i < u8.length; i += step) {
      chunks.push(String.fromCharCode.apply(null, u8.subarray(i, Math.min(i + step, u8.length))));
    }
    return btoa(chunks.join(""));
  }

  function b64ToBytes(b64) {
    const bin = atob(String(b64 || "").replace(/^data:image\/png;base64,/, ""));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function newUploadId() {
    const rnd = Math.random().toString(36).slice(2, 5).padEnd(3, "0");
    return Date.now().toString(36) + rnd;
  }

  /* ---------------- 列表：封面拆分 + 短缓存 ---------------- */

  function splitList(data) {
    if (!data || !Array.isArray(data.files)) return data;
    const files = [];
    const nextMap = new Map();
    data.files.forEach((f) => {
      if (!f || typeof f !== "object") return;
      const m = COVER_RE.exec(String(f.name || ""));
      if (m) {
        nextMap.set(m[1], f);
      } else {
        files.push(f);
      }
    });
    nextMap.forEach((v, k) => coverMap.set(k, v));
    return Object.assign({}, data, { ok: true, files });
  }

  const LIST_CACHE_KEY = "lamb_list_cache_v1";
  const LIST_CACHE_TTL = 20000;
  let bypassListCache = false;

  function readListCache() {
    if (bypassListCache) return null;
    try {
      const raw = sessionStorage.getItem(LIST_CACHE_KEY);
      if (!raw) return null;
      const box = JSON.parse(raw);
      if (!box || !box.t || Date.now() - box.t > LIST_CACHE_TTL) return null;
      if (!box.data || !Array.isArray(box.data.files)) return null;
      return box.data;
    } catch (_) { return null; }
  }

  function writeListCache(data) {
    if (bypassListCache) { bypassListCache = false; return; }
    try {
      sessionStorage.setItem(LIST_CACHE_KEY, JSON.stringify({ t: Date.now(), data }));
    } catch (_) {}
  }

  function clearListCache() {
    try { sessionStorage.removeItem(LIST_CACHE_KEY); } catch (_) {}
  }

  // 列表接口每次都从 /api/list 拿最新数据（GitHub raw 索引可能被缓存成旧版本）；
  // 同一次会话 20 秒内重复读取用 sessionStorage 缓存，避免刷新/切页反复等 Netlify 函数。
  const origFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    const method = String((init && init.method) || "GET").toUpperCase();
    const isApiList = method === "GET" && /\/api\/list(?:[?#]|$)/.test(url);
    const isStaticIndex = method === "GET" && /(?:^|\/)data\/index\.json(?:[?#]|$)/.test(url);
    if (!isApiList && !isStaticIndex) return origFetch(input, init);

    if (isApiList) {
      const cached = readListCache();
      if (cached) {
        const processed = splitList(cached);
        return new Response(JSON.stringify(processed), {
          status: 200,
          statusText: "OK",
          headers: { "content-type": "application/json; charset=utf-8" },
        });
      }
    }

    const res = await origFetch(input, init);
    if (!res.ok) return res;
    let data = null;
    try { data = await res.json(); } catch (_) { return res; }

    if (isApiList) writeListCache(data);
    const processed = splitList(data);
    return new Response(JSON.stringify(processed), {
      status: 200,
      statusText: "OK",
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  };

  /* ---------------- 预存封面生成 ---------------- */

  function coverNameFor(record) {
    const id = String(record.id || "");
    const name = String(record.name || "file");
    const keep = Math.max(1, 120 - id.length - 1 - COVER_SUFFIX.length);
    return id + ":" + (name.length > keep ? name.slice(0, keep) : name) + COVER_SUFFIX;
  }

  function needsCover(record) {
    if (!record || !record.id) return false;
    const name = String(record.name || "");
    if (COVER_RE.test(name)) return false;
    if (/\[\s*-key-/.test(name)) return false; // 带密码的不生成、不抓取
    if (/\[\s*-link-/.test(name)) return false;
    if (/^\s*\{!0!:/.test(name)) return false; // 个人资料隐藏文件
    if (isLocked(record.id)) return false;
    if (!kindOf(record)) return false;
    const size = Number(record.size) || 0;
    if (size > MAX_COVER_BYTES) return false;
    return true;
  }

  async function apiPost(path, body, tok) {
    const res = await pristineFetch(apiUrl(path), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + tok,
      },
      body: JSON.stringify(body),
    });
    let data = {};
    try { data = await res.json(); } catch (_) {}
    if (!res.ok || !data || !data.ok) {
      throw new Error((data && data.error) || `封面保存失败（${res.status}）`);
    }
    return data;
  }

  async function uploadCoverBytes(name, bytes, type, tok) {
    if (bytes.length <= SINGLE_MAX) {
      const data = await apiPost("/upload", {
        name,
        category: "other",
        data: bytesToBase64(bytes),
        gz: false,
        origSize: bytes.length,
        type,
      }, tok);
      return data.file;
    }
    const id = newUploadId();
    const total = Math.ceil(bytes.length / CHUNK_BYTES);
    for (let i = 0; i < total; i++) {
      const slice = bytes.subarray(i * CHUNK_BYTES, Math.min((i + 1) * CHUNK_BYTES, bytes.length));
      await apiPost("/upload/part", { id, index: i, total, data: bytesToBase64(slice) }, tok);
    }
    const data = await apiPost("/upload/complete", {
      id,
      name,
      category: "other",
      total,
      size: bytes.length,
      gz: false,
      type,
    }, tok);
    return data.file;
  }

  function placeholderCover(name) {
    const W = 1280, H = 720;
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const ctx = c.getContext("2d");
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#24140b");
    g.addColorStop(0.55, "#1a110c");
    g.addColorStop(1, "#0e0b09");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(W * 0.78, H * 0.18, 10, W * 0.78, H * 0.18, W * 0.6);
    glow.addColorStop(0, "rgba(255,138,61,.32)");
    glow.addColorStop(1, "rgba(255,138,61,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "rgba(255,190,130,.9)";
    ctx.font = "700 130px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("</>", W / 2, H / 2 - 54);
    ctx.fillStyle = "rgba(255,235,220,.86)";
    ctx.font = "600 42px system-ui, -apple-system, sans-serif";
    const label = String(name || "HTML").slice(0, 34);
    ctx.fillText(label, W / 2, H / 2 + 70);
    ctx.fillStyle = "rgba(255,220,190,.46)";
    ctx.font = "500 26px system-ui, -apple-system, sans-serif";
    ctx.fillText("HTML 资源封面", W / 2, H / 2 + 136);
    return c.toDataURL("image/png");
  }

  /* ---- HTML 第 10 帧截图：在沙箱 iframe 内自截图，再 postMessage 回父页面 ---- */

  function snapScript(key) {
    return "<script>(function(){" +
      "var KEY=" + JSON.stringify(key) + ",sent=false,frames=0,seen={};" +
      "var raf=window.requestAnimationFrame?window.requestAnimationFrame.bind(window):null;" +
      "function post(ok,data){if(sent)return;sent=true;try{parent.postMessage({__lambSnap:KEY,ok:ok,data:data},'*');}catch(e){}}" +
      "function capture(){" +
        "try{" +
          "try{if(document.getAnimations)document.getAnimations().forEach(function(a){try{a.pause();}catch(e){}});}catch(e){}" +
          "try{document.querySelectorAll('video,audio').forEach(function(m){try{m.pause();}catch(e){}});}catch(e){}" +
          "var clone=document.documentElement.cloneNode(true);" +
          "clone.setAttribute('xmlns','http://www.w3.org/1999/xhtml');" +
          "clone.querySelectorAll('script,meta[http-equiv=\"Content-Security-Policy\"]').forEach(function(n){try{n.remove()}catch(e){}});" +
          "var canvases=document.querySelectorAll('canvas'),cc=clone.querySelectorAll('canvas');" +
          "for(var i=0;i<canvases.length&&i<cc.length;i++){try{" +
            "var c=canvases[i],cs=getComputedStyle(c),img=document.createElement('img');" +
            "img.setAttribute('src',c.toDataURL('image/png'));" +
            "img.setAttribute('style','width:'+cs.width+';height:'+cs.height+';display:'+cs.display+';'+(c.getAttribute('style')||''));" +
            "if(c.className)img.className=c.className;" +
            "if(cc[i].parentNode)cc[i].parentNode.replaceChild(img,cc[i]);" +
          "}catch(e){}}" +
          "var fields=document.querySelectorAll('input,textarea,select'),cf=clone.querySelectorAll('input,textarea,select');" +
          "for(var j=0;j<fields.length&&j<cf.length;j++){try{" +
            "var f=fields[j],t=cf[j];" +
            "if(f.type==='checkbox'||f.type==='radio'){if(f.checked)t.setAttribute('checked','checked');else t.removeAttribute('checked');}" +
            "else if(f.tagName==='TEXTAREA')t.textContent=f.value;" +
            "else if(f.tagName==='SELECT'){var opts=t.querySelectorAll('option');for(var k=0;k<opts.length;k++){if(k===f.selectedIndex)opts[k].setAttribute('selected','selected');else opts[k].removeAttribute('selected');}}" +
            "else t.setAttribute('value',f.value);" +
          "}catch(e){}}" +
          "var serial=new XMLSerializer().serializeToString(clone);" +
          "var W=1280,H=720;" +
          "var svg='<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"'+W+'\" height=\"'+H+'\" viewBox=\"0 0 '+W+' '+H+'\"><foreignObject x=\"0\" y=\"0\" width=\"'+W+'\" height=\"'+H+'\">'+serial+'</foreignObject></svg>';" +
          "var img=new Image();" +
          "img.onload=function(){try{" +
            "var cv=document.createElement('canvas');cv.width=W;cv.height=H;" +
            "var ctx=cv.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,W,H);ctx.drawImage(img,0,0,W,H);" +
            "post(true,cv.toDataURL('image/png'));" +
          "}catch(e){post(false,String(e));}};" +
          "img.onerror=function(){post(false,'svg image load failed');};" +
          "img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);" +
        "}catch(e){post(false,String(e)||'capture failed');}" +
      "}" +
      "function tick(t){" +
        "var k=String(t);if(!seen[k]){seen[k]=1;frames+=1;}" +
        "if(frames>=10){setTimeout(capture,0);return;}" +
        "if(raf)raf(tick);else setTimeout(function(){frames+=1;tick(performance.now());},16);" +
      "}" +
      "if(raf)raf(tick);else setTimeout(capture,60);" +
      "setTimeout(function(){if(!sent)capture();},3500);" +
    "})();<\/script>";
  }

  function injectSnap(html, key) {
    const s = String(html || "");
    const tag = snapScript(key);
    const head = /<head(?:\s[^>]*)?>/i.exec(s);
    if (head) {
      const idx = head.index + head[0].length;
      return s.slice(0, idx) + tag + s.slice(idx);
    }
    const doctype = /^\s*<!doctype[^>]*>/i.exec(s);
    const idx = doctype ? doctype[0].length : 0;
    return s.slice(0, idx) + tag + s.slice(idx);
  }

  function snapshotHtml(html, name) {
    return new Promise((resolve) => {
      const key = "k" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      const iframe = document.createElement("iframe");
      iframe.setAttribute("sandbox", "allow-scripts");
      iframe.setAttribute("referrerpolicy", "no-referrer");
      iframe.setAttribute("aria-hidden", "true");
      iframe.tabIndex = -1;
      iframe.style.cssText = "position:fixed;left:-12000px;top:0;width:1280px;height:720px;border:0;opacity:0;pointer-events:none;z-index:-1;background:#fff;";
      let url = "";
      let timer = 0;
      let settled = false;

      const finish = (dataUrl) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        window.removeEventListener("message", onMessage);
        try { iframe.remove(); } catch (_) {}
        if (url) setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 1000);
        resolve(dataUrl || "");
      };

      const onMessage = (e) => {
        if (e.source !== iframe.contentWindow) return;
        const d = e.data;
        if (!d || d.__lambSnap !== key) return;
        if (d.ok && typeof d.data === "string" && d.data.indexOf("data:image/png;base64,") === 0) {
          finish(d.data);
        } else {
          finish("");
        }
      };

      window.addEventListener("message", onMessage);
      timer = setTimeout(() => finish(""), 9000);

      try {
        url = URL.createObjectURL(new Blob([injectSnap(html, key)], { type: "text/html;charset=utf-8" }));
        document.body.appendChild(iframe);
        iframe.addEventListener("load", () => {
          setTimeout(() => { if (!settled) finish(""); }, 5000);
        }, { once: true });
        iframe.src = url;
      } catch (_) {
        finish("");
      }
    });
  }

  async function buildCoverBytes(record, kind) {
    const res = await pristineFetch(downloadUrl(record.id), { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);

    if (kind === "image") {
      const buf = await res.arrayBuffer();
      const name = String(record.name || "");
      const type = record.type && /^image\//i.test(record.type) ? record.type : (
        /\.png$/i.test(name) ? "image/png" : /\.webp$/i.test(name) ? "image/webp" :
        /\.gif$/i.test(name) ? "image/gif" : /\.svg$/i.test(name) ? "image/svg+xml" :
        /\.bmp$/i.test(name) ? "image/bmp" : /\.avif$/i.test(name) ? "image/avif" : "image/jpeg"
      );
      return { bytes: new Uint8Array(buf), type };
    }

    const html = await res.text();
    let dataUrl = "";
    try { dataUrl = await snapshotHtml(html, record.name); } catch (_) {}
    if (!dataUrl) dataUrl = placeholderCover(record.name);
    return { bytes: b64ToBytes(dataUrl), type: "image/png" };
  }

  async function makeCover(record) {
    const kind = kindOf(record);
    if (!kind) return null;
    const tok = token();
    if (!tok) throw new Error("未登录");
    const built = await buildCoverBytes(record, kind);
    if (!built.bytes || !built.bytes.length) throw new Error("封面为空");
    const name = coverNameFor(record);
    const cover = await uploadCoverBytes(name, built.bytes, built.type, tok);
    lastIndexWrite = Date.now();
    clearListCache();
    return cover;
  }

  function enqueueCover(record) {
    if (!needsCover(record)) return;
    const id = String(record.id);
    if (coverPending.has(id)) return;
    coverPending.add(id);
    coverQueue.push({ record, id });
    pumpCoverQueue();
  }

  async function pumpCoverQueue() {
    if (coverWorking) return;
    coverWorking = true;
    while (coverQueue.length) {
      const job = coverQueue.shift();
      let cover = null;
      try {
        cover = await makeCover(job.record);
        if (cover) coverMap.set(job.id, cover);
      } catch (err) {
        console.warn("[lambGallery] 封面生成失败", err);
      }
      coverPending.delete(job.id);
      try {
        window.dispatchEvent(new CustomEvent("lamb:cover-ready", { detail: { id: job.id, cover: cover || null } }));
      } catch (_) {}
    }
    coverWorking = false;
  }

  /* ---------------- 上传完成钩子（不碰 app.js） ---------------- */

  const xhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    try {
      const u = String(url || "");
      if (/\/api\/upload(?:\/complete)?(?:[?#]|$)/.test(u) && !/\/upload\/part(?:[?#]|$)/.test(u)) {
        this.addEventListener("load", () => {
          try {
            if (this.status < 200 || this.status >= 300) return;
            const data = JSON.parse(this.responseText || "{}");
            if (data && data.ok && data.file && data.file.id) {
              lastIndexWrite = Date.now();
              clearListCache();
              enqueueCover(data.file);
            }
          } catch (_) {}
        });
      }
    } catch (_) {}
    return xhrOpen.apply(this, arguments);
  };

  window.__lambGallery = {
    pageSize: PAGE_SIZE,
    getCover,
    coverUrls,
    isCoverPending,
    getMap: () => coverMap,
  };

  /* ---------------- 每批 25 个展示 ---------------- */

  let grid = null;
  let sentinel = null;
  let limit = PAGE_SIZE;
  let revealTimer = 0;
  let sentinelObserver = null;
  let gridObserver = null;

  function allCards() {
    if (!grid) return [];
    return Array.from(grid.children).filter((el) => el && el.classList && el.classList.contains("file-card"));
  }

  function ensureSentinel() {
    if (sentinel && sentinel.isConnected) return;
    if (!grid || !grid.parentNode) return;
    sentinel = document.createElement("div");
    sentinel.id = "feedSentinel";
    sentinel.className = "feed-sentinel";
    sentinel.hidden = true;
    sentinel.innerHTML = '<span class="cover-spin"></span><span class="feed-sentinel-text">继续向下滚动加载</span>';
    grid.parentNode.insertBefore(sentinel, grid.nextSibling);
    if ("IntersectionObserver" in window) {
      sentinelObserver = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) showMore();
      }, { rootMargin: "520px 0px" });
      sentinelObserver.observe(sentinel);
    }
    window.addEventListener("scroll", () => {
      if (!sentinel || sentinel.hidden || sentinel.classList.contains("done")) return;
      const rect = sentinel.getBoundingClientRect();
      if (rect.top < window.innerHeight + 520) showMore();
    }, { passive: true });
  }

  function updateSentinel(total) {
    if (!sentinel) return;
    if (total > limit) {
      sentinel.hidden = false;
      sentinel.classList.remove("done");
      const txt = sentinel.querySelector(".feed-sentinel-text");
      if (txt) txt.textContent = `继续向下滚动加载下一批 · 已显示 ${limit} / ${total}`;
    } else if (total > PAGE_SIZE) {
      sentinel.hidden = false;
      sentinel.classList.add("done");
      sentinel.classList.remove("loading");
      const txt = sentinel.querySelector(".feed-sentinel-text");
      if (txt) txt.textContent = `已全部加载 · 共 ${total} 个资源`;
    } else {
      sentinel.hidden = true;
    }
  }

  function applyBatch() {
    if (!grid) return;
    ensureSentinel();
    const list = allCards();
    const newly = [];
    let visible = 0;
    list.forEach((card, idx) => {
      const hide = idx >= limit;
      const isHidden = card.classList.contains("feed-hidden");
      if (hide) {
        if (!isHidden) {
          card.classList.add("feed-hidden");
          card.setAttribute("aria-hidden", "true");
        }
      } else {
        visible += 1;
        if (isHidden) {
          card.classList.remove("feed-hidden");
          card.removeAttribute("aria-hidden");
          card.classList.add("feed-in");
          setTimeout(() => card.classList.remove("feed-in"), 360);
          newly.push(card);
        }
      }
    });
    updateSentinel(list.length);
    if (newly.length) {
      try {
        window.dispatchEvent(new CustomEvent("lamb:cards-shown", {
          detail: { ids: newly.map((c) => c.dataset.id), count: visible },
        }));
      } catch (_) {}
    }
  }

  function showMore() {
    if (!grid || revealTimer) return;
    const total = allCards().length;
    if (limit >= total) {
      updateSentinel(total);
      return;
    }
    if (!sentinel || sentinel.hidden || sentinel.classList.contains("done")) return;
    sentinel.classList.add("loading");
    revealTimer = setTimeout(() => {
      revealTimer = 0;
      limit = Math.min(allCards().length, limit + PAGE_SIZE);
      applyBatch();
      if (sentinel) sentinel.classList.remove("loading");
    }, 90);
  }

  function resetBatch() {
    limit = PAGE_SIZE;
    if (revealTimer) { clearTimeout(revealTimer); revealTimer = 0; }
    applyBatch();
  }

  function initGrid() {
    grid = document.getElementById("fileGrid");
    if (!grid) return;
    ensureSentinel();
    applyBatch();
    if (gridObserver) gridObserver.disconnect();
    gridObserver = new MutationObserver(() => {
      applyBatch();
    });
    gridObserver.observe(grid, { childList: true });

    // 换筛选 / 搜索 / 排序时重新从 25 个开始
    document.addEventListener("input", (e) => {
      if (e.target && e.target.id === "searchInput") resetBatch();
    }, true);
    document.addEventListener("change", (e) => {
      if (e.target && e.target.id === "sortSelect") resetBatch();
    }, true);
    document.addEventListener("click", (e) => {
      const t = e.target;
      if (!t || !t.closest) return;
      if (t.closest("#refreshBtn")) {
        bypassListCache = true;
        clearListCache();
      }
      if (t.closest("#chips .chip, #refreshBtn")) resetBatch();
    }, true);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initGrid, { once: true });
  } else {
    initGrid();
  }
})();
