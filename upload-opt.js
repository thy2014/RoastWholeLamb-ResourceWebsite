/* 上传优化：4MB 以下的小文件和所有图片直接上传，不进入 gzip 压缩流程。
 * 不改 app.js 本体：app.js 的 maybeGzip 会先 new Blob([bytes]).stream()，
 * 这里在 Blob.stream() 对需要跳过的文件直接抛错，由 app.js 的 try/catch 接住并按原文件上传。
 */
(() => {
  "use strict";

  const CFG = window.SITE_CONFIG || {};
  const GZIP_MIN_BYTES = 4 * 1024 * 1024;
  const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|svg|avif|ico|heic|heif|tiff?)$/i;

  function isImageFile(file) {
    if (!file) return false;
    if (file.type && String(file.type).toLowerCase().indexOf("image/") === 0) return true;
    return IMAGE_EXT_RE.test(String(file.name || ""));
  }

  // 记录当前正在读取的上传文件，供压缩判断识别图片（Blob 本身没有文件名和类型）
  try {
    const proto = window.FileReader && FileReader.prototype;
    const origRead = proto && proto.readAsArrayBuffer;
    if (typeof origRead === "function" && !origRead.__lambUploadOpt) {
      const wrappedRead = function (file) {
        window.__lambUploadFile = file;
        return origRead.apply(this, arguments);
      };
      wrappedRead.__lambUploadOpt = true;
      proto.readAsArrayBuffer = wrappedRead;
    }
  } catch (_) {}

  try {
    const origStream = Blob.prototype.stream;
    if (typeof origStream === "function" && !origStream.__lambUploadOpt) {
      const wrapped = function () {
        const file = window.__lambUploadFile;
        const small = this && typeof this.size === "number" && this.size < GZIP_MIN_BYTES;
        if (small || isImageFile(file)) {
          throw new Error("lamb: skip gzip");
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
    const want = `单文件最大 ${CFG.maxFileMB || 20} MB · 4 MB 以下与图片直传 · 其他自动压缩与分片`;
    if (el.textContent !== want) {
      // 开启非中文界面时，文案由 i18n 模块负责翻译，这里不要反复写回中文造成循环
      if (window.LambI18n && window.LambI18n.getLanguage && window.LambI18n.getLanguage() !== "zh-CN") return;
      el.textContent = want;
    }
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

  window.__lambUploadOpt = { gzipMinBytes: GZIP_MIN_BYTES, isImageFile };
})();
