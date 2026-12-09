/* Tab Projects: danh sách toàn bộ dự án kèm kết quả chính */
'use strict';

let projectRows = [];
let projectRun = 0;
let projectSort = { key: 'modified', dir: -1 };
const NO_TYPE = '(none)';
/* danh sách lọc theo loại hình, kèm số dự án mỗi loại */
function fillTypeFilter() {
  const box = $('#typeFilter'), chosen = box.value;
  const counts = {};
  latestOnly(projectRows).forEach(p => { const k = p.type || NO_TYPE; counts[k] = (counts[k] || 0) + 1; });
  const options = [...PROJECT_TYPES, NO_TYPE].map(k => `<option value="${k}">${esc(k === NO_TYPE ? t('No type') : t(k))} (${counts[k] || 0})</option>`);
  box.innerHTML = `<option value="">${t('All project types')}</option>` + options.join('');
  box.value = chosen;
}
const expanded = new Set();     // tên dự án đang mở xem các bản cũ

/* mỗi tên dự án chỉ hiện bản vừa cập nhật gần nhất; bản cũ ẩn đi (không xoá) */
const nameKey = p => String(p.name || '').trim().toLowerCase() || p.id;
function latestOnly(list) {
  const groups = new Map();
  list.slice().sort((a, b) => b.modified - a.modified).forEach(p => {
    const head = groups.get(nameKey(p));
    if (head) head.older.push(p); else groups.set(nameKey(p), { ...p, older: [] });
  });
  return [...groups.values()];
}

/* bấm tiêu đề cột để sắp xếp; ô trống / '-' luôn nằm cuối */
function sortProjects(list) {
  const { key, dir } = projectSort;
  const value = p => {
    const v = p[key];
    if (v === undefined || v === null || v === '' || v === '-') return null;
    if (key === 'date') return v.split('/').reverse().join('');
    return v;
  };
  return list.slice().sort((a, b) => {
    const x = value(a), y = value(b);
    if (x === null || y === null) return (x === null) - (y === null);
    return dir * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'vi', { numeric: true }));
  });
}

/* đã điền Energy: có ít nhất 1 dòng có GFA */
const energyFilled = d => d.rows.some(r => Calc.num(r.gfa) !== null);
/* đã điền Solar: có nhập số riêng hoặc đổi giá trị mặc định ở trang LEED - Solar */
function solarFilled(d) {
  const def = blank().solar, s = d.solar;
  const keys = ['source', 'transformer', 'cosPhi', 'hours', 'days', 'factorEquip', 'tmax', 'pointTarget', 'cost', 'rating', 'base', 'prop'];
  return keys.some(k => String(s[k] ?? '').trim() !== String(def[k] ?? '').trim());
}

function summaryOf(item, d) {
  const r = Calc.calcEnergy(d, META);
  return {
    ...item, hasEnergy: energyFilled(d) ? 1 : 0, hasSolar: solarFilled(d) ? 1 : 0, name: d.general.project || '', type: d.general.projectType || '', revision: d.general.revision, date: d.general.date, rating: r.rating,
    gfa: r.gfa, base: r.base, prop: r.prop, saving: r.saving, points: r.base ? r.points : '-',
    pointsSolar: r.base ? r.pointsSolar : '-', solarKwp: r.base ? r.solarKwp : null,
  };
}

async function renderProjects() {
  const run = ++projectRun;
  await flush();
  const list = await (await fetch('/api/projects')).json();
  const rows = await Promise.all(list.map(async item => {
    try {
      const d = item.id === currentId ? data : normalise(await (await fetch('/api/project?id=' + item.id)).json());
      return summaryOf(item, d);
    } catch {
      return { ...item, broken: true };
    }
  }));
  if (run !== projectRun) return;     // đã có lần vẽ mới hơn
  projectRows = rows;
  fillTypeFilter();
  drawProjects();
}

