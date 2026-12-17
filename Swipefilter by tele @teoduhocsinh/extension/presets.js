// SwipeFilter 7 – KHO PRESET cục bộ: tạo / đổi tên / sao chép / xoá / đặt mặc định / chuyển / nhập – xuất JSON / dùng preset cloud / đồng bộ.
// Thuần logic (không chrome.*, không DOM). Cần nạp SAU engine.js (dùng chung phạm vi toàn cục như các content script khác).
// Nguyên tắc:
//   • Local trước: preset nằm trong chrome.storage.local (khoá sf_presets); cloud chỉ là bản sao / đồng bộ tuỳ chọn.
//   • KHÔNG BAO GIỜ ghi đè preset cá nhân: preset cloud luôn thành một BẢN SAO MỚI; đồng bộ chỉ thêm bản mới, không sửa / xoá bản đang có.
//   • Mọi dữ liệu từ ngoài (tệp JSON, máy chủ) đều qua sfValidatePreset (kiểm tra chặt) trước khi vào kho.
"use strict";

const SF_STORE_KEY = "sf_presets";
const SF_STORE_MAX = 50;
const SF_SYNC_MAX = 62 * 1024; // máy chủ nhận tối đa 64 KB / người dùng
const SF_ORIGINS = ["local", "template", "cloud", "import", "migrated", "sync"];
const SF_ORIGIN_LABEL = { local: "Của tôi", template: "Từ mẫu", cloud: "Từ cloud", import: "Nhập tệp", migrated: "Từ bản 6", sync: "Đồng bộ" };

// mẫu dựng sẵn – GIỐNG HỆT preset mẫu của máy chủ (cloud/src/65-presets.js), để dùng được cả khi không có mạng
const SF_TEMPLATES = (() => {
  const mk = (patch) => {
    const b = sfDefaultConfig();
    for (const k of Object.keys(patch)) b[k] = k === "filters" ? Object.fromEntries(Object.entries(b.filters).map(([n, v]) => [n, Object.assign({}, v, patch.filters[n] || {})])) : patch[k];
    return b;
  };
  const cond = (field, o) => Object.assign({ field, min: "", max: "", op: "", value: "" }, o);
  return [
    { id: "new30", name: "Hồ sơ mới ≤ 30 ngày", description: "Giữ cách lọc gốc của SwipeFilter: hồ sơ tạo chưa quá 30 ngày → Like, quá 30 ngày → Nope. Hợp khi muốn ưu tiên người mới tham gia.",
      data: mk({ filters: { profileAge: { enabled: true, days: 30, below: "like", above: "nope", missing: "ignore" } }, defaultAction: "nope" }) },
    { id: "safe", name: "An toàn – lọc cờ đỏ", description: "Bỏ (Nope) hồ sơ có dấu hiệu quảng cáo / lừa đảo trong tiểu sử; còn lại chờ bạn tự quyết (Skip). Sửa danh sách từ khoá cho hợp ý bạn.",
      data: mk({ redFlags: [
        { id: "rf-scam", enabled: true, name: "Dẫn sang app khác / quảng cáo", severity: "high", action: "nope",
          conditions: [cond("anyText", { op: "has", value: "telegram, whatsapp, zalo, wechat, crypto, forex, bitcoin, onlyfans, cashapp, sugar daddy, link in bio" })] },
        { id: "rf-nobio-onephoto", enabled: true, name: "1 ảnh và không có tiểu sử", severity: "medium", action: "nope",
          conditions: [cond("photoCount", { max: "1" }), cond("bio", { op: "empty" })] }
      ], defaultAction: "skip" }) },
    { id: "nearby", name: "Gần nhà ≤ 20 km", description: "Chỉ xét hồ sơ trong 20 km và tuổi 18–40; hồ sơ không rõ khoảng cách / tuổi thì Bỏ qua để bạn tự xem. Ngoài khoảng → Nope.",
      data: mk({ filters: { distance: { enabled: true, maxKm: 20, missing: "skip" }, age: { enabled: true, min: 18, max: 40, missing: "skip" } }, defaultAction: "like" }) },
    { id: "complete", name: "Hồ sơ đầy đặn", description: "Like hồ sơ có từ 3 ảnh và tiểu sử từ 20 ký tự; hồ sơ sơ sài → Nope.",
      data: mk({ rules: [{ id: "rule-complete", enabled: true, name: "≥ 3 ảnh và bio ≥ 20 ký tự", priority: 50, join: "and", action: "like",
        conditions: [cond("photoCount", { min: "3" }), cond("bioLength", { min: "20" })] }], defaultAction: "nope" }) }
  ];
})();

