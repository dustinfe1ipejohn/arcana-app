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
export function GmailButton({ q, menu = false }) {
  const href = `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(q)}`;
  return (
    <a className={menu ? 'pc-mi' : 'btn tight solid'} href={href} target="arcana-mail" rel="noopener"
      onClick={(e) => { e.preventDefault(); window.open(href, 'arcana-mail', `width=760,height=900,left=${Math.max(0, window.screen.availWidth - 760)},top=0`); }}>
      {menu ? 'Gmail ↗' : 'Open in Gmail ↗'}
    </a>
  );
}

export function CopyPath({ value }) {
  const [done, setDone] = useState(false);
  if (!value) return null;
  return <button type="button" className="btn tight" title={value} onClick={async () => { try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 2000); } catch {} }}>{done ? 'Path copied ✓' : 'Copy path'}</button>;
}

// Opens the job's folder in Finder through the ARCANA Opener helper on this Mac (arcana://open?path=…).
// Browsers can't open local folders themselves; without the helper, the button explains how to set it up.
export function FinderButton({ path, menu = false }) {
  const [tried, setTried] = useState(false);
  if (!path) return null;
  const go = () => {
    setTried(false);
    window.location.href = `arcana://open?path=${encodeURIComponent(path)}`;
    setTimeout(() => setTried(true), 1500);
  };
  return (
    <span style={{ display: 'inline-flex', flexDirection: menu ? 'column' : 'row', alignItems: menu ? 'stretch' : 'center', gap: menu ? 2 : 6 }}>
      <button type="button" className={menu ? 'pc-mi' : 'btn tight solid'} title={path} onClick={go}>{menu ? 'Dropbox Folder' : 'Open in Finder'}</button>
      {tried && <a href="/finder-setup" className="sub" style={{ fontSize: 12, padding: menu ? '0 10px 4px' : 0 }}>Nothing opened? Set up this Mac</a>}
    </span>
  );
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

// Next steps: the project's to-do list. Drag (or ↑ ↓) to reorder, tick when done, assign to someone on the team.
// Steps also arrive from notes: say or type "next steps …" in the project log.
export function NextSteps({ id, initial, team }) {
  const [items, setItems] = useState(initial);
  const [err, setErr] = useState('');
  const [text, setText] = useState('');
  const [drag, setDrag] = useState(null);
  const [edit, setEdit] = useState(null);
  const run = async (fields, next) => {
    const prev = items; if (next) setItems(next); setErr('');
    try { await post({ id, ...fields }); } catch (e) { setItems(prev); setErr(e.message); }
  };
  const open = items.filter((t) => !t.done);
  const done = items.filter((t) => t.done);
  const reorder = (list) => { const next = [...list, ...done]; run({ op: 'todo_move', order: list.map((t) => t.id).join(',') }, next); };
  const move = (from, to) => { if (to < 0 || to >= open.length || from === to) return; const l = [...open]; const [x] = l.splice(from, 1); l.splice(to, 0, x); reorder(l); };
  const add = async (e) => {
    e.preventDefault(); const body = text.trim(); if (!body) return;
    setErr('');
    try { await post({ id, op: 'todo_add', body }); setText(''); window.location.reload(); } catch (x) { setErr(x.message); }
  };
  const row = (t, i, isOpen) => (
    <li key={t.id} className={`ns-row${t.done ? ' done' : ''}${drag === i && isOpen ? ' drag' : ''}`}
      draggable={isOpen} onDragStart={() => setDrag(i)} onDragEnd={() => setDrag(null)}
      onDragOver={(e) => { if (isOpen && drag != null) e.preventDefault(); }}
      onDrop={(e) => { e.preventDefault(); if (isOpen && drag != null) move(drag, i); setDrag(null); }}>
      {isOpen && <span className="ns-grip" aria-hidden="true">⋮⋮</span>}
      <input type="checkbox" aria-label={`Done: ${t.body}`} checked={t.done}
        onChange={(e) => run({ op: 'todo_done', todo: t.id, done: e.target.checked ? '1' : '0' }, items.map((x) => (x.id === t.id ? { ...x, done: e.target.checked } : x)))} />
      {edit === t.id
        ? <input className="fi ns-edit" autoFocus defaultValue={t.body} aria-label="Edit step"
            onBlur={(e) => { const b = e.target.value.trim(); setEdit(null); if (b && b !== t.body) run({ op: 'todo_edit', todo: t.id, body: b }, items.map((x) => (x.id === t.id ? { ...x, body: b } : x))); }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEdit(null); }} />
        : <button type="button" className="ns-body" onClick={() => setEdit(t.id)} title="Click to edit">{t.body}</button>}
      <select className="ns-who" aria-label={`Assign: ${t.body}`} value={t.assignee || ''}
        onChange={(e) => run({ op: 'todo_assign', todo: t.id, assignee: e.target.value }, items.map((x) => (x.id === t.id ? { ...x, assignee: e.target.value || null } : x)))}>
        <option value="">Unassigned</option>
        {[...new Set([...(t.assignee ? [t.assignee] : []), ...team])].map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
      {isOpen && <span className="ns-mv">
        <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, i - 1)}>↑</button>
        <button type="button" aria-label="Move down" disabled={i === open.length - 1} onClick={() => move(i, i + 1)}>↓</button>
      </span>}
      <button type="button" className="ns-del" aria-label={`Delete: ${t.body}`} onClick={() => { if (window.confirm?.(`Delete "${t.body}"?`) !== false) run({ op: 'todo_del', todo: t.id }, items.filter((x) => x.id !== t.id)); }}>×</button>
    </li>
  );
  return (
    <div className="stack" style={{ gap: 8 }}>
      {open.length === 0 && done.length === 0 && <div className="sub" style={{ fontSize: 13 }}>No steps yet. Say "next steps" in a voice note, or type them below.</div>}
      {open.length > 0 && <ol className="ns-list">{open.map((t, i) => row(t, i, true))}</ol>}
      <form onSubmit={add} className="ns-add">
        <textarea className="fi" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Add steps, one per line" aria-label="Add steps, one per line"
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) add(e); }} />
        <button className="btn tight solid">Add</button>
      </form>
      {err && <div className="sub" role="alert" style={{ color: '#C8321E' }}>{err}</div>}
      {done.length > 0 && <details><summary className="sub" style={{ cursor: 'pointer' }}>{done.length} done</summary><ol className="ns-list">{done.map((t, i) => row(t, i, false))}</ol></details>}
    </div>
  );
}

