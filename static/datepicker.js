'use strict';

// Drop-down calendar for every date box, the same one the Timesheet uses.
(() => {
  const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const from = s => new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)), 12);
  const add = (s, n) => { const d = from(s); d.setDate(d.getDate() + n); return iso(d); };
  const monday = s => add(s, -((from(s).getDay() + 6) % 7));
  const now = () => iso(new Date());
  const nice = s => `${s.slice(8)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
  let input = null, box = null, month = '';

  const close = () => { box?.remove(); box = input = null; };

  function draw() {
    const first = from(month), start = monday(month), chosen = input.value;
    const days = Array.from({ length: 42 }, (_, i) => {
      const date = add(start, i);
      const css = (date.slice(0, 7) === month.slice(0, 7) ? '' : ' other') + (date === now() ? ' today' : '') + (date === chosen ? ' chosen' : '') + (i % 7 > 4 ? ' weekend' : '');
      return `<button type="button" class="dp-day${css}" data-dp-date="${date}" aria-label="${nice(date)}">${Number(date.slice(8))}</button>`;
    }).join('');
    box.innerHTML = `<div class="dp-head"><button type="button" class="dp-nav" data-dp-move="-1" aria-label="Previous month">‹</button><strong>${first.toLocaleString('en-US', { month: 'long', year: 'numeric' })}</strong><button type="button" class="dp-nav" data-dp-move="1" aria-label="Next month">›</button></div>` +
      `<div class="dp-grid">${DAYS.map(d => `<span>${d}</span>`).join('')}${days}</div>` +
      `<div class="dp-foot"><span></span><button type="button" class="dp-today" data-dp-date="${now()}">Today</button></div>`;
  }

  function place() {
    const at = input.getBoundingClientRect(), b = box.getBoundingClientRect();
    const below = at.bottom + 4 + b.height <= window.innerHeight;
    box.style.top = Math.max(4, below ? at.bottom + 4 : at.top - b.height - 4) + 'px';
    box.style.left = Math.max(4, Math.min(at.left, document.documentElement.clientWidth - b.width - 4)) + 'px';
  }

  function open(el) {
    if (el.disabled || el.readOnly) return;
    close();
    input = el;
    month = (el.value || now()).slice(0, 8) + '01';
    box = document.createElement('div');
    box.className = 'dp';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Choose a date');
    document.body.append(box);
    draw();
    place();
  }

  function pick(date) {
    const el = input;
    close();
    el.value = date;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  document.addEventListener('click', event => {
    if (box?.contains(event.target)) {
      const control = event.target.closest('button');
      if (!control) return;
      if (control.dataset.dpMove) {
        const d = from(month);
        month = iso(new Date(d.getFullYear(), d.getMonth() + Number(control.dataset.dpMove), 1, 12));
        draw();
      } else if (control.dataset.dpDate) pick(control.dataset.dpDate);
      event.stopPropagation();
      return;
    }
    const el = event.target.closest?.('input[type="date"]');
    if (el) { event.preventDefault(); event.stopImmediatePropagation(); open(el); }
  }, true);
  document.addEventListener('mousedown', event => { if (box && !box.contains(event.target) && event.target !== input) close(); }, true);
  document.addEventListener('keydown', event => {
    if (!box) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
    else if (event.target === input) close();
  }, true);
  document.addEventListener('scroll', event => { if (box && !box.contains(event.target)) close(); }, true);
  window.addEventListener('resize', close);
})();
