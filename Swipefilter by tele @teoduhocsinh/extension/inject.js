// Chạy trong ngữ cảnh trang (MAIN world): đọc các response mà chính web Tinder tải về
// (danh sách quẹt, danh sách match, hồ sơ của bạn, trang hồ sơ) rồi chuyển cho content script.
// Không gọi thêm API nào.
(() => {
  if (window.__sfInjected) return;
  window.__sfInjected = true;

  const WATCH = /api\.gotinder\.com\/(v2\/recs\/core|v2\/matches|v2\/profile|user\/[0-9a-f]{24})/i;
  const buffer = []; // giữ lại để gửi lại nếu content script nạp sau
  const emit = (url, data) => {
    const msg = { source: "SF_INJECT", type: "API", url: String(url), payload: data };
    buffer.push(msg);
    if (buffer.length > 30) buffer.shift();
    window.postMessage(msg, "*");
  };
  window.addEventListener("message", (e) => {
    if (e.source === window && e.data && e.data.source === "SF_CONTENT" && e.data.cmd === "replay") {
      buffer.forEach((m) => window.postMessage(m, "*"));
    }
  });

  const urlOf = (x) => (typeof x === "string" ? x : x instanceof URL ? x.href : x && x.url) || "";

  // fetch
  const origFetch = window.fetch;
  window.fetch = async function (...args) {
    const res = await origFetch.apply(this, args);
    try {
      const url = urlOf(args[0]);
      if (WATCH.test(url)) res.clone().json().then((d) => emit(url, d)).catch(() => {});
    } catch (_) {}
    return res;
  };

  // XHR
  const origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__sfUrl = urlOf(url);
    return origOpen.call(this, method, url, ...rest);
  };
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...a) {
    if (WATCH.test(this.__sfUrl || "")) {
      this.addEventListener("load", () => {
        try {
          const d = this.responseType === "" || this.responseType === "text" ? JSON.parse(this.responseText) : this.response;
          emit(this.__sfUrl, d);
        } catch (_) {}
      });
    }
    return origSend.apply(this, a);
  };
})();
