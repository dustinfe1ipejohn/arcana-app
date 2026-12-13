import { requireUser } from '../../lib/auth.js';
import { projectBoard, getProject, PSTAGES, pstageName } from '../../lib/projects.js';
import { mondayConfigured } from '../../lib/monday.js';
import { folderUrl } from '../../lib/dropbox.js';
import { money } from '../../lib/proposalModel.js';
import Nav from '../Nav.js';
import Msg from '../Msg.js';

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
          <form method="post" action="/api/projects/import"><button className="btn">Import from Monday</button></form>
        )}
      </div>
      <div className="pad"><Msg sp={sp} /></div>
      <div className={`layout pb pad ${sel ? "has-sel" : ""}`}>
        <div className="main">
          <div className="cols-wrap">
            <div className="cols pcols">
              {PSTAGES.map((s, si) => {
                const list = rows.filter((p) => p.stage === s.key);
                return (
                  <section className={`col pcol-${si}`} key={s.key} aria-label={s.title}>
                    <div className="col-h"><h2>{s.title}</h2><span>{list.length}</span></div>
                    <div className="rule">{s.rule}</div>
                    {list.map((p) => {
                      const due = dueInfo(p, today);
                      return (
                        <a key={p.id} href={`/projects?sel=${p.id}`} className={`card ${due?.level === 'flag' ? 'flag' : ''} ${sel?.id === p.id ? 'sel' : ''}`}>
                          <div className="top"><span className="id">{p.code || '—'}</span>{p.hold ? <span className="badge nudge">On hold</span> : due && <span className={`badge ${due.level}`}>{due.text}</span>}</div>
                          <div className="nm">{p.name}</div>
                          <div className="rq">{p.company || p.client_name || ''}</div>
                          <div className="ft"><span>{p.total ? money(Number(p.total)) : ''}</span><span>{EXIT[p.exit] || ''}</span></div>
                        </a>
                      );
                    })}
                    {!list.length && <div className="empty">Nothing here.</div>}
                  </section>
                );
              })}
            </div>
          </div>
          <div className="sub" style={{ fontSize: 13 }}><a href="/projects/paid">{paid} paid in full</a></div>
        </div>
        {sel && <aside className="side pb-pane"><Pane p={sel} /></aside>}
      </div>
    </>
  );
}

function Pane({ p }) {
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

      <section className="box">
        <h2 style={{ fontSize: 16 }}>Job</h2>
        <div className="kv" style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '6px 12px', fontSize: 14 }}>
          <span className="sub">Contract</span><span>{p.total ? money(Number(p.total)) : '—'}</span>
          <span className="sub">Deposit</span><span>{p.deposit_at ? day(p.deposit_at) : '—'}</span>
          <span className="sub">Kickoff</span><span>{p.kickoff ? day(p.kickoff) : '—'}</span>
          <span className="sub">Deadline</span>
          <form method="post" action="/api/projects" style={{ display: 'flex', gap: 6 }}>{hidden('deadline')}<input type="date" name="deadline" defaultValue={iso(p.deadline)} className="fi" style={{ padding: '2px 6px' }} /><button className="btn tight">Set</button></form>
          <span className="sub">Goes out by</span><span>{p.exit || '—'}</span>
          <span className="sub">Address</span><span>{p.address || '—'}</span>
        </div>
        <div style={{ display: 'flex', gap: 14, fontSize: 14, marginTop: 10 }}>
          {p.ref && <a href={`/leads/${p.ref}`}>Ticket {p.ref}</a>}
          {p.ref && <a href={`/leads/${p.ref}/proposal`}>Proposal</a>}
          {p.dropbox_folder && <a href={folderUrl(p.dropbox_folder)} target="_blank" rel="noreferrer">Dropbox ↗</a>}
          {p.monday_id && <a href={`https://arcanametals.monday.com/boards/18416053672/pulses/${p.monday_id}`} target="_blank" rel="noreferrer">Monday ↗</a>}
        </div>
      </section>

      <section className="box">
        <h2 style={{ fontSize: 16 }}>Notes and history</h2>
        <form method="post" action="/api/projects" style={{ display: 'flex', gap: 8 }}>{hidden('note')}<input name="note" className="fi" placeholder="Log a note" style={{ flex: 1 }} /><button className="btn tight">Add</button></form>
        <div className="log" style={{ fontSize: 13, display: 'grid', gap: 6 }}>
          {p.events.map((e, k) => <div key={k}><span className="sub">{when(e.at)} · {e.who}</span><div>{e.body}</div></div>)}
        </div>
      </section>
    </div>
  );
}
