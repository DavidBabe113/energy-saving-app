"use strict";

// Gantt chart (task grid + timeline) and schedule templates.
// Loaded before app.js: everything here uses app.js helpers only when called.

const GX_ROW = 28;
const GX_COLORS = ["#3f55a5", "#12a594", "#f47230", "#8b5cd6", "#e5484d", "#2b8fe0", "#d6409f", "#d99a00"];
const GX_ZOOM = {day:22, week:9, month:3};
let ganttZoom = "month";
let ganttDetail = false;
let ganttFull = false;
let ganttHelp = false;        // the "how to read this chart" panel
let ganttShown = [];          // projects on the chart that is on screen (for export)
let ganttShowDone = true;    // finished tasks stay on the chart with their dates; the toggle can hide them
const ganttClosed = new Set();
const ganttAuto = new Set();      // projects already folded automatically once

// ---------- working days (Monday to Friday) ----------
const isWeekend = date => [0, 6].includes(fromIso(date).getDay());
function nextWorkday(date) { while (isWeekend(date)) date = addDays(date, 1); return date; }
function endAfter(start, days) {
  let date = nextWorkday(start);
  for (let left = days - 1; left > 0; left--) date = nextWorkday(addDays(date, 1));
  return date;
}
// Working days between two ISO dates, both included (Monday to Friday). Closed form, so long ranges cost nothing.
const dayNumber = date => { const [y, m, d] = date.split("-").map(Number); return Math.floor(Date.UTC(y, m - 1, d) / 86400000); };
function workdays(start, end) {
  if (!start || !end || end < start) return 0;
  const a = dayNumber(start), b = dayNumber(end), span = b - a + 1;
  let count = Math.floor(span / 7) * 5;
  for (let day = a + Math.floor(span / 7) * 7; day <= b; day++) { const weekday = (day + 4) % 7; if (weekday !== 0 && weekday !== 6) count++; }   // day 0 = Thursday
  return Math.min(count, 4000);
}
const taskStart = task => task.start || task.due || "";
const taskEnd = task => task.due || task.start || "";
const taskDays = task => task.start && task.due ? workdays(task.start, task.due) : 0;
const taskProgress = task => task.status === "Hoàn thành" ? 100 : task.progress ?? 0;
const taskDone = task => taskProgress(task) >= 100;
// Status and progress describe the same thing, so changing one updates the other.
function syncTask(task, before = {}) {
  const progress = Math.max(0, Math.min(100, Math.round(Number(task.progress) || 0)));
  task.progress = progress;
  const DONE = "Hoàn thành", DOING = "Đang thực hiện";
  if (task.status === DONE && before.status === DONE && progress < 100) task.status = DOING;      // lowered progress reopens it
  else if (task.status === DONE) task.progress = 100;                                              // marked done
  else if (before.status === DONE && progress === 100) task.progress = task.status === DOING || task.status === "Chờ duyệt" ? 90 : 0;  // reopened by status
  else if (progress === 100) task.status = DONE;                                                   // 100% means done
  else if (progress > 0 && (!task.status || task.status === "Chưa bắt đầu")) task.status = DOING;  // started
  return task;
}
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
    if (!task) { task = newTask(item, project.team); project.tasks.push(task); added++; }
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
    const ranges = new Map();
    const range = node => {
      if (ranges.has(node)) return ranges.get(node);
      let result;
      if (node.task) {
        const {task} = node;
        const days = taskDays(task), progress = taskProgress(task);
        result = {start:taskStart(task), end:taskEnd(task), days, progress,
          weight:days || 1, weightedProgress:progress * (days || 1), count:1, done:progress >= 100};
      } else {
        result = {start:"", end:"", weight:0, weightedProgress:0, count:0, done:true};
        for (const child of node.children) {
          const childRange = range(child);
          if (childRange.start && (!result.start || childRange.start < result.start)) result.start = childRange.start;
          if (childRange.end > result.end) result.end = childRange.end;
          result.weight += childRange.weight;
          result.weightedProgress += childRange.weightedProgress;
          result.count += childRange.count;
          result.done &&= childRange.done;
        }
      }
      ranges.set(node, result);
      return result;
    };
    const walk = (node, level, hide = false) => {
      const {start, end, days, progress, weight, weightedProgress, count, done} = range(node);
      const hidden = hide || (!ganttShowDone && count > 0 && done);
      if (node.task) {
        rows.push({kind:"task", level, hide:hidden, project, task:node.task, color:node.color, name:node.task.name, start, end, days, progress});
        return;
      }
      rows.push({kind:"group", level, hide:hidden, project, key:node.key, color:colors.get(node.key), name:node.name, start, end,
        progress:Math.round(weightedProgress / (weight || 1)), days:workdays(start, end), top:level === 0});
      // Earliest first, with undated rows at the end. Keep the original order for ties.
      const firstDate = child => range(child).start || "9999";
      const hideChildren = hidden || ganttClosed.has(node.key);
      [...node.children].sort((a,b) => firstDate(a).localeCompare(firstDate(b))).forEach(child => walk(child, level + 1, hideChildren));
    };
    walk(root, 0);
  }
  rows.forEach((row, i) => { row.no = i + 1; });
  const visible = rows.filter(row => !row.hide);
  visible.numbers = new Map(rows.filter(row => row.task).map(row => [row.task.id, row.no]));
  return visible;
}

