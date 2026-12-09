# -*- coding: utf-8 -*-
"""Energy Saving Calculation app: giao diện web chạy local, export điền vào đúng template Excel."""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import traceback
import webbrowser
from datetime import date
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import openpyxl

APP_DIR = Path(__file__).resolve().parent
STATIC = APP_DIR / "static"
TEMPLATE = APP_DIR / "template.xlsx"
EXPORTS = APP_DIR / "exports"
PROJECTS = APP_DIR / "projects"
PORT = 8765
SHEET_E = "Energy Calculation"
SHEET_S = "LEED - Solar"
FIRST_ROW = 37
TEMPLATE_LAST_ROW = 59
MAX_ROWS = 500
EXCEL_LOCK = threading.Lock()

# tên trường trên app -> cột trong template
ROW_COLS = {
    "zone": "C", "gfa": "D", "people": "E", "hours": "F", "days": "G", "lpdProp": "I",
    "lightFactor": "J", "equip": "K", "equipFactor": "L", "coolBaseW": "M", "coolBaseCop": "N",
    "coolPropW": "O", "coolPropCop": "P", "coolFactor": "Q", "lps": "R", "ventFactor": "V",
}


def num(v):
    if isinstance(v, bool) or v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip().replace(",", "")
    if s in ("", "-"):
        return None
    try:
        n = float(s)
    except ValueError:
        return None
    return n if abs(n) < 1e15 else None


# ---------------------------------------------------------------- đọc template
def load_meta():
    wb = openpyxl.load_workbook(TEMPLATE, data_only=True)
    zones = []
    for r in wb["LPD_List"].iter_rows(min_row=2, values_only=True):
        if r[0]:
            zones.append({"name": r[0], "lpd": r[1] or 0, "rp": r[3] or 0, "ra": r[4] or 0, "density": r[5] or 0})
    p = wb["Points"]
    names = ["NC", "CS", "School", "Healthcare"]

    def table(first_col):
        return {
            "prereq": {n: p.cell(5, first_col + i).value for i, n in enumerate(names)},
            "thresholds": {n: [p.cell(r, first_col + i).value for r in range(6, 16)] for i, n in enumerate(names)},
        }

    t3 = {n: [p.cell(r, 15 + i).value for r in range(5, 25)] for i, n in enumerate(names)}
    return {"zones": zones, "t1": table(3), "t2": table(9), "t3": t3}


# ---------------------------------------------------------------- export
def text(v):
    """Chữ người dùng nhập: luôn ghi dạng text, không để Excel hiểu thành công thức."""
    s = "" if v is None else str(v).strip()
    return "'" + s if s else "-"


def number_or_dash(v):
    n = num(v)
    return "-" if n is None else n


def lps_formula(r):
    """Office: 2.5 x Area + 0.3 x People; loại khác: Rp x People + Ra x Area (giống autoLps trong calc.js)."""
    rp = f"VLOOKUP(TRIM(C{r}),LPD_List!$A$2:$F$96,4,FALSE)"
    ra = f"VLOOKUP(TRIM(C{r}),LPD_List!$A$2:$F$96,5,FALSE)"
    return (f'=IF(ISNUMBER(D{r}),IFERROR(IF(LEFT(TRIM(C{r}),8)="Office -",{rp}*D{r}+{ra}*N(E{r}),'
            f'{rp}*N(E{r})+{ra}*D{r}),"-"),"-")')


def fill_row(ws, r, row):
    """Ghi 1 dòng DETAIL. row = None -> dòng trống nhưng vẫn giữ công thức tự động."""
    row = row or {}
    used = num(row.get("gfa")) is not None

    def given(key, formula):
        n = num(row.get(key))
        return formula if n is None else n

    zone = str(row.get("zone") or "").strip()
    prev = lambda col: f'=IF(ISNUMBER(D{r}),INDEX({col}:{col},ROW()-1),"-")'
    lookup = lambda c: f"VLOOKUP(TRIM(C{r}),LPD_List!$A$2:$F$96,{c},FALSE)"
    gfa = num(row.get("gfa"))
    c_to_g = [
        "'" + zone if zone else "",
        "" if gfa is None else gfa,
        given("people", f'=IF(ISNUMBER(D{r}),IFERROR(ROUNDUP(D{r}*{lookup(6)}/100,0),"-"),"-")'),
        given("hours", prev("F") if r > FIRST_ROW else ""),
        given("days", prev("G") if r > FIRST_ROW else ""),
    ]
    ws.Range(f"C{r}:G{r}").Formula = (tuple(c_to_g),)
    ratio = num(row.get("fanRatio"))
    ratio = 0.95 if ratio is None else ratio
    cooling = [number_or_dash(row.get(k)) for k in ("coolBaseW", "coolBaseCop", "coolPropW", "coolPropCop")]
    i_to_v = [
        given("lpdProp", f'=IF(ISNUMBER(D{r}),H{r},"-")'),
        given("lightFactor", f'=IF(ISNUMBER(D{r}),0.8,"-")'),
        given("equip", "-" if used else ""),
        given("equipFactor", f'=IF(ISNUMBER(D{r}),0.8,"-")'),
        *cooling,
        given("coolFactor", 0.45),
        given("lps", lps_formula(r)),
        f'=IF(ISNUMBER(R{r}),R{r}*2.26/1000,"-")',
        f"=R{r}",
        f'=IF(ISNUMBER(S{r}),S{r}*{ratio!r},"-")',
        given("ventFactor", f'=IF(ISNUMBER(D{r}),1,"-")'),
    ]
    ws.Range(f"I{r}:V{r}").Formula = (tuple(i_to_v),)


