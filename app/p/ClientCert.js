'use client';
// "Tax exempt?" on the client's proposal page: they upload their certificate; we review it and send an
// updated proposal without tax. While it's under review, signing waits.
import { useState } from 'react';
import { useRouter } from 'next/navigation';

const post = (body) => fetch('/api/p/cert', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then((r) => r.json()).catch(() => ({ ok: false, error: 'No connection. Try again.' }));

export default function ClientCert({ token, billTo, pending, inline = false }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState('');
  const [err, setErr] = useState('');

  async function pick(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setErr(''); setState('Uploading…');
    const r = await post({ token, op: 'link', name: f.name, size: f.size });
    if (!r.ok) { setErr(r.error); setState(''); return; }
    try {
      await new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open('POST', r.link); x.setRequestHeader('Content-Type', 'application/octet-stream'); x.onload = () => (x.status < 300 ? ok() : no()); x.onerror = no; x.send(f); });
    } catch { setErr("The upload didn't finish. Try again."); setState(''); return; }
    setState('Reading your certificate…');
    const d = await post({ token, op: 'read', path: r.path });
    setState('');
    if (!d.ok) { setErr(d.error); return; }
    router.refresh();
  }

  const upload = (label) => (
    <label className="pbtn" style={{ cursor: state ? 'default' : 'pointer', minHeight: 44, padding: '0 22px' }}>
      {state || label}
      <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={pick} disabled={!!state} style={{ display: 'none' }} />
    </label>
  );

  return (
    <div className={inline ? 'certin noprint' : 'pnl noprint'} role="region" aria-label="Sales tax exemption">
      {pending ? (
        <div className="stack" style={{ gap: 8, fontSize: 14, lineHeight: 1.55 }}>
          <h2 style={{ margin: 0, fontSize: inline ? 16 : undefined }}>{pending.issues.length ? "This certificate can't be used as it is" : 'Tax certificate received'}</h2>
          <div style={{ color: 'var(--mute)' }}>
            {pending.type || 'Certificate'}{pending.purchaser ? ` from ${pending.purchaser}` : ''}.{pending.issues.length ? '' : ' We are reviewing it and will email you an updated proposal without sales tax. You can sign that one.'}
          </div>
          {pending.issues.length > 0 && (
            <div style={{ color: '#A8322C' }}>
              {pending.issues[0]} {billTo ? `This proposal is billed to ${billTo}; the certificate has to be from whoever is billed.` : ''} Upload a different certificate, or email us at <a href="mailto:info@arcana.work">info@arcana.work</a>.
            </div>
          )}
          <div>{upload('Upload a different certificate')}</div>
        </div>
      ) : !open ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', fontSize: 14 }}>
          <span style={{ color: 'var(--mute)' }}>Exempt from sales tax?</span>
          <button type="button" className="pbtn" style={{ minHeight: 40, padding: '0 18px' }} onClick={() => setOpen(true)}>Upload your tax certificate</button>
        </div>
      ) : (
        <div className="stack" style={{ gap: 10, fontSize: 14, lineHeight: 1.55 }}>
          <h2 style={{ margin: 0, fontSize: inline ? 16 : undefined }}>Upload your tax certificate</h2>
          <div style={{ color: 'var(--mute)' }}>
            New York requires the certificate to be from whoever is billed{billTo ? <> (this proposal is billed to <b style={{ fontWeight: 500, color: 'var(--ink)' }}>{billTo}</b>)</> : ''}: an <b style={{ fontWeight: 500 }}>ST-120</b> resale certificate with your Certificate of Authority number, an <b style={{ fontWeight: 500 }}>ST-124</b> for installed capital improvements, or an <b style={{ fontWeight: 500 }}>ST-119.1</b> for exempt organizations. Filled in and signed, as a PDF or photo.
          </div>
          <div>{upload('Choose the file')}</div>
          <div style={{ color: 'var(--mute2)', fontSize: 12.5 }}>We review it and email you an updated proposal without sales tax. Signing waits until then.</div>
        </div>
      )}
      {err && <div style={{ color: '#A8322C', fontSize: 13, marginTop: 8 }}>{err}</div>}
    </div>
  );
}
