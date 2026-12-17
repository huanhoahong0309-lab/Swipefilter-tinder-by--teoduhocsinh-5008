// SwipeFilter 7 – TAB "BỘ LỌC" › PRESET: chọn / tạo / đổi tên / sao chép / xoá / đặt mặc định, nhập – xuất JSON (có kiểm tra chặt),
// preset mẫu từ máy chủ (luôn tạo BẢN SAO, không ghi đè preset của bạn) và đồng bộ cloud TUỲ CHỌN (chỉ khi bạn bấm, chỉ thêm, không xoá / ghi đè).
// Local trước: mọi preset nằm trong chrome.storage.local; không có gì được gửi đi nếu bạn không bấm nút cloud.
"use strict";

function sfBuildPresets(ctx) {
  const root = ctx.root;
  const C = () => SF.cloudApi;
  const isFocus = (el) => root.activeElement === el;
  const setVal = (el, v) => { v = String(v == null ? "" : v); if (el.value !== v && !isFocus(el)) el.value = v; };
  const msg = sfH("div", { class: "hint", role: "status" });
  const say = (t, bad) => { sfSetText(msg, t); sfToggleClass(msg, "err", !!bad); };
  // mọi thao tác kho: áp dụng nốt thay đổi bộ lọc đang chờ rồi mới đổi preset (tránh ghi nhầm sang preset mới)
  const store = (fn) => { sfFlushEdits(); const r = SF.storeOp(fn); if (!r.ok) say(r.error || "Không thực hiện được.", true); return r; };
  const slug = (s) => sfNorm(s).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "preset";

  // ---------- preset đang dùng ----------
  const selActive = sfSelect({ label: "Preset đang dùng", options: [], value: "", onChange: (id) => { const r = store((s) => sfStoreSwitch(s, id)); if (r.ok) say(`Đã chuyển sang “${SF.activeItem().name}”. Bộ lọc mới có hiệu lực từ hồ sơ kế tiếp.`); } });
  let selSig = "";
  const nameIn = sfH("input", { type: "text", class: "txt", maxlength: String(SF_MAX.name), "aria-label": "Tên preset", dataset: { fk: "preset.name" } });
  const descIn = sfH("textarea", { class: "txt area", rows: "2", maxlength: String(SF_MAX.desc), "aria-label": "Mô tả preset", placeholder: "Mô tả ngắn (không bắt buộc)", dataset: { fk: "preset.desc" } });
  const commitName = () => { const it = SF.activeItem(); if (nameIn.value.trim() === it.name) return; const r = store((s) => sfStoreRename(s, it.id, nameIn.value, undefined)); if (r.ok) say("Đã đổi tên preset."); else nameIn.value = it.name; };
  const commitDesc = () => { const it = SF.activeItem(); if (descIn.value.trim() === it.description) return; const r = store((s) => sfStoreRename(s, it.id, it.name, descIn.value)); if (r.ok) say("Đã lưu mô tả."); };
  nameIn.addEventListener("change", commitName);
  nameIn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); nameIn.blur(); } });
  descIn.addEventListener("change", commitDesc);
  const origin = sfH("span", { class: "badge none" });
  const starBtn = sfBtn({ text: "Đặt làm mặc định", icon: "check", kind: "soft", small: true, title: "Preset mặc định được dùng khi mở Tinder lần đầu trên máy mới", onClick: () => { const it = SF.activeItem(); const r = store((s) => sfStoreSetDefault(s, it.id)); if (r.ok) say(`“${it.name}” là preset mặc định.`); } });
  const copyBtn = sfBtn({ text: "Sao chép", icon: "copy", kind: "soft", small: true, onClick: () => {
    const it = SF.activeItem();
    const r = store((s) => sfStoreCopy(s, it.id));
    if (r.ok) { store((s) => sfStoreSwitch(s, r.id)); say("Đã tạo bản sao và chuyển sang bản sao đó – bạn có thể sửa thoải mái."); }
  } });
  const delBtn = sfConfirmBtn({ text: "Xoá", confirmText: "Bấm lại để xoá", icon: "trash", kind: "danger", small: true, onConfirm: () => {
    const it = SF.activeItem();
    const r = store((s) => sfStoreDelete(s, it.id));
    if (r.ok) say(`Đã xoá “${it.name}”.`);
  } });

  // ---------- xuất JSON ----------
  let exportOpen = false;
  const expText = sfH("textarea", { class: "txt area mono", rows: "6", readOnly: true, "aria-label": "Nội dung JSON của preset" });
  function download(name, text) {
    try {
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const a = sfH("a", { href: url, download: name });
      root.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      say(`Đã tải “${name}”.`);
    } catch (_) { say("Không tải được tệp – hãy dùng nút Sao chép rồi dán vào tệp .json.", true); }
  }
  const expBox = sfH("div", { class: "pr-box", hidden: true }, expText,
    sfH("div", { class: "tool-row" },
      sfBtn({ text: "Sao chép JSON", icon: "copy", kind: "soft", small: true, onClick: async () => say((await ctx.copyText(expText.value)) ? "Đã sao chép JSON." : "Không sao chép được – bôi đen rồi nhấn Ctrl+C.", false) }),
      sfBtn({ text: "Tải tệp .json", icon: "download", kind: "soft", small: true, onClick: () => download(`swipefilter-${slug(SF.activeItem().name)}.json`, expText.value) })));
  const expBtn = sfBtn({ text: "Xuất JSON", icon: "upload", kind: "soft", small: true, onClick: () => { exportOpen = !exportOpen; sync(); } });

  const activeCard = sfH("div", { class: "pr-card" },
    sfField("Preset đang dùng", selActive), sfField("Tên", nameIn), sfField("Mô tả", descIn),
    sfH("div", { class: "pr-meta" }, origin, sfH("span", { class: "hint", text: "Sửa bộ lọc ở các khu vực khác sẽ lưu thẳng vào preset này." })),
    sfH("div", { class: "tool-row" }, starBtn, copyBtn, expBtn, delBtn), expBox);

  // ---------- tạo mới / nhập ----------
  const tplSel = sfSelect({ label: "Tạo từ mẫu", options: [{ id: "", label: "Tạo từ mẫu có sẵn…" }].concat(SF_TEMPLATES.map((t) => ({ id: t.id, label: t.name }))), value: "", onChange: (id) => {
    const t = SF_TEMPLATES.find((x) => x.id === id);
    tplSel.set("");
    if (!t) return;
    const r = store((s) => sfStoreCreate(s, { name: t.name, description: t.description, data: t.data, origin: "template" }));
    if (r.ok) { store((s) => sfStoreSwitch(s, r.id)); say(`Đã tạo “${t.name}” từ mẫu và chuyển sang preset đó.`); }
  } });
  const blankBtn = sfBtn({ text: "Preset trống", icon: "plus", kind: "soft", small: true, title: "Tất cả bộ lọc đang tắt; kết quả mặc định = Skip (chờ bạn)", onClick: () => {
    const r = store((s) => sfStoreCreate(s, { name: "Preset mới", description: "", data: sfDefaultConfig(), origin: "local" }));
    if (r.ok) { store((s) => sfStoreSwitch(s, r.id)); say("Đã tạo preset trống và chuyển sang preset đó."); }
  } });
  let importOpen = false;
  const impText = sfH("textarea", { class: "txt area mono", rows: "6", placeholder: "Dán nội dung JSON của preset vào đây…", "aria-label": "Dán JSON preset", spellcheck: "false" });
  const impProblems = sfH("ul", { class: "problems", role: "alert", hidden: true });
  const fileIn = sfH("input", { type: "file", accept: ".json,application/json", class: "file-in", "aria-label": "Chọn tệp preset .json" });
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files && fileIn.files[0];
    if (!f) return;
    if (f.size > 80 * 1024) { say("Tệp quá lớn – preset tối đa 32 KB.", true); fileIn.value = ""; return; }
    try { impText.value = await f.text(); say(`Đã đọc “${f.name}”. Kiểm tra rồi bấm Nhập.`); } catch (_) { say("Không đọc được tệp.", true); }
    fileIn.value = "";
  });
  const impBtn = sfBtn({ text: "Nhập preset", icon: "download", kind: "primary", small: true, onClick: () => {
    sfClear(impProblems); impProblems.hidden = true;
    const r = store((s) => sfStoreImport(s, impText.value));
    if (r.ok) { store((s) => sfStoreSwitch(s, r.id)); impText.value = ""; importOpen = false; say("Đã nhập preset (đã kiểm tra hợp lệ) và chuyển sang preset đó."); sync(); return; }
    if (r.problems) { for (const p of r.problems.slice(0, 6)) impProblems.appendChild(sfH("li", { text: p })); impProblems.hidden = false; }
  } });
  const impBox = sfH("div", { class: "pr-box", hidden: true }, impText, sfH("div", { class: "tool-row" }, sfH("label", { class: "btn soft sm file-lbl" }, sfIcon("upload", 14), sfH("span", { text: "Chọn tệp .json" }), fileIn), impBtn), impProblems);
  const impToggle = sfBtn({ text: "Nhập JSON", icon: "download", kind: "soft", small: true, onClick: () => { importOpen = !importOpen; sync(); } });
  const createCard = sfH("div", { class: "pr-card" }, sfH("div", { class: "sec-h" }, sfH("b", { text: "Tạo preset mới" })), sfH("div", { class: "tool-row" }, blankBtn, impToggle), tplSel.el, impBox);

  // ---------- danh sách preset ----------
  const listBox = sfH("div", { class: "pr-list", role: "list" });
  let listSig = "";
  function drawList() {
    const st = SF.store, sig = JSON.stringify([st.activeId, st.defaultId, st.items.map((x) => [x.id, x.name, x.origin])]);
    if (sig === listSig) return;
    listSig = sig;
    sfClear(listBox);
    for (const it of st.items) {
      const on = it.id === st.activeId;
      listBox.appendChild(sfH("div", { class: `pr-row${on ? " on" : ""}`, role: "listitem" },
        sfH("span", { class: "pr-dot", "aria-hidden": "true" }), sfH("div", { class: "pr-t" }, sfH("b", { text: it.name }), sfH("span", { text: `${SF_ORIGIN_LABEL[it.origin] || "Của tôi"}${it.id === st.defaultId ? " · ★ mặc định" : ""}` })),
        on ? sfH("span", { class: "badge ok", text: "Đang dùng" }) : sfBtn({ text: "Dùng", kind: "soft", small: true, title: `Chuyển sang “${it.name}”`, onClick: () => { const r = store((s) => sfStoreSwitch(s, it.id)); if (r.ok) say(`Đã chuyển sang “${it.name}”.`); } })));
    }
  }

  // ---------- preset mẫu từ máy chủ ----------
  const cloudMsg = sfH("div", { class: "hint", role: "status" });
  const cloudBox = sfH("div", { class: "pr-list", role: "list" });
  let busy = false;
  const loadBtn = sfBtn({ text: "Tải danh sách", icon: "refresh", kind: "soft", small: true, onClick: async () => { if (busy) return; busy = true; sync(); const r = await C().loadCloudPresets(); busy = false; if (r && r.ok === false && r.code === "license") say(r.message, true); sync(); } });
  let cloudSig = "";
  function drawCloud() {
    const sig = JSON.stringify([SF.license.ok, SF.cloud.loading, SF.cloud.error, SF.cloud.at, SF.store.items.map((x) => `${x.cloudId || ""}:${x.cloudVersion || 0}`)]);
    if (sig === cloudSig) return;
    cloudSig = sig;
    const list = SF.license.ok && C() ? C().cloudStatus() : [];
    sfClear(cloudBox);
    sfSetText(cloudMsg, !SF.license.ok ? "Cần kích hoạt key để xem preset mẫu từ máy chủ." : SF.cloud.loading ? "Đang tải…" : SF.cloud.error ? SF.cloud.error : SF.cloud.at ? `Cập nhật ${sfFmtAgo(SF.cloud.at, SF.clock())}. “Dùng” luôn tạo một BẢN SAO – preset của bạn không bị ghi đè.` : "Bấm “Tải danh sách” để xem preset mẫu do quản trị viên chia sẻ.");
    sfToggleClass(cloudMsg, "err", !!SF.cloud.error);
    if (SF.license.ok && SF.cloud.at && !list.length && !SF.cloud.error) cloudBox.appendChild(sfH("div", { class: "empty", text: "Máy chủ chưa chia sẻ preset nào cho gói của bạn." }));
    for (const x of list) {
      const c = x.cloud;
      const state = !x.valid ? "Không hợp lệ – không dùng được" : x.sameVersion ? "Đã có bản sao của phiên bản này" : x.hasNewer ? `Có phiên bản mới (bạn đang có v${x.copy.cloudVersion})` : "Chưa có bản sao";
      const label = x.sameVersion ? "Dùng bản đã có" : x.hasNewer ? "Tạo bản sao mới" : "Dùng (tạo bản sao)";
      cloudBox.appendChild(sfH("div", { class: "pr-row cloud", role: "listitem" },
        sfH("div", { class: "pr-t" }, sfH("b", { text: `${c.name || "Preset"} · v${c.version}` }), sfH("span", { text: sfClip(c.description || "", 140) }), sfH("span", { class: x.valid ? "st" : "st err", text: `${state}${c.defaultForPlan ? " · gợi ý cho gói của bạn" : ""}` })),
        sfBtn({ text: label, kind: "soft", small: true, disabled: !x.valid, onClick: () => {
          const r = C().useCloudPreset(c.id, { activate: true });
          say(r.ok ? (r.existed ? "Đã chuyển sang bản sao có sẵn." : `Đã tạo bản sao “${SF.activeItem().name}” từ máy chủ – preset của bạn không bị ghi đè.`) : r.error, !r.ok);
        } })));
    }
  }

  // ---------- đồng bộ cloud tuỳ chọn ----------
  const syncMsg = sfH("div", { class: "hint", role: "status" });
  let syncNote = null; // kết quả lần đồng bộ vừa xong – giữ trên màn hình cho tới lần bấm kế tiếp
  const syncBtns = [
    sfBtn({ text: "Tải về", icon: "download", kind: "soft", small: true, title: "Gộp preset từ cloud vào máy này (chỉ thêm, không ghi đè)", onClick: () => runSync("pull") }),
    sfBtn({ text: "Đẩy lên", icon: "upload", kind: "soft", small: true, title: "Ghi đè bản sao lưu cloud của bạn bằng các preset trên máy này", onClick: () => runSync("push") }),
    sfBtn({ text: "Đồng bộ", icon: "refresh", kind: "primary", small: true, title: "Tải về (gộp) rồi đẩy lên", onClick: () => runSync("both") })
  ];
  async function runSync(mode) {
    if (busy || !C()) return;
    sfFlushEdits();
    busy = true; syncNote = null; sfSetText(syncMsg, "Đang đồng bộ…"); sync();
    let r;
    try { r = await (mode === "pull" ? C().syncPull() : mode === "push" ? C().syncPush() : C().syncNow()); } catch (e) { r = { ok: false, message: "Không đồng bộ được." }; }
    busy = false;
    const pulled = r.pulled || r;
    if (r.ok) {
      const parts = [];
      if (mode !== "push") parts.push(pulled.empty ? "cloud chưa có dữ liệu" : `đã gộp: thêm ${pulled.added || 0}, bản sao ${pulled.copies || 0}, trùng ${pulled.same || 0}, bỏ qua ${pulled.skipped || 0}`);
      if (mode !== "pull") parts.push(`đã đẩy lên cloud (phiên bản ${r.version})`);
      syncNote = { t: "Xong: " + parts.join("; ") + ".", bad: false };
    } else syncNote = { t: r.message || "Không đồng bộ được.", bad: true };
    sync();
  }
  const syncCard = sfH("div", { class: "pr-card" },
    sfH("div", { class: "sec-h" }, sfH("b", { text: "Đồng bộ cloud (tuỳ chọn)" })),
    sfH("div", { class: "note sm", text: "Mặc định mọi preset chỉ nằm trên máy này. Đồng bộ chỉ chạy khi bạn bấm; “Tải về” chỉ THÊM preset còn thiếu và không ghi đè hay xoá preset nào của bạn." }),
    sfH("div", { class: "tool-row" }, ...syncBtns), syncMsg);

  const el = sfH("div", { class: "sub-view", dataset: { sub: "presets" } },
    msg, activeCard, sfH("div", { class: "sec-h" }, sfH("b", { text: "Tất cả preset" })), listBox, createCard,
    sfH("div", { class: "sec-h" }, sfH("b", { text: "Preset mẫu từ máy chủ" }), sfH("span", { class: "sec-act" }, loadBtn)), cloudMsg, cloudBox, syncCard);

  function sync() {
    if (!SF.store) return;
    const it = SF.activeItem(), st = SF.store;
    const ssig = JSON.stringify([st.defaultId, st.items.map((x) => [x.id, x.name])]);
    if (ssig !== selSig) { selSig = ssig; selActive.el.replaceChildren(...st.items.map((x) => sfH("option", { value: x.id, text: x.name + (x.id === st.defaultId ? " ★" : "") }))); }
    if (selActive.el.value !== st.activeId) selActive.el.value = st.activeId;
    setVal(nameIn, it.name); setVal(descIn, it.description || "");
    sfSetText(origin, `${SF_ORIGIN_LABEL[it.origin] || "Của tôi"}${it.cloudId ? ` · bản cloud v${it.cloudVersion}` : ""}${it.id === st.defaultId ? " · ★ mặc định" : ""}`);
    starBtn.disabled = it.id === st.defaultId;
    delBtn.disabled = st.items.length <= 1;
    sfSetAttr(delBtn, "title", st.items.length <= 1 ? "Phải còn ít nhất một preset" : `Xoá “${it.name}”`);
    sfSetHidden(expBox, !exportOpen); sfSetHidden(impBox, !importOpen);
    sfSetText(expBtn.querySelector("span"), exportOpen ? "Ẩn JSON" : "Xuất JSON");
    if (exportOpen) { const t = sfStoreExportText(it); if (expText.value !== t) expText.value = t; }
    drawList(); drawCloud();
    const ok = SF.license.ok;
    loadBtn.disabled = busy || !ok;
    syncBtns.forEach((b) => { b.disabled = busy || !ok; });
    if (!busy) {
      sfSetText(syncMsg, syncNote ? syncNote.t : ok ? (SF.cloud.syncAt ? `Lần đồng bộ gần nhất: ${sfFmtAgo(SF.cloud.syncAt, SF.clock())}.` : "Chưa đồng bộ lần nào.") : "Cần kích hoạt key để đồng bộ.");
      sfToggleClass(syncMsg, "err", !!(syncNote && syncNote.bad));
    }
  }
  return { el, sync };
}
