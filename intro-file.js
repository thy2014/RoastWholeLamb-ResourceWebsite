/* 简介 / 介绍隐藏文件版（纯前端，不改后端）
 *
 * 上传文件时如果填了简介或介绍，就在主文件上传成功后，再传一个隐藏文件：
 *   {key:文件名,me:发布者名,time:发布时时间戳}
 * 文件内容是 Markdown；简介放在开头的 frontmatter 里：
 *   ---
 *   summary: 一句话简介
 *   ---
 *   Markdown 介绍...
 *
 * 列表接口里把这类隐藏文件拆出来，按 上传者 + 时间（兜底用文件名）挂回原文件；
 * 卡片显示简介，点开卡片时读取隐藏文件里的 Markdown 作为介绍。
 */
(() => {
  "use strict";

  const CFG = window.SITE_CONFIG || {};
  const API_BASE = String(CFG.apiBase || "").replace(/\/+$/, "");
  const apiUrl = (p) => API_BASE + "/api" + p;
  const pristineFetch = window.__lambPristineFetch || window.fetch.bind(window);
  const INTRO_RE = /^\{key:([\s\S]*),me:([\s\S]*),time:(\d+)\}$/;
  const UPLOAD_RE = /\/api\/upload(?:\/complete)?(?:[?#]|$)/;
  const PART_RE = /\/api\/upload\/part(?:[?#]|$)/;
  const LIST_RE = /\/api\/list(?:[?#]|$)/;
  const INTRO_API_RE = /\/api\/intro\/([^/?#]+)(?:[?#]|$)/;

  const introByHiddenId = new Map(); // 隐藏文件 id -> { summary, md }
  const hiddenByOrigId = new Map();  // 原文件 id -> 隐藏文件记录
  const mdByOrigId = new Map();      // 原文件 id -> md（点击卡片时优先用）
  const hiddenRecords = new Map();   // 隐藏文件 id -> 记录
  const pendingIntroByOrig = new Map(); // 原文件 id -> 隐藏文件补传中的 Promise

  function token() {
    try { return String(localStorage.getItem("lamb_token") || "").trim(); } catch (_) { return ""; }
  }
  function currentUser() {
    try { return String(localStorage.getItem("lamb_user") || "").trim(); } catch (_) { return ""; }
  }
  function bytesToBase64(u8) {
    const chunks = [];
    const step = 0x8000;
    for (let i = 0; i < u8.length; i += step) {
      chunks.push(String.fromCharCode.apply(null, u8.subarray(i, Math.min(i + step, u8.length))));
    }
    return btoa(chunks.join(""));
  }
  function utf8ToBase64(str) {
    return bytesToBase64(new TextEncoder().encode(String(str || "")));
  }
  function clearListCache() {
    try { sessionStorage.removeItem("lamb_list_cache_v1"); } catch (_) {}
  }

  function parseIntroName(name) {
    const m = INTRO_RE.exec(String(name || "").trim());
    if (!m) return null;
    return { key: m[1], me: m[2], time: Number(m[3]) || 0 };
  }

  /* ---------------- 隐藏文件内容：frontmatter(summary) + Markdown ---------------- */

  function buildIntroContent(summary, intro) {
    const s = String(summary || "").replace(/\r?\n/g, " ").trim();
    const md = String(intro || "").replace(/\r\n?/g, "\n").trim();
    if (!s) return md + "\n";
    return "---\nsummary: " + s.replace(/\r?\n/g, " ") + "\n---\n\n" + md + "\n";
  }

  function parseIntroContent(text) {
    const raw = String(text || "").replace(/\r\n?/g, "\n");
    let summary = "";
    let md = raw;
    const fm = /^---\n([\s\S]*?)\n---\n?/.exec(raw);
    if (fm) {
      const m = /^summary:\s?(.*)$/m.exec(fm[1]);
      if (m) summary = m[1].trim();
      md = raw.slice(fm[0].length);
    }
    return { summary: summary, md: md.replace(/^\n+/, "") };
  }

  async function loadHiddenIntro(hidden) {
    if (!hidden || !hidden.id) return null;
    if (introByHiddenId.has(hidden.id)) return introByHiddenId.get(hidden.id);
    try {
      const res = await pristineFetch(apiUrl("/download/" + encodeURIComponent(hidden.id)), { cache: "no-store" });
      if (!res.ok) return null;
      const parsed = parseIntroContent(await res.text());
      introByHiddenId.set(hidden.id, parsed);
      return parsed;
    } catch (_) {
      return null;
    }
  }

  function findOriginal(files, meta) {
    if (!meta) return null;
    const me = String(meta.me || "").trim();
    const t = Number(meta.time) || 0;
    const key = String(meta.key || "");
    // 优先：上传者 + 发布时时间戳（同一毫秒几乎不会撞）
    let hit = files.find((f) => f && Number(f.time) === t && String(f.uploader || "").trim() === me);
    if (hit) return hit;
    // 兜底：上传者 + 文件名
    hit = files.find((f) => f && String(f.name || "") === key && String(f.uploader || "").trim() === me);
    if (hit) return hit;
    // 最后兜底：只按时间（用户名可能被改过）
    hit = files.find((f) => f && Number(f.time) === t);
    if (hit) return hit;
    return files.find((f) => f && String(f.name || "") === key) || null;
  }

  async function mergeList(data) {
    if (!data || !Array.isArray(data.files)) return data;
    const files = [];
    const hiddenList = [];
    data.files.forEach((f) => {
      if (!f || typeof f !== "object") return;
      const meta = parseIntroName(f.name);
      if (meta) {
        hiddenRecords.set(f.id, f);
        hiddenList.push({ record: f, meta });
      } else {
        files.push(f);
      }
    });

    // 同一条隐藏记录只认最新的一份
    const latestByOrig = new Map();
    const loaded = await Promise.all(hiddenList.map(async (item) => {
      const parsed = await loadHiddenIntro(item.record);
      if (!parsed) return null;
      const orig = findOriginal(files, item.meta);
      if (!orig) return null;
      return { orig, hidden: item.record, parsed };
    }));
    loaded.forEach((x) => {
      if (!x) return;
      const prev = latestByOrig.get(x.orig.id);
      if (!prev || Number(x.hidden.time) >= Number(prev.hidden.time)) latestByOrig.set(x.orig.id, x);
    });
    latestByOrig.forEach((x, origId) => {
      const orig = x.orig;
      if (x.parsed.summary) orig.summary = x.parsed.summary;
      if (x.parsed.md && x.parsed.md.trim()) {
        orig.intro = true;
        orig.introFileId = x.hidden.id;
        hiddenByOrigId.set(origId, x.hidden);
        mdByOrigId.set(origId, x.parsed.md);
      } else if (!x.parsed.summary) {
        // 空介绍文件：不给原文件挂介绍
      } else {
        orig.intro = false;
      }
    });

    data.files = files;
    data.ok = true;
    return data;
  }

  /* ---------------- 列表 / 详情接口拦截 ---------------- */

  const rawFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    const method = String((init && init.method) || "GET").toUpperCase();
    const isList = method === "GET" && LIST_RE.test(url);
    const introMatch = method === "GET" ? INTRO_API_RE.exec(url) : null;

    if (introMatch) {
      const id = decodeURIComponent(introMatch[1]);
      if (pendingIntroByOrig.has(id)) {
        try { await pendingIntroByOrig.get(id); } catch (_) {}
      }
      let md = mdByOrigId.get(id);
      if (md == null) {
        const hidden = hiddenByOrigId.get(id);
        if (hidden) {
          const parsed = await loadHiddenIntro(hidden);
          if (parsed && parsed.md) {
            md = parsed.md;
            mdByOrigId.set(id, md);
          }
        }
      }
      if (md != null) {
        return new Response(JSON.stringify({ ok: true, id: id, md: md }), {
          status: 200,
          statusText: "OK",
          headers: { "content-type": "application/json; charset=utf-8" },
        });
      }
      return rawFetch(input, init);
    }

    const res = await rawFetch(input, init);
    if (!isList || !res || !res.ok) return res;
    try {
      const data = await res.clone().json();
      await mergeList(data);
      return new Response(JSON.stringify(data), {
        status: res.status,
        statusText: res.statusText,
        headers: { "content-type": "application/json; charset=utf-8" },
      });
    } catch (_) {
      return res;
    }
  };

  /* ---------------- 上传成功后追加隐藏介绍文件 ---------------- */

  function makeHiddenName(file, meta) {
    const me = String((file && file.uploader) || currentUser() || "匿名").replace(/,/g, "_");
    const time = Number(file && file.time) || Date.now();
    const prefix = "{key:";
    const suffix = ",me:" + me + ",time:" + time + "}";
    const maxKey = Math.max(1, 120 - prefix.length - suffix.length);
    let key = String((file && file.name) || (meta && meta.name) || "file").replace(/[\r\n]/g, " ");
    if (key.length > maxKey) key = key.slice(0, maxKey);
    return prefix + key + suffix;
  }

  async function saveIntroHidden(file, meta) {
    if (!file || !file.id) return;
    const tok = token();
    if (!tok) return;
    const summary = String(meta.summary || "").trim();
    const intro = String(meta.intro || "").replace(/\r\n?/g, "\n").trim();
    if (!summary && !intro) return;
    const content = buildIntroContent(summary, intro);
    const name = makeHiddenName(file, meta);
    try {
      const res = await pristineFetch(apiUrl("/upload"), {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tok },
        body: JSON.stringify({
          name: name,
          category: "other",
          data: utf8ToBase64(content),
          gz: false,
          origSize: content.length,
          type: "text/markdown",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data || !data.ok || !data.file) {
        console.warn("[lambIntro] 隐藏介绍文件保存失败", data && data.error);
        return;
      }
      const hidden = data.file;
      hiddenRecords.set(hidden.id, hidden);
      hiddenByOrigId.set(file.id, hidden);
      introByHiddenId.set(hidden.id, { summary: summary, md: intro });
      if (intro) {
        mdByOrigId.set(file.id, intro);
        file.intro = true;
        file.introFileId = hidden.id;
      }
      if (summary) file.summary = summary;
      clearListCache();
      // 卡片上没出现简介就兜底刷新一次（极少数浏览器不允许改 responseText 时）
      const card = document.querySelector('#fileGrid .file-card[data-id="' + file.id + '"]');
      if (!card || (summary && !card.querySelector(".file-summary"))) scheduleListRefresh();
    } catch (err) {
      console.warn("[lambIntro] 隐藏介绍文件保存失败", err);
    }
  }

  // 兜底：如果没能改到上传响应，隐藏文件存好后就点一下刷新，让列表把简介挂上去
  let refreshTimer = 0;
  function scheduleListRefresh() {
    if (refreshTimer) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = 0;
      try { const b = document.getElementById("refreshBtn"); if (b) b.click(); } catch (_) {}
    }, 600);
  }

  // 在 open 阶段就挂 load 监听（早于 app.js 的 xhr.onload）
  const rawOpen = XMLHttpRequest.prototype.open;
  const rawSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url) {
    try {
      const u = String(url || "");
      this.__lambIntroUrl = u;
      if (UPLOAD_RE.test(u) && !PART_RE.test(u)) {
        this.addEventListener("load", () => {
          try {
            if (this.status < 200 || this.status >= 300) return;
            const data = JSON.parse(this.responseText || "{}");
            if (!data || !data.ok || !data.file || !data.file.id) return;
            const meta = this.__lambIntroMeta;
            if (!meta) return;
            const summary = String(meta.summary || "").trim();
            const intro = String(meta.intro || "");
            if (!summary && !intro.trim()) return;
            const file = data.file;
            if (summary) file.summary = summary;
            if (intro.trim()) file.intro = true;
            const p = saveIntroHidden(file, meta).finally(() => {
              if (pendingIntroByOrig.get(file.id) === p) pendingIntroByOrig.delete(file.id);
            });
            pendingIntroByOrig.set(file.id, p);
          } catch (_) {}
        });
      }
    } catch (_) {}
    return rawOpen.apply(this, arguments);
  };

  XMLHttpRequest.prototype.send = function (body) {
    try {
      const u = String(this.__lambIntroUrl || "");
      if (UPLOAD_RE.test(u) && !PART_RE.test(u) && typeof body === "string") {
        const req = JSON.parse(body);
        if (req && typeof req === "object" && (req.summary || req.intro)) {
          const meta = {
            name: req.name || "",
            summary: String(req.summary || ""),
            intro: String(req.intro || ""),
          };
          this.__lambIntroMeta = meta;
          // 让 app.js 自己解析 responseText 时也能直接拿到简介 / intro 标记
          try {
            const self = this;
            let owner = self, desc = null;
            while (owner && !desc) {
              desc = Object.getOwnPropertyDescriptor(owner, "responseText");
              owner = Object.getPrototypeOf(owner);
            }
            if (desc && typeof desc.get === "function") {
              const origGet = desc.get;
              Object.defineProperty(self, "responseText", {
                configurable: true,
                get() {
                  const t = origGet.call(self);
                  try {
                    const j = JSON.parse(t);
                    if (j && j.ok && j.file) {
                      if (meta.summary.trim()) j.file.summary = meta.summary.trim();
                      if (meta.intro.trim()) j.file.intro = true;
                    }
                    return JSON.stringify(j);
                  } catch (_) { return t; }
                },
              });
            }
          } catch (_) {}
        }
      }
    } catch (_) {}
    return rawSend.apply(this, arguments);
  };

  window.__lambIntro = {
    parseName: parseIntroName,
    clearCache: () => { introByHiddenId.clear(); mdByOrigId.clear(); hiddenByOrigId.clear(); hiddenRecords.clear(); },
  };
})();
