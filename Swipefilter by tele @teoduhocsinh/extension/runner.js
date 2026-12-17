// SwipeFilter 7 – RUNNER: vòng tự quẹt có trạng thái.
//   idle (dừng) · running (đang quẹt) · paused (bạn bấm Tạm dừng) · waiting (Smart Pause: máy tự dừng và chờ bạn)
// Smart Pause khi: hồ sơ cho kết quả Skip, Tinder đòi xác minh (CAPTCHA – extension KHÔNG xử lý), mất mạng, lỗi liên tiếp, không tìm thấy nút / thẻ.
// Chống quẹt trùng: mỗi lần chỉ một thao tác, mỗi hồ sơ chỉ được bấm một lần, chỉ MỘT tab chạy tự quẹt.
// Viết dưới dạng factory nhận "driver" để kiểm thử trong Node bằng trình điều khiển giả (xem extension-tests/runner.test.mjs).
"use strict";

function sfCreateRunner(d) {
  const driver = d.driver;
  const sleep = d.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = d.now || (() => Date.now());
  const rand = d.rand || Math.random;
  const online = d.online || (() => (typeof navigator === "undefined" ? true : navigator.onLine !== false));
  const bg = d.bg || { enable: async () => ({ ok: false, error: "không hỗ trợ" }), disable: () => {} };
  // claim(): xin quyền "tab duy nhất đang tự quẹt" (true = được); release(): trả lại quyền. Mặc định luôn được (kiểm thử / một tab).
  const claim = d.claim || (async () => true);
  const release = d.release || (async () => {});
  // bộ chờ riêng (thời gian thật) cho việc "chốt" lần bấm cuối khi bạn bấm Dừng – không đụng vào đồng hồ của vòng chạy
  const settleSleep = d.settleSleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const T = Object.assign({ poll: 700, verify: 2000, waitCard: 20000, maxErrStreak: 3, noButtonTries: 3, gap: 15000, beat: 5000, settle: 250, settleTries: 10 }, d.timing || {});

  let token = 0;            // mỗi lần Bắt đầu một mã mới → vòng cũ tự thoát
  let pend = null;          // lần bấm đang chờ Tinder chuyển thẻ
  let decision = null;      // quyết định đã có nhưng chưa bấm được (ví dụ chưa thấy nút)
  let nextAt = 0, waitStart = 0, errStreak = 0, lastTick = 0, lastBeat = 0;
  const acted = new Map();  // id hồ sơ → thời điểm đã bấm (chống bấm trùng)

  const randDelay = () => {
    const B = SF.cfg.behavior;
    const lo = Math.max(SF_SAFE_MIN_DELAY, Number(B.delayMin) || SF_SAFE_MIN_DELAY);
    const hi = Math.max(lo, Number(B.delayMax) || lo);
    return 1000 * (lo + rand() * (hi - lo));
  };
  const word = { like: "❤ Like", nope: "✕ Nope" };
  const OTHER_TAB = "SwipeFilter đang tự quẹt ở một tab Tinder khác – hãy dừng ở tab đó trước.";
  const safeClaim = async () => { try { return !!(await claim()); } catch (_) { return true; } }; // không đọc được kho lưu trữ → coi như chỉ có một tab
  function setRun(state, reason, waiting, detail) {
    SF.run = { state, reason: reason || "", detail: detail || "", since: now(), waiting: waiting || null };
    SF.saveSoon(SF_KEYS.run, 0);
    SF.emit("run");
    SF.emit("status");
  }
  const status = (t) => SF.setStatus(t);

  // ---------- chạy nền (giữ nguyên cơ chế bản 6: tabCapture + offscreen) ----------
  async function enableBg(my) {
    let r;
    try { r = await bg.enable(); } catch (e) { r = { ok: false, error: e && e.message }; }
    if (my !== token || SF.run.state === "idle") { if (r && r.ok) bg.disable(); return; }
    SF.bg = { active: !!(r && r.ok), note: r && r.ok ? "" : (r && r.note) || (r && r.error) || "" };
    SF.emit("status");
  }
  function disableBg() {
    if (SF.bg.active) bg.disable();
    SF.bg = { active: false, note: "" };
    SF.emit("status");
  }

  // ---------- điều khiển ----------
  async function start(opt) {
    opt = opt || {};
    if (SF.run.state !== "idle") return { ok: false, error: "busy" };
    if (!SF.license.ok) { SF.emit("license"); return { ok: false, error: "license" }; }
    if (!(await safeClaim())) { status(OTHER_TAB); return { ok: false, error: "other_tab" }; }
    if (SF.run.state !== "idle") return { ok: false, error: "busy" };
    const my = ++token;
    SF.session = opt.restore ? Object.assign(sfNewSession(opt.restore.startedAt), sfCleanSession(opt.restore)) : sfNewSession(now());
    SF.recovery = null;
    pend = null; decision = null; errStreak = 0; waitStart = 0; acted.clear();
    nextAt = now() + 1000;
    lastTick = lastBeat = now();
    setRun("running", "");
    status("Đang tự quẹt…");
    if (SF.cfg.behavior.background) enableBg(my);
    loop(my);
    return { ok: true };
  }
  function stop(reason, code) {
    if (SF.run.state === "idle" && !reason) return;
    token++;
    const lost = pend;
    pend = null; decision = null;
    if (code === "limit") SF.countReason("limit");
    setRun("idle", "");
    disableBg();
    status(reason || "Đã dừng");
    try { Promise.resolve(release()).catch(() => {}); } catch (_) {}
    SF.flush();
    if (lost) settleLater(lost);
  }
  // Bạn bấm Dừng ngay sau khi máy (hoặc bạn, từ bảng) vừa bấm ❤ / ✕: nút đã được bấm trên Tinder nhưng thẻ chưa kịp đổi, nên chưa được đếm.
  // Theo dõi thêm vài giây (không thay đổi trạng thái đã dừng): thẻ đổi → đếm đúng một lần; thẻ không đổi → không đếm (không có bằng chứng quẹt thành công).
  function settleLater(pe) {
    (async () => {
      for (let i = 0; i < T.settleTries; i++) {
        await settleSleep(T.settle);
        const top = driver.topCard();
        if (top && top.top && top.top.id === pe.p.id) continue;
        driver.confirm(pe, !!top);
        if (pe.manual) SF.countAction(pe.kind); else SF.countDecision(pe.kind, pe.v && pe.v.code);
        return;
      }
    })().catch(() => {});
  }
  function pause() {
    if (SF.run.state !== "running") return { ok: false };
    setRun("paused", "user");
    status("Đã tạm dừng – nhấn Tiếp tục để quẹt tiếp");
    return { ok: true };
  }
  // Smart Pause: máy tự dừng và chờ bạn
  function smartPause(reason, message, errCode, waiting) {
    if (errCode) SF.pushError(errCode, message);
    setRun("waiting", reason, waiting, message);
    status("⏸ " + message);
  }
  async function resume() {
    const st = SF.run.state;
    if (st !== "paused" && st !== "waiting") return { ok: false, error: "not_waiting" };
    if (st === "waiting") {
      const r = SF.run.reason, w = SF.run.waiting;
      if (r === "skip" && w) {
        const top = driver.topCard();
        if (top && top.top && top.top.id === w.id) { status("Hồ sơ này vẫn đang hiện: hãy quẹt tay (hoặc bấm ❤ / ✕ ở bảng) rồi nhấn Tiếp tục."); return { ok: false, error: "card_unchanged" }; }
      }
      if (r === "challenge" && driver.challenge()) { status("Tinder vẫn đang yêu cầu xác minh – hãy tự hoàn thành rồi nhấn Tiếp tục."); return { ok: false, error: "challenge" }; }
      if (r === "network" && !online()) { status("Vẫn chưa có mạng."); return { ok: false, error: "offline" }; }
    }
    const since = SF.run.since;
    if (!(await safeClaim())) { status(OTHER_TAB); return { ok: false, error: "other_tab" }; }
    if (SF.run.since !== since || (SF.run.state !== "paused" && SF.run.state !== "waiting")) return { ok: false, error: "changed" }; // trong lúc chờ đã có thay đổi (đã dừng / đã chạy lại)
    errStreak = 0; waitStart = 0;
    setRun("running", "");
    nextAt = now() + (st === "paused" ? 800 : 1000);
    lastBeat = now();
    status("Đang tự quẹt…");
    return { ok: true };
  }
  // Bấm ❤ / ✕ thay bạn cho hồ sơ đang chờ quyết định (chỉ khi đang Smart Pause vì Skip)
  function manual(kind) {
    const w = SF.run.waiting;
    if (SF.run.state !== "waiting" || SF.run.reason !== "skip" || !w) return { ok: false, error: "not_waiting" };
    if (pend) return { ok: false, error: "dup" };
    const p = SF.queue.find((x) => x.id === w.id);
    if (!p) return { ok: false, error: "no_profile" };
    const pe = driver.act(kind, p);
    if (!pe) { SF.pushError("no_button", `Không tìm thấy nút ${word[kind]}`, "bấm tay từ bảng"); status(`Không tìm thấy nút ${word[kind]} trên Tinder`); return { ok: false, error: "no_button" }; }
    acted.set(p.id, now());
    pe.v = { code: "manual" }; pe.manual = true;
    pend = pe;
    status(`${word[kind]} ${p.name} (bạn bấm từ bảng)`);
    return { ok: true };
  }

  // ---------- vòng lặp ----------
  async function loop(my) {
    while (my === token && SF.run.state !== "idle") {
      await sleep(T.poll);
      if (my !== token) break;
      try { await tick(my); }
      catch (e) { SF.pushError("other", "Lỗi không lường trước: " + String((e && e.message) || e).slice(0, 120), String((e && e.stack) || "").slice(0, 200)); if (++errStreak >= T.maxErrStreak && SF.run.state === "running") smartPause("errors", "Có lỗi liên tiếp – đã tạm dừng. Mở mục Nhật ký / Lỗi để xem.", null); }
    }
  }
  async function tick(my) {
    const t = now();
    const gap = t - lastTick;
    lastTick = t;
    if (gap > T.gap) { SF.pushError("paused", `Trình duyệt đã tạm dừng tab khoảng ${Math.round(gap / 1000)} giây`, "tab ở nền bị Chrome làm chậm"); nextAt = Math.max(nextAt, t + 1500); }
    if (t - lastBeat > T.beat) {
      lastBeat = t; SF.saveSoon(SF_KEYS.run, 0);
      // nhịp tim: vẫn là tab duy nhất đang tự quẹt? (hai tab cùng quẹt sẽ bấm trùng)
      if (SF.run.state === "running") safeClaim().then((ok) => { if (!ok && my === token && SF.run.state === "running") smartPause("other_tab", "Một tab Tinder khác vừa bắt đầu tự quẹt – tab này tạm dừng để không quẹt trùng.", "dup"); });
    }
    if (!SF.license.ok) { stop(SF.license.code === "update_required" ? "Cần cập nhật SwipeFilter để tiếp tục – xem thông báo ở bảng điều khiển" : "Key không còn hiệu lực"); return; }
    const st = SF.run.state;

    // 1) kiểm tra lần bấm gần nhất (kể cả khi đang tạm dừng, để đếm đúng)
    if (pend && verifyPend(st)) return;
    if (st === "paused") return;

    // 2) tình huống bất thường
    if (driver.outOfLikes()) { stop("Tinder báo đã hết lượt thích", "limit"); return; }
    const ch = driver.challenge();
    if (ch) { if (!(st === "waiting" && SF.run.reason === "challenge")) smartPause("challenge", "Tinder đang yêu cầu xác minh (CAPTCHA…). Hãy tự hoàn thành, extension không xử lý việc này – xong thì nhấn Tiếp tục.", "captcha"); return; }
    if (!online()) { if (!(st === "waiting" && SF.run.reason === "network")) smartPause("network", "Mất kết nối mạng – đã tạm dừng.", "network"); return; }

    if (st === "waiting") { autoResumeCheck(my); return; }

    // 3) hộp thoại của Tinder (Match, mời mua Gold…)
    const dlg = driver.blockingDialog();
    if (dlg) {
      if (driver.dialogAttempt(dlg) <= 2) { driver.dismissDialog(dlg); status("Đã đóng hộp thoại của Tinder"); return; }
      driver.ignoreDialog(dlg); // đóng không được → bỏ qua, quẹt tiếp
    }
    if (t < nextAt) return;

    // 4) giới hạn quẹt
    const lim = sfLimitCheck(SF.cfg, SF.session, SF.day);
    if (lim.hit) { stop(lim.message, "limit"); return; }

    // 5) quyết định hồ sơ trên cùng
    if (!decision) {
      const p = driver.currentProfile();
      if (!p) { waitForCard(t); return; }
      waitStart = 0;
      if (acted.has(p.id)) { SF.pushError("dup", "Hồ sơ này đã được bấm rồi – bỏ qua để tránh quẹt trùng", p.id); SF.decided.add(p.id); return; }
      const v = driver.evaluate(p);
      SF.decided.add(p.id);
      SF.lastShown = { p, v };
      nextAt = t + randDelay();
      if (v.action === "skip") { enterSkip(p, v); return; }
      decision = { p, v, kind: v.action, tries: 0 };
    }

    // 6) bấm
    const { p, v, kind } = decision;
    const pe = driver.act(kind, p);
    if (!pe) {
      decision.tries++;
      SF.pushError("no_button", `Không tìm thấy nút ${word[kind]}`, `lần ${decision.tries}`);
      if (decision.tries >= T.noButtonTries) {
        SF.decided.delete(p.id); decision = null;
        smartPause("no_button", `Không tìm thấy nút ${word[kind]} trên Tinder. Mở Nhật ký → “Sao chép chẩn đoán” và gửi cho người hỗ trợ, rồi nhấn Tiếp tục.`, null);
      } else nextAt = t + 1500;
      return;
    }
    acted.set(p.id, t);
    pe.v = v; pe.manual = false;
    pend = pe; decision = null;
    status(`${word[kind]} ${p.name} (${pe.how})`);
    logDecision(p, v, kind);
  }
  function waitForCard(t) {
    if (!waitStart) waitStart = t;
    const pending = driver.pendingList().length;
    const chat = !!driver.chatMatchId();
    status(chat ? "Đang ở trang tin nhắn, quay lại trang quẹt để tiếp tục…" : pending ? "Đang chờ thẻ tiếp theo hiện ra…" : "Đang chờ Tinder tải thêm hồ sơ…");
    if (t - waitStart <= T.waitCard) return;
    waitStart = 0;
    if (chat) smartPause("page", "Bạn đang ở trang tin nhắn – quay lại trang quẹt (tinder.com/app/recs) rồi nhấn Tiếp tục.", null);
    else if (pending) smartPause("dom_change", "Thẻ trên màn hình không khớp dữ liệu. Tải lại trang Tinder rồi nhấn Tiếp tục.", "dom_change");
    else smartPause("stale", "Không còn hồ sơ trong hàng đợi. Tải lại trang Tinder để lấy thêm rồi nhấn Tiếp tục.", "stale");
  }
  // trả về true nếu lượt này đã xử lý xong (không làm gì thêm)
  function verifyPend(st) {
    const top = driver.topCard();
    const still = !!(top && top.top && top.top.id === pend.p.id);
    if (still && now() - pend.at < T.verify) return true;
    if (still) {
      if (st === "paused") return true; // đang tạm dừng: không bấm thêm, chỉ chờ
      const how = driver.retry(pend);
      if (how) { status(`Thử lại ${word[pend.kind]} ${pend.p.name} bằng ${how}`); return true; }
      driver.noteFail(pend);
      SF.pushError("timeout", "Đã bấm nhưng Tinder không chuyển thẻ", `${pend.kind} · ${pend.how}`);
      const p = pend.p, manual = pend.manual;
      pend = null;
      if (!manual) { SF.decided.delete(p.id); acted.delete(p.id); errStreak++; } // thả hồ sơ ra để thử lại từ đầu
      nextAt = now() + 1500;
      if (!manual && errStreak >= T.maxErrStreak) smartPause("errors", "Tinder không phản hồi sau nhiều lần bấm – đã tạm dừng. Mở Nhật ký → “Sao chép chẩn đoán” rồi gửi cho người hỗ trợ.", null);
      else status("Tinder không chuyển thẻ – sẽ thử lại hồ sơ này…");
      return true;
    }
    // đã chuyển thẻ (hoặc không kiểm tra được) → tính là xong
    driver.confirm(pend, !!top);
    if (pend.manual) SF.countAction(pend.kind);
    else SF.countDecision(pend.kind, pend.v && pend.v.code);
    errStreak = 0;
    pend = null;
    SF.emit("status");
    return false;
  }
  function enterSkip(p, v) {
    SF.countDecision("skip", v.code);
    logDecision(p, v, "skip");
    smartPause("skip", `Chờ bạn quyết định: ${p.name}${p.age != null ? ", " + p.age : ""} – ${v.title}`, null,
      { id: p.id, name: p.name, age: p.age, title: v.title, reasons: v.reasons, code: v.code, severity: v.severity });
  }
  let autoBusy = false;
  function autoResumeCheck(my) {
    if (!SF.ui.autoResume || autoBusy) return;
    const r = SF.run.reason, w = SF.run.waiting;
    let ok = false;
    if (r === "skip" && w) { const top = driver.topCard(); ok = !!(top && top.top && top.top.id !== w.id); }
    else if (r === "challenge") ok = !driver.challenge();
    else if (r === "network") ok = online();
    if (!ok) return;
    autoBusy = true;
    const since = SF.run.since;
    safeClaim().then((got) => {
      autoBusy = false;
      if (!got || my !== token || SF.run.state !== "waiting" || SF.run.since !== since) return;
      errStreak = 0; setRun("running", ""); nextAt = now() + 1500; lastBeat = now(); status("Đã tự tiếp tục (bạn đã bật “Tự tiếp tục”)");
    });
  }
  function logDecision(p, v, kind) {
    SF.pushLog({
      t: now(), name: p.name, age: p.age, days: p.accountAgeDays, action: kind, code: v.code, source: v.source, severity: v.severity || null,
      title: v.title, reasons: v.reasons, evidence: (v.evidence || []).slice(0, 3).map((e) => ({ label: e.label, text: String(e.text || "").slice(0, 120), rule: e.rule })),
      flag: v.source === "redflag" ? v.title.replace(/^🚩\s*/, "") : "", flags: (v.matchedFlags || []).slice(0, 5).map((f) => ({ name: f.name, severity: f.severity })),
      preset: SF.store ? sfStoreActive(SF.store).name : ""
    });
  }

  return { start, stop, pause, resume, manual, smartPause, state: () => ({ pend, decision, errStreak, acted: acted.size }) };
}
