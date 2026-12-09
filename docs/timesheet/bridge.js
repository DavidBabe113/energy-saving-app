/* Cầu nối để tab Projects (khung chung) đọc và thao tác dự án của Timesheet */
'use strict';
(() => {
  const find = id => state.projects.find(p => p.id === id);
  const done = () => { render(); return true; };

  window.gvBridge = {
    types: () => TYPES.map(value => ({ value, label: typeLabel(value) })),
    teams: () => TEAMS,
    list: () => state.projects.map(p => {
      const s = projectStats(p);
      return { id: p.id, name: p.name, code: p.code, type: typeLabel(p.type), team: p.team || 'GreenViet', deadline: p.deadline || '', done: s.done, count: s.count, late: s.late, hours: s.total / 100 };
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
