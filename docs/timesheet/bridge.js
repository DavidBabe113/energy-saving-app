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
    teams: () => [...TEAMS],
    ratings: () => RATINGS,
    list: () => state.projects.map(p => {
      const s = projectStats(p);
      const money = costTotals(p, s.logs);
      const parts = new Map();   // khoản chưa thu, chia theo đợt (group) và owner
      let unpaid = 0;
      for (const t of p.tasks) {
        if (taskPaid(p, t)) continue;
        const cost = costOf(finalCents(loggedCents(s.logs, t), t), t);
        const group = t.group || '', owner = (t.owner || '').trim() || 'No owner', k = group + '|' + owner;
        const part = parts.get(k) || { group, owner, cost: 0 };
        part.cost += cost; unpaid += cost; parts.set(k, part);
      }
      return { id: p.id, closed: p.closed || '', name: p.name, code: p.code, type: typeLabel(p.type) + (p.rating ? ' · ' + p.rating : ''), team: p.team || 'GreenViet', deadline: p.deadline || '', done: s.done, count: s.count, late: s.late, hours: s.total / 100, finalHours: money.final / 100, cost: money.cost, unpaid, parts: [...parts.values()], payLabel: paidLabel(p), versions: [...new Set(p.tasks.map(t => t.group || ''))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map(group => {
        const list = p.tasks.filter(t => (t.group || '') === group);
        return { group, cost: list.reduce((n, t) => n + costOf(finalCents(loggedCents(s.logs, t), t), t), 0), paid: list.every(t => taskPaid(p, t)) };
      }), paid: paidLabel(p) === 'Paid', paidDate: p.paidDate || '' };
    }),
    add({ name, code, type, team, rating }) {
      const id = newId();
      const ok = save(data => {
        const project = { id, code, name, type: TYPES.includes(type) ? type : 'Khác', rating: type === 'LEED BD+C' && RATINGS.includes(rating) ? rating : '', team: team || 'GreenViet', deadline: '', priority: '', tasks: [] };
        project.tasks = templateItems(templateKey(project.type, project.team)).map(item => newTask(item, project.team));
        data.projects.push(project);
      });
      if (ok) done();
      return ok ? id : null;
    },
    // đánh dấu đã thanh toán (ngày hôm nay) hoặc bỏ đánh dấu
    setPaid: (id, paid, group, owner) => save(data => {
      const p = data.projects.find(x => x.id === id);
      p.tasks.forEach(t => { t.paid ??= p.paid; if ((group === undefined || (t.group || '') === group) && (owner === undefined || ((t.owner || '').trim() || 'No owner') === owner)) t.paid = paid ? 'paid' : ''; });
      p.paid = p.tasks.every(t => t.paid === 'paid') ? 'paid' : '';
      p.paidDate = p.paid ? today() : '';
    }) && done(),
    setClosed: (id, closed) => save(data => { data.projects.find(p => p.id === id).closed = closed ? today() : ''; }) && done(),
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
    // Export của trang đang mở: trang dự án -> dự án đó, Summary -> Summary, còn lại -> nhật ký giờ
    exportPage(format) {
      // on the Gantt chart tab the Export buttons export the Gantt chart only
      if (page === 'project' && projectTab === 'gantt') return exportGantt(format === 'xlsx' ? 'xlsx' : 'pdf');
      const project = page === 'project' ? find(projectId) : null;
      if (project) { if (format === 'xlsx') exportExcel(project, project.tasks, 'project'); else printReport(project, project.tasks); return true; }
      return page === 'summary' ? exportSummary(format) : exportHoursLog(format);
    },
    exportProjects: (ids, format, withCost, label) => exportProjectList(ids.map(find).filter(Boolean), format, withCost, label),
    exportByOwner: (ids, format, withCost, label) => exportByOwner(ids.map(find).filter(Boolean), format, withCost, label),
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

  // nút Export cùng hàng với Import list và Settings: xuất đúng trang đang mở
  const foot = document.querySelector('.sidebar-foot'), anchor = document.querySelector('#import-btn');
  if (foot && anchor) {
    const menu = document.createElement('details');
    menu.className = 'gv-xmenu';
    menu.innerHTML = '<summary class="nav-btn">Export ▾</summary><div class="gv-xlist"><button type="button" class="nav-btn" data-fmt="xlsx">Excel</button><button type="button" class="nav-btn" data-fmt="pdf">PDF</button></div>';
    anchor.after(menu);
    menu.addEventListener('click', event => {
      const choice = event.target.closest('button[data-fmt]');
      if (!choice) return;
      menu.open = false;
      window.gvBridge.exportPage(choice.dataset.fmt);
    });
    document.addEventListener('click', event => { if (!menu.contains(event.target)) menu.open = false; });
  }
})();
