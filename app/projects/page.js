import { requireUser } from '../../lib/auth.js';
import { projectBoard, getProject } from '../../lib/projects.js';
import { folderUrl } from '../../lib/dropbox.js';
import { money } from '../../lib/proposalModel.js';
import Nav from '../Nav.js';
import Msg from '../Msg.js';
import QuestionsRO from './QuestionsRO.js';
import ProjectGantt from './ProjectGantt.js';
import { schedule } from '../../lib/gantt.js';
import { query } from '../../lib/db.js';
import './gantt.css';
import '../leads/[ref]/proposal/gen.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Active projects · ARCANA' };

const day = (d) => (d ? new Date(typeof d === 'string' && d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' }) : '');
const when = (d) => new Date(d).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const iso = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
// Date-only columns (deadline, kickoff, next step) come back as midnight UTC: read them as that calendar day.
const dday = (d) => (d ? new Date(`${iso(d)}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }) : '');
const EXIT = { 'Client Pickup': 'Pickup', Delivery: 'Delivery', Installation: 'Install', 'Crated Shipment': 'Ship' };
const WAITING = { us: 'Waiting on us', client: 'Waiting on client', vendor: 'Waiting on vendor' };
const daysTo = (d, today) => (d ? Math.round((new Date(`${iso(d)}T12:00:00`) - today) / 86400000) : null);

// The badges on a row, most urgent first. Each is { level: flag | nudge | ok | info, text }.
function badges(p, today) {
  const out = [];
  if (p.hold) out.push({ level: 'flag', text: 'On hold' });
  if (p.stage === 'done') out.push({ level: 'nudge', text: 'Delivered · balance owed' });
  if (!p.deposit_at && !p.monday_id) out.push({ level: 'nudge', text: 'Deposit due' });
  const nd = daysTo(p.next_due, today);
  if (p.stage !== 'done') {
    if (!p.next_step) out.push({ level: 'nudge', text: 'No next step' });
    else if (nd != null && nd < 0) out.push({ level: 'flag', text: `Next step ${-nd}d late` });
    else if (nd != null && nd <= 2) out.push({ level: 'nudge', text: nd === 0 ? 'Next step due today' : `Next step in ${nd}d` });
    if (p.waiting_on) out.push({ level: 'info', text: WAITING[p.waiting_on] });
    const dd = daysTo(p.deadline, today);
    if (dd != null && dd < 0) out.push({ level: 'flag', text: `${-dd}d past deadline` });
    else if (dd != null && dd <= 7) out.push({ level: 'nudge', text: `Deadline in ${dd}d` });
    else if (dd != null) out.push({ level: 'ok', text: `Deadline ${dday(p.deadline)}` });
  }
  const quiet = p.last_at ? Math.floor((today - new Date(p.last_at)) / 86400000) : null;
  if (quiet != null && quiet >= 14) out.push({ level: 'nudge', text: `Quiet ${quiet}d` });
  return out;
}
const RANK = { flag: 0, nudge: 1, info: 2, ok: 3 };

// One list of active jobs. Each row says what happens next, who it's waiting on, and flags what needs attention.
export default async function Projects({ searchParams }) {
  const sp = await searchParams;
  const who = await requireUser('/projects');
  const { rows, paid } = await projectBoard();
  const today = new Date();
  const sel = /^\d+$/.test(sp.sel || '') ? await getProject(Number(sp.sel)) : null;
  const sched = sel ? await schedule(sel.id) : null;
  // The phone log (quick log on log.arcana.work and the Log page) for this job, newest first.
  const notes = sel ? (await query(`select id, at, who, source, status, body, tags, to_char(due_date, 'YYYY-MM-DD') as due from log_notes where thread_kind = 'project' and thread_id = $1 order by at desc limit 60`, [sel.id])).rows : [];
  const wide = sp.wide === '1';
  const list = rows.map((p) => ({ ...p, b: badges(p, today) }))
    .sort((x, y) => Number(x.stage === 'done') - Number(y.stage === 'done') || Number(x.hold) - Number(y.hold)
      || (RANK[x.b[0]?.level] ?? 9) - (RANK[y.b[0]?.level] ?? 9) || String(x.deadline || '9').localeCompare(String(y.deadline || '9')));
  const n = (lvl) => list.filter((p) => p.b.some((b) => b.level === lvl)).length;
  return (
    <>
      <Nav who={who} active="projects" />
      <div className="bar pad">
        <div className="title"><h1>Active projects</h1><div className="sub">{list.length} jobs · click one to open it</div></div>
        <a className="btn solid" href="/projects?new=1">+ New project</a>
        <div className="chips">
          <span className="chip flag">{n('flag')} need attention</span>
          <span className="chip nudge">{list.filter((p) => !p.next_step && p.stage !== 'done').length} without a next step</span>
          <span className="chip">{list.filter((p) => p.stage === 'done').length} awaiting final payment</span>
        </div>
      </div>
      <div className="pad"><Msg sp={sp} /></div>
      <div className="pad plist">
        {list.map((p) => (
          <a key={p.id} href={`/projects?sel=${p.id}`} className={`prow ${p.b[0]?.level === 'flag' ? 'flag' : ''} ${sel?.id === p.id ? 'sel' : ''} ${p.stage === 'done' ? 'done' : ''}`}>
            <div className="prow-id">
              <span className="id">{p.code || '—'}</span>
              <span className="prow-nm">{p.name}</span>
              <span className="sub">{[p.company, p.client_name].filter(Boolean).join(' · ')}</span>
            </div>
            <div className="prow-next">
              <span className="sub" style={{ fontSize: 11, letterSpacing: '.08em', textTransform: 'uppercase' }}>{p.hold ? 'On hold' : p.stage === 'done' ? 'Delivered' : 'Next step'}</span>
              <span className={p.hold || p.next_step ? '' : 'sub'}>{p.hold ? p.hold_note : p.stage === 'done' ? 'Collect the balance.' : p.next_step || 'Not set yet'}{!p.hold && p.next_due && p.stage !== 'done' ? <span className="sub"> · by {dday(p.next_due)}</span> : null}</span>
            </div>
            <div className="prow-b">
              {p.b.map((b, k) => <span key={k} className={`badge ${b.level}`}>{b.text}</span>)}
              <span className="prow-meta">{[p.total ? money(Number(p.total)) : '', EXIT[p.exit] || ''].filter(Boolean).join(' · ')}</span>
            </div>
          </a>
        ))}
        {!list.length && <div className="sub" style={{ fontSize: 14 }}>No active projects yet.</div>}
        <div className="sub" style={{ fontSize: 13 }}><a href="/projects/paid">{paid} paid in full</a></div>
      </div>
      {(sel || sp.new) && (
        <>
          <a href="/projects" className="pb-scrim" aria-label="Close" />
          <aside className={`side pb-pane${wide && sel ? ' wide' : ''}`}>{sel ? <Pane p={sel} sched={sched} notes={notes} wide={wide} /> : <NewProject />}</aside>
        </>
      )}
    </>
  );
}

function Pane({ p, sched, notes, wide }) {
  const pr = p.proposal;
  const hidden = (op) => <><input type="hidden" name="id" value={p.id} /><input type="hidden" name="op" value={op} /></>;
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
        <div className="stack" style={{ gap: 4, minWidth: 0 }}>
          <span className="sub">{p.code || 'No number'}{p.stage === 'done' ? ' · Delivered, awaiting final payment' : ''}{p.hold ? ' · On hold' : ''}</span>
          <div style={{ fontSize: 22, fontWeight: 500, lineHeight: 1.2 }}>{p.name}</div>
          <div className="sub">{[p.company, p.client_name].filter(Boolean).join(' · ')}{p.email ? <> · <a href={`mailto:${p.email}`}>{p.email}</a></> : null}</div>
        </div>
        <a href="/projects" aria-label="Close" style={{ fontSize: 18, textDecoration: 'none', color: 'var(--ink)' }}>×</a>
      </div>

      <form method="post" action="/api/projects" className="box nextbox">
        {hidden('next')}
        <h2 style={{ fontSize: 16 }}>Next step</h2>
        <input name="next_step" className="fi" defaultValue={p.next_step || ''} placeholder="What has to happen next to keep this moving?" required />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="sub" style={{ fontSize: 13 }}>Waiting on</span>
          {[['us', 'Us'], ['client', 'Client'], ['vendor', 'Vendor']].map(([v, l]) => (
            <label key={v} className="pill"><input type="radio" name="waiting_on" value={v} defaultChecked={p.waiting_on === v} /><span style={{ minHeight: 30 }}>{l}</span></label>
          ))}
          <span className="sub" style={{ fontSize: 13, marginLeft: 8 }}>By</span>
          <input type="date" name="next_due" defaultValue={iso(p.next_due)} className="fi" style={{ padding: '2px 6px', width: 'auto' }} />
          <button className="btn tight solid" style={{ marginLeft: 'auto' }}>Save next step</button>
        </div>
        {p.next_at && <span className="sub" style={{ fontSize: 12 }}>Set {when(p.next_at)}</span>}
      </form>

      <form method="post" action="/api/projects" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {hidden('stage')}
        {p.stage !== 'done' && <button name="to" value="done" className="btn tight">Delivered: balance owed</button>}
        {p.stage === 'done' && <button name="to" value="paid" className="btn tight solid">Final payment received</button>}
        {p.stage === 'done' && <button name="to" value="fab" className="btn tight">Not delivered yet</button>}
      </form>

      {p.hold && <div className="msg err" style={{ margin: 0 }}>On hold: {p.hold_note}</div>}
      <form method="post" action="/api/projects" style={{ display: 'flex', gap: 8 }}>
        {hidden('hold')}
        {!p.hold && <input name="note" className="fi" placeholder="Why it's on hold" style={{ flex: 1 }} />}
        <button className="btn tight">{p.hold ? 'Take off hold' : 'Put on hold'}</button>
      </form>

      <section className="box" style={{ gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
          <h2 style={{ fontSize: 16 }}>Schedule</h2>
          <a href={`/projects?sel=${p.id}${wide ? '' : '&wide=1'}`} className="sub" style={{ fontSize: 13 }}>{wide ? 'Half screen' : 'Full width ↔'}</a>
        </div>
        <ProjectGantt key={p.id} initial={sched} />
      </section>

      <div className="pb-grid">
        <div className="stack" style={{ gap: 16, minWidth: 0 }}>
          <section className="box">
            <h2 style={{ fontSize: 16 }}>From the phone log</h2>
            <div className="sub" style={{ fontSize: 12 }}>Notes recorded on this job in the quick log (Action Button) and the Log page.</div>
            {notes.length === 0 && <div className="sub" style={{ fontSize: 13 }}>Nothing logged on this job yet.</div>}
            <div style={{ display: 'grid', gap: 8, fontSize: 13.5 }}>
              {notes.map((n) => (
                <div key={n.id} style={{ borderTop: '1px solid var(--line)', paddingTop: 6 }}>
                  <span className="sub" style={{ fontSize: 11.5 }}>{when(n.at)} · {n.who}{n.source === 'voice' ? ' · voice' : ''}{n.due ? ` · for ${dday(n.due)}` : ''}{n.tags?.length ? ` · ${n.tags.join(', ')}` : ''}</span>
                  <div style={{ whiteSpace: 'pre-wrap' }}>{n.status === 'ready' ? n.body : n.status === 'pending' ? 'Voice note, transcribing…' : 'Voice note (transcript failed)'}</div>
                </div>
              ))}
            </div>
          </section>
          <section className="box">
            <h2 style={{ fontSize: 16 }}>Shop log</h2>
            <div className="sub" style={{ fontSize: 12 }}>Log each step as it happens: material ordered, sent to powdercoat, client approved, delivered.</div>
            <form method="post" action="/api/projects" className="stack" style={{ gap: 6 }}>{hidden('note')}
              <textarea name="note" className="fi" rows={3} placeholder="What happened?" required style={{ resize: 'vertical' }} />
              <div><button className="btn tight solid">Log it</button></div>
            </form>
            <div className="log" style={{ fontSize: 13, display: 'grid', gap: 8 }}>
              {p.events.map((e, k) => <div key={k} style={{ borderTop: '1px solid var(--line)', paddingTop: 6 }}><span className="sub" style={{ fontSize: 11.5 }}>{when(e.at)} · {e.who}</span><div style={{ whiteSpace: 'pre-wrap' }}>{e.body}</div></div>)}
            </div>
          </section>
        </div>

        <div className="stack" style={{ gap: 16, minWidth: 0 }}>
          {pr && (
            <section className="box">
              <h2 style={{ fontSize: 16 }}>Job questions</h2>
              <div className="sub" style={{ fontSize: 12 }}>Answered at the proposal stage. These drive the schedule rules.</div>
              <QuestionsRO k={pr.checks} />
            </section>
          )}
          <section className="box">
            <h2 style={{ fontSize: 16 }}>Job</h2>
            <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '6px 12px', fontSize: 14 }}>
              <span className="sub">Contract</span><span>{p.total ? money(Number(p.total)) : '—'}</span>
              <span className="sub">Deposit</span><span>{p.deposit_at ? day(p.deposit_at) : '—'}</span>
              <span className="sub">Kickoff</span><span>{p.kickoff ? dday(p.kickoff) : '—'}</span>
              <span className="sub">Timeline</span><span>{pr?.d.timeline || '—'}</span>
              <span className="sub">Deadline</span>
              <form method="post" action="/api/projects" style={{ display: 'flex', gap: 6 }}>{hidden('deadline')}<input type="date" name="deadline" defaultValue={iso(p.deadline)} className="fi" style={{ padding: '2px 6px' }} /><button className="btn tight">Set</button></form>
              <span className="sub">Goes out by</span><span>{p.exit || '—'}</span>
              <span className="sub">Address</span><span>{p.address || pr?.d.address || '—'}</span>
              {pr && <><span className="sub">Signed</span><span>{pr.signedName} · {day(pr.signedAt)} · V{pr.version}</span></>}
            </div>
            <div style={{ display: 'flex', gap: 14, fontSize: 14, flexWrap: 'wrap' }}>
              {p.ref && <a href={`/leads/${p.ref}`}>Ticket {p.ref}</a>}
              {p.ref && <a href={`/leads/${p.ref}/proposal`}>Proposal</a>}
              {p.dropbox_folder && <a href={folderUrl(p.dropbox_folder)} target="_blank" rel="noreferrer">Dropbox ↗</a>}
            </div>
            <details className="pedit">
              <summary className="btn tight" style={{ display: 'inline-flex' }}>Edit details</summary>
              <form method="post" action="/api/projects" className="stack" style={{ gap: 10, marginTop: 10 }}>
                {hidden('edit')}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  {[['code', 'Project number', p.code], ['name', 'Job name', p.name], ['company', 'Company', p.company], ['client_name', 'Contact name', p.client_name],
                    ['email', 'Email', p.email], ['phone', 'Phone', p.phone], ['total', 'Contract total', p.total != null ? String(Number(p.total)) : '']].map(([k, l, v]) => (
                    <label key={k} className="stack" style={{ gap: 4, fontSize: 13 }}><span className="sub">{l}</span><input name={k} className="fi" defaultValue={v || ''} required={k === 'name'} /></label>
                  ))}
                  <label className="stack" style={{ gap: 4, fontSize: 13 }}><span className="sub">Goes out by</span>
                    <select name="exit" className="fi" defaultValue={p.exit || ''}><option value="">—</option><option>Client Pickup</option><option>Delivery</option><option>Installation</option><option>Crated Shipment</option></select>
                  </label>
                  <label className="stack" style={{ gap: 4, fontSize: 13 }}><span className="sub">Kickoff</span><input type="date" name="kickoff" className="fi" defaultValue={iso(p.kickoff)} /></label>
                  <label className="stack" style={{ gap: 4, fontSize: 13 }}><span className="sub">Deadline</span><input type="date" name="deadline" className="fi" defaultValue={iso(p.deadline)} /></label>
                </div>
                <label className="stack" style={{ gap: 4, fontSize: 13 }}><span className="sub">Project address</span><input name="address" className="fi" defaultValue={p.address || ''} /></label>
                <div className="sub" style={{ fontSize: 12 }}>The time clock shows this job as "{p.code || 'number'} - {p.company || p.client_name || 'Company'} | {p.name}" and updates within 5 minutes. Changes are logged.</div>
                <div><button className="btn tight solid">Save changes</button></div>
              </form>
            </details>
          </section>

          {pr ? (
            <>
              <section className="box">
                <h2 style={{ fontSize: 16 }}>Scope of work</h2>
                <div style={{ display: 'grid', gap: 10 }}>
                  {pr.v.lines.map((l) => (
                    <div key={l.id} style={{ display: 'grid', gridTemplateColumns: '28px 1fr auto', gap: 8, fontSize: 13.5 }}>
                      <span className="sub">{l.qty}</span>
                      <div><div style={{ fontWeight: 500 }}>{l.title}</div>{l.bullets.length > 0 && <ul style={{ margin: '4px 0 0', paddingLeft: 16, color: 'var(--mute)' }}>{l.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>}</div>
                      <span>{money(l.price)}</span>
                    </div>
                  ))}
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--line)', paddingTop: 8, fontSize: 13.5 }}><span>Total{pr.v.tax ? ' incl. tax' : ''}</span><b style={{ fontWeight: 500 }}>{money(pr.v.total)}</b></div>
                  <div className="sub" style={{ fontSize: 12.5 }}>{pr.v.payments.map((x) => `${x.label} ${money(x.amount)}`).join(' · ')}</div>
                </div>
              </section>
              {(pr.hours.length > 0 || pr.internalNotes) && (
                <section className="box">
                  <h2 style={{ fontSize: 16 }}>Hours estimate and internal notes</h2>
                  {pr.hours.filter((h) => h.label || h.hrs).map((h) => <div key={h.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5 }}><span>{h.label}</span><span>{h.hrs} h</span></div>)}
                  {pr.internalNotes && <div style={{ whiteSpace: 'pre-wrap', fontSize: 13.5 }}>{pr.internalNotes}</div>}
                </section>
              )}
            </>
          ) : (
            <div className="sub" style={{ fontSize: 13 }}>No proposal in the app for this job{p.monday_id ? ' (imported from Monday). Its details are on the Monday link above.' : '.'}</div>
          )}
        </div>
      </div>
    </div>
  );
}

function NewProject() {
  const row = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 };
  const f = (name, label, props = {}) => (
    <label className="stack" style={{ gap: 4, fontSize: 13 }}><span className="sub">{label}</span><input name={name} className="fi" {...props} /></label>
  );
  return (
    <form method="post" action="/api/projects" className="stack" style={{ gap: 16 }}>
      <input type="hidden" name="op" value="create" />
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <div className="stack" style={{ gap: 4 }}><span className="sub">Add a job by hand</span><div style={{ fontSize: 22, fontWeight: 500 }}>New project</div></div>
        <a href="/projects" aria-label="Close" style={{ fontSize: 18, textDecoration: 'none', color: 'var(--ink)' }}>×</a>
      </div>
      <section className="box">
        <h2 style={{ fontSize: 16 }}>Job</h2>
        <div style={row}>
          {f('code', 'Project number (leave empty for the next one)', { inputMode: 'numeric', placeholder: 'e.g. 26786', pattern: '\\d{5}' })}
          {f('name', 'Job name', { required: true, placeholder: 'e.g. Power Station Rail Milling' })}
          {f('total', 'Contract total', { inputMode: 'decimal', placeholder: '$' })}
          <label className="stack" style={{ gap: 4, fontSize: 13 }}><span className="sub">Goes out by</span>
            <select name="exit" className="fi" defaultValue=""><option value="">—</option><option>Client Pickup</option><option>Delivery</option><option>Installation</option><option>Crated Shipment</option></select>
          </label>
          {f('kickoff', 'Kickoff', { type: 'date' })}
          {f('deadline', 'Deadline', { type: 'date' })}
        </div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}><input type="checkbox" name="deposit_paid" defaultChecked /> Deposit already paid</label>
      </section>
      <section className="box">
        <h2 style={{ fontSize: 16 }}>Client</h2>
        <div style={row}>
          {f('company', 'Company')}
          {f('client_name', 'Contact name')}
          {f('email', 'Email', { type: 'email' })}
          {f('phone', 'Phone', { type: 'tel' })}
        </div>
        {f('address', 'Project address')}
      </section>
      <section className="box">
        <h2 style={{ fontSize: 16 }}>Next step</h2>
        <input name="next_step" className="fi" placeholder="What has to happen next to keep this moving?" />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="sub" style={{ fontSize: 13 }}>Waiting on</span>
          {[['us', 'Us'], ['client', 'Client'], ['vendor', 'Vendor']].map(([v, l]) => (
            <label key={v} className="pill"><input type="radio" name="waiting_on" value={v} /><span style={{ minHeight: 30 }}>{l}</span></label>
          ))}
          <span className="sub" style={{ fontSize: 13, marginLeft: 8 }}>By</span>
          <input type="date" name="next_due" className="fi" style={{ padding: '2px 6px', width: 'auto' }} />
        </div>
      </section>
      <div><button className="btn solid">Add project</button></div>
    </form>
  );
}
