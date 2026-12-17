// SwipeFilter 7 – KẾT NỐI MÁY CHỦ: key kích hoạt, kiểm tra phiên bản, preset mẫu trên cloud, đồng bộ preset cá nhân,
// dịch tiểu sử (chỉ khi bạn bấm) và thống kê ẩn danh (TUỲ CHỌN, mặc định tắt).
// Mọi cuộc gọi đi qua service worker (background.js, lệnh "api") để không bị trang Tinder chặn. Extension KHÔNG giữ khoá bí mật nào:
// khoá dịch vụ dịch và token Telegram chỉ nằm ở máy chủ. Không bao giờ gửi tên / ảnh / tiểu sử hồ sơ Tinder lên máy chủ
// (ngoại lệ DUY NHẤT: đoạn tiểu sử bạn chủ động bấm “Dịch” – máy chủ dịch xong là bỏ, không lưu).
"use strict";

const SF_LIC_KEY = "sf_lic";
const sfSemverParts = (v) => { const m = String(v || "").trim().match(/^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})/); return m ? [+m[1], +m[2], +m[3]] : null; };
// so sánh phiên bản dạng x.y.z: -1 (a < b), 0 (bằng / không đọc được), 1 (a > b)
function sfSemverCmp(a, b) {
  const x = sfSemverParts(a), y = sfSemverParts(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
// Thông tin cập nhật để hiện trên bảng: kind = blocked (máy chủ chặn bản này) | old (thấp hơn bản tối thiểu) | new (có bản mới) | none
function sfUpdateInfo(cloud, version, licenseCode) {
  const c = cloud || {};
  const url = /^https:\/\/[^\s]{4,280}$/.test(String(c.updateUrl || "")) ? c.updateUrl : "";
  const base = { latest: c.latest || "", min: c.minVersion || "", notice: c.notice || "", url, current: version };
  if (licenseCode === "update_required") return Object.assign(base, { kind: "blocked" });
  if (c.minVersion && sfSemverCmp(version, c.minVersion) < 0) return Object.assign(base, { kind: "old" });
  if (c.latest && sfSemverCmp(version, c.latest) < 0) return Object.assign(base, { kind: "new" });
  return Object.assign(base, { kind: "none" });
}

// d = { send(msg) → Promise<phản hồi>, area (chrome.storage.local), now, label(), timer:{set,clear} }
function sfCreateCloud(d) {
  const send = d.send;
  const area = d.area;
  const now = d.now || (() => Date.now());
  const label = d.label || (() => "");
  const timer = d.timer || { set: (f, ms) => setTimeout(f, ms), clear: (id) => clearTimeout(id) };
  const NO_LICENSE = () => ({ ok: true, key: "SF-LOCAL-UNLOCKED", info: { lifetime: true, plan: "pro", maxDevices: 999, devices: 1 }, code: "", message: "", offline: false });
  const NETWORK = { ok: false, code: "network", message: "Không kết nối được máy chủ" };
  const short = (v, n) => String(v == null ? "" : v).slice(0, n);
  const OLD_SERVER_MSG = "Máy chủ chưa hỗ trợ chức năng này (đang chạy bản cũ). Liên hệ người bán.";
  const isOldServer = (r) => !!r && r.code === "not_found" && /đường dẫn/i.test(String(r.message || ""));
  const failMsg = (r, fallback) => (isOldServer(r) ? OLD_SERVER_MSG : short(r && r.message, 200) || fallback);
  const failCode = (r) => (isOldServer(r) ? "old_server" : (r && r.code) || "network");
  let checkTimer = 0, usageAt = 0, usageSig = "", inflight = null;

  const persistCloud = () => SF.saveSoon(SF_KEYS.cloud, 300);

  // ---------- gọi máy chủ (qua service worker) ----------
  async function api(path, body, opt) {
    const key = opt && opt.key != null ? opt.key : SF.license.key;
    let r = null;
    try { r = await send({ cmd: "api", path, body: Object.assign({}, body, key ? { key } : {}) }); } catch (_) { r = null; }
    if (!r || typeof r !== "object" || Array.isArray(r)) r = Object.assign({}, NETWORK);
    noteBase(r);
    return r;
  }
  function noteBase(r) {
    if (!("minVersion" in r) && !("latest" in r) && !("notice" in r)) return;
    const c = SF.cloud;
    const ver = (v) => (/^[0-9.]{1,20}$/.test(String(v || "")) ? String(v) : "");
    const next = {
      latest: ver(r.latest), minVersion: ver(r.minVersion), notice: short(r.notice, 300),
      updateUrl: /^https:\/\/[^\s]{4,280}$/.test(String(r.updateUrl || "")) ? String(r.updateUrl) : "",
      plan: /^[\w.-]{0,40}$/.test(String(r.plan || "")) ? String(r.plan || "") : c.plan,
      cloudVersion: Number.isFinite(Number(r.cloud)) ? Number(r.cloud) : c.cloudVersion
    };
    if (Object.keys(next).every((k) => c[k] === next[k])) return;
    Object.assign(c, next);
    persistCloud();
    SF.emit("cloud");
  }

  // ---------- key kích hoạt (gọi qua service worker -> máy chủ) ----------
  const getLic = async () => { try { return (await area.get(SF_LIC_KEY))[SF_LIC_KEY] || null; } catch (_) { return null; } };
  const setLic = async (v) => { try { await area.set({ [SF_LIC_KEY]: v }); } catch (_) {} };

  function buildLicenseState(key, r, offline) {
    return {
      ok: !!r.ok,
      key,
      info: {
        lifetime: !!r.lifetime,
        plan: /^[\w.-]{1,40}$/.test(String(r.plan || "")) ? String(r.plan) : "basic30d",
        maxDevices: Number.isFinite(Number(r.maxDevices)) ? Number(r.maxDevices) : 1,
        devices: Number.isFinite(Number(r.devices)) ? Number(r.devices) : 1,
        expiresAt: r.expiresAt || null
      },
      code: short(r.code, 40),
      message: short(r.message, 200),
      offline: !!offline
    };
  }

  async function serverCall(op, key) {
    const path = op === "activate" ? "/api/activate" : "/api/check";
    return await api(path, { label: label() }, { key });
  }

  async function applyResult(r, key) {
    if (r && r.ok) {
      const st = buildLicenseState(key, r, false);
      await setLic({ key, checkedAt: now(), data: st });
      SF.license = st;
      SF.emit("license");
      return SF.license;
    }
    const cached = await getLic();
    if (r && r.code === "network" && cached && cached.data && cached.data.ok && now() - (cached.checkedAt || 0) < 86400e3) {
      SF.license = Object.assign({}, cached.data, { offline: true, message: "Đang dùng tạm trạng thái ngoại tuyến." });
      SF.emit("license");
      return SF.license;
    }
    SF.license = {
      ok: false,
      key,
      info: { lifetime: false, plan: "", maxDevices: 0, devices: 0 },
      code: failCode(r),
      message: failMsg(r, "Key không hợp lệ hoặc đã hết hạn."),
      offline: false
    };
    SF.emit("license");
    return SF.license;
  }

  function adoptStored(nv) {
    if (nv && nv.data && typeof nv.data === "object") {
      SF.license = nv.data;
      SF.emit("license");
    }
  }

  async function activate(key) {
    const k = String(key || "").trim().toUpperCase();
    if (!k) {
      SF.license = { ok: false, key: "", info: { lifetime: false, plan: "", maxDevices: 0, devices: 0 }, code: "empty_key", message: "Vui lòng nhập key kích hoạt.", offline: false };
      SF.emit("license");
      return SF.license;
    }
    const r = await serverCall("activate", k);
    return await applyResult(r, k);
  }

  async function recheck() {
    const cached = await getLic();
    const k = (SF.license && SF.license.key) || (cached && cached.key) || "";
    if (!k) return SF.license;
    const r = await serverCall("check", k);
    return await applyResult(r, k);
  }

  async function deactivate() {
    await area.remove(SF_LIC_KEY);
    SF.license = { ok: false, key: "", info: { lifetime: false, plan: "", maxDevices: 0, devices: 0 }, code: "deactivated", message: "Đã gỡ key khỏi thiết bị này.", offline: false };
    timer.clear(checkTimer);
    SF.emit("license");
  }

  async function ensureFresh() {
    const cached = await getLic();
    if (cached && cached.data && now() - (cached.checkedAt || 0) < 12 * 3600e3) {
      SF.license = cached.data;
      return SF.license;
    }
    return await recheck();
  }

  async function scheduleCheck() {
    timer.clear(checkTimer);
    checkTimer = timer.set(() => { recheck().catch(() => {}); }, 6 * 3600e3);
  }

  async function init() {
    const cached = await getLic();
    if (cached && cached.data) {
      SF.license = cached.data;
      SF.emit("license");
      scheduleCheck();
    } else {
      SF.license = { ok: false, key: "", info: { lifetime: false, plan: "", maxDevices: 0, devices: 0 }, code: "no_key", message: "Chưa kích hoạt key.", offline: false };
      SF.emit("license");
    }
    try { await area.remove("sf_license"); } catch (_) {}
  }

  // ---------- preset mẫu trên cloud ----------
  const cleanCloudPreset = (p) => {
    if (!sfIsObj(p) || !p.id || !sfIsObj(p.data)) return null;
    if (JSON.stringify(p.data).length > SF_MAX.bytes * 2) return null;
    return { id: short(p.id, 60), name: short(p.name, SF_MAX.name), description: short(p.description, SF_MAX.desc), version: Number.isFinite(Number(p.version)) ? Number(p.version) : 0, data: p.data, defaultForPlan: !!p.defaultForPlan };
  };
  async function loadCloudPresets() {
    SF.cloud.loading = true; SF.cloud.error = "";
    SF.emit("cloud");
    const r = await api("/api/presets", {});
    SF.cloud.loading = false;
    if (r.ok && Array.isArray(r.presets)) {
      SF.cloud.list = r.presets.map(cleanCloudPreset).filter(Boolean).slice(0, 50);
      SF.cloud.at = now();
      SF.cloud.error = "";
      persistCloud();
    } else SF.cloud.error = failMsg(r, "Không tải được danh sách preset từ cloud.");
    SF.emit("cloud");
    return r;
  }
  function useCloudPreset(cloudId, opt) {
    const cp = SF.cloud.list.find((x) => String(x.id) === String(cloudId));
    if (!cp) return { ok: false, error: "Không tìm thấy preset trên cloud – hãy tải lại danh sách." };
    let r = SF.storeOp((s) => sfStoreFromCloud(s, cp, now()));
    if (!r.ok && r.code === "exists") r = { ok: true, id: r.id, existed: true };
    if (r.ok && opt && opt.activate) SF.storeOp((s) => sfStoreSwitch(s, r.id));
    return r;
  }
  const cloudStatus = () => sfStoreCloudStatus(SF.store, SF.cloud.list);

  // ---------- đồng bộ preset cá nhân (TUỲ CHỌN, chỉ khi bạn bấm) ----------
  async function syncPull() {
    const r = await api("/api/sync", { op: "get" });
    if (!r.ok) return { ok: false, code: failCode(r), message: failMsg(r, "Không đồng bộ được.") };
    SF.cloud.syncVersion = Number(r.version) || 0;
    if (!r.data) { persistCloud(); SF.emit("cloud"); return { ok: true, empty: true, version: SF.cloud.syncVersion, added: 0, copies: 0, same: 0, skipped: 0 }; }
    const m = sfStoreMergeRemote(SF.store, r.data, now());
    if (m.error) return { ok: false, code: "bad_data", message: m.error };
    if (m.added || m.copies) SF.applyStore(m.store);
    SF.cloud.syncAt = now();
    persistCloud();
    SF.emit("cloud");
    return { ok: true, version: SF.cloud.syncVersion, added: m.added, copies: m.copies, same: m.same, skipped: m.skipped };
  }
  async function syncPush() {
    const { doc, size, tooBig } = sfStoreToSyncDoc(SF.store);
    if (tooBig) return { ok: false, code: "too_big", message: `Kho preset quá lớn để đồng bộ (${Math.round(size / 1024)} KB, tối đa ${Math.round(SF_SYNC_MAX / 1024)} KB). Hãy xoá bớt preset.` };
    const r = await api("/api/sync", { op: "put", data: doc, baseVersion: SF.cloud.syncVersion || 0 });
    if (r.ok) { SF.cloud.syncVersion = Number(r.version) || 0; SF.cloud.syncAt = now(); persistCloud(); SF.emit("cloud"); return { ok: true, version: SF.cloud.syncVersion }; }
    if (r.code === "conflict") return { ok: false, code: "conflict", message: "Cloud có bản mới hơn (từ máy khác). Hãy bấm “Tải về từ cloud” để gộp trước, rồi đẩy lên lại." };
    return { ok: false, code: failCode(r), message: failMsg(r, "Không đồng bộ được.") };
  }
  async function syncNow() {
    const a = await syncPull();
    if (!a.ok) return a;
    const b = await syncPush();
    return b.ok ? Object.assign({}, a, { pushed: true, version: b.version }) : Object.assign({ pulled: a }, b);
  }

  // ---------- dịch tiểu sử: chỉ khi bạn bấm ----------
  async function translate(text, to) {
    const t = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
    if (!t) return { ok: false, code: "empty", message: "Hồ sơ này không có tiểu sử để dịch." };
    const r = await api("/api/translate", { text: t.slice(0, 2000), to: /^[a-z]{2}$/.test(String(to)) ? to : "vi" });
    if (r.ok && typeof r.text === "string") return { ok: true, text: r.text.slice(0, 4000), from: short(r.from, 8), to: short(r.to, 8) };
    return { ok: false, code: failCode(r), message: failMsg(r, "Không dịch được.") };
  }

  // ---------- thống kê tổng hợp ẩn danh (TUỲ CHỌN, mặc định TẮT) ----------
  const presetTag = () => { const it = SF.store && sfStoreActive(SF.store); return it && it.cloudId ? "cloud:" + String(it.cloudId).replace(/[^\w.-]/g, "").slice(0, 30) : ""; };
  async function reportUsage(force) {
    if (!SF.ui.telemetry) return { ok: false, skipped: "off" };
    const day = SF.day = sfNormalizeDay(SF.day, now());
    if (!day.seen && !day.errors) return { ok: false, skipped: "empty" };
    const t = now();
    if (!force && t - usageAt < 10 * 60e3) return { ok: false, skipped: "throttle" };
    const sig = JSON.stringify([day.date, day.seen, day.likes, day.nopes, day.skips, day.errors, presetTag()]);
    if (sig === usageSig) return { ok: false, skipped: "same" };
    const r = await api("/api/usage", { day: day.date, seen: day.seen, likes: day.likes, nopes: day.nopes, skips: day.skips, errors: day.errors, by: day.by, errs: day.errs, preset: presetTag() });
    if (r.ok) { usageAt = t; usageSig = sig; }
    return r;
  }

  return { api, activate, recheck, deactivate, adoptStored, ensureFresh, init, scheduleCheck, loadCloudPresets, useCloudPreset, cloudStatus, syncPull, syncPush, syncNow, translate, reportUsage, presetTag, updateInfo: () => sfUpdateInfo(SF.cloud, SF.version, SF.license.code) };
}
