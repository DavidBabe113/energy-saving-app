/* Ngôn ngữ (mặc định English) và giao diện sáng / tối. Chuỗi gốc là tiếng Anh, VI là bản dịch. */
'use strict';

const THEME_KEY = 'gv-energy-theme';
const LANG_KEY = 'gv-energy-lang';
let LANG = localStorage.getItem(LANG_KEY) === 'vi' ? 'vi' : 'en';
document.documentElement.lang = LANG;
document.documentElement.dataset.theme = localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';

const VI = {
  // thanh công cụ
  '+ New project': '+ Dự án mới', 'Duplicate': 'Nhân bản', 'Update revision': 'Cập nhật revision', 'Delete': 'Xoá', 'Import': 'Nhập file', 'Backup': 'Sao lưu',
  'Settings': 'Cài đặt', 'Select project': 'Chọn dự án',
  'Import a project from a .json file': 'Nhập dự án từ file .json', 'Download the project as a .json file': 'Tải dự án ra file .json để gửi / sao lưu',
  'Save and record in the History log (Ctrl+S)': 'Lưu và ghi vào History log (Ctrl+S)', 'Close the app': 'Tắt app',
  // tiêu đề
  'GENERAL INFORMATION': 'THÔNG TIN CHUNG', 'RESULTS': 'KẾT QUẢ', 'TARGET': 'MỤC TIÊU', 'DETAIL': 'CHI TIẾT', 'INPUT': 'NHẬP LIỆU', 'Results': 'Kết quả',
  'Grey cells = input. Faded text = auto value, type to override. You can paste a block of cells from Excel.': 'Ô xám = người nhập. Chữ mờ trong ô = giá trị tự tính, gõ đè nếu cần. Dán được nhiều ô copy từ Excel.',
  'Sync again from Energy Calculation': 'Đồng bộ lại từ Energy Calculation',
  // hộp thoại
  'Format:': 'Định dạng:', 'Sheets to export:': 'Chọn trang tính muốn xuất:', 'Cancel': 'Huỷ', 'Appearance': 'Giao diện', 'Language': 'Ngôn ngữ',
  'Light': 'Sáng', 'Dark mode': 'Chế độ tối', 'Done': 'Xong',
  // form
  'Revision (auto)': 'Revision (tự động)', 'Total GFA (m2)': 'Tổng GFA (m2)', 'Total People': 'Tổng số người', 'Number of floors': 'Số tầng',
  'Conditioned area (m2)': 'Diện tích có điều hoà (m2)', 'Non-conditioned area (m2)': 'Diện tích không điều hoà (m2)', 'Building type': 'Loại công trình',
  'Heating source': 'Nguồn sưởi', 'Baseline HVAC system': 'Hệ HVAC baseline', 'Date': 'Ngày', 'Project': 'Dự án',
  'Other process (kWh/year)': 'Other process (kWh/năm)', 'Point target': 'Điểm mục tiêu', '% Saving target': '% Saving mục tiêu',
  'Data source': 'Nguồn dữ liệu', 'From Energy Calculation': 'Lấy từ Energy Calculation', 'Standalone (auto calculate)': 'Độc lập (tự tính)',
  'Design saving vs Baseline, % (standalone mode)': '% saving thiết kế so với Baseline (chế độ độc lập)',
  'Taken from the Energy Calculation tab': 'Tự lấy từ tab Energy Calculation',
  // bảng
  'Insert an empty row below': 'Chèn hàng trống bên dưới', 'Duplicate row': 'Nhân đôi hàng', 'Delete row': 'Xoá hàng',
  'Add a row at the bottom': 'Thêm hàng ở cuối bảng', '+ Add row': '+ Thêm hàng', 'TOTAL': 'TỔNG',
  'Not in the ASHRAE list: no baseline LPD and no auto LPS': 'Không có trong danh sách ASHRAE: không có LPD baseline và LPS tự động', 'Not a number': 'Không phải số',
  // đồ thị, thẻ điểm
  'Values on bars: MWh/year': 'Số trên cột: MWh/year', 'unchanged': 'không đổi', 'points': 'điểm', 'no data yet': 'chưa có số liệu',
  'Prerequisite not met': 'Chưa đạt prerequisite', 'No solar': 'Không solar', 'With solar': 'Có solar', 'Without solar': 'Không solar',
  'Continue current project': 'Tiếp tục dự án đang mở',
  // loại hình dự án
  'Project type': 'Loại hình dự án', '- Select -': '- Chọn -', 'All project types': 'Tất cả loại hình', 'No type': 'Chưa chọn loại',
  'Office': 'Văn phòng', 'Retail': 'Thương mại / bán lẻ', 'Factory': 'Nhà máy', 'Warehouse': 'Nhà kho', 'Residential': 'Nhà ở', 'Hotel': 'Khách sạn',
  'Hospital': 'Bệnh viện', 'School': 'Trường học', 'Data center': 'Trung tâm dữ liệu', 'Mixed-use': 'Hỗn hợp', 'Other': 'Khác',
  // danh sách dự án
  'Projects': 'Dự án', 'PROJECT LIST': 'DANH SÁCH DỰ ÁN', 'Search project...': 'Tìm dự án...', '{n} projects': '{n} dự án',
  'Last saved': 'Lưu lần cuối', 'Energy saved (kWh)': 'Điện tiết kiệm (kWh)', 'Overall % Saving': '% Saving tổng', 'Filled': 'Đã điền', 'Updated to {rev}': 'Đã cập nhật lên {rev}', '+{n} older': '+{n} bản cũ', 'Hide older': 'Ẩn bản cũ', 'Empty': 'Chưa điền', 'Energy filled': 'Đã điền Energy', 'Solar filled': 'Đã điền Solar', 'Open': 'Mở', 'Opened': 'Đang mở', 'No project found': 'Không tìm thấy dự án', 'Sort by this column': 'Sắp xếp theo cột này',
  'Cannot read this project file': 'Không đọc được file dự án này',
  'Delete project "{name}"? This cannot be undone.': 'Xoá dự án "{name}"? Không khôi phục được.',
  // lưu, export
  'Saving...': 'Đang lưu...', 'Saved {time}': 'Đã lưu {time}', 'NOT saved (is the app closed?): {error}': 'KHÔNG lưu được (app đã tắt?): {error}',
  '(untitled)': '(chưa đặt tên)', 'Not a valid project file': 'File không đúng định dạng dự án',
  'Filling the Excel template, about 10-20 seconds...': 'Đang điền vào template Excel, chờ khoảng 10-20 giây...',
  'Exported: {file}': 'Đã xuất: {file}', '(Excel results match the app)': '(số liệu Excel khớp app)',
  'WARNING: Excel gives Baseline {base} / Proposed {prop}, different from the app': 'CHÚ Ý: Excel tính Baseline {base} / Proposed {prop}, khác app',
  'Export error: {error}': 'Lỗi export: {error}', 'Cannot open the project: {error}': 'Không mở được dự án: {error}',
  'Delete project "{name}"? (the file is moved to projects\\_deleted)': 'Xoá dự án "{name}"? (file được chuyển vào projects\\_deleted)',
  'Imported {file}': 'Đã nhập {file}', 'Cannot open the file: {error}': 'Không mở được file: {error}',
  'The app is closed. You can close this window.': 'App đã tắt. Có thể đóng tab này.', 'Cannot read template.xlsx: {error}': 'Không đọc được template.xlsx: {error}',
  'Saved and recorded in the History log (entry {n}, {time})': 'Đã lưu và ghi vào History log (bản số {n}, {time})',
  // lịch sử
  'Time': 'Thời gian', 'Changes since previous': 'Thay đổi so với lần trước', 'Issue log': 'Issue log', 'My note': 'Ghi chú của bạn',
  'Type your note...': 'Tự ghi chú...', 'Restore': 'Khôi phục', 'Delete this history entry': 'Xoá dòng lịch sử',
  'No history yet. Press Save to record the first version.': 'Chưa có lịch sử. Bấm Save để ghi mốc đầu tiên.',
  '+ {n} more changes': '+ {n} thay đổi khác', 'First record': 'Bản ghi đầu tiên', 'No data changes': 'Không thay đổi số liệu',
  '(empty)': '(trống)', '(no zone)': '(chưa chọn zone)', 'Row {n} {name} - ': 'Hàng {n} {name} - ', 'Added row {n}: {name}': 'Thêm hàng {n}: {name}',
  'Removed row: {name}': 'Xoá hàng: {name}', 'increase': 'tăng', 'decrease': 'giảm', 'No change in results': 'Kết quả không đổi',
  'Before restore': 'Trước khi khôi phục', 'Restored entry {n}': 'Khôi phục về bản số {n}',
  'Delete history entry {n}?': 'Xoá dòng lịch sử số {n}?',
  'Restore the project to entry {n}? The current data is recorded first.': 'Đưa số liệu dự án về bản số {n}? Số liệu hiện tại sẽ được ghi vào lịch sử trước.',
};

