'use client';
// The interactive parts of the project card: Gmail window, copy path, job statistics editor,
// milestone uploads, the project log filters and the contract-amount countdown.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import QuestionGrid from '../leads/QuestionGrid.js';

const post = async (fields) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) (Array.isArray(v) ? v : [v]).forEach((x) => f.append(k, x));
  const res = await fetch('/api/projects', { method: 'POST', headers: { 'x-ajax': '1' }, body: f });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || 'Something went wrong; nothing was changed.');
  return j;
};

// Gmail filtered to this job, in its own window beside the app (Gmail can't be shown inside the app).
export function GmailButton({ q }) {
  const href = `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(q)}`;
  return (
    <a className="btn tight solid" href={href} target="arcana-mail" rel="noopener"
      onClick={(e) => { e.preventDefault(); window.open(href, 'arcana-mail', `width=760,height=900,left=${Math.max(0, window.screen.availWidth - 760)},top=0`); }}>
      Open in Gmail ↗
    </a>
  );
}

export function CopyPath({ value }) {
  const [done, setDone] = useState(false);
  if (!value) return null;
  return <button type="button" className="btn tight" title={value} onClick={async () => { try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 2000); } catch {} }}>{done ? 'Path copied ✓' : 'Copy path'}</button>;
}

// Job statistics: read-only on the card; Edit opens the questions in a window on top.
export function JobStatsEdit({ id, initial }) {
  const [open, setOpen] = useState(false);
  const [k, setK] = useState(initial);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]);
  const save = async () => {
    setBusy(true); setErr('');
    try { await post({ id, op: 'checks', checks: JSON.stringify(k) }); window.location.reload(); }
    catch (e) { setErr(e.message); setBusy(false); }
  };
  return (
    <>
      <button type="button" className="btn tight" onClick={() => { setK(initial); setOpen(true); }}>Edit</button>
      {open && createPortal(
        <div className="pc-scrim" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="pc-modal" role="dialog" aria-modal="true" aria-label="Job statistics">
            <div className="pc-modal-h">
              <b>Job statistics</b>
              <button type="button" className="pc-x" aria-label="Close" onClick={() => setOpen(false)}>×</button>
            </div>
            <div className="sub" style={{ fontSize: 12.5 }}>Changes are logged. The signed proposal stays as it was. Use <b style={{ fontWeight: 500 }}>Rebuild from questions</b> on the schedule if the plan should follow.</div>
            <QuestionGrid k={k} onChange={setK} />
            {err && <div className="msg err" role="alert" style={{ margin: 0 }}>{err}</div>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" className="btn tight" onClick={() => setOpen(false)}>Cancel</button>
              <button type="button" className="btn tight solid" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save changes'}</button>
            </div>
          </div>
        </div>, document.body)}
    </>
  );
}

// Drop or browse files into a milestone's folder. The browser sends them straight to Dropbox.
export function UploadDrop({ id, slot, what, can }) {
  const [state, setState] = useState(''); // '' | busy | done | error text
  const [over, setOver] = useState(false);
  const input = useRef(null);
  const send = async (files) => {
    files = [...files].slice(0, 20);
    if (!files.length) return;
    if (!can) { setState('This job has no Dropbox folder yet.'); return; }
    setState('busy');
    try {
      const r = await fetch('/api/projects/files', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, slot, names: files.map((f) => f.name) }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Upload failed.');
      for (let i = 0; i < files.length; i++) {
        const up = await fetch(j.links[i], { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: files[i] });
        if (!up.ok) throw new Error(`${files[i].name} did not upload.`);
      }
      await post({ id, op: 'uploaded', slot, name: files.map((f) => f.name) });
      setState('done');
      window.location.reload();
    } catch (e) { setState(e.message); }
  };
  return (
    <div className={`ms-drop${over ? ' over' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); send(e.dataTransfer.files); }}>
      <span style={{ fontSize: 13, fontWeight: 500 }}>
        {state === 'busy' ? 'Uploading…' : <>Drop {what} or <button type="button" className="ms-link" onClick={() => input.current?.click()}>browse</button></>}
      </span>
      <span className="sub" style={{ fontSize: 11.5 }}>Saved to the job's Dropbox folder, names kept as they are</span>
      {state && state !== 'busy' && state !== 'done' && <span className="ms-err" role="alert">{state}</span>}
      <input ref={input} type="file" multiple hidden onChange={(e) => send(e.target.files)} />
    </div>
  );
}

// One list: phone notes and notes typed here. Filter by person.
export function ProjectLog({ entries, colors }) {
  const [who, setWho] = useState('');
  const people = useMemo(() => [...new Set(entries.map((e) => e.who).filter((w) => colors[w]))], [entries, colors]);
  const shown = who ? entries.filter((e) => e.who === who) : entries;
  return (
    <>
      <div role="group" aria-label="Show entries from" className="pl-filter">
        <button type="button" aria-pressed={!who} className={`pl-f${!who ? ' on' : ''}`} onClick={() => setWho('')}>All</button>
        {people.map((p) => (
          <button key={p} type="button" aria-pressed={who === p} className={`pl-f${who === p ? ' on' : ''}`}
            style={{ '--pc': colors[p].fg, '--pb': colors[p].bg }} onClick={() => setWho(who === p ? '' : p)}>{p}</button>
        ))}
      </div>
      {shown.length === 0 && <div className="sub" style={{ fontSize: 13 }}>Nothing logged{who ? ` by ${who}` : ''} on this job yet.</div>}
      <ul className="pl-list" aria-label="Project log entries">
        {shown.map((e) => {
          const c = colors[e.who] || { fg: '#8A857F', bg: '#F1EFEC' };
          return (
            <li key={e.key} className="pl-e" style={{ '--pc': c.fg }}>
              <div className="pl-meta">
                <span className="pl-who"><span className="pl-av" aria-hidden="true">{(e.who || '?').slice(0, 2).toUpperCase()}</span>{e.who || 'App'}</span>
                <span className="pl-src">{e.src} · {e.when}</span>
                {e.tags.map((t) => <span key={t.n} className="pl-tag" style={{ color: t.fg, background: t.bg }}>{t.n}</span>)}
                {e.due && <span className="pl-tag" style={{ color: '#9A4421', background: '#FDF0E8' }}>Due {e.due}</span>}
              </div>
              {e.body ? <div className="pl-body">{e.body}</div> : null}
              {e.photos?.length > 0 && (
                <div className="pl-photos">
                  {e.photos.map((ph) => (
                    <a key={ph.id} href={`/api/log/photo?id=${ph.id}&full=1`} target="_blank" rel="noopener" className="pl-ph">
                      <img src={`/api/log/photo?id=${ph.id}`} alt={`Photo from ${e.who || 'the log'}, ${ph.when}`} loading="lazy" />
                      <span>{ph.when}</span>
                    </a>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

// "Visible · hides in 9:42", then hides the amounts again.
export function MoneyTimer({ seconds }) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    const t = setInterval(() => setLeft((s) => { if (s <= 1) { clearInterval(t); window.location.reload(); return 0; } return s - 1; }), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="pc-pill ok">Visible · hides in {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>;
}
