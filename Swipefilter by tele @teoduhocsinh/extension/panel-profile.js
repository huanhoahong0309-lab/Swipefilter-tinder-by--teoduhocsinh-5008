// SwipeFilter 7 – TAB "HỒ SƠ" (Profile Inspector): số ngày tạo hồ sơ, ngày – giờ tạo, thông tin hồ sơ, kết quả + lý do + bằng chứng + các bước xét,
// ảnh thu nhỏ + xem ảnh lớn (có trạng thái đang tải / lỗi), mở ảnh gốc, tìm ảnh ngược, dịch tiểu sử khi bạn bấm.
// Quyền riêng tư: không tự tải ảnh / tiểu sử đi đâu; mở ảnh, tìm ảnh ngược, dịch chỉ chạy khi bạn bấm. Không có khoá bí mật nào trong extension
// (việc dịch đi qua máy chủ SwipeFilter, nơi giữ khoá dịch vụ).
"use strict";

const SF_RES = { like: ["❤ Like", "like"], nope: ["✕ Nope", "nope"], skip: ["⏸ Skip", "skip"] };
const SF_STAGE = { redflag: "Cờ đỏ", filter: "Bộ lọc", rule: "Luật", profile_age: "Ngày tạo hồ sơ", default: "Mặc định" };
const SF_TRACE_MARK = { match: ["●", "yes", "khớp"], pass: ["○", "none", "không khớp"], unknown: ["?", "warn", "không rõ dữ liệu"], invalid: ["⚠", "warn", "chưa hợp lệ"], off: ["–", "none", "tắt"] };
const SF_LANGS = [["vi", "Tiếng Việt"], ["en", "English"], ["zh", "中文"], ["ja", "日本語"], ["ko", "한국어"], ["th", "ไทย"], ["id", "Bahasa Indonesia"], ["tl", "Filipino"],
  ["fr", "Français"], ["de", "Deutsch"], ["es", "Español"], ["pt", "Português"], ["ru", "Русский"], ["it", "Italiano"], ["hi", "हिन्दी"], ["ar", "العربية"]];
// lỗi dịch → câu dễ hiểu
function sfTranslateError(r) {
  const m = { disabled: "Quản trị viên chưa bật chức năng dịch.", too_long: "Tiểu sử quá dài để dịch.", rate_limit: "Bạn dịch quá nhiều lần – hãy thử lại sau ít phút.", translate_failed: "Dịch vụ dịch đang lỗi – hãy thử lại sau.", network: "Không kết nối được máy chủ SwipeFilter.", empty: "Hồ sơ này không có tiểu sử để dịch." };
  return m[r && r.code] || (r && r.message) || "Không dịch được.";
}

