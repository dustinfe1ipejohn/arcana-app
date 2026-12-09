import { requireUser } from '../../lib/auth.js';
import { board, clock, STAGES, stageName } from '../../lib/leads.js';
import Nav from '../Nav.js';
import Msg from '../Msg.js';
import Actions from './Actions.js';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Leads · ARCANA' };

const RANK = { flag: 0, nudge: 1, ok: 2 };

export default async function Board({ searchParams }) {
  const sp = await searchParams;
  const who = await requireUser('/leads');
  const { rows, won, lost } = await board();
  const now = Date.now();
  const cards = rows.map((r) => ({ ...r, c: clock(r, now) }));
  const counts = { flag: cards.filter((k) => k.c.level === 'flag').length, nudge: cards.filter((k) => k.c.level === 'nudge').length, open: cards.length };
  const sel = cards.find((k) => k.ref === sp.sel);

  return (
    <>
      <Nav who={who} />
      <div className="bar pad">
        <div className="title">
          <h1>Inquiries</h1>
          <div className="sub">Click a card to see the next step · open it for the full ticket</div>
        </div>
        <div className="chips">
          <span className="chip flag">{counts.flag} overdue</span>
          <span className="chip nudge">{counts.nudge} due soon</span>
          <span className="chip">{counts.open} open</span>
        </div>
        <a className="btn solid" href="/leads/new">+ New inquiry</a>
      </div>
      <div className="pad"><Msg sp={sp} /></div>

      <div className="layout pad">
        <div className="main">
          <div className="cols-wrap">
            <div className="cols">
              {STAGES.map((s) => {
                const list = cards.filter((k) => k.stage === s.key).sort((a, b) => RANK[a.c.level] - RANK[b.c.level] || new Date(a.due_at || 8.64e15) - new Date(b.due_at || 8.64e15));
                return (
                  <section className="col" key={s.key} aria-label={s.title}>
                    <div className="col-h"><h2>{s.title}</h2><span>{list.length}</span></div>
                    <div className="rule">{s.rule}</div>
                    {list.map((k) => (
                      <a key={k.ref} href={`/leads?sel=${k.ref}#next`} className={`card ${k.c.level === 'flag' ? 'flag' : ''} ${k.ref === sp.sel ? 'sel' : ''}`}>
                        <div className="top"><span className="id">{k.ref}</span><span className={`badge ${k.c.level}`}>{k.c.text}</span></div>
                        <div className="nm">{k.company || k.name}</div>
                        <div className="rq">{k.project_name}</div>
                        <div className="ft"><span>{k.client_type || '—'}</span><span>{k.source}</span></div>
                        {k.substatus && <div className="st">{k.substatus}</div>}
                      </a>
                    ))}
                    {!list.length && <div className="empty">Nothing here.</div>}
                  </section>
                );
              })}
            </div>
          </div>
          <div className="sub" style={{ fontSize: 13 }}>Closed: <a href="/leads/closed">{won} won · {lost} not a fit</a></div>
        </div>

        <aside className="side" id="next">
          {!sel ? (
            <div style={{ fontSize: 14, color: 'var(--mute)', lineHeight: 1.6 }}>Select a card to see the next step.</div>
          ) : (
            <>
              <div className="stack" style={{ gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span className="sub" style={{ fontVariantNumeric: 'tabular-nums' }}>{sel.ref} · {stageName(sel.stage)}</span>
                  <span className={`badge ${sel.c.level}`}>{sel.c.text}</span>
                </div>
                <div style={{ fontSize: 20, fontWeight: 500 }}>{sel.company || sel.name}</div>
                <div style={{ fontSize: 14, color: 'var(--ink2)' }}>{sel.project_name}</div>
                <div className="sub">Callback: {sel.owner || '—'}{sel.company ? ` · ${sel.name}` : ''}</div>
              </div>
              <a className="btn full" href={`/leads/${sel.ref}`}>Open full ticket</a>
              <div className="stack">
                <div className="meta">Next step</div>
                <Actions r={sel} back="board" />
              </div>
            </>
          )}
        </aside>
      </div>
    </>
  );
}