function t(text, values) {
  let out = LANG === 'vi' && VI[text] !== undefined ? VI[text] : text;
  if (values) out = out.replace(/\{(\w+)\}/g, (m, k) => (k in values ? values[k] : m));
  return out;
}
/* chạy 1 đoạn ở ngôn ngữ khác (file export luôn là tiếng Anh) */
function inLang(lang, fn) {
  const was = LANG;
  LANG = lang;
  try { return fn(); } finally { LANG = was; }
}
/* dịch phần chữ có sẵn trong index.html */
function translatePage() {
  if (LANG === 'en') return;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue.trim();
    if (VI[text] !== undefined) node.nodeValue = node.nodeValue.replace(text, VI[text]);
  }
  document.querySelectorAll('[title]').forEach(el => { el.title = t(el.title); });
  document.querySelectorAll('[placeholder]').forEach(el => { el.placeholder = t(el.placeholder); });
}
function bindSettings() {
  const dlg = document.querySelector('#settingsDlg');
  const pick = (name, value) => { dlg.querySelector(`input[name="${name}"][value="${value}"]`).checked = true; };
  document.querySelector('#btnSettings').addEventListener('click', () => {
    pick('theme', document.documentElement.dataset.theme);
    pick('lang', LANG);
    dlg.showModal();
  });
  dlg.addEventListener('change', async e => {
    if (e.target.name === 'theme') {
      document.documentElement.dataset.theme = e.target.value;
      localStorage.setItem(THEME_KEY, e.target.value);
    } else if (e.target.name === 'lang') {
      localStorage.setItem(LANG_KEY, e.target.value);
      autoRecord();
      await flush();
      location.reload();
    }
  });
}