// 3D model review: share one of the job's .glb files with the client on a private link (/m/…), emailed when
// an address is given, and see each version's status.
export function ModelShare({ id, files, email, reviews, kind = 'model' }) {
  const draw = kind === 'drawings';
  const base = draw ? '/d/' : '/m/';
  const [file, setFile] = useState(files[0] || '');
  const [to, setTo] = useState(email);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [copied, setCopied] = useState(false);
  const share = async () => {
    setBusy(true); setRes(null);
    const r = await fetch('/api/projects/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, file, to, kind }) })
      .then((x) => x.json()).catch(() => ({ ok: false, error: 'No connection. Try again.' }));
    setBusy(false); setRes(r);
  };
  const full = (l) => (l.startsWith('/') ? window.location.origin + l : l);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, borderTop: '1px solid var(--line, #ddd)', paddingTop: 10, marginTop: 4 }}>
      {reviews.map((r) => (
        <a key={r.token} className="ms-file" href={`${base}${r.token}`} target="_blank" rel="noopener">
          <span>Client review V{r.version}{r.file ? ` · ${r.file}` : ''}</span><span className="m">{r.label}{r.who ? ` · ${r.who}` : ''}{r.n ? ` · ${r.n} comment${r.n === 1 ? '' : 's'}` : ''}</span>
        </a>
      ))}
      {files.length ? (
        <>
          <span className="sub" style={{ fontSize: 12 }}>Share for client review{reviews.length ? ` (as V${reviews[0].version + 1})` : ''}</span>
          {files.length > 1 && <select className="fi" value={file} onChange={(e) => setFile(e.target.value)} aria-label={draw ? 'Drawing set' : 'Model file'}>{files.map((f) => <option key={f}>{f}</option>)}</select>}
          <input className="fi" type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="client@email.com (blank = link only)" aria-label="Email the link to" />
          <button type="button" className="btn tight solid" disabled={busy || !file} onClick={share}>{busy ? 'Sharing…' : to.trim() ? `Share ${file.length > 26 ? (draw ? 'set' : 'model') : file} & email` : 'Create review link'}</button>
          {res && !res.ok && <span className="msg err" style={{ margin: 0, fontSize: 12.5 }}>{res.error}</span>}
          {res?.ok && (
            <span style={{ fontSize: 12.5, display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span>V{res.version} {res.emailed ? `emailed to ${to.trim()}` : 'link ready'}{!res.emailed && to.trim() ? ' (not emailed: preview site or Gmail not connected)' : ''}.</span>
              <span style={{ display: 'flex', gap: 6 }}>
                <a className="btn tight" href={res.link} target="_blank" rel="noopener">Open</a>
                <button type="button" className="btn tight" onClick={() => { navigator.clipboard?.writeText(full(res.link)); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? 'Copied ✓' : 'Copy link'}</button>
              </span>
            </span>
          )}
        </>
      ) : <span className="sub" style={{ fontSize: 12 }}>{draw ? 'Upload the drawing set as a PDF above, then share it for client review here.' : 'Upload the .glb above (Rhino: File → Export → glTF Binary), then share it for client review here.'}</span>}
    </div>
  );
}

// × in the corner of a sub-project on the list: first click asks, second deletes.
export function SubX({ id, code, name }) {
  const [ask, setAsk] = useState(false);
  useEffect(() => { if (!ask) return undefined; const t = setTimeout(() => setAsk(false), 4000); return () => clearTimeout(t); }, [ask]);
  return (
    <form method="post" action="/api/projects" className={`rb-x${ask ? ' ask' : ''}`} onSubmit={(e) => { if (!ask) { e.preventDefault(); setAsk(true); } }}>
      <input type="hidden" name="id" value={id} /><input type="hidden" name="op" value="sub_delete" />
      <button aria-label={ask ? `Confirm: delete ${code} ${name}` : `Delete sub-project ${code} ${name}`} title={ask ? 'Click again to delete' : 'Delete this sub-project'}>{ask ? 'Delete?' : '×'}</button>
    </form>
  );
}
