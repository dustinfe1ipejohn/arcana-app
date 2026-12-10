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
// Tax status: exempt with a form on file, marked exempt but no form yet, or taxable.
function TaxBadge({ c }) {
  const link = stLink(c);
  if (link) return <a className="ct-tax ok" href={link} target="_blank" rel="noreferrer" title="Open the ST-120 on file">Tax exempt · ST-120 ↗</a>;
  if (c.tax_exempt) return <span className="ct-tax warn" title="Marked exempt, but no ST-120 is on file. Upload it before invoicing without tax.">Tax exempt · no form</span>;
  return <span className="ct-tax">Taxable</span>;
}
// Tags in the list: the first one, then "+n" (all of them on hover).
const ListTags = ({ t = [] }) => (t && t.length ? <span className="ct-ltags" title={t.join(', ')}>{t.slice(0, 1).map((x) => <span key={x} className="ct-ltag">{x}</span>)}{t.length > 1 && <span className="sub" style={{ fontSize: 11 }}>+{t.length - 1}</span>}</span> : null);
// Small tax marker for the list: green for exempt with a form, amber for exempt with no form, nothing for taxable.
const TaxMark = ({ c }) => (stLink(c) ? <span className="ct-tm ok" title="Tax exempt · ST-120 on file" aria-label="Tax exempt">✓</span>
  : c.tax_exempt ? <span className="ct-tm warn" title="Marked exempt, but no ST-120 on file" aria-label="Exempt, no form">!</span> : null);
// Plain pill for the list (the list is read-only; the card edits).
const Pill = ({ t }) => (t ? <span className="tpill tpill-ro" style={typeStyle(t)}>{t}</span> : null);
// Read-only pill for people under a company: they show the company's type.
const Inherited = ({ t }) => (t ? <span className="tpill tpill-inh" style={typeStyle(t)} title="Set on the company">{t}</span> : null);

// Stops browsers and password managers from filling in client fields with your own details.
const NO_FILL = { autoComplete: 'off', 'data-1p-ignore': 'true', 'data-lpignore': 'true', 'data-bwignore': 'true', 'data-form-type': 'other', 'data-dashlane-rid': '', spellCheck: false };
// The title a client shows under: a company record listed as Company shows the company name, with the person as its contact.
const titleOf = (c) => (kindOf(c) === 'company' && c.company ? c.company : c.name);
// The card's details. Read view by default; empty fields show as dashed boxes you can click to fill in.
// Edit (top right) turns them all into inputs with Save / Cancel.
const FIELDS = [['name', 'Name'], ['company', 'Company'], ['email', 'Email'], ['phone', 'Phone'], ['address', 'Address']];
function CardFields({ c, editing, setEditing, onSaved, onErr }) {
  const blank = () => ({ ...Object.fromEntries(FIELDS.map(([k]) => [k, c[k] || ''])), tax_exempt: !!c.tax_exempt });
  const [v, setV] = useState(blank);
  const [focus, setFocus] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!editing) setV(blank()); }, [editing, c]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = (k) => { setFocus(k); setEditing(true); };
  async function saveAll() {
    const patch = Object.fromEntries(FIELDS.map(([k]) => [k, v[k]]).filter(([k]) => (v[k] || '') !== (c[k] || '')));
    if (!!v.tax_exempt !== !!c.tax_exempt) patch.tax_exempt = v.tax_exempt;
    if (!Object.keys(patch).length) { setEditing(false); return; }
    setBusy(true);
    const r = await save(c.id, patch);
    setBusy(false);
    if (!r.ok) { onErr(r.error); return; }
    onErr(''); onSaved(r.client); setEditing(false);
  }
  const keys = (e) => { if (e.key === 'Enter') { e.preventDefault(); saveAll(); } if (e.key === 'Escape') setEditing(false); };
  const show = (k) => {
    const val = c[k];
    if (!val) return <button type="button" className="ct-empty-box" onClick={() => open(k)}>Add {k}</button>;
    if (k === 'email') return <a href={`mailto:${val}`}>{val}</a>;
    if (k === 'phone') return <a href={`tel:${val.replace(/[^\d+]/g, '')}`}>{val}</a>;
    return <span>{val}</span>;
  };
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="ct-fields">
        {(kindOf(c) === 'company' && c.company ? [FIELDS[1], [FIELDS[0][0], 'Contact name'], ...FIELDS.slice(2)] : FIELDS).map(([k, label]) => (
          <div key={k} className="ct-field">
            <span>{label}</span>
            {editing
              ? <input className="fi tight" value={v[k]} type={k === 'email' ? 'email' : 'text'} {...NO_FILL} name={`client-${k}-${c.id}`} autoFocus={focus === k || (!focus && k === 'name')}
                  placeholder={k === 'company' ? 'Files them under this company' : label}
                  onChange={(e) => setV({ ...v, [k]: e.target.value })} onKeyDown={keys} />
              : <div className="ct-val">{show(k)}</div>}
          </div>
        ))}
      </div>
      {editing && (
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
          <input type="checkbox" checked={!!v.tax_exempt} onChange={(e) => setV({ ...v, tax_exempt: e.target.checked })} />
          Tax exempt {c.st120 ? <span className="sub">(ST-120 on file)</span> : <span className="sub">(upload their ST-120 at the top)</span>}
        </label>
      )}
      {editing && (
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" className="btn tight solid" disabled={busy} onClick={saveAll}>{busy ? 'Saving…' : 'Save'}</button>
          <button type="button" className="btn tight" onClick={() => setEditing(false)}>Cancel</button>
        </div>
      )}
    </div>
  );
}

