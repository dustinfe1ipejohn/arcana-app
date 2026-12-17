'use client';
// Quick log on the phone. Tap a thread to type a note, hold it to talk: a chirp, talk, let go, a chirp.
// Every note goes through a small outbox kept in the phone (IndexedDB), so nothing is lost without signal;
// it is sent as soon as it can be, and the tag screen fills in when the transcript comes back.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const TABS = [
  { k: 'project', n: 'Projects', fam: [150, 58] },
  { k: 'photos', n: 'Photos', fam: [330, 62] },
  { k: 'inquiry', n: 'Proposals', fam: [32, 85] },
  { k: 'shop', n: 'Shop & admin', fam: [205, 55] },
];
const PKINDS = [
  { k: 'site', n: 'Site', d: 'measure, conditions' },
  { k: 'sample', n: 'Sample', d: 'finishes, materials' },
  { k: 'progress', n: 'Progress', d: 'in the shop, on site' },
];
const PWORD = { site: 'site', sample: 'sample', progress: 'progress' };
const HOLD_MS = 400;

// Phone photos are shrunk before sending: a full copy for Dropbox (long side 2400 px) and a small preview.
async function shrink(file, max, q) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
    return { buf: await blob.arrayBuffer(), w: c.width, h: c.height };
  } finally { URL.revokeObjectURL(url); }
}
const MAX_MS = 60000;
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const newCid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const day = (s) => new Date(s + 'T12:00:00');
const fDay = (s) => day(s).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
const rel = (s) => { const n = Math.round((day(s) - day(new Date().toLocaleDateString('en-CA'))) / 864e5); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : n > 0 ? `in ${n} days` : `${-n} days ago`; };
const fWhen = (t) => new Date(t).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const fmt = (ms) => { const s = Math.round(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

// ---------- Outbox (IndexedDB) ----------
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('arcana-log', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('out', { keyPath: 'cid' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function outbox(mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const t = db.transaction('out', mode); const s = t.objectStore('out'); let out;
    Promise.resolve(fn(s)).then((v) => { out = v; });
    t.oncomplete = () => res(out); t.onerror = () => rej(t.error);
  });
}
// If the phone's storage refuses (private browsing, a Safari quirk), notes wait in memory instead.
const mem = new Map();
const outPut = async (item) => { try { await outbox('readwrite', (s) => { s.put(item); }); mem.delete(item.cid); } catch (e) { mem.set(item.cid, item); trace('outbox in memory: ' + (e?.message || e)); } };
const outDel = async (cid) => { mem.delete(cid); try { await outbox('readwrite', (s) => { s.delete(cid); }); } catch {} };
const outAll = async () => { let a = []; try { a = await outbox('readonly', (s) => new Promise((r) => { const q = s.getAll(); q.onsuccess = () => r(q.result || []); })); } catch {} return [...a, ...[...mem.values()].filter((m) => !a.some((x) => x.cid === m.cid))]; };

// ?debug on the address shows what the page is doing, to find out why a recording didn't save.
const TR = [];
let trSet = null;
function trace(m) {
  if (typeof location === 'undefined' || !location.search.includes('debug')) return;
  TR.push(new Date().toLocaleTimeString([], { hour12: false }) + ' ' + m); if (TR.length > 14) TR.shift();
  trSet && trSet(TR.length + ':' + Date.now());
}

// ---------- Sounds ----------
let ac = null;
const unlock = () => { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state !== 'running') ac.resume(); } catch {} };
function chirp(up, arcade) {
  try {
    unlock();
    const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
    o.type = arcade ? 'square' : 'sine';
    o.frequency.setValueAtTime(up ? 880 : 1320, t); o.frequency.exponentialRampToValueAtTime(up ? 1320 : 660, t + 0.09);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(arcade ? 0.12 : 0.3, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + 0.14);
  } catch {}
}
const buzz = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch {} };

