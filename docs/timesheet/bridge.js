/* Cầu nối để tab Projects (khung chung) đọc và thao tác dự án của Timesheet */
'use strict';
(() => {
  const find = id => state.projects.find(p => p.id === id);
  const done = () => { render(); return true; };

  // giờ chốt và tiền của một dự án (đúng công thức của trang dự án: giờ x hệ số x đơn giá)
  const costTotals = (project, logs) => {
    let final = 0, cost = 0;
    for (const task of project.tasks) { const f = finalCents(loggedCents(logs, task), task); final += f; cost += costOf(f, task); }
    return { final, cost };
  };

  window.gvBridge = {
    types: () => TYPES.map(value => ({ value, label: typeLabel(value) })),
    teams: () => TEAMS,
    list: () => state.projects.map(p => {
      const s = projectStats(p);
      const money = costTotals(p, s.logs);
      return { id: p.id, name: p.name, code: p.code, type: typeLabel(p.type), team: p.team || 'GreenViet', deadline: p.deadline || '', done: s.done, count: s.count, late: s.late, hours: s.total / 100, finalHours: money.final / 100, cost: money.cost, paid: p.paid === 'paid', paidDate: p.paidDate || '' };
    }),
    add({ name, code, type, team }) {
      const id = newId();
      const ok = save(data => {
        const project = { id, code, name, type: TYPES.includes(type) ? type : 'Khác', team: team || 'GreenViet', deadline: '', priority: '', tasks: [] };
        project.tasks = templateItems(templateKey(project.type, project.team)).map(newTask);
        data.projects.push(project);
      });
      if (ok) done();
      return ok ? id : null;
    },
    rename: (id, name) => save(data => { data.projects.find(p => p.id === id).name = name; }) && done(),
    // trả về chữ báo lý do nếu không xoá được
    remove(id) {
      const ids = new Set(find(id).tasks.map(t => t.id));
      const used = record => [...record.regular, ...record.ot].some(row => ids.has(row.taskId));
      if (Object.values(state.weeks).some(used) || Object.values(drafts).some(used) || state.plans.some(p => ids.has(p.taskId))) {
        return 'Timesheet keeps this project because it has logged or planned time.';
      }
      const ok = save(data => {
        data.projects = data.projects.filter(p => p.id !== id);
        data.recent = data.recent.filter(x => !ids.has(x));
        data.favorites = data.favorites.filter(x => !ids.has(x));
      });
      if (!ok) return 'Timesheet could not delete the project.';
      if (projectId === id) { projectId = ''; page = 'timesheet'; }
      done();
      return '';
    },
    open: id => openProject(id),
    // xuất danh sách dự án đang hiện ra Excel hoặc PDF (kèm tiền khi withCost)
    exportProjects(ids, format, withCost, label) {
      const items = ids.map(find).filter(Boolean).map(p => {
        const s = projectStats(p), c = costTotals(p, s.logs);
        return { p, s, final: c.final, cost: c.cost };
      });
      if (!items.length) return false;
      const stamp = today(), name = 'projects-' + safeName(label || 'all') + '-' + stamp;
      if (format === 'xlsx') {
        const B = text => ({ v: text, s: 1 }), first = 5, last = first + items.length - 1;
        const head = ['Code', 'Project', 'Service', 'Team', 'Tasks done', 'Hours logged', 'Final hours'].concat(withCost ? ['Cost (VND)', 'Payment', 'Paid on'] : []).map(B);
        const rows = [[B('Projects'), label || 'All'], [B('Exported'), formatDate(stamp)], [], head,
          ...items.map(({ p, s, final, cost }, i) => [p.code, p.name, typeLabel(p.type), p.team || 'GreenViet', s.done + ' / ' + s.count, { v: s.total / 100, s: 2 }, { v: final / 100, s: 2 }].concat(withCost ? [{ v: cost, s: 0 }, p.paid === 'paid' ? 'Paid' : 'Unpaid', p.paidDate ? formatDate(p.paidDate) : ''] : [])),
          [B('Total'), '', '', '', '', { f: 'SUM(F' + first + ':F' + last + ')', v: sum(items.map(i => i.s.total)) / 100, s: 3 }, { f: 'SUM(G' + first + ':G' + last + ')', v: sum(items.map(i => i.final)) / 100, s: 3 }]
            .concat(withCost ? [{ f: 'SUM(H' + first + ':H' + last + ')', v: sum(items.map(i => i.cost)), s: 3 }] : [])];
        download(buildXlsx([{ name: 'Projects', widths: [10, 36, 16, 14, 12, 14, 14, 18, 12, 12], rows }]), name + '.xlsx');
        notify('Excel file created.');
        return true;
      }
      let box = document.getElementById('print-report');
      if (!box) { box = document.createElement('div'); box.id = 'print-report'; document.body.append(box); }
      box.innerHTML = '<h1>Projects' + (label ? ' · ' + e(label) : '') + '</h1><p class="muted">Exported ' + formatDate(stamp) + '</p>' +
        '<table><thead><tr><th>Code</th><th>Project</th><th>Service</th><th>Tasks done</th><th>Hours</th><th>Final hours</th>' + (withCost ? '<th>Cost</th><th>Payment</th>' : '') + '</tr></thead><tbody>' +
        items.map(({ p, s, final, cost }) => '<tr><td>' + e(p.code) + '</td><td>' + e(p.name) + '</td><td>' + e(typeLabel(p.type)) + '</td><td class="num">' + s.done + ' / ' + s.count + '</td><td class="num">' + hours(s.total) + '</td><td class="num">' + hours(final) + '</td>' + (withCost ? '<td class="num"><strong>' + money(cost) + '</strong></td><td>' + (p.paid === 'paid' ? 'Paid' + (p.paidDate ? ' ' + formatDate(p.paidDate) : '') : 'Unpaid') + '</td>' : '') + '</tr>').join('') +
        '<tr class="sum"><td colspan="4">Total</td><td class="num">' + hours(sum(items.map(i => i.s.total))) + '</td><td class="num">' + hours(sum(items.map(i => i.final))) + '</td>' + (withCost ? '<td class="num">' + money(sum(items.map(i => i.cost))) + '</td><td>Unpaid ' + money(sum(items.filter(i => i.p.paid !== 'paid').map(i => i.cost))) + '</td>' : '') + '</tr></tbody></table>';
      document.body.classList.add('printing');
      const done = () => { document.body.classList.remove('printing'); box.innerHTML = ''; window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done);
      notify('In the print window, choose Save as PDF.');
      window.print();
      return true;
    },
    setPaid: (id, paid) => save(data => { const p = data.projects.find(x => x.id === id); p.paid = paid ? 'paid' : ''; p.paidDate = paid ? (p.paidDate || today()) : ''; }) && done(),
    // loại dự án đang xem (chung cho cả khung): lọc Summary, Gantt và danh sách dự án của Timesheet
    setTeam(name) { const value = name === 'All' ? '' : name; summaryTeam = value; projectFilter.team = value; summaryProject = ''; render(); },
    // Summary và Timesheet là hai trang của Timesheet, chọn từ danh sách bên trái của khung chung
    go(name) { page = name; projectId = ''; render(); },
  };

  // danh sách dự án nằm ở tab Projects chung
  document.addEventListener('click', event => {
    if (!event.target.closest('[data-action="project-list"]')) return;
    event.stopImmediatePropagation();
    page = 'timesheet';
    render();
    parent.gvShow?.('projects');
  }, true);

  // đổi loại dự án ở Summary thì báo cho khung chung để danh sách và Gantt cùng đổi
  document.addEventListener('change', event => {
    if (event.target.id === 'summary-team') parent.gvTeam?.(event.target.value || 'All');
  });
})();