// Tags: your own labels (e.g. "Pays late", "Repeat", "Prefers text"), separate from Type. Saved as you add or remove them.
function Tags({ c, all, onSaved, onErr }) {
  const [t, setT] = useState('');
  const tags = c.tags || [];
  const put = async (next) => { const r = await save(c.id, { tags: next }); r.ok ? (onErr(''), onSaved(r.client)) : onErr(r.error); };
  const add = () => { const x = t.trim(); if (!x) return; setT(''); if (!tags.some((y) => y.toLowerCase() === x.toLowerCase())) put([...tags, x]); };
  return (
    <div>
      <div className="meta" style={{ marginBottom: 6 }}>Tags</div>
      <div className="ct-tags">
        {tags.map((x) => (
          <span key={x} className="ct-tag">{x}<button type="button" aria-label={`Remove tag ${x}`} onClick={() => put(tags.filter((y) => y !== x))}>×</button></span>
        ))}
        <input className="ct-tag-in" {...NO_FILL} list="ct-tag-list" value={t} placeholder={tags.length ? '+ tag' : '+ Add a tag'}
          onChange={(e) => setT(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } }} onBlur={add} />
        <datalist id="ct-tag-list">{all.filter((x) => !tags.includes(x)).map((x) => <option key={x} value={x} />)}</datalist>
      </div>
    </div>
  );
}

// Notes: free text, saved when you click away.
function Notes({ c, onSaved, onErr }) {
  const [v, setV] = useState(c.notes || '');
  const [saved, setSaved] = useState(false);
  const commit = async () => {
    if ((v || '') === (c.notes || '')) return;
    const r = await save(c.id, { notes: v });
    if (!r.ok) { onErr(r.error); return; }
    onErr(''); onSaved(r.client); setSaved(true); setTimeout(() => setSaved(false), 1500);
  };
  return (
    <div>
      <div className="meta" style={{ marginBottom: 6 }}>Notes{saved ? <span style={{ color: '#3BA55C', textTransform: 'none', letterSpacing: 0 }}> · saved</span> : null}</div>
      <textarea className="fi ct-notes" {...NO_FILL} value={v} placeholder="Anything worth remembering about this client" onChange={(e) => setV(e.target.value)} onBlur={commit} />
    </div>
  );
}