def fill_workbook(wb, data):
    g, rows, s = data["general"], data["rows"], data["solar"]

    # Bỏ link ngoài (LPD_List giữ lại giá trị) để file mở ra không hỏi update link
    links = wb.LinkSources(1)
    if links:
        for link in links:
            wb.BreakLink(link, 1)

    ws = wb.Worksheets(SHEET_E)
    ws.Range("D4").Value = text(g.get("project"))
    ws.Range("D5").Value = text(g.get("date"))
    ws.Range("D6").Value = text(g.get("revision"))
    ws.Range("D9").Value = number_or_dash(g.get("floors"))
    ws.Range("D12").Value = g.get("buildingType") or "Nonresidential"
    ws.Range("D13").Value = g.get("heating") or "Electric / Other"
    ws.Range("K7").Value = g.get("rating") or "CS"
    n = num(g.get("otherProcess"))
    ws.Range("K9").Value = "" if n is None else n
    ws.Range("Q4").Value = number_or_dash(g.get("pointTarget"))
    ws.Range("Q10").Value = number_or_dash(g.get("tmax"))

    last = max(TEMPLATE_LAST_ROW, FIRST_ROW + len(rows) - 1)
    if last > TEMPLATE_LAST_ROW:
        ws.Rows(TEMPLATE_LAST_ROW).Copy(ws.Rows(f"{TEMPLATE_LAST_ROW + 1}:{last}"))
    for i in range(last - FIRST_ROW + 1):
        fill_row(ws, FIRST_ROW + i, rows[i] if i < len(rows) else None)

    # dropdown Zone (trong template đang bị #REF!)
    dv = ws.Range(f"C{FIRST_ROW}:C{last}").Validation
    dv.Delete()
    dv.Add(3, 1, 1, "=LPD_List!$A$2:$A$96")
    dv.ShowError = False

    ps = ws.PageSetup
    print_last = max(51, FIRST_ROW + len(rows) - 1)
    ps.PrintArea = f"$B$1:$AD${print_last}"
    for attr, value in (("PaperSize", 8), ("Orientation", 2), ("Zoom", False), ("FitToPagesWide", 1),
                        ("FitToPagesTall", False), ("PrintTitleRows", "$34:$36"), ("CenterHorizontally", True),
                        ("LeftMargin", 18), ("RightMargin", 18), ("TopMargin", 24), ("BottomMargin", 24)):
        try:
            setattr(ps, attr, value)
        except Exception:
            pass  # máy in mặc định không hỗ trợ khổ giấy

    sw = wb.Worksheets(SHEET_S)
    for addr, key in (("F7", "project"), ("F8", "date")):
        sw.Range(addr).Value = text(s.get(key))
    for addr, key in (("E13", "transformer"), ("E14", "cosPhi"), ("E15", "hours"), ("E16", "days"),
                      ("E17", "factorEquip"), ("E18", "tmax"), ("E20", "pointTarget"), ("E21", "cost")):
        sw.Range(addr).Value = number_or_dash(s.get(key))
    if s.get("standalone"):
        # độc lập: để Excel tự tính, trừ khi người dùng gõ đè
        saving = min(99.0, max(0.0, num(s.get("designSaving")) or 0.0)) / 100
        n = num(s.get("prop"))
        sw.Range("E27").Formula = '=IFERROR(E13*E14*E17*E15*E16,"-")' if n is None else n
        n = num(s.get("base"))
        sw.Range("E26").Formula = f'=IFERROR(E27/(1-{saving!r}),"-")' if n is None else n
    else:
        sw.Range("E26").Value = number_or_dash(s.get("base"))
        sw.Range("E27").Value = number_or_dash(s.get("prop"))
    sw.Range("E22").Value = "CS" if s.get("rating") == "CS" else "NC"


