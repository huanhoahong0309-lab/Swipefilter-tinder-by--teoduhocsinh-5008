// SwipeFilter 7 – GIAO DIỆN (Shadow DOM): chủ đề Burgundy / Dark Wine + Pink Rose.
// CSS được nạp bằng CSSStyleSheet (adoptedStyleSheets) nên không bị CSP của trang chặn và không lẫn với CSS của Tinder.
// Tương phản đã kiểm tra: chữ chính / phụ / mờ trên nền rượu vang ≥ 4.5:1; chữ tối trên nền hồng ≥ 7:1.
"use strict";

const SF_CSS = `
*, *::before, *::after { box-sizing: border-box; }
[hidden] { display: none !important; }
:host { all: initial; }

.panel, .pill, .lb {
  --wine-950: #14060c; --wine-900: #1d0a12; --wine-850: #26101a; --wine-800: #301521; --wine-700: #431c2c; --wine-600: #5a2338;
  --burg: #7a1f3d; --burg-hi: #9b2a50;
  --rose: #ff8fab; --rose-hi: #ffb3c6; --rose-lo: #e5668a; --rose-soft: rgba(255, 143, 171, 0.14);
  --ink: #fdeef3; --ink2: #dcbcc8; --ink3: #b0909d;
  --line: rgba(255, 190, 210, 0.14); --line2: rgba(255, 190, 210, 0.28);
  --like: #52d6a0; --nope: #ff7b86; --skip: #f4c15d; --info: #8ec5ff;
  --shadow: 0 14px 44px rgba(10, 0, 5, 0.6), 0 2px 8px rgba(10, 0, 5, 0.45);
  font: 13px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", sans-serif;
  color: var(--ink);
  letter-spacing: 0;
  text-align: left;
  -webkit-font-smoothing: antialiased;
}
ul, ol, dl, dd, p { margin: 0; padding: 0; }
ul, ol { list-style: none; }
b { font-weight: 700; }
button, input, select, textarea { font: inherit; color: inherit; margin: 0; }
button { cursor: pointer; }
a { color: var(--rose-hi); }
:focus-visible { outline: 2px solid var(--rose-hi); outline-offset: 2px; }
input:focus-visible, select:focus-visible, textarea:focus-visible { outline-offset: 0; }

/* ---------- khung bảng ---------- */
.panel {
  position: fixed; z-index: 2; left: 0; top: 0; pointer-events: auto;
  width: var(--w, 300px); max-width: calc(100vw - 16px); max-height: calc(100vh - 16px);
  display: flex; flex-direction: column; overflow: hidden;
  background: linear-gradient(180deg, var(--wine-850), var(--wine-900));
  border: 1px solid var(--line2); border-radius: 18px; box-shadow: var(--shadow);
}
.panel.dragging { box-shadow: 0 22px 60px rgba(10, 0, 5, 0.7), 0 0 0 1px var(--rose-lo); }
.hd {
  flex: none; display: flex; align-items: center; gap: 9px; padding: 8px 10px 8px 12px; cursor: grab; user-select: none; touch-action: none;
  background: linear-gradient(90deg, rgba(122, 31, 61, 0.6), rgba(122, 31, 61, 0.12)); border-bottom: 1px solid var(--line);
}
.panel.dragging .hd { cursor: grabbing; }
.hd:focus-visible { outline-offset: -3px; }
.logo { flex: none; width: 28px; height: 28px; border-radius: 9px; display: grid; place-items: center; color: #2a0813; background: linear-gradient(135deg, var(--rose-hi), var(--rose-lo)); box-shadow: 0 2px 8px rgba(255, 111, 150, 0.35); }
.hd-t { min-width: 0; display: flex; flex-direction: column; line-height: 1.15; }
.hd-t b { font-size: 14px; letter-spacing: 0.2px; }
.hd-s { display: flex; align-items: center; gap: 6px; color: var(--ink2); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hd-btns { margin-left: auto; display: flex; gap: 2px; flex: none; }
.dot { flex: none; width: 9px; height: 9px; border-radius: 50%; background: #8a6b78; }
.dot[data-s="run"] { background: var(--like); box-shadow: 0 0 0 0 rgba(82, 214, 160, 0.6); animation: sfpulse 1.6s infinite; }
.dot[data-s="wait"] { background: var(--skip); }
.dot[data-s="idle"] { background: #c89aa9; }
.dot[data-s="off"] { background: #6f5560; }
@keyframes sfpulse { 70% { box-shadow: 0 0 0 7px rgba(82, 214, 160, 0); } 100% { box-shadow: 0 0 0 0 rgba(82, 214, 160, 0); } }
.body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 0; scrollbar-width: thin; scrollbar-color: rgba(255, 190, 210, 0.3) transparent; }
.view-compact { padding: 10px; }
.view-expanded > .tabpanel { padding: 10px; }
::-webkit-scrollbar { width: 8px; height: 8px; }
::-webkit-scrollbar-thumb { background: rgba(255, 190, 210, 0.28); border-radius: 8px; }
.pill {
  position: fixed; z-index: 2; left: 0; top: 0; width: 44px; height: 44px; padding: 0; border-radius: 50%; display: grid; place-items: center; pointer-events: auto;
  color: #2a0813; background: linear-gradient(135deg, var(--rose-hi), var(--rose-lo)); border: 2px solid var(--wine-900); box-shadow: var(--shadow);
}
.pill:hover { filter: brightness(1.08); }
.pill .dot { position: absolute; right: 1px; bottom: 1px; width: 12px; height: 12px; border: 2px solid var(--wine-900); }

/* ---------- tab ---------- */
.tabs { position: sticky; top: 0; z-index: 3; display: flex; gap: 4px; padding: 7px 8px; background: var(--wine-850); border-bottom: 1px solid var(--line); }
.tab { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: center; gap: 6px; padding: 7px 4px; border: 0; border-radius: 10px; background: transparent; color: var(--ink3); font-weight: 600; }
.tab:hover { color: var(--ink); background: rgba(255, 255, 255, 0.05); }
.tab[aria-selected="true"] { color: var(--rose-hi); background: var(--rose-soft); box-shadow: inset 0 -2px 0 var(--rose); }
.tab span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* ---------- nút ---------- */
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 34px; padding: 6px 13px; border: 1px solid transparent; border-radius: 10px; background: rgba(255, 255, 255, 0.08); color: var(--ink); font-weight: 600; text-decoration: none; white-space: nowrap; transition: background 0.12s, filter 0.12s; }
.btn:hover { background: rgba(255, 255, 255, 0.14); }
.btn:active { transform: translateY(1px); }
.btn:disabled { opacity: 0.45; cursor: not-allowed; transform: none; }
.btn svg { flex: none; }
.btn.sm { min-height: 28px; padding: 3px 9px; font-size: 12px; border-radius: 8px; }
.btn.full { flex: 1 1 auto; }
.btn.ico { padding: 0; width: 32px; min-width: 32px; }
.btn.ico.sm { width: 28px; min-width: 28px; }
.btn.primary { color: #2a0813; background: linear-gradient(180deg, var(--rose-hi), var(--rose)); box-shadow: 0 1px 0 rgba(255, 255, 255, 0.4) inset, 0 4px 14px rgba(255, 111, 150, 0.25); }
.btn.primary:hover { filter: brightness(1.07); background: linear-gradient(180deg, var(--rose-hi), var(--rose)); }
.btn.soft { color: var(--rose-hi); background: var(--rose-soft); border-color: rgba(255, 143, 171, 0.32); }
.btn.soft:hover { background: rgba(255, 143, 171, 0.24); }
.btn.ghost { background: transparent; color: var(--ink2); }
.btn.ghost:hover { background: rgba(255, 255, 255, 0.08); color: var(--ink); }
.btn.danger { color: #ffb9bf; background: rgba(255, 123, 134, 0.13); border-color: rgba(255, 123, 134, 0.45); }
.btn.danger:hover { background: rgba(255, 123, 134, 0.24); }
.btn.like { color: #a4f2d2; background: rgba(82, 214, 160, 0.15); border-color: rgba(82, 214, 160, 0.5); }
.btn.like:hover { background: rgba(82, 214, 160, 0.26); }
.btn.nope { color: #ffb9bf; background: rgba(255, 123, 134, 0.14); border-color: rgba(255, 123, 134, 0.5); }
.btn.nope:hover { background: rgba(255, 123, 134, 0.26); }
.btn.armed { color: #2a0509; background: var(--nope); border-color: var(--nope); }
.file-lbl { position: relative; cursor: pointer; overflow: hidden; }
.file-in { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; }

/* ---------- công tắc ---------- */
.sw { position: relative; flex: none; width: 40px; height: 24px; padding: 0; border: 1px solid var(--line2); border-radius: 99px; background: rgba(255, 255, 255, 0.1); transition: background 0.15s, border-color 0.15s; }
.sw .knob { position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: #f6dfe7; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.5); transition: transform 0.15s; }
.sw[aria-checked="true"] { background: var(--rose-lo); border-color: var(--rose); }
.sw[aria-checked="true"] .knob { transform: translateX(16px); background: #fff; }
.sw:disabled { opacity: 0.5; cursor: not-allowed; }

/* ---------- ô nhập ---------- */
.sel, .num, .txt, .key-in, .chip-in {
  width: 100%; min-height: 34px; padding: 6px 9px; color: var(--ink); background: rgba(0, 0, 0, 0.3); border: 1px solid var(--line2); border-radius: 9px; color-scheme: dark;
}
.sel option, .sel optgroup { background: #2b1220; color: #fdeef3; }
.sel.sm, .num.sm { min-height: 30px; padding: 4px 7px; font-size: 12px; }
.num { width: 70px; text-align: right; flex: none; }
.num.sm { width: 58px; }
.txt.area { resize: vertical; min-height: 56px; line-height: 1.35; }
.txt.mono { font: 11.5px/1.35 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.sel:focus, .num:focus, .txt:focus, .key-in:focus, .chip-in:focus { border-color: var(--rose); background: rgba(0, 0, 0, 0.4); }
.num.bad { border-color: var(--nope); background: rgba(255, 123, 134, 0.1); }
.key-in { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; letter-spacing: 0.5px; }
input::placeholder, textarea::placeholder { color: #8f6f7c; }
.unit { color: var(--ink3); font-size: 12px; white-space: nowrap; }
.hint { margin-top: 4px; color: var(--ink3); font-size: 11.5px; }
.hint.err, .err { color: #ffb0b7; }
.nsl.off, .dual.off, .chipbox.off { opacity: 0.55; }

/* ---------- thanh trượt (độ đầy --p là tỉ lệ 0–1, đã bù nửa núm kéo) ---------- */
.nsl-row { display: flex; align-items: center; gap: 10px; }
.nsl-in { display: flex; align-items: center; gap: 5px; flex: none; }
.rng { --p: 0; flex: 1; min-width: 0; height: 24px; margin: 0; background: transparent; -webkit-appearance: none; appearance: none; cursor: pointer; }
.rng::-webkit-slider-runnable-track { height: 6px; border-radius: 99px; background: linear-gradient(to right, var(--rose) calc(9px + (100% - 18px) * var(--p)), rgba(255, 255, 255, 0.17) 0); }
.rng::-webkit-slider-thumb { -webkit-appearance: none; width: 18px; height: 18px; margin-top: -6px; border-radius: 50%; background: #fff; border: 3px solid var(--rose-lo); box-shadow: 0 1px 5px rgba(0, 0, 0, 0.55); }
.rng::-moz-range-track { height: 6px; border-radius: 99px; background: rgba(255, 255, 255, 0.17); }
.rng::-moz-range-progress { height: 6px; border-radius: 99px; background: var(--rose); }
.rng::-moz-range-thumb { width: 12px; height: 12px; border-radius: 50%; background: #fff; border: 3px solid var(--rose-lo); }
.rng:disabled { opacity: 0.5; cursor: not-allowed; }
.dual { margin: 2px 0; }
.dual-track { position: relative; height: 24px; }
.dual-track::before { content: ""; position: absolute; left: 0; right: 0; top: 9px; height: 6px; border-radius: 99px; background: rgba(255, 255, 255, 0.17); }
.dual-fill { --a: 0; --b: 1; position: absolute; top: 9px; height: 6px; border-radius: 99px; background: var(--rose); left: calc(9px + (100% - 18px) * var(--a)); right: calc(9px + (100% - 18px) * (1 - var(--b))); }
.rng2 { position: absolute; left: 0; top: 0; width: 100%; height: 24px; margin: 0; background: transparent; -webkit-appearance: none; appearance: none; pointer-events: none; }
.rng2::-webkit-slider-runnable-track { height: 24px; background: transparent; }
.rng2::-webkit-slider-thumb { -webkit-appearance: none; pointer-events: auto; cursor: pointer; width: 18px; height: 18px; margin-top: 3px; border-radius: 50%; background: #fff; border: 3px solid var(--rose-lo); box-shadow: 0 1px 5px rgba(0, 0, 0, 0.55); }
.rng2::-moz-range-track { background: transparent; }
.rng2::-moz-range-thumb { pointer-events: auto; cursor: pointer; width: 12px; height: 12px; border-radius: 50%; background: #fff; border: 3px solid var(--rose-lo); }
.dual-in { display: flex; align-items: flex-end; gap: 8px; margin-top: 4px; }
.dual-lab { display: flex; flex-direction: column; gap: 2px; color: var(--ink3); font-size: 11px; }
.dual-dash { color: var(--ink3); padding-bottom: 8px; }
.dual-in .num { width: 64px; }
.dual-in .unit { padding-bottom: 8px; }

/* ---------- nhóm chọn / chip ---------- */
.seg { display: flex; flex-wrap: wrap; gap: 4px; padding: 3px; border: 1px solid var(--line); border-radius: 11px; background: rgba(0, 0, 0, 0.22); }
.seg-b { flex: 1 1 auto; min-height: 30px; display: inline-flex; align-items: center; justify-content: center; gap: 5px; padding: 3px 8px; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--ink2); font-size: 12px; font-weight: 600; white-space: nowrap; }
.seg-b:hover { background: rgba(255, 255, 255, 0.07); }
.seg-b[aria-checked="true"] { color: #2a0813; background: var(--rose); border-color: var(--rose-hi); }
.seg-b.like[aria-checked="true"] { background: var(--like); border-color: #8ff0c9; }
.seg-b.nope[aria-checked="true"] { background: var(--nope); border-color: #ffb0b7; }
.seg-b.skip[aria-checked="true"] { background: var(--skip); border-color: #ffe29a; }
.seg-b.sev-low[aria-checked="true"] { background: #9cc9ff; border-color: #c9e0ff; }
.seg-b.sev-medium[aria-checked="true"] { background: var(--skip); border-color: #ffe29a; }
.seg-b.sev-high[aria-checked="true"] { background: var(--nope); border-color: #ffb0b7; }
.subnav { margin-bottom: 10px; flex-wrap: nowrap; }
.subnav .seg-b { padding: 3px 4px; gap: 4px; font-size: 11.5px; min-width: 0; }
.subnav .seg-b span { overflow: hidden; text-overflow: ellipsis; }
.chipbox { display: flex; flex-direction: column; gap: 6px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; max-height: 128px; overflow-y: auto; }
.chip { display: inline-flex; align-items: center; gap: 2px; max-width: 100%; padding: 2px 3px 2px 10px; border: 1px solid rgba(255, 143, 171, 0.4); border-radius: 99px; background: var(--rose-soft); color: var(--ink); font-size: 12px; }
.chip-t { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 180px; }
.chip-x { display: grid; place-items: center; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--ink2); }
.chip-x:hover { background: rgba(255, 255, 255, 0.16); color: #fff; }
.chip-empty { color: var(--ink3); font-size: 12px; }
.chip-foot { display: flex; align-items: center; gap: 8px; min-height: 28px; }
.chip-foot .hint { margin: 0; flex: 1; min-width: 0; }
.chip-count { color: var(--ink3); font-size: 11.5px; font-variant-numeric: tabular-nums; }
.chks { display: flex; flex-wrap: wrap; gap: 6px; }
.chk { display: inline-flex; align-items: center; gap: 6px; min-height: 30px; padding: 3px 10px 3px 6px; border: 1px solid var(--line2); border-radius: 99px; background: rgba(0, 0, 0, 0.22); color: var(--ink2); font-size: 12px; font-weight: 600; }
.chk svg { opacity: 0; width: 14px; height: 14px; padding: 1px; border-radius: 50%; background: var(--rose); color: #2a0813; }
.chk[aria-checked="true"] { color: var(--ink); border-color: var(--rose); background: var(--rose-soft); }
.chk[aria-checked="true"] svg { opacity: 1; }

/* ---------- mục gấp ---------- */
.acc { margin: 0 0 8px; overflow: hidden; border: 1px solid var(--line); border-radius: 13px; background: rgba(255, 255, 255, 0.035); }
.acc.open { border-color: var(--line2); background: rgba(255, 255, 255, 0.05); }
.acc-top { display: flex; align-items: center; gap: 8px; padding-right: 10px; }
.acc-h { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; padding: 10px 6px 10px 12px; border: 0; background: none; color: inherit; text-align: left; }
.acc-h:focus-visible { outline-offset: -3px; }
.acc-ic { flex: none; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 9px; background: var(--rose-soft); color: var(--rose); }
.acc-t { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.acc-t.flat { padding: 10px 12px; }
.acc-t b { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.acc-sum { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink3); font-size: 11.5px; }
.acc-chev { flex: none; color: var(--ink3); transition: transform 0.15s; }
.acc.open .acc-chev { transform: rotate(180deg); }
.acc-b { border-top: 1px solid var(--line); }
.acc-in { display: flex; flex-direction: column; gap: 10px; padding: 10px 12px 12px; }
.card-b { display: flex; flex-direction: column; gap: 10px; padding: 10px 12px 12px; }
.acc.is-off .acc-ic { opacity: 0.45; }
.acc.is-off .acc-in, .acc.is-off .card-b { opacity: 0.8; }
.flag-card[data-sev="high"] { border-left: 3px solid var(--nope); }
.flag-card[data-sev="medium"] { border-left: 3px solid var(--skip); }
.flag-card[data-sev="low"] { border-left: 3px solid var(--info); }
.rule-card { border-left: 3px solid var(--rose-lo); }
.fld { display: flex; flex-direction: column; gap: 5px; }
.fld-l { color: var(--ink2); font-size: 12px; font-weight: 600; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.row-l { font-weight: 600; }
.note { color: var(--ink3); font-size: 12px; line-height: 1.4; }
.note.sm { font-size: 11.5px; }
.note.info { padding: 8px 10px; border: 1px solid var(--line); border-radius: 10px; background: rgba(255, 255, 255, 0.04); color: var(--ink2); margin-bottom: 8px; }
.sec-h { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 12px 0 6px; color: var(--ink2); }
.sec-h b { font-size: 12.5px; letter-spacing: 0.2px; text-transform: none; }
.sec-act { display: inline-flex; gap: 4px; }
.tool-row { display: flex; flex-wrap: wrap; gap: 6px; }
.add-row { display: flex; gap: 6px; align-items: center; margin-bottom: 8px; }
.add-row .sel { flex: 1; min-width: 0; }
.empty { padding: 10px; border: 1px dashed var(--line2); border-radius: 10px; color: var(--ink3); font-size: 12px; text-align: center; }
.empty.big { padding: 18px 12px; margin: 8px 0; }
.usage { padding: 7px 10px; border-radius: 9px; background: rgba(0, 0, 0, 0.25); color: var(--ink2); font-size: 12px; }
.usage.hit { color: #2a1a02; background: var(--skip); font-weight: 600; }
.badge { display: inline-flex; align-items: center; width: fit-content; max-width: 100%; padding: 2px 9px; border-radius: 99px; border: 1px solid var(--line2); background: rgba(255, 255, 255, 0.06); color: var(--ink2); font-size: 11.5px; font-weight: 600; }
.badge.warn { color: #ffe6a8; border-color: rgba(244, 193, 93, 0.55); background: rgba(244, 193, 93, 0.12); }
.badge.yes, .badge.ok { color: #a4f2d2; border-color: rgba(82, 214, 160, 0.5); background: rgba(82, 214, 160, 0.13); }
.badge.sev-low { color: #cfe5ff; border-color: rgba(142, 197, 255, 0.5); background: rgba(142, 197, 255, 0.12); }
.badge.sev-medium { color: #ffe6a8; border-color: rgba(244, 193, 93, 0.55); background: rgba(244, 193, 93, 0.12); }
.badge.sev-high { color: #ffc2c7; border-color: rgba(255, 123, 134, 0.55); background: rgba(255, 123, 134, 0.14); }

/* ---------- điều kiện / luật / cờ đỏ ---------- */
.conds { display: flex; flex-direction: column; gap: 8px; margin: 4px 0 6px; }
.cond { display: flex; flex-direction: column; gap: 5px; padding: 8px; border: 1px solid var(--line); border-radius: 10px; background: rgba(0, 0, 0, 0.2); }
.cond-top { display: flex; align-items: center; gap: 6px; }
.cond-ctl { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.cond-ctl .txt { flex: 1 1 140px; min-height: 30px; font-size: 12px; }
.cond-ctl .sel { width: auto; flex: 0 0 auto; }
.cond-l { color: var(--ink3); font-size: 12px; }
.sentence { padding: 8px 10px; border-radius: 10px; background: rgba(255, 143, 171, 0.09); border: 1px solid rgba(255, 143, 171, 0.25); color: var(--ink); font-size: 12px; line-height: 1.45; word-break: break-word; }
.card-foot { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; }
.cards { display: flex; flex-direction: column; }
.rf-sum { margin-bottom: 8px; color: var(--ink2); font-size: 12px; }
.rf-events { display: flex; flex-direction: column; gap: 6px; }
.rf-ev { padding: 8px 10px; border: 1px solid var(--line); border-radius: 10px; background: rgba(0, 0, 0, 0.2); }
.rf-ev-h { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.rf-ev-h b { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rf-ev-b { margin-top: 3px; color: var(--ink2); font-size: 12px; }
.rf-ev-e { margin-top: 2px; color: var(--ink3); font-size: 11.5px; word-break: break-word; }
.rf-ev-e i { font-style: normal; color: var(--ink2); }

/* ---------- preset ---------- */
.pr-card { display: flex; flex-direction: column; gap: 9px; padding: 11px; margin-bottom: 8px; border: 1px solid var(--line2); border-radius: 13px; background: rgba(255, 255, 255, 0.045); }
.pr-card .sec-h { margin: 0; }
.pr-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.pr-box { display: flex; flex-direction: column; gap: 8px; }
.problems { display: flex; flex-direction: column; gap: 3px; padding: 8px 10px 8px 24px; border: 1px solid rgba(255, 123, 134, 0.5); border-radius: 9px; background: rgba(255, 123, 134, 0.1); color: #ffc2c7; font-size: 12px; list-style: disc; }
.pr-list { display: flex; flex-direction: column; gap: 6px; margin-bottom: 8px; }
.pr-row { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 11px; background: rgba(255, 255, 255, 0.035); }
.pr-row.on { border-color: var(--rose); background: var(--rose-soft); }
.pr-dot { flex: none; width: 10px; height: 10px; border-radius: 50%; border: 2px solid var(--ink3); }
.pr-row.on .pr-dot { border-color: var(--rose); background: var(--rose); }
.pr-t { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.pr-t b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pr-t span { color: var(--ink3); font-size: 11.5px; }
.pr-t .st.err { color: #ffb0b7; }

/* ---------- hồ sơ ---------- */
.hero { position: relative; margin-bottom: 10px; padding: 12px 12px 10px; border: 1px solid var(--line2); border-radius: 15px; background: radial-gradient(120% 150% at 0% 0%, rgba(255, 143, 171, 0.24), rgba(122, 31, 61, 0.4) 55%, rgba(38, 16, 26, 0.2)); }
.hero[data-res="like"] { border-color: rgba(82, 214, 160, 0.55); }
.hero[data-res="nope"] { border-color: rgba(255, 123, 134, 0.55); }
.hero[data-res="skip"] { border-color: rgba(244, 193, 93, 0.6); }
.hero-days { display: flex; align-items: baseline; gap: 6px; color: var(--rose-hi); font-size: 31px; font-weight: 800; line-height: 1.1; letter-spacing: -0.5px; font-variant-numeric: tabular-nums; }
.hero.compact .hero-days { font-size: 27px; }
.hero-days.unknown { color: var(--ink3); }
.d-unit { color: var(--ink2); font-size: 14px; font-weight: 700; letter-spacing: 0; }
.flame { font-size: 0.82em; }
.hero-created { margin-top: 2px; color: var(--ink3); font-size: 11.5px; }
.hero-who { margin-top: 6px; font-weight: 700; font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hero-who.empty { display: none; }
.hero-res { display: flex; align-items: center; gap: 8px; margin-top: 8px; min-width: 0; }
.hero-why { min-width: 0; color: var(--ink2); font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chip-res { display: inline-flex; flex: none; align-items: center; padding: 2px 10px; border: 1px solid var(--line2); border-radius: 99px; font-size: 12px; font-weight: 700; white-space: nowrap; background: rgba(255, 255, 255, 0.07); color: var(--ink2); }
.chip-res.sm { padding: 1px 8px; font-size: 11px; }
.chip-res.like { color: #a4f2d2; border-color: rgba(82, 214, 160, 0.55); background: rgba(82, 214, 160, 0.14); }
.chip-res.nope { color: #ffc2c7; border-color: rgba(255, 123, 134, 0.55); background: rgba(255, 123, 134, 0.14); }
.chip-res.skip { color: #ffe6a8; border-color: rgba(244, 193, 93, 0.6); background: rgba(244, 193, 93, 0.13); }
.pf-src { margin: -2px 2px 8px; color: var(--ink3); font-size: 11.5px; }
.kvs { display: flex; flex-direction: column; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
.kv { display: grid; grid-template-columns: 112px 1fr; gap: 8px; padding: 7px 10px; border-bottom: 1px solid var(--line); }
.kv:last-child { border-bottom: 0; }
.kv-l { color: var(--ink3); font-size: 12px; }
.kv-v { min-width: 0; font-weight: 600; word-break: break-word; }
.kv-v.unk, .bio.unk { color: var(--ink3); font-weight: 500; font-style: italic; }
.pf-res { margin-top: 10px; }
.pf-res-h { display: flex; align-items: center; gap: 8px; }
.pf-res-h b { min-width: 0; word-break: break-word; }
.reasons { display: flex; flex-direction: column; gap: 3px; margin-top: 6px; color: var(--ink2); font-size: 12px; }
.pf-flags { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; }
.pf-flag { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.evid { display: flex; flex-direction: column; gap: 3px; margin-top: 6px; color: var(--ink2); font-size: 12px; word-break: break-word; }
.evid i { font-style: normal; color: var(--ink3); }
.evid .rule { color: var(--ink3); }
.trace { display: flex; flex-direction: column; gap: 3px; }
.tr-row { display: grid; grid-template-columns: 16px 82px 1fr auto; gap: 6px; align-items: baseline; font-size: 12px; }
.tr-m { text-align: center; color: var(--ink3); }
.tr-row.yes .tr-m, .tr-row.yes .tr-r { color: #a4f2d2; }
.tr-row.warn .tr-m, .tr-row.warn .tr-r { color: #ffe6a8; }
.tr-s { color: var(--ink3); }
.tr-n { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tr-r { color: var(--ink3); white-space: nowrap; }
.pf-photos, .pf-bio { margin-top: 4px; }
.thumbs { display: grid; grid-template-columns: repeat(auto-fill, minmax(64px, 1fr)); gap: 6px; }
.thumb { position: relative; aspect-ratio: 3 / 4; padding: 0; overflow: hidden; border: 1px solid var(--line2); border-radius: 10px; background: rgba(255, 255, 255, 0.08); }
.thumb.loading { background: linear-gradient(110deg, rgba(255, 255, 255, 0.06) 30%, rgba(255, 255, 255, 0.16) 50%, rgba(255, 255, 255, 0.06) 70%) 0 0 / 200% 100%; animation: sfshimmer 1.2s linear infinite; }
@keyframes sfshimmer { to { background-position: -200% 0; } }
.th-img { display: block; width: 100%; height: 100%; object-fit: cover; }
.th-err { position: absolute; inset: 0; display: none; place-items: center; color: var(--ink3); font-size: 11px; }
.thumb.err .th-err { display: grid; }
.thumb.err .th-img { display: none; }
.bio { max-height: 140px; overflow-y: auto; padding: 8px 10px; border: 1px solid var(--line); border-radius: 10px; background: rgba(0, 0, 0, 0.22); white-space: pre-wrap; word-break: break-word; line-height: 1.45; }
.tr-row2 { display: flex; gap: 6px; align-items: center; margin-top: 8px; }
.tr-row2 .sel { flex: 1; min-width: 0; }
.tr-out { margin-top: 8px; padding: 8px 10px; border: 1px solid rgba(255, 143, 171, 0.35); border-radius: 10px; background: var(--rose-soft); white-space: pre-wrap; word-break: break-word; line-height: 1.45; }

/* ---------- xem ảnh lớn ---------- */
.lb { position: fixed; inset: 0; z-index: 10; display: grid; place-items: center; pointer-events: auto; }
.lb-bg { position: absolute; inset: 0; background: rgba(12, 2, 6, 0.8); }
.lb-card { position: relative; width: min(92vw, 520px); max-height: 94vh; display: flex; flex-direction: column; gap: 8px; padding: 10px; border: 1px solid var(--line2); border-radius: 16px; background: var(--wine-850); box-shadow: var(--shadow); }
.lb-bar { display: flex; align-items: center; gap: 4px; }
.lb-sp { flex: 1; }
.lb-count { color: var(--ink2); font-size: 12px; }
.lb-stage { position: relative; min-height: 220px; display: grid; place-items: center; overflow: hidden; border-radius: 12px; background: #0d0509; }
.lb-img { display: block; max-width: 100%; max-height: 66vh; object-fit: contain; }
.lb-wait, .lb-err { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 16px; color: var(--ink2); text-align: center; }
.spin { width: 18px; height: 18px; border: 2px solid rgba(255, 255, 255, 0.2); border-top-color: var(--rose); border-radius: 50%; animation: sfspin 0.8s linear infinite; }
@keyframes sfspin { to { transform: rotate(360deg); } }
.lb-act { display: flex; flex-wrap: wrap; gap: 6px; }
.rot-l svg { transform: rotate(90deg); }
.rot-r svg { transform: rotate(-90deg); }

/* ---------- tổng quan / chạy ---------- */
.ctl { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
.ctl-row { display: flex; gap: 6px; }
.ctl-status { min-height: 18px; color: var(--ink2); font-size: 12px; overflow-wrap: anywhere; }
.pause-card { display: flex; flex-direction: column; gap: 4px; padding: 9px 10px; border: 1px solid rgba(244, 193, 93, 0.55); border-radius: 12px; background: rgba(244, 193, 93, 0.1); }
.pause-t { display: flex; align-items: center; gap: 6px; color: #ffe6a8; }
.pause-m { color: var(--ink); font-size: 12px; }
.pause-why { color: var(--ink2); font-size: 11.5px; }
.pause-stop { display: flex; justify-content: flex-end; }
.stats { display: flex; flex-direction: column; gap: 6px; margin-bottom: 8px; }
.st-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.st { padding: 6px 2px 5px; border: 1px solid var(--line); border-radius: 10px; background: rgba(0, 0, 0, 0.24); text-align: center; }
.st-v { display: block; font-size: 17px; line-height: 1.2; font-variant-numeric: tabular-nums; }
.st-l { display: block; color: var(--ink3); font-size: 10.5px; }
.st.like .st-v { color: var(--like); }
.st.nope .st-v { color: var(--nope); }
.st.skip .st-v { color: var(--skip); }
.bar-row { display: grid; grid-template-columns: 112px 1fr; gap: 8px; align-items: center; color: var(--ink2); font-size: 11.5px; }
.bar { height: 7px; overflow: hidden; border-radius: 99px; background: rgba(255, 255, 255, 0.13); }
.bar i { display: block; width: 0; height: 100%; border-radius: inherit; background: var(--rose); transition: width 0.3s; }
.bar.full i { background: var(--skip); }
.st-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.st-err { color: var(--ink3); font-size: 11.5px; }
.st-err.has { color: #ffb0b7; }
.bgline { display: flex; align-items: flex-start; gap: 8px; margin-bottom: 8px; color: var(--ink2); font-size: 11.5px; }
.bgdot { flex: none; width: 8px; height: 8px; margin-top: 5px; border-radius: 50%; background: #8a6b78; }
.bgdot[data-s="on"] { background: var(--like); }
.bgdot[data-s="warn"] { background: var(--skip); }
.bgdot[data-s="idle"] { background: #c89aa9; }
.preset-sel { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; }
.ps-l { flex: none; color: var(--ink3); font-size: 12px; }
.preset-sel .sel { flex: 1; min-width: 0; }
.banners { display: flex; flex-direction: column; gap: 6px; margin-bottom: 8px; }
.banner { display: flex; gap: 8px; padding: 8px 10px; border: 1px solid var(--line2); border-left-width: 3px; border-radius: 10px; background: rgba(255, 255, 255, 0.05); font-size: 12px; }
.banner > svg { flex: none; margin-top: 1px; }
.banner.info { border-left-color: var(--info); }
.banner.warn { border-left-color: var(--skip); background: rgba(244, 193, 93, 0.09); }
.banner.err { border-left-color: var(--nope); background: rgba(255, 123, 134, 0.1); }
.ban-t { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.ban-t span { color: var(--ink2); }
.ban-b { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 3px; }
.lic { display: flex; flex-direction: column; gap: 8px; margin-bottom: 10px; padding: 11px; border: 1px solid var(--line2); border-radius: 14px; background: linear-gradient(160deg, rgba(122, 31, 61, 0.45), rgba(38, 16, 26, 0.3)); }
.lic-t { display: flex; align-items: center; gap: 7px; color: var(--rose-hi); }
.lic-row { display: flex; gap: 6px; }
.lic-row .key-in { flex: 1; min-width: 0; }
.lic-msg { min-height: 0; color: var(--ink2); font-size: 12px; }
.lic-msg.err { color: #ffb0b7; }
.lic-meta { display: flex; align-items: center; gap: 6px; color: var(--ink3); font-size: 11.5px; }
.dev { padding: 1px 6px; border-radius: 6px; background: rgba(0, 0, 0, 0.3); color: var(--ink); font: 11.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.lic-help { color: var(--ink3); font-size: 11.5px; }
.logbox, .opts, .tools { margin-top: 4px; }
.log, .errs { display: flex; flex-direction: column; gap: 4px; }
.log-i, .err-i { display: grid; grid-template-columns: 38px auto 1fr; gap: 6px; align-items: center; font-size: 11.5px; }
.err-i { grid-template-columns: 38px auto 1fr; }
.log-t { color: var(--ink3); font-variant-numeric: tabular-nums; }
.log-n { min-width: 0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.log-r { grid-column: 3; min-width: 0; color: var(--ink3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.log-i .log-n { grid-column: 3; }
.log-i .log-r { grid-column: 3; }
.code { padding: 0 6px; border-radius: 6px; background: rgba(255, 123, 134, 0.14); color: #ffc2c7; font: 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.log-foot { margin-top: 6px; }
.opt { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--line); }
.opt:last-child { border-bottom: 0; }
.opt-t { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.opt-t span { color: var(--ink3); font-size: 11.5px; }
.lic-info, .ver { color: var(--ink2); font-size: 12px; margin-bottom: 6px; }
.ver { margin: 8px 0 0; color: var(--ink3); font-size: 11.5px; }
.lnk { font-weight: 600; }

@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
@media (forced-colors: active) {
  .panel, .pill, .lb-card, .acc, .cond, .seg, .st, .banner, .pr-card, .pr-row { border: 1px solid CanvasText; }
  .seg-b[aria-checked="true"], .tab[aria-selected="true"], .sw[aria-checked="true"] { forced-color-adjust: none; background: Highlight; color: HighlightText; }
}
`;
