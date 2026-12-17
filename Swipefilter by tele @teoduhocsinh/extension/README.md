# SwipeFilter for Tinder — phiên bản 7.0.0

Bảng điều khiển nổi ngay trong trang Tinder: xem hồ sơ tạo được bao nhiêu ngày, đặt bộ lọc, luật và cờ đỏ, rồi để extension tự Like / Nope / Skip theo preset bạn chọn.

**Cần key kích hoạt. Mua / kích hoạt / gia hạn key: Telegram [**

> Tự động hoá vi phạm Điều khoản của Tinder và có thể khiến tài khoản bị hạn chế. Giữ độ trễ hợp lý, đừng đặt giới hạn quẹt quá cao.

## Cài đặt (lần đầu)
1. Giải nén file `.zip` ra một thư mục **cố định** (đừng xoá, đừng di chuyển thư mục này sau khi cài).
2. Mở Chrome, vào `chrome://extensions`, bật **Chế độ dành cho nhà phát triển** (Developer mode) ở góc phải.
3. Bấm **Tải tiện ích đã giải nén** (Load unpacked) → chọn thư mục vừa giải nén.
4. Mở https://tinder.com/app/recs — bảng SwipeFilter hiện ở góc màn hình.

## Cập nhật từ bản cũ (đọc kỹ)
**Ghi đè các tệp mới vào ĐÚNG thư mục đang dùng, rồi bấm nút Tải lại (Reload) ở thẻ SwipeFilter trong `chrome://extensions`.**

Đừng cài vào một thư mục khác: Chrome coi đó là extension *mới* (mã định danh khác) → mất cấu hình, preset, key đã lưu, và máy bị tính là **máy mới** (có thể báo hết số máy). Nếu lỡ, nhắn @jenninguyenk để reset thiết bị.

Người đang dùng bản 6.0.0: key, mã máy và bộ lọc cũ được **giữ nguyên và tự chuyển** sang preset đầu tiên (cờ xanh được chuyển thành luật **Like**; bộ lọc "Chỉ hồ sơ đã xác minh" và nút "Xem trước" không còn).

## Kích hoạt
1. Nhận key từ Telegram **@jenninguyenk** (dạng `SF-XXXX-XXXX-XXXX`).
2. Dán key vào ô nhập key trên bảng → bấm **Kích hoạt**.
3. Key gắn với máy của bạn theo số máy đã mua. Đổi máy hoặc cài lại Chrome thì nhắn @jenninguyenk để reset thiết bị.
4. Mất mạng tạm thời **không** làm khoá key: extension dùng tiếp trong thời gian ân hạn do máy chủ quy định, rồi tự kiểm tra lại. **Kiểm tra lại key** nếu nghi ngờ.

## Giao diện
- **Bảng nổi kéo thả:** kéo ở thanh tiêu đề (hoặc dùng phím mũi tên khi đang chọn thanh tiêu đề). Vị trí được nhớ; **Đặt lại vị trí bảng** nằm ở **Mở rộng** → tab *Tổng quan* → *Tài khoản & công cụ*.
- **Chế độ gọn** (rộng 300 px) vẫn là bảng điều khiển thật: số ngày tạo hồ sơ 🔥, tên / tuổi, kết quả Like · Nope · Skip, thống kê hôm nay, tiến độ phiên, trạng thái chạy nền và các nút **Bắt đầu / Tạm dừng / Tiếp tục / Dừng**. Bấm **Mở rộng** để xem đủ tab.
- **Ẩn bảng:** bấm nút ẩn; mở lại bằng biểu tượng nhỏ trên trang hoặc **Alt+Shift+S** (hoặc bấm biểu tượng SwipeFilter trên thanh công cụ Chrome).
- Các tab: **Tổng quan** · **Bộ lọc** (gồm *Bộ lọc*, *Luật*, *Cờ đỏ*, *Preset*) · **Hồ sơ**.

## Bộ lọc, luật, cờ đỏ
- **Bộ lọc độc lập** (mỗi cái bật / tắt riêng, thanh trượt và ô nhập luôn khớp nhau): giới hạn quẹt mỗi phiên / mỗi ngày, khoảng cách, tuổi, từ khoá không mong muốn, số ảnh, tiểu sử, **số ngày tạo hồ sơ** (tuỳ chọn; cách tính như bản cũ: ≤ ngưỡng → Like, > ngưỡng → Nope).
- **Luật** (NẾU … VÀ / HOẶC … THÌ Like / Nope / Skip): có thứ tự ưu tiên và kết quả mặc định **Khi không luật nào khớp**. Thiếu dữ liệu thì máy **không đoán** — bạn chọn bỏ qua / Skip / Nope cho từng bộ lọc.
- **Cờ đỏ:** mức Thấp / Vừa / Cao, hành động Nope hoặc Skip; mục **Hồ sơ dính cờ gần đây** cho thấy bằng chứng. Cờ chỉ là tín hiệu, không phải bằng chứng.
- **Skip = không quẹt.** Máy dừng lại cho bạn tự quyết, rồi bấm **Tiếp tục**.

## Preset
Mỗi preset là một bộ cấu hình đầy đủ. Tạo / đổi tên / sao chép / xoá / **Đặt làm mặc định** / chuyển nhanh; **Xuất JSON** / **Nhập JSON** (có kiểm tra lỗi, không nhập được dữ liệu sai); **Preset mẫu từ máy chủ** (luôn tạo bản sao, không ghi đè preset của bạn); **Đồng bộ cloud (tuỳ chọn)** — chỉ chạy khi bạn bấm, chỉ *thêm* preset còn thiếu. Định dạng JSON: xem `PRESET-SCHEMA.md` trong gói tài liệu.

## Tự quẹt & chạy nền
- Bấm **Bắt đầu**. Có lệnh **Tạm dừng / Tiếp tục / Dừng hẳn**. Mỗi lần Bắt đầu là một *phiên* mới; giới hạn **ngày** cộng dồn qua các phiên.
- **Smart Pause:** tự tạm dừng khi gặp Skip, mất mạng, yêu cầu xác minh / CAPTCHA (bạn tự xử lý — extension **không** giải CAPTCHA), không thấy nút quẹt, hoặc Tinder đổi giao diện.
- **Chạy nền (khi chuyển tab):** bật rồi bấm biểu tượng SwipeFilter trên thanh công cụ Chrome một lần. **Chỉ hoạt động khi Chrome còn mở**; đóng hẳn Chrome thì dừng.
- **Tự tiếp tục** và **Tự chạy lại sau khi tải lại trang** mặc định **TẮT** (bật ở **Mở rộng** → *Tổng quan* → *Tuỳ chọn tự động & quyền riêng tư*). Tải lại trang giữa chừng: extension chỉ **nhắc** bạn tiếp tục.
- Thời gian chờ giữa hai lượt luôn ≥ 1 giây.

## Hồ sơ đang xem
Số ngày tạo hồ sơ (đọc từ mã hồ sơ; không xác định được thì ghi "không xác định"), ảnh thu nhỏ và xem ảnh lớn, **Mở ảnh gốc**, **Tìm ảnh ngược** (Google Lens), kết quả & lý do. **Dịch tiểu sử** chỉ chạy khi bạn bấm: đoạn tiểu sử đó được gửi tới máy chủ của người bán và chuyển tiếp tới một dịch vụ dịch bên thứ ba — không tự gửi gì khác.

## Quyền riêng tư
- Extension không tự tải ảnh hay thông tin hồ sơ của người khác lên máy chủ. Thống kê ẩn danh cho quản trị viên (chỉ bộ đếm) **mặc định TẮT**.
- Quyền Chrome chỉ gồm `storage`, `tabCapture`, `offscreen` và truy cập tinder.com + máy chủ key — không tăng so với bản 6.
- Chẩn đoán gửi hỗ trợ che key (chỉ giữ 4 ký tự cuối) và che tên người trên thẻ.

## Gặp lỗi
**Mở rộng** → tab *Tổng quan* → mục *Nhật ký gần đây* / *Lỗi gần đây* → **Sao chép chẩn đoán** → gửi cho Telegram **@jenninguyenk**.

Nếu thấy *"Máy chủ chưa hỗ trợ chức năng này (đang chạy bản cũ)"* khi dùng preset mẫu / đồng bộ / dịch: máy chủ của người bán chưa được nâng cấp; key và tự quẹt **vẫn dùng bình thường** — liên hệ người bán.

## Cho người bán
Điền địa chỉ Worker vào `config.js` (dòng `server`) trước khi nén gửi khách. Cách triển khai, đóng gói và hoàn tác: xem `HUONG-DAN-TRIEN-KHAI.md` và `HOAN-TAC.md` trong gói tài liệu.
