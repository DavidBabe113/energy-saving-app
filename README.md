# Energy Saving Calculation

App tính nhanh % tiết kiệm năng lượng và điểm LEED (kèm ước tính PV Solar), chạy ngay trên máy, xuất Excel / PDF theo form.

## Dùng ngay trên web (không cần cài)
**https://davidbabe113.github.io/energy-saving-app/**

Tab **Projects** quản lý toàn bộ dự án (tạo, đổi tên, xoá, xem tổng). **Timesheet** và **Energy Saving** là công cụ mở từ từng dự án; dự án trùng tên ở hai công cụ được gộp một dòng.

### Energy Saving
- Dự án được lưu trong trình duyệt trên máy của bạn, không gửi đi đâu. Xoá dữ liệu trình duyệt là mất, nên bấm **Backup** để lưu file dự phòng (**Import** để mở lại).
- Export ra file Excel theo form; muốn PDF thì mở file Excel rồi Save As > PDF.

### Timesheet
Ghi giờ làm theo dự án, Gantt, lịch, xuất Excel. Dữ liệu cũng lưu trên máy của bạn; dùng **Settings > Download backup** để sao lưu.

---

Phần dưới đây là bản cài trên máy Windows (tuỳ chọn).

## Yêu cầu
- Windows 10/11
- [Python 3.10+](https://www.python.org/downloads/) (khi cài nhớ tick **Add python.exe to PATH**)
- Google Chrome hoặc Microsoft Edge
- Microsoft Excel (chỉ cần cho nút Export)

## Cài đặt
1. Trên trang GitHub này bấm **Code → Download ZIP**.
2. Giải nén vào một thư mục cố định (ví dụ `D:\EnergyApp`).
3. Chạy **Install.bat** một lần. Nếu Windows cảnh báo, bấm **More info → Run anyway**.
4. Lần sau mở bằng shortcut **Energy Saving App** trên Desktop.

## Dữ liệu
Dự án lưu trong thư mục `projects`, file xuất ra nằm trong `exports`, đều ở trên máy của người dùng và không gửi đi đâu.
Muốn cập nhật bản mới: tải ZIP mới rồi chép đè, **giữ nguyên** hai thư mục `projects` và `exports`.

## Lưu ý
Kết quả là ước tính sơ bộ, không thay thế mô phỏng năng lượng. LPS của office đang tính `2.5 × diện tích + 0.3 × số người`,
khác thứ tự hệ số trong ASHRAE 62.1 (`2.5 × số người + 0.3 × diện tích`); hãy kiểm tra trước khi dùng để nộp hồ sơ.
