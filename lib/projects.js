// Active projects. A job becomes a project when the client signs: it gets its 26xxx number (also the deposit
// invoice number, 26xxx-A), its Dropbox folder moves out of _Pipeline into the year folder, and it shows on
// Projects with "Deposit due" until the deposit is paid. Each step is logged.
import { deadlineOn } from './proposalModel.js';
import { query } from './db.js';
import { normalizeChecks, derive } from './proposalModel.js';
import { dropboxReady, fillJobFolder, promoteFolder } from './dropbox.js';

export const PSTAGES = [
  { key: 'kickoff', title: 'Kickoff', rule: 'Deposit in. Order material, schedule, measure if needed.' },
  { key: 'drawings', title: 'Drawings & approvals', rule: 'Shop drawings, samples or mockups out for sign-off.' },
  { key: 'fab', title: 'Fabrication', rule: 'In the shop, finishing included (in house or out at a vendor).' },
  { key: 'ready', title: 'Ready to go', rule: 'Done in the shop. Schedule pickup, delivery or install; send the balance invoice.' },
  { key: 'done', title: 'Delivered · awaiting final payment', rule: 'Out the door. Chase the balance.' },
];
export const pstageName = (k) => (k === 'paid' ? 'Paid in full' : PSTAGES.find((s) => s.key === k)?.title || k);
const KEYS = [...PSTAGES.map((s) => s.key), 'paid'];

const log = (id, who, body) => query(`insert into project_events (project_id, who, body) values ($1,$2,$3)`, [id, who, body]);

// Next project number: one more than the highest this year (Monday's imported numbers included).
export async function nextCode(now = new Date()) {
  const yy = now.toLocaleDateString('en-US', { timeZone: 'America/New_York', year: '2-digit' });
  const { rows } = await query(`select max(code::int) as m from projects where code ~ $1`, [`^${yy}\\d{3,}$`]);
  // 2026 carries on from Monday's numbers (last was 26876); every year after starts fresh at yy001 (27001, 27002…).
  const start = Number(yy === '26' ? process.env.PROJECT_CODE_START || '26877' : `${yy}001`);
  return String(Math.max(rows[0].m ? rows[0].m + 1 : start, start));
}

const weeks = (t) => { const m = String(t || '').match(/(\d+)\s*(?:to|-|–)?\s*(\d+)?\s*weeks?/i); return m ? Number(m[2] || m[1]) : null; };

export async function createProjectFromInquiry(inquiryId, who, { depositPaid = false, paidOn = null } = {}) {
  const have = (await query(`select id, code from projects where inquiry_id = $1`, [inquiryId])).rows[0];
  if (have) {
    if (depositPaid) {
      const upd = await query(`update projects set deposit_at = case when $2::text is null then now() else ($2::date + time '12:00') at time zone 'America/New_York' end where id = $1 and deposit_at is null returning id`, [have.id, paidOn]);
      if (upd.rows.length) await log(have.id, who, paidOn ? `Deposit paid ${paidOn}` : 'Deposit paid');
    }
    return have;
  }
  const i = (await query(`select * from inquiries where id = $1`, [inquiryId])).rows[0];
  if (!i) return null;
  const p = (await query(`select sent_data, signed_at from proposals where inquiry_id = $1`, [inquiryId])).rows[0];
  let d = null; let total = null;
  try { d = p?.sent_data ? JSON.parse(p.sent_data) : null; total = d ? derive(d).total : null; } catch {}
  const checks = d ? normalizeChecks(d.checks || {}) : {};
  const w = weeks(d?.timeline);
  const start = new Date();
  const code = await nextCode();
  const ins = await query(
    `insert into projects (code, inquiry_id, client_id, name, client_name, company, email, phone, address, kickoff, deadline, total, exit, deposit_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,case when $14 then coalesce(($15::text::date + time '12:00') at time zone 'America/New_York', now()) end) on conflict (inquiry_id) do nothing returning id`,
    [code, i.id, i.client_id, d?.title || i.project_name || 'Untitled', i.name, i.company, i.email, i.phone, i.address,
      start.toISOString().slice(0, 10), deadlineOn(d) ? d.deadline : w ? new Date(start.getTime() + w * 7 * 86400000).toISOString().slice(0, 10) : null,
      total, typeof checks.exit === 'string' ? checks.exit : null, depositPaid, paidOn],
  );
  const id = ins.rows[0]?.id;
  if (!id) return (await query(`select id, code from projects where inquiry_id = $1`, [inquiryId])).rows[0];
  await log(id, who, `Project ${code} started: ${depositPaid ? 'deposit paid' : 'proposal signed, deposit due'} (from ${i.ref})`);
  if (process.env.VERCEL_ENV !== 'preview' && (await dropboxReady())) {
    try {
      const box = await promoteFolder(i.dropbox_folder, code, i.company || i.name, d?.title || i.project_name);
      await query(`update projects set dropbox_folder = $1 where id = $2`, [box.folder, id]);
      await query(`update inquiries set dropbox_folder = $1, dropbox_url = $2 where id = $3`, [box.folder, box.url, i.id]);
      await log(id, 'App', `Dropbox folder moved to ${box.folder}`);
    } catch (e) { await log(id, 'App', `Dropbox folder was not moved: ${String(e.message).slice(0, 160)}`); }
  } else {
    if (i.dropbox_folder) await query(`update projects set dropbox_folder = $1 where id = $2`, [i.dropbox_folder, id]);
    // Say so instead of skipping quietly: the folder is made on the first upload or model share.
    if (process.env.VERCEL_ENV !== 'preview') await log(id, 'App', `Dropbox is not connected, so the job folder wasn't made. Reconnect it in Settings; the folder is made on the first upload.`);
  }
  return { id, code };
}

