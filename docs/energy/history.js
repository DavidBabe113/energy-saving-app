/* History log: ghi lại các lần cập nhật của dự án (giống issue log). Lưu trong data.history.
   Chỉ lưu số liệu; chữ mô tả được dựng lúc hiển thị theo ngôn ngữ đang chọn. */
'use strict';

const copyOf = o => JSON.parse(JSON.stringify(o));

function ensureRowIds() {
  const seen = new Set();
  data.rows.forEach(r => {
    if (!r._id || seen.has(r._id)) r._id = newId();
    seen.add(r._id);
  });
}
function snapshot() {
  ensureRowIds();
  return copyOf({ general: data.general, rows: data.rows, solar: data.solar });
}
function resultsNow() {
  const r = Calc.calcEnergy(data, META);
  return { base: r.base, prop: r.prop, saving: r.saving, points: r.points, solarKwp: r.solarKwp };
}

/* dòng lịch sử của bản app cũ */
function upgradeEntry(h) {
  const e = { ...h };
  if (e.source === 'Tự động') e.source = 'auto';
  if (e.userNote === undefined) {
    if (e.autoNote === undefined) e.userNote = String(e.source).startsWith('Export') ? '' : e.note || '';
    else e.userNote = e.note !== e.autoNote && !String(e.note).endsWith(' - ' + e.autoNote) ? e.note : '';
  }
  if (!e.file && String(e.source).startsWith('Export')) e.file = (/^(.+?\.(?:xlsx|pdf))/.exec(e.note || '') || [])[1];
  [e.data, e.from && e.from.data].forEach(d => { if (d && d.solar) d.solar.source = sourceKey(d.solar.source); });
  return e;
}

/* Liệt kê thay đổi giữa 2 bản; null = không có bản trước, [] = không đổi */
function describeChanges(prev, now) {
  if (!prev) return null;
  const out = [];
  const show = (k, v) => {
    if (v === '' || v === undefined || v === null || v === false) return t('(empty)');
    if (k === 'source') return t((SOURCES.find(s => s[0] === v) || [v, v])[1]);
    return String(v);
  };
  const fields = (a, b, defs, prefix) => {
    const done = new Set();
    defs.forEach(([k, label]) => {
      if (k[0] === '=' || done.has(k)) return;
      done.add(k);
      if (show(k, a[k]) !== show(k, b[k])) out.push(`${prefix}${label}: ${show(k, a[k])} → ${show(k, b[k])}`);
    });
  };
  const labelled = defs => defs.map(([k, l]) => [k, t(l)]);
  fields(prev.general, now.general, labelled([...GENERAL, ...RESULTS, ...TARGET]), '');

  const cols = COLS.filter(c => c.k[0] !== '=').map(c => [c.k, c.k === 'zone' ? 'Zone' : c.g ? `${t(c.g)} ${t(c.t)}` : t(c.t)]);
  const filled = r => cols.some(([k]) => String(r[k] ?? '').trim() !== '');
  const name = r => r.zone || t('(no zone)');
  const described = r => name(r) + (r.gfa !== '' ? ', GFA ' + r.gfa : '');
  const old = new Map(prev.rows.map(r => [r._id, r]));
  now.rows.forEach((r, i) => {
    const was = old.get(r._id);
    old.delete(r._id);
    if (was) fields(was, r, cols, t('Row {n} {name} - ', { n: i + 1, name: name(r) }));
    else if (filled(r)) out.push(t('Added row {n}: {name}', { n: i + 1, name: described(r) }));
  });
  old.forEach(r => { if (filled(r)) out.push(t('Removed row: {name}', { name: described(r) })); });

  fields(prev.solar, now.solar, labelled([...SOLAR_HEAD, ...SOLAR_INPUT]), 'Solar - ');
  return out;
}

const AUTO = 'auto';
const AUTO_IDLE = 60000;          // ngừng sửa 1 phút thì tự ghi
let opened = null;                // số liệu lúc mở dự án (mốc khi chưa có lịch sử)
let autoTimer = null;

const noChange = changes => !!changes && !changes.length;

/* Revision tự động: dự án mới Rev01, mỗi lần ghi có thay đổi thì tăng 1 */
const revText = n => 'Rev' + String(n).padStart(2, '0');
const revNumber = text => parseInt(String(text || '').replace(/\D/g, ''), 10) || 0;
function setRevision(text) {
  data.general.revision = text;
  const out = $('#general [data-out="revision"]');
  if (out) out.textContent = text;
}

