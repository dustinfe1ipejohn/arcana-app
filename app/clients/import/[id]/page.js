import { notFound } from 'next/navigation';
import { requireUser } from '../../../../lib/auth.js';
import { getImport } from '../../../../lib/clients.js';
import Nav from '../../../Nav.js';
import Msg from '../../../Msg.js';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Review import · ARCANA' };

const src = (s) => ({ quickbooks: 'QuickBooks', monday: 'Monday', both: 'Both' }[s] || s);

export default async function Review({ params, searchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const who = await requireUser(`/clients/import/${id}`);
  const imp = await getImport(Number(id));
  if (!imp) notFound();
  const { counts, excluded, merged, clients } = imp.data;
  const flagged = clients.filter((c) => c.review);
  const Stat = ({ n, l }) => <div className="box" style={{ padding: 14, gap: 2 }}><b style={{ fontSize: 24, fontWeight: 500 }}>{n}</b><span className="sub">{l}</span></div>;
  const th = { padding: '6px 10px 6px 0', fontWeight: 400, textAlign: 'left' };
  const td = { padding: '8px 10px 8px 0', borderTop: '1px solid var(--line)', verticalAlign: 'top' };

  return (
    <>
      <Nav who={who} active="clients" />
      <div className="bar pad">
        <div className="title"><div className="sub"><a href="/clients/import">← Start over</a></div><h1>Review the import</h1></div>
        {imp.done_at ? <span className="chip">Loaded</span> : (
          <form method="post" action="/api/clients/commit">
            <input type="hidden" name="import_id" value={imp.id} />
            <button className="btn solid">Load {clients.length} clients</button>
          </form>
        )}
      </div>
      <div className="pad"><Msg sp={sp} /></div>
      <div className="pad stack" style={{ paddingTop: 20, paddingBottom: 48, gap: 28 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
          <Stat n={counts.qbo} l="rows in QuickBooks" />
          <Stat n={counts.monday} l="rows in Monday" />
          <Stat n={counts.matched} l="Monday rows matched to QuickBooks" />
          <Stat n={merged.length} l="duplicates merged" />
          <Stat n={excluded.length} l="left out" />
          <Stat n={clients.length} l="clients to load" />
          <Stat n={flagged.length} l="to check after loading" />
        </div>
        <div className="sub" style={{ fontSize: 14, maxWidth: 820 }}>
          Project names, jobs listed under a customer, and entries with no email or phone are left out. Same-person duplicates are merged.
          Anything still uncertain loads with a "Check" note, so you can fix or delete it from the Clients tab.
        </div>

        <section className="stack">
          <h2 style={{ fontSize: 16 }}>To check ({flagged.length})</h2>
          <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: 700 }}>
            <thead><tr className="meta"><th style={th}>Name</th><th style={th}>Company</th><th style={th}>Phone</th><th style={th}>Email</th><th style={th}>Why</th></tr></thead>
            <tbody>{flagged.map((c, i) => (
              <tr key={i}><td style={td}><b style={{ fontWeight: 500 }}>{c.name}</b></td><td style={td}>{c.company || '—'}</td><td style={td}>{c.phone || '—'}</td><td style={{ ...td, overflowWrap: 'anywhere' }}>{c.email || '—'}</td><td style={td}>{c.review}</td></tr>
            ))}</tbody>
          </table></div>
        </section>

        <section className="stack">
          <h2 style={{ fontSize: 16 }}>Duplicates merged ({merged.length})</h2>
          {merged.length ? <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14 }}>{merged.map((m, i) => <li key={i}><b style={{ fontWeight: 500 }}>{m.kept}</b> kept, "{m.dropped}" folded in ({src(m.source)}, {m.why})</li>)}</ul> : <div className="sub">None.</div>}
        </section>

        <section className="stack">
          <h2 style={{ fontSize: 16 }}>Left out ({excluded.length})</h2>
          {excluded.length ? <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14 }}>{excluded.map((x, i) => <li key={i}><b style={{ fontWeight: 500 }}>{x.name}</b> ({src(x.source)}): {x.why}</li>)}</ul> : <div className="sub">None.</div>}
        </section>

        <section className="stack">
          <h2 style={{ fontSize: 16 }}>Everything that will load ({clients.length})</h2>
          <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 820 }}>
            <thead><tr className="meta"><th style={th}>Name</th><th style={th}>Company</th><th style={th}>Phone</th><th style={th}>Email</th><th style={th}>Type</th><th style={th}>ST-120</th><th style={th}>From</th></tr></thead>
            <tbody>{clients.map((c, i) => (
              <tr key={i}><td style={td}>{c.name}</td><td style={td}>{c.company || '—'}</td><td style={{ ...td, whiteSpace: 'nowrap' }}>{c.phone || '—'}</td><td style={{ ...td, overflowWrap: 'anywhere' }}>{c.email || '—'}</td><td style={td}>{c.client_type || '—'}</td><td style={td}>{c.st120 ? 'On file' : c.tax_exempt ? 'Exempt · no form' : '—'}</td><td style={td}>{src(c.source)}</td></tr>
            ))}</tbody>
          </table></div>
        </section>
      </div>
    </>
  );
}
