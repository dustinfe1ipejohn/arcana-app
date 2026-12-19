// Project schedule (Gantt). A job's first plan is built from the answers to its job questions by editable rules,
// inside the window its proposal promised (4 to 6 weeks = 2 weeks shop drawings / PM + 4 weeks fabrication).
// After that the tasks are edited by hand on the project card; every change is written to the job's shop log.
import { query } from './db.js';
import { normalizeChecks } from './proposalModel.js';

export class GanttError extends Error {}

export const PHASES = {
  pm: 'PM / setup', design: 'Drawings / design', approval: 'Client approval', material: 'Material / outside parts',
  fab: 'Fabrication', finish: 'Finish', exit: 'Exit', admin: 'Admin',
};
// Order used when a rule says "after phase X" and that phase has no tasks on this job: fall back to the one before.
const PHASE_CHAIN = ['pm', 'design', 'approval', 'material', 'fab', 'finish', 'exit'];

export const DEFAULT_WINDOWS = [
  ['3 to 4 weeks', 1, 3], ['4 to 6 weeks', 2, 4], ['6 to 8 weeks', 2, 6], ['8+ weeks', 3, 7],
];
// [when_key, when_val, title, phase, days, place, ref, fill]
export const DEFAULT_RULES = [
  ['', '', 'Project setup + PM', 'pm', 1, 'start', '', false],
  ['measure', 'ARCANA measures', 'Site measure', 'design', 1, 'start', '', false],
  ['measure', 'Template needed', 'Site template', 'design', 2, 'start', '', false],
  ['drawings', 'By ARCANA', 'Shop drawings', 'design', 5, 'after', 'Project setup + PM', false],
  ['drawings', 'By ARCANA', 'Client approval: shop drawings', 'approval', 2, 'after', 'Shop drawings', false],
  ['drawings', 'Client Provided', 'Review client drawings', 'design', 2, 'after', 'Project setup + PM', false],
  ['samples', 'Samples Needed', 'Finish samples', 'design', 4, 'after', 'Project setup + PM', false],
  ['samples', 'Samples Needed', 'Client approval: samples', 'approval', 2, 'after', 'Finish samples', false],
  ['mockup', 'In shop Mockup', 'Mockup', 'design', 3, 'after', 'Client approval: shop drawings', false],
  ['mockup', 'In shop Mockup', 'Client approval: mockup', 'approval', 2, 'after', 'Mockup', false],
  ['', '', 'Cut list + order material', 'material', 2, 'after_phase', 'approval', false],
  ['processes', 'Prefinishing', 'Prefinish stock (out)', 'material', 3, 'after', 'Cut list + order material', false],
  ['processes', 'Lasercutting', 'Outside parts: laser cutting', 'material', 5, 'after', 'Cut list + order material', false],
  ['processes', 'Waterjetting', 'Outside parts: waterjet', 'material', 5, 'after', 'Cut list + order material', false],
  ['processes', 'Tube Laser', 'Outside parts: tube laser', 'material', 5, 'after', 'Cut list + order material', false],
  ['processes', 'Brakeforming', 'Outside parts: bending', 'material', 5, 'after', 'Cut list + order material', false],
  ['', '', 'Fabrication', 'fab', 15, 'after', 'Cut list + order material', true],
  ['processes', 'Powdercoating', 'Powder coat (out)', 'finish', 5, 'after', 'Fabrication', false],
  ['processes', 'Anodizing', 'Anodize (out)', 'finish', 5, 'after', 'Fabrication', false],
  ['finish', 'Custom Finish', 'Custom finish', 'finish', 3, 'after', 'Fabrication', false],
  ['exit', 'Client Pickup', 'Client pickup', 'exit', 1, 'after_phase', 'finish', false],
  ['exit', 'Delivery', 'Delivery', 'exit', 1, 'after_phase', 'finish', false],
  ['exit', 'Installation', 'Installation', 'exit', 1, 'after_phase', 'finish', false],
  ['exit', 'Crated Shipment', 'Crate + photos', 'exit', 2, 'after_phase', 'finish', false],
  ['exit', 'Crated Shipment', 'Crater pickup', 'exit', 1, 'after', 'Crate + photos', false],
  ['coi', 'Required', 'Get COI issued', 'admin', 3, 'before', 'Installation', false],
  ['weld', 'Yes', 'On-site welding prep', 'admin', 1, 'before', 'Installation', false],
];

