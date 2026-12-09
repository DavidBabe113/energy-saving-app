/* Tab Projects: quản lý toàn bộ dự án; Timesheet và Energy Saving là công cụ của từng dự án.
   Dự án trùng tên ở hai công cụ được gộp thành một dòng. */
'use strict';
const Hub = (() => {
  const $ = sel => document.querySelector(sel);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const key = name => String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const num = (v, digits = 1) => Number(v).toLocaleString('en-US', { maximumFractionDigits: digits });
  const dmy = iso => (iso ? iso.split('-').reverse().join('/') : '-');
  let rows = [], shownRows = [], run = 0, tool, team = 'GreenViet', teams = [];
  const teamOf = r => r.ts?.team || 'GreenViet';
  const statusOf = t => !t ? ['-', ''] : !t.count ? ['No tasks', ''] : t.done === t.count ? ['Done', 'ok'] : t.late ? ['Late', 'bad'] : t.done || t.hours ? ['In progress', 'doing'] : ['Not started', ''];

  async function refresh() {
    const mine = ++run;
    const [ts, en] = await Promise.all([tool('timesheet'), tool('energy')]);
    const timesheet = ts.list(), energy = await en.list();
    if (mine !== run) return;
    const map = new Map();
    const row = (name, fallback) => {
      const k = key(name) || fallback;
      if (!map.has(k)) map.set(k, { key: k, name: String(name || '').trim(), ts: null, energy: [] });
      return map.get(k);
    };
    timesheet.forEach(p => {
      let r = row(p.name, 'ts:' + p.id);
      // hai dự án Timesheet trùng tên: giữ mỗi dự án một dòng
      if (r.ts) map.set('ts:' + p.id, r = { key: 'ts:' + p.id, name: p.name, ts: null, energy: [] });
      r.ts = p;
    });
    energy.sort((a, b) => b.modified - a.modified).forEach(p => row(p.name, 'en:' + p.id).energy.push(p));
    rows = [...map.values()].sort((a, b) => (a.name || '~').localeCompare(b.name || '~'));
    draw();
  }

  function draw() {
    const search = key($('#hubSearch').value);
    const shown = rows.filter(r => (team === 'All' || teamOf(r) === team) && key(`${r.name} ${r.ts?.code || ''} ${r.ts?.type || ''} ${r.energy[0]?.type || ''}`).includes(search));
    shownRows = shown;
    const total = f => shown.reduce((s, r) => s + (f(r) || 0), 0);
    const card = (label, value) => `<div class="card"><span>${label}</span><b>${value}</b></div>`;
    $('#hubTotals').innerHTML = card('Projects', shown.length)
      + card('Final hours', num(total(r => r.ts?.finalHours), 2) + ' h')
      + card('Tasks done', `${total(r => r.ts?.done)} / ${total(r => r.ts?.count)}`)
      + (team === 'Outsource' ? card('Outsource cost', num(total(r => r.ts?.cost), 0) + ' ₫') + card('Not paid yet', num(total(r => r.ts && !r.ts.paid ? r.ts.cost : 0), 0) + ' ₫') : '')
      + card('Overdue tasks', total(r => r.ts?.late))
      + card('With energy calculation', shown.filter(r => r.energy.length).length);
    const body = shown.map(r => {
      const t = r.ts, e = r.energy[0];
      const i = rows.indexOf(r);
      return `<tr data-i="${i}"${{ ok: ' class="done"', doing: ' class="doing"', bad: ' class="late"' }[statusOf(t)[1]] || ''}><td class="name"><b>${esc(r.name || '(untitled)')}</b></td><td>${esc(t?.code || '-')}</td><td>${esc(t?.type || e?.type || '-')}</td><td><span class="st ${statusOf(t)[1]}">${statusOf(t)[0]}</span></td>`
        + `<td class="n">${t ? `${t.done} / ${t.count}` : '-'}</td><td class="n">${t ? num(t.finalHours, 2) + ' h' : '-'}</td><td>${dmy(t?.deadline)}</td>` + (team === 'Outsource' ? `<td class="n"><b>${t ? num(t.cost, 0) + ' ₫' : '-'}</b></td><td>${t ? `<select class="pay ${t.paid ? 'paid' : 'unpaid'}" data-pay="${i}" aria-label="Payment of ${esc(r.name)}"><option value="">Unpaid</option><option value="paid"${t.paid ? ' selected' : ''}>Paid${t.paidDate ? ' ' + dmy(t.paidDate) : ''}</option></select>` : '-'}</td>` : '')
        + `<td>${e ? esc(e.revision) + (r.energy.length > 1 ? ` <small>+${r.energy.length - 1} older</small>` : '') : '-'}</td>`
        + `<td class="n">${e && e.base ? num(e.saving * 100) + '%' : '-'}</td><td class="n">${e ? esc(e.points) : '-'}</td>`
        + `<td class="acts"><button data-act="timesheet" class="${t ? 'on' : ''}">${t ? 'Timesheet' : '+ Timesheet'}</button>`
        + `<button data-act="energy" class="${e ? 'on' : ''}">${e ? 'Energy' : '+ Energy'}</button>`
        + `<button data-act="rename" class="icon" title="Rename">✎</button><button data-act="delete" class="icon" title="Delete">✕</button></td></tr>`;
    }).join('');
    $('#hubTable').innerHTML = shown.length
      ? '<table><thead><tr><th>Project</th><th>Code</th><th>Service</th><th>Status</th><th>Tasks done</th><th>Final hours</th><th>Deadline</th>' + (team === 'Outsource' ? '<th>Cost</th><th>Payment</th>' : '') + '<th>Energy rev</th><th>% Saving</th><th>Points</th><th>Tools</th></tr></thead><tbody>' + body + '</tbody></table>'
      : `<p class="empty">${rows.length ? 'No project found.' : 'No project yet. Click + to add one.'}</p>`;
  }

  const message = text => { $('#hubNote').textContent = text; $('#hubNote').hidden = !text; };
  const nextCode = () => {
    const used = new Set(rows.map(r => r.ts?.code));
    let n = rows.length + 1;
    while (used.has('P' + String(n).padStart(3, '0'))) n++;
    return 'P' + String(n).padStart(3, '0');
  };

  async function newProject() {
    const ts = await tool('timesheet');
    const dlg = $('#hubDialog'), form = dlg.querySelector('form');
    form.reset();
    form.type.innerHTML = ts.types().map(t => `<option value="${esc(t.value)}">${esc(t.label)}</option>`).join('');
    form.team.innerHTML = ts.teams().map(t => `<option${t === team ? ' selected' : ''}>${esc(t)}</option>`).join('');
    form.rating.innerHTML = ts.ratings().map(r => `<option>${esc(r)}</option>`).join('');
    form.querySelector('#ratingRow').hidden = form.type.value !== 'LEED BD+C';
    form.code.placeholder = nextCode();
    dlg.showModal();
  }

  async function create(form) {
    const name = form.name.value.trim().replace(/\s+/g, ' ');
    if (!name) return;
    if (rows.some(r => key(r.name) === key(name))) { message(`"${name}" already exists.`); return; }
    const info = { name, code: form.code.value.trim() || nextCode(), type: form.type.value, team: form.team.value, rating: form.rating.value };
    // mỗi dự án mới có sẵn cả hai công cụ
    (await tool('timesheet')).add(info);
    await (await tool('energy')).add(info);
    message('');
    await refresh();
  }

  async function act(r, what, show) {
    message('');
    const name = r.name || '(untitled)';
    if (what === 'timesheet') {
      const ts = await tool('timesheet');
      const id = r.ts?.id || ts.add({ name, code: nextCode(), type: '', team: 'GreenViet' });
      if (!id) return;
      show('timesheet', true);
      ts.open(id);
    } else if (what === 'energy') {
      const en = await tool('energy');
      show('energy');
      if (r.energy[0]) await en.open(r.energy[0].id); else await en.add({ name });
    } else if (what === 'rename') {
      const next = (prompt('Project name', r.name) || '').trim().replace(/\s+/g, ' ').slice(0, 140);
      if (!next || next === r.name) return;
      if (rows.some(x => x !== r && key(x.name) === key(next))) { message(`"${next}" already exists.`); return; }
      if (r.ts) (await tool('timesheet')).rename(r.ts.id, next);
      for (const p of r.energy) await (await tool('energy')).rename(p.id, next);
      await refresh();
    } else if (what === 'delete') {
      const parts = [r.ts && 'Timesheet tasks', r.energy.length && `${r.energy.length} energy calculation(s)`].filter(Boolean).join(' and ');
      if (!confirm(`Delete "${name}" (${parts})? This cannot be undone.`)) return;
      const kept = r.ts ? (await tool('timesheet')).remove(r.ts.id) : '';
      // còn giờ công thì giữ lại cả dự án, không xoá một nửa
      if (kept) { message(kept + ' Nothing was deleted.'); return; }
      for (const p of r.energy) await (await tool('energy')).remove(p.id);
      await refresh();
    }
  }

  function init(getTool, show, current) {
    tool = getTool;
    team = current;

    const fail = err => message(err.message);
    $('#hubSearch').addEventListener('input', draw);
    const exportList = async format => {
      const ids = shownRows.map(r => r.ts?.id).filter(Boolean);
      if (!ids.length) { message('No project to export.'); return; }
      const label = { GreenViet: 'GreenViet', Outsource: 'Outsource', Personal: 'Private', All: 'All' }[team];
      const ts = await tool('timesheet');
      // PDF: cửa sổ in mở trong khung Timesheet nên khung đó phải đang hiện
      if (format === 'pdf') show('timesheet', true);
      ts.exportProjects(ids, format, team === 'Outsource', label);
      if (format === 'pdf') show('projects');
    };
    $('#hubTable').addEventListener('change', async event => {
      const pick = event.target.closest('select[data-pay]');
      if (!pick) return;
      const r = rows[Number(pick.dataset.pay)];
      (await tool('timesheet')).setPaid(r.ts.id, pick.value === 'paid');
      await refresh();
    });
    $('#hubXlsx').addEventListener('click', () => exportList('xlsx').catch(fail));
    $('#hubPdf').addEventListener('click', () => exportList('pdf').catch(fail));
    $('#hubDialog select[name=type]').addEventListener('change', event => { $('#ratingRow').hidden = event.target.value !== 'LEED BD+C'; });
    $('#hubNew').addEventListener('click', () => newProject().catch(fail));
    $('#hubDialog form').addEventListener('submit', event => {
      if (event.submitter?.value === 'ok') create(event.target).catch(fail);
    });
    $('#hubTable').addEventListener('click', event => {
      if (event.target.closest('select[data-pay]')) return;
      const button = event.target.closest('button[data-act]');
      const line = event.target.closest('tr[data-i]');
      if (!line) return;
      const r = rows[Number(line.dataset.i)];
      // bấm vào dòng: mở công cụ đang có dữ liệu
      act(r, button ? button.dataset.act : r.ts ? 'timesheet' : 'energy', show).catch(fail);
    });
  }

  return { init, setTeam: next => { team = next; draw(); }, refresh: () => refresh().catch(err => message(err.message)) };
})();
