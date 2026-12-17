// SwipeFilter 7 – TAB "BỘ LỌC": giới hạn quẹt, tốc độ & chạy nền, bộ lọc độc lập, Smart Rule Builder (luật), Red Flag Center (cờ đỏ).
// Quản lý preset nằm ở panel-presets.js. Mọi thay đổi đi qua SF.editConfig (chuẩn hoá + lưu cục bộ) – không có gì được gửi đi đâu cả.
// Không có bộ lọc "Chỉ hồ sơ đã xác minh" và không có nút "Xem trước" (đã gỡ ở bản 7).
"use strict";

// ---------- ghi cấu hình: gom các thay đổi liên tiếp (kéo thanh trượt không ghi lại cả kho preset 60 lần / giây) ----------
const sfGet = (o, path) => path.reduce((a, k) => (a == null ? a : a[k]), o);
const sfSetPath = (o, path, v) => { let a = o; for (let i = 0; i < path.length - 1; i++) a = a[path[i]]; a[path[path.length - 1]] = v; };
const sfPendingEdits = new Map();
let sfEditTimer = 0;
// áp dụng ngay mọi thay đổi đang chờ (gọi trước khi đổi preset để thay đổi không rơi nhầm sang preset mới)
function sfFlushEdits() {
  clearTimeout(sfEditTimer); sfEditTimer = 0;
  const list = Array.from(sfPendingEdits.values());
  sfPendingEdits.clear();
  if (list.length) SF.editConfig((d) => { for (const m of list) { try { m(d); } catch (_) {} } });
}
function sfEdit(key, mutator, now) {
  sfPendingEdits.set(key, mutator);
  if (now) sfFlushEdits(); else if (!sfEditTimer) sfEditTimer = setTimeout(sfFlushEdits, 40);
}
const sfPut = (path, v, now) => sfEdit(path.join("."), (d) => sfSetPath(d, path, v), now);

// ---------- mẫu dựng sẵn ----------
const SF_FLAG_TEMPLATES = [
  { id: "ads", name: "Dẫn sang app khác / quảng cáo", severity: "high", action: "nope", conditions: [{ field: "anyText", op: "has", value: "telegram, whatsapp, zalo, wechat, crypto, forex, bitcoin, onlyfans, cashapp, sugar daddy, link in bio" }] },
  { id: "money", name: "Nhắc tới tiền / đầu tư", severity: "medium", action: "skip", conditions: [{ field: "bio", op: "has", value: "đầu tư, invest, trading, kiếm tiền, passive income, nạp tiền, usdt" }] },
  { id: "empty", name: "1 ảnh và không có tiểu sử", severity: "medium", action: "nope", conditions: [{ field: "photoCount", max: "1" }, { field: "bio", op: "empty" }] },
  { id: "short", name: "Tiểu sử quá ngắn (dưới 5 ký tự)", severity: "low", action: "skip", conditions: [{ field: "bioLength", max: "4" }] },
  { id: "new3", name: "Hồ sơ vừa tạo (≤ 3 ngày)", severity: "low", action: "skip", conditions: [{ field: "profileAge", max: "3" }] },
  { id: "one", name: "Chỉ có 1 ảnh", severity: "low", action: "skip", conditions: [{ field: "photoCount", max: "1" }] }
];
const SF_RULE_TEMPLATES = [
  { id: "complete", name: "Hồ sơ đầy đặn → Like", priority: 50, join: "and", action: "like", conditions: [{ field: "photoCount", min: "3" }, { field: "bioLength", min: "20" }] },
  { id: "nearnew", name: "Mới tham gia và ở gần → Like", priority: 50, join: "and", action: "like", conditions: [{ field: "profileAge", max: "30" }, { field: "distance", max: "20" }] },
  { id: "nobio", name: "Không có tiểu sử → Skip (tự xem)", priority: 60, join: "and", action: "skip", conditions: [{ field: "bio", op: "empty" }] }
];
const SF_FIELD_SHORT = { anyText: "Bất kỳ chữ nào (bio, việc, trường…)" };
const SF_OPEN_DEFAULT = ["limits"];

