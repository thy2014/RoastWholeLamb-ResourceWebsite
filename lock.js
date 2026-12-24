/* 文件密码（前端约定版）：
 * 文件名末尾格式：[   -key-密码,时间戳,{上传者账户名}]（兼容旧格式 [   -key-密码,时间戳]）
 * 页面显示/下载时去掉后缀，用时间戳显示上传了多久，下载前校验密码。
 * 注意：密码是明文写在文件名里的，只能防误下，不能防查看接口的人。
 */
(() => {
  "use strict";
  // 兼容旧格式 [   -key-密码,时间戳] 和新格式 [   -key-密码,时间戳,{上传者}]
  const SUFFIX_RE = /^(.*)\[\s*-key-(.+?),\s*\{?(\d+)\}?(?:,\s*\{?([^}\]]*?)\}?)?\s*\]$/;

  // 上传前自动给 pick.js 生成的密码后缀补上 {上传者账户名}
  // [   -key-密码,时间戳] -> [   -key-密码,时间戳,{账户名}]
  try {
    const OrigFile = window.File;
    if (OrigFile && !OrigFile.__lambPatched) {
      const WrappedFile = function (bits, name, opts) {
        let n = String(name || "");
        if (/\[\s*-key-[^\]]+\]\s*$/.test(n) && !/,\s*\{[^}]*\}\s*\]\s*$/.test(n)) {
          const user = (localStorage.getItem("lamb_user") || "").trim().replace(/[{}[\]]/g, "");
          if (user) n = n.replace(/\]\s*$/, `,{${user}}]`);
        }
        return new OrigFile(bits, n, opts);
      };
      WrappedFile.prototype = OrigFile.prototype;
      try { Object.setPrototypeOf(WrappedFile, OrigFile); } catch (_) {}
      WrappedFile.__lambPatched = true;
      window.File = WrappedFile;
    }
  } catch (_) {}
  const locks = new Map(); // id -> { pw, ts, clean, uploader, origName }
  const unlocked = new Set();
  let lastListFiles = [];

  function parseName(name) {
    const m = SUFFIX_RE.exec(String(name || ""));
    if (!m) return null;
    return { clean: m[1], pw: m[2], ts: Number(m[3]), user: (m[4] || "").trim() };
  }

  function registerFile(f) {
    if (!f || !f.name) return false;
    const parsed = parseName(f.name);
    if (!parsed) return false;
    const prev = locks.get(f.id) || {};
    locks.set(f.id, {
      pw: prev.pw || parsed.pw,
      ts: prev.ts || parsed.ts,
      clean: prev.clean || parsed.clean,
      user: prev.user || parsed.user || "",
      uploader: f.uploader || parsed.user || prev.uploader || "",
      origName: f.name,
    });
    if (f.id) {
      lastListFiles = lastListFiles.filter((x) => x.id !== f.id);
    }
    f.name = parsed.clean;
    f.time = parsed.ts; // 标识符只用于显示上传了多久
    return true;
  }

  function transformList(json) {
    if (!json) return json;
    let changed = false;
    if (json.file) changed = registerFile(json.file) || changed;
    if (Array.isArray(json.files)) {
      json.files.forEach((f) => { changed = registerFile(f) || changed; });
      lastListFiles = json.files.slice();
    }
    return json;
  }

  /* ---------- 拦截响应：列表 / 上传完成，去掉文件名后缀 ---------- */
  const origFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const url = typeof input === "string" ? input : (input && input.url) || "";

    // 下载前要求密码（同一标签页解锁后不再重复问）
    const dm = /\/api\/download\/([^/?#]+)/.exec(url);
    if (dm) {
      const id = decodeURIComponent(dm[1]);
      const lock = locks.get(id);
      if (lock && !unlocked.has(id)) {
        const ok = await askPassword(id, lock);
        if (!ok) {
          const err = new Error("需要密码才能下载");
          err.locked = true;
          throw err;
        }
      }
    }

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

  const xhrDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, "responseText");
  const origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__lambUrl = String(url || "");
    if (/\/api\/upload(?:\/complete)?(?:[?#]|$)/.test(this.__lambUrl) && xhrDesc && typeof xhrDesc.get === "function") {
      const xhr = this;
      Object.defineProperty(xhr, "responseText", {
        configurable: true,
        get() {
          if (xhr.__lambPatched !== undefined) return xhr.__lambPatched;
          const raw = xhrDesc.get.call(xhr);
          try {
            const data = JSON.parse(raw || "{}");
            if (data && data.ok && data.file) {
              const parsed = parseName(data.file.name);
              if (parsed) {
                registerFile(data.file);
                xhr.__lambPatched = JSON.stringify(data);
                return xhr.__lambPatched;
              }
            }
          } catch (_) {}
          return raw;
        },
      });
    }
    return origOpen.apply(this, arguments);
  };

  function cleanQueue() {
    const q = document.getElementById("uploadQueue");
    if (!q) return;
    q.querySelectorAll(".uq-name").forEach((el) => {
      const parsed = parseName(el.textContent);
      if (parsed && el.textContent !== parsed.clean) {
        el.textContent = parsed.clean;
        el.title = parsed.clean;
      }
    });
  }

  /* ---------- 密码弹窗 ---------- */
  const modal = document.createElement("div");
  modal.id = "lockModal";
  modal.className = "lock-modal";
  modal.hidden = true;
  modal.innerHTML = `
    <div class="lock-backdrop" data-lock-cancel="1"></div>
    <div class="lock-card" role="dialog" aria-modal="true" aria-labelledby="lockTitle">
      <div class="lock-head">
        <span class="lock-head-icon" aria-hidden="true">🔐</span>
        <div>
          <h3 id="lockTitle">这个文件需要密码</h3>
          <p id="lockSub" class="lock-sub"></p>
        </div>
      </div>
      <button type="button" id="lockUploader" class="lock-uploader" hidden></button>
      <input id="lockInput" class="lock-input" type="password" maxlength="64" placeholder="输入下载密码" autocomplete="off" />
      <p id="lockErr" class="lock-err" hidden></p>
      <div class="lock-foot">
        <button type="button" class="lock-btn" id="lockCancel">取消</button>
        <button type="button" class="lock-btn lock-ok" id="lockOk">确认下载</button>
      </div>
    </div>`;
  document.body.appendChild(modal);

  const lockInput = document.getElementById("lockInput");
  const lockErr = document.getElementById("lockErr");
  const lockSub = document.getElementById("lockSub");
  const lockUploader = document.getElementById("lockUploader");
  let lockResolve = null;
  let lockCurrentId = null;

  function closeLock(result) {
    modal.hidden = true;
    document.body.classList.remove("lock-open");
    const r = lockResolve;
    lockResolve = null;
    lockCurrentId = null;
    if (r) r(result);
  }

  function submitLock() {
    if (!lockCurrentId) return;
    const lock = locks.get(lockCurrentId);
    if (!lock) { closeLock(true); return; }
    if (lockInput.value === lock.pw) {
      unlocked.add(lockCurrentId);
      closeLock(true);
      return;
    }
    lockErr.hidden = false;
    lockErr.textContent = lockInput.value ? "密码不对，再试一次" : "先输入密码";
    lockInput.focus();
    lockInput.select();
  }

  function askPassword(id, lock) {
    return new Promise((resolve) => {
      lockResolve = resolve;
      lockCurrentId = id;
      lockSub.textContent = `「${lock.clean}」已设置下载密码`;
      const up = lock.uploader || lock.user || "";
      if (up) {
        lockUploader.hidden = false;
        lockUploader.dataset.profileUser = up;
        lockUploader.textContent = `👤 上传者：${up} · 点开看 TA 的主页`;
      } else {
        lockUploader.hidden = true;
        delete lockUploader.dataset.profileUser;
      }
      lockInput.value = "";
      lockErr.hidden = true;
      modal.hidden = false;
      document.body.classList.add("lock-open");
      setTimeout(() => lockInput.focus(), 40);
    });
  }

  modal.addEventListener("click", (e) => {
    if (e.target.closest("[data-lock-cancel]") || e.target.closest("#lockCancel")) {
      closeLock(false);
      return;
    }
    if (e.target.closest("#lockOk")) submitLock();
  });

  lockInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submitLock();
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeLock(false);
    }
  });

  /* ---------- 卡片显示：上传了多久 + 🔒 标记 ---------- */
  function agoText(ts) {
    const diff = Date.now() - Number(ts);
    if (!Number.isFinite(diff) || diff < 0) return "刚刚";
    const min = 60 * 1000, hour = 60 * min, day = 24 * hour;
    if (diff < min) return "刚刚";
    if (diff < hour) return Math.floor(diff / min) + " 分钟前";
    if (diff < day) return Math.floor(diff / hour) + " 小时前";
    if (diff < 30 * day) return Math.floor(diff / day) + " 天前";
    if (diff < 365 * day) return Math.floor(diff / (30 * day)) + " 个月前";
    return Math.floor(diff / (365 * day)) + " 年前";
  }

  function decorateCards() {
    const grid = document.getElementById("fileGrid") || document.getElementById("grid");
    if (!grid) return;
    grid.querySelectorAll(".file-card").forEach((card) => {
      const id = card.getAttribute("data-id");
      const lock = id && locks.get(id);
      if (!lock) return;
      const spans = card.querySelectorAll(".file-sub span");
      if (spans && spans.length >= 5) {
        const last = spans[spans.length - 1];
        const ago = agoText(lock.ts);
        if (last.textContent !== ago) {
          last.textContent = ago;
          last.title = "上传时间：" + new Date(lock.ts).toLocaleString();
        }
      }
      const nameEl = card.querySelector(".file-name");
      if (nameEl && !nameEl.querySelector(".lock-ico")) {
        const ico = document.createElement("span");
        ico.className = "lock-ico";
        ico.textContent = " 🔒";
        ico.title = "带密码，下载前需要输入";
        nameEl.appendChild(ico);
      }
    });
  }

  function startObserver() {
    const grid = document.getElementById("fileGrid") || document.getElementById("grid");
    if (grid) {
      new MutationObserver(decorateCards).observe(grid, { childList: true, subtree: true });
      decorateCards();
    }
    const q = document.getElementById("uploadQueue");
    if (q) new MutationObserver(cleanQueue).observe(q, { childList: true, subtree: true, characterData: true });
  }

  /* ---------- 自己的小提示 ---------- */
  let tipTimer = 0;
  function tip(text, isErr) {
    let el = document.getElementById("lockToast");
    if (!el) {
      el = document.createElement("div");
      el.id = "lockToast";
      el.className = "lock-toast";
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.toggle("err", !!isErr);
    el.classList.add("show");
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => el.classList.remove("show"), 2400);
  }

  async function downloadAfterUnlock(url, fname) {
    try {
      const res = await origFetch(url);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const blob = await res.blob();
      const obj = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = obj;
      a.download = fname || "download";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(obj), 15000);
    } catch (err) {
      tip("下载失败，检查一下网络", true);
    }
  }

  /* ---------- 拦住复制直链 / 下载按钮 / 未解锁兜底下载 ---------- */
  document.addEventListener("click", (e) => {
    const dlBtn = e.target.closest && e.target.closest("[data-dl],[data-detail-dl]");
    if (dlBtn) {
      const id = dlBtn.getAttribute("data-dl") || dlBtn.getAttribute("data-detail-dl");
      const lock = id && locks.get(id);
      if (lock && !unlocked.has(id)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        askPassword(id, lock).then((ok) => {
          if (ok) downloadAfterUnlock(dlBtn.getAttribute("href") || dlBtn.href, lock.clean);
        });
        return;
      }
    }
    const copy = e.target.closest && e.target.closest("[data-copy],[data-detail-copy]");
    if (copy) {
      const id = copy.getAttribute("data-copy") || copy.getAttribute("data-detail-copy");
      if (id && locks.has(id)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        tip("带密码的文件不能复制直链，直链不验证密码", true);
        return;
      }
    }
    const a = e.target.closest && e.target.closest('a[href*="/api/download/"]');
    if (a && !a.hasAttribute("data-dl") && !a.hasAttribute("data-detail-dl")) {
      const m = /\/api\/download\/([^/?#]+)/.exec(a.getAttribute("href") || "");
      const id = m && decodeURIComponent(m[1]);
      if (id && locks.has(id) && !unlocked.has(id)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        tip("先输入密码才能下载", true);
      }
    }
  }, true);

  window.__lambLock = {
    parseName,
    isLocked: (id) => locks.has(id),
    locks,
    unlocked,
    tip,
    refreshCards: decorateCards,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startObserver, { once: true });
  } else {
    startObserver();
  }
})();
