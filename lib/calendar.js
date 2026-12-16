// Calendar on the dashboard. The rule: every date has one owner record, and the calendar only shows it.
// - Project deadline and next-step date (Projects), a lead's needed-by date (Leads), a log note's date (quick log
//   and the Log page) are read from their own rows. Dragging one on the calendar changes that row and logs it.
// - Only shop-wide events (holiday closures, the Monday meeting) and crew time off are stored for the calendar itself.
import crypto from 'node:crypto';
import { query } from './db.js';
import { updateNote } from './log.js';
import { gmailConfigured, gmailAccount, sendEmail } from './gmail.js';

export class CalError extends Error {}

const TZ = 'America/New_York';
export const ymdNY = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
export const addDays = (ymd, n) => { const t = new Date(ymd + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const dow = (ymd) => new Date(ymd + 'T12:00:00Z').getUTCDay();
const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
export const fmtDay = (ymd, o = { weekday: 'short', month: 'short', day: 'numeric' }) => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', ...o });
const clip = (s, n = 90) => { const x = String(s || '').replace(/\s+/g, ' ').trim(); return x.length > n ? x.slice(0, n - 1) + '…' : x; };

// The days a view shows. 2 weeks = this week (Monday first) and next; month = whole weeks around the month.
export function viewDays(view, anchor = ymdNY()) {
  if (view === 'month') {
    const first = anchor.slice(0, 8) + '01';
    const start = addDays(first, -((dow(first) + 6) % 7));
    const nextMonth = new Date(first + 'T12:00:00Z'); nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
    const last = addDays(nextMonth.toISOString().slice(0, 10), -1);
    const end = addDays(last, (7 - dow(last)) % 7);
    const out = []; for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
    return out;
  }
  const start = addDays(anchor, -((dow(anchor) + 6) % 7));
  return Array.from({ length: 14 }, (_, i) => addDays(start, i));
}

// Kinds, in the order they sort inside a day. The page colors them.
export const KINDS = {
  off: 'Time off', shop: 'Shop', deadline: 'Deadline', exit: 'Delivery / install', next: 'Next step', log: 'Log date', lead: 'Lead needed by',
};
const ORDER = Object.keys(KINDS);

const threadHref = (kind, id, ref) => (kind === 'project' ? `/projects?sel=${id}` : kind === 'inquiry' ? `/leads/${ref}` : '/log');

// Everything dated between from and to (inclusive), as [{ key, kind, day, title, sub, href, move, pending }].
// move is set when dragging the item may change its date.
export async function calendarItems(from, to) {
  const items = [];
  const [proj, leads, notes, shop, off] = await Promise.all([
    query(`select id, code, name, stage, hold, next_step, to_char(next_due, 'YYYY-MM-DD') as next_due, to_char(deadline, 'YYYY-MM-DD') as deadline
             from projects where stage <> 'paid' and ((deadline between $1 and $2) or (next_due between $1 and $2))`, [from, to]),
    query(`select id, ref, project_name, name, company, to_char(needed_by, 'YYYY-MM-DD') as needed_by
             from inquiries where stage in ('new','talk','quote','sent') and needed_by between $1 and $2`, [from, to]),
    query(`select n.id, n.body, n.tags, n.who, n.thread_kind, n.thread_id, to_char(n.due_date, 'YYYY-MM-DD') as due_date,
                  coalesce(p.code, i.ref, s.code) as t_code, coalesce(p.name, i.project_name, s.title) as t_name, i.ref
             from log_notes n
             left join projects p on n.thread_kind = 'project' and p.id = n.thread_id
             left join inquiries i on n.thread_kind = 'inquiry' and i.id = n.thread_id
             left join shop_threads s on n.thread_kind = 'shop' and s.id = n.thread_id
            where n.status = 'ready' and n.date_state = 'set' and n.due_date between $1 and $2`, [from, to]),
    query(`select id, title, weekly, to_char(day, 'YYYY-MM-DD') as day, to_char(end_day, 'YYYY-MM-DD') as end_day
             from shop_events where day <= $2 and (weekly or coalesce(end_day, day) >= $1)`, [from, to]),
    query(`select id, person, part, reason, status, to_char(start_day, 'YYYY-MM-DD') as start_day, to_char(end_day, 'YYYY-MM-DD') as end_day
             from time_off where status in ('pending','approved') and start_day <= $2 and end_day >= $1`, [from, to]),
  ]);
  for (const p of proj.rows) {
    const label = [p.code, p.name].filter(Boolean).join(' · ');
    if (p.deadline && p.deadline >= from && p.deadline <= to && p.stage !== 'done')
      items.push({ key: `pdl:${p.id}`, kind: 'deadline', day: p.deadline, title: `Deadline: ${clip(p.name, 60)}`, sub: p.code || '', href: `/projects?sel=${p.id}`, move: `pdl:${p.id}` });
    if (p.next_step && p.next_due && p.next_due >= from && p.next_due <= to && p.stage !== 'done')
      items.push({ key: `pnx:${p.id}`, kind: 'next', day: p.next_due, title: clip(p.next_step, 70), sub: label + (p.hold ? ' · on hold' : ''), href: `/projects?sel=${p.id}`, move: `pnx:${p.id}` });
  }
  for (const l of leads.rows)
    items.push({ key: `lnd:${l.id}`, kind: 'lead', day: l.needed_by, title: `Needed by: ${clip(l.project_name, 60)}`, sub: [l.ref, l.company || l.name].filter(Boolean).join(' · '), href: `/leads/${l.ref}`, move: `lnd:${l.id}` });
  for (const n of notes.rows)
    items.push({ key: `note:${n.id}`, kind: (n.tags || []).includes('Delivery') ? 'exit' : 'log', day: n.due_date, title: clip(n.body, 80),
      sub: [n.t_code, clip(n.t_name, 40), n.who].filter(Boolean).join(' · '), href: threadHref(n.thread_kind, n.thread_id, n.ref), move: `note:${n.id}` });
  for (const e of shop.rows) {
    if (e.weekly) {
      let d = e.day; if (d < from) d = addDays(from, (dow(e.day) - dow(from) + 7) % 7);
      for (; d <= to; d = addDays(d, 7)) items.push({ key: `shop:${e.id}:${d}`, kind: 'shop', day: d, title: e.title, sub: 'Every week', move: d === e.day ? `shop:${e.id}` : null, shopId: e.id });
    } else {
      const end = e.end_day && e.end_day > e.day ? e.end_day : e.day;
      for (let d = e.day < from ? from : e.day; d <= end && d <= to; d = addDays(d, 1))
        items.push({ key: `shop:${e.id}:${d}`, kind: 'shop', day: d, title: e.title, sub: end !== e.day ? `${fmtDay(e.day)} – ${fmtDay(end)}` : '', move: d === e.day ? `shop:${e.id}` : null, shopId: e.id });
    }
  }
  for (const t of off.rows) {
    for (let d = t.start_day < from ? from : t.start_day; d <= t.end_day && d <= to; d = addDays(d, 1)) {
      const part = t.part === 'am' ? ' · morning' : t.part === 'pm' ? ' · afternoon' : '';
      items.push({ key: `off:${t.id}:${d}`, kind: 'off', day: d, title: `${t.person} out${part}`, sub: t.status === 'pending' ? 'Waiting for approval' : (t.reason || ''), pending: t.status === 'pending', offId: t.id });
    }
  }
  items.sort((a, b) => a.day.localeCompare(b.day) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.title.localeCompare(b.title));
  return items;
}

const plog = (id, who, body) => query(`insert into project_events (project_id, who, body) values ($1,$2,$3)`, [id, who, body]);

// Drag on the calendar: change the date on the record it belongs to, and say so in that record's history.
export async function moveItem(move, to, who) {
  if (!isYmd(to)) throw new CalError('Pick a day.');
  const [kind, idStr] = String(move || '').split(':');
  const id = Number(idStr);
  if (!Number.isInteger(id) || id <= 0) throw new CalError('That item can’t be moved.');
  const note = (from) => `${fmtDay(from)} → ${fmtDay(to)} (moved on the calendar)`;
  if (kind === 'pdl' || kind === 'pnx') {
    const col = kind === 'pdl' ? 'deadline' : 'next_due';
    const p = (await query(`select id, to_char(${col}, 'YYYY-MM-DD') as d, next_step from projects where id = $1`, [id])).rows[0];
    if (!p || !p.d) throw new CalError('That project date is gone. Reload the page.');
    if (p.d === to) return;
    await query(`update projects set ${col} = $1${kind === 'pnx' ? ', next_at = now()' : ''} where id = $2`, [to, id]);
    await plog(id, who, kind === 'pdl' ? `Deadline ${note(p.d)}` : `Next step "${clip(p.next_step, 80)}" ${note(p.d)}`);
  } else if (kind === 'lnd') {
    const l = (await query(`select id, to_char(needed_by, 'YYYY-MM-DD') as d from inquiries where id = $1`, [id])).rows[0];
    if (!l || !l.d) throw new CalError('That lead’s date is gone. Reload the page.');
    if (l.d === to) return;
    await query(`update inquiries set needed_by = $1 where id = $2`, [to, id]);
    await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,$2,'note',$3)`, [id, who, `Needed by ${note(l.d)}`]);
  } else if (kind === 'note') {
    await updateNote(id, who, { date: to }); // the note's own history line updates with it
  } else if (kind === 'shop') {
    const e = (await query(`select id, to_char(day, 'YYYY-MM-DD') as day, to_char(end_day, 'YYYY-MM-DD') as end_day from shop_events where id = $1`, [id])).rows[0];
    if (!e) throw new CalError('That event is gone. Reload the page.');
    const shift = Math.round((new Date(to + 'T12:00:00Z') - new Date(e.day + 'T12:00:00Z')) / 86400000);
    await query(`update shop_events set day = $1, end_day = $2 where id = $3`, [to, e.end_day ? addDays(e.end_day, shift) : null, id]);
  } else throw new CalError('That item can’t be moved.');
}

export async function addShopEvent(f, who) {
  const title = clip(f.get('title'), 120);
  const day = String(f.get('day') || '');
  const end = String(f.get('end_day') || '');
  if (!title) throw new CalError('Give the event a name.');
  if (!isYmd(day)) throw new CalError('Pick a day.');
  if (end && (!isYmd(end) || end < day)) throw new CalError('The last day has to be on or after the first.');
  const weekly = f.get('weekly') === 'on';
  await query(`insert into shop_events (title, day, end_day, weekly, created_by) values ($1,$2,$3,$4,$5)`, [title, day, weekly ? null : end || null, weekly, who]);
}
export const deleteShopEvent = (id) => query(`delete from shop_events where id = $1`, [id]);

// ---------- Time off ----------
const team = () => (process.env.INTAKE_EMAILS || process.env.NOTIFY_EMAIL || '').split(',').map((x) => x.trim()).filter(Boolean);
const span = (t) => (t.start_day === t.end_day ? fmtDay(t.start_day) : `${fmtDay(t.start_day)} – ${fmtDay(t.end_day)}`) + (t.part === 'am' ? ' (morning)' : t.part === 'pm' ? ' (afternoon)' : '');
const toff = `select id, person, part, reason, note, status, decided_by, decide_note, requested_at, decided_at,
                     to_char(start_day, 'YYYY-MM-DD') as start_day, to_char(end_day, 'YYYY-MM-DD') as end_day from time_off`;

// From the time clock: { id, name, start, end, part, reason, note }.
export async function requestTimeOff(b) {
  const person = clip(b.name, 80);
  const start = String(b.start || ''), end = String(b.end || b.start || '');
  if (!person) throw new CalError('Who is asking?');
  if (!isYmd(start) || !isYmd(end)) throw new CalError('Pick the days.');
  if (end < start) throw new CalError('The last day has to be on or after the first day.');
  if (start < addDays(ymdNY(), -14)) throw new CalError('That’s too far in the past.');
  if (end > addDays(start, 60)) throw new CalError('That’s more than two months. Talk to Dustin or Jack.');
  const part = start === end && ['am', 'pm'].includes(b.part) ? b.part : 'full';
  const sid = b.id ? clip(b.id, 80) : null;
  const ins = await query(
    `insert into time_off (person, start_day, end_day, part, reason, note, source_id) values ($1,$2,$3,$4,$5,$6,$7)
     on conflict (source_id) do nothing returning id`, [person, start, end, part, clip(b.reason, 60) || null, clip(b.note, 300) || null, sid]);
  const id = ins.rows[0]?.id;
  if (!id) return (await query(`select id from time_off where source_id = $1`, [sid])).rows[0];
  const t = (await query(`${toff} where id = $1`, [id])).rows[0];
  if (team().length && process.env.VERCEL_ENV !== 'preview' && gmailConfigured() && (await gmailAccount())) {
    const origin = (process.env.APP_URL || 'https://app.arcana.work').replace(/\/$/, '');
    try {
      await sendEmail({ to: team().join(', '), subject: `TIME OFF request: ${person}, ${span(t)}`,
        text: `${person} asked for time off: ${span(t)}${t.reason ? ` · ${t.reason}` : ''}${t.note ? `\n"${t.note}"` : ''}\n\nApprove or deny: ${origin}/dashboard` });
    } catch (e) { console.error('time off email failed', e.message); }
  }
  return { id };
}

export async function decideTimeOff(id, ok, who, note) {
  const t = (await query(`${toff} where id = $1`, [id])).rows[0];
  if (!t) throw new CalError('That request is gone.');
  if (t.status === 'cancelled') throw new CalError('That request was cancelled.');
  await query(`update time_off set status = $1, decided_by = $2, decided_at = now(), decide_note = $3 where id = $4`, [ok ? 'approved' : 'denied', who, clip(note, 300) || null, id]);
}

export async function cancelTimeOff(id, person) {
  const r = await query(`update time_off set status = 'cancelled' where id = $1 and lower(person) = lower($2) and status in ('pending','approved') and end_day >= $3 returning id`, [id, person, ymdNY()]);
  if (!r.rows.length) throw new CalError('That request can’t be cancelled.');
}

export async function timeOffFor(person) {
  return (await query(`${toff} where lower(person) = lower($1) and end_day >= $2 and status <> 'cancelled' order by start_day`, [person, addDays(ymdNY(), -30)])).rows;
}
export async function pendingTimeOff() {
  return (await query(`${toff} where status = 'pending' and end_day >= $1 order by start_day`, [ymdNY()])).rows;
}
export async function upcomingTimeOff(days = 14) {
  const today = ymdNY();
  return (await query(`${toff} where status = 'approved' and end_day >= $1 and start_day <= $2 order by start_day`, [today, addDays(today, days)])).rows;
}
export { span as offSpan };

// ---------- Phone calendar feed (read-only .ics) ----------
// One private address for the shop; it changes if SESSION_SECRET changes.
export const feedKey = () => crypto.createHmac('sha256', process.env.SESSION_SECRET || 'dev-secret-change-me').update('calendar-feed').digest('hex').slice(0, 24);
const esc = (s) => String(s || '').replace(/[\\;,]/g, (c) => '\\' + c).replace(/\r?\n/g, '\\n');
export async function icsFeed(origin) {
  const today = ymdNY();
  const items = await calendarItems(addDays(today, -30), addDays(today, 180));
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ARCANA//Calendar//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:ARCANA shop', 'X-WR-TIMEZONE:America/New_York'];
  for (const it of items) {
    const d = it.day.replace(/-/g, '');
    lines.push('BEGIN:VEVENT', `UID:${it.key.replace(/:/g, '-')}-${d}@arcana.work`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${addDays(it.day, 1).replace(/-/g, '')}`,
      `SUMMARY:${esc(`${it.pending ? '(pending) ' : ''}${it.title}`)}`, `DESCRIPTION:${esc([KINDS[it.kind], it.sub].filter(Boolean).join(' · '))}`);
    if (it.href) lines.push(`URL:${origin}${it.href}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map((l) => (l.length > 74 ? l.match(/.{1,73}/g).join('\r\n ') : l)).join('\r\n') + '\r\n';
}