def add_history_sheet(wb, rows):
    ws = wb.Worksheets.Add(None, wb.Worksheets(wb.Worksheets.Count))
    ws.Name = "History log"
    heads = ("No.", "Time", "Revision", "Changes", "Issue log", "My note", "Baseline (kWh)", "Proposed (kWh)",
             "% Saving", "Point", "Solar (kWp)")
    ws.Range("A1:K1").Value = (heads,)
    for i, row in enumerate(rows[:1000], start=2):
        row = (list(row) + [""] * 11)[:11]
        values = [v if isinstance(v, (int, float)) else ("'" + str(v)[:30000] if v not in (None, "") else "") for v in row]
        ws.Range(f"A{i}:K{i}").Value = (tuple(values),)
    last = max(2, len(rows[:1000]) + 1)
    table = ws.Range(f"A1:K{last}")
    table.Font.Size = 9
    table.VerticalAlignment = -4160
    table.WrapText = True
    for edge in (7, 8, 9, 10, 11, 12):
        table.Borders(edge).LineStyle = 1
    head = ws.Range("A1:K1")
    head.Font.Bold = True
    head.Font.Color = 0xFFFFFF
    head.Interior.Color = 46 + 117 * 256 + 182 * 65536
    for col, width in zip("ABCDEFGHIJK", (5, 16, 9, 52, 36, 28, 14, 14, 9, 8, 10)):
        ws.Columns(col).ColumnWidth = width
    ws.Range(f"G2:H{last}").NumberFormat = "#,##0"
    ws.Range(f"I2:I{last}").NumberFormat = "0.0%"
    ws.Range(f"K2:K{last}").NumberFormat = "#,##0"
    ws.Rows(f"1:{last}").AutoFit()
    for attr, value in (("PaperSize", 9), ("Orientation", 2), ("Zoom", False), ("FitToPagesWide", 1),
                        ("FitToPagesTall", False), ("PrintTitleRows", "$1:$1"), ("LeftMargin", 18),
                        ("RightMargin", 18)):
        try:
            setattr(ws.PageSetup, attr, value)
        except Exception:
            pass
    return ws.Name


def next_output(project):
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', " ", str(project or "")).strip(" .-")[:50] or "Project"
    stem = f"{date.today():%y%m%d}_GV_Energy Saving Calculation_{name}"
    EXPORTS.mkdir(exist_ok=True)
    for i in range(1000):
        cand = EXPORTS / f"{stem}_rev{i:02d}"
        if not Path(f"{cand}.xlsx").exists() and not Path(f"{cand}.pdf").exists():
            return cand
    raise RuntimeError("Too many revisions in the exports folder")


def export(data, kind, sheets=("energy", "solar"), open_folder=True):
    if kind not in ("xlsx", "pdf"):
        raise ValueError("kind must be xlsx or pdf")
    if not {"energy", "solar", "history"} & set(sheets):
        raise ValueError("Select at least one sheet")
    if len(data["rows"]) > MAX_ROWS:
        raise ValueError(f"Maximum {MAX_ROWS} rows")
    import pythoncom
    import win32com.client

    with EXCEL_LOCK, tempfile.TemporaryDirectory() as tmp:
        # làm trong %TEMP% để AutoSave của OneDrive không can thiệp
        work = Path(tmp) / "work.xlsx"
        shutil.copyfile(TEMPLATE, work)
        out = Path(f"{next_output(data['general'].get('project'))}.{kind}")
        result = Path(tmp) / f"result.{kind}"
        pythoncom.CoInitialize()
        xl = wb = ws = None
        try:
            xl = win32com.client.DispatchEx("Excel.Application")
            xl.Visible = False
            xl.DisplayAlerts = False
            wb = xl.Workbooks.Open(str(work), UpdateLinks=0)
            fill_workbook(wb, data)
            xl.CalculateFull()
            ws = wb.Worksheets(SHEET_E)
            check = {k: ws.Range(a).Value for k, a in
                     (("base", "K4"), ("prop", "K5"), ("saving", "K6"), ("points", "K8"), ("solarKwp", "Q6"))}
            # bỏ trang không chọn (2 trang không tham chiếu lẫn nhau)
            keep = [name for key, name in (("energy", SHEET_E), ("solar", SHEET_S)) if key in sheets]
            if "history" in sheets:
                keep.append(add_history_sheet(wb, data.get("history") or []))
            wb.Worksheets(keep[0]).Activate()
            ws = None
            for name in (SHEET_E, SHEET_S):
                if name not in keep:
                    wb.Worksheets(name).Delete()
            if kind == "xlsx":
                wb.SaveAs(str(result), 51)
            else:
                wb.ExportAsFixedFormat(0, str(result))
        finally:
            ws = None
            if wb is not None:
                wb.Close(False)
                wb = None
            if xl is not None:
                xl.Quit()
                xl = None
            pythoncom.CoUninitialize()
        shutil.copyfile(result, out)
    if open_folder:
        subprocess.Popen(f'explorer /select,"{out}"')
    return {"file": str(out), "name": out.name, "excel": check}