// ---------- dựng / chuẩn hoá ----------
const sfClone = (x) => JSON.parse(JSON.stringify(x));
const sfErr = (error, extra) => Object.assign({ ok: false, error }, extra);
function sfUniqueName(items, name, exceptId) {
  const base = sfStr(name, SF_MAX.name) || "Preset";
  const taken = new Set(items.filter((x) => x.id !== exceptId).map((x) => sfNorm(x.name)));
  if (!taken.has(sfNorm(base))) return base;
  for (let i = 2; i < 300; i++) {
    const cand = `${base.slice(0, SF_MAX.name - 6)} (${i})`;
    if (!taken.has(sfNorm(cand))) return cand;
  }
  return `${base.slice(0, 40)} ${sfId("x")}`;
}
function sfFreshId(items) {
  const used = new Set(items.map((x) => x.id));
  let id = sfId("p");
  while (used.has(id)) id = sfId("p");
  return id;
}
function sfMakeItem(o, now, items, keepName) {
  const cv = Number(o.cloudVersion);
  return {
    id: typeof o.id === "string" && /^[A-Za-z0-9_-]{1,24}$/.test(o.id) && !items.some((x) => x.id === o.id) ? o.id : sfFreshId(items),
    name: keepName ? sfStr(o.name, SF_MAX.name) || "Preset" : sfUniqueName(items, o.name),
    description: sfStr(o.description, SF_MAX.desc),
    origin: SF_ORIGINS.includes(o.origin) ? o.origin : "local",
    cloudId: sfStr(o.cloudId, 40).replace(/[^\w.-]/g, ""),
    cloudVersion: Number.isInteger(cv) && cv >= 0 && cv < 1e9 ? cv : 0,
    createdAt: Number.isFinite(o.createdAt) ? o.createdAt : now,
    updatedAt: Number.isFinite(o.updatedAt) ? o.updatedAt : now,
    data: sfSanitizeConfig(o.data)
  };
}
// Chuẩn hoá dữ liệu đọc từ storage (hỏng / thiếu → sửa mềm, KHÔNG làm mất preset hợp lệ). Idempotent.
function sfStoreNormalize(raw, now) {
  now = Number.isFinite(now) ? now : Date.now();
  const r = sfIsObj(raw) ? raw : {};
  const items = [];
  for (const it of (Array.isArray(r.items) ? r.items : []).slice(0, SF_STORE_MAX)) {
    if (!sfIsObj(it)) continue;
    items.push(sfMakeItem(it, now, items, true)); // giữ nguyên tên đã lưu (không tự đổi khi trùng)
  }
  if (!items.length) items.push(sfMakeItem({ name: "Cấu hình của tôi", data: sfDefaultConfig(), origin: "local" }, now, []));
  const ids = new Set(items.map((x) => x.id));
  const defaultId = ids.has(r.defaultId) ? r.defaultId : items[0].id;
  const activeId = ids.has(r.activeId) ? r.activeId : defaultId;
  const out = { v: 1, activeId, defaultId, items };
  if (sfIsObj(r.notice) && Array.isArray(r.notice.lines) && r.notice.lines.length) out.notice = { at: Number(r.notice.at) || now, lines: r.notice.lines.slice(0, 10).map((x) => sfStr(x, 300)).filter(Boolean) };
  return out;
}
// Lần đầu chạy bản 7: có dữ liệu bản 6 (sf_filters) thì chuyển đổi, không thì tạo cấu hình trống.
function sfStoreInit(legacyFilters, now) {
  now = Number.isFinite(now) ? now : Date.now();
  if (sfIsObj(legacyFilters) && Object.keys(legacyFilters).length) {
    const m = sfMigrateV6(legacyFilters);
    const store = sfStoreNormalize({ items: [sfMakeItem({ name: "Cấu hình của tôi", description: "Chuyển từ SwipeFilter 6", data: m.data, origin: "migrated" }, now, [])] }, now);
    store.notice = { at: now, lines: ["Đã nâng cấp lên SwipeFilter 7: toàn bộ cài đặt cũ của bạn được giữ lại trong preset “Cấu hình của tôi”.", ...m.notes].slice(0, 10) };
    return store;
  }
  return sfStoreNormalize(null, now);
}

// ---------- truy vấn ----------
const sfStoreGet = (store, id) => store.items.find((x) => x.id === id) || null;
const sfStoreActive = (store) => sfStoreGet(store, store.activeId) || store.items[0];

