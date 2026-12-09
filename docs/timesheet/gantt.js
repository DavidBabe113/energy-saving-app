"use strict";

// Gantt chart (task grid + timeline) and schedule templates.
// Loaded before app.js: everything here uses app.js helpers only when called.

const GX_ROW = 28;
const GX_COLORS = ["#3f55a5", "#12a594", "#f47230", "#8b5cd6", "#e5484d", "#2b8fe0", "#d6409f", "#d99a00"];
const GX_ZOOM = {day:22, week:9, month:3};
let ganttZoom = "month";
let ganttDetail = false;
let ganttFull = false;
const ganttClosed = new Set();

// ---------- working days (Monday to Friday) ----------
const isWeekend = date => [0, 6].includes(fromIso(date).getDay());
function nextWorkday(date) { while (isWeekend(date)) date = addDays(date, 1); return date; }
function endAfter(start, days) {
  let date = nextWorkday(start);
  for (let left = days - 1; left > 0; left--) date = nextWorkday(addDays(date, 1));
  return date;
}
function workdays(start, end) {
  if (!start || !end || end < start) return 0;
  let count = 0;
  for (let date = start, guard = 0; date <= end && guard < 4000; date = addDays(date, 1), guard++) if (!isWeekend(date)) count++;
  return count;
}
const taskStart = task => task.start || task.due || "";
const taskEnd = task => task.due || task.start || "";
const taskDays = task => task.start && task.due ? workdays(task.start, task.due) : 0;
const taskProgress = task => task.status === "Hoàn thành" ? 100 : task.progress ?? 0;
function placeTask(task, start, days) {
  task.start = nextWorkday(start);
  task.due = endAfter(task.start, Math.max(1, days));
}

// ---------- dependencies ----------
function dependsOn(project, fromId, targetId, seen = new Set()) {
  if (fromId === targetId) return true;
  if (seen.has(fromId)) return false;
  seen.add(fromId);
  return (project.tasks.find(task => task.id === fromId)?.after ?? []).some(id => dependsOn(project, id, targetId, seen));
}
function earliestStart(project, task) {
  const ends = (task.after ?? []).map(id => project.tasks.find(item => item.id === id)?.due).filter(Boolean).sort();
  return ends.length ? nextWorkday(addDays(ends[ends.length - 1], 1)) : "";
}
// Push the successors of a task later when they would start before it ends. Done tasks stay put.
function pushSuccessors(project, changedId) {
  const queue = [changedId];
  for (let guard = 0; queue.length && guard < 2000; guard++) {
    const id = queue.shift();
    for (const task of project.tasks) {
      if (!(task.after ?? []).includes(id) || !task.start || !task.due || task.status === "Hoàn thành") continue;
      const need = earliestStart(project, task);
      if (need && task.start < need) { placeTask(task, need, taskDays(task)); queue.push(task.id); }
    }
  }
}

// ---------- templates ----------
// One line: Group > Task | price | working days | after: Other task, Another task
function formatTaskLine({name, group = "", price = 0, days = 0, after = []}) {
  const parts = [(group ? group + " > " : "") + name, price || "", days || "", after.length ? "after: " + after.join(", ") : ""];
  while (parts.length > 1 && parts[parts.length - 1] === "") parts.pop();
  return parts.join(" | ");
}
// Stored lines that only hold a name borrow group, days and order from the built-in list.
function templateItems(key) {
  const builtIn = (DEFAULT_TEMPLATES[key] ?? []).map(parseTaskLine);
  return (state.templates[key] ?? []).map(parseTaskLine).filter(item => item.name).map(item => {
    if (item.group || item.days || item.after.length) return item;
    const known = builtIn.find(other => normalized(other.name) === normalized(item.name));
    return known ? {...item, group:known.group, days:known.days, after:known.after} : item;
  });
}
const sameTask = (task, item) => normalized(task.name) === normalized(item.name) && (!task.group || !item.group || normalized(task.group) === normalized(item.group));

