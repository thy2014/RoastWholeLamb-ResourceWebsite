/* 上传前先选择：拖入 / 选中 / 粘贴文件后，先弹出挑选窗口，勾选好了再交给原上传流程 */
(() => {
  "use strict";
  const LS_TOKEN = "lamb_token";
  const $ = (id) => document.getElementById(id);

  // 简介 / 介绍改为每个文件单独填写（和下载密码一样），全局那组输入框隐藏，但仍由本脚本按文件填给上传流程
  try {
    const st = document.createElement("style");
    st.id = "pickPerFileMetaStyle";
    st.textContent =
      ".upload-meta{display:none!important}" +
      ".pick-summary,.pick-intro{width:min(460px,100%);margin-top:5px;padding:5px 9px;border-radius:8px;border:1px solid var(--line);background:rgba(0,0,0,.22);color:var(--text);font-size:12px;font-family:inherit;outline:none;transition:border-color .16s ease,box-shadow .16s ease}" +
      ".pick-intro{min-height:52px;resize:vertical;line-height:1.45}" +
      ".pick-summary::placeholder,.pick-intro::placeholder{color:#7c6a58}" +
      ".pick-summary:focus,.pick-intro:focus{border-color:rgba(255,138,61,.7);box-shadow:0 0 0 2px rgba(255,122,51,.13)}";
    document.head.appendChild(st);
  } catch (_) {}

  // 同步更新拖拽区 / 覆盖层的旧文案
  try {
    const dzSub = document.querySelector(".upload-drop-sub");
    if (dzSub && dzSub.textContent.indexOf("松手") >= 0) dzSub.textContent = "松手后先挑要传的，勾好再开始传";
    const dzChip = document.querySelector(".upload-drop-chips span");
    if (dzChip && dzChip.textContent.trim() === "可多选") dzChip.textContent = "传前可勾选";
    const ovStrong = document.querySelector("#dropOverlay .drop-overlay-card strong");
    if (ovStrong) ovStrong.textContent = "松手后挑要传的文件";
  } catch (_) {}

  const loggedIn = () => !!localStorage.getItem(LS_TOKEN);
  const hasFiles = (e) => {
    const dt = e && e.dataTransfer;
    if (!dt) return false;
    return Array.from(dt.types || []).indexOf("Files") >= 0;
  };

  function fmtBytes(n) {
    if (!Number.isFinite(n) || n < 0) return "";
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB`;
    return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
  }

  function maxMB() {
    const sub = $("uploadSub");
    const m = (sub && sub.textContent || "").match(/(\d+(?:\.\d+)?)\s*MB/);
    if (m) return Number(m[1]);
    const cfg = window.SITE_CONFIG || {};
    return Number(cfg.maxFileMB) || 20;
  }

  /* ---------- 挑选弹窗 ---------- */
  const modal = document.createElement("div");
  modal.id = "pickModal";
  modal.className = "pick-modal";
  modal.hidden = true;
  modal.innerHTML = `
    <div class="pick-backdrop" data-pick-close="1"></div>
    <div class="pick-card" role="dialog" aria-modal="true" aria-labelledby="pickTitle">
      <div class="pick-head">
        <div class="pick-head-main">
          <span class="pick-head-icon" aria-hidden="true">🧺</span>
          <div>
            <h3 id="pickTitle">选择要上传的文件</h3>
            <p class="pick-sub" id="pickSub">勾选好再点「开始上传」，没勾的不会传</p>
          </div>
        </div>
        <button type="button" class="pick-close" id="pickClose" aria-label="关闭">×</button>
      </div>
      <div class="pick-tools">
        <label class="pick-all" for="pickAll">
          <input type="checkbox" id="pickAll" checked />
          <span>全选</span>
        </label>
        <span class="pick-count" id="pickCount"></span>
      </div>
      <ul class="pick-list" id="pickList"></ul>
      <div class="pick-foot">
        <span class="pick-tip" id="pickTip"></span>
        <div class="pick-actions">
          <button type="button" class="pick-btn pick-cancel" id="pickCancel">取消</button>
          <button type="button" class="pick-btn pick-go" id="pickGo">开始上传</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(modal);

  const pickAll = $("pickAll");
  const pickCount = $("pickCount");
  const pickList = $("pickList");
  const pickGo = $("pickGo");
  const pickTip = $("pickTip");
  const pickSub = $("pickSub");

  let items = [];

  function syncPickUi() {
    const usable = items.filter((it) => it.ok);
    const chosen = usable.filter((it) => it.checked);
    const total = chosen.reduce((s, it) => s + it.size, 0);
    pickAll.disabled = usable.length === 0;
    pickAll.checked = usable.length > 0 && chosen.length === usable.length;
    pickAll.indeterminate = chosen.length > 0 && chosen.length < usable.length;
    pickCount.textContent = `已选 ${chosen.length} / ${items.length} 个 · 共 ${fmtBytes(total) || "0 B"}`;
    pickGo.disabled = chosen.length === 0;
    pickGo.textContent = chosen.length ? `开始上传（${chosen.length} 个）` : "开始上传";
  }

  function renderPick() {
    pickList.innerHTML = "";
    const limitMB = maxMB();
    let badCount = 0;
    items.forEach((it, idx) => {
      const li = document.createElement("li");
      li.className = "pick-item" + (it.ok ? (it.checked ? " selected" : "") : " bad");
      li.dataset.idx = String(idx);

      const box = document.createElement("input");
      box.type = "checkbox";
      box.className = "pick-box";
      box.checked = it.ok && it.checked;
      box.disabled = !it.ok;
      box.setAttribute("aria-label", "选择 " + it.name);

      const icon = document.createElement("span");
      icon.className = "pick-item-icon";
      icon.textContent = it.emoji;

      const meta = document.createElement("div");
      meta.className = "pick-item-meta";
      const nm = document.createElement("strong");
      nm.className = "pick-item-name";
      nm.textContent = it.name;
      nm.title = it.name;
      const info = document.createElement("em");
      info.className = "pick-item-info";
      info.textContent = it.why ? `${fmtBytes(it.size)} · ${it.why}` : fmtBytes(it.size);
      meta.append(nm, info);
      if (it.ok) {
        const pw = document.createElement("input");
        pw.type = "text";
        pw.className = "pick-pw";
        pw.placeholder = "可选下载密码（不填就不设）";
        pw.maxLength = 32;
        pw.autocomplete = "off";
        pw.value = it.password || "";
        pw.setAttribute("aria-label", "给 " + it.name + " 设置下载密码（可选）");
        pw.addEventListener("click", (e) => e.stopPropagation());
        pw.addEventListener("input", () => {
          it.password = pw.value;
          if (pickTip.textContent.indexOf("密码里不能") === 0) {
            pickTip.textContent = `一共 ${items.length} 个，挑要传的就行`;
            pickTip.classList.remove("warn");
          }
        });
        meta.appendChild(pw);

        const sm = document.createElement("input");
        sm.type = "text";
        sm.className = "pick-summary";
        sm.placeholder = "可选简介（显示在文件卡片上，一句话就够）";
        sm.maxLength = 120;
        sm.autocomplete = "off";
        sm.value = it.summary || "";
        sm.setAttribute("aria-label", "给 " + it.name + " 设置简介（可选）");
        sm.addEventListener("click", (e) => e.stopPropagation());
        sm.addEventListener("input", () => { it.summary = sm.value; });
        meta.appendChild(sm);

        const itx = document.createElement("textarea");
        itx.className = "pick-intro";
        itx.rows = 2;
        itx.placeholder = "可选介绍（点开文件卡片弹出，支持 Markdown / 链接 / 图片）";
        itx.value = it.intro || "";
        itx.setAttribute("aria-label", "给 " + it.name + " 设置介绍（可选）");
        itx.addEventListener("click", (e) => e.stopPropagation());
        itx.addEventListener("input", () => { it.intro = itx.value; });
        meta.appendChild(itx);
      }

      const tag = document.createElement("span");
      tag.className = "pick-item-tag";
      tag.textContent = it.ok ? (it.checked ? "已选" : "未选") : "跳过";

      li.append(box, icon, meta, tag);
      pickList.appendChild(li);
      if (!it.ok) badCount += 1;
    });

    pickSub.textContent = `勾选好再点「开始上传」，没勾的不会传 · 单文件最大 ${limitMB} MB · 简介 / 介绍 / 密码都可单独填`;
    pickTip.textContent = badCount
      ? `有 ${badCount} 个超过 ${limitMB} MB 或是空文件，已自动排除`
      : `一共 ${items.length} 个，挑要传的就行`;
    pickTip.classList.toggle("warn", badCount > 0);
    syncPickUi();
  }

  function emojiFor(file) {
    const t = (file.type || "").toLowerCase();
    const n = (file.name || "").toLowerCase();
    if (t.startsWith("image/") || /\.(png|jpe?g|gif|webp|bmp|svg|ico)$/.test(n)) return "🖼️";
    if (t.startsWith("video/") || /\.(mp4|mkv|mov|avi|webm)$/.test(n)) return "🎬";
    if (t.startsWith("audio/") || /\.(mp3|wav|flac|ogg|m4a)$/.test(n)) return "🎵";
    if (/\.(zip|rar|7z|tar|gz|apk|exe|msi)$/.test(n)) return "📦";
    if (/\.(md|txt|pdf|docx?|xlsx?|pptx?)$/.test(n)) return "📄";
    if (/\.(html?|js|css|json|py|cpp|c|java)$/.test(n)) return "🧩";
    return "📁";
  }

  function openPicker(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const limit = maxMB() * 1024 * 1024;
    items = files.map((file, i) => {
      const size = file.size || 0;
      let why = "";
      if (size === 0) why = "空文件，传不了";
      else if (size > limit) why = `超过 ${maxMB()} MB 上限`;
      const ok = !why;
      return {
        file,
        name: file.name || `粘贴的图片-${i + 1}.png`,
        size,
        emoji: emojiFor(file),
        ok,
        why,
        checked: ok,
        password: "",
        summary: "",
        intro: "",
      };
    });
    renderPick();
    modal.hidden = false;
    document.body.classList.add("pick-open");
    const card = modal.querySelector(".pick-card");
    if (card) {
      card.classList.remove("pop");
      void card.offsetWidth;
      card.classList.add("pop");
    }
    const first = pickList.querySelector(".pick-box:not(:disabled)");
    if (first) setTimeout(() => first.focus({ preventScroll: true }), 60);
  }

  function closePicker() {
    modal.hidden = true;
    document.body.classList.remove("pick-open");
  }

  function confirmPick() {
    const picked = items.filter((it) => it.ok && it.checked);
    if (!picked.length) return;
    for (const it of picked) {
      const pw = (it.password || "").trim();
      if (pw && /[\/\\\r\n]/.test(pw)) {
        pickTip.textContent = "密码里不能有 / 或 \\，改一下再传";
        pickTip.classList.add("warn");
        return;
      }
    }
    const chosen = [];
    let lastTs = 0;
    for (const it of picked) {
      const pw = (it.password || "").trim();
      let outFile = it.file;
      if (pw) {
        let ts = Date.now();
        if (ts <= lastTs) ts = lastTs + 1;
        lastTs = ts;
        const newName = `${it.file.name}[   -key-${pw},${ts}]`;
        try {
          outFile = new File([it.file], newName, { type: it.file.type, lastModified: it.file.lastModified });
        } catch (_) {
          try { Object.defineProperty(it.file, "name", { value: newName }); } catch (_) {}
        }
      }
      chosen.push({
        file: outFile,
        summary: (it.summary || "").trim(),
        intro: (it.intro || ""),
      });
    }
    closePicker();
    // 交给 app.js 原有的上传流程：每个文件单独带上自己的简介 / 介绍，再依次进入队列
    const summaryEl = $("summaryInput");
    const introEl = $("introInput");
    const clearInputs = () => {
      try { if (summaryEl) summaryEl.value = ""; if (introEl) introEl.value = ""; } catch (_) {}
    };
    try {
      for (const one of chosen) {
        if (summaryEl) summaryEl.value = one.summary;
        if (introEl) introEl.value = one.intro;
        const dt = new DataTransfer();
        dt.items.add(one.file);
        const ev = new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt });
        ev.__pickPass = true;
        window.dispatchEvent(ev);
      }
      clearInputs();
    } catch (err) {
      // 极老浏览器降级：直接塞进原来的 fileInput（只能共用最后一个文件的简介）
      const last = chosen[chosen.length - 1] || { summary: "", intro: "" };
      if (summaryEl) summaryEl.value = last.summary || "";
      if (introEl) introEl.value = last.intro || "";
      try {
        const input = $("fileInput");
        if (input) {
          const dt = new DataTransfer();
          chosen.forEach((one) => dt.items.add(one.file));
          input.files = dt.files;
          const cev = new Event("change", { bubbles: true });
          cev.__pickPass = true;
          input.dispatchEvent(cev);
        }
      } catch (_) {}
      clearInputs();
    }
  }

  pickList.addEventListener("change", (e) => {
    const box = e.target.closest(".pick-box");
    if (!box) return;
    const li = box.closest(".pick-item");
    const idx = Number(li && li.dataset.idx);
    const it = items[idx];
    if (!it || !it.ok) return;
    it.checked = box.checked;
    li.classList.toggle("selected", it.checked);
    const tag = li.querySelector(".pick-item-tag");
    if (tag) tag.textContent = it.checked ? "已选" : "未选";
    syncPickUi();
  });

  pickList.addEventListener("click", (e) => {
    if (e.target.closest(".pick-box") || e.target.closest(".pick-pw") || e.target.closest(".pick-summary") || e.target.closest(".pick-intro")) return;
    const li = e.target.closest(".pick-item");
    if (!li) return;
    const box = li.querySelector(".pick-box");
    if (box && !box.disabled) box.click();
  });

  pickAll.addEventListener("change", () => {
    const on = pickAll.checked;
    items.forEach((it) => { if (it.ok) it.checked = on; });
    renderPick();
  });

  modal.addEventListener("click", (e) => {
    if (e.target.closest("[data-pick-close]") || e.target.closest("#pickCancel") || e.target.closest("#pickClose")) {
      closePicker();
      return;
    }
    if (e.target.closest("#pickGo")) confirmPick();
  });

  window.addEventListener("keydown", (e) => {
    if (modal.hidden) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      closePicker();
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      confirmPick();
    }
  }, true);

  /* ---------- 拦截所有入口：拖入 / 选择 / 粘贴 ---------- */
  let dragDepth = 0;
  const overlay = () => $("dropOverlay");
  const dropZone = () => $("uploadDrop");
  const uploadModal = () => $("uploadModal");

  function showOverlay() {
    const ov = overlay();
    if (ov) ov.hidden = false;
  }
  function hideOverlay() {
    dragDepth = 0;
    const ov = overlay();
    if (ov) ov.hidden = true;
    const dz = dropZone();
    if (dz) dz.classList.remove("dragover");
  }

  window.addEventListener("dragenter", (e) => {
    if (e.__pickPass || !hasFiles(e) || !loggedIn()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    dragDepth += 1;
    showOverlay();
  }, true);

  window.addEventListener("dragover", (e) => {
    if (e.__pickPass || !hasFiles(e) || !loggedIn()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    const dz = dropZone();
    const um = uploadModal();
    const overZone = !!(dz && um && !um.hidden && dz.contains(e.target));
    if (dz) dz.classList.toggle("dragover", overZone);
  }, true);

  window.addEventListener("dragleave", (e) => {
    if (e.__pickPass || !hasFiles(e) || !loggedIn()) return;
    e.stopImmediatePropagation();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) hideOverlay();
  }, true);

  window.addEventListener("drop", (e) => {
    if (e.__pickPass) return;
    if (!hasFiles(e) || !loggedIn()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    hideOverlay();
    const files = e.dataTransfer && e.dataTransfer.files;
    if (files && files.length) openPicker(files);
  }, true);

  // 点击「上传资源」「把文件拖到这里」「继续添加」都会触发 fileInput 的 change，在这里截住
  window.addEventListener("change", (e) => {
    const t = e.target;
    if (e.__pickPass) return;
    if (!t || t.id !== "fileInput" || !t.files || !t.files.length) return;
    if (!loggedIn()) return; // 没登录就交给原来的流程弹登录框
    e.stopImmediatePropagation();
    e.preventDefault();
    const files = Array.from(t.files);
    t.value = "";
    openPicker(files);
  }, true);

  // 只拦带文件的粘贴，普通文字粘贴照常
  window.addEventListener("paste", (e) => {
    const cd = e.clipboardData;
    if (!cd || !cd.files || !cd.files.length) return;
    if (!loggedIn()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    openPicker(cd.files);
  }, true);

  // 暴露给控制台排查用
  window.__filePicker = { openPicker, closePicker };
})();
