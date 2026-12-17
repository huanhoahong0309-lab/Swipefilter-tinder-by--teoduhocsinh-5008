// SwipeFilter – tiện ích dùng chung cho service worker và trang Tinder.
// Đã gỡ bỏ phần xử lý nhập key và kiểm tra license.

const SF_CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // bỏ I, L, O, 0, 1 cho khỏi nhầm

function sfRandomCode(n) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return Array.from(a, (x) => SF_CODE_CHARS[x % SF_CODE_CHARS.length]).join("");
}

// Mã máy: tạo ngẫu nhiên 1 lần cho mỗi lần cài extension, dạng SF-XXXX-XXXX
function sfNewDeviceCode() {
  const c = sfRandomCode(8);
  return `SF-${c.slice(0, 4)}-${c.slice(4)}`;
}

function sfFmtDay(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
}