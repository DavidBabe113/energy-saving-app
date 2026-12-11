/* Tab Projects: quản lý toàn bộ dự án; Timesheet và Energy Saving là công cụ của từng dự án.
   Dự án trùng tên ở hai công cụ được gộp thành một dòng. */
'use strict';
const Hub = (() => {
  const $ = sel => document.querySelector(sel);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const key = name => String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const num = (v, digits = 1) => Number(v).toLocaleString('en-US', { maximumFractionDigits: digits });
  const dmy = iso => (iso ? iso.split('-').reverse().join('/') : '-');
  let exporter = () => {};
  let rows = [], shownRows = [], run = 0, tool, team = 'GreenViet', teams = [];
  const noOm = { reports: [], scorecards: [] };
  const teamOf = r => r.ts?.team || 'GreenViet';
  let library = false;   // đang xem thư viện dự án đã đóng
  const unpaid = () => rows.filter(r => teamOf(r) === 'Outsource' && r.ts && !r.ts.paid);
  // gom các khoản chưa thu theo owner, mỗi đợt của dự án một dòng
  const byOwner = list => {
    const map = new Map();
    list.forEach(r => (r.ts.parts || []).forEach(({ group, owner, cost }) => {
      const g = map.get(owner) || { name: owner, total: 0, items: [] };
      g.total += cost; g.items.push({ r, group, cost }); map.set(owner, g);
    }));
    return [...map.values()].sort((a, b) => b.total - a.total);
  };
  const statusOf = t => !t ? ['-', ''] : !t.count ? ['No tasks', ''] : t.done === t.count ? ['Done', 'ok'] : t.late ? ['Late', 'bad'] : t.done || t.hours ? ['In progress', 'doing'] : ['Not started', ''];

  let auditBridge = null;
  const getAudit = async () => (auditBridge = await tool('audit'));
  async function refresh() {
    const mine = ++run;
    // the list appears at once from Timesheet and Energy; the big LEED O&M app loads in the background and fills its column when ready
    const [ts, en] = await Promise.all([tool('timesheet'), tool('energy')]);
    const au = auditBridge;                                  // LEED O&M is never loaded just to draw the list
    const timesheet = ts.list(), energy = await en.list();
    // the job-type filter follows the list kept in Timesheet Settings
    const picker = $('#hubTeam');
    picker.innerHTML = [...ts.teams().map(t => `<option value="${esc(t)}">${esc(t === 'Personal' ? 'Private' : t)}</option>`), '<option value="All">All</option>'].join('');
    picker.value = team;
    let om = noOm;
    if (au) { om = await au.list().catch(() => noOm); try { localStorage.setItem('pm.omcache', JSON.stringify(om)); } catch {} }
    else { try { om = JSON.parse(localStorage.getItem('pm.omcache')) || noOm; } catch {} }   // last known O&M / Scorecard list
    if (mine !== run) return;
    const map = new Map();
    const row = (name, fallback) => {
      const k = key(name) || fallback;
      if (!map.has(k)) map.set(k, { key: k, name: String(name || '').trim(), ts: null, energy: [], om: null, sc: null });
      return map.get(k);
    };
    timesheet.forEach(p => {
      let r = row(p.name, 'ts:' + p.id);
      // hai dự án Timesheet trùng tên: giữ mỗi dự án một dòng
      if (r.ts) map.set('ts:' + p.id, r = { key: 'ts:' + p.id, name: p.name, ts: null, energy: [], om: null, sc: null });
      r.ts = p;
    });
    energy.sort((a, b) => b.modified - a.modified).forEach(p => row(p.name, 'en:' + p.id).energy.push(p));
    om.reports.forEach(p => { row(p.name, 'om:' + p.id).om = p; });
    om.scorecards.forEach(p => { row(p.name, 'sc:' + p.id).sc = p; });
    const codeOf = r => r.ts?.code || '~';
    rows = [...map.values()].sort((a, b) => codeOf(a).localeCompare(codeOf(b), undefined, { numeric: true }) || (a.name || '~').localeCompare(b.name || '~'));
    draw();
  }

  function draw() {
    const search = key($('#hubSearch').value);
    $('#hubTeam').hidden = library;
    const shown = rows.filter(r => (library ? !!r.ts?.closed : !r.ts?.closed && (team === 'All' || teamOf(r) === team)) && key(`${r.name} ${r.ts?.code || ''} ${r.ts?.type || ''} ${r.energy[0]?.type || ''}`).includes(search));
    shownRows = shown;
    // chỉ hiện Scorecard khi có dự án LEED BD+C, LEED O&M khi có dự án LEED O+M
    const isBdc = r => /BD\+C/.test(typeOf(r)), isOm = r => /O\+M/.test(typeOf(r));
    const anyBdc = shown.some(isBdc), anyOm = shown.some(isOm);
    const total = f => shown.reduce((s, r) => s + (f(r) || 0), 0);
    const card = (label, value, what) => `<button type="button" class="card" data-card="${what}"><span>${label}</span><b>${value}</b></button>`;
    $('#hubTotals').innerHTML = card('Projects', shown.length, 'projects')
      + card('Final hours', num(total(r => r.ts?.finalHours), 2) + ' h', 'hours')
      + card('Tasks done', `${total(r => r.ts?.done)} / ${total(r => r.ts?.count)}`, 'tasks')
      + (team === 'Outsource' ? card('Outsource cost', num(total(r => r.ts?.cost), 0) + ' ₫', 'cost') + card('Not paid yet', num(total(r => r.ts?.unpaid), 0) + ' ₫', 'unpaid') : '')
      + card('Overdue tasks', total(r => r.ts?.late), 'late')
      + card('With energy calculation', shown.filter(r => r.energy.length).length, 'energy')
      + (anyBdc ? card('With scorecard', shown.filter(r => isBdc(r) && r.sc).length, 'sc') : '');
    const closedCount = rows.filter(r => r.ts?.closed).length;
    $('#hubLib').textContent = library ? '← Project list' : 'Library' + (closedCount ? ` (${closedCount})` : '');
    $('#hubLib').setAttribute('aria-pressed', library);
    const open = unpaid().length;
    $('#hubPay').hidden = team !== 'Outsource';
    $('#hubPay').textContent = 'Payment status' + (open ? ` (${open} unpaid)` : '');
    const body = shown.map(r => {
      const t = r.ts, e = r.energy[0];
      const i = rows.indexOf(r);
      return `<tr data-i="${i}"${{ ok: ' class="done"', doing: ' class="doing"', bad: ' class="late"' }[statusOf(t)[1]] || ''}><td><b>${esc(t?.code || '-')}</b></td><td class="name"><b>${esc(r.name || '(untitled)')}</b></td><td>${esc(t?.type ? t.type + (t.type === 'LEED BD+C' ? ' · ?' : '') : e?.type || '-')}</td><td><span class="st ${statusOf(t)[1]}">${t?.closed ? 'Closed ' + dmy(t.closed) : statusOf(t)[0]}</span></td>`
        + `<td class="n">${t ? `${t.done} / ${t.count}` : '-'}</td><td class="n">${t ? num(t.finalHours, 2) + ' h' : '-'}</td><td>${dmy(t?.deadline)}</td>` + (team === 'Outsource' ? `<td class="n"><b>${t ? num(t.cost, 0) + ' ₫' : '-'}</b></td><td>${t ? `<button type="button" class="st ${t.paid ? 'ok' : 'doing'}" data-pay-detail="${i}" title="Which part is paid">${t.payLabel}${t.paid && t.paidDate ? ' ' + dmy(t.paidDate) : ''}</button>` : '-'}</td>` : '')
        + `<td>${e ? esc(e.revision) + (e.base ? ` · ${num(e.saving * 100)}%` : '') + (e.points && e.points !== '-' ? ` · ${esc(e.points)} pts` : '') + (r.energy.length > 1 ? ` <small>+${r.energy.length - 1} older</small>` : '') : '-'}</td>`
        + (anyBdc ? `<td>${isBdc(r) ? (r.sc ? `<span title="${esc(r.sc.level)}">${esc(r.sc.points)} pts</span>` : '0 pts') : '-'}</td>` : '')
        + (anyOm ? `<td>${isOm(r) && r.om ? 'Report' : '-'}</td>` : '')
        + `<td class="acts"><button data-act="menu" class="icon" title="Open tools" aria-label="Open tools of ${esc(r.name)}">⋯</button></td></tr>`;
    }).join('');
    $('#hubTable').innerHTML = shown.length
      ? '<table><thead><tr><th>Code</th><th>Project</th><th>Service</th><th>Status</th><th>Tasks done</th><th>Final hours</th><th>Deadline</th>' + (team === 'Outsource' ? '<th>Cost</th><th>Payment</th>' : '') + '<th>Energy</th>' + (anyBdc ? '<th>Scorecard</th>' : '') + (anyOm ? '<th>LEED O&amp;M</th>' : '') + '<th></th></tr></thead><tbody>' + body + '</tbody></table>'
      : `<p class="empty">${library ? 'No closed project yet.' : rows.length ? 'No project found.' : 'No project yet. Click + to add one.'}</p>`;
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
    form.team.innerHTML = ts.teams().map(t => `<option value="${esc(t)}"${t === team ? ' selected' : ''}>${esc(t === 'Personal' ? 'Private' : t)}</option>`).join('');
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
    // đúng loại dịch vụ thì LEED O&M / Scorecard nhận dự án ngay
    message('');
    await refresh();                                  // the new project shows at once
    if (info.type === 'LEED O+M' || info.type === 'LEED BD+C') {
      const au = await Promise.race([tool('audit').catch(() => null), new Promise(resolve => setTimeout(() => resolve(null), 20000))]);
      auditBridge = auditBridge || au;
      if (au && info.type === 'LEED O+M') await au.addReport(info.name);
      if (au && info.type === 'LEED BD+C') await au.addScorecard(info.name, info.rating);
      await refresh();
    }
  }

  let showFn = () => {}, current = '';
  // dự án đang mở: menu trái hiện các công cụ của riêng dự án đó
  const typeOf = r => `${r.ts?.type || ''} ${r.energy[0]?.type || ''}`;
  const announce = (r, what) => {
    current = key(r.name);
    window.gvProject?.({ name: r.name || '(untitled)', bdc: /BD\+C/.test(typeOf(r)), om: /O\+M/.test(typeOf(r)) }, what);
  };

  async function act(r, what, show) {
    message('');
    const name = r.name || '(untitled)';
    if (['timesheet', 'energy', 'om', 'sc'].includes(what)) announce(r, what);
    if (what === 'timesheet') {
      const ts = await tool('timesheet');
      const id = r.ts?.id || ts.add({ name, code: nextCode(), type: '', team: 'GreenViet' });
      if (!id) return;
      show('timesheet', true);
      ts.open(id);
    } else if (what === 'energy') {
      const en = await tool('energy');
      show('energy', true);
      if (r.energy[0]) await en.open(r.energy[0].id); else await en.add({ name });
    } else if (what === 'menu') {
      // các lựa chọn của dự án: công cụ, đổi tên, xoá
      const dlg = $('#toolDialog');
      dlg.querySelector('h2').textContent = name;
      const has = { timesheet: r.ts, energy: r.energy[0], om: r.om, sc: r.sc };
      dlg.querySelectorAll('button[data-act]').forEach(btn => {
        const base = btn.dataset.label;
        btn.textContent = btn.dataset.act in has && !has[btn.dataset.act] ? '+ ' + base : base;
        btn.classList.toggle('off', btn.dataset.act in has && !has[btn.dataset.act]);
      });
      // LEED O&M chỉ cho dự án LEED O+M, Scorecard chỉ cho LEED BD+C
      dlg.querySelector('[data-act=energy]').hidden = /O\+M/.test(typeOf(r));
      dlg.querySelector('[data-act=om]').hidden = !/O\+M/.test(typeOf(r));
      dlg.querySelector('[data-act=sc]').hidden = !/BD\+C/.test(typeOf(r));
      dlg.querySelector('[data-act=close]').textContent = r.ts?.closed ? 'Reopen project' : 'Close project';
      dlg.dataset.row = String(rows.indexOf(r));
      dlg.showModal();
    } else if (what === 'om' || what === 'sc') {
      const au = await getAudit();
      show('audit', true);
      if (what === 'om') await au.openReport(r.om?.id || await au.addReport(name));
      else await au.openScorecard(r.sc?.id || await au.addScorecard(name, (r.ts?.type || '').split(' · ')[1]));
      refresh();
    } else if (what === 'close') {
      const reopen = !!r.ts?.closed;
      if (!reopen) {
        const left = r.ts ? r.ts.count - r.ts.done : 0;
        const warn = [left > 0 && `${left} task(s) are not done`, r.ts?.team === 'Outsource' && r.ts.unpaid > 0 && `${num(r.ts.unpaid, 0)} ₫ is not paid yet`].filter(Boolean).join(' and ');
        if (!confirm(`Close "${name}"?${warn ? ' Note: ' + warn + '.' : ''} It moves to the Library and can be reopened.`)) return;
      }
      const ts = await tool('timesheet');
      const id = r.ts?.id || ts.add({ name, code: nextCode(), type: '', team: 'GreenViet' });
      if (!id) return;
      ts.setClosed(id, !reopen);
      if (!reopen && key(r.name) === current) { current = ''; window.gvProject?.(null); }
      await refresh();
      message(reopen ? `"${name}" is back in the project list.` : `"${name}" moved to the Library.`);
    } else if (what === 'rename') {
      const next = (prompt('Project name', r.name) || '').trim().replace(/\s+/g, ' ').slice(0, 140);
      if (!next || next === r.name) return;
      if (rows.some(x => x !== r && key(x.name) === key(next))) { message(`"${next}" already exists.`); return; }
      if (r.ts) (await tool('timesheet')).rename(r.ts.id, next);
      for (const p of r.energy) await (await tool('energy')).rename(p.id, next);
      if (r.om) await (await getAudit()).rename('report', r.om.id, next);
      if (r.sc) await (await getAudit()).rename('scorecard', r.sc.id, next);
      await refresh();
    } else if (what === 'delete') {
      const parts = [r.ts && 'Timesheet tasks', r.energy.length && `${r.energy.length} energy calculation(s)`, r.om && 'LEED O&M report', r.sc && 'Scorecard'].filter(Boolean).join(' and ');
      if (!confirm(`Delete "${name}" (${parts})? This cannot be undone.`)) return;
      const kept = r.ts ? (await tool('timesheet')).remove(r.ts.id) : '';
      // còn giờ công thì giữ lại cả dự án, không xoá một nửa
      if (kept) { message(kept + ' Nothing was deleted.'); return; }
      if (key(r.name) === current) { current = ''; window.gvProject?.(null); }
      for (const p of r.energy) await (await tool('energy')).remove(p.id);
      if (r.om) await (await getAudit()).remove('report', r.om.id);
      if (r.sc) await (await getAudit()).remove('scorecard', r.sc.id);
      await refresh();
    }
  }

  function init(getTool, show, current) {
    tool = getTool;
    showFn = show;
    team = current;

    const fail = err => message(err.message);
    $('#hubSearch').addEventListener('input', draw);
    $('#hubLib').addEventListener('click', () => { library = !library; message(''); draw(); });
    const exportList = async choice => {
      const [format, by] = choice.split('-');
      const ids = shownRows.map(r => r.ts?.id).filter(Boolean);
      // theo owner: dự án đã đóng mà còn tiền chưa thu vẫn phải có trong file
      if (by && !library && team === 'Outsource') ids.push(...unpaid().filter(r => r.ts.closed).map(r => r.ts.id));
      if (!ids.length) { message('No project to export.'); return; }
      const label = team === 'Personal' ? 'Private' : team;
      const ts = await tool('timesheet');
      // PDF: cửa sổ in mở trong khung Timesheet nên khung đó phải đang hiện
      if (format === 'pdf') show('timesheet', true);
      ts[by ? 'exportByOwner' : 'exportProjects'](ids, format, team === 'Outsource', label);
      if (format === 'pdf') show('projects');
    };
    // nút Payment status: danh sách dự án Outsource chưa thanh toán để tick nhanh
    const openPay = owner => {
      const groups = byOwner(unpaid());
      $('#payList').innerHTML = groups.length
        ? groups.map(g => `<details${!owner || g.name === owner ? ' open' : ''}><summary>${esc(g.name)} · ${g.items.length} project(s) · <b>${num(g.total, 0)} ₫</b></summary><label class="own-all"><input type="checkbox" data-owner-all> Select all · ${esc(g.name)}</label>`
          + g.items.map(({ r, group, cost }) => `<label><input type="checkbox" value="${esc(JSON.stringify([r.ts.id, group, g.name]))}"> ${esc(r.ts.code || '')} ${esc(r.name || '(untitled)')}${group ? ' · ' + esc(group) : ''}<small>${num(cost, 0)} ₫</small></label>`).join('') + '</details>').join('')
        : '<p class="empty">Every Outsource project is paid.</p>';
      $('#payAll').checked = false;
      $('#payAll').disabled = $('#payGo').disabled = !groups.length;
      $('#payDialog').showModal();
    };
    $('#hubPay').addEventListener('click', () => openPay());
    // bấm vào ô số liệu: liệt kê các dự án đứng sau con số đó
    const CARDS = {
      projects: ['Projects', () => true, r => statusOf(r.ts)[0]],
      hours: ['Final hours', r => r.ts?.finalHours > 0, r => num(r.ts.finalHours, 2) + ' h'],
      tasks: ['Tasks done', r => r.ts?.count > 0, r => `${r.ts.done} / ${r.ts.count}`],
      cost: ['Outsource cost', r => r.ts?.cost > 0, r => num(r.ts.cost, 0) + ' ₫'],
      late: ['Overdue tasks', r => r.ts?.late > 0, r => String(r.ts.late)],
      energy: ['With energy calculation', r => r.energy.length > 0, r => r.energy[0].revision || ''],
      sc: ['With scorecard', r => r.sc, r => r.sc.points + ' pts']
    };
    // Outsource cost: tổng đã thu / chưa thu, rồi từng dự án chia theo đợt
    const costDetail = () => {
      const list = shownRows.filter(r => r.ts?.cost > 0);
      const money = v => num(v, 0) + ' ₫';
      const unpaidAll = list.reduce((n, r) => n + r.ts.unpaid, 0), all = list.reduce((n, r) => n + r.ts.cost, 0);
      $('#cardTitle').textContent = `Outsource cost · ${money(all)}`;
      $('#cardList').innerHTML = `<div class="payline sum"><span>Paid</span><b>${money(all - unpaidAll)}</b></div><div class="payline sum"><span>Not paid</span><b>${money(unpaidAll)}</b></div>`
        + list.map(r => {
          const versions = (r.ts.versions || []).filter(v => v.cost > 0);
          return `<button type="button" data-row="${rows.indexOf(r)}"><span>${esc(r.ts.code || '')} ${esc(r.name)}</span><b>${money(r.ts.cost)}</b></button>`
            + versions.map(v => `<div class="payline part"><span>${esc(v.group || '')}</span><b>${money(v.cost)}</b><span class="st ${v.paid ? 'ok' : 'doing'}">${v.paid ? 'Paid' : 'Unpaid'}</span></div>`).join('');
        }).join('');
      $('#cardDialog').showModal();
    };
    $('#hubTotals').addEventListener('click', event => {
      const what = event.target.closest('[data-card]')?.dataset.card;
      if (!what) return;
      if (what === 'unpaid') { openPay(); return; }
      if (what === 'cost') { costDetail(); return; }
      const [title, match, value] = CARDS[what];
      const list = shownRows.filter(match);
      $('#cardTitle').textContent = `${title} · ${list.length} project(s)`;
      $('#cardList').innerHTML = list.length
        ? list.map(r => `<button type="button" data-row="${rows.indexOf(r)}"><span>${esc(r.ts?.code || '')} ${esc(r.name || '(untitled)')}</span><b>${esc(value(r))}</b></button>`).join('')
        : '<p class="empty">No project.</p>';
      $('#cardDialog').showModal();
    });
    $('#cardList').addEventListener('click', event => {
      const b = event.target.closest('button[data-row]');
      if (!b) return;
      const r = rows[Number(b.dataset.row)];
      $('#cardDialog').close();
      if (r) act(r, 'timesheet', show).catch(fail);
    });
    $('#payAll').addEventListener('change', event => $('#payList').querySelectorAll('input').forEach(box => { box.checked = event.target.checked; }));
    // tick "Select all" của một owner thì tick hết khoản của người đó; hai ô Select all tự cập nhật theo các ô con
    $('#payList').addEventListener('change', event => {
      const group = event.target.closest('details');
      const boxes = [...group.querySelectorAll('input:not([data-owner-all])')];
      if (event.target.matches('[data-owner-all]')) boxes.forEach(box => { box.checked = event.target.checked; });
      group.querySelector('[data-owner-all]').checked = boxes.every(box => box.checked);
      $('#payAll').checked = [...$('#payList').querySelectorAll('input:not([data-owner-all])')].every(box => box.checked);
    });
    $('#payDialog form').addEventListener('submit', async event => {
      if (event.submitter?.value !== 'ok') return;
      const ids = [...new Set([...$('#payList').querySelectorAll('input:checked:not([data-owner-all])')].map(box => box.value))];
      const ts = await tool('timesheet');
      ids.forEach(value => { const [id, group, owner] = JSON.parse(value); ts.setPaid(id, true, group, owner); });
      if (ids.length) message(`${ids.length} item(s) marked as paid.`);
      await refresh();
    });
    exporter = format => exportList(format).catch(fail);
    $('#hubDialog select[name=type]').addEventListener('change', event => { $('#ratingRow').hidden = event.target.value !== 'LEED BD+C'; });
    $('#hubNew').addEventListener('click', () => newProject().catch(fail));
    $('#hubDialog form').addEventListener('submit', event => {
      if (event.submitter?.value === 'ok') create(event.target).catch(fail);
    });
    $('#toolDialog').addEventListener('click', event => {
      const button = event.target.closest('button[data-act]');
      if (!button) return;
      const dlg = $('#toolDialog');
      const r = rows[Number(dlg.dataset.row)];
      dlg.close();
      if (r) act(r, button.dataset.act, show).catch(fail);
    });
    // bấm ô Payment: đợt nào đã thu, đợt nào chưa; đổi được ngay tại đây
    const payDetail = i => {
      const r = rows[i], list = r.ts.versions || [];
      $('#cardTitle').textContent = `${r.name} · ${r.ts.payLabel}`;
      $('#cardList').innerHTML = list.map(v => `<div class="payline"><span>${esc(v.group || r.name)}</span><b>${num(v.cost, 0)} ₫</b><span class="st ${v.paid ? 'ok' : 'doing'}">${v.paid ? 'Paid' : 'Unpaid'}</span>`
        + `<button type="button" class="pill" data-toggle="${i}" data-group="${esc(v.group)}" data-to="${v.paid ? '' : '1'}">${v.paid ? 'Set unpaid' : 'Mark paid'}</button></div>`).join('') || '<p class="empty">No tasks.</p>';
      if (!$('#cardDialog').open) $('#cardDialog').showModal();
    };
    $('#cardList').addEventListener('click', async event => {
      const b = event.target.closest('button[data-toggle]');
      if (!b) return;
      const name = rows[Number(b.dataset.toggle)].name, id = rows[Number(b.dataset.toggle)].ts.id;
      const ts = await tool('timesheet');
      ts.setPaid(id, !!b.dataset.to, b.dataset.group);
      await refresh();
      const i = rows.findIndex(r => r.ts?.id === id);
      if (i >= 0) payDetail(i); else message(name + ' updated.');
    });
    $('#hubTable').addEventListener('click', event => {
      const pay = event.target.closest('[data-pay-detail]');
      if (pay) { payDetail(Number(pay.dataset.payDetail)); return; }
      if (event.target.closest('select[data-pay]')) return;
      const button = event.target.closest('button[data-act]');
      const line = event.target.closest('tr[data-i]');
      if (!line) return;
      const r = rows[Number(line.dataset.i)];
      // bấm vào dòng: mở công cụ đang có dữ liệu
      act(r, button ? 'menu' : 'timesheet', show).catch(fail);
    });
  }

  const openTool = what => { const r = rows.find(x => key(x.name) === current); if (r) act(r, what, showFn).catch(err => message(err.message)); };

  return { init, openTool, exportCurrent: format => exporter(format), setTeam: next => { team = next; draw(); }, refresh: () => refresh().catch(err => message(err.message)) };
})();