export default function LogApp({ who }) {
  const [data, setData] = useState(null);
  const [loadErr, setLoadErr] = useState('');
  const [cat, setCat] = useState('project');
  const [arcade, setArcade] = useState(true);
  const [sheet, setSheet] = useState(null);          // { type: 'type'|'tag'|'log'|'week'|'add', ... }
  const [live, setLive] = useState(null);            // the thread being recorded
  const [elapsed, setElapsed] = useState(0);
  const [toast, setToast] = useState('');
  const [waiting, setWaiting] = useState(0);         // notes still in the outbox
  const tagRef = useRef(null);                       // the note on the tag screen (kept in sync with sheet)

  const [, setTr] = useState('');
  useEffect(() => { setCat(lsGet('qlog.cat', 'project')); setArcade(lsGet('qlog.arcade', true)); trSet = setTr; return () => { trSet = null; }; }, []);
  useEffect(() => {
    const bad = (e) => { const m = e?.reason?.message || e?.message || String(e?.reason || e); trace('error: ' + m); setToast('Something went wrong: ' + m); };
    window.addEventListener('unhandledrejection', bad); window.addEventListener('error', bad);
    return () => { window.removeEventListener('unhandledrejection', bad); window.removeEventListener('error', bad); };
  }, []);
  const say = useCallback((m) => { setToast(m); clearTimeout(say.t); say.t = setTimeout(() => setToast(''), 4500); }, []);

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/log', { cache: 'no-store' });
      if (r.status === 401) { location.href = '/login?next=/log'; return; }
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Could not load');
      setData(j); setLoadErr('');
    } catch (e) { setLoadErr(navigator.onLine ? 'Could not load the threads. Pull down to try again.' : 'No signal. Notes you make are kept on this phone.'); }
  }, []);

  // Put a finished note from the server into the local list.
  const merge = useCallback((note) => {
    setData((d) => d && { ...d, notes: [note, ...d.notes.filter((n) => n.id !== note.id && n.cid !== note.cid)] });
    const cur = tagRef.current;
    if (cur && (cur.cid === note.cid || cur.id === note.id)) {
      const next = { ...note, touched: cur.touched, tags: cur.touched ? cur.tags : note.tags };
      tagRef.current = next;
      setSheet((s) => (s?.type === 'tag' ? { ...s, note: next } : s));
      if (cur.touched && note.id) post({ op: 'update', id: note.id, tags: cur.tags }).then((j) => j.note && merge(j.note));
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Sending ----------
  const flushing = useRef(false);
  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    try {
      const items = (await outAll()).sort((a, b) => a.at.localeCompare(b.at));
      for (const it of items) {
        let r, j;
        try {
          if (it.type === 'voice') {
            const fd = new FormData();
            fd.append('audio', it.blob || new Blob([it.buf], { type: it.mime || 'audio/mp4' }), 'note'); fd.append('kind', it.kind); fd.append('id', String(it.id)); fd.append('cid', it.cid);
            fd.append('at', it.at); fd.append('ms', String(it.ms || ''));
            if (it.tags) fd.append('tags', JSON.stringify(it.tags));
            if (it.photoKind) fd.append('photoKind', it.photoKind);
            r = await fetch('/api/log/voice', { method: 'POST', body: fd });
          } else if (it.type === 'photo') {
            const fd = new FormData();
            fd.append('image', new Blob([it.buf], { type: 'image/jpeg' }), 'photo.jpg');
            if (it.tbuf) fd.append('thumb', new Blob([it.tbuf], { type: 'image/jpeg' }), 'thumb.jpg');
            for (const k of ['kind', 'id', 'cid', 'noteCid', 'at', 'photoKind', 'w', 'h']) fd.append(k, String(it[k] ?? ''));
            if (typeof it.shared === 'boolean') fd.append('shared', it.shared ? '1' : '0');
            r = await fetch('/api/log/photo', { method: 'POST', body: fd });
          } else {
            r = await fetch('/api/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'note', kind: it.kind, id: it.id, cid: it.cid, at: it.at, text: it.text, tags: it.tags, photoKind: it.photoKind }) });
          }
          j = await r.json().catch(() => ({}));
        } catch (e) { trace('send failed: ' + (e?.message || e)); break; } // no signal: try again later
        trace(`sent ${it.type}: ${r.status} ${j.error || ''}`);
        if (r.status === 401) { say('Signed out. Reload to sign in; your notes are kept on this phone.'); break; }
        if (r.ok && j.note) { await outDel(it.cid); merge(j.note); }
        else if (r.ok && j.photo) {
          await outDel(it.cid);
          setData((d) => d && { ...d, photos: [...(d.photos || []).filter((p) => p.id !== j.photo.id), { id: j.photo.id, note_cid: it.noteCid, photo_kind: it.photoKind, shared: it.shared ?? it.photoKind === 'progress', saved: true }] });
        }
        else if (r.status === 400) { await outDel(it.cid); say(j.error || 'A note could not be saved.'); }
        else break; // server trouble: keep it and try later
      }
    } finally {
      flushing.current = false;
      setWaiting((await outAll().catch(() => [])).length);
    }
  }, [merge, say]);

  useEffect(() => {
    load(); flush();
    const on = () => { flush(); load(); };
    window.addEventListener('online', on);
    const t = setInterval(flush, 30000);
    const vis = () => { if (document.visibilityState === 'visible') { load(); flush(); } };
    document.addEventListener('visibilitychange', vis);
    return () => { window.removeEventListener('online', on); clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [load, flush]);

  async function post(body) {
    try {
      const r = await fetch('/api/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { say(j.error || 'That did not save.'); return {}; }
      return j;
    } catch { say('No signal. Try again in a moment.'); return {}; }
  }

  async function enqueue(item) { await outPut(item); setWaiting((w) => w + 1); }

  // Photos tab: one note (typed, spoken or empty) plus its photos, all tied together by the note's id.
  async function savePhotos({ thread, pk, files, text, voice, shared }) {
    const noteCid = newCid(); const t0 = Date.now();
    const base = { kind: thread.kind, id: thread.id, photoKind: pk };
    if (voice) await enqueue({ ...base, cid: noteCid, type: 'voice', at: new Date(t0).toISOString(), ms: voice.ms, buf: voice.buf, mime: voice.mime });
    else await enqueue({ ...base, cid: noteCid, type: 'text', at: new Date(t0).toISOString(), text: text || '' });
    let n = 0;
    for (const f of files) {
      try {
        const full = await shrink(f, 2400, 0.85); const th = await shrink(f, 480, 0.7);
        await enqueue({ ...base, cid: newCid(), type: 'photo', noteCid, shared: thread.kind === 'project' ? !!shared : false, at: new Date(t0 + 1 + n).toISOString(), buf: full.buf, tbuf: th.buf, w: full.w, h: full.h });
        n++;
      } catch (e) { say(`One photo could not be read (${e?.message || e}).`); }
    }
    say(`Saving ${n} ${PWORD[pk]} photo${n === 1 ? '' : 's'} to ${thread.name}…`);
    flush();
  }

  async function queue(item, thread) {
    const note = { cid: item.cid, kind: item.kind, tid: item.id, source: item.type, status: 'sending', body: item.text || null, tags: [], at: item.at,
      t_name: thread.name, t_code: thread.code };
    tagRef.current = note;
    setSheet({ type: 'tag', note });
    trace(`queued ${item.type} ${item.buf ? item.buf.byteLength + ' bytes' : ''}`);
    await outPut(item);
    setWaiting((w) => w + 1);
    flush();
  }

  // ---------- Threads per tab ----------
  const threads = data?.threads || [];
  const colors = useMemo(() => {
    const m = new Map();
    for (const t of TABS) {
      const list = threads.filter((x) => x.kind === t.k).sort((a, b) => String(a.code).localeCompare(String(b.code)));
      list.forEach((x, i) => {
        const l = list.length > 1 ? 20 + 20 * i / (list.length - 1) : 30;
        m.set(`${x.kind}:${x.id}`, `hsl(${t.fam[0] + ((i % 3) - 1) * 6} ${t.fam[1]}% ${l.toFixed(1)}%)`);
      });
    }
    return m;
  }, [threads]);
  const colorOf = (kind, id) => colors.get(`${kind}:${id}`) || '#666';
  const shown = useMemo(() => {
    const local = new Map();
    for (const n of data?.notes || []) { const k = `${n.kind}:${n.tid}`; const t = new Date(n.at).getTime(); if (!local.has(k) || local.get(k) < t) local.set(k, t); }
    const last = (x) => Math.max(x.last ? new Date(x.last).getTime() : 0, local.get(`${x.kind}:${x.id}`) || 0);
    return threads.filter((x) => x.kind === cat).map((x, i) => ({ x, i, l: last(x) })).sort((a, b) => b.l - a.l || a.i - b.i).map((o) => o.x);
  }, [threads, cat, data]);
  const counts = useMemo(() => Object.fromEntries(TABS.map((t) => [t.k, threads.filter((x) => x.kind === t.k).length])), [threads]);

  // ---------- Hold to talk ----------
  const rec = useRef({});
  const getStream = useCallback(() => {
    const R = rec.current;
    if (R.stream && R.stream.active) return Promise.resolve(R.stream);
    if (!R.streamP) {
      R.streamP = navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
        .then((s) => { R.stream = s; R.streamP = null; return s; })
        .catch((e) => { R.streamP = null; throw e; });
    }
    return R.streamP;
  }, []);
  const releaseMicLater = () => {
    const R = rec.current; clearTimeout(R.idle);
    R.idle = setTimeout(() => { if (!R.mr && R.stream) { R.stream.getTracks().forEach((t) => t.stop()); R.stream = null; } }, 45000);
  };

  function down(e, thread) {
    if (e.button && e.button !== 0) return;
    trace(`down ${e.pointerType || ''} ${thread.code}`);
    unlock();
    const R = rec.current;
    R.held = false; R.justHeld = false; R.thread = thread;
    if (navigator.mediaDevices?.getUserMedia) getStream().catch(() => {});
    clearTimeout(R.hold);
    R.hold = setTimeout(() => start(thread), HOLD_MS);
  }
  async function start(thread) {
    const R = rec.current;
    trace('hold reached, starting');
    R.held = true; R.t0 = Date.now(); R.chunks = [];
    chirp(true, arcade); buzz(30);
    setLive(thread); setElapsed(0);
    clearInterval(R.tick); R.tick = setInterval(() => { const ms = Date.now() - R.t0; setElapsed(ms); if (ms > MAX_MS) stop(false); }, 250);
    try {
      const s = await getStream();
      if (!R.held) return;
      const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || '';
      const mr = new MediaRecorder(s, type ? { mimeType: type } : undefined);
      mr.ondataavailable = (ev) => { if (ev.data?.size) R.chunks.push(ev.data); };
      mr.start(250);
      R.mr = mr;
      trace(`recording ${mr.mimeType || type || '(default type)'}`);
    } catch (err) {
      trace('mic error: ' + (err?.name || '') + ' ' + (err?.message || err));
      R.held = false; clearInterval(R.tick); setLive(null);
      say(err?.name === 'NotAllowedError' ? 'The microphone is blocked. Allow it for this site in Settings, or tap the thread to type.' : 'The microphone could not start. Tap the thread to type instead.');
    }
  }
  function stop(cancel, why) {
    const R = rec.current;
    clearTimeout(R.hold);
    if (why) trace(`${why}${R.held ? ' (while recording)' : ''}`);
    if (!R.held) return;
    R.held = false; R.justHeld = true; clearInterval(R.tick);
    const thread = R.thread; const ms = Date.now() - R.t0; const mr = R.mr; R.mr = null;
    setLive(null);
    chirp(false, arcade); buzz([20, 40, 20]);
    releaseMicLater();
    if (!mr) { if (ms >= 700) say('The microphone wasn’t ready yet (the first time, Safari asks for it). Hold the card again.'); return; }
    mr.onstop = async () => {
      const blob = new Blob(R.chunks, { type: mr.mimeType || 'audio/mp4' });
      trace(`stopped ${ms}ms, ${blob.size} bytes, ${blob.type}${cancel ? ', cancelled' : ''}`);
      if (cancel) return;
      if (ms < 700) { say('Too short. Hold, talk, then let go.'); return; }
      if (!blob.size) { say('No sound was captured. Check that this site may use the microphone, or tap the thread to type.'); return; }
      let buf; try { buf = await blob.arrayBuffer(); } catch (e) { say('The recording could not be read: ' + (e?.message || e)); return; }
      queue({ cid: newCid(), type: 'voice', kind: thread.kind, id: thread.id, at: new Date().toISOString(), ms, buf, mime: blob.type }, thread);
    };
    try { mr.stop(); } catch {}
  }
  useEffect(() => {
    // On iPhone a finger that drifts during a long hold makes Safari start scrolling, which cancels the touch
    // (pointercancel). Once recording, scrolling is blocked, and a cancel still saves what was recorded.
    const up = (e) => stop(false, e?.type);
    const noScroll = (e) => { if (rec.current.held) e.preventDefault(); };
    window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    window.addEventListener('touchmove', noScroll, { passive: false });
    window.addEventListener('touchend', up); window.addEventListener('touchcancel', up);
    return () => { window.removeEventListener('touchend', up); window.removeEventListener('touchcancel', up); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); window.removeEventListener('touchmove', noScroll); };
  });
  function tap(thread) {
    const R = rec.current;
    if (R.held || R.justHeld) { R.justHeld = false; return; } // a hold just ended; its pointerup already handled it
    clearTimeout(R.hold);
    setSheet({ type: 'type', thread, text: '' });
  }

  // ---------- Tag screen ----------
  const tagNote = sheet?.type === 'tag' ? sheet.note : null;
  const setTag = (patch) => { const next = { ...tagRef.current, ...patch }; tagRef.current = next; setSheet((s) => ({ ...s, note: next })); };
  async function tagDone() {
    const n = tagRef.current; tagRef.current = null; setSheet(null);
    if (!n) return;
    if (n.id) {
      const body = { op: 'update', id: n.id };
      if (n.touched) body.tags = n.tags;
      if (n.datePick !== undefined) body.date = n.datePick;
      if (body.tags || body.date !== undefined) { const j = await post(body); if (j.note) merge(j.note); }
    } else if (n.touched) {
      // Not sent yet: the tags go along with it.
      const items = await outAll(); const it = items.find((x) => x.cid === n.cid);
      if (it) await outPut({ ...it, tags: n.tags });
    }
  }
  const tagList = (kind) => (data?.tags || []).filter((t) => (kind === 'shop' ? data.shopTags.includes(t.n) : t.n !== 'Repair'));

  // ---------- Render ----------
  const tab = TABS.find((t) => t.k === cat);
  const logCount = (data?.notes || []).length;
  return (
    <div className={`ql${arcade ? ' arcade' : ''}`}>
      <link rel="stylesheet" precedence="default" href="https://fonts.googleapis.com/css2?family=Archivo:ital,wght@0,500;0,700;0,800;1,800;1,900&family=Inter:wght@400;500;600&family=Press+Start+2P&display=swap" />
      <main>
        <header className="top">
          <h1>Open threads</h1>
          <span style={{ display: 'flex', gap: 8 }}>
            <button className="btn sm" onClick={() => { setArcade(!arcade); lsSet('qlog.arcade', !arcade); }}>{arcade ? 'Normal' : 'Arcade'}</button>
            <button className="btn sm" onClick={() => setSheet({ type: 'log', filt: '' })}>Log ({logCount})</button>
          </span>
        </header>
        <div className="seg" role="tablist">
          {TABS.map((t) => {
            const on = t.k === cat;
            return (
              <button key={t.k} role="tab" aria-selected={on} onClick={() => { setCat(t.k); lsSet('qlog.cat', t.k); }}
                style={on ? { background: `hsl(${t.fam[0]} ${t.fam[1]}% 34%)`, color: '#fff' } : undefined}>
                {t.n}{counts[t.k] ? <small>{counts[t.k]}</small> : null}
              </button>
            );
          })}
        </div>
        <p className="hint">{cat === 'photos' ? 'Tap a job for photos. Hold it to talk.' : 'Tap to type. Hold to talk: chirp, talk, let go, chirp.'}</p>
        {loadErr && <p className="err">{loadErr}</p>}
        {!data && !loadErr && <p className="empty">Loading…</p>}
        {cat === 'photos' && data && (
          <PhotosTab threads={threads} notes={data.notes} photos={data.photos} colorOf={colorOf} live={live} onDown={down}
            onPick={(thread) => { const R = rec.current; if (R.held || R.justHeld) { R.justHeld = false; return; } clearTimeout(R.hold); setSheet({ type: 'pkind', thread }); }} />
        )}
        {cat !== 'photos' && <div className="list">
          {shown.map((x) => (
            <button key={`${x.kind}:${x.id}`} className={`p${live && live.kind === x.kind && live.id === x.id ? ' live' : ''}`} style={{ background: colorOf(x.kind, x.id) }}
              onPointerDown={(e) => down(e, x)} onClick={() => tap(x)} onContextMenu={(e) => e.preventDefault()}>
              {x.n ? <span className="qn">{x.n}</span> : null}
              <span className="t">{x.name}</span>
              <span className="cl">{x.client || (x.kind === 'shop' ? 'Arcana' : '')}{x.phone && x.kind === 'inquiry' ? ` · ${x.phone}` : ''}</span>
              <span className="code">{x.code}</span>
            </button>
          ))}
          {data && cat === 'project' && <p className="empty">{shown.length ? 'Projects come from signed proposals, so there’s no adding here.' : 'No open projects.'}</p>}
          {data && cat !== 'project' && (
            <button className="add" onClick={() => setSheet({ type: 'add', kind: cat })}>{cat === 'shop' ? '+ New shop or admin item' : '+ New inquiry'}</button>
          )}
        </div>}
        {data?.myLink && <p className="note"><button className="pill" onClick={async () => {
          const url = location.origin + (location.host.startsWith('log.') ? '' : '/log') + data.myLink;
          try { await navigator.clipboard.writeText(url); say('Your one-tap link is copied. Open it once on a phone, or set it as the Action Button’s address. Keep it to yourself.'); }
          catch { window.prompt('Your one-tap link (keep it to yourself):', url); }
        }}>Copy my one-tap sign-in link</button></p>}
        <p className="note">Signed in as {who}. Voice notes are saved to Dropbox and turned into text; each note also shows in that job’s history in the app.</p>
      </main>

      {live && <div id="bar">Recording · {live.name}<small>{fmt(elapsed)} · let go to save</small></div>}
      {TR.length > 0 && <pre style={{ position: 'fixed', left: 6, right: 6, bottom: 70, zIndex: 8, margin: 0, padding: 8, background: 'rgba(0,0,0,.85)', color: '#7f7', font: '11px/1.35 ui-monospace, monospace', whiteSpace: 'pre-wrap', pointerEvents: 'none' }}>{TR.join('\n')}</pre>}
      {toast && <div className="toast" role="status" onClick={() => setToast('')}>{toast}</div>}
      {waiting > 0 && !sheet && <div className="out">{waiting} waiting to send</div>}

      {sheet?.type === 'type' && (
        <TypeSheet sheet={sheet} onCancel={() => setSheet(null)}
          onSave={(text) => { const t = sheet.thread; if (!text.trim()) return setSheet(null); queue({ cid: newCid(), type: 'text', kind: t.kind, id: t.id, at: new Date().toISOString(), text }, t); }} />
      )}
      {sheet?.type === 'pkind' && (
        <KindSheet thread={sheet.thread} color={colorOf(sheet.thread.kind, sheet.thread.id)} onCancel={() => setSheet(null)}
          onPick={(pk) => setSheet({ type: 'photo', thread: sheet.thread, pk })} />
      )}
      {sheet?.type === 'photo' && (
        <PhotoSheet thread={sheet.thread} pk={sheet.pk} arcade={arcade} color={colorOf(sheet.thread.kind, sheet.thread.id)} say={say}
          onCancel={() => setSheet(null)} onSave={async (v) => { setSheet(null); await savePhotos({ thread: sheet.thread, pk: sheet.pk, ...v }); }} />
      )}
      {tagNote && (
        <TagSheet note={tagNote} color={colorOf(tagNote.kind, tagNote.tid)} tags={tagList(tagNote.kind)}
          onToggle={(n) => setTag({ touched: true, tags: tagNote.tags.includes(n) ? tagNote.tags.filter((x) => x !== n) : [...tagNote.tags, n] })}
          onDate={(v) => setTag({ datePick: v, due_date: v || null, date_state: v ? 'set' : 'cleared', dateChange: false })}
          onChange={() => setTag({ dateChange: true })}
          onDone={tagDone} />
      )}
      {sheet?.type === 'log' && (
        <LogSheet data={data} filt={sheet.filt} colorOf={colorOf} onFilt={(f) => setSheet({ ...sheet, filt: f })} onClose={() => setSheet(null)}
          onWeek={() => setSheet({ type: 'week' })}
          onEdit={(n) => { tagRef.current = { ...n }; setSheet({ type: 'tag', note: { ...n } }); }}
          onShare={async (n, on) => { const j = await post({ op: 'share', noteCid: n.cid, shared: on }); if (j.ok) setData((d) => ({ ...d, photos: d.photos.map((p) => (p.note_cid === n.cid ? { ...p, shared: on } : p)) })); }}
          onDelete={async (n) => { const j = await post({ op: 'delete', id: n.id }); if (j.ok) { setData((d) => ({ ...d, notes: d.notes.filter((x) => x.id !== n.id) })); load(); } }} />
      )}
      {sheet?.type === 'week' && <WeekSheet data={data} colorOf={colorOf} onClose={() => setSheet({ type: 'log', filt: '' })} />}
      {sheet?.type === 'add' && (
        <AddSheet kind={sheet.kind} post={post} onClose={() => setSheet(null)}
          onAdded={async (t) => { setSheet(null); await load(); say(`Added ${t.code}.`); }} />
      )}
    </div>
  );
}

function TypeSheet({ sheet, onCancel, onSave }) {
  const [text, setText] = useState('');
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <div className="sheet" onClick={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="pane">
        <h3>{sheet.thread.name}</h3>
        <p className="hint" style={{ margin: '0 0 10px' }}>{sheet.thread.code}. You can also tap the mic key on the keyboard to dictate.</p>
        <textarea ref={ref} value={text} onChange={(e) => setText(e.target.value)} placeholder="What happened?" />
        <div className="row"><button className="btn" onClick={onCancel}>Cancel</button><button className="btn go" onClick={() => onSave(text)}>Next</button></div>
      </div>
    </div>
  );
}

function DateBlock({ note, onDate, onChange }) {
  const opts = note.date_options || [];
  if (note.date_state === 'none' && !note.due_date && !note.dateChange) return null;
  const opt = (s, i) => (
    <button key={s} className={`btn${note.due_date === s ? ' go' : ''}`} onClick={() => onDate(s)}>
      {fDay(s)}<small>{rel(s)}{opts.length > 1 ? (i ? ' · the week after' : ' · this coming one') : ''}</small>
    </button>
  );
  if (note.dateChange) {
    return (
      <div>
        <p className="lbl">Change date</p>
        {opts.length ? <div className="dq">{opts.map(opt)}</div> : null}
        <input type="date" defaultValue={note.due_date || opts[0] || ''} onChange={(e) => e.target.value && onDate(e.target.value)} />
        <div><button className="pill" onClick={() => onDate('')}>No date</button></div>
      </div>
    );
  }
  if (note.date_state === 'ask' && !note.due_date) {
    return (
      <div className="dask">
        <p className="lbl" style={{ margin: '0 0 2px', color: 'var(--acc)' }}>Which one?</p>
        <p>You said “{note.date_heard}”.</p>
        <div className="dq">{opts.map(opt)}</div>
        <button className="pill" style={{ marginTop: 8 }} onClick={() => onDate('')}>No date</button>{' '}
        <button className="pill" style={{ marginTop: 8 }} onClick={onChange}>Other date</button>
      </div>
    );
  }
  return (
    <div>
      <p className="lbl">Date</p>
      <div className="dline">
        {note.due_date ? <><b>{fDay(note.due_date)}</b><span>{rel(note.due_date)}{note.date_heard ? ` · heard “${note.date_heard}”` : ''}</span></> : <span>No date</span>}
        <button className="pill" onClick={onChange}>Change</button>
      </div>
    </div>
  );
}

function TagSheet({ note, color, tags, onToggle, onDate, onChange, onDone }) {
  const text = note.body
    ? note.body
    : note.status === 'sending' ? (note.source === 'voice' ? 'Sending and transcribing…' : 'Sending…')
    : note.status === 'pending' ? `Saved. Waiting for the transcript${note.error ? ` (${note.error})` : ''}; it will fill in on its own.` : '';
  return (
    <div className="sheet full">
      <div className="pane">
        <h3>Tag it</h3>
        <div className="meta"><span className="dot" style={{ background: color }} /><b>{note.t_name}</b>{note.t_code}</div>
        <div className={`quote${note.body ? '' : ' wait'}`}>{text}</div>
        {note.id && <DateBlock note={note} onDate={onDate} onChange={onChange} />}
        <p className="lbl">Tags</p>
        <div className="tags">
          {tags.map((t) => <button key={t.n} className={`tg${note.tags?.includes(t.n) ? ' on' : ''}`} onClick={() => onToggle(t.n)}>{t.n}<small>{t.d}</small></button>)}
        </div>
        <div className="row"><button className="btn go" onClick={onDone}>Done</button></div>
      </div>
    </div>
  );
}

const datePill = (n) => (n.due_date ? <span className="pill v">{fDay(n.due_date)}</span> : n.date_state === 'ask' ? <span className="pill v">Date?</span> : null);

const photosOf = (data, n) => (n.cid ? (data?.photos || []).filter((p) => p.note_cid === n.cid) : []);
function Thumbs({ list }) {
  if (!list.length) return null;
  return <div className="thumbs">{list.map((p) => (
    <a key={p.id} href={`/api/log/photo?id=${p.id}&full=1`} target="_blank" rel="noreferrer"><img src={`/api/log/photo?id=${p.id}`} alt="" loading="lazy" /></a>
  ))}</div>;
}

function LogSheet({ data, filt, colorOf, onFilt, onClose, onWeek, onEdit, onDelete, onShare }) {
  const [sure, setSure] = useState(null);
  const notes = data?.notes || [];
  const fl = [{ n: 'All', v: '' }, ...TABS.map((t) => ({ n: t.n, v: t.k === 'photos' ? 'photos' : 'k:' + t.k })), { n: 'Date?', v: 'ask' }, { n: 'Waiting', v: 'wait' },
    ...(data?.tags || []).map((t) => ({ n: t.n, v: 't:' + t.n }))];
  const list = notes.filter((n) => !filt || (filt.startsWith('k:') && n.kind === filt.slice(2)) || (filt.startsWith('t:') && n.tags?.includes(filt.slice(2)))
    || (filt === 'ask' && n.date_state === 'ask' && !n.due_date) || (filt === 'wait' && n.status !== 'ready') || (filt === 'photos' && n.photo_kind));
  return (
    <div className="sheet full">
      <div className="pane">
        <header><h3>Log</h3><span style={{ display: 'flex', gap: 8 }}><button className="btn sm" onClick={onWeek}>Week report</button><button className="btn sm" onClick={onClose}>Close</button></span></header>
        <div className="chips">{fl.map((f) => <button key={f.v} className={`chip${filt === f.v ? ' on' : ''}`} onClick={() => onFilt(f.v)}>{f.n}</button>)}</div>
        <ul className="feed">
          {list.length ? list.map((n) => (
            <li key={n.id}>
              <div className="meta"><span className="dot" style={{ background: colorOf(n.kind, n.tid) }} /><b>{n.t_name}</b>{n.t_code} · {n.who} · {fWhen(n.at)}
                <button className="x" onClick={() => (sure === n.id ? onDelete(n) : setSure(n.id))}>{sure === n.id ? 'Tap again to delete' : 'Delete'}</button></div>
              {n.photo_kind && <span className="pill v">{photosOf(data, n).length || ''} {PWORD[n.photo_kind]} photo{photosOf(data, n).length === 1 ? '' : 's'}</span>}
              {(n.body || !n.photo_kind) && <p>{n.body || (n.status === 'failed' ? `Transcript failed: ${n.error || ''}. The audio is kept.` : 'Waiting for the transcript…')}</p>}
              <Thumbs list={photosOf(data, n)} />
              {n.kind === 'project' && photosOf(data, n).length > 0 && (() => { const on = photosOf(data, n).every((p) => p.shared); return (
                <button className={`pill${on ? ' v' : ''}`} onClick={() => onShare(n, !on)}>{on ? 'Shown to client · tap to hide' : 'Not shown to client · tap to show'}</button>); })()}
              {datePill(n)}{(n.tags || []).map((g) => <span key={g} className="pill">{g}</span>)}
              <button className="pill" onClick={() => onEdit(n)}>{n.tags?.length ? 'Edit tags' : '+ Tag'}</button>
            </li>
          )) : <li className="empty">Nothing here in the last three weeks.</li>}
        </ul>
      </div>
    </div>
  );
}

function WeekSheet({ data, colorOf, onClose }) {
  const since = Date.now() - 7 * 864e5;
  const W = (data?.notes || []).filter((n) => new Date(n.at).getTime() >= since && n.status === 'ready');
  const groups = [];
  for (const n of [...W].sort((a, b) => new Date(b.at) - new Date(a.at))) {
    const k = `${n.kind}:${n.tid}`;
    let g = groups.find((x) => x.k === k);
    if (!g) groups.push(g = { k, kind: n.kind, tid: n.tid, name: n.t_name, code: n.t_code, notes: [] });
    g.notes.push(n);
  }
  const quiet = (data?.threads || []).filter((t) => t.kind !== 'shop' && !groups.some((g) => g.k === `${t.kind}:${t.id}`));
  const li = (N) => <ul>{N.map((n) => <li key={n.id}>{n.body || (n.photo_kind ? `${PWORD[n.photo_kind]} photos` : '')} <span className="wd">{fWhen(n.at)}{n.due_date ? ` · ${fDay(n.due_date)}` : ''}</span></li>)}</ul>;
  return (
    <div className="sheet full print">
      <div className="pane">
        <header><h3>This week</h3><span style={{ display: 'flex', gap: 8 }}>
          <button className="btn sm" onClick={() => { document.querySelectorAll('.ql details').forEach((d) => { d.open = true; }); window.print(); }}>Print</button>
          <button className="btn sm" onClick={onClose}>Close</button></span></header>
        <p className="hint">Last 7 days, one block per thread: where it left off, dates coming up, to-dos, issues, then every note.</p>
        {groups.length ? groups.map((g) => {
          const N = [...g.notes].sort((a, b) => new Date(a.at) - new Date(b.at));
          const z = N[N.length - 1];
          const dated = N.filter((n) => n.due_date), td = N.filter((n) => n.tags?.includes('To do')), is = N.filter((n) => n.tags?.includes('Issue'));
          return (
            <section className="wk" key={g.k}>
              <div className="meta"><span className="dot" style={{ background: colorOf(g.kind, g.tid) }} /><b>{g.name}</b>{g.code} · {N.length} note{N.length > 1 ? 's' : ''}</div>
              <p className="lbl">Left off</p><p>{z.body || (z.photo_kind ? `${PWORD[z.photo_kind]} photos` : '')} <span className="wd">{z.who} · {fWhen(z.at)}</span></p>
              {dated.length ? <><p className="lbl">Dates</p>{li(dated)}</> : null}
              {td.length ? <><p className="lbl">To do</p>{li(td)}</> : null}
              {is.length ? <><p className="lbl">Issues</p>{li(is)}</> : null}
              {(() => { const P = N.flatMap((n) => photosOf(data, n)); return P.length ? <><p className="lbl">Photos</p><p>{PKINDS.map((k) => { const c = P.filter((p) => p.photo_kind === k.k).length; return c ? `${c} ${k.n.toLowerCase()}` : null; }).filter(Boolean).join(' · ')}</p><Thumbs list={P.slice(0, 8)} /></> : null; })()}
              <details><summary>{N.length > 1 ? `All ${N.length} notes` : 'The note'}</summary>{li(N)}</details>
            </section>
          );
        }) : <p className="empty">Nothing logged in the last 7 days.</p>}
        {quiet.length ? <section className="wk"><p className="lbl" style={{ marginTop: 0 }}>No news this week</p><p>{quiet.map((t) => t.name).join(' · ')}</p></section> : null}
      </div>
    </div>
  );
}

function AddSheet({ kind, post, onClose, onAdded }) {
  const [f, setF] = useState({ name: '', phone: '', what: '', title: '' });
  const [msg, setMsg] = useState('');
  const [dup, setDup] = useState(null);
  const [busy, setBusy] = useState(false);
  const shop = kind === 'shop';
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setDup(null); };
  async function save() {
    setMsg('');
    if (shop && !f.title.trim()) return setMsg('Give it a name.');
    if (!shop && (!f.name.trim() || f.phone.replace(/\D/g, '').length < 7)) return setMsg('A client name and a phone number are both needed.');
    setBusy(true);
    const j = shop ? await post({ op: 'shop', title: f.title }) : await post({ op: 'inquiry', name: f.name, phone: f.phone, what: f.what, force: !!dup });
    setBusy(false);
    if (j.dup) { setDup(j.dup); return; }
    if (j.thread) onAdded(j.thread);
  }
  return (
    <div className="sheet" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pane">
        <h3>{shop ? 'New shop or admin item' : 'New inquiry'}</h3>
        <p className="hint" style={{ margin: '0 0 10px' }}>{shop ? 'The code is assigned for you.' : 'It goes on the Leads board like a phone call, with its own INQ number.'}</p>
        {shop ? <input value={f.title} onChange={set('title')} placeholder="e.g. bandsaw blade, van insurance" style={{ marginBottom: 8 }} autoFocus /> : <>
          <input value={f.name} onChange={set('name')} placeholder="Client name" autoComplete="off" style={{ marginBottom: 8 }} autoFocus />
          <input value={f.phone} onChange={set('phone')} type="tel" placeholder="Phone" style={{ marginBottom: 8 }} />
          <input value={f.what} onChange={set('what')} placeholder="What they want, one line" style={{ marginBottom: 8 }} />
        </>}
        {msg && <p className="err">{msg}</p>}
        {dup && <p className="err">{dup.kind === 'client' ? `${dup.who} is already a client.` : `Already have “${dup.what}” for ${dup.who} (${dup.code}).`} Tap Add again to make a new one anyway.</p>}
        <div className="row"><button className="btn" onClick={onClose}>Cancel</button><button className="btn go" disabled={busy} onClick={save}>{dup ? 'Add anyway' : 'Add'}</button></div>
      </div>
    </div>
  );
}

// Photos tab: the same big job cards as Projects (open projects first, then proposals). Tap a card: it asks
// what kind of photos, then opens the camera sheet. Hold a card: a voice note on that job, as on Projects.
function PhotosTab({ threads, notes, photos, colorOf, live, onDown, onPick }) {
  const last = new Map();
  for (const n of notes || []) { const k = `${n.kind}:${n.tid}`; const t = new Date(n.at).getTime(); if (!last.has(k) || last.get(k) < t) last.set(k, t); }
  const count = new Map();
  const noteOf = new Map((notes || []).map((n) => [n.cid, n]));
  for (const p of photos || []) { const n = noteOf.get(p.note_cid); if (n) { const k = `${n.kind}:${n.tid}`; count.set(k, (count.get(k) || 0) + 1); } }
  const order = (kind) => threads.filter((x) => x.kind === kind).map((x, i) => ({ x, i, l: Math.max(x.last ? new Date(x.last).getTime() : 0, last.get(`${x.kind}:${x.id}`) || 0) }))
    .sort((a, b) => b.l - a.l || a.i - b.i).map((o) => o.x);
  const card = (x) => {
    const n = count.get(`${x.kind}:${x.id}`);
    return (
      <button key={`${x.kind}:${x.id}`} className={`p${live && live.kind === x.kind && live.id === x.id ? ' live' : ''}`} style={{ background: colorOf(x.kind, x.id) }}
        onPointerDown={(e) => onDown(e, x)} onClick={() => onPick(x)} onContextMenu={(e) => e.preventDefault()}>
        {n ? <span className="qn">{n}</span> : null}
        <span className="t">{x.name}</span>
        <span className="cl">{x.client || ''}</span>
        <span className="code">{x.code}</span>
      </button>
    );
  };
  const props = order('inquiry');
  return (
    <div className="list">
      {order('project').map(card)}
      {props.length ? <p className="lbl">Proposals · site photos before the job is signed</p> : null}
      {props.map(card)}
    </div>
  );
}

// The pop-up after tapping a job on the Photos tab: what kind of photos.
function KindSheet({ thread, color, onPick, onCancel }) {
  return (
    <div className="sheet" onClick={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="pane">
        <h3>What kind of photos?</h3>
        <div className="meta" style={{ marginBottom: 12 }}><span className="dot" style={{ background: color }} /><b>{thread.name}</b>{thread.code}</div>
        <div className="kindpick">
          {PKINDS.map((k) => <button key={k.k} className="tg" onClick={() => onPick(k.k)}>{k.n}<small>{k.d}</small></button>)}
        </div>
        <div className="row"><button className="btn" onClick={onCancel}>Cancel</button></div>
      </div>
    </div>
  );
}

function PhotoSheet({ thread, pk, arcade, color, say, onCancel, onSave }) {
  const [files, setFiles] = useState([]);
  const [shared, setShared] = useState(pk === 'progress' && thread.kind === 'project');
  const [text, setText] = useState('');
  const [voice, setVoice] = useState(null);
  const [rec, setRec] = useState(null);       // start time while recording
  const [busy, setBusy] = useState(false);
  const R = useRef({});
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  useEffect(() => () => { R.current.stream?.getTracks().forEach((t) => t.stop()); }, []);
  async function recStart() {
    unlock();
    try {
      const s = R.current.stream?.active ? R.current.stream : (R.current.stream = await navigator.mediaDevices.getUserMedia({ audio: true }));
      const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || '';
      const mr = new MediaRecorder(s, type ? { mimeType: type } : undefined); const chunks = [];
      mr.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
      mr.onstop = async () => {
        const blob = new Blob(chunks, { type: mr.mimeType || 'audio/mp4' }); const ms = Date.now() - R.current.t0;
        if (ms < 700 || !blob.size) { say('Too short. Hold the button while you talk.'); return; }
        setVoice({ buf: await blob.arrayBuffer(), mime: blob.type, ms });
      };
      R.current.t0 = Date.now(); R.current.mr = mr; mr.start(250);
      chirp(true, arcade); setRec(Date.now());
    } catch (e) { say(e?.name === 'NotAllowedError' ? 'The microphone is blocked for this site. Type the note instead.' : 'The microphone could not start. Type the note instead.'); }
  }
  function recStop() {
    const mr = R.current.mr; if (!mr) return;
    R.current.mr = null; setRec(null); chirp(false, arcade);
    try { mr.stop(); } catch {}
  }
  const word = PKINDS.find((k) => k.k === pk)?.n || 'Photos';
  return (
    <div className="sheet full">
      <div className="pane">
        <header><h3>{word} photos</h3><button className="btn sm" onClick={onCancel}>Cancel</button></header>
        <div className="meta"><span className="dot" style={{ background: color }} /><b>{thread.name}</b>{thread.code}</div>
        <label className="btn go pick">
          {files.length ? 'Add more photos' : 'Take or pick photos'}
          <input type="file" accept="image/*" multiple hidden onChange={(e) => { setFiles([...files, ...Array.from(e.target.files || [])]); e.target.value = ''; }} />
        </label>
        {files.length > 0 && <div className="pgrid">{urls.map((u, i) => (
          <div key={u} className="pcell"><img src={u} alt="" /><button aria-label="Remove" onClick={() => setFiles(files.filter((_, j) => j !== i))}>×</button></div>
        ))}</div>}
        <p className="lbl">Note</p>
        {voice ? (
          <div className="dline"><b>Voice note {fmt(voice.ms)}</b><span>turned into text after saving</span><button className="pill" onClick={() => setVoice(null)}>Remove</button></div>
        ) : (
          <>
            <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="What are we looking at? (optional)" style={{ minHeight: 90 }} />
            <button className={`btn talk${rec ? ' live' : ''}`} onPointerDown={recStart} onPointerUp={recStop} onPointerCancel={recStop} onPointerLeave={() => rec && recStop()}
              onContextMenu={(e) => e.preventDefault()}>{rec ? 'Recording… let go to stop' : 'Or hold here and talk'}</button>
          </>
        )}
        {thread.kind === 'project' && files.length > 0 && (
          <label className="share"><input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
            <span><b>Show to client</b><small>On their portal page, photos and dates only. Your note stays in the shop.</small></span></label>
        )}
        <div className="row">
          <button className="btn go" disabled={busy || (!files.length && !text.trim() && !voice)} onClick={async () => { setBusy(true); await onSave({ files, text: text.trim(), voice, shared }); }}>
            {busy ? 'Preparing…' : `Save${files.length ? ` ${files.length} photo${files.length === 1 ? '' : 's'}` : ''}`}
          </button>
        </div>
      </div>
    </div>
  );
}
