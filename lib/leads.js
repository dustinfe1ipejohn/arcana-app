// Inquiries ("leads"): the board's four columns, their clocks, and the actions that move a card.
// Every change is logged in inquiry_events with who made it.
import { query, tx } from './db.js';
import { people } from './auth.js';
import { createProjectFromInquiry } from './projects.js';

export class UserError extends Error {}

// Who calls new inquiries back unless someone changes it (CALLBACK_OWNER, default Jack).
export const defaultOwner = () => { const o = process.env.CALLBACK_OWNER || 'Jack'; return people().includes(o) ? o : people()[0]; };

export const STAGES = [
  { key: 'new', title: 'New', rule: 'Call back within 24 hours' },
  { key: 'talk', title: 'In discussion', rule: 'Site visit or waiting on the client' },
  { key: 'quote', title: 'Ready to quote', rule: 'Proposal out within 3 days' },
  { key: 'sent', title: 'Proposal sent', rule: 'Waiting on signature and deposit' },
];
export const stageName = (k) => ({ new: 'New', talk: 'In discussion', quote: 'Ready to quote', sent: 'Proposal sent', won: 'Won', lost: 'Not a fit' }[k] || k);

export const CLIENT_TYPES = ['Individual', 'Artist/Studio', 'Gallery/Art Institution', 'Architect', 'Designer', 'Contractor/Fabricator', 'Commercial/Retail', 'Homeowner', 'Other'];
export const SOURCES = ['Phone', 'Email', 'Referral', 'Walk-in', 'Web form'];

const H = 3600e3, D = 24 * H;
const plus = (ms) => new Date(Date.now() + ms);

// ---------- Clocks ----------
// Turns a card's stage and due time into the badge text and its level: ok, nudge (amber), flag (red).
const span = (ms) => {
  const h = Math.abs(ms) / H;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}m`;
  if (h < 48) return `${Math.round(h)}h`;
  return `${Math.round(h / 24)}d`;
};
export function clock(r, now = Date.now()) {
  const left = r.due_at ? new Date(r.due_at).getTime() - now : null;
  const since = now - new Date(r.stage_at).getTime();
  switch (r.stage) {
    case 'new':
      if (left < 0) return { text: `Overdue ${span(left)}`, level: 'flag' };
      return { text: `Due in ${span(left)}`, level: left < 6 * H ? 'nudge' : 'ok' };
    case 'talk':
      if (left == null) return { text: 'Clock paused', level: 'ok' };
      if (left < 0) return { text: 'Nudge the client', level: 'nudge' };
      return { text: left < D ? 'Nudge tomorrow' : `Nudge in ${span(left)}`, level: 'ok' };
    case 'quote':
      if (left < 0) return { text: `Overdue ${span(left)}`, level: 'flag' };
      return { text: left < D ? 'Due today' : `Due in ${span(left)}`, level: left < D ? 'nudge' : 'ok' };
    case 'sent':
      if (left != null && left < 0) return { text: 'Follow up', level: 'nudge' };
      return { text: since < D ? 'Sent today' : `Sent ${span(since)} ago`, level: 'ok' };
    default:
      return { text: stageName(r.stage), level: 'ok' };
  }
}

// ---------- Reads ----------
export async function board() {
  const { rows } = await query(
    `select id, ref, stage, substatus, due_at, stage_at, owner, source, name, company, client_type, project_name, scope, created_at
       from inquiries where stage in ('new','talk','quote','sent') order by created_at desc`,
  );
  const closed = await query(`select stage, count(*)::int as n from inquiries where stage in ('won','lost') group by stage`);
  const c = Object.fromEntries(closed.rows.map((x) => [x.stage, x.n]));
  return { rows, won: c.won || 0, lost: c.lost || 0 };
}

export async function closedList() {
  const { rows } = await query(`select id, ref, stage, substatus, stage_at, name, company, project_name, client_type, deposit_paid_at from inquiries where stage in ('won','lost') order by stage_at desc limit 200`);
  return rows;
}

export async function getLead(ref) {
  const { rows } = await query(`select * from inquiries where ref = $1`, [ref]);
  if (!rows[0]) return null;
  const ev = await query(`select at, who, kind, body from inquiry_events where inquiry_id = $1 order by at desc, id desc`, [rows[0].id]);
  return { ...rows[0], events: ev.rows };
}

export async function openCount() {
  const { rows } = await query(`select count(*)::int as n from inquiries where stage = 'new'`);
  return rows[0].n;
}

// ---------- Writes ----------
const clean = (v, max = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanLong = (v, max = 4000) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);

// "+ New inquiry": a phone call, email, referral or walk-in, entered in the app.
export async function createLead(f, who) {
  const d = {
    name: clean(f.get('name')), company: clean(f.get('company')), phone: clean(f.get('phone'), 40), email: clean(f.get('email'), 160).toLowerCase(),
    client_type: clean(f.get('client_type'), 60), source: clean(f.get('source'), 30), project_name: clean(f.get('project_name')),
    address: clean(f.get('address'), 300), scope: cleanLong(f.get('scope')), needed_by: clean(f.get('needed_by'), 10),
  };
  const miss = [];
  if (!d.name) miss.push('a name');
  if (!d.phone && !d.email) miss.push('a phone number or email');
  if (!d.project_name) miss.push('what they want (one line)');
  if (!SOURCES.includes(d.source)) miss.push('where it came from');
  if (miss.length) throw new UserError('Please add ' + miss.join(', ') + '.');
  if (d.client_type && !CLIENT_TYPES.includes(d.client_type)) d.client_type = 'Other';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.needed_by)) d.needed_by = null;
  const owner = defaultOwner();
  const picked = Number(f.get('client_id')) || null;
  const pickedContact = Number(f.get('contact_id')) || null;
  return tx(async (q) => {
    // Link to an existing client (picked, or same email), or add them to Clients.
    let clientId = null;
    if (picked) clientId = (await q(`select id from clients where id = $1`, [picked])).rows[0]?.id || null;
    let emailContact = null;
    if (!clientId && d.email) clientId = (await q(`select id from clients where lower(email) = $1 order by id limit 1`, [d.email])).rows[0]?.id || null;
    if (!clientId && d.email) {
      const hit = (await q(`select id, client_id from client_contacts where lower(email) = $1 order by id limit 1`, [d.email])).rows[0];
      if (hit) { clientId = hit.client_id; emailContact = hit.id; }
    }
    if (!clientId) {
      clientId = (await q(
        `insert into clients (name, company, email, phone, address, client_type, source, created_by) values ($1,$2,$3,$4,$5,$6,'app',$7) returning id`,
        [d.name, d.company || null, d.email || null, d.phone || null, d.address || null, d.client_type || null, who],
      )).rows[0].id;
    }
    const contactId = pickedContact ? (await q(`select id from client_contacts where id = $1 and client_id = $2`, [pickedContact, clientId])).rows[0]?.id || null : emailContact;
    const n = (await q(`select nextval('inquiry_no') as n`)).rows[0].n;
    const ref = `INQ-${String(new Date().getFullYear()).slice(2)}-${String(n).padStart(4, '0')}`;
    const { rows } = await q(
      `insert into inquiries (ref, stage, due_at, owner, source, name, company, phone, email, client_type, project_name, address, scope, needed_by, created_by, client_id, contact_id)
       values ($1,'new',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) returning id`,
      [ref, plus(D), owner, d.source, d.name, d.company || null, d.phone || null, d.email || null, d.client_type || null,
        d.project_name, d.address || null, d.scope || null, d.needed_by, who, clientId, contactId],
    );
    await q(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,$2,'created',$3)`, [rows[0].id, who, `Inquiry created (${d.source}). Callback: ${owner}.`]);
    return ref;
  });
}

