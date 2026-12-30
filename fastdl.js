/* 多线程高速下载（浏览器端，思路参考 PCL2 的分段并发下载）：
 * 1. 普通文件直接对 GitHub raw 发 Range 请求，拆成 ~2MB 分块并发拉取，最后按顺序合并；
 * 2. 分片文件（files/.parts/...）直接并发拉取各分片再合并；
 * 3. gzip 压缩的文件在前端用 DecompressionStream 解压；
 * 4. 支持在「设置 → 下载线程数」自选 1～128 线程（0 / 未设为自动）；
 * 5. 任一条件不满足或失败时返回 null，由 app.js 回退到原来的 /api/download 单线程流。
 */
(() => {
  "use strict";

  const CHUNK_SIZE = 2 * 1024 * 1024;
  const MIN_CHUNK_SIZE = 16 * 1024;
  const MAX_THREADS = 128;
  const MAX_RETRY = 3;

  function repoBits() {
    const c = (window.SITE_CONFIG && window.SITE_CONFIG.repo) || {};
    return {
      owner: c.owner || "thy2014",
      name: c.name || "RoastWholeLamb-ResourceWebsite",
      branch: c.branch || "main",
    };
  }

  function rawBase() {
    const r = repoBits();
    return `https://raw.githubusercontent.com/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}/${encodeURIComponent(r.branch)}`;
  }

  function rawStoredUrl(f) {
    return rawBase() + "/files/" + encodeURIComponent(String(f.stored || ""));
  }

  function rawPartUrl(f, index) {
    return rawBase() + "/files/.parts/" + encodeURIComponent(String(f.id || "")) + "/" + index + ".part";
  }

  function isLockedForDownload(f) {
    try {
      const lock = window.__lambLock;
      if (lock && typeof lock.isLocked === "function" && lock.isLocked(f.id)) {
        const unlocked = lock.unlocked;
        return !(unlocked && typeof unlocked.has === "function" && unlocked.has(f.id));
      }
    } catch (_) {}
    return false;
  }

  function configuredThreads() {
    try {
      if (window.__lambDownloadThreads && typeof window.__lambDownloadThreads.get === "function") {
        var live = Math.round(Number(window.__lambDownloadThreads.get()));
        if (Number.isFinite(live)) return Math.min(MAX_THREADS, Math.max(0, live));
      }
    } catch (_) {}
    try {
      var raw = localStorage.getItem("lamb_download_threads_v1");
      var n = Math.round(Number(raw == null ? 0 : raw));
      if (Number.isFinite(n)) return Math.min(MAX_THREADS, Math.max(0, n));
    } catch (_) {}
    return 0;
  }

  function threadsFor(total) {
    try {
      const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      if (conn && conn.saveData) return 1;
    } catch (_) {}
    const mobile = (() => {
      try {
        return window.matchMedia("(max-width: 760px)").matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
      } catch (_) { return false; }
    })();
    const cores = Number(navigator.hardwareConcurrency) || 4;
    let n = mobile ? 4 : 6;
    if (cores <= 2) n = Math.min(n, 2);
    if (total < 2 * 1024 * 1024) n = 1;
    else if (total < 6 * 1024 * 1024) n = Math.min(n, mobile ? 3 : 4);
    return Math.max(1, n);
  }

  function delay(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function abortError() {
    try { return new DOMException("下载已取消", "AbortError"); } catch (_) { const e = new Error("下载已取消"); e.name = "AbortError"; return e; }
  }

  function linkAbort(outer) {
    const ctl = new AbortController();
    if (outer) {
      if (outer.aborted) ctl.abort();
      else outer.addEventListener("abort", () => ctl.abort(), { once: true });
    }
    return ctl;
  }

  function contentRangeTotal(res) {
    const cr = res.headers.get("Content-Range") || "";
    const m = /bytes\s+\d+-\d+\/(\d+|\*)/i.exec(cr);
    return m && m[1] !== "*" ? Number(m[1]) : 0;
  }

  async function readBodyBytes(res, expected, onBytes, signal) {
    if (!res.body || typeof res.body.getReader !== "function") {
      const buf = new Uint8Array(await res.arrayBuffer());
      if (onBytes) onBytes(buf.length);
      return buf;
    }
    const reader = res.body.getReader();
    const chunks = [];
    let got = 0;
    try {
      while (true) {
        if (signal && signal.aborted) throw abortError();
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        got += value.length;
        if (onBytes) onBytes(got);
        if (expected && got > expected) {
          try { reader.cancel(); } catch (_) {}
          throw new Error("下载数据超出预期长度");
        }
      }
    } catch (err) {
      try { reader.cancel(); } catch (_) {}
      throw err;
    }
    if (expected && got !== expected) throw new Error(`下载不完整（${got}/${expected}）`);
    const out = new Uint8Array(got);
    let off = 0;
    for (const c of chunks) { out.set(c, off); off += c.length; }
    return out;
  }

  async function fetchRangeOnce(url, start, end, expectedTotal, onBytes, outerSignal) {
    const ctl = linkAbort(outerSignal);
    const timer = setTimeout(() => ctl.abort(), 15000);
    try {
      const res = await fetch(url, {
        headers: { Range: `bytes=${start}-${end}` },
        signal: ctl.signal,
        cache: "default",
      });
      clearTimeout(timer);
      if (res.status !== 206) {
        try { if (res.body) await res.body.cancel(); } catch (_) {}
        const err = new Error(res.status === 200 ? "服务器不支持 Range" : `HTTP ${res.status}`);
        err.noRange = res.status === 200;
        throw err;
      }
      const ce = String(res.headers.get("Content-Encoding") || "").toLowerCase();
      if (ce && ce !== "identity") {
        try { await res.body.cancel(); } catch (_) {}
        const err = new Error("分段响应被压缩，无法按字节合并");
        err.noRange = true;
        throw err;
      }
      const total = contentRangeTotal(res);
      if (expectedTotal && total && total !== expectedTotal) throw new Error("文件大小不一致");
      return await readBodyBytes(res, end - start + 1, onBytes, ctl.signal);
    } catch (err) {
      clearTimeout(timer);
      if (outerSignal && outerSignal.aborted) throw abortError();
      if (err && err.name === "AbortError") {
        const e = new Error("下载超时");
        e.timeout = true;
        throw e;
      }
      throw err;
    }
  }

  async function fetchRangeChunk(url, start, end, expectedTotal, onBytes, outerSignal) {
    let lastErr = null;
    for (let attempt = 0; attempt < MAX_RETRY; attempt++) {
      if (outerSignal && outerSignal.aborted) throw abortError();
      try {
        return await fetchRangeOnce(url, start, end, expectedTotal, (got) => onBytes(got), outerSignal);
      } catch (err) {
        lastErr = err;
        if (err && (err.noRange || err.name === "AbortError")) throw err;
        onBytes(0);
        if (attempt < MAX_RETRY - 1) await delay(250 * (attempt + 1));
      }
    }
    throw lastErr || new Error("分块下载失败");
  }

  async function fetchPartOnce(url, onBytes, outerSignal) {
    const ctl = linkAbort(outerSignal);
    const timer = setTimeout(() => ctl.abort(), 15000);
    try {
      const res = await fetch(url, { signal: ctl.signal, cache: "default" });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await readBodyBytes(res, 0, onBytes, ctl.signal);
    } catch (err) {
      clearTimeout(timer);
      if (outerSignal && outerSignal.aborted) throw abortError();
      if (err && err.name === "AbortError") {
        const e = new Error("下载超时");
        e.timeout = true;
        throw e;
      }
      throw err;
    }
  }

  async function fetchPartChunk(url, onBytes, outerSignal) {
    let lastErr = null;
    for (let attempt = 0; attempt < MAX_RETRY; attempt++) {
      if (outerSignal && outerSignal.aborted) throw abortError();
      try {
        return await fetchPartOnce(url, (got) => onBytes(got), outerSignal);
      } catch (err) {
        lastErr = err;
        if (err && err.name === "AbortError") throw err;
        onBytes(0);
        if (attempt < MAX_RETRY - 1) await delay(250 * (attempt + 1));
      }
    }
    throw lastErr || new Error("分片下载失败");
  }

  async function pool(total, limit, worker, signal) {
    let next = 0;
    const n = Math.min(Math.max(1, limit), Math.max(1, total));
    const runners = [];
    for (let w = 0; w < n; w++) {
      runners.push((async () => {
        while (true) {
          if (signal && signal.aborted) throw abortError();
          const i = next++;
          if (i >= total) return;
          await worker(i);
        }
      })());
    }
    try {
      await Promise.all(runners);
    } catch (err) {
      if (signal && !signal.aborted) {
        try { signal.abort(); } catch (_) {}
      }
      throw err;
    }
  }

  function mergeChunks(chunks, total) {
    let sum = 0;
    for (const c of chunks) sum += c ? c.length : 0;
    if (total && sum !== total) throw new Error(`合并失败（${sum}/${total}）`);
    const out = new Uint8Array(sum);
    let off = 0;
    for (const c of chunks) {
      if (!c || !c.length) continue;
      out.set(c, off);
      off += c.length;
    }
    return out;
  }

  async function maybeGunzip(bytes, f) {
    if (!f || f.encoding !== "gzip") return bytes;
    if (typeof DecompressionStream === "undefined") return null;
    // 不用 Blob.stream()：upload-opt.js 为了跳过上传压缩改写过它
    const source = new ReadableStream({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
    const stream = source.pipeThrough(new DecompressionStream("gzip"));
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }

  function makeBlob(bytes, f) {
    const type = (f && f.type) || "application/octet-stream";
    return new Blob([bytes], { type });
  }

  async function downloadStored(f, opts) {
    const total = Number(f.packedSize) || Number(f.size) || 0;
    if (!(total > 0)) throw new Error("缺少文件大小");
    const configured = configuredThreads();
    if (!configured && total < 1024 * 1024) return null; // 自动模式下小文件直接走原来的接口
    const threads = configured || threadsFor(total);
    const url = rawStoredUrl(f);
    if (threads <= 1) return null;

    // 自动模式固定 2MB 分块；手动线程数时按线程数切块，确保 128 线程也能真正拆出最多 128 块
    const chunkSize = configured ? Math.max(MIN_CHUNK_SIZE, Math.ceil(total / threads)) : CHUNK_SIZE;
    const count = Math.ceil(total / chunkSize);
    const loaded = new Array(count).fill(0);
    const parts = new Array(count);
    const outer = new AbortController();
    let lastTick = 0;
    const report = (force) => {
      const now = Date.now();
      if (!force && now - lastTick < 80) return;
      lastTick = now;
      let sum = 0;
      for (const v of loaded) sum += v;
      if (opts && opts.onProgress) opts.onProgress(Math.max(0, Math.min(1, sum / total)));
    };

    if (opts && opts.onMode) {
      opts.onMode({ mode: "range", threads: Math.min(threads, count), total, label: `多线程下载 · ${Math.min(threads, count)} 个连接 · 分 ${count} 块` });
    }

    await pool(count, threads, async (i) => {
      const start = i * chunkSize;
      const end = Math.min(total - 1, start + chunkSize - 1);
      const expected = end - start + 1;
      const buf = await fetchRangeChunk(url, start, end, total, (got) => {
        loaded[i] = Math.min(got, expected);
        report(false);
      }, outer.signal);
      parts[i] = buf;
      loaded[i] = expected;
      report(true);
    }, outer.signal);

    report(true);
    const merged = mergeChunks(parts, total);
    const plain = await maybeGunzip(merged, f);
    return plain ? makeBlob(plain, f) : null;
  }

  async function downloadParts(f, opts) {
    const totalParts = Number(f.parts) || 0;
    if (!Number.isInteger(totalParts) || totalParts < 1) return null;
    const total = Number(f.packedSize) || Number(f.size) || 0;
    const configured = configuredThreads();
    const threads = configured || threadsFor(total || totalParts * 1024 * 1024);
    const loaded = new Array(totalParts).fill(0);
    const chunks = new Array(totalParts);
    const outer = new AbortController();
    let lastTick = 0;
    const report = (force) => {
      const now = Date.now();
      if (!force && now - lastTick < 80) return;
      lastTick = now;
      if (!total) return;
      let sum = 0;
      for (const v of loaded) sum += v;
      if (opts && opts.onProgress) opts.onProgress(Math.max(0, Math.min(1, sum / total)));
    };

    if (opts && opts.onMode) {
      opts.onMode({ mode: "parts", threads: Math.min(threads, totalParts), total: total || 0, label: `多线程下载 · 并发拉取 ${Math.min(threads, totalParts)} 个分片` });
    }

    await pool(totalParts, threads, async (i) => {
      const buf = await fetchPartChunk(rawPartUrl(f, i), (got) => {
        loaded[i] = got;
        report(false);
      }, outer.signal);
      chunks[i] = buf;
      loaded[i] = buf.length;
      report(true);
    }, outer.signal);

    report(true);
    const merged = mergeChunks(chunks, 0);
    const plain = await maybeGunzip(merged, f);
    return plain ? makeBlob(plain, f) : null;
  }

  async function fetchBlob(f, opts) {
    window.__lambFastDL.lastError = null;
    if (!f || !window.fetch || typeof AbortController === "undefined") return null;
    if (f.encoding === "gzip" && typeof DecompressionStream === "undefined") return null;
    if (isLockedForDownload(f)) return null;
    if (configuredThreads() === 1) return null; // 用户明确选 1 线程：走原来的单线程接口
    try {
      if (f.parts) return await downloadParts(f, opts);
      if (f.stored) return await downloadStored(f, opts);
    } catch (err) {
      // 任何失败都回退到原下载接口，不打断用户下载
      window.__lambFastDL.lastError = String((err && err.stack) || err);
      return null;
    }
    return null;
  }

  /* ---------- 页面下载按钮接管（不改 app.js，失败自动回退原接口） ---------- */
  const records = new Map();
  function cacheFilesFromJson(data) {
    if (!data || typeof data !== "object") return;
    if (data.file && data.file.id) records.set(data.file.id, data.file);
    if (Array.isArray(data.files)) {
      data.files.forEach(function (f) {
        if (f && f.id) records.set(f.id, f);
      });
    }
  }

  try {
    const prevFetch = window.fetch.bind(window);
    if (!prevFetch.__lambFastDLCache) {
      const wrapped = async function (input, init) {
        const res = await prevFetch(input, init);
        try {
          const url = typeof input === "string" ? input : (input && input.url) || "";
          if (res && res.ok && (/\/api\/(?:list|upload|upload\/complete)(?:[?#]|$)/.test(url) || /data\/index\.json(?:[?#]|$)/.test(url))) {
            const data = await res.clone().json();
            cacheFilesFromJson(data);
          }
        } catch (_) {}
        return res;
      };
      wrapped.__lambFastDLCache = true;
      window.fetch = wrapped;
    }
  } catch (_) {}

  function saveBlobToDisk(blob, f) {
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objUrl;
    a.download = (f && f.name) || "download";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 15000);
  }

  function resetLink(link, oldText) {
    if (!link) return;
    link.textContent = oldText || "↓ 下载";
    link.classList.remove("downloading");
    link.removeAttribute("title");
    delete link.dataset.fastBusy;
  }

  async function fallbackDownload(record, link, oldText) {
    const url = link.href || `/api/download/${encodeURIComponent(record.id)}`;
    try {
      const res = await window.fetch(url);
      if (!res.ok || !res.body) throw new Error("HTTP " + res.status);
      const total = Number(res.headers.get("Content-Length")) || Number(record.size) || 0;
      const reader = res.body.getReader();
      const chunks = [];
      let loaded = 0;
      let lastTick = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.length;
        if (total) {
          const now = Date.now();
          if (now - lastTick > 100) {
            lastTick = now;
            link.textContent = `↓ ${Math.min(99, Math.round((loaded / total) * 100))}%`;
            link.classList.add("downloading");
          }
        }
      }
      const blob = new Blob(chunks, { type: res.headers.get("Content-Type") || "application/octet-stream" });
      saveBlobToDisk(blob, record);
      resetLink(link, oldText);
      return true;
    } catch (_) {
      resetLink(link, oldText);
      try {
        const a = document.createElement("a");
        a.href = url;
        a.download = record.name || "";
        document.body.appendChild(a);
        a.click();
        a.remove();
        return true;
      } catch (_) {
        return false;
      }
    }
  }

  document.addEventListener("click", function (e) {
    const link = e.target && e.target.closest && e.target.closest("[data-dl],[data-detail-dl]");
    if (!link) return;
    const id = link.getAttribute("data-dl") || link.getAttribute("data-detail-dl");
    if (!id) return;
    const rec = records.get(id);
    if (!rec) return; // 没缓存到记录时交给 app.js 原逻辑
    e.preventDefault();
    e.stopImmediatePropagation();
    if (link.dataset.fastBusy === "1") return;
    link.dataset.fastBusy = "1";
    const oldText = link.textContent;
    link.classList.add("downloading");
    link.textContent = "↓ 连接中…";
    (async function () {
      let blob = null;
      try {
        blob = await fetchBlob(rec, {
          onMode: function (meta) {
            if (meta && meta.label) link.title = meta.label;
          },
          onProgress: function (ratio) {
            link.textContent = `↓ ${Math.min(99, Math.round(ratio * 100))}%`;
          },
        });
      } catch (_) { blob = null; }
      if (blob) {
        saveBlobToDisk(blob, rec);
        resetLink(link, oldText);
        return;
      }
      delete link.dataset.fastBusy;
      resetLink(link, oldText);
      await fallbackDownload(rec, link, oldText);
    })();
  }, true);

  window.__lambFastDL = {
    fetchBlob,
    threadsFor,
    configuredThreads,
    records,
    supports: () => typeof DecompressionStream !== "undefined",
  };
})();