function drawProjects() {
  const key = $('#projectSearch').value.trim().toLowerCase();
  const shown = sortProjects(latestOnly(projectRows).filter(p => (`${p.name || t('(untitled)')} ${p.type ? p.type + ' ' + t(p.type) : ''}`).toLowerCase().includes(key)
    && (!$('#typeFilter').value || (p.type || NO_TYPE) === $('#typeFilter').value)));
  const cols = [['name', t('Project'), 'wide'], ['type', t('Project type')], ['hasEnergy', 'Energy'], ['hasSolar', 'Solar'], ['revision', 'Revision'], ['date', t('Date')], ['rating', 'Rating'], ['gfa', 'GFA (m2)'],
    ['base', 'Baseline (kWh)'], ['prop', 'Proposed (kWh)'], ['saving', '% Saving'], ['points', t('No solar')], ['pointsSolar', t('With solar')],
    ['solarKwp', 'Solar (kWp)'], ['modified', t('Last saved')]];
  const head = '<tr><th>No.</th>' + cols.map(([k, label, cls]) => `<th class="sort ${cls || ''}" data-sort="${k}" title="${t('Sort by this column')}">${label}`
    + `${projectSort.key === k ? (projectSort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('') + '<th></th></tr>';
  // tổng các dự án đang hiển thị
  const ok = shown.filter(p => !p.broken);
  const sumOf = k => ok.reduce((s, p) => s + (p[k] || 0), 0);
  const count = k => `${ok.filter(p => p[k]).length} / ${ok.length}`;
  const total = { gfa: sumOf('gfa'), base: sumOf('base'), prop: sumOf('prop'), solarKwp: sumOf('solarKwp') };
  total.saving = total.base ? (total.base - total.prop) / total.base : 0;
  const card = (label, value, cls = '') => `<div class="total ${cls}"><span>${label}</span><b>${value}</b></div>`;
  $('#totals').innerHTML = card(t('Projects'), shown.length) + card(t('Energy filled'), count('hasEnergy')) + card(t('Solar filled'), count('hasSolar')) + card(t('Total GFA (m2)'), fmt(total.gfa))
    + card('Baseline (kWh)', fmt(total.base)) + card('Proposed (kWh)', fmt(total.prop))
    + card(t('Energy saved (kWh)'), fmt(total.base - total.prop)) + card(t('Overall % Saving'), total.base ? pct(total.saving) : '-', 'accent')
    + card('Solar (kWp)', fmt(total.solarKwp), 'pvtotal');
  const foot = `<tr><td></td><td class="wide">${t('TOTAL')}</td><td></td><td>${count('hasEnergy')}</td><td>${count('hasSolar')}</td><td></td><td></td><td></td><td class="n">${fmt(total.gfa)}</td>`
    + `<td class="n">${fmt(total.base)}</td><td class="n">${fmt(total.prop)}</td><td class="n">${total.base ? pct(total.saving) : '-'}</td>`
    + `<td></td><td></td><td class="n">${fmt(total.solarKwp)}</td><td></td><td></td></tr>`;
  // bản cũ chỉ hiện khi bấm "+n older"; không tính vào tổng
  const lines = shown.flatMap((p, i) => [{ p, no: i + 1 }, ...(expanded.has(nameKey(p)) ? p.older.map(o => ({ p: o, no: '', old: true })) : [])]);
  const body = lines.map(({ p, no, old }) => {
    const more = !old && p.older.length
      ? `<button class="more" data-act="older">${expanded.has(nameKey(p)) ? t('Hide older') : t('+{n} older', { n: p.older.length })}</button>` : '';
    const name = `<b>${esc(p.name || t('(untitled)'))}</b>${p.id === currentId ? `<span class="badge">${t('Opened')}</span>` : ''}${more}`;
    const mark = (has, view) => `<td data-go="${view}"><span class="mark ${has ? 'yes' : ''}">${t(has ? 'Filled' : 'Empty')}</span></td>`;
    const cells = p.broken ? `<td colspan="13">${t('Cannot read this project file')}</td>`
      : `<td>${p.type ? esc(t(p.type)) : '-'}</td>` + mark(p.hasEnergy, 'energy') + mark(p.hasSolar, 'solar') + `<td>${esc(p.revision)}</td><td>${esc(p.date)}</td><td>${esc(p.rating)}</td><td class="n">${fmt(p.gfa)}</td>`
        + `<td class="n">${fmt(p.base)}</td><td class="n">${fmt(p.prop)}</td><td class="n">${p.base ? pct(p.saving) : '-'}</td>`
        + `<td class="pts plain">${esc(p.points)}</td><td class="pts pv">${esc(p.pointsSolar)}</td><td class="n">${fmt(p.solarKwp)}</td>`;
    return `<tr data-id="${p.id}" class="${p.id === currentId ? 'current' : ''}${old ? ' older' : ''}"><td>${no}</td><td class="wide">${name}</td>${cells}`
      + `<td>${timeText(p.modified * 1000)}</td>`
      + `<td class="acts"><button data-act="open" class="primary">${t('Open')}</button><button data-act="copy">${t('Duplicate')}</button><button data-act="delete" title="${t('Delete')}">✕</button></td></tr>`;
  }).join('');
  $('#projectTable').innerHTML = shown.length
    ? `<table class="log plist"><thead>${head}</thead><tbody>${body}</tbody><tfoot>${foot}</tfoot></table>`
    : `<div class="empty">${t('No project found')}</div>`;
  $('#projectCount').textContent = t('{n} projects', { n: shown.length });
}

/* Thanh trên chỉ có Projects; Energy / Solar / History log nằm trong menu của dự án */
let currentView = 'projects';
let menuFor = null;

function showView(name) {
  currentView = name;
  document.querySelectorAll('main').forEach(m => m.classList.remove('typing'));
  closeMenu();
  ['energy', 'solar', 'log', 'projects'].forEach(v => { $('#tab-' + v).hidden = v !== name; });
  // Projects = tổng tất cả; trong 1 dự án thì có thanh Energy / Solar / History của dự án đó
  $('.tab[data-tab="projects"]').classList.toggle('active', name === 'projects');
  $('#projectBar').hidden = name === 'projects';
  $('#btnCopy').hidden = name !== 'projects';     // ngoài: Duplicate, trong dự án: Update revision
  document.querySelectorAll('#projectBar [data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === name));
  updateProjectBar();
  if (name === 'log') renderHistory();
  if (name === 'projects') renderProjects();
}
function updateProjectBar() {
  if (data) $('#projectBarName').textContent = data.general.project || t('(untitled)');
}

/* menu chọn Energy Calculation / LEED - Solar / History log cho 1 dự án */
function openMenu(x, y, id, name) {
  const menu = $('#viewMenu');
  menuFor = id;
  $('#viewMenuName').textContent = name || t('(untitled)');
  menu.querySelectorAll('button').forEach(b => b.classList.toggle('on', id === currentId && b.dataset.view === currentView));
  menu.hidden = false;
  menu.style.left = Math.max(8, Math.min(x, window.innerWidth - menu.offsetWidth - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(y, window.innerHeight - menu.offsetHeight - 8)) + 'px';
}
function closeMenu() {
  clearTimeout(menuTimer);
  $('#viewMenu').hidden = true;
}
/* đưa chuột vào là hiện; rời ra một chút thì tự ẩn (đủ thời gian di chuột vào menu) */
let menuTimer = null;
const keepMenu = () => clearTimeout(menuTimer);
const leaveMenu = () => { clearTimeout(menuTimer); menuTimer = setTimeout(closeMenu, 300); };
function bindHover() {
  const tab = $('.tab[data-tab="projects"]');
  tab.addEventListener('mouseenter', () => {
    if (!data) return;
    keepMenu();
    const box = tab.getBoundingClientRect();
    openMenu(box.left, box.bottom + 2, currentId, data.general.project);
  });
  tab.addEventListener('mouseleave', leaveMenu);
  $('#viewMenu').addEventListener('mouseenter', keepMenu);
  $('#viewMenu').addEventListener('mouseleave', leaveMenu);
  // trong danh sách: đưa chuột vào tên dự án
  const cellOf = el => (el instanceof Element ? el.closest('table.plist tbody td.wide') : null);
  $('#projectTable').addEventListener('mouseover', e => {
    const cell = cellOf(e.target);
    if (!cell || cellOf(e.relatedTarget) === cell) return;
    keepMenu();
    const id = cell.parentElement.dataset.id;
    const box = (cell.querySelector('b') || cell).getBoundingClientRect();
    menuTimer = setTimeout(() => openMenu(box.left, box.bottom + 2, id, projectRows.find(p => p.id === id)?.name), 120);
  });
  $('#projectTable').addEventListener('mouseout', e => {
    const cell = cellOf(e.target);
    if (cell && cellOf(e.relatedTarget) !== cell) leaveMenu();
  });
}

function bindProjects() {
  bindHover();
  $('#projectSearch').addEventListener('input', () => { $('#tab-projects').classList.add('typing'); drawProjects(); });
  $('#typeFilter').addEventListener('change', drawProjects);
  $('#heroOpen').addEventListener('click', () => showView('energy'));
  $('#btnNewInList').addEventListener('click', async () => { await createProject(blank()); showView('energy'); });
  $('.tab[data-tab="projects"]').addEventListener('click', () => showView('projects'));
  $('#projectBar').addEventListener('click', e => {
    const view = e.target.closest('button[data-view]')?.dataset.view;
    if (view) showView(view);
  });
  $('#viewMenu').addEventListener('click', async e => {
    const view = e.target.closest('button[data-view]')?.dataset.view;
    if (!view) return;
    const id = menuFor;
    closeMenu();
    try {
      if (id !== currentId) await openProject(id);
      showView(view);
    } catch (err) {
      status(t('Cannot open the project: {error}', { error: err.message }), 'err');
    }
  });
  document.addEventListener('mousedown', e => { if (!e.target.closest('#viewMenu')) closeMenu(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
  window.addEventListener('scroll', closeMenu, true);
  $('#projectTable').addEventListener('click', async e => {
    const th = e.target.closest('th[data-sort]');
    if (th) {
      const k = th.dataset.sort;
      projectSort = { key: k, dir: projectSort.key === k ? -projectSort.dir : k === 'name' ? 1 : -1 };
      drawProjects();
      return;
    }
    const row = e.target.closest('tr[data-id]');
    if (!row) return;
    const id = row.dataset.id;
    const act = e.target.closest('button[data-act]')?.dataset.act || 'open';
    try {
      closeMenu();
      if (act === 'open') {
        if (id !== currentId) await openProject(id);
        showView(e.target.closest('td[data-go]')?.dataset.go || 'energy');
      }
      else if (act === 'copy') {
        const source = id === currentId ? data : normalise(await (await fetch('/api/project?id=' + id)).json());
        await duplicateProject(source);
        showView('energy');
      } else if (act === 'older') {
        const key = nameKey(projectRows.find(x => x.id === id));
        if (!expanded.delete(key)) expanded.add(key);
        drawProjects();
      }
      else {
        const p = projectRows.find(x => x.id === id);
        if (await deleteProject(id, p && p.name)) await renderProjects();
      }
    } catch (err) {
      status(t('Cannot open the project: {error}', { error: err.message }), 'err');
    }
  });
}
