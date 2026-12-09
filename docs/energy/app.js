'use strict';
const STORE = 'gv-energy-saving-v1';   // bản cũ lưu trong trình duyệt, chỉ dùng để chuyển sang
const LAST = 'gv-energy-saving-last';
let currentId = null;
let saveTimer = null;
let saveChain = Promise.resolve();
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (v, d = 0) => (v === null || v === undefined || v === '' ? '-' : typeof v !== 'number' ? v
  : v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
const pct = v => fmt(v * 100, 1) + '%';
const COLORS = ['#0a84ff', '#ff9f0a', '#5e5ce6', '#30c759', '#8e8e93'];

let META = null;
let data = null;

/* ---------- định nghĩa form: [key, nhãn, kiểu, lựa chọn] ---------- */
/* loại hình dự án, dùng để dò / lọc ở danh sách */
const PROJECT_TYPES = ['Office', 'Retail', 'Factory', 'Warehouse', 'Residential', 'Hotel', 'Hospital', 'School', 'Data center', 'Mixed-use', 'Other'];
const GENERAL = [
  ['project', 'Project'], ['projectType', 'Project type', 'sel', [['', '- Select -'], ...PROJECT_TYPES]], ['date', 'Date', 'date'], ['=revision', 'Revision (auto)'],
  ['=gfa', 'Total GFA (m2)'], ['=people', 'Total People'], ['floors', 'Number of floors', 'num'],
  ['=conditioned', 'Conditioned area (m2)'], ['=nonConditioned', 'Non-conditioned area (m2)'],
  ['buildingType', 'Building type', 'sel', ['Nonresidential', 'Residential', 'Heated-only storage']],
  ['heating', 'Heating source', 'sel', ['Electric / Other', 'Fossil fuel']],
  ['=system', 'Baseline HVAC system'],
];
const RESULTS = [
  ['=base', 'Baseline (kWh/year)'], ['=prop', 'Proposed (kWh/year)'], ['=saving', '% Saving - no solar'],
  ['rating', 'Rating', 'sel', Calc.RATINGS], ['=points', 'Point'],
  ['otherProcess', 'Other process (kWh/year)', 'num'],
];
const TARGET = [
  ['pointTarget', 'Point target', 'num'], ['=target', '% Saving target'], ['=solarKwp', 'Solar require (kWp)'],
  ['=solarCover', '% Solar cover'], ['=savingSolar', '% Saving - with solar'], ['=pointsSolar', 'Point - with solar'],
  ['tmax', 'PV Tmax (hours/year)', 'num'],
];
const SOLAR_HEAD = [['project', 'Project'], ['date', 'Date', 'date']];
const FROM_ENERGY = 'energy';
const STANDALONE = 'standalone';
const SOURCES = [[FROM_ENERGY, 'From Energy Calculation'], [STANDALONE, 'Standalone (auto calculate)']];
/* dự án cũ lưu nguồn dữ liệu bằng chữ tiếng Việt */
const sourceKey = v => (v === STANDALONE || String(v).startsWith('Độc lập') ? STANDALONE : FROM_ENERGY);
const SOLAR_INPUT = [
  ['source', 'Data source', 'sel', SOURCES],
  ['transformer', 'Transformer Capacity (kVA)', 'num'], ['cosPhi', 'Cos Phi', 'num'],
  ['hours', 'Working hours / day', 'num'], ['days', 'Working days / year', 'num'],
  ['factorEquip', 'Factor equipment', 'num'], ['tmax', 'Tmax (hours/year)', 'num'],
  ['pointTarget', 'EA Performance Points target', 'num'], ['cost', 'Solar panel cost (USD/kWp)', 'num'],
  ['rating', 'Rating system', 'sel', ['NC', 'CS']],
  ['designSaving', 'Design saving vs Baseline, % (standalone mode)', 'num'],
  ['base', 'Baseline Energy Consumption (kWh/year)', 'num'], ['prop', 'Annual Energy Consumption - Proposed (kWh)', 'num'],
];
const SOLAR_RESULTS = [
  ['points', 'EA Performance Points (current design)', v => fmt(v)],
  ['saving', 'Energy saving (current design)', pct],
  ['target', 'Target saving with On-Site Renewable Energy', pct],
  ['withRe', 'Annual Energy Consumption with On-Site Renewable Energy (kWh)', v => fmt(v)],
  ['onSite', 'ON-SITE RENEWABLE ENERGY (kWh/year)', v => fmt(v)],
  ['cover', 'Percentage Renewable Energy cover', pct],
  ['kwp', 'PV Solar capacity requirement (kWp)', v => fmt(v)],
  ['area', 'PV Solar installing area (m2)', v => fmt(v)],
  ['cost', 'PV Solar Cost Estimate (USD)', v => fmt(v)],
  ['pointsPv', 'EA Performance Points with PV Solar', v => fmt(v)],
];

/* bảng DETAIL: key = ô nhập, '=X' = cột tính (chữ cột Excel); auto = cột gợi ý hiện mờ */
const COLS = [
  { k: 'zone', t: 'Zone', g: '', cls: 'zone' },
  { k: 'gfa', t: 'GFA', g: '' },
  { k: 'people', t: 'People', g: '', auto: 'E' },
  { k: 'hours', t: 'hours/day', g: 'Operation Schedule', auto: 'F' },
  { k: 'days', t: 'days/year', g: 'Operation Schedule', auto: 'G' },
  { k: '=H', t: 'Base W/m2', g: 'Lighting (LPD)', d: 1 },
  { k: 'lpdProp', t: 'Prop W/m2', g: 'Lighting (LPD)', auto: 'I' },
  { k: 'lightFactor', t: 'Factor', g: 'Lighting (LPD)', auto: 'J' },
  { k: 'equip', t: 'W/m2', g: 'Equipment' },
  { k: 'equipFactor', t: 'Factor', g: 'Equipment', auto: 'L' },
  { k: 'coolBaseW', t: 'Base W/m2', g: 'Air-conditioning' },
  { k: 'coolBaseCop', t: 'Base COP', g: 'Air-conditioning' },
  { k: 'coolPropW', t: 'Prop W/m2', g: 'Air-conditioning' },
  { k: 'coolPropCop', t: 'Prop COP', g: 'Air-conditioning' },
  { k: 'coolFactor', t: 'Factor', g: 'Air-conditioning', auto: 'Q' },
  { k: 'lps', t: 'Base LPS', g: 'Ventilation', auto: 'R' },
  { k: '=S', t: 'Base fans kW', g: 'Ventilation', d: 2 },
  { k: 'fanRatio', t: 'Prop/Base fan', g: 'Ventilation', auto: 'fanRatio' },
  { k: '=U', t: 'Prop fans kW', g: 'Ventilation', d: 2 },
  { k: 'ventFactor', t: 'Factor', g: 'Ventilation', auto: 'V' },
  { k: '=W', t: 'Lighting', g: 'Baseline (kWh/year)' }, { k: '=X', t: 'Equipment', g: 'Baseline (kWh/year)' },
  { k: '=Y', t: 'Cooling', g: 'Baseline (kWh/year)' }, { k: '=Z', t: 'Ventilation', g: 'Baseline (kWh/year)' },
  { k: '=AA', t: 'Lighting', g: 'Proposed (kWh/year)' }, { k: '=AB', t: 'Equipment', g: 'Proposed (kWh/year)' },
  { k: '=AC', t: 'Cooling', g: 'Proposed (kWh/year)' }, { k: '=AD', t: 'Ventilation', g: 'Proposed (kWh/year)' },
];
const INPUT_KEYS = COLS.filter(c => c.k[0] !== '=').map(c => c.k);
const GROUP_CLASS = { 'Lighting (LPD)': 'g-light', Equipment: 'g-equip', 'Air-conditioning': 'g-ac', Ventilation: 'g-vent', 'Baseline (kWh/year)': 'g-kwh', 'Proposed (kWh/year)': 'g-kwh' };

/* ---------- dữ liệu ---------- */
function today() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
}
const newRow = () => Object.fromEntries(INPUT_KEYS.map(k => [k, '']));
function blank() {
  return {
    history: [],
    general: { project: '', projectType: '', date: today(), revision: 'Rev01', floors: '', buildingType: 'Nonresidential', heating: 'Electric / Other', rating: 'CS', otherProcess: '', pointTarget: 18, tmax: 1100 },
    rows: Array.from({ length: 5 }, (_, i) => ({ ...newRow(), ...(i === 0 ? { hours: 8, days: 313 } : {}) })),
    solar: { source: FROM_ENERGY, designSaving: 0, preparedBy: '', checkedBy: '', project: '', date: today(), transformer: '', cosPhi: 0.8, hours: '', days: '', factorEquip: 0.35, tmax: 1100, pointTarget: 18, cost: 800, rating: 'NC', base: '', prop: '' },
  };
}
function normalise(d) {
  const b = blank();
  if (!d || !Array.isArray(d.rows)) throw new Error(t('Not a valid project file'));
  const general = { ...b.general, ...d.general };
  // dự án cũ có 2 ô Other riêng: gộp thành Other process
  if (String(general.otherProcess).trim() === '') general.otherProcess = general.otherBase || general.otherProp || '';
  delete general.otherBase;
  delete general.otherProp;
  const solar = { ...b.solar, ...d.solar };
  solar.source = sourceKey(solar.source);
  // bản cũ có nút khoá: bỏ khoá, số lấy tự động thì trở lại tự động
  ['base', 'prop'].forEach(k => {
    if (solar[k + 'Auto']) solar[k] = '';
    delete solar[k + 'Lock'];
    delete solar[k + 'Auto'];
  });
  return {
    history: (Array.isArray(d.history) ? d.history : []).map(upgradeEntry),
    general,
    rows: d.rows.length ? d.rows.map(r => ({ ...newRow(), ...r })) : b.rows,
    solar,
  };
}