// A job without a Dropbox folder (signed while Dropbox was disconnected, or the move failed) gets one the
// first time someone uploads to it: the inquiry's folder is moved into the job's spot, or a new one is made.
export async function ensureProjectFolder(id, who = 'App') {
  const p = (await query(`select p.id, p.code, p.name, p.client_name, p.company, p.dropbox_folder, p.inquiry_id, i.dropbox_folder as inq_folder
    from projects p left join inquiries i on i.id = p.inquiry_id where p.id = $1`, [id])).rows[0];
  if (!p) return null;
  if (p.dropbox_folder) return p.dropbox_folder;
  if (process.env.VERCEL_ENV === 'preview') throw new Error('The preview site does not make Dropbox folders. Use app.arcana.work.');
  if (!(await dropboxReady())) throw new Error('Dropbox is not connected. Reconnect it in Settings, then try again.');
  const box = await promoteFolder(p.inq_folder, p.code, p.company || p.client_name, p.name);
  await query(`update projects set dropbox_folder = $1 where id = $2`, [box.folder, p.id]);
  if (p.inquiry_id) await query(`update inquiries set dropbox_folder = $1, dropbox_url = $2 where id = $3`, [box.folder, box.url, p.inquiry_id]);
  await log(p.id, who, `Dropbox folder ${p.inq_folder ? 'moved' : 'made'}: ${box.folder}`);
  return box.folder;
}

export async function projectBoard() {
  const { rows } = await query(
    `select p.*, i.ref, (select max(at) from project_events e where e.project_id = p.id) as last_at
       from projects p left join inquiries i on i.id = p.inquiry_id where p.stage <> 'paid' order by p.deadline nulls last, p.code`,
  );
  const paid = (await query(`select count(*)::int as n from projects where stage = 'paid'`)).rows[0].n;
  // Paid in full in the last 90 days stay on the list, faded, under the active jobs.
  const paidRows = (await query(`select p.*, i.ref from projects p left join inquiries i on i.id = p.inquiry_id
      where p.stage = 'paid' and coalesce(p.final_paid_at, p.stage_at) > now() - interval '90 days' order by coalesce(p.final_paid_at, p.stage_at) desc`)).rows;
  return { rows, paid, paidRows };
}

export async function paidProjects() {
  return (await query(`select p.*, i.ref from projects p left join inquiries i on i.id = p.inquiry_id where p.stage = 'paid' order by p.final_paid_at desc nulls last, p.code desc limit 300`)).rows;
}

