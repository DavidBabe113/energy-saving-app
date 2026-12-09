/* Cầu nối để List Project đọc và thao tác báo cáo LEED O&M và Scorecard của từng dự án.
   Chạy bên trong khung LEED O&M (cùng tên miền), dùng các hàm có sẵn của app đó. */
'use strict';
(() => {
  const ready = new Promise((resolve, reject) => {
    let tries = 0;
    const timer = setInterval(() => {
      const g = window.__gvOm;
      if (g && g.tplBytes) { clearInterval(timer); resolve(); }
      else if (++tries > 400) { clearInterval(timer); reject(new Error('LEED O&M did not start')); }
    }, 50);
  });
  const G = new Proxy({}, { get: (_, k) => window.__gvOm[k] });
  const { document } = window;

  // gỡ Task Tracker và Meeting Notes khỏi app
  const style = document.createElement('style');
  style.textContent = '#tabTT,#bToolsS,#bIssueS,#bLibS,#bHist,#setTabs [data-t="mt"]{display:none!important}';
  document.head.appendChild(style);
  ready.then(() => {
    if (!G.getScList) return;
    // Scorecard luôn mở đúng một dự án: không có màn danh sách và không đổi tên được
    G.setScList(function (box) { box.textContent = ''; parent.gvShow?.('projects'); });
    const edit = G.getScEditor();
    G.setScEditor(function (box) {
      edit.apply(this, arguments);
      box.querySelectorAll('input.scname').forEach(input => { input.readOnly = true; input.tabIndex = -1; input.style.pointerEvents = 'none'; });
      // Save giống Energy: một lần bấm là lưu luôn phiên bản mới (v1, v2...) kèm ngày giờ, không hỏi ghi chú
      const save = [...box.querySelectorAll('button')].find(button => button.textContent.trim() === 'Save');
      if (save) save.addEventListener('click', () => setTimeout(() => {
        const modal = document.querySelector('#mScSave');
        if (modal && !modal.hidden) document.querySelector('#scSvGo').click();
      }, 0));
    });
  }).catch(() => {});
  ready.then(() => {
    const draw = G.getRenderTools();
    G.setRenderTools(function () {
      draw.apply(this, arguments);
      document.querySelectorAll('#tl .toolcard').forEach(card => { if (/^(Task Tracker|Meeting Notes)/.test(card.textContent.trim())) card.remove(); });
    });
  }).catch(() => {});

  // đi theo flow List Project -> dự án: màn danh sách Scorecard (3 dự án) không bao giờ hiện, lùi ra là về List Project
  let backTimer = 0;
  new MutationObserver(() => {
    clearTimeout(backTimer);
    backTimer = setTimeout(() => {
      const box = document.querySelector('#scr');
      if (box && !box.hidden && box.textContent.trim() && !box.querySelector('input.scname')) parent.gvShow?.('projects');
    }, 120);
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });

  // tên Scorecard chỉ đổi được ở List Project
  new MutationObserver(() => document.querySelectorAll('#scr input.scname').forEach(i => { i.readOnly = true; i.tabIndex = -1; }))
    .observe(document.body, { childList: true, subtree: true });

  const key = name => String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const log = async (scorecard, text) => {
    if (!G.il.loaded) await G.ilLoad();
    G.il.entries.push({ id: G.uid2(), kind: 'issue', at: Date.now(), scName: scorecard.name, text, closed: true });
    await G.ilSave();
  };
  const reports = async () => {
    const db = await G.idb();
    const keys = await new Promise((ok, no) => { const r = db.transaction('kv').objectStore('kv').getAllKeys(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const rows = [];
    for (const k of keys.filter(k => String(k).startsWith('proj:'))) {
      const p = await G.kvGet(k);
      if (p && !p.deletedAt) rows.push({ id: p.id, name: String(p.name || '').trim(), type: p.type || 'ashrae-l1', updated: p.updated || p.created || 0 });
    }
    return rows;
  };

  window.gvBridge = {
    ready,
    async list() {
      await ready;
      if (!G.sc.loaded) await G.scLoad();
      return {
        reports: await reports(),
        scorecards: G.sc.list.map(s => { const a = G.scAchieved(s); return { id: s.id, name: String(s.name || '').trim(), target: s.target, points: a.pts, level: a.lv, versions: (s.versions || []).length }; }),
      };
    },
    async addReport(name) {
      await ready;
      const id = 'p' + Date.now().toString(36);
      await G.kvSet('proj:' + id, { id, name, texts: {}, imgs: {}, measures: G.LIB ? G.defaultMeasures() : undefined, info: { name }, type: 'ashrae-l1', status: 'new', created: Date.now(), cloudDirty: true, updated: Date.now() });
      G.cloudKick();
      return id;
    },
    async addScorecard(name, rating) {
      await ready;
      if (!G.sc.loaded) await G.scLoad();
      const s = G.scNew(name);
      const systems = { NC: 'New Construction', CS: 'Core and Shell', School: 'Schools', Healthcare: 'Healthcare' };
      if (systems[rating]) s.rating = 'LEED v4 BD+C: ' + systems[rating];
      G.sc.list.push(s);
      await G.scSave();
      await log(s, 'Scorecard created from List Project');
      return s.id;
    },
    async openReport(id) {
      await ready;
      await G.openProject(id);
      G.setTab('r');
    },
    async openScorecard(id) {
      await ready;
      if (!G.sc.loaded) await G.scLoad();
      G.sc.cur = id;
      G.setTab('score');
      G.renderScore();
    },
    async rename(kind, id, name) {
      await ready;
      if (kind === 'report') {
        const p = await G.kvGet('proj:' + id);
        if (!p) return;
        p.name = name; p.info = Object.assign({}, p.info, { name }); p.updated = Date.now(); p.cloudDirty = true;
        await G.kvSet('proj:' + id, p);
        if (G.proj && G.proj.id === id) { G.proj.name = name; document.querySelector('#projName').textContent = name; }
      } else {
        if (!G.sc.loaded) await G.scLoad();
        const s = G.sc.list.find(x => x.id === id);
        if (!s) return;
        const before = s.name;
        s.name = name;
        await G.scSave();
        await log(s, `Project renamed from List Project: ${before} → ${name}`);
      }
    },
    async remove(kind, id) {
      await ready;
      if (kind === 'report') { await G.trashProject(id); return; }
      if (!G.sc.loaded) await G.scLoad();
      const s = G.sc.list.find(x => x.id === id);
      if (!s) return;
      await log(s, 'Scorecard deleted from List Project');
      G.sc.list = G.sc.list.filter(x => x.id !== id);
      if (G.sc.cur === id) G.sc.cur = null;
      await G.scSave();
    },
    key,
  };
})();
