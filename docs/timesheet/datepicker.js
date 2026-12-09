"use strict";

// Drop-down calendar for every date box (type="date" fields and the dd/mm/yyyy cells of the Gantt grid).
// Loaded before app.js: app.js helpers are only used inside the event handlers.

const DP_SELECTOR = 'input[type="date"], input[data-date-text]';
let dpInput = null;
let dpBox = null;
let dpMonth = "";

const dpValue = input => (input.type === "date" ? input.value : importDate(input.value)) || "";

function dpClose() {
  dpBox?.remove();
  dpBox = dpInput = null;
}

function dpDraw() {
  const first = fromIso(dpMonth), start = weekOf(dpMonth), chosen = dpValue(dpInput);
  const days = Array.from({length:42}, (_, i) => {
    const date = addDays(start, i);
    const css = (date.slice(0,7) === dpMonth.slice(0,7) ? "" : " other") + (date === today() ? " today" : "") + (date === chosen ? " chosen" : "") + (i % 7 > 4 ? " weekend" : "");
    return '<button type="button" class="dp-day' + css + '" data-dp-date="' + date + '" aria-label="' + formatDate(date) + '">' + Number(date.slice(8)) + '</button>';
  }).join("");
  const canClear = !dpInput.required && dpInput.id !== "jump-date";
  dpBox.innerHTML = '<div class="dp-head"><button type="button" class="dp-nav" data-dp-move="-1" aria-label="Previous month">‹</button><strong>' +
    first.toLocaleString("en-US", {month:"long", year:"numeric"}) + '</strong><button type="button" class="dp-nav" data-dp-move="1" aria-label="Next month">›</button></div>' +
    '<div class="dp-grid">' + DAYS.map(day => '<span>' + day.slice(0,2) + '</span>').join("") + days + '</div>' +
    '<div class="dp-foot">' + (canClear ? '<button type="button" class="dp-text" data-dp-date="">Clear</button>' : '<span></span>') +
    '<button type="button" class="dp-today" data-dp-date="' + today() + '">Today</button></div>';
}

// Under the box when there is room, otherwise above it; always inside the window.
function dpPlace() {
  const at = dpInput.getBoundingClientRect(), box = dpBox.getBoundingClientRect();
  const below = at.bottom + 4 + box.height <= window.innerHeight;
  dpBox.style.top = Math.max(4, below ? at.bottom + 4 : at.top - box.height - 4) + "px";
  dpBox.style.left = Math.max(4, Math.min(at.left, document.documentElement.clientWidth - box.width - 4)) + "px";
}

function dpOpen(input) {
  if (input.disabled || input.readOnly) return;
  dpClose();
  dpInput = input;
  dpMonth = (dpValue(input) || today()).slice(0,8) + "01";
  dpBox = document.createElement("div");
  dpBox.className = "dp";
  dpBox.setAttribute("role", "dialog");
  dpBox.setAttribute("aria-label", "Choose a date");
  // a modal dialog sits above the page, so the calendar has to live inside it
  (input.closest("dialog") ?? document.body).append(dpBox);
  dpDraw();
  dpPlace();
}

function dpPick(date) {
  const input = dpInput;
  dpClose();
  input.value = input.type === "date" || !date ? date : formatDate(date);
  input.dispatchEvent(new Event("change", {bubbles:true}));
}

document.addEventListener("click", event => {
  if (dpBox?.contains(event.target)) {
    const control = event.target.closest("button");
    if (!control) return;
    if (control.dataset.dpMove) {
      const day = fromIso(dpMonth);
      dpMonth = iso(new Date(day.getFullYear(), day.getMonth() + Number(control.dataset.dpMove), 1, 12));
      dpDraw();
    } else dpPick(control.dataset.dpDate);
    event.stopPropagation();
    return;
  }
  const input = event.target.closest?.(DP_SELECTOR);
  if (input) { event.preventDefault(); dpOpen(input); }
}, true);
document.addEventListener("mousedown", event => {
  if (dpBox && !dpBox.contains(event.target) && event.target !== dpInput) dpClose();
}, true);
document.addEventListener("keydown", event => {
  if (!dpBox) return;
  // Esc closes only the calendar, not the dialog or full screen behind it
  if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); dpClose(); }
  else if (event.target === dpInput) dpClose(); // typing the date by hand
}, true);
document.addEventListener("scroll", event => { if (dpBox && !dpBox.contains(event.target)) dpClose(); }, true);
document.addEventListener("close", dpClose, true);
window.addEventListener("resize", dpClose);
