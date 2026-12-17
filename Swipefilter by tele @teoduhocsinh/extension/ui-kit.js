// SwipeFilter 7 – BỘ ĐIỀU KHIỂN GIAO DIỆN dùng chung: tạo phần tử DOM an toàn (không innerHTML), biểu tượng SVG, định dạng số / ngày,
// và các ô nhập: công tắc, thanh trượt + ô nhập đồng bộ, thanh tuổi kép, chip từ khoá, ô chọn, nút chọn nhanh, mục gấp.
// Chỉ dựng bằng DOM API + CSSOM (không chèn HTML / style chuỗi) nên chạy được cả trên trang có CSP chặt.
"use strict";

// ---------- định dạng (thuần, kiểm thử được trong Node) ----------
const sfPad2 = (n) => String(n).padStart(2, "0");
function sfFmtDate(ms) { const d = new Date(ms); return isNaN(d) ? "" : `${sfPad2(d.getDate())}/${sfPad2(d.getMonth() + 1)}/${d.getFullYear()}`; }
function sfFmtTime(ms) { const d = new Date(ms); return isNaN(d) ? "" : `${sfPad2(d.getHours())}:${sfPad2(d.getMinutes())}`; }
function sfFmtDateTime(ms) { const a = sfFmtDate(ms); return a ? `${a} ${sfFmtTime(ms)}` : ""; }
// "5 giây trước", "3 phút trước", "2 giờ trước", "4 ngày trước"
function sfFmtAgo(ms, now) {
  const s = Math.max(0, Math.round(((now == null ? Date.now() : now) - ms) / 1000));
  if (s < 5) return "vừa xong";
  if (s < 60) return `${s} giây trước`;
  if (s < 3600) return `${Math.floor(s / 60)} phút trước`;
  if (s < 86400) return `${Math.floor(s / 3600)} giờ trước`;
  return `${Math.floor(s / 86400)} ngày trước`;
}
// số ngày tạo hồ sơ: 87 → "87 ngày"; không rõ → "? ngày"
const sfFmtDays = (d) => (Number.isFinite(d) ? `${d} ngày` : "? ngày");
const sfFmtInt = (n) => (Number.isFinite(n) ? n.toLocaleString("vi-VN") : "–");
// tiến độ: 12/200 → 6
const sfPercent = (used, max) => (max > 0 ? Math.max(0, Math.min(100, Math.round((used / max) * 100))) : 0);
// chuyển chữ thường có dấu → hiển thị tên trường an toàn
const sfClip = (s, n) => { s = String(s == null ? "" : s); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
// địa chỉ ảnh an toàn để mở / tìm kiếm: chỉ https, bỏ ký tự điều khiển
const sfSafeUrl = (u) => { try { const x = new URL(String(u)); return x.protocol === "https:" ? x.href : ""; } catch (_) { return ""; } };
// liên kết tìm ảnh ngược (chỉ mở khi bạn bấm)
const sfLensUrl = (photo) => { const u = sfSafeUrl(photo); return u ? "https://lens.google.com/uploadbyurl?url=" + encodeURIComponent(u) : ""; };

// ---------- DOM ----------
const SF_SVG_NS = "http://www.w3.org/2000/svg";
// sfH("div", { class: "x", onclick: fn, dataset: {a: 1}, style: {color: "red"}, text: "…", "aria-label": "…" }, ...con)
function sfH(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k === "dataset") for (const [dk, dv] of Object.entries(v)) el.dataset[dk] = dv;
      else if (k === "style") for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith("--")) el.style.setProperty(sk, sv); else el.style[sk] = sv; }
      else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (["value", "checked", "disabled", "hidden", "selected", "readOnly", "multiple", "indeterminate"].includes(k)) el[k] = v;
      else el.setAttribute(k, v === true ? "" : String(v));
    }
  }
  sfAppend(el, kids);
  return el;
}
function sfAppend(el, kids) {
  for (const c of kids) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) sfAppend(el, c);
    else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
