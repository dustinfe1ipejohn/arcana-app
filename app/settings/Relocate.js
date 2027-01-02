'use client';
import { useState } from 'react';

// Settings → Dropbox: one-time move of "Arcana Projects" into "Family Room". Preview, then Move.
export default function Relocate() {
  const [p, setP] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const api = async (method, body) => {
    const r = await fetch('/api/dropbox/relocate', { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      .then((x) => x.json()).catch(() => ({ ok: false, error: 'No connection. Try again.' }));
    if (!r.ok) throw new Error(r.error);
    return r;
  };
  const preview = async () => { setErr(''); setMsg(''); setBusy('Looking in Dropbox…'); try { setP(await api('GET')); } catch (e) { setErr(e.message); } setBusy(''); };
  const run = async () => {
    setErr(''); setBusy(`Moving ${p.moves.length} folder${p.moves.length === 1 ? '' : 's'} in Dropbox…`);
    try {
      let r = await api('POST', { op: 'start' });
      while (!r.done) { await new Promise((ok) => setTimeout(ok, 2500)); r = await api('POST', { op: 'check', job: r.job }); }
      setBusy('Updating the app’s saved folder paths…');
      const w = await api('POST', { op: 'rewrite', results: r.results });
      setMsg(`Done: ${w.moved} moved${w.failed ? `, ${w.failed} could not be moved` : ''}, ${w.rows} saved path${w.rows === 1 ? '' : 's'} updated. "Arcana Projects" is left empty for you to delete.`);
      setP(null);
    } catch (e) { setErr(e.message); }
    setBusy('');
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, borderTop: '1px solid var(--line, #ddd)', paddingTop: 12 }}>
      <div style={{ fontSize: 14 }}>Move the old <b style={{ fontWeight: 500 }}>Arcana Projects</b> folders into <b style={{ fontWeight: 500 }}>Family Room</b>: year folders into 1_Projects, everything else into 2_APP ASSETS. Saved links and paths in the app are updated to match.</div>
      {!p && <div><button type="button" className="btn" onClick={preview} disabled={!!busy}>Preview the move</button></div>}
      {p && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
          {p.moves.length ? p.moves.map((m) => <div key={m.from}><span className="sub">{m.from.slice(1)}</span> → <b style={{ fontWeight: 500 }}>{m.to.slice(1)}</b></div>) : <div className="sub">Nothing left to move.</div>}
          {p.clash.map((m) => <div key={m.from} className="msg err" style={{ margin: 0 }}>Already exists, skipped: {m.to.slice(1)}</div>)}
          {p.moves.length > 0 && <div className="sub">{p.rows} saved path{p.rows === 1 ? '' : 's'} in the app will be updated.</div>}
          <div style={{ display: 'flex', gap: 8 }}>
            {p.moves.length > 0 && <button type="button" className="btn solid" onClick={run} disabled={!!busy}>Move {p.moves.length} now</button>}
            <button type="button" className="btn" onClick={() => setP(null)} disabled={!!busy}>Cancel</button>
          </div>
        </div>
      )}
      {busy && <div className="sub" style={{ fontSize: 13 }}>{busy}</div>}
      {msg && <div className="msg" style={{ margin: 0 }}>{msg}</div>}
      {err && <div className="msg err" style={{ margin: 0 }}>{err}</div>}
    </div>
  );
}
