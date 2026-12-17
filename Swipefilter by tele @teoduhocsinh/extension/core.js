// SwipeFilter 7 – LÕI dùng chung của các content script: trạng thái `SF`, bus sự kiện, lưu trữ (chrome.storage.local).
// Không đụng DOM. Nạp SAU engine.js + presets.js. Mọi thứ lưu ở máy người dùng; không gửi gì lên máy chủ ở file này.
"use strict";

const SF_KEYS = { presets: "sf_presets", ui: "sf_ui", stats: "sf_stats", log: "sf_log", errors: "sf_errors", run: "sf_run", cloud: "sf_cloud" };
const SF_LOG_MAX = 300, SF_ERR_MAX = 100;
// "Tab duy nhất đang tự quẹt": tab đang chạy ghi sf_owner = { instance, at } và làm mới mỗi ~5 giây; quá SF_OWNER_TTL không làm mới → coi như tab đã chết.
const SF_OWNER_KEY = "sf_owner", SF_OWNER_TTL = 15000;
const SF_UI_DEFAULT = () => ({
  mode: "compact",        // compact | expanded | hidden
  prev: "compact",        // chế độ gần nhất trước khi ẩn (để mở lại đúng chế độ)
  tab: "overview",        // overview | filters | profile
  sub: "filters",         // trong tab Bộ lọc: filters | rules | flags | presets
  pos: null,              // { x, y } vị trí bảng (px so với góc trái-trên cửa sổ); null = góc mặc định
  open: {},               // phần nào đang mở rộng
  lang: "vi",             // ngôn ngữ dịch tiểu sử
  autoResume: false,      // tự tiếp tục sau khi bạn quẹt tay / khi có mạng lại (mặc định TẮT – cần bạn cho phép)
  resumeOnLoad: false,    // tự chạy lại sau khi tải lại trang (mặc định TẮT)
  telemetry: false        // gửi thống kê tổng hợp ẩn danh (mặc định TẮT)
});
const sfPad = (n) => String(n).padStart(2, "0");
const sfDayKey = (ms) => { const d = new Date(ms == null ? Date.now() : ms); return `${d.getFullYear()}-${sfPad(d.getMonth() + 1)}-${sfPad(d.getDate())}`; };
const sfNewCounters = () => ({ seen: 0, likes: 0, nopes: 0, skips: 0, errors: 0, by: {}, errs: {} });
const sfNewSession = (now) => Object.assign({ startedAt: now == null ? Date.now() : now }, sfNewCounters());
const sfNewDay = (now) => Object.assign({ date: sfDayKey(now) }, sfNewCounters());
const sfCounterMap = (o) => { const r = {}; if (o && typeof o === "object" && !Array.isArray(o)) for (const [k, v] of Object.entries(o).slice(0, 20)) if (/^[a-z_]{1,16}$/.test(k) && Number.isFinite(Number(v))) r[k] = Math.max(0, Math.min(1e6, Math.floor(Number(v)))); return r; };
// bản 6 lưu { date, likes, passes } → đọc được, "passes" là Nope
function sfNormalizeDay(raw, now) {
  const today = sfDayKey(now);
  if (!raw || typeof raw !== "object" || raw.date !== today) return sfNewDay(now);
  const n = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(1e6, Math.floor(Number(v)))) : 0);
  const likes = n(raw.likes), nopes = n(raw.nopes != null ? raw.nopes : raw.passes), skips = n(raw.skips), errors = n(raw.errors);
  return { date: today, seen: Math.max(n(raw.seen), likes + nopes + skips), likes, nopes, skips, errors, by: sfCounterMap(raw.by), errs: sfCounterMap(raw.errs) };
}
const sfInstanceId = () => sfId("i");

const SF = {
  version: "0.0.0",
  device: "",
  instance: sfInstanceId(),          // mỗi trang Tinder một mã – dùng để chỉ cho MỘT tab chạy tự quẹt
  ready: false,
  clock: () => Date.now(),           // đồng hồ duy nhất của lõi (kiểm thử thay bằng đồng hồ giả)
  store: null,                       // kho preset (sf_presets đã chuẩn hoá)
  cfg: sfDefaultConfig(),            // cấu hình của preset đang dùng (đã chuẩn hoá)
  ui: SF_UI_DEFAULT(),
  run: { state: "idle", reason: "", detail: "", since: 0, waiting: null }, // state: idle | running | paused | waiting
  session: sfNewSession(),
  day: sfNewDay(),
  log: [],
  errors: [],
  statusText: "Sẵn sàng",
  bg: { active: false, note: "" },   // chạy nền
  license: { ok: false, key: "", info: { lifetime: false, plan: "", maxDevices: 0, devices: 0 }, code: "no_key", message: "Chưa kích hoạt key.", offline: false },
  cloud: { list: [], at: 0, error: "", loading: false, latest: "", minVersion: "", notice: "", updateUrl: "", plan: "", cloudVersion: 0, syncVersion: 0, syncAt: 0 },
  recovery: null,                    // { at, session, reason } khi phiên trước bị gián đoạn
  notice: null,                      // thông báo nâng cấp từ bản 6 (hiện một lần)
  queue: [], decided: new Set(), lastShown: null,
  _bus: {}, _timers: {}
};