export async function getProject(id) {
  const p = (await query(`select p.*, i.ref from projects p left join inquiries i on i.id = p.inquiry_id where p.id = $1`, [id])).rows[0];
  if (!p) return null;
  const ev = (await query(`select id, at, who, body from project_events where project_id = $1 order by at desc, id desc limit 200`, [id])).rows;
  // Everything the proposal knows: job questions, scope, terms, hours and internal notes.
  let proposal = null;
  if (p.inquiry_id) {
    const r = (await query(`select version, sent_data, data, signed_at, signed_name, qbo_invoice_id from proposals where inquiry_id = $1`, [p.inquiry_id])).rows[0];
    try {
      const d = JSON.parse(r?.sent_data || r?.data || 'null');
      const live = JSON.parse(r?.data || 'null');
      let own = null; try { own = p.checks ? JSON.parse(p.checks) : null; } catch {}
      if (d) proposal = { d, v: derive(d), checks: normalizeChecks(own || d.checks || {}), edited: !!own, version: r.version, qboInvoiceId: r.qbo_invoice_id || null, signedAt: r.signed_at, signedName: r.signed_name,
        hours: live?.hours || d.hours || [], internalNotes: live?.internalNotes || d.internalNotes || '' };
    } catch {}
  }
  const parent = p.parent_id ? (await query(`select id, code, name from projects where id = $1`, [p.parent_id])).rows[0] || null : null;
  const subs = (await query(`select id, code, name, stage, hold from projects where parent_id = $1 order by id`, [id])).rows;
  return { ...p, events: ev, proposal, parent, subs };
}

export class ProjectError extends Error {}

// Remove a sub-project added by mistake. Only sub-projects, and only ones nothing has been logged to from the
// shop yet (log notes and photos stay with the job they were written on). Returns the parent job's id.
export async function deleteSubProject(id, who) {
  const p = (await query(`select id, code, name, parent_id from projects where id = $1`, [id])).rows[0];
  if (!p) throw new ProjectError('That sub-project is already gone.');
  if (!p.parent_id) throw new ProjectError('Only sub-projects can be deleted here.');
  const notes = Number((await query(`select count(*)::int as n from log_notes where thread_kind = 'project' and thread_id = $1`, [id])).rows[0].n);
  if (notes) throw new ProjectError(`This sub-project has ${notes} shop log note${notes === 1 ? '' : 's'}, so it can't be deleted. Put it on hold instead.`);
  await query(`delete from projects where id = $1`, [id]);
  await log(p.parent_id, who, `Sub-project deleted: ${p.code} ${p.name}`);
  return p.parent_id;
}

// Change orders: the C/O menu on the card. Defaults fill the form; the partner can change description, quantity and rate.
export const CO_KINDS = {
  drawings: { label: '+ Shop Dwgs', description: 'Additional shop drawings', qty: 8, rate: 150, unit: 'hrs' },
  samples: { label: '+ Samples', description: 'Additional finish sample', qty: 1, rate: 250, unit: '' },
  storage: { label: '+ Storage', description: 'Storage', qty: null, rate: 250, unit: 'wks' },
  misc: { label: '+ Misc', description: '', qty: 1, rate: 0, unit: '' },
};
const nyToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
// Storage weeks: every started week counts, from the start day to the final invoice (or today), at least 1.
export function storageWeeks(startOn, until) {
  const a = new Date(`${String(startOn).slice(0, 10)}T12:00:00Z`);
  const b = new Date(`${until ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(until)) : nyToday()}T12:00:00Z`);
  return Math.max(1, Math.ceil((Math.round((b - a) / 86400000) + 1) / 7));
}
// The change orders on a job, with storage's quantity worked out to today (or to the final invoice).
export async function changeOrders(p) {
  const { rows } = await query(`select id, kind, description, qty, rate, to_char(start_on, 'YYYY-MM-DD') as start_on, who, at from change_orders where project_id = $1 and not removed order by at, id`, [p.id]);
  return rows.map((r) => {
    const qty = r.kind === 'storage' && r.start_on ? storageWeeks(r.start_on, p.final_invoiced_at) : Number(r.qty);
    const rate = Number(r.rate);
    return { ...r, qty, rate, amount: Math.round(qty * rate * 100) / 100, running: r.kind === 'storage' && !p.final_invoiced_at };
  });
}
// Tags for notes typed on the project card. The phone log uses the same words.
// Same words as the phone log's project tags (lib/log.js TAGS); not imported, to keep the two modules apart.
export const LOG_TAGS = ['Client', 'Drawings', 'Material', 'Delivery', 'Quote', 'Issue', 'Cash out', 'To do', 'Delivered'];
// Where each milestone's files live in the job's Dropbox folder.
export const SLOTS = {
  intake: { label: 'Intake', dir: '01_Intake' },
  proposal: { label: 'Proposal', dir: '02_Proposal' },
  model: { label: '3D model', dir: '03_Design/3D model', upload: true },
  samples: { label: 'Samples', dir: '03_Design/Samples', upload: true },
  drawings: { label: 'Shop drawings', dir: '03_Design/Shop drawings', upload: true },
};
const fmtAns = (v) => (v == null || v === '' ? '—' : Array.isArray(v) ? (v.join(', ') || '—') : String(v));
export const WAIT = { us: 'us', client: 'the client', vendor: 'a vendor' };

