/* Tính toán y hệt công thức trong Excel template (sheet Energy Calculation + LEED - Solar). */
(function (root) {
  'use strict';
  const RATINGS = ['NC', 'CS', 'School', 'Healthcare'];

  /* Số hợp lệ hoặc null (tương đương ô "-" trong Excel) */
  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (v === undefined || v === null) return null;
    const s = String(v).trim().replace(/,/g, '');
    if (s === '' || s === '-') return null;
    const n = Number(s);
    return isFinite(n) ? n : null;
  }
  const pick = (v, d) => (num(v) === null ? d : num(v));
  const mul = (...a) => (a.some(x => x === null) ? null : a.reduce((p, x) => p * x, 1));
  const sum = a => a.reduce((p, x) => p + (x || 0), 0);
  const ratio = (a, b) => (b ? a / b : 0);
  /* ROUNDUP(x,0) của Excel với x >= 0, bỏ qua sai số dấu phẩy động */
  const roundUp = x => Math.ceil(Number(x.toPrecision(15)));

  function findZone(meta, name) {
    const key = String(name || '').trim().toLowerCase();
    return key ? meta.zones.find(z => z.name.trim().toLowerCase() === key) || null : null;
  }

  /* Office: 2.5 x Area + 0.3 x People; loại khác: Rp x People + Ra x Area */
  function autoLps(z, area, people) {
    return /^office -/i.test(z.name.trim()) ? z.rp * area + z.ra * people : z.rp * people + z.ra * area;
  }

  function calcRows(rows, meta) {
    let prevF = null, prevG = null;
    return rows.map(r => {
      const z = findZone(meta, r.zone);
      const D = num(r.gfa);
      const o = { used: D !== null, D };
      o.F = pick(r.hours, D !== null ? prevF : null);
      o.G = pick(r.days, D !== null ? prevG : null);
      prevF = o.F; prevG = o.G;
      o.E = pick(r.people, D !== null && z ? roundUp(D * z.density / 100) : null);
      o.H = z ? z.lpd : null;
      o.I = pick(r.lpdProp, D !== null ? o.H : null);
      o.J = pick(r.lightFactor, D !== null ? 0.8 : null);
      o.K = num(r.equip);
      o.L = pick(r.equipFactor, D !== null ? 0.8 : null);
      o.M = num(r.coolBaseW); o.N = num(r.coolBaseCop);
      o.O = num(r.coolPropW); o.P = num(r.coolPropCop);
      o.Q = pick(r.coolFactor, 0.45);
      o.R = pick(r.lps, D !== null && z ? autoLps(z, D, o.E || 0) : null);
      o.S = o.R === null ? null : o.R * 2.26 / 1000;
      o.T = o.R;
      o.fanRatio = pick(r.fanRatio, 0.95);
      o.U = o.S === null ? null : o.S * o.fanRatio;
      o.V = pick(r.ventFactor, D !== null ? 1 : null);

      const kwh = v => (v === null ? null : v / 1000);
      o.W = kwh(mul(D, o.H, o.J, o.F, o.G));
      o.X = kwh(mul(D, o.K, o.L, o.F, o.G));
      o.Y = o.N ? kwh(mul(o.M, D, o.F, o.G, o.Q, 1 / o.N)) : null;
      o.Z = mul(o.S, o.V, o.F, o.G);
      o.AA = kwh(mul(D, o.I, o.J, o.F, o.G));
      o.AB = o.X;
      o.AC = o.P ? kwh(mul(o.O, D, o.F, o.G, o.Q, 1 / o.P)) : null;
      o.AD = mul(o.U, o.V, o.F, o.G);
      return o;
    });
  }

  function countPoints(table, rating, saving) {
    return table.thresholds[rating].filter(t => typeof t === 'number' && t <= saving + 1e-6).length;
  }
  function meetsPrereq(meta, rating, saving) {
    return saving + 1e-6 >= meta.t1.prereq[rating] && saving + 1e-6 >= meta.t2.prereq[rating];
  }
  function targetSaving(meta, rating, points) {
    const col = meta.t3[rating];
    const count = col.filter(v => typeof v === 'number').length;
    const i = Math.max(1, Math.min(Math.trunc(points || 0), count));
    return col[i - 1];
  }

  function hvacSystem(type, heating, area, floors) {
    const fossil = heating === 'Fossil fuel';
    if (type === 'Heated-only storage') return fossil ? 'System 9 - Heating & Ventilation' : 'System 10 - Heating & Ventilation';
    if (type === 'Residential') return fossil ? 'System 1 - PTAC' : 'System 2 - PTHP';
    if (area <= 0) return 'No conditioned area';
    if (area > 14000 || (floors !== null && floors > 5)) return fossil ? 'System 7 - VAV w/ Reheat' : 'System 8 - VAV w/ PFP Boxes';
    if (floors === null) return 'Enter number of floors';
    if (floors <= 3 && area < 2300) return fossil ? 'System 3 - PSZ-AC' : 'System 4 - PSZ-HP';
    return fossil ? 'System 5 - Packaged VAV w/ Reheat' : 'System 6 - Packaged VAV w/ PFP';
  }

  function calcEnergy(data, meta) {
    const g = data.general;
    const rows = calcRows(data.rows, meta);
    const col = k => sum(rows.map(r => r[k]));
    const rating = RATINGS.includes(g.rating) ? g.rating : 'CS';
    const endUse = [
      { name: 'Lighting', base: col('W'), prop: col('AA') },
      { name: 'Equipment', base: col('X'), prop: col('AB') },
      { name: 'Cooling', base: col('Y'), prop: col('AC') },
      { name: 'Ventilation', base: col('Z'), prop: col('AD') },
      { name: 'Other', base: num(g.otherProcess) || 0, prop: num(g.otherProcess) || 0 },
    ];
    const base = sum(endUse.map(e => e.base));
    const prop = sum(endUse.map(e => e.prop));
    endUse.forEach(e => { e.share = ratio(e.prop, prop); });

    const gfa = col('D');
    const people = col('E');
    const conditioned = sum(rows.map(r => (r.M !== null && r.M > 0 ? r.D : 0)));
    const saving = ratio(base - prop, base);
    const points = base === 0 ? '-' : !meetsPrereq(meta, rating, saving) ? 'Prerequisite NOT met'
      : countPoints(meta.t1, rating, saving) + countPoints(meta.t2, rating, saving);

    const tmax = num(g.tmax);
    const target = targetSaving(meta, rating, num(g.pointTarget));
    const solarKwp = tmax ? roundUp(Math.max(0, prop - (1 - target) * base) / tmax) : 0;
    const solarCover = ratio(solarKwp * (tmax || 0), prop);
    const savingSolar = ratio(base - prop + solarKwp * (tmax || 0), base);
    const pointsSolar = countPoints(meta.t1, rating, savingSolar) + countPoints(meta.t2, rating, savingSolar);

    return {
      rows, endUse, base, prop, saving, points, rating, target, solarKwp, solarCover, savingSolar, pointsSolar,
      maxPoints: meta.t3[rating].filter(v => typeof v === 'number').length,
      gfa, people, conditioned, nonConditioned: Math.max(0, gfa - conditioned),
      system: hvacSystem(g.buildingType, g.heating, conditioned, num(g.floors)),
    };
  }

  function calcSolar(s, meta) {
    const rating = s.rating === 'CS' ? 'CS' : 'NC';
    const base = num(s.base), prop = num(s.prop), tmax = num(s.tmax);
    const pts = sv => (meetsPrereq(meta, rating, sv) ? countPoints(meta.t1, rating, sv) + countPoints(meta.t2, rating, sv) : 0);
    const saving = base && prop !== null ? 1 - prop / base : 0;
    const target = targetSaving(meta, rating, Math.min(num(s.pointTarget) || 0, 18));
    const withRe = base === null ? 0 : (1 - target) * base;
    const onSite = base === null || prop === null ? 0 : Math.max(0, prop - withRe);
    const cover = ratio(onSite, prop || 0);
    const kwp = tmax ? roundUp(onSite / tmax) : 0;
    const savingPv = base && prop !== null ? (base - prop + kwp * (tmax || 0)) / base : 0;
    const energyPv = prop === null ? 0 : Math.max(0, prop - kwp * (tmax || 0));
    return {
      base: base || 0, prop: prop || 0, energyPv, savingPv,
      rating, saving, target, withRe, onSite, cover, kwp,
      area: kwp * 7, cost: kwp * (num(s.cost) || 0),
      points: base && prop !== null ? pts(saving) : 0,
      pointsPv: pts(savingPv),
    };
  }

  const api = { num, findZone, calcRows, calcEnergy, calcSolar, RATINGS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Calc = api;
})(this);