// ---------- bus sự kiện: settings | presets | status | profile | stats | log | license | cloud | run | ui ----------
SF.on = (topic, fn) => { (SF._bus[topic] = SF._bus[topic] || []).push(fn); return () => { SF._bus[topic] = (SF._bus[topic] || []).filter((f) => f !== fn); }; };
SF.emit = (topic, data) => { for (const fn of (SF._bus[topic] || []).slice()) { try { fn(data); } catch (e) { try { console.error("[SwipeFilter]", topic, e); } catch (_) {} } } };

// ---------- lưu trữ (có trì hoãn để không ghi liên tục) ----------
const sfArea = () => chrome.storage.local;
SF._pending = {};
SF._due = {};
// lưu "chậm": gom nhiều thay đổi liên tiếp vào MỘT lần ghi (không đặt lại bộ đếm → vẫn ghi đều đặn khi thay đổi liên tục).
// Một yêu cầu cần lưu SỚM HƠN (ví dụ đổi trạng thái chạy: ms = 0) kéo lần ghi đang chờ lên sớm; không bao giờ làm lần ghi bị hoãn thêm.
SF.saveSoon = (key, ms) => {
  SF._pending[key] = true;
  const due = Date.now() + (ms == null ? 400 : ms);
  if (SF._timers[key]) {
    if (due >= SF._due[key]) return;
    clearTimeout(SF._timers[key]);
  }
  SF._due[key] = due;
  SF._timers[key] = setTimeout(() => { SF._timers[key] = 0; SF.flushKey(key); }, Math.max(0, due - Date.now()));
};
SF.flushKey = (key) => {
  clearTimeout(SF._timers[key]);
  SF._timers[key] = 0;
  delete SF._due[key];
  if (!SF._pending[key]) return Promise.resolve();
  delete SF._pending[key];
  const val = { [SF_KEYS.presets]: () => SF.store, [SF_KEYS.ui]: () => SF.ui, [SF_KEYS.stats]: () => SF.day, [SF_KEYS.log]: () => SF.log, [SF_KEYS.errors]: () => SF.errors, [SF_KEYS.run]: () => SF.snapshotRun(), [SF_KEYS.cloud]: () => SF.cloudSnapshot() }[key];
  if (!val) return Promise.resolve();
  return Promise.resolve(sfArea().set({ [key]: val() })).catch(() => {});
};
SF.flush = () => Promise.all(Object.keys(SF._pending).map((k) => SF.flushKey(k)));

