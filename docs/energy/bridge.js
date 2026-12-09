/* Cầu nối để tab Projects (khung chung) đọc và thao tác dự án của Energy Saving */
'use strict';
(() => {
  // chờ app khởi động xong rồi vào thẳng trang tính (danh sách dự án nằm ở tab Projects chung)
  const ready = new Promise((resolve, reject) => {
    let tries = 0;
    const timer = setInterval(() => {
      if (data && projectRun > 0) { clearInterval(timer); showView('energy'); resolve(); }
      else if (++tries > 300) { clearInterval(timer); reject(new Error('Energy Saving did not start')); }
    }, 50);
  });
  const load = async id => (id === currentId ? data : normalise(await (await fetch('/api/project?id=' + id)).json()));

  window.gvBridge = {
    ready,
    async list() {
      await ready;
      await flush();
      const items = await (await fetch('/api/projects')).json();
      const rows = await Promise.all(items.map(async item => {
        try {
          const s = summaryOf(item, await load(item.id));
          return { id: s.id, name: s.name.trim(), type: s.type, revision: s.revision, base: s.base, saving: s.saving, points: s.points, filled: Boolean(s.hasEnergy || s.hasSolar), modified: item.modified };
        } catch { return null; }
      }));
      // bỏ dự án trống chưa đặt tên mà app tự tạo
      return rows.filter(r => r && (r.name || r.filled));
    },
    // Export của trang Energy: file Excel theo template
    async exportPage(format) {
      await ready;
      if (format === 'xlsx') document.querySelector('#btnExport').click();
    },
    async add({ name }) {
      await ready;
      const content = blank();
      content.general.project = name;
      await createProject(content);
      showView('energy');
      return currentId;
    },
    async open(id) {
      await ready;
      if (id !== currentId) await openProject(id);
      showView('energy');
    },
    async rename(id, name) {
      await ready;
      await flush();
      const content = await load(id);
      content.general.project = name;
      await post('/api/project/save', { id, data: content });
      if (id === currentId) renderAll(false);
      await refreshList();
    },
    async remove(id) {
      await ready;
      await flush();
      const current = id === currentId;
      if (current) { clearTimeout(autoTimer); data = null; clearTimeout(saveTimer); saveTimer = null; }
      await post('/api/project/delete', { id });
      const list = await refreshList();
      if (current) {
        if (list.length) await openProject(list[0].id); else await createProject(blank());
        showView('energy');
      }
    },
  };

  document.addEventListener('click', event => {
    if (!event.target.closest('.tab[data-tab="projects"]')) return;
    event.stopImmediatePropagation();
    parent.gvShow?.('projects');
  }, true);
})();
