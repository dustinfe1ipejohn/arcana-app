import { requireUser } from '../../lib/auth.js';
import { viewDays, calendarItems, pendingTimeOff, upcomingTimeOff, offSpan, feedKey, ymdNY, addDays, fmtDay, KINDS } from '../../lib/calendar.js';
import Nav from '../Nav.js';
import Msg from '../Msg.js';
import CalendarGrid from './CalendarGrid.js';
import { throughlines } from '../../lib/gantt.js';
import CopyField from './CopyField.js';
import './dashboard.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Dashboard · ARCANA' };

const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const shiftMonth = (ymd, n) => { const t = new Date(ymd.slice(0, 8) + '01T12:00:00Z'); t.setUTCMonth(t.getUTCMonth() + n); return t.toISOString().slice(0, 10); };

// Dashboard: the calendar first. Two weeks by default (what's due, what leaves the shop, who's out); month one tap away.
export default async function Dashboard({ searchParams }) {
  const sp = await searchParams;
  const who = await requireUser('/dashboard');
  const view = sp.view === 'month' ? 'month' : '2w';
  const today = ymdNY();
  const anchor = isYmd(sp.d) ? sp.d : today;
  const ymds = viewDays(view, anchor);
  const from = ymds[0], to = ymds.at(-1);
  const [items, pending, upcoming, lines] = await Promise.all([calendarItems(from, to), pendingTimeOff(), upcomingTimeOff(14), throughlines(from, to)]);
  const month = anchor.slice(0, 7);
  const days = ymds.map((d) => ({
    ymd: d, today: d === today, past: d < today, weekend: [0, 6].includes(new Date(d + 'T12:00:00Z').getUTCDay()), out: view === 'month' && d.slice(0, 7) !== month,
    wd: fmtDay(d, { weekday: 'short' }), label: view === 'month' ? String(Number(d.slice(8))) : fmtDay(d, { month: 'numeric', day: 'numeric' }),
  }));
  const q = (o) => { const p = new URLSearchParams({ ...(view === 'month' ? { view } : {}), ...o }); const s = p.toString(); return `/dashboard${s ? `?${s}` : ''}`; };
  const prev = view === 'month' ? shiftMonth(anchor, -1) : addDays(anchor, -14);
  const next = view === 'month' ? shiftMonth(anchor, 1) : addDays(anchor, 14);
  const title = view === 'month' ? fmtDay(anchor.slice(0, 8) + '15', { month: 'long', year: 'numeric' }) : `${fmtDay(from, { month: 'short', day: 'numeric' })} – ${fmtDay(to, { month: 'short', day: 'numeric' })}`;
  const back = q(isYmd(sp.d) ? { d: sp.d } : {});
  const origin = (process.env.APP_URL || 'https://app.arcana.work').replace(/\/$/, '');
  const feed = `${origin}/api/calendar/ics?k=${feedKey()}`;
  const count = (k) => items.filter((i) => i.kind === k).length;
  const thisWeek = items.filter((i) => i.day >= today && i.day <= addDays(today, 6));

  return (
    <>
      <Nav who={who} active="dashboard" />
      <div className="bar pad">
        <div className="title"><h1>{title}</h1><div className="sub">Job lines come from each project’s schedule · drag a job date to move it, the change is logged on the job</div></div>
        <div className="seg" role="group" aria-label="View">
          <a href={`/dashboard${isYmd(sp.d) ? `?d=${sp.d}` : ''}`} className={view === '2w' ? 'on' : ''} aria-current={view === '2w' ? 'page' : undefined}>2 weeks</a>
          <a href={`/dashboard?view=month${isYmd(sp.d) ? `&d=${sp.d}` : ''}`} className={view === 'month' ? 'on' : ''} aria-current={view === 'month' ? 'page' : undefined}>Month</a>
        </div>
        <div className="seg" role="group" aria-label="Move through dates">
          <a href={q({ d: prev })} aria-label="Earlier">←</a>
          <a href={q({})}>Today</a>
          <a href={q({ d: next })} aria-label="Later">→</a>
        </div>
        <div className="chips">
          {pending.length > 0 && <a href="#timeoff" className="chip nudge">{pending.length} time off to approve</a>}
          {(() => { const dl = thisWeek.filter((i) => i.kind === 'deadline').length; const ex = thisWeek.filter((i) => i.kind === 'exit').length; return <>
            <span className="chip">{dl} deadline{dl === 1 ? '' : 's'} this week</span>
            <span className="chip">{ex} going out this week</span></>; })()}
        </div>
      </div>
      <div className="pad"><Msg sp={sp} /></div>
      <div className="pad dash">
        <CalendarGrid days={days} items={items} lines={lines} view={view} back={back} />
        <aside className="dash-rail">
          <section className="box" id="timeoff">
            <h2 style={{ fontSize: 16 }}>Time off</h2>
            {pending.length === 0 && <div className="sub" style={{ fontSize: 13 }}>No requests waiting.</div>}
            {pending.map((t) => (
              <div key={t.id} className="off-req">
                <div><b>{t.person}</b> · {offSpan(t)}</div>
                {(t.reason || t.note) && <div className="sub" style={{ fontSize: 13 }}>{[t.reason, t.note && `“${t.note}”`].filter(Boolean).join(' · ')}</div>}
                <form method="post" action="/api/calendar" className="off-act">
                  <input type="hidden" name="id" value={t.id} /><input type="hidden" name="back" value={back} />
                  <button className="btn solid" name="op" value="off-approve">Approve</button>
                  <button className="btn" name="op" value="off-deny">Deny</button>
                </form>
              </div>
            ))}
            <div className="meta" style={{ marginTop: 4 }}>Out in the next 2 weeks</div>
            {upcoming.length === 0 ? <div className="sub" style={{ fontSize: 13 }}>Nobody.</div>
              : upcoming.map((t) => <div key={t.id} style={{ fontSize: 14 }}>{t.person} · <span className="sub" style={{ fontSize: 13 }}>{offSpan(t)}</span></div>)}
            <div className="sub">Crew ask from the time clock (Time off, with their PIN).</div>
          </section>

          <details className="box" open={sp.add === '1'}>
            <summary style={{ cursor: 'pointer', fontWeight: 500 }}>+ Shop event</summary>
            <form method="post" action="/api/calendar" className="stack" style={{ gap: 10, marginTop: 10 }}>
              <input type="hidden" name="op" value="shop-add" /><input type="hidden" name="back" value={back} />
              <input className="fi" name="title" placeholder="Closed for the holiday, Monday meeting…" required />
              <div style={{ display: 'flex', gap: 8 }}>
                <label className="sub" style={{ flex: 1 }}>Day<input className="fi" type="date" name="day" defaultValue={today} required /></label>
                <label className="sub" style={{ flex: 1 }}>Last day (optional)<input className="fi" type="date" name="end_day" /></label>
              </div>
              <label style={{ fontSize: 14, display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" name="weekly" /> Every week</label>
              <button className="btn solid">Add</button>
              <div className="sub">Only for things with no job behind them. Job dates come from the job, the lead or the log.</div>
            </form>
          </details>

          <section className="box">
            <h2 style={{ fontSize: 16 }}>Key</h2>
            <div className="legend">
              {Object.entries(KINDS).map(([k, l]) => <span key={k} className={`ci k-${k}`}><span className="ci-t">{k === 'off' ? 'Time off, approved' : l}</span><span className="ci-s">{count(k)} shown</span></span>)}
              <span className="ci k-off pending"><span className="ci-t">Time off, waiting</span><span className="ci-s">striped = waiting</span></span>
            </div>
            <div className="sub">Where dates come from: next step and deadline on Projects, needed-by on Leads, a date in a log note (quick log or Log page). A log note tagged Delivery shows as delivery / install.</div>
          </section>

          <details className="box">
            <summary style={{ cursor: 'pointer', fontWeight: 500 }}>Phone calendar</summary>
            <div className="stack" style={{ gap: 8, marginTop: 10 }}>
              <div className="sub" style={{ fontSize: 13 }}>Read-only. iPhone: Settings → Calendar → Accounts → Add account → Other → Add subscribed calendar, then paste this. Keep it private: anyone with it can read the calendar.</div>
              <CopyField value={feed} />
            </div>
          </details>
        </aside>
      </div>
    </>
  );
}