// Add the missing template tasks and give every undated one a start and end from the plan start date.
function scheduleFromTemplate(project, items, planStart) {
  let added = 0, dated = 0;
  const pairs = items.map(item => {
    let task = project.tasks.find(entry => sameTask(entry, item));
    if (!task) { task = newTask(item); project.tasks.push(task); added++; }
    task.group = task.group || item.group;
    return {item, task};
  });
  for (const {item, task} of pairs) {
    if ((task.after ?? []).length) continue;
    task.after = item.after.map(name => pairs.find(pair => normalized(pair.item.name) === normalized(name))?.task.id)
      .filter(id => id && !dependsOn(project, id, task.id));
  }
  const done = new Set();
  const place = ({item, task}) => {
    if (done.has(task.id)) return;
    done.add(task.id);
    for (const pair of pairs) if ((task.after ?? []).includes(pair.task.id)) place(pair);
    if (task.start && task.due) return;
    const need = earliestStart(project, task);
    placeTask(task, task.start || (need > planStart ? need : planStart), item.days || 5);
    dated++;
  };
  pairs.forEach(place);
  return {added, dated};
}
function templateFromProject(project) {
  const nameOf = id => project.tasks.find(task => task.id === id)?.name;
  return project.tasks.map(task => formatTaskLine({name:task.name, group:task.group ?? "", price:task.price, days:taskDays(task), after:(task.after ?? []).map(nameOf).filter(Boolean)}));
}

// ---------- rows ----------
// Project > group > sub group > task. Group rows are computed from the tasks inside them.
function ganttRows(projects) {
  const rows = [];
  for (const project of projects) {
    const colors = new Map();
    const root = {name:project.code + " · " + project.name, key:project.id, children:[], groups:new Map()};
    for (const task of project.tasks) {
      let node = root;
      for (const part of String(task.group ?? "").split(">").map(text => text.trim()).filter(Boolean)) {
        const id = normalized(part);
        if (!node.groups.has(id)) {
          const child = {name:part, key:node.key + "/" + id, children:[], groups:new Map()};
          node.groups.set(id, child);
          node.children.push(child);
        }
        node = node.groups.get(id);
      }
      if (!colors.has(node.key)) colors.set(node.key, GX_COLORS[colors.size % GX_COLORS.length]);
      node.children.push({task, color:colors.get(node.key)});
    }
    const leaves = node => node.task ? [node.task] : node.children.flatMap(leaves);
    const walk = (node, level) => {
      if (node.task) { rows.push({kind:"task", level, project, task:node.task, color:node.color, name:node.task.name, start:taskStart(node.task), end:taskEnd(node.task), days:taskDays(node.task), progress:taskProgress(node.task)}); return; }
      const inside = leaves(node);
      const starts = inside.map(taskStart).filter(Boolean).sort(), ends = inside.map(taskEnd).filter(Boolean).sort();
      const weight = sum(inside.map(task => taskDays(task) || 1));
      const row = {kind:"group", level, project, key:node.key, name:node.name, start:starts[0] ?? "", end:ends[ends.length - 1] ?? "",
        progress:Math.round(sum(inside.map(task => taskProgress(task) * (taskDays(task) || 1))) / (weight || 1)), top:level === 0};
      row.days = workdays(row.start, row.end);
      rows.push(row);
      // earliest first, so the bars step down like a schedule; undated rows stay at the end
      const firstDate = child => leaves(child).map(taskStart).filter(Boolean).sort()[0] ?? "9999";
      if (!ganttClosed.has(node.key)) [...node.children].sort((a,b) => firstDate(a).localeCompare(firstDate(b))).forEach(child => walk(child, level + 1));
    };
    walk(root, 0);
  }
  return rows;
}

// ---------- drawing ----------
const gxDate = date => date ? formatDate(date) : "";
const gxColumns = () => ganttDetail ? "44px 270px 76px 96px 96px" : "44px 280px";
const gxGridWidth = () => ganttDetail ? 582 : 324;
const gxHeadHeight = () => ganttZoom === "day" ? 46 : 36;