// ---------- thao tác (trả về { ok, store, id? } hoặc { ok:false, error }) – không sửa đối tượng đầu vào ----------
function sfStoreCreate(store, o, now) {
  now = Number.isFinite(now) ? now : Date.now();
  if (store.items.length >= SF_STORE_MAX) return sfErr(`Tối đa ${SF_STORE_MAX} preset. Hãy xoá bớt preset không dùng.`);
  const s = sfClone(store);
  const item = sfMakeItem(o, now, s.items);
  s.items.push(item);
  return { ok: true, store: s, id: item.id };
}
function sfStoreCopy(store, id, now) {
  const src = sfStoreGet(store, id);
  if (!src) return sfErr("Không tìm thấy preset.");
  return sfStoreCreate(store, { name: `${src.name.slice(0, SF_MAX.name - 12)} (bản sao)`, description: src.description, data: src.data, origin: "local" }, now);
}
function sfStoreRename(store, id, name, description, now) {
  const s = sfClone(store);
  const it = sfStoreGet(s, id);
  if (!it) return sfErr("Không tìm thấy preset.");
  const nm = sfStr(name, SF_MAX.name);
  if (!nm) return sfErr("Tên preset không được để trống.");
  it.name = sfUniqueName(s.items, nm, id);
  if (description !== undefined) it.description = sfStr(description, SF_MAX.desc);
  it.updatedAt = Number.isFinite(now) ? now : Date.now();
  return { ok: true, store: s, id };
}
// thay dữ liệu cấu hình của một preset (UI sửa bộ lọc → gọi hàm này); dữ liệu luôn được chuẩn hoá
function sfStoreSetData(store, id, data, now) {
  const s = sfClone(store);
  const it = sfStoreGet(s, id);
  if (!it) return sfErr("Không tìm thấy preset.");
  it.data = sfSanitizeConfig(data);
  it.updatedAt = Number.isFinite(now) ? now : Date.now();
  return { ok: true, store: s, id };
}
function sfStoreDelete(store, id) {
  if (!sfStoreGet(store, id)) return sfErr("Không tìm thấy preset.");
  if (store.items.length <= 1) return sfErr("Phải còn ít nhất một preset – hãy tạo preset khác trước khi xoá.");
  const s = sfClone(store);
  s.items = s.items.filter((x) => x.id !== id);
  if (s.defaultId === id) s.defaultId = s.items[0].id;
  if (s.activeId === id) s.activeId = s.defaultId;
  return { ok: true, store: s };
}
function sfStoreSetDefault(store, id) {
  if (!sfStoreGet(store, id)) return sfErr("Không tìm thấy preset.");
  return { ok: true, store: Object.assign(sfClone(store), { defaultId: id }) };
}
function sfStoreSwitch(store, id) {
  if (!sfStoreGet(store, id)) return sfErr("Không tìm thấy preset.");
  return { ok: true, store: Object.assign(sfClone(store), { activeId: id }) };
}
function sfStoreDismissNotice(store) {
  const s = sfClone(store);
  delete s.notice;
  return { ok: true, store: s };
}

// ---------- nhập / xuất JSON (cùng định dạng với nút “Tải JSON” của trang quản trị) ----------
function sfStoreExportText(item) {
  return JSON.stringify(Object.assign({ name: item.name, description: item.description }, sfClone(item.data)), null, 2);
}
function sfStoreImport(store, text, now) {
  if (typeof text !== "string") return sfErr("Không đọc được nội dung tệp.");
  text = text.replace(/^﻿/, "");
  if (text.length > SF_MAX.bytes * 2 + 4096) return sfErr("Tệp quá lớn (preset tối đa 32 KB).");
  const v = sfValidatePreset(text, { allowIncomplete: true }); // tệp do chính bạn xuất ra có thể chứa luật / cờ đang điền dở – vẫn nhập được (mục đó bị bỏ qua cho tới khi điền đủ)
  if (!v.ok) return sfErr("Preset không hợp lệ: " + v.problems.slice(0, 3).join(" "), { problems: v.problems });
  return sfStoreCreate(store, { name: v.name || "Preset nhập", description: v.description, data: v.data, origin: "import" }, now);
}

