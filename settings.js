/**
 * 烤全羊资源站 · 界面设置（配色 / 画质 / 动态效果）
 * 纯前端，设置保存在本机 localStorage；不依赖后端。
 * 对外暴露 window.__lambSettings，供 app.js 的粒子背景读取画质与动态开关。
 */
(function () {
  // app.js 自带的粒子循环直接退出，由这里统一接管：这样画质和「动态效果」开关才能真正控制粒子数量和帧率
  try {
    if (!HTMLCanvasElement.prototype.__lambCtxPatched) {
      var origGetContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type) {
        if (this && this.id === "embers") return null;
        return origGetContext.apply(this, arguments);
      };
      HTMLCanvasElement.prototype.__lambCtxPatched = true;
    }
  } catch (_) {}

  var KEY = "lamb_ui_settings_v1";
  var root = document.documentElement;

  var PRESETS = [
    { id: "ember", name: "炭火橙", accent: "#ff7a33", accent2: "#ffb347", bg: "#14100d" },
    { id: "violet", name: "霓虹紫", accent: "#a78bfa", accent2: "#f0abfc", bg: "#120d1e" },
    { id: "cyan", name: "极光青", accent: "#22d3ee", accent2: "#7dd3fc", bg: "#07141a" },
    { id: "pink", name: "樱花粉", accent: "#f472b6", accent2: "#fbcfe8", bg: "#1a0e15" },
    { id: "forest", name: "森野绿", accent: "#4ade80", accent2: "#bef264", bg: "#0b1510" },
    { id: "ocean", name: "深海蓝", accent: "#60a5fa", accent2: "#93c5fd", bg: "#0a1020" },
    { id: "cream", name: "奶油白", accent: "#e8590c", accent2: "#f08c00", bg: "#f6f1e8" },
  ];

  var QUALITIES = [
    { id: "low", name: "流畅", hint: "更省电，弱设备推荐" },
    { id: "medium", name: "均衡", hint: "画质与性能平衡" },
    { id: "high", name: "极致", hint: "最高细节与粒子" },
  ];

  function prefersReduced() {
    try { return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); }
    catch (_) { return false; }
  }

  function normalizeHex(v, fallback) {
    var s = String(v == null ? "" : v).trim().toLowerCase();
    if (/^#[0-9a-f]{3}$/.test(s)) {
      s = "#" + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
    }
    if (/^#[0-9a-f]{6}$/.test(s)) return s;
    return fallback;
  }

  function hexToRgb(h) {
    var s = normalizeHex(h, "#000000");
    return [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
  }

  function rgbStr(c) { return c[0] + ", " + c[1] + ", " + c[2]; }
  function hexOf(c) {
    return "#" + c.map(function (x) {
      var v = Math.max(0, Math.min(255, Math.round(x)));
      return (v < 16 ? "0" : "") + v.toString(16);
    }).join("");
  }

  function mix(a, b, t) {
    return [
      Math.round(a[0] + (b[0] - a[0]) * t),
      Math.round(a[1] + (b[1] - a[1]) * t),
      Math.round(a[2] + (b[2] - a[2]) * t),
    ];
  }

  function luminance(rgb) {
    var c = rgb.map(function (v) {
      var x = v / 255;
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }

  function contrast(a, b) {
    var l1 = luminance(a), l2 = luminance(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function defaultState() {
    return {
      accent: PRESETS[0].accent,
      accent2: PRESETS[0].accent2,
      bg: PRESETS[0].bg,
      quality: "high",
      motion: !prefersReduced(),
      agreementPopup: true,
    };
  }

  function load() {
    var base = defaultState();
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return base;
      var data = JSON.parse(raw);
      if (!data || typeof data !== "object") return base;
      return {
        accent: normalizeHex(data.accent, base.accent),
        accent2: normalizeHex(data.accent2, base.accent2),
        bg: normalizeHex(data.bg, base.bg),
        quality: data.quality === "low" || data.quality === "medium" || data.quality === "high" ? data.quality : base.quality,
        motion: typeof data.motion === "boolean" ? data.motion : base.motion,
        agreementPopup: typeof data.agreementPopup === "boolean" ? data.agreementPopup : base.agreementPopup,
      };
    } catch (_) {
      return base;
    }
  }

  var state = load();
  var saveTimer = 0;
  var modal = null;
  var btn = null;

  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (_) {}
    }, 60);
  }

  function applyPalette() {
    var bg = hexToRgb(state.bg);
    var accent = hexToRgb(state.accent);
    var accent2 = hexToRgb(state.accent2);
    var dark = luminance(bg) < 0.42;
    var white = [255, 255, 255];

    var surface, surface2, surface3, line, lineSoft, text, muted;
    if (dark) {
      surface = mix(bg, white, 0.055);
      surface2 = mix(bg, white, 0.10);
      surface3 = mix(bg, white, 0.155);
      line = mix(bg, white, 0.25);
      lineSoft = mix(bg, white, 0.17);
      text = mix(bg, [255, 247, 236], 0.90);
      muted = mix(bg, [255, 247, 236], 0.56);
    } else {
      surface = mix(bg, white, 0.58);
      surface2 = mix(bg, white, 0.82);
      surface3 = mix(bg, white, 0.94);
      line = mix(bg, [20, 16, 12], 0.22);
      lineSoft = mix(bg, [20, 16, 12], 0.13);
      text = mix(bg, [20, 16, 12], 0.90);
      muted = mix(bg, [20, 16, 12], 0.52);
    }

    var onAccent = contrast(mix(accent, accent2, .5), [255, 255, 255]) >= contrast(mix(accent, accent2, .5), [26, 16, 9])
      ? "#ffffff" : "#1a1009";

    var vars = {
      "--bg": hexOf(bg),
      "--bg-rgb": rgbStr(bg),
      "--surface": hexOf(surface),
      "--surface-2": hexOf(surface2),
      "--surface-3": hexOf(surface3),
      "--line": hexOf(line),
      "--line-soft": hexOf(lineSoft),
      "--text": hexOf(text),
      "--muted": hexOf(muted),
      "--accent": hexOf(accent),
      "--accent-rgb": rgbStr(accent),
      "--accent-2": hexOf(accent2),
      "--accent2-rgb": rgbStr(accent2),
      "--on-accent": onAccent,
      "--shadow": dark ? "0 10px 30px rgba(0, 0, 0, .35)" : "0 12px 32px rgba(45, 34, 22, .16)",
    };
    Object.keys(vars).forEach(function (k) { root.style.setProperty(k, vars[k]); });
    root.style.colorScheme = dark ? "dark" : "light";
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", hexOf(bg));
  }

  function applyAttrs() {
    root.dataset.quality = state.quality;
    root.dataset.motion = state.motion ? "on" : "off";
  }

  function currentPreset() {
    for (var i = 0; i < PRESETS.length; i++) {
      var p = PRESETS[i];
      if (p.accent === state.accent && p.accent2 === state.accent2 && p.bg === state.bg) return p.id;
    }
    return "custom";
  }

  function emit() {
    try {
      window.dispatchEvent(new CustomEvent("lamb:settings", { detail: getState() }));
    } catch (_) {}
  }

  function getState() {
    return { accent: state.accent, accent2: state.accent2, bg: state.bg, quality: state.quality, motion: state.motion, agreementPopup: state.agreementPopup !== false };
  }

  function apply(persistNow) {
    applyPalette();
    applyAttrs();
    emit();
    if (persistNow !== false) persist();
    syncUI();
  }

  function setState(patch, opts) {
    if (!patch || typeof patch !== "object") return;
    if (patch.accent != null) state.accent = normalizeHex(patch.accent, state.accent);
    if (patch.accent2 != null) state.accent2 = normalizeHex(patch.accent2, state.accent2);
    if (patch.bg != null) state.bg = normalizeHex(patch.bg, state.bg);
    if (patch.quality === "low" || patch.quality === "medium" || patch.quality === "high") state.quality = patch.quality;
    if (typeof patch.motion === "boolean") state.motion = patch.motion;
    if (typeof patch.agreementPopup === "boolean") state.agreementPopup = patch.agreementPopup;
    apply(!(opts && opts.lazy));
  }

  function resetState() {
    state = defaultState();
    apply(true);
  }

  /* ---------------- 炭火粒子背景（由设置统一控制） ---------------- */
  var QUALITY = {
    low: { count: 14, dpr: 1, fps: 30, scale: .8, opacity: .5 },
    medium: { count: 30, dpr: 1.5, fps: 45, scale: .92, opacity: .72 },
    high: { count: 52, dpr: 2, fps: 0, scale: 1, opacity: .9 },
  };
  var fxCanvas = null, fxCtx = null, fxParts = [];
  var fxW = 0, fxH = 0, fxDpr = 1, fxRaf = 0, fxRunning = false, fxLast = 0;
  var fxQuality = "", fxHue = 20;

  function hueOfHex(hex) {
    var rgb = hexToRgb(hex);
    var r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max === min) return 20;
    var d = max - min, h = 0;
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
    return (h + 360) % 360;
  }

  function fxResize() {
    if (!fxCanvas || !fxCtx) return;
    var cfg = QUALITY[fxQuality || "high"];
    fxDpr = Math.min(window.devicePixelRatio || 1, cfg.dpr);
    fxW = window.innerWidth;
    fxH = window.innerHeight;
    fxCanvas.width = Math.round(fxW * fxDpr);
    fxCanvas.height = Math.round(fxH * fxDpr);
    fxCtx.setTransform(fxDpr, 0, 0, fxDpr, 0, 0);
  }

  function fxMake(initial) {
    var cfg = QUALITY[fxQuality || "high"];
    return {
      x: Math.random() * fxW,
      y: initial ? Math.random() * fxH : fxH + 12,
      r: (0.7 + Math.random() * 1.9) * cfg.scale,
      vy: 0.18 + Math.random() * 0.42,
      vx: (Math.random() - 0.5) * 0.28,
      wob: Math.random() * Math.PI * 2,
      wobS: 0.004 + Math.random() * 0.01,
      a: 0.25 + Math.random() * 0.5,
      hueOff: -8 + Math.random() * 26,
    };
  }

  function fxSyncParts() {
    if (!fxW || !fxH) return;
    var target = QUALITY[fxQuality || "high"].count;
    while (fxParts.length < target) fxParts.push(fxMake(true));
    if (fxParts.length > target) fxParts.length = target;
  }

  function fxFrame(ts) {
    if (!fxRunning) return;
    fxRaf = requestAnimationFrame(fxFrame);
    if (document.hidden) return;
    var cfg = QUALITY[fxQuality || "high"];
    if (cfg.fps) {
      var step = 1000 / cfg.fps;
      if (fxLast && ts - fxLast < step - 1) return;
      fxLast = ts || 0;
    }
    fxCtx.clearRect(0, 0, fxW, fxH);
    fxCtx.globalCompositeOperation = "lighter";
    for (var i = 0; i < fxParts.length; i++) {
      var p = fxParts[i];
      p.wob += p.wobS;
      p.y -= p.vy;
      p.x += p.vx + Math.sin(p.wob) * 0.35;
      if (p.y < -20 || p.x < -30 || p.x > fxW + 30) {
        fxParts[i] = fxMake(false);
        continue;
      }
      var fade = Math.min(1, p.y / (fxH * 0.25)) * Math.min(1, (fxH - p.y) / (fxH * 0.2) + 0.15);
      var alpha = p.a * Math.max(0, Math.min(1, fade)) * (0.75 + 0.25 * Math.sin(p.wob * 3));
      var g = fxCtx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 5);
      var ph = fxHue + (p.hueOff || 0);
      g.addColorStop(0, "hsla(" + ph + ", 96%, 68%, " + alpha + ")");
      g.addColorStop(0.35, "hsla(" + ph + ", 96%, 55%, " + (alpha * 0.45) + ")");
      g.addColorStop(1, "hsla(" + ph + ", 96%, 50%, 0)");
      fxCtx.fillStyle = g;
      fxCtx.beginPath();
      fxCtx.arc(p.x, p.y, p.r * 5, 0, Math.PI * 2);
      fxCtx.fill();
    }
    fxCtx.globalCompositeOperation = "source-over";
  }

  function fxStop() {
    fxRunning = false;
    if (fxRaf) cancelAnimationFrame(fxRaf);
    fxRaf = 0;
    fxLast = 0;
  }

  function fxStart() {
    if (fxRunning) return;
    fxRunning = true;
    fxLast = 0;
    fxRaf = requestAnimationFrame(fxFrame);
  }

  function fxApply() {
    if (!fxCanvas) return;
    var cfg = QUALITY[state.quality];
    var changed = state.quality !== fxQuality;
    fxQuality = state.quality;
    fxHue = hueOfHex(state.accent);
    fxCanvas.style.display = state.motion ? "" : "none";
    fxCanvas.style.opacity = String(cfg.opacity);
    if (changed) fxResize();
    if (state.motion) {
      if (changed || !fxParts.length) fxSyncParts();
      fxStart();
    } else {
      fxStop();
      fxParts.length = 0;
    }
  }

  function initFxCanvas() {
    if (document.getElementById("embersFx")) return;
    fxCanvas = document.createElement("canvas");
    fxCanvas.id = "embersFx";
    fxCanvas.setAttribute("aria-hidden", "true");
    document.body.prepend(fxCanvas);
    fxCtx = fxCanvas.getContext("2d");
    if (!fxCtx) { fxCanvas = null; return; }
    fxQuality = state.quality;
    fxResize();
    window.addEventListener("resize", fxResize);
    window.addEventListener("lamb:settings", fxApply);
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) {
        if (fxRaf) cancelAnimationFrame(fxRaf);
        fxRaf = 0;
      } else if (state.motion) {
        fxRunning = false;
        fxStart();
      }
    });
    fxApply();
  }

  /* ---------------- 设置面板 ---------------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function buildUI() {
    if (document.getElementById("uiSettingsBtn")) return;
    var actions = document.querySelector(".topbar-actions");
    if (!actions) return;

    btn = document.createElement("button");
    btn.id = "uiSettingsBtn";
    btn.type = "button";
    btn.className = "icon-btn settings-btn";
    btn.title = "界面设置：配色 / 画质 / 动态效果";
    btn.setAttribute("aria-label", "界面设置");
    btn.setAttribute("aria-haspopup", "dialog");
    btn.setAttribute("aria-expanded", "false");
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>';
    actions.insertBefore(btn, actions.firstChild);

    var wrap = document.createElement("div");
    wrap.id = "uiSettingsModal";
    wrap.className = "ui-settings-modal";
    wrap.hidden = true;
    wrap.innerHTML =
      '<div class="ui-settings-backdrop" data-ui-close="1"></div>' +
      '<div class="ui-settings-card" role="dialog" aria-modal="true" aria-labelledby="uiSettingsTitle">' +
        '<div class="ui-settings-head">' +
          '<div><h2 id="uiSettingsTitle">界面设置</h2><p>配色、画质、动态效果和协议提示会自动保存在这台设备上</p></div>' +
          '<button type="button" class="ui-settings-close" data-ui-close="1" aria-label="关闭">×</button>' +
        '</div>' +
        '<div class="ui-settings-body">' +
          '<section class="ui-sec">' +
            '<div class="ui-sec-title"><h3>配色方案</h3><span>选一个预设，或者在下面自由调色</span></div>' +
            '<div class="ui-presets" id="uiPresets">' +
              PRESETS.map(function (p) {
                return '<button type="button" class="ui-preset" data-preset="' + esc(p.id) + '" aria-pressed="false">' +
                  '<span class="ui-preset-swatch" style="--p-a:' + esc(p.accent) + ';--p-b:' + esc(p.accent2) + ';--p-bg:' + esc(p.bg) + '"></span>' +
                  '<span class="ui-preset-name">' + esc(p.name) + '</span>' +
                '</button>';
              }).join("") +
            '</div>' +
            '<div class="ui-colors">' +
              '<label class="ui-color"><span>主色</span><input type="color" id="uiAccent" aria-label="主色"><code id="uiAccentHex"></code></label>' +
              '<label class="ui-color"><span>点缀色</span><input type="color" id="uiAccent2" aria-label="点缀色"><code id="uiAccent2Hex"></code></label>' +
              '<label class="ui-color"><span>背景色</span><input type="color" id="uiBg" aria-label="背景色"><code id="uiBgHex"></code></label>' +
            '</div>' +
          '</section>' +
          '<section class="ui-sec">' +
            '<div class="ui-sec-title"><h3>画质</h3><span>影响粒子数量、清晰度与模糊特效</span></div>' +
            '<div class="ui-seg" id="uiQuality">' +
              QUALITIES.map(function (q) {
                return '<button type="button" class="ui-seg-btn" data-quality="' + q.id + '" aria-pressed="false"><b>' + q.name + '</b><em>' + q.hint + '</em></button>';
              }).join("") +
            '</div>' +
          '</section>' +
          '<section class="ui-sec">' +
            '<div class="ui-sec-title"><h3>动态效果</h3><span>炭火粒子、流光描边、弹窗和悬浮动画</span></div>' +
            '<label class="ui-switch-row">' +
              '<span class="ui-switch-text"><b>开启动态效果</b><em>关闭后页面会变成安静的静态界面，更省电</em></span>' +
              '<input type="checkbox" id="uiMotionSwitch">' +
              '<span class="ui-switch" aria-hidden="true"></span>' +
            '</label>' +
          '</section>' +
          '<section class="ui-sec">' +
            '<div class="ui-sec-title"><h3>许可协议提示</h3><span>打开网站或进入注册时会自动弹出置顶的许可协议</span></div>' +
            '<label class="ui-switch-row">' +
              '<span class="ui-switch-text"><b>自动弹出许可协议</b><em>关闭前需要确认你已经知道并看过协议全文</em></span>' +
              '<input type="checkbox" id="uiAgreementSwitch">' +
              '<span class="ui-switch" aria-hidden="true"></span>' +
            '</label>' +
          '</section>' +
        '</div>' +
        '<div class="ui-settings-foot">' +
          '<button type="button" class="btn btn-ghost" id="uiReset">恢复默认</button>' +
          '<button type="button" class="ui-done-btn" id="uiDone">完成</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrap);
    modal = wrap;

    btn.addEventListener("click", open);
    wrap.addEventListener("click", function (e) {
      if (e.target && e.target.closest && e.target.closest("[data-ui-close]")) close();
    });

    var presetsEl = document.getElementById("uiPresets");
    presetsEl.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-preset]");
      if (!b) return;
      var p = null;
      for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === b.getAttribute("data-preset")) p = PRESETS[i];
      if (!p) return;
      setState({ accent: p.accent, accent2: p.accent2, bg: p.bg });
    });

    ["uiAccent", "uiAccent2", "uiBg"].forEach(function (id) {
      var input = document.getElementById(id);
      if (!input) return;
      input.addEventListener("input", function () {
        var patch = {};
        if (id === "uiAccent") patch.accent = input.value;
        else if (id === "uiAccent2") patch.accent2 = input.value;
        else patch.bg = input.value;
        setState(patch, { lazy: true });
      });
      input.addEventListener("change", function () { persist(); });
    });

    document.getElementById("uiQuality").addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-quality]");
      if (!b) return;
      setState({ quality: b.getAttribute("data-quality") });
    });

    document.getElementById("uiMotionSwitch").addEventListener("change", function (e) {
      setState({ motion: !!e.target.checked });
    });

    document.getElementById("uiAgreementSwitch").addEventListener("change", function (e) {
      if (!e.target.checked) {
        var ok = window.confirm("关闭自动弹出前，请确认：你已经知道并看过《烤全羊资源站自定义源码许可协议》的全部内容。\n\n点击“确定”表示确认并关闭自动弹出；点击“取消”保持开启。");
        if (!ok) { e.target.checked = true; return; }
        try { localStorage.setItem("lamb_agreement_ack_v1", "2.3"); } catch (_) {}
      }
      setState({ agreementPopup: !!e.target.checked });
    });

    document.getElementById("uiReset").addEventListener("click", function () {
      resetState();
      var r = document.getElementById("uiReset");
      if (r) {
        var old = r.textContent;
        r.textContent = "已恢复默认";
        setTimeout(function () { if (r) r.textContent = old; }, 1200);
      }
    });

    document.getElementById("uiDone").addEventListener("click", close);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && modal && !modal.hidden) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    }, true);

    syncUI();
  }

  function open() {
    if (!modal) buildUI();
    if (!modal) return;
    syncUI();
    modal.hidden = false;
    if (btn) btn.setAttribute("aria-expanded", "true");
    var done = document.getElementById("uiDone");
    if (done) setTimeout(function () { try { done.focus(); } catch (_) {} }, 30);
  }

  function close() {
    if (modal) modal.hidden = true;
    if (btn) {
      btn.setAttribute("aria-expanded", "false");
      try { btn.focus(); } catch (_) {}
    }
  }

  function syncUI() {
    if (!modal) return;
    var preset = currentPreset();
    modal.querySelectorAll("[data-preset]").forEach(function (b) {
      var on = b.getAttribute("data-preset") === preset;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    var map = { uiAccent: ["accent", "uiAccentHex"], uiAccent2: ["accent2", "uiAccent2Hex"], uiBg: ["bg", "uiBgHex"] };
    Object.keys(map).forEach(function (id) {
      var input = document.getElementById(id);
      var code = document.getElementById(map[id][1]);
      if (input && document.activeElement !== input) input.value = state[map[id][0]];
      if (code) code.textContent = state[map[id][0]].toUpperCase();
    });
    modal.querySelectorAll("[data-quality]").forEach(function (b) {
      var on = b.getAttribute("data-quality") === state.quality;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    var sw = document.getElementById("uiMotionSwitch");
    if (sw) sw.checked = !!state.motion;
    var ag = document.getElementById("uiAgreementSwitch");
    if (ag) ag.checked = state.agreementPopup !== false;
  }

  // 首次加载立刻套用设置，避免页面先闪一下默认配色
  applyPalette();
  applyAttrs();

  window.__lambSettings = {
    get: getState,
    set: function (patch) { setState(patch); },
    reset: resetState,
    open: open,
    close: close,
    fx: function () { return { quality: state.quality, motion: state.motion }; },
    presets: PRESETS,
  };

  function boot() {
    initFxCanvas();
    buildUI();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
  else boot();
})();