function addHistory(source, extra = {}) {
  clearTimeout(autoTimer);
  const snap = snapshot();
  // giữ lại mọi revision: không gộp, không ghi đè dòng cũ
  const prev = data.history[data.history.length - 1];
  const ref = prev || opened;
  const changes = describeChanges(ref && ref.data, snap);
  if (source === AUTO && noChange(changes)) {
    setRevision(prev ? prev.revision : revText(1));
    persist(); renderHistory(); return;
  }
  setRevision(revText(!prev ? 1 : Math.max(1, revNumber(prev.revision) + (noChange(changes) && source !== 'Revision' ? 0 : 1))));
  snap.general.revision = data.general.revision;
  data.history.push({
    time: new Date().toISOString(),
    revision: data.general.revision,
    source,
    userNote: '',
    // bản ghi đầu tiên mà đã có sửa: giữ mốc lúc mở để biết đã sửa gì
    ...(!prev && changes && changes.length ? { from: copyOf({ data: ref.data, result: ref.result }) } : {}),
    ...extra,
    result: resultsNow(),
    data: snap,
  });
  persist();
  renderHistory();
}

/* Có thay đổi so với mốc gần nhất thì tự ghi */
function autoRecord() {
  clearTimeout(autoTimer);
  const ref = data && (data.history[data.history.length - 1] || opened);
  if (!ref) return;
  const changes = describeChanges(ref.data, snapshot());
  if (changes && changes.length) addHistory(AUTO);
}
function scheduleAuto() {
  clearTimeout(autoTimer);
  autoTimer = setTimeout(autoRecord, AUTO_IDLE);
}
/* Gọi sau khi mở / tạo dự án */
function startTracking() {
  clearTimeout(autoTimer);
  opened = { data: snapshot(), result: resultsNow() };
  autoRecord();     // lần trước đóng app khi chưa ghi thì ghi bù bây giờ
}

const timeText = iso => new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/* ---------- chữ mô tả từng dòng ---------- */
const trend = d => (d > 0 ? 'good' : d < 0 ? 'worse' : '');     // tăng = xanh, giảm = đỏ
const diffOf = (a, b) => (typeof a === 'number' && typeof b === 'number' ? b - a : 0);

function changeList(list, i) {
  const ref = list[i - 1] || list[i].from;
  const changes = describeChanges(ref && ref.data, list[i].data);
  if (!changes) return [t('First record')];
  return changes.length ? changes : [t('No data changes')];
}
/* Ghi chú tự động: [[chữ, màu]] */
function autoNote(list, i) {
  const h = list[i], ref = list[i - 1] || h.from, now = h.result;
  const parts = [];
  if (h.file) parts.push([h.file, '']);
  if (h.restored) parts.push([t('Restored entry {n}', { n: h.restored }), '']);
  if (h.beforeRestore) parts.push([t('Before restore'), '']);
  if (!ref) return [...parts, [`% Saving ${pct(now.saving)}, ${t('points')} ${now.points}`, '']];
  const prev = ref.result, own = parts.length;
  const saving = now.saving - prev.saving;
  if (Math.abs(saving) >= 0.0005) parts.push([`% Saving ${pct(prev.saving)} → ${pct(now.saving)} (${t(saving > 0 ? 'increase' : 'decrease')} ${fmt(Math.abs(saving) * 100, 1)}%)`, trend(saving)]);
  if (String(prev.points) !== String(now.points)) parts.push([`${t('points')} ${prev.points} → ${now.points}`, trend(diffOf(prev.points, now.points))]);
  [['base', 'Baseline'], ['prop', 'Proposed']].forEach(([k, label]) => {
    const d = now[k] - prev[k];
    if (Math.abs(d) >= 0.5) parts.push([`${label} ${d > 0 ? '+' : '-'}${fmt(Math.abs(d))} kWh`, trend(d)]);
  });
  if (prev.solarKwp !== now.solarKwp) parts.push([`PV ${fmt(prev.solarKwp)} → ${fmt(now.solarKwp)} kWp`, trend(now.solarKwp - prev.solarKwp)]);
  if (parts.length === own) parts.push([t('No change in results'), '']);
  return parts;
}
/* Mũi tên so với lần trước */
function deltaText(entry, prev, key, isPct) {
  if (!prev) return '';
  const d = diffOf(prev.result[key], entry.result[key]);
  if (Math.abs(d) < (isPct ? 0.0005 : 0.5)) return '';
  return `<small class="${trend(d)}">${d > 0 ? '▲' : '▼'} ${isPct ? fmt(Math.abs(d) * 100, 1) + '%' : fmt(Math.abs(d))}</small>`;
}

