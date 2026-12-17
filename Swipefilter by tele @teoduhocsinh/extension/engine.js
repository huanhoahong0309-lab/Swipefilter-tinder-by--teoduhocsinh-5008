// SwipeFilter 7 – ENGINE: chuẩn hoá hồ sơ, schema cấu hình / preset (v2), kiểm tra chặt, chuyển đổi từ bản 6, đánh giá hồ sơ.
// File thuần logic: không đụng DOM, không gọi chrome.* → chạy được cả trong Node để kiểm thử (xem extension-tests/).
//
// Thứ tự xét một hồ sơ:
//   1) 🚩 Cờ đỏ            → Nope / Skip      (mức độ cao xét trước; mọi cờ khớp đều được ghi lại)
//   2) Bộ lọc độc lập       → khoảng cách, tuổi, từ khoá, số ảnh, tiểu sử, thiếu thông tin
//   3) Luật thông minh      → ưu tiên số NHỎ chạy trước; luật đầu tiên khớp thì quyết định
//   4) Số ngày tạo hồ sơ    → tuỳ chọn; cách tính gốc (ObjectId → ngày) giữ nguyên
//   5) Hành động mặc định
// Quy ước "không đoán": dữ liệu thiếu thì điều kiện KHÔNG BAO GIỜ khớp (logic 3 trị: đúng / sai / không rõ).
// Skip = không quẹt hồ sơ này, tạm dừng để người dùng tự quyết (Smart Pause) – xem content.js.
"use strict";

const SF_SCHEMA = 2;
const SF_ACTIONS = ["like", "nope", "skip"];
const SF_FLAG_ACTIONS = ["nope", "skip"];
const SF_SEVERITIES = ["low", "medium", "high"];
const SF_MISSING = ["ignore", "skip", "nope"];
const SF_MISSING_FIELDS = ["bio", "photos", "age", "distance"];
const SF_TOP_KEYS = ["schema", "limits", "behavior", "filters", "redFlags", "rules", "defaultAction"];
// giới hạn khớp với máy chủ (cloud/src/65-presets.js: chuỗi ≤ 300 ký tự, mảng ≤ 200, preset ≤ 32 KB, ≤ 100 cờ / luật)
const SF_MAX = { bytes: 32 * 1024, str: 300, keywords: 100, keywordLen: 60, flags: 100, rules: 100, conds: 12, name: 60, desc: 200 };
const SF_SAFE_MIN_DELAY = 1; // giây – sàn an toàn khi chạy thật (preset có thể ghi 0.5 nhưng bộ chạy luôn chờ ≥ 1 giây)
const SF_ACTION_LABEL = { like: "❤ Like", nope: "✕ Nope", skip: "⏸ Skip" };
const SF_SEVERITY_LABEL = { low: "Thấp", medium: "Vừa", high: "Cao" };
const SF_MISSING_LABEL = { ignore: "Không áp dụng bộ lọc", skip: "Skip (chờ bạn)", nope: "Nope" };

// ---------- tiện ích ----------
const sfIsObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
// bỏ dấu tiếng Việt, hoa → thường để so khớp ("Đi phượt" == "di phuot")
function sfNorm(s) {
  return String(s == null ? "" : s)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d");
}
// danh sách từ khoá: cách nhau bởi dấu phẩy / chấm phẩy / xuống dòng
function sfList(s) {
  const a = Array.isArray(s) ? s : String(s == null ? "" : s).split(/[,;\n]/);
  return a.map((x) => String(x == null ? "" : x).trim()).filter(Boolean);
}
// "" -> null (không giới hạn), số -> số, chữ linh tinh -> NaN
function sfNum(v) {
  const s = v == null ? "" : String(v).trim().replace(",", ".");
  if (s === "") return null;
  const n = Number(s);
  return isFinite(n) ? n : NaN;
}
const sfClamp = (v, lo, hi, def) => {
  const n = typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? Number(v) : NaN;
  return isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
};
const sfInt = (v, lo, hi, def) => {
  const n = sfClamp(v, lo, hi, null);
  return n === null ? def : Math.round(n);
};
const sfPick = (v, list, def) => (list.includes(v) ? v : def);
const sfBool = (v, def) => (typeof v === "boolean" ? v : def);
const sfStr = (v, max) => (v == null || typeof v === "object" ? "" : String(v)).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);
function sfId(prefix) {
  let r = "";
  try {
    const a = new Uint32Array(2);
    (globalThis.crypto || require("node:crypto").webcrypto).getRandomValues(a);
    r = (a[0].toString(36) + a[1].toString(36)).slice(0, 6);
  } catch (_) { r = Math.random().toString(36).slice(2, 8); }
  return `${prefix}-${r}`;
}

