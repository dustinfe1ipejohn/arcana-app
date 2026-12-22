// How far along each job is, for the Active projects list: the furthest step reached on
// Signed → Deposit → Drawings → Approvals → Fabrication → Out the door → Invoiced → Paid.
// A later step reached counts every step before it, so an unticked box doesn't make a finished job look new.
// Drawings and Approvals are skipped for jobs whose schedule has none.
import { query } from './db.js';

export const STEPS = ['Signed', 'Deposit', 'Drawings', 'Approvals', 'Fabrication', 'Out the door', 'Invoiced', 'Paid'];
const PHASE_STEP = { design: 2, approval: 3, fab: 4, finish: 4, exit: 5 };
const day = (d) => new Date(d).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' });
const short = (s, n = 70) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };

export async function listStatus(ids) {
  if (!ids.length) return {};
  const tasks = (await query(`select project_id, phase, done, title, sort, start_day from project_tasks where project_id = any($1) order by project_id, start_day, sort, id`, [ids])).rows;
  const notes = (await query(`select distinct on (thread_id) thread_id as id, at, body from log_notes where thread_kind = 'project' and status = 'ready' and coalesce(body, '') <> '' and thread_id = any($1) order by thread_id, at desc`, [ids])).rows;
  const evs = (await query(`select distinct on (project_id) project_id as id, at, body from project_events where project_id = any($1) and body !~* '^(Edited |Schedule built|Job statistics changed|Added to |Imported from Monday|Next steps? (added|"))' order by project_id, at desc, id desc`, [ids])).rows;
  const by = (rows, k = 'project_id') => rows.reduce((m, r) => ((m[r[k]] ||= []).push(r), m), {});
  const T = by(tasks); const N = Object.fromEntries(notes.map((r) => [r.id, r])); const E = Object.fromEntries(evs.map((r) => [r.id, r]));
  return { T, N, E };
}

export function statusFor(p, ctx) {
  const tasks = ctx.T[p.id] || [];
  const has = (step) => tasks.some((t) => PHASE_STEP[t.phase] === step);
  const allDone = (step) => { const ts = tasks.filter((t) => PHASE_STEP[t.phase] === step); return ts.length > 0 && ts.every((t) => t.done); };
  const reached = [true, !!p.deposit_at, allDone(2), allDone(3), allDone(4), ['done', 'paid'].includes(p.stage) || allDone(5), !!p.final_invoiced_at, p.stage === 'paid'];
  const skip = tasks.length ? [false, false, !has(2), !has(3), false, false, false, false] : Array(8).fill(false);
  let far = 0; reached.forEach((r, i) => { if (r && !skip[i]) far = i; });
  const live = STEPS.map((_, i) => i).filter((i) => !skip[i]);
  const progress = live.filter((i) => i <= far).length / live.length;
  // What happened: the latest note in the log, else the latest change on the job.
  const n = ctx.N[p.id]; const e = ctx.E[p.id];
  const last = n && (!e || new Date(n.at) >= new Date(e.at) - 60000) ? n : e;
  const happened = last ? `${short(last.body.replace(/^Log( \(voice\))?: /, '').replace(/ · [A-Z][a-z]+(, [A-Z][a-z ]+)*$/, ''))} · ${day(last.at)}` : '';
  // The question: the next real step.
  const nextTask = tasks.find((t) => !t.done);
  const next = p.hold ? `On hold: ${short(p.hold_note, 50)}`
    : p.stage === 'paid' ? ''
    : p.final_invoiced_at ? 'Final payment?'
    : p.stage === 'done' ? 'Final invoice?'
    : !p.deposit_at && !p.monday_id ? 'Deposit?'
    : nextTask ? `${short(nextTask.title, 40)}?`
    : 'Schedule it?';
  return { progress, happened, next };
}