function ganttGrid(rows) {
  const cols = 'style="grid-template-columns:' + gxColumns() + '"';
  return rows.map((row, i) => {
    const pad = 'style="padding-left:' + (8 + row.level * 16) + 'px"';
    const number = '<span class="gx-num">' + (i + 1) + '.</span>';
    if (row.kind === "group") {
      const open = !ganttClosed.has(row.key);
      return '<div class="gx-row gx-group" ' + cols + '>' + number + '<span class="gx-name" ' + pad + '><button type="button" class="gx-toggle" data-action="gantt-toggle" data-key="' + e(row.key) + '" aria-expanded="' + open + '" aria-label="' + (open ? "Collapse " : "Expand ") + e(row.name) + '">' + (open ? "−" : "+") + '</button><span title="' + e(row.name) + '">' + e(row.name) + '</span></span>' +
        (ganttDetail ? '<span>' + (row.days ? row.days + (row.days === 1 ? " day" : " days") : "") + '</span><span>' + gxDate(row.start) + '</span><span>' + gxDate(row.end) + '</span>' : "") + '</div>';
    }
    const attrs = 'data-gantt-task="' + e(row.task.id) + '"';
    const late = row.task.due && row.task.due < today() && row.progress < 100;
    const dateInput = (fieldName, value, label, extra = "") => '<span><input class="gx-input' + extra + '" type="text" data-date-text inputmode="numeric" placeholder="dd/mm/yyyy" value="' + gxDate(value) + '" ' + attrs + ' data-field="' + fieldName + '" aria-label="' + label + ' of ' + e(row.name) + '"></span>';
    return '<div class="gx-row" ' + cols + '>' + number + '<span class="gx-name" ' + pad + '><button type="button" class="gx-link' + (late ? " gx-late" : "") + '" data-action="gantt-edit" data-id="' + e(row.task.id) + '" title="' + e(row.name + (late ? " (late)" : "")) + '">' + e(row.name) + '</button></span>' +
      (ganttDetail ? '<span><input class="gx-input" type="number" min="1" max="999" step="1" value="' + (row.days || "") + '" placeholder="days" ' + attrs + ' data-field="days" aria-label="Duration in working days of ' + e(row.name) + '"></span>' +
        dateInput("start", row.task.start, "Start") + dateInput("due", row.task.due, "End", late ? " gx-late" : "") : "") + '</div>';
  }).join("");
}

const monthStart = (date, shift = 0) => { const day = fromIso(date); return iso(new Date(day.getFullYear(), day.getMonth() + shift, 1, 12)); };