// ---------- Work-day dates (Mon–Fri) ----------
const T = (ymd) => new Date(ymd + 'T12:00:00Z');
const Y = (d) => d.toISOString().slice(0, 10);
// Shop closures (non-repeating shop events with "closed" in the name) are not work days.
let CLOSED = new Set();
const isWork = (ymd) => { const g = T(ymd).getUTCDay(); return g !== 0 && g !== 6 && !CLOSED.has(ymd); };
export async function loadClosures() {
  const r = (await query(`select to_char(day, 'YYYY-MM-DD') as d, to_char(coalesce(end_day, day), 'YYYY-MM-DD') as e from shop_events where not weekly and title ilike '%closed%'`)).rows;
  const s = new Set(); for (const x of r) for (let d = x.d; d <= x.e; d = plus(d, 1)) s.add(d);
  CLOSED = s; return s;
}
const plus = (ymd, n) => { const d = T(ymd); d.setUTCDate(d.getUTCDate() + n); return Y(d); };
export const onWork = (ymd) => { let d = ymd; while (!isWork(d)) d = plus(d, 1); return d; };
const nextWork = (ymd) => onWork(plus(ymd, 1));
const prevWork = (ymd) => { let d = plus(ymd, -1); while (!isWork(d)) d = plus(d, -1); return d; };
// The last day of a task that starts on `start` and lasts `days` work days.
export const endAfter = (start, days) => { let d = onWork(start); for (let i = 1; i < Math.max(1, days); i++) d = nextWork(d); return d; };
export const workDays = (a, b) => { if (b < a) return 0; let n = 0; for (let d = a; d <= b; d = plus(d, 1)) if (isWork(d)) n++; return n; };
const nyDay = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(ts));
const fmt = (ymd) => T(ymd).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

