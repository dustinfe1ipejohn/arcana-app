'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { uploadFiles } from './upload.js';

// "Add files" on a ticket: pick, upload straight to the inquiry's Dropbox folder, refresh.
export default function AddFiles({ refId }) {
  const router = useRouter();
  const [prog, setProg] = useState(null);
  const [err, setErr] = useState('');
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
      {err && <div className="msg err" style={{ marginTop: 0 }}>{err}</div>}
    </div>
  );
}
