/**
 * 烤全羊资源站 · 年度跨年倒计时（纯前端）
 *
 * 规则（固定北京时间 UTC+8）：
 * - 每年 12 月 31 日 18:00 开始显示倒计时
 * - 倒计时到 1 月 1 日 00:00 结束，跨完零点自动收起
 * - 下一年 12 月 31 日 18:00 自动再次开启
 *
 * 同时在线跨年人数需要后端支持，这里只预留展示位置与接口地址；
 * 在 SITE_CONFIG.newYearOnlineEnabled 为 true 之前不显示、不请求。
 */
(function () {
  "use strict";

  var OFFSET = 8 * 60 * 60 * 1000; // 北京时间固定 UTC+8
  var panel = null;
  var timer = null;
  var onlineBusy = false;

  function beijingParts(now) {
    var d = new Date(now + OFFSET);
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
    };
  }

  function getWindow(now) {
    now = Number(now) || Date.now();
    var p = beijingParts(now);
    var start = Date.UTC(p.year, 11, 31, 18, 0, 0) - OFFSET; // 当年 12-31 18:00 北京时间
    var end = Date.UTC(p.year + 1, 0, 1, 0, 0, 0) - OFFSET; // 次年 01-01 00:00 北京时间
    return {
      year: p.year,
      targetYear: p.year + 1,
      start: start,
      end: end,
      active: now >= start && now < end,
    };
  }

  function pad2(n) {
    return String(Math.max(0, n)).padStart(2, "0");
  }

  function ensurePanel() {
    if (panel) return panel;
    if (!document.body) return null;
    panel = document.createElement("section");
    panel.id = "lambNewYear";
    panel.className = "newyear-panel";
    panel.hidden = true;
    panel.setAttribute("aria-label", "跨年倒计时");
    panel.innerHTML =
      '<div class="newyear-main">' +
        '<div class="newyear-kicker"><span class="newyear-spark" aria-hidden="true">✦</span> 跨年倒计时</div>' +
        '<h2 class="newyear-title" id="newyearTitle">距离新年还有</h2>' +
        '<p class="newyear-sub">每年 12 月 31 日 18:00 开始 · 跨过零点自动收起</p>' +
      '</div>' +
      '<div class="newyear-clock" role="timer" aria-live="off" aria-label="距离新年剩余时间">' +
        '<div class="newyear-cell"><b id="newyearHour">00</b><span>时</span></div>' +
        '<i class="newyear-colon" aria-hidden="true">:</i>' +
        '<div class="newyear-cell"><b id="newyearMinute">00</b><span>分</span></div>' +
        '<i class="newyear-colon" aria-hidden="true">:</i>' +
        '<div class="newyear-cell"><b id="newyearSecond">00</b><span>秒</span></div>' +
      '</div>' +
      '<div class="newyear-online" id="newyearOnline" hidden data-api="/api/v2/newyear/presence">' +
        '<span class="newyear-online-dot" aria-hidden="true"></span>' +
        '<span>同时在线跨年 <b id="newyearOnlineNum">—</b> 人</span>' +
      '</div>';

    var main = document.querySelector("main.main") || document.body;
    if (main.firstChild) main.insertBefore(panel, main.firstChild);
    else main.appendChild(panel);
    return panel;
  }

  function setText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function hidePanel() {
    if (panel) panel.hidden = true;
  }

  function render(now) {
    var w = getWindow(now);
    if (!w.active) {
      hidePanel();
      return w;
    }
    var p = ensurePanel();
    if (!p) return w;
    var secs = Math.max(0, Math.floor((w.end - now) / 1000));
    var h = Math.floor(secs / 3600);
    var m = Math.floor((secs % 3600) / 60);
    var s = secs % 60;
    setText("newyearTitle", "距离 " + w.targetYear + " 年还有");
    setText("newyearHour", pad2(h));
    setText("newyearMinute", pad2(m));
    setText("newyearSecond", pad2(s));
    p.hidden = false;
    return w;
  }

  /** 同时在线人数预留：后端新接口开放后再把 newYearOnlineEnabled 改为 true */
  function refreshOnline() {
    var cfg = window.SITE_CONFIG || {};
    var box = document.getElementById("newyearOnline");
    if (!box || !cfg.newYearOnlineEnabled || onlineBusy) return;
    var base = String(cfg.apiBase || "").replace(/\/+$/, "");
    var url = box.getAttribute("data-api") || "/api/v2/newyear/presence";
    onlineBusy = true;
    fetch(base + url, { cache: "no-store" })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        var n = data && (data.online != null ? data.online : data.count);
        if (data && data.ok && Number.isFinite(Number(n))) {
          setText("newyearOnlineNum", String(Math.max(0, Math.floor(Number(n)))));
          box.hidden = false;
        } else {
          box.hidden = true;
        }
      })
      .catch(function () { box.hidden = true; })
      .finally(function () { onlineBusy = false; });
  }

  function tick() {
    var now = Date.now();
    var w = render(now);
    if (w.active && window.SITE_CONFIG && window.SITE_CONFIG.newYearOnlineEnabled) {
      refreshOnline();
    }
    var wait;
    if (w.active) {
      wait = 1000;
    } else {
      // 到开启时间前最多每 30 秒检查一次；临近开启时精确等到 18:00
      wait = Math.min(30000, Math.max(200, w.start - now));
    }
    timer = window.setTimeout(tick, wait);
  }

  function start() {
    ensurePanel();
    if (timer) window.clearTimeout(timer);
    tick();
  }

  window.LambNewYear = {
    getWindow: getWindow,
    render: render,
    refreshOnline: refreshOnline,
    start: start,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
