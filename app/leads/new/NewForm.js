'use client';
import { useState } from 'react';
import { uploadFiles } from '../upload.js';

// Wraps the New inquiry fields: creates the inquiry, then uploads any files into its Dropbox folder.
export default function NewForm({ children, canUpload, owner }) {
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setErr(''); setBusy('Creating…');
    const r = await fetch('/api/leads', { method: 'POST', headers: { Accept: 'application/json' }, body: new FormData(e.currentTarget) })
      .then((x) => x.json()).catch(() => ({ ok: false, error: 'No connection. Check your internet and try again.' }));
    if (!r.ok) { setErr(r.error); setBusy(''); return; }
    let note = `${r.ref} created. The 24-hour callback clock is running.`;
    if (files.length) {
      try { await uploadFiles(r.ref, files, (p) => setBusy(`Uploading ${p.i} of ${p.n} · ${p.pct}%`)); } catch (x) {
        note = `${r.ref} created, but some files didn't upload: ${x.message} Add them from the ticket.`;
      }
    }
    window.location.href = `/leads?sel=${r.ref}&ok=${encodeURIComponent(note)}#next`;
  }
  return (
    <form className="form pad" onSubmit={submit}>
      {children}
      <div>
        <span className="meta" style={{ display: 'block', marginBottom: 6 }}>Files</span>
        {canUpload ? (
          <div className="stack">
            <label className="btn" style={{ alignSelf: 'flex-start', cursor: 'pointer' }}>
              Choose files (drawings, photos, emails as PDF)
              <input type="file" multiple style={{ display: 'none' }} onChange={(e) => { const add = [...(e.target.files || [])]; e.target.value = ''; setFiles((f) => [...f, ...add]); }} />
            </label>
            {files.map((f, i) => (
              <div key={f.name + i} className="sub" style={{ fontSize: 13, display: 'flex', gap: 8, alignItems: 'center' }}>
                <span style={{ flex: 1, overflowWrap: 'anywhere' }}>{f.name} · {(f.size / 1048576).toFixed(1)} MB</span>
                <button type="button" onClick={() => setFiles((x) => x.filter((_, j) => j !== i))} aria-label={`Remove ${f.name}`} style={{ border: 0, background: 'none', cursor: 'pointer', fontSize: 16 }}>×</button>
              </div>
            ))}
          </div>
        ) : <div className="sub" style={{ fontSize: 13 }}>Connect Dropbox in <a href="/settings">Settings</a> to attach files.</div>}
      </div>
      {err && <div className="msg err" style={{ marginTop: 0 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn solid" disabled={!!busy}>{busy || 'Create inquiry'}</button>
        <span className="sub" style={{ fontSize: 13 }}>Callback goes to {owner} with a 24-hour clock. You can change it on the ticket.</span>
      </div>
    </form>
  );
}
