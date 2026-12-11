
"use strict";

const STORAGE_KEY = "greenviet.timesheet.v1";
const DAYS = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const TYPES = ["LEED BD+C", "LEED O+M", "EDGE", "WELL", "LOTUS", "FITWEL", "Green Mark", "EarthCheck", "Khác"];
const DEFAULT_TEMPLATES = {
  "LEED BD+C": ["Design > Design Coordinate |  | 20", "Design > Design Submission |  | 10 | after: Daylighting", "Design > Modeling Energy |  | 10 | after: Design Coordinate", "Design > Daylighting |  | 5 | after: Modeling Energy", "Construction > Commissioning |  | 20 | after: Design Submission", "Construction > Construction Coordinate |  | 60 | after: Design Submission", "Construction > Construction Submission |  | 15 | after: Construction Coordinate"],
  "LEED O+M": ["Coordinate |  | 20", "Preliminary Review Submission |  | 10 | after: Coordinate", "Standard Final Review |  | 15 | after: Preliminary Review Submission"],
  "EDGE": ["Design > Design Coordinate |  | 15", "Design > Design Submission |  | 10 | after: Design Coordinate", "Construction > Construction Coordinate |  | 40 | after: Design Submission", "Construction > Construction Submission |  | 10 | after: Construction Coordinate"],
  "WELL": [], "LOTUS": [], "FITWEL": [], "Green Mark": [], "EarthCheck": [],
  "Khác": [],
  "Personal": [],
  "Outsource": ["Xref |  | 3", "Model |  | 5 | after: Xref", "Prelim |  | 3 | after: Model", "Final R1 |  | 3 | after: Prelim", "Final R2 |  | 2 | after: Final R1", "Daylight |  | 3 | after: Model"]
};
const DEFAULT_PRICES = [];
const DEFAULT_JOBS = ["GreenViet", "Outsource", "Personal"];
const VERSION_PRICES = {Xref:100000, Model:100000, Prelim:130000, Final:130000, Daylight:80000};
// Price list tách 3: Outsource (data.prices), GreenViet (data.gvPrices), Private (data.privatePrices)
const DEFAULT_GV_PRICES = ["Design Coordinate", "Design Submission", "Modeling Energy", "Daylighting", "Commissioning", "Construction Coordinate", "Construction Submission", "Coordinate", "Preliminary Review Submission", "Standard Final Review"].map(name => name + " | 0");
const DEFAULT_PRIVATE_PRICES = ["Off / break | 0"];
const OUTSOURCE_ONLY = ["xref", "model", "prelim", "final", "final r1", "final r2", "daylight"];
const priceListKey = team => !team || team === "GreenViet" ? "gvPrices" : team === "Personal" ? "privatePrices" : "prices";
// chạy một lần trên dữ liệu cũ: tách bảng giá, bỏ việc Outsource khỏi GreenViet/Private, giá GV và Private = 0
function splitPriceLists(data) {
  if (data.gvPrices !== undefined) return;
  data.gvPrices = [...DEFAULT_GV_PRICES];
  data.privatePrices = [...DEFAULT_PRIVATE_PRICES];
  const listed = new Set(data.prices.map(line => line.split("|")[0].trim().toLowerCase()));
  for (const [name, price] of Object.entries(VERSION_PRICES)) if (!listed.has(name.toLowerCase())) data.prices.push(name + " | " + price);
  const leed = new Set(["Design Coordinate", "Design Submission", "Modeling Energy", "Daylighting", "Commissioning", "Construction Coordinate", "Construction Submission"].map(name => name.toLowerCase()));
  const nameOf = line => line.split("|")[0].split(">").pop().trim().toLowerCase();
  for (const [key, lines] of Object.entries(data.templates ?? {})) {
    if (!TYPES.includes(key) && key !== "Personal") continue;
    data.templates[key] = lines.filter(line => !OUTSOURCE_ONLY.includes(nameOf(line)) && !(key === "Personal" && leed.has(nameOf(line))));
  }
  const used = JSON.stringify([data.weeks, data.history]);
  for (const project of data.projects) {
    if (!["", "GreenViet", "Personal"].includes(project.team ?? "")) continue;
    const gone = new Set(project.tasks.filter(task => !task.group && OUTSOURCE_ONLY.includes(task.name.trim().toLowerCase()) &&
      !task.docs?.length && task.charge == null && !used.includes(JSON.stringify(task.id))).map(task => task.id));
    project.tasks = project.tasks.filter(task => !gone.has(task.id));
    for (const task of project.tasks) { task.price = 0; if (task.after) task.after = task.after.filter(id => !gone.has(id)); }
  }
}
const TEAMS = [...DEFAULT_JOBS];                       // job types; the list can grow in Settings and is kept in sync in place
const teamLabel = team => team === "Personal" ? "Private" : team;
const JOB_COLORS = ["#257de0","#f47230","#12a594","#8b5cd6","#e5484d","#d99a00","#d6409f","#2b8fe0"];
const TEMPLATE_KEYS = [...TYPES, "Outsource", "Personal"];
function syncJobTypes(list) { TEAMS.length = 0; TEAMS.push(...list); TEMPLATE_KEYS.length = 0; TEMPLATE_KEYS.push(...TYPES, ...list.filter(name => name !== "GreenViet")); }
const teamTone = team => ({Outsource:"amber", Personal:"blue"})[team] || "green";
const PRIORITIES = ["High", "Medium", "Low"];
const RATINGS = ["NC", "CS", "School", "Healthcare"];   // LEED BD+C rating systems
const PRIORITY_RANK = {High:0, Medium:1, Low:2, "":3};
const STATUSES = ["Chưa bắt đầu","Đang thực hiện","Chờ duyệt","Hoàn thành"];
const MAX_DAY = 2400;
const MIN_ENTRY = 10;
const MULTIPLIER_MAX = 1000;
const DEFAULT_BUDGET = 100;
const BUDGET_MAX = 100000;
const STATUS_LABEL = {"":"Not updated","Chưa bắt đầu":"Not started","Đang thực hiện":"In progress","Chờ duyệt":"Pending review","Hoàn thành":"Done"};
const TYPE_LABEL = {"Khác":"Other"};
const statusLabel = status => STATUS_LABEL[status ?? ""] ?? status;
const typeLabel = type => TYPE_LABEL[type] ?? type;
const main = document.querySelector("#main");
const nav = document.querySelector("#nav");
const modal = document.querySelector("#modal");
const notice = document.querySelector("#notice");
const restoreFile = document.querySelector("#restore-file");

function initialState() {
  const catalog = [];
  return {
    version: 1,
    projects: catalog.map(([code, name, type, lines]) => ({
      id: code, code, name, type,
      tasks: lines.map(parseTaskLine).map(({name, group}, i) => ({id: code + "-" + (i + 1), name, group, status: "", due: "", owner: "", multiplier: 1}))
    })),
    jobTypes: [...DEFAULT_JOBS], weeks: {}, recent: [], favorites: [], history: [], plans: [], prices: structuredClone(DEFAULT_PRICES), gvPrices: [...DEFAULT_GV_PRICES], privatePrices: [...DEFAULT_PRIVATE_PRICES], templates: structuredClone(DEFAULT_TEMPLATES)
  };
}