# ---------------------------------------------------------------- kho dự án
PROJECT_LOCK = threading.Lock()


def project_path(pid):
    if not re.fullmatch(r"[0-9a-f]{12}", str(pid or "")):
        raise ValueError("Invalid project id")
    return PROJECTS / f"{pid}.json"


def list_projects():
    items = []
    for f in PROJECTS.glob("*.json") if PROJECTS.exists() else []:
        try:
            general = json.loads(f.read_text(encoding="utf-8"))["general"]
        except (OSError, ValueError, KeyError):
            continue
        items.append({"id": f.stem, "name": str(general.get("project") or "").strip(), "modified": f.stat().st_mtime})
    return sorted(items, key=lambda p: p["modified"], reverse=True)


def save_project(pid, data):
    path = project_path(pid)
    if not isinstance(data, dict) or "general" not in data or "rows" not in data:
        raise ValueError("Invalid project data")
    with PROJECT_LOCK:
        PROJECTS.mkdir(exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(tmp, path)


def delete_project(pid):
    """Không xoá hẳn: chuyển vào projects/_deleted."""
    path = project_path(pid)
    with PROJECT_LOCK:
        if path.exists():
            trash = PROJECTS / "_deleted"
            trash.mkdir(exist_ok=True)
            os.replace(path, trash / path.name)


# ---------------------------------------------------------------- web server
class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(STATIC), **kwargs)

    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def local_host(self):
        return self.headers.get("Host") in (f"127.0.0.1:{PORT}", f"localhost:{PORT}")

    def send_json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if not self.local_host():
            return self.send_error(403)
        try:
            if self.path == "/api/meta":
                return self.send_json(load_meta())
            if self.path == "/api/projects":
                return self.send_json(list_projects())
            if self.path.startswith("/api/project?id="):
                path = project_path(self.path.split("=", 1)[1])
                return self.send_json(json.loads(path.read_text(encoding="utf-8")))
        except Exception as exc:
            return self.send_json({"error": str(exc)}, 500)
        return super().do_GET()

    def do_POST(self):
        # header riêng để trang web khác không gọi được vào app
        if not self.local_host() or self.headers.get("X-App") != "energy":
            return self.send_error(403)
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
            if self.path == "/api/export":
                return self.send_json(export(body["data"], body["kind"], body.get("sheets") or ["energy", "solar"]))
            if self.path == "/api/project/save":
                save_project(body["id"], body["data"])
                return self.send_json({"ok": True})
            if self.path == "/api/project/delete":
                delete_project(body["id"])
                return self.send_json({"ok": True})
            if self.path == "/api/quit":
                self.send_json({"ok": True})
                threading.Thread(target=self.server.shutdown, daemon=True).start()
                return None
            return self.send_error(404)
        except Exception as exc:
            traceback.print_exc() if sys.stderr else None
            return self.send_json({"error": str(exc)}, 500)


class Server(ThreadingHTTPServer):
    allow_reuse_address = False  # Windows: không cho 2 app cùng chiếm 1 cổng


def open_ui(url):
    """Mở app thành cửa sổ riêng bằng Chrome/Edge; không có thì dùng trình duyệt mặc định."""
    for root in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"):
        for sub in (r"Google\Chrome\Application\chrome.exe", r"Microsoft\Edge\Application\msedge.exe"):
            exe = Path(os.environ.get(root, "C:\\")) / sub
            if exe.is_file():
                subprocess.Popen([str(exe), f"--app={url}", "--start-maximized"])
                return
    webbrowser.open(url)


def main():
    url = f"http://127.0.0.1:{PORT}/"
    try:
        server = Server(("127.0.0.1", PORT), Handler)
    except OSError:
        open_ui(url)  # app đang chạy sẵn
        return
    if "--no-browser" not in sys.argv:
        threading.Timer(0.5, open_ui, [url]).start()
    server.serve_forever()


if __name__ == "__main__":
    try:
        main()
    except Exception:
        # chạy bằng pythonw nên không có console: hiện lỗi bằng hộp thoại
        import ctypes
        ctypes.windll.user32.MessageBoxW(0, traceback.format_exc(), "Energy Saving App - error", 0x10)