const sfClear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
// chỉ ghi khi khác → không làm trình duyệt dàn lại trang khi 700 ms cập nhật một lần
const sfSetText = (el, t) => { t = String(t == null ? "" : t); if (el.textContent !== t) el.textContent = t; };
const sfSetAttr = (el, k, v) => { if (v === null || v === undefined || v === false) { if (el.hasAttribute(k)) el.removeAttribute(k); } else { const s = v === true ? "" : String(v); if (el.getAttribute(k) !== s) el.setAttribute(k, s); } };
const sfSetHidden = (el, v) => { v = !!v; if (el.hidden !== v) el.hidden = v; }; // chỉ ghi khi đổi: gán hidden=true lần nữa vẫn tạo một thay đổi DOM
const sfSetClass = (el, c) => { if (el.className !== c) el.className = c; };
const sfToggleClass = (el, c, on) => { if (el.classList.contains(c) !== !!on) el.classList.toggle(c, !!on); };

// ---------- biểu tượng (SVG nét, 24×24) ----------
const SF_ICONS = {
  play: ["fill", "M8 5.5v13l11-6.5z"],
  pause: ["fill", "M7 5h3.6v14H7zM13.4 5H17v14h-3.6z"],
  stop: ["fill", "M6.5 6.5h11v11h-11z"],
  expand: ["stroke", "M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"],
  collapse: ["stroke", "M20 10h-6V4M4 14h6v6M14 10l7-7M10 14l-7 7"],
  minus: ["stroke", "M5 12h14"],
  x: ["stroke", "M6 6l12 12M18 6L6 18"],
  check: ["stroke", "M5 12.5l4.5 4.5L19 7"],
  plus: ["stroke", "M12 5v14M5 12h14"],
  chevron: ["stroke", "M6 9l6 6 6-6"],
  up: ["stroke", "M6 15l6-6 6 6"],
  down: ["stroke", "M6 9l6 6 6-6"],
  heart: ["fill", "M12 20.5s-7.5-4.6-9.3-9.3C1.4 7.7 3.5 4.5 6.8 4.5c2 0 3.5 1.1 5.2 3 1.7-1.9 3.2-3 5.2-3 3.3 0 5.4 3.2 4.1 6.7-1.8 4.7-9.3 9.3-9.3 9.3z"],
  skip: ["stroke", "M5 5l9 7-9 7zM19 5v14"],
  copy: ["stroke", "M9 9h10v11H9zM5 15V4h10"],
  trash: ["stroke", "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"],
  edit: ["stroke", "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"],
  gear: ["stroke", "M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 13a7.6 7.6 0 000-2l2-1.5-2-3.4-2.3.9a7.5 7.5 0 00-1.7-1L15 3.5h-4l-.4 2.5a7.5 7.5 0 00-1.7 1l-2.3-.9-2 3.4 2 1.5a7.6 7.6 0 000 2l-2 1.5 2 3.4 2.3-.9c.5.4 1.1.7 1.7 1l.4 2.5h4l.4-2.5c.6-.3 1.2-.6 1.7-1l2.3.9 2-3.4z"],
  flag: ["stroke", "M5 21V4M5 4h12l-2 4 2 4H5"],
  rule: ["stroke", "M4 6h10M4 12h16M4 18h10M18 4l2 2-2 2M18 16l2 2-2 2"],
  filter: ["stroke", "M4 5h16l-6 8v6l-4-2v-4z"],
  user: ["stroke", "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c1-4 4-6 8-6s7 2 8 6"],
  grid: ["stroke", "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"],
  search: ["stroke", "M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4"],
  link: ["stroke", "M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"],
  image: ["stroke", "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M9 9.5a1 1 0 100-2 1 1 0 000 2z"],
  translate: ["stroke", "M4 5h9M8.5 3v2M6 5c.5 3 2.5 5.5 5.5 7M11 5c-.5 3-3 6-7 8M12 20l4-9 4 9M13.5 17h5"],
  alert: ["stroke", "M12 4l9 16H3zM12 10v4M12 17.5v.01"],
  info: ["stroke", "M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v5M12 8v.01"],
  refresh: ["stroke", "M20 11a8 8 0 10-2.3 5.7M20 4v7h-7"],
  download: ["stroke", "M12 4v11M7 11l5 5 5-5M5 20h14"],
  upload: ["stroke", "M12 16V5M7 9l5-5 5 5M5 20h14"],
  cloud: ["stroke", "M7 18a4 4 0 01-.5-8 5.5 5.5 0 0110.7 1.5A3.5 3.5 0 0117 18z"],
  key: ["stroke", "M8 19.5a4.5 4.5 0 100-9 4.5 4.5 0 000 9zM11.2 11.8L20 3M17 6l3 3M14.3 8.7l2.4 2.4"],
  bolt: ["fill", "M13 2L4 14h6l-1 8 9-12h-6z"],
  drag: ["fill", "M9 6a1.3 1.3 0 110-2.6A1.3 1.3 0 019 6zM15 6a1.3 1.3 0 110-2.6A1.3 1.3 0 0115 6zM9 13.3a1.3 1.3 0 110-2.6 1.3 1.3 0 010 2.6zM15 13.3a1.3 1.3 0 110-2.6 1.3 1.3 0 010 2.6zM9 20.6a1.3 1.3 0 110-2.6 1.3 1.3 0 010 2.6zM15 20.6a1.3 1.3 0 110-2.6 1.3 1.3 0 010 2.6z"],
  pin: ["stroke", "M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11zM12 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z"],
  calendar: ["stroke", "M5 6h14v14H5zM5 10h14M9 3v4M15 3v4"],
  tag: ["stroke", "M3 12V4h8l10 10-8 8zM7.5 8.5v.01"],
  camera: ["stroke", "M4 8h3l2-3h6l2 3h3v11H4zM12 17a3.5 3.5 0 100-7 3.5 3.5 0 000 7z"],
  text: ["stroke", "M5 6h14M5 11h14M5 16h9"],
  list: ["stroke", "M9 6h11M9 12h11M9 18h11M4.5 6v.01M4.5 12v.01M4.5 18v.01"],
  clock: ["stroke", "M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2"],
  star: ["stroke", "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"],
  shield: ["stroke", "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"],
  logo: ["fill", "M12 21.5c-.4 0-.8-.1-1.1-.4C6.8 17.6 3 14.1 3 9.8 3 6.9 5.2 4.7 8 4.7c1.6 0 3.1.8 4 2 .9-1.2 2.4-2 4-2 2.8 0 5 2.2 5 5.1 0 4.3-3.8 7.8-7.9 11.3-.3.3-.7.4-1.1.4z"]
};
function sfIcon(name, size, cls) {
  const [mode, d] = SF_ICONS[name] || SF_ICONS.info;
  const s = document.createElementNS(SF_SVG_NS, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("width", String(size || 16));
  s.setAttribute("height", String(size || 16));
  s.setAttribute("aria-hidden", "true");
  s.setAttribute("focusable", "false");
  if (cls) s.setAttribute("class", cls);
  const p = document.createElementNS(SF_SVG_NS, "path");
  p.setAttribute("d", d);
  if (mode === "fill") { p.setAttribute("fill", "currentColor"); } else {
    p.setAttribute("fill", "none"); p.setAttribute("stroke", "currentColor"); p.setAttribute("stroke-width", "2");
    p.setAttribute("stroke-linecap", "round"); p.setAttribute("stroke-linejoin", "round");
  }
  s.appendChild(p);
  return s;
}

// ---------- nút ----------
// sfBtn({ text, icon, kind: "primary|ghost|danger|soft", title, onClick, small, full })
function sfBtn(o) {
  const b = sfH("button", { type: "button", class: `btn ${o.kind || "soft"}${o.small ? " sm" : ""}${o.full ? " full" : ""}${o.iconOnly ? " ico" : ""}`, title: o.title || o.text || "", "aria-label": o.label || o.title || o.text || "" },
    o.icon ? sfIcon(o.icon, o.small ? 14 : 16) : null, o.text ? sfH("span", { text: o.text }) : null);
  if (o.onClick) b.addEventListener("click", (e) => { if (!b.disabled) o.onClick(e); });
  if (o.disabled) b.disabled = true;
  return b;
}
// nút cần bấm 2 lần để xác nhận (thay cho hộp thoại confirm() của trình duyệt – hộp thoại đó chặn trang và bị nhiều trang chặn)
function sfConfirmBtn(o) {
  let armed = 0, timer = 0;
  const b = sfBtn(Object.assign({}, o, { onClick: null }));
  const label = b.querySelector("span");
  const reset = () => { armed = 0; clearTimeout(timer); b.classList.remove("armed"); if (label && o.text) label.textContent = o.text; };
  b.addEventListener("click", () => {
    if (b.disabled) return;
    if (!armed) { armed = 1; b.classList.add("armed"); if (label) label.textContent = o.confirmText || "Bấm lại để xác nhận"; timer = setTimeout(reset, 3500); return; }
    reset();
    o.onConfirm();
  });
  b.addEventListener("blur", reset);
  return b;
}

// ---------- công tắc ----------
function sfSwitch(o) {
  const b = sfH("button", { type: "button", class: "sw", role: "switch", "aria-checked": String(!!o.checked), "aria-label": o.label || "", title: o.title || o.label || "" }, sfH("span", { class: "knob" }));
  const set = (v) => sfSetAttr(b, "aria-checked", String(!!v));
  b.addEventListener("click", () => { if (b.disabled) return; const v = b.getAttribute("aria-checked") !== "true"; set(v); if (o.onChange) o.onChange(v); });
  return { el: b, set, get: () => b.getAttribute("aria-checked") === "true", disable: (d) => { b.disabled = !!d; } };
}

// ---------- ô chọn / nút chọn nhanh ----------
// options: [{ id, label }] ; value có thể không nằm trong options (preset nhập từ nơi khác) → thêm tạm để hiển thị đúng
function sfSelect(o) {
  const s = sfH("select", { class: "sel", "aria-label": o.label || "" });
  const fill = (cur) => {
    sfClear(s);
    const opts = o.options.slice();
    if (cur != null && !opts.some((x) => x.id === cur)) opts.push({ id: cur, label: String(cur) });
    for (const x of opts) s.appendChild(sfH("option", { value: x.id, text: x.label }));
    s.value = cur;
  };
  fill(o.value);
  s.addEventListener("change", () => { if (o.onChange) o.onChange(s.value); });
  return { el: s, set: (v) => { if (s.value !== v || !Array.from(s.options).some((x) => x.value === v)) fill(v); }, get: () => s.value, disable: (d) => { s.disabled = !!d; } };
}
function sfSeg(o) {
  const wrap = sfH("div", { class: "seg", role: "radiogroup", "aria-label": o.label || "" });
  const btns = o.options.map((x) => {
    const b = sfH("button", { type: "button", role: "radio", class: `seg-b ${x.kind || ""}`, dataset: { v: x.id }, "aria-checked": "false", title: x.title || x.label }, x.icon ? sfIcon(x.icon, 14) : null, sfH("span", { text: x.label }));
    b.addEventListener("click", () => { if (b.disabled) return; set(x.id); if (o.onChange) o.onChange(x.id); });
    wrap.appendChild(b);
    return b;
  });
  const set = (v) => btns.forEach((b) => sfSetAttr(b, "aria-checked", String(b.dataset.v === v)));
  set(o.value);
  return { el: wrap, set, disable: (d) => btns.forEach((b) => { b.disabled = !!d; }) };
}

// ---------- ô số + thanh trượt đồng bộ ----------
// o = { min, max, sliderMax?, step?, value, unit?, label, onChange(v) }  — giá trị hợp lệ được lưu NGAY khi đang gõ / kéo; giá trị sai chỉ báo lỗi và KHÔNG lưu;
// rời ô thì giá trị được kẹp vào khoảng cho phép.
function sfNumberSlider(o) {
  const step = o.step || 1, smax = o.sliderMax != null ? o.sliderMax : o.max, whole = step >= 1;
  const range = sfH("input", { type: "range", class: "rng", min: o.min, max: smax, step, value: Math.min(o.value, smax), "aria-label": o.label || "" });
  const num = sfH("input", { type: "number", class: "num", min: o.min, max: o.max, step, value: o.value, inputmode: whole ? "numeric" : "decimal", "aria-label": `${o.label || "Giá trị"} (nhập số)` });
  const hint = sfH("div", { class: "hint err", role: "alert", hidden: true });
  const wrap = sfH("div", { class: "nsl" }, sfH("div", { class: "nsl-row" }, range, sfH("div", { class: "nsl-in" }, num, o.unit ? sfH("span", { class: "unit", text: o.unit }) : null)), hint);
  let last = o.value;
  const fill = () => range.style.setProperty("--p", String((Math.min(Number(range.value), smax) - o.min) / Math.max(1, smax - o.min))); // tỉ lệ 0–1 (CSS tự bù nửa núm kéo)
  const bad = (msg) => { num.classList.add("bad"); num.setAttribute("aria-invalid", "true"); hint.textContent = msg; sfSetHidden(hint, false); };
  const good = () => { num.classList.remove("bad"); num.removeAttribute("aria-invalid"); sfSetHidden(hint, true); };
  const clamp = (n) => Math.min(o.max, Math.max(o.min, whole ? Math.round(n) : Math.round(n * 10) / 10));
  range.addEventListener("input", () => { const v = Number(range.value); last = v; num.value = String(v); good(); fill(); o.onChange(v); });
  num.addEventListener("input", () => {
    const raw = num.value.trim();
    if (raw === "") return bad("Nhập một số.");
    const n = Number(raw);
    if (!isFinite(n)) return bad("Chỉ nhập số.");
    if (n < o.min || n > o.max) return bad(`Nhập từ ${o.min} đến ${o.max}${o.unit ? " " + o.unit : ""}.`);
    if (whole && !Number.isInteger(n)) return bad("Chỉ nhập số nguyên.");
    good(); last = n; range.value = String(Math.min(n, smax)); fill(); o.onChange(n);
  });
  num.addEventListener("change", () => {
    let n = Number(num.value.trim().replace(",", "."));
    if (num.value.trim() === "" || !isFinite(n)) n = last;
    n = clamp(n);
    num.value = String(n); range.value = String(Math.min(n, smax)); fill(); good();
    if (n !== last) { last = n; o.onChange(n); }
  });
  fill();
  return {
    el: wrap, range, num,
    set(v) {
      if (!Number.isFinite(v)) return;
      const focused = num.getRootNode && num.getRootNode().activeElement === num;
      last = v;
      if (!focused) { num.value = String(v); good(); } // đang gõ thì giữ nguyên (kể cả số dở dang như "2" trước khi gõ tiếp "5"): chỉ cập nhật khi rời ô
      if (range.value !== String(Math.min(v, smax))) range.value = String(Math.min(v, smax));
      fill();
    },
    disable(d) { range.disabled = !!d; num.disabled = !!d; wrap.classList.toggle("off", !!d); }
  };
}

// ---------- thanh kéo kép (khoảng tuổi, số ảnh) ----------
// o = { min, max, lo, hi, label, minLabel, maxLabel, unit?, onChange(lo, hi) }
function sfRangeDual(o) {
  const mk = (cls, val, lab) => sfH("input", { type: "range", class: `rng2 ${cls}`, min: o.min, max: o.max, step: 1, value: val, "aria-label": lab });
  const rLo = mk("lo", o.lo, o.minLabel || "Tối thiểu"), rHi = mk("hi", o.hi, o.maxLabel || "Tối đa");
  const nLo = sfH("input", { type: "number", class: "num", min: o.min, max: o.max, step: 1, value: o.lo, inputmode: "numeric", "aria-label": `${o.minLabel || "Tối thiểu"} (nhập số)` });
  const nHi = sfH("input", { type: "number", class: "num", min: o.min, max: o.max, step: 1, value: o.hi, inputmode: "numeric", "aria-label": `${o.maxLabel || "Tối đa"} (nhập số)` });
  const hint = sfH("div", { class: "hint err", role: "alert", hidden: true });
  const track = sfH("div", { class: "dual-track" }, sfH("div", { class: "dual-fill" }), rLo, rHi);
  const wrap = sfH("div", { class: "dual" }, track,
    sfH("div", { class: "dual-in" }, sfH("label", { class: "dual-lab" }, sfH("span", { text: o.minLabel || "Tối thiểu" }), nLo), sfH("span", { class: "dual-dash", text: "–" }),
      sfH("label", { class: "dual-lab" }, sfH("span", { text: o.maxLabel || "Tối đa" }), nHi), o.unit ? sfH("span", { class: "unit", text: o.unit }) : null), hint);
  let lo = o.lo, hi = o.hi;
  const fill = () => {
    const f = track.firstChild, span = Math.max(1, o.max - o.min);
    f.style.setProperty("--a", String((lo - o.min) / span)); f.style.setProperty("--b", String((hi - o.min) / span));
    // thanh bên trái nằm trên khi hai núm chồng nhau ở mức cao nhất → vẫn kéo được núm còn lại
    rLo.style.zIndex = lo >= o.max - 1 ? "3" : "2"; rHi.style.zIndex = "2";
  };
  const good = () => { nLo.classList.remove("bad"); nHi.classList.remove("bad"); nLo.removeAttribute("aria-invalid"); nHi.removeAttribute("aria-invalid"); sfSetHidden(hint, true); };
  const bad = (el, msg) => { if (el) { el.classList.add("bad"); el.setAttribute("aria-invalid", "true"); } hint.textContent = msg; sfSetHidden(hint, false); };
  const put = (a, b, emit) => { lo = a; hi = b; rLo.value = String(a); rHi.value = String(b); fill(); if (emit) o.onChange(a, b); };
  rLo.addEventListener("input", () => { const v = Math.min(Number(rLo.value), hi); nLo.value = String(v); good(); put(v, hi, true); });
  rHi.addEventListener("input", () => { const v = Math.max(Number(rHi.value), lo); nHi.value = String(v); good(); put(lo, v, true); });
  const typed = (isLo) => () => {
    const el = isLo ? nLo : nHi, raw = el.value.trim();
    if (raw === "") return bad(el, "Nhập một số.");
    const n = Number(raw);
    if (!isFinite(n) || !Number.isInteger(n)) return bad(el, "Chỉ nhập số nguyên.");
    if (n < o.min || n > o.max) return bad(el, `Nhập từ ${o.min} đến ${o.max}.`);
    if (isLo && n > hi) return bad(el, `${o.minLabel || "Tối thiểu"} không được lớn hơn ${(o.maxLabel || "tối đa").toLowerCase()} (${hi}).`);
    if (!isLo && n < lo) return bad(el, `${o.maxLabel || "Tối đa"} không được nhỏ hơn ${(o.minLabel || "tối thiểu").toLowerCase()} (${lo}).`);
    good(); isLo ? put(n, hi, true) : put(lo, n, true);
  };
  nLo.addEventListener("input", typed(true));
  nHi.addEventListener("input", typed(false));
  const settle = (isLo) => () => { // rời ô: kẹp lại cho hợp lệ
    const el = isLo ? nLo : nHi;
    let n = Number(el.value.trim());
    if (el.value.trim() === "" || !isFinite(n)) n = isLo ? lo : hi;
    n = Math.round(Math.min(o.max, Math.max(o.min, n)));
    if (isLo) n = Math.min(n, hi); else n = Math.max(n, lo);
    el.value = String(n); good();
    const [a, b] = isLo ? [n, hi] : [lo, n];
    if (a !== lo || b !== hi) put(a, b, true);
  };
  nLo.addEventListener("change", settle(true));
  nHi.addEventListener("change", settle(false));
  fill();
  return {
    el: wrap,
    set(a, b) {
      if (!Number.isFinite(a) || !Number.isFinite(b)) return;
      const root = nLo.getRootNode && nLo.getRootNode(), act = root && root.activeElement;
      lo = a; hi = b; rLo.value = String(a); rHi.value = String(b);
      if (act !== nLo) nLo.value = String(a); // ô đang được gõ thì không ghi đè (người dùng có thể đang gõ dở)
      if (act !== nHi) nHi.value = String(b);
      if (act !== nLo && act !== nHi) good();
      fill();
    },
    disable(d) { [rLo, rHi, nLo, nHi].forEach((x) => { x.disabled = !!d; }); wrap.classList.toggle("off", !!d); }
  };
}

// ---------- chip từ khoá ----------
// o = { list, max, maxLen, placeholder, label, onChange(list), clean(list) → danh sách đã chuẩn hoá }
function sfChips(o) {
  let list = (o.list || []).slice();
  const holder = sfH("div", { class: "chips", role: "list", "aria-label": o.label || "Từ khoá" });
  const input = sfH("input", { type: "text", class: "chip-in", placeholder: o.placeholder || "Nhập từ khoá rồi nhấn Enter", maxlength: String((o.maxLen || 60) * 8), "aria-label": `${o.label || "Từ khoá"} (thêm từ mới)` });
  const hint = sfH("div", { class: "hint", role: "status" });
  const count = sfH("span", { class: "chip-count" });
  const clearBtn = sfConfirmBtn({ text: "Xoá tất cả", confirmText: "Bấm lại để xoá hết", icon: "trash", kind: "ghost", small: true, onConfirm: () => { list = []; commit("Đã xoá tất cả từ khoá."); } });
  const wrap = sfH("div", { class: "chipbox" }, holder, sfH("div", { class: "chip-add" }, input), sfH("div", { class: "chip-foot" }, count, hint, clearBtn));
  function draw() {
    sfClear(holder);
    list.forEach((w, i) => holder.appendChild(sfH("span", { class: "chip", role: "listitem" }, sfH("span", { class: "chip-t", text: w, title: w }),
      sfH("button", { type: "button", class: "chip-x", "aria-label": `Xoá từ “${w}”`, title: "Xoá", onClick: () => { list.splice(i, 1); commit(`Đã xoá “${w}”.`); } }, sfIcon("x", 12)))));
    sfSetText(count, `${list.length}/${o.max || 100}`);
    clearBtn.hidden = !list.length;
    if (!list.length) holder.appendChild(sfH("span", { class: "chip-empty", text: "Chưa có từ khoá nào" }));
  }
  function commit(msg) {
    const cleaned = o.clean ? o.clean(list) : list;
    list = cleaned.slice();
    hint.textContent = msg || "";
    draw();
    o.onChange(list.slice());
  }
  function add(raw) {
    const words = String(raw).split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
    if (!words.length) return false;
    const before = list.length;
    const next = (o.clean || ((x) => x))(list.concat(words));
    const cap = o.max || 100;
    if (next.length === before) { hint.textContent = words.length > 1 ? "Các từ này đã có trong danh sách." : "Từ này đã có (không phân biệt hoa/thường, dấu)."; return true; }
    list = next;
    commit(list.length >= cap ? `Đã đạt tối đa ${cap} từ khoá.` : words.length > next.length - before ? "Một số từ trùng nên được bỏ qua." : "");
    return true;
  }
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === "," || e.key === ";") { e.preventDefault(); if (add(input.value)) input.value = ""; }
    else if (e.key === "Backspace" && !input.value && list.length) { const w = list.pop(); commit(`Đã xoá “${w}”.`); }
  });
  input.addEventListener("input", () => { if (/[,;\n]/.test(input.value)) { if (add(input.value)) input.value = ""; } });
  input.addEventListener("blur", () => { if (input.value.trim() && add(input.value)) input.value = ""; });
  draw();
  return {
    el: wrap, input,
    set(l) { const n = (l || []).slice(); if (JSON.stringify(n) !== JSON.stringify(list)) { list = n; draw(); } },
    disable(d) { input.disabled = !!d; wrap.classList.toggle("off", !!d); }
  };
}