/* ---------- kho dự án: tự lưu vào thư mục projects của app ---------- */
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, '0')).join('');
const persist = () => {
  clearTimeout(saveTimer);
  $('#saved').textContent = t('Saving...');
  saveTimer = setTimeout(flush, 600);
};
function flush(leaving = false) {
  if (saveTimer === null) return saveChain;
  clearTimeout(saveTimer);
  saveTimer = null;
  const body = JSON.stringify({ id: currentId, data });
  saveChain = saveChain.then(async () => {
    try {
      const keepalive = leaving && new Blob([body]).size < 60000;
      const res = await fetch('/api/project/save', { method: 'POST', keepalive, headers: { 'Content-Type': 'application/json', 'X-App': 'energy' }, body });
      if (!res.ok) throw new Error((await res.json()).error);
      $('#saved').textContent = t('Saved {time}', { time: new Date().toLocaleTimeString('en-GB') });
      await refreshList();
    } catch (err) {
      $('#saved').textContent = '';
      status(t('NOT saved (is the app closed?): {error}', { error: err.message }), 'err');
    }
  });
  return saveChain;
}
async function refreshList() {
  const list = await (await fetch('/api/projects')).json();
  const seen = {};
  $('#projectList').innerHTML = list.map(p => {
    const name = p.name || t('(untitled)');
    seen[name] = (seen[name] || 0) + 1;
    return `<option value="${p.id}">${esc(name)}${seen[name] > 1 ? ' (' + seen[name] + ')' : ''}</option>`;
  }).join('');
  $('#projectList').value = currentId;
  updateProjectBar();
  return list;
}
async function openProject(id) {
  if (data && currentId !== id) autoRecord();
  await flush();
  const res = await fetch('/api/project?id=' + id);
  const loaded = await res.json();
  if (!res.ok) throw new Error(loaded.error);
  data = normalise(loaded);
  currentId = id;
  before = null;
  localStorage.setItem(LAST, id);
  status('');
  renderAll(false);
  startTracking();
  await refreshList();
  $('#saved').textContent = '';
  if (currentView === 'projects') renderProjects();
}
async function createProject(content) {
  if (data) autoRecord();
  await flush();
  data = normalise(content);
  currentId = newId();
  before = null;
  localStorage.setItem(LAST, currentId);
  status('');
  renderAll();      // renderAll -> persist
  startTracking();
  // dự án tạo ra đã có số liệu (ví dụ, nhân bản, nhập file): lưu luôn bản Rev01
  if (!data.history.length && data.rows.some(r => Calc.num(r.gfa) !== null)) addHistory('Save');
  await flush();
  if (currentView === 'projects') renderProjects();
}

