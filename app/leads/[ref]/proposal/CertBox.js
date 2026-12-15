'use client';
// Tax certificate on a proposal: upload (or use the client's form on file) → Claude reads it → checks against
// Bill to → a partner accepts → the proposal can be Exempt. Nothing is exempt until accepted.
import { useState } from 'react';
import { CERT_TYPES, checkCert } from '../../../../lib/proposalModel.js';

const post = (body) => fetch('/api/proposals/cert', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then((r) => r.json()).catch(() => ({ ok: false, error: 'No connection. Try again.' }));

export default function CertBox({ refId, cert, billTo, onFile, locked, dropbox, onChange }) {
  const [state, setState] = useState('');
  const [err, setErr] = useState('');
  const checks = cert ? checkCert(cert, billTo) : [];
  const blocked = checks.some((c) => c.block);
  const busy = !!state;

  async function read(body) {
    setState('Claude is reading the form…');
    const r = await post({ op: 'read', billTo, ...body });
    setState('');
    if (!r.ok) { setErr(r.error); return; }
    onChange({ cert: r.cert, taxExempt: false });
  }
  async function pick(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setErr(''); setState('Uploading…');
    const r = await post({ op: 'link', name: f.name, size: f.size, billTo });
    if (!r.ok) { setErr(r.error); setState(''); return; }
    try {
      await new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open('POST', r.link); x.setRequestHeader('Content-Type', 'application/octet-stream'); x.onload = () => (x.status < 300 ? ok() : no()); x.onerror = no; x.send(f); });
    } catch { setErr("The upload didn't finish. Try again."); setState(''); return; }
    await read({ path: r.path });
  }
  async function accept() {
    setErr(''); setState('Accepting…');
    const r = await post({ op: 'accept', ref: refId, cert, billTo });
    setState('');
    if (!r.ok) { setErr(r.error); return; }
    onChange({ cert: { ...cert, acceptedBy: r.acceptedBy, acceptedAt: r.acceptedAt }, taxExempt: true });
  }

  if (locked) return cert?.acceptedAt ? <div className="sub" style={{ fontSize: 12.5 }}>{cert.type} from {cert.purchaser} · accepted by {cert.acceptedBy}</div> : null;
  return (
    <div className="stack" style={{ gap: 8, marginTop: 8, fontSize: 13 }}>
      {!cert && (
        <div className="pg-row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {dropbox ? (
            <label className="btn tight" style={{ cursor: busy ? 'default' : 'pointer' }}>
              {state || 'Upload tax certificate'}
              <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={pick} disabled={busy} style={{ display: 'none' }} />
            </label>
          ) : <span className="sub">Connect Dropbox (Settings) to upload a tax certificate.</span>}
          {onFile && dropbox && !busy && <button type="button" className="btn tight" onClick={() => { setErr(''); read({ url: onFile }); }}>Use the client's form on file</button>}
          <span className="sub">ST-120, ST-124 or ST-119.1, from whoever is billed.</span>
        </div>
      )}
      {cert && (
        <div className="stack" style={{ gap: 6, border: `1px solid ${cert.acceptedAt ? '#7A9C74' : blocked ? '#C8423B' : '#D3CEC6'}`, padding: 10, borderRadius: 4 }}>
          <div>{cert.uploadedBy === 'client' && <span className="badge nudge" style={{ marginRight: 6 }}>Uploaded by client</span>}<b style={{ fontWeight: 500 }}>{cert.type || 'Unknown form'}</b>{CERT_TYPES[cert.type] ? ` · ${CERT_TYPES[cert.type]}` : ''} · <a href={cert.url} target="_blank" rel="noreferrer">open ↗</a></div>
          <div style={{ display: 'grid', gridTemplateColumns: '130px 1fr', gap: '2px 10px' }}>
            <span className="sub">Purchaser</span><span>{cert.purchaser || '—'}</span>
            <span className="sub">Authority #</span><span>{cert.coa || '—'}</span>
            <span className="sub">Seller</span><span>{cert.seller || '—'}</span>
            <span className="sub">Dated · signed</span><span>{cert.date || '—'} · {cert.signed === true ? 'yes' : cert.signed === false ? 'no' : '?'}</span>
            <span className="sub">Bill to</span><span>{billTo || '—'}</span>
          </div>
          {checks.map((c, i) => <div key={i} style={{ color: c.block ? '#A8322C' : '#9A5B00' }}>{c.block ? '✕' : '!'} {c.text}</div>)}
          {cert.acceptedAt
            ? <div style={{ color: '#3F6B39' }}>✓ Accepted by {cert.acceptedBy}. Tax is off.</div>
            : <div className="sub" style={{ fontSize: 12 }}>Claude read this; check it against the form before accepting. Accepting is logged with your name.</div>}
          <div className="pg-row" style={{ gap: 8 }}>
            {!cert.acceptedAt && <button type="button" className="btn tight solid" disabled={blocked || busy} onClick={accept} style={blocked ? { opacity: 0.35, cursor: 'not-allowed' } : undefined} title={blocked ? 'Fix the problems in red first' : ''}>{state || 'Accept certificate'}</button>}
            <button type="button" className="btn tight" disabled={busy} onClick={() => onChange({ cert: null, taxExempt: false, certRemovedAt: new Date().toISOString() })}>Remove</button>
          </div>
        </div>
      )}
      {err && <div className="msg err" style={{ margin: 0 }}>{err}</div>}
    </div>
  );
}
