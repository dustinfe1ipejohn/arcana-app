'use client';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { TYPE_COLORS, typeStyle } from './types.js';
import { SelectAll, DeleteButton } from './Bulk.js';
import UploadST120 from './UploadST120.js';

const TYPES = Object.keys(TYPE_COLORS);
const SRC = { quickbooks: 'QuickBooks', monday: 'Monday', both: 'Both', app: 'App' };
const STAGE = { new: 'New', talk: 'In discussion', quote: 'Ready to quote', sent: 'Proposal sent', won: 'Won', lost: 'Not a fit' };
const save = (id, patch) => fetch('/api/clients/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, patch }) })
  .then((r) => r.json()).catch(() => ({ ok: false, error: 'No connection. Try again.' }));
const BIZ = /\b(inc|llc|ltd|corp|co|company|group|studios?|gallery|galleries|galerie|design|designs|architects?|architecture|foundation|institute|museum|realty|gmbh|pllc|dpc|pc|associates|partners|hotel|fund|projects?|interiors|construction|contracting|agency|works|fabrication|nyc|bk)\b\.?/i;
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// company: a business record (has people, sounds like a business, or is its own company); member: a person whose
// company is filled in; individual: everyone else. A manual choice on the card (kind) wins.
const kindOf = (c) => {
  if (c.kind === 'individual') return c.company && norm(c.company) !== norm(c.name) ? 'member' : 'individual';
  if (c.kind === 'company' || c.n_people > 0 || BIZ.test(c.name) || (c.company && norm(c.company) === norm(c.name))) return 'company';
  return c.company ? 'member' : 'individual';
};
const stLink = (c) => (/^https?:\/\//.test(c.st120 || '') ? c.st120.split(/[\s,]+/)[0] : null);

// Type: a colored pill that is also a dropdown.
function TypePick({ c, onSaved, onErr }) {
  return (
    <select className="tpill" value={c.client_type || ''} style={typeStyle(c.client_type)} aria-label={`Client type for ${c.name}`}
      onChange={async (e) => { const r = await save(c.id, { client_type: e.target.value }); r.ok ? onSaved(r.client) : onErr(r.error); }}>
      <option value="">— Type</option>
      {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
    </select>
  );
}

// The type belongs to the company. Changing it on the company row sets it for everyone filed under it.
function GroupTypePick({ g, onSaved, onErr }) {
  const all = [g.head, ...g.members].filter(Boolean);
  return (
    <select className="tpill" value={g.type || ''} style={typeStyle(g.type)} aria-label={`Client type for ${g.title}`}
      onChange={async (e) => {
        const t = e.target.value;
        for (const c of all) {
          const r = await save(c.id, { client_type: t });
          if (!r.ok) { onErr(r.error); return; }
          onSaved(r.client);
        }
      }}>
      <option value="">— Type</option>
      {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
    </select>
  );
}
// Read-only pill for people under a company: they show the company's type.
const Inherited = ({ t }) => (t ? <span className="tpill tpill-inh" style={typeStyle(t)} title="Set on the company">{t}</span> : null);

export default function ClientsTable({ rows: initial, contacts = [], back, dropbox }) {
  const [rows, setRows] = useState(initial);
  const [sel, setSel] = useState(null);
  const [edit, setEdit] = useState(null); // { id, name, company, phone, email }
  const [err, setErr] = useState('');
  const [inq, setInq] = useState(null);
  const [people, setPeople] = useState(null);
  const [np, setNp] = useState(null); // new person being typed: { name, role, email, phone }
  useEffect(() => setRows(initial), [initial]);
  const put = (c) => setRows((rs) => rs.map((r) => (r.id === c.id ? { ...r, ...c } : r)));
  const cur = rows.find((r) => r.id === sel);

  useEffect(() => {
    setInq(null); setPeople(null); setNp(null);
    if (!sel) return;
    fetch(`/api/clients/card?id=${sel}`).then((r) => r.json()).then((j) => { setInq(j.inquiries || []); setPeople(j.people || []); }).catch(() => { setInq([]); setPeople([]); });
  }, [sel]);

  const contactsApi = (body) => fetch('/api/clients/contacts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .then((r) => r.json()).catch(() => ({ ok: false, error: 'No connection. Try again.' }));
  async function addPerson() {
    const r = await contactsApi({ op: 'add', client_id: sel, ...np });
    if (!r.ok) { setErr(r.error); return; }
    setPeople((p) => [...(p || []), r.contact]); setNp(null); setErr('');
    setRows((rs) => rs.map((x) => (x.id === sel ? { ...x, n_people: (x.n_people || 0) + 1 } : x)));
  }
  async function dropPerson(p) {
    if (!confirm(`Remove ${p.name} from this client?`)) return;
    const r = await contactsApi({ op: 'remove', id: p.id });
    if (!r.ok) { setErr(r.error); return; }
    setPeople((ps) => ps.filter((x) => x.id !== p.id));
    setRows((rs) => rs.map((x) => (x.id === sel ? { ...x, n_people: Math.max(0, (x.n_people || 1) - 1) } : x)));
  }

  async function saveEdit() {
    const { id, ...patch } = edit;
    const r = await save(id, patch);
    if (!r.ok) { setErr(r.error); return; }
    put(r.client); setEdit(null); setErr('');
  }
  const keys = (e) => { if (e.key === 'Enter') { e.preventDefault(); saveEdit(); } if (e.key === 'Escape') setEdit(null); };
  const cell = (k, w) => <input className="fi tight" value={edit[k] || ''} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} onKeyDown={keys} style={{ minWidth: w }} aria-label={k} />;

  // Companies (with their people underneath), then individuals. Active ones first in each.
  const { groups, solo } = useMemo(() => {
    const byKey = new Map();
    const solo = [];
    const g = (key, title) => { if (!byKey.has(key)) byKey.set(key, { key, title, head: null, members: [], people: [] }); return byKey.get(key); };
    for (const c of rows) {
      const k = kindOf(c);
      if (k === 'company') { const grp = g(norm(c.name), c.name); if (!grp.head) grp.head = c; else grp.members.push(c); }
      else if (k === 'member') g(norm(c.company), c.company).members.push(c);
      else solo.push(c);
    }
    const byClient = new Map();
    for (const p of contacts) { if (!byClient.has(p.client_id)) byClient.set(p.client_id, []); byClient.get(p.client_id).push(p); }
    const groups = [...byKey.values()].map((x) => ({
      ...x, people: x.head ? byClient.get(x.head.id) || [] : [],
      type: (x.head && x.head.client_type) || x.members.find((m) => m.client_type)?.client_type || '',
      open: [x.head, ...x.members].some((c) => c && c.n_open > 0),
    }));
    const order = (a, b, ta, tb) => (b.open - a.open) || ta.localeCompare(tb);
    groups.sort((a, b) => order(a, b, a.title.toLowerCase(), b.title.toLowerCase()));
    solo.sort((a, b) => ((b.n_open > 0) - (a.n_open > 0)) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    return { groups, solo };
  }, [rows, contacts]);

  const typeCell = (c, where, g) => (where === 'head' ? <GroupTypePick g={g} onSaved={put} onErr={setErr} />
    : where === 'sub' ? <Inherited t={g.type} /> : <TypePick c={c} onSaved={put} onErr={setErr} />);
  const row = (c, where, g) => (edit?.id === c.id ? (
    <tr key={c.id} className="on">
      <td />
      <td>
        {cell('name', 120)}
        <div style={{ marginTop: 4 }}>{cell('company', 120)}</div>
        <div style={{ marginTop: 4, whiteSpace: 'nowrap' }}>
          <button type="button" className="btn tight solid" onClick={saveEdit}>Save</button>{' '}
          <button type="button" className="btn tight" onClick={() => setEdit(null)}>Cancel</button>
        </div>
      </td>
      <td>{typeCell(c, where, g)}</td>
      <td>{cell('email', 150)}</td>
      <td>{cell('phone', 100)}</td>
    </tr>
  ) : (
    <tr key={c.id} className={`${c.id === sel ? 'on' : ''} ${where === 'head' ? 'ct-headrow' : ''} ${where === 'sub' ? 'ct-subrow' : ''}`}>
      <td><input type="checkbox" name="ids" value={c.id} aria-label={`Select ${c.name}`} /></td>
      <td className={where === 'sub' ? 'ct-indent' : ''}>
        {c.n_open > 0 && <span className="ct-live" title={`${c.n_open} open inquir${c.n_open === 1 ? 'y' : 'ies'}`} />}
        <button type="button" className={`ct-name ${where === 'head' ? 'ct-cname' : ''}`} onClick={() => setSel(c.id === sel ? null : c.id)}
          onDoubleClick={() => { setSel(c.id); setEdit({ id: c.id, name: c.name, company: c.company, phone: c.phone, email: c.email }); }}>
          {c.name}
        </button>
        {c.review && <span className="ct-flag" title={c.review}>check</span>}
      </td>
      <td>{typeCell(c, where, g)}</td>
      <td className="mute wrap">{c.email || ''}</td>
      <td className="nowrap">{c.phone || ''}</td>
    </tr>
  ));

  return (
    <div className="ct-wrap">
      <form method="post" action="/api/clients/commit" className="ct-main">
        <input type="hidden" name="back" value={back} />
        <div className="ct-pane">
        <div className="ct-tools">
          <DeleteButton />
          <span className="sub">Click a name for the contact card · double-click to edit</span>
        </div>
        {err && <div className="msg err" style={{ margin: '0 0 8px' }}>{err}</div>}
        <div>
          <table className="ct">
            <thead>
              <tr><th style={{ width: 24 }}><SelectAll /></th><th>Name</th><th>Type</th><th>Email</th><th>Phone</th></tr>
            </thead>
            <tbody>
              {groups.length > 0 && <tr className="ct-sec"><td colSpan={5}>Companies <span>{groups.length}</span></td></tr>}
              {groups.map((g) => (
                <Fragment key={g.key}>
                  {g.head ? row(g.head, 'head', g) : (
                    <tr className="ct-ghead"><td /><td><span className="ct-gname">{g.title}</span></td><td><GroupTypePick g={g} onSaved={put} onErr={setErr} /></td><td colSpan={2} /></tr>
                  )}
                  {g.members.map((c) => row(c, 'sub', g))}
                  {g.people.map((p) => (
                    <tr key={`p${p.id}`} className={`ct-subrow ${g.head && g.head.id === sel ? 'on' : ''}`}>
                      <td />
                      <td className="ct-indent">
                        <button type="button" className="ct-name ct-pname" onClick={() => g.head && setSel(g.head.id)}>{p.name}</button>
                        {p.role && <span className="sub"> · {p.role}</span>}
                      </td>
                      <td><Inherited t={g.type} /></td>
                      <td className="mute wrap">{p.email || ''}</td>
                      <td className="nowrap">{p.phone || ''}</td>
                    </tr>
                  ))}
                </Fragment>
              ))}
              {solo.length > 0 && <tr className="ct-sec"><td colSpan={5}>Individuals <span>{solo.length}</span></td></tr>}
              {solo.map((c) => row(c, 'solo'))}
            </tbody>
          </table>
        </div>
        </div>
      </form>

      {!cur && (
        <aside className="ct-card ct-empty" aria-label="Contact card">
          <div className="meta">Contact card</div>
          <div className="sub" style={{ fontSize: 13, lineHeight: 1.5 }}>Click a name to see their details, people, ST-120 and inquiries here. Double-click a name to edit it in the list.</div>
          <div className="sub" style={{ fontSize: 12 }}><span className="ct-live" style={{ marginRight: 6 }} />Active: has an open inquiry. Active clients are listed first.</div>
        </aside>
      )}
      {cur && (
        <aside className="ct-card" aria-label={`${cur.name} contact card`}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: 22, fontWeight: 500, lineHeight: 1.2 }}>{cur.name}</div>
              {cur.company && <div className="sub" style={{ fontSize: 13 }}>{cur.company}</div>}
            </div>
            <button type="button" aria-label="Close" onClick={() => setSel(null)} style={{ border: 0, background: 'none', fontSize: 18, cursor: 'pointer', lineHeight: 1 }}>×</button>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {(() => {
              const k = kindOf(cur);
              const grp = k === 'individual' ? null : groups.find((x) => x.key === norm(k === 'company' ? cur.name : cur.company));
              if (!grp) return <TypePick c={cur} onSaved={put} onErr={setErr} />;
              if (k === 'company') return <GroupTypePick g={grp} onSaved={put} onErr={setErr} />;
              return <><Inherited t={grp.type} /><span className="sub" style={{ fontSize: 12 }}>from {grp.title}</span></>;
            })()}
            <span className="sub" style={{ fontSize: 12 }}>List as</span>
            {['company', 'individual'].map((k) => (
              <button key={k} type="button" className={`btn tight ${(kindOf(cur) === 'company') === (k === 'company') ? 'solid' : ''}`} style={{ minHeight: 26, fontSize: 12 }}
                onClick={async () => { const r = await save(cur.id, { kind: k }); r.ok ? put(r.client) : setErr(r.error); }}>
                {k === 'company' ? 'Company' : 'Person'}
              </button>
            ))}
          </div>
          {cur.review && <div className="msg err" style={{ margin: 0, fontSize: 12 }}>Check: {cur.review}</div>}
          <dl className="ct-kv">
            <dt>Phone</dt><dd>{cur.phone ? <a href={`tel:${cur.phone.replace(/[^\d+]/g, '')}`}>{cur.phone}</a> : '—'}</dd>
            <dt>Email</dt><dd>{cur.email ? <a href={`mailto:${cur.email}`}>{cur.email}</a> : '—'}</dd>
            <dt>ST-120</dt><dd>{stLink(cur) ? <a href={stLink(cur)} target="_blank" rel="noreferrer">Open</a> : cur.tax_exempt ? 'Exempt, no form' : 'None'}</dd>
            <dt>From</dt><dd>{SRC[cur.source]}</dd>
          </dl>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            <a className="btn tight solid" href={`/leads/new?client=${cur.id}`}>+ New inquiry</a>
            <button type="button" className="btn tight" disabled title="Coming with the proposal builder" style={{ opacity: 0.45, cursor: 'default' }}>Create proposal</button>
            <button type="button" className="btn tight" onClick={() => setEdit({ id: cur.id, name: cur.name, company: cur.company, phone: cur.phone, email: cur.email })}>Edit</button>
            {dropbox && <UploadST120 clientId={cur.id} has={!!cur.st120} />}
            <a className="sub" href={`/clients/${cur.id}`} style={{ fontSize: 12, marginLeft: 4 }}>Full page</a>
          </div>
          <div>
            <div className="meta" style={{ marginBottom: 6 }}>People</div>
            <div className="ct-person"><b>{cur.contact || cur.name}</b><span className="sub">Main contact{cur.email ? ` · ${cur.email}` : ''}</span></div>
            {people == null ? <div className="sub">Loading…</div> : people.map((p) => (
              <div key={p.id} className="ct-person">
                <b>{p.name}{p.role ? <span className="sub" style={{ fontWeight: 400 }}> · {p.role}</span> : null}</b>
                <span className="sub">
                  {p.email ? <a href={`mailto:${p.email}`}>{p.email}</a> : null}{p.email && p.phone ? ' · ' : ''}{p.phone ? <a href={`tel:${p.phone.replace(/[^\d+]/g, '')}`}>{p.phone}</a> : null}
                </span>
                <button type="button" className="ct-x" aria-label={`Remove ${p.name}`} onClick={() => dropPerson(p)}>×</button>
              </div>
            ))}
            {np ? (
              <div className="stack" style={{ gap: 4, marginTop: 6 }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addPerson(); } if (e.key === 'Escape') setNp(null); }}>
                <input className="fi tight" placeholder="Name" value={np.name} autoFocus onChange={(e) => setNp({ ...np, name: e.target.value })} />
                <input className="fi tight" placeholder="Role (e.g. Project manager)" value={np.role} onChange={(e) => setNp({ ...np, role: e.target.value })} />
                <input className="fi tight" placeholder="Email" type="email" value={np.email} onChange={(e) => setNp({ ...np, email: e.target.value })} />
                <input className="fi tight" placeholder="Phone" value={np.phone} onChange={(e) => setNp({ ...np, phone: e.target.value })} />
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="btn tight solid" onClick={addPerson}>Add</button>
                  <button type="button" className="btn tight" onClick={() => setNp(null)}>Cancel</button>
                </div>
              </div>
            ) : (
              <button type="button" className="btn tight full" style={{ marginTop: 6 }} onClick={() => setNp({ name: '', role: '', email: '', phone: '' })}>+ Add a person</button>
            )}
          </div>
          <dl className="ct-kv" style={{ opacity: 0.55 }} title="These fill in once QuickBooks and Projects are connected">
            <dt>Balance</dt><dd>Links when QuickBooks is connected</dd>
            <dt>Projects</dt><dd>Active jobs show here once Projects is built</dd>
          </dl>
          <div>
            <div className="meta" style={{ marginBottom: 6 }}>Inquiries</div>
            {inq == null ? <div className="sub">Loading…</div> : inq.length ? inq.map((i) => (
              <a key={i.ref} href={`/leads/${i.ref}`} className="ct-inq"><span className="sub">{i.ref} · {STAGE[i.stage]}</span><span>{i.project_name}</span></a>
            )) : <div className="sub">None yet.</div>}
          </div>
        </aside>
      )}
    </div>
  );
}