// ---------- bấm tiêu đề cột để sắp xếp A→Z / Z→A (mọi bảng, giữ lại khi vẽ lại) ----------
(() => {
  const chosen = new Map();   // tiêu đề của bảng → {col, dir}
  const heads = table => [...(table.tHead?.rows[0]?.cells || [])];
  const idOf = table => heads(table).map(th => th.textContent.replace(/[▲▼]/g, '').trim()).join('|');
  const valueOf = cell => {
    if (!cell) return '';
    const control = cell.querySelector('select,input');
    let text = control ? (control.tagName === 'SELECT' ? control.selectedOptions[0]?.text || '' : control.value) : cell.textContent;
    text = text.trim();
    const date = text.match(/(\d{2})\/(\d{2})\/(\d{4})/);
    if (date) return date[3] + date[2] + date[1];
    return text.replace(/(\d),(?=\d{3})/g, '$1');
  };
  const compare = (a, b) => a.localeCompare(b, 'vi', { numeric: true, sensitivity: 'base' });
  function apply(table) {
    const state = chosen.get(idOf(table));
    if (!state || !table.tBodies[0]) return;
    heads(table).forEach((th, i) => {
      const mark = i === state.col ? (state.dir > 0 ? ' ▲' : ' ▼') : '';
      let span = th.querySelector('.sort-mark');
      if (!span) { span = document.createElement('span'); span.className = 'sort-mark'; th.append(span); }
      if (span.textContent !== mark) span.textContent = mark;
    });
    // dòng tiêu đề đợt / dòng tổng đứng yên, chỉ xếp các dòng giữa chúng
    const body = table.tBodies[0], rows = [...body.rows], order = [];
    let run = [];
    const flush = () => { order.push(...run.sort((a, b) => state.dir * compare(valueOf(a.cells[state.col]), valueOf(b.cells[state.col])))); run = []; };
    rows.forEach(row => { if (row.querySelector('th') || row.classList.contains('total-row') || row.querySelector('strong') && row.cells[0].textContent.trim() === 'Total') { flush(); order.push(row); } else run.push(row); });
    flush();
    if (order.some((row, i) => row !== rows[i])) body.append(...order);
  }
  document.addEventListener('click', event => {
    const th = event.target.closest('thead th');
    const table = th?.closest('table');
    if (!table || !th.textContent.trim()) return;
    const id = idOf(table), old = chosen.get(id);
    chosen.set(id, { col: th.cellIndex, dir: old?.col === th.cellIndex ? -old.dir : 1 });
    apply(table);
  });
  const watch = () => observer.observe(document.body, { childList: true, subtree: true });
  const observer = new MutationObserver(() => { observer.disconnect(); document.querySelectorAll('table').forEach(apply); watch(); });
  const style = document.createElement('style');
  style.textContent = 'thead th { cursor:pointer; user-select:none; }';
  document.head.append(style);
  watch();
})();
