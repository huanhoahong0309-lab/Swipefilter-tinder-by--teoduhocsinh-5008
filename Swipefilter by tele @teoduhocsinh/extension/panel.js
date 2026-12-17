// SwipeFilter 7 – BẢNG ĐIỀU KHIỂN NỔI (Shadow DOM): vỏ bảng, kéo thả, chế độ Compact / Expanded, tab Tổng quan.
// Tab "Bộ lọc" nằm ở panel-filters.js, tab "Hồ sơ" ở panel-profile.js. Mọi thao tác (bắt đầu / dừng / kích hoạt…) đi qua SF.actions do content.js cung cấp.
// Giao diện được cô lập trong Shadow DOM (không đụng CSS của Tinder), chỉ nhận chuột / phím ở chính bảng, không đổi kích thước trang.
"use strict";

const SFPanel = (() => {
  let host = null, root = null, panel = null, pill = null, bodyEl = null, tabsEl = null;
  let mounted = false, ro = null, mo = null, liveTimer = 0, rafId = 0, dirty = new Set();
  const W = { compact: 300, expanded: 360 };
  const widgets = { compact: [], overview: [], filters: null, profile: null };
  const A = () => SF.actions || {};
  // hồ sơ đang hiện + kết quả đánh giá: tính MỘT lần cho mỗi lượt đồng bộ (fresh = bắt buộc tính lại)
  let vc = { ok: false, v: null };
  const view = (fresh) => { if (!SF.license.ok || !SF.view) return null; if (fresh || !vc.ok) vc = { ok: true, v: SF.view() }; return vc.v; };
  const contact = () => (typeof SF_CONFIG !== "undefined" && SF_CONFIG.telegram) || "jenninguyenk";

  // ---------- tiện ích ----------
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (_) {}
    try {
      const ta = sfH("textarea", { style: { position: "fixed", left: "-9999px" } });
      ta.value = text; root.appendChild(ta); ta.select();
      const ok = document.execCommand && document.execCommand("copy");
      ta.remove();
      return !!ok;
    } catch (_) { return false; }
  }
  const resultOf = (v) => (v ? v.action : "none");
  const RES = { like: { t: "❤ Like", c: "like" }, nope: { t: "✕ Nope", c: "nope" }, skip: { t: "⏸ Skip", c: "skip" }, none: { t: "–", c: "none" } };
  const STATE_DOT = () => {
    if (!SF.license.ok) return ["off", "Chưa kích hoạt"];
    const st = SF.run.state;
    if (st === "running") return ["run", "Đang tự quẹt"];
    if (st === "paused") return ["wait", "Đã tạm dừng"];
    if (st === "waiting") return ["wait", "Đang chờ bạn"];
    return ["idle", "Đang dừng"];
  };

  // ---------- thẻ hồ sơ: số ngày tạo hồ sơ nổi bật ----------
  function wHero(compact) {
    const flame = sfH("span", { class: "flame", text: "🔥", "aria-hidden": "true" });
    const num = sfH("span", { class: "d-num" });
    const unit = sfH("span", { class: "d-unit", text: "ngày" });
    const days = sfH("div", { class: "hero-days", role: "status", "aria-live": "polite" }, flame, " ", num, " ", unit);
    const created = sfH("div", { class: "hero-created" });
    const who = sfH("div", { class: "hero-who" });
    const chip = sfH("span", { class: "chip-res none" });
    const why = sfH("span", { class: "hero-why" });
    const el = sfH("div", { class: `hero${compact ? " compact" : ""}`, dataset: { res: "none" } }, days, created, who, sfH("div", { class: "hero-res" }, chip, why));
    let key = "";
    function sync() {
      const lic = SF.license.ok, vw = view();
      const p = vw && vw.p, v = vw && vw.v;
      const k = JSON.stringify([lic, p && p.id, p && p.accountAgeDays, p && p.createdAt, p && p.name, p && p.age, p && p.distanceKm, p && p.city, v && v.action, v && v.reasons && v.reasons[0], vw && vw.note, vw && vw.source]);
      if (k === key) return;
      key = k;
      const d = p ? p.accountAgeDays : null;
      const known = Number.isFinite(d);
      sfSetText(num, !lic ? "–" : known ? String(d) : "?");
      sfToggleClass(days, "unknown", lic && !known);
      sfSetAttr(days, "aria-label", lic ? (known ? `${d} ngày kể từ khi tạo hồ sơ` : "Không xác định số ngày tạo hồ sơ") : "Chưa kích hoạt key");
      const ms = p && p.createdAt ? Date.parse(p.createdAt) : NaN;
      sfSetText(created, !lic ? "Kích hoạt key để xem thông tin hồ sơ" : !p ? (vw ? vw.note : "") : Number.isFinite(ms) ? `Ngày tạo hồ sơ: ${sfFmtDateTime(ms)}` : "Không xác định được ngày tạo hồ sơ");
      sfSetAttr(created, "title", Number.isFinite(ms) ? `${p.createdAt} (UTC) – đọc từ mã hồ sơ Tinder` : null);
      const bits = p ? [`${p.name || "?"}${p.age != null ? ", " + p.age : ""}`] : [];
      sfSetText(who, lic && p ? bits.concat([p.distanceKm != null ? `${p.distanceKm} km` : null, p.city || null].filter(Boolean)).join(" · ") : "");
      sfToggleClass(who, "empty", !(lic && p));
      const r = RES[resultOf(lic ? v : null)];
      chip.className = `chip-res ${r.c}`;
      sfSetText(chip, r.t);
      sfSetText(why, lic && v ? v.reasons[0] || v.title : "");
      sfSetAttr(why, "title", lic && v ? v.reasons.join("\n") : null);
      el.dataset.res = r.c;
    }
    return { el, sync };
  }

  // ---------- điều khiển chạy ----------
  function wControls(compact) {
    const row = sfH("div", { class: "ctl-row" });
    const status = sfH("div", { class: "ctl-status", role: "status", "aria-live": "polite" });
    const card = sfH("div", { class: "pause-card", hidden: true });
    const el = sfH("div", { class: "ctl" }, card, row, status);
    let key = "";
    const run = (fn, ...a) => { const f = A()[fn]; if (f) Promise.resolve(f(...a)).catch((e) => SF.setStatus("Lỗi: " + String((e && e.message) || e))); };
    const btn = (o) => sfBtn(Object.assign({ small: compact }, o));
    function sync() {
      const st = SF.run.state, w = SF.run.waiting, lic = SF.license.ok;
      const k = `${st}|${SF.run.reason}|${w && w.id}|${lic}|${compact}`;
      sfSetText(status, SF.statusText);
      if (k === key) return;
      key = k;
      sfClear(row); sfClear(card);
      card.hidden = st !== "waiting";
      if (st === "idle") {
        row.appendChild(btn({ text: "Bắt đầu", icon: "play", kind: "primary", full: true, disabled: !lic, title: lic ? "Bắt đầu tự quẹt theo bộ lọc" : "Cần kích hoạt key trước", onClick: () => run("start") }));
      } else if (st === "running") {
        row.append(btn({ text: "Tạm dừng", icon: "pause", kind: "soft", full: true, onClick: () => run("pause") }), btn({ text: "Dừng", icon: "stop", kind: "danger", onClick: () => run("stop") }));
      } else if (st === "paused") {
        row.append(btn({ text: "Tiếp tục", icon: "play", kind: "primary", full: true, onClick: () => run("resume") }), btn({ text: "Dừng", icon: "stop", kind: "danger", onClick: () => run("stop") }));
      } else { // waiting = Smart Pause
        const reason = SF.run.reason;
        card.appendChild(sfH("div", { class: "pause-t" }, sfIcon("pause", 14), sfH("b", { text: reason === "skip" ? "Chờ bạn quyết định" : "Đã tạm dừng thông minh" })));
        card.appendChild(sfH("div", { class: "pause-m", text: SF.run.detail || SF.statusText }));
        if (reason === "skip" && w) {
          const reasons = (w.reasons || []).slice(0, 2).join(" ");
          if (reasons) card.appendChild(sfH("div", { class: "pause-why", text: reasons }));
          row.append(btn({ text: "Like", icon: "heart", kind: "like", onClick: () => run("manual", "like") }), btn({ text: "Nope", icon: "x", kind: "nope", onClick: () => run("manual", "nope") }), btn({ text: "Tiếp tục", icon: "play", kind: "primary", full: true, title: "Sau khi bạn đã quẹt tay hồ sơ này", onClick: () => run("resume") }));
        } else {
          row.append(btn({ text: "Tiếp tục", icon: "play", kind: "primary", full: true, onClick: () => run("resume") }));
          if (["no_button", "errors", "dom_change", "page"].includes(reason)) row.append(btn({ text: "Chẩn đoán", icon: "info", kind: "soft", onClick: async () => { const ok = await copyText((A().diagnostics && A().diagnostics()) || ""); SF.setStatus(ok ? "Đã sao chép chẩn đoán – dán cho người hỗ trợ." : "Không sao chép được – mở Nhật ký để xem."); } }));
        }
        card.appendChild(sfH("div", { class: "pause-stop" }, btn({ text: "Dừng hẳn", icon: "stop", kind: "ghost", small: true, onClick: () => run("stop") })));
      }
    }
    return { el, sync };
  }

  // ---------- số liệu ----------
  function wStats(compact) {
    const cell = (cls, label) => { const v = sfH("b", { class: "st-v", text: "0" }); return { v, el: sfH("div", { class: `st ${cls}` }, v, sfH("span", { class: "st-l", text: label })) }; };
    const c = { seen: cell("seen", "Đã xét"), like: cell("like", "❤ Like"), nope: cell("nope", "✕ Nope"), skip: cell("skip", "⏸ Skip") };
    const barS = sfH("div", { class: "bar" }, sfH("i")), barD = sfH("div", { class: "bar" }, sfH("i"));
    const lblS = sfH("span", { class: "bar-l" }), lblD = sfH("span", { class: "bar-l" });
    const rowS = sfH("div", { class: "bar-row" }, lblS, barS), rowD = sfH("div", { class: "bar-row" }, lblD, barD);
    const errs = sfH("span", { class: "st-err" });
    const reset = sfConfirmBtn({ text: "Đặt lại phiên", confirmText: "Bấm lại để đặt lại", icon: "refresh", kind: "ghost", small: true, title: "Đưa thống kê của phiên này về 0 (thống kê trong ngày giữ nguyên)", onConfirm: () => { if (A().resetSession) A().resetSession(); } });
    const foot = sfH("div", { class: "st-foot" }, errs, reset);
    const el = sfH("div", { class: "stats" }, sfH("div", { class: "st-grid" }, c.seen.el, c.like.el, c.nope.el, c.skip.el), rowS, rowD, compact ? null : foot);
    function sync() {
      const s = SF.session, lim = sfLimitCheck(SF.cfg, SF.session, SF.day);
      sfSetText(c.seen.v, sfFmtInt(s.seen)); sfSetText(c.like.v, sfFmtInt(s.likes)); sfSetText(c.nope.v, sfFmtInt(s.nopes)); sfSetText(c.skip.v, sfFmtInt(s.skips));
      sfSetHidden(rowS, !lim.session.enabled); sfSetHidden(rowD, !lim.day.enabled);
      if (lim.session.enabled) { sfSetText(lblS, `Phiên ${lim.session.used}/${lim.session.max}`); barS.firstChild.style.width = sfPercent(lim.session.used, lim.session.max) + "%"; sfToggleClass(barS, "full", lim.session.hit); }
      if (lim.day.enabled) { sfSetText(lblD, `Hôm nay ${lim.day.used}/${lim.day.max} ${lim.day.counts === "like" ? "Like" : "lượt"}`); barD.firstChild.style.width = sfPercent(lim.day.used, lim.day.max) + "%"; sfToggleClass(barD, "full", lim.day.hit); }
      sfSetText(errs, s.errors ? `${s.errors} lỗi trong phiên` : "Không có lỗi");
      sfToggleClass(errs, "has", !!s.errors);
    }
    return { el, sync };
  }

  // ---------- trạng thái chạy nền ----------
  function wBg() {
    const dot = sfH("i", { class: "bgdot" }), txt = sfH("span", { class: "bg-t" });
    const el = sfH("div", { class: "bgline", role: "status" }, dot, txt);
    function sync() {
      const on = SF.cfg.behavior.background, st = SF.run.state;
      let t, c;
      if (!on) { t = "Chạy nền: tắt – giữ tab Tinder đang hiển thị khi chạy"; c = "off"; }
      else if (st === "idle") { t = "Chạy nền: bật (sẽ kích hoạt khi bắt đầu)"; c = "idle"; }
      else if (SF.bg.active) { t = "Chạy nền: đang hoạt động – có thể chuyển tab / thu nhỏ Chrome"; c = "on"; }
      else if (SF.bg.note) { t = "Chạy nền chưa bật được: " + SF.bg.note; c = "warn"; }
      else { t = "Chạy nền: đang bật…"; c = "idle"; }
      sfSetText(txt, t); if (dot.dataset.s !== c) dot.dataset.s = c;
      sfSetAttr(el, "title", "Chạy nền giữ tab Tinder hoạt động khi bạn chuyển tab. Không hoạt động nếu bạn đóng hẳn Chrome.");
    }
    return { el, sync };
  }

  // ---------- chọn nhanh preset ----------
  function wPreset(compact) {
    const sel = sfSelect({ label: "Preset đang dùng", options: [], value: "", onChange: (id) => { if (A().switchPreset) A().switchPreset(id); } });
    const edit = sfBtn({ icon: "gear", kind: "ghost", iconOnly: true, small: true, title: "Mở bộ lọc của preset này", onClick: () => { setMode("expanded"); setTab("filters"); } });
    const el = sfH("label", { class: "preset-sel" }, sfH("span", { class: "ps-l", text: "Preset" }), sel.el, edit);
    let key = "";
    function sync() {
      if (!SF.store) return;
      const k = JSON.stringify([SF.store.activeId, SF.store.defaultId, SF.store.items.map((x) => [x.id, x.name])]);
      if (k === key) return; key = k;
      sfClear(sel.el);
      for (const it of SF.store.items) sel.el.appendChild(sfH("option", { value: it.id, text: it.name + (it.id === SF.store.defaultId ? " ★" : "") }));
      sel.el.value = SF.store.activeId;
    }
    return { el, sync };
  }

  // ---------- thông báo: cập nhật, nâng cấp từ bản 6, khôi phục phiên ----------
  function wBanners(compact) {
    const el = sfH("div", { class: "banners" });
    let key = "";
    const go = (url) => { const u = sfSafeUrl(url); if (u) window.open(u, "_blank", "noopener,noreferrer"); };
    function sync() {
      const up = SF.cloudApi ? SF.cloudApi.updateInfo() : { kind: "none" };
      const k = JSON.stringify([up.kind, up.latest, up.min, up.notice, up.url, SF.notice && SF.notice.at, SF.recovery && SF.recovery.at, SF.run.state, compact]);
      if (k === key) return; key = k;
      sfClear(el);
      const mk = (cls, icon, title, body, buttons) => el.appendChild(sfH("div", { class: `banner ${cls}`, role: "status" }, sfIcon(icon, 16), sfH("div", { class: "ban-t" }, sfH("b", { text: title }), body ? sfH("span", { text: body }) : null, buttons && buttons.length ? sfH("div", { class: "ban-b" }, buttons) : null)));
      const upBtn = up.url ? [sfBtn({ text: "Mở trang cập nhật", icon: "link", small: true, kind: "soft", onClick: () => go(up.url) })] : [];
      if (up.kind === "blocked") mk("err", "alert", "Cần cập nhật SwipeFilter", `Máy chủ yêu cầu bản ${up.min || "mới hơn"} trở lên (bạn đang dùng ${up.current}). ${up.notice || `Liên hệ Telegram @${contact()}.`}`, upBtn);
      else if (up.kind === "old") mk("warn", "alert", "Bản của bạn đã cũ", `Bạn đang dùng ${up.current}, bản tối thiểu được hỗ trợ là ${up.min}. ${up.notice || ""}`, upBtn);
      else if (up.kind === "new") mk("info", "info", `Có bản mới ${up.latest}`, up.notice || "Cập nhật để có tính năng và bản vá mới nhất.", upBtn);
      else if (up.notice) mk("info", "info", "Thông báo", up.notice, upBtn);
      if (!compact && SF.notice) mk("info", "check", "Đã nâng cấp lên SwipeFilter 7", SF.notice.lines.join(" "), [sfBtn({ text: "Đã hiểu", small: true, kind: "soft", onClick: () => { if (A().dismissNotice) A().dismissNotice(); } })]);
      if (SF.recovery && SF.run.state === "idle") {
        const r = SF.recovery.session;
        mk("warn", "refresh", "Phiên trước bị gián đoạn", `Trang Tinder đã được tải lại khi đang chạy (đã xét ${r.seen}, ❤ ${r.likes}, ✕ ${r.nopes}). Máy KHÔNG tự chạy lại nếu bạn chưa cho phép.`,
          [sfBtn({ text: "Tiếp tục phiên này", icon: "play", small: true, kind: "primary", onClick: () => { if (A().start) A().start({ restore: r }); } }), sfBtn({ text: "Bỏ qua", small: true, kind: "ghost", onClick: () => SF.clearRecovery() })]);
      }
      sfSetHidden(el, !el.childNodes.length);
    }
    return { el, sync };
  }

  // ---------- kích hoạt key ----------
  function wLicense(compact) {
    const input = sfH("input", { type: "text", class: "key-in", placeholder: "SF-XXXX-XXXX-XXXX", autocomplete: "off", spellcheck: "false", maxlength: "40", "aria-label": "Key kích hoạt" });
    const msg = sfH("div", { class: "lic-msg", role: "alert" });
    const go = sfBtn({ text: "Kích hoạt", icon: "key", kind: "primary", small: compact, onClick: async () => { if (!A().activate) return; go.disabled = true; sfSetText(msg, "Đang kiểm tra key…"); try { await A().activate(input.value); } finally { go.disabled = false; } sync(); } });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") go.click(); });
    const dev = sfH("code", { class: "dev", text: "" });
    const copyDev = sfBtn({ icon: "copy", iconOnly: true, kind: "ghost", small: true, title: "Sao chép mã máy", onClick: async () => { const ok = await copyText(SF.device || ""); SF.setStatus(ok ? "Đã sao chép mã máy." : "Không sao chép được."); } });
    const tg = sfH("a", { class: "lnk", href: `https://t.me/${contact()}`, target: "_blank", rel: "noopener noreferrer", text: `Telegram @${contact()}` });
    const el = sfH("div", { class: "lic" },
      sfH("div", { class: "lic-t" }, sfIcon("key", 16), sfH("b", { text: "Nhập key để bắt đầu" })),
      sfH("div", { class: "lic-row" }, input, go), msg,
      compact ? null : sfH("div", { class: "lic-meta" }, sfH("span", { text: "Mã máy:" }), dev, copyDev),
      sfH("div", { class: "lic-help" }, "Chưa có key? Liên hệ ", tg, "."));
    function sync() {
      sfSetHidden(el, SF.license.ok);
      if (SF.license.ok) return;
      const m = SF.license.code === "checking" ? SF.license.message : SF.license.message || "";
      if (!(go.disabled)) sfSetText(msg, m);
      sfToggleClass(msg, "err", !!SF.license.code && SF.license.code !== "checking");
      sfSetText(dev, SF.device || "…");
      if (SF.license.key && !input.value && root.activeElement !== input) input.value = SF.license.key;
    }
    return { el, sync };
  }

  // ---------- nhật ký + lỗi ----------
  function wLog() {
    const list = sfH("div", { class: "log" });
    const errs = sfH("div", { class: "errs" });
    const copyBtn = sfBtn({ text: "Sao chép chẩn đoán", icon: "copy", kind: "soft", small: true, onClick: async () => { const ok = await copyText((A().diagnostics && A().diagnostics()) || ""); SF.setStatus(ok ? "Đã sao chép chẩn đoán." : "Không sao chép được."); } });
    const clearLog = sfConfirmBtn({ text: "Xoá nhật ký", confirmText: "Bấm lại để xoá", icon: "trash", kind: "ghost", small: true, onConfirm: () => SF.clearLog() });
    const clearErr = sfConfirmBtn({ text: "Xoá lỗi", confirmText: "Bấm lại để xoá", icon: "trash", kind: "ghost", small: true, onConfirm: () => SF.clearErrors() });
    const ec = sfH("b", { text: "Lỗi gần đây" });
    const el = sfH("div", { class: "logbox" }, sfH("div", { class: "sec-h" }, sfH("b", { text: "Nhật ký gần đây" }), sfH("span", { class: "sec-act" }, clearLog)), list,
      sfH("div", { class: "sec-h" }, ec, sfH("span", { class: "sec-act" }, clearErr)), errs, sfH("div", { class: "log-foot" }, copyBtn));
    let k1 = "", k2 = "";
    function sync() {
      const l = SF.log.slice(0, 8), key = JSON.stringify(l.map((e) => e.t));
      if (key !== k1) {
        k1 = key; sfClear(list);
        if (!l.length) list.appendChild(sfH("div", { class: "empty", text: "Chưa có hồ sơ nào được xét trong phiên này." }));
        for (const e of l) {
          const r = RES[e.action] || RES.none;
          list.appendChild(sfH("div", { class: "log-i", title: [e.title].concat(e.reasons || []).join("\n") }, sfH("span", { class: "log-t", text: sfFmtTime(e.t) }), sfH("span", { class: `chip-res sm ${r.c}`, text: r.t }),
            sfH("span", { class: "log-n", text: `${e.name || "?"}${e.age != null ? ", " + e.age : ""}` }), sfH("span", { class: "log-r", text: (e.reasons && e.reasons[0]) || e.title || "" })));
        }
      }
      const er = SF.errors.slice(0, 6), k = JSON.stringify(er.map((e) => e.t)) + SF.errors.length;
      sfSetText(ec, `Lỗi gần đây (${SF.errors.length})`);
      if (k !== k2) {
        k2 = k; sfClear(errs);
        if (!er.length) errs.appendChild(sfH("div", { class: "empty", text: "Không có lỗi." }));
        for (const e of er) errs.appendChild(sfH("div", { class: "err-i", title: e.detail || "" }, sfH("span", { class: "log-t", text: sfFmtTime(e.t) }), sfH("span", { class: "code", text: e.code }), sfH("span", { class: "log-r", text: e.message })));
      }
    }
    return { el, sync };
  }

  // ---------- tuỳ chọn tự động (mặc định TẮT) ----------
  function wAuto() {
    const row = (key, title, desc) => {
      const sw = sfSwitch({ checked: SF.ui[key], label: title, onChange: (v) => SF.setUi({ [key]: v }) });
      return { sw, el: sfH("div", { class: "opt" }, sfH("div", { class: "opt-t" }, sfH("b", { text: title }), sfH("span", { text: desc })), sw.el) };
    };
    const a = row("autoResume", "Tự tiếp tục sau khi tôi quẹt tay / khi có mạng lại", "Mặc định tắt: khi máy tạm dừng (Skip, mất mạng, xác minh), bạn tự bấm “Tiếp tục”.");
    const b = row("resumeOnLoad", "Tự chạy lại sau khi tải lại trang", "Mặc định tắt: nếu phiên bị gián đoạn, bảng chỉ nhắc bạn. Không hoạt động khi Chrome đã đóng hẳn.");
    const c = row("telemetry", "Gửi thống kê ẩn danh cho quản trị viên", "Mặc định tắt. Chỉ gửi các con số tổng hợp (số hồ sơ đã xét, Like / Nope / Skip, lỗi). Không gửi tên, ảnh hay tiểu sử.");
    const el = sfH("div", { class: "opts" }, sfH("div", { class: "sec-h" }, sfH("b", { text: "Tuỳ chọn tự động & quyền riêng tư" })), a.el, b.el, c.el);
    function sync() { a.sw.set(SF.ui.autoResume); b.sw.set(SF.ui.resumeOnLoad); c.sw.set(SF.ui.telemetry); }
    return { el, sync };
  }

  // ---------- công cụ & tài khoản ----------
  function wTools() {
    const info = sfH("div", { class: "lic-info" });
    const recheck = sfBtn({ text: "Kiểm tra lại key", icon: "refresh", kind: "soft", small: true, onClick: () => A().recheck && A().recheck() });
    const out = sfConfirmBtn({ text: "Gỡ key", confirmText: "Bấm lại để gỡ", icon: "key", kind: "ghost", small: true, onConfirm: () => A().deactivate && A().deactivate() });
    const pos = sfBtn({ text: "Đặt lại vị trí bảng", icon: "drag", kind: "ghost", small: true, onClick: () => resetPos() });
    const ver = sfH("div", { class: "ver" });
    const el = sfH("div", { class: "tools" }, sfH("div", { class: "sec-h" }, sfH("b", { text: "Tài khoản & công cụ" })), info, sfH("div", { class: "tool-row" }, recheck, out, pos), ver);
    function sync() {
      const l = SF.license, i = l.info;
      let t = "Chưa kích hoạt.";
      if (l.ok && i) t = `Key ${sfMaskKey(l.key)} · ${i.lifetime ? "vĩnh viễn" : `còn ${i.daysLeft} ngày (hết hạn ${sfFmtDate(i.expiresAt)})`} · ${i.devices}/${i.maxDevices} máy${l.offline ? " · đang dùng tạm (mất mạng)" : ""}`;
      else if (l.ok) t = `Key ${sfMaskKey(l.key)}`;
      sfSetText(info, t);
      sfSetText(ver, `SwipeFilter ${SF.version} · mã máy ${SF.device || "…"}`);
      sfSetHidden(recheck, !l.key); sfSetHidden(out, !l.key);
    }
    return { el, sync };
  }

  // ---------- dựng vỏ bảng ----------
  function build() {
    const mkTab = (id, icon, label) => sfH("button", { type: "button", class: "tab", role: "tab", id: `tab-${id}`, "aria-controls": `pn-${id}`, "aria-selected": "false", dataset: { tab: id }, tabindex: "-1", onClick: () => setTab(id) }, sfIcon(icon, 15), sfH("span", { text: label }));
    const tabBtns = { overview: mkTab("overview", "grid", "Tổng quan"), filters: mkTab("filters", "filter", "Bộ lọc"), profile: mkTab("profile", "user", "Hồ sơ") };
    tabsEl = sfH("nav", { class: "tabs", role: "tablist", "aria-label": "Khu vực" }, ...Object.values(tabBtns));
    tabsEl.addEventListener("keydown", (e) => {
      const ids = Object.keys(tabBtns), i = ids.indexOf(SF.ui.tab);
      const nx = e.key === "ArrowRight" ? ids[(i + 1) % 3] : e.key === "ArrowLeft" ? ids[(i + 2) % 3] : e.key === "Home" ? ids[0] : e.key === "End" ? ids[2] : null;
      if (nx) { e.preventDefault(); setTab(nx); tabBtns[nx].focus(); }
    });

    const dot = sfH("i", { class: "dot" });
    const stText = sfH("span", { class: "hd-st" });
    const modeBtn = sfBtn({ icon: "expand", iconOnly: true, kind: "ghost", small: true, title: "Mở rộng", onClick: () => toggleMode() });
    const hideBtn = sfBtn({ icon: "minus", iconOnly: true, kind: "ghost", small: true, title: "Ẩn bảng (mở lại bằng biểu tượng nhỏ hoặc Alt+Shift+S)", onClick: () => setMode("hidden") });
    const head = sfH("header", { class: "hd", tabindex: "0", role: "group", "aria-label": "Thanh tiêu đề SwipeFilter – kéo để di chuyển, hoặc dùng phím mũi tên khi đang chọn" },
      sfH("span", { class: "logo" }, sfIcon("logo", 15)), sfH("div", { class: "hd-t" }, sfH("b", { text: "SwipeFilter" }), sfH("span", { class: "hd-s" }, dot, stText)),
      sfH("span", { class: "hd-btns" }, modeBtn, hideBtn));

    // compact = bảng điều khiển nhỏ gọn thật sự (không phải huy hiệu)
    const cBan = wBanners(true), cLic = wLicense(true), cHero = wHero(true), cCtl = wControls(true), cStats = wStats(true), cBg = wBg(), cPre = wPreset(true);
    const compact = sfH("div", { class: "view-compact" }, cBan.el, cLic.el, cHero.el, cCtl.el, cStats.el, cBg.el, cPre.el);
    widgets.compact = [cBan, cLic, cHero, cCtl, cStats, cBg, cPre];

    const oBan = wBanners(false), oLic = wLicense(false), oHero = wHero(false), oCtl = wControls(false), oStats = wStats(false), oBg = wBg(), oPre = wPreset(false), oLog = wLog(), oAuto = wAuto(), oTools = wTools();
    const overview = sfH("section", { class: "tabpanel", role: "tabpanel", id: "pn-overview", "aria-labelledby": "tab-overview", hidden: true }, oBan.el, oLic.el, oHero.el, oCtl.el, oStats.el, oBg.el, oPre.el, oLog.el, oAuto.el, oTools.el);
    widgets.overview = [oBan, oLic, oHero, oCtl, oStats, oBg, oPre, oLog, oAuto, oTools];
    const ctx = { root, A, setTab, setMode, copyText, view, refresh: () => schedule(), wHero };
    widgets.filters = sfBuildFilters(ctx);
    widgets.profile = sfBuildProfile(ctx);
    const filters = sfH("section", { class: "tabpanel", role: "tabpanel", id: "pn-filters", "aria-labelledby": "tab-filters", hidden: true }, widgets.filters.el);
    const profile = sfH("section", { class: "tabpanel", role: "tabpanel", id: "pn-profile", "aria-labelledby": "tab-profile", hidden: true }, widgets.profile.el);
    const expanded = sfH("div", { class: "view-expanded" }, tabsEl, overview, filters, profile);
    bodyEl = sfH("div", { class: "body" }, compact, expanded);
    panel = sfH("div", { class: "panel", role: "complementary", "aria-label": "SwipeFilter", dataset: { mode: "compact", tab: "overview" } }, head, bodyEl);
    pill = sfH("button", { type: "button", class: "pill", title: "Mở SwipeFilter", "aria-label": "Mở SwipeFilter", hidden: true, onClick: () => setMode(SF.ui.prev || "compact") }, sfH("span", { class: "logo" }, sfIcon("logo", 15)), sfH("i", { class: "dot" }));
    root.append(panel, pill);
    refs = { dot, stText, modeBtn, tabBtns, head, panels: { overview, filters, profile } };
    initDrag(head);
  }
  let refs = {};

  // ---------- kéo thả + vị trí ----------
  let drag = null;
  function initDrag(handle) {
    handle.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("button, a, input, select, textarea")) return;
      const r = panel.getBoundingClientRect();
      drag = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top, moved: false };
      try { handle.setPointerCapture(e.pointerId); } catch (_) {}
      panel.classList.add("dragging");
      e.preventDefault();
    });
    handle.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      drag.moved = true;
      pos = clampPos(e.clientX - drag.dx, e.clientY - drag.dy);
      apply();
    });
    const end = (e) => {
      if (!drag || (e && e.pointerId !== drag.id)) return;
      try { handle.releasePointerCapture(drag.id); } catch (_) {}
      panel.classList.remove("dragging");
      const moved = drag.moved; drag = null;
      if (moved && pos) SF.setUi({ pos: { x: Math.round(pos.x), y: Math.round(pos.y) } }, { emit: false });
    };
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    handle.addEventListener("lostpointercapture", () => end(null));
    handle.addEventListener("dblclick", (e) => { if (!e.target.closest("button")) toggleMode(); });
    handle.addEventListener("keydown", (e) => { // phím mũi tên khi đang chọn thanh tiêu đề: di chuyển bảng (hỗ trợ người không dùng chuột)
      const step = e.shiftKey ? 48 : 12, d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (!d || e.target !== handle) return;
      e.preventDefault();
      const r = panel.getBoundingClientRect();
      pos = clampPos(r.left + d[0], r.top + d[1]);
      apply();
      SF.setUi({ pos: { x: Math.round(pos.x), y: Math.round(pos.y) } }, { emit: false });
    });
  }
  let pos = null; // { x, y } đang hiển thị (null = góc phải trên mặc định)
  function size() { const r = (SF.ui.mode === "hidden" ? pill : panel).getBoundingClientRect(); return { w: r.width || W.compact, h: r.height || 100 }; }
  function clampPos(x, y) {
    const s = size(), m = 8;
    return { x: Math.min(Math.max(m, innerWidth - s.w - m), Math.max(m, x)), y: Math.min(Math.max(m, innerHeight - s.h - m), Math.max(m, y)) };
  }
  // đặt vị trí thật lên phần tử (luôn nằm gọn trong cửa sổ, kể cả khi cửa sổ thu nhỏ)
  function apply() {
    const el = SF.ui.mode === "hidden" ? pill : panel;
    const s = size();
    const p = pos ? clampPos(pos.x, pos.y) : { x: Math.max(8, innerWidth - s.w - 16), y: 16 };
    el.style.left = Math.round(p.x) + "px"; el.style.top = Math.round(p.y) + "px";
  }
  function resetPos() { pos = null; SF.setUi({ pos: null }, { emit: false }); apply(); }

  // ---------- chế độ + tab ----------
  function setMode(mode) {
    if (!["compact", "expanded", "hidden"].includes(mode)) return;
    const cur = SF.ui.mode;
    const patch = { mode };
    if (cur !== "hidden" && mode === "hidden") patch.prev = cur;
    SF.setUi(patch);
  }
  function toggleMode() { setMode(SF.ui.mode === "expanded" ? "compact" : "expanded"); }
  function setTab(id) { if (["overview", "filters", "profile"].includes(id)) SF.setUi({ tab: id }); }
  function applyUi() {
    if (!mounted) return;
    const mode = SF.ui.mode, tab = SF.ui.tab;
    panel.hidden = mode === "hidden";
    pill.hidden = mode !== "hidden";
    host.dataset.mode = mode;
    panel.dataset.mode = mode === "hidden" ? SF.ui.prev || "compact" : mode;
    panel.dataset.tab = tab;
    panel.style.setProperty("--w", `${W[mode === "expanded" ? "expanded" : "compact"]}px`);
    panel.querySelector(".view-compact").hidden = mode !== "compact";
    panel.querySelector(".view-expanded").hidden = mode !== "expanded";
    sfClear(refs.modeBtn);
    refs.modeBtn.appendChild(sfIcon(mode === "expanded" ? "collapse" : "expand", 14));
    sfSetAttr(refs.modeBtn, "title", mode === "expanded" ? "Thu gọn (vẫn giữ bảng điều khiển nhỏ)" : "Mở rộng");
    sfSetAttr(refs.modeBtn, "aria-label", mode === "expanded" ? "Thu gọn bảng" : "Mở rộng bảng");
    for (const [id, b] of Object.entries(refs.tabBtns)) { const on = id === tab; sfSetAttr(b, "aria-selected", String(on)); sfSetAttr(b, "tabindex", on ? "0" : "-1"); refs.panels[id].hidden = !on; }
    apply();
    if (mode !== "hidden") { syncAll(); if (mode === "expanded" && tab === "profile") widgets.profile.onShow && widgets.profile.onShow(); }
    requestAnimationFrame(apply); // sau khi trình duyệt dàn lại: kích thước mới → kẹp lại vị trí
  }

  // ---------- đồng bộ dữ liệu → giao diện (gom lại, mỗi khung hình một lần) ----------
  function syncAll() {
    if (!mounted) return;
    vc.ok = false;
    const mode = SF.ui.mode;
    if (mode === "hidden") { syncHead(); return; }
    syncHead();
    if (mode === "compact") widgets.compact.forEach((w) => w.sync());
    else {
      if (SF.ui.tab === "overview") widgets.overview.forEach((w) => w.sync());
      else if (SF.ui.tab === "filters") widgets.filters.sync();
      else widgets.profile.sync();
    }
  }
  function syncHead() {
    const [c, t] = STATE_DOT();
    if (refs.dot.dataset.s !== c) refs.dot.dataset.s = c;
    if (pill.lastChild.dataset.s !== c) pill.lastChild.dataset.s = c;
    sfSetText(refs.stText, t);
  }
  function schedule() {
    if (!mounted || rafId) return;
    rafId = requestAnimationFrame(() => { rafId = 0; syncAll(); });
  }

  // ---------- khởi tạo ----------
  function mount() {
    if (mounted) return;
    host = document.createElement("div");
    host.id = "sf-host";
    // host không chiếm chỗ, không chặn chuột ngoài bảng; kiểu dáng đặt qua CSSOM (không bị CSP chặn)
    for (const [k, v] of [["all", "initial"], ["position", "fixed"], ["left", "0"], ["top", "0"], ["width", "0"], ["height", "0"], ["overflow", "visible"], ["pointer-events", "none"], ["z-index", "2147483000"], ["display", "block"]]) host.style.setProperty(k, v, "important");
    root = host.attachShadow({ mode: "open" });
    try { const sheet = new CSSStyleSheet(); sheet.replaceSync(SF_CSS); root.adoptedStyleSheets = [sheet]; }
    catch (_) { root.appendChild(sfH("style", { text: SF_CSS })); }
    build();
    // phím gõ trong bảng không được lọt ra Tinder (phím ← → của Tinder sẽ quẹt!)
    for (const t of ["keydown", "keyup", "keypress"]) host.addEventListener(t, (e) => e.stopPropagation());
    document.documentElement.appendChild(host);
    mounted = true;
    pos = SF.ui.pos ? { x: SF.ui.pos.x, y: SF.ui.pos.y } : null;
    applyUi();
    window.addEventListener("resize", apply);
    ro = new ResizeObserver(() => apply());
    ro.observe(panel);
    // Tinder là ứng dụng một trang: nếu có gì gỡ bảng khỏi trang thì gắn lại
    mo = new MutationObserver(() => { if (!host.isConnected) document.documentElement.appendChild(host); });
    mo.observe(document.documentElement, { childList: true });
    for (const t of ["settings", "presets", "status", "profile", "stats", "log", "license", "cloud", "run"]) SF.on(t, schedule);
    SF.on("ui", applyUi);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) syncAll(); });
    liveTimer = setInterval(() => { if (!document.hidden && SF.ui.mode !== "hidden") syncAll(); }, 700);
  }
  function unmount() {
    if (!mounted) return;
    clearInterval(liveTimer); if (ro) ro.disconnect(); if (mo) mo.disconnect();
    window.removeEventListener("resize", apply);
    host.remove(); mounted = false;
  }
  // bấm biểu tượng extension / Alt+Shift+S: hiện bảng
  function reveal() { if (SF.ui.mode === "hidden") setMode(SF.ui.prev || "compact"); }

  return { mount, unmount, reveal, setMode, setTab, toggleMode, resetPos, syncAll, schedule, get host() { return host; }, get root() { return root; }, get mounted() { return mounted; } };
})();
