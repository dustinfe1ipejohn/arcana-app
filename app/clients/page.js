import { requireUser } from '../../lib/auth.js';
import { listClients } from '../../lib/clients.js';
import Nav from '../Nav.js';
import Msg from '../Msg.js';
import { SelectAll, DeleteButton } from './Bulk.js';

const st = (c) => (c.st120 ? (/^https?:\/\//.test(c.st120) ? <a href={c.st120.split(/[\s,]+/)[0]} target="_blank" rel="noreferrer">View</a> : 'On file') : c.tax_exempt ? 'Exempt · no form' : '—');

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Clients · ARCANA' };

export default async function Clients({ searchParams }) {
  const sp = await searchParams;
  const who = await requireUser('/clients');
  const review = sp.review === '1';
  const { rows, total, needReview } = await listClients({ q: sp.q || '', review });
  return (
    <>
      <Nav who={who} active="clients" />
      <div className="bar pad">
        <div className="title"><h1>Clients</h1><div className="sub">{total} clients · {needReview} to check</div></div>
        <form method="get" action="/clients" style={{ display: 'flex', gap: 8 }}>
          {review && <input type="hidden" name="review" value="1" />}
          <input className="fi" name="q" defaultValue={sp.q || ''} placeholder="Search name, company, email" style={{ minWidth: 260 }} />
          <button className="btn">Search</button>
        </form>
        <a className="btn" href="/clients/import">Import from QuickBooks + Monday</a>
      </div>
      <div className="pad"><Msg sp={sp} /></div>
      <div className="pad" style={{ paddingTop: 16, paddingBottom: 40 }}>
        <div className="chips" style={{ marginBottom: 14 }}>
          <a className={`chip ${!review ? 'nudge' : ''}`} href="/clients" style={{ textDecoration: 'none' }}>All</a>
          <a className={`chip ${review ? 'nudge' : ''}`} href="/clients?review=1" style={{ textDecoration: 'none' }}>To check ({needReview})</a>
        </div>
        {!total && (
          <div className="box" style={{ maxWidth: 640 }}>
            <div style={{ fontSize: 15 }}>No clients yet.</div>
            <div className="sub" style={{ fontSize: 14 }}>Import your QuickBooks customers and Monday's Customers board once. New inquiries add new clients from then on.</div>
            <div><a className="btn solid" href="/clients/import">Start the import</a></div>
          </div>
        )}
        {rows.length > 0 && (
          <form method="post" action="/api/clients/commit" style={{ overflowX: 'auto' }}>
            <input type="hidden" name="back" value={`/clients${review ? '?review=1' : ''}`} />
            <div style={{ marginBottom: 10 }}><DeleteButton /></div>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: 900 }}>
              <thead>
                <tr className="meta" style={{ textAlign: 'left' }}>
                  <th style={{ padding: '8px 8px 8px 0', width: 28 }}><SelectAll /></th>
                  {['Name', 'Company', 'Phone', 'Email', 'Type', 'ST-120', 'From'].map((h) => <th key={h} style={{ padding: 8, fontWeight: 400 }}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} style={{ borderTop: '1px solid var(--line)', verticalAlign: 'top' }}>
                    <td style={{ padding: '10px 8px 10px 0' }}><input type="checkbox" name="ids" value={c.id} aria-label={`Select ${c.name}`} /></td>
                    <td style={{ padding: 8 }}>
                      <a href={`/clients/${c.id}`} style={{ fontWeight: 500, textDecoration: 'none' }}>{c.name}</a>
                      {c.review && <div style={{ marginTop: 4 }}><span className="badge nudge" style={{ whiteSpace: 'normal' }}>Check: {c.review}</span></div>}
                    </td>
                    <td style={{ padding: 8 }}>{c.company || '—'}</td>
                    <td style={{ padding: 8, whiteSpace: 'nowrap' }}>{c.phone || '—'}</td>
                    <td style={{ padding: 8, overflowWrap: 'anywhere' }}>{c.email || '—'}</td>
                    <td style={{ padding: 8 }}>{c.client_type || '—'}</td>
                    <td style={{ padding: 8, whiteSpace: 'nowrap' }}>{st(c)}</td>
                    <td style={{ padding: 8 }}>{{ quickbooks: 'QuickBooks', monday: 'Monday', both: 'Both', app: 'App' }[c.source]}{c.n_inq ? <div className="sub">{c.n_inq} inquir{c.n_inq === 1 ? 'y' : 'ies'}</div> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 500 && <p className="sub">Showing the first 500. Search to narrow it down.</p>}
          </form>
        )}
        {total > 0 && !rows.length && <p className="sub" style={{ fontSize: 14 }}>No clients match.</p>}
      </div>
    </>
  );
}