// What each card can do next, by stage. Used by the board's side panel and the ticket page.
export function actionsFor(r) {
  const visit = { op: 'visit', label: 'Needs site visit' };
  const wait = { op: 'wait', label: 'Waiting on client' };
  const quote = { op: 'quote', label: 'Ready to quote', main: true };
  const lost = { op: 'lost', label: 'Reject', needsNote: true }; // shown as the Reject button beside the title, not in this row
  switch (r.stage) {
    case 'new': return { prompt: 'Called — log the outcome', list: [quote, visit, wait] };
    case 'talk': return { list: [quote, ...(r.substatus === 'Waiting on client' ? [{ op: 'nudged', label: 'Nudged them — wait 3 more days' }] : [wait]), visit] };
    case 'quote': return { list: [] }; // the main step is "Build the proposal" (TicketPane); sending it moves the card
    case 'sent': return { list: [{ op: 'won', label: 'Signed — won', main: true }, { op: 'followed', label: 'Followed up — wait a week' }, { op: 'revised', label: 'Sent a revised proposal' }] };
    case 'won': return { list: r.deposit_paid_at ? [] : [{ op: 'deposit', label: 'Deposit paid (check, cash or other)' }, { op: 'reopen', label: 'Reopen (back to In discussion)' }] };
    default: return { list: [{ op: 'reopen', label: 'Reopen (back to In discussion)' }] };
  }
}

const MOVES = {
  quote: (r) => ({ stage: 'quote', due: plus(3 * D), sub: null, log: r.stage === 'new' ? 'Called · ready to quote' : 'Ready to quote' }),
  visit: (r) => ({ stage: 'talk', due: null, sub: 'Site visit — pick a date', log: r.stage === 'new' ? 'Called · needs site visit' : 'Needs site visit' }),
  wait: (r) => ({ stage: 'talk', due: plus(3 * D), sub: 'Waiting on client', log: r.stage === 'new' ? 'Called · waiting on client' : 'Waiting on client' }),
  nudged: () => ({ stage: 'talk', due: plus(3 * D), sub: 'Waiting on client', log: 'Nudged the client', keepStageTime: true }),
  sent: () => ({ stage: 'sent', due: plus(7 * D), sub: 'Awaiting signature', log: 'Proposal sent' }),
  followed: () => ({ stage: 'sent', due: plus(7 * D), sub: 'Awaiting signature', log: 'Followed up on the proposal', keepStageTime: true }),
  revised: () => ({ stage: 'sent', due: plus(7 * D), sub: 'Revised proposal out', log: 'Sent a revised proposal', keepStageTime: true }),
  won: () => ({ stage: 'won', due: null, sub: null, log: 'Signed — won' }),
  lost: () => ({ stage: 'lost', due: null, sub: null, log: 'Rejected (not a fit)' }),
  reopen: () => ({ stage: 'talk', due: plus(3 * D), sub: 'Reopened', log: 'Reopened' }),
};

