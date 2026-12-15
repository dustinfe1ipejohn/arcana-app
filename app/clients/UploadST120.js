'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

// Upload a client's ST-120: goes straight to the ST-120 folder in Dropbox, renamed "ST-120 - Client - date".
export default function UploadST120({ clientId, has, compact = false, onErr, onSaved }) {
  const router = useRouter();
  const [state, setState] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { if (compact && err && onErr) { onErr(err); setErr(''); } }, [compact, err, onErr]);
  const post = (body) => fetch('/api/clients/st120', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .then((r) => r.json()).catch(() => ({ ok: false, error: 'No connection. Try again.' }));
  async function pick(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setErr(''); setState('Uploading 0%');
    const r = await post({ op: 'link', client_id: clientId, name: f.name, size: f.size });
    if (!r.ok) { setErr(r.error); setState(''); return; }
    try {
      await new Promise((resolve, reject) => {
        const x = new XMLHttpRequest();
        x.open('POST', r.link);
        x.setRequestHeader('Content-Type', 'application/octet-stream');
        x.upload.onprogress = (ev) => { if (ev.lengthComputable) setState(`Uploading ${Math.round((ev.loaded / ev.total) * 100)}%`); };
        x.onload = () => (x.status < 300 ? resolve() : reject());
        x.onerror = reject;
        x.send(f);
      });
    } catch { setErr("The upload didn't finish. Check your connection and try again."); setState(''); return; }
    setState('Saving…');
    let d = await post({ op: 'done', client_id: clientId, path: r.path });
    if (!d.ok && d.error?.includes('yet')) { await new Promise((z) => setTimeout(z, 1500)); d = await post({ op: 'done', client_id: clientId, path: r.path }); }
    if (!d.ok) { setErr(d.error); setState(''); return; }
    setState(`Saved as "${d.name}"`);
    if (onSaved) onSaved(d.name);
    router.refresh();
  }
  const busy = state && !state.startsWith('Saved');
  if (compact) {
    // Small button for the card's top bar; progress shows on the button, errors go to the card.
    return (
      <label className={`btn tight ${has ? '' : 'solid'}`} title={state.startsWith('Saved') ? state : has ? 'Replace the ST-120 on file' : 'Upload their ST-120'} style={{ cursor: busy ? 'default' : 'pointer', whiteSpace: 'nowrap' }}>
        {busy ? state : state.startsWith('Saved') ? 'ST-120 saved' : has ? 'Replace ST-120' : 'Upload ST-120'}
        <input type="file" accept=".pdf,image/*" onChange={pick} disabled={!!busy} style={{ display: 'none' }} />
      </label>
    );
  }
  return (
    <div className="stack">
      <label className={`btn ${has ? '' : 'solid'}`} style={{ alignSelf: 'flex-start', cursor: busy ? 'default' : 'pointer' }}>
        {busy ? state : has ? 'Replace ST-120' : 'Upload ST-120'}
        <input type="file" accept=".pdf,image/*" onChange={pick} disabled={!!busy} style={{ display: 'none' }} />
      </label>
      {state.startsWith('Saved') && <span className="sub" style={{ fontSize: 13 }}>{state}</span>}
      {err && <div className="msg err" style={{ marginTop: 0 }}>{err}</div>}
    </div>
  );
}
