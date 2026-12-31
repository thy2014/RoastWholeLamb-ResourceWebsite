/* 设置 → 账号（重命名用户名）+ 协议公告已读确认修正（独立模块，不改 settings.js / announcement.js）
 * 1. 在设置面板加入「账号」设置项：登录后可把账号用户名改成新名字，上传记录 / 头像 / 主页一起迁移；
 * 2. 正常查看并关闭公告直接关闭，不再弹确认；
 * 3. 只有在设置里关闭「自动弹出许可协议」时才弹出已读确认框。
 */
(function () {
  "use strict";

  var RENAME_RE = /^[\w\u4e00-\u9fa5.-]{2,20}$/;
  var ACCOUNT_HINT = "用户名支持中英文、数字、下划线、点和短横线。重命名后旧用户名立即失效，其他设备需要用新用户名重新登录。";
  var renameBusy = false;
  var confirmResolve = null;

  function $(id) { return document.getElementById(id); }

  function accountUser() {
    try { return String(localStorage.getItem("lamb_user") || "").trim(); } catch (_) { return ""; }
  }
  function accountToken() {
    try { return String(localStorage.getItem("lamb_token") || "").trim(); } catch (_) { return ""; }
  }
  function setRenameHint(text, isErr) {
    var hint = $("uiRenameHint");
    if (!hint) return;
    hint.textContent = text;
    hint.classList.toggle("err", !!isErr);
  }

  /* ---------------- 账号设置项 ---------------- */
  function syncAccountUI(resetHint) {
    var nameEl = $("uiAccountName");
    if (!nameEl) return;
    var user = accountUser();
    var logged = !!user && !!accountToken();
    nameEl.textContent = logged ? user : "未登录";
    var form = $("uiRenameForm");
    if (form) form.hidden = !logged;
    var input = $("uiRenameInput");
    var btn = $("uiRenameBtn");
    if (input) {
      input.disabled = !logged || renameBusy;
      if (!logged) input.value = "";
    }
    if (btn) {
      btn.disabled = !logged || renameBusy;
      if (!renameBusy) btn.textContent = "重命名";
    }
    if (resetHint) {
      setRenameHint(logged ? ACCOUNT_HINT : "请先登录账号，登录后才能在设置里重命名用户名。", false);
    }
  }

  function submitRename() {
    if (renameBusy) return;
    var oldName = accountUser();
    var token = accountToken();
    var input = $("uiRenameInput");
    var btn = $("uiRenameBtn");
    if (!oldName || !token) {
      setRenameHint("请先登录后再重命名账号", true);
      return;
    }
    var newName = String((input && input.value) || "").trim();
    if (!RENAME_RE.test(newName)) {
      setRenameHint("用户名需要 2-20 位，只能用中英文、数字、下划线、点、短横线", true);
      if (input) input.focus();
      return;
    }
    if (newName === oldName) {
      setRenameHint("新用户名和当前用户名一样", true);
      if (input) input.focus();
      return;
    }
    if (newName === "thy2014") {
      setRenameHint("这个用户名为管理员保留，不能使用", true);
      return;
    }
    if (newName === "已注销") {
      setRenameHint("这个用户名不可用", true);
      return;
    }
    var ok = window.confirm("确定把用户名「" + oldName + "」改为「" + newName + "」吗？\n\n重命名后旧用户名立即失效，上传的文件、头像和主页会一起迁移到新用户名名下，其他设备需要用新用户名重新登录。");
    if (!ok) return;
    renameBusy = true;
    if (btn) { btn.disabled = true; btn.textContent = "重命名中…"; }
    if (input) input.disabled = true;
    setRenameHint("正在重命名账号，请稍候…", false);
    var base = String((window.SITE_CONFIG && window.SITE_CONFIG.apiBase) || "https://roastwholelamb-resourcewebsite.netlify.app").replace(/\/+$/, "");
    fetch(base + "/api/rename", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
      body: JSON.stringify({ newUsername: newName }),
    })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          return { res: res, data: data };
        });
      })
      .then(function (r) {
        var d = r.data || {};
        if (!r.res.ok || !d.ok) throw new Error(d.error || "重命名失败（" + r.res.status + "）");
        if (!d.token || !d.user) throw new Error("后端没有返回新的登录凭证，请重新登录");
        try {
          localStorage.setItem("lamb_user", String(d.user));
          localStorage.setItem("lamb_token", String(d.token));
        } catch (_) {}
        if (input) input.value = "";
        if (btn) btn.textContent = "重命名成功";
        setRenameHint("重命名成功，正在刷新页面…", false);
        setTimeout(function () { try { location.reload(); } catch (_) {} }, 700);
      })
      .catch(function (err) {
        renameBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = "重命名"; }
        if (input) input.disabled = false;
        setRenameHint((err && err.message) || "重命名失败，请稍后再试", true);
      });
  }

  function injectAccountSection() {
    var modal = $("uiSettingsModal");
    if (!modal) return false;
    var body = modal.querySelector(".ui-settings-body");
    if (!body) return false;
    if (!$("uiAccountSec")) {
      var sec = document.createElement("section");
      sec.className = "ui-sec";
      sec.id = "uiAccountSec";
      sec.innerHTML =
        '<div class="ui-sec-title"><h3>账号</h3><span>登录后可以重命名账号用户名，上传记录、头像和主页会一起迁移</span></div>' +
        '<div class="ui-account-box">' +
          '<div class="ui-account-current">当前账号：<b id="uiAccountName">未登录</b></div>' +
          '<div class="ui-account-form" id="uiRenameForm" hidden>' +
            '<input type="text" id="uiRenameInput" class="ui-rename-input" maxlength="20" placeholder="输入新用户名（2-20 位）" autocomplete="off" spellcheck="false" />' +
            '<button type="button" class="btn btn-primary ui-rename-btn" id="uiRenameBtn">重命名</button>' +
          '</div>' +
          '<div class="ui-account-hint" id="uiRenameHint"></div>' +
        '</div>';
      body.appendChild(sec);
      var renameBtn = $("uiRenameBtn");
      var renameInput = $("uiRenameInput");
      if (renameBtn) renameBtn.addEventListener("click", submitRename);
      if (renameInput) renameInput.addEventListener("keydown", function (e) {
        if (e.key === "Enter") { e.preventDefault(); submitRename(); }
      });
      if (renameInput) renameInput.addEventListener("input", function () {
        if (!renameBusy) setRenameHint(ACCOUNT_HINT, false);
      });
    }
    syncAccountUI(true);
    if (!modal.__lambAccountWatched && window.MutationObserver) {
      modal.__lambAccountWatched = true;
      new MutationObserver(function () {
        if (!modal.hidden) syncAccountUI(true);
      }).observe(modal, { attributes: true, attributeFilter: ["hidden"] });
    }
    var openBtn = $("uiSettingsBtn");
    if (openBtn && !openBtn.__lambAccountClick) {
      openBtn.__lambAccountClick = true;
      openBtn.addEventListener("click", function () {
        setTimeout(function () { syncAccountUI(true); }, 0);
      });
    }
    return true;
  }

  /* ---------------- 关闭「自动弹出许可协议」时的已读确认 ---------------- */
  function settleDisableConfirm(ok) {
    var box = $("lambDisableConfirm");
    if (box) box.hidden = true;
    var resolve = confirmResolve;
    confirmResolve = null;
    if (resolve) resolve(!!ok);
  }

  function ensureDisableConfirm() {
    var box = $("lambDisableConfirm");
    if (box) return box;
    box = document.createElement("div");
    box.id = "lambDisableConfirm";
    box.className = "ann-disable-overlay";
    box.hidden = true;
    box.innerHTML =
      '<div class="ann-disable-card" role="dialog" aria-modal="true" aria-labelledby="lambDisableTitle">' +
        '<strong id="lambDisableTitle">关闭自动弹出前请确认</strong>' +
        '<p>请确认你已经知道并完整看过《烤全羊资源站自定义源码许可协议》的全部内容。关闭后打开网站或注册成功时不会自动弹出协议公告，仍可点顶部「公告」手动查看。</p>' +
        '<label class="ann-disable-check"><input type="checkbox" id="lambDisableCheck" /><span>我已经知道并看过协议全文</span></label>' +
        '<div class="ann-disable-actions">' +
          '<button type="button" class="btn btn-ghost" id="lambDisableCancel">取消</button>' +
          '<button type="button" class="btn btn-primary" id="lambDisableOk" disabled>确认并关闭自动弹出</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(box);
    var chk = $("lambDisableCheck");
    var okBtn = $("lambDisableOk");
    chk.addEventListener("change", function () { okBtn.disabled = !chk.checked; });
    $("lambDisableCancel").addEventListener("click", function () { settleDisableConfirm(false); });
    okBtn.addEventListener("click", function () {
      if (!chk.checked) return;
      settleDisableConfirm(true);
    });
    box.addEventListener("click", function (e) {
      if (e.target === box) settleDisableConfirm(false);
    });
    return box;
  }

  function confirmDisableAuto() {
    return new Promise(function (resolve) {
      var box = ensureDisableConfirm();
      if (confirmResolve) {
        var prev = confirmResolve;
        confirmResolve = null;
        prev(false);
      }
      confirmResolve = resolve;
      var chk = $("lambDisableCheck");
      var okBtn = $("lambDisableOk");
      if (chk) chk.checked = false;
      if (okBtn) okBtn.disabled = true;
      box.hidden = false;
      if (chk) setTimeout(function () { try { chk.focus(); } catch (_) {} }, 30);
    });
  }

  /* settings.js 原本的 change 监听是原生 confirm；用克隆节点去掉旧监听后接管 */
  function patchAgreementSwitch() {
    var old = $("uiAgreementSwitch");
    if (!old || old.getAttribute("data-lamb-confirm-patch") === "1") return;
    var sw = old.cloneNode(true);
    old.parentNode.replaceChild(sw, old);
    sw.setAttribute("data-lamb-confirm-patch", "1");
    var busy = false;
    sw.addEventListener("change", function () {
      if (sw.checked) {
        busy = false;
        sw.disabled = false;
        if (window.__lambSettings && typeof window.__lambSettings.set === "function") {
          window.__lambSettings.set({ agreementPopup: true });
        }
        return;
      }
      if (busy) { sw.checked = true; return; }
      busy = true;
      sw.disabled = true;
      confirmDisableAuto().then(function (ok) {
        busy = false;
        sw.disabled = false;
        if (!ok) { sw.checked = true; return; }
        try { localStorage.setItem("lamb_agreement_ack_v1", "2.3"); } catch (_) {}
        if (window.__lambSettings && typeof window.__lambSettings.set === "function") {
          window.__lambSettings.set({ agreementPopup: false });
        }
      });
    });
  }

  /* ---------------- 正常查看 / 关闭公告不弹确认（捕获阶段直接关闭） ---------------- */
  function bindAnnouncementCloseBypass() {
    document.addEventListener("click", function (e) {
      var modal = $("annModal");
      if (!modal || modal.hidden) return;
      var t = e.target;
      if (!t || !t.closest || !t.closest("[data-ann-close]")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      modal.hidden = true;
      var oldBox = $("annConfirm");
      if (oldBox) oldBox.hidden = true;
    }, true);
    window.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      var dc = $("lambDisableConfirm");
      if (dc && !dc.hidden) {
        e.preventDefault();
        e.stopImmediatePropagation();
        settleDisableConfirm(false);
        return;
      }
      var modal = $("annModal");
      if (!modal || modal.hidden) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      modal.hidden = true;
    }, true);
  }

  function boot() {
    bindAnnouncementCloseBypass();
    if (!injectAccountSection()) {
      var tries = 0;
      var timer = setInterval(function () {
        if (injectAccountSection() || ++tries > 40) clearInterval(timer);
      }, 100);
    }
    patchAgreementSwitch();
    if (!$("uiAgreementSwitch")) {
      var tries2 = 0;
      var timer2 = setInterval(function () {
        patchAgreementSwitch();
        if ($("uiAgreementSwitch") || ++tries2 > 40) clearInterval(timer2);
      }, 100);
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
  else boot();
})();
