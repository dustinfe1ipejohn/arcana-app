import { notFound } from 'next/navigation';
import { requireUser } from '../../../lib/auth.js';
import { getClient } from '../../../lib/clients.js';
import { stageName } from '../../../lib/leads.js';
import Nav from '../../Nav.js';
import Msg from '../../Msg.js';

export const dynamic = 'force-dynamic';

export default async function Client({ params, searchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const who = await requireUser(`/clients/${id}`);
  const c = await getClient(Number(id));
  if (!c) notFound();
  const F = ({ k, l, type = 'text' }) => <div><label className="meta" htmlFor={k}>{l}</label><input id={k} className="fi" name={k} type={type} defaultValue={c[k] || ''} /></div>;
  const src = { quickbooks: 'QuickBooks', monday: 'Monday', both: 'QuickBooks + Monday', app: 'Added in the app' }[c.source];
  return (
    <>
      <Nav who={who} active="clients" />
      <div className="bar pad">
        <div className="title"><div className="sub"><a href="/clients">← Clients</a> · {src}{c.qbo_id ? ` · QuickBooks #${c.qbo_id}` : ''}</div><h1>{c.name}</h1></div>
        <a className="btn solid" href={`/leads/new?client=${c.id}`}>+ New inquiry for this client</a>
      </div>
      <div className="pad"><Msg sp={sp} /></div>
      <div className="ticket pad">
        <form className="box" method="post" action="/api/clients/commit">
          <input type="hidden" name="client_id" value={c.id} /><input type="hidden" name="op" value="save" />
          {c.review && <div className="msg err" style={{ marginTop: 0 }}>Check: {c.review}</div>}
          <div className="grid2"><F k="name" l="Name" /><F k="company" l="Company" /><F k="phone" l="Phone" /><F k="email" l="Email" type="email" /></div>
          <div><button className="btn solid">Save</button></div>
          <div className="sub" style={{ fontSize: 13 }}>Changes here don't change QuickBooks.</div>
        </form>
        <div className="stack" style={{ gap: 20 }}>
          {c.review && (
            <form className="box" method="post" action="/api/clients/commit">
              <input type="hidden" name="client_id" value={c.id} />
              <div className="meta">Flagged</div>
              <button className="btn full" name="op" value="reviewed">Looks fine — clear the flag</button>
              {!c.inquiries.length && <button className="btn full" name="op" value="delete">It's a duplicate or not a client — delete</button>}
            </form>
          )}
          <section className="box">
            <div className="meta">Inquiries ({c.inquiries.length})</div>
            {c.inquiries.length ? c.inquiries.map((i) => (
              <a key={i.ref} className="card" href={`/leads/${i.ref}`}><div className="top"><span className="id">{i.ref}</span><span className="badge">{stageName(i.stage)}</span></div><div className="rq">{i.project_name}</div></a>
            )) : <div className="sub" style={{ fontSize: 14 }}>None yet.</div>}
          </section>
        </div>
      </div>
    </>
  );
}