// ---------- drawing ----------
// Look and layout follow Microsoft Project: ID / Task Name / Duration / Start / Finish / Predecessors
// next to a two-tier timeline, with the dates written after every bar.
const gxDate = date => date ? formatDate(date) : "";
const gxShort = date => { const day = fromIso(date); return day.getDate() + " " + MONTHS[day.getMonth()] + (day.getFullYear() !== fromIso(today()).getFullYear() ? " " + String(day.getFullYear()).slice(2) : ""); };
// the table beside the bars shrinks on a phone: name only when held upright, name + dates when turned sideways
const gxMode = () => window.innerWidth < 600 ? "phone" : window.innerHeight < 500 ? "land" : "wide";
const GX_COLS = {phone:[26, 128], land:[26, 150, 78, 78], wide:[44, 250, 74, 96, 96, 96]};
const gxColumns = () => GX_COLS[gxMode()].map(width => width + "px").join(" ");
const gxGridWidth = () => sum(GX_COLS[gxMode()]);
const gxHeadHeight = () => 46;
const GX_SOON = 7;        // a task due within this many days is flagged
// days left until the finish date of an unfinished task (negative: late), or null
const gxLeft = (task, progress) => task && task.due && progress < 100 ? daysBetween(today(), task.due) : null;
const gxIsSoon = left => left !== null && left >= 0 && left <= GX_SOON;
const gxFlag = left => left === null || left > GX_SOON ? "" : left < 0 ? (-left) + "d late" : left === 0 ? "due today" : "due in " + left + "d";
const GX_TAIL = 190;      // room for the date note after the last bar