// ---------- chuẩn hoá hồ sơ Tinder ----------
// ID hồ sơ (Mongo ObjectId): 8 ký tự hex đầu là thời điểm tạo (giây). Mốc ngoài khoảng 2012 → hiện tại + 1 ngày bị coi là KHÔNG rõ.
function sfCreatedAt(id, now) {
  if (!id || !/^[0-9a-f]{24}$/i.test(id)) return null;
  const t = parseInt(id.slice(0, 8), 16) * 1000;
  const n = typeof now === "number" ? now : Date.now();
  if (!(t >= Date.UTC(2012, 0, 1)) || t > n + 864e5) return null;
  return new Date(t);
}
// Khoá nhận diện ảnh: tên file ảnh, bỏ kích thước/đuôi ("640x800_abc123.jpg" -> "abc123")
function sfUrlKey(u) {
  let s = String(u || "").split(/[?#]/)[0].split("/").pop() || "";
  s = s.replace(/\.(jpe?g|png|webp|gif|avif|heic)$/i, "").replace(/^(\d+x\d+|original|orig)_/i, "").toLowerCase();
  return s.length >= 8 ? s : "";
}
function sfPhotoKeys(photos) {
  const keys = new Set();
  for (const ph of photos || []) {
    if (!ph) continue;
    if (ph.id && String(ph.id).length >= 8) keys.add(String(ph.id).toLowerCase());
    for (const u of [ph.url, ...(ph.processedFiles || []).map((x) => x && x.url)]) {
      const k = sfUrlKey(u);
      if (k) keys.add(k);
    }
  }
  return [...keys];
}
// Chuẩn hoá 1 người dùng Tinder (từ danh sách quẹt, danh sách match hoặc trang hồ sơ). `now` chỉ để kiểm thử.
function sfNormalizeUser(u, wrap, now) {
  u = u || {};
  wrap = wrap || {};
  const t = typeof now === "number" ? now : Date.now();
  let age = null;
  if (u.birth_date) {
    const b = new Date(u.birth_date);
    if (!isNaN(b)) age = Math.floor((t - b.getTime()) / (365.25 * 864e5));
  }
  const sel = (x) => x && x.user_interests && x.user_interests.selected_interests;
  const interests = sel(wrap.experiment_info) || sel(u) || [];
  const createdAt = sfCreatedAt(u._id, t);
  const mi = wrap.distance_mi != null ? wrap.distance_mi : u.distance_mi;
  const hasPhotos = Array.isArray(u.photos);
  const photos = (hasPhotos ? u.photos : []).map((p) => p && p.url).filter(Boolean);
  return {
    id: u._id,
    name: u.name || "",
    age,
    distanceKm: mi != null ? Math.round(mi * 1.609) : null,
    bio: u.bio || "",
    photos,
    photoCount: hasPhotos ? photos.length : null, // null = máy chủ không gửi danh sách ảnh → không rõ (không coi là 0)
    photoKeys: sfPhotoKeys(u.photos),
    jobs: (u.jobs || []).map((j) => [j.title && j.title.name, j.company && j.company.name].filter(Boolean).join(" @ ")).filter(Boolean),
    schools: (u.schools || []).map((s) => s.name).filter(Boolean),
    interests: interests.map((i) => i.name).filter(Boolean),
    verified: (u.badges || []).some((b) => /verified/i.test((b && b.type) || "")), // chỉ để chạy điều kiện cũ đã di chuyển từ bản 6
    city: (u.city && u.city.name) || "",
    createdAt: createdAt ? createdAt.toISOString() : null,
    accountAgeDays: createdAt ? Math.floor((t - createdAt) / 864e5) : null // CÁCH TÍNH GỐC – giữ nguyên
  };
}
function sfNormalizeRec(r, now) {
  return sfNormalizeUser((r && r.user) || {}, r || {}, now);
}

// ---------- các trường dùng trong điều kiện ----------
// Tên trường theo hợp đồng preset (đồng bộ với trang quản trị): profileAge, distance… Tên cũ của bản 6 (accountAgeDays, distanceKm) vẫn đọc được.
const SF_FIELDS = {
  profileAge: { group: "Hồ sơ", label: "Số ngày tạo hồ sơ", type: "number", unit: "ngày", get: (p) => p.accountAgeDays },
  age:        { group: "Hồ sơ", label: "Tuổi", type: "number", unit: "tuổi", get: (p) => p.age },
  distance:   { group: "Hồ sơ", label: "Khoảng cách", type: "number", unit: "km", get: (p) => p.distanceKm },
  photoCount: { group: "Hồ sơ", label: "Số ảnh", type: "number", unit: "ảnh", get: (p) => p.photoCount },
  bioLength:  { group: "Hồ sơ", label: "Độ dài tiểu sử", type: "number", unit: "ký tự", get: (p) => (typeof p.bio === "string" ? p.bio.trim().length : null) },
  bio:        { group: "Nội dung chữ", label: "Tiểu sử", type: "text", get: (p) => p.bio || "" },
  name:       { group: "Nội dung chữ", label: "Tên", type: "text", get: (p) => p.name || "" },
  jobs:       { group: "Nội dung chữ", label: "Công việc", type: "text", get: (p) => (p.jobs || []).join(" | ") },
  schools:    { group: "Nội dung chữ", label: "Trường học", type: "text", get: (p) => (p.schools || []).join(" | ") },
  interests:  { group: "Nội dung chữ", label: "Sở thích", type: "text", get: (p) => (p.interests || []).join(" | ") },
  city:       { group: "Nội dung chữ", label: "Thành phố", type: "text", get: (p) => p.city || "" },
  anyText:    { group: "Nội dung chữ", label: "Bất kỳ chữ nào (tiểu sử, việc, trường, sở thích, thành phố)", type: "text",
                get: (p) => [p.bio, ...(p.jobs || []), ...(p.schools || []), ...(p.interests || []), p.city].filter(Boolean).join(" | ") },
  // chỉ còn để điều kiện CŨ của bản 6 tiếp tục chạy đúng; giao diện không còn cho thêm mới
  verified:   { group: "Cũ", label: "Đã xác minh (tích xanh – cũ)", type: "bool", legacy: true, get: (p) => !!p.verified }
};
const SF_FIELD_ALIAS = { accountAgeDays: "profileAge", distanceKm: "distance" };
const SF_TEXT_OPS = [
  { id: "has", label: "có chứa" },
  { id: "hasnot", label: "không chứa" },
  { id: "empty", label: "để trống", noValue: true },
  { id: "notempty", label: "có nội dung", noValue: true }
];
const SF_OP_ALIAS = { hasnt: "hasnot" };
const SF_BOOL_OPS = [{ id: "yes", label: "có" }, { id: "no", label: "không" }];
const sfFieldIds = (forNew) => Object.keys(SF_FIELDS).filter((k) => !(forNew && SF_FIELDS[k].legacy));

// ---------- chuẩn hoá điều kiện / cờ / luật ----------
function sfSanitizeCond(c) {
  c = sfIsObj(c) ? c : {};
  let field = SF_FIELD_ALIAS[c.field] || c.field;
  if (!SF_FIELDS[field]) field = ""; // trường lạ → để trống và báo lỗi, KHÔNG tự đổi nghĩa
  const type = field ? SF_FIELDS[field].type : "";
  const out = { field, min: "", max: "", op: "", value: "" };
  const clip = (v) => (v == null || typeof v === "object" ? "" : String(v).trim().slice(0, 24));
  if (type === "number") { out.min = clip(c.min); out.max = clip(c.max); }
  else if (type === "text") {
    const op = SF_OP_ALIAS[c.op] || c.op;
    out.op = SF_TEXT_OPS.some((o) => o.id === op) ? op : "has";
    out.value = SF_TEXT_OPS.find((o) => o.id === out.op).noValue ? "" : sfStr(c.value, SF_MAX.str);
  } else if (type === "bool") out.op = SF_BOOL_OPS.some((o) => o.id === c.op) ? c.op : "yes";
  return out;
}
function sfSanitizeConds(list) {
  return (Array.isArray(list) ? list : []).slice(0, SF_MAX.conds).map(sfSanitizeCond);
}
function sfUniqueId(raw, prefix, seen) {
  let id = typeof raw === "string" && /^[A-Za-z0-9_-]{1,24}$/.test(raw) ? raw : "";
  while (!id || seen.has(id)) id = sfId(prefix);
  seen.add(id);
  return id;
}
function sfSanitizeFlags(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).slice(0, SF_MAX.flags).filter(sfIsObj).map((f, i) => ({
    id: sfUniqueId(f.id, "rf", seen),
    enabled: sfBool(f.enabled, true),
    name: sfStr(f.name, SF_MAX.name) || `Cờ đỏ ${i + 1}`,
    severity: sfPick(f.severity, SF_SEVERITIES, "medium"),
    action: sfPick(f.action, SF_FLAG_ACTIONS, "nope"),
    conditions: sfSanitizeConds(f.conditions)
  }));
}
function sfSanitizeRules(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).slice(0, SF_MAX.rules).filter(sfIsObj).map((r, i) => ({
    id: sfUniqueId(r.id, "rule", seen),
    enabled: sfBool(r.enabled, true),
    name: sfStr(r.name, SF_MAX.name) || `Luật ${i + 1}`,
    priority: sfInt(r.priority, 1, 100, 50),
    join: r.join === "or" ? "or" : "and",
    action: sfPick(r.action, SF_ACTIONS, "like"),
    conditions: sfSanitizeConds(r.conditions)
  }));
}
// danh sách từ khoá: bỏ trống / trùng (không phân biệt hoa-thường-dấu), ≤ 100 từ, mỗi từ ≤ 60 ký tự
function sfCleanKeywords(v) {
  const seen = new Set(), out = [];
  for (const w of sfList(v)) {
    const k = sfNorm(w);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(w.slice(0, SF_MAX.keywordLen));
    if (out.length >= SF_MAX.keywords) break;
  }
  return out;
}

// ---------- cấu hình mặc định + chuẩn hoá toàn bộ ----------
function sfDefaultConfig() {
  return {
    schema: SF_SCHEMA,
    limits: { session: { enabled: true, max: 200 }, day: { enabled: true, max: 100, counts: "like" } },
    behavior: { background: true, delayMin: 2.5, delayMax: 6 },
    filters: {
      distance: { enabled: false, maxKm: 50, missing: "ignore" },
      age: { enabled: false, min: 18, max: 99, missing: "ignore" },
      keywords: { enabled: false, list: [], action: "nope" },
      photos: { enabled: false, min: 1, max: 9, action: "nope" },
      bio: { enabled: false, minLength: 0, keywords: [], match: "has", action: "nope" },
      missingInfo: { enabled: false, fields: ["bio"], action: "skip" },
      profileAge: { enabled: false, days: 30, below: "like", above: "nope", missing: "ignore" }
    },
    redFlags: [],
    rules: [],
    defaultAction: "skip"
  };
}
// dữ liệu lưu từ bản 6 (ageRule / red / green / dryRun …) chưa có trường schema
const sfIsLegacy = (raw) => sfIsObj(raw) && raw.schema === undefined &&
  (["ageRule", "red", "green", "dryRun", "dailyLikeLimit", "maxSwipesPerRun"].some((k) => k in raw) || raw.defaultAction === "pass");