// ---------- preset cloud: luôn tạo BẢN SAO mới, không bao giờ ghi đè ----------
// cp = { id, name, description, version, data } từ /api/presets
function sfStoreFromCloud(store, cp, now) {
  if (!sfIsObj(cp) || !cp.id) return sfErr("Dữ liệu preset cloud không hợp lệ.");
  const v = sfValidatePreset(cp.data);
  if (!v.ok) return sfErr("Preset cloud không hợp lệ nên không được dùng: " + v.problems.slice(0, 2).join(" "), { problems: v.problems });
  const ver = Number(cp.version) || 0;
  const dup = store.items.find((x) => x.cloudId === String(cp.id) && x.cloudVersion === ver);
  if (dup) return sfErr("Bạn đã có bản sao của phiên bản này.", { code: "exists", id: dup.id });
  return sfStoreCreate(store, { name: cp.name, description: cp.description, data: v.data, origin: "cloud", cloudId: String(cp.id), cloudVersion: ver }, now);
}
// trạng thái từng preset cloud so với kho cục bộ: đã có bản sao chưa, có phiên bản mới hơn không
function sfStoreCloudStatus(store, cloudList) {
  return (Array.isArray(cloudList) ? cloudList : []).filter((c) => sfIsObj(c) && c.id).map((c) => {
    const copies = store.items.filter((x) => x.cloudId === String(c.id)).sort((a, b) => b.cloudVersion - a.cloudVersion);
    const latest = copies[0] || null;
    const valid = sfValidatePreset(c.data).ok;
    return { cloud: c, valid, copy: latest, hasCopy: !!latest, hasNewer: !!latest && (Number(c.version) || 0) > latest.cloudVersion, sameVersion: !!latest && (Number(c.version) || 0) === latest.cloudVersion };
  });
}

// ---------- đồng bộ cloud tuỳ chọn (/api/sync, 1 tệp JSON ≤ 64 KB cho mỗi key) ----------
function sfStoreToSyncDoc(store) {
  const doc = { v: 1, defaultId: store.defaultId, activeId: store.activeId, items: store.items.map((x) => ({ id: x.id, name: x.name, description: x.description, origin: x.origin, cloudId: x.cloudId, cloudVersion: x.cloudVersion, createdAt: x.createdAt, updatedAt: x.updatedAt, data: x.data })) };
  const size = JSON.stringify(doc).length;
  return { doc, size, tooBig: size > SF_SYNC_MAX };
}
const sfCanon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
// Gộp dữ liệu cloud vào kho: CHỈ THÊM. Preset trùng id mà khác nội dung → thêm thành bản sao “(cloud)”, bản cục bộ giữ nguyên.
// activeId / defaultId của máy này không bị đụng. Trả về { store, added, copies, same, skipped }.
function sfStoreMergeRemote(store, remote, now) {
  now = Number.isFinite(now) ? now : Date.now();
  const res = { store, added: 0, copies: 0, same: 0, skipped: 0 };
  if (!sfIsObj(remote) || remote.v !== 1 || !Array.isArray(remote.items)) return Object.assign(res, { error: "Dữ liệu cloud không đúng định dạng." });
  let s = sfClone(store);
  for (const it of remote.items.slice(0, SF_STORE_MAX)) {
    if (!sfIsObj(it)) { res.skipped++; continue; }
    const v = sfValidatePreset(it.data, { allowLegacy: true, allowIncomplete: true });
    if (!v.ok || s.items.length >= SF_STORE_MAX) { res.skipped++; continue; }
    const local = typeof it.id === "string" ? s.items.find((x) => x.id === it.id) : null;
    const baseName = (n) => sfNorm(String(n == null ? "" : n).replace(/\s*\(cloud\)$/i, ""));
    const same = s.items.find((x) => sfCanon(x.data) === sfCanon(v.data) && (x.id === it.id || baseName(x.name) === baseName(it.name)));
    if (same) { res.same++; continue; }
    const base = { name: local ? `${sfStr(it.name, SF_MAX.name - 8) || "Preset"} (cloud)` : it.name, description: it.description, data: v.data, origin: "sync", cloudId: it.cloudId, cloudVersion: it.cloudVersion, createdAt: it.createdAt, updatedAt: it.updatedAt };
    s.items.push(sfMakeItem(local ? base : Object.assign({ id: it.id }, base), now, s.items));
    local ? res.copies++ : res.added++;
  }
  res.store = s;
  return res;
}

// ---------- lưu trữ: area = chrome.storage.local (hoặc đối tượng giả có get / set trả Promise) ----------
async function sfStoreLoad(area, now) {
  const got = await area.get([SF_STORE_KEY, "sf_filters"]);
  if (sfIsObj(got[SF_STORE_KEY])) return { store: sfStoreNormalize(got[SF_STORE_KEY], now), fresh: false };
  const store = sfStoreInit(got.sf_filters, now); // sf_filters (bản 6) được GIỮ NGUYÊN trong storage để có thể quay lại bản cũ
  await area.set({ [SF_STORE_KEY]: store });
  return { store, fresh: true, migrated: sfIsObj(got.sf_filters) && Object.keys(got.sf_filters).length > 0 };
}
async function sfStoreSave(area, store) {
  const s = sfStoreNormalize(store);
  await area.set({ [SF_STORE_KEY]: s });
  return s;
}