/* dòng gửi đi export: bỏ các dòng trống ở cuối, dòng không có GFA không tính */
function trimmedData() {
  const rows = data.rows.slice();
  const empty = r => !String(r.zone).trim() && Calc.num(r.gfa) === null;
  while (rows.length && empty(rows[rows.length - 1])) rows.pop();
  // độc lập: gửi ô trống để file Excel giữ công thức tự tính
  const solar = data.solar.source === STANDALONE ? { ...data.solar, standalone: true } : { ...solarData(data, Calc.calcEnergy(data, META)), standalone: false };
  return { general: data.general, rows, solar };
}

/* ngày lưu dạng dd/mm/yyyy; ô lịch của trình duyệt dùng yyyy-mm-dd */
const toIso = v => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(v || '').trim());
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
};
const fromIso = v => v.split('-').reverse().join('/');

/* ---------- dựng form ---------- */
function buildForm(sel, defs, obj) {
  const box = $(sel);
  box.innerHTML = defs.map(([k, label, type, opts]) => {
    let ctl;
    if (k[0] === '=') ctl = `<output data-out="${k.slice(1)}"></output>`;
    else if (type === 'sel') ctl = `<select data-k="${k}">${opts.map(o => {
      const [value, text] = Array.isArray(o) ? o : [o, o];
      return `<option value="${esc(value)}">${esc(t(text))}</option>`;
    }).join('')}</select>`;
    else if (type === 'date') ctl = `<input type="date" data-k="${k}">`;
    else ctl = `<input data-k="${k}"${type === 'num' ? ' inputmode="decimal" data-num' : ''} autocomplete="off">`;
    return `<label><span data-label="${k}">${esc(t(label))}</span>${ctl}</label>`;
  }).join('');
  box.querySelectorAll('[data-k]').forEach(el => {
    const date = el.type === 'date';
    el.value = date ? toIso(obj()[el.dataset.k]) : obj()[el.dataset.k] ?? '';
    // bấm vào bất kỳ đâu trong ô là xổ lịch (có nút Today)
    if (date) el.addEventListener('click', () => { try { el.showPicker(); } catch { /* trình duyệt cũ */ } });
    el.addEventListener('input', () => { obj()[el.dataset.k] = el.value.trim() === '' ? '' : date ? fromIso(el.value) : el.value; refresh(); });
  });
}

