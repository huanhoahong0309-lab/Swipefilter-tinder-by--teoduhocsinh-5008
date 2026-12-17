// SwipeFilter 7 – KHỞI ĐỘNG VÀ NỐI CÁC PHẦN LẠI: dữ liệu trang (driver.js) · bộ máy chạy (runner.js) · máy chủ (cloud.js) · giao diện (panel*.js).
// Nạp CUỐI CÙNG. File này không chứa logic lọc – chỉ lo: chỉ một tab được tự quẹt, chạy nền, đồng bộ giữa các tab, nhận tin từ service worker.
// Không gửi gì ra ngoài ngoài các lệnh cloud đã được cloud.js kiểm soát (và chỉ khi bạn bấm / bật tuỳ chọn).
"use strict";

(() => {
  if (window.__sfContent) return; // chống nạp hai lần
  window.__sfContent = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const alive = () => { try { return !!(chrome.runtime && chrome.runtime.id); } catch (_) { return false; } };
  // gửi tin cho service worker; lỗi (extension vừa được cập nhật, service worker chưa dậy…) → null thay vì ném
  const send = async (msg) => { try { return await chrome.runtime.sendMessage(msg); } catch (_) { return null; } };

  // ---------- mã máy + nhãn máy ----------
  async function getDevice() {
    const r = await send({ cmd: "device" });
    if (r && r.device) return r.device;
    let { sf_device } = await chrome.storage.local.get("sf_device");
    if (!sf_device) { sf_device = sfNewDeviceCode(); await chrome.storage.local.set({ sf_device }); }
    return sf_device;
  }
  function deviceLabel() {
    const ua = navigator.userAgent;
    const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /CrOS/.test(ua) ? "ChromeOS" : /Android/.test(ua) ? "Android" : /Linux/.test(ua) ? "Linux" : "Máy tính";
    const m = ua.match(/(Edg|OPR|Chrome)\/(\d+)/);
    return `${os} · ${m ? { Edg: "Edge", OPR: "Opera", Chrome: "Chrome" }[m[1]] + " " + m[2] : "Trình duyệt"}`;
  }

  // ---------- chỉ MỘT tab được tự quẹt ----------
  const OWNER_KEY = SF_OWNER_KEY, OWNER_TTL = SF_OWNER_TTL;
  let held = false;
  const readOwner = async () => (await chrome.storage.local.get(OWNER_KEY))[OWNER_KEY];
  async function claim() {
    const t = SF.clock();
    const o = await readOwner();
    if (o && o.instance !== SF.instance && t - (Number(o.at) || 0) < OWNER_TTL) { held = false; return false; }
    await chrome.storage.local.set({ [OWNER_KEY]: { instance: SF.instance, at: t } });
    held = true;
    if (!o || o.instance !== SF.instance) {
      await sleep(60);
      const again = await readOwner();
      if (again && again.instance !== SF.instance) { held = false; return false; }
    }
    return true;
  }
  async function release() {
    held = false;
    const o = await readOwner();
    if (o && o.instance === SF.instance) await chrome.storage.local.remove(OWNER_KEY);
  }

  // ---------- chạy nền ----------
  const explainBgError = (msg) => {
    msg = String(msg || "");
    if (/invoked|activeTab/i.test(msg)) return "Chưa bật được chạy nền: bấm biểu tượng SwipeFilter trên thanh công cụ Chrome một lần (hoặc Alt+Shift+S). Vẫn quẹt bình thường khi tab Tinder đang hiện.";
    return "Chưa bật được chạy nền" + (msg ? ` (${msg})` : "") + ". Vẫn quẹt bình thường khi tab Tinder đang hiện.";
  };
  const bg = {
    async enable() {
      const timeout = new Promise((r) => setTimeout(() => r({ ok: false, error: "không phản hồi" }), 6000));
      const r = await Promise.race([send({ cmd: "bgStart" }), timeout]);
      return r && r.ok ? { ok: true } : { ok: false, error: r && r.error, note: explainBgError(r && r.error) };
    },
    disable() { send({ cmd: "bgStop" }); }
  };
  async function retryBg() {
    if (SF.run.state === "idle" || !SF.cfg.behavior.background || SF.bg.active) return;
    const r = await bg.enable();
    if (SF.run.state === "idle") { if (r.ok) bg.disable(); return; }
    SF.bg = { active: !!r.ok, note: r.ok ? "" : r.note || "" };
    SF.emit("status");
  }

  // ---------- chẩn đoán ----------
  function diagnostics() {
    const lic = SF.license;
    const head = [
      `Key: ${lic.ok ? "hợp lệ" : "chưa hợp lệ"}${lic.code ? ` (${lic.code})` : ""}${lic.key ? ` ${sfMaskKey(lic.key)}` : ""} | Mã máy: ${SF.device || "?"}`,
      `Phiên: xét ${SF.session.seen}, ❤ ${SF.session.likes}, ✕ ${SF.session.nopes}, ⏸ ${SF.session.skips}, lỗi ${SF.session.errors} | Hôm nay: ❤ ${SF.day.likes}, ✕ ${SF.day.nopes}`
    ];
    return head.concat(SFDriver.diagnostics()).join("\n");
  }

  // ---------- bộ máy chạy + máy chủ ----------
  const runner = sfCreateRunner({ driver: SFDriver, sleep, now: () => SF.clock(), rand: Math.random, online: () => navigator.onLine !== false, bg, claim, release });
  const cloud = sfCreateCloud({ send, area: chrome.storage.local, now: () => SF.clock(), label: deviceLabel });
  SF.cloudApi = cloud;
  SF.view = () => SFDriver.viewProfile();
  SF.actions = {
    async start(opt) {
      sfFlushEdits();
      return runner.start(opt);
    },
    stop: () => runner.stop(),
    pause: () => runner.pause(),
    resume: () => runner.resume(),
    manual: (kind) => runner.manual(kind),
    resetSession: () => SF.resetSession(),
    activate: (key) => cloud.activate(key),
    recheck: () => cloud.recheck(),
    deactivate: async () => { if (SF.run.state !== "idle") runner.stop("Đã dừng vì bạn gỡ key"); return cloud.deactivate(); },
    switchPreset: (id) => { sfFlushEdits(); return SF.storeOp((s) => sfStoreSwitch(s, id)); },
    dismissNotice: () => { SF.notice = null; return SF.storeOp((s) => sfStoreDismissNotice(s)); },
    diagnostics
  };

  // ---------- tin từ service worker ----------
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (!msg || (sender && sender.id && sender.id !== chrome.runtime.id)) return false;
    if (msg.cmd === "iconClicked") { SFPanel.reveal(); retryBg(); }
    else if (msg.cmd === "bgLost" && SF.bg.active) { SF.bg = { active: false, note: "Chạy nền đã tắt vì Chrome ngừng chia sẻ tab." }; SF.emit("status"); }
    reply({ ok: true, running: SF.run.state !== "idle" });
    return false;
  });

  // ---------- đồng bộ giữa các tab Tinder (cùng trình duyệt) ----------
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== "local" || !alive()) return;
    if (c.sf_lic) cloud.adoptStored(c.sf_lic.newValue);
    const take = (key, fn) => { if (c[key] && !SF._pending[key]) { try { fn(c[key].newValue); } catch (_) {} } };
    take(SF_KEYS.presets, (nv) => { if (!nv) return; const n = sfStoreNormalize(nv); if (sfCanon(n) !== sfCanon(SF.store)) SF.applyStore(n, { save: false }); });
    take(SF_KEYS.stats, (nv) => { const d = sfNormalizeDay(nv, SF.clock()); if (JSON.stringify(d) !== JSON.stringify(SF.day)) { SF.day = d; SF.emit("stats"); } });
    take(SF_KEYS.log, (nv) => { if (Array.isArray(nv) && JSON.stringify(nv) !== JSON.stringify(SF.log)) { SF.log = nv.filter((e) => e && typeof e === "object").slice(0, SF_LOG_MAX); SF.emit("log"); } });
    take(SF_KEYS.errors, (nv) => { if (Array.isArray(nv) && JSON.stringify(nv) !== JSON.stringify(SF.errors)) { SF.errors = nv.filter((e) => e && typeof e === "object").slice(0, SF_ERR_MAX); SF.emit("log"); } });
  });

  // ---------- khởi động ----------
  (async () => {
    try {
      SF.version = chrome.runtime.getManifest().version;
      await SF.load();
      const o = await chrome.storage.local.get("sf_myId");
      SFDriver.setStoredMyId(o.sf_myId);
      SF.device = await getDevice();
      await cloud.init();
    } catch (e) {
      SF.setStatus("Lỗi khởi động: " + String((e && e.message) || e).slice(0, 120));
    }
    SFPanel.mount();
    SFDriver.listen();
    window.postMessage({ source: "SF_CONTENT", cmd: "replay" }, "*");

    // phiên trước bị gián đoạn (tải lại trang): CHỈ chạy lại khi bạn đã bật "Tự chạy lại sau khi tải lại trang" VÀ phiên trước đang chạy
    if (SF.recovery && SF.recovery.state === "running" && SF.ui.resumeOnLoad) {
      setTimeout(() => { if (SF.recovery && SF.run.state === "idle") SF.actions.start({ restore: SF.recovery.session }); }, 2500);
    }

    // thống kê tổng hợp ẩn danh
    let wasRunning = false;
    SF.on("run", () => { const r = SF.run.state !== "idle"; if (wasRunning && !r) cloud.reportUsage(true).catch(() => {}); wasRunning = r; });
    const usageTimer = setInterval(() => { if (SF.run.state !== "idle") cloud.reportUsage(false).catch(() => {}); }, 60e3);

    // lưu nốt dữ liệu khi rời trang / ẩn tab
    const saveNow = () => { try { sfFlushEdits(); SF.flush(); } catch (_) {} };
    document.addEventListener("visibilitychange", () => { if (document.hidden) saveNow(); });
    window.addEventListener("pagehide", () => { saveNow(); if (held) { held = false; try { chrome.storage.local.remove(OWNER_KEY); } catch (_) {} } });

    // extension vừa được cập nhật / tải lại trong lúc trang Tinder đang mở
    const lifeTimer = setInterval(() => {
      if (alive()) return;
      clearInterval(lifeTimer); clearInterval(usageTimer);
      try { runner.stop("SwipeFilter vừa được cập nhật – hãy tải lại trang Tinder (F5)."); } catch (_) {}
      SF.setStatus("SwipeFilter vừa được cập nhật – hãy tải lại trang Tinder (F5).");
    }, 3000);
  })();
})();
