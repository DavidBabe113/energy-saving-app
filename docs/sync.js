'use strict';
// Sign-in gate + cloud sync. Everything the apps keep in this browser (localStorage and the
// LEED O&M IndexedDB) is copied to the signed-in user's own rows in Supabase (row level security),
// so the same data shows on every device. Nothing is readable without signing in.
(() => {
  const URL_ = '';   // để trống: không đăng nhập, không đồng bộ, dữ liệu chỉ nằm trên máy này
  const KEY = '';    // publishable key của dự án Supabase mới (khi muốn bật lại đồng bộ)
  const TABLE = 'gvpm_store';
  const SKIP = /^(sb-|gvsync)|theme|gkey|gmodel|gv-om-cur|gv-om-lang/;
  const META = 'gvsync.meta';
  let sb, user, busy = false;
  const askPassword = location.hash === '#password';   // đọc ngay: khung chính đổi hash sau đó

  const style = document.createElement('style');
  style.textContent = `#gate{position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:#000;color:#fff;font-family:system-ui,sans-serif}
  #gate form{width:min(360px,90vw);display:grid;gap:12px}
  #gate h1{margin:0 0 4px;font-size:28px;font-weight:900;letter-spacing:-.5px}
  #gate p{margin:0 0 8px;color:#9aa0a6;font-size:14px}
  #gate input{padding:12px 14px;border-radius:12px;border:1px solid #333;background:#161616;color:#fff;font-size:15px}
  #gate button{padding:12px;border-radius:999px;border:0;font-weight:800;font-size:15px;cursor:pointer;background:#fff;color:#000}
  #gate button.alt{background:transparent;color:#9aa0a6;font-weight:600}
  #gate .msg{min-height:18px;color:#ff8a8a;font-size:13px}
  .sidefoot{margin-top:auto;display:flex;gap:8px;align-items:center}
  #gear{width:36px;height:36px;border:1px solid var(--ink);border-radius:999px;background:transparent;color:var(--ink);font-size:17px;cursor:pointer;display:grid;place-items:center;padding:0}
  #gear:hover{background:var(--ink);color:var(--invert)}
  #acct{position:fixed;left:12px;bottom:62px;z-index:9000;width:min(280px,calc(100vw - 24px));padding:14px;border-radius:16px;background:var(--paper,#1c1c1f);color:var(--ink,#fff);border:1px solid var(--line,#333);box-shadow:0 18px 40px rgba(0,0,0,.35);display:grid;gap:8px;font:600 13px system-ui}
  #acct[hidden]{display:none}
  #acct h3{margin:0;font-size:15px}
  #acct .em{color:var(--muted,#9aa0a6);word-break:break-all}
  #acct button{padding:10px;border-radius:10px;border:1px solid var(--line,#333);background:var(--field,#27272b);color:inherit;font:700 14px system-ui;cursor:pointer;text-align:left}
  #theme{display:none!important}
  @media (max-width:760px){#gear{position:absolute;right:10px;bottom:calc(10px + env(safe-area-inset-bottom));width:44px;height:44px;z-index:40;background:var(--bg)}#acct{left:auto;right:10px;bottom:calc(66px + env(safe-area-inset-bottom))}.side nav{padding-right:62px!important}}`;
  document.head.appendChild(style);

  const gate = document.createElement('div');
  gate.id = 'gate';
  gate.innerHTML = `<form><h1>Project Management</h1><p id="gateHint">Sign in to open your projects. Your data syncs across devices.</p>
    <input id="gEmail" type="email" placeholder="Email" autocomplete="username" required>
    <input id="gPass" type="password" placeholder="Password (min 6 characters)" autocomplete="current-password" required minlength="6">
    <div class="msg" id="gMsg"></div><button id="gGo" type="submit">Sign in</button><button type="button" class="alt" id="gSwap" hidden>New here? Create account</button></form>`;
  if (URL_) document.documentElement.appendChild(gate);
  let creating = false;
  const $ = id => document.getElementById(id);
  gate.querySelector('#gSwap').onclick = () => {
    creating = !creating;
    $('gGo').textContent = creating ? 'Create account' : 'Sign in';
    $('gSwap').textContent = creating ? 'Have an account? Sign in' : 'New here? Create account';
    $('gMsg').textContent = '';
  };

  // one language for everything: stored once, then handed to Energy Saving and LEED O&M
  function setLangKeys(l) { localStorage.setItem('pm.lang', l); localStorage.setItem('gv-energy-lang', l); localStorage.setItem('gv-om-lang', l); }
  function applyLang(l) {
    setLangKeys(l);
    try { document.querySelector('iframe[name=energy]')?.contentWindow.location.reload(); } catch {}   // Energy reads the stored language when it loads
    const om = document.querySelector('iframe[name=audit]')?.contentDocument;
    const b = om?.getElementById('bLang');
    if (b && om.documentElement.lang !== l && !(b.textContent.includes('English') === (l === 'vi'))) b.click();
  }
  if (localStorage.getItem('pm.lang')) setLangKeys(localStorage.getItem('pm.lang'));

  // ---------- local data ----------
  const meta = () => { try { return JSON.parse(localStorage.getItem(META) || '{}'); } catch { return {}; } };
  const saveMeta = m => localStorage.setItem(META, JSON.stringify(m));
  const sortKeys = v => Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys(v[k])])) : v;
  const canon = text => JSON.stringify(sortKeys(JSON.parse(text)));      // the cloud stores JSON with its own key order, so compare in a fixed order
  const hash = text => { let h = 5381; for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0; return String(h) + ':' + text.length; };
  const idb = () => new Promise((resolve, reject) => {
    const req = indexedDB.open('gv-report-om', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const plain = value => { let ok = true; const text = JSON.stringify(value, (k, v) => { if (v instanceof Blob || v instanceof ArrayBuffer || ArrayBuffer.isView(v)) ok = false; return v; }); return ok ? text : null; };
  async function snapshot() {
    const out = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!SKIP.test(k)) out['ls:' + k] = canon(JSON.stringify({ s: localStorage.getItem(k) }));
    }
    try {
      const db = await idb();
      await new Promise(resolve => {
        const store = db.transaction('kv').objectStore('kv'), keys = store.getAllKeys(), vals = store.getAll();
        vals.onsuccess = () => { keys.result.forEach((k, i) => { const t = plain(vals.result[i]); if (t) out['idb:' + k] = canon(JSON.stringify({ v: JSON.parse(t) })); }); resolve(); };
        vals.onerror = resolve;
      });
      db.close();
    } catch { /* no O&M data on this device yet */ }
    return out;
  }
  async function apply(key, value) {
    if (key.startsWith('ls:')) { localStorage.setItem(key.slice(3), value.s); return; }
    const db = await idb();
    await new Promise(resolve => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(value.v, key.slice(4)); tx.oncomplete = resolve; tx.onerror = resolve; });
    db.close();
  }

  // ---------- sync ----------
  function note(text) {
    let panel = $('acct');
    if (!panel) {
      const theme = document.getElementById('theme');
      const foot = document.createElement('div'); foot.className = 'sidefoot';
      theme.parentNode.insertBefore(foot, theme); foot.appendChild(theme);
      const gear = document.createElement('button');
      gear.id = 'gear'; gear.type = 'button'; gear.title = 'Settings'; gear.setAttribute('aria-label', 'Settings'); gear.textContent = '⚙';
      foot.appendChild(gear);
      panel = document.createElement('div'); panel.id = 'acct'; panel.hidden = true;
      panel.innerHTML = '<h3>Settings</h3><div class="em" id="acctEmail"></div><div id="acctState"></div><button type="button" id="gTheme"></button><button type="button" id="gTs">Timesheet settings</button><button type="button" id="gLang"></button><button type="button" id="gPw">Change password</button><button type="button" id="gOut">Sign out</button>';
      document.body.appendChild(panel);
      gear.onclick = ev => { ev.stopPropagation(); panel.hidden = !panel.hidden; };
      document.addEventListener('click', ev => { if (!panel.hidden && ev.target.id !== 'theme' && !panel.contains(ev.target)) panel.hidden = true; });
      if (URL_) $('gPw').onclick = () => { panel.hidden = true; passwordBox(); };
      if (!URL_) { $('gPw').remove(); $('gOut').remove(); }
      else $('gOut').onclick = async () => { await sb.auth.signOut(); location.reload(); };
      const mode = () => { $('gTheme').textContent = (document.documentElement.dataset.theme === 'dark' ? 'Light mode' : 'Dark mode'); };
      mode();
      const open = (app, button) => { panel.hidden = true; window.gvShow?.(app); let tries = 0; const t = setInterval(() => { const b = document.querySelector('iframe[name=' + app + ']')?.contentDocument?.querySelector(button); if (b || ++tries > 30) { clearInterval(t); b?.click(); } }, 150); };
      $('gTs').onclick = () => open('timesheet', '#settings-btn');
      const lang = () => localStorage.getItem('pm.lang') || localStorage.getItem('gv-energy-lang') || 'en';
      const showLang = () => { $('gLang').textContent = 'Language: ' + (lang() === 'vi' ? 'Tiếng Việt' : 'English') + '  (switch)'; };
      showLang();
      $('gLang').onclick = () => {
        const next = lang() === 'vi' ? 'en' : 'vi';
        applyLang(next);
        showLang();
      };
      $('gTheme').onclick = () => { document.getElementById('theme').click(); setTimeout(mode, 50); };
    }
    $('acctEmail').textContent = user ? user.email : '';
    $('acctState').textContent = text;
  }
  async function pull(local) {
    // light list first (key + time); values are downloaded only for rows that changed in the cloud since our last sync
    const head = await sb.from(TABLE).select('key,updated_at');
    if (head.error) throw head.error;
    const m = meta();
    const stale = head.data.filter(row => !m[row.key] || m[row.key].at !== row.updated_at).map(row => row.key);
    if (!stale.length) return 0;
    const { data, error } = await sb.from(TABLE).select('key,value,updated_at').in('key', stale);
    if (error) throw error;
    let changed = 0;
    for (const row of data) {
      const text = canon(JSON.stringify(row.value)), mine = m[row.key];
      if (local[row.key] === text) { m[row.key] = { h: hash(text), at: row.updated_at }; continue; }
      const dirty = mine && local[row.key] && hash(local[row.key]) !== mine.h;     // edited here since the last sync
      if (dirty && mine.at >= row.updated_at) continue;
      // never lose an edit silently: keep a copy of what is about to be replaced when this device has no history or unsent changes
      if (local[row.key] && (!mine || dirty)) try { localStorage.setItem('gvsync.backup.' + row.key, local[row.key]); } catch {}
      await apply(row.key, row.value);
      m[row.key] = { h: hash(text), at: row.updated_at };
      changed++;
    }
    saveMeta(m);
    return changed;
  }
  async function push(local) {
    const m = meta(), rows = [];
    for (const [k, text] of Object.entries(local)) {
      const h = hash(text);
      if (!m[k] || m[k].h !== h) rows.push({ key: k, value: JSON.parse(text), user_id: user.id, updated_at: new Date().toISOString() });
    }
    for (let i = 0; i < rows.length; i += 20) {
      const part = rows.slice(i, i + 20);
      const { error } = await sb.from(TABLE).upsert(part, { onConflict: 'user_id,key' });
      if (error) throw error;
      part.forEach(r => { m[r.key] = { h: hash(canon(JSON.stringify(r.value))), at: r.updated_at }; });
    }
    saveMeta(m);
    return rows.length;
  }
  function toast() {
    if ($('syncToast')) return;
    const t = document.createElement('div');
    t.id = 'syncToast';
    t.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:9500;padding:10px 14px;border-radius:12px;background:#1c1c1f;color:#fff;border:1px solid #444;font:600 13px system-ui;display:flex;gap:12px;align-items:center';
    t.innerHTML = 'Updated on another device <button style="all:unset;cursor:pointer;text-decoration:underline">Reload</button><button style="all:unset;cursor:pointer;opacity:.6">×</button>';
    t.children[0].onclick = () => location.reload();
    t.children[1].onclick = () => t.remove();
    document.body.appendChild(t);
  }
  async function cycle(first) {
    if (busy) return;
    busy = true;
    try {
      let local = await snapshot();                       // read once per round: it walks all stored data
      const got = await pull(local);
      if (got) local = await snapshot();
      if (got && first && !sessionStorage.getItem('gvsync.reloaded')) { sessionStorage.setItem('gvsync.reloaded', '1'); location.reload(); return; }
      if (got && !first) toast();
      await push(local);
      note('Synced ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    } catch (err) { note('Sync failed: ' + (err.message || err)); }
    busy = false;
  }

  // ô đổi mật khẩu: người dùng đang đăng nhập tự gõ mật khẩu mới
  function passwordBox() {
    const box = document.createElement('div');
    box.id = 'gate';
    box.innerHTML = `<form><h1>Đổi mật khẩu</h1><p>Tài khoản: <b></b></p>
      <input type="password" placeholder="Mật khẩu mới (ít nhất 6 ký tự)" autocomplete="new-password" required minlength="6">
      <input type="password" placeholder="Gõ lại mật khẩu mới" autocomplete="new-password" required minlength="6">
      <div class="msg"></div><button type="submit">Lưu mật khẩu</button><button type="button" class="alt">Đóng</button></form>`;
    box.querySelector('b').textContent = user.email;
    const [first, second] = box.querySelectorAll('input'), msg = box.querySelector('.msg');
    box.querySelector('.alt').onclick = () => box.remove();
    box.querySelector('form').onsubmit = async ev => {
      ev.preventDefault();
      msg.style.color = '';
      if (first.value !== second.value) { msg.textContent = 'Hai ô không giống nhau.'; return; }
      const { error } = await sb.auth.updateUser({ password: first.value });
      if (error) { msg.textContent = error.message; return; }
      msg.style.color = '#8ee09a';
      msg.textContent = 'Đã đổi mật khẩu. Dùng mật khẩu này để đăng nhập ở nơi khác.';
      first.value = second.value = '';
    };
    document.documentElement.appendChild(box);
  }

  async function start(session) {
    user = session.user;
    gate.remove();
    note('Syncing…');
    if (askPassword) passwordBox();
    await cycle(true);
    sessionStorage.removeItem('gvsync.reloaded');
    setInterval(() => { if (!document.hidden) cycle(false); }, 60000);   // light on the browser: the data walk is heavy for big O&M reports
    document.addEventListener('visibilitychange', () => cycle(false));      // also when leaving the tab, so the last edits reach the cloud
  }

  // đổi sang dự án cloud khác thì quên mốc đồng bộ cũ, để dữ liệu trên máy được đẩy lên đầy đủ
  if (!URL_) { note('Saved on this device only'); return; }
  if (localStorage.getItem('gvsync.project') !== URL_) { localStorage.removeItem(META); localStorage.setItem('gvsync.project', URL_); }
  const lib = document.createElement('script');
  lib.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';
  lib.onload = async () => {
    sb = window.supabase.createClient(URL_, KEY);
    const { data } = await sb.auth.getSession();
    if (data.session) { start(data.session); return; }
    gate.querySelector('form').onsubmit = async ev => {
      ev.preventDefault();
      $('gMsg').textContent = '';
      const email = $('gEmail').value.trim(), password = $('gPass').value;
      const res = creating ? await sb.auth.signUp({ email, password }) : await sb.auth.signInWithPassword({ email, password });
      if (res.error) { $('gMsg').textContent = res.error.message; return; }
      if (!res.data.session) { $('gMsg').style.color = '#8ee09a'; $('gMsg').textContent = 'Check your email to confirm, then sign in.'; return; }
      start(res.data.session);
    };
  };
  lib.onerror = () => { $('gMsg').textContent = 'Cannot reach the sign-in service. Check the internet connection.'; };
  document.head.appendChild(lib);
})();