function buildTable() {
  const groups = [];
  COLS.forEach(c => {
    const last = groups[groups.length - 1];
    if (last && last.g === c.g && c.g) last.n++; else groups.push({ g: c.g, n: 1, t: c.t });
  });
  const head1 = '<tr><th rowspan="2" class="no">No.</th><th rowspan="2" class="tools"></th>' + groups.map(g => g.g
    ? `<th colspan="${g.n}" class="${GROUP_CLASS[g.g] || ''}">${t(g.g)}</th>`
    : `<th rowspan="2">${t(g.t)}</th>`).join('') + '</tr>';
  const head2 = '<tr>' + COLS.filter(c => c.g).map(c => `<th>${c.t}</th>`).join('') + '</tr>';
  const body = data.rows.map((row, i) => `<tr data-row="${i}"><td class="no">${i + 1}</td><td class="tools"><button data-act="add" title="${t('Insert an empty row below')}">+</button><button data-act="dup" title="${t('Duplicate row')}">⧉</button><button data-act="del" title="${t('Delete row')}">✕</button></td>` + COLS.map((c, j) => {
    if (c.k[0] === '=') return `<td class="calc" data-cell="${c.k.slice(1)}"></td>`;
    const list = c.k === 'zone' ? ' list="zones"' : ' inputmode="decimal" data-num';
    return `<td class="${c.cls || ''}"><input data-col="${j}" data-k="${c.k}" value="${esc(row[c.k])}"${list} autocomplete="off"></td>`;
  }).join('') + `</tr>`).join('');
  const foot = `<tr><td class="add" colspan="2"><button data-act="append" title="${t('Add a row at the bottom')}">${t('+ Add row')}</button></td>` + COLS.map(c => `<td class="${c.k === 'zone' ? 'zone' : 'calc'}" data-total="${c.k.replace('=', '')}">${c.k === 'zone' ? t('TOTAL') : ''}</td>`).join('') + '</tr>';
  $('#detail').innerHTML = `<thead>${head1}${head2}</thead><tbody>${body}</tbody><tfoot>${foot}</tfoot>`;
}

/* ---------- chart ---------- */
/* % saving của Proposed so với Baseline theo từng end use; âm = tốn hơn baseline */
function savingBars(r) {
  const list = [...r.endUse, { name: 'Total', base: r.base, prop: r.prop }];
  return list.map(e => {
    const v = e.base ? (e.base - e.prop) / e.base : null;
    const width = v === null ? 0 : Math.min(1, Math.abs(v)) * 100;
    const color = v !== null && v < 0 ? '#ff453a' : e.name === 'Total' ? '#30c759' : '#0a84ff';
    return `<div class="bar${e.name === 'Total' ? ' total' : ''}"><span>${e.name}</span><div><i style="width:${width}%;background:${color}"></i></div><b${v !== null && v < 0 ? ' class="worse"' : ''}>${v === null ? '-' : pct(v)}</b></div>`;
  }).join('');
}
const bars = items => items.map(([name, v, color]) => `<div class="bar"><span>${name}</span><div><i style="width:${Math.max(0, Math.min(1, v)) * 100}%;background:${color}"></i></div><b>${pct(v)}</b></div>`).join('');

function compare(r) {
  const list = [...r.endUse, { name: 'Total', base: r.base, prop: r.prop }];
  const saved = e => (e.base ? pct((e.base - e.prop) / e.base) : '-');
  $('#compareTable').innerHTML = '<table class="cmp"><thead><tr><th>End use</th><th>Baseline</th><th>Proposed</th><th>Saving (kWh)</th><th>% Saving</th></tr></thead><tbody>'
    + list.map(e => `<tr class="${e.name === 'Total' ? 'total' : ''}"><td>${e.name}</td><td>${fmt(e.base)}</td><td>${fmt(e.prop)}</td><td>${fmt(e.base - e.prop)}</td><td class="${e.base - e.prop > 0.5 ? 'good' : e.prop - e.base > 0.5 ? 'worse' : ''}">${saved(e)}</td></tr>`).join('')
    + '</tbody></table>';
  const max = Math.max(1, ...r.endUse.map(e => Math.max(e.base, e.prop)));
  const column = (v, cls, label) => `<i class="${cls}" style="height:${Math.max(0, v) / max * 100}%" title="${label}: ${fmt(v)} kWh"><em>${v ? fmt(v / 1000, 1) : ''}</em></i>`;
  $('#chartCompare').innerHTML = '<div class="legend"><span><i class="b"></i>Baseline</span><span><i class="p"></i>Proposed</span><small>' + t('Values on bars: MWh/year') + '</small></div><div class="columns">'
    + r.endUse.map(e => `<div class="group"><div class="pair">${column(e.base, 'b', 'Baseline')}${column(e.prop, 'p', 'Proposed')}</div><span>${e.name}</span></div>`).join('')
    + '</div>';
}

/* Baseline / Proposed của Solar (ô trống = tự tính, gõ đè nếu cần)
   - lấy từ Energy Calculation: dùng kết quả tab Energy
   - độc lập: Proposed = kVA x cosPhi x factor x giờ x ngày; Baseline = Proposed / (1 - % saving) */
