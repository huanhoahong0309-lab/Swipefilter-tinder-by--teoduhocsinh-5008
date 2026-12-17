// SwipeFilter 7 – DRIVER: mọi thứ chạm vào trang Tinder (thu dữ liệu hồ sơ, nhận diện thẻ, tìm và bấm nút ❤ / ✕, hộp thoại).
// Logic nhận diện thẻ + tìm nút + 3 cách bấm GIỮ NGUYÊN từ bản 6; chỉ bỏ "Xem trước" và thêm nhận biết yêu cầu xác minh (CAPTCHA).
// Không gửi gì ra ngoài. Cần core.js (SF) + engine.js.
"use strict";

const SFDriver = (() => {
  const byId = new Map();
  const people = new Map();       // id → hồ sơ (từ danh sách match / trang hồ sơ)
  const matchPerson = new Map();  // id cuộc trò chuyện → id người kia
  let myId = null;

  // ---------- nhận dữ liệu từ inject.js ----------
  function addRecs(body) {
    const results = body.data && body.data.results;
    if (!Array.isArray(results)) return;
    for (const rec of results) {
      if (rec.type && rec.type !== "user") continue;
      const p = sfNormalizeRec(rec);
      if (!p.id || byId.has(p.id)) continue;
      byId.set(p.id, p);
      SF.queue.push(p);
    }
  }
  function addMatches(body) {
    const ms = body.data && body.data.matches;
    if (!Array.isArray(ms)) return;
    for (const m of ms) {
      const per = m && m.person;
      if (!per || !per._id) continue;
      const pid = String(per._id).toLowerCase();
      people.set(pid, sfNormalizeUser(per));
      const mid = String(m._id || m.id || "").toLowerCase();
      if (mid.length !== 48) continue;
      matchPerson.set(mid, pid);
      const other = mid.startsWith(pid) ? mid.slice(24) : mid.endsWith(pid) ? mid.slice(0, 24) : "";
      if (/^[0-9a-f]{24}$/.test(other)) setMyId(other);
    }
  }
  function setMyId(id) {
    id = String(id).toLowerCase();
    if (myId === id) return;
    myId = id;
    try { chrome.storage.local.set({ sf_myId: id }); } catch (_) {}
  }
  // e.data của window.postMessage từ inject.js
  function ingest(data) {
    if (!data || data.source !== "SF_INJECT") return false;
    const url = String(data.url || "");
    const body = data.payload || {};
    try {
      if (data.type === "RECS" || /\/v2\/recs\/core/i.test(url)) addRecs(body);
      else if (/\/v2\/matches/i.test(url)) addMatches(body);
      else if (/\/v2\/profile/i.test(url)) { const u = body.data && body.data.user; if (u && u._id) setMyId(u._id); }
      else if (/\/user\/[0-9a-f]{24}/i.test(url)) { const u = body.results; if (u && u._id) people.set(String(u._id).toLowerCase(), sfNormalizeUser(u)); }
    } catch (_) {}
    return true;
  }
  function listen() {
    window.addEventListener("message", (e) => {
      if (e.source !== window || !e.data || e.data.source !== "SF_INJECT") return;
      ingest(e.data);
      SF.emit("profile");
    });
  }
  const setStoredMyId = (id) => { if (id) myId = String(id).toLowerCase(); };

  // ---------- hộp thoại của Tinder (Match, mời mua Gold…) ----------
  const ignoredDialogs = new WeakSet();
  const dialogTries = new WeakMap();
  const DIALOG_SEL = '[role="dialog"], [role="alertdialog"], [aria-modal="true"]';
  const inPanel = (el) => !!(el && el.closest && el.closest("#sf-host"));
  function isBlocking(d) {
    if (ignoredDialogs.has(d) || inPanel(d)) return false;
    const r = d.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    return d.getAttribute("aria-modal") === "true" || (r.width >= innerWidth * 0.3 && r.height >= innerHeight * 0.3);
  }
  function blockingDialog() {
    for (const d of document.body.querySelectorAll(DIALOG_SEL)) if (isBlocking(d)) return d;
    return null;
  }
  const CLOSE_WORDS = ["close", "dong", "no thanks", "khong, cam on", "khong cam on", "maybe later", "de sau",
    "not now", "not interested", "keep swiping", "tiep tuc quet", "back to tinder", "quay lai tinder"];
  function dismissDialog(d) {
    const btn = [...d.querySelectorAll("button, [role='button']")].find((b) => labelsOf(b).some((l) => CLOSE_WORDS.includes(l)));
    if (btn) btn.click();
    else pressKeyOn(d, "Escape", 27);
  }
  // số lần đã thử đóng hộp thoại này
  function dialogAttempt(d) { const n = (dialogTries.get(d) || 0) + 1; dialogTries.set(d, n); return n; }
  const ignoreDialog = (d) => ignoredDialogs.add(d);
  let btCache = { t: 0, v: "" };
  function bodyText() { // innerText bắt trình duyệt dàn lại trang → nhớ kết quả 500 ms
    const n = Date.now();
    if (n - btCache.t > 500) btCache = { t: n, v: sfNorm((document.body.innerText || "").slice(0, 8000)) };
    return btCache.v;
  }
  function outOfLikes() {
    return /out of likes|you'?re out of likes|het luot thich|ban da het luot/.test(bodyText());
  }
  // Tinder đòi xác minh người thật (CAPTCHA, selfie, hoạt động bất thường…): extension KHÔNG xử lý – chỉ nhận biết để tạm dừng cho bạn tự làm
  const CHALLENGE_TEXT = /captcha|i'?m not a robot|verify (that )?you'?re (a )?(human|real)|are you (a )?(robot|human)|confirm you'?re (a )?human|unusual activity|suspicious activity|hoat dong bat thuong|xac minh ban la nguoi|chung minh ban la nguoi|khong phai (la )?robot/;
  const CHALLENGE_FRAME = /captcha|hcaptcha|arkoselabs|funcaptcha|turnstile|challenge/i;
  function challenge() {
    for (const f of document.querySelectorAll("iframe")) {
      const src = String(f.getAttribute("src") || "");
      if (CHALLENGE_FRAME.test(src) && visible(f) && f.getBoundingClientRect().width > 40) return "iframe";
    }
    return CHALLENGE_TEXT.test(bodyText()) ? "text" : null;
  }

  // ---------- nhận diện thẻ đang nằm trên cùng ----------
  function visible(el) {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  }
  // Ảnh đang hiện trên trang (bỏ ảnh nhỏ như avatar)
  function renderedPhotoUrls() {
    const out = [];
    for (const el of document.body.querySelectorAll('[style*="gotinder"], img[src*="gotinder"]')) {
      if (inPanel(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 80 || r.height < 80 || !visible(el)) continue;
      let u = "";
      if (el.tagName === "IMG") u = el.currentSrc || el.src;
      else { const m = (el.getAttribute("style") || "").match(/url\((['"]?)(.*?)\1\)/); u = m ? m[2] : ""; }
      if (u) out.push(u.toLowerCase());
    }
    return out;
  }
  // Tên (và tuổi) đang hiện trên thẻ
  function visibleCardInfos() {
    const out = [];
    for (const n of document.body.querySelectorAll('[itemprop="name"]')) {
      if (!visible(n) || n.closest('[aria-hidden="true"]') || inPanel(n)) continue;
      let age = null;
      for (let s = n.parentElement, k = 0; s && k < 3 && age == null; s = s.parentElement, k++) {
        const a = s.querySelector('[itemprop="age"]');
        if (a) { const v = parseInt(a.textContent, 10); if (!isNaN(v)) age = v; }
      }
      out.push({ name: n.textContent.trim(), age });
    }
    return out;
  }
  const pendingList = () => SF.queue.filter((p) => !SF.decided.has(p.id));
  // { top: hồ sơ trên cùng (có thể đã xét) | null, how } hoặc null nếu không đọc được thẻ
  function topCard() {
    const urls = renderedPhotoUrls();
    const names = visibleCardInfos();
    // Tinder trả hồ sơ theo đúng thứ tự thẻ → hồ sơ đầu tiên có ảnh đang hiện chính là thẻ trên cùng
    const byPhoto = urls.length ? SF.queue.find((p) => p.photoKeys.some((k) => urls.some((u) => u.includes(k)))) : null;
    if (byPhoto && (!names.length || names.some((v) => v.name === byPhoto.name.trim()))) return { top: byPhoto, how: "ảnh" };
    if (names.length) {
      const vc = names[0];
      const same = (x) => x.name.trim() === vc.name && (vc.age == null || x.age == null || Math.abs(x.age - vc.age) <= 1);
      return { top: pendingList().find(same) || SF.queue.find(same) || null, how: "tên" };
    }
    return null;
  }
  function currentProfile() {
    const t = topCard();
    if (t) return t.top && !SF.decided.has(t.top.id) ? t.top : null;
    return pendingList()[0] || null; // không đọc được thẻ → theo thứ tự Tinder trả về
  }

  // ---------- đánh giá (có nhớ kết quả theo hồ sơ + cấu hình để bảng vẽ lại 700 ms/lần không tốn) ----------
  let evalCache = { id: null, cfg: null, v: null };
  function evaluate(p) {
    if (!p) return null;
    if (evalCache.id === p.id && evalCache.cfg === SF.cfg) return evalCache.v;
    const v = sfEvaluate(p, SF.cfg);
    evalCache = { id: p.id, cfg: SF.cfg, v };
    return v;
  }

  // ---------- hồ sơ của cuộc trò chuyện đang mở ----------
  function chatMatchId() {
    const m = location.pathname.match(/\/app\/messages\/([0-9a-f]{48})/i);
    return m ? m[1].toLowerCase() : null;
  }
  function chatView(mid) {
    const a = mid.slice(0, 24), b = mid.slice(24);
    const other = matchPerson.get(mid)
      || (myId === a ? b : myId === b ? a : null)
      || (people.has(a) && !people.has(b) ? a : people.has(b) && !people.has(a) ? b : null);
    if (!other) {
      return { source: "chat", p: null, v: null, note: "Chưa nhận diện được người trong cuộc trò chuyện này. Mở danh sách Match / Tin nhắn một lần để extension đọc." };
    }
    const p = people.get(other) || sfNormalizeUser({ _id: other });
    return { source: "chat", p, v: evaluate(p), note: "" };
  }
  // Hồ sơ để hiển thị trên bảng
  function viewProfile() {
    const mid = chatMatchId();
    if (mid) return chatView(mid);
    let p = currentProfile();
    if (!p && SF.lastShown) p = SF.lastShown.p;
    return {
      source: "card",
      p: p || null,
      v: p ? evaluate(p) : null,
      note: SF.queue.length ? "Đang chờ thẻ tiếp theo…" : "Chưa có dữ liệu hồ sơ. Mở trang quẹt (tinder.com/app/recs) hoặc tải lại trang Tinder."
    };
  }

  // ---------- tìm nút ❤ / ✕ ----------
  // Không bao giờ bấm Super Like / Boost / Rewind / gửi tin nhắn
  const EXCLUDE = /\b(super|sieu|boost|tang toc|rewind|undo|quay lai|hoan tac|gold|platinum|send|gui|message|tin nhan)\b/;
  const WORDS = { like: ["like", "thich"], nope: ["nope", "khong", "bo qua", "pass", "dislike", "khong thich"] };
  function labelsOf(el) {
    const out = [el.getAttribute("aria-label"), el.getAttribute("title"), el.textContent];
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n.nodeValue);
    el.querySelectorAll("svg title, [aria-label]").forEach((x) => out.push(x.getAttribute("aria-label") || x.textContent));
    return out.map((x) => sfNorm(x).replace(/\s+/g, " ").trim()).filter(Boolean);
  }
  function excluded(b) { return labelsOf(b).some((l) => EXCLUDE.test(l)); }
  function candidates() {
    return [...document.body.querySelectorAll("button, [role='button']")].filter((b) => {
      if (inPanel(b) || b.querySelector("button, [role='button']") || !visible(b)) return false;
      const d = b.closest(DIALOG_SEL);
      return !(d && isBlocking(d));
    });
  }
  // 1) theo nhãn (aria-label / chữ ẩn trong nút)
  function byLabel(kind) {
    for (const b of candidates()) {
      const ls = labelsOf(b);
      if (ls.some((l) => EXCLUDE.test(l))) continue;
      if (ls.some((l) => WORDS[kind].includes(l))) return b;
    }
    return null;
  }
  // 2) theo class của Tinder (…background-like / …background-nope)
  function byClass(kind) {
    for (const el of document.body.querySelectorAll(`[class*="background-${kind}"]`)) {
      if (inPanel(el)) continue;
      const b = el.closest("button, [role='button']") || el;
      const cls = String(b.getAttribute("class") || "");
      if (/super/i.test(cls) || !visible(b) || excluded(b)) continue;
      return b;
    }
    return null;
  }
  // 3) theo vị trí: hàng nút tròn dưới thẻ (↺ ✕ ★ ❤ …) – hai nút to nhất là ✕ (trái) và ❤ (phải)
  function gamepadRow() {
    const items = [];
    for (const b of candidates()) {
      const r = b.getBoundingClientRect();
      if (r.width < 32 || r.height < 32 || r.width > 140 || Math.abs(r.width - r.height) > 10) continue;
      items.push({ b, size: r.width, cx: r.left + r.width / 2, cy: r.top + r.height / 2 });
    }
    const rows = [];
    for (const it of items) {
      const row = rows.find((rw) => Math.abs(rw.cy - it.cy) < 24);
      if (row) row.items.push(it); else rows.push({ cy: it.cy, items: [it] });
    }
    const good = rows.filter((rw) => rw.items.length >= 4 && rw.items.length <= 7).sort((a, b) => b.cy - a.cy);
    return good.length ? good[0].items.sort((a, b) => a.cx - b.cx) : [];
  }
  function byPosition(kind) {
    const row = gamepadRow();
    if (row.length < 4) return null;
    const big = [...row].sort((a, b) => b.size - a.size);
    const restMax = Math.max(0, ...big.slice(2).map((x) => x.size));
    let pick = null;
    if (big[1].size >= restMax * 1.12) {
      const [left, right] = [big[0], big[1]].sort((a, b) => a.cx - b.cx);
      pick = kind === "like" ? right : left;
    } else if (row.length === 5) {
      pick = row[kind === "like" ? 3 : 1]; // ↺ ✕ ★ ❤ ⚡
    }
    return pick && !excluded(pick.b) ? pick.b : null;
  }
  function findSwipeButton(kind) {
    let b = byLabel(kind);
    if (b) return { b, how: "nhãn" };
    b = byClass(kind);
    if (b) return { b, how: "class" };
    b = byPosition(kind);
    if (b) return { b, how: "vị trí" };
    return null;
  }

  // ---------- các cách bấm ----------
  function pressKeyOn(target, key, keyCode) {
    const o = { key, code: key, keyCode, which: keyCode, bubbles: true, cancelable: true, composed: true, view: window };
    target.dispatchEvent(new KeyboardEvent("keydown", o));
    target.dispatchEvent(new KeyboardEvent("keyup", o));
  }
  function pointerTap(b) {
    const r = b.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, composed: true, view: window, button: 0, buttons: 1,
      clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerId: 1, pointerType: "mouse", isPrimary: true };
    b.dispatchEvent(new PointerEvent("pointerdown", o));
    b.dispatchEvent(new MouseEvent("mousedown", o));
    b.dispatchEvent(new PointerEvent("pointerup", Object.assign({}, o, { buttons: 0 })));
    b.dispatchEvent(new MouseEvent("mouseup", Object.assign({}, o, { buttons: 0 })));
  }
  // method: "click" (bấm nút) | "pointer" (nhấn chuột vào nút) | "key" (phím ← → của Tinder)
  function swipe(kind, method) {
    if (method === "key") {
      // phát phím từ bên trong ứng dụng Tinder để bộ xử lý phím tắt của Tinder nhận được
      const ae = document.activeElement;
      const target = ae && ae !== document.body && document.body.contains(ae) && !inPanel(ae) ? ae : document.body.firstElementChild || document.body;
      pressKeyOn(target, kind === "like" ? "ArrowRight" : "ArrowLeft", kind === "like" ? 39 : 37);
      return `phím ${kind === "like" ? "→" : "←"}`;
    }
    const f = findSwipeButton(kind);
    if (!f) return null;
    if (method === "click") f.b.click();
    else pointerTap(f.b);
    return `nút ${kind === "like" ? "❤" : "✕"} theo ${f.how}${method === "pointer" ? ", kiểu nhấn chuột" : ""}`;
  }
  const METHODS = ["click", "pointer", "key"];
  let preferred = "click";   // cách bấm đã hiệu quả lần trước
  let lastActionText = "";
  // Bấm lần đầu: trả về { p, kind, method, how, rest, at, tries } hoặc null nếu không tìm được nút
  function act(kind, p) {
    const order = [preferred, ...METHODS.filter((m) => m !== preferred)];
    while (order.length) {
      const m = order.shift();
      const how = swipe(kind, m);
      if (how) return { p, kind, method: m, how, rest: order, at: Date.now(), tries: 1 };
    }
    return null;
  }
  // Thẻ chưa đổi → thử cách khác. Trả về mô tả cách bấm, hoặc null nếu hết cách
  function retry(pend) {
    let how = null;
    while (pend.rest.length && !how) {
      const m = pend.rest.shift();
      how = swipe(pend.kind, m);
      if (how) pend.method = m;
    }
    if (how) { pend.how = how; pend.at = Date.now(); pend.tries++; }
    return how;
  }
  // Tinder đã chuyển thẻ → nhớ cách bấm hiệu quả
  function confirm(pend, topExists) {
    if (pend.tries > 1) preferred = pend.method;
    lastActionText = `${pend.kind === "like" ? "❤" : "✕"} bằng ${pend.how} (lần thử ${pend.tries}): ${topExists ? "thẻ đã đổi" : "không kiểm tra được thẻ"}`;
  }
  const noteFail = (pend) => { lastActionText = `${pend.kind === "like" ? "❤" : "✕"} bằng ${pend.how}: đã thử mọi cách, thẻ không đổi`; };

  // ---------- chẩn đoán (để gửi cho người hỗ trợ khi Tinder đổi giao diện) ----------
  function describe(el) {
    const r = el.getBoundingClientRect();
    const cls = String(el.getAttribute("class") || "").slice(0, 160);
    return `<${el.tagName.toLowerCase()}> aria="${el.getAttribute("aria-label") || ""}" chữ=${JSON.stringify(labelsOf(el).slice(0, 4))} class="${cls}" ${Math.round(r.width)}x${Math.round(r.height)} @${Math.round(r.left)},${Math.round(r.top)}`;
  }
  // văn bản trạng thái có thể chứa tên người trên thẻ ("❤ Like Linh…") → che đi trước khi đưa vào bản chẩn đoán gửi cho người hỗ trợ
  function redactNames(txt) {
    let s = String(txt || "");
    for (const p of SF.queue) { const n = String(p.name || "").trim(); if (n.length >= 2) s = s.split(n).join("•••"); }
    return s;
  }
  function diagnostics() {
    const t = topCard();
    const lines = [
      `SwipeFilter ${SF.version} – chẩn đoán ${new Date().toLocaleString("vi-VN")}`,
      `Trang: ${location.pathname} | cửa sổ ${innerWidth}x${innerHeight} | tab: ${document.visibilityState}`,
      `Preset: ${SF.store ? sfStoreActive(SF.store).name : "?"} | Trạng thái chạy: ${SF.run.state}${SF.run.reason ? " (" + SF.run.reason + ")" : ""} | Chạy nền: ${SF.cfg.behavior.background ? "bật" : "tắt"} → ${SF.bg.active ? "đang chạy nền" : SF.bg.note || "chưa bật"}`,
      `Trạng thái: ${redactNames(SF.statusText)}`,
      `Hàng đợi: ${pendingList().length} chờ / ${SF.queue.length} | Thẻ trên cùng: ${t ? (t.top ? `nhận theo ${t.how}${SF.decided.has(t.top.id) ? " (đã xét)" : ""}` : `không khớp (theo ${t.how})`) : "không đọc được"}`,
      `Ảnh đang hiện: ${renderedPhotoUrls().length} | Tên trên thẻ: ${visibleCardInfos().length}`
    ];
    for (const kind of ["like", "nope"]) {
      const fb = findSwipeButton(kind);
      lines.push(`Nút ${kind === "like" ? "❤" : "✕"}: ${fb ? `theo ${fb.how} | ${describe(fb.b)}` : "KHÔNG TÌM THẤY"}`);
    }
    const row = gamepadRow();
    lines.push(`Hàng nút dưới thẻ (${row.length}): ` + row.map((x, i) => `[${i + 1}] ${Math.round(x.size)}px ${JSON.stringify(labelsOf(x.b).slice(0, 3))}`).join(" | "));
    lines.push(`Cách bấm ưu tiên: ${preferred} | Lần bấm gần nhất: ${lastActionText || "chưa có"}`);
    const d = blockingDialog();
    lines.push(`Hộp thoại đang che: ${d ? describe(d) : "không"} | Yêu cầu xác minh: ${challenge() || "không"}`);
    const errs = SF.errors.slice(0, 5).map((e) => `${new Date(e.t).toLocaleTimeString("vi-VN")} ${e.code}: ${e.message}`);
    lines.push(`Lỗi gần đây (${SF.errors.length}): ${errs.join(" | ") || "không"}`);
    return lines.join("\n");
  }

  return { ingest, listen, setStoredMyId, pendingList, topCard, currentProfile, evaluate, viewProfile, chatMatchId,
    blockingDialog, dismissDialog, dialogAttempt, ignoreDialog, outOfLikes, challenge,
    act, retry, confirm, noteFail, findSwipeButton, diagnostics, gamepadRow, visible };
})();