function ganttGrid(rows) {
  const cols = 'style="grid-template-columns:' + gxColumns() + '"';
  const numbers = rows.numbers ?? new Map();
  return rows.map(row => {
    const pad = 'style="padding-left:' + (8 + row.level * 16) + 'px"';
    const number = '<span class="gx-num">' + row.no + '</span>';
    const days = row.days ? row.days + (row.days === 1 ? " day" : " days") : "";
    if (row.kind === "group") {
      const open = !ganttClosed.has(row.key);
      return '<div class="gx-row gx-group" ' + cols + '>' + number + '<span class="gx-name" ' + pad + '><button type="button" class="gx-toggle" data-action="gantt-toggle" data-key="' + e(row.key) + '" aria-expanded="' + open + '" aria-label="' + (open ? "Collapse " : "Expand ") + e(row.name) + '">' + (open ? "−" : "+") + '</button><span title="' + e(row.name) + '">' + e(row.name) + '</span></span>' +
        '<span>' + days + '</span><span>' + gxDate(row.start) + '</span><span>' + gxDate(row.end) + '</span><span></span></div>';
    }
    const attrs = 'data-gantt-task="' + e(row.task.id) + '"';
    const late = row.task.due && row.task.due < today() && row.progress < 100;
    const left = gxLeft(row.task, row.progress), soon = gxIsSoon(left);
    const finished = taskDone(row.task);
    const mark = finished ? '<span class="gx-mark gx-mark-done" title="Done">✓</span>' : late || soon ? '<span class="gx-mark' + (late ? " gx-mark-late" : "") + '" title="' + e(gxFlag(left)) + '">!</span>' : "";
    const dateInput = (fieldName, value, label, extra = "") => '<span><input class="gx-input' + extra + '" type="text" data-date-text inputmode="numeric" placeholder="dd/mm/yyyy" value="' + gxDate(value) + '" ' + attrs + ' data-field="' + fieldName + '" aria-label="' + label + ' of ' + e(row.name) + '"></span>';
    const after = (row.task.after ?? []).map(id => numbers.get(id)).filter(Boolean).join(", ");
    const cells = ganttDetail
      ? '<span><input class="gx-input" type="number" min="1" max="999" step="1" value="' + (row.days || "") + '" placeholder="days" ' + attrs + ' data-field="days" aria-label="Duration in working days of ' + e(row.name) + '"></span>' +
        dateInput("start", row.task.start, "Start") + dateInput("due", row.task.due, "Finish", late || soon ? " gx-late" : "")
      : '<span>' + days + '</span><span>' + gxDate(row.task.start) + '</span><span' + (late || soon ? ' class="gx-late"' : "") + '>' + gxDate(row.task.due) + '</span>';
    return '<div class="gx-row' + (finished ? " gx-done-row" : late ? " gx-late-row" : soon ? " gx-soon-row" : row.task.status === "Đang thực hiện" ? " gx-doing-row" : row.task.status === "Chờ duyệt" ? " gx-review-row" : "") + '" ' + cols + '>' + number + '<span class="gx-name" ' + pad + '>' + mark + '<button type="button" class="gx-link' + (late ? " gx-late" : soon ? " gx-soon" : finished ? " gx-finished" : "") + '" data-action="gantt-edit" data-id="' + e(row.task.id) + '" title="' + e(row.name + (late ? " (late)" : "")) + '">' + e(row.name) + '</button></span>' +
      cells + '<span title="Predecessors">' + e(after) + '</span></div>';
  }).join("");
}

const monthStart = (date, shift = 0) => { const day = fromIso(date); return iso(new Date(day.getFullYear(), day.getMonth() + shift, 1, 12)); };

// Critical path, as in MS Project: the chain of linked tasks with no slack that decides the finish date.
function gxCritical(project) {
  const dated = project.tasks.filter(task => task.start && task.due);
  if (dated.length < 2) return new Set();
  const finish = dated.map(task => task.due).sort().pop(), byId = new Map(project.tasks.map(task => [task.id, task])), critical = new Set();
  const mark = task => {
    if (critical.has(task.id)) return;
    critical.add(task.id);
    for (const id of task.after ?? []) { const before = byId.get(id); if (before?.due && nextWorkday(addDays(before.due, 1)) >= task.start) mark(before); }
  };
  dated.filter(task => task.due === finish).forEach(mark);
  return critical.size > 1 ? critical : new Set();
}

