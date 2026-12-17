importScripts("config.js", "license.js"); // SF_CONFIG, sfNewDeviceCode()
// Service worker: bật / tắt "chạy nền".
// Chạy nền = mở một luồng hình của tab Tinder (không ghi lại, không gửi đi đâu) để Chrome
// coi tab là đang hiển thị, nên không tạm dừng tab khi bạn chuyển tab khác hay thu nhỏ cửa sổ.

const OFFSCREEN_URL = "offscreen.html";

async function getCaptured() {
  const { sf_capture } = await chrome.storage.session.get("sf_capture");
  return sf_capture || null;
}
async function hasOffscreen() {
  const ctx = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  return ctx.length > 0;
}
async function ensureOffscreen() {
  if (await hasOffscreen()) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: ["USER_MEDIA"],
    justification: "Giữ tab Tinder hoạt động khi SwipeFilter chạy nền"
  });
}

async function bgStart(tabId) {
  const cur = await getCaptured();
  if (cur && cur.tabId === tabId && (await hasOffscreen())) return { ok: true };
  await bgStop();
  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
  await ensureOffscreen();
  const r = await chrome.runtime.sendMessage({ target: "offscreen", type: "start", streamId });
  if (!r || !r.ok) {
    await bgStop();
    return { ok: false, error: (r && r.error) || "không mở được luồng giữ tab" };
  }
  await chrome.storage.session.set({ sf_capture: { tabId } });
  chrome.tabs.update(tabId, { autoDiscardable: false }).catch(() => {});
  return { ok: true };
}

async function bgStop() {
  const cur = await getCaptured();
  await chrome.storage.session.remove("sf_capture");
  if (await hasOffscreen()) {
    try { await chrome.runtime.sendMessage({ target: "offscreen", type: "stop" }); } catch (_) {}
    try { await chrome.offscreen.closeDocument(); } catch (_) {}
  }
  if (cur) chrome.tabs.update(cur.tabId, { autoDiscardable: true }).catch(() => {});
}

// chỉ nhận tin từ chính extension này (content script trên Tinder, trang offscreen) – không nhận từ nguồn khác
const fromSelf = (sender) => !!sender && sender.id === chrome.runtime.id;
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.target === "offscreen" || !fromSelf(sender)) return false;
  if (msg.cmd === "bgStart") {
    const tabId = sender.tab && sender.tab.id;
    if (tabId == null) { reply({ ok: false, error: "không xác định được tab" }); return false; }
    bgStart(tabId).then(reply, (e) => reply({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }
  if (msg.cmd === "bgStop") {
    bgStop().then(() => reply({ ok: true }), () => reply({ ok: true }));
    return true;
  }
  if (msg.cmd === "bgEnded") {
    // luồng bị ngắt từ bên ngoài (bấm "Dừng chia sẻ" của Chrome…)
    getCaptured().then(async (cur) => {
      await bgStop();
      if (cur) chrome.tabs.sendMessage(cur.tabId, { cmd: "bgLost" }).catch(() => {});
    });
  }
  return false;
});

// tab Tinder bị đóng hoặc tải lại → tắt chạy nền
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const cur = await getCaptured();
  if (cur && cur.tabId === tabId) bgStop();
});
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (info.status !== "loading") return;
  const cur = await getCaptured();
  if (cur && cur.tabId === tabId) bgStop();
});

// Bấm biểu tượng SwipeFilter (hoặc Alt+Shift+S):
//  - đang ở tab Tinder → mở bảng điều khiển trong trang (đồng thời Chrome cho phép chạy nền trên tab này)
//  - tab khác → mở Tinder
chrome.action.onClicked.addListener(async (tab) => {
  if (tab && tab.id != null && /^https:\/\/tinder\.com\//.test(tab.url || "")) {
    try {
      await chrome.tabs.sendMessage(tab.id, { cmd: "iconClicked" });
    } catch (_) {
      chrome.tabs.reload(tab.id); // tab mở trước khi cài extension → tải lại để có bảng điều khiển
    }
  } else {
    chrome.tabs.create({ url: "https://tinder.com/app/recs" });
  }
});

// Mã máy: tạo 1 lần cho mỗi lần cài (lưu cả bản đồng bộ để cài lại trên cùng tài khoản Chrome vẫn giữ mã)
let devicePromise = null;
function getDevice() {
  devicePromise = devicePromise || (async () => {
    let { sf_device } = await chrome.storage.local.get("sf_device");
    if (!sf_device) {
      const s = await chrome.storage.sync.get("sf_device").catch(() => ({}));
      sf_device = (s && s.sf_device) || sfNewDeviceCode();
      await chrome.storage.local.set({ sf_device });
      chrome.storage.sync.set({ sf_device }).catch(() => {});
    }
    return sf_device;
  })();
  return devicePromise;
}
chrome.runtime.onInstalled.addListener(() => { getDevice(); });
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!fromSelf(sender) || !msg) return false;
  if (msg.cmd === "device") { getDevice().then((device) => reply({ device })); return true; }
  if (msg.cmd === "api") { apiCall(msg).then(reply, () => reply({ ok: false, code: "network", message: "Không kết nối được máy chủ" })); return true; }
  return false;
});

// Cầu nối tới máy chủ SwipeFilter Cloud (Cloudflare Worker): content script KHÔNG gọi thẳng (bị trang Tinder chặn), mà nhờ service worker.
// Chỉ cho đi qua đúng các đường dẫn công khai của extension; tự thêm mã máy + phiên bản; không ghi log nội dung (có key); không gửi cookie.
const API_PATHS = ["/api/activate", "/api/check", "/api/presets", "/api/sync", "/api/usage", "/api/translate"];
const API_BODY_MAX = { "/api/sync": 160 * 1024, "/api/translate": 40 * 1024 };
const API_TIMEOUT = { "/api/translate": 15000 };
async function apiCall({ path, body }) {
  const base = String(SF_CONFIG.server || "").trim().replace(/\/+$/, "");
  if (!/^https:\/\//.test(base) || /DIA-CHI-WORKER/.test(base)) {
    return { ok: false, code: "setup", message: "Extension chưa được cấu hình máy chủ key (file config.js). Liên hệ người bán." };
  }
  if (typeof path !== "string" || !API_PATHS.includes(path)) return { ok: false, code: "bad_request", message: "Đường dẫn không được phép." };
  const device = await getDevice();
  const payload = JSON.stringify(Object.assign({}, body && typeof body === "object" && !Array.isArray(body) ? body : {}, { device, v: chrome.runtime.getManifest().version }));
  if (payload.length > (API_BODY_MAX[path] || 8 * 1024)) return { ok: false, code: "too_big", message: "Nội dung gửi quá lớn." };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), API_TIMEOUT[path] || 12000);
  try {
    const r = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: payload, signal: ctrl.signal, credentials: "omit", cache: "no-store" });
    const j = await r.json().catch(() => null);
    if (j && typeof j === "object" && !Array.isArray(j)) return j;
    return { ok: false, code: "server_error", message: `Máy chủ key trả lời lỗi (${r.status})` };
  } catch (_) {
    return { ok: false, code: "network", message: "Không kết nối được máy chủ key" };
  } finally {
    clearTimeout(timer);
  }
}
