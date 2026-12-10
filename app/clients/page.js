import { requireUser } from '../../lib/auth.js';
import { listClients } from '../../lib/clients.js';
import Nav from '../Nav.js';
import Msg from '../Msg.js';
import ClientsTable from './ClientsTable.js';
import { dropboxReady } from '../../lib/dropbox.js';


export const dynamic = 'force-dynamic';
export const metadata = { title: 'Clients · ARCANA' };

export default async function Clients({ searchParams }) {
  const sp = await searchParams;
  const who = await requireUser('/clients');
  const review = sp.review === '1';
  const { rows, contacts, total, needReview } = await listClients({ q: sp.q || '', review });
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
      <div className="pad" style={{ paddingTop: 12, paddingBottom: 40 }}>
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
        {(rows.length > 0 || !total) && <ClientsTable rows={rows} contacts={contacts} back={`/clients${review ? '?review=1' : ''}`} dropbox={await dropboxReady()} />}
        {rows.length === 500 && <p className="sub">Showing the first 500. Search to narrow it down.</p>}
        {total > 0 && !rows.length && <p className="sub" style={{ fontSize: 14 }}>No clients match.</p>}
      </div>
    </>
  );
}