function sfBuildFilters(ctx) {
  const root = ctx.root;
  const regs = { filters: [], rules: [], flags: [] };
  let cur = regs.filters;
  const reg = (fn) => { cur.push(fn); return fn; };
  const isFocus = (el) => root.activeElement === el;
  const setVal = (el, v) => { v = String(v == null ? "" : v); if (el.value !== v && !isFocus(el)) el.value = v; };
  const getv = (p) => sfGet(SF.cfg, p);

  // ---------- ô nhập gắn với cấu hình ----------
  const slider = (p, o) => { const c = sfNumberSlider(Object.assign({ value: getv(p), onChange: (v) => sfPut(p, v) }, o)); reg(() => c.set(getv(p))); return c; };
  const pick = (p, options, label) => { const c = sfSelect({ label, options, value: getv(p), onChange: (v) => sfPut(p, v, true) }); reg(() => c.set(getv(p))); return c; };
  const seg = (p, options, label) => { const c = sfSeg({ label, options, value: getv(p), onChange: (v) => sfPut(p, v, true) }); reg(() => c.set(getv(p))); return c; };
  const swc = (p, label) => { const c = sfSwitch({ checked: getv(p), label, onChange: (v) => sfPut(p, v, true) }); reg(() => c.set(getv(p))); return c; };
  const chips = (p, label, placeholder) => { const c = sfChips({ list: getv(p), max: SF_MAX.keywords, maxLen: SF_MAX.keywordLen, label, placeholder, clean: sfCleanKeywords, onChange: (l) => sfPut(p, l, true) }); reg(() => c.set(getv(p))); return c; };
  const dual = (pathLo, pathHi, o) => {
    const c = sfRangeDual(Object.assign({ lo: getv(pathLo), hi: getv(pathHi), onChange: (a, b) => sfEdit(pathLo.join("."), (d) => { sfSetPath(d, pathLo, a); sfSetPath(d, pathHi, b); }) }, o));
    reg(() => c.set(getv(pathLo), getv(pathHi)));
    return c;
  };
  const ACTIONS = SF_ACTIONS.map((a) => ({ id: a, label: SF_ACTION_LABEL[a], kind: a }));
  const MISSING = SF_MISSING.map((m) => ({ id: m, label: SF_MISSING_LABEL[m] }));
  const row = (label, ...ctl) => sfH("div", { class: "row" }, sfH("span", { class: "row-l", text: label }), ...ctl);
  const note = (t, cls) => sfH("div", { class: `note${cls ? " " + cls : ""}`, text: t });

  // ---------- mục gấp có công tắc bật / tắt ----------
  function section(id, title, icon, enabledPath, summaryFn, nodes) {
    const open = id in SF.ui.open ? SF.ui.open[id] : SF_OPEN_DEFAULT.includes(id);
    const acc = sfAccordion({
      id, title, icon, summary: "", open,
      toggle: enabledPath ? { checked: getv(enabledPath), onChange: (v) => sfPut(enabledPath, v, true) } : null,
      onToggle: (o) => SF.setUi({ open: Object.assign({}, SF.ui.open, { [id]: o }) }, { emit: false }),
      body: sfH("div", { class: "acc-in" }, ...nodes)
    });
    reg(() => { if (enabledPath) acc.setEnabled(getv(enabledPath)); acc.setSummary(summaryFn(SF.cfg)); });
    return acc.el;
  }
  const act = (a) => SF_ACTION_LABEL[a];
  const off = "Đang tắt";

  // ======================================================================================================
  // 1) BỘ LỌC ĐỘC LẬP
  // ======================================================================================================
  cur = regs.filters;
  const usage = sfH("div", { class: "usage" });
  const resetBtn = sfConfirmBtn({ text: "Đặt lại thống kê phiên", confirmText: "Bấm lại để đặt lại", icon: "refresh", kind: "ghost", small: true, title: "Đưa thống kê của phiên này về 0 để tiếp tục quẹt (thống kê trong ngày giữ nguyên)", onConfirm: () => { if (ctx.A().resetSession) ctx.A().resetSession(); } });
  reg(() => {
    const l = sfLimitCheck(SF.cfg, SF.session, SF.day);
    sfSetText(usage, `Đã dùng: phiên ${l.session.used}/${l.session.max}${l.session.enabled ? "" : " (tắt)"} · hôm nay ${l.day.used}/${l.day.max}${l.day.enabled ? "" : " (tắt)"} ${l.day.counts === "like" ? "Like" : "lượt"}`);
    sfToggleClass(usage, "hit", !!l.hit);
  });

  const limitsSec = section("limits", "Giới hạn quẹt", "bolt", null, (c) => {
    const L = c.limits;
    return `${L.session.enabled ? `Phiên ${L.session.max}` : "Phiên: không giới hạn"} · ${L.day.enabled ? `Ngày ${L.day.max} ${L.day.counts === "like" ? "Like" : "lượt"}` : "Ngày: không giới hạn"}`;
  }, [
    row("Giới hạn mỗi phiên", swc(["limits", "session", "enabled"], "Bật giới hạn mỗi phiên").el),
    slider(["limits", "session", "max"], { min: 1, max: 2000, sliderMax: 500, unit: "lượt", label: "Số lượt quẹt tối đa mỗi phiên" }).el,
    row("Giới hạn mỗi ngày", swc(["limits", "day", "enabled"], "Bật giới hạn mỗi ngày").el),
    slider(["limits", "day", "max"], { min: 1, max: 2000, sliderMax: 500, unit: "lượt", label: "Số lượt tối đa mỗi ngày" }).el,
    sfField("Giới hạn ngày tính theo", seg(["limits", "day", "counts"], [{ id: "like", label: "Chỉ Like" }, { id: "all", label: "Like + Nope" }], "Giới hạn ngày tính theo")),
    note("Chạm giới hạn thì máy tự dừng và báo cho bạn. Phiên = từ lúc bấm Bắt đầu đến lúc Dừng."),
    usage, sfH("div", { class: "tool-row" }, resetBtn)
  ]);

  const speedSec = section("speed", "Tốc độ & chạy nền", "clock", null, (c) => `Chờ ${c.behavior.delayMin}–${c.behavior.delayMax} giây · nền ${c.behavior.background ? "bật" : "tắt"}`, [
    row("Chạy nền (khi chuyển tab)", swc(["behavior", "background"], "Bật chạy nền").el),
    note("Giữ tab Tinder hoạt động khi bạn chuyển tab hoặc thu nhỏ Chrome. Không chạy được nếu bạn đóng hẳn Chrome.", "sm"),
    sfField("Chờ ít nhất", slider(["behavior", "delayMin"], { min: 0.5, max: 120, sliderMax: 30, step: 0.5, unit: "giây", label: "Thời gian chờ tối thiểu giữa hai lượt" })),
    sfField("Chờ nhiều nhất", slider(["behavior", "delayMax"], { min: 0.5, max: 120, sliderMax: 30, step: 0.5, unit: "giây", label: "Thời gian chờ tối đa giữa hai lượt" })),
    note("Mỗi lượt chờ ngẫu nhiên trong khoảng này. Máy luôn chờ tối thiểu 1 giây.", "sm")
  ]);

  const distanceSec = section("distance", "Khoảng cách", "pin", ["filters", "distance", "enabled"], (c) => (c.filters.distance.enabled ? `Xa nhất ${c.filters.distance.maxKm} km · không rõ → ${SF_MISSING_LABEL[c.filters.distance.missing]}` : off), [
    slider(["filters", "distance", "maxKm"], { min: 1, max: 500, sliderMax: 200, unit: "km", label: "Khoảng cách tối đa" }).el,
    sfField("Khi không rõ khoảng cách", pick(["filters", "distance", "missing"], MISSING, "Khi không rõ khoảng cách")),
    note("Hồ sơ xa hơn giới hạn → Nope. Máy không đoán: không có số km thì làm theo lựa chọn ở trên.", "sm")
  ]);

  const ageSec = section("age", "Tuổi", "user", ["filters", "age", "enabled"], (c) => (c.filters.age.enabled ? `${c.filters.age.min}–${c.filters.age.max} tuổi · không rõ → ${SF_MISSING_LABEL[c.filters.age.missing]}` : off), [
    dual(["filters", "age", "min"], ["filters", "age", "max"], { min: 18, max: 99, label: "Khoảng tuổi", minLabel: "Từ", maxLabel: "Đến", unit: "tuổi" }).el,
    sfField("Khi không rõ tuổi", pick(["filters", "age", "missing"], MISSING, "Khi không rõ tuổi")),
    note("Ngoài khoảng tuổi → Nope.", "sm")
  ]);

  const kwSec = section("keywords", "Từ khoá không mong muốn", "tag", ["filters", "keywords", "enabled"], (c) => (c.filters.keywords.enabled ? `${c.filters.keywords.list.length} từ khoá → ${act(c.filters.keywords.action)}` : off), [
    chips(["filters", "keywords", "list"], "Từ khoá không mong muốn", "Nhập từ khoá rồi nhấn Enter hoặc dấu phẩy").el,
    sfField("Khi hồ sơ có từ khoá", seg(["filters", "keywords", "action"], ACTIONS, "Hành động khi có từ khoá")),
    note("Tìm trong tiểu sử, tên, công việc, trường học, sở thích, thành phố. Không phân biệt hoa/thường và dấu (“Phượt” = “phuot”).", "sm")
  ]);

  const ageDaysSec = section("profileAge", "Số ngày tạo hồ sơ", "calendar", ["filters", "profileAge", "enabled"],
    (c) => (c.filters.profileAge.enabled ? `≤ ${c.filters.profileAge.days} ngày → ${act(c.filters.profileAge.below)} · quá → ${act(c.filters.profileAge.above)}` : "Đang tắt (không bắt buộc)"), [
    slider(["filters", "profileAge", "days"], { min: 0, max: 20000, sliderMax: 365, unit: "ngày", label: "Ngưỡng số ngày tạo hồ sơ" }).el,
    sfField("Hồ sơ tạo ≤ ngưỡng (còn mới)", seg(["filters", "profileAge", "below"], ACTIONS, "Hành động khi hồ sơ còn mới")),
    sfField("Hồ sơ tạo > ngưỡng (đã lâu)", seg(["filters", "profileAge", "above"], ACTIONS, "Hành động khi hồ sơ đã lâu")),
    sfField("Khi không xác định được ngày tạo", pick(["filters", "profileAge", "missing"], MISSING, "Khi không rõ ngày tạo hồ sơ")),
    note("Cách tính giữ nguyên như trước: số ngày = hôm nay − thời điểm tạo hồ sơ, đọc từ mã hồ sơ của Tinder. Bộ lọc này không bắt buộc – tắt thì máy bỏ qua.", "sm")
  ]);

  const photoSec = section("photos", "Số ảnh", "camera", ["filters", "photos", "enabled"], (c) => (c.filters.photos.enabled ? `${c.filters.photos.min}–${c.filters.photos.max} ảnh → ${act(c.filters.photos.action)} nếu ngoài khoảng` : off), [
    dual(["filters", "photos", "min"], ["filters", "photos", "max"], { min: 0, max: 9, label: "Khoảng số ảnh", minLabel: "Từ", maxLabel: "Đến", unit: "ảnh" }).el,
    sfField("Khi số ảnh ngoài khoảng", seg(["filters", "photos", "action"], ACTIONS, "Hành động khi số ảnh ngoài khoảng")),
    note("Không rõ số ảnh thì bộ lọc này bỏ qua (không coi là 0 ảnh).", "sm")
  ]);

  const bioSec = section("bio", "Tiểu sử", "text", ["filters", "bio", "enabled"], (c) => {
    const b = c.filters.bio, p = [];
    if (b.minLength) p.push(`≥ ${b.minLength} ký tự`);
    if (b.keywords.length) p.push(`${b.keywords.length} từ khoá (${b.match === "has" ? "có" : "thiếu"})`);
    return b.enabled ? (p.length ? `${p.join(" · ")} → ${act(b.action)}` : "Chưa đặt điều kiện") : off;
  }, [
    sfField("Độ dài tối thiểu", slider(["filters", "bio", "minLength"], { min: 0, max: 1000, sliderMax: 300, unit: "ký tự", label: "Độ dài tiểu sử tối thiểu" })),
    sfField("Từ khoá trong tiểu sử", chips(["filters", "bio", "keywords"], "Từ khoá tiểu sử", "Nhập từ khoá rồi nhấn Enter")),
    sfField("Áp dụng khi tiểu sử", seg(["filters", "bio", "match"], [{ id: "has", label: "Có chứa từ khoá" }, { id: "hasnot", label: "Không chứa từ nào" }], "Kiểu so khớp từ khoá tiểu sử")),
    sfField("Hành động", seg(["filters", "bio", "action"], ACTIONS, "Hành động theo tiểu sử")),
    note("Tiểu sử ngắn hơn mức tối thiểu, hoặc khớp kiểu từ khoá ở trên → làm theo hành động đã chọn.", "sm")
  ]);

  // thiếu thông tin: 4 ô chọn
  const missPath = ["filters", "missingInfo", "fields"];
  const MISS_LABEL = { bio: "Tiểu sử", photos: "Ảnh", age: "Tuổi", distance: "Khoảng cách" };
  const missBtns = SF_MISSING_FIELDS.map((f) => {
    const b = sfH("button", { type: "button", class: "chk", role: "checkbox", "aria-checked": "false", dataset: { f }, title: `Hồ sơ thiếu ${MISS_LABEL[f].toLowerCase()}` }, sfIcon("check", 12), sfH("span", { text: MISS_LABEL[f] }));
    b.addEventListener("click", () => {
      const on = b.getAttribute("aria-checked") !== "true";
      sfSetAttr(b, "aria-checked", String(on));
      const now = SF_MISSING_FIELDS.filter((x) => (x === f ? on : getv(missPath).includes(x)));
      sfPut(missPath, now, true);
    });
    return b;
  });
  const missRow = sfH("div", { class: "chks", role: "group", "aria-label": "Thông tin cần có" }, ...missBtns);
  reg(() => { const cur2 = getv(missPath); missBtns.forEach((b) => sfSetAttr(b, "aria-checked", String(cur2.includes(b.dataset.f)))); });
  const missSec = section("missingInfo", "Thiếu thông tin", "alert", ["filters", "missingInfo", "enabled"], (c) => {
    const m = c.filters.missingInfo;
    return m.enabled ? `${m.fields.length ? m.fields.map((f) => MISS_LABEL[f].toLowerCase()).join(", ") : "chưa chọn"} → ${act(m.action)}` : off;
  }, [
    sfField("Hồ sơ không có", missRow),
    sfField("Hành động", seg(["filters", "missingInfo", "action"], ACTIONS, "Hành động khi thiếu thông tin")),
    note("Dùng khi bạn muốn chỉ xét hồ sơ có đủ thông tin; thiếu thì Skip để tự xem, hoặc Nope.", "sm")
  ]);

  const defaultFilterSeg = seg(["defaultAction"], ACTIONS, "Kết quả mặc định");
  const defaultSec = section("default", "Kết quả mặc định", "star", null, (c) => `Khi không gì quyết định → ${act(c.defaultAction)}`, [
    defaultFilterSeg.el,
    note("Dùng khi không cờ đỏ, bộ lọc hay luật nào quyết định. Skip = máy dừng lại để bạn tự quẹt (an toàn nhất).", "sm")
  ]);

  const order = note("Thứ tự xét mỗi hồ sơ: 🚩 Cờ đỏ → Bộ lọc → Luật → Ngày tạo hồ sơ → Kết quả mặc định. Dữ liệu không rõ thì điều kiện KHÔNG khớp – máy không đoán.", "info");
  const vFilters = sfH("div", { class: "sub-view", dataset: { sub: "filters" } }, order, limitsSec, speedSec, distanceSec, ageSec, kwSec, ageDaysSec, photoSec, bioSec, missSec, defaultSec);

  // ======================================================================================================
  // Ô ĐIỀU KIỆN (dùng chung cho luật và cờ đỏ)
  // ======================================================================================================
  const fieldGroups = () => {
    const g = new Map();
    for (const id of sfFieldIds(true)) { const f = SF_FIELDS[id]; if (!g.has(f.group)) g.set(f.group, []); g.get(f.group).push(id); }
    return g;
  };
  const noValueOp = (op) => !!SF_TEXT_OPS.find((o) => o.id === op && o.noValue);

  function condRow(kind, ownerId, idx, cond, onlyOne) {
    const key = `${kind}.${ownerId}.c${idx}`;
    const prop = (name, v, now) => sfEdit(`${key}.${name}`, (d) => { const o = d[kind].find((x) => x.id === ownerId); const c = o && o.conditions[idx]; if (c) c[name] = v; }, now);
    const fd = SF_FIELDS[cond.field];
    const fsel = sfH("select", { class: "sel sm", "aria-label": "Trường dữ liệu", dataset: { fk: `${key}.field` } });
    if (!fd) fsel.appendChild(sfH("option", { value: "", text: "— chọn trường —" }));
    for (const [g, ids] of fieldGroups()) {
      const og = sfH("optgroup", { label: g });
      for (const id of ids) og.appendChild(sfH("option", { value: id, text: SF_FIELD_SHORT[id] || SF_FIELDS[id].label }));
      fsel.appendChild(og);
    }
    if (fd && fd.legacy) fsel.appendChild(sfH("option", { value: cond.field, text: fd.label }));
    fsel.addEventListener("change", () => {
      const v = fsel.value, f = SF_FIELDS[v];
      if (!f) return;
      sfEdit(`${key}.field`, (d) => { const o = d[kind].find((x) => x.id === ownerId); const c = o && o.conditions[idx]; if (c) Object.assign(c, { field: v, min: "", max: "", value: "", op: f.type === "text" ? "has" : f.type === "bool" ? "yes" : "" }); }, true);
    });
    const rm = sfBtn({ icon: "trash", iconOnly: true, kind: "ghost", small: true, title: onlyOne ? "Cần ít nhất một điều kiện" : "Xoá điều kiện này", disabled: onlyOne, onClick: () => sfEdit(`${key}.rm`, (d) => { const o = d[kind].find((x) => x.id === ownerId); if (o && o.conditions.length > 1) o.conditions.splice(idx, 1); }, true) });
    const prob = sfH("div", { class: "hint err", role: "alert", hidden: true });
    const textIn = (ph, name, label) => {
      const el = sfH("input", { type: "text", class: name === "value" ? "txt" : "num sm", inputmode: name === "value" ? "text" : "decimal", placeholder: ph, maxlength: name === "value" ? String(SF_MAX.str) : "12", "aria-label": label, dataset: { fk: `${key}.${name}` } });
      el.addEventListener("input", () => prop(name, el.value));
      el.addEventListener("blur", () => ctx.refresh());
      return el;
    };
    let ctl = [], syncCtl = () => {};
    if (fd && fd.type === "number") {
      const lo = textIn("Từ", "min", `${fd.label}: từ`), hi = textIn("Đến", "max", `${fd.label}: đến`);
      ctl = [sfH("span", { class: "cond-l", text: "từ" }), lo, sfH("span", { class: "cond-l", text: "đến" }), hi, sfH("span", { class: "unit", text: fd.unit })];
      syncCtl = (c) => { setVal(lo, c.min); setVal(hi, c.max); };
    } else if (fd && fd.type === "text") {
      const ops = sfH("select", { class: "sel sm", "aria-label": "Kiểu so khớp" }, ...SF_TEXT_OPS.map((o) => sfH("option", { value: o.id, text: o.label })));
      ops.addEventListener("change", () => prop("op", ops.value, true));
      const val = textIn("từ khoá, cách nhau bằng dấu phẩy", "value", `${fd.label}: từ khoá`);
      ctl = [ops, noValueOp(cond.op) ? null : val];
      syncCtl = (c) => { if (ops.value !== c.op && !isFocus(ops)) ops.value = c.op; setVal(val, c.value); };
    } else if (fd && fd.type === "bool") {
      const yn = sfH("select", { class: "sel sm", "aria-label": "Có hay không" }, ...SF_BOOL_OPS.map((o) => sfH("option", { value: o.id, text: o.label })));
      yn.addEventListener("change", () => prop("op", yn.value, true));
      ctl = [yn];
      syncCtl = (c) => { if (yn.value !== c.op && !isFocus(yn)) yn.value = c.op; };
    }
    const el = sfH("div", { class: "cond" }, sfH("div", { class: "cond-top" }, fsel, rm), sfH("div", { class: "cond-ctl" }, ...ctl), prob);
    return {
      el,
      sync(c) {
        if (fsel.value !== c.field && !isFocus(fsel)) fsel.value = SF_FIELDS[c.field] ? c.field : "";
        syncCtl(c);
        const p = sfCondProblem(c);
        sfSetText(prob, p ? `⚠ ${p}` : "");
        sfSetHidden(prob, !p);
      }
    };
  }

  // chip kết quả của luật / cờ với hồ sơ đang hiện (đọc từ dấu vết đánh giá – chỉ để xem, không đổi gì)
  const TRACE_TXT = {
    match: ["Khớp hồ sơ đang hiện", "yes"], pass: ["Không khớp hồ sơ đang hiện", "none"], unknown: ["Chưa đủ dữ liệu để xét hồ sơ đang hiện", "warn"],
    invalid: ["Chưa hợp lệ – đang bị bỏ qua", "warn"], off: ["Đang tắt", "none"]
  };
  function traceOf(kind, id) {
    const vw = ctx.view(), v = vw && vw.v;
    if (!v || !Array.isArray(v.trace)) return null;
    const t = v.trace.find((x) => x.stage === (kind === "rules" ? "rule" : "redflag") && x.id === id);
    return t ? { r: t.r, note: t.note } : { r: "later" };
  }

  // ======================================================================================================
  // THẺ LUẬT / THẺ CỜ ĐỎ
  // ======================================================================================================
  function ownerCard(kind, id, openCards) {
    const isRule = kind === "rules";
    const item0 = SF.cfg[kind].find((x) => x.id === id);
    const upd = (name, v, now) => sfEdit(`${kind}.${id}.${name}`, (d) => { const o = d[kind].find((x) => x.id === id); if (o) o[name] = v; }, now);
    const idxOf = (d) => d[kind].findIndex((x) => x.id === id);

    const nameIn = sfH("input", { type: "text", class: "txt", maxlength: String(SF_MAX.name), "aria-label": isRule ? "Tên luật" : "Tên cờ đỏ", dataset: { fk: `${kind}.${id}.name` } });
    nameIn.addEventListener("input", () => upd("name", nameIn.value));
    nameIn.addEventListener("blur", () => ctx.refresh());
    const priority = isRule ? sfNumberSlider({ min: 1, max: 100, value: item0.priority, label: "Ưu tiên", unit: "", onChange: (v) => upd("priority", v) }) : null;
    const join = isRule ? sfSeg({ label: "Nối các điều kiện", options: [{ id: "and", label: "VÀ – tất cả đều đúng" }, { id: "or", label: "HOẶC – một cái đúng" }], value: item0.join, onChange: (v) => upd("join", v, true) }) : null;
    const sev = isRule ? null : sfSeg({ label: "Mức độ", options: SF_SEVERITIES.map((s) => ({ id: s, label: SF_SEVERITY_LABEL[s], kind: `sev-${s}` })), value: item0.severity, onChange: (v) => upd("severity", v, true) });
    const actSeg = sfSeg({ label: isRule ? "Thì" : "Hành động khi dính cờ", options: (isRule ? SF_ACTIONS : SF_FLAG_ACTIONS).map((a) => ({ id: a, label: SF_ACTION_LABEL[a], kind: a })), value: item0.action, onChange: (v) => upd("action", v, true) });
    const rows = item0.conditions.map((c, i) => condRow(kind, id, i, c, item0.conditions.length <= 1));
    const condBox = sfH("div", { class: "conds" }, ...rows.map((r) => r.el));
    const addCond = sfBtn({ text: "Thêm điều kiện", icon: "plus", kind: "soft", small: true, onClick: () => sfEdit(`${kind}.${id}.addc`, (d) => { const o = d[kind].find((x) => x.id === id); if (o && o.conditions.length < SF_MAX.conds) o.conditions.push({ field: "photoCount", min: "3", max: "", op: "", value: "" }); }, true) });
    const sentence = sfH("div", { class: "sentence" });
    const problem = sfH("div", { class: "badge warn", role: "alert", hidden: true });
    const chip = sfH("span", { class: "badge none", hidden: true });
    const dup = sfBtn({ text: "Sao chép", icon: "copy", kind: "ghost", small: true, onClick: () => sfEdit(`${kind}.${id}.dup`, (d) => {
      const i = idxOf(d), max = isRule ? SF_MAX.rules : SF_MAX.flags;
      if (i < 0 || d[kind].length >= max) return;
      const c = JSON.parse(JSON.stringify(d[kind][i]));
      c.id = sfId(isRule ? "rule" : "rf"); c.name = `${String(c.name).slice(0, SF_MAX.name - 11)} (bản sao)`; c.enabled = false;
      d[kind].splice(i + 1, 0, c);
    }, true) });
    const del = sfConfirmBtn({ text: isRule ? "Xoá luật" : "Xoá cờ", confirmText: "Bấm lại để xoá", icon: "trash", kind: "danger", small: true, onConfirm: () => sfEdit(`${kind}.${id}.del`, (d) => { d[kind] = d[kind].filter((x) => x.id !== id); }, true) });
    const body = sfH("div", { class: "card-b" },
      sfField(isRule ? "Tên luật" : "Tên cờ đỏ", nameIn),
      isRule ? sfField("Ưu tiên (1 = chạy đầu tiên, 100 = chạy cuối)", priority) : sfField("Mức độ", sev),
      sfH("div", { class: "fld" }, sfH("div", { class: "fld-l", text: isRule ? "NẾU" : "Dính cờ khi (tất cả đúng)" }), isRule ? join.el : null, condBox, addCond),
      sfField(isRule ? "THÌ" : "Hành động", actSeg),
      sentence, problem, chip,
      sfH("div", { class: "card-foot" }, dup, del));
    const acc = sfAccordion({
      id: `${kind}-${id}`, title: item0.name, icon: isRule ? "rule" : "flag", summary: "", open: openCards.has(id),
      toggle: { checked: item0.enabled, onChange: (v) => upd("enabled", v, true) },
      onToggle: (o) => (o ? openCards.add(id) : openCards.delete(id)), body
    });
    const titleEl = acc.el.querySelector(".acc-t b");
    acc.el.classList.add(isRule ? "rule-card" : "flag-card");
    if (!isRule) acc.el.dataset.sev = item0.severity;
    return {
      el: acc.el,
      sync(it, i, order) {
        sfSetText(titleEl, it.name);
        setVal(nameIn, it.name);
        acc.setEnabled(it.enabled);
        if (isRule) { priority.set(it.priority); join.set(it.join); sfSetHidden(join.el, it.conditions.length < 2); } else { sev.set(it.severity); acc.el.dataset.sev = it.severity; }
        actSeg.set(it.action);
        rows.forEach((r, k) => r.sync(it.conditions[k]));
        addCond.disabled = it.conditions.length >= SF_MAX.conds;
        const text = isRule ? `NẾU ${sfDescribeConds(it.conditions, it.join)} THÌ ${SF_ACTION_LABEL[it.action]}` : `Dính cờ khi ${sfDescribeConds(it.conditions, "and")} → ${SF_ACTION_LABEL[it.action]}`;
        sfSetText(sentence, text);
        const pr = isRule ? sfRuleProblem(it) : sfFlagProblem(it);
        sfSetText(problem, pr ? `⚠ Chưa hợp lệ: ${pr}. ${isRule ? "Luật" : "Cờ"} này đang được bỏ qua cho đến khi bạn điền đủ.` : "");
        sfSetHidden(problem, !pr);
        const t = it.enabled ? traceOf(kind, it.id) : { r: "off" };
        if (t && TRACE_TXT[t.r]) { sfSetText(chip, TRACE_TXT[t.r][0]); sfSetClass(chip, `badge ${TRACE_TXT[t.r][1]}`); sfSetHidden(chip, false); sfSetAttr(chip, "title", t.note || null); }
        else if (t && t.r === "later") { sfSetText(chip, "Chưa xét (hồ sơ đang hiện đã có kết quả từ bước trước)"); sfSetClass(chip, "badge none"); sfSetHidden(chip, false); }
        else sfSetHidden(chip, true);
        const pre = isRule ? `#${order.get(it.id)} · ` : `${SF_SEVERITY_LABEL[it.severity]} · `;
        sfSetText(acc.el.querySelector(".acc-sum"), `${t && t.r === "match" ? "● Đang khớp · " : ""}${pre}${text}`);
      }
    };
  }

  // danh sách thẻ: chỉ vẽ lại khi cấu trúc đổi (thêm / xoá / đổi loại điều kiện); chỉnh giá trị thì chỉ cập nhật ô nhập (không mất con trỏ, không phá bộ gõ)
  function dynList(kind, emptyText) {
    const openCards = new Set();
    const box = sfH("div", { class: "cards" });
    let sig = null, cards = [];
    const sigOf = (it) => `${it.id}|${it.conditions.map((c) => { const f = SF_FIELDS[c.field]; return f ? c.field + (f.type === "text" && noValueOp(c.op) ? ":nv" : "") : "?"; }).join(",")}`;
    return {
      el: box,
      count: () => SF.cfg[kind].length,
      sync() {
        const list = SF.cfg[kind];
        const s = list.map(sigOf).join(";");
        if (s !== sig) {
          sig = s;
          sfKeepFocus(root, box, () => {
            sfClear(box);
            cards = list.map((it) => ownerCard(kind, it.id, openCards));
            cards.forEach((c) => box.appendChild(c.el));
            if (!list.length) box.appendChild(sfH("div", { class: "empty", text: emptyText }));
          });
        }
        const order = new Map(list.map((r, i) => [r, i]).sort((a, b) => (a[0].priority || 0) - (b[0].priority || 0) || a[1] - b[1]).map((x, k) => [x[0].id, k + 1]));
        cards.forEach((c, i) => c.sync(list[i], i, order));
      },
      open(id) { openCards.add(id); }
    };
  }
  const addOwner = (kind, tpl, list) => {
    const isRule = kind === "rules", id = sfId(isRule ? "rule" : "rf");
    list.open(id);
    sfEdit(`${kind}.add`, (d) => {
      if (d[kind].length >= (isRule ? SF_MAX.rules : SF_MAX.flags)) return;
      const n = d[kind].length + 1;
      const base = tpl ? JSON.parse(JSON.stringify(tpl)) : isRule
        ? { name: `Luật ${n}`, priority: 50, join: "and", action: "like", conditions: [{ field: "photoCount", min: "3" }] }
        : { name: `Cờ đỏ ${n}`, severity: "medium", action: "nope", conditions: [{ field: "photoCount", max: "1" }] };
      // luật / cờ TỰ TẠO bắt đầu ở trạng thái TẮT (bạn chỉnh xong rồi mới bật); mẫu dựng sẵn thì bật ngay vì điều kiện đã đầy đủ
      d[kind].push(Object.assign({ enabled: !!tpl }, base, { id, enabled: !!tpl }));
    }, true);
  };

  // ======================================================================================================
  // 2) LUẬT (Smart Rule Builder)
  // ======================================================================================================
  cur = regs.rules;
  const rulesList = dynList("rules", "Chưa có luật nào. Luật cho phép quyết định theo nhiều điều kiện cùng lúc, ví dụ: NẾU ≥ 3 ảnh VÀ tiểu sử ≥ 20 ký tự THÌ Like.");
  const ruleTpl = sfSelect({ label: "Thêm luật từ mẫu", options: [{ id: "", label: "Thêm luật từ mẫu…" }].concat(SF_RULE_TEMPLATES.map((t) => ({ id: t.id, label: t.name }))), value: "", onChange: (v) => { const t = SF_RULE_TEMPLATES.find((x) => x.id === v); if (t) addOwner("rules", t, rulesList); ruleTpl.set(""); } });
  const defaultRuleSeg = seg(["defaultAction"], ACTIONS, "Kết quả mặc định");
  reg(() => rulesList.sync());
  const vRules = sfH("div", { class: "sub-view", dataset: { sub: "rules" } },
    note("Luật chạy sau cờ đỏ và bộ lọc. Số ưu tiên NHỎ chạy trước; luật đầu tiên khớp sẽ quyết định. Luật mới tạo ở trạng thái TẮT – chỉnh xong thì bật.", "info"),
    sfH("div", { class: "add-row" }, sfBtn({ text: "Thêm luật", icon: "plus", kind: "primary", small: true, onClick: () => addOwner("rules", null, rulesList) }), ruleTpl.el),
    rulesList.el,
    sfH("section", { class: "acc open default-card" }, sfH("div", { class: "acc-top" }, sfH("div", { class: "acc-t flat" }, sfH("b", { text: "Kết quả mặc định" }), sfH("span", { class: "acc-sum", text: "Khi không luật nào khớp" }))), sfH("div", { class: "acc-b" }, sfH("div", { class: "acc-in" }, defaultRuleSeg.el, note("Dữ liệu không rõ thì điều kiện KHÔNG khớp – máy không đoán. Skip = dừng lại cho bạn tự quẹt.", "sm")))));

  // ======================================================================================================
  // 3) CỜ ĐỎ (Red Flag Center)
  // ======================================================================================================
  cur = regs.flags;
  const flagsList = dynList("redFlags", "Chưa có cờ đỏ nào. Thêm cờ mẫu bên trên hoặc tự tạo cờ theo từ khoá / số ảnh / tiểu sử…");
  const flagTpl = sfSelect({ label: "Thêm cờ đỏ từ mẫu", options: [{ id: "", label: "Thêm cờ mẫu…" }].concat(SF_FLAG_TEMPLATES.map((t) => ({ id: t.id, label: t.name }))), value: "", onChange: (v) => { const t = SF_FLAG_TEMPLATES.find((x) => x.id === v); if (t) addOwner("redFlags", { name: t.name, severity: t.severity, action: t.action, conditions: t.conditions }, flagsList); flagTpl.set(""); } });
  const flagStat = sfH("div", { class: "rf-sum" });
  const evBox = sfH("div", { class: "rf-events" });
  let evSig = "";
  const SEV_CLS = { low: "sev-low", medium: "sev-medium", high: "sev-high" };
  reg(() => {
    flagsList.sync();
    const fl = SF.cfg.redFlags, on = fl.filter((f) => f.enabled && !sfFlagProblem(f)).length;
    const hits = SF.log.filter((e) => e && e.source === "redflag");
    sfSetText(flagStat, `${fl.length} cờ · ${on} đang hoạt động · ${hits.length} hồ sơ dính cờ trong ${SF.log.length} hồ sơ gần nhất`);
    const ev = hits.slice(0, 6), s = ev.map((e) => e.t).join(",");
    if (s !== evSig) {
      evSig = s; sfClear(evBox);
      if (!ev.length) evBox.appendChild(sfH("div", { class: "empty", text: "Chưa có hồ sơ nào dính cờ đỏ trong nhật ký." }));
      for (const e of ev) {
        const evid = (e.evidence && e.evidence[0]) || null;
        evBox.appendChild(sfH("div", { class: "rf-ev", title: (e.reasons || []).join("\n") },
          sfH("div", { class: "rf-ev-h" }, sfH("span", { class: `badge ${SEV_CLS[e.severity] || "none"}`, text: SF_SEVERITY_LABEL[e.severity] || "?" }), sfH("b", { text: e.flag || e.title || "Cờ đỏ" }), sfH("span", { class: `chip-res sm ${e.action}`, text: SF_ACTION_LABEL[e.action] || "–" }), sfH("span", { class: "log-t", text: sfFmtTime(e.t) })),
          sfH("div", { class: "rf-ev-b", text: `${e.name || "?"}${e.age != null ? ", " + e.age : ""} – ${(e.reasons && e.reasons[0]) || ""}` }),
          evid ? sfH("div", { class: "rf-ev-e" }, sfH("i", { text: `${evid.label}: ` }), `${evid.text}${evid.rule ? ` (${evid.rule})` : ""}`) : null));
      }
    }
  });
  const vFlags = sfH("div", { class: "sub-view", dataset: { sub: "flags" } },
    note("🚩 Cờ đỏ chỉ là TÍN HIỆU giúp lọc nhanh – không phải bằng chứng hồ sơ giả hay có ý xấu. Cờ chạy đầu tiên; mức độ cao được xét trước; mọi cờ khớp đều được ghi lại.", "info"),
    flagStat,
    sfH("div", { class: "add-row" }, sfBtn({ text: "Thêm cờ đỏ", icon: "plus", kind: "primary", small: true, onClick: () => addOwner("redFlags", null, flagsList) }), flagTpl.el),
    flagsList.el,
    sfH("div", { class: "sec-h" }, sfH("b", { text: "Hồ sơ dính cờ gần đây" })), evBox);

  // ======================================================================================================
  // Điều hướng 4 khu vực
  // ======================================================================================================
  const presets = sfBuildPresets(ctx);
  const views = { filters: { el: vFilters, sync: () => regs.filters.forEach((f) => f()) }, rules: { el: vRules, sync: () => regs.rules.forEach((f) => f()) }, flags: { el: vFlags, sync: () => regs.flags.forEach((f) => f()) }, presets };
  const subSeg = sfSeg({
    label: "Khu vực bộ lọc", value: SF.ui.sub,
    options: [{ id: "filters", label: "Bộ lọc", icon: "filter" }, { id: "rules", label: "Luật", icon: "rule" }, { id: "flags", label: "Cờ đỏ", icon: "flag" }, { id: "presets", label: "Preset", icon: "cloud" }],
    onChange: (v) => SF.setUi({ sub: v })
  });
  subSeg.el.classList.add("subnav");
  const lab = (id) => subSeg.el.querySelector(`[data-v="${id}"] span`);
  const el = sfH("div", { class: "flt" }, subSeg.el, vFilters, vRules, vFlags, presets.el);
  function sync() {
    const sub = views[SF.ui.sub] ? SF.ui.sub : "filters";
    subSeg.set(sub);
    for (const [id, v] of Object.entries(views)) sfSetHidden(v.el, id !== sub);
    views[sub].sync();
    const r = SF.cfg.rules.length, f = SF.cfg.redFlags.length;
    sfSetText(lab("rules"), r ? `Luật (${r})` : "Luật");
    sfSetText(lab("flags"), f ? `Cờ đỏ (${f})` : "Cờ đỏ");
  }
  return { el, sync, onShow: sync };
}