// Chuẩn hoá MỀM: nhận bất cứ thứ gì (kể cả dữ liệu bản 6), trả về cấu hình schema 2 đầy đủ, đã kẹp giá trị vào khoảng hợp lệ. Idempotent.
function sfSanitizeConfig(raw) {
  if (sfIsLegacy(raw)) raw = sfMigrateV6(raw).data;
  const r = sfIsObj(raw) ? raw : {};
  const d = sfDefaultConfig();
  const L = sfIsObj(r.limits) ? r.limits : {}, Ls = sfIsObj(L.session) ? L.session : {}, Ld = sfIsObj(L.day) ? L.day : {};
  const B = sfIsObj(r.behavior) ? r.behavior : {};
  const F = sfIsObj(r.filters) ? r.filters : {};
  const sub = (k) => (sfIsObj(F[k]) ? F[k] : {});
  const dis = sub("distance"), age = sub("age"), kw = sub("keywords"), ph = sub("photos"), bio = sub("bio"), mi = sub("missingInfo"), pa = sub("profileAge");
  const out = { schema: SF_SCHEMA };
  out.limits = {
    session: { enabled: sfBool(Ls.enabled, d.limits.session.enabled), max: sfInt(Ls.max, 1, 2000, d.limits.session.max) },
    day: { enabled: sfBool(Ld.enabled, d.limits.day.enabled), max: sfInt(Ld.max, 1, 2000, d.limits.day.max), counts: sfPick(Ld.counts, ["like", "all"], "like") }
  };
  let dmin = sfClamp(B.delayMin, 0.5, 120, d.behavior.delayMin), dmax = sfClamp(B.delayMax, 0.5, 120, d.behavior.delayMax);
  if (dmin > dmax) dmax = dmin;
  out.behavior = { background: sfBool(B.background, d.behavior.background), delayMin: Math.round(dmin * 10) / 10, delayMax: Math.round(dmax * 10) / 10 };
  let amin = sfInt(age.min, 18, 99, 18), amax = sfInt(age.max, 18, 99, 99);
  if (amin > amax) amax = amin;
  let pmin = sfInt(ph.min, 0, 9, 1), pmax = sfInt(ph.max, 0, 9, 9);
  if (pmin > pmax) pmax = pmin;
  const mf = Array.isArray(mi.fields) ? SF_MISSING_FIELDS.filter((f) => mi.fields.includes(f)) : d.filters.missingInfo.fields;
  out.filters = {
    distance: { enabled: sfBool(dis.enabled, false), maxKm: sfInt(dis.maxKm, 1, 500, 50), missing: sfPick(dis.missing, SF_MISSING, "ignore") },
    age: { enabled: sfBool(age.enabled, false), min: amin, max: amax, missing: sfPick(age.missing, SF_MISSING, "ignore") },
    keywords: { enabled: sfBool(kw.enabled, false), list: sfCleanKeywords(kw.list), action: sfPick(kw.action, SF_ACTIONS, "nope") },
    photos: { enabled: sfBool(ph.enabled, false), min: pmin, max: pmax, action: sfPick(ph.action, SF_ACTIONS, "nope") },
    bio: { enabled: sfBool(bio.enabled, false), minLength: sfInt(bio.minLength, 0, 1000, 0), keywords: sfCleanKeywords(bio.keywords), match: bio.match === "hasnot" ? "hasnot" : "has", action: sfPick(bio.action, SF_ACTIONS, "nope") },
    missingInfo: { enabled: sfBool(mi.enabled, false), fields: mf, action: sfPick(mi.action, SF_ACTIONS, "skip") },
    profileAge: { enabled: sfBool(pa.enabled, false), days: sfInt(pa.days, 0, 20000, 30), below: sfPick(pa.below, SF_ACTIONS, "like"), above: sfPick(pa.above, SF_ACTIONS, "nope"), missing: sfPick(pa.missing, SF_MISSING, "ignore") }
  };
  out.redFlags = sfSanitizeFlags(r.redFlags);
  out.rules = sfSanitizeRules(r.rules);
  out.defaultAction = sfPick(r.defaultAction, SF_ACTIONS, d.defaultAction);
  return out;
}