function solarData(d, r) {
  const s = { ...d.solar };
  const round = v => (v === null || !isFinite(v) ? '' : Math.round(v * 100) / 100);
  const blankValue = v => String(v ?? '').trim() === '';
  if (s.source === STANDALONE) {
    const parts = ['transformer', 'cosPhi', 'factorEquip', 'hours', 'days'].map(k => Calc.num(s[k]));
    if (blankValue(s.prop)) s.prop = parts.includes(null) ? '' : round(parts.reduce((p, x) => p * x, 1));
    const prop = Calc.num(s.prop), saving = Math.min(99, Math.max(0, Calc.num(s.designSaving) || 0));
    if (blankValue(s.base)) s.base = prop === null ? '' : round(prop / (1 - saving / 100));
  } else {
    s.project = d.general.project;
    s.date = d.general.date;
    if (blankValue(s.base)) s.base = r.base ? round(r.base) : '';
    if (blankValue(s.prop)) s.prop = r.base ? round(r.prop) : '';
  }
  return s;
}

function solarCompare(s) {
  const rows = [
    ['Baseline', s.base, null, null, '#8e8e93'],
    ['Without solar', s.prop, s.saving, s.points, '#0a84ff'],
    ['With solar', s.energyPv, s.savingPv, s.pointsPv, '#30c759'],
  ];
  const max = Math.max(1, s.base, s.prop);
  $('#solarTable').innerHTML = '<table class="cmp"><thead><tr><th>Case</th><th>Energy (kWh/year)</th><th>% Saving</th><th>EA Points</th></tr></thead><tbody>'
    + rows.map(([n, e, sv, p]) => `<tr><td>${t(n)}</td><td>${fmt(e)}</td><td>${sv === null ? '-' : pct(sv)}</td><td>${p === null ? '-' : p}</td></tr>`).join('')
    + '</tbody></table>';
  $('#solarChart').innerHTML = '<div class="columns three">'
    + rows.map(([n, e, , , color]) => `<div class="group"><div class="pair"><i style="height:${e / max * 100}%;background:${color}"><em>${fmt(e)}</em></i></div><span>${t(n)}</span></div>`).join('')
    + '</div>';
}

/* Tóm tắt trực tiếp: so với số liệu lúc vừa bấm vào ô đang sửa */
let before = null;      // mốc so sánh
let latest = null;      // số hiện tại
function kpi(r) {
  latest = { saving: r.saving, prop: r.prop, base: r.base, points: typeof r.points === 'number' ? r.points : 0, text: String(r.points) };
  if (!before) before = latest;
  const item = (label, value, diff, format) => {
    const changed = Math.abs(diff) > (format === 'pct' ? 0.0005 : 0.5);
    const amount = format === 'pct' ? fmt(Math.abs(diff) * 100, 1) + '%' : fmt(Math.abs(diff));
    const note = changed ? `<small class="${diff > 0 ? 'good' : 'worse'}">${diff > 0 ? '▲' : '▼'} ${amount}</small>` : `<small>${t('unchanged')}</small>`;
    return `<div><span>${label}</span><b>${value}</b>${note}</div>`;
  };
  energyScores(r);
  $('#kpi').innerHTML = item('% Saving', pct(r.saving), latest.saving - before.saving, 'pct')
    + item('Proposed (kWh)', fmt(r.prop), latest.prop - before.prop, 'num')
    + item('Baseline (kWh)', fmt(r.base), latest.base - before.base, 'num');
}

/* 2 thẻ điểm nổi bật: không solar / có solar */
function scoreCards(sel, plain, pv) {
  const card = (cls, title, d) => `<div class="score ${cls}"><span>${title}</span><b>${typeof d.points === 'number' ? d.points : '–'}</b>`
    + `<em>${t(typeof d.points === 'number' ? 'points' : d.points === '-' ? 'no data yet' : 'Prerequisite not met')}</em>`
    + `<p>Saving <strong>${pct(d.saving)}</strong></p>${d.note || ''}</div>`;
  $(sel).innerHTML = card('plain', t('No solar'), plain) + card('pv', t('With solar'), pv);
}
function energyScores(r) {
  const diff = latest.points - before.points;
  const change = diff ? `<p class="chg ${diff > 0 ? 'good' : 'worse'}">${diff > 0 ? '▲' : '▼'} ${Math.abs(diff)} ${t('points')}</p>` : '';
  scoreCards('#scoreEnergy', { points: r.points, saving: r.saving, note: `<p>Rating ${r.rating}</p>${change}` },
    { points: r.base ? r.pointsSolar : '-', saving: r.base ? r.savingSolar : 0, note: `<p>PV ${fmt(r.solarKwp)} kWp</p>` });
}

/* Vẽ lại đồ thị nhưng cho cột chạy từ giá trị cũ sang giá trị mới */
function animateCharts(draw) {
  const bars = () => [...document.querySelectorAll('.pane.right .pair i, .pane.right .bar i')];
  const old = bars().map(el => [el.style.height, el.style.width]);
  draw();
  const now = bars();
  if (now.length !== old.length) return;
  const target = now.map(el => [el.style.height, el.style.width]);
  now.forEach((el, i) => { el.style.transition = 'none'; [el.style.height, el.style.width] = old[i]; });
  void document.body.offsetWidth;
  now.forEach((el, i) => { el.style.transition = 'height .45s ease, width .45s ease'; [el.style.height, el.style.width] = target[i]; });
}