// New client, filled in on the right-hand card. Company or Person decides how it is listed.
function NewClient({ onCreated, onCancel, onOpen }) {
  const [v, setV] = useState({ kind: 'individual', name: '', company: '', email: '', phone: '', address: '', client_type: '', tax_exempt: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [dup, setDup] = useState(null);
  const co = v.kind === 'company';
  async function create(force = false) {
    setBusy(true); setErr('');
    const r = await fetch('/api/clients/create', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...v, force }) })
      .then((x) => x.json()).catch(() => ({ ok: false, error: 'No connection. Try again.' }));
    setBusy(false);
    if (r.ok) { onCreated(r.client); return; }
    setErr(r.error); setDup(r.dup || null);
  }
  const field = (k, label, ph = '', full = false) => (
    <label className="ct-field" style={full ? { gridColumn: '1 / -1' } : undefined}>
      <span>{label}</span>
      <input className="fi tight" {...NO_FILL} name={`new-${k}`} value={v[k]} placeholder={ph} type={k === 'email' ? 'email' : 'text'}
        onChange={(e) => setV({ ...v, [k]: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); create(); } if (e.key === 'Escape') onCancel(); }} />
    </label>
  );
  return (
    <aside className="ct-card" aria-label="New client">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 22, fontWeight: 500 }}>New client</span>
        <button type="button" aria-label="Close" onClick={onCancel} style={{ border: 0, background: 'none', fontSize: 18, cursor: 'pointer', lineHeight: 1 }}>×</button>
      </div>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <span className="sub" style={{ fontSize: 12 }}>This is a</span>
        <button type="button" className={`btn tight ${co ? 'solid' : ''}`} onClick={() => setV({ ...v, kind: 'company' })}>Company</button>
        <button type="button" className={`btn tight ${!co ? 'solid' : ''}`} onClick={() => setV({ ...v, kind: 'individual' })}>Person</button>
      </div>
      <div className="ct-fields">
        {co ? <>{field('company', 'Company', 'Company or studio name')}{field('name', 'Contact name', 'Main contact (optional)')}</>
          : <>{field('name', 'Name', 'Full name')}{field('company', 'Company', 'Optional: files them under it')}</>}
        {field('email', 'Email')}
        {field('phone', 'Phone')}
        {field('address', 'Address', '', true)}
      </div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <select className="tpill" value={v.client_type} style={typeStyle(v.client_type)} aria-label="Client type" onChange={(e) => setV({ ...v, client_type: e.target.value })}>
          <option value="">— Type</option>
          {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
          <input type="checkbox" checked={v.tax_exempt} onChange={(e) => setV({ ...v, tax_exempt: e.target.checked })} /> Tax exempt
        </label>
      </div>
      {err && (
        <div className="msg err" style={{ margin: 0, fontSize: 13 }}>
          {err}{dup && <> <button type="button" className="ct-link" onClick={() => onOpen(dup.id)}>Open {dup.name}</button> · <button type="button" className="ct-link" onClick={() => create(true)}>Add anyway</button></>}
        </div>
      )}
      <div style={{ display: 'flex', gap: 6 }}>
        <button type="button" className="btn tight solid" disabled={busy} onClick={() => create()}>{busy ? 'Adding…' : 'Add client'}</button>
        <button type="button" className="btn tight" onClick={onCancel}>Cancel</button>
      </div>
      <div className="sub" style={{ fontSize: 12 }}>You can add tags, notes, more people and their ST-120 once it's saved.</div>
    </aside>
  );
}

