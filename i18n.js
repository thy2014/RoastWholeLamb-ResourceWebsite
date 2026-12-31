/* 烤全羊资源站 · 多语言界面
 * 默认简体中文；切换后立即生效并保存在当前设备。
 * 说明：不翻译用户上传的标题、简介、昵称和许可协议正文。
 */
(function () {
  "use strict";

  var STORAGE_KEY = "lamb_site_language_v1";
  var LANGS = [
    { id: "zh-CN", name: "简体中文" },
    { id: "en", name: "English" },
    { id: "de", name: "Deutsch" },
    { id: "fr", name: "Français" },
    { id: "es", name: "Español" },
    { id: "ja", name: "日本語" },
  ];
  var ORDER = ["en", "de", "fr", "es", "ja"];
  var INDEX = { en: 0, de: 1, fr: 2, es: 3, ja: 4 };

  // 每条格式：[English, Deutsch, Français, Español, 日本語]
  var DICT = window.__LAMB_I18N_DATA || {};

  var TITLES = {
    "zh-CN": "烤全羊资源站 · 传上来就存在云端，换台电脑也能下",
    en: "Roast Whole Lamb Resource Site · Stored in the cloud, download on any device",
    de: "Roast-Lamm-Ressourcenportal · In der Cloud gespeichert, auf jedem Gerät herunterladbar",
    fr: "Site de ressources Agneau Rôti · Stocké dans le cloud, téléchargeable partout",
    es: "Sitio de recursos Cordero Asado · En la nube, descárgalo en cualquier dispositivo",
    ja: "丸焼きラム資源サイト · クラウド保存で別の端末からもダウンロード可能",
  };

  var patterns = [
    { re: /^已选 (\d+) 个$/, tr: { en: "selected: $1", de: "$1 ausgewählt", fr: "$1 sélectionné(s)", es: "$1 seleccionados", ja: "$1 件選択中" } },
    { re: /^距离 (\d+) 年还有$/, tr: { en: "Until $1", de: "Bis $1", fr: "Dans $1", es: "Hasta $1", ja: "$1 年まで" } },
    { re: /^(\d+) 分钟前$/, tr: { en: "$1 min ago", de: "vor $1 Min.", fr: "il y a $1 min", es: "hace $1 min", ja: "$1 分前" } },
    { re: /^(\d+) 小时前$/, tr: { en: "$1 hr ago", de: "vor $1 Std.", fr: "il y a $1 h", es: "hace $1 h", ja: "$1 時間前" } },
    { re: /^(\d+) 天前$/, tr: { en: "$1 d ago", de: "vor $1 Tagen", fr: "il y a $1 j", es: "hace $1 días", ja: "$1 日前" } },
    { re: /^(\d+) 周前$/, tr: { en: "$1 wk ago", de: "vor $1 Wochen", fr: "il y a $1 sem.", es: "hace $1 sem.", ja: "$1 週間前" } },
    { re: /^(\d+) 个月前$/, tr: { en: "$1 mo ago", de: "vor $1 Monaten", fr: "il y a $1 mois", es: "hace $1 meses", ja: "$1 か月前" } },
    { re: /^(\d+) 年前$/, tr: { en: "$1 yr ago", de: "vor $1 Jahren", fr: "il y a $1 an(s)", es: "hace $1 año(s)", ja: "$1 年前" } },
    { re: /^(\d+) 个上传$/, tr: { en: "$1 uploads", de: "$1 Uploads", fr: "$1 imports", es: "$1 subidas", ja: "$1 件のアップロード" } },
    { re: /^此外 (\d+) 个$/, tr: { en: "$1 more", de: "$1 weitere", fr: "$1 de plus", es: "$1 más", ja: "他 $1 件" } },
  ];

  var state = { lang: "zh-CN" };
  var textState = new WeakMap();
  var attrState = new WeakMap();
  var SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEXTAREA: 1, OPTION: 1 };
  var ATTRS = ["placeholder", "title", "aria-label", "alt"];
  var titleOrigin = TITLES["zh-CN"];

  function normalizeLang(v) {
    if (!v) return "zh-CN";
    var s = String(v);
    if (s === "zh" || s === "zh-CN" || s === "zh-Hans") return "zh-CN";
    return INDEX[s] !== undefined ? s : "zh-CN";
  }

  function readLang() {
    try { return normalizeLang(localStorage.getItem(STORAGE_KEY)); } catch (_) { return "zh-CN"; }
  }

  function translateCore(core) {
    if (!core || state.lang === "zh-CN") return core;
    if (!/[\u3400-\u9fff]/.test(core)) return core;
    var arr = DICT[core];
    if (arr) return arr[INDEX[state.lang]] || arr[0];
    for (var i = 0; i < patterns.length; i++) {
      var p = patterns[i];
      if (p.re.test(core)) return core.replace(p.re, p.tr[state.lang] || p.tr.en);
    }
    return core;
  }

  function translateRaw(raw) {
    if (!raw || state.lang === "zh-CN") return raw;
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw);
    if (!m || !m[2]) return raw;
    var out = translateCore(m[2]);
    return out === m[2] ? raw : m[1] + out + m[3];
  }

  function processText(node) {
    if (!node || node.nodeType !== 3) return;
    var parent = node.parentNode;
    if (!parent || (parent.nodeType === 1 && SKIP[parent.nodeName])) return;
    if (parent && parent.closest && parent.closest("[data-no-i18n]")) return;
    var raw = node.nodeValue || "";
    if (!raw.trim()) return;
    var st = textState.get(node);
    var src;
    if (!st) src = raw;
    else if (raw === st.out) src = st.src;
    else src = raw;
    var out = translateRaw(src);
    textState.set(node, { src: src, out: out });
    if (out !== raw) node.nodeValue = out;
  }

  function processAttr(el, attr) {
    if (!el || el.nodeType !== 1 || !el.hasAttribute(attr)) return;
    var raw = el.getAttribute(attr);
    if (!raw || !raw.trim()) return;
    var map = attrState.get(el);
    if (!map) { map = {}; attrState.set(el, map); }
    var st = map[attr];
    var src;
    if (!st) src = raw;
    else if (raw === st.out) src = st.src;
    else src = raw;
    var out = translateRaw(src);
    map[attr] = { src: src, out: out };
    if (out !== raw) el.setAttribute(attr, out);
  }

  function processElement(el) {
    if (!el || el.nodeType !== 1) return;
    for (var i = 0; i < ATTRS.length; i++) processAttr(el, ATTRS[i]);
  }

  function scan(root) {
    if (!root) return;
    if (root.nodeType === 3) { processText(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1) processElement(root);
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, null);
    var n;
    while ((n = walker.nextNode())) {
      if (n.nodeType === 3) processText(n);
      else processElement(n);
    }
  }

  function ensureStyle() {
    // 样式由 i18n.css 提供；此处仅作为旧缓存兜底
    if (document.getElementById("lambLangFallbackStyle")) return;
    var st = document.createElement("style");
    st.id = "lambLangFallbackStyle";
    st.textContent = ".lamb-lang-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;border:1px solid var(--line,rgba(255,255,255,.12));border-radius:12px;background:var(--panel,rgba(255,255,255,.04))}.lamb-lang-row>span{font-weight:600}.lamb-lang-select{min-width:160px;padding:8px 10px;border-radius:9px;border:1px solid var(--line,rgba(255,255,255,.18));background:var(--bg2,#1c1714);color:inherit;font:inherit;cursor:pointer}";
    document.head.appendChild(st);
  }

  function injectSettings() {
    var body = document.querySelector(".ui-settings-body");
    if (!body || document.getElementById("lambLangSec")) return;
    ensureStyle();
    var sec = document.createElement("section");
    sec.className = "ui-sec";
    sec.id = "lambLangSec";
    var opts = LANGS.map(function (l) {
      return '<option value="' + l.id + '">' + l.name + '</option>';
    }).join("");
    sec.innerHTML =
      '<div class="ui-sec-title"><h3>界面语言</h3><span>默认简体中文，切换后立即生效并保存在本机</span></div>' +
      '<label class="lamb-lang-row">' +
        '<span>语言</span>' +
        '<select id="lambLangSelect" class="lamb-lang-select" aria-label="界面语言">' + opts + '</select>' +
      '</label>';
    body.insertBefore(sec, body.firstChild);
    var sel = sectionSelect(sec);
    if (sel) {
      sel.value = state.lang;
      sel.addEventListener("change", function () {
        setLanguage(sel.value, true);
      });
    }
    scan(sec);
  }

  function sectionSelect(root) {
    return (root || document).querySelector("#lambLangSelect");
  }

  function updateSelect() {
    var sel = sectionSelect(document);
    if (sel && sel.value !== state.lang) sel.value = state.lang;
  }

  function applyAll() {
    var html = document.documentElement;
    if (html) html.setAttribute("lang", state.lang === "zh-CN" ? "zh-CN" : state.lang);
    document.title = TITLES[state.lang] || titleOrigin;
    if (document.body) scan(document.body);
    updateSelect();
  }

  function setLanguage(lang, persist) {
    state.lang = normalizeLang(lang);
    if (persist !== false) {
      try { localStorage.setItem(STORAGE_KEY, state.lang); } catch (_) {}
    }
    applyAll();
    try {
      window.dispatchEvent(new CustomEvent("lamb:languagechange", { detail: { language: state.lang } }));
    } catch (_) {}
  }

  function getLanguage() { return state.lang; }

  function onMutations(mutations) {
    for (var i = 0; i < mutations.length; i++) {
      var m = mutations[i];
      if (m.type === "childList") {
        for (var j = 0; j < m.addedNodes.length; j++) scan(m.addedNodes[j]);
      } else if (m.type === "characterData") {
        processText(m.target);
      } else if (m.type === "attributes") {
        processAttr(m.target, m.attributeName);
      }
    }
  }

  function boot() {
    state.lang = readLang();
    injectSettings();
    applyAll();
    if (window.MutationObserver && document.body) {
      var mo = new MutationObserver(onMutations);
      mo.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ATTRS,
      });
      // app.js 加载完成后会把标题改成站点名，这里同步回当前语言的完整标题
      var titleEl = document.querySelector("title");
      if (titleEl) {
        var titleMo = new MutationObserver(function () {
          if (state.lang === "zh-CN") return;
          var want = TITLES[state.lang];
          if (want && document.title !== want) document.title = want;
        });
        titleMo.observe(titleEl, { childList: true, characterData: true, subtree: true });
      }
    }
    // 设置面板由 settings.js 在 DOMContentLoaded 构建；若脚本顺序变化，做少量补注入
    var tries = 0;
    var timer = setInterval(function () {
      injectSettings();
      updateSelect();
      if (document.getElementById("lambLangSec") || ++tries > 40) clearInterval(timer);
    }, 100);
  }

  window.LambI18n = {
    getLanguage: getLanguage,
    setLanguage: setLanguage,
    languages: LANGS.slice(),
    storageKey: STORAGE_KEY,
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
  else boot();
})();