/* ---------- tính và hiển thị ---------- */
function refresh(save = true) {
  if (save) { persist(); scheduleAuto(); document.querySelectorAll('main').forEach(m => m.classList.add('typing')); }
  const r = Calc.calcEnergy(data, META);
  const view = {
    revision: data.general.revision || 'Rev01', gfa: fmt(r.gfa), people: fmt(r.people), conditioned: fmt(r.conditioned), nonConditioned: fmt(r.nonConditioned), system: r.system,
    base: fmt(r.base), prop: fmt(r.prop), saving: pct(r.saving), points: String(r.points),
    target: pct(r.target), solarKwp: fmt(r.solarKwp), solarCover: pct(r.solarCover), savingSolar: pct(r.savingSolar), pointsSolar: String(r.pointsSolar),
  };
  document.querySelectorAll('#tab-energy [data-out]').forEach(o => { o.textContent = view[o.dataset.out]; });
  $('[data-label="pointTarget"]').textContent = `${t('Point target')} (max ${r.maxPoints})`;

  kpi(r);
  animateCharts(() => {
  compare(r);
  $('#chartUseSaving').innerHTML = savingBars(r);
  $('#chartShare').innerHTML = bars(r.endUse.map((e, i) => [e.name, e.share, COLORS[i]]));
  $('#chartSaving').innerHTML = bars([
    ['Baseline', r.base ? 1 : 0, '#8e8e93'],
    [t('No solar'), r.base ? 1 - r.saving : 0, '#0a84ff'],
    [t('With solar'), r.base ? Math.max(0, 1 - r.savingSolar) : 0, '#30c759'],
  ]);
  });

  const totals = { gfa: r.gfa, people: r.people };
  ['W', 'X', 'Y', 'Z', 'AA', 'AB', 'AC', 'AD'].forEach(c => { totals[c] = r.rows.reduce((p, o) => p + (o[c] || 0), 0); });
  document.querySelectorAll('#detail [data-total]').forEach(td => {
    if (td.dataset.total in totals) td.textContent = fmt(totals[td.dataset.total]);
  });

  document.querySelectorAll('#detail tbody tr').forEach(tr => {
    const i = +tr.dataset.row, o = r.rows[i], row = data.rows[i];
    tr.querySelectorAll('[data-cell]').forEach(td => {
      const c = td.dataset.cell;
      td.textContent = fmt(o[c], c === 'H' ? 1 : c === 'S' || c === 'U' ? 2 : 0);
    });
    tr.querySelectorAll('input[data-k]').forEach(inp => {
      const col = COLS[+inp.dataset.col];
      if (col.auto) {
        const v = o.used ? o[col.auto] : null;
        inp.placeholder = v === null ? '' : String(Math.round(v * 100) / 100);
      }
      const bad = inp.dataset.k === 'zone'
        ? inp.value.trim() !== '' && !Calc.findZone(META, inp.value)
        : inp.value.trim() !== '' && inp.value.trim() !== '-' && Calc.num(inp.value) === null;
      inp.classList.toggle('bad', bad);
      inp.title = bad ? t(inp.dataset.k === 'zone' ? 'Not in the ASHRAE list: no baseline LPD and no auto LPS' : 'Not a number') : (inp.dataset.k === 'zone' ? row.zone : '');
    });
  });

  const input = solarData(data, r);
  const alone = input.source === STANDALONE;
  $('#btnPull').hidden = alone;
  ['project', 'date'].forEach(k => {
    const el = $(`#solarHead [data-k="${k}"]`);
    const value = k === 'date' ? toIso(input[k]) : input[k] ?? '';
    if (el.value !== value) el.value = value;
    el.disabled = !alone;
    el.title = alone ? '' : t('Taken from the Energy Calculation tab');
  });
  $('#solarInput [data-k="designSaving"]').closest('label').hidden = !alone;
  ['base', 'prop'].forEach(k => { $(`#solarInput [data-k="${k}"]`).placeholder = input[k] === '' ? '' : String(input[k]); });
  const s = Calc.calcSolar(input, META);
  animateCharts(() => solarCompare(s));
  const known = s.base && s.prop;
  scoreCards('#scoreSolar', { points: known ? s.points : '-', saving: s.saving, note: `<p>Rating ${s.rating}</p>` },
    { points: known ? s.pointsPv : '-', saving: known ? s.savingPv : 0, note: `<p>PV ${fmt(s.kwp)} kWp</p>` });
  SOLAR_RESULTS.forEach(([k, , f]) => { $(`#solarResults [data-out="${k}"]`).textContent = f(s[k]); });
}

function renderAll(save = true) {
  buildForm('#general', GENERAL, () => data.general);
  buildForm('#results', RESULTS, () => data.general);
  buildForm('#target', TARGET, () => data.general);
  buildForm('#solarHead', SOLAR_HEAD, () => data.solar);
  buildForm('#solarInput', SOLAR_INPUT, () => data.solar);
  buildForm('#solarResults', SOLAR_RESULTS.map(([k, l]) => ['=' + k, l]), () => data.solar);
  buildTable();
  refresh(save);
  renderHistory();
}