// What the colours and symbols mean (shown under every Gantt chart).
function ganttLegend(rows) {
  const groups = [...new Map(rows.filter(row => row.kind === "task" && row.task.group).map(row => [String(row.task.group).split(">")[0].trim() + "|" + row.color, {name:String(row.task.group).split(">").pop().trim(), color:row.color}])).values()];
  const seen = new Set(), unique = groups.filter(item => !seen.has(item.name) && seen.add(item.name));
  const swatch = (color, label, css = "") => '<span class="gx-key"><i class="gx-sw ' + css + '" style="' + (color ? "background:" + color : "") + '"></i>' + e(label) + '</span>';
  const keys = unique.map(item => swatch(item.color, item.name)).join("") +
    '<span class="gx-key"><i class="gx-sw gx-sw-prog"></i>Done part of a task</span>' +
    '<span class="gx-key"><i class="gx-sw gx-sw-sum"></i>Group (summary bar)</span>' +
    '<span class="gx-key"><i class="gx-sw gx-sw-crit"></i>Critical path</span>' +
    '<span class="gx-key"><i class="gx-sw gx-sw-late"></i>Late</span>' +
    '<span class="gx-key"><i class="gx-sw gx-sw-soon"></i>Due within ' + GX_SOON + ' days</span>' +
    '<span class="gx-key"><i class="gx-sw gx-sw-done"></i>Done ✓</span>' +
    '<span class="gx-key"><i class="gx-dia"></i>Milestone / deadline</span>' +
    '<span class="gx-key"><i class="gx-todayk"></i>Today</span>' +
    '<span class="gx-key"><i class="gx-arrowk">→</i>Starts after the task it is linked to</span>';
  const help = ganttHelp ? '<ul class="gx-help">' +
    '<li><b>Bar colour</b> shows the phase (for example Design and Construction have different colours). The darker left part is the share already done.</li>' +
    '<li><b>Black bracket</b> over a phase is its summary: it spans from the first start to the last finish of the tasks inside.</li>' +
    '<li><b>Red outline = critical path.</b> These tasks are linked one after another with no spare days: if one slips, the project finish slips. Everything else has slack.</li>' +
    '<li><b>Arrows</b> join a task to the task it must wait for. Change "After" in Settings &gt; Default task lists or in the task to link them.</li>' +
    '<li><b>Red bar</b> is past its finish date and not done. <b>Orange outline and !</b> means due within ' + GX_SOON + ' days. A <b>green ✓</b> bar is finished and keeps its dates.</li>' +
    '<li><b>Diamond</b> is the project deadline (or a task with a date but no duration). The <b>red dashed line</b> is today; grey columns are weekends.</li>' +
    '<li>Durations count working days (Monday to Friday).</li></ul>' : "";
  return '<div class="gx-legend">' + keys + button(ganttHelp ? "Hide help" : "? How to read", "gantt-help", "text") + '</div>' + help;
}

