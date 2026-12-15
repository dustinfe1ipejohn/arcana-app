'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { uploadFiles } from './upload.js';

// "Add files" on a ticket: pick, upload straight to the inquiry's Dropbox folder, refresh.
export default function AddFiles({ refId, hasZip }) {
  const router = useRouter();
  const [prog, setProg] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  async function unzip() {
    setErr(''); setNote(''); setBusy(true);
    const r = await fetch('/api/leads/files', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'unzip', ref: refId }) })
      .then((x) => x.json()).catch(() => ({ ok: false, error: 'No connection. Check your internet and try again.' }));
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    setNote(r.notes.join(' '));
    router.refresh();
  }
  async function pick(e) {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length) return;
    setErr('');
    try { await uploadFiles(refId, files, setProg); router.refresh(); } catch (x) { setErr(x.message); }
    setProg(null);
  }
  return (
    <div className="stack">
      <label className={`btn ${prog ? '' : 'solid'}`} style={{ alignSelf: 'flex-start', cursor: prog ? 'default' : 'pointer' }}>
        {prog ? `Uploading ${prog.i} of ${prog.n} · ${prog.pct}%` : 'Add files'}
        <input type="file" multiple onChange={pick} disabled={!!prog} style={{ display: 'none' }} />
      </label>
      {hasZip && !prog && (
        <button type="button" className="btn" style={{ alignSelf: 'flex-start' }} onClick={unzip} disabled={busy}>
          {busy ? 'Unzipping…' : 'Unzip .zip files'}
        </button>
      )}
      {note && <div className="msg" style={{ marginTop: 0 }}>{note}</div>}
      {err && <div className="msg err" style={{ marginTop: 0 }}>{err}</div>}
    </div>
  );
}
