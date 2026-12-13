import { requireUser } from '../../lib/auth.js';
import { projectBoard, getProject, PSTAGES, pstageName } from '../../lib/projects.js';
import { mondayConfigured } from '../../lib/monday.js';
import { folderUrl } from '../../lib/dropbox.js';
import { money } from '../../lib/proposalModel.js';
import Nav from '../Nav.js';
import Msg from '../Msg.js';
import Kanban from './Kanban.js';
import QuestionsRO from './QuestionsRO.js';
import '../leads/[ref]/proposal/gen.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Active projects · ARCANA' };

const day = (d) => (d ? new Date(typeof d === 'string' && d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' }) : '');
const when = (d) => new Date(d).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const EXIT = { 'Client Pickup': 'Pickup', Delivery: 'Delivery', Installation: 'Install', 'Crated Shipment': 'Ship' };
const iso = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');

function dueInfo(p, today) {
  if (!p.deadline || ['done'].includes(p.stage)) return null;
  const days = Math.round((new Date(`${iso(p.deadline)}T12:00:00`) - today) / 86400000);
  if (days < 0) return { level: 'flag', text: `${-days}d late` };
  if (days <= 7) return { level: 'nudge', text: days === 0 ? 'Due today' : `Due in ${days}d` };
  return { level: 'ok', text: `Due ${day(p.deadline)}` };
}

export default async function Projects({ searchParams }) {
  const sp = await searchParams;
  const who = await requireUser('/projects');
  const { rows, paid } = await projectBoard();
  const today = new Date();
  const sel = /^\d+$/.test(sp.sel || '') ? await getProject(Number(sp.sel)) : null;
  const late = rows.filter((p) => dueInfo(p, today)?.level === 'flag').length;
  const held = rows.filter((p) => p.hold).length;
  const owed = rows.filter((p) => p.stage === 'done').length;
  return (
    <>
      <Nav who={who} active="projects" />
      <div className="bar pad">
        <div className="title"><h1>Active projects</h1><div className="sub">Click a card to open it on the right</div></div>
        <div className="chips">
          <span className="chip flag">{late} late</span>
          <span className="chip nudge">{held} on hold</span>
          <span className="chip">{owed} awaiting final payment</span>
        </div>
        {mondayConfigured() && (
          <form method="post" action="/api/projects/import"><button className="btn">Import active jobs from Monday</button></form>
        )}
      </div>
      <div className="pad"><Msg sp={sp} /></div>
      <div className="pad" style={{ paddingTop: 20, paddingBottom: 32 }}>
        <Kanban stages={PSTAGES} selId={sel?.id || null} cols={Object.fromEntries(PSTAGES.map((s) => [s.key, rows.filter((p) => p.stage === s.key).map((p) => {
          const due = dueInfo(p, today);
          return { id: p.id, code: p.code, name: p.name, who: p.company || p.client_name || '', hold: p.hold, dueLevel: due?.level || '', dueText: due?.text || '',
            total: p.total ? money(Number(p.total)) : '', exit: EXIT[p.exit] || '' };
        })]))} />
        <div className="sub" style={{ fontSize: 13, marginTop: 12 }}><a href="/projects/paid">{paid} paid in full</a> · Drag a card to another column to move it.</div>
      </div>
      {sel && (
        <>
          <a href="/projects" className="pb-scrim" aria-label="Close" />
          <aside className="side pb-pane"><Pane p={sel} /></aside>
        </>
      )}
    </>
  );
}

function Pane({ p }) {
  const pr = p.proposal;
  const i = PSTAGES.findIndex((s) => s.key === p.stage);
  const next = p.stage === 'done' ? { key: 'paid', title: 'Final payment received' } : PSTAGES[i + 1];
  const prev = PSTAGES[i - 1];
  const hidden = (op) => <><input type="hidden" name="id" value={p.id} /><input type="hidden" name="op" value={op} /></>;
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
        <div className="stack" style={{ gap: 4, minWidth: 0 }}>
          <span className="sub">{p.code || 'No number'} · {pstageName(p.stage)}{p.hold ? ' · On hold' : ''}</span>
          <div style={{ fontSize: 22, fontWeight: 500, lineHeight: 1.2 }}>{p.name}</div>
          <div className="sub">{[p.company, p.client_name].filter(Boolean).join(' · ')}{p.email ? <> · <a href={`mailto:${p.email}`}>{p.email}</a></> : null}</div>
        </div>
        <a href="/projects" aria-label="Close" style={{ fontSize: 18, textDecoration: 'none', color: 'var(--ink)' }}>×</a>
      </div>

      <form method="post" action="/api/projects" className="tp-row" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {hidden('stage')}
        {next && <button name="to" value={next.key} className="btn tight solid">{next.key === 'paid' ? 'Final payment received' : `Move to ${next.title}`} →</button>}
        {prev && <button name="to" value={prev.key} className="btn tight">← Back to {prev.title}</button>}
        {i >= 0 && <details className="pick"><summary className="btn tight">Jump to…</summary>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>{PSTAGES.filter((s) => s.key !== p.stage).map((s) => <button key={s.key} name="to" value={s.key} className="btn tight">{s.title}</button>)}</div>
        </details>}
      </form>

      {p.hold && <div className="msg err" style={{ margin: 0 }}>On hold: {p.hold_note}</div>}
      <form method="post" action="/api/projects" style={{ display: 'flex', gap: 8 }}>
        {hidden('hold')}
        {!p.hold && <input name="note" className="fi" placeholder="Why it's on hold" style={{ flex: 1 }} />}
        <button className="btn tight">{p.hold ? 'Take off hold' : 'Put on hold'}</button>
      </form>

      <div className="pb-grid">
        <div className="stack" style={{ gap: 16, minWidth: 0 }}>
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
          <section className="box">
            <h2 style={{ fontSize: 16 }}>Job</h2>
            <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '6px 12px', fontSize: 14 }}>
              <span className="sub">Contract</span><span>{p.total ? money(Number(p.total)) : '—'}</span>
              <span className="sub">Deposit</span><span>{p.deposit_at ? day(p.deposit_at) : '—'}</span>
              <span className="sub">Kickoff</span><span>{p.kickoff ? day(p.kickoff) : '—'}</span>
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
              {p.monday_id && <a href={`https://arcanametals.monday.com/boards/18416053672/pulses/${p.monday_id}`} target="_blank" rel="noreferrer">Monday ↗</a>}
            </div>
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
              <section className="box">
                <h2 style={{ fontSize: 16 }}>Job questions</h2>
                <QuestionsRO k={pr.checks} />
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
