import { Fragment } from 'react';
import { people } from '../../lib/auth.js';
import { clock, stageName } from '../../lib/leads.js';
import Actions from './Actions.js';
import AddFiles from './AddFiles.js';
import { DeleteLead } from './Trash.js';
import JobQuestions from './JobQuestions.js';
import { checksFor } from '../../lib/proposals.js';
import './[ref]/proposal/gen.css';
import { dropboxReady, thumbnails } from '../../lib/dropbox.js';

// The whole ticket, shown in the board's right-hand pane: client, project, files, next step, owner, notes and history.
const when = (d) => new Date(d).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const day = (d) => (d ? new Date(d).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }) : '');
const Kv = ({ rows }) => <dl className="kv">{rows.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v || '—'}</dd></Fragment>)}</dl>;

export default async function TicketPane({ r }) {
  const c = clock(r);
  const open = ['new', 'talk', 'quote', 'sent'].includes(r.stage);
  const box = await dropboxReady();
  const thumbs = box && r.dropbox_folder && r.file_names.length
    ? await thumbnails(`${r.dropbox_folder}/01_Intake`, r.file_names.map((name) => ({ name })), 'w256h256').catch(() => [])
    : [];
  const shown = new Set(thumbs.map((t) => t.name));
  const jq = r.stage !== 'lost' ? await checksFor(r.id).catch(() => null) : null;
  return (
    <>
      <div className="tp-head">
        <div className="stack" style={{ gap: 4, minWidth: 0 }}>
          <span className="sub" style={{ fontVariantNumeric: 'tabular-nums' }}>{r.ref} · {stageName(r.stage)}{r.substatus ? ` · ${r.substatus}` : ''}</span>
          <div style={{ fontSize: 22, fontWeight: 500, lineHeight: 1.2 }}>{r.project_name}</div>
          <div className="sub" style={{ fontSize: 14 }}>{r.company || r.name}{r.company ? ` · ${r.name}` : ''} · Callback: {r.owner || '—'}</div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flex: 'none' }}>
          {open && <span className={`badge ${c.level}`}>{c.text}</span>}
          <a href="/leads" aria-label="Close" style={{ fontSize: 18, textDecoration: 'none', color: 'var(--ink)', lineHeight: 1 }}>×</a>
        </div>
      </div>
      <div className="tpane">
        <div className="stack" style={{ gap: 20 }}>
          <section className="box">
            <h2 style={{ fontSize: 16 }}>Client</h2>
            <div className="kv2">
              <Kv rows={[['Name', r.name], ['Company', r.company], ['Phone', r.phone]]} />
              <Kv rows={[['Email', r.email], ['Client type', (r.client_type || '') + (r.tax_exempt ? ' · tax exempt' : '')], ['Came in by', `${r.source} · ${when(r.created_at)}${r.created_by && r.created_by !== r.source ? ` · ${r.created_by}` : ''}`]]} />
            </div>
            <div className="sub" style={{ fontSize: 14 }}>
              {r.phone && <a href={`tel:${r.phone.replace(/[^\d+]/g, '')}`}>Call</a>}
              {r.phone && r.email && ' · '}
              {r.email && <a href={`mailto:${r.email}?subject=${encodeURIComponent(`${r.project_name} (${r.ref})`)}`}>Email</a>}
            </div>
          </section>
          <section className="box">
            <h2 style={{ fontSize: 16 }}>The project, in their words</h2>
            <Kv rows={[['Project', r.project_name], ['Address', r.address], ['Needed by', day(r.needed_by)], ['What they need', r.scope]]} />
          </section>
          <section className="box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: 16 }}>Files ({r.file_names.length})</h2>
              {r.dropbox_url && <a href={r.dropbox_url} target="_blank" rel="noreferrer" style={{ fontSize: 13 }}>Open the Dropbox folder</a>}
            </div>
            {thumbs.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 10 }}>
                {thumbs.map((t) => (
                  <figure key={t.name} style={{ margin: 0 }}>
                    <img src={`data:image/jpeg;base64,${t.data.toString('base64')}`} alt={t.name} style={{ width: '100%', aspectRatio: '4/3', objectFit: 'cover', borderRadius: 2, background: 'var(--wash2)', display: 'block' }} />
                    <figcaption className="sub" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 4 }}>{t.name}</figcaption>
                  </figure>
                ))}
              </div>
            )}
            {r.file_names.filter((n) => !shown.has(n)).length > 0 && <div className="sub" style={{ fontSize: 13 }}>{r.file_names.filter((n) => !shown.has(n)).join(' · ')}</div>}
            {!r.file_names.length && <div className="sub" style={{ fontSize: 14 }}>No files yet.</div>}
            {box ? <AddFiles refId={r.ref} /> : <div className="sub" style={{ fontSize: 13 }}>Connect Dropbox in <a href="/settings">Settings</a> to add files.</div>}
          </section>
        </div>

        <div className="stack" style={{ gap: 20 }}>
          <section className="box tp-next">
            <div className="meta">Next step</div>
            {r.stage !== 'lost' && (
              // Always reachable: the main step at Ready to quote, a secondary one before that.
              <a className={`btn full ${['quote', 'sent', 'won'].includes(r.stage) ? 'solid' : ''}`} href={`/leads/${r.ref}/proposal`} style={{ justifyContent: 'center' }}>
                {['sent', 'won'].includes(r.stage) ? 'Open the proposal' : r.stage === 'quote' ? 'Build the proposal' : 'Start the proposal'}
              </a>
            )}
            <Actions r={r} back="board" />
          </section>
          {jq && <JobQuestions key={r.ref} refId={r.ref} initial={jq.checks} locked={jq.locked} />}
          <section className="box tp-owner">
            <div className="meta">Callback owner</div>
            <form method="post" action="/api/leads" className="pills">
              <input type="hidden" name="ref" value={r.ref} /><input type="hidden" name="back" value="board" /><input type="hidden" name="op" value="owner" />
              {people().map((p) => (
                <button key={p} name="owner" value={p} className={`btn ${p === r.owner ? 'solid' : ''}`} style={{ minHeight: 40 }}>{p}</button>
              ))}
            </form>
          </section>
          <section className="box tp-notes">
            <div className="meta">Notes and history</div>
            <form method="post" action="/api/leads" className="stack">
              <input type="hidden" name="ref" value={r.ref} /><input type="hidden" name="back" value="board" /><input type="hidden" name="op" value="note" />
              <textarea className="fi" name="note" placeholder="What was said, what's next" required />
              <button className="btn">Add note</button>
            </form>
            <ul className="log">
              {r.events.map((e, i) => (
                <li key={i} className={e.kind === 'note' ? 'note' : ''}><div className="when">{when(e.at)} · {e.who || '—'}</div>{e.body}</li>
              ))}
            </ul>
          </section>
        </div>
      </div>
      <div style={{ order: 9, borderTop: '1px solid var(--line)', paddingTop: 14 }}><DeleteLead refId={r.ref} title={r.project_name} /></div>
    </>
  );
}