// ---------- Rules and windows ----------
export async function rules() {
  let r = (await query(`select * from gantt_rules order by sort, id`)).rows;
  if (!r.length) {
    let s = 0;
    for (const x of DEFAULT_RULES) await query(`insert into gantt_rules (sort, when_key, when_val, title, phase, days, place, ref, fill) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [s += 10, ...x]);
    r = (await query(`select * from gantt_rules order by sort, id`)).rows;
  }
  return r;
}
export async function windows() {
  let w = (await query(`select * from gantt_windows`)).rows;
  if (!w.length) {
    for (const x of DEFAULT_WINDOWS) await query(`insert into gantt_windows (timeline, design_weeks, fab_weeks) values ($1,$2,$3) on conflict do nothing`, x);
    w = (await query(`select * from gantt_windows`)).rows;
  }
  const order = DEFAULT_WINDOWS.map((x) => x[0]);
  return w.sort((a, b) => (order.indexOf(a.timeline) + 99 * (order.indexOf(a.timeline) < 0)) - (order.indexOf(b.timeline) + 99 * (order.indexOf(b.timeline) < 0)));
}
const windowFor = (ws, timeline) => ws.find((w) => w.timeline === timeline) || ws.find((w) => w.timeline === '4 to 6 weeks') || { design_weeks: 2, fab_weeks: 4 };

const matches = (r, k) => {
  if (!r.when_key) return true;
  const v = k[r.when_key];
  return Array.isArray(v) ? v.includes(r.when_val) : v === r.when_val;
};

// Lays out the tasks for one job. Pure: answers + rules + window + start day in, tasks out.
// Fabrication (the "fill" rule) gets the fabrication window minus whatever finish and exit tasks follow it,
// so a 4 to 6 week job lands about 6 weeks out unless approvals run long, and then the slip shows.
export function plan(checks, ruleRows, win, start) {
  const k = normalizeChecks(checks || {});
  const day0 = onWork(start);
  const used = ruleRows.filter((r) => r.active && matches(r, k));
  const out = [];
  const endOf = (title) => out.filter((t) => t.title === title).map((t) => t.end).sort().pop();
  const startOf = (title) => out.filter((t) => t.title === title).map((t) => t.start).sort()[0];
  const endOfPhase = (ph) => {
    for (let i = PHASE_CHAIN.indexOf(ph); i >= 0; i--) { const e = out.filter((t) => t.phase === PHASE_CHAIN[i]).map((t) => t.end).sort().pop(); if (e) return e; }
    return null;
  };
  const fabDays = win.fab_weeks * 5;
  const place = (r, days) => {
    let s = day0;
    if (r.place === 'after') {
      const e = endOf(r.ref);
      const ref = ruleRows.find((x) => x.title === r.ref);
      const alt = !e && ref ? endOfPhase(ref.phase) : null; // the task it follows isn't on this job: follow its phase
      if (e || alt) s = nextWork(e || alt);
    } else if (r.place === 'after_phase') { const e = endOfPhase(r.ref); if (e) s = nextWork(e); }
    return { title: r.title, phase: r.phase, start: s, end: endAfter(s, days), rule_id: r.id, fill: r.fill };
  };
  const later = [];
  for (const r of used) {
    if (r.place === 'before') { later.push(r); continue; }
    out.push(place(r, r.fill ? fabDays : Math.max(1, r.days)));
  }
  // Fit fabrication: its window covers fabrication plus the finish/exit tasks after it.
  const fill = out.find((t) => t.fill);
  if (fill) {
    const after = out.filter((t) => t.start > fill.end);
    const lastEnd = out.map((t) => t.end).sort().pop();
    const tail = after.length ? workDays(nextWork(fill.end), lastEnd) : 0;
    const want = Math.max(5, fabDays - tail);
    const oldEnd = fill.end;
    fill.end = endAfter(fill.start, want);
    const shift = workDays(fill.start, fill.end) - workDays(fill.start, oldEnd);
    if (shift) for (const t of after) {
      const len = workDays(t.start, t.end);
      let s = t.start;
      if (shift > 0) for (let i = 0; i < shift; i++) s = nextWork(s); else for (let i = 0; i < -shift; i++) s = prevWork(s);
      t.start = s; t.end = endAfter(s, len);
    }
  }
  for (const r of later) {
    const s0 = startOf(r.ref);
    if (!s0) continue; // nothing to come before (e.g. no installation on this job)
    let e = prevWork(s0); let s = e;
    for (let i = 1; i < Math.max(1, r.days); i++) s = prevWork(s);
    if (s < day0) { s = day0; if (e < s) e = s; }
    out.push({ title: r.title, phase: r.phase, start: s, end: e, rule_id: r.id });
  }
  out.sort((a, b) => a.start.localeCompare(b.start) || PHASE_CHAIN.indexOf(a.phase) - PHASE_CHAIN.indexOf(b.phase));
  return { tasks: out.map(({ fill: _f, ...t }) => t), target: endAfter(day0, (win.design_weeks + win.fab_weeks) * 5), start: day0 };
}

// ---------- One project's schedule ----------
async function projectBasics(id) {
  const p = (await query(`select p.id, p.code, p.name, p.deposit_at, p.kickoff, to_char(p.deadline, 'YYYY-MM-DD') as deadline, p.inquiry_id, p.checks as own_checks from projects p where p.id = $1`, [id])).rows[0];
  if (!p) throw new GanttError('That project no longer exists.');
  let checks = {}, timeline = '';
  if (p.inquiry_id) {
    const r = (await query(`select sent_data, data from proposals where inquiry_id = $1`, [p.inquiry_id])).rows[0];
    try { const d = JSON.parse(r?.sent_data || r?.data || 'null'); checks = d?.checks || {}; timeline = d?.timeline || ''; } catch {}
  }
  // Answers corrected on the project card win over the signed proposal's.
  if (p.own_checks) { try { checks = JSON.parse(p.own_checks) || checks; } catch {} }
  const start = p.deposit_at ? nyDay(p.deposit_at) : p.kickoff ? new Date(p.kickoff).toISOString().slice(0, 10) : nyDay(Date.now());
  return { ...p, checks, timeline, start };
}

const rowsOf = async (id) => (await query(
  `select id, title, phase, to_char(start_day, 'YYYY-MM-DD') as start, to_char(end_day, 'YYYY-MM-DD') as "end", sort, done, rule_id, edited
     from project_tasks where project_id = $1 order by sort, start_day, id`, [id])).rows;

export async function schedule(id) {
  const p = await projectBasics(id);
  const [ws, rs] = await Promise.all([windows(), rules(), loadClosures()]);
  const win = windowFor(ws, p.timeline);
  const tasks = await rowsOf(id);
  const suggested = tasks.length ? null : plan(p.checks, rs, win, p.start);
  return { project: { id: p.id, code: p.code, name: p.name, deadline: p.deadline, start: onWork(p.start), timeline: p.timeline, deposit: p.deposit_at ? nyDay(p.deposit_at) : null }, window: win, tasks, suggested,
    target: endAfter(onWork(p.start), (win.design_weeks + win.fab_weeks) * 5) };
}

const log = (id, who, body) => query(`insert into project_events (project_id, who, body) values ($1,$2,$3)`, [id, who, body]);
const clean = (s, n = 120) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

// op: build (from the rules; keeps finished tasks), add, update, delete. Returns the fresh task list.
export async function taskAct(projectId, b, who) {
  const id = Number(projectId);
  const p = await projectBasics(id);
  await loadClosures();
  if (b.op === 'build') {
    const [ws, rs] = await Promise.all([windows(), rules()]);
    const { tasks } = plan(p.checks, rs, windowFor(ws, p.timeline), p.start);
    const keep = (await query(`select title from project_tasks where project_id = $1 and done`, [id])).rows.map((r) => r.title);
    await query(`delete from project_tasks where project_id = $1 and not done`, [id]);
    let s = 0;
    for (const t of tasks) if (!keep.includes(t.title)) await query(`insert into project_tasks (project_id, title, phase, start_day, end_day, sort, rule_id, updated_by) values ($1,$2,$3,$4,$5,$6,$7,$8)`, [id, t.title, t.phase, t.start, t.end, s += 10, t.rule_id, who]);
    await log(id, who, `Schedule built from the job questions (${p.timeline || 'no timeline on the proposal, used 4 to 6 weeks'}): ${tasks.length} tasks, ${fmt(tasks[0]?.start || p.start)} – ${fmt(tasks.map((t) => t.end).sort().pop() || p.start)}`);
  } else if (b.op === 'add') {
    const title = clean(b.title) || 'New task';
    const start = isYmd(b.start) ? onWork(b.start) : onWork(nyDay(Date.now()));
    const end = isYmd(b.end) && b.end >= start ? b.end : endAfter(start, 3);
    const phase = PHASES[b.phase] ? b.phase : 'fab';
    const s = (await query(`select coalesce(max(sort), 0) + 10 as s from project_tasks where project_id = $1`, [id])).rows[0].s;
    await query(`insert into project_tasks (project_id, title, phase, start_day, end_day, sort, edited, updated_by) values ($1,$2,$3,$4,$5,$6,true,$7)`, [id, title, phase, start, end, s, who]);
    await log(id, who, `Schedule: added "${title}" ${fmt(start)} – ${fmt(end)}`);
  } else if (b.op === 'update') {
    const t = (await query(`select id, title, phase, done, to_char(start_day, 'YYYY-MM-DD') as start, to_char(end_day, 'YYYY-MM-DD') as "end" from project_tasks where id = $1 and project_id = $2`, [Number(b.id), id])).rows[0];
    if (!t) throw new GanttError('That task is gone. Reload the page.');
    const n = { title: b.title != null ? clean(b.title) || t.title : t.title, phase: PHASES[b.phase] ? b.phase : t.phase, done: b.done != null ? !!b.done : t.done,
      start: isYmd(b.start) ? b.start : t.start, end: isYmd(b.end) ? b.end : t.end };
    if (n.end < n.start) throw new GanttError('A task has to end on or after the day it starts.');
    await query(`update project_tasks set title = $1, phase = $2, done = $3, start_day = $4, end_day = $5, edited = true, updated_by = $6, updated_at = now() where id = $7`,
      [n.title, n.phase, n.done, n.start, n.end, who, t.id]);
    const said = [];
    // A task that now ends later (or sooner) pushes the unfinished tasks that started after it by the same work days.
    if (b.push !== false && n.end !== t.end) {
      const shift = n.end > t.end ? workDays(nextWork(t.end), n.end) : -workDays(nextWork(n.end), t.end);
      const after = (await query(`select id, to_char(start_day, 'YYYY-MM-DD') as start, to_char(end_day, 'YYYY-MM-DD') as "end" from project_tasks where project_id = $1 and id <> $2 and not done and start_day > $3`, [id, t.id, t.end])).rows;
      for (const a of after) {
        const len = workDays(a.start, a.end); let st = a.start;
        if (shift > 0) for (let i = 0; i < shift; i++) st = nextWork(st); else for (let i = 0; i < -shift; i++) st = prevWork(st);
        await query(`update project_tasks set start_day = $1, end_day = $2, updated_by = $3, updated_at = now() where id = $4`, [st, endAfter(st, len), who, a.id]);
      }
      if (shift && after.length) said.push(`${after.length} later task${after.length === 1 ? '' : 's'} moved ${Math.abs(shift)} work day${Math.abs(shift) === 1 ? '' : 's'} ${shift > 0 ? 'later' : 'sooner'}`);
    }
    if (n.title !== t.title) said.push(`renamed "${t.title}" to "${n.title}"`);
    if (n.start !== t.start || n.end !== t.end) said.push(`"${n.title}" now ${fmt(n.start)} – ${fmt(n.end)} (was ${fmt(t.start)} – ${fmt(t.end)})`);
    if (n.done !== t.done) said.push(`"${n.title}" ${n.done ? 'done' : 'not done'}`);
    if (n.phase !== t.phase) said.push(`"${n.title}" moved to ${PHASES[n.phase]}`);
    if (said.length) await log(id, who, `Schedule: ${said.join('; ')}`);
  } else if (b.op === 'delete') {
    const t = (await query(`delete from project_tasks where id = $1 and project_id = $2 returning title`, [Number(b.id), id])).rows[0];
    if (t) await log(id, who, `Schedule: removed "${t.title}"`);
  } else throw new GanttError('Unknown step.');
  return rowsOf(id);
}

// ---------- For the dashboard: one throughline per active job ----------
// Jobs with a schedule use its first and last task; jobs without one use deposit → deadline (shown dashed).
export async function throughlines(from, to) {
  const ps = (await query(
    `select p.id, p.code, p.name, p.deposit_at, p.kickoff, to_char(p.deadline, 'YYYY-MM-DD') as deadline,
            to_char(min(t.start_day), 'YYYY-MM-DD') as t0, to_char(max(t.end_day), 'YYYY-MM-DD') as t1
       from projects p left join project_tasks t on t.project_id = p.id
      where p.stage not in ('done','paid')
      group by p.id order by p.code nulls last, p.id`)).rows;
  const lines = [];
  for (const p of ps) {
    const planned = !!p.t0;
    const start = planned ? p.t0 : p.deposit_at ? nyDay(p.deposit_at) : null;
    const end = planned ? p.t1 : p.deadline;
    if (!start || !end || end < from || start > to) continue;
    const tasks = planned ? (await query(`select title, phase, done, to_char(start_day, 'YYYY-MM-DD') as start, to_char(end_day, 'YYYY-MM-DD') as "end" from project_tasks where project_id = $1 and end_day >= $2 and start_day <= $3 order by start_day`, [p.id, from, to])).rows : [];
    lines.push({ id: p.id, code: p.code || '', name: p.name, start, end, deadline: p.deadline, planned, late: !!(planned && p.deadline && p.t1 > p.deadline), tasks });
  }
  return lines;
}

// ---------- Rules editor ----------
export async function saveRules(list, wins) {
  if (!Array.isArray(list)) throw new GanttError('Nothing to save.');
  const rows = list.map((r, i) => ({
    sort: (i + 1) * 10, when_key: clean(r.when_key, 40), when_val: r.when_key ? clean(r.when_val, 80) : '', title: clean(r.title), phase: PHASES[r.phase] ? r.phase : 'fab',
    days: Math.min(120, Math.max(1, Math.round(Number(r.days) || 1))), place: ['start', 'after', 'after_phase', 'before'].includes(r.place) ? r.place : 'start',
    ref: clean(r.ref), fill: !!r.fill, active: r.active !== false,
  })).filter((r) => r.title);
  if (rows.filter((r) => r.fill && r.active).length > 1) throw new GanttError('Only one task can fill the fabrication window.');
  for (const r of rows) if ((r.place === 'after' || r.place === 'before') && !rows.some((x) => x.title === r.ref)) throw new GanttError(`"${r.title}" follows "${r.ref || '(nothing)'}", which isn't a task in the rules.`);
  await query(`delete from gantt_rules`);
  for (const r of rows) await query(`insert into gantt_rules (sort, when_key, when_val, title, phase, days, place, ref, fill, active) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [r.sort, r.when_key, r.when_val, r.title, r.phase, r.days, r.place, r.ref, r.fill, r.active]);
  if (Array.isArray(wins)) for (const w of wins) {
    const d = Math.max(0, Math.min(20, Math.round(Number(w.design_weeks) || 0))), f = Math.max(1, Math.min(40, Math.round(Number(w.fab_weeks) || 1)));
    if (clean(w.timeline, 60)) await query(`insert into gantt_windows (timeline, design_weeks, fab_weeks) values ($1,$2,$3) on conflict (timeline) do update set design_weeks = $2, fab_weeks = $3`, [clean(w.timeline, 60), d, f]);
  }
}
export async function resetRules() { await query(`delete from gantt_rules`); await query(`delete from gantt_windows`); }