export default function ClientsTable({ rows: initial, contacts = [], back, dropbox }) {
  const [rows, setRows] = useState(initial);
  const [sel, setSel] = useState(null);
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [inq, setInq] = useState(null);
  const [people, setPeople] = useState(null);
  const [np, setNp] = useState(null); // new person being typed: { name, role, email, phone }
  useEffect(() => setRows(initial), [initial]);
  const put = (c) => setRows((rs) => rs.map((r) => (r.id === c.id ? { ...r, ...c } : r)));
  const cur = rows.find((r) => r.id === sel);
  const allTags = useMemo(() => [...new Set(rows.flatMap((r) => r.tags || []))].sort((a, b) => a.localeCompare(b)), [rows]);
  useEffect(() => { setEditing(false); setErr(''); if (sel) setAdding(false); }, [sel]);
  async function removeClient() {
    if (!cur || !confirm(`Delete ${cur.name}? This can't be undone.`)) return;
    const r = await fetch('/api/clients/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: cur.id }) })
      .then((x) => x.json()).catch(() => ({ ok: false, error: 'No connection. Try again.' }));
    if (!r.ok) { setErr(r.error); return; }
    setRows((rs) => rs.filter((x) => x.id !== cur.id)); setSel(null);
  }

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

  // Companies (with their people underneath), then individuals. Active ones first in each.
  const { groups, solo } = useMemo(() => {
    const byKey = new Map();
    const solo = [];
    const g = (key, title) => { if (!byKey.has(key)) byKey.set(key, { key, title, head: null, members: [], people: [] }); return byKey.get(key); };
    for (const c of rows) {
      const k = kindOf(c);
      if (k === 'company') { const grp = g(norm(titleOf(c)), titleOf(c)); if (!grp.head) grp.head = c; else grp.members.push(c); }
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

  // Type sits on the title line: after a company's name or an individual's. People under a company don't repeat it.
  const typeAfter = (c, where, g) => (where === 'head' ? <Pill t={g.type} /> : where === 'solo' ? <Pill t={c.client_type} /> : null);
  const row = (c, where, g) => (
    <tr key={c.id} className={`${c.id === sel ? 'on' : ''} ${where === 'head' ? 'ct-headrow' : ''} ${where === 'sub' ? 'ct-subrow' : ''}`}>
      <td><input type="checkbox" name="ids" value={c.id} aria-label={`Select ${c.name}`} /></td>
      <td className={where === 'sub' ? 'ct-indent' : ''}>
        {c.n_open > 0 && <span className="ct-live" title={`${c.n_open} open inquir${c.n_open === 1 ? 'y' : 'ies'}`} />}
        <button type="button" className={`ct-name ${where === 'head' ? 'ct-cname' : ''}`} onClick={() => setSel(c.id === sel ? null : c.id)}>
          {where === 'head' ? titleOf(c) : c.name}
        </button>
        {where !== 'sub' && <TaxMark c={c} />}
        {typeAfter(c, where, g)}
        {c.review && <span className="ct-flag" title={c.review}>check</span>}
      </td>
      <td className="mute wrap">{c.email || ''}</td>
      <td className="nowrap">{c.phone || ''}</td>
      <td><ListTags t={c.tags} /></td>
      <td className="ct-note-cell" title={c.notes || ''}>{c.notes || ''}</td>
    </tr>
  );

  return (
    <div className="ct-wrap">
      <form method="post" action="/api/clients/commit" className="ct-main">
        <input type="hidden" name="back" value={back} />
        <div className="ct-pane">
        <div className="ct-tools">
          <button type="button" className="btn tight solid" onClick={() => { setSel(null); setAdding(true); }}>+ New client</button>
          <DeleteButton />
          <span className="sub">Click a name to open its card, where everything is edited</span>
        </div>
        {err && <div className="msg err" style={{ margin: '0 0 8px' }}>{err}</div>}
        <div>
          <table className="ct">
            <thead>
              <tr><th style={{ width: 24 }}><SelectAll /></th><th className="ct-c-name">Name</th><th className="ct-c-email">Email</th><th className="ct-c-phone">Phone</th><th className="ct-c-tags">Tags</th><th className="ct-c-notes">Notes</th></tr>
            </thead>
            <tbody>
              {groups.length > 0 && <tr className="ct-sec"><td colSpan={6}>Companies <span>{groups.length}</span></td></tr>}
              {groups.map((g) => (
                <Fragment key={g.key}>
                  {g.head ? row(g.head, 'head', g) : (
                    <tr className="ct-ghead"><td /><td><span className="ct-gname">{g.title}</span><Pill t={g.type} /></td><td colSpan={4} /></tr>
                  )}
                  {g.members.map((c) => row(c, 'sub', g))}
                  {g.people.map((p) => (
                    <tr key={`p${p.id}`} className={`ct-subrow ${g.head && g.head.id === sel ? 'on' : ''}`}>
                      <td />
                      <td className="ct-indent">
                        <button type="button" className="ct-name ct-pname" onClick={() => g.head && setSel(g.head.id)}>{p.name}</button>
                        {p.role && <span className="sub"> · {p.role}</span>}
                      </td>
                      <td className="mute wrap">{p.email || ''}</td>
                      <td className="nowrap">{p.phone || ''}</td>
                      <td /><td />
                    </tr>
                  ))}
                </Fragment>
              ))}
              {solo.length > 0 && <tr className="ct-sec"><td colSpan={6}>Individuals <span>{solo.length}</span></td></tr>}
              {solo.map((c) => row(c, 'solo'))}
            </tbody>
          </table>
        </div>
        </div>
      </form>

      {adding && !cur && (
        <NewClient onCancel={() => setAdding(false)} onOpen={(id) => { setAdding(false); setSel(id); }}
          onCreated={(c) => { setRows((rs) => [c, ...rs]); setAdding(false); setSel(c.id); }} />
      )}
      {!cur && !adding && (
        <aside className="ct-card ct-empty" aria-label="Contact card">
          <div className="meta">Contact card</div>
          <div className="sub" style={{ fontSize: 13, lineHeight: 1.5 }}>Click a name to see and edit their details, type, people, ST-120 and inquiries here.</div>
          <div className="sub" style={{ fontSize: 12 }}><span className="ct-live" style={{ marginRight: 6 }} />Active: has an open inquiry. Active clients are listed first.</div>
        </aside>
      )}
      {cur && (
        <aside className="ct-card" aria-label={`${cur.name} contact card`}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            {dropbox && <UploadST120 key={`st${cur.id}`} clientId={cur.id} has={!!cur.st120} compact onErr={setErr} />}
            <button type="button" className={`btn tight ${editing ? 'solid' : ''}`} onClick={() => setEditing(!editing)}>{editing ? 'Editing' : 'Edit'}</button>
            <button type="button" className="btn tight ct-del" onClick={removeClient}>Delete</button>
            <button type="button" aria-label="Close" onClick={() => setSel(null)} style={{ border: 0, background: 'none', fontSize: 18, cursor: 'pointer', lineHeight: 1, marginLeft: 2 }}>×</button>
          </div>
          <div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 22, fontWeight: 500, lineHeight: 1.2 }}>{titleOf(cur)}</span>
              <TaxBadge c={cur} />
            </div>
            {(() => {
              const t = titleOf(cur), other = t === cur.name ? cur.company : cur.name;
              if (!other || norm(other) === norm(t)) return null;
              return <div className="sub" style={{ fontSize: 13, marginTop: 2 }}>{t === cur.name ? other : `Contact: ${other}`}</div>;
            })()}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {(() => {
              const k = kindOf(cur);
              const grp = k === 'individual' ? null : groups.find((x) => x.key === norm(k === 'company' ? titleOf(cur) : cur.company));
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
          <CardFields key={cur.id} c={cur} editing={editing} setEditing={setEditing} onSaved={put} onErr={setErr} />
          {err && <div className="msg err" style={{ margin: 0, fontSize: 12 }}>{err}</div>}
          <Tags c={cur} all={allTags} onSaved={put} onErr={setErr} />
          <Notes key={`n${cur.id}`} c={cur} onSaved={put} onErr={setErr} />
          <dl className="ct-kv">
            <dt>From</dt><dd>{SRC[cur.source]}</dd>
          </dl>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            <a className="btn tight solid" href={`/leads/new?client=${cur.id}`}>+ New inquiry</a>
            <button type="button" className="btn tight" disabled title="Coming with the proposal builder" style={{ opacity: 0.45, cursor: 'default' }}>Create proposal</button>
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