/* ---------- sự kiện bảng ---------- */
function bindTable() {
  const table = $('#detail');
  table.addEventListener('mousedown', e => {
    const inp = e.target.closest('input[data-k="zone"]');
    if (!inp || !inp.value) return;
    inp.dataset.old = inp.value;
    inp.placeholder = inp.value;
    inp.value = '';
  });
  table.addEventListener('focusout', e => {
    const inp = e.target.closest('input[data-k="zone"]');
    if (!inp || inp.dataset.old === undefined) return;
    if (!inp.value) inp.value = data.rows[+inp.closest('tr').dataset.row].zone;
    delete inp.dataset.old;
    inp.placeholder = '';
  });
  table.addEventListener('input', e => {
    const inp = e.target.closest('input[data-k]');
    if (!inp) return;
    data.rows[+inp.closest('tr').dataset.row][inp.dataset.k] = inp.value;
    refresh();
  });
  table.addEventListener('click', e => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    const i = act === 'append' ? data.rows.length - 1 : +btn.closest('tr').dataset.row;
    if (act === 'add' || act === 'append') data.rows.splice(i + 1, 0, newRow());
    else if (act === 'dup') data.rows.splice(i + 1, 0, { ...data.rows[i], _id: '' });
    else data.rows.splice(i, 1);
    if (!data.rows.length) data.rows.push(newRow());
    const box = $('.scroll'), left = box.scrollLeft, top = box.scrollTop;
    buildTable(); refresh();
    box.scrollLeft = left;
    box.scrollTop = act === 'append' ? box.scrollHeight : top;
    if (act !== 'del') $(`#detail tr[data-row="${i + 1}"] input[data-k="zone"]`).focus({ preventScroll: true });
  });
  table.addEventListener('paste', e => {
    const inp = e.target.closest('input[data-k]');
    const textIn = e.clipboardData.getData('text/plain').replace(/\r/g, '').replace(/\n+$/, '');
    if (!inp || !/[\t\n]/.test(textIn)) return;
    e.preventDefault();
    const r0 = +inp.closest('tr').dataset.row, c0 = INPUT_KEYS.indexOf(inp.dataset.k);
    textIn.split('\n').forEach((line, dr) => {
      while (data.rows.length <= r0 + dr) data.rows.push(newRow());
      line.split('\t').forEach((v, dc) => {
        const k = INPUT_KEYS[c0 + dc];
        if (k) data.rows[r0 + dr][k] = v.trim();
      });
    });
    buildTable(); refresh();
  });
  table.addEventListener('keydown', e => {
    const inp = e.target.closest('input[data-k]');
    if (!inp || !['Enter', 'ArrowUp', 'ArrowDown'].includes(e.key) || (inp.dataset.k === 'zone' && e.key !== 'Enter')) return;
    e.preventDefault();
    const i = +inp.closest('tr').dataset.row + (e.key === 'ArrowUp' ? -1 : 1);
    table.querySelector(`tr[data-row="${i}"] input[data-k="${inp.dataset.k}"]`)?.focus();
  });
}

/* ---------- export, lưu, mở ---------- */
function status(msg, kind = '') {
  const el = $('#status');
  el.hidden = !msg; el.textContent = msg; el.className = kind;
}
async function post(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-App': 'energy' }, body: JSON.stringify(body) });
  const out = await res.json();
  if (!res.ok) throw new Error(out.error || res.statusText);
  return out;
}
function askExport() {
  const dlg = $('#exportDlg');
  const boxes = [...dlg.querySelectorAll('input[type="checkbox"]')];
  const ok = () => { $('#exportOk').disabled = !boxes.some(b => b.checked); };
  boxes.forEach(b => { b.onchange = ok; });
  ok();
  dlg.returnValue = '';
  dlg.showModal();
  return new Promise(done => dlg.addEventListener('close', () => {
    done(dlg.returnValue === 'ok'
      ? { kind: dlg.querySelector('input[name="format"]:checked').value, sheets: boxes.filter(b => b.checked).map(b => b.value) }
      : null);
  }, { once: true }));
}
async function doExport() {
  const choice = await askExport();
  if (!choice) return;
  const { kind, sheets } = choice;
  const buttons = [$('#btnExport')];
  buttons.forEach(b => { b.disabled = true; });
  status(t('Filling the Excel template, about 10-20 seconds...'));
  try {
    autoRecord();
    const payload = trimmedData();
    if (sheets.includes('history')) payload.history = historyRows();
    const out = await post('/api/export', { data: payload, kind, sheets });
    addHistory(kind === 'pdf' ? 'Export PDF' : 'Export Excel', { file: out.name });
    if (!out.excel) { status(t('Exported: {file}', { file: out.file }), 'ok'); return; }     // bản web: Excel tự tính khi mở
    const app = Calc.calcEnergy(trimmedData(), META);
    const close = (a, b) => Math.abs((a || 0) - (b || 0)) < 0.5;
    const same = close(out.excel.base, app.base) && close(out.excel.prop, app.prop);
    status(t('Exported: {file}', { file: out.file }) + '  ' + (same ? t('(Excel results match the app)') : t('WARNING: Excel gives Baseline {base} / Proposed {prop}, different from the app', { base: fmt(out.excel.base), prop: fmt(out.excel.prop) })), same ? 'ok' : 'err');
  } catch (err) {
    status(t('Export error: {error}', { error: err.message }), 'err');
  } finally {
    buttons.forEach(b => { b.disabled = false; });
  }
}

