import { notFound } from 'next/navigation';
import { requireUser } from '../../../lib/auth.js';
import { getClient, listContacts } from '../../../lib/clients.js';
import { CLIENT_TYPES, stageName } from '../../../lib/leads.js';
import Nav from '../../Nav.js';
import Msg from '../../Msg.js';
import UploadST120 from '../UploadST120.js';
import { dropboxReady, st120Folder } from '../../../lib/dropbox.js';

export const dynamic = 'force-dynamic';

export default async function Client({ params, searchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const who = await requireUser(`/clients/${id}`);
  const c = await getClient(Number(id));
  if (!c) notFound();
  const F = ({ k, l, type = 'text' }) => <div><label className="meta" htmlFor={k}>{l}</label><input id={k} className="fi" name={k} type={type} defaultValue={c[k] || ''} /></div>;
  const box = await dropboxReady();
  const people = await listContacts(c.id);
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
          <div>
            <span className="meta" style={{ display: 'block', marginBottom: 6 }}>Client type</span>
            <div className="pills">{CLIENT_TYPES.map((t) => <label className="pill" key={t}><input type="radio" name="client_type" value={t} defaultChecked={c.client_type === t} /><span>{t}</span></label>)}</div>
          </div>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}><input type="checkbox" name="tax_exempt" defaultChecked={c.tax_exempt} /> Sales-tax exempt</label>
          <div><button className="btn solid">Save</button></div>
          <div className="sub" style={{ fontSize: 13 }}>Changes here don't change QuickBooks.</div>
        </form>
        <div className="stack" style={{ gap: 20 }}>
          <section className="box">
            <div className="meta">ST-120 (sales-tax exemption)</div>
            <div style={{ fontSize: 14 }}>
              {c.st120
                ? (/^https?:\/\//.test(c.st120) ? <a href={c.st120.split(/[\s,]+/)[0]} target="_blank" rel="noreferrer">{c.st120.includes('dropbox.com') ? 'Open the form in Dropbox' : 'Open the form (Monday link)'}</a> : c.st120)
                : 'None on file.'}
            </div>
            {box ? <UploadST120 clientId={c.id} has={!!c.st120} /> : <div className="sub" style={{ fontSize: 13 }}>Connect Dropbox in <a href="/settings">Settings</a> to upload forms.</div>}
            <div className="sub" style={{ fontSize: 12 }}>Saved to {st120Folder().slice(1)} as "ST-120 - Client - date".</div>
          </section>
          {c.review && (
            <form className="box" method="post" action="/api/clients/commit">
              <input type="hidden" name="client_id" value={c.id} />
              <div className="meta">Flagged</div>
              <button className="btn full" name="op" value="reviewed">Looks fine — clear the flag</button>
            </form>
          )}
          {!c.inquiries.length && (
            <form className="box" method="post" action="/api/clients/commit">
              <input type="hidden" name="client_id" value={c.id} />
              <button className="btn full" name="op" value="delete">Delete this client</button>
            </form>
          )}
          <section className="box">
            <div className="meta">People ({people.length + 1})</div>
            <div style={{ fontSize: 14 }}><b style={{ fontWeight: 500 }}>{c.contact || c.name}</b> <span className="sub">· main contact</span></div>
            {people.map((p) => <div key={p.id} style={{ fontSize: 14 }}><b style={{ fontWeight: 500 }}>{p.name}</b>{p.role ? <span className="sub"> · {p.role}</span> : null}<div className="sub">{[p.email, p.phone].filter(Boolean).join(' · ')}</div></div>)}
            <div className="sub" style={{ fontSize: 12 }}>Add or remove people from the contact card on Clients.</div>
          </section>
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
