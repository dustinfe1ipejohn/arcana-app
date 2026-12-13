import { requireUser } from '../../../lib/auth.js';
import { closedList, stageName } from '../../../lib/leads.js';
import Nav from '../../Nav.js';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Closed inquiries · ARCANA' };

export default async function Closed() {
  const who = await requireUser('/leads/closed');
  const rows = await closedList();
  return (
    <>
      <Nav who={who} />
      <div className="bar pad"><div className="title"><div className="sub"><a href="/leads">← Board</a></div><h1>Closed inquiries</h1></div></div>
      <div className="pad stack" style={{ paddingTop: 20, paddingBottom: 40, maxWidth: 900 }}>
        {rows.map((r) => (
          <a key={r.ref} href={`/leads/${r.ref}`} className="card" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <span><span className="id">{r.ref}</span> · <b style={{ fontWeight: 500 }}>{r.company || r.name}</b> · {r.project_name}</span>
            <span className={`badge ${r.stage === 'won' ? '' : 'flag'}`}>{stageName(r.stage)}{r.deposit_paid_at ? ' · Deposit paid' : ''} · {new Date(r.stage_at).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' })}</span>
          </a>
        ))}
        {!rows.length && <div className="sub" style={{ fontSize: 14 }}>Nothing closed yet.</div>}
      </div>
    </>
  );
}
