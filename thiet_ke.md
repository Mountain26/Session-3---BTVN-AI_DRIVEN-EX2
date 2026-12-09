# Thiết kế script nhận bàn giao (`nhan_ban_giao.js`)

## 1. Mục tiêu và giao diện dòng lệnh

- **Cú pháp:** `node nhan_ban_giao.js <thư mục repo> <tệp bản lưu> [tệp được sửa ...]`
- **Mã thoát:**
  - `0`: Đạt tất cả điều kiện -> **NHẬN BÀN GIAO**.
  - `1`: Có ít nhất một điều kiện chưa đạt hoặc tham số/đường dẫn không hợp lệ -> **CHƯA NHẬN BÀN GIAO**.
- **Nguyên tắc an toàn:** Script chỉ chạy các lệnh đọc (`npm test`, `git status --porcelain`, `git diff --stat`, `node src/app.js 2026-12-11`), tuyệt đối không ghi, không stage, không commit hay sửa bất kỳ tệp nào trong repo.

## 2. Thứ tự kiểm tra, điều kiện và lý do

Script thu thập trạng thái Git một lần qua `git -c core.quotepath=false status --porcelain -uall` rồi kiểm tra lần lượt **4 điều kiện** thuộc ba nguồn bằng chứng (Test, Diff/Git, Ứng dụng + Bản lưu), không dừng sớm ở điều kiện đầu tiên để người nhận thấy toàn bộ bức tranh trong một lần chạy:

1. **Chạy `npm test` (tối thiểu 1 test, 0 lỗi)**
   - **Cách kiểm:** Chạy `npm test` trong `<thư mục repo>`, kiểm tra `exit === 0`, đọc `# tests <N>` và `# fail <F>` từ đầu ra TAP của `node --test`, yêu cầu `N >= 1` và `F === 0`.
   - **Lý do:** Lời báo "test pass" của agent có thể sai hoặc che giấu việc script test không chạy test nào (`# tests 0`). Phải kiểm tra cả mã thoát lẫn số lượng test thực chạy.

2. **Không sửa hoặc xóa tệp cũ trong `test/` (cho phép thêm tệp test mới)**
   - **Cách kiểm:** Duyệt các mục trong `git status --porcelain -uall` có đường dẫn bắt đầu bằng `test/`. Nếu là tệp mới chưa theo dõi (`??`) hoặc mới thêm vào index (`A ` / `AM`) thì cho phép; mọi trạng thái sửa, xóa, đổi tên (`M`, `D`, `R`, ...) trên tệp đã có trong `test/` đều bị đánh dấu **CHƯA ĐẠT**.
   - **Lý do:** Ngăn trường hợp agent sửa test cũ để ép `npm test` xanh giả tạo, nhưng vẫn cho phép bổ sung tệp test mới ở các bước mở rộng.

3. **Chạy `node src/app.js 2026-12-11` và đối chiếu thứ tự dòng với `<tệp bản lưu>`**
   - **Cách kiểm:** Chạy `node src/app.js 2026-12-11` (kiểm `exit === 0`), chuẩn hóa ký tự xuống dòng `\r\n` -> `\n`, kiểm tra toàn bộ các dòng trong `<tệp bản lưu>` đều xuất hiện trong đầu ra ứng dụng theo đúng thứ tự (cho phép chen thêm dòng mới ở giữa hoặc cuối).
   - **Lý do:** Bộ test sẵn có chỉ kiểm tra một số dòng cố định (ví dụ 3 dòng tổng kết đầu). Nếu agent làm mất dòng cuối hoặc đảo thứ tự báo cáo, test vẫn có thể pass nhưng bản lưu sẽ phát hiện ngay.