// ---------- nạp / áp dụng ----------
SF.applyStore = (store, opt) => {
  SF.store = sfStoreNormalize(store);
  const it = sfStoreActive(SF.store);
  SF.cfg = sfSanitizeConfig(it.data);
  if (!opt || opt.save !== false) SF.saveSoon(SF_KEYS.presets, 250);
  SF.emit("presets");
  SF.emit("settings");
  SF.emit("status");
  SF.emit("profile");
};
SF.activeItem = () => sfStoreActive(SF.store);
// sửa cấu hình của preset đang dùng: mutator(d) thay đổi bản sao rồi được chuẩn hoá + lưu
SF.editConfig = (mutator) => {
  const d = JSON.parse(JSON.stringify(SF.cfg));
  mutator(d);
  const r = sfStoreSetData(SF.store, SF.store.activeId, d);
  if (r.ok) SF.applyStore(r.store);
  return r.ok;
};
SF.storeOp = (fn) => { // fn(store) trả { ok, store, ... }
  const r = fn(SF.store);
  if (r && r.ok && r.store) SF.applyStore(r.store);
  return r;
};
SF.setUi = (patch, opt) => {
  Object.assign(SF.ui, patch);
  SF.saveSoon(SF_KEYS.ui, 300);
  if (!opt || opt.emit !== false) SF.emit("ui");
};
const sfCleanUi = (raw) => {
  const d = SF_UI_DEFAULT(), u = raw && typeof raw === "object" ? raw : {};
  const out = d;
  if (["compact", "expanded", "hidden"].includes(u.mode)) out.mode = u.mode;
  else if (u.collapsed === true) out.mode = "hidden"; // bản 6: thu gọn thành viên thuốc
  if (["compact", "expanded"].includes(u.prev)) out.prev = u.prev;
  if (["overview", "filters", "profile"].includes(u.tab)) out.tab = u.tab;
  if (["filters", "rules", "flags", "presets"].includes(u.sub)) out.sub = u.sub;
  if (u.pos && Number.isFinite(u.pos.x) && Number.isFinite(u.pos.y)) out.pos = { x: Math.round(u.pos.x), y: Math.round(u.pos.y) };
  if (u.open && typeof u.open === "object" && !Array.isArray(u.open)) out.open = Object.fromEntries(Object.entries(u.open).slice(0, 40).filter(([k, v]) => /^[\w-]{1,24}$/.test(k) && typeof v === "boolean"));
  if (/^[a-z]{2}$/.test(String(u.lang))) out.lang = u.lang;
  for (const k of ["autoResume", "resumeOnLoad", "telemetry"]) if (typeof u[k] === "boolean") out[k] = u[k];
  return out;
};
SF.load = async (now) => {
  now = now == null ? SF.clock() : now;
  const area = sfArea();
  const o = await area.get([SF_KEYS.ui, SF_KEYS.stats, SF_KEYS.log, SF_KEYS.errors, SF_KEYS.run, SF_KEYS.cloud, SF_OWNER_KEY]);
  const loaded = await sfStoreLoad(area, now);
  SF.store = loaded.store;
  SF.cfg = sfSanitizeConfig(sfStoreActive(SF.store).data);
  if (SF.store.notice) SF.notice = SF.store.notice;
  SF.ui = sfCleanUi(o[SF_KEYS.ui]);
  SF.day = sfNormalizeDay(o[SF_KEYS.stats], now);
  SF.log = Array.isArray(o[SF_KEYS.log]) ? o[SF_KEYS.log].filter((e) => e && typeof e === "object").slice(0, SF_LOG_MAX) : [];
  SF.errors = Array.isArray(o[SF_KEYS.errors]) ? o[SF_KEYS.errors].filter((e) => e && typeof e === "object").slice(0, SF_ERR_MAX) : [];
  const c = o[SF_KEYS.cloud];
  if (c && typeof c === "object") Object.assign(SF.cloud, { list: Array.isArray(c.list) ? c.list.slice(0, 50) : [], at: Number(c.at) || 0, latest: String(c.latest || ""), minVersion: String(c.minVersion || ""), notice: String(c.notice || ""), updateUrl: String(c.updateUrl || ""), plan: String(c.plan || ""), cloudVersion: Number(c.cloudVersion) || 0, syncVersion: Number(c.syncVersion) || 0, syncAt: Number(c.syncAt) || 0 });
  const r = o[SF_KEYS.run];
  // phiên trước bị gián đoạn (tải lại trang / đóng tab): chỉ NHẮC, không tự chạy lại trừ khi người dùng đã cho phép.
  // Nếu phiên đó vẫn đang được một tab khác giữ quyền và làm mới đều đặn thì nó KHÔNG bị gián đoạn → không nhắc (tránh báo nhầm khi mở thêm tab).
  const own = o[SF_OWNER_KEY];
  const aliveElsewhere = !!(own && typeof own === "object" && r && own.instance === r.instance && now - (Number(own.at) || 0) < SF_OWNER_TTL);
  if (r && typeof r === "object" && ["running", "paused", "waiting"].includes(r.state) && r.instance !== SF.instance && now - (Number(r.updatedAt) || 0) < 30 * 60e3 && !aliveElsewhere) {
    SF.recovery = { at: Number(r.updatedAt) || 0, reason: String(r.reason || ""), state: r.state, session: Object.assign(sfNewSession(r.startedAt), sfCleanSession(r.session)), instance: r.instance };
  }
  SF.session = sfNewSession(now);
  SF.ready = true;
  return loaded;
};
function sfCleanSession(s) {
  const n = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(1e6, Math.floor(Number(v)))) : 0);
  s = s && typeof s === "object" ? s : {};
  return { seen: n(s.seen), likes: n(s.likes), nopes: n(s.nopes), skips: n(s.skips), errors: n(s.errors), by: sfCounterMap(s.by), errs: sfCounterMap(s.errs) };
}
// phần của SF.cloud được lưu lại (không lưu trạng thái tạm như loading / error)
SF.cloudSnapshot = () => { const c = SF.cloud; return { list: c.list.slice(0, 20), at: c.at, latest: c.latest, minVersion: c.minVersion, notice: c.notice, updateUrl: c.updateUrl, plan: c.plan, cloudVersion: c.cloudVersion, syncVersion: c.syncVersion, syncAt: c.syncAt }; };
SF.snapshotRun = () => ({
  instance: SF.instance, state: SF.run.state, reason: SF.run.reason, startedAt: SF.session.startedAt, updatedAt: SF.clock(), presetId: SF.store ? SF.store.activeId : "",
  session: { seen: SF.session.seen, likes: SF.session.likes, nopes: SF.session.nopes, skips: SF.session.skips, errors: SF.session.errors, by: SF.session.by, errs: SF.session.errs }
});