// "+ New project": a job entered by hand (e.g. one already running before the app). It can keep the number it
// already has (26786); left blank, it gets the next one.
export async function createProjectManual(f, who) {
  const val = (k, n = 200) => String(f.get(k) || '').trim().slice(0, n) || null;
  const name = val('name');
  if (!name) throw new ProjectError('Give the job a name.');
  let code = val('code', 10);
  if (code && !/^\d{5}$/.test(code)) throw new ProjectError('A project number is 5 digits, like 26786. Leave it empty to get the next one.');
  if (code && (await query(`select 1 from projects where code = $1`, [code])).rows.length) throw new ProjectError(`Project ${code} already exists.`);
  if (!code) code = await nextCode();
  const date = (k) => { const v = val(k, 10); if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ProjectError('Pick a date.'); return v; };
  const total = val('total', 20) ? Number(String(f.get('total')).replace(/[$,\s]/g, '')) : null;
  if (total != null && !Number.isFinite(total)) throw new ProjectError('The contract total should be a number.');
  const wait = ['us', 'client', 'vendor'].includes(String(f.get('waiting_on'))) ? String(f.get('waiting_on')) : null;
  const exit = ['Client Pickup', 'Delivery', 'Installation', 'Crated Shipment'].includes(String(f.get('exit'))) ? String(f.get('exit')) : null;
  const paid = f.get('deposit_paid') === 'on';
  const next = val('next_step', 300);
  const r = await query(
    `insert into projects (code, name, client_name, company, email, phone, address, total, deadline, kickoff, exit, deposit_at, next_step, waiting_on, next_due, next_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, case when $12 then now() end, $13,$14,$15, case when $13::text is not null then now() end) returning id`,
    [code, name, val('client_name'), val('company'), val('email'), val('phone'), val('address', 300), total, date('deadline'), date('kickoff'), exit, paid, next, next ? wait : null, next ? date('next_due') : null],
  );
  const id = r.rows[0].id;
  await log(id, who, `Project ${code} added by hand${paid ? '' : ' (deposit not paid yet)'}`);
  if (next) await log(id, who, `Next step: ${next}${wait ? ` · waiting on ${WAIT[wait]}` : ''}`);
  // Every job gets its Dropbox folder the moment it exists, hand-added ones too.
  await ensureProjectFolder(id, who).catch((e) => log(id, 'App', `Dropbox folder not made yet: ${String(e.message).slice(0, 160)}. It is made on the first upload.`));
  return id;
}

