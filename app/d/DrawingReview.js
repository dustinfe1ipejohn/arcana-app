'use client';
import { useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import SheetView from './SheetView.js';

// The client's shop drawing review (design canvas "Shop drawing review"): review action for the whole set,
// the sheets with numbered markers, comments per sheet, and an upload for their own marked-up set.
const ZOOMS = [100, 150, 200, 300];

export default function DrawingReview({ token, r, actions }) {
  const router = useRouter();
  const sheet = useRef(null);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(100);
  const [comments, setComments] = useState(r.comments || []);
  const [markups, setMarkups] = useState(r.markups || []);
  const [marking, setMarking] = useState(false);
  const [pending, setPending] = useState(null);
  const [pdraft, setPdraft] = useState('');
  const [draft, setDraft] = useState('');
  const [hl, setHl] = useState(null);
  const [action, setAction] = useState('');
  const [name, setName] = useState('');
  const [firm, setFirm] = useState('');
  const [done, setDone] = useState(r.status !== 'open' ? { status: r.status, name: r.reviewerName, firm: r.reviewerFirm, at: r.reviewedAt, next: actions[r.status]?.next } : null);
  const [busy, setBusy] = useState(false);
  const [upNote, setUpNote] = useState('');
  const [err, setErr] = useState('');
  const open = !done;
  const src = `/api/m?token=${token}`;

  async function post(body) {
    setBusy(true); setErr('');
    try {
      const res = await fetch('/api/m', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, ...body }) });
      const j = await res.json().catch(() => ({ ok: false, error: 'No connection. Check your internet and try again.' }));
      if (!j.ok) { setErr(j.error); return null; }
      return j;
    } catch { setErr('No connection. Check your internet and try again.'); return null; } finally { setBusy(false); }
  }
  const nextN = comments.reduce((m, c) => Math.max(m, c.n), 0) + 1;
  const pins = useMemo(() => comments.filter((c) => c.pin && (c.page || 1) === page).map((c) => ({ n: c.n, text: c.text, ...c.pin })), [comments, page]);
  const here = comments.filter((c) => (c.page || 1) === page);
  const other = comments.length - here.length;

  const savePin = async () => {
    const t = pdraft.trim(); if (!t || !pending) return;
    const j = await post({ op: 'comment', text: t, by: name, mark: { page, x: pending.x, y: pending.y } });
    if (j) { setComments(j.comments); setPending(null); setPdraft(''); setMarking(false); setHl(nextN); }
  };
  const addNote = async () => {
    const t = draft.trim(); if (!t) return;
    const j = await post({ op: 'comment', text: t, by: name, mark: { page } });
    if (j) { setComments(j.comments); setDraft(''); }
  };
  const remove = async (n) => { const j = await post({ op: 'remove', n }); if (j) setComments(j.comments); };
  const upload = async (e) => {
    const files = [...(e.target.files || [])]; e.target.value = '';
    if (!files.length) return;
    const j = await post({ op: 'markup', names: files.map((f) => f.name) });
    if (!j) return;
    setBusy(true); setUpNote(`Uploading ${files.length} file${files.length === 1 ? '' : 's'}…`);
    try {
      for (let i = 0; i < files.length; i++) {
        const up = await fetch(j.links[i], { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: files[i] });
        if (!up.ok) throw new Error('upload');
      }
    } catch { setBusy(false); setUpNote(''); setErr('The upload did not finish. Try again, or email the file to info@arcana.work.'); return; }
    setBusy(false); setUpNote('');
    const k = await post({ op: 'markupDone', names: j.names });
    if (k) setMarkups(k.markups);
  };
  const dropMarkup = async (n) => { const j = await post({ op: 'markupRemove', name: n }); if (j) setMarkups(j.markups); };

  const needsNotes = action === 'mcn' || action === 'rr';
  const hasNotes = comments.length > 0 || markups.length > 0;
  const ready = !!action && !!name.trim() && (!needsNotes || hasNotes);
  let hint = 'Choose a review action and enter your name.', hintColor = 'var(--mute2)';
  if (action && needsNotes && !hasNotes) { hint = 'Add a comment or upload your marked-up set so we know what to change.'; hintColor = '#F0B93A'; }
  else if (action && !name.trim()) hint = 'Enter your name to sign the review.';
  else if (ready) { hint = 'Ready to submit. ARCANA is notified right away.'; hintColor = 'var(--ok)'; }
  const submit = async () => {
    if (!ready || busy) return;
    const j = await post({ op: 'submit', action, name, firm });
    if (j) { setDone({ status: action, name: name.trim(), firm: firm.trim(), at: new Date().toISOString(), next: j.next }); router.refresh(); }
  };
  const day = (d) => new Date(d).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'numeric', day: 'numeric', year: '2-digit' });
  const stampCol = done?.status === 'rr' ? '#F08A72' : 'var(--ok)';
  const go = (p) => { setPage(Math.max(1, Math.min(pages, p))); setPending(null); setHl(null); };
  const show = (c) => { if ((c.page || 1) !== page) setPage(c.page || 1); setHl(c.n); };

  return (
    <>
      <div className="noprint ds-files">
        <a className="pbtn" href={src} target="_blank" rel="noopener">Download PDF</a>
        {open && (
          <label className="pbtn" style={{ cursor: busy ? 'default' : 'pointer' }}>
            Upload markups
            <input type="file" accept=".pdf,image/*" multiple onChange={upload} disabled={busy} style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} />
          </label>
        )}
        <span style={{ fontSize: 12.5, color: 'var(--mute2)' }}>{upNote || 'Prefer paper? Download, print and mark it up, then upload a scan or photo of the marked-up sheets.'}</span>
      </div>

      <section className="pnl noprint" aria-label="Review this set">
        {open ? (
          <>
            <div className="ph"><h2 style={{ fontSize: 20 }}>Review action for the whole set</h2><span style={{ fontSize: 12, color: 'var(--mute2)' }}>Comments go on each sheet below</span></div>
            <div className="mr-acts">
              {Object.entries(actions).map(([k, a]) => (
                <button key={k} type="button" className={`mr-opt${action === k ? ' on' : ''}`} aria-pressed={action === k} onClick={() => setAction(k)}>
                  <span className="mr-radio" />
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 3 }}><b>{a.label}</b><span>{a.desc}</span></span>
                </button>
              ))}
            </div>
            <div className="mr-sign">
              <div style={{ flex: '1 1 220px' }}><label className="lbl2" htmlFor="rv-name">Reviewed by</label><input id="rv-name" className="fi2" autoComplete="name" placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} /></div>
              <div style={{ flex: '1 1 300px' }}><label className="lbl2" htmlFor="rv-firm">Firm and title</label><input id="rv-firm" className="fi2" autoComplete="organization-title" placeholder="e.g. Kessler Architects, Project architect" value={firm} onChange={(e) => setFirm(e.target.value)} /></div>
              <button type="button" className={`pbtn${ready && !busy ? ' solid' : ''}`} style={{ minHeight: 44, padding: '0 28px', opacity: ready ? 1 : 0.55 }} disabled={!ready || busy} onClick={submit}>Submit review</button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '6px 16px', fontSize: 12 }}>
              <span style={{ color: hintColor, fontSize: 13 }}>{hint}</span>
              <span style={{ color: 'var(--mute2)' }}>Review is for general conformance with the design intent. It does not relieve ARCANA of responsibility for dimensions, quantities and fabrication methods.</span>
            </div>
          </>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '16px 28px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start', padding: '14px 16px', border: `3px double ${stampCol}`, color: stampCol, transform: 'rotate(-1.5deg)' }}>
              <span style={{ fontSize: 11, letterSpacing: '.2em' }}>ARCANA · {r.code} · Shop drawings V{r.version}</span>
              <span style={{ fontSize: 22, fontWeight: 500, letterSpacing: '.08em', textTransform: 'uppercase' }}>{actions[done.status]?.label}</span>
              <span style={{ fontSize: 12, letterSpacing: '.06em' }}>{[done.name, done.firm].filter(Boolean).join(' · ')} · {day(done.at)}</span>
            </div>
            <div style={{ flex: '1 1 320px', fontSize: 15, lineHeight: 1.6 }}>{done.next}</div>
            <button type="button" className="pbtn" onClick={() => window.print()}>Print this review</button>
          </div>
        )}
        {err && <div className="pmsg err" role="alert" style={{ margin: 0 }}>{err}</div>}
      </section>

      <div className="ds-sheet">
        <SheetView ref={sheet} src={src} page={page} zoom={zoom} onPages={setPages} marking={marking && open}
          onPlace={(p) => { setPending({ ...p, n: nextN }); setPdraft(''); }} pins={pins} pending={pending} hl={hl} onPin={setHl} />
        {pending && (
          <div className="noprint ds-pend">
            <textarea className="fi2" style={{ minHeight: 70, fontSize: 14 }} aria-label={`Comment for marker ${pending.n}`} placeholder="What should change here?" value={pdraft} onChange={(e) => setPdraft(e.target.value)} autoFocus />
            <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
              <button type="button" className={`pbtn${pdraft.trim() && !busy ? ' solid' : ''}`} style={{ flex: 1, minHeight: 38 }} disabled={!pdraft.trim() || busy} onClick={savePin}>Add comment {pending.n}</button>
              <button type="button" className="pbtn" style={{ minHeight: 38 }} onClick={() => { setPending(null); setMarking(false); }}>Cancel</button>
            </div>
          </div>
        )}
      </div>
      <div className="noprint ds-nav">
        <button type="button" className="pbtn" onClick={() => go(page - 1)} disabled={page <= 1}>‹ Previous sheet</button>
        <span style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
          {open && (
            <button type="button" className={`pbtn${marking ? ' solid' : ''}`} aria-pressed={marking} onClick={() => { setMarking(!marking); setPending(null); }}>
              {marking ? 'Click the spot on the sheet…' : 'Point to something'}
            </button>
          )}
          <span style={{ fontSize: 13, color: 'var(--mute2)' }}>Sheet {page} of {pages}</span>
          <span style={{ display: 'inline-flex', gap: 4 }}>{ZOOMS.map((z) => <button key={z} type="button" className={`vbd${zoom === z ? ' on' : ''}`} onClick={() => setZoom(z)}>{z === 100 ? 'Fit' : `${z}%`}</button>)}</span>
        </span>
        <button type="button" className="pbtn" onClick={() => go(page + 1)} disabled={page >= pages}>Next sheet ›</button>
      </div>

      <aside className="pnl" aria-label="Comments on this sheet">
        <div className="ph"><h2 style={{ fontSize: 20 }}>Comments on sheet {page}</h2><span style={{ fontSize: 12, color: 'var(--mute2)' }}>{other ? `${other} more on other sheets` : 'Markers stay on the spot you clicked'}</span></div>
        {markups.map((m) => (
          <div key={m.name} className="ds-mk">
            <span style={{ flex: 1 }}>Marked-up set · {m.name}</span>
            {open && <button type="button" className="noprint mr-x" onClick={() => dropMarkup(m.name)} aria-label={`Remove ${m.name} from this review`} disabled={busy}>×</button>}
          </div>
        ))}
        {here.map((c) => (
          <div key={c.n} className="mr-c">
            {c.pin ? <button type="button" className={`ds-pin${hl === c.n ? ' on' : ''}`} onClick={() => show(c)} aria-label={`Show marker ${c.n} on the sheet`}>{c.n}</button> : <span className="ds-pin plain">{c.n}</span>}
            <span style={{ flex: 1 }}>{c.text}{c.by ? <span style={{ color: 'var(--mute2)', fontSize: 12 }}> · {c.by}</span> : null}</span>
            {open && <button type="button" className="noprint mr-x" onClick={() => remove(c.n)} aria-label={`Remove comment ${c.n}`} disabled={busy}>×</button>}
          </div>
        ))}
        {!here.length && <div style={{ fontSize: 14, color: 'var(--mute2)' }}>No comments on this sheet yet. Use Point to something to mark a spot, or type a general note.</div>}
        {open && (
          <div className="noprint" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <textarea className="fi2" style={{ flex: '1 1 360px', minHeight: 60, resize: 'vertical' }} aria-label={`General comment on sheet ${page}`} placeholder={`A general note on sheet ${page}`} value={draft} onChange={(e) => setDraft(e.target.value)} />
            <button type="button" className={`pbtn${draft.trim() && !busy ? ' solid' : ''}`} style={{ minHeight: 44 }} disabled={!draft.trim() || busy} onClick={addNote}>Add comment</button>
          </div>
        )}
      </aside>
    </>
  );
}