function sfBuildProfile(ctx) {
  const root = ctx.root;
  const hero = ctx.wHero(false);
  const src = sfH("div", { class: "pf-src" });

  // ---------- bảng thông tin ----------
  const kvs = {};
  const kv = (id, label) => { const dd = sfH("dd", { class: "kv-v" }); const el = sfH("div", { class: "kv" }, sfH("dt", { class: "kv-l", text: label }), dd); kvs[id] = { el, dd }; return el; };
  const setKv = (id, text, unknown) => { const k = kvs[id]; sfSetText(k.dd, text); sfToggleClass(k.dd, "unk", !!unknown); };
  const grid = sfH("dl", { class: "kvs" }, kv("name", "Tên · tuổi"), kv("created", "Ngày – giờ tạo hồ sơ"), kv("days", "Số ngày tạo hồ sơ"), kv("dist", "Khoảng cách"), kv("city", "Vị trí"), kv("photos", "Số ảnh"), kv("bio", "Tiểu sử"), kv("jobs", "Công việc"), kv("schools", "Trường học"), kv("interests", "Sở thích"));

  // ---------- kết quả + lý do + bằng chứng ----------
  const resChip = sfH("span", { class: "chip-res none" }), resTitle = sfH("b");
  const reasons = sfH("ul", { class: "reasons" }), flags = sfH("div", { class: "pf-flags" }), evid = sfH("ul", { class: "evid" });
  const result = sfH("div", { class: "pf-res" }, sfH("div", { class: "sec-h" }, sfH("b", { text: "Kết quả & lý do" })), sfH("div", { class: "pf-res-h" }, resChip, resTitle), reasons, flags, evid);
  const traceBox = sfH("div", { class: "trace" });
  const traceAcc = sfAccordion({ id: "trace", title: "Các bước xét hồ sơ này", icon: "list", summary: "", open: !!SF.ui.open.trace, onToggle: (o) => SF.setUi({ open: Object.assign({}, SF.ui.open, { trace: o }) }, { emit: false }), body: sfH("div", { class: "acc-in" }, traceBox) });
  let rsig = "";
  function drawResult(v) {
    const sig = JSON.stringify([v.action, v.title, v.reasons, v.evidence, (v.matchedFlags || []).map((f) => [f.id, f.severity, f.action, f.text]), v.trace]);
    if (sig === rsig) return;
    rsig = sig;
    const r = SF_RES[v.action] || ["–", "none"];
    resChip.className = `chip-res ${r[1]}`; sfSetText(resChip, r[0]); sfSetText(resTitle, v.title || "");
    sfClear(reasons); for (const t of (v.reasons || []).slice(0, 4)) reasons.appendChild(sfH("li", { text: t }));
    sfClear(flags);
    for (const f of (v.matchedFlags || []).slice(0, 6)) flags.appendChild(sfH("div", { class: "pf-flag" }, sfH("span", { class: `badge sev-${f.severity}`, text: SF_SEVERITY_LABEL[f.severity] || "?" }), sfH("b", { text: `🚩 ${f.name}` }), sfH("span", { class: `chip-res sm ${f.action}`, text: SF_ACTION_LABEL[f.action] || "" })));
    if ((v.matchedFlags || []).length) flags.appendChild(sfH("div", { class: "note sm", text: "Cờ đỏ chỉ là tín hiệu, không phải bằng chứng hồ sơ giả." }));
    sfClear(evid);
    for (const e of (v.evidence || []).slice(0, 5)) evid.appendChild(sfH("li", {}, sfH("i", { text: `${e.label || ""}: ` }), String(e.text || ""), e.rule ? sfH("span", { class: "rule", text: ` (${e.rule})` }) : null));
    sfClear(traceBox);
    const rows = (v.trace || []).filter((t) => t.r !== "off").slice(0, 30);
    for (const t of rows) {
      const m = SF_TRACE_MARK[t.r] || SF_TRACE_MARK.pass;
      traceBox.appendChild(sfH("div", { class: `tr-row ${m[1]}`, title: t.note || "" }, sfH("span", { class: "tr-m", text: m[0], "aria-hidden": "true" }), sfH("span", { class: "tr-s", text: SF_STAGE[t.stage] || t.stage }), sfH("span", { class: "tr-n", text: t.name || "" }), sfH("span", { class: "tr-r", text: m[2] })));
    }
    if (!rows.length) traceBox.appendChild(sfH("div", { class: "empty", text: "Không có bước nào được xét." }));
    traceAcc.setSummary(`${rows.length} bước · quyết định: ${SF_STAGE[v.source] || v.source || "?"}`);
  }

  // ---------- ảnh: thu nhỏ + xem ảnh lớn ----------
  const thumbs = sfH("div", { class: "thumbs", role: "list", "aria-label": "Ảnh của hồ sơ" });
  const photoMsg = sfH("div", { class: "hint" });
  let photos = [], psig = "", opener = null, cur = 0, who = "";
  const lbImg = sfH("img", { class: "lb-img", alt: "", decoding: "async", referrerpolicy: "no-referrer" });
  const lbWait = sfH("div", { class: "lb-wait", role: "status" }, sfH("i", { class: "spin" }), sfH("span", { text: "Đang tải ảnh…" }));
  const lbErr = sfH("div", { class: "lb-err", role: "alert", hidden: true }, sfIcon("alert", 18), sfH("span", { text: "Không tải được ảnh này (có thể ảnh đã bị xoá hoặc mạng chậm)." }));
  const lbCount = sfH("span", { class: "lb-count" });
  const lbOpen = sfH("a", { class: "btn soft sm", target: "_blank", rel: "noopener noreferrer", title: "Mở ảnh gốc trong tab mới" }, sfIcon("link", 14), sfH("span", { text: "Mở ảnh gốc" }));
  const lbLens = sfH("a", { class: "btn soft sm", target: "_blank", rel: "noopener noreferrer", title: "Mở Google Lens để tìm ảnh giống (chỉ khi bạn bấm)" }, sfIcon("search", 14), sfH("span", { text: "Tìm ảnh ngược" }));
  const prevB = sfBtn({ icon: "chevron", iconOnly: true, kind: "ghost", small: true, title: "Ảnh trước", onClick: () => show(cur - 1) });
  const nextB = sfBtn({ icon: "chevron", iconOnly: true, kind: "ghost", small: true, title: "Ảnh sau", onClick: () => show(cur + 1) });
  prevB.classList.add("rot-l"); nextB.classList.add("rot-r");
  const closeB = sfBtn({ icon: "x", iconOnly: true, kind: "ghost", small: true, title: "Đóng (Esc)", onClick: () => closeLb() });
  const lb = sfH("div", { class: "lb", role: "dialog", "aria-modal": "true", "aria-label": "Xem ảnh lớn", hidden: true },
    sfH("div", { class: "lb-bg", onClick: () => closeLb() }),
    sfH("div", { class: "lb-card" },
      sfH("div", { class: "lb-bar" }, lbCount, sfH("span", { class: "lb-sp" }), prevB, nextB, closeB),
      sfH("div", { class: "lb-stage" }, lbImg, lbWait, lbErr),
      sfH("div", { class: "lb-act" }, lbOpen, lbLens),
      sfH("div", { class: "note sm", text: "Ảnh chỉ được mở hoặc tìm kiếm khi bạn bấm. SwipeFilter không tự gửi ảnh đi đâu cả." })));
  root.appendChild(lb);
  lbImg.addEventListener("load", () => { lbWait.hidden = true; lbErr.hidden = true; lbImg.hidden = false; });
  lbImg.addEventListener("error", () => { lbWait.hidden = true; lbErr.hidden = false; lbImg.hidden = true; });
  function show(i) {
    if (!photos.length) return;
    cur = (i + photos.length) % photos.length;
    const url = photos[cur];
    lbWait.hidden = false; lbErr.hidden = true; lbImg.hidden = true;
    lbImg.alt = `Ảnh ${cur + 1} của ${who || "hồ sơ"}`;
    lbImg.src = url;
    sfSetText(lbCount, `Ảnh ${cur + 1}/${photos.length}`);
    lbOpen.href = url; lbLens.href = sfLensUrl(url) || url;
    prevB.disabled = nextB.disabled = photos.length < 2;
  }
  function openLb(i, from) {
    opener = from || null;
    lb.hidden = false;
    show(i);
    closeB.focus({ preventScroll: true });
  }
  function closeLb() {
    if (lb.hidden) return;
    lb.hidden = true; lbImg.removeAttribute("src");
    if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    opener = null;
  }
  lb.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeLb(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); show(cur - 1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); show(cur + 1); }
    else if (e.key === "Tab") { // giữ tiêu điểm trong hộp xem ảnh
      const f = Array.from(lb.querySelectorAll("button:not(:disabled), a[href]")).filter((x) => !x.hidden);
      if (!f.length) return;
      const i = f.indexOf(root.activeElement);
      const next = e.shiftKey ? (i <= 0 ? f[f.length - 1] : f[i - 1]) : (i === f.length - 1 ? f[0] : f[i + 1]);
      e.preventDefault(); next.focus({ preventScroll: true });
    }
  });
  function drawThumbs(p) {
    const list = (p.photos || []).map(sfSafeUrl).filter(Boolean);
    const sig = `${p.id}|${list.join(",")}|${p.photoCount}`;
    if (sig === psig) return;
    psig = sig; photos = list; who = p.name || "";
    if (!lb.hidden) closeLb();
    sfClear(thumbs);
    list.forEach((url, i) => {
      const img = sfH("img", { class: "th-img", alt: `Ảnh ${i + 1} của ${p.name || "hồ sơ"}`, loading: "lazy", decoding: "async", referrerpolicy: "no-referrer", src: url });
      const b = sfH("button", { type: "button", class: "thumb loading", role: "listitem", title: `Xem ảnh ${i + 1} to hơn`, "aria-label": `Xem ảnh ${i + 1} của ${p.name || "hồ sơ"} to hơn` }, img, sfH("span", { class: "th-err", text: "Lỗi ảnh", "aria-hidden": "true" }));
      img.addEventListener("load", () => b.classList.remove("loading"));
      img.addEventListener("error", () => { b.classList.remove("loading"); b.classList.add("err"); b.title = "Không tải được ảnh này – bấm để thử xem ảnh lớn"; });
      b.addEventListener("click", () => openLb(i, b));
      thumbs.appendChild(b);
    });
    sfSetText(photoMsg, list.length ? "" : p.photoCount === 0 ? "Hồ sơ này không có ảnh." : p.photoCount == null ? "Không rõ ảnh của hồ sơ này (Tinder chưa gửi danh sách ảnh)." : "Không có địa chỉ ảnh dùng được.");
  }

  // ---------- tiểu sử + dịch (chỉ khi bạn bấm) ----------
  const bioText = sfH("div", { class: "bio", tabindex: "0", "aria-label": "Tiểu sử" });
  const langSel = sfSelect({ label: "Dịch sang", options: SF_LANGS.map(([id, label]) => ({ id, label })), value: SF.ui.lang, onChange: (v) => { SF.setUi({ lang: v }, { emit: false }); } });
  const trOut = sfH("div", { class: "tr-out", hidden: true });
  const trMeta = sfH("div", { class: "hint" });
  const trBtn = sfBtn({ text: "Dịch tiểu sử", icon: "translate", kind: "soft", small: true, title: "Gửi đoạn tiểu sử này tới máy chủ SwipeFilter để dịch (chỉ khi bạn bấm)", onClick: () => doTranslate() });
  let trFor = "", trBusy = false;
  async function doTranslate() {
    const vw = ctx.view(true), p = vw && vw.p;
    if (!p || trBusy) return;
    const id = p.id, lang = langSel.get();
    if (!(p.bio || "").trim()) { trOut.hidden = true; sfSetText(trMeta, "Hồ sơ này không có tiểu sử để dịch."); return; }
    if (!SF.cloudApi) { sfSetText(trMeta, "Chưa sẵn sàng – hãy thử lại sau ít giây."); return; }
    trBusy = true; trBtn.disabled = true; sfSetText(trBtn.querySelector("span"), "Đang dịch…"); sfSetText(trMeta, "Đang gửi tiểu sử tới máy chủ để dịch…"); sfToggleClass(trMeta, "err", false);
    let r;
    try { r = await SF.cloudApi.translate(p.bio, lang); } catch (e) { r = { ok: false, code: "network" }; }
    trBusy = false; trBtn.disabled = false; sfSetText(trBtn.querySelector("span"), "Dịch tiểu sử");
    const cur2 = ctx.view(true), p2 = cur2 && cur2.p;
    if (!p2 || p2.id !== id) { sfSetText(trMeta, ""); return; } // đã chuyển sang hồ sơ khác trong lúc chờ → bỏ kết quả
    if (r.ok) {
      trFor = id; trOut.hidden = false; sfSetText(trOut, r.text);
      const name = (SF_LANGS.find((x) => x[0] === lang) || [lang, lang])[1];
      sfSetText(trMeta, `Bản dịch sang ${name}${r.from ? ` (từ “${r.from}”)` : ""} – do máy chủ SwipeFilter dịch, chỉ mang tính tham khảo.`);
      sfToggleClass(trMeta, "err", false);
    } else { trOut.hidden = true; sfSetText(trMeta, sfTranslateError(r)); sfToggleClass(trMeta, "err", true); }
  }
  const bioBox = sfH("div", { class: "pf-bio" },
    sfH("div", { class: "sec-h" }, sfH("b", { text: "Tiểu sử" })), bioText,
    sfH("div", { class: "tr-row2" }, langSel.el, trBtn), trOut, trMeta,
    sfH("div", { class: "note sm", text: "Chỉ khi bạn bấm “Dịch tiểu sử”, đoạn tiểu sử này mới được gửi tới máy chủ SwipeFilter để dịch. Không gửi tên, ảnh hay thông tin khác." }));

  const photosBox = sfH("div", { class: "pf-photos" }, sfH("div", { class: "sec-h" }, sfH("b", { text: "Ảnh" })), thumbs, photoMsg);
  const body = sfH("div", { class: "pf-body" }, grid, result, traceAcc.el, photosBox, bioBox);
  const empty = sfH("div", { class: "empty big", text: "" });
  const el = sfH("div", { class: "pf" }, hero.el, src, empty, body);

  function sync() {
    hero.sync();
    const vw = ctx.view(), p = vw && vw.p, v = vw && vw.v;
    const has = !!(SF.license.ok && p);
    sfSetHidden(body, !has);
    sfSetHidden(empty, has);
    sfSetText(empty, !SF.license.ok ? "Kích hoạt key ở tab Tổng quan để xem thông tin hồ sơ." : vw ? vw.note || "Chưa có hồ sơ nào đang hiện." : "");
    sfSetText(src, has ? (vw.source === "chat" ? "Hồ sơ lấy từ cuộc trò chuyện đang mở" : "Hồ sơ đang hiện trên màn hình quẹt") : "");
    if (!has) { if (!lb.hidden) closeLb(); return; }
    const d = p.accountAgeDays, ms = p.createdAt ? Date.parse(p.createdAt) : NaN;
    setKv("name", `${p.name || "?"}${p.age != null ? ` · ${p.age} tuổi` : " · tuổi không rõ"}`, p.age == null);
    setKv("created", Number.isFinite(ms) ? `${sfFmtDateTime(ms)} (giờ máy bạn)` : "Không xác định", !Number.isFinite(ms));
    setKv("days", Number.isFinite(d) ? `${d} ngày` : "Không xác định", !Number.isFinite(d));
    setKv("dist", p.distanceKm != null ? `${p.distanceKm} km` : "Không rõ", p.distanceKm == null);
    setKv("city", p.city || "Không rõ", !p.city);
    setKv("photos", p.photoCount != null ? `${p.photoCount} ảnh` : "Không rõ", p.photoCount == null);
    const bl = (p.bio || "").trim().length;
    setKv("bio", bl ? `${bl} ký tự` : "Không có", !bl);
    for (const [id, list] of [["jobs", p.jobs], ["schools", p.schools], ["interests", p.interests]]) {
      const has2 = Array.isArray(list) && list.length > 0;
      sfSetHidden(kvs[id].el, !has2);
      if (has2) setKv(id, list.slice(0, 6).join(" · "), false);
    }
    if (v) drawResult(v);
    drawThumbs(p);
    sfSetText(bioText, bl ? p.bio.trim() : "(Hồ sơ này không có tiểu sử)");
    sfToggleClass(bioText, "unk", !bl);
    if (trFor && trFor !== p.id) { trFor = ""; trOut.hidden = true; sfSetText(trMeta, ""); }
    trBtn.disabled = trBusy || !bl;
    if (langSel.get() !== SF.ui.lang && !trBusy) langSel.set(SF.ui.lang);
  }
  return { el, sync, onShow: sync };
}
