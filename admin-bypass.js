/* 管理员无视文件密码：不修改 lock.js / preview.js 本体，通过运行时补丁让管理员跳过密码。
 * 需要排在 lock.js 之后加载；admin.js 必须先加载（提供 window.__lambAdmin）。
 */
(function () {
  "use strict";
  const ADMIN_USER = "thy2014";
  const LS_TOKEN = "lamb_token";
  const LS_USER = "lamb_user";

  function isAdmin() {
    try {
      return String(localStorage.getItem(LS_USER) || "").trim() === ADMIN_USER && !!String(localStorage.getItem(LS_TOKEN) || "").trim();
    } catch (_) { return false; }
  }

  function patch() {
    const lock = window.__lambLock;
    if (!lock || lock.__adminBypassPatched) return;
    const origIsLocked = typeof lock.isLocked === "function" ? lock.isLocked : null;
    lock.isLocked = function (id) {
      if (isAdmin()) {
        try { if (lock.unlocked) lock.unlocked.add(id); } catch (_) {}
        return false;
      }
      return origIsLocked ? origIsLocked.call(lock, id) : false;
    };
    lock.__adminBypassPatched = true;
  }

  function markUnlocked() {
    const lock = window.__lambLock;
    if (!lock || !isAdmin() || !lock.locks || !lock.unlocked) return;
    try {
      lock.locks.forEach((_v, id) => lock.unlocked.add(id));
    } catch (_) {
      try { for (const id of lock.locks.keys()) lock.unlocked.add(id); } catch (_) {}
    }
  }

  function sync() { patch(); markUnlocked(); }

  sync();
  setInterval(sync, 200);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", sync);
  else sync();
})();