function renderHistory() {
  const list = data.history;
  const head = `<tr><th>No.</th><th>${t('Time')}</th><th>Revision</th><th class="wide">${t('Changes since previous')}</th><th class="note">${t('Issue log')}</th><th class="mine">${t('My note')}</th>`
    + '<th>Baseline (kWh)</th><th>Proposed (kWh)</th><th>% Saving</th><th>Point</th><th>Solar (kWp)</th><th></th></tr>';
  const body = list.map((h, i) => {
    const items = changeList(list, i).map(c => `<li>${esc(c)}</li>`);
    const changes = `<ul>${items.slice(0, 4).join('')}</ul>` + (items.length > 4 ? `<details><summary>${t('+ {n} more changes', { n: items.length - 4 })}</summary><ul>${items.slice(4).join('')}</ul></details>` : '');
    const note = autoNote(list, i).map(([text, cls]) => `<div class="${cls}">${esc(text)}</div>`).join('');
    return `<tr data-i="${i}"><td>${i + 1}</td><td>${timeText(h.time)}</td><td>${esc(h.revision)}</td><td class="wide">${changes}</td>`
      + `<td class="note">${note}</td><td class="mine"><textarea rows="2" placeholder="${t('Type your note...')}">${esc(h.userNote)}</textarea></td>`
      + `<td class="n">${fmt(h.result.base)}${deltaText(h, list[i - 1], 'base')}</td><td class="n">${fmt(h.result.prop)}${deltaText(h, list[i - 1], 'prop')}</td>`
      + `<td class="n">${pct(h.result.saving)}${deltaText(h, list[i - 1], 'saving', true)}</td>`
      + `<td class="n">${esc(h.result.points)}${deltaText(h, list[i - 1], 'points')}</td><td class="n">${fmt(h.result.solarKwp)}${deltaText(h, list[i - 1], 'solarKwp')}</td>`
      + `<td class="acts"><button data-act="restore">${t('Restore')}</button><button data-act="remove" title="${t('Delete this history entry')}">✕</button></td></tr>`;
  }).reverse().join('');
  $('#logTable').innerHTML = list.length
    ? `<table class="log"><thead>${head}</thead><tbody>${body}</tbody></table>`
    : `<div class="empty">${t('No history yet. Press Save to record the first version.')}</div>`;
}

/* Dòng cho sheet "History log" khi export: luôn tiếng Anh */
function historyRows() {
  const list = data.history;
  return inLang('en', () => list.map((h, i) => [i + 1, timeText(h.time), h.revision, changeList(list, i).join('\n'),
    autoNote(list, i).map(p => p[0]).join('; '), h.userNote || '',
    h.result.base, h.result.prop, h.result.saving, h.result.points, h.result.solarKwp]));
}

/* Nút Save: lưu dự án xuống đĩa và ghi 1 dòng vào History log */
async function saveVersion() {
  const button = $('#btnRecordSave');
  if (button.disabled) return;
  button.disabled = true;
  try {
    status('');
    // saving the same project is a new revision, dated today
    data.general.date = today();
    const dateBox = $('#general [data-k="date"]');
    if (dateBox) dateBox.value = toIso(data.general.date);
    addHistory('Revision');
    await flush();
    const failed = $('#status').classList.contains('err') && !$('#status').hidden;
    if (!failed) status(t('Saved and recorded in the History log (entry {n}, {time})', { n: data.history.length, time: timeText(data.history[data.history.length - 1].time) }), 'ok');
  } finally {
    button.disabled = false;
  }
}

function bindHistory() {
  $('#btnRecordSave').addEventListener('click', saveVersion);
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (!e.repeat) saveVersion();
    }
  });
  $('#logTable').addEventListener('input', e => {
    if (!e.target.matches('textarea')) return;
    data.history[+e.target.closest('tr').dataset.i].userNote = e.target.value;
    persist();
  });
  $('#logTable').addEventListener('click', e => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const i = +btn.closest('tr').dataset.i;
    if (btn.dataset.act === 'remove') {
      if (!confirm(t('Delete history entry {n}?', { n: i + 1 }))) return;
      data.history.splice(i, 1);
      persist();
      renderHistory();
      return;
    }
    if (!confirm(t('Restore the project to entry {n}? The current data is recorded first.', { n: i + 1 }))) return;
    const target = copyOf(data.history[i].data);
    const changed = describeChanges(data.history[data.history.length - 1].data, snapshot());
    if (changed.length) addHistory('Save', { beforeRestore: true });
    Object.assign(data, normalise({ ...target, history: data.history }));
    renderAll();
    addHistory('Restore', { restored: i + 1 });
  });
}
