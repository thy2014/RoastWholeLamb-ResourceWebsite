/* 下载线程数设置（1～128）：独立存储，不改 settings.js；设置面板打开后自动插入控制区 */
(function () {
  "use strict";
  var KEY = "lamb_download_threads_v1";
  var MAX = 128;
  var value = 0;

  function normalize(v) {
    var n = Number(v);
    if (!isFinite(n) || n <= 0) return 0;
    n = Math.round(n);
    return Math.min(MAX, Math.max(1, n));
  }

  try {
    var raw = localStorage.getItem(KEY);
    value = normalize(raw == null ? 0 : raw);
  } catch (_) { value = 0; }

  function save() {
    try { localStorage.setItem(KEY, String(value)); } catch (_) {}
  }

  function emit() {
    try { window.dispatchEvent(new CustomEvent("lamb:downloadthreads", { detail: { value: value } })); } catch (_) {}
  }

  function setValue(n) {
    var v = normalize(n);
    value = v;
    save();
    emit();
    syncUI();
    return value;
  }

  window.__lambDownloadThreads = {
    get: function () { return value; },
    set: function (n) { return setValue(n); },
    KEY: KEY,
  };

  function el(id) { return document.getElementById(id); }

  function injectUI() {
    var modal = el("uiSettingsModal");
    var body = modal && modal.querySelector(".ui-settings-body");
    if (!body || el("uiThreadsSec")) return Boolean(body);
    var sec = document.createElement("section");
    sec.className = "ui-sec";
    sec.id = "uiThreadsSec";
    sec.innerHTML =
      '<div class="ui-sec-title"><h3>下载线程数</h3><span>多线程高速下载的并发连接数，可选 1～128</span></div>' +
      '<div class="ui-thread-box">' +
        '<div class="ui-thread-line">' +
          '<input type="range" id="uiThreadsRange" class="ui-thread-range" min="1" max="128" step="1" value="6" aria-label="下载线程数" />' +
          '<input type="number" id="uiThreadsNumber" class="ui-thread-num" min="1" max="128" step="1" value="6" inputmode="numeric" aria-label="下载线程数数字" />' +
        '</div>' +
        '<div class="ui-thread-presets" id="uiThreadsPresets">' +
          [1, 4, 8, 16, 32, 64, 128].map(function (n) {
            return '<button type="button" class="ui-thread-chip" data-thread="' + n + '" aria-pressed="false">' + n + '</button>';
          }).join("") +
        '</div>' +
        '<label class="ui-thread-auto"><input type="checkbox" id="uiThreadsAuto" checked /><span>自动选择（推荐，手机最多 4 / 电脑最多 6）</span></label>' +
        '<div class="ui-thread-hint" id="uiThreadsHint"></div>' +
      '</div>';

    var foot = modal.querySelector(".ui-settings-foot");
    if (foot && foot.parentNode === body.parentNode) body.parentNode.insertBefore(sec, foot);
    else body.appendChild(sec);

    var range = el("uiThreadsRange");
    var num = el("uiThreadsNumber");
    var auto = el("uiThreadsAuto");
    var presets = el("uiThreadsPresets");

    if (range) range.addEventListener("input", function () {
      if (auto) auto.checked = false;
      var v = normalize(range.value) || 1;
      if (num) num.value = String(v);
      setValue(v);
    });

    if (num) {
      num.addEventListener("input", function () {
        if (num.value === "") return;
        var rawNum = Number(num.value);
        if (!isFinite(rawNum)) return;
        var v = Math.max(1, Math.min(MAX, Math.round(rawNum)));
        if (String(v) !== String(rawNum)) return;
        if (auto) auto.checked = false;
        if (range) range.value = String(v);
        setValue(v);
      });
      num.addEventListener("change", function () {
        var v = Math.max(1, Math.min(MAX, Math.round(Number(num.value) || 6)));
        num.value = String(v);
        if (range) range.value = String(v);
        if (auto) auto.checked = false;
        setValue(v);
      });
    }

    if (auto) auto.addEventListener("change", function () {
      if (auto.checked) { setValue(0); return; }
      var source = num && num.value ? num.value : (range && range.value ? range.value : 6);
      var v = Math.max(1, Math.min(MAX, Math.round(Number(source) || 6)));
      if (range) range.value = String(v);
      if (num) num.value = String(v);
      setValue(v);
    });

    if (presets) presets.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-thread]");
      if (!b) return;
      var v = Math.max(1, Math.min(MAX, Number(b.getAttribute("data-thread")) || 6));
      if (auto) auto.checked = false;
      if (range) range.value = String(v);
      if (num) num.value = String(v);
      setValue(v);
    });

    var reset = el("uiReset");
    if (reset) reset.addEventListener("click", function () { setValue(0); });

    if (window.MutationObserver) {
      new MutationObserver(function () { if (!modal.hidden) syncUI(); })
        .observe(modal, { attributes: true, attributeFilter: ["hidden"] });
    }
    syncUI();
    return true;
  }

  function syncUI() {
    var range = el("uiThreadsRange");
    var num = el("uiThreadsNumber");
    var auto = el("uiThreadsAuto");
    if (!range || !num || !auto) return;
    var isAuto = value === 0;
    auto.checked = isAuto;
    var shown = isAuto ? 6 : value;
    if (document.activeElement !== range) range.value = String(shown);
    if (document.activeElement !== num) num.value = String(shown);
    var box = el("uiThreadsSec");
    if (box) box.querySelectorAll("[data-thread]").forEach(function (b) {
      var on = !isAuto && Number(b.getAttribute("data-thread")) === value;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    var hint = el("uiThreadsHint");
    if (hint) hint.textContent = isAuto
      ? "当前：自动（按设备和文件大小选择，手机最多 4、电脑最多 6 线程）"
      : (value === 1 ? "当前：1 线程（使用原单线程下载接口）"
        : "当前：" + value + " 线程（1～128；线程越多请求越密集，GitHub 可能限速反而变慢）");
  }

  function boot() {
    if (injectUI()) return;
    var tries = 0;
    var timer = setInterval(function () {
      if (injectUI() || ++tries > 40) clearInterval(timer);
    }, 100);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
  else boot();
})();