// ---------- tách danh sách từ khoá quá dài khi chuyển từ bản 6 ----------
// Bản 6 không giới hạn độ dài ô từ khoá; bản 7 giới hạn mỗi điều kiện 300 ký tự. Cắt thẳng sẽ làm MẤT các từ phía sau — và có thể cắt ngang
// một từ, để lại một từ "cụt" khớp nhầm hồ sơ khác. Nên danh sách dài được TÁCH ra mà không đổi nghĩa:
//   "có chứa" (khớp khi có BẤT KỲ từ nào)   → mỗi đoạn là một cờ / luật anh em (giữa các cờ là HOẶC);
//   "không chứa" (khớp khi KHÔNG có từ nào) → nhiều điều kiện "không chứa" trong cùng một cờ (giữa các điều kiện là VÀ).
// Chỉ khi không tách vừa giới hạn (quá 100 cờ, hoặc quá 12 điều kiện mỗi cờ) mới rút gọn — vẫn giữ trọn từng từ — và báo rõ cho người dùng.
function sfClipList(v, max) {
  const s = sfStr(v, Infinity);
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  if (/[,;\n]/.test(s[max])) return cut.trim(); // đã dừng đúng chỗ ngăn cách → từ cuối còn nguyên
  const i = Math.max(cut.lastIndexOf(","), cut.lastIndexOf(";"), cut.lastIndexOf("\n"));
  return (i > 0 ? cut.slice(0, i) : cut).trim();
}
// chia danh sách từ thành các đoạn ≤ max ký tự, giữ trọn từng từ (một "từ" dài hơn cả giới hạn thì đành rút gọn)
function sfChunkList(words, max) {
  const out = [];
  let cur = "";
  for (let w of words) {
    if (w.length > max) w = w.slice(0, max);
    const next = cur ? cur + ", " + w : w;
    if (next.length <= max) cur = next;
    else { out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  return out;
}
// Danh sách điều kiện → các "biến thể" tương đương (mảng các mảng điều kiện). Không có gì quá dài → đúng 1 biến thể (nguyên các điều kiện cũ).
// Trả về null nếu không tách vừa giới hạn (nhiều hơn maxVariants cờ, hoặc một cờ có quá 12 điều kiện).
function sfSplitLongConds(conds, maxVariants) {
  conds = Array.isArray(conds) ? conds : [];
  let variants = [[]];
  for (const c of conds) {
    const id = sfIsObj(c) ? SF_FIELD_ALIAS[c.field] || c.field : "";
    const op = sfIsObj(c) ? SF_OP_ALIAS[c.op] || c.op : "";
    const text = SF_FIELDS[id] && SF_FIELDS[id].type === "text" && (op === "has" || op === "hasnot") && c.value != null && typeof c.value !== "object" ? sfStr(c.value, Infinity) : "";
    if (text.length <= SF_MAX.str) { variants.forEach((v) => v.push(c)); continue; }
    const parts = sfChunkList(sfList(text), SF_MAX.str).map((t) => Object.assign({}, c, { value: t }));
    if (op === "hasnot") variants.forEach((v) => v.push(...parts));
    else variants = variants.flatMap((v) => parts.map((p) => v.concat([p])));
    if (variants.length > maxVariants) return null;
  }
  return variants.every((v) => v.length <= SF_MAX.conds) ? variants : null;
}

// ---------- chuyển đổi cấu hình bản 6 → schema 2 ----------
// Bản 6: { ageRule:{enabled,days}, red:[{id,enabled,conditions}], green:[…], defaultAction:"pass"|"like", background, dryRun, delayMin, delayMax, dailyLikeLimit, maxSwipesPerRun }
// Mọi thứ người dùng đã cấu hình được GIỮ: cờ đỏ → cờ đỏ (Nope), cờ xanh → luật Like, ngày tạo hồ sơ → bộ lọc profileAge (Like / Nope như cũ).
// Chỉ bỏ: chế độ "Xem trước" (dryRun) vì tính năng đã gỡ. Trả về { data, notes[] } để báo cho người dùng.
function sfMigrateV6(saved) {
  saved = sfIsObj(saved) ? saved : {};
  const notes = [];
  const d = sfDefaultConfig();
  const ar = sfIsObj(saved.ageRule) ? saved.ageRule : {};
  const rawDays = sfNum(ar.days == null ? 30 : ar.days); // bản 6: ô trống / chữ → quy tắc coi như TẮT
  const daysOk = rawDays !== null && !Number.isNaN(rawDays);
  d.filters.profileAge = { enabled: ar.enabled !== false && daysOk, days: daysOk ? sfInt(rawDays, 0, 20000, 30) : 30, below: "like", above: "nope", missing: "ignore" };
  if (daysOk && rawDays > 20000) notes.push("Số ngày tạo hồ sơ vượt 20000 nên được đặt về 20000.");
  d.defaultAction = saved.defaultAction === "like" ? "like" : "nope"; // bản 6: "pass" = Nope
  d.behavior.background = saved.background !== false;
  const dn = Number(saved.delayMin), dx = Number(saved.delayMax);
  if (isFinite(dn) && dn >= 1) d.behavior.delayMin = Math.min(120, dn);
  if (isFinite(dx) && dx >= 1) d.behavior.delayMax = Math.min(120, dx);
  if (d.behavior.delayMin > d.behavior.delayMax) d.behavior.delayMax = d.behavior.delayMin;
  const dl = Number(saved.dailyLikeLimit), sl = Number(saved.maxSwipesPerRun);
  if (isFinite(dl) && dl >= 1) { d.limits.day.max = Math.min(2000, Math.round(dl)); if (dl > 2000) notes.push("Giới hạn Like mỗi ngày vượt 2000 nên được đặt về 2000."); }
  if (isFinite(sl) && sl >= 1) { d.limits.session.max = Math.min(2000, Math.round(sl)); if (sl > 2000) notes.push("Giới hạn mỗi lần chạy vượt 2000 nên được đặt về 2000."); }
  d.limits.session.enabled = true;
  d.limits.day.enabled = true;
  d.limits.day.counts = "like"; // bản 6 chỉ đếm Like cho giới hạn ngày
  const red = Array.isArray(saved.red) ? saved.red : [], green = Array.isArray(saved.green) ? saved.green : [];
  const splitLabels = [], clipLabels = [], overLabels = [];
  const some = (a) => (a.length <= 4 ? a.join(", ") : `${a.slice(0, 4).join(", ")} và ${a.length - 4} mục khác`);
  // mỗi cờ / luật cũ → một hoặc vài cờ / luật bản 7 (vài cái khi danh sách từ khoá dài phải tách, xem sfSplitLongConds)
  const expand = (list, noun, build) => {
    list = list.filter(sfIsObj);
    if (list.length > SF_MAX.flags) overLabels.push(`${noun} (${list.length} mục)`);
    let room = Math.max(0, SF_MAX.flags - list.length); // chỗ còn lại để thêm cờ anh em, không đẩy các cờ gốc ra khỏi giới hạn
    const out = [];
    list.forEach((f, i) => {
      const label = `${noun} ${i + 1}`, conds = Array.isArray(f.conditions) ? f.conditions : [];
      let vs = sfSplitLongConds(conds, room + 1);
      if (vs && vs.length > 1) { room -= vs.length - 1; splitLabels.push(label); }
      else if (!vs) { // không tách vừa giới hạn → rút gọn nhưng giữ trọn từng từ, và báo rõ
        clipLabels.push(label);
        vs = [conds.slice(0, SF_MAX.conds).map((c) => (sfIsObj(c) && c.value != null && typeof c.value !== "object" && sfStr(c.value, Infinity).length > SF_MAX.str ? Object.assign({}, c, { value: sfClipList(c.value, SF_MAX.str) }) : c))];
      }
      vs.forEach((cs, k) => out.push(build(f, i, cs, vs.length > 1 ? ` (${k + 1}/${vs.length})` : "")));
    });
    return out;
  };
  d.redFlags = expand(red, "Cờ đỏ", (f, i, cs, tag) => ({ id: f.id, enabled: f.enabled !== false, name: `Cờ đỏ ${i + 1}${tag}`, severity: "medium", action: "nope", conditions: cs }));
  d.rules = expand(green, "Cờ xanh cũ", (f, i, cs, tag) => ({ id: f.id, enabled: f.enabled !== false, name: `Cờ xanh cũ ${i + 1}${tag}`, priority: 50, join: "and", action: "like", conditions: cs }));
  if (green.length) notes.push(`${green.length} cờ xanh cũ đã được chuyển thành luật “Like” (giữ nguyên điều kiện) vì mục “Cờ xanh” đã được gỡ.`);
  if (splitLabels.length) notes.push(`Danh sách từ khoá dài hơn ${SF_MAX.str} ký tự ở ${some(splitLabels)} được tách thành nhiều cờ nối tiếp nhau để giữ đủ mọi từ (hoạt động như cũ).`);
  if (clipLabels.length) notes.push(`${some(clipLabels)} vượt giới hạn của bản 7 (tối đa ${SF_MAX.conds} điều kiện mỗi cờ, ${SF_MAX.str} ký tự mỗi điều kiện) nên đã được rút gọn — hãy kiểm tra lại.`);
  if (overLabels.length) notes.push(`Bản 7 giữ tối đa ${SF_MAX.flags} mục mỗi loại; ${some(overLabels)} vượt giới hạn nên các mục từ ${SF_MAX.flags + 1} trở đi không được chuyển.`);
  if (saved.dryRun) notes.push("Chế độ “Xem trước” đã được gỡ nên không còn hiệu lực.");
  const data = sfSanitizeConfig(d); // d.schema chưa đặt → đi vào nhánh thường
  return { data, notes };
}

// ---------- kiểm tra CHẶT (nhập JSON, preset từ máy chủ) ----------
// Trả về { ok, data, problems[], name, description }. ok → data là cấu hình schema 2 đầy đủ. Mọi preset hợp lệ ở đây đều được máy chủ chấp nhận.
function sfValidatePreset(raw, opt) {
  opt = opt || {};
  const problems = [];
  let v = raw, name = "", description = "";
  if (typeof v === "string") {
    if (v.length > SF_MAX.bytes * 2) return { ok: false, data: null, problems: ["Preset quá lớn (tối đa 32 KB)."], name, description };
    try { v = JSON.parse(v); } catch (e) { return { ok: false, data: null, problems: ["Không đọc được JSON: " + String(e && e.message || e).slice(0, 80)], name, description }; }
  }
  if (!sfIsObj(v)) return { ok: false, data: null, problems: ["Dữ liệu preset phải là một đối tượng JSON."], name, description };
  v = Object.fromEntries(Object.entries(v)); // sao chép dạng "định nghĩa" để khoá __proto__ (nếu có) vẫn hiện ra mà bị từ chối
  if (opt.meta !== false) { // tệp tải từ trang quản trị có thêm name / description ở cấp ngoài cùng
    if (typeof v.name === "string") name = sfStr(v.name, SF_MAX.name);
    if (typeof v.description === "string") description = sfStr(v.description, SF_MAX.desc);
    delete v.name; delete v.description;
  }
  const bad = (m) => { if (problems.length < 10) problems.push(m); };
  // cấu trúc JSON thuần, đúng giới hạn máy chủ (để máy chủ không phải cắt / bỏ gì khi lưu)
  const walk = (x, depth, path) => {
    if (depth > 7) { bad(`${path}: lồng quá sâu.`); return; }
    if (x === undefined) { bad(`${path}: thiếu giá trị.`); return; }
    if (typeof x === "string") { if (x.length > SF_MAX.str) bad(`${path}: chuỗi dài quá ${SF_MAX.str} ký tự.`); return; }
    if (typeof x === "number") { if (!isFinite(x)) bad(`${path}: số không hợp lệ.`); return; }
    if (Array.isArray(x)) { if (x.length > 200) bad(`${path}: quá 200 phần tử.`); Array.from(x).forEach((y, i) => walk(y, depth + 1, `${path}[${i}]`)); return; }
    if (sfIsObj(x)) {
      const ks = Object.keys(x);
      if (ks.length > 60) bad(`${path}: quá 60 trường.`);
      for (const k of ks) { if (!/^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(k) || k === "__proto__") bad(`${path}: tên trường “${k.slice(0, 20)}” không hợp lệ.`); else walk(x[k], depth + 1, `${path}.${k}`); }
    }
  };
  walk(v, 0, "preset");
  const unknown = Object.keys(v).filter((k) => !SF_TOP_KEYS.includes(k));
  if (unknown.length) bad(`Trường không hỗ trợ: ${unknown.slice(0, 5).join(", ")}.`);
  if (v.schema !== SF_SCHEMA) bad(typeof v.schema === "number" && v.schema > SF_SCHEMA ? "Preset thuộc phiên bản mới hơn extension này – hãy cập nhật extension." : "Trường schema phải bằng 2.");
  for (const g of ["limits", "behavior", "filters"]) if (g in v && !sfIsObj(v[g])) bad(`${g} phải là đối tượng.`);
  for (const g of ["redFlags", "rules"]) {
    if (g in v && !Array.isArray(v[g])) bad(`${g} phải là danh sách.`);
    else if ((v[g] || []).length > 100) bad(`Tối đa 100 mục trong ${g}.`);
  }
  if ("defaultAction" in v && !SF_ACTIONS.includes(v.defaultAction)) bad("defaultAction chỉ nhận like / nope / skip.");
  const num = (label, x, lo, hi) => { if (x !== undefined && !(typeof x === "number" && x >= lo && x <= hi)) bad(`${label} phải là số từ ${lo} đến ${hi}.`); };
  const en = (label, x, list) => { if (x !== undefined && !list.includes(x)) bad(`${label} chỉ nhận ${list.join(" / ")}.`); };
  const tf = (label, x) => { if (x !== undefined && typeof x !== "boolean") bad(`${label} phải là true / false.`); };
  const obj = (x) => (sfIsObj(x) ? x : {});
  const L = obj(v.limits), B = obj(v.behavior), F = obj(v.filters);
  for (const k of ["session", "day"]) if (k in L && !sfIsObj(L[k])) bad(`limits.${k} phải là đối tượng.`);
  const Ls = obj(L.session), Ld = obj(L.day);
  tf("limits.session.enabled", Ls.enabled); tf("limits.day.enabled", Ld.enabled);
  num("limits.session.max", Ls.max, 1, 2000); num("limits.day.max", Ld.max, 1, 2000);
  en("limits.day.counts", Ld.counts, ["like", "all"]);
  tf("behavior.background", B.background);
  num("behavior.delayMin", B.delayMin, 0.5, 120); num("behavior.delayMax", B.delayMax, 0.5, 120);
  if (typeof B.delayMin === "number" && typeof B.delayMax === "number" && B.delayMin > B.delayMax) bad("behavior.delayMin phải ≤ delayMax.");
  for (const k of ["distance", "age", "keywords", "photos", "bio", "missingInfo", "profileAge"]) if (k in F && !sfIsObj(F[k])) bad(`filters.${k} phải là đối tượng.`);
  const fd = obj(F.distance), fa = obj(F.age), fk = obj(F.keywords), fp = obj(F.photos), fb = obj(F.bio), fm = obj(F.missingInfo), fg = obj(F.profileAge);
  for (const [k, o] of [["distance", fd], ["age", fa], ["keywords", fk], ["photos", fp], ["bio", fb], ["missingInfo", fm], ["profileAge", fg]]) tf(`filters.${k}.enabled`, o.enabled);
  num("filters.distance.maxKm", fd.maxKm, 1, 500); en("filters.distance.missing", fd.missing, SF_MISSING);
  num("filters.age.min", fa.min, 18, 99); num("filters.age.max", fa.max, 18, 99); en("filters.age.missing", fa.missing, SF_MISSING);
  if (typeof fa.min === "number" && typeof fa.max === "number" && fa.min > fa.max) bad("filters.age.min phải ≤ max.");
  num("filters.photos.min", fp.min, 0, 9); num("filters.photos.max", fp.max, 0, 9); en("filters.photos.action", fp.action, SF_ACTIONS);
  if (typeof fp.min === "number" && typeof fp.max === "number" && fp.min > fp.max) bad("filters.photos.min phải ≤ max.");
  en("filters.keywords.action", fk.action, SF_ACTIONS); en("filters.bio.action", fb.action, SF_ACTIONS); en("filters.bio.match", fb.match, ["has", "hasnot"]);
  num("filters.bio.minLength", fb.minLength, 0, 1000);
  for (const [lab, o, key] of [["filters.keywords.list", fk, "list"], ["filters.bio.keywords", fb, "keywords"]]) {
    const a = o[key];
    if (a === undefined) continue;
    if (!Array.isArray(a)) { bad(`${lab} phải là danh sách.`); continue; }
    if (a.length > SF_MAX.keywords) bad(`${lab}: tối đa ${SF_MAX.keywords} từ khoá.`);
    if (a.some((w) => typeof w !== "string")) bad(`${lab}: mỗi từ khoá phải là chữ.`);
    else if (a.some((w) => w.length > SF_MAX.keywordLen)) bad(`${lab}: mỗi từ khoá tối đa ${SF_MAX.keywordLen} ký tự.`);
  }
  en("filters.missingInfo.action", fm.action, SF_ACTIONS);
  if (fm.fields !== undefined && (!Array.isArray(fm.fields) || fm.fields.some((x) => !SF_MISSING_FIELDS.includes(x)))) bad(`filters.missingInfo.fields chỉ nhận ${SF_MISSING_FIELDS.join(" / ")}.`);
  num("filters.profileAge.days", fg.days, 0, 20000);
  en("filters.profileAge.below", fg.below, SF_ACTIONS); en("filters.profileAge.above", fg.above, SF_ACTIONS); en("filters.profileAge.missing", fg.missing, SF_MISSING);
  const condProblems = (conds, label) => {
    if (!Array.isArray(conds) || !conds.length) { bad(`${label} chưa có điều kiện.`); return; }
    if (conds.length > SF_MAX.conds) { bad(`${label}: tối đa ${SF_MAX.conds} điều kiện.`); return; }
    conds.forEach((c, i) => {
      if (!sfIsObj(c)) { bad(`${label}, điều kiện ${i + 1} không hợp lệ.`); return; }
      const f = SF_FIELD_ALIAS[c.field] || c.field;
      if (!SF_FIELDS[f]) { bad(`${label}, điều kiện ${i + 1}: trường “${String(c.field).slice(0, 20)}” không được hỗ trợ.`); return; }
      if (SF_FIELDS[f].legacy && !opt.allowLegacy) { bad(`${label}, điều kiện ${i + 1}: trường “${f}” đã được gỡ.`); return; }
      // điều kiện điền dở (ô trống…) là trạng thái trình soạn thảo có thể tạo ra → khi nhập tệp / đồng bộ của CHÍNH người dùng vẫn nhận (mục đó bị bỏ qua + có cảnh báo);
      // preset từ máy chủ / trang quản trị thì bắt buộc đầy đủ (không allowIncomplete)
      const pr = sfCondProblem(Object.assign({}, c, { field: f, op: SF_OP_ALIAS[c.op] || c.op }));
      if (pr && !opt.allowIncomplete) bad(`${label}, điều kiện ${i + 1}: ${pr}.`);
    });
  };
  const ids = new Set();
  const dupId = (x, label) => { if (typeof x.id === "string") { if (ids.has(x.id)) bad(`${label}: id “${x.id.slice(0, 20)}” bị trùng.`); ids.add(x.id); } else if (x.id !== undefined) bad(`${label}: id phải là chữ.`); };
  Array.from(Array.isArray(v.redFlags) ? v.redFlags : []).slice(0, 100).forEach((f, i) => {
    const label = `Cờ đỏ #${i + 1}`;
    if (!sfIsObj(f)) { bad(`${label} không hợp lệ.`); return; }
    dupId(f, label); tf(`${label}: enabled`, f.enabled);
    en(`${label}: mức độ`, f.severity, SF_SEVERITIES); en(`${label}: hành động`, f.action, SF_FLAG_ACTIONS);
    if (f.name !== undefined && (typeof f.name !== "string" || f.name.length > SF_MAX.name)) bad(`${label}: tên phải là chữ, tối đa ${SF_MAX.name} ký tự.`);
    condProblems(f.conditions, label);
  });
  Array.from(Array.isArray(v.rules) ? v.rules : []).slice(0, 100).forEach((r, i) => {
    const label = `Luật #${i + 1}`;
    if (!sfIsObj(r)) { bad(`${label} không hợp lệ.`); return; }
    dupId(r, label); tf(`${label}: enabled`, r.enabled);
    if (!SF_ACTIONS.includes(r.action)) bad(`${label} thiếu hành động (like / nope / skip).`);
    en(`${label}: join`, r.join, ["and", "or"]); num(`${label}: priority`, r.priority, 1, 100);
    if (r.name !== undefined && (typeof r.name !== "string" || r.name.length > SF_MAX.name)) bad(`${label}: tên phải là chữ, tối đa ${SF_MAX.name} ký tự.`);
    condProblems(r.conditions, label);
  });
  if (JSON.stringify(v).length > SF_MAX.bytes) bad("Preset quá lớn (tối đa 32 KB).");
  if (problems.length) return { ok: false, data: null, problems, name, description };
  return { ok: true, data: sfSanitizeConfig(v), problems: [], name, description };
}

// ---------- kiểm tra điều kiện / cờ / luật đã điền đủ chưa ("" = hợp lệ) ----------
function sfCondProblem(c) {
  const fd = c && SF_FIELDS[SF_FIELD_ALIAS[c.field] || c.field];
  if (!fd) return "Chưa chọn trường";
  if (fd.type === "number") {
    const lo = sfNum(c.min), hi = sfNum(c.max);
    if (Number.isNaN(lo) || Number.isNaN(hi)) return "Ô Từ / Đến chỉ nhập số";
    if (lo === null && hi === null) return "Điền ít nhất một ô Từ hoặc Đến";
    if (lo !== null && hi !== null && lo > hi) return "Ô Từ phải nhỏ hơn hoặc bằng ô Đến";
    return "";
  }
  if (fd.type === "text") {
    const op = SF_TEXT_OPS.find((o) => o.id === (SF_OP_ALIAS[c.op] || c.op));
    if (!op) return "Chưa chọn kiểu so khớp";
    if (!op.noValue && !sfList(c.value).length) return "Nhập từ khoá (nhiều từ cách nhau dấu phẩy)";
    return "";
  }
  if (fd.type === "bool") return SF_BOOL_OPS.some((o) => o.id === c.op) ? "" : "Chưa chọn có / không";
  return "Trường không hợp lệ";
}
function sfCondsProblem(conds) {
  if (!Array.isArray(conds) || !conds.length) return "Chưa có điều kiện nào";
  for (const c of conds) { const pr = sfCondProblem(c); if (pr) return pr; }
  return "";
}
const sfFlagProblem = (f) => (f && Array.isArray(f.conditions) ? sfCondsProblem(f.conditions) : "Chưa có điều kiện nào");
const sfRuleProblem = (r) => (r && Array.isArray(r.conditions) ? sfCondsProblem(r.conditions) : "Chưa có điều kiện nào");

// ---------- mô tả bằng chữ ----------
function sfDescribeCond(c) {
  const fd = c && SF_FIELDS[SF_FIELD_ALIAS[c.field] || c.field];
  if (!fd) return "(chưa chọn trường)";
  if (fd.type === "number") {
    const lo = sfNum(c.min), hi = sfNum(c.max);
    const range = lo !== null && hi !== null ? `từ ${lo} đến ${hi}` : lo !== null ? `≥ ${lo}` : hi !== null ? `≤ ${hi}` : "(chưa nhập)";
    return `${fd.label} ${range} ${fd.unit}`;
  }
  if (fd.type === "text") {
    const op = SF_OP_ALIAS[c.op] || c.op;
    if (op === "empty") return `${fd.label} để trống`;
    if (op === "notempty") return `${fd.label} có nội dung`;
    const w = sfList(c.value).map((x) => `“${x}”`).join(", ");
    return `${fd.label} ${op === "hasnot" ? "không chứa" : "có chứa"} ${w || "(chưa nhập)"}`;
  }
  return `${fd.label}: ${c.op === "no" ? "không" : "có"}`;
}
const sfDescribeConds = (conds, join) => (conds || []).map(sfDescribeCond).join(join === "or" ? " HOẶC " : " VÀ ");

// ---------- so khớp từ khoá không phân biệt hoa-thường-dấu, có đoạn trích từ văn bản GỐC ----------
function sfNormMap(s) {
  s = String(s == null ? "" : s);
  let text = "";
  const map = [];
  for (let i = 0; i < s.length;) {
    const ch = String.fromCodePoint(s.codePointAt(i));
    const n = sfNorm(ch);
    for (let k = 0; k < n.length; k++) map.push(i);
    text += n;
    i += ch.length;
  }
  map.push(s.length);
  return { text, map };
}
// Một lần đánh giá hồ sơ tìm từ khoá trong CÙNG một đoạn chữ hàng chục lần (mỗi điều kiện chữ của mỗi cờ đỏ / luật), mà chuẩn hoá từng ký tự khá tốn
// (≈ 1 µs/ký tự): cấu hình nặng + tiểu sử 500 ký tự từng mất ~30 ms mỗi hồ sơ, tiểu sử 20.000 ký tự mất ~1 giây. Giữ lại kết quả của vài đoạn chữ gần nhất.
// Kết quả của sfNormMap là dữ liệu chỉ để ĐỌC (không nơi nào sửa nó) và phụ thuộc DUY NHẤT vào chuỗi đầu vào → dùng lại không đổi kết quả.
// Giới hạn bộ nhớ: tối đa 8 đoạn VÀ tổng 100.000 ký tự (≈ 1 MB trong trường hợp xấu nhất; tiểu sử thật của Tinder ≤ 500 ký tự → chỉ vài KB).
const SF_NORM_CACHE_MAX = 8, SF_NORM_CACHE_CHARS = 100000;
const sfNormCache = new Map();
let sfNormCacheChars = 0;
const sfNormCacheStats = () => ({ entries: sfNormCache.size, chars: sfNormCacheChars });
function sfNormMapCached(s) {
  s = String(s == null ? "" : s);
  const hit = sfNormCache.get(s);
  if (hit) return hit;
  const v = sfNormMap(s);
  if (s.length <= SF_NORM_CACHE_CHARS) { // một đoạn quá dài thì không giữ lại
    while (sfNormCache.size && (sfNormCache.size >= SF_NORM_CACHE_MAX || sfNormCacheChars + s.length > SF_NORM_CACHE_CHARS)) {
      const old = sfNormCache.keys().next().value; // đoạn cũ nhất (Map giữ thứ tự thêm vào)
      sfNormCache.delete(old); sfNormCacheChars -= old.length;
    }
    sfNormCache.set(s, v); sfNormCacheChars += s.length;
  }
  return v;
}
// trả về { words:[các từ tìm thấy], snippet } hoặc null
function sfFindKeywords(text, words, maxHits) {
  const nm = sfNormMapCached(text);
  const hits = [];
  let snippet = "";
  for (const w of words) {
    const k = sfNorm(w).trim();
    if (!k) continue;
    const at = nm.text.indexOf(k);
    if (at < 0) continue;
    hits.push(w);
    if (!snippet) {
      const from = nm.map[at], end = nm.map[at + k.length];
      const a = Math.max(0, from - 24), b = Math.min(text.length, end + 24);
      snippet = (a > 0 ? "…" : "") + String(text).slice(a, b).replace(/\s+/g, " ").trim() + (b < text.length ? "…" : "");
    }
    if (hits.length >= (maxHits || 5)) break;
  }
  return hits.length ? { words: hits, snippet } : null;
}
const sfAllText = (p) => [p.name, p.bio, ...(p.jobs || []), ...(p.schools || []), ...(p.interests || []), p.city].filter(Boolean).join(" | ");

// ---------- so 1 điều kiện với 1 hồ sơ → { r: true|false|null, text, evidence } ----------
function sfTestCond(p, c) {
  const id = SF_FIELD_ALIAS[c.field] || c.field;
  const fd = SF_FIELDS[id];
  const raw = fd.get(p);
  if (fd.type === "number") {
    if (raw == null) return { r: null, text: `${fd.label}: không rõ` };
    const lo = sfNum(c.min), hi = sfNum(c.max);
    const r = (lo === null || raw >= lo) && (hi === null || raw <= hi);
    const range = lo !== null && hi !== null ? `${lo}–${hi}` : lo !== null ? `≥ ${lo}` : `≤ ${hi}`;
    return { r, text: `${fd.label}: ${raw} ${fd.unit} (điều kiện ${range})`, evidence: { label: fd.label, text: `${raw} ${fd.unit}`, rule: range } };
  }
  if (fd.type === "text") {
    const op = SF_OP_ALIAS[c.op] || c.op;
    const empty = !String(raw).replace(/[\s|]/g, "");
    if (op === "empty") return { r: empty, text: `${fd.label} để trống`, evidence: { label: fd.label, text: "(trống)", rule: "để trống" } };
    if (op === "notempty") return { r: !empty, text: `${fd.label} có nội dung`, evidence: { label: fd.label, text: String(raw).slice(0, 60), rule: "có nội dung" } };
    const words = sfList(c.value);
    const hit = sfFindKeywords(raw, words, 3);
    if (op === "has") return { r: !!hit, text: hit ? `${fd.label} có chứa “${hit.words.join("”, “")}”` : `${fd.label} không chứa từ khoá nào`, evidence: hit ? { label: fd.label, text: hit.snippet, rule: `chứa “${hit.words.join("”, “")}”` } : null };
    return { r: !hit, text: hit ? `${fd.label} có chứa “${hit.words[0]}”` : `${fd.label} không chứa ${words.map((w) => `“${w}”`).join(", ")}`, evidence: !hit ? { label: fd.label, text: empty ? "(trống)" : String(raw).slice(0, 60), rule: `không chứa ${words.map((w) => `“${w}”`).join(", ")}` } : null };
  }
  const r = c.op === "no" ? !raw : !!raw;
  return { r, text: `${fd.label}: ${raw ? "có" : "không"}`, evidence: { label: fd.label, text: raw ? "có" : "không", rule: c.op === "no" ? "không" : "có" } };
}
// nhóm điều kiện nối bằng and / or, logic 3 trị: không rõ → không khớp
function sfTestGroup(p, conds, join) {
  const parts = conds.map((c) => sfTestCond(p, c));
  const any = (v) => parts.some((x) => x.r === v);
  const r = join === "or" ? (any(true) ? true : any(null) ? null : false) : (any(false) ? false : any(null) ? null : true);
  const used = join === "or" ? parts.filter((x) => x.r === true) : parts;
  return { r, parts, text: used.map((x) => x.text).join(join === "or" ? " hoặc " : " và "), evidence: used.map((x) => x.evidence).filter(Boolean), unknown: parts.filter((x) => x.r === null).map((x) => x.text) };
}

// ---------- đánh giá một hồ sơ ----------
// Trả về { action: "like"|"nope"|"skip", ok (= action là like), source, code, severity, title, reasons[], evidence[], matchedFlags[], trace[] }
//   source: redflag | filter | rule | profile_age | default      code (lý do báo cáo): redflag distance age keyword photos bio missing rule profile_age default
function sfEvaluate(p, cfgRaw) {
  const cfg = sfSanitizeConfig(cfgRaw);
  p = p || {};
  const trace = [];
  const T = (stage, id, name, r, note) => { if (trace.length < 80) trace.push({ stage, id, name, r, note: note || "" }); };
  const matchedFlags = [];
  const finish = (action, source, code, title, reasons, extra) => Object.assign({ action, ok: action === "like", source, code, severity: null, title, reasons, evidence: [], matchedFlags, trace }, extra);

  // 1) cờ đỏ
  const sevRank = { high: 3, medium: 2, low: 1 };
  cfg.redFlags.forEach((f, i) => {
    if (!f.enabled) { T("redflag", f.id, f.name, "off"); return; }
    const pr = sfCondsProblem(f.conditions);
    if (pr) { T("redflag", f.id, f.name, "invalid", pr); return; }
    const g = sfTestGroup(p, f.conditions, "and");
    if (g.r === true) { matchedFlags.push({ id: f.id, name: f.name, severity: f.severity, action: f.action, index: i + 1, text: g.text, evidence: g.evidence }); T("redflag", f.id, f.name, "match", g.text); }
    else if (g.r === null) T("redflag", f.id, f.name, "unknown", g.unknown.join("; "));
    else T("redflag", f.id, f.name, "pass");
  });
  if (matchedFlags.length) {
    const top = matchedFlags.map((m, i) => [m, i]).sort((a, b) => sevRank[b[0].severity] - sevRank[a[0].severity] || a[1] - b[1])[0][0];
    const more = matchedFlags.length > 1 ? ` (+${matchedFlags.length - 1} cờ khác)` : "";
    return finish(top.action, "redflag", "redflag", `🚩 ${top.name}`, [`🚩 Dính cờ đỏ “${top.name}” (mức ${SF_SEVERITY_LABEL[top.severity].toLowerCase()})${more}: ${top.text} → ${SF_ACTION_LABEL[top.action]}`],
      { severity: top.severity, evidence: top.evidence.map((e) => Object.assign({ flag: top.name }, e)), flag: top });
  }

  // 2) bộ lọc độc lập
  const F = cfg.filters;
  const missing = (id, label, policy) => {
    if (policy === "ignore") { T("filter", id, label, "unknown", "không rõ – bỏ qua bộ lọc"); return null; }
    T("filter", id, label, "match", `không rõ → ${SF_ACTION_LABEL[policy]}`);
    return finish(policy, "filter", "missing", `${label}: không rõ`, [`Không rõ ${label.toLowerCase()} của hồ sơ → ${SF_ACTION_LABEL[policy]} (hệ thống không đoán)`], { evidence: [{ label, text: "không rõ", rule: "cần có dữ liệu" }] });
  };
  const off = (id, label) => T("filter", id, label, "off");
  const hit = (id, label, code, action, title, reason, ev) => { T("filter", id, label, "match", reason); return finish(action, "filter", code, title, [`${reason} → ${SF_ACTION_LABEL[action]}`], { evidence: ev || [] }); };
  const pass = (id, label, note) => T("filter", id, label, "pass", note);

  const runFilters = [
    () => {
      const c = F.distance, L = "Khoảng cách";
      if (!c.enabled) return off("distance", L);
      const v = p.distanceKm;
      if (v == null) return missing("distance", L, c.missing);
      if (v > c.maxKm) return hit("distance", L, "distance", "nope", `Quá xa: ${v} km`, `Khoảng cách ${v} km, xa hơn giới hạn ${c.maxKm} km`, [{ label: L, text: `${v} km`, rule: `≤ ${c.maxKm} km` }]);
      pass("distance", L, `${v} km ≤ ${c.maxKm} km`);
    },
    () => {
      const c = F.age, L = "Tuổi";
      if (!c.enabled) return off("age", L);
      const v = p.age;
      if (v == null) return missing("age", L, c.missing);
      if (v < c.min || v > c.max) return hit("age", L, "age", "nope", `Ngoài khoảng tuổi: ${v}`, `Tuổi ${v}, ngoài khoảng ${c.min}–${c.max}`, [{ label: L, text: `${v} tuổi`, rule: `${c.min}–${c.max}` }]);
      pass("age", L, `${v} trong ${c.min}–${c.max}`);
    },
    () => {
      const c = F.keywords, L = "Từ khoá không mong muốn";
      if (!c.enabled || !c.list.length) return off("keywords", L);
      const h = sfFindKeywords(sfAllText(p), c.list, 5);
      if (h) return hit("keywords", L, "keyword", c.action, `Có từ khoá “${h.words[0]}”`, `Hồ sơ có từ khoá không mong muốn “${h.words.join("”, “")}”`, [{ label: L, text: h.snippet, rule: `chứa “${h.words.join("”, “")}”` }]);
      pass("keywords", L, "không có từ khoá nào");
    },
    () => {
      const c = F.photos, L = "Số ảnh";
      if (!c.enabled) return off("photos", L);
      const v = p.photoCount;
      if (v == null) { T("filter", "photos", L, "unknown", "không rõ số ảnh – bỏ qua"); return null; }
      if (v < c.min || v > c.max) return hit("photos", L, "photos", c.action, `Số ảnh ${v} ngoài ${c.min}–${c.max}`, `Có ${v} ảnh, ngoài khoảng ${c.min}–${c.max}`, [{ label: L, text: `${v} ảnh`, rule: `${c.min}–${c.max}` }]);
      pass("photos", L, `${v} trong ${c.min}–${c.max}`);
    },
    () => {
      const c = F.bio, L = "Tiểu sử";
      const hasKw = c.keywords.length > 0;
      if (!c.enabled || (!c.minLength && !hasKw)) return off("bio", L);
      const len = (p.bio || "").trim().length;
      if (c.minLength && len < c.minLength) return hit("bio", L, "bio", c.action, `Tiểu sử ngắn (${len} ký tự)`, `Tiểu sử chỉ ${len} ký tự, ngắn hơn ${c.minLength}`, [{ label: L, text: `${len} ký tự`, rule: `≥ ${c.minLength}` }]);
      if (hasKw) {
        const h = sfFindKeywords(p.bio || "", c.keywords, 5);
        if (c.match === "has" && h) return hit("bio", L, "bio", c.action, `Tiểu sử có “${h.words[0]}”`, `Tiểu sử có chứa “${h.words.join("”, “")}”`, [{ label: L, text: h.snippet, rule: `chứa “${h.words.join("”, “")}”` }]);
        if (c.match === "hasnot" && !h) return hit("bio", L, "bio", c.action, "Tiểu sử thiếu từ khoá", `Tiểu sử không chứa từ nào trong: ${c.keywords.map((w) => `“${w}”`).join(", ")}`, [{ label: L, text: len ? (p.bio || "").trim().slice(0, 60) : "(trống)", rule: "phải chứa một trong các từ khoá" }]);
      }
      pass("bio", L, "đạt");
    },
    () => {
      const c = F.missingInfo, L = "Thiếu thông tin";
      if (!c.enabled || !c.fields.length) return off("missingInfo", L);
      const lack = [];
      if (c.fields.includes("bio") && !(p.bio || "").trim()) lack.push("tiểu sử");
      if (c.fields.includes("photos") && !p.photoCount) lack.push("ảnh");
      if (c.fields.includes("age") && p.age == null) lack.push("tuổi");
      if (c.fields.includes("distance") && p.distanceKm == null) lack.push("khoảng cách");
      if (lack.length) return hit("missingInfo", L, "missing", c.action, `Thiếu: ${lack.join(", ")}`, `Hồ sơ không có ${lack.join(", ")}`, [{ label: L, text: lack.join(", "), rule: "cần có đủ dữ liệu" }]);
      pass("missingInfo", L, "đủ thông tin");
    }
  ];
  for (const run of runFilters) { const d = run(); if (d) return d; }

  // 3) luật thông minh – số ưu tiên nhỏ chạy trước, bằng nhau thì theo thứ tự trong danh sách
  const order = cfg.rules.map((r, i) => [r, i]).sort((a, b) => a[0].priority - b[0].priority || a[1] - b[1]).map((x) => x[0]);
  for (const r of order) {
    if (!r.enabled) { T("rule", r.id, r.name, "off"); continue; }
    const pr = sfCondsProblem(r.conditions);
    if (pr) { T("rule", r.id, r.name, "invalid", pr); continue; }
    const g = sfTestGroup(p, r.conditions, r.join);
    if (g.r === true) {
      T("rule", r.id, r.name, "match", g.text);
      return finish(r.action, "rule", "rule", `Luật “${r.name}”`, [`Khớp luật “${r.name}” (ưu tiên ${r.priority}): ${g.text} → ${SF_ACTION_LABEL[r.action]}`], { evidence: g.evidence.map((e) => Object.assign({}, e, { ruleName: r.name })), rule: { id: r.id, name: r.name, priority: r.priority } });
    }
    T("rule", r.id, r.name, g.r === null ? "unknown" : "pass", g.r === null ? g.unknown.join("; ") : "");
  }

  // 4) số ngày tạo hồ sơ (tuỳ chọn) – cách tính gốc
  const pa = F.profileAge;
  if (pa.enabled) {
    const days = p.accountAgeDays;
    if (days == null) { const d = missing("profileAge", "Ngày tạo hồ sơ", pa.missing); if (d) { d.source = "profile_age"; return d; } }
    else {
      const below = days <= pa.days;
      const action = below ? pa.below : pa.above;
      T("profile_age", "profileAge", "Số ngày tạo hồ sơ", "match", `${days} ngày ${below ? "≤" : ">"} ${pa.days}`);
      return finish(action, "profile_age", "profile_age", `Hồ sơ tạo ${days} ngày`, [`Hồ sơ tạo ${days} ngày, ${below ? "chưa quá" : "quá"} ${pa.days} ngày → ${SF_ACTION_LABEL[action]}`],
        { evidence: [{ label: "Số ngày tạo hồ sơ", text: `${days} ngày`, rule: `${below ? "≤" : ">"} ${pa.days} ngày` }] });
    }
  } else T("profile_age", "profileAge", "Số ngày tạo hồ sơ", "off");

  // 5) mặc định
  const why = trace.some((t) => t.r === "unknown") ? "Có dữ liệu không rõ nên không áp dụng được một số điều kiện" : "Không có bộ lọc hay luật nào quyết định";
  T("default", "default", "Mặc định", "match");
  return finish(cfg.defaultAction, "default", "default", "Mặc định", [`${why} → mặc định ${SF_ACTION_LABEL[cfg.defaultAction]}`]);
}

// ---------- giới hạn quẹt ----------
// counts = { likes, nopes }. Phiên: đếm mọi lượt quẹt (Like + Nope). Ngày: theo cấu hình day.counts ("like" = chỉ Like, "all" = tất cả).
function sfLimitCheck(cfgRaw, session, day) {
  const L = sfSanitizeConfig(cfgRaw).limits;
  const n = (c) => (c ? (Number(c.likes) || 0) + (Number(c.nopes) || 0) : 0);
  const lk = (c) => (c ? Number(c.likes) || 0 : 0);
  const sUsed = n(session), dUsed = L.day.counts === "all" ? n(day) : lk(day);
  const out = {
    session: { enabled: L.session.enabled, max: L.session.max, used: sUsed, left: Math.max(0, L.session.max - sUsed), hit: L.session.enabled && sUsed >= L.session.max },
    day: { enabled: L.day.enabled, max: L.day.max, used: dUsed, left: Math.max(0, L.day.max - dUsed), hit: L.day.enabled && dUsed >= L.day.max, counts: L.day.counts }
  };
  out.hit = out.day.hit ? "day" : out.session.hit ? "session" : null;
  out.message = out.hit === "day" ? `Đã chạm giới hạn trong ngày (${dUsed}/${L.day.max}${L.day.counts === "like" ? " Like" : " lượt quẹt"}).` : out.hit === "session" ? `Đã chạm giới hạn phiên này (${sUsed}/${L.session.max} lượt quẹt).` : "";
  return out;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    SF_SCHEMA, SF_ACTIONS, SF_FLAG_ACTIONS, SF_SEVERITIES, SF_MISSING, SF_MISSING_FIELDS, SF_TOP_KEYS, SF_MAX, SF_SAFE_MIN_DELAY, SF_ACTION_LABEL, SF_SEVERITY_LABEL, SF_MISSING_LABEL,
    SF_FIELDS, SF_TEXT_OPS, SF_BOOL_OPS, sfFieldIds,
    sfNorm, sfList, sfNum, sfCreatedAt, sfUrlKey, sfPhotoKeys, sfNormalizeUser, sfNormalizeRec,
    sfSanitizeCond, sfSanitizeFlags, sfSanitizeRules, sfCleanKeywords, sfDefaultConfig, sfSanitizeConfig, sfClipList, sfChunkList, sfSplitLongConds, sfMigrateV6, sfValidatePreset, sfIsLegacy,
    sfCondProblem, sfCondsProblem, sfFlagProblem, sfRuleProblem, sfDescribeCond, sfDescribeConds,
    sfNormMap, sfNormMapCached, sfNormCacheStats, SF_NORM_CACHE_MAX, SF_NORM_CACHE_CHARS, sfFindKeywords, sfTestCond, sfTestGroup, sfEvaluate, sfLimitCheck, sfId
  };
}
