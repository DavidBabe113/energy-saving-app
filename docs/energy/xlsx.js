/* Bản web: điền dữ liệu vào template.xlsx ngay trong trình duyệt (giữ nguyên form, logo, đồ thị).
   Giống fill_workbook trong app.py; Excel tự tính lại công thức khi mở file. */
'use strict';

const XlsxWeb = (() => {
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const FIRST_ROW = 37, TEMPLATE_LAST_ROW = 59;
  const enc = new TextEncoder(), dec = new TextDecoder();

  /* ---------- zip ---------- */
  const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

  async function unzip(buffer) {
    const b = new Uint8Array(buffer), v = new DataView(buffer);
    let end = b.length - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('Invalid template file');
    const count = v.getUint16(end + 10, true);
    let p = v.getUint32(end + 16, true);
    const files = new Map();
    for (let i = 0; i < count; i++) {
      const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
      const nameLen = v.getUint16(p + 28, true), extra = v.getUint16(p + 30, true), comment = v.getUint16(p + 32, true);
      const local = v.getUint32(p + 42, true);
      const name = dec.decode(b.subarray(p + 46, p + 46 + nameLen));
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const raw = b.subarray(start, start + size);
      files.set(name, method === 8 ? await pipe(raw, new DecompressionStream('deflate-raw')) : raw.slice());
      p += 46 + nameLen + extra + comment;
    }
    return files;
  }

  const CRC = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = bytes => {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  async function zip(files) {
    const parts = [], central = [];
    let offset = 0;
    for (const [name, data] of files) {
      const nameBytes = enc.encode(name), packed = await pipe(data, new CompressionStream('deflate-raw'));
      const head = new DataView(new ArrayBuffer(30));
      head.setUint32(0, 0x04034b50, true); head.setUint16(4, 20, true); head.setUint16(6, 0x0800, true); head.setUint16(8, 8, true);
      head.setUint16(12, 0x21, true); head.setUint32(14, crc32(data), true); head.setUint32(18, packed.length, true);
      head.setUint32(22, data.length, true); head.setUint16(26, nameBytes.length, true);
      const dir = new DataView(new ArrayBuffer(46));
      dir.setUint32(0, 0x02014b50, true); dir.setUint16(4, 20, true); dir.setUint16(6, 20, true);
      new Uint8Array(dir.buffer, 8, 20).set(new Uint8Array(head.buffer, 6, 20));
      dir.setUint32(24, data.length, true); dir.setUint16(28, nameBytes.length, true); dir.setUint32(42, offset, true);
      parts.push(head.buffer, nameBytes, packed);
      central.push(dir.buffer, nameBytes);
      offset += 30 + nameBytes.length + packed.length;
    }
    const size = central.reduce((s, x) => s + x.byteLength, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.size, true); end.setUint16(10, files.size, true);
    end.setUint32(12, size, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end.buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  /* ---------- xml ---------- */
  const parse = bytes => {
    const doc = new DOMParser().parseFromString(dec.decode(bytes), 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('Cannot read the template');
    return doc;
  };
  const serialize = doc => {
    const s = new XMLSerializer().serializeToString(doc);
    return enc.encode(s.startsWith('<?xml') ? s : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' + s);
  };
  const el = (doc, name, attrs = {}, text) => {
    const e = doc.createElementNS(NS, name);
    Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v));
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const kids = (node, name) => [...node.children].filter(c => c.localName === name);
  const colNumber = col => [...col].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
  const colName = n => (n > 26 ? colName(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + (n - 1) % 26);

  function sheet(doc) {
    const data = doc.getElementsByTagNameNS(NS, 'sheetData')[0];
    const rows = new Map(kids(data, 'row').map(r => [+r.getAttribute('r'), r]));
    function row(n) {
      if (!rows.has(n)) {
        const r = el(doc, 'row', { r: n });
        data.insertBefore(r, kids(data, 'row').find(x => +x.getAttribute('r') > n) || null);
        rows.set(n, r);
      }
      return rows.get(n);
    }
    function cell(ref) {
      const [, col, n] = /^([A-Z]+)(\d+)$/.exec(ref);
      const r = row(+n);
      const list = kids(r, 'c');
      let c = list.find(x => x.getAttribute('r') === ref);
      if (!c) {
        c = el(doc, 'c', { r: ref });
        r.insertBefore(c, list.find(x => colNumber(x.getAttribute('r').replace(/\d+/, '')) > colNumber(col)) || null);
      }
      return c;
    }
    /* number -> số; '=...' -> công thức; '' -> trống; còn lại -> chữ. literal = luôn là chữ */
    function set(ref, value, literal = false) {
      const c = cell(ref);
      c.textContent = '';
      c.removeAttribute('t');
      if (value === '' || value === null || value === undefined) return;
      if (typeof value === 'number') c.appendChild(el(doc, 'v', {}, String(value)));
      else if (!literal && String(value).startsWith('=')) c.appendChild(el(doc, 'f', {}, String(value).slice(1)));
      else {
        c.setAttribute('t', 'inlineStr');
        const is = el(doc, 'is'), t = el(doc, 't', {}, String(value).slice(0, 30000));
        t.setAttribute('xml:space', 'preserve');
        is.appendChild(t);
        c.appendChild(is);
      }
    }
    return { doc, data, row, set };
  }

  /* dời tham chiếu tương đối của công thức xuống delta dòng */
  const shift = (formula, delta) => formula.split('"').map((part, i) => (i % 2 ? part
    : part.replace(/(?<![A-Za-z_!.])(\$?[A-Z]{1,3})(\d+)(?![\d(A-Za-z_])/g, (m, col, n) => col + (+n + delta)))).join('"');

  /* thêm dòng DETAIL sau dòng 59: chép định dạng và công thức của dòng 59 */
  function extendRows(ws, last) {
    const masters = new Map();
    [...ws.doc.getElementsByTagNameNS(NS, 'f')].forEach(f => {
      if (f.getAttribute('t') === 'shared' && f.getAttribute('ref')) masters.set(f.getAttribute('si'), { row: +f.parentElement.getAttribute('r').replace(/^[A-Z]+/, ''), text: f.textContent });
    });
    const source = ws.row(TEMPLATE_LAST_ROW);
    const cells = kids(source, 'c').map(c => {
      const f = kids(c, 'f')[0];
      let text = null, from = TEMPLATE_LAST_ROW;
      if (f) {
        const m = f.getAttribute('t') === 'shared' && !f.textContent ? masters.get(f.getAttribute('si')) : null;
        text = m ? m.text : f.textContent;
        if (m) from = m.row;
      }
      return { col: c.getAttribute('r').replace(/\d+$/, ''), style: c.getAttribute('s'), text, from };
    });
    for (let n = TEMPLATE_LAST_ROW + 1; n <= last; n++) {
      const r = ws.row(n);
      [...source.attributes].forEach(a => { if (a.name !== 'r') r.setAttribute(a.name, a.value); });
      r.textContent = '';
      cells.forEach(x => {
        const c = el(ws.doc, 'c', { r: x.col + n });
        if (x.style) c.setAttribute('s', x.style);
        if (x.text) c.appendChild(el(ws.doc, 'f', {}, shift(x.text, n - x.from)));
        r.appendChild(c);
      });
    }
  }

  const num = v => Calc.num(v);
  const textOrDash = v => String(v ?? '').trim() || '-';
  const numberOrDash = v => (num(v) === null ? '-' : num(v));

  function fillRow(ws, r, row = {}) {
    const used = num(row.gfa) !== null;
    const given = (key, formula) => (num(row[key]) === null ? formula : num(row[key]));
    const zone = String(row.zone || '').trim();
    const prev = col => `=IF(ISNUMBER(D${r}),INDEX(${col}:${col},ROW()-1),"-")`;
    const lookup = c => `VLOOKUP(TRIM(C${r}),LPD_List!$A$2:$F$96,${c},FALSE)`;
    const rp = lookup(4), ra = lookup(5);
    const lps = `=IF(ISNUMBER(D${r}),IFERROR(IF(LEFT(TRIM(C${r}),8)="Office -",${rp}*D${r}+${ra}*N(E${r}),${rp}*N(E${r})+${ra}*D${r}),"-"),"-")`;
    const ratio = num(row.fanRatio) === null ? 0.95 : num(row.fanRatio);

    ws.set('C' + r, zone, true);
    ws.set('D' + r, used ? num(row.gfa) : '');
    ws.set('E' + r, given('people', `=IF(ISNUMBER(D${r}),IFERROR(ROUNDUP(D${r}*${lookup(6)}/100,0),"-"),"-")`));
    ws.set('F' + r, given('hours', r > FIRST_ROW ? prev('F') : ''));
    ws.set('G' + r, given('days', r > FIRST_ROW ? prev('G') : ''));
    const values = {
      I: given('lpdProp', `=IF(ISNUMBER(D${r}),H${r},"-")`),
      J: given('lightFactor', `=IF(ISNUMBER(D${r}),0.8,"-")`),
      K: given('equip', used ? '-' : ''),
      L: given('equipFactor', `=IF(ISNUMBER(D${r}),0.8,"-")`),
      M: numberOrDash(row.coolBaseW), N: numberOrDash(row.coolBaseCop), O: numberOrDash(row.coolPropW), P: numberOrDash(row.coolPropCop),
      Q: given('coolFactor', 0.45),
      R: given('lps', lps),
      S: `=IF(ISNUMBER(R${r}),R${r}*2.26/1000,"-")`,
      T: `=R${r}`,
      U: `=IF(ISNUMBER(S${r}),S${r}*${ratio},"-")`,
      V: given('ventFactor', `=IF(ISNUMBER(D${r}),1,"-")`),
    };
    Object.entries(values).forEach(([col, v]) => ws.set(col + r, v));
  }

  function fillEnergy(ws, general, rows) {
    const g = general;
    ws.set('D4', textOrDash(g.project), true);
    ws.set('D5', textOrDash(g.date), true);
    ws.set('D6', textOrDash(g.revision), true);
    ws.set('D9', numberOrDash(g.floors));
    ws.set('D12', g.buildingType || 'Nonresidential', true);
    ws.set('D13', g.heating || 'Electric / Other', true);
    ws.set('K7', g.rating || 'CS', true);
    ws.set('K9', num(g.otherProcess) === null ? '' : num(g.otherProcess));
    ws.set('Q4', numberOrDash(g.pointTarget));
    ws.set('Q10', numberOrDash(g.tmax));
    const last = Math.max(TEMPLATE_LAST_ROW, FIRST_ROW + rows.length - 1);
    if (last > TEMPLATE_LAST_ROW) {
      extendRows(ws, last);
      // kéo danh sách chọn Zone xuống các dòng mới
      [...ws.doc.getElementsByTagName('*')].filter(n => n.localName === 'sqref' && n.textContent === `C${FIRST_ROW}:C${TEMPLATE_LAST_ROW}`)
        .forEach(n => { n.textContent = `C${FIRST_ROW}:C${last}`; });
    }
    for (let i = 0; i <= last - FIRST_ROW; i++) fillRow(ws, FIRST_ROW + i, rows[i]);
  }

  function fillSolar(ws, s) {
    ws.set('F7', textOrDash(s.project), true);
    ws.set('F8', textOrDash(s.date), true);
    [['E13', 'transformer'], ['E14', 'cosPhi'], ['E15', 'hours'], ['E16', 'days'], ['E17', 'factorEquip'], ['E18', 'tmax'], ['E20', 'pointTarget'], ['E21', 'cost']]
      .forEach(([ref, key]) => ws.set(ref, numberOrDash(s[key])));
    if (s.standalone) {
      const saving = Math.min(99, Math.max(0, num(s.designSaving) || 0)) / 100;
      ws.set('E27', num(s.prop) === null ? '=IFERROR(E13*E14*E17*E15*E16,"-")' : num(s.prop));
      ws.set('E26', num(s.base) === null ? `=IFERROR(E27/(1-${saving}),"-")` : num(s.base));
    } else {
      ws.set('E26', numberOrDash(s.base));
      ws.set('E27', numberOrDash(s.prop));
    }
    ws.set('E22', s.rating === 'CS' ? 'CS' : 'NC', true);
  }

  /* trang in: A3 ngang, vừa 1 trang ngang (như bản trên máy) */
  function pageSetup(ws) {
    const doc = ws.doc, root = doc.documentElement;
    const one = name => kids(root, name)[0];
    let pr = one('sheetPr');
    if (!pr) { pr = el(doc, 'sheetPr'); root.insertBefore(pr, root.firstChild); }
    let fit = kids(pr, 'pageSetUpPr')[0];
    if (!fit) { fit = el(doc, 'pageSetUpPr'); pr.appendChild(fit); }
    fit.setAttribute('fitToPage', '1');
    const after = names => [...root.children].find(c => names.includes(c.localName)) || null;
    const tail = ['headerFooter', 'rowBreaks', 'colBreaks', 'customProperties', 'cellWatches', 'ignoredErrors', 'smartTags', 'drawing', 'legacyDrawing', 'legacyDrawingHF', 'picture', 'oleObjects', 'controls', 'webPublishItems', 'tableParts', 'extLst'];
    let margins = one('pageMargins');
    if (!margins) { margins = el(doc, 'pageMargins'); root.insertBefore(margins, after(['pageSetup', ...tail])); }
    Object.entries({ left: 0.25, right: 0.25, top: 0.33, bottom: 0.33, header: 0.2, footer: 0.2 }).forEach(([k, v]) => margins.setAttribute(k, v));
    let setup = one('pageSetup');
    if (!setup) { setup = el(doc, 'pageSetup'); root.insertBefore(setup, after(tail)); }
    setup.removeAttribute('scale');
    Object.entries({ paperSize: 8, orientation: 'landscape', fitToWidth: 1, fitToHeight: 0 }).forEach(([k, v]) => setup.setAttribute(k, v));
    let options = one('printOptions');
    if (!options) { options = el(doc, 'printOptions'); root.insertBefore(options, margins); }
    options.setAttribute('horizontalCentered', '1');
  }

  /* trang "History log": thêm một sheet mới */
  function addHistorySheet(files, workbook, rows) {
    const styles = parse(files.get('xl/styles.xml'));
    const list = name => styles.getElementsByTagNameNS(NS, name)[0];
    const push = (parent, node) => { parent.appendChild(node); parent.setAttribute('count', parent.children.length); return parent.children.length - 1; };
    const bold = el(styles, 'font');
    bold.append(el(styles, 'b'), el(styles, 'sz', { val: 9 }), el(styles, 'name', { val: 'Calibri' }));
    const plain = el(styles, 'font');
    plain.append(el(styles, 'sz', { val: 9 }), el(styles, 'name', { val: 'Calibri' }));
    const fontBold = push(list('fonts'), bold), fontPlain = push(list('fonts'), plain);
    const xf = (fontId, numFmtId) => {
      const x = el(styles, 'xf', { numFmtId, fontId, fillId: 0, borderId: 0, xfId: 0, applyFont: 1, applyNumberFormat: 1, applyAlignment: 1 });
      x.appendChild(el(styles, 'alignment', { vertical: 'top', wrapText: 1 }));
      return push(list('cellXfs'), x);
    };
    const style = { head: xf(fontBold, 0), text: xf(fontPlain, 0), number: xf(fontPlain, 3), percent: xf(fontPlain, 10) };
    files.set('xl/styles.xml', serialize(styles));

    const doc = new DOMParser().parseFromString(`<worksheet xmlns="${NS}"><sheetFormatPr defaultRowHeight="12"/><cols/><sheetData/><pageMargins left="0.25" right="0.25" top="0.4" bottom="0.4" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/></worksheet>`, 'application/xml');
    const cols = doc.getElementsByTagNameNS(NS, 'cols')[0];
    [5, 16, 9, 52, 36, 28, 14, 14, 9, 8, 10].forEach((width, i) => cols.appendChild(el(doc, 'col', { min: i + 1, max: i + 1, width, customWidth: 1 })));
    const ws = sheet(doc);
    const heads = ['No.', 'Time', 'Revision', 'Changes', 'Issue log', 'My note', 'Baseline (kWh)', 'Proposed (kWh)', '% Saving', 'Point', 'Solar (kWp)'];
    [heads, ...rows].forEach((line, i) => line.slice(0, 11).forEach((value, c) => {
      const ref = colName(c + 1) + (i + 1);
      ws.set(ref, typeof value === 'number' ? value : String(value ?? ''), true);
      const kind = i === 0 ? 'head' : c === 6 || c === 7 || c === 10 ? 'number' : c === 8 ? 'percent' : 'text';
      ws.row(i + 1).querySelector(`[r="${ref}"]`).setAttribute('s', style[kind]);
    }));
    files.set('xl/worksheets/sheet99.xml', serialize(doc));

    const rels = parse(files.get('xl/_rels/workbook.xml.rels'));
    const rel = rels.createElementNS(rels.documentElement.namespaceURI, 'Relationship');
    rel.setAttribute('Id', 'rIdHistory');
    rel.setAttribute('Type', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet');
    rel.setAttribute('Target', 'worksheets/sheet99.xml');
    rels.documentElement.appendChild(rel);
    files.set('xl/_rels/workbook.xml.rels', serialize(rels));

    const types = parse(files.get('[Content_Types].xml'));
    const override = types.createElementNS(types.documentElement.namespaceURI, 'Override');
    override.setAttribute('PartName', '/xl/worksheets/sheet99.xml');
    override.setAttribute('ContentType', 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml');
    types.documentElement.appendChild(override);
    files.set('[Content_Types].xml', serialize(types));

    const sheets = workbook.getElementsByTagNameNS(NS, 'sheets')[0];
    const node = el(workbook, 'sheet', { name: 'History log', sheetId: 99 });
    node.setAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'r:id', 'rIdHistory');
    sheets.appendChild(node);
  }

  async function build(template, data, selected) {
    const files = await unzip(template);
    const workbook = parse(files.get('xl/workbook.xml'));
    const rels = parse(files.get('xl/_rels/workbook.xml.rels'));
    const pathOf = name => {
      const node = [...workbook.getElementsByTagNameNS(NS, 'sheet')].find(s => s.getAttribute('name') === name);
      const id = node.getAttribute('r:id');
      const target = [...rels.documentElement.children].find(r => r.getAttribute('Id') === id).getAttribute('Target');
      return 'xl/' + target.replace(/^\/?xl\//, '');
    };
    const energyPath = pathOf('Energy Calculation'), solarPath = pathOf('LEED - Solar');
    const energy = sheet(parse(files.get(energyPath))), solar = sheet(parse(files.get(solarPath)));
    fillEnergy(energy, data.general, data.rows);
    fillSolar(solar, data.solar);
    pageSetup(energy);
    const docs = new Map([[energyPath, energy.doc], [solarPath, solar.doc]]);

    // bỏ số đã tính sẵn của mọi công thức để Excel tính lại
    for (const name of files.keys()) {
      if (!/^xl\/worksheets\/sheet\d+\.xml$/.test(name)) continue;
      const doc = docs.get(name) || parse(files.get(name));
      [...doc.getElementsByTagNameNS(NS, 'f')].forEach(f => {
        const c = f.parentElement;
        kids(c, 'v').forEach(v => v.remove());
        c.removeAttribute('t');
      });
      files.set(name, serialize(doc));
    }
    files.delete('xl/calcChain.xml');
    for (const name of ['xl/_rels/workbook.xml.rels', '[Content_Types].xml']) {
      files.set(name, enc.encode(dec.decode(files.get(name)).replace(/<(Relationship|Override) [^>]*calcChain[^>]*\/>/g, '')));
    }

    // vùng in theo số dòng
    const printLast = Math.max(51, FIRST_ROW + data.rows.length - 1);
    [...workbook.getElementsByTagNameNS(NS, 'definedName')].forEach(d => {
      if (d.getAttribute('name') === '_xlnm.Print_Area' && d.textContent.startsWith("'Energy Calculation'")) d.textContent = `'Energy Calculation'!$B$1:$AD$${printLast}`;
    });

    // lặp lại tiêu đề bảng DETAIL ở mỗi trang
    const names = workbook.getElementsByTagNameNS(NS, 'definedNames')[0];
    const index = [...workbook.getElementsByTagNameNS(NS, 'sheet')].findIndex(x => x.getAttribute('name') === 'Energy Calculation');
    if (names) names.appendChild(el(workbook, 'definedName', { name: '_xlnm.Print_Titles', localSheetId: index }, "'Energy Calculation'!$34:$36"));

    if (selected.includes('history')) addHistorySheet(files, workbook, data.history || []);
    // trang không chọn thì ẩn đi
    const keep = { energy: 'Energy Calculation', solar: 'LEED - Solar', history: 'History log' };
    const visible = selected.map(k => keep[k]);
    const nodes = [...workbook.getElementsByTagNameNS(NS, 'sheet')];
    nodes.forEach(s => {
      if (visible.includes(s.getAttribute('name'))) s.removeAttribute('state');
      else s.setAttribute('state', 'hidden');
    });
    const active = nodes.findIndex(s => !s.getAttribute('state'));
    const view = workbook.getElementsByTagNameNS(NS, 'workbookView')[0];
    if (view) { view.setAttribute('activeTab', active); view.setAttribute('firstSheet', active); }
    let calc = workbook.getElementsByTagNameNS(NS, 'calcPr')[0];
    if (!calc) { calc = el(workbook, 'calcPr'); workbook.documentElement.appendChild(calc); }
    calc.setAttribute('fullCalcOnLoad', '1');
    files.set('xl/workbook.xml', serialize(workbook));

    // chỉ một tab được chọn
    for (const name of files.keys()) {
      if (!/^xl\/worksheets\/sheet\d+\.xml$/.test(name)) continue;
      files.set(name, enc.encode(dec.decode(files.get(name)).replace(/ tabSelected="(1|true)"/g, '')));
    }
    return zip(files);
  }

  return { build };
})();