// ---------- thống kê / nhật ký / lỗi ----------
const sfBumpMap = (m, k) => { if (k && /^[a-z_]{1,16}$/.test(k)) m[k] = Math.min(1e6, (m[k] || 0) + 1); };
// sau mỗi thay đổi số đếm: lưu thống kê ngày; nếu đang chạy thì cập nhật luôn ảnh chụp trạng thái (để phục hồi có số liệu mới)
const sfCountsChanged = () => {
  SF.saveSoon(SF_KEYS.stats, 600);
  if (SF.run.state !== "idle") SF.saveSoon(SF_KEYS.run, 1500);
  SF.emit("stats");
};
// kind: like | nope | skip ; code: lý do (redflag, distance, age, keyword, photos, bio, missing, rule, profile_age, default, limit)
SF.countDecision = (kind, code) => {
  const day = (SF.day = sfNormalizeDay(SF.day, SF.clock())); // sang ngày mới thì tự về 0
  for (const c of [day, SF.session]) {
    c.seen++;
    c[kind === "like" ? "likes" : kind === "nope" ? "nopes" : "skips"]++;
    sfBumpMap(c.by, code);
  }
  sfCountsChanged();
};
// hành động bấm tay từ bảng (không tính "đã xét" lần nữa vì hồ sơ đó đã được tính khi Skip)
SF.countAction = (kind) => {
  const day = (SF.day = sfNormalizeDay(SF.day, SF.clock()));
  for (const c of [day, SF.session]) c[kind === "like" ? "likes" : "nopes"]++;
  sfCountsChanged();
};
// ghi nhận một lý do dừng (ví dụ "limit") vào bộ đếm theo lý do
SF.countReason = (code) => {
  const day = (SF.day = sfNormalizeDay(SF.day, SF.clock()));
  for (const c of [day, SF.session]) sfBumpMap(c.by, code);
  sfCountsChanged();
};
SF.clearRecovery = () => { SF.recovery = null; SF.emit("run"); };
SF.countError = (code) => {
  const day = (SF.day = sfNormalizeDay(SF.day, SF.clock()));
  for (const c of [day, SF.session]) { c.errors++; sfBumpMap(c.errs, code); }
  sfCountsChanged();
};
SF.resetSession = () => { SF.session = sfNewSession(SF.clock()); SF.saveSoon(SF_KEYS.run, 500); SF.emit("stats"); };
SF.pushLog = (e) => {
  SF.log.unshift(e);
  if (SF.log.length > SF_LOG_MAX) SF.log.length = SF_LOG_MAX;
  SF.saveSoon(SF_KEYS.log, 800);
  SF.emit("log");
};
SF.clearLog = () => { SF.log = []; SF.saveSoon(SF_KEYS.log, 50); SF.emit("log"); };
// lỗi có cấu trúc: { t, code, message, detail, profile?, method?, state }
SF.pushError = (code, message, detail) => {
  const e = { t: SF.clock(), code, message: String(message || "").slice(0, 200), detail: String(detail || "").slice(0, 300), state: SF.run.state, preset: SF.store ? sfStoreActive(SF.store).name : "" };
  SF.errors.unshift(e);
  if (SF.errors.length > SF_ERR_MAX) SF.errors.length = SF_ERR_MAX;
  SF.countError(code);
  SF.saveSoon(SF_KEYS.errors, 800);
  SF.emit("log");
  return e;
};
SF.clearErrors = () => { SF.errors = []; SF.saveSoon(SF_KEYS.errors, 50); SF.emit("log"); };
SF.setStatus = (text) => { SF.statusText = text; SF.emit("status"); SF.emit("profile"); };
SF.queued = () => SF.queue.filter((p) => !SF.decided.has(p.id)).length;