// Sending a proposal moves the card to Proposal sent from any earlier open stage.
export async function proposalSent(ref, who) {
  const r = await getLead(ref);
  if (!r || !['new', 'talk', 'quote'].includes(r.stage)) return;
  const m = MOVES.sent(r);
  await query(`update inquiries set stage = $1, due_at = $2, substatus = $3, stage_at = now() where id = $4`, [m.stage, m.due, m.sub, r.id]);
  await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,$2,'stage',$3)`, [r.id, who, m.log]);
}

// The client signed the proposal: the card moves to Won from wherever it was.
export async function proposalSigned(ref) {
  const r = await getLead(ref);
  if (!r || r.stage === 'won') return;
  const m = MOVES.won(r);
  await query(`update inquiries set stage = $1, due_at = $2, substatus = $3, stage_at = now() where id = $4`, [m.stage, m.due, m.sub, r.id]);
  await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,'Client','stage',$2)`, [r.id, 'Signed the proposal — won']);
}

export async function act(ref, op, f, who) {
  const r = await getLead(ref);
  if (!r) throw new UserError('That inquiry no longer exists.');
  const note = cleanLong(f.get('note'), 1000);
  if (op === 'note') {
    if (!note) throw new UserError('Write something first.');
    await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,$2,'note',$3)`, [r.id, who, note]);
    return;
  }
  if (op === 'owner') {
    const to = people().find((p) => p === f.get('owner'));
    if (!to) throw new UserError('Unknown person.');
    if (to === r.owner) return;
    await query(`update inquiries set owner = $1 where id = $2`, [to, r.id]);
    await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,$2,'owner',$3)`, [r.id, who, `Callback owner: ${r.owner || 'nobody'} → ${to}`]);
    return;
  }
  if (op === 'deposit') {
    if (r.stage !== 'won' || r.deposit_paid_at) throw new UserError("That step doesn't apply at this stage. Refresh the page.");
    await markDepositPaid(r.id, who, `Deposit paid${note ? `: ${note}` : ''} (marked by hand) · now an active project`);
    return;
  }
  const allowed = actionsFor(r).list.map((a) => a.op);
  if (['new', 'talk', 'quote', 'sent'].includes(r.stage)) allowed.push('lost'); // Reject sits beside the title, not in the stage's row
  if (!MOVES[op] || !allowed.includes(op)) throw new UserError("That step doesn't apply at this stage. Refresh the page.");
  if (op === 'lost' && !note) throw new UserError('Add a short reason before rejecting it.');
  const m = MOVES[op](r);
  await query(
    `update inquiries set stage = $1, due_at = $2, substatus = $3${m.keepStageTime ? '' : ', stage_at = now()'} where id = $4`,
    [m.stage, m.due, m.sub, r.id],
  );
  await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,$2,'stage',$3)`, [r.id, who, m.log + (note ? `: ${note}` : '')]);
}

// Deposit paid: the card says "Won · Deposit paid" and the job shows on Active Projects.
// paidOn (YYYY-MM-DD, optional) is the day the money came in, from QuickBooks; without it, today.
export async function markDepositPaid(inquiryId, who, log, paidOn = null) {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(String(paidOn || '')) ? paidOn : null;
  const done = await query(`update inquiries set deposit_paid_at = case when $2::text is null then now() else ($2::date + time '12:00') at time zone 'America/New_York' end, substatus = 'Deposit paid' where id = $1 and deposit_paid_at is null returning id`, [inquiryId, at]);
  if (!done.rows.length) return false;
  await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,$2,'stage',$3)`, [inquiryId, who, log]);
  await createProjectFromInquiry(inquiryId, who, { depositPaid: true, paidOn: at }).catch((e) => console.error('createProject', e));
  return true;
}

export async function unmarkDepositPaid(inquiryId, log) {
  await query(`update inquiries set deposit_paid_at = null, substatus = 'Deposit reopened' where id = $1`, [inquiryId]);
  await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,'App','stage',$2)`, [inquiryId, log]);
  const pr = (await query(`update projects set hold = true, hold_note = 'Deposit bounced: money owing again in QuickBooks' where inquiry_id = $1 returning id`, [inquiryId])).rows[0];
  if (pr) await query(`insert into project_events (project_id, who, body) values ($1,'QuickBooks','On hold: deposit bounced, money owing again')`, [pr.id]);
}

// Deletes an inquiry and its history for good. Its Dropbox folder is left alone (files are never deleted from here).
export async function deleteLead(ref) {
  const { rows } = await query(`delete from inquiries where ref = $1 returning ref, project_name`, [ref]);
  if (!rows[0]) throw new UserError('That inquiry no longer exists.');
  return rows[0];
}
