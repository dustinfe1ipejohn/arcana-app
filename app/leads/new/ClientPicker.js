'use client';
import { useEffect, useRef, useState } from 'react';

// "Existing client?" — search the Clients list and fill the form from the one picked.
export default function ClientPicker({ initial }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState([]);
  const [picked, setPicked] = useState(initial || null);
  const t = useRef(null);

  function fill(c) {
    const set = (id, v) => { const el = document.getElementById(id); if (el && v != null) el.value = v; };
    // A person at a company: their name, the company as the company.
    set('n', c ? (c.contact_name || c.contact || c.name) : '');
    set('co', c ? (c.contact_name ? (c.company || c.name) : (c.company || (c.contact ? c.name : ''))) : '');
    set('ph', c?.phone || ''); set('em', c?.email || ''); set('ad', c?.address || '');
    document.querySelectorAll('input[name="client_type"]').forEach((r) => { r.checked = !!c && r.value === c.client_type; });
  }
  useEffect(() => { if (initial) fill(initial); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    clearTimeout(t.current);
    if (q.trim().length < 2) { setHits([]); return undefined; }
    t.current = setTimeout(async () => {
      const r = await fetch(`/api/clients/search?q=${encodeURIComponent(q)}`).then((x) => x.json()).catch(() => ({ hits: [] }));
      setHits(r.hits || []);
    }, 200);
    return () => clearTimeout(t.current);
  }, [q]);

  return (
    <div className="box" style={{ gap: 10 }}>
      <input type="hidden" name="client_id" value={picked?.id || ''} />
      <input type="hidden" name="contact_id" value={picked?.contact_id || ''} />
      <span className="meta">Existing client?</span>
      {picked ? (
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 15 }}><b style={{ fontWeight: 500 }}>{picked.contact_name || picked.name}</b>{picked.contact_name ? ` · ${picked.name}` : picked.company && picked.company !== picked.name ? ` · ${picked.company}` : ''}</span>
          <button type="button" className="btn" style={{ minHeight: 36 }} onClick={() => { setPicked(null); fill(null); }}>Not them — clear</button>
        </div>
      ) : (
        <>
          <input className="fi" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a name, company, email or phone" autoComplete="off" aria-label="Search existing clients" />
          {hits.length > 0 && (
            <div className="stack" style={{ gap: 4 }}>
              {hits.map((c) => (
                <button type="button" key={`${c.id}-${c.contact_id || 0}`} className="btn full" style={{ minHeight: 0, padding: '10px 12px', display: 'block' }}
                  onClick={() => { setPicked(c); setHits([]); setQ(''); fill(c); }}>
                  <b style={{ fontWeight: 500 }}>{c.contact_name ? `${c.contact_name} · ${c.name}` : c.name}</b>
                  <span className="sub" style={{ display: 'block', fontSize: 12 }}>{[c.contact_name ? null : c.company, c.email, c.phone].filter(Boolean).join(' · ')}</span>
                </button>
              ))}
            </div>
          )}
          {q.trim().length >= 2 && !hits.length && <span className="sub" style={{ fontSize: 13 }}>No match. Fill in the details below and they'll be added to Clients.</span>}
        </>
      )}
    </div>
  );
}