// Excel or PDF of the Gantt chart only (the table of tasks with their dates, or the chart as printed).
function exportGantt(format) {
  const rows = ganttRows(ganttShown);
  if (!rows.length) { notify("There is no Gantt chart to export.", true); return false; }
  const label = ganttShown.length === 1 ? ganttShown[0].code + "-" + ganttShown[0].name : "projects";
  if (format === "xlsx") {
    const B = text => ({v:text, s:1}), numbers = rows.numbers ?? new Map();
    const out = [["ID","Task","Duration (working days)","Start","Finish","Done %","Predecessors"].map(B)];
    for (const row of rows) out.push([row.no, "".padStart(row.level * 2, " ") + row.name, row.days || "", row.start ? formatDate(row.start) : "", row.end ? formatDate(row.end) : "", row.progress ?? 0,
      row.kind === "task" ? (row.task.after ?? []).map(id => numbers.get(id)).filter(Boolean).join(", ") : ""]);
    download(buildXlsx([{name:"Gantt", widths:[6,46,22,14,14,10,14], rows:out}]), "gantt-" + safeName(label) + "-" + today() + ".xlsx");
    notify("Excel file created.");
    return true;
  }
  const root = document.documentElement, theme = root.dataset.theme, view = main.querySelector(".gx-view");
  if (!view) { notify("Open the Gantt chart first.", true); return false; }
  const inner = view.querySelector(".gx-inner");
  const scale = Math.min(1, 1000 / Math.max(1, inner.scrollWidth));
  root.dataset.theme = "light";
  document.body.classList.add("print-gantt");
  view.classList.add("print-me");
  inner.style.zoom = scale;
  const done = () => { document.body.classList.remove("print-gantt"); view.classList.remove("print-me"); inner.style.zoom = ""; root.dataset.theme = theme; window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  notify("In the print window, choose Save as PDF.");
  setTimeout(() => window.print(), 150);
  return true;
}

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
  const headH = gxHeadHeight(), half = headH / 2, W = Math.round(total * dayWidth), H = rows.length * GX_ROW, full = W + GX_TAIL;
  const x = date => daysBetween(first, date) * dayWidth;
  const line = (at, from, to, css = "gx-line") => '<line class="' + css + '" x1="' + at + '" x2="' + at + '" y1="' + from + '" y2="' + to + '"/>';
  const text = (label, at, y, anchor, css = "gx-week") => '<text class="' + css + '" x="' + at + '" y="' + y + '" text-anchor="' + anchor + '">' + e(label) + '</text>';

  // two tiers: month: year / month, week: month / week start, day: week start / weekday
  let head = '<svg class="gx-svg" width="' + full + '" height="' + headH + '" aria-hidden="true"><line class="gx-rule" x1="0" x2="' + full + '" y1="' + half + '" y2="' + half + '"/>';
  let back = "";
  if (ganttZoom === "month") {
    let yearFrom = first;
    for (let date = first; daysBetween(first, date) < total; date = monthStart(date, 1)) {
      const left = x(date), next = monthStart(date, 1), width = x(next) - left, day = fromIso(date);
      head += line(left, half, headH, "gx-rule") + text(MONTHS[day.getMonth()], left + width / 2, 36, "middle");
      back += line(left, 0, H, day.getMonth() === 0 ? "gx-rule" : "gx-line");
      const yearEnds = day.getMonth() === 11 || daysBetween(first, next) >= total;
      if (yearEnds) {
        const from = x(yearFrom), to = Math.min(W, x(next));
        head += line(from, 0, half, "gx-rule") + text(String(fromIso(yearFrom).getFullYear()), (from + to) / 2, 16, "middle");
        yearFrom = next;
      }
    }
  } else {
    let monthFrom = 0;
    for (let i = 0; i <= total; i++) {
      const date = addDays(first, i), day = fromIso(date), left = i * dayWidth;
      if (i < total && isWeekend(date)) back += '<rect class="gx-weekend" x="' + left + '" y="0" width="' + dayWidth + '" height="' + H + '"/>';
      if (i === total || (day.getDate() === 1 && i > 0)) {
        const from = monthFrom * dayWidth, mid = addDays(first, monthFrom), label = MONTHS[fromIso(mid).getMonth()] + " " + fromIso(mid).getFullYear();
        // a month cut short at the left edge has no room for its name
        head += line(from, 0, half, "gx-rule") + (i * dayWidth - from >= 70 ? text(label, from + 6, 16, "start") : "");
        monthFrom = i;
      }
      if (i === total) break;
      if (ganttZoom === "day") {
        if (isWeekend(date)) head += '<rect class="gx-weekend" x="' + left + '" y="' + half + '" width="' + dayWidth + '" height="' + half + '"/>';
        head += text(String(day.getDate()), left + dayWidth / 2, 36, "middle", "gx-day") + line(left, half, headH);
        back += line(left, 0, H, day.getDay() === 1 ? "gx-rule" : "gx-line");
      } else if (day.getDay() === 1) {
        head += line(left, half, headH, "gx-rule") + text(String(day.getDate()), left + 3, 36, "start");
        back += line(left, 0, H, "gx-line");
      }
    }
  }
  head += '</svg>';
  for (let i = 1; i <= rows.length; i++) back += '<line class="gx-line" x1="0" x2="' + full + '" y1="' + i * GX_ROW + '" y2="' + i * GX_ROW + '"/>';

  const places = new Map();
  const critical = new Map([...new Set(rows.map(row => row.project))].map(project => [project.id, gxCritical(project)]));
  let bars = "";
  rows.forEach((row, i) => {
    const y = i * GX_ROW, mid = y + GX_ROW / 2, delay = 'style="animation-delay:' + Math.min(i * 45, 900) + 'ms"';
    let noteFrom = 0;
    if (row.top && row.project.deadline) {
      const at = x(row.project.deadline) + dayWidth / 2;
      noteFrom = at + 14;
      bars += '<g><title>' + e("Deadline " + formatDate(row.project.deadline)) + '</title><path class="gx-diamond" d="M' + at + ',' + (mid - 8) + 'l8,8l-8,8l-8,-8z"/></g>';
    }
    if (!row.start) return;
    const left = x(row.start), width = Math.max(6, x(row.end) + dayWidth - left), right = left + width;
    const tip = '<title>' + e(row.name + ": " + formatDate(row.start) + " → " + formatDate(row.end) + ", " + row.progress + "% done") + '</title>';
    // dates written after the bar, like the labels in MS Project
    const range = row.start === row.end ? gxShort(row.start) : gxShort(row.start) + " – " + gxShort(row.end);
    const left2 = row.kind === "task" ? gxLeft(row.task, row.progress) : null, flag = gxFlag(left2), soon = gxIsSoon(left2);
    const note = range + (row.progress ? " · " + row.progress + "%" : "") + (row.top && row.project.deadline ? " · due " + gxShort(row.project.deadline) : "") + (flag ? " · " + flag : "") + (row.kind === "task" && (taskDone(row.task) ? " · Done" : row.task.status ? " · " + statusLabel(row.task.status) : "") ? " · " + (taskDone(row.task) ? "Done" : statusLabel(row.task.status)) : "");
    const noteAt = Math.max(right + 12, noteFrom) + (flag ? 20 : 0);
    // red badge before the note: due within a week (pulsing) or already late
    const badge = flag ? '<g class="gx-badge' + (left2 < 0 ? " gx-badge-late" : "") + '"><circle cx="' + (noteAt - 11) + '" cy="' + mid + '" r="8"/><text x="' + (noteAt - 11) + '" y="' + (mid + 4) + '" text-anchor="middle">!</text></g>' : "";
    const label = badge + '<text class="gx-note' + (flag ? " gx-note-flag" : "") + '" x="' + noteAt + '" y="' + (mid + 4) + '">' + e(note) + '</text>';
    if (row.kind === "group") {
      bars += '<g class="gx-grow" ' + delay + '>' + tip + '<path class="gx-summary"' + (row.color && !row.top ? ' style="fill:' + row.color + '"' : "") + ' d="M' + left + ',' + (y + 9) + 'H' + right + 'V' + (y + 21) + 'L' + (right - 5) + ',' + (y + 16) + 'H' + (left + 5) + 'L' + left + ',' + (y + 21) + 'Z"/>' +
        (row.progress ? '<rect class="gx-summary-done" x="' + left + '" y="' + (y + 11) + '" width="' + (width * row.progress / 100) + '" height="3"/>' : "") + '</g>' + label;
      return;
    }
    places.set(row.task.id, {left, right, mid, row});
    const dated = row.task.start && row.task.due;
    const late = dated && row.task.due < today() && row.progress < 100;
    const crit = critical.get(row.project.id)?.has(row.task.id);
    bars += '<g class="gx-bar gx-grow' + (crit ? " gx-crit" : "") + (late ? " gx-overdue" : soon ? " gx-soon" : "") + (taskDone(row.task) ? " gx-done" : " gx-st-" + ({"Đang thực hiện":"doing", "Chờ duyệt":"review", "Chưa bắt đầu":"new"}[row.task.status] ?? "none")) + '" ' + delay + ' data-action="gantt-edit" data-id="' + e(row.task.id) + '">' + tip +
      (dated ? '<rect class="gx-body" style="fill:' + (late ? "#c0392b" : row.color) + '" x="' + left + '" y="' + (y + 8) + '" width="' + width + '" height="' + (GX_ROW - 16) + '" rx="1.5"/>' +
        (row.progress ? '<rect class="gx-progress" x="' + left + '" y="' + (y + 8) + '" width="' + (width * row.progress / 100) + '" height="' + (GX_ROW - 16) + '" rx="1.5"/>' : "") + (taskDone(row.task) && width > 18 ? '<text class="gx-check" x="' + (right - 6) + '" y="' + (mid + 4) + '" text-anchor="end">✓</text>' : "")
        : '<path class="gx-mile" d="M' + (left + 6) + ',' + (mid - 7) + 'l7,7l-7,7l-7,-7z"/>') + '</g>' + label;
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
  return {head, body:'<svg class="gx-svg" width="' + full + '" height="' + H + '" role="img" aria-label="Task timeline">' + back + todayLine + links + bars + '</svg>'};
}

// Only projects with a deadline are drawn.
function ganttView(projects, actions = "") {
  // trên biểu đồ nhiều dự án, dự án đã xong hết thì không vẽ (mở riêng dự án đó vẫn xem được)
  const finishedAll = project => project.tasks.length > 0 && project.tasks.every(taskDone);
  const open = projects.length > 1 ? projects.filter(project => !finishedAll(project)) : projects;
  if (projects.length > 1 && !open.length) return '<div class="gx-empty"><p class="empty">Every project here is done.</p>' + (actions ? '<div class="actions">' + actions + '</div>' : "") + '</div>';
  const shown = open.filter(project => project.deadline);
  if (!shown.length) return '<div class="gx-empty"><p class="empty">' + (projects.length === 1
    ? "This project has no deadline, so it has no Gantt chart. Set a deadline to show it."
    : "No project has a deadline yet. Open a project, choose Edit project and set its deadline.") + '</p>' +
    (projects.length === 1 && page === "project" ? button("Set deadline", "edit-project", "primary") : "") + (actions ? '<div class="actions">' + actions + '</div>' : "") + '</div>';
  ganttShown = shown;
  // many projects at once: start with each project folded to one bar, so the chart stays quick; "Expand all" opens them
  if (shown.length > 1 && sum(shown.map(project => project.tasks.length)) > 80) for (const project of shown) if (!ganttAuto.has(project.id)) { ganttAuto.add(project.id); ganttClosed.add(project.id); }
  const rows = ganttRows(shown);
  const finishedCount = shown.flatMap(project => project.tasks).filter(taskDone).length;
  const animate = !main.querySelector(".gx-scroll");
  const tools = '<div class="gx-tools"><div class="actions">' +
    Object.keys(GX_ZOOM).map(zoom => button(zoom[0].toUpperCase() + zoom.slice(1), "gantt-zoom", ganttZoom === zoom ? "soft" : "", 'data-zoom="' + zoom + '" aria-pressed="' + (ganttZoom === zoom) + '"')).join("") +
    button(ganttDetail ? "Hide dates" : "Edit dates", "gantt-detail", "text", 'aria-pressed="' + ganttDetail + '"') +
    button("Expand all", "gantt-expand", "text") +
    button(ganttShowDone ? "Hide done" : "Show done (" + finishedCount + ")", "gantt-done", "text", 'aria-pressed="' + ganttShowDone + '"') + button("Export PDF", "gantt-export", "text", 'data-format="pdf"') + button("Export Excel", "gantt-export", "text", 'data-format="xlsx"') + '</div><div class="actions">' + actions +
    button(ganttFull ? "⤡ Exit full screen" : "⤢ Full screen", "gantt-full", "", 'aria-pressed="' + ganttFull + '"') + '</div></div>';
  if (!rows.length) return '<div class="gx-view' + (ganttFull ? " gx-full" : "") + '">' + tools + '<p class="empty">Every task is done. Nothing left on the chart.</p></div>';
  const timeline = ganttTimeline(rows);
  return '<div class="gx-view gx-' + gxMode() + (ganttFull ? " gx-full" : "") + '">' + tools + '<div class="gx-scroll' + (animate ? " gx-animate" : "") + '" tabindex="0" aria-label="Gantt chart"><div class="gx-inner">' +
    '<div class="gx-band gx-top"><div class="gx-left"><div class="gx-row gx-header" style="grid-template-columns:' + gxColumns() + ';height:' + gxHeadHeight() + 'px"><span class="gx-num">ID</span><span class="gx-title">Task Name</span><span>Duration</span><span>Start</span><span>Finish</span><span>Predecessors</span></div></div>' + timeline.head + '</div>' +
    '<div class="gx-band"><div class="gx-left">' + ganttGrid(rows) + '</div>' + timeline.body + '</div></div></div>' + ganttLegend(rows) + '</div>';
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
  openDialog("Save as template", '<p>Make this project the master schedule. Replace the <strong>' + e(typeLabel(key)) + '</strong> template, ' + (TYPES.includes(key) ? 'or the template of every GreenViet project type, ' : '') + 'with the ' + project.tasks.length + ' task(s) of this project: groups, durations, order and prices. Dates are not copied.</p>' +
    '<div class="dialog-actions">' + button("Cancel", "cancel") + button("Replace this template only", "gantt-save-template-confirm", "", 'data-id="' + e(project.id) + '"') + (TYPES.includes(key) ? button("Use for ALL GreenViet types", "gantt-save-template-confirm", "primary", 'data-id="' + e(project.id) + '" data-all="1"') : "") + '</div>', opener);
}

// redraw when the phone is turned, so the Gantt table fits the new width
let gxLastMode = gxMode();
window.addEventListener("resize", () => { const mode = gxMode(); if (mode === gxLastMode) return; gxLastMode = mode; if (document.querySelector(".gx-view")) redraw(); });
