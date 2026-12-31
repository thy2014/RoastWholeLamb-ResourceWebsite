/* 注册邀请码（纯前端入口 + 后端最终校验）：注册时必须在弹窗里填写固定邀请码 */
(() => {
  "use strict";
  const INVITE_CODE = String((window.SITE_CONFIG && window.SITE_CONFIG.inviteCode) || "67679178");
  const $ = (id) => document.getElementById(id);

  function ensureField() {
    if ($("inviteField")) return;
    const form = $("authForm");
    const anchor = $("authError");
    if (!form || !anchor) return;
    const label = document.createElement("label");
    label.className = "field";
    label.id = "inviteField";
    label.hidden = true;
    label.innerHTML =
      '<span>邀请码</span>' +
      '<input id="inviteInput" name="invite" type="text" maxlength="64" placeholder="请输入邀请码" autocomplete="off" />';
    anchor.parentNode.insertBefore(label, anchor);
  }

  function isRegisterMode() {
    const modal = $("authModal");
    if (!modal || modal.hidden) return false;
    // 多语言界面下标题不再是「注册」，优先用邮箱模块维护的视图状态
    if (window.__lambAuthMode) return window.__lambAuthMode === "register";
    const title = $("authTitle");
    return Boolean(title && String(title.textContent || "").trim() === "注册");
  }

  function syncField() {
    const field = $("inviteField");
    const input = $("inviteInput");
    if (!field || !input) return;
    const reg = isRegisterMode();
    field.hidden = !reg;
    if (!reg) input.value = "";
  }

  function watchUI() {
    ensureField();
    syncField();
    const modal = $("authModal");
    const title = $("authTitle");
    if (window.MutationObserver) {
      const mo = new MutationObserver(syncField);
      if (modal) mo.observe(modal, { attributes: true, attributeFilter: ["hidden"] });
      if (title) mo.observe(title, { childList: true, characterData: true, subtree: true });
    }
    const switchBtn = $("switchMode");
    if (switchBtn) switchBtn.addEventListener("click", () => setTimeout(syncField, 0));

    // 任何按钮打开弹窗后也同步一次（兜底）
    document.addEventListener("click", () => setTimeout(syncField, 0), true);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && isRegisterMode()) setTimeout(syncField, 0);
    });
  }

  function failResponse(message, status) {
    return new Response(JSON.stringify({ ok: false, error: message }), {
      status: status || 400,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }

  // 在现有 fetch 链最外层校验邀请码；注册成功后再通知公告弹层
  const prevFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    const method = String((init && init.method) || "GET").toUpperCase();
    const isRegister = method === "POST" && /\/api\/register(?:[?#]|$)/.test(url);
    try {
      if (isRegister && init && typeof init.body === "string") {
        let payload;
        try {
          payload = JSON.parse(init.body);
        } catch (_) {
          payload = null;
        }
        if (payload && typeof payload === "object" && !payload.invite) {
          const inputEl = $("inviteInput");
          const invite = String((inputEl && inputEl.value) || "").trim();
          if (!invite) return failResponse("请输入邀请码", 400);
          if (invite !== INVITE_CODE) return failResponse("邀请码不正确", 403);
          payload.invite = invite;
          init = Object.assign({}, init, { body: JSON.stringify(payload) });
        }
      }
    } catch (_) {}
    const res = await prevFetch(input, init);
    if (isRegister) {
      try {
        if (res && res.ok) {
          const data = await res.clone().json();
          if (data && data.ok) {
            let uname = "";
            try { uname = JSON.parse((init && init.body) || "{}").username || ""; } catch (_) {}
            setTimeout(function () {
              try {
                window.dispatchEvent(new CustomEvent("lamb:registered", { detail: { user: data.user || uname } }));
              } catch (_) {}
            }, 30);
          }
        }
      } catch (_) {}
    }
    return res;
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", watchUI);
  else watchUI();
})();