function ganttTimeline(rows) {
  const dates = rows.flatMap(row => [row.start, row.end, row.top ? row.project.deadline : ""]).filter(Boolean).sort();
  const low = dates[0] ?? today(), high = dates[dates.length - 1] ?? today();
  const room = Math.max(420, (ganttFull ? window.innerWidth : main.clientWidth || 1200) - gxGridWidth() - (ganttFull ? 60 : 110));
  let first, total, dayWidth;
  if (ganttZoom === "month") {
    // whole months, at least six, stretched to fill the panel
    first = monthStart(low);
    const end = [monthStart(high, 1), monthStart(low, 6)].sort()[1];
    total = Math.min(1500, daysBetween(first, end));
    dayWidth = Math.max(GX_ZOOM.month, room / total);
  } else {
    dayWidth = GX_ZOOM[ganttZoom];
    first = weekOf(low);
    total = Math.min(1500, Math.max(Math.ceil(room / dayWidth), daysBetween(first, high) + 15));
  }
  const headH = gxHeadHeight(), W = Math.round(total * dayWidth), H = rows.length * GX_ROW;
  const x = date => daysBetween(first, date) * dayWidth;
  const line = (at, from, to, css = "gx-line") => '<line class="' + css + '" x1="' + at + '" x2="' + at + '" y1="' + from + '" y2="' + to + '"/>';

  let head = '<svg class="gx-svg" width="' + W + '" height="' + headH + '" aria-hidden="true">';
  let back = "";
  if (ganttZoom === "month") {
    for (let date = first; daysBetween(first, date) < total; date = monthStart(date, 1)) {
      const left = x(date), width = x(monthStart(date, 1)) - left, day = fromIso(date);
      head += line(left, 0, headH, "gx-rule") + '<text class="gx-week" x="' + (left + width / 2) + '" y="22" text-anchor="middle">' + MONTHS[day.getMonth()] + (day.getMonth() === 0 || date === first ? " " + String(day.getFullYear()).slice(2) : "") + '</text>';
      back += line(left, 0, H, "gx-rule");
    }
  } else {
    for (let i = 0; i < total; i++) {
      const date = addDays(first, i), day = fromIso(date), left = i * dayWidth;
      if (ganttZoom === "day") {
        if (isWeekend(date)) {
          back += '<rect class="gx-weekend" x="' + left + '" y="0" width="' + dayWidth + '" height="' + H + '"/>';
          head += '<rect class="gx-weekend" x="' + left + '" y="23" width="' + dayWidth + '" height="23"/>';
        }
        head += '<text class="gx-day" x="' + (left + dayWidth / 2) + '" y="38" text-anchor="middle">' + "SMTWTFS"[day.getDay()] + '</text>' + line(left, 23, headH);
      }
      if (day.getDay() !== 1) continue;
      head += line(left, 0, ganttZoom === "day" ? 23 : headH, "gx-rule") + '<text class="gx-week" x="' + (left + 4) + '" y="' + (ganttZoom === "day" ? 16 : 22) + '">' + day.getDate() + " " + MONTHS[day.getMonth()] + '</text>';
      back += line(left, 0, H, "gx-rule");
    }
    if (ganttZoom === "day") head += '<line class="gx-rule" x1="0" x2="' + W + '" y1="23" y2="23"/>';
  }
  head += '</svg>';
  for (let i = 1; i <= rows.length; i++) back += '<line class="gx-line" x1="0" x2="' + W + '" y1="' + i * GX_ROW + '" y2="' + i * GX_ROW + '"/>';

  const places = new Map();
  let bars = "";
  rows.forEach((row, i) => {
    const y = i * GX_ROW, mid = y + GX_ROW / 2, delay = 'style="animation-delay:' + Math.min(i * 45, 900) + 'ms"';
    if (row.top && row.project.deadline) {
      const at = x(row.project.deadline) + dayWidth / 2;
      bars += '<g><title>' + e("Deadline " + formatDate(row.project.deadline)) + '</title><path class="gx-diamond" d="M' + at + ',' + (mid - 8) + 'l8,8l-8,8l-8,-8z"/></g>';
    }
    if (!row.start) return;
    const left = x(row.start), width = Math.max(6, x(row.end) + dayWidth - left), right = left + width;
    const tip = '<title>' + e(row.name + ": " + formatDate(row.start) + " → " + formatDate(row.end) + ", " + row.progress + "% done") + '</title>';
    if (row.kind === "group") {
      bars += '<g class="gx-grow" ' + delay + '>' + tip + '<path class="gx-summary" d="M' + left + ',' + (y + 9) + 'H' + right + 'V' + (y + 21) + 'L' + (right - 5) + ',' + (y + 16) + 'H' + (left + 5) + 'L' + left + ',' + (y + 21) + 'Z"/>' +
        (row.progress ? '<rect class="gx-summary-done" x="' + left + '" y="' + (y + 11) + '" width="' + (width * row.progress / 100) + '" height="3"/>' : "") + '</g>';
      return;
    }
    places.set(row.task.id, {left, right, mid, row});
    const dated = row.task.start && row.task.due;
    bars += '<g class="gx-bar gx-grow" ' + delay + ' data-action="gantt-edit" data-id="' + e(row.task.id) + '">' + tip +
      (dated ? '<rect class="gx-body" x="' + left + '" y="' + (y + 8) + '" width="' + width + '" height="' + (GX_ROW - 16) + '" rx="3" fill="' + row.color + '"/>' +
        (row.progress ? '<rect class="gx-progress" x="' + left + '" y="' + (y + 8) + '" width="' + (width * row.progress / 100) + '" height="' + (GX_ROW - 16) + '" rx="3"/>' : "")
        : '<path d="M' + (left + 6) + ',' + (mid - 7) + 'l7,7l-7,7l-7,-7z" fill="' + row.color + '"/>') + '</g>' +
      (row.progress ? '<text class="gx-percent" x="' + (right + 12) + '" y="' + (mid + 4) + '">' + row.progress + '%</text>' : "");
  });

  // elbow connectors: out of the end of one bar, down between the rows, into the start of the next
  let links = "";
  for (const {left, mid, row} of places.values()) {
    for (const id of row.task.after ?? []) {
      const from = places.get(id);
      if (!from) continue;
      const turn = mid + (mid > from.mid ? -GX_ROW / 2 : GX_ROW / 2), into = Math.max(2, left - 11);
      links += '<path class="gx-link-line" d="M' + from.right + ',' + from.mid + 'H' + (from.right + 8) + 'V' + turn + 'H' + into + 'V' + mid + 'H' + (left - 2) + '"/>' +
        '<path class="gx-arrow" d="M' + (left - 6) + ',' + (mid - 4) + 'L' + (left - 2) + ',' + mid + 'L' + (left - 6) + ',' + (mid + 4) + '"/>';
    }
  }
  const now = x(today()) + dayWidth / 2;
  const todayLine = now >= 0 && now <= W ? line(now, 0, H, "gx-today") : "";
  return {head, body:'<svg class="gx-svg" width="' + W + '" height="' + H + '" role="img" aria-label="Task timeline">' + back + todayLine + links + bars + '</svg>'};
}

