/* Bản web: không có server. Các lời gọi /api/... được xử lý ngay trong trình duyệt,
   dự án lưu trong bộ nhớ (IndexedDB) trên máy của người dùng, không gửi đi đâu. */
'use strict';
window.WEB = true;

(() => {
  const realFetch = window.fetch.bind(window);
  const database = new Promise((resolve, reject) => {
    const open = indexedDB.open('gv-energy-saving', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('projects', { keyPath: 'id' });
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  const store = async (mode, act) => {
    const db = await database;
    return new Promise((resolve, reject) => {
      const tx = db.transaction('projects', mode);
      const request = act(tx.objectStore('projects'));
      tx.oncomplete = () => resolve(request && request.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  };
  // xin trình duyệt không tự dọn dữ liệu
  navigator.storage?.persist?.().catch(() => {});

  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  // Hỏi nơi lưu; trả về tên đã lưu, '' nếu bấm Cancel
  async function download(blob, name) {
    if (window.showSaveFilePicker) try {
      const handle = await window.showSaveFilePicker({ suggestedName: name });
      const writer = await handle.createWritable();
      await writer.write(blob);
      await writer.close();
      return handle.name;
    } catch (error) {
      if (error.name === 'AbortError') return '';
      if (error.name !== 'SecurityError' && error.name !== 'NotAllowedError') throw error;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    return name;
  }

  function fileName(project) {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    const clean = String(project || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/^[ .-]+|[ .-]+$/g, '').slice(0, 50) || 'Project';
    const stem = `${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}_GV_Energy Saving Calculation_${clean}`;
    const used = JSON.parse(localStorage.getItem('gv-energy-exports') || '{}');
    const n = used[stem] || 0;
    used[stem] = n + 1;
    localStorage.setItem('gv-energy-exports', JSON.stringify(used));
    return `${stem}_rev${p(n)}.xlsx`;
  }

  async function api(url, options) {
    const body = options.body ? JSON.parse(options.body) : {};
    if (url === '/api/meta') return reply(await (await realFetch('meta.json')).json());
    if (url === '/api/projects') {
      const all = await store('readonly', s => s.getAll());
      return reply(all.map(p => ({ id: p.id, name: String(p.data.general.project || '').trim(), modified: p.modified }))
        .sort((a, b) => b.modified - a.modified));
    }
    if (url.startsWith('/api/project?id=')) {
      const found = await store('readonly', s => s.get(url.split('=')[1]));
      return found ? reply(found.data) : reply({ error: 'Project not found' }, 500);
    }
    if (url === '/api/project/save') {
      await store('readwrite', s => s.put({ id: body.id, data: body.data, modified: Date.now() / 1000 }));
      return reply({ ok: true });
    }
    if (url === '/api/project/delete') {
      await store('readwrite', s => s.delete(body.id));
      return reply({ ok: true });
    }
    if (url === '/api/export') {
      const template = await (await realFetch('template.xlsx')).arrayBuffer();
      const blob = await XlsxWeb.build(template, body.data, body.sheets);
      const name = fileName(body.data.general.project);
      const saved = await download(blob, name);
      if (!saved) return reply({ error: 'Export cancelled' }, 500);
      return reply({ file: saved, name: saved });
    }
    return reply({ error: 'Not available on the web version' }, 500);
  }

  window.fetch = (url, options = {}) => {
    if (typeof url !== 'string' || !url.startsWith('/api/')) return realFetch(url, options);
    return api(url, options).catch(err => reply({ error: err.message }, 500));
  };

  // bản web không có nút tắt app và chỉ xuất Excel
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelector('#btnQuit').hidden = true;
    const pdf = document.querySelector('#exportDlg input[value="pdf"]');
    pdf.disabled = true;
    pdf.closest('label').hidden = true;
    const note = document.createElement('p');
    note.className = 'webnote';
    note.textContent = 'PDF: open the Excel file and use Save As > PDF.';
    pdf.closest('.formats').after(note);
  });
})();