export async function projectAct(id, op, f, who) {
  const p = await getProject(id);
  if (!p) throw new ProjectError('That project no longer exists.');
  const note = String(f.get('note') || '').trim().slice(0, 500);
  if (op === 'stage') {
    const to = String(f.get('to') || '');
    if (!KEYS.includes(to) || to === p.stage) return;
    await query(`update projects set stage = $1, stage_at = now()${to === 'paid' ? ', final_paid_at = now(), repair = false' : ''} where id = $2`, [to, id]);
    await log(id, who, `${pstageName(p.stage)} → ${pstageName(to)}${to === 'paid' ? ' · final payment received' : ''}`);
  } else if (op === 'hold') {
    const on = !p.hold;
    if (on && !note) throw new ProjectError('Say why it is on hold.');
    await query(`update projects set hold = $1, hold_note = $2 where id = $3`, [on, on ? note : null, id]);
    await log(id, who, on ? `On hold: ${note}` : 'Off hold');
  } else if (op === 'deadline') {
    const v = String(f.get('deadline') || '');
    if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ProjectError('Pick a date.');
    await query(`update projects set deadline = $1 where id = $2`, [v || null, id]);
    await log(id, who, v ? `Deadline set to ${v}` : 'Deadline cleared');
  } else if (op === 'next') {
    const step = String(f.get('next_step') || '').trim().slice(0, 300);
    const wait = ['us', 'client', 'vendor'].includes(String(f.get('waiting_on'))) ? String(f.get('waiting_on')) : null;
    const due = String(f.get('next_due') || '');
    if (!step) throw new ProjectError('Write the next step.');
    if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new ProjectError('Pick a date.');
    await query(`update projects set next_step = $1, waiting_on = $2, next_due = $3, next_at = now() where id = $4`, [step, wait, due || null, id]);
    await log(id, who, `Next step: ${step}${wait ? ` · waiting on ${WAIT[wait]}` : ''}${due ? ` · by ${due}` : ''}`);
  } else if (op === 'edit') {
    // Edit details: everything typed in by hand or carried over can be corrected. The time clock picks up the
    // new number and label within 5 minutes (it's linked to this project, not to the old name).
    const val = (k, n = 200) => String(f.get(k) ?? '').trim().slice(0, n) || null;
    const name = val('name');
    if (!name) throw new ProjectError('The job needs a name.');
    const code = val('code', 10);
    if (code && !/^\d{5}$/.test(code)) throw new ProjectError('A project number is 5 digits, like 26786.');
    if (code && code !== p.code && (await query(`select 1 from projects where code = $1 and id <> $2`, [code, id])).rows.length) throw new ProjectError(`Project ${code} already exists.`);
    const date = (k) => { const v = val(k, 10); if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ProjectError('Pick a date.'); return v; };
    const total = val('total', 20) ? Number(String(f.get('total')).replace(/[$,\s]/g, '')) : null;
    if (total != null && !Number.isFinite(total)) throw new ProjectError('The contract total should be a number.');
    const exit = ['Client Pickup', 'Delivery', 'Installation', 'Crated Shipment'].includes(String(f.get('exit'))) ? String(f.get('exit')) : null;
    // Deposit paid: the day the first money came in. The schedule starts from it.
    const nyYmd = (d) => (d ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(d)) : null);
    const next = { code, name, client_name: val('client_name'), company: val('company'), email: val('email'), phone: val('phone', 40), address: val('address', 300), total, exit, kickoff: date('kickoff'), deadline: date('deadline'), deposit_at: f.has('deposit_at') ? date('deposit_at') : nyYmd(p.deposit_at) };
    const was = { code: p.code, name: p.name, client_name: p.client_name, company: p.company, email: p.email, phone: p.phone, address: p.address, total: p.total == null ? null : Number(p.total), exit: p.exit, kickoff: p.kickoff ? new Date(p.kickoff).toISOString().slice(0, 10) : null, deadline: p.deadline ? new Date(p.deadline).toISOString().slice(0, 10) : null, deposit_at: nyYmd(p.deposit_at) };
    // The contract amount is never written into the log: the log shows to anyone signed in, the amount only after a password.
    const LABEL = { code: 'Number', name: 'Job', client_name: 'Contact', company: 'Company', email: 'Email', phone: 'Phone', address: 'Address', total: 'Contract', exit: 'Goes out by', kickoff: 'Kickoff', deadline: 'Deadline', deposit_at: 'Deposit paid' };
    const changed = Object.keys(next).filter((k) => String(next[k] ?? '') !== String(was[k] ?? ''));
    if (!changed.length) return;
    // A deposit date is stored as noon New York time on that day, so it never slips a day in another time zone.
    await query(`update projects set code=$2, name=$3, client_name=$4, company=$5, email=$6, phone=$7, address=$8, total=$9, exit=$10, kickoff=$11, deadline=$12,
        deposit_at = case when $13::text is null then null when $13::text = $14::text then deposit_at else ($13::date + time '12:00') at time zone 'America/New_York' end where id = $1`,
      [id, next.code, next.name, next.client_name, next.company, next.email, next.phone, next.address, next.total, next.exit, next.kickoff, next.deadline, next.deposit_at, was.deposit_at]);
    await log(id, who, `Edited ${changed.map((k) => (k === 'total' ? 'Contract total changed' : `${LABEL[k]}: ${was[k] ?? '—'} → ${next[k] ?? '—'}`)).join(' · ')}`.slice(0, 900));
  } else if (op === 'note') {
    // Typed on the project card: goes into the same log as the phone notes, with its tags.
    const body = String(f.get('note') || '').trim().slice(0, 2000);
    if (!body) throw new ProjectError('Write something first.');
    const tags = f.getAll('tag').map(String).filter((t) => LOG_TAGS.includes(t));
    const ins = await query(`insert into log_notes (who, thread_kind, thread_id, source, status, body, tags, tags_user) values ($1,'project',$2,'web','ready',$3,$4,true) returning id`, [who, id, body, tags]);
    const { todosFromNote } = await import('./todos.js');
    await todosFromNote({ projectId: id, noteId: ins.rows[0].id, body, who }).catch((e) => console.error('todos', e.message));
    // Delivered is a note, not a button: tagging a note Delivered marks the job delivered.
    if (tags.includes('Delivered') && !['done', 'paid'].includes(p.stage)) {
      await query(`update projects set stage = 'done', stage_at = now() where id = $1`, [id]);
      await log(id, who, 'Marked delivered by a log note tagged Delivered');
    }
  } else if (op === 'checks') {
    // Job statistics corrected after signing. The signed proposal stays as it was; the schedule rules use these.
    let k; try { k = JSON.parse(String(f.get('checks') || '')); } catch { throw new ProjectError('Those answers could not be read.'); }
    if (!k || typeof k !== 'object' || Array.isArray(k)) throw new ProjectError('Those answers could not be read.');
    const before = p.proposal?.checks || {};
    const after = normalizeChecks(k);
    const changed = Object.keys({ ...before, ...after }).filter((x) => JSON.stringify(before[x] ?? null) !== JSON.stringify(after[x] ?? null));
    if (!changed.length) return;
    await query(`update projects set checks = $1 where id = $2`, [JSON.stringify(after).slice(0, 20000), id]);
    await log(id, who, `Job statistics changed: ${changed.map((x) => `${x} ${fmtAns(before[x])} → ${fmtAns(after[x])}`).join(' · ')}`.slice(0, 900));
  } else if (op === 'co_add' || op === 'co_edit') {
    // Change order: added to the final invoice only when "Add to final invoice" is pressed. Amounts stay out of the log.
    const kind = op === 'co_add' ? String(f.get('kind') || '') : null;
    if (op === 'co_add' && !CO_KINDS[kind]) throw new ProjectError('Pick a change order type.');
    if (p.final_invoiced_at) throw new ProjectError('The final invoice already went out. Bill this separately.');
    const description = String(f.get('description') || '').trim().slice(0, 300);
    if (!description) throw new ProjectError('Describe the change order.');
    const num = (k) => { const v = Number(String(f.get(k) ?? '').replace(/[$,\s]/g, '')); if (!Number.isFinite(v) || v < 0) throw new ProjectError('Quantity and rate should be numbers.'); return Math.round(v * 100) / 100; };
    const rate = num('rate');
    const startOn = String(f.get('start_on') || '');
    if (op === 'co_add') {
      if (kind === 'storage' && !/^\d{4}-\d{2}-\d{2}$/.test(startOn)) throw new ProjectError('Pick the day storage starts.');
      const qty = kind === 'storage' ? 1 : num('qty');
      if (kind !== 'storage' && !qty) throw new ProjectError('Quantity should be more than 0.');
      await query(`insert into change_orders (project_id, kind, description, qty, rate, start_on, who) values ($1,$2,$3,$4,$5,$6,$7)`, [id, kind, description, qty, rate, kind === 'storage' ? startOn : null, who]);
      await log(id, who, `Change order added to final invoice: ${description}${kind === 'storage' ? ` · storage from ${startOn}, counted weekly until the final invoice` : ` · qty ${qty}${CO_KINDS[kind].unit ? ` ${CO_KINDS[kind].unit}` : ''}`}`);
    } else {
      const co = (await query(`select * from change_orders where id = $1 and project_id = $2 and not removed`, [Number(f.get('co')), id])).rows[0];
      if (!co) throw new ProjectError('That change order is gone.');
      if (f.get('remove') === '1') {
        await query(`update change_orders set removed = true where id = $1`, [co.id]);
        await log(id, who, `Change order removed from final invoice: ${co.description}`);
        return;
      }
      const qty = co.kind === 'storage' ? Number(co.qty) : num('qty');
      const start = co.kind === 'storage' && /^\d{4}-\d{2}-\d{2}$/.test(startOn) ? startOn : co.start_on;
      await query(`update change_orders set description = $2, qty = $3, rate = $4, start_on = $5 where id = $1`, [co.id, description, qty, rate, start]);
      await log(id, who, `Change order edited: ${co.description === description ? description : `${co.description} → ${description}`}`);
    }
  } else if (op === 'final_create') {
    // Invoice B in QuickBooks: the proposal's balance plus every change order, for the deposit invoice's customer.
    if (process.env.VERCEL_ENV === 'preview') throw new ProjectError('The preview site never creates QuickBooks invoices. Use app.arcana.work.');
    if (p.final_invoiced_at) throw new ProjectError('The final invoice already went out.');
    const pq = p.inquiry_id ? (await query(`select qbo_invoice_id, version, sent_data from proposals where inquiry_id = $1`, [p.inquiry_id])).rows[0] : null;
    if (!pq?.qbo_invoice_id || !p.proposal) throw new ProjectError('This job has no deposit invoice made by the app, so make its final invoice by hand in QuickBooks.');
    const { qboReady, createFinalInvoice } = await import('./qbo.js');
    if (!(await qboReady())) throw new ProjectError('QuickBooks is not connected (Settings).');
    const d = p.proposal.d; const v = p.proposal.v;
    const B = v.payments.find((x) => x.key === 'B');
    const base = B ? Math.round(v.subtotal * B.pct) / 100 : 0;
    const changes = (await changeOrders(p)).map((c) => ({ description: c.kind === 'storage' ? `${c.description} (${c.qty} week${c.qty === 1 ? '' : 's'} from ${c.start_on})` : c.description, qty: c.qty, rate: c.rate }));
    let inv;
    try {
      inv = await createFinalInvoice({ depositInvoiceId: pq.qbo_invoice_id, code: p.code, ref: p.ref, version: pq.version, title: d.title || p.name, pct: B?.pct || 0, base, exempt: !!d.taxExempt, changes });
    } catch (e) { console.error('final invoice', e); throw new ProjectError(`QuickBooks didn't make the invoice: ${String(e.message).slice(0, 200)}`); }
    // Storage stops counting the moment the invoice exists; change orders close with it.
    await query(`update projects set final_invoiced_at = now(), final_qbo_id = $2, final_qbo_no = $3, final_qbo_total = $4, final_qbo_link = $5 where id = $1`, [id, inv.id, inv.number, Number.isFinite(inv.total) ? inv.total : null, inv.link || null]);
    await log(id, who, `Final invoice ${inv.number} created in QuickBooks: balance${changes.length ? ` + ${changes.length} change order${changes.length === 1 ? '' : 's'}` : ''}. Not emailed yet: send it from QuickBooks.`);
  } else if (op === 'final_invoiced') {
    // The balance invoice went out (made in QuickBooks): storage stops counting.
    const undo = f.get('undo') === '1';
    if (undo && p.final_qbo_id) throw new ProjectError(`Invoice ${p.final_qbo_no} is in QuickBooks. Void it there first.`);
    await query(`update projects set final_invoiced_at = ${undo ? 'null' : 'now()'} where id = $1`, [id]);
    await log(id, who, undo ? 'Final invoice marked not sent: storage counting again' : 'Final invoice issued: change orders closed, storage stopped');
  } else if (op.startsWith('todo_')) {
    // Next steps on the card: add, reorder, assign, tick off, edit, delete. Small changes aren't logged; adds and assignments are.
    const tid = Number(f.get('todo'));
    const own = async () => { const t = (await query(`select * from project_todos where id = $1 and project_id = $2`, [tid, id])).rows[0]; if (!t) throw new ProjectError('That step is gone. Reload the page.'); return t; };
    if (op === 'todo_add') {
      const lines = String(f.get('body') || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 20);
      if (!lines.length) throw new ProjectError('Write the step first.');
      let m = Number((await query(`select coalesce(max(sort), 0) as m from project_todos where project_id = $1`, [id])).rows[0].m);
      for (const b of lines) await query(`insert into project_todos (project_id, body, sort, who) values ($1,$2,$3,$4)`, [id, b.slice(0, 200), ++m, who]);
      await log(id, who, `Next step${lines.length === 1 ? '' : 's'} added: ${lines.join(' · ')}`.slice(0, 900));
    } else if (op === 'todo_move') {
      const order = String(f.get('order') || '').split(',').map(Number).filter(Boolean);
      for (let i = 0; i < order.length; i++) await query(`update project_todos set sort = $1 where id = $2 and project_id = $3`, [i + 1, order[i], id]);
    } else if (op === 'todo_assign') {
      const t = await own(); const to = String(f.get('assignee') || '').trim().slice(0, 80) || null;
      if ((t.assignee || null) === to) return;
      await query(`update project_todos set assignee = $1 where id = $2`, [to, t.id]);
      await log(id, who, to ? `Next step "${t.body}" assigned to ${to}` : `Next step "${t.body}" unassigned`);
    } else if (op === 'todo_done') {
      const t = await own(); const on = f.get('done') === '1';
      await query(`update project_todos set done = $1, done_at = case when $1 then now() end where id = $2`, [on, t.id]);
      if (on) await log(id, who, `Done: ${t.body}${t.assignee ? ` (${t.assignee})` : ''}`);
    } else if (op === 'todo_edit') {
      const t = await own(); const b = String(f.get('body') || '').trim().slice(0, 200);
      if (!b) throw new ProjectError('A step needs words.');
      await query(`update project_todos set body = $1 where id = $2`, [b, t.id]);
    } else if (op === 'todo_del') {
      const t = await own(); await query(`delete from project_todos where id = $1`, [t.id]);
    } else throw new ProjectError('Unknown step.');
  } else if (op === 'folder') {
    // Actions → Dropbox folder setup: make the job folder (1_Projects/<year>/<code>_<Client>_<Desc>) with every
    // phase folder, or add the phase folders an existing one is missing. Sub-projects use their job's folder.
    if (p.parent_id) throw new ProjectError('Sub-projects use their job’s Dropbox folder.');
    let folder = p.dropbox_folder, made;
    try {
      if (!folder) { folder = await ensureProjectFolder(id, who); made = 'made'; }
      else { const n = await fillJobFolder(folder); made = n ? `${n} missing folder${n === 1 ? '' : 's'} added` : 'already complete'; }
    } catch (e) { throw new ProjectError(String(e.message).slice(0, 200)); }
    if (made !== 'made' && made !== 'already complete') await log(id, who, `Dropbox folder: ${made} (${folder})`);
  } else if (op === 'sub_add') {
    // Split a job into parts: each becomes its own row under the parent (26890.1, 26890.2…).
    if (p.parent_id) throw new ProjectError('A sub-project can’t have its own sub-projects.');
    if (!p.code) throw new ProjectError('Give this job a number first (Edit details).');
    // Ticked scope lines, plus the box: one sub-project per line, so a whole room list can be pasted in.
    const names = [...new Set(f.getAll('name').flatMap((x) => String(x).split(/\r?\n/)).map((x) => x.replace(/\s+/g, ' ').trim().slice(0, 120)).filter(Boolean))].slice(0, 40);
    if (!names.length) throw new ProjectError('Tick a scope line or type a name for the sub-project.');
    const have = (await query(`select code from projects where parent_id = $1`, [id])).rows.map((r) => Number(String(r.code).split('.').pop()) || 0);
    let n = Math.max(0, ...have);
    for (const name of names) {
      n += 1;
      const code = `${p.code}.${n}`;
      const r = await query(`insert into projects (parent_id, code, name, client_name, company, email, dropbox_folder, stage, stage_at, deposit_at, deadline)
        values ($1,$2,$3,$4,$5,$6,$7,$8, now(), $9, $10) returning id`, [id, code, name, p.client_name, p.company, p.email, p.dropbox_folder, p.stage === 'paid' ? 'kickoff' : p.stage, p.deposit_at, p.deadline]);
      await log(r.rows[0].id, who, `Sub-project ${code} of ${p.code} · ${p.name}`);
    }
    await log(id, who, `Sub-project${names.length === 1 ? '' : 's'} added: ${names.map((x, k) => `${p.code}.${n - names.length + k + 1} ${x}`).join(', ')}`);
  } else if (op === 'reopen') {
    // A paid job comes back as a Repair. Its paid date stays in the record; change orders reopen for the repair work.
    if (p.stage !== 'paid') throw new ProjectError('Only a paid job can be reopened as a repair.');
    await query(`update projects set stage = 'kickoff', stage_at = now(), repair = true, repair_at = now(), final_invoiced_at = null where id = $1`, [id]);
    await log(id, who, `Reopened as a Repair (was paid in full${p.final_paid_at ? ` ${new Date(p.final_paid_at).toISOString().slice(0, 10)}` : ''})`);
  } else if (op === 'uploaded') {
    const slot = String(f.get('slot') || '');
    const names = f.getAll('name').map(String).slice(0, 50);
    if (!SLOTS[slot] || !names.length) return;
    await log(id, who, `Added to ${SLOTS[slot].label}: ${names.join(', ')}`.slice(0, 900));
  } else throw new ProjectError('Unknown step.');
}
