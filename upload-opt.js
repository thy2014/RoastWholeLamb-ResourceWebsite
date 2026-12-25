/* 上传优化：512KB 以下的小文件直接上传，不进入 gzip 压缩流程。
 * 不改 app.js 本体：app.js 的 maybeGzip 会先 new Blob([bytes]).stream()，
 * 这里在 Blob.stream() 对小文件直接抛错，由 app.js 的 try/catch 接住并按原文件上传。
 */
(() => {
  "use strict";

  const CFG = window.SITE_CONFIG || {};
  const GZIP_MIN_BYTES = 512 * 1024;

  try {
    const origStream = Blob.prototype.stream;
    if (typeof origStream === "function" && !origStream.__lambUploadOpt) {
      const wrapped = function () {
        if (this && typeof this.size === "number" && this.size < GZIP_MIN_BYTES) {
          throw new Error("lamb: skip gzip for small file");
        }
        return origStream.apply(this, arguments);
      };
      wrapped.__lambUploadOpt = true;
      Blob.prototype.stream = wrapped;
    }
  } catch (_) {}

  // 上传弹窗副标题同步成新策略
  function fixSub() {
    const el = document.getElementById("uploadSub");
    if (!el) return;
    const want = `单文件最大 ${CFG.maxFileMB || 20} MB · 小文件直传 · 大文件自动压缩与分片`;
    if (el.textContent !== want) el.textContent = want;
  }

  function init() {
    fixSub();
    const el = document.getElementById("uploadSub");
    if (el && typeof MutationObserver !== "undefined") {
      new MutationObserver(fixSub).observe(el, { childList: true, characterData: true, subtree: true });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }

  window.__lambUploadOpt = { gzipMinBytes: GZIP_MIN_BYTES };
})();