// Only projects with a deadline are drawn.
function ganttView(projects, actions = "") {
  const shown = projects.filter(project => project.deadline);
  if (!shown.length) return '<div class="gx-empty"><p class="empty">' + (projects.length === 1
    ? "This project has no deadline, so it has no Gantt chart. Set a deadline to show it."
    : "No project has a deadline yet. Open a project, choose Edit project and set its deadline.") + '</p>' +
    (projects.length === 1 && page === "project" ? button("Set deadline", "edit-project", "primary") : "") + (actions ? '<div class="actions">' + actions + '</div>' : "") + '</div>';
  const rows = ganttRows(shown);
  const animate = !main.querySelector(".gx-scroll");
  const tools = '<div class="gx-tools"><div class="actions">' +
    Object.keys(GX_ZOOM).map(zoom => button(zoom[0].toUpperCase() + zoom.slice(1), "gantt-zoom", ganttZoom === zoom ? "soft" : "", 'data-zoom="' + zoom + '" aria-pressed="' + (ganttZoom === zoom) + '"')).join("") +
    button(ganttDetail ? "Hide dates" : "Edit dates", "gantt-detail", "text", 'aria-pressed="' + ganttDetail + '"') +
    button("Expand all", "gantt-expand", "text") + '</div><div class="actions">' + actions +
    button(ganttFull ? "⤡ Exit full screen" : "⤢ Full screen", "gantt-full", "", 'aria-pressed="' + ganttFull + '"') + '</div></div>';
  const timeline = ganttTimeline(rows);
  return '<div class="gx-view' + (ganttFull ? " gx-full" : "") + '">' + tools + '<div class="gx-scroll' + (animate ? " gx-animate" : "") + '" tabindex="0" aria-label="Gantt chart"><div class="gx-inner">' +
    '<div class="gx-band gx-top"><div class="gx-left"><div class="gx-row gx-header" style="grid-template-columns:' + gxColumns() + ';height:' + gxHeadHeight() + 'px"><span class="gx-num">ID</span><span class="gx-title">Task</span>' + (ganttDetail ? '<span>Duration</span><span>Start</span><span>End</span>' : "") + '</div></div>' + timeline.head + '</div>' +
    '<div class="gx-band"><div class="gx-left">' + ganttGrid(rows) + '</div>' + timeline.body + '</div></div></div></div>';
}

