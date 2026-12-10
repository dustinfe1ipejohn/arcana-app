import { requireUser } from '../../lib/auth.js';
import { board, clock, getLead, STAGES } from '../../lib/leads.js';
import Nav from '../Nav.js';
import Msg from '../Msg.js';
import TicketPane from './TicketPane.js';
import { Bin } from './Trash.js';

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
  const sel = /^INQ-\d{2}-\d{4,}$/.test(sp.sel || '') ? await getLead(sp.sel) : null;

  return (
    <>
      <Nav who={who} />
      <div className="bar pad">
        <div className="title">
          <h1>Inquiries</h1>
          <div className="sub">Click a card to open the ticket on the right</div>
        </div>
        <div className="chips">
          <span className="chip flag">{counts.flag} overdue</span>
          <span className="chip nudge">{counts.nudge} due soon</span>
          <span className="chip">{counts.open} open</span>
        </div>
        <a className="btn solid" href="/leads/new">+ New inquiry</a>
      </div>
      <div className="pad"><Msg sp={sp} /></div>

      <div className="layout lb pad">
        <div className="main">
          <div className="cols-wrap">
            <div className="cols">
              {STAGES.map((s) => {
                const list = cards.filter((k) => k.stage === s.key).sort((a, b) => RANK[a.c.level] - RANK[b.c.level] || new Date(a.due_at || 8.64e15) - new Date(b.due_at || 8.64e15));
                return (
                  <section className={`col col-${s.key}`} key={s.key} aria-label={s.title}>
                    <div className="col-h"><h2>{s.title}</h2><span>{list.length}</span></div>
                    <div className="rule">{s.rule}</div>
                    {list.map((k) => (
                      <a key={k.ref} href={`/leads?sel=${k.ref}`} data-ref={k.ref} data-title={k.project_name || ''} className={`card ${k.c.level === 'flag' ? 'flag' : ''} ${k.ref === sp.sel ? 'sel' : ''}`}>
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
          <Bin selected={sel?.ref || ''} />
          <div className="sub" style={{ fontSize: 13 }}>Closed: <a href="/leads/closed">{won} won · {lost} not a fit</a></div>
        </div>

        <aside className={`side lb-pane ${sel ? '' : 'empty'}`} id="next">
          {sel ? <TicketPane r={sel} /> : (
            <div style={{ fontSize: 14, color: 'var(--mute)', lineHeight: 1.6 }}>Select a card to open its ticket here: client, project, files, next step and history.</div>
          )}
        </aside>
      </div>
    </>
  );
}