function iso(date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2,"0"), String(date.getDate()).padStart(2,"0")].join("-");
}
const isoTimes = new Map();                                   // parsing the same date strings thousands of times is the cost of drawing big Gantt charts
function fromIso(date) {
  let time = isoTimes.get(date);
  if (time === undefined) {
    const [year, month, day] = date.split("-").map(Number);
    time = new Date(year, month - 1, day, 12).getTime();
    if (isoTimes.size > 20000) isoTimes.clear();
    isoTimes.set(date, time);
  }
  return new Date(time);
}
const addDayCache = new Map();
function addDays(date, days) {
  const cacheKey = date + "|" + days, hit = addDayCache.get(cacheKey);
  if (hit) return hit;
  const result = fromIso(date);
  result.setDate(result.getDate() + days);
  const text = iso(result);
  if (addDayCache.size > 20000) addDayCache.clear();
  addDayCache.set(cacheKey, text);
  return text;
}
function weekOf(date) {
  return addDays(date, -((fromIso(date).getDay() + 6) % 7));
}
function today() { return iso(new Date()); }
function formatDate(date) { return date.split("-").reverse().join("/"); }
function validDate(date) {
  return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && iso(fromIso(date)) === date;
}
function cleanWeek() { return {regular: [], ot: [], submitted: false}; }
function savedWeek(date) { return state.weeks[date] ?? cleanWeek(); }
function week(date = activeWeek) { return drafts[date] ?? savedWeek(date); }
function draft(date = activeWeek) { return drafts[date] ??= structuredClone(savedWeek(date)); }
const meaningful = row => row.taskId || rowTotal(row) || row.notes.some(Boolean) || row.starts.some(Boolean);
const snapshot = record => JSON.stringify(["regular","ot"].map(kind => record[kind].filter(meaningful)));
function isDirty(date = activeWeek) { return Boolean(drafts[date]) && snapshot(drafts[date]) !== snapshot(savedWeek(date)); }
const anyDirty = () => Object.keys(drafts).some(date => isDirty(date));
function newId() { return crypto.randomUUID(); }
function newRow(taskId = "") {
  return {id: newId(), taskId, hours: Array(7).fill(0), notes: Array(7).fill(""), starts: Array(7).fill("")};
}
function escapeHtml(value) {
  const map = {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"};
  return String(value ?? "").replace(/[&<>"']/g, char => map[char]);
}
const e = escapeHtml;
const sum = numbers => numbers.reduce((a,b) => a+b,0);
const hours = cents => (cents / 100).toLocaleString("en-US", {maximumFractionDigits:2}) + " h";
const rowTotal = row => sum(row.hours);
const dayTotal = (rows, day) => sum(rows.map(row => row.hours[day]));
const groupTotal = rows => sum(rows.map(rowTotal));
const loggedRows = rows => rows.filter(row => row.taskId && rowTotal(row) > 0);
const normalized = str => str.normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase().replace(/đ/g,"d");
const statusTone = status => ({"Hoàn thành":"green","Đang thực hiện":"blue","Chờ duyệt":"amber"})[status] || "";
const badge = (label,tone="") => '<span class="badge ' + tone + '">' + e(label) + '</span>';
const button = (label, action, css="", attrs="") => '<button type="button" class="btn '+css+'" data-action="'+action+'" '+attrs+'>'+e(label)+'</button>';

let state;
let loadError;
try {
  const saved = localStorage.getItem(STORAGE_KEY);
  state = saved ? validateState(JSON.parse(saved)) : initialState();
} catch (error) {
  state = initialState();
  loadError = error;
}
let activeWeek = weekOf(today());
let page = "timesheet";
let projectId = "";
let taskDetail = "";
let projectTab = "tasks";
let projectFilter = {text:"", type:"", team:"GreenViet"};
const showNotes = true;
let drafts = {};
let summaryProject = "";
let summaryTeam = "GreenViet";
let summaryGantt = false;            // the all-projects Gantt is heavy, so it is drawn only when asked for
let pendingImport = null;
let calMonth = today().slice(0,8) + "01";
let pickerTarget;
let dialogReturn;
let noticeTimer;

function tasks(source = state) {
  return source.projects.flatMap(project => project.tasks.map(task => ({project, task})));
}
// A successful save or storage event replaces state, so derived indexes never outlive it.
let timesheetIndex;
function getTimesheetIndex() {
  if (timesheetIndex?.state !== state) {
    timesheetIndex = {state, tasks:new Map(tasks().map(record => [record.task.id, record])), logs:null};
  }
  return timesheetIndex;
}
function findTask(taskId) { return getTimesheetIndex().tasks.get(taskId); }
function taskLabel(record) { return record.project.code + " · " + record.task.name; }

function validateState(data) {
  const fail = () => { throw new Error("Invalid Timesheet data file."); };
  const str = value => typeof value === "string";
  if (data?.version !== 1 || !Array.isArray(data.projects) || !data.weeks ||
      typeof data.weeks !== "object" || Array.isArray(data.weeks) ||
      !Array.isArray(data.recent) || !Array.isArray(data.favorites) ||
      !(data.history === undefined || Array.isArray(data.history))) fail();
  data.history ??= [];
  data.plans ??= [];
  if (!Array.isArray(data.plans)) fail();
  data.prices ??= structuredClone(DEFAULT_PRICES);
  if (!Array.isArray(data.prices) || !data.prices.every(line => str(line) && line.trim())) fail();
  data.jobTypes ??= [...DEFAULT_JOBS];
  if (!Array.isArray(data.jobTypes) || !data.jobTypes.every(name => str(name) && name.trim())) fail();
  data.jobTypes = [...new Set([...DEFAULT_JOBS, ...data.jobTypes.map(name => name.trim())])];
  syncJobTypes(data.jobTypes);
  data.templates ??= structuredClone(DEFAULT_TEMPLATES);
  if (!data.templates || typeof data.templates !== "object" || Array.isArray(data.templates)) fail();
  data.templates.Outsource ??= structuredClone(DEFAULT_TEMPLATES.Outsource);
  for (const type of [...TYPES, ...data.jobTypes.filter(name => name !== "GreenViet")]) {
    data.templates[type] ??= [];
    if (!Array.isArray(data.templates[type]) || !data.templates[type].every(name => str(name) && name.trim())) fail();
  }
  splitPriceLists(data);
  for (const key of ["gvPrices", "privatePrices"]) {
    data[key] ??= [];
    if (!Array.isArray(data[key]) || !data[key].every(line => str(line) && line.trim())) fail();
  }
  if (!data.history.every(item => item && str(item.id) && str(item.at) && !Number.isNaN(Date.parse(item.at)) &&
      validDate(item.week) && ["regular","ot"].includes(item.kind) && str(item.rowId) && str(item.taskName) &&
      ["added","changed","removed","restored"].includes(item.action))) fail();
  const projectIds = new Set();
  const taskIds = new Set();
  for (const project of data.projects) {
    if (!project || ![project.id, project.code, project.name].every(value => str(value) && value.trim()) ||
        !TYPES.includes(project.type) || !Array.isArray(project.tasks) || projectIds.has(project.id)) fail();
    project.team ??= "";
    if (!["", ...TEAMS].includes(project.team)) fail();
    project.deadline ??= ""; project.priority ??= ""; project.paid ??= ""; project.paidDate ??= ""; project.rating ??= ""; project.closed ??= "";
    if (!(project.closed === "" || validDate(project.closed))) fail();
    if (!(project.deadline === "" || validDate(project.deadline)) || !["", ...PRIORITIES].includes(project.priority) || !["", ...RATINGS].includes(project.rating) || !["", "paid"].includes(project.paid) || !(project.paidDate === "" || validDate(project.paidDate))) fail();
    projectIds.add(project.id);
    if (project.team === "Outsource") for (const task of project.tasks) {
      const old = /^v(\d+)$/i.exec(task?.group || "");
      if (!old) continue;
      task.group = "Rev"+old[1].padStart(2,"0");
      if (typeof task.name === "string") task.name = task.name.replace(/\s*·\s*v\d+$/i, "") + " · " + task.group;
    }
    for (const task of project.tasks) {
      if (!task || ![task.id, task.name].every(value => str(value) && value.trim()) ||
          !["", ...STATUSES].includes(task.status) || !str(task.owner) ||
          !(task.due === "" || validDate(task.due)) || taskIds.has(task.id)) fail();
      task.multiplier ??= 1;
      task.price ??= 0;
      if (!Number.isInteger(task.price) || task.price < 0 || task.price > 1e9) fail();
      task.budget ??= DEFAULT_BUDGET;
      if (!validBudget(task.budget)) fail();
      task.docs ??= [];
      if (!Array.isArray(task.docs) || !task.docs.every(doc => doc && str(doc.id) && str(doc.title) && str(doc.path))) fail();
      task.start ??= "";
      if (!(task.start === "" || validDate(task.start))) fail();
      task.group ??= ""; task.progress ??= 0; task.after ??= [];
      if (!str(task.group) || !Number.isInteger(task.progress) || task.progress < 0 || task.progress > 100 || !Array.isArray(task.after) || !task.after.every(str)) fail();
      if (typeof task.multiplier !== "number" || !Number.isFinite(task.multiplier) || task.multiplier < 0 || task.multiplier > MULTIPLIER_MAX) fail();
      taskIds.add(task.id);
    }
  }
  for (const [date, record] of Object.entries(data.weeks)) {
    if (!validDate(date) || weekOf(date) !== date || !record) fail();
    record.submitted ??= false;
    if (typeof record.submitted !== "boolean") fail();
    const rowIds = new Set();
    for (const key of ["regular","ot"]) {
      if (!Array.isArray(record[key])) fail();
      for (const row of record[key]) {
        if (!row || !str(row.id) || !row.id || rowIds.has(row.id) ||
            !(row.taskId === "" || taskIds.has(row.taskId)) ||
            !Array.isArray(row.hours) || row.hours.length !== 7 ||
            !row.hours.every(value => Number.isInteger(value) && value >= 0 && value <= MAX_DAY) ||
            !Array.isArray(row.notes) || row.notes.length !== 7 || !row.notes.every(str)) fail();
        row.starts ??= Array(7).fill("");
        if (!Array.isArray(row.starts) || row.starts.length !== 7 || !row.starts.every(value => str(value) && /^(\d{2}:\d{2})?$/.test(value))) fail();
        rowIds.add(row.id);
      }
    }
  }
  if (![...data.recent,...data.favorites].every(id => taskIds.has(id))) fail();
  if (!data.plans.every(plan => plan && str(plan.id) && plan.id && validDate(plan.date) && taskIds.has(plan.taskId) &&
      Number.isInteger(plan.hours) && plan.hours >= 0 && plan.hours <= MAX_DAY && str(plan.note))) fail();
  return data;
}

function notify(message, error = false) {
  clearTimeout(noticeTimer);
  notice.classList.toggle("error",error);
  notice.textContent = message;
  noticeTimer = setTimeout(() => { notice.textContent = ""; }, 4700);
}
let flashTimer;
function flashSaved(text = "Saved") {
  let box = document.getElementById("saved-flash");
  if (!box) { box = document.createElement("div"); box.id = "saved-flash"; box.setAttribute("role","status"); document.body.append(box); }
  clearTimeout(flashTimer);
  box.innerHTML = '<span class="flash-check" aria-hidden="true">✓</span>' + e(text);
  box.classList.remove("show"); void box.offsetWidth; box.classList.add("show");
  flashTimer = setTimeout(() => box.classList.remove("show"), 1000);
}
function save(edit, allowReplace = false) {
  try {
    if (loadError && !allowReplace) throw new Error("Restore from a backup before saving changes.");
    const current = localStorage.getItem(STORAGE_KEY);
    const updated = current && !allowReplace ? validateState(JSON.parse(current)) : structuredClone(state);
    edit(updated);
    localStorage.setItem(STORAGE_KEY,JSON.stringify(updated));
    state = updated;
    if (Array.isArray(updated.jobTypes)) syncJobTypes(updated.jobTypes);
    loadError = undefined;
    return true;
  } catch (error) {
    notify(error instanceof DOMException ? "The browser could not save data. Check storage permission or free space." : error.message, true);
    return false;
  }
}
function useTask(data, taskId) {
  data.recent = [taskId, ...data.recent.filter(id => id !== taskId)].slice(0,12);
}
function parseHours(text) {
  if (text === "") return 0;
  const cleaned = String(text).trim().replace(",",".");
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(cleaned)) throw new Error("Enter hours from 0 to 24, up to two decimals.");
  const value = Math.round(Number(cleaned) * 100);
  if (value > MAX_DAY) throw new Error("Maximum is 24 hours per day.");
  if (value > 0 && value < MIN_ENTRY) throw new Error("Minimum is 0.1 hours per entry.");
  return value;
}
function assertDay(record, day) {
  if (dayTotal(record.regular,day) + dayTotal(record.ot,day) > MAX_DAY * 4) {   // việc chạy song song (mô phỏng) ghi cùng giờ
    throw new Error("Regular plus OT hours in one day cannot exceed 96.");
  }
}

function ensureRows() {
  if (state.weeks[activeWeek] || drafts[activeWeek]) return;
  const record = draft();
  while (record.regular.length < 4) record.regular.push(newRow());
}
let shownView = "";
function render() {
  // slide-in only when the page or tab changes, not on every redraw while typing
  const view = [page, projectId, projectTab].join("|");
  main.classList.toggle("enter", view !== shownView);
  shownView = view;
  if (page === "timesheet") ensureRows();
  nav.innerHTML = [
    ["timesheet","▦","Timesheet"],
    ["summary","◔","Summary"],
    ["projects","▤","Projects"]
  ].map(([id, icon,label]) => '<button type="button" class="nav-btn" data-action="nav" data-page="'+id+'"'+
    (page === id || (page === "project" && id === "projects") ? ' aria-current="page"' : '')+
    '><span class="nav-icon" aria-hidden="true">'+icon+'</span>'+label+'</button>').join("");
  const settingsButton = document.querySelector("#settings-btn");
  if (settingsButton) { if (page === "settings") settingsButton.setAttribute("aria-current","page"); else settingsButton.removeAttribute("aria-current"); }
  if (page === "timesheet") main.innerHTML = timesheetHtml();
  else if (page === "summary") main.innerHTML = summaryHtml();
  else if (page === "settings") { main.innerHTML = settingsHtml(); enhanceSettings(); }
  else if (page === "project") main.innerHTML = projectHtml();
  else main.innerHTML = projectsHtml();
}
// Light / dark. Kept apart from the timesheet data; follows Windows until chosen.
const THEME_KEY = "greenviet.timesheet.theme";
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const control = document.querySelector("#theme-btn");
  if (control) {
    control.textContent = theme === "dark" ? "☀" : "☾";
    control.title = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
    control.setAttribute("aria-label", control.title);
  }
}
function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
  try { localStorage.setItem(THEME_KEY, next); } catch { /* storage blocked: the choice lasts until reload */ }
}
function initialTheme() {
  let stored = null;
  try { stored = localStorage.getItem(THEME_KEY); } catch { /* storage blocked */ }
  return stored === "dark" || stored === "light" ? stored : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
// hours of the week split by job type (GreenViet, Outsource, Private, ...), regular and overtime together
function weekByJob(record) {
  const teamOfTask = new Map(state.projects.flatMap(project => project.tasks.map(task => [task.id, project.team || "GreenViet"])));
  const rows = [...record.regular, ...record.ot].filter(row => row.taskId);
  return TEAMS.map((team, i) => ({key:i, label:teamLabel(team), total:sum(rows.filter(row => teamOfTask.get(row.taskId) === team).map(rowTotal))}));
}
function metric(label, value, id="") {
  return '<div class="panel metric"><span>'+e(label)+'</span><strong'+(id ? ' id="'+id+'"' : "")+'>'+e(value)+'</strong></div>';
}
function pickerButton(record, action, attrs="", disabled=false) {
  const content = record ? '<span class="pick-label">'+e(record.project.name+" - "+record.task.name)+'</span>' : "Choose task";
  return '<button type="button" class="btn task-picker" data-action="'+action+'" '+attrs+(disabled?" disabled":"")+'>'+content+'</button>';
}
function timesheetHtml() {
  const record = week();
  const dirty = isDirty();
  const previous = week(addDays(activeWeek,-7));
  const hasTemplate = previous.regular.some(row => row.taskId) || previous.ot.some(row => row.taskId);
  return '<header class="page-head"><div><h1>Timesheet</h1><p class="subtitle">Enter your hours, then click ✓ to save. Every save is recorded in Settings > History.</p></div></header>'+
    '<div class="ts-grid"><div class="ts-main">'+
    '<div class="metrics jobmetrics">' +weekByJob(record).map(item => metric(item.label, hours(item.total), "jt-"+item.key)).join("")+metric("Week total",hours(groupTotal(record.regular)+groupTotal(record.ot)),"total-week")+'</div>'+
    '<section class="panel sheet"><div class="weekbar"><div class="week-date">'+
    button("‹","prev","icon",'aria-label="Previous week"')+
    '<strong>'+formatDate(activeWeek)+' – '+formatDate(addDays(activeWeek,6))+'</strong>'+
    button("›","next","icon",'aria-label="Next week"')+
    '<input id="jump-date" type="date" aria-label="Pick week" title="Pick week" value="'+activeWeek+'">'+
    button("This week","today","text")+'</div><div class="actions">'+
    (hasTemplate?button("Copy last week's tasks","copy-week"):"")+
    '<button type="button" class="fab'+(dirty?" unsaved":"")+'" id="save-btn" data-action="save-week" aria-label="'+saveLabel(dirty)+'" title="'+saveLabel(dirty)+'">✓</button>'+
    '</div></div><div class="table-scroll" tabindex="0" aria-label="Weekly timesheet"><table><colgroup><col class="project-col"><col span="7"><col class="total-col"><col class="action-col"></colgroup><thead><tr>'+
    '<th scope="col">Project / Task</th>'+
    DAYS.map((label,i) => {
      const date = addDays(activeWeek,i);
      return '<th scope="col" class="day '+(i>4?"weekend ":"")+(date===today()?"today":"")+'">'+label+'<span>'+formatDate(date).slice(0,5)+'</span></th>';
    }).join("")+'<th scope="col">Total</th><th scope="col"></th></tr></thead>'+
    ["regular","ot"].map(kind => {
      const rows = record[kind];
      return '<tbody><tr class="section-row '+kind+'"><th colspan="10"><div class="section-head"><div><span>'+
      (kind==="regular"?"Regular hours":"Overtime (OT)")+'</span></div></div></th></tr>'+
      (rows.length ? rows.map((row,i) => sheetRow(row,kind,i,false)).join("") :
        '<tr><td colspan="10" class="empty">No '+(kind==="regular"?"regular":"overtime")+' hours yet.'+'</td></tr>')+
      '<tr class="add-row"><td colspan="10">'+button("+","add-row","soft add-plus",'data-kind="'+kind+'" aria-label="Add '+(kind==="ot"?"OT":"regular")+' row" title="Add row"')+'</td></tr>'+
      '<tr class="total-row"><th scope="row">Total '+(kind==="regular"?"regular":"OT")+'</th>'+
      DAYS.map((_,i) => '<td class="day" id="day-'+kind+'-'+i+'">'+hours(dayTotal(rows,i))+'</td>').join("")+
      '<td class="total" id="group-'+kind+'">'+hours(groupTotal(rows))+'</td><td></td></tr></tbody>';
    }).join("")+'</table></div></section></div></div>';
}
const timeText = value => value ? String(Number(value.slice(0,2))) + "h" + value.slice(3) : "";
function parseTime(text) {
  const raw = String(text).trim().toLowerCase();
  if (!raw) return "";
  const match = raw.match(/^(\d{1,2})\s*(?:h|:|g|giờ)?\s*(\d{1,2})?$/);
  const hour = match ? Number(match[1]) : NaN, minute = match && match[2] ? Number(match[2]) : 0;
  if (!match || hour > 23 || minute > 59) throw new Error("Enter a start time like 3h16, 3:16 or 8.");
  return String(hour).padStart(2,"0") + ":" + String(minute).padStart(2,"0");
}
function endText(start, cents) {
  if (!start || !cents) return "";
  const total = Number(start.slice(0,2)) * 60 + Number(start.slice(3)) + Math.round(cents * 60 / 100);
  const day = Math.floor(total / 1440), minutes = total % 1440;
  return "→ " + Math.floor(minutes / 60) + "h" + String(minutes % 60).padStart(2,"0") + (day ? " +" + day : "");
}
const fmtHours = cents => (cents / 100).toLocaleString("en-US", {maximumFractionDigits:2}) + "h";
function describeChange(item) {
  const before = item.before, after = item.after;
  if (!before) return "Added: " + (DAYS.map((day,i) => after.hours[i] ? day+" "+fmtHours(after.hours[i]) : "").filter(Boolean).join(", ") || "no hours yet");
  if (!after) return "Removed row (" + hours(sum(before.hours)) + ")";
  const parts = [];
  if (before.taskId !== after.taskId) parts.push("task changed");
  DAYS.forEach((day,i) => {
    if (before.hours[i] !== after.hours[i]) parts.push(day+" "+fmtHours(before.hours[i])+" → "+fmtHours(after.hours[i]));
    if (before.notes[i] !== after.notes[i]) parts.push(day+" note");
    if ((before.starts?.[i] ?? "") !== (after.starts?.[i] ?? "")) parts.push(day+" start "+(timeText(after.starts?.[i]) || "cleared"));
  });
  return parts.join(", ") || "No change";
}
const PRICE_TABLES = [["gvPrices", "GreenViet"], ["prices", "Outsource"], ["privatePrices", "Private"]];
function settingsHtml() {
  return '<header class="page-head"><div><h1>Settings</h1><p class="subtitle">Price list, task templates, backup and save history.</p></div></header>'+
    '<section class="panel summary-panel" style="max-width:820px"><div class="section-head"><h2>Price list (VND per hour)</h2></div>'+
    '<p class="muted">A new task gets its price from this list by name (\"Final\" also matches Final R1 and Final R2). Type the name and the price per hour.</p>'+
    '<form id="prices-form" class="dialog-body" style="padding:0">'+PRICE_TABLES.map(([key, title]) => '<h3>'+title+'</h3><textarea name="'+key+'" aria-label="'+title+' price list" rows="'+Math.max(5,state[key].length+1)+'" spellcheck="false">'+e(state[key].join("\n"))+'</textarea>').join("")+
    '<div class="actions"><button class="btn primary" type="submit">Save price list</button>'+button("Apply to tasks without a price","apply-prices")+'</div></form></section>'+
    '<section class="panel summary-panel" style="max-width:920px"><div class="section-head"><h2>Job types &amp; default tasks</h2></div>'+
    '<p class="muted">One row per job type (GreenViet has one per service). Open a row to edit the tasks every new project of that kind starts with. An empty price uses the Price list.</p>'+
    '<form id="jobtype-form" class="actions" style="margin-bottom:12px"><input name="jobtype" placeholder="New job type, e.g. Freelance" maxlength="40" required><button class="btn primary" type="submit">Add job type</button></form>'+
    '<form id="templates-form" class="dialog-body" style="padding:0">'+TEMPLATE_KEYS.map((key,i) => {
      const own = !TYPES.includes(key), name = own ? teamLabel(key) : "GreenViet · "+typeLabel(key), count = (state.templates[key] || []).length;
      const removable = own && !DEFAULT_JOBS.includes(key) && !state.projects.some(project => project.team === key);
      return '<details class="job-row" data-key="'+e(key)+'"'+(openJobRows.has(key) ? " open" : "")+'><summary><strong>'+e(name)+'</strong><span class="muted">'+count+' task'+(count === 1 ? "" : "s")+'</span>'+
        (removable ? '<button type="button" class="btn text" data-action="remove-jobtype" data-name="'+e(key)+'">Remove</button>' : "")+'</summary>'+
        '<textarea name="t'+i+'" aria-label="'+e(name)+' tasks" rows="4" spellcheck="false">'+e((state.templates[key]||[]).join("\n"))+'</textarea></details>';
    }).join("")+
    '<div class="actions job-save"><button class="btn primary" type="submit">Save default tasks</button></div></form></section>'+
    '<section class="panel summary-panel" style="max-width:820px"><div class="section-head"><h2>Backup &amp; restore</h2></div>'+
    '<p class="muted">The JSON backup holds projects, tasks, prices, hours, plans and the save history. Restoring replaces the data currently stored in this browser, so download a backup first if unsure.</p>'+
    '<div class="actions" style="margin-top:12px">'+button("Download backup","export","primary")+button("Restore from file","restore")+'</div></section>'+
    '<div class="settings-history">'+historyHtml()+'</div>';
}
// Settings made easy: tabs, and tables instead of text boxes for the price list and the default task lists.
let settingsTab = 0;
const openJobRows = new Set();      // rows left open stay open after Save
function tableEditor(area, columns, toCells, fromCells) {
  area.hidden = true;
  const box = document.createElement("div");
  box.className = "tbl-edit";
  area.after(box);
  const rows = String(area.value).split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(toCells);
  const sync = () => { area.value = [...box.querySelectorAll("tbody tr")].map(tr => fromCells([...tr.querySelectorAll("input")].map(input => input.value))).filter(Boolean).join("\n"); };
  const rowHtml = cells => '<tr>' + columns.map((col, i) => '<td><input class="' + (col.cls || "") + '" value="' + e(cells[i] ?? "") + '" placeholder="' + e((typeof col.ph === "function" ? col.ph(cells) : col.ph) || "") + '"' + (col.num ? ' inputmode="numeric"' : "") + '></td>').join("") + '<td><button type="button" class="btn icon tbl-del" aria-label="Delete row">×</button></td></tr>';
  box.innerHTML = '<div class="table-scroll"><table><thead><tr>' + columns.map(col => '<th>' + e(col.h) + '</th>').join("") + '<th></th></tr></thead><tbody>' + rows.map(rowHtml).join("") + '</tbody></table></div><button type="button" class="btn tbl-add">+ Add row</button>';
  box.addEventListener("input", sync);
  box.addEventListener("click", event => {
    if (event.target.closest(".tbl-del")) { event.target.closest("tr").remove(); sync(); }
    if (event.target.closest(".tbl-add")) { box.querySelector("tbody").insertAdjacentHTML("beforeend", rowHtml([])); box.querySelector("tbody tr:last-child input").focus(); }
  });
}
function enhanceSettings() {
  const digits = value => String(value).replace(/\D/g, "");
  const priceList = new Map(PRICE_TABLES.flatMap(([key]) => state[key]).map(line => { const item = parseTaskLine(line); return [normalized(item.name), item.price]; }));
  document.querySelectorAll("details.job-row").forEach(row => row.addEventListener("toggle", () => { if (row.open) openJobRows.add(row.dataset.key); else openJobRows.delete(row.dataset.key); }));
  // every default task also gets a line in the price list of its own group, ready for its price
  const templatesOf = {gvPrices:TYPES, prices:["Outsource"], privatePrices:["Personal"]};
  for (const [key] of PRICE_TABLES) {
    const area = document.querySelector('#prices-form textarea[name='+key+']');
    if (!area) continue;
    const known = new Set(state[key].map(line => normalized(parseTaskLine(line).name)));
    for (const line of templatesOf[key].flatMap(type => state.templates[type] ?? [])) { const name = parseTaskLine(line).name; if (name && !known.has(normalized(name))) { known.add(normalized(name)); area.value += "\n" + name; } }
    tableEditor(area, [{h:"Task name", ph:"e.g. Modeling Energy"}, {h:"Price (VND / hour)", num:true, cls:"num"}],
      line => { const item = parseTaskLine(line); return [item.name, item.price || (key === "prices" ? "" : 0)]; },
      cells => cells[0].trim() && (key !== "prices" || Number(digits(cells[1]))) ? cells[0].trim() + " | " + (digits(cells[1]) || 0) : "");
    area.dispatchEvent(new Event("input"));
  }
  document.querySelectorAll('#templates-form textarea').forEach(area => tableEditor(area,
    [{h:"Group", ph:"optional"}, {h:"Task", ph:"task name"}, {h:"Price / h", ph:cells => priceList.get(normalized(cells[1] || "")) || "", num:true, cls:"num"}, {h:"Days", num:true, cls:"num"}, {h:"After (task names)", ph:"Task A, Task B"}],
    line => { const item = parseTaskLine(line); return [item.group, item.name, item.price || "", item.days || "", item.after.join(", ")]; },
    cells => cells[1].trim() ? formatTaskLine({group:cells[0].trim(), name:cells[1].trim(), price:Number(digits(cells[2])) || 0, days:Number(cells[3]) || 0, after:cells[4].split(",").map(part => part.trim()).filter(Boolean)}) : ""));
  const panels = [...main.querySelectorAll("section.panel")], history = main.querySelector(".settings-history");
  const titles = panels.map(panel => panel.querySelector("h2")?.textContent || "");
  const order = ["Job types & default tasks", "Price list (VND per hour)", "Backup & restore"];
  const items = order.map(title => ({title:title.replace(" (VND per hour)", ""), node:panels[titles.indexOf(title)]})).filter(item => item.node);
  if (history) items.push({title:"Save history", node:history});
  const show = () => items.forEach((item, i) => { item.node.hidden = i !== settingsTab; });
  const bar = document.createElement("div");
  bar.className = "settings-tabs";
  bar.innerHTML = items.map((item, i) => '<button type="button" class="btn' + (i === settingsTab ? " on" : "") + '" data-i="' + i + '">' + e(item.title) + '</button>').join("");
  bar.addEventListener("click", event => {
    const b = event.target.closest("button[data-i]"); if (!b) return;
    settingsTab = Number(b.dataset.i); bar.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); show();
  });
  main.querySelector("header.page-head").after(bar);
  show();
}
function historyHtml() {
  const items = state.history.slice(0,500);
  const tone = {added:"green", changed:"blue", removed:"red", restored:"amber"};
  const label = {added:"Added", changed:"Changed", removed:"Removed", restored:"Restored"};
  return '<aside class="panel history" aria-label="Save history"><div class="section-head"><h2>History</h2></div>'+
    (items.length ? '<ul class="history-list">'+items.map(item =>
      '<li><div class="h-top"><strong>'+e(item.taskName)+'</strong>'+badge(label[item.action],tone[item.action])+'</div>'+
      '<div class="muted">'+e(new Date(item.at).toLocaleString("en-GB",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"}))+
      ' · Week '+formatDate(item.week)+' · '+(item.kind==="ot"?"OT":"Regular")+'</div>'+
      '<div class="h-change">'+e(describeChange(item))+'</div>'+
      button("Undo","undo","text",'data-id="'+e(item.id)+'"')+'</li>').join("")+'</ul>' :
      '<p class="empty">Nothing saved yet. Each change you save is listed here.</p>')+'</aside>';
}
function sheetRow(row, kind, index, locked) {
  const attrs = 'data-kind="'+kind+'" data-row="'+e(row.id)+'"';
  const task = findTask(row.taskId);
  return '<tr><td>'+pickerButton(task,"choose-row",attrs,locked)+'</td>'+
    DAYS.map((day,i) => {
      const cls = ' class="day'+(i>4?" weekend":"")+'"';
      const label = (kind==="ot"?"OT":"Hours")+" "+day+" row "+(index+1);
      return '<td'+cls+'>'+(locked?hours(row.hours[i]):
        '<input class="minutes" inputmode="decimal" aria-label="'+e(label)+'" data-editor="hours" '+attrs+
        ' data-day="'+i+'" value="'+(row.hours[i] ? row.hours[i]/100 : "")+'" placeholder="0">')+
        '<div class="time-row"><input class="time-input" placeholder="Start" aria-label="'+e("Start time "+label)+'" data-editor="starts" '+attrs+
        ' data-day="'+i+'" value="'+e(timeText(row.starts[i]))+'"><span class="end-time" id="end-'+e(row.id)+'-'+i+'" title="End time">'+e(endText(row.starts[i],row.hours[i]))+'</span></div>'+
        (showNotes ? (locked ? '<span>'+e(row.notes[i])+'</span>' :
          '<textarea class="note-input" rows="1" placeholder="Note" aria-label="'+e("Note "+label)+'" data-editor="notes" '+attrs+
          ' data-day="'+i+'">\n'+e(row.notes[i])+'</textarea>') : (row.notes[i] ? '<span title="'+e(row.notes[i])+'">'+e(row.notes[i])+'</span>' : ""))+'</td>';
    }).join("")+'<td class="total" id="row-'+e(row.id)+'">'+hours(rowTotal(row))+'</td><td>'+
    (locked?"":button("×","delete-row","icon danger",attrs+' aria-label="Delete row '+(index+1)+' '+(kind==="ot"?"OT":"regular")+'"'))+'</td></tr>';
}
const saveLabel = dirty => dirty ? "Not saved yet. Click to save." : "Saved";
function updateSaveState() {
  const dirty = isDirty();
  const control = document.getElementById("save-btn");
  if (!control) return;
  control.classList.toggle("unsaved", dirty);
  control.title = saveLabel(dirty);
  control.setAttribute("aria-label", saveLabel(dirty));
}
function updateTotals() {
  const record = week();
  for (const kind of ["regular","ot"]) {
    const rows = record[kind];
    for (const row of rows) document.getElementById("row-"+row.id).textContent = hours(rowTotal(row));
    DAYS.forEach((_,i) => { document.getElementById("day-"+kind+"-"+i).textContent = hours(dayTotal(rows,i)); });
    document.getElementById("group-"+kind).textContent = hours(groupTotal(rows));
  }
  document.getElementById("total-week").textContent = hours(groupTotal(record.regular)+groupTotal(record.ot));
  for (const item of weekByJob(record)) { const cell = document.getElementById("jt-"+item.key); if (cell) cell.textContent = hours(item.total); }
}
function workLog(ids) {
  if (!ids.size) return [];
  const index = getTimesheetIndex();
  if (!index.logs) {
    index.logs = new Map();
    let order = 0;
    for (const [weekDate, record] of Object.entries(state.weeks)) {
      const dates = DAYS.map((_, day) => addDays(weekDate, day));
      for (const kind of ["regular", "ot"]) {
        for (const row of record[kind]) {
          const task = index.tasks.get(row.taskId)?.task;
          if (!task) continue;
          let entries = index.logs.get(task.id);
          if (!entries) index.logs.set(task.id, entries = []);
          row.hours.forEach((value, day) => {
            if (value) entries.push({entry:{date:dates[day], value, note:row.notes[day], task, kind}, order:order++});
          });
        }
      }
    }
  }
  return Array.from(ids, id => index.logs.get(id) ?? []).flat()
    .sort((a,b) => b.entry.date.localeCompare(a.entry.date) || a.order - b.order)
    .map(({entry}) => entry);
}
function projectStats(project) {
  const done = project.tasks.filter(task => task.status === "Hoàn thành").length;
  const late = project.tasks.filter(task => task.due && task.due < today() && task.status !== "Hoàn thành").length;
  const logs = workLog(new Set(project.tasks.map(task=>task.id)));
  return {done, late, logs, total:sum(logs.map(entry=>entry.value)), count:project.tasks.length};
}
function projectTableRows() {
  const filtered = teamProjects().filter(project =>
    (!projectFilter.type || project.type === projectFilter.type) &&
    normalized(project.code+" "+project.name).includes(normalized(projectFilter.text.trim())));
  const row = project => {
    const stats = projectStats(project);
    return '<tr><td class="project-code">'+e(project.code)+'</td><td>'+
      button(project.name,"select-project","row-link",'data-id="'+e(project.id)+'"')+'</td><td>'+badge(typeLabel(project.type),"blue")+'</td><td>'+(priorityBadge(project.priority)||"—")+'</td><td>'+(deadlineBadge(project)||"—")+'</td><td>'+
      stats.done+' / '+stats.count+'<div class="progress" aria-label="'+stats.done+' of '+stats.count+' done"><span style="width:'+
      (stats.count?stats.done/stats.count*100:0)+'%"></span></div></td><td>'+
      (stats.late?badge(stats.late+" overdue","red"):"—")+'</td><td class="total">'+hours(stats.total)+'</td></tr>';
  };
  return filtered.length ? filtered.map(row).join("") : '<tr><td colspan="8" class="empty">No projects found.</td></tr>';
}
// projects without a team count as GreenViet
const teamProjects = () => state.projects.filter(project => !project.closed && (!projectFilter.team || (project.team || "GreenViet") === projectFilter.team));
function projectsHtml() {
  const project = null;
  const stats = teamProjects().map(projectStats);
  return '<header class="page-head"><div><h1>Projects</h1><p class="subtitle">Open a project to manage its tasks, price and hours. Charts and schedule status are in Summary.</p></div>'+
    button("+ Project","new-project","primary")+'</header>'+
    ('<div class="metrics">'+metric("Projects",stats.length)+metric("Tasks done",sum(stats.map(item=>item.done))+" / "+sum(stats.map(item=>item.count)))+
    metric("Hours logged",hours(sum(stats.map(item=>item.total))))+'</div>')+
    '<div class="overview-grid '+(project?"":"solo")+'"><section class="panel"><div class="filterbar">'+
    '<select id="team-filter" aria-label="Team">'+[...TEAMS.map(team => [team, teamLabel(team)]),["","All"]].map(([team,label]) => '<option value="'+team+'"'+(projectFilter.team===team?" selected":"")+'>'+label+'</option>').join("")+'</select>'+
    '<input id="project-search" type="search" placeholder="Search project code or name" aria-label="Search projects" value="'+e(projectFilter.text)+'">'+
    '<select id="type-filter" aria-label="Project type"><option value="">All services</option>'+
    TYPES.map(type=>'<option value="'+e(type)+'"'+(projectFilter.type===type?" selected":"")+'>'+e(typeLabel(type))+'</option>').join("")+'</select></div>'+
    '<div class="table-scroll"><table class="project-table"><thead><tr><th>Code</th><th>Project</th><th>Service</th><th>Priority</th><th>Deadline</th><th>Done</th><th>Overdue</th><th>Hours logged</th></tr></thead>'+
    '<tbody id="project-rows">'+projectTableRows()+'</tbody></table></div></section>'+
    (project?projectAside(project):"")+'</div>';
}
function projectAside(project) {
  const stats = projectStats(project);
  return '<aside class="panel detail"><div class="section-head">'+badge(project.code)+button("×","close-detail","icon",'aria-label="Close details"')+'</div>'+
    '<h2>'+e(project.name)+'</h2><dl><dt>Service</dt><dd>'+e(typeLabel(project.type))+'</dd><dt>Job type</dt><dd>'+e(project.team||"—")+'</dd><dt>Priority</dt><dd>'+(priorityBadge(project.priority)||"—")+'</dd><dt>Deadline</dt><dd>'+(project.deadline?formatDate(project.deadline):"—")+'</dd><dt>Done</dt><dd>'+
    stats.done+' / '+stats.count+'</dd><dt>Overdue</dt><dd>'+stats.late+'</dd><dt>Hours logged</dt><dd>'+hours(stats.total)+'</dd></dl>'+
    button("Open project","open-project","primary",'data-id="'+e(project.id)+'"')+'</aside>';
}
function projectHtml() {
  const project = state.projects.find(item => item.id === projectId);
  if (!project) { page="projects"; return projectsHtml(); }
  const openTask = project.tasks.find(item => item.id === taskDetail);
  if (openTask) return taskPageHtml(project, openTask);
  const stats = projectStats(project);
  const cost = sum(project.tasks.map(task => costOf(finalCents(loggedCents(stats.logs,task),task),task)));
  return '<header class="page-head project-head"><div class="head-row"><div class="actions">'+button("Projects","project-list","text")+badge(project.code)+badge(typeLabel(project.type)+(project.rating?" · "+project.rating:""),"blue")+(project.team?badge(project.team,teamTone(project.team)):"")+(project.team==="Outsource"?badge(paidLabel(project)+(project.paid&&project.paidDate?" "+formatDate(project.paidDate):""),paidLabel(project)==="Paid"?"green":"amber"):"")+priorityBadge(project.priority)+deadlineBadge(project)+'</div><div class="actions">'+
    button("Edit project","edit-project")+exportMenu('data-scope="project"')+button("Add template tasks","apply-template")+button("+ Task","new-task","primary")+'</div></div>'+'<h1>'+e(project.name)+'</h1>'+'</header><div class="metrics '+(cost||project.team==="Outsource"?"five":"four")+'">'+metric("Done",stats.done+" / "+stats.count)+
    metric("Overdue",stats.late)+metric("Hours logged",hours(stats.total))+metric("Final hours",hours(sum(project.tasks.map(task=>finalCents(loggedCents(stats.logs,task),task)))))+(cost||project.team==="Outsource"?metric("Cost",money(cost)):"")+'</div><div class="overview-grid '+"solo"+'">'+
    '<section class="panel"><div class="tabbar" aria-label="Project content">'+
    button("Tasks","project-tab",projectTab==="tasks"?"soft":"",'data-tab="tasks" aria-pressed="'+(projectTab==="tasks")+'"')+
    button("Gantt chart","project-tab",projectTab==="gantt"?"soft":"",'data-tab="gantt" aria-pressed="'+(projectTab==="gantt")+'"')+
    button("Hours log","project-tab",projectTab==="log"?"soft":"",'data-tab="log" aria-pressed="'+(projectTab==="log")+'"')+button("Documents","project-tab",projectTab==="docs"?"soft":"",'data-tab="docs" aria-pressed="'+(projectTab==="docs")+'"')+'</div>'+
    (projectTab==="gantt" ? '<div class="gx-wrap">'+ganttView([project], button("Plan from template","gantt-plan","primary")+button("Save as template","gantt-save-template"))+'</div>' :
    (projectTab==="docs" ? docsTab(project) : '<div class="table-scroll">'+(projectTab==="tasks"?taskTable(project,stats.logs):logTable(stats.logs))+'</div>'))+'</section>'+
    '</div>';
}
const taskMultiplier = task => task.multiplier ?? 1;
const taskBudget = task => task.budget ?? DEFAULT_BUDGET;
function validBudget(value) { return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= BUDGET_MAX; }
// "used/budget" in hours, red once the saved hours pass the budget; a budget of 0 hides it
function budgetBadge(task, cents) {
  const budget = taskBudget(task);
  if (!budget) return "";
  const used = Number((cents / 100).toFixed(2));
  return '<span class="badge budget '+(used > budget ? "red" : "green")+'" title="'+(used > budget ? "Over budget" : "Hours used / budget")+'">'+used+'/'+budget+'</span>';
}
const loggedCents = (logs, task) => sum(logs.filter(entry => entry.task.id === task.id).map(entry => entry.value));
const finalCents = (cents, task) => task.charge != null ? Math.round(task.charge * 100) : Math.round(cents * taskMultiplier(task));
// tiền theo ngày của một task; giờ tính tiền cố định thì chia theo tỉ lệ giờ đã ghi
function moneyEntries(task) {
  const logs = workLog(new Set([task.id]));
  if (task.charge == null) return logs.map(entry => ({date:entry.date, value:entry.value, cost:costOf(finalCents(entry.value, task), task)}));
  const total = sum(logs.map(entry => entry.value)), cost = costOf(finalCents(0, task), task);
  if (!total) return cost ? [{date:task.chargeDate || "", value:0, cost}] : [];
  let done = 0;
  return logs.map(entry => {
    const share = Math.round(cost * (done + entry.value) / total) - Math.round(cost * done / total);
    done += entry.value;
    return {date:entry.date, value:entry.value, cost:share};
  });
}
const mult = value => "× " + Number(value).toLocaleString("en-US", {maximumFractionDigits:3});
function statusSelect(task) {
  return '<select class="status-select '+statusTone(task.status)+'" data-status-task="'+e(task.id)+'" aria-label="Status of '+e(task.name)+'">'+
    '<option value="">'+statusLabel("")+'</option>'+STATUSES.map(status => '<option value="'+e(status)+'"'+(status===task.status?" selected":"")+'>'+e(statusLabel(status))+'</option>').join("")+'</select>';
}
// One Export button with Excel and PDF inside (attrs go on both items)
function exportMenu(attrs, xlsx = "export-xlsx", pdf = "export-pdf") {
  return '<details class="menu"><summary class="btn">Export ▾</summary><div class="menu-list">'+button("Excel",xlsx,"",attrs)+button("PDF",pdf,"",attrs)+'</div></details>';
}
// dòng tiêu đề của một revision (Rev01, Rev02…): số tiền và đã thu hay chưa
function versionRow(project, logs, group) {
  const list = project.tasks.filter(task => task.group === group);
  const cost = sum(list.map(task => costOf(finalCents(loggedCents(logs,task),task),task)));
  const paid = list.every(task => taskPaid(project, task));
  return '<tr class="version-row"><th scope="rowgroup" colspan="11" style="text-align:left;padding-top:16px">'+e(group)+' · '+money(cost)+' '+
    (project.team === "Outsource" ? badge(paid ? "Paid" : "Unpaid", paid ? "green" : "amber") : "")+'</th></tr>';
}
// đợt cập nhật mới (v2, v3…): tích loại việc, app tạo task chưa thu cho đợt đó
// Revision (Rev01, Rev02…) của dự án Outsource: tự gõ số trong khung tạo/sửa task
const isRevision = group => /^Rev\d+$/.test(group || "");
// "3", "03", "rev 3", "v3" → "Rev03"; chữ khác giữ nguyên như đã gõ
const revisionName = text => {
  const found = /^(?:rev|v)?\s*\.?\s*(\d{1,3})$/i.exec(String(text || "").trim());
  return found ? "Rev"+found[1].padStart(2,"0") : String(text || "").trim();
};
const REVISION_SUFFIX = /\s*·\s*(?:v|rev)\s*\d+$/i;
function versionField(project, task) {
  const last = project.tasks.map(item => item.group).filter(isRevision).sort((a,b) => a.localeCompare(b, undefined, {numeric:true})).pop() || "";
  const current = (task ? task.group || "" : last).replace(/^Rev/, "");
  return field("Revision (type a number: 01, 02, 03…)","group",current,'maxlength="20" autocomplete="off" placeholder="01"');
}
// chọn Paid / Unpaid cho từng task (chỉ dự án Outsource)
function paySelect(project, task) {
  const paid = taskPaid(project, task);
  return '<select class="status-select '+(paid ? "green" : "amber")+'" data-pay-task="'+e(task.id)+'" aria-label="Payment of '+e(task.name)+'">'+
    '<option value=""'+(paid?"":" selected")+'>Unpaid</option><option value="paid"'+(paid?" selected":"")+'>Paid</option></select>';
}
function taskTable(project, logs) {
  const outsource = project.team === "Outsource";
  const versioned = project.tasks.some(task => isRevision(task.group));
  const ordered = versioned ? newestFirst(project.tasks) : project.tasks;
  return '<table class="task-table"><thead><tr><th>Task</th><th>Owner</th><th>Due</th><th>Status</th><th>Hours</th><th>Budget (h)</th><th>Multiplier</th><th>Final hours</th><th>Price / h</th><th>Cost</th>'+(outsource ? '<th>Payment</th>' : '')+'<th></th></tr></thead><tbody>'+
    (ordered.length?ordered.map((task, index)=>{
      const logged = loggedCents(logs, task);
      return (versioned && task.group && task.group !== ordered[index-1]?.group ? versionRow(project, logs, task.group) : "")+'<tr class="click-row" data-open-task="'+e(task.id)+'" tabindex="0" title="Open task details"><td><strong>'+e(task.name)+'</strong></td>'+
      '<td>'+e(task.owner||"—")+'</td><td>'+(task.due?formatDate(task.due):"—")+'</td><td>'+statusSelect(task)+
      '</td><td class="total">'+hours(logged)+'</td><td class="total"><input class="cell-input" type="number" min="0" max="'+BUDGET_MAX+'" step="any" inputmode="decimal" value="'+taskBudget(task)+'" data-budget-task="'+e(task.id)+'" aria-label="Hour budget of '+e(task.name)+'"> '+budgetBadge(task,logged)+'</td><td class="total">'+(task.charge != null ? '<span class="muted">fixed</span>' : '<input class="cell-input" type="number" min="0" max="'+MULTIPLIER_MAX+'" step="any" inputmode="decimal" value="'+taskMultiplier(task)+'" data-mult-task="'+e(task.id)+'" aria-label="Multiplier of '+e(task.name)+'">')+'</td><td class="total"><strong>'+hours(finalCents(logged,task))+'</strong></td><td class="total"><input class="cell-input wide" type="number" min="0" max="1000000000" step="1000" inputmode="numeric" value="'+taskPrice(task)+'" data-price-task="'+e(task.id)+'" aria-label="Price per hour of '+e(task.name)+'"></td><td class="total"><strong>'+(taskPrice(task)?money(costOf(finalCents(logged,task),task)):"—")+'</strong></td>'+(outsource ? '<td>'+paySelect(project, task)+'</td>' : '')+'<td><button type="button" class="task-del" data-action="delete-task" data-id="'+e(task.id)+'" title="Delete task" aria-label="Delete task '+e(task.name)+'">✕</button></td></tr>';
    }).join(""):
    '<tr><td colspan="12" class="empty">No tasks yet. Use the + Task button to add one.</td></tr>')+
    (project.tasks.length ? '<tr class="total-row"><th scope="row" colspan="4">Total</th><td class="total">'+hours(sum(project.tasks.map(task=>loggedCents(logs,task))))+'</td><td></td><td></td><td class="total">'+
      hours(sum(project.tasks.map(task=>finalCents(loggedCents(logs,task),task))))+'</td><td></td><td class="total"><strong>'+money(sum(project.tasks.map(task=>costOf(finalCents(loggedCents(logs,task),task),task))))+'</strong></td>'+(outsource ? '<td></td>' : '')+'<td></td></tr>' : '')+'</tbody></table>';
}
function logTable(logs) {
  return '<table><thead><tr><th>Date</th><th>Task</th><th>Type</th><th>Hours</th><th>Note</th></tr></thead><tbody>'+
    (logs.length?logs.map(entry=>'<tr><td>'+formatDate(entry.date)+'</td><td>'+e(entry.task.name)+'</td><td>'+
    (entry.kind==="ot"?"OT":"Regular")+'</td><td class="total">'+hours(entry.value)+'</td><td class="note-cell">'+e(entry.note||"—")+'</td></tr>').join(""):
    '<tr><td colspan="5" class="empty">No hours logged for this project yet.</td></tr>')+'</tbody></table>';
}
// ---------- task page: one full page per task ----------
const docLink = path => /^https?:\/\//i.test(path) ? '<a href="'+e(path)+'" target="_blank" rel="noopener">Open link</a>' : "";
// tài liệu lưu theo revision; tài liệu cũ chưa ghi thì lấy revision của task (không có là Rev01)
const docRevision = (task, doc) => doc.rev || (isRevision(task.group) ? task.group : "Rev01");
function docList(pairs, withTask, empty) {
  const groups = new Map();
  for (const {task, doc} of pairs) { const rev = docRevision(task, doc); if (!groups.has(rev)) groups.set(rev, []); groups.get(rev).push(docRow(task, doc, withTask)); }
  if (!groups.size) return '<ul class="doc-list"><li class="empty">'+empty+'</li></ul>';
  return [...groups.keys()].sort((a,b) => b.localeCompare(a, undefined, {numeric:true})).map(rev => '<div class="doc-rev"><h3 class="sub-h">'+e(rev)+'</h3><ul class="doc-list">'+groups.get(rev).join("")+'</ul></div>').join("");
}
// revision điền sẵn khi lưu tài liệu mới: của task, không thì bản mới nhất của task / dự án
function defaultDocRevision(project, task) {
  if (isRevision(task.group)) return task.group;
  const known = [...(task.docs ?? []).map(doc => doc.rev), ...project.tasks.map(item => item.group)].filter(isRevision);
  return known.sort((a,b) => a.localeCompare(b, undefined, {numeric:true})).pop() || "Rev01";
}
function docRow(task, doc, withTask = false) {
  return '<li class="doc-item" data-text="'+e((docRevision(task, doc)+" "+task.name+" "+doc.title+" "+doc.path+" "+(doc.note||"")).toLowerCase())+'"><div><strong>'+e(doc.title)+'</strong>'+(withTask ? ' <span class="muted">· '+e(task.name)+'</span>' : "")+
    '<code class="doc-path">'+e(doc.path)+'</code>'+(doc.note ? '<span class="muted">'+e(doc.note)+'</span>' : "")+'<span class="muted">Added '+formatDate(doc.added)+'</span></div><div class="actions">'+
    button("Copy path","doc-copy","",'data-path="'+e(doc.path)+'"')+docLink(doc.path)+button("Delete","doc-del","text",'data-task="'+e(task.id)+'" data-doc="'+e(doc.id)+'"')+'</div></li>';
}
function taskPageHtml(project, task) {
  const stats = projectStats(project), logged = loggedCents(stats.logs, task), final = finalCents(logged, task);
  const logs = stats.logs.filter(entry => entry.task.id === task.id), docs = task.docs ?? [];
  const num = (label, attr, value, extra = "") => '<label class="field">'+e(label)+'<input class="cell-input" type="number" min="0" step="any" inputmode="decimal" value="'+value+'" '+attr+'="'+e(task.id)+'" '+extra+'></label>';
  return '<header class="page-head project-head"><div class="head-row"><div class="actions">'+button("← "+project.name,"close-task","text")+badge(project.code)+badge(task.group || "No group")+'</div><div class="actions">'+
    button("Log hours","log-task","primary",'data-id="'+e(task.id)+'"')+button(state.favorites.includes(task.id)?"Unpin":"Pin task","favorite","",'data-id="'+e(task.id)+'"')+button("Edit task","edit-task","",'data-id="'+e(task.id)+'"')+button("Delete task","delete-task","danger",'data-id="'+e(task.id)+'"')+exportMenu('data-scope="task" data-id="'+e(task.id)+'"')+'</div></div></header>'+
    '<h2 class="tp-title">'+e(task.name)+'</h2>'+
    '<div class="metrics">'+metric("Status",statusLabel(task.status))+metric("Hours logged",hours(logged))+metric("Final hours",hours(final))+metric("Due",task.due ? formatDate(task.due) : "—")+metric("Cost",taskPrice(task) ? money(costOf(final,task)) : "—")+'</div>'+
    '<div class="tp-grid"><section class="panel"><div class="section-head"><h2>This project\'s numbers for the task</h2></div><p class="muted">Price and hours here belong to this task of this project only. Changes save when you leave the box.</p><div class="tp-fields">'+
    '<label class="field">Status'+statusSelect(task)+'</label>'+
    num("Hour budget (0 = none)","data-budget-task",taskBudget(task))+(task.charge != null ? "" : num("Multiplier (final hours = logged × multiplier)","data-mult-task",taskMultiplier(task)))+num("Price per hour (VND)","data-price-task",task.price ?? 0,'step="1000"')+
    '</div><dl class="tp-dl"><dt>Owner</dt><dd>'+e(task.owner||"—")+'</dd><dt>Start</dt><dd>'+(task.start?formatDate(task.start):"—")+'</dd><dt>Due</dt><dd>'+(task.due?formatDate(task.due):"—")+'</dd><dt>Progress</dt><dd>'+taskProgress(task)+'%</dd><dt>Used / budget</dt><dd>'+(budgetBadge(task,logged)||"No budget")+'</dd></dl></section>'+
    '<section class="panel"><div class="section-head"><h2>Documents &amp; links</h2></div><p class="muted">When a document is done, paste where it is saved (a folder path on your drive or a link) so you can find it fast later.</p>'+
    docList(docs.map(doc => ({task, doc})), false, "No document saved for this task yet.")+
    '<form id="doc-form" class="doc-form" data-task="'+e(task.id)+'"><input name="rev" aria-label="Revision" title="Revision (01, 02, 03…)" placeholder="Revision, e.g. 01" value="'+e(defaultDocRevision(project, task))+'" maxlength="20" required><input name="title" placeholder="Name, e.g. Energy report rev01" maxlength="140" required><input name="path" placeholder="Path or link, e.g. G:\\Projects\\Tower\\report.docx" maxlength="600" required><input name="note" placeholder="Note (optional)" maxlength="200"><button class="btn primary" type="submit">Save document</button></form></section></div>'+
    '<section class="panel"><div class="section-head"><h2>Hours logged</h2></div><div class="table-scroll">'+logTable(logs)+'</div></section>';
}
function docsTab(project) {
  const pairs = project.tasks.flatMap(task => (task.docs ?? []).map(doc => ({task, doc})));
  return '<div class="docs-tab"><input id="doc-search" type="search" placeholder="Search documents by name, path or task" aria-label="Search documents">'+docList(pairs, true, "No document saved in this project yet. Open a task and save the path of a finished document.")+'</div>';
}
// Click anywhere on a task row to open its page (the controls inside the row keep working).
const openTaskRow = event => {
  const row = event.target.closest("tr[data-open-task]");
  if (!row || event.target.closest("select,input,button,a,label")) return;
  if (event.type === "keydown" && !["Enter"," "].includes(event.key)) return;
  event.preventDefault();
  taskDetail = row.dataset.openTask; render(); window.scrollTo(0, 0);
};
document.addEventListener("click", openTaskRow);
document.addEventListener("keydown", openTaskRow);

// ---------- Summary ----------
const SOON_DAYS = 7;
const daysBetween = (from, to) => Math.round((fromIso(to) - fromIso(from)) / 86400000);
const clip = (text, max) => text.length > max ? text.slice(0, max - 1) + "…" : text;
function taskSchedule(task) {
  if (task.status === "Hoàn thành") return {key:"done", label:"Done", tone:"green", icon:"✓"};
  if (!task.due) return {key:"none", label:task.status ? statusLabel(task.status) : "No due date", tone:"", icon:"–"};
  const left = daysBetween(today(), task.due);
  if (left < 0) return {key:"late", label:"Late "+(-left)+" day"+(left === -1 ? "" : "s"), tone:"red", icon:"▲", days:left};
  if (left <= SOON_DAYS) return {key:"soon", label:left === 0 ? "Due today" : "Due in "+left+" day"+(left === 1 ? "" : "s"), tone:"amber", icon:"!", days:left};
  return {key:"ok", label:"On track", tone:"blue", icon:"●", days:left};
}
function projectHealth(project) {
  const states = project.tasks.map(taskSchedule);
  const deadline = project.deadline ? taskSchedule({status:"", due:project.deadline}) : null;
  if (states.length && states.every(item => item.key === "done")) return {label:"Completed", tone:"green", icon:"✓", rank:4};
  if (states.some(item => item.key === "late") || deadline?.key === "late") return {label:"Late", tone:"red", icon:"▲", rank:0};
  if (states.some(item => item.key === "soon") || deadline?.key === "soon") return {label:"At risk", tone:"amber", icon:"!", rank:1};
  if (states.some(item => item.key === "ok") || deadline?.key === "ok") return {label:"On track", tone:"blue", icon:"●", rank:2};
  if (!states.length) return {label:"No tasks", tone:"", icon:"–", rank:5};
  return {label:"No due dates", tone:"", icon:"–", rank:3};
}
const priorityBadge = priority => priority ? badge({High:"▲ High", Medium:"● Medium", Low:"▽ Low"}[priority], {High:"red", Medium:"amber", Low:""}[priority]) : "";
const deadlineBadge = project => {
  if (!project.deadline) return "";
  const plan = taskSchedule({status:projectHealth(project).label === "Completed" ? "Hoàn thành" : "", due:project.deadline});
  return badge("⚑ "+formatDate(project.deadline)+(plan.key === "late" || plan.key === "soon" ? " · "+plan.label : ""), plan.tone === "blue" ? "" : plan.tone);
};
const healthBadge = health => badge(health.icon+" "+health.label, health.tone);
function roundedEnd(x, y, w, h, r) {
  r = Math.min(r, w / 2);
  return 'M'+x+','+y+'h'+(w-r)+'a'+r+','+r+' 0 0 1 '+r+','+r+'v'+(h-2*r)+'a'+r+','+r+' 0 0 1 -'+r+','+r+'h-'+(w-r)+'z';
}
function barChart(items, label) {
  if (!items.length) return '<p class="empty">No saved hours yet. Charts fill in after you Save hours in Timesheet.</p>';
  const W = 680, left = 230, right = 70, rowH = 30, H = items.length * rowH + 8;
  const max = Math.max(...items.map(item => item.value)) || 1;
  return '<svg class="chart" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+e(label)+'"><line class="c-axis" x1="'+left+'" x2="'+left+'" y1="0" y2="'+H+'"/>'+
    items.map((item,i) => {
      const y = 4 + i * rowH + 7, w = Math.max(2, (W - left - right) * item.value / max);
      return '<g><title>'+e(item.label+": "+hours(item.value))+'</title><text class="c-label" x="'+(left-10)+'" y="'+(y+12)+'" text-anchor="end">'+e(clip(item.label,34))+'</text>'+
        '<path d="'+roundedEnd(left,y,w,16,4)+'" fill="var(--series-1)"/><text class="c-value" x="'+(left+w+8)+'" y="'+(y+12)+'">'+e(hours(item.value))+'</text></g>';
    }).join("")+'</svg>';
}
function weeklyChart(ids) {
  const first = addDays(weekOf(today()), -77);
  const data = Array.from({length:12}, (_,i) => {
    const date = addDays(first, i * 7), record = state.weeks[date];
    const part = rows => sum(rows.filter(row => !ids || ids.has(row.taskId)).map(rowTotal));
    return {date, regular: record ? part(record.regular) : 0, ot: record ? part(record.ot) : 0};
  });
  const maxHours = Math.max(...data.map(item => item.regular + item.ot)) / 100;
  if (!maxHours) return '<p class="empty">No saved hours in the last 12 weeks.</p>';
  const step = maxHours <= 20 ? 5 : maxHours <= 60 ? 10 : maxHours <= 120 ? 20 : 40;
  const top = Math.ceil(maxHours / step) * step;
  const W = 680, H = 250, padL = 40, padR = 8, padT = 18, padB = 30, plotW = W - padL - padR, plotH = H - padT - padB, slot = plotW / 12, bw = slot * 0.62;
  const y = value => padT + plotH - plotH * value / top;
  let svg = '<svg class="chart" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Hours per week, last 12 weeks">';
  for (let tick = 0; tick <= top; tick += step) {
    svg += '<line class="'+(tick ? "c-grid" : "c-axis")+'" x1="'+padL+'" x2="'+(W-padR)+'" y1="'+y(tick)+'" y2="'+y(tick)+'"/><text class="c-tick" x="'+(padL-6)+'" y="'+(y(tick)+4)+'" text-anchor="end">'+tick+'</text>';
  }
  data.forEach((item,i) => {
    const x = padL + i * slot + (slot - bw) / 2, regH = plotH * item.regular / 100 / top, otH = plotH * item.ot / 100 / top;
    const base = y(0);
    svg += '<g><title>'+e("Week "+formatDate(item.date)+": "+hours(item.regular)+" regular, "+hours(item.ot)+" OT")+'</title>';
    if (item.regular) svg += item.ot ? '<rect x="'+x+'" y="'+(base-regH)+'" width="'+bw+'" height="'+regH+'" fill="var(--series-1)"/>' :
      '<path d="M'+x+','+base+'V'+(base-regH+Math.min(4,regH/2))+'a'+Math.min(4,regH/2)+','+Math.min(4,regH/2)+' 0 0 1 '+Math.min(4,regH/2)+',-'+Math.min(4,regH/2)+'h'+(bw-2*Math.min(4,regH/2))+'a'+Math.min(4,regH/2)+','+Math.min(4,regH/2)+' 0 0 1 '+Math.min(4,regH/2)+','+Math.min(4,regH/2)+'V'+base+'z" fill="var(--series-1)"/>';
    if (item.ot) {
      const r = Math.min(4, otH / 2), oy = base - regH - (item.regular ? 2 : 0) - otH;
      svg += '<path d="M'+x+','+(oy+otH)+'V'+(oy+r)+'a'+r+','+r+' 0 0 1 '+r+',-'+r+'h'+(bw-2*r)+'a'+r+','+r+' 0 0 1 '+r+','+r+'V'+(oy+otH)+'z" fill="var(--series-2)"/>';
    }
    const total = item.regular + item.ot;
    if (total) svg += '<text class="c-value small" x="'+(x+bw/2)+'" y="'+(base-regH-otH-(item.regular&&item.ot?2:0)-5)+'" text-anchor="middle">'+e((total/100).toLocaleString("en-US",{maximumFractionDigits:1}))+'</text>';
    svg += '<text class="c-tick" x="'+(x+bw/2)+'" y="'+(H-10)+'" text-anchor="middle">'+formatDate(item.date).slice(0,5)+'</text></g>';
  });
  return svg + '</svg>';
}
const STATUS_COLOR = {"Hoàn thành":"#0aac23", "Đang thực hiện":"#257de0", "Chờ duyệt":"#fbb315", "Chưa bắt đầu":"#8e8e93", "":"#c7c7cc"};
const STATUS_ICON = {"Hoàn thành":"✓", "Đang thực hiện":"●", "Chờ duyệt":"!", "Chưa bắt đầu":"–", "":"·"};
function pieChart(items, label, center, sub) {
  items = items.filter(item => item.value > 0);
  const total = sum(items.map(item => item.value));
  if (!total) return '<p class="empty">No data yet.</p>';
  const R = 78, r = 48, c = 90, point = (radius, angle) => [c + radius * Math.cos(angle), c + radius * Math.sin(angle)];
  let angle = -Math.PI / 2, paths = "";
  for (const item of items) {
    const fraction = item.value / total, tip = '<title>'+e(item.label+": "+item.text+" ("+Math.round(fraction * 100)+"%)")+'</title>';
    if (fraction > 0.9999) { paths += '<circle cx="'+c+'" cy="'+c+'" r="'+((R + r) / 2)+'" fill="none" stroke="'+item.color+'" stroke-width="'+(R - r)+'">'+tip+'</circle>'; continue; }
    const next = angle + fraction * 2 * Math.PI, large = fraction > 0.5 ? 1 : 0;
    const [x0,y0] = point(R, angle), [x1,y1] = point(R, next), [x2,y2] = point(r, next), [x3,y3] = point(r, angle);
    paths += '<path d="M'+x0+','+y0+' A'+R+','+R+' 0 '+large+' 1 '+x1+','+y1+' L'+x2+','+y2+' A'+r+','+r+' 0 '+large+' 0 '+x3+','+y3+' Z" fill="'+item.color+'" stroke="#fff" stroke-width="2">'+tip+'</path>';
    angle = next;
  }
  return '<div class="pie-wrap"><svg class="pie" viewBox="0 0 180 180" role="img" aria-label="'+e(label)+'">'+paths+
    '<text class="pie-total" x="90" y="92" text-anchor="middle">'+e(center)+'</text><text class="pie-sub" x="90" y="110" text-anchor="middle">'+e(sub)+'</text></svg>'+
    '<ul class="pie-legend">'+items.map(item => '<li><i style="background:'+item.color+'"></i>'+e((item.icon ? item.icon+" " : "")+item.label)+' <strong>'+e(item.text)+'</strong> <span class="muted">'+Math.round(item.value / total * 100)+'%</span></li>').join("")+'</ul></div>';
}
// First line of Summary: say loudly which projects and tasks are late.
function lateAlert(stats, late, soon = []) {
  const lateProjects = stats.filter(item => item.health.label === "Late").map(item => item.project);
  const soonProjects = [...new Map(soon.map(item => [item.project.id, item.project])).values()].filter(project => !lateProjects.includes(project));
  if (!lateProjects.length && !late.length && !soon.length) return '<div class="late-alert ok">✓ On schedule</div>';
  const list = items => items.map(item => item.project.code+" · "+item.task.name+" ("+item.plan.label+")").join(" | ");
  const chip = (project, tone) => button(project.code, "select-project", "late-chip "+tone, 'data-id="'+e(project.id)+'"');
  const lateBox = lateProjects.length || late.length ? '<span class="la-box late" title="'+e(list(late))+'">▲ '+(lateProjects.length ? lateProjects.length+' late project'+(lateProjects.length === 1 ? "" : "s")+' · ' : "")+late.length+' late task'+(late.length === 1 ? "" : "s")+lateProjects.slice(0, 3).map(project => chip(project, "late")).join("")+'</span>' : "";
  const soonBox = soon.length ? '<span class="la-box soon" title="'+e(list(soon))+'">⏰ '+(soonProjects.length ? soonProjects.length+' project'+(soonProjects.length === 1 ? "" : "s")+' · ' : "")+soon.length+' task'+(soon.length === 1 ? "" : "s")+' due within '+SOON_DAYS+' days'+soonProjects.slice(0, 3).map(project => chip(project, "soon")).join("")+'</span>' : "";
  return '<div class="late-alert" role="alert">'+lateBox+soonBox+'</div>';
}
// Tiền Outsource theo tháng ghi giờ: đã thu, chưa thu, và chưa thu của từng owner
function monthMoney(scope) {
  const months = new Map(), owners = new Set();
  for (const project of scope.filter(item => item.team === "Outsource").sort((a,b) => String(a.code).localeCompare(String(b.code), undefined, {numeric:true}))) {
    for (const task of project.tasks) {
      for (const entry of moneyEntries(task)) {
        const money = entry.cost;
        const key = entry.date.slice(0,7);
        const row = months.get(key) || {paid:0, unpaid:0, owner:{}, projects:new Set()};
        row.projects.add(project.name);
        if (taskPaid(project, task)) row.paid += money;
        else {
          const name = (task.owner || "").trim() || "No owner";
          row.unpaid += money; row.owner[name] = (row.owner[name] || 0) + money; owners.add(name);
        }
        months.set(key, row);
      }
    }
  }
  return {rows:[...months.entries()].sort(([a],[b]) => a.localeCompare(b)), owners:[...owners].sort()};
}
const drillMetric = (what, label, value) => '<button type="button" class="panel metric" style="font:inherit;color:inherit;text-align:left;cursor:pointer;width:100%" data-action="metric-detail" data-metric="'+what+'"><span>'+e(label)+'</span><strong>'+value+'</strong></button>';
// bấm vào ô số liệu ở Summary: liệt kê dự án đứng sau con số đó
// Outsource cost: đã thu / chưa thu, rồi từng dự án chia theo đợt
function costDetailDialog(scope, opener) {
  const index = scope.map(project => ({project, logs:projectStats(project).logs}));
  const amount = (logs, tasks) => sum(tasks.map(task => costOf(finalCents(loggedCents(logs,task),task),task)));
  let all = 0, unpaid = 0;
  const body = index.map(({project, logs}) => {
    const total = amount(logs, project.tasks);
    if (!total) return "";
    all += total; unpaid += unpaidCost(project, logs);
    const groups = [...new Set(project.tasks.map(task => task.group || ""))].sort((a,b) => a.localeCompare(b, undefined, {numeric:true}));
    return '<tr><td>'+button(project.code+" · "+project.name,"select-project","row-link",'data-id="'+e(project.id)+'"')+'</td><td></td><td class="total"><strong>'+money(total)+'</strong></td></tr>'+
      groups.map(group => {
        const list = project.tasks.filter(task => (task.group || "") === group), cost = amount(logs, list);
        const paid = list.every(task => taskPaid(project, task));
        return cost ? '<tr><td style="padding-left:28px">'+e(group)+'</td><td>'+badge(paid ? "Paid" : "Unpaid", paid ? "green" : "amber")+'</td><td class="total">'+money(cost)+'</td></tr>' : "";
      }).join("");
  }).join("");
  openDialog("Outsource cost · "+money(all), '<p><strong>Paid '+money(all-unpaid)+'</strong> · <strong>Not paid '+money(unpaid)+'</strong></p><div class="table-scroll"><table><tbody>'+body+'</tbody></table></div>', opener);
}
function metricDetail(what, opener) {
  const scope = summaryTeam ? state.projects.filter(project => (project.team || "GreenViet") === summaryTeam) : state.projects;
  const cost = (project, logs) => sum(project.tasks.map(task => costOf(finalCents(loggedCents(logs,task),task),task)));
  const due = (project, key) => project.tasks.filter(task => taskSchedule(task).key === key).length;
  const spec = {
    hours:["Hours logged", (p,s) => s.total, (p,s) => hours(s.total)],
    tasks:["Tasks done", (p,s) => s.count, (p,s) => s.done+" / "+s.count],
    late:["Late tasks", p => due(p,"late"), p => due(p,"late")],
    soon:["Due within "+SOON_DAYS+" days", p => due(p,"soon"), p => due(p,"soon")],
    cost:["Outsource cost", (p,s) => cost(p,s.logs), (p,s) => money(cost(p,s.logs))],
    unpaid:["Not paid yet", (p,s) => unpaidCost(p,s.logs), (p,s) => money(unpaidCost(p,s.logs))]
  }[what];
  if (!spec) return;
  if (what === "cost") { costDetailDialog(scope, opener); return; }
  const [title, amount, show] = spec;
  const list = scope.map(project => ({project, stats:projectStats(project)})).filter(item => amount(item.project, item.stats));
  openDialog(title+" · "+list.length+" project(s)", list.length ? '<div class="table-scroll"><table><tbody>'+
    list.map(({project, stats}) => '<tr><td>'+button(project.code+" · "+project.name,"select-project","row-link",'data-id="'+e(project.id)+'"')+'</td><td class="total">'+show(project, stats)+'</td></tr>').join("")+
    '</tbody></table></div>' : '<p class="muted">No project.</p>', opener);
}
// biểu đồ cột Outsource: theo ngày / tháng / năm, xem tiền hoặc giờ
let chartBy = "month", chartUnit = "money";
const byCode = (a, b) => String(a.code).localeCompare(String(b.code), undefined, {numeric:true});
function outsourceChart(scope) {
  const buckets = new Map();
  let paidAll = 0, unpaidAll = 0, hoursAll = 0;
  for (const project of scope.filter(item => item.team === "Outsource")) {
    for (const task of project.tasks) {
      const paid = taskPaid(project, task);
      for (const entry of moneyEntries(task)) {
        const cost = entry.cost;
        const key = entry.date.slice(0, chartBy === "day" ? 10 : chartBy === "month" ? 7 : 4);
        const bucket = buckets.get(key) || {paid:0, unpaid:0};
        bucket[paid ? "paid" : "unpaid"] += chartUnit === "money" ? cost : entry.value;
        buckets.set(key, bucket);
        if (paid) paidAll += cost; else unpaidAll += cost;
        hoursAll += entry.value;
      }
    }
  }
  if (!buckets.size) return "";
  const rows = [...buckets.entries()].sort(([a],[b]) => a.localeCompare(b));
  const max = Math.max(...rows.map(([,b]) => b.paid + b.unpaid)) || 1;
  const show = value => chartUnit === "money" ? money(value) : hours(value);
  const short = value => chartUnit === "money" ? (value / 1e6).toLocaleString("en-US", {maximumFractionDigits:1})+"M" : (value / 100).toLocaleString("en-US", {maximumFractionDigits:1})+"h";
  const label = key => !key ? "No date" : key.length === 10 ? key.slice(8)+"/"+key.slice(5,7) : key.length === 7 ? key.slice(5)+"/"+key.slice(0,4) : key;
  const pick = (action, current, list) => list.map(([value, text]) => button(text, action, current === value ? "primary" : "soft", 'data-value="'+value+'" aria-pressed="'+(current === value)+'"')).join("");
  const part = (value, color) => value ? '<span style="display:block;height:'+(value / max * 180)+'px;background:'+color+'"></span>' : "";
  return '<section class="panel summary-panel"><div class="section-head"><h2>Outsource total · '+money(paidAll+unpaidAll)+'</h2><div class="actions">'+
      pick("chart-by", chartBy, [["day","Day"],["month","Month"],["year","Year"]])+pick("chart-unit", chartUnit, [["money","Money"],["hours","Hours"]])+'</div></div>'+
    '<p class="muted"><span style="color:#2e9e5b">■</span> Paid '+money(paidAll)+' &nbsp; <span style="color:#e8a317">■</span> Not paid '+money(unpaidAll)+' &nbsp; · &nbsp; '+hours(hoursAll)+' logged</p>'+
    '<div style="overflow-x:auto"><div style="display:flex;align-items:flex-end;gap:10px;min-height:230px;padding-top:6px">'+
    rows.map(([key,b]) => '<div title="'+e(label(key)+" · Paid "+show(b.paid)+" · Not paid "+show(b.unpaid))+'" style="flex:1 0 '+(chartBy === "day" ? 40 : 64)+'px;max-width:120px;text-align:center">'+
      '<small style="display:block">'+short(b.paid+b.unpaid)+'</small><div style="border-radius:8px 8px 0 0;overflow:hidden">'+part(b.unpaid,"#e8a317")+part(b.paid,"#2e9e5b")+'</div>'+
      '<small class="muted" style="display:block;white-space:nowrap">'+label(key)+'</small></div>').join("")+
    '</div></div></section>';
}
function monthSection(scope) {
  const {rows} = monthMoney(scope), owners = [];
  if (!rows.length) return "";
  const cells = row => '<td class="total">'+money(row.paid)+'</td><td class="total">'+money(row.unpaid)+'</td>'+
    owners.map(name => '<td class="total">'+(row.owner[name] ? money(row.owner[name]) : "—")+'</td>').join("")+'<td class="total"><strong>'+money(row.paid+row.unpaid)+'</strong></td>';
  const all = {paid:sum(rows.map(([,row]) => row.paid)), unpaid:sum(rows.map(([,row]) => row.unpaid)),
    owner:Object.fromEntries(owners.map(name => [name, sum(rows.map(([,row]) => row.owner[name] || 0))]))};
  return '<section class="panel summary-panel"><div class="section-head"><h2>Outsource by month</h2></div>'+
    '<div class="table-scroll"><table><thead><tr><th>Month</th><th>Projects</th><th>Paid</th><th>Not paid</th>'+owners.map(name => '<th>Not paid · '+e(name)+'</th>').join("")+'<th>Total</th></tr></thead><tbody>'+
    rows.map(([key,row]) => '<tr><td>'+(key ? key.slice(5)+'/'+key.slice(0,4) : 'No date')+'</td><td>'+e([...row.projects].join(", "))+'</td>'+cells(row)+'</tr>').join("")+
    '<tr><td><strong>Total</strong></td><td></td>'+cells(all)+'</tr></tbody></table></div></section>';
}
function summaryHtml() {
  const scope = summaryTeam ? state.projects.filter(project => (project.team || "GreenViet") === summaryTeam) : state.projects;
  const ids = summaryTeam ? new Set(scope.flatMap(project => project.tasks.map(task => task.id))) : null;
  const stats = scope.map(project => ({project, ...projectStats(project), health:projectHealth(project)}));
  const allTasks = scope.flatMap(project => project.tasks.map(task => ({project, task, plan:taskSchedule(task)})));
  const late = allTasks.filter(item => item.plan.key === "late"), soon = allTasks.filter(item => item.plan.key === "soon");
  const totalHours = sum(stats.map(item => item.total));
  const byProject = stats.filter(item => item.total).sort((a,b) => byCode(a.project, b.project)).map(item => ({label:item.project.code+" · "+item.project.name, value:item.total}));
  const picked = summaryProject ? scope.filter(project => project.id === summaryProject) : scope;
  const taskHours = picked.flatMap(project => project.tasks.map(task => ({label:project.code+" · "+task.name,
    value:sum(workLog(new Set([task.id])).map(entry => entry.value))}))).filter(item => item.value).sort((a,b) => b.value - a.value);
  const shown = taskHours.slice(0,15);
  const attention = [...late.sort((a,b) => a.plan.days - b.plan.days), ...soon.sort((a,b) => a.plan.days - b.plan.days)];
  return '<header class="page-head"><div><h1>Summary</h1><p class="subtitle">Hours and schedule status for '+(summaryTeam ? summaryTeam+' projects' : 'all projects')+'. Only saved hours are counted.</p></div><div class="actions"><select id="summary-team" aria-label="Team">'+
      [...TEAMS.map(team => [team, teamLabel(team)]),["","All"]].map(([team,label]) => '<option value="'+team+'"'+(summaryTeam===team?" selected":"")+'>'+label+'</option>').join("")+'</select>'+exportMenu('',"summary-xlsx","summary-pdf")+'</div></header>'+
    lateAlert(stats, late, soon)+
    '<section class="panel summary-panel"><div class="section-head"><h2>Gantt chart</h2>'+button(summaryGantt ? "Hide chart" : "Show chart", "summary-gantt", "soft")+'</div>'+(summaryGantt ? ganttView(scope) : "")+'</section>'+
    '<div class="metrics '+(summaryTeam==="Outsource"?"five":"four")+'">'+drillMetric("hours","Hours logged",hours(totalHours))+drillMetric("tasks","Tasks done",sum(stats.map(item=>item.done))+" / "+sum(stats.map(item=>item.count)))+
    drillMetric("late","Late tasks",late.length)+drillMetric("soon","Due within "+SOON_DAYS+" days",soon.length)+(summaryTeam==="Outsource"?drillMetric("cost","Outsource cost",money(sum(stats.map(item => sum(item.project.tasks.map(task => costOf(finalCents(loggedCents(item.logs,task),task),task))))))):"")+'</div>'+
    outsourceChart(scope)+
    monthSection(scope)+
    calendarSection(scope)+
    '<section class="panel summary-panel"><div class="section-head"><h2>Schedule &amp; progress</h2></div>'+
    '<p class="muted rule">Late: a task past its due date and not Done. At risk: a task due within '+SOON_DAYS+' days and not Done. On track: due dates set and none late or close. Completed: every task is Done.</p>'+
    '<div class="table-scroll"><table><thead><tr><th>Project</th><th>Priority</th><th>Deadline</th><th>Status</th><th>Progress</th><th>Late</th><th>Hours</th></tr></thead><tbody>'+
    (stats.length ? stats.sort((a,b) => byCode(a.project, b.project)).map(item => '<tr><td>'+button(item.project.code+" · "+item.project.name,"select-project","row-link",'data-id="'+e(item.project.id)+'"')+'</td><td>'+(priorityBadge(item.project.priority)||"—")+'</td><td>'+(item.project.deadline?formatDate(item.project.deadline):"—")+'</td><td>'+
      healthBadge(item.health)+'</td><td>'+item.done+' / '+item.count+'<div class="progress"><span style="width:'+(item.count?item.done/item.count*100:0)+'%"></span></div></td><td>'+
      (item.late ? badge("▲ "+item.late,"red") : "—")+'</td><td class="total">'+hours(item.total)+'</td></tr>').join("") :
      '<tr><td colspan="7" class="empty">No projects yet.</td></tr>')+'</tbody></table></div>'+
    (attention.length ? '<h3 class="sub-h">Needs attention</h3><div class="table-scroll"><table><thead><tr><th>Task</th><th>Project</th><th>Owner</th><th>Due</th><th>Status</th></tr></thead><tbody>'+
      attention.map(item => '<tr><td>'+e(item.task.name)+'</td><td>'+e(item.project.code+" · "+item.project.name)+'</td><td>'+e(item.task.owner||"—")+'</td><td>'+formatDate(item.task.due)+'</td><td>'+
        badge(item.plan.icon+" "+item.plan.label,item.plan.tone)+'</td></tr>').join("")+'</tbody></table></div>' : '')+'</section>'+
    '<div class="chart-grid"><section class="panel summary-panel"><div class="section-head"><h2>Hours by project</h2></div>'+barChart(byProject,"Hours by project")+'</section>'+
    '<section class="panel summary-panel"><div class="section-head"><h2>Hours per week</h2><span class="legend"><i style="background:var(--series-1)"></i>Regular <i style="background:var(--series-2)"></i>OT</span></div>'+weeklyChart(ids)+'</section></div>'+
    '<div class="chart-grid"><section class="panel summary-panel"><div class="section-head"><h2>Tasks by status</h2></div>'+
      pieChart(["Hoàn thành","Đang thực hiện","Chờ duyệt","Chưa bắt đầu",""].map(key => { const count = allTasks.filter(item => (item.task.status || "") === key).length; return {label:statusLabel(key), icon:STATUS_ICON[key], value:count, text:String(count), color:STATUS_COLOR[key]}; }), "Tasks by status", String(allTasks.length), "tasks")+'</section>'+
    '<section class="panel summary-panel"><div class="section-head"><h2>Hours by team</h2></div>'+
      pieChart(TEAMS.map((team,i) => { const value = sum(stats.filter(item => (item.project.team || "GreenViet") === team).map(item => item.total)); return {label:teamLabel(team), value, text:hours(value), color:JOB_COLORS[i % JOB_COLORS.length]}; }), "Hours by job type", hours(totalHours), "logged")+'</section></div>'+
    '<section class="panel summary-panel"><div class="section-head"><h2>Hours by task</h2><select id="summary-project" aria-label="Filter by project"><option value="">All projects</option>'+
    scope.map(project => '<option value="'+e(project.id)+'"'+(summaryProject===project.id?" selected":"")+'>'+e(project.code+" · "+project.name)+'</option>').join("")+'</select></div>'+
    barChart(shown,"Hours by task")+(taskHours.length>shown.length?'<p class="muted rule">Showing the top '+shown.length+' of '+taskHours.length+' tasks.</p>':"")+'</section>';
}

// ---------- Export (Excel / PDF) ----------
const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(bytes) { let c = 0xFFFFFFFF; for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zipStore(files, type) {
  const enc = new TextEncoder(), parts = [], central = [];
  const u16 = n => [n & 255, (n >> 8) & 255], u32 = n => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  let offset = 0;
  for (const file of files) {
    const name = enc.encode(file.name), data = enc.encode(file.text), crc = crc32(data);
    const local = new Uint8Array([0x50,0x4b,3,4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0)]);
    parts.push(local, name, data);
    central.push({name, crc, size:data.length, offset});
    offset += local.length + name.length + data.length;
  }
  const start = offset;
  for (const c of central) {
    const head = new Uint8Array([0x50,0x4b,1,2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c.crc), ...u32(c.size), ...u32(c.size), ...u16(c.name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(c.offset)]);
    parts.push(head, c.name);
    offset += head.length + c.name.length;
  }
  parts.push(new Uint8Array([0x50,0x4b,5,6, ...u16(0), ...u16(0), ...u16(central.length), ...u16(central.length), ...u32(offset - start), ...u32(start), ...u16(0)]));
  return new Blob(parts, {type:type});
}
const xmlText = value => String(value).replace(/[&<>"]/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"})[char]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const colName = index => String.fromCharCode(65 + index);
function sheetXml(sheet) {
  const cells = sheet.rows.map((row, r) => '<row r="'+(r+1)+'">'+row.map((cell, c) => {
    if (cell === "" || cell === undefined || cell === null) return "";
    const ref = colName(c) + (r + 1), meta = typeof cell === "object" ? cell : {v:cell};
    const style = meta.s ? ' s="'+meta.s+'"' : "";
    if (meta.f) return '<c r="'+ref+'"'+style+'><f>'+xmlText(meta.f)+'</f><v>'+meta.v+'</v></c>';
    if (typeof meta.v === "number") return '<c r="'+ref+'"'+style+'><v>'+meta.v+'</v></c>';
    return '<c r="'+ref+'"'+style+' t="inlineStr"><is><t xml:space="preserve">'+xmlText(meta.v)+'</t></is></c>';
  }).join("")+'</row>').join("");
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>'+
    sheet.widths.map((width, i) => '<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+width+'" customWidth="1"/>').join("")+'</cols><sheetData>'+cells+'</sheetData></worksheet>';
}
function buildXlsx(sheets) {
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const ns = 'http://schemas.openxmlformats.org/', pkg = ns+'package/2006/relationships', rel = ns+'officeDocument/2006/relationships';
  const files = [
    {name:"[Content_Types].xml", text:head+'<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+
      sheets.map((_, i) => '<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join("")+'</Types>'},
    {name:"_rels/.rels", text:head+'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>'},
    {name:"xl/workbook.xml", text:head+'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="'+rel+'"><sheets>'+
      sheets.map((sheet, i) => '<sheet name="'+xmlText(sheet.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join("")+'</sheets></workbook>'},
    {name:"xl/_rels/workbook.xml.rels", text:head+'<Relationships xmlns="'+pkg+'">'+sheets.map((_, i) => '<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join("")+
      '<Relationship Id="rId'+(sheets.length+1)+'" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>'},
    {name:"xl/styles.xml", text:head+'<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Aptos"/></font><font><b/><sz val="11"/><name val="Aptos"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="2" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'},
    ...sheets.map((sheet, i) => ({name:"xl/worksheets/sheet"+(i+1)+".xml", text:sheetXml(sheet)}))
  ];
  return zipStore(files, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
}
function exportRows(project, tasks) {
  const logs = workLog(new Set(tasks.map(task => task.id)));
  return {logs, rows: tasks.map(task => {
    const logged = loggedCents(logs, task);
    const final = finalCents(logged, task);
    return {task, logged, multiplier:taskMultiplier(task), final, price:taskPrice(task), cost:costOf(final, task)};
  })};
}
function workbookFor(project, tasks) {
  const {logs, rows} = exportRows(project, tasks);
  const B = text => ({v:text, s:1}), first = 7, last = first + rows.length - 1;
  const summary = [
    [B("Project"), project.code + " · " + project.name], [B("Service"), typeLabel(project.type)], [B("Job type"), project.team || ""],
    [B("Exported"), formatDate(today())], [],
    ["Task","Owner","Due","Status","Hours logged","Multiplier","Final hours","Price / h (VND)","Cost (VND)"].map(B),
    ...rows.map((item, i) => [item.task.name, item.task.owner || "", item.task.due ? formatDate(item.task.due) : "", statusLabel(item.task.status),
      {v:item.logged/100, s:2}, item.task.charge != null ? "" : {v:item.multiplier, s:2}, item.task.charge != null ? {v:item.final/100, s:2} : {f:"E"+(first+i)+"*F"+(first+i), v:item.final/100, s:2}, {v:item.price, s:0}, {f:"G"+(first+i)+"*H"+(first+i), v:item.cost, s:2}]),
    ...(rows.length ? [[B("Total"),"","","", {f:"SUM(E"+first+":E"+last+")", v:sum(rows.map(item=>item.logged))/100, s:3}, "", {f:"SUM(G"+first+":G"+last+")", v:sum(rows.map(item=>item.final))/100, s:3}, "", {f:"SUM(I"+first+":I"+last+")", v:sum(rows.map(item=>item.cost)), s:3}]] : [])
  ];
  const log = [["Date","Task","Type","Hours","Note"].map(B), ...[...logs].reverse().map(entry => [formatDate(entry.date), entry.task.name, entry.kind === "ot" ? "OT" : "Regular", {v:entry.value/100, s:2}, entry.note ? {v:entry.note, s:4} : ""])];
  return buildXlsx([
    {name:"Summary", widths:[34,18,12,16,14,12,14,16,16], rows:summary},
    groupSheet([{...project, tasks}], true),
    {name:"Hours log", widths:[12,34,10,10,50], rows:log}
  ]);
}
// List of projects to Excel or PDF (Summary and List Project). Cost and payment columns only when withCost.
function exportProjectList(projects, format, withCost, label) {
  const items = projects.map(p => {
    const s = projectStats(p);
    let final = 0, cost = 0;
    for (const task of p.tasks) { const f = finalCents(loggedCents(s.logs, task), task); final += f; cost += costOf(f, task); }
    return {p, s, final, cost};
  });
  if (!items.length) { notify("No project to export.", true); return false; }
  const stamp = today(), name = "projects-" + safeName(label || "all") + "-" + stamp, paidText = p => paidLabel(p);
  if (format === "xlsx") {
    const B = text => ({v:text, s:1}), first = 5, last = first + items.length - 1;
    const rows = [[B("Projects"), label || "All"], [B("Exported"), formatDate(stamp)], [],
      ["Code","Project","Service","Team","Tasks done","Hours logged","Final hours"].concat(withCost ? ["Cost (VND)","Payment","Paid on"] : []).map(B),
      ...items.map(({p, s, final, cost}) => [p.code, p.name, typeLabel(p.type)+(p.rating?" · "+p.rating:""), p.team || "GreenViet", s.done+" / "+s.count, {v:s.total/100, s:2}, {v:final/100, s:2}].concat(withCost ? [{v:cost, s:0}, paidText(p), p.paidDate ? formatDate(p.paidDate) : ""] : [])),
      [B("Total"),"","","","", {f:"SUM(F"+first+":F"+last+")", v:sum(items.map(i=>i.s.total))/100, s:3}, {f:"SUM(G"+first+":G"+last+")", v:sum(items.map(i=>i.final))/100, s:3}].concat(withCost ? [{f:"SUM(H"+first+":H"+last+")", v:sum(items.map(i=>i.cost)), s:3}] : [])];
    download(buildXlsx([{name:"Projects", widths:[10,36,18,14,12,14,14,18,12,12], rows}, groupSheet(projects, withCost)]), name + ".xlsx");
    return true;
  }
  let box = document.getElementById("print-report");
  if (!box) { box = document.createElement("div"); box.id = "print-report"; document.body.append(box); }
  box.innerHTML = '<h1>Projects'+(label ? " · "+e(label) : "")+'</h1><p class="muted">Exported '+formatDate(stamp)+'</p><table><thead><tr><th>Code</th><th>Project</th><th>Service</th><th>Tasks done</th><th>Hours</th><th>Final hours</th>'+(withCost ? "<th>Cost</th><th>Payment</th>" : "")+'</tr></thead><tbody>'+
    items.map(({p, s, final, cost}) => '<tr><td>'+e(p.code)+'</td><td>'+e(p.name)+'</td><td>'+e(typeLabel(p.type)+(p.rating?" · "+p.rating:""))+'</td><td class="num">'+s.done+' / '+s.count+'</td><td class="num">'+hours(s.total)+'</td><td class="num">'+hours(final)+'</td>'+(withCost ? '<td class="num"><strong>'+money(cost)+'</strong></td><td>'+paidText(p)+(p.paid === "paid" && p.paidDate ? " "+formatDate(p.paidDate) : "")+'</td>' : "")+'</tr>'+
      groupTotals(p).filter(g => g.group !== "No group").map(g => '<tr class="muted"><td></td><td colspan="2">&nbsp;&nbsp;↳ '+e(g.group)+'</td><td class="num">'+g.done+' / '+g.count+'</td><td class="num">'+hours(g.logged)+'</td><td class="num">'+hours(g.final)+'</td>'+(withCost ? '<td class="num">'+money(g.cost)+'</td><td>'+(g.unpaid ? "Unpaid "+money(g.unpaid) : "Paid")+'</td>' : "")+'</tr>').join("")).join("")+
    '<tr class="sum"><td colspan="4">Total</td><td class="num">'+hours(sum(items.map(i=>i.s.total)))+'</td><td class="num">'+hours(sum(items.map(i=>i.final)))+'</td>'+(withCost ? '<td class="num">'+money(sum(items.map(i=>i.cost)))+'</td><td>Unpaid '+money(sum(items.map(i=>unpaidCost(i.p,i.s.logs))))+'</td>' : "")+'</tr></tbody></table>';
  document.body.classList.add("printing");
  const done = () => { document.body.classList.remove("printing"); box.innerHTML = ""; window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  notify("In the print window, choose Save as PDF.");
  window.print();
  return true;
}
// Số liệu theo group (Rev01, Design, Construction…) của một dự án, dùng cho mọi file xuất
function groupTotals(project, tasks = project.tasks) {
  const logs = projectStats(project).logs, groups = new Map();
  for (const task of tasks) {
    const key = task.group || "No group", logged = loggedCents(logs, task), final = finalCents(logged, task), cost = costOf(final, task);
    const g = groups.get(key) || {group:key, count:0, done:0, logged:0, final:0, cost:0, unpaid:0};
    g.count++; if (task.status === "Hoàn thành") g.done++;
    g.logged += logged; g.final += final; g.cost += cost; if (!taskPaid(project, task)) g.unpaid += cost;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a,b) => a.group.localeCompare(b.group, undefined, {numeric:true}));
}
function groupSheet(projects, withCost) {
  const head = ["Code","Project","Group","Tasks done","Hours logged","Final hours"].concat(withCost ? ["Cost (VND)","Paid (VND)","Not paid (VND)"] : []);
  const rows = projects.flatMap(p => groupTotals(p).map(g => [p.code, p.name, g.group, g.done+" / "+g.count, {v:g.logged/100, s:2}, {v:g.final/100, s:2}]
    .concat(withCost ? [{v:g.cost, s:0}, {v:g.cost-g.unpaid, s:0}, {v:g.unpaid, s:0}] : [])));
  return {name:"By group", widths:[10,36,22,12,14,14,16,16,16], rows:[head.map(text => ({v:text, s:1})), ...rows]};
}
// Xuất theo owner: bảng tổng, rồi mỗi owner một sheet (Excel) hoặc một trang (PDF)
function exportByOwner(projects, format, withCost, label) {
  const owners = new Map();
  for (const p of projects) {
    const logs = projectStats(p).logs;
    for (const task of p.tasks) {
      const final = finalCents(loggedCents(logs, task), task), cost = costOf(final, task);
      if (!final && !cost) continue;
      const name = (task.owner || "").trim() || "No owner";
      if (!owners.has(name)) owners.set(name, []);
      owners.get(name).push({p, task, final, cost, paid:taskPaid(p, task)});
    }
  }
  if (!owners.size) { notify("No task with hours or cost to export.", true); return false; }
  const groups = [...owners].sort(([a],[b]) => a.localeCompare(b)).map(([owner, items]) => ({owner, items,
    final:sum(items.map(i => i.final)), cost:sum(items.map(i => i.cost)), unpaid:sum(items.filter(i => !i.paid).map(i => i.cost))}));
  // trong mỗi owner: gom theo dự án + group, mỗi cụm một dòng cộng
  for (const g of groups) {
    const map = new Map();
    for (const i of g.items) {
      const key = i.p.id + "|" + (i.task.group || "");
      const part = map.get(key) || {p:i.p, group:i.task.group || "No group", items:[], final:0, cost:0, unpaid:0};
      part.items.push(i); part.final += i.final; part.cost += i.cost; if (!i.paid) part.unpaid += i.cost;
      map.set(key, part);
    }
    g.parts = [...map.values()].sort((a,b) => a.p.code.localeCompare(b.p.code, undefined, {numeric:true}) || a.group.localeCompare(b.group, undefined, {numeric:true}));
  }
  const stamp = today(), name = "by-owner-" + safeName(label || "all") + "-" + stamp;
  const head = ["Code","Project","Group","Task","Final hours"].concat(withCost ? ["Price / h (VND)","Cost (VND)","Payment"] : []);
  if (format === "xlsx") {
    const B = text => ({v:text, s:1}), used = new Set(["summary"]);
    const sheetName = owner => {
      const base = owner.replace(/[\[\]:*?\/\\]/g, " ").slice(0, 28).trim() || "Owner";
      let next = base, n = 2;
      while (used.has(next.toLowerCase())) next = base + " " + n++;
      used.add(next.toLowerCase());
      return next;
    };
    const summary = [[B("By owner"), label || "All"], [B("Exported"), formatDate(stamp)], [],
      ["Owner","Final hours"].concat(withCost ? ["Cost (VND)","Paid (VND)","Not paid (VND)"] : []).map(B),
      ...groups.map(g => [g.owner, {v:g.final/100, s:2}].concat(withCost ? [{v:g.cost, s:0}, {v:g.cost-g.unpaid, s:0}, {v:g.unpaid, s:0}] : [])),
      [B("Total"), {v:sum(groups.map(g => g.final))/100, s:3}].concat(withCost ? [{v:sum(groups.map(g => g.cost)), s:3}, {v:sum(groups.map(g => g.cost-g.unpaid)), s:3}, {v:sum(groups.map(g => g.unpaid)), s:3}] : [])];
    const sheets = groups.map(g => ({name:sheetName(g.owner), widths:[10,30,12,30,12,16,16,10], rows:[[B("Owner"), g.owner], [B("Exported"), formatDate(stamp)], [], head.map(B),
      ...g.parts.flatMap(part => [...part.items.map(i => [i.p.code, i.p.name, part.group, i.task.name, {v:i.final/100, s:2}].concat(withCost ? [{v:taskPrice(i.task), s:0}, {v:i.cost, s:0}, i.paid ? "Paid" : "Unpaid"] : [])),
        [B("Subtotal"), B(part.p.code), B(part.group), "", {v:part.final/100, s:3}].concat(withCost ? ["", {v:part.cost, s:3}, part.unpaid ? "Unpaid " + money(part.unpaid) : "Paid"] : [])]),
      [B("Total"),"","","", {v:g.final/100, s:3}].concat(withCost ? ["", {v:g.cost, s:3}, "Unpaid " + money(g.unpaid)] : [])]}));
    download(buildXlsx([{name:"Summary", widths:[24,14,16,16,16], rows:summary}, ...sheets]), name + ".xlsx");
    return true;
  }
  printHtml(groups.map((g, n) => '<section'+(n ? ' style="break-before:page"' : "")+'><h1>'+e(g.owner)+'</h1><p class="muted">'+e(label || "All")+' · Exported '+formatDate(stamp)+'</p><table><thead><tr>'+head.map(h => '<th>'+h+'</th>').join("")+'</tr></thead><tbody>'+
    g.parts.map(part => part.items.map(i => '<tr><td>'+e(i.p.code)+'</td><td>'+e(i.p.name)+'</td><td>'+e(part.group)+'</td><td>'+e(i.task.name)+'</td><td class="num">'+hours(i.final)+'</td>'+(withCost ? '<td class="num">'+money(taskPrice(i.task))+'</td><td class="num">'+money(i.cost)+'</td><td>'+(i.paid ? "Paid" : "Unpaid")+'</td>' : "")+'</tr>').join("")+
      '<tr class="sum"><td colspan="4">Subtotal · '+e(part.p.code+" · "+part.group)+'</td><td class="num">'+hours(part.final)+'</td>'+(withCost ? '<td></td><td class="num">'+money(part.cost)+'</td><td>'+(part.unpaid ? "Unpaid "+money(part.unpaid) : "Paid")+'</td>' : "")+'</tr>').join("")+
    '<tr class="sum"><td colspan="4">Total</td><td class="num">'+hours(g.final)+'</td>'+(withCost ? '<td></td><td class="num">'+money(g.cost)+'</td><td>Unpaid '+money(g.unpaid)+'</td>' : "")+'</tr></tbody></table></section>').join(""));
  return true;
}
// Print a block of HTML through the browser's "Save as PDF".
function printHtml(html) {
  let box = document.getElementById("print-report");
  if (!box) { box = document.createElement("div"); box.id = "print-report"; document.body.append(box); }
  box.innerHTML = html;
  document.body.classList.add("printing");
  const done = () => { document.body.classList.remove("printing"); box.innerHTML = ""; window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  notify("In the print window, choose Save as PDF.");
  window.print();
}
// The Summary page as Excel or PDF: what the page shows (hours, schedule status, tasks that need attention). No prices.
// Print the page that is on screen (light colours, no menus) so the PDF matches what the user sees.
function printLive() {
  const root = document.documentElement, theme = root.dataset.theme;
  root.dataset.theme = "light";
  document.body.classList.add("print-live");
  const done = () => { document.body.classList.remove("print-live"); root.dataset.theme = theme; window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  notify("In the print window, choose Save as PDF.");
  setTimeout(() => window.print(), 150);
}
function exportSummary(format) {
  const scope = summaryScope(), label = ({"":"All", Personal:"Private"})[summaryTeam] ?? summaryTeam, stamp = today();
  const stats = scope.map(project => ({project, health:projectHealth(project), ...projectStats(project)}));
  const tasks = scope.flatMap(project => project.tasks.map(task => ({project, task, plan:taskSchedule(task)})));
  const attention = tasks.filter(item => ["late","soon"].includes(item.plan.key)).sort((a,b) => a.plan.days - b.plan.days);
  const late = tasks.filter(item => item.plan.key === "late").length, soon = tasks.filter(item => item.plan.key === "soon").length;
  const totalHours = sum(stats.map(item => item.total)), done = sum(stats.map(item => item.done)), count = sum(stats.map(item => item.count));
  const byStatus = [["Hoàn thành"],["Đang thực hiện"],["Chờ duyệt"],["Chưa bắt đầu"],[""]].map(([key]) => [statusLabel(key), tasks.filter(item => (item.task.status || "") === key).length]);
  const projectRows = stats.sort((a,b) => a.health.rank - b.health.rank).map(item => [item.project.code + " · " + item.project.name, item.project.priority || "—", item.project.deadline ? formatDate(item.project.deadline) : "—", item.health.label, item.done + " / " + item.count, item.late, item.total]);
  const attentionRows = attention.map(item => [item.task.name, item.project.code + " · " + item.project.name, item.task.owner || "—", formatDate(item.task.due), item.plan.label]);
  const name = "summary-" + safeName(label) + "-" + stamp;
  if (format === "xlsx") {
    const B = text => ({v:text, s:1});
    const rows = [[B("Summary"), label], [B("Exported"), formatDate(stamp)], [],
      [B("Hours logged"), {v:totalHours/100, s:2}], [B("Tasks done"), done + " / " + count], [B("Late tasks"), late], [B("Due within " + SOON_DAYS + " days"), soon], [],
      ["Project","Priority","Deadline","Status","Tasks done","Late tasks","Hours"].map(B),
      ...projectRows.map(row => [...row.slice(0,6), {v:row[6]/100, s:2}]), [],
      ["Needs attention: task","Project","Owner","Due","Status"].map(B), ...attentionRows, [],
      ["Tasks by status","Tasks"].map(B), ...byStatus, [],
      ["Hours by job type","Hours"].map(B), ...TEAMS.map(team => [teamLabel(team), {v:sum(stats.filter(item => (item.project.team || "GreenViet") === team).map(item => item.total))/100, s:2}]), [],
      ["Gantt: project","Task","Start","Due","Done %"].map(B), ...tasks.filter(item => item.task.start || item.task.due).map(item => [item.project.code + " · " + item.project.name, item.task.name, item.task.start ? formatDate(item.task.start) : "", item.task.due ? formatDate(item.task.due) : "", taskProgress(item.task)])];
    download(buildXlsx([{name:"Summary", widths:[40,30,14,14,12,12,12], rows}]), name + ".xlsx");
    return true;
  }
  printLive();   // PDF = the page exactly as shown: Gantt chart, numbers, calendar, charts, schedule table
  return true;
}
// The Timesheet page: every saved hour, newest first.
function exportHoursLog(format) {
  const logs = [...workLog(new Set(state.projects.flatMap(project => project.tasks.map(task => task.id))))].reverse();
  if (!logs.length) { notify("No hours logged yet.", true); return false; }
  const projectOf = task => state.projects.find(project => project.tasks.includes(task)), stamp = today();
  const line = entry => [formatDate(entry.date), projectOf(entry.task)?.code ?? "", entry.task.name, entry.kind === "ot" ? "OT" : "Regular", entry.value, entry.note || ""];
  if (format === "xlsx") {
    const B = text => ({v:text, s:1});
    download(buildXlsx([{name:"Hours log", widths:[12,12,34,10,10,50], rows:[["Date","Project","Task","Type","Hours","Note"].map(B), ...logs.map(entry => { const row = line(entry); return [row[0], row[1], row[2], row[3], {v:row[4]/100, s:2}, row[5]]; })]}]), "hours-log-" + stamp + ".xlsx");
    return true;
  }
  printHtml('<h1>Hours log</h1><p class="muted">Exported ' + formatDate(stamp) + '</p><table><thead><tr><th>Date</th><th>Project</th><th>Task</th><th>Type</th><th>Hours</th><th>Note</th></tr></thead><tbody>' +
    logs.map(entry => { const row = line(entry); return '<tr><td>' + e(row[0]) + '</td><td>' + e(row[1]) + '</td><td>' + e(row[2]) + '</td><td>' + row[3] + '</td><td class="num">' + hours(row[4]) + '</td><td class="note-cell">' + e(row[5] || "—") + '</td></tr>'; }).join("") + '</tbody></table>');
  return true;
}
const summaryScope = () => summaryTeam ? state.projects.filter(project => (project.team || "GreenViet") === summaryTeam) : state.projects;
// Hỏi nơi lưu (Chrome/Edge); trình duyệt không hỗ trợ thì tải về thư mục Downloads
async function download(blob, name) {
  if (window.showSaveFilePicker) try {
    const handle = await window.showSaveFilePicker({suggestedName:name});
    const writer = await handle.createWritable();
    await writer.write(blob); await writer.close();
    notify("Saved: " + handle.name);
    return;
  } catch (error) {
    if (error.name === "AbortError") return;          // bấm Cancel
    if (error.name !== "SecurityError" && error.name !== "NotAllowedError") { notify("Could not save the file: " + error.message, true); return; }
  }
  const url = URL.createObjectURL(blob), link = document.createElement("a");
  link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify("File saved to your Downloads folder.");
}
const safeName = text => text.replace(/[^\w\-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "export";
function exportExcel(project, tasks, scope) {
  const label = scope === "task" && tasks[0] ? tasks[0].name : "all-tasks";
  download(workbookFor(project, tasks), "greenviet-" + safeName(project.code) + "-" + safeName(label) + "-" + today() + ".xlsx");
}
function reportHtml(project, tasks) {
  const {logs, rows} = exportRows(project, tasks);
  return '<h1>'+e(project.code+" · "+project.name)+'</h1><p class="muted">'+e([typeLabel(project.type), project.team].filter(Boolean).join(" · "))+' · Exported '+formatDate(today())+'</p>'+
    '<table><thead><tr><th>Task</th><th>Owner</th><th>Due</th><th>Status</th><th>Hours</th><th>Multiplier</th><th>Final hours</th><th>Price / h</th><th>Cost</th></tr></thead><tbody>'+
    rows.map(item => '<tr><td>'+e(item.task.name)+'</td><td>'+e(item.task.owner||"—")+'</td><td>'+(item.task.due?formatDate(item.task.due):"—")+'</td><td>'+e(statusLabel(item.task.status))+
      '</td><td class="num">'+hours(item.logged)+'</td><td class="num">'+mult(item.multiplier)+'</td><td class="num"><strong>'+hours(item.final)+'</strong></td><td class="num">'+(item.price?money(item.price):"—")+'</td><td class="num"><strong>'+(item.price?money(item.cost):"—")+'</strong></td></tr>').join("")+
    (rows.length ? '<tr class="sum"><td colspan="4">Total</td><td class="num">'+hours(sum(rows.map(item=>item.logged)))+'</td><td></td><td class="num">'+hours(sum(rows.map(item=>item.final)))+'</td><td></td><td class="num">'+money(sum(rows.map(item=>item.cost)))+'</td></tr>' : '')+'</tbody></table>'+
    '<h2>Hours log</h2><table><thead><tr><th>Date</th><th>Task</th><th>Type</th><th>Hours</th><th>Note</th></tr></thead><tbody>'+
    (logs.length ? [...logs].reverse().map(entry => '<tr><td>'+formatDate(entry.date)+'</td><td>'+e(entry.task.name)+'</td><td>'+(entry.kind==="ot"?"OT":"Regular")+'</td><td class="num">'+hours(entry.value)+'</td><td class="note-cell">'+e(entry.note||"—")+'</td></tr>').join("") :
      '<tr><td colspan="5">No hours logged.</td></tr>')+'</tbody></table>';
}
function printReport(project, tasks) {
  let box = document.getElementById("print-report");
  if (!box) { box = document.createElement("div"); box.id = "print-report"; document.body.append(box); }
  box.innerHTML = reportHtml(project, tasks);
  document.body.classList.add("printing");
  const done = () => { document.body.classList.remove("printing"); box.innerHTML = ""; window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  notify("In the print window, choose Save as PDF.");
  window.print();
}

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

// ---------- Import (xlsx / csv / txt / docx) ----------
async function unzip(buffer) {
  const view = new DataView(buffer), bytes = new Uint8Array(buffer), files = {};
  let end = -1;
  for (let i = bytes.length - 22; i >= 0; i--) if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error("This is not a valid Excel or Word file.");
  let offset = view.getUint32(end + 16, true);
  for (let n = 0, count = view.getUint16(end + 10, true); n < count && view.getUint32(offset, true) === 0x02014b50; n++) {
    const nameLength = view.getUint16(offset + 28, true), extra = view.getUint16(offset + 30, true), comment = view.getUint16(offset + 32, true);
    files[new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLength))] = {method:view.getUint16(offset + 10, true), size:view.getUint32(offset + 20, true), header:view.getUint32(offset + 42, true)};
    offset += 46 + nameLength + extra + comment;
  }
  return {names:Object.keys(files), async read(name) {
    const file = files[name];
    if (!file) return null;
    const start = file.header + 30 + view.getUint16(file.header + 26, true) + view.getUint16(file.header + 28, true), data = bytes.subarray(start, start + file.size);
    if (file.method === 0) return new TextDecoder().decode(data);
    if (file.method !== 8) throw new Error("Unsupported compression in this file.");
    if (typeof DecompressionStream === "undefined") throw new Error("This browser cannot open Office files. Use Chrome or Edge, or save the list as CSV.");
    return new TextDecoder().decode(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
  }};
}
const parseXml = text => new DOMParser().parseFromString(text, "application/xml");
const byName = (root, name) => [...root.getElementsByTagName("*")].filter(node => node.localName === name);
async function xlsxSheets(buffer) {
  const zip = await unzip(buffer);
  const shared = zip.names.includes("xl/sharedStrings.xml") ? byName(parseXml(await zip.read("xl/sharedStrings.xml")), "si").map(si => byName(si, "t").map(t => t.textContent).join("")) : [];
  const sheetFiles = zip.names.filter(name => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).sort((a,b) => parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0]));
  const sheets = [];
  for (const name of sheetFiles) {
    const rows = [];
    for (const row of byName(parseXml(await zip.read(name)), "row")) {
      const cells = [];
      for (const cell of byName(row, "c")) {
        const ref = (cell.getAttribute("r") || "").match(/^([A-Z]+)/); if (!ref) continue;
        let column = 0; for (const letter of ref[1]) column = column * 26 + letter.charCodeAt(0) - 64;
        const kind = cell.getAttribute("t"), value = byName(cell, "v")[0]?.textContent ?? "";
        cells[column - 1] = kind === "s" ? (shared[Number(value)] ?? "") : kind === "inlineStr" ? byName(cell, "t").map(t => t.textContent).join("") : value;
      }
      rows.push(Array.from(cells, cell => cell ?? ""));
    }
    sheets.push({name, rows});
  }
  return sheets;
}
async function docxTables(buffer) {
  const zip = await unzip(buffer), xml = await zip.read("word/document.xml");
  if (!xml) throw new Error("No document text found in this Word file.");
  const doc = parseXml(xml), paragraph = node => [...node.getElementsByTagName("*")].map(item => item.localName === "t" ? item.textContent : item.localName === "tab" ? "\t" : "").join("");
  const sheets = byName(doc, "tbl").map((table, i) => ({name:"table "+(i+1), rows:byName(table, "tr").map(row => byName(row, "tc").map(cell => byName(cell, "p").map(paragraph).join(" ").trim()))}));
  const lines = byName(doc, "p").filter(node => !byName(node, "tbl").length).map(paragraph).filter(line => line.trim());
  if (lines.length) sheets.push({name:"text", rows:delimited(lines.join("\n"))});
  return sheets;
}
function delimited(text) {
  const first = text.split(/\r?\n/).find(line => line.trim()) ?? "";
  const delimiter = ["\t",";","|",","].map(char => [char, first.split(char).length]).sort((a,b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) { if (char === '"' && text[i+1] === '"') { field += '"'; i++; } else if (char === '"') quoted = false; else field += char; }
    else if (char === '"') quoted = true;
    else if (char === delimiter) { row.push(field); field = ""; }
    else if (char === "\n" || char === "\r") { if (char === "\r" && text[i+1] === "\n") i++; row.push(field); field = ""; if (row.some(cell => cell.trim())) rows.push(row); row = []; }
    else field += char;
  }
  row.push(field); if (row.some(cell => cell.trim())) rows.push(row);
  return rows;
}
const headerKey = text => normalized(String(text ?? "")).replace(/[^a-z0-9]+/g, " ").trim();
const HEADERS = {
  project:["project","project name","du an","ten du an"], task:["task","task name","hang muc","cong viec"], combined:["project task"],
  status:["status","trang thai"], team:["category","team"], type:["project type","type","service","dich vu","loai"], code:["code","project code","ma","ma du an"],
  owner:["owner","assignee","phu trach"], due:["due","due date","deadline","han","han xu ly"], start:["start","start date","bat dau","ngay bat dau"], multiplier:["multiplier","he so","he so nhan"]
};
function mapImportType(text) {
  const key = headerKey(text);
  if (/\bbd\s*c\b|\bbdc\b/.test(key)) return "LEED BD+C";
  if (/\bo\s*m\b|\bom\b/.test(key)) return "LEED O+M";
  if (/\bedge\b/.test(key)) return "EDGE";
  return "Khác";
}
function mapImportStatus(text) {
  const key = headerKey(text);
  if (!key || /not started|chua bat dau/.test(key)) return "";
  if (/done|complet|hoan thanh/.test(key)) return "Hoàn thành";
  if (/progress|dang thuc hien|doing/.test(key)) return "Đang thực hiện";
  if (/pending|review|cho duyet/.test(key)) return "Chờ duyệt";
  return null;
}
function importDate(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  if (validDate(text)) return text;
  const dmy = text.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
  if (dmy) { const date = dmy[3]+"-"+dmy[2].padStart(2,"0")+"-"+dmy[1].padStart(2,"0"); return validDate(date) ? date : null; }
  if (/^\d{5}$/.test(text)) { const date = new Date(Date.UTC(1899, 11, 30) + Number(text) * 86400000); return date.getUTCFullYear()+"-"+String(date.getUTCMonth()+1).padStart(2,"0")+"-"+String(date.getUTCDate()).padStart(2,"0"); }
  return null;
}
function parseImportRows(sheets) {
  for (const sheet of sheets) {
    for (let h = 0; h < Math.min(10, sheet.rows.length); h++) {
      const keys = sheet.rows[h].map(headerKey), at = name => keys.findIndex(key => HEADERS[name].includes(key));
      const col = Object.fromEntries(Object.keys(HEADERS).map(name => [name, at(name)]));
      if (!((col.project >= 0 && col.task >= 0) || col.combined >= 0)) continue;
      const projects = new Map(), warnings = []; let tasks = 0;
      sheet.rows.slice(h + 1).forEach((cells, i) => {
        const get = name => col[name] >= 0 ? String(cells[col[name]] ?? "").trim() : "";
        let project = get("project"), task = get("task");
        if ((!project || !task) && col.combined >= 0 && get("combined")) {
          const parts = get("combined").split(/\s+-\s+/);
          if (parts.length >= 2) { task = task || parts.pop().trim(); project = project || parts.join(" - ").trim(); }
        }
        if (!project && !task) return;
        if (!project || !task) { warnings.push("Row "+(h + i + 2)+": missing "+(project ? "task" : "project")+", skipped."); return; }
        const status = mapImportStatus(get("status")), due = importDate(get("due")), start = importDate(get("start"));
        const multiplier = get("multiplier") === "" ? 1 : Number(get("multiplier").replace(",","."));
        const key = normalized(project);
        if (!projects.has(key)) projects.set(key, {name:project, type:mapImportType(get("type")), team:TEAMS.find(team => normalized(team) === normalized(get("team"))) ?? "", code:get("code"), tasks:[], typeText:get("type")});
        const entry = projects.get(key);
        if (get("code") && !entry.code) entry.code = get("code");
        if (entry.tasks.some(item => normalized(item.name) === normalized(task))) return;
        if (status === null) warnings.push("Row "+(h + i + 2)+": status \""+get("status")+"\" not recognized, left blank.");
        if (due === null || start === null) warnings.push("Row "+(h + i + 2)+": date not recognized, left blank.");
        if (!Number.isFinite(multiplier) || multiplier < 0 || multiplier > MULTIPLIER_MAX) warnings.push("Row "+(h + i + 2)+": multiplier not valid, set to 1.");
        entry.tasks.push({name:task, status:status ?? "", owner:get("owner"), due:due ?? "", start:start ?? "",
          multiplier:Number.isFinite(multiplier) && multiplier >= 0 && multiplier <= MULTIPLIER_MAX ? multiplier : 1});
        tasks++;
      });
      for (const entry of projects.values()) if (entry.typeText && entry.type === "Khác") warnings.push("Project \""+entry.name+"\": type \""+entry.typeText+"\" is not LEED BD+C, LEED O+M or EDGE, set to Other.");
      return {projects:[...projects.values()], tasks, warnings, sheet:sheet.name};
    }
  }
  return null;
}
async function readImportFile(file) {
  const extension = file.name.split(".").pop().toLowerCase();
  if (extension === "xlsx") return xlsxSheets(await file.arrayBuffer());
  if (extension === "docx") return docxTables(await file.arrayBuffer());
  if (["csv","tsv","txt"].includes(extension)) return [{name:"text", rows:delimited(await file.text())}];
  throw new Error("Use an Excel (.xlsx), Word (.docx), CSV or text (.txt) file.");
}
async function handleImportFile(file) {
  try {
    const result = parseImportRows(await readImportFile(file));
    if (!result || !result.projects.length) { notify("No project list found. The file needs a header row with Project and Task columns (or one Project - Task column).", true); return; }
    pendingImport = result;
    const known = entry => state.projects.find(project => normalized(project.name) === normalized(entry.name));
    openDialog("Import project list",'<form id="import-form" class="dialog-body" style="padding:0"><p class="muted">Found '+result.projects.length+' project(s) and '+result.tasks+' task(s) in <strong>'+e(file.name)+'</strong>. '+
      'Projects with the same name only get their missing tasks. New projects need a code (XXX is a placeholder).</p>'+
      '<div class="table-scroll"><table class="import-table"><thead><tr><th>Project</th><th>Service</th><th>Job type</th><th>Tasks</th><th>Code</th></tr></thead><tbody>'+
      result.projects.map((entry,i) => { const old = known(entry); return '<tr><td>'+e(entry.name)+(old?' '+badge("Merge into "+old.code,"blue"):' '+badge("New","green"))+'</td><td>'+e(typeLabel(entry.type))+'</td><td>'+e(entry.team||"—")+'</td><td>'+entry.tasks.length+'</td><td>'+
        (old ? "—" : '<input name="code'+i+'" value="'+e(entry.code||"XXX")+'" maxlength="30" aria-label="Code for '+e(entry.name)+'">')+'</td></tr>'; }).join("")+'</tbody></table></div>'+
      (result.warnings.length ? '<details open><summary>'+result.warnings.length+' warning(s)</summary><ul class="warn-list">'+result.warnings.slice(0,30).map(text => '<li>'+e(text)+'</li>').join("")+(result.warnings.length>30?'<li>…and '+(result.warnings.length-30)+' more</li>':"")+'</ul></details>' : "")+
      '<div class="dialog-actions">'+button("Cancel","cancel")+'<button class="btn primary" type="submit">Import</button></div></form>');
  } catch (error) { notify(error.message || "Could not read that file.", true); }
}
function commitImport(fields) {
  const result = pendingImport; if (!result) return;
  let created = 0, merged = 0, addedTasks = 0;
  if (save(data => {
    result.projects.forEach((entry, i) => {
      const old = data.projects.find(project => normalized(project.name) === normalized(entry.name));
      const team = old ? old.team : entry.team;
      const make = task => ({id:newId(), name:task.name, status:task.status, due:task.due, start:task.start, owner:task.owner, multiplier:task.multiplier, price:priceFor(task.name, team)});
      if (old) {
        const have = new Set(old.tasks.map(task => normalized(task.name)));
        for (const task of entry.tasks) if (!have.has(normalized(task.name))) { old.tasks.push(make(task)); addedTasks++; }
        if (!old.team && entry.team) old.team = entry.team;
        merged++;
      } else {
        const code = String(fields.get("code"+i) ?? "").trim() || "XXX";
        data.projects.push({id:newId(), code, name:entry.name, type:entry.type, team:entry.team, tasks:entry.tasks.map(make)});
        created++; addedTasks += entry.tasks.length;
      }
    });
  })) {
    pendingImport = null; modal.close(); render();
    notify("Imported: "+created+" new project(s), "+merged+" merged, "+addedTasks+" task(s) added.");
  }
}
const importInput = document.createElement("input");
importInput.type = "file"; importInput.accept = ".xlsx,.docx,.csv,.tsv,.txt"; importInput.hidden = true;
document.body.append(importInput);
importInput.addEventListener("change", () => { const file = importInput.files[0]; importInput.value = ""; if (file) handleImportFile(file); });
window.addEventListener("dragover", event => { if (event.dataTransfer?.types?.includes("Files")) event.preventDefault(); });
window.addEventListener("drop", event => {
  if (!event.dataTransfer?.files?.length) return;
  event.preventDefault();
  if (modal.open) modal.close();
  handleImportFile(event.dataTransfer.files[0]);
});

// ---------- Calendar ----------
const KIND_ORDER = {deadline:0, start:1, due:1, plan:2};
function calendarEvents(from, to, projects = state.projects) {
  const map = {};
  const shownIds = new Set(projects.map(project => project.id));
  const add = (date, item) => { if (date >= from && date <= to) (map[date] ??= []).push(item); };
  for (const project of projects) {
    if (project.deadline) add(project.deadline, {kind:"deadline", project, text:"⚑ "+project.code+" deadline", tone:"deadline", rank:PRIORITY_RANK[project.priority]});
    for (const task of project.tasks) if (task.start && task.due && task.start < task.due) add(task.start, {kind:"start", project, task, text:"▶ "+task.name+" starts", tone:"ok", rank:PRIORITY_RANK[project.priority]});
    for (const task of project.tasks) if (task.due) {
      const plan = taskSchedule(task);
      add(task.due, {kind:"due", project, task, text:plan.icon+" "+task.name+" due", tone:plan.key, rank:PRIORITY_RANK[project.priority]});
    }
  }
  for (const plan of state.plans) {
    const record = findTask(plan.taskId);
    if (!shownIds.has(record?.project.id)) continue;
    add(plan.date, {kind:"plan", plan, project:record?.project, task:record?.task, text:"◷ "+(record ? record.task.name : "Plan")+(plan.hours ? " · "+hours(plan.hours) : ""), tone:"plan", rank:PRIORITY_RANK[record?.project.priority ?? ""]});
  }
  for (const list of Object.values(map)) list.sort((a,b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.rank - b.rank);
  return map;
}
function calendarSection(projects) {
  const year = Number(calMonth.slice(0,4)), month = Number(calMonth.slice(5,7)) - 1;
  const monthEnd = addDays(iso(new Date(year, month + 1, 1, 12)), -1), start = weekOf(calMonth);
  const total = Math.ceil((daysBetween(start, monthEnd) + 1) / 7) * 7, end = addDays(start, total - 1);
  const events = calendarEvents(start, end, projects), logged = {};
  for (const entry of workLog(new Set(projects.flatMap(project => project.tasks.map(task => task.id))))) logged[entry.date] = (logged[entry.date] || 0) + entry.value;
  const cells = Array.from({length:total}, (_, i) => {
    const date = addDays(start, i), list = events[date] ?? [], inMonth = date.slice(0,7) === calMonth.slice(0,7);
    return '<div class="cal-day'+(inMonth ? "" : " other")+(date === today() ? " today" : "")+'" data-action="cal-day" data-date="'+date+'" tabindex="0" role="button" aria-label="'+formatDate(date)+', '+list.length+' item(s)">'+
      '<div class="cal-top"><span class="num">'+Number(date.slice(8))+'</span>'+(logged[date] ? '<span class="cal-logged" title="Hours logged">'+hours(logged[date])+'</span>' : '')+'</div>'+
      '<span class="cal-dots">'+list.slice(0,4).map(item => '<i class="chip-dot '+item.tone+'" title="'+e(item.text+(item.project ? " — "+item.project.code : ""))+'"></i>').join("")+
      (list.length > 4 ? '<small>+'+(list.length - 4)+'</small>' : '')+'</span></div>';
  }).join("");
  const upcomingEnd = addDays(today(), 14), upcoming = calendarEvents(today(), upcomingEnd, projects);
  const rows = Object.keys(upcoming).sort().flatMap(date => upcoming[date].map(item => ({date, item})));
  return '<section class="panel summary-panel"><div class="section-head"><h2>Calendar</h2><span class="muted">Click a day to plan work ahead.</span></div><div class="cal-compact"><div class="cal-mini"><div class="weekbar"><div class="week-date">'+button("‹","cal-prev","icon",'aria-label="Previous month"')+
    '<strong>'+new Date(year, month, 1).toLocaleString("en-US",{month:"long", year:"numeric"})+'</strong>'+button("›","cal-next","icon",'aria-label="Next month"')+button("Today","cal-today","text")+'</div>'+
    '<div class="legend-row"><span class="legend"><i class="chip-dot plan"></i>◷ Planned</span><span class="legend"><i class="chip-dot late"></i>▲ Late</span><span class="legend"><i class="chip-dot soon"></i>! Due soon</span><span class="legend"><i class="chip-dot ok"></i>● Due</span><span class="legend"><i class="chip-dot deadline"></i>⚑ Project deadline</span></div></div>'+
    '<div class="cal-head">'+DAYS.map(day => '<span>'+day+'</span>').join("")+'</div><div class="cal-grid">'+cells+'</div></div>'+
    '<div class="cal-upcoming"><h3>Next 14 days</h3>'+
    (rows.length ? '<div class="table-scroll"><table><thead><tr><th>Date</th><th>Item</th><th>Project</th><th>Priority</th></tr></thead><tbody>'+
      rows.map(({date,item}) => '<tr><td>'+formatDate(date)+(date===today()?" "+badge("Today","blue"):"")+'</td><td>'+e(item.text)+'</td><td>'+e(item.project ? item.project.code+" · "+item.project.name : "—")+'</td><td>'+(priorityBadge(item.project?.priority)||"—")+'</td></tr>').join("")+'</tbody></table></div>' :
      '<p class="empty">Nothing due or planned in the next 14 days.</p>')+'</div></div></section>';
}
function planDialog(date, opener) {
  const list = calendarEvents(date, date)[date] ?? [];
  openDialog(formatDate(date)+" · Plan",'<div class="plan-list">'+
    (list.length ? list.map(item => '<div class="plan-row"><span class="cal-chip '+item.tone+'">'+e(item.text)+'</span><span class="muted">'+e(item.project ? item.project.code+" · "+item.project.name : "")+(item.plan?.note ? " — "+e(item.plan.note) : "")+'</span>'+
      (item.kind === "plan" ? button("Remove","plan-remove","text danger",'data-id="'+e(item.plan.id)+'" data-date="'+date+'"') : "")+'</div>').join("") : '<p class="muted">Nothing planned yet for this day.</p>')+'</div>'+
    '<form id="plan-form" class="dialog-body" data-date="'+date+'" style="padding:0"><label class="field">Plan to work on<select name="task" required><option value="">Choose a task</option>'+
    state.projects.filter(project => !project.closed && project.tasks.length).map(project => '<optgroup label="'+e(project.code+" · "+project.name)+'">'+project.tasks.map(task => '<option value="'+e(task.id)+'">'+e(task.name)+'</option>').join("")+'</optgroup>').join("")+'</select></label>'+
    field("Planned hours (optional)","hours","",'inputmode="decimal" placeholder="e.g. 4"')+field("Note (optional)","note","",'maxlength="200"')+
    '<div class="dialog-actions"><button class="btn primary" type="submit">Add plan</button></div></form>',opener);
}

function openDialog(title, body, opener) {
  dialogReturn = opener;
  modal.innerHTML = '<div class="dialog-body"><header class="section-head"><h2 id="dialog-title">'+e(title)+'</h2>'+
    button("×","cancel","icon",'aria-label="Close dialog"')+'</header>'+body+'</div>';
  modal.showModal();
  modal.querySelector("[autofocus]")?.focus();
}
function pickerList(query) {
  const words = normalized(query.trim()).split(/\s+/).filter(Boolean);
  const order = [...state.favorites,...state.recent];
  const priority = id => order.includes(id)?order.indexOf(id):order.length;
  const matches = tasks().filter(({project,task}) => words.every(word =>
    normalized([project.code,project.name,project.type,typeLabel(project.type),task.name].join(" ")).includes(word)));
  matches.sort((a,b)=>priority(a.task.id)-priority(b.task.id));
  const used = {};
  for (const record of Object.values(state.weeks)) for (const row of [...record.regular,...record.ot]) used[row.taskId] = (used[row.taskId] || 0) + rowTotal(row);
  return matches.length?matches.map(record => {
    return '<button type="button" class="picker-option" data-action="pick" data-id="'+e(record.task.id)+'"><span><strong>'+
      e(record.project.code+" - "+record.project.name+" - "+record.task.name)+'</strong> '+budgetBadge(record.task,used[record.task.id]||0)+'</span><small>'+e(typeLabel(record.project.type))+'</small></button>';
  }).join(""):'<p class="empty">No tasks found. You can add tasks under Projects.</p>';
}
function chooseTask(target, opener) {
  pickerTarget = target;
  openDialog("Choose task",'<input autofocus type="search" id="task-search" aria-label="Search tasks" placeholder="Search by code, project or task">'+
    '<div class="picker-list" id="picker-list">'+pickerList("")+'</div>',opener);
}
function choose(taskId) {
  const target = pickerTarget;
  if (!findTask(taskId) || !target) return;
  const row = draft()[target.kind].find(item => item.id === target.row);
  if (!row) { notify("This row has changed. Please try again.", true); return; }
  row.taskId = taskId;
  modal.close();
  render();
}
function field(label,name,value="",attrs="") {
  return '<label class="field">'+e(label)+'<input name="'+name+'" value="'+e(value)+'" '+attrs+'></label>';
}
function templatePreview(type) {
  const names = state.templates[type] ?? [];
  return names.length ? "Tasks added automatically ("+names.length+"): "+names.join(", ") : "No template tasks for this service. You can add tasks later.";
}
function createProject(opener, project) {
  openDialog(project ? "Edit project" : "Add project",'<form id="project-form" class="dialog-body" data-id="'+e(project?.id||"")+'" style="padding:0">'+
    field("Project code","code",project?.code ?? "",'required autofocus maxlength="30"')+
    field("Project name","name",project?.name ?? "",'required maxlength="140"')+
    '<label class="field">Service<select name="type">'+TYPES.map(type=>'<option value="'+e(type)+'"'+(project?.type===type?" selected":"")+'>'+e(typeLabel(type))+'</option>').join("")+'</select></label>'+
    '<label class="field" id="rating-field"'+(project?.type==="LEED BD+C"?"":" hidden")+'>LEED rating<select name="rating">'+RATINGS.map(rating=>'<option value="'+rating+'"'+(project?.rating===rating?" selected":"")+'>'+rating+'</option>').join("")+'</select></label>'+
    '<label class="field">Job type<select name="team">'+TEAMS.map(team=>'<option value="'+e(team)+'"'+(project?.team===team?" selected":"")+'>'+e(teamLabel(team))+'</option>').join("")+'</select></label>'+
    field("Deadline","deadline",project?.deadline ?? "",'type="date"')+
    '<label class="field">Priority<select name="priority"><option value="">Not set</option>'+PRIORITIES.map(level=>'<option value="'+level+'"'+(project?.priority===level?" selected":"")+'>'+level+'</option>').join("")+'</select></label>'+
    '<label class="field">Payment<select name="paid"><option value="">Unpaid</option><option value="paid"'+(project?.paid==="paid"?" selected":"")+'>Paid</option></select></label>'+
    field("Paid on","paidDate",project?.paidDate ?? "",'type="date"')+
    (project ? "" : '<p class="muted">After creating, the project opens on its Tasks tab, where you can update each task and its price.</p>')+
    '<div class="dialog-actions"><button class="btn primary" type="submit">'+(project?"Save project":"Create project")+'</button></div></form>',opener);
}
// revision mới đứng trên, cũ ở dưới; việc không có revision ở cuối
const newestFirst = tasks => tasks.some(task => /^Rev\d+$/.test(task.group || "")) ? [...tasks].sort((a,b) => (b.group || "").localeCompare(a.group || "", undefined, {numeric:true})) : tasks;
// bấm vào việc trên Gantt: khung nhỏ sửa ngày và "Starts after"
function ganttDialog(id, opener) {
  const record = findTask(id); if (!record) return;
  const {project, task} = record;
  const choices = newestFirst(project.tasks).filter(item => item.id !== id && !dependsOn(project, item.id, id));
  openDialog(task.name+" · "+project.name, '<form id="gantt-form" class="dialog-body" data-id="'+e(id)+'" style="padding:0">'+
    field("Start date","start",task.start ?? "",'type="date"')+
    field("End date","due",task.due ?? "",'type="date"')+
    (choices.length ? '<fieldset class="field gx-after"><legend>Starts after</legend>'+choices.map(item => '<label><input type="checkbox" name="after" value="'+e(item.id)+'"'+(task.after?.includes(item.id)?" checked":"")+'> '+e(item.name)+'</label>').join("")+'</fieldset>' : "")+
    '<div class="dialog-actions">'+button("Open task","gantt-open-task","text",'data-id="'+e(id)+'"')+button("Cancel","cancel")+'<button class="btn primary" type="submit">Save</button></div></form>', opener);
}
function saveGanttForm(id, fields) {
  const start = String(fields.get("start") || ""), due = String(fields.get("due") || "");
  if (start && due && start > due) { notify("Start date must be on or before the end date.", true); return; }
  if (save(data => {
    const project = data.projects.find(item => item.tasks.some(task => task.id === id));
    const task = project?.tasks.find(item => item.id === id);
    if (!task) throw new Error("Task not found.");
    Object.assign(task, {start, due, after:fields.getAll("after")});
    // chọn việc đi trước mà ngày bắt đầu sớm quá thì dời việc này ra sau
    const need = earliestStart(project, task);
    if (need && start && due && start < need && task.status !== "Hoàn thành") placeTask(task, need, taskDays(task));
    pushSuccessors(project, id);
  })) { modal.close(); redraw(); flashSaved(); }
}
function editTaskForm(task, opener) {
  const project = state.projects.find(item => item.id === projectId), outsource = project?.team === "Outsource";
  openDialog(task?"Edit task":"Add task",'<form id="task-form" class="dialog-body" data-id="'+e(task?.id||"")+'" style="padding:0">'+
    field("Task name","name",task?.name,'required autofocus maxlength="140"')+
    field("Owner","owner",task ? task.owner : outsource ? [...project.tasks].reverse().find(item => item.owner)?.owner ?? "" : "",'maxlength="100"')+
    (outsource ? versionField(project, task) : field("Group (use > for sub groups, e.g. Design > Energy)","group",task?.group ?? "",'maxlength="140"'))+
    field("Start date","start",task?.start,'type="date"')+
    field("Due date","due",task?.due,'type="date"')+
    field("Hour budget (0 = none)","budget",task ? taskBudget(task) : DEFAULT_BUDGET,'type="number" min="0" max="'+BUDGET_MAX+'" step="any" inputmode="decimal" required')+
    field("Price per hour (VND)","price",task?.price ?? 0,'type="number" min="0" max="1000000000" step="1000" inputmode="numeric"')+
    (task?.charge != null ? field("Charge hours (blank = logged hours × multiplier)","charge",task.charge,'type="number" min="0" max="100000" step="any" inputmode="decimal"') : "")+
    field("Multiplier (final hours = logged hours × multiplier)","multiplier",task?.multiplier ?? 1,'type="number" min="0" max="'+MULTIPLIER_MAX+'" step="any" inputmode="decimal" required')+
    '<label class="field">Status<select name="status"><option value="">Not updated</option>'+
    STATUSES.map(status=>'<option value="'+e(status)+'"'+(status===task?.status?" selected":"")+'>'+e(statusLabel(status))+'</option>').join("")+'</select></label>'+
    '<div class="dialog-actions"><button class="btn primary" type="submit">Save task</button></div></form>',opener);
}
function deleteTaskDialog(taskId, opener) {
  const record = findTask(taskId);
  if (!record) return;
  const logged = loggedCents(projectStats(record.project).logs, record.task), docs = (record.task.docs ?? []).length;
  const lost = [logged ? hours(logged)+" of logged time" : "", docs ? docs+(docs === 1 ? " saved document link" : " saved document links") : ""].filter(Boolean).join(" and ");
  openDialog("Delete task",'<p>Delete <strong>'+e(record.task.name)+'</strong> from '+e(record.project.name)+'?</p><p class="muted">'+(lost ? "This also removes "+e(lost)+". " : "")+'This cannot be undone.</p>'+
    '<div class="dialog-actions">'+button("Cancel","cancel")+button("Delete task","delete-task-confirm","danger",'data-id="'+e(taskId)+'"')+'</div>',opener);
}
// Remove a task everywhere it is referenced: project, timesheet rows, plans, pins and Gantt links.
function deleteTask(taskId) {
  const without = record => { for (const kind of ["regular","ot"]) record[kind] = record[kind].filter(row => row.taskId !== taskId); };
  const done = save(data => {
    for (const project of data.projects) {
      project.tasks = project.tasks.filter(task => task.id !== taskId);
      for (const task of project.tasks) task.after = (task.after ?? []).filter(id => id !== taskId);
    }
    Object.values(data.weeks).forEach(without);
    data.recent = data.recent.filter(id => id !== taskId);
    data.favorites = data.favorites.filter(id => id !== taskId);
    data.plans = data.plans.filter(plan => plan.taskId !== taskId);
  });
  if (!done) return;
  Object.values(drafts).forEach(without);
  modal.close(); taskDetail = ""; render(); notify("Task deleted.");
}
function backupDialog(opener) {
  openDialog("Backup & restore",'<p class="muted">The JSON file holds tasks, hours and the save history. Restoring replaces the data currently stored in this browser.</p>'+
    '<div class="dialog-actions">'+button("Download backup","export","primary")+button("Choose file to restore","restore")+'</div>',opener);
}
function downloadBackup() {
  if (loadError) { notify("Stored data failed to load. Restore from a valid backup.",true); return; }
  const blob = new Blob([JSON.stringify(state,null,2)],{type:"application/json"});
  download(blob, "greenviet-timesheet-"+today()+".json");
}
function toggleFavorite(id) {
  if (save(data => {
    data.favorites = data.favorites.includes(id) ? data.favorites.filter(item=>item!==id) : [id,...data.favorites];
  })) {
    notify(state.favorites.includes(id)?"Task pinned.":"Task unpinned.");
    render();
  }
}
const templateKey = (type, team) => team && team !== "GreenViet" && TEAMS.includes(team) ? team : type;
const taskLines = key => (state.templates[key] ?? []).join("\n");
function parseTaskLine(line) {
  const [title, price = "", days = "", after = ""] = String(line).split("|");
  const path = title.split(">").map(part => part.trim()).filter(Boolean);
  const value = Math.round(Number(price.replace(/[.,\s]/g, "")));
  const count = Math.round(Number(days));
  return {name:path.pop() ?? "", group:path.join(" > "), price:Number.isFinite(value) && value > 0 ? value : 0,
    days:count > 0 && count <= 999 ? count : 0, after:after.replace(/^\s*after\s*:/i, "").split(",").map(part => part.trim()).filter(Boolean)};
}
function priceFor(name, team, data = state) {
  const prices = data[priceListKey(team)] ?? [];
  const key = normalized(name), list = prices.map(parseTaskLine).filter(item => item.name && item.price);
  return (list.find(item => normalized(item.name) === key) || list.find(item => key.startsWith(normalized(item.name))))?.price ?? 0;
}
const newTask = ({name, price = 0, group = ""}, team) => ({id:newId(), name, group, progress:0, after:[], status:"", start:"", due:"", owner:"", multiplier:1, price: price || priceFor(name, team)});
function parseTaskList(text) {
  const seen = new Set();
  return String(text || "").split(/\r?\n/).map(parseTaskLine).filter(item => { const key = normalized(item.group+">"+item.name); return item.name && !seen.has(key) && seen.add(key); });
}
const taskPrice = task => task.price ?? 0;
// task không ghi riêng thì theo thanh toán của dự án
const taskPaid = (project, task) => (task.paid ?? project.paid) === "paid";
const unpaidCost = (project, logs) => sum(project.tasks.filter(task => !taskPaid(project, task)).map(task => costOf(finalCents(loggedCents(logs,task),task),task)));
function paidLabel(project) {
  const paid = project.tasks.filter(task => taskPaid(project, task)).length;
  if (!project.tasks.length) return project.paid === "paid" ? "Paid" : "Unpaid";
  return paid === project.tasks.length ? "Paid" : paid ? "Partly paid" : "Unpaid";
}
const costOf = (cents, task) => Math.round(cents / 100 * taskPrice(task));
const money = value => Math.round(value).toLocaleString("en-US") + " ₫";
function templatesDialog(opener) {
  openDialog("Task templates",'<form id="templates-form" class="dialog-body" style="padding:0">'+
    '<p class="muted">New projects start with the tasks listed for their service. Write one task per line. Changes apply to projects you create next; use Add template tasks on a project to add them to an existing one.</p>'+
    TYPES.map((type,i) => '<label class="field">'+e(typeLabel(type))+'<textarea name="t'+i+'" rows="'+Math.max(3,Math.min(9,(state.templates[type]?.length||0)+1))+'">'+e((state.templates[type]||[]).join("\n"))+'</textarea></label>').join("")+
    '<div class="dialog-actions"><button class="btn primary" type="submit">Save templates</button></div></form>',opener);
}
function applyTemplate() {
  let added = 0;
  if (save(data => {
    const project = data.projects.find(item => item.id === projectId);
    if (!project) throw new Error("Project not found.");
    for (const item of templateItems(templateKey(project.type, project.team))) {
      if (project.tasks.some(task => sameTask(task, item))) continue;
      project.tasks.push(newTask(item, project.team));
      added++;
    }
  })) {
    render();
    notify(added ? "Added "+added+" template task(s)." : "This project already has all template tasks.");
  }
}
function openProject(id) {
  projectId = id;
  projectTab = "tasks";
  taskDetail = "";
  page = "project";
  render();
}
function copyWeek() {
  let added = 0;
  const source = week(addDays(activeWeek,-7));
  const target = draft();
  for (const kind of ["regular","ot"]) {
    const existing = new Set(target[kind].map(row=>row.taskId));
    for (const row of source[kind]) {
      if (!row.taskId || existing.has(row.taskId)) continue;
      const empty = target[kind].find(item => !item.taskId && !rowTotal(item) && !item.notes.some(Boolean));
      if (empty) empty.taskId = row.taskId; else target[kind].push(newRow(row.taskId));
      existing.add(row.taskId);
      added++;
    }
  }
  render();
  notify(added?"Added "+added+" task(s) from last week. Click Save to keep them.":"Last week's tasks are already in this week.");
}
const rowImage = row => row ? {taskId:row.taskId, hours:[...row.hours], notes:[...row.notes], starts:[...row.starts]} : null;
const sameRow = (a, b) => JSON.stringify(rowImage(a)) === JSON.stringify(rowImage(b));
function historyEntry(at, date, kind, id, before, after, action) {
  const taskId = (after ?? before).taskId;
  const record = findTask(taskId);
  return {id:newId(), at, week:date, kind, rowId:id, taskId, taskName:record ? taskLabel(record) : "(no task chosen)",
    action, before:rowImage(before), after:rowImage(after)};
}
function saveWeek() {
  const working = drafts[activeWeek];
  if (!working || !isDirty()) { notify("No changes to save."); return; }
  const date = activeWeek;
  if (save(data => {
    const rows = [...working.regular,...working.ot];
    if (rows.some(row => !row.taskId && meaningful(row))) {
      throw new Error("Choose a task for every row that has hours, notes or a start time.");
    }
    DAYS.forEach((_,i) => assertDay(working,i));
    const old = data.weeks[date] ?? cleanWeek();
    const at = new Date().toISOString();
    const entries = [];
    for (const kind of ["regular","ot"]) {
      const before = new Map(old[kind].map(row => [row.id,row]));
      for (const row of working[kind]) {
        const previous = before.get(row.id);
        before.delete(row.id);
        if (previous && sameRow(previous,row)) continue;
        if (!meaningful(row) && !(previous && meaningful(previous))) continue;
        entries.push(historyEntry(at,date,kind,row.id,previous,meaningful(row) ? row : null,
          !previous ? "added" : meaningful(row) ? "changed" : "removed"));
      }
      for (const previous of before.values()) {
        if (meaningful(previous)) entries.push(historyEntry(at,date,kind,previous.id,previous,null,"removed"));
      }
    }
    data.weeks[date] = {...structuredClone(working), submitted:false};
    for (const row of rows) if (row.taskId && rowTotal(row)) useTask(data,row.taskId);
    data.history = [...entries,...data.history].slice(0,500);
  })) {
    delete drafts[date];
    render();
    flashSaved();
  }
}
function undoChange(id) {
  const item = state.history.find(entry => entry.id === id);
  if (!item) return;
  if (isDirty(item.week)) { notify("Save your changes for that week first.", true); return; }
  if (item.before?.taskId && !findTask(item.before.taskId)) { notify("That task was deleted, so this entry cannot be restored.", true); return; }
  if (save(data => {
    const record = data.weeks[item.week] ??= cleanWeek();
    const list = record[item.kind];
    const index = list.findIndex(row => row.id === item.rowId);
    const current = index < 0 ? null : list[index];
    if (item.before) {
      const restored = {id:item.rowId, ...structuredClone(item.before)};
      restored.starts ??= Array(7).fill("");
      if (index < 0) list.push(restored); else list[index] = restored;
      DAYS.forEach((_,i) => assertDay(record,i));
    } else if (index >= 0) list.splice(index,1);
    data.history = [historyEntry(new Date().toISOString(),item.week,item.kind,item.rowId,current,item.before ? {id:item.rowId,...item.before} : null,"restored"),
      ...data.history].slice(0,500);
  })) {
    delete drafts[item.week];
    activeWeek = item.week;
    page = "timesheet";
    render();
    notify("Change undone. The undo is also recorded in History.");
  }
}
document.addEventListener("click", event => {
  const control = event.target.closest("[data-action]");
  document.querySelectorAll("details.menu[open]").forEach(menu => { if (!menu.contains(event.target) || control) menu.open = false; });
  if (!control) return;
  const {action, kind, row, id} = control.dataset;
  switch (action) {
    case "nav":
      page = control.dataset.page;
      projectId = "";
      render();
      main.focus();
      break;
    case "prev": case "next": case "today":
      activeWeek = action==="today" ? weekOf(today()) : addDays(activeWeek,action==="prev"?-7:7);
      render();
      break;
   case "choose-row": chooseTask({kind,row},control); break;
    case "pick": choose(id); break;
    case "cancel": modal.close(); break;
    case "add-row":
      draft()[kind].push(newRow());
      render();
      {
        const pickers = main.querySelectorAll('[data-action="choose-row"][data-kind="'+kind+'"]');
        const last = pickers[pickers.length-1];
        chooseTask({kind,row:last.dataset.row},last);
      }
      break;
    case "delete-row":
      draft()[kind] = draft()[kind].filter(item => item.id !== row);
      render();
      break;
    case "copy-week": copyWeek(); break;
    case "save-week": saveWeek(); break;
    case "undo": undoChange(id); break;
    case "chart-by": chartBy = control.dataset.value; render(); break;
    case "chart-unit": chartUnit = control.dataset.value; render(); break;
    case "metric-detail": metricDetail(control.dataset.metric, control); break;
    case "select-project":
      if (modal.open) modal.close();
      openProject(id);
      break;
    case "close-detail": projectId=""; render(); break;
    case "open-project": openProject(id); break;
    case "project-list": page="projects"; projectId=""; render(); break;
    case "project-tab": projectTab=control.dataset.tab; render(); break;
    case "task-detail": taskDetail=id; render(); break;
    case "delete-task": deleteTaskDialog(id, control); break;
    case "delete-task-confirm": deleteTask(id); break;
    case "close-task": taskDetail=""; render(); break;
    case "doc-copy": navigator.clipboard?.writeText(control.dataset.path).then(() => notify("Path copied."), () => notify("Could not copy. Select the path and copy it.", true)); break;
    case "doc-del": if (save(data => { const task = data.projects.flatMap(project => project.tasks).find(item => item.id === control.dataset.task); task.docs = task.docs.filter(doc => doc.id !== control.dataset.doc); })) { notify("Document removed."); render(); } break;
    case "favorite": toggleFavorite(id); break;
    case "export-xlsx": case "export-pdf": {
      const project = state.projects.find(item => item.id === projectId);
      if (!project) break;
      const scope = control.dataset.scope;
      const list = scope === "task" ? project.tasks.filter(task => task.id === id) : project.tasks;
      if (action === "export-xlsx") exportExcel(project, list, scope); else printReport(project, list);
      break;
    }
    case "import-list": importInput.click(); break;
    case "gantt-zoom": ganttZoom = control.dataset.zoom; redraw(); break;
    case "gantt-detail": ganttDetail = !ganttDetail; redraw(); break;
    case "gantt-toggle": { const key = control.dataset.key; if (!ganttClosed.delete(key)) ganttClosed.add(key); redraw(); break; }
    case "gantt-expand": ganttClosed.clear(); redraw(); break;
    case "gantt-done": ganttShowDone = !ganttShowDone; redraw(); break;
    case "gantt-help": ganttHelp = !ganttHelp; redraw(); break;
    case "summary-gantt": summaryGantt = !summaryGantt; redraw(); break;
    case "gantt-export": exportGantt(control.dataset.format); break;
    case "gantt-full": setGanttFull(!ganttFull); break;
    case "gantt-edit": ganttDialog(id, control); break;
    case "gantt-open-task": { modal.close(); const record = findTask(id); if (record) { openProject(record.project.id); taskDetail = id; render(); window.scrollTo(0, 0); } break; }
    case "gantt-plan": planDialogFromTemplate(state.projects.find(item => item.id === projectId), control); break;
    case "gantt-save-template": saveTemplateDialog(state.projects.find(item => item.id === projectId), control); break;
    case "gantt-save-template-confirm":
      if (save(data => { const project = data.projects.find(item => item.id === id); if (!project?.tasks.length) throw new Error("This project has no tasks."); const lines = templateFromProject(project); for (const key of control.dataset.all ? TYPES : [templateKey(project.type, project.team)]) data.templates[key] = [...lines]; })) { modal.close(); flashSaved("Template saved"); }
      break;
    case "summary-xlsx": case "summary-pdf":
      exportSummary(action === "summary-xlsx" ? "xlsx" : "pdf");
      break;
    case "cal-prev": case "cal-next": {
      const base = new Date(Number(calMonth.slice(0,4)), Number(calMonth.slice(5,7)) - 1 + (action === "cal-prev" ? -1 : 1), 1, 12);
      calMonth = iso(base); redraw(); break;
    }
    case "cal-today": calMonth = today().slice(0,8) + "01"; redraw(); break;
    case "theme": toggleTheme(); break;
    case "cal-day": planDialog(control.dataset.date, control); break;
    case "plan-remove":
      if (save(data => { data.plans = data.plans.filter(plan => plan.id !== id); })) { const date = control.dataset.date; modal.close(); redraw(); planDialog(date); }
      break;
    case "remove-jobtype": {
      const name = control.dataset.name;
      if (save(data => { if (DEFAULT_JOBS.includes(name) || data.projects.some(project => project.team === name)) throw new Error("This job type is in use."); data.jobTypes = data.jobTypes.filter(item => item !== name); delete data.templates[name]; })) { notify("Job type removed."); render(); }
      break;
    }
    case "apply-prices": {
      let n = 0;
      if (save(data => { for (const project of data.projects) for (const task of project.tasks) if (!task.price) { const value = priceFor(task.name, project.team, data); if (value) { task.price = value; n++; } } })) {
        render(); notify(n ? "Price added to "+n+" task(s)." : "No task without a price matched the list.");
      }
      break;
    }
    case "summary-team": summaryTeam = control.dataset.team; summaryProject = ""; render(); break;
    case "new-project": createProject(control); break;
    case "edit-project": createProject(control, state.projects.find(item => item.id === projectId)); break;
    case "edit-templates": templatesDialog(control); break;
    case "apply-template": applyTemplate(); break;
    case "new-task": editTaskForm(null,control); break;
    case "edit-task": editTaskForm(findTask(id).task,control); break;
    case "log-task":
      page="timesheet"; activeWeek=weekOf(today());
      {
        const record = draft();
        if (![...record.regular,...record.ot].some(item=>item.taskId===id)) {
          const empty = record.regular.find(item => !meaningful(item));
          if (empty) empty.taskId = id; else record.regular.push(newRow(id));
        }
      }
      render(); notify("Task added to this week. Enter hours and click Save.");
      break;
    case "backup": backupDialog(control); break;
    case "export": downloadBackup(); break;
    case "restore": restoreFile.click(); break;
  }
});

document.addEventListener("input", event => {
  const input = event.target;
  if (input.dataset.editor === "notes") {
    const target = draft()[input.dataset.kind].find(item => item.id === input.dataset.row);
    if (target) { target.notes[Number(input.dataset.day)] = input.value; updateSaveState(); }
  } else if (input.id==="task-search") document.querySelector("#picker-list").innerHTML = pickerList(input.value);
  else if (input.id==="project-search") {
    projectFilter.text = input.value;
    document.querySelector("#project-rows").innerHTML = projectTableRows();
  }
});
document.addEventListener("change", event => {
  const input = event.target;
  if (input.id==="jump-date" && validDate(input.value)) {
    activeWeek=weekOf(input.value); render();
  } else if (input.dataset.multTask || input.dataset.priceTask) {
    const id = input.dataset.multTask || input.dataset.priceTask, isMult = Boolean(input.dataset.multTask);
    const value = Number(String(input.value).replace(",","."));
    const valid = Number.isFinite(value) && value >= 0 && (isMult ? value <= MULTIPLIER_MAX : value <= 1e9);
    if (!valid) { notify(isMult ? "Enter a multiplier from 0 to "+MULTIPLIER_MAX+"." : "Enter a price from 0 to 1,000,000,000.",true); render(); return; }
    if (save(data => { const task = data.projects.flatMap(project => project.tasks).find(item => item.id === id); if (!task) throw new Error("Task not found."); if (isMult) task.multiplier = value; else task.price = Math.round(value); })) render();
  } else if (input.dataset.ganttTask) {
    ganttChange(input.dataset.ganttTask, input.dataset.field, input.value);
  } else if (input.dataset.budgetTask) {
    const id = input.dataset.budgetTask, value = input.value === "" ? NaN : Number(input.value);
    if (!validBudget(value)) { notify("Enter an hour budget from 0 to "+BUDGET_MAX+".",true); render(); return; }
    if (save(data => { const task = data.projects.flatMap(project => project.tasks).find(item => item.id === id); if (!task) throw new Error("Task not found."); task.budget = value; })) render();
  } else if (input.dataset.payTask) {
    const id = input.dataset.payTask;
    if (save(data => {
      const owner = data.projects.find(project => project.tasks.some(item => item.id === id)); if (!owner) throw new Error("Task not found.");
      owner.tasks.forEach(task => { task.paid ??= owner.paid; if (task.id === id) task.paid = input.value; });
      owner.paid = owner.tasks.every(task => task.paid === "paid") ? "paid" : "";
      owner.paidDate = owner.paid ? today() : "";
    })) { render(); notify("Payment updated."); }
  } else if (input.dataset.statusTask) {
    const id = input.dataset.statusTask;
    if (save(data => { const task = data.projects.flatMap(project => project.tasks).find(item => item.id === id); if (!task) throw new Error("Task not found."); const before = {status:task.status}; task.status = input.value; syncTask(task, before); })) { render(); notify("Status updated."); }
  } else if (input.id==="project-tasks") {
    input.dataset.touched = "1";
  } else if ((input.name==="type" || input.name==="team") && input.closest("#project-form")) {
    const area = document.querySelector("#project-tasks"), form = input.closest("form");
    const ratingField = form.querySelector("#rating-field");
    if (ratingField) ratingField.hidden = form.elements.type.value !== "LEED BD+C";
    if (area && !area.dataset.touched) area.value = taskLines(templateKey(form.elements.type.value, form.elements.team.value));
  } else if (input.id==="summary-team") {
    summaryTeam = input.value; summaryProject = ""; render();
  } else if (input.id==="summary-project") {
    summaryProject = input.value; render();
  } else if (input.id==="team-filter") {
    projectFilter.team = input.value; render(); document.querySelector("#team-filter").focus();
  } else if (input.id==="type-filter") {
    projectFilter.type=input.value;
    document.querySelector("#project-rows").innerHTML=projectTableRows();
  } else if (input.dataset.editor) {
    const {kind, row:id, editor} = input.dataset;
    const day = Number(input.dataset.day);
    const record = draft();
    const target = record[kind].find(item=>item.id===id);
    const before = target?.[editor][day] ?? "";
    try {
      if (!target) throw new Error("This row has changed. Please try again.");
      target[editor][day] = editor==="hours"?parseHours(input.value):editor==="starts"?parseTime(input.value):input.value;
      if (editor==="hours") assertDay(record,day);
      if (editor==="hours" && target[editor][day] > 0 && !target.starts[day]) {
        const now = new Date();
        target.starts[day] = String(now.getHours()).padStart(2,"0") + ":" + String(now.getMinutes()).padStart(2,"0");
        const startInput = document.querySelector('[data-editor="starts"][data-row="'+id+'"][data-day="'+day+'"]');
        if (startInput) startInput.value = timeText(target.starts[day]);
      }
    } catch (error) {
      if (target) target[editor][day] = before;
      notify(error.message,true);
    }
    const value = target ? target[editor][day] : before;
    if (editor==="hours") input.value = value ? value/100 : "";
    else if (editor==="starts") input.value = timeText(value);
    else input.value = value;
    if (target && editor!=="notes") {
      const end = document.getElementById("end-"+id+"-"+day);
      if (end) end.textContent = endText(target.starts[day], target.hours[day]);
    }
    updateTotals();
    updateSaveState();
  }
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && ganttFull && !modal.open) { setGanttFull(false); return; }
  if (event.target.matches?.(".cal-day") && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); planDialog(event.target.dataset.date, event.target); return; }
  if (event.target.id==="task-search" && ["ArrowDown","Enter"].includes(event.key)) {
    event.preventDefault();
    const first = modal.querySelector(".picker-option");
    if (event.key==="Enter") first?.click(); else first?.focus();
  } else if (event.target.matches(".picker-option") && ["ArrowDown","ArrowUp"].includes(event.key)) {
    event.preventDefault();
    const next = event.key==="ArrowDown"?event.target.nextElementSibling:event.target.previousElementSibling;
    (next??modal.querySelector("#task-search"))?.focus();
  } else if (event.target.dataset.editor === "notes") {
    // Enter makes a new line; a line starting with "- " or "• " carries its bullet to the next one
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    const area = event.target, before = area.value.slice(0, area.selectionStart);
    const bullet = before.slice(before.lastIndexOf("\n") + 1).match(/^\s*[-•*+]\s+(?=\S)/);
    if (!bullet) return;
    event.preventDefault();
    area.setRangeText("\n" + bullet[0], area.selectionStart, area.selectionEnd, "end");
    area.dispatchEvent(new Event("input", {bubbles:true}));
  } else if (event.target.dataset.editor && event.key==="Enter") {
    event.preventDefault();
    event.target.blur();
  }
});
document.addEventListener("submit", event => {
  const form = event.target;
  if (!["project-form","task-form","templates-form","import-form","plan-form","prices-form","schedule-form","jobtype-form","doc-form","gantt-form"].includes(form.id)) return;
  event.preventDefault();
  const fields = new FormData(form);
  if (form.id==="schedule-form") {
    const start = String(fields.get("start") || "");
    if (!validDate(start)) { notify("Choose a start date.",true); return; }
    let result;
    if (save(data => {
      const project = data.projects.find(item => item.id === form.dataset.id);
      if (!project) throw new Error("Project not found.");
      result = scheduleFromTemplate(project, templateItems(templateKey(project.type, project.team)), start);
    })) { modal.close(); render(); notify("Schedule ready: "+result.added+" task(s) added, "+result.dated+" dated."); }
    return;
  }
  if (form.id==="gantt-form") { saveGanttForm(form.dataset.id, fields); return; }
  if (form.id==="import-form") { commitImport(fields); return; }
  if (form.id==="prices-form") {
    if (save(data => { for (const [key] of PRICE_TABLES) data[key] = parseTaskList(fields.get(key)).filter(item => key !== "prices" || item.price).map(item => item.name+" | "+item.price); })) { flashSaved(); render(); }
    return;
  }
  if (form.id==="plan-form") {
    const date = form.dataset.date, taskId = String(fields.get("task") || "");
    if (!findTask(taskId)) { notify("Choose a task to plan.",true); return; }
    let planned;
    try { planned = parseHours(String(fields.get("hours") || "").trim()); } catch (error) { notify(error.message,true); return; }
    if (save(data => { data.plans.push({id:newId(), date, taskId, hours:planned, note:String(fields.get("note") || "").trim()}); })) { modal.close(); redraw(); planDialog(date); notify("Plan added."); }
    return;
  }
  if (form.id==="doc-form") {
    const title = String(fields.get("title") || "").trim(), path = String(fields.get("path") || "").trim(), note = String(fields.get("note") || "").trim();
    const rev = revisionName(fields.get("rev"));
    if (!title || !path) return;
    if (save(data => { const task = data.projects.flatMap(project => project.tasks).find(item => item.id === form.dataset.task); if (!task) throw new Error("Task not found."); task.docs ??= []; task.docs.unshift({id:newId(), title, path, note, rev, added:today()}); })) { notify("Document saved."); render(); }
    return;
  }
  if (form.id==="jobtype-form") {
    const name = String(fields.get("jobtype") || "").trim();
    if (!name) return;
    if (TEAMS.some(team => team.toLowerCase() === name.toLowerCase())) { notify("That job type already exists.", true); return; }
    if (save(data => { data.jobTypes.push(name); data.templates[name] ??= []; })) { notify("Job type added."); render(); }
    return;
  }
  if (form.id==="templates-form") {
    const templates = {};
    TEMPLATE_KEYS.forEach((type,i) => {
      if (!fields.has("t"+i)) { templates[type] = state.templates[type] ?? []; return; }
      const seen = new Set();
      templates[type] = String(fields.get("t"+i)).split(/\r?\n/).map(line => line.trim()).filter(line => {
        const item = parseTaskLine(line), key = normalized(item.group+">"+item.name);
        if (!item.name || seen.has(key)) return false;
        seen.add(key); return true;
      }).map(line => formatTaskLine(parseTaskLine(line)));
    });
    if (save(data => { data.templates = templates; })) { if (modal.open) modal.close(); render(); flashSaved(); }
    return;
  }
  const name = fields.get("name").trim();
  if (!name) { notify("Enter a name.",true); return; }
  if (form.id==="project-form") {
    const code = fields.get("code").trim();
    if (!code) {notify("Enter a project code.",true); return;}
    const deadline = String(fields.get("deadline") || ""), priority = String(fields.get("priority") || "");
    if (deadline && !validDate(deadline)) { notify("Choose a valid deadline.",true); return; }
    const details = {code, name, type:fields.get("type"), team:TEAMS.includes(fields.get("team")) ? fields.get("team") : TEAMS[0], deadline, priority:PRIORITIES.includes(priority) ? priority : "", rating:fields.get("type") === "LEED BD+C" && RATINGS.includes(fields.get("rating")) ? fields.get("rating") : "", paid:fields.get("paid") === "paid" ? "paid" : ""};
    details.paidDate = details.paid ? String(fields.get("paidDate") || today()) : "";
    const editing = form.dataset.id;
    const parsed = editing ? [] : parseTaskList(taskLines(templateKey(details.type, details.team)));
    const project = {id:newId(), ...details, tasks:parsed.map(item => newTask(item, details.team))};
    if (save(data => {
      if (data.projects.some(item => item.id !== editing && normalized(item.code)===normalized(code))) throw new Error("Project code already exists.");
      if (editing) {
        // đổi Payment của cả dự án thì áp cho mọi đợt
        const old = data.projects.find(item => item.id === editing);
        if (old && old.paid !== details.paid) old.tasks.forEach(task => { delete task.paid; });
        const target = data.projects.find(item => item.id === editing);
        if (!target) throw new Error("Project not found.");
        Object.assign(target, details);
      } else {
        data.projects.push(project);
      }
    })) { modal.close(); if (editing) render(); else openProject(project.id); if (editing) flashSaved(); else notify("Project created."); }
    return;
  }
  const id = form.dataset.id || newId();
  const multiplier = Number(String(fields.get("multiplier")).replace(",","."));
  if (!Number.isFinite(multiplier) || multiplier < 0 || multiplier > MULTIPLIER_MAX) { notify("Enter a multiplier from 0 to "+MULTIPLIER_MAX+".",true); return; }
  if (fields.get("start") && fields.get("due") && fields.get("start") > fields.get("due")) { notify("Start date must be on or before the due date.",true); return; }
  const price = Math.round(Number(String(fields.get("price") || "0").replace(",",".")));
  if (!Number.isFinite(price) || price < 0 || price > 1e9) { notify("Enter a price from 0 to 1,000,000,000.",true); return; }
  const budget = Number(String(fields.get("budget")).replace(",","."));
  if (!validBudget(budget)) { notify("Enter an hour budget from 0 to "+BUDGET_MAX+".",true); return; }
  // không còn ô Progress: giữ số cũ, chọn Done thì tự thành 100
  const progress = fields.get("status") === "Hoàn thành" ? 100 : state.projects.find(item => item.id === projectId)?.tasks.find(item => item.id === id)?.progress ?? 0;
  const group = String(fields.get("group") || "").split(">").map(part => part.trim()).filter(Boolean).join(" > ");
  const task = {id, name, budget, group, progress, after:[], owner:fields.get("owner").trim(), due:fields.get("due"), status:fields.get("status"), multiplier, price:price || priceFor(name, state.projects.find(item => item.id === projectId)?.team), start:fields.get("start")};
  if (save(data => {
    const project = data.projects.find(item=>item.id===projectId);
    if (!project) throw new Error("No projects found.");
    const index=project.tasks.findIndex(item=>item.id===id);
    // trạng thái Paid của task giữ nguyên khi sửa; task mới của dự án Outsource là chưa thu
    if (project.team === "Outsource") {
      const base = task.name.replace(REVISION_SUFFIX, "");
      task.group = revisionName(task.group);
      if (isRevision(task.group)) {
        // dự án chưa chia revision: việc đang có là Rev01
        if (!project.tasks.some(item => isRevision(item.group))) for (const item of project.tasks) if (!item.group && item.id !== id) { item.group = "Rev01"; item.name += " · Rev01"; }
        task.name = base + " · " + task.group;
      } else if (!task.group) task.name = base;
      if (!price) task.price = priceFor(base, project.team) || VERSION_PRICES[base] || 0;
      if (index<0) { for (const item of project.tasks) item.paid ??= project.paid; task.paid = ""; project.paid = ""; project.paidDate = ""; }
    }
    if (index>=0 && project.tasks[index].charge != null) {
      const typed = String(fields.get("charge") ?? "").trim().replace(",","."), value = Number(typed);
      if (typed && !(value >= 0 && value <= 100000)) throw new Error("Enter charge hours from 0.");
      if (typed) task.charge = value;
      if (project.tasks[index].chargeDate) task.chargeDate = project.tasks[index].chargeDate;
    }
    if (index>=0) task.after = project.tasks[index].after ?? [];
    if (index>=0 && project.tasks[index].paid !== undefined) task.paid = project.tasks[index].paid;
    syncTask(task, index<0 ? {} : project.tasks[index]);
    if (index<0) project.tasks.push(task); else project.tasks[index]=task;
    const need = earliestStart(project, task);
    if (need && task.start && task.due && task.start < need && task.status !== "Hoàn thành") placeTask(task, need, taskDays(task));
    pushSuccessors(project, id);
  })) {
    modal.close(); if (projectTab !== "gantt" && page === "project") { taskDetail=id; projectTab="tasks"; } redraw(); flashSaved();
  }
});
// Close dialogs by clicking outside the box (Esc already works on a native dialog)
let pressedOutside = false;
const outsideBox = event => { const box = modal.getBoundingClientRect(); return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom; };
modal.addEventListener("mousedown", event => { pressedOutside = event.target === modal && outsideBox(event); });
modal.addEventListener("click", event => { if (pressedOutside && event.target === modal && outsideBox(event)) modal.close(); pressedOutside = false; });
modal.addEventListener("close", () => {
  pickerTarget = undefined;
  if (dialogReturn?.isConnected) dialogReturn.focus();
});
restoreFile.addEventListener("change", async () => {
  const file = restoreFile.files[0];
  restoreFile.value = "";
  if (!file) return;
  try {
    const restored = validateState(JSON.parse(await file.text()));
    if (modal.open) {
      modal.close();
      if (dialogReturn?.isConnected) dialogReturn.focus();
    }
    openDialog("Restore timesheet",'<p>Replace current data with backup <strong>'+e(file.name)+'</strong>.</p>'+
      '<div class="dialog-actions">'+button("Cancel","cancel")+'<button class="btn primary" id="confirm-restore">Restore</button></div>');
    document.querySelector("#confirm-restore").addEventListener("click", () => {
      if (save(data=>Object.assign(data,restored),true)) {
        modal.close(); drafts = {}; page="timesheet"; render(); notify("Data restored.");
      }
    });
  } catch { notify("Could not read a valid Timesheet backup file.",true); }
});
window.addEventListener("storage", event => {
  if (event.key!==STORAGE_KEY || !event.newValue) return;
  try {
    state = validateState(JSON.parse(event.newValue));
    loadError = undefined;
    render();
  } catch (error) {loadError = error; notify("A data change could not be read.",true);}
});
window.addEventListener("beforeunload", event => {
  if (anyDirty()) { event.preventDefault(); event.returnValue = ""; }
});
document.addEventListener("input", event => {
  if (event.target.id !== "doc-search") return;
  const q = event.target.value.trim().toLowerCase();
  document.querySelectorAll(".docs-tab .doc-item").forEach(item => { item.hidden = q && !item.dataset.text.includes(q); });
  document.querySelectorAll(".docs-tab .doc-rev").forEach(group => { group.hidden = !group.querySelector(".doc-item:not([hidden])"); });
});
// the status box takes its colour the moment a status is picked
document.addEventListener("change", event => {
  const box = event.target.closest?.(".status-select");
  if (!box) return;
  box.classList.remove("green","blue","amber","red");
  const tone = statusTone(box.value);
  if (tone) box.classList.add(tone);
});
applyTheme(initialTheme());
render();
if (loadError) notify("Stored data could not be read. Open Backup & restore to restore from a JSON file.",true);

// ---------- bấm tiêu đề cột để sắp xếp A→Z / Z→A (mọi bảng, giữ lại khi vẽ lại) ----------
(() => {
  const chosen = new Map();   // tiêu đề của bảng → {col, dir}
  const heads = table => [...(table.tHead?.rows[0]?.cells || [])];
  const idOf = table => heads(table).map(th => th.textContent.replace(/[▲▼]/g, '').trim()).join('|');
  const valueOf = cell => {
    if (!cell) return '';
    const control = cell.querySelector('select,input');
    let text = control ? (control.tagName === 'SELECT' ? control.selectedOptions[0]?.text || '' : control.value) : cell.textContent;
    text = text.trim();
    const date = text.match(/(\d{2})\/(\d{2})\/(\d{4})/);
    if (date) return date[3] + date[2] + date[1];
    return text.replace(/(\d),(?=\d{3})/g, '$1');
  };
  const compare = (a, b) => a.localeCompare(b, 'vi', { numeric: true, sensitivity: 'base' });
  function apply(table) {
    const state = chosen.get(idOf(table));
    if (!state || !table.tBodies[0]) return;
    heads(table).forEach((th, i) => {
      const mark = i === state.col ? (state.dir > 0 ? ' ▲' : ' ▼') : '';
      let span = th.querySelector('.sort-mark');
      if (!span) { span = document.createElement('span'); span.className = 'sort-mark'; th.append(span); }
      if (span.textContent !== mark) span.textContent = mark;
    });
    // dòng tiêu đề đợt / dòng tổng đứng yên, chỉ xếp các dòng giữa chúng
    const body = table.tBodies[0], rows = [...body.rows], order = [];
    let run = [];
    const flush = () => { order.push(...run.sort((a, b) => state.dir * compare(valueOf(a.cells[state.col]), valueOf(b.cells[state.col])))); run = []; };
    rows.forEach(row => { if (row.querySelector('th') || row.classList.contains('total-row') || row.querySelector('strong') && row.cells[0].textContent.trim() === 'Total') { flush(); order.push(row); } else run.push(row); });
    flush();
    if (order.some((row, i) => row !== rows[i])) body.append(...order);
  }
  document.addEventListener('click', event => {
    const th = event.target.closest('thead th');
    const table = th?.closest('table');
    if (!table || !th.textContent.trim()) return;
    const id = idOf(table), old = chosen.get(id);
    chosen.set(id, { col: th.cellIndex, dir: old?.col === th.cellIndex ? -old.dir : 1 });
    apply(table);
  });
  const watch = () => observer.observe(document.body, { childList: true, subtree: true });
  const observer = new MutationObserver(() => { observer.disconnect(); document.querySelectorAll('table').forEach(apply); watch(); });
  const style = document.createElement('style');
  style.textContent = 'thead th { cursor:pointer; user-select:none; }';
  document.head.append(style);
  watch();
})();