// ---------- actions ----------
// Redraw without losing the chart's scroll position.
function redraw() {
  const scroller = main.querySelector(".gx-scroll");
  const left = scroller?.scrollLeft ?? 0, top = scroller?.scrollTop ?? 0, y = window.scrollY;
  render();
  const next = main.querySelector(".gx-scroll");
  if (next) { next.scrollLeft = left; next.scrollTop = top; }
  window.scrollTo(0, y);
}
function setGanttFull(full) {
  ganttFull = full;
  document.body.classList.toggle("gx-locked", full);
  redraw();
  main.querySelector('[data-action="gantt-full"]')?.focus({preventScroll:true});
}
function ganttChange(id, fieldName, value) {
  const ok = save(data => {
    const project = data.projects.find(item => item.tasks.some(task => task.id === id));
    const task = project?.tasks.find(item => item.id === id);
    if (!task) throw new Error("Task not found.");
    const days = taskDays(task) || 1;
    if (fieldName === "days") {
      const count = Number(value);
      if (!Number.isInteger(count) || count < 1 || count > 999) throw new Error("Enter a duration from 1 to 999 working days.");
      placeTask(task, task.start || task.due || earliestStart(project, task) || today(), count);
    } else {
      value = importDate(value);
      if (value === null) throw new Error("Enter a date as dd/mm/yyyy.");
      if (!value) task[fieldName] = "";
      else if (fieldName === "start") placeTask(task, value, days);
      else {
        if (task.start && value < task.start) throw new Error("End date must be on or after the start date.");
        task.due = value;
        task.start ||= value;
      }
    }
    pushSuccessors(project, id);
  });
  if (ok) flashSaved();
  redraw();
}
function planDialogFromTemplate(project, opener) {
  const key = templateKey(project.type, project.team);
  const items = templateItems(key);
  openDialog("Plan from template", '<form id="schedule-form" class="dialog-body" data-id="' + e(project.id) + '" style="padding:0">' +
    '<p class="muted">Template: <strong>' + e(typeLabel(key)) + '</strong> (' + items.length + ' task(s), edit it in Settings). Missing tasks are added; tasks without dates are scheduled in order. Dates already entered are kept.</p>' +
    (items.length ? '<ul class="gx-preview">' + items.map(item => '<li>' + e((item.group ? item.group + " › " : "") + item.name) + ' <span class="muted">' + (item.days || 5) + ' d' + (item.after.length ? " · after " + e(item.after.join(", ")) : "") + '</span></li>').join("") + '</ul>' : '<p class="empty">This template is empty. Add tasks to it in Settings.</p>') +
    field("Plan start date", "start", nextWorkday(today()), 'type="date" required') +
    '<div class="dialog-actions">' + button("Cancel", "cancel") + '<button class="btn primary" type="submit"' + (items.length ? "" : " disabled") + '>Create schedule</button></div></form>', opener);
}
function saveTemplateDialog(project, opener) {
  const key = templateKey(project.type, project.team);
  openDialog("Save as template", '<p>Replace the <strong>' + e(typeLabel(key)) + '</strong> template with the ' + project.tasks.length + ' task(s) of this project: groups, durations, order and prices. Dates are not copied.</p>' +
    '<div class="dialog-actions">' + button("Cancel", "cancel") + button("Replace template", "gantt-save-template-confirm", "primary", 'data-id="' + e(project.id) + '"') + '</div>', opener);
}