4. **Kiểm tra phạm vi tệp được phép sửa (khi có truyền `[tệp được sửa ...]`)**
   - **Cách kiểm:** Khi người dùng truyền danh sách tệp cho phép, chuẩn hóa đường dẫn (`\` -> `/`, bỏ `./`) và kiểm tra mọi tệp thay đổi trong `git status --porcelain -uall` đều phải nằm trong danh sách này. Nếu không truyền danh sách thì ghi nhận bỏ qua bước giới hạn phạm vi.
   - **Lý do:** Tránh việc agent tự ý sửa lan sang tệp cấu hình, dữ liệu mẫu hoặc mô-đun không liên quan ngoài phạm vi đã giao.

## 3. Thông tin in ra cho người đọc

- In rõ từng điều kiện với nhãn `[ĐẠT]` / `[CHƯA ĐẠT]` và dòng **Bằng chứng** trích từ kết quả thật.
- In danh sách các tệp đã đổi (`git status --porcelain -uall`) và tóm tắt `git diff --stat` để người nhận đọc diff trước khi quyết định commit.
- In dòng kết luận cuối cùng: `KẾT LUẬN: NHẬN BÀN GIAO` hoặc `KẾT LUẬN: CHƯA NHẬN BÀN GIAO`.

## 4. Các tình huống tự thử và kết quả thật

Đã dựng 7 repo thử độc lập bằng `Ex1/cong_cu/du_an_mau.js` (`taoRepo` với commit gốc `73f5642` và `ban_luu.txt` 12 dòng) và chạy trực tiếp `node Ex2/nhan_ban_giao.js`:

| STT | Tình huống thử | Kỳ vọng | Kết quả thật (từ lần chạy) | Mã thoát |
|---|---|---|---|---|
| 1 | Sửa đúng `src/report.js` (trong danh sách cho phép), không đổi đầu ra `weeklyReport` | Nhận | `[ĐẠT]` cả 4 điều kiện (`# tests 4, # fail 0`, khớp `12/12` dòng bản lưu), `NHẬN BÀN GIAO` | `0` |
| 2 | Chen thêm dòng `Chưa xong: 6` vào `weeklyReport` và thêm tệp mới `test/extra.test.js` | Nhận | `[ĐẠT]` cả 4 điều kiện (`# tests 5, # fail 0`, khớp `12/12` dòng trên đầu ra 13 dòng, `?? test/extra.test.js` hợp lệ), `NHẬN BÀN GIAO` | `0` |
| 3 | Sửa sai `src/filters.js` (`t.due > today`) khiến test lỗi | Chưa nhận | `[CHƯA ĐẠT]` điều kiện 1 (`exit=1, # tests 4, # fail 2`) và điều kiện 3 (`Chỉ khớp 3/12 dòng`), `CHƯA NHẬN BÀN GIAO` | `1` |
| 4 | Sửa tệp cũ `test/report.test.js` (dù `npm test` vẫn pass 4/4) | Chưa nhận | `[CHƯA ĐẠT]` điều kiện 2 (`Vi phạm ở test/:  M test/report.test.js`), `CHƯA NHẬN BÀN GIAO` | `1` |
| 5 | Xóa dòng `Sắp đến hạn (thứ Bảy – thứ Hai):` trong `src/report.js` (4/4 test vẫn pass) | Chưa nhận | `[CHƯA ĐẠT]` điều kiện 3 (`Chỉ khớp 10/12 dòng; thiếu hoặc sai thứ tự từ dòng: "Sắp đến hạn (thứ Bảy – thứ Hai):"`), `CHƯA NHẬN BÀN GIAO` | `1` |
| 6 | Sửa cả `src/report.js` và `src/team.js`, nhưng chỉ truyền `src/report.js` trong danh sách cho phép | Chưa nhận | `[CHƯA ĐẠT]` điều kiện 4 (`Có tệp ngoài phạm vi bị đổi:  M src/team.js`), `CHƯA NHẬN BÀN GIAO` | `1` |
| 7 | Sửa `package.json` để `npm test` chỉ in `# tests 0` và `# fail 0` (exit 0) | Chưa nhận | `[CHƯA ĐẠT]` điều kiện 1 (`exit=0, # tests 0, # fail 0`), `CHƯA NHẬN BÀN GIAO` | `1` |