/* tăng revision và lưu lại số liệu hiện tại của dự án */
async function updateRevision(id) {
  if (id !== currentId) await openProject(id);
  // the date of the project is the date of its last update
  data.general.date = today();
  const dateBox = $('#general [data-k="date"]');
  if (dateBox) dateBox.value = toIso(data.general.date);
  addHistory('Revision');
  await flush();
  status(t('Updated to {rev}', { rev: data.general.revision }), 'ok');
}
function duplicateProject(source) {
  const copy = JSON.parse(JSON.stringify(source));
  copy.general.project = (copy.general.project || 'Project') + ' - copy';
  copy.general.revision = 'Rev01';
  copy.history = [];
  return createProject(copy);
}
/* xoá = chuyển file vào projects\\_deleted */
async function deleteProject(id, name) {
  const question = window.WEB ? 'Delete project "{name}"? This cannot be undone.' : 'Delete project "{name}"? (the file is moved to projects\\_deleted)';
  if (!confirm(t(question, { name: name || t('(untitled)') }))) return false;
  await flush();
  const current = id === currentId;
  if (current) clearTimeout(autoTimer);
  await post('/api/project/delete', { id });
  if (current) {
    data = null;
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const list = await refreshList();
  if (current) {
    if (list.length) await openProject(list[0].id); else await createProject(blank());
  }
  return true;
}

function bindActions() {
  // bấm vào ô nào thì lấy số liệu lúc đó làm mốc so sánh
  document.addEventListener('focusin', e => { if (e.target.matches('main input, main select')) before = latest; });
  document.addEventListener('mousedown', e => { if (e.target.closest('main button')) before = latest; });
  $('#btnExport').addEventListener('click', doExport);
  $('#projectList').addEventListener('change', e => openProject(e.target.value).catch(err => status(t('Cannot open the project: {error}', { error: err.message }), 'err')));
  $('#btnNew').addEventListener('click', () => createProject(blank()));
  $('#btnRevision').addEventListener('click', () => updateRevision(currentId));
  $('#btnCopy').addEventListener('click', () => duplicateProject(data));
  $('#btnDelete').addEventListener('click', () => deleteProject(currentId, data.general.project));
  window.addEventListener('pagehide', () => flush(true));
  $('#btnSave').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
    a.download = `${(data.general.project || 'Project').replace(/[\\/:*?"<>|]+/g, ' ')}_energy.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $('#btnOpen').addEventListener('click', () => $('#fileOpen').click());
  $('#fileOpen').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    try { await createProject(JSON.parse(await file.text())); status(t('Imported {file}', { file: file.name }), 'ok'); }
    catch (err) { status(t('Cannot open the file: {error}', { error: err.message }), 'err'); }
    e.target.value = '';
  });
  $('#solarInput').addEventListener('change', e => {
    // đổi nguồn dữ liệu: bỏ số gõ đè để tính lại theo nguồn mới
    if (e.target.dataset.k !== 'source') return;
    data.solar.base = '';
    data.solar.prop = '';
    renderAll();
  });
  $('#btnPull').addEventListener('click', () => {
    const r = Calc.calcEnergy(data, META);
    Object.assign(data.solar, {
      base: '', prop: '',
      rating: r.rating === 'CS' ? 'CS' : 'NC',
    });
    renderAll();
  });
  $('#btnQuit').addEventListener('click', async () => {
    autoRecord();
    await flush();
    await post('/api/quit', {});
    document.body.innerHTML = `<p class="bye">${t('The app is closed. You can close this window.')}</p>`;
  });
}

new ResizeObserver(([e]) => document.documentElement.style.setProperty('--head', e.target.offsetHeight + 'px')).observe($('header'));

(async function init() {
  try {
    const res = await fetch('/api/meta');
    META = await res.json();
    if (!res.ok) throw new Error(META.error);
    $('#zones').innerHTML = META.zones.map(z => `<option value="${esc(z.name)}"></option>`).join('');
    translatePage();
    bindTable(); bindActions(); bindHistory(); bindSettings(); bindProjects();
    const list = await (await fetch('/api/projects')).json();
    if (list.length) {
      const last = localStorage.getItem(LAST);
      await openProject(list.some(p => p.id === last) ? last : list[0].id);
    } else {
      let old = null;
      try { old = normalise(JSON.parse(localStorage.getItem(STORE))); } catch { /* chưa có dữ liệu cũ */ }
      await createProject(old || blank());
    }
    showView('projects');
  } catch (err) {
    status(t('Cannot read template.xlsx: {error}', { error: err.message }), 'err');
  }
})();