// ---------- mục gấp ----------
// o = { id, title, icon, summary, toggle?: { checked, onChange }, open, onToggle(open), body: Node }
function sfAccordion(o) {
  const sw = o.toggle ? sfSwitch({ checked: o.toggle.checked, label: `Bật / tắt: ${o.title}`, onChange: o.toggle.onChange }) : null;
  const sum = sfH("span", { class: "acc-sum", text: o.summary || "" });
  const head = sfH("button", { type: "button", class: "acc-h", "aria-expanded": String(!!o.open), "aria-controls": `acc-${o.id}` },
    o.icon ? sfH("span", { class: "acc-ic" }, sfIcon(o.icon, 16)) : null, sfH("span", { class: "acc-t" }, sfH("b", { text: o.title }), sum), sfH("span", { class: "acc-chev" }, sfIcon("chevron", 16)));
  const body = sfH("div", { class: "acc-b", id: `acc-${o.id}`, role: "region", hidden: !o.open }, o.body);
  const el = sfH("section", { class: `acc${o.open ? " open" : ""}`, dataset: { id: o.id } }, sfH("div", { class: "acc-top" }, head, sw ? sw.el : null), body);
  head.addEventListener("click", () => { const open = head.getAttribute("aria-expanded") !== "true"; setOpen(open); if (o.onToggle) o.onToggle(open); });
  function setOpen(open) { sfSetAttr(head, "aria-expanded", String(open)); body.hidden = !open; el.classList.toggle("open", open); }
  return { el, body, sw, setSummary: (t) => sfSetText(sum, t), setOpen, setEnabled: (v) => { if (sw) sw.set(v); el.classList.toggle("is-off", sw ? !v : false); } };
}

// nhãn + ô nhập + gợi ý
function sfField(label, control, hint) {
  return sfH("div", { class: "fld" }, label ? sfH("div", { class: "fld-l", text: label }) : null, control instanceof Node ? control : control.el, hint ? sfH("div", { class: "hint", text: hint }) : null);
}

// Giữ tiêu điểm bàn phím khi vẽ lại một khối: các ô nhập có data-fk="khoá" sẽ được chọn lại (kèm vị trí con trỏ) sau khi vẽ
function sfKeepFocus(root, container, redraw) {
  const a = root.activeElement;
  const fk = a && container.contains(a) && a.dataset ? a.dataset.fk : "";
  const sel = fk && a.selectionStart != null ? [a.selectionStart, a.selectionEnd] : null;
  redraw();
  if (!fk) return;
  const el = Array.from(container.querySelectorAll("[data-fk]")).find((x) => x.dataset.fk === fk);
  if (el) { el.focus({ preventScroll: true }); if (sel && el.setSelectionRange) { try { el.setSelectionRange(sel[0], sel[1]); } catch (_) {} } }
}
