'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import ModelStage from './ModelStage.js';

// The client's model review page (design canvas "3 · 3D model review"): review action at the top,
// the model, then comments that each remember the view they were written on.
const VIEWS = [['3d', '3D'], ['front', 'Front'], ['side', 'Side'], ['top', 'Top']];
const VNAME = { '3d': '3D view', front: 'Front view', side: 'Side view', top: 'Top view', free: 'Custom view' };

export default function ModelReview({ token, r, actions }) {
  const stage = useRef(null);
  const router = useRouter();
  const [view, setView] = useState('3d');
  const [comments, setComments] = useState(r.comments || []);
  const [draft, setDraft] = useState('');
  const [action, setAction] = useState('');
  const [name, setName] = useState('');
  const [firm, setFirm] = useState('');
  const [done, setDone] = useState(r.status !== 'open' ? { status: r.status, name: r.reviewerName, firm: r.reviewerFirm, at: r.reviewedAt, next: actions[r.status]?.next } : null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const open = !done;

  async function post(body) {
    setBusy(true); setErr('');
    try {
      const res = await fetch('/api/m', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, ...body }) });
      const j = await res.json().catch(() => ({ ok: false, error: 'No connection. Check your internet and try again.' }));
      if (!j.ok) { setErr(j.error); return null; }
      return j;
    } catch { setErr('No connection. Check your internet and try again.'); return null; }
    finally { setBusy(false); }
  }
  const addNote = async () => {
    const t = draft.trim(); if (!t || busy) return;
    const j = await post({ op: 'comment', text: t, view: stage.current?.view(), by: name });
    if (j) { setComments(j.comments); setDraft(''); }
  };
  const remove = async (n) => { const j = await post({ op: 'remove', n }); if (j) setComments(j.comments); };
  const needsNotes = action === 'mcn' || action === 'rr';
  const ready = !!action && !!name.trim() && (!needsNotes || comments.length > 0);
  let hint = 'Choose a review action and enter your name.', hintColor = 'var(--mute2)';
  if (action && needsNotes && !comments.length) { hint = 'Add at least one comment below so we know what to change.'; hintColor = '#F0B93A'; }
  else if (action && !name.trim()) hint = 'Enter your name to sign the review.';
  else if (ready) { hint = 'Ready to submit. ARCANA is notified right away.'; hintColor = 'var(--ok)'; }
  const submit = async () => {
    if (!ready || busy) return;
    const j = await post({ op: 'submit', action, name, firm });
    if (j) { setDone({ status: action, name: name.trim(), firm: firm.trim(), at: new Date().toISOString(), next: j.next }); router.refresh(); }
  };
  const day = (d) => new Date(d).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'numeric', day: 'numeric', year: '2-digit' });
  const stampCol = done?.status === 'rr' ? '#F08A72' : 'var(--ok)';

  return (
    <>
      <section className="pnl noprint" aria-label="Review this model">
        {open ? (
          <>
            <div className="ph"><h2 style={{ fontSize: 20 }}>Review action for this model</h2><span style={{ fontSize: 12, color: 'var(--mute2)' }}>Comments go below the model</span></div>
            <div className="mr-acts">
              {Object.entries(actions).map(([k, a]) => (
                <button key={k} type="button" className={`mr-opt${action === k ? ' on' : ''}`} aria-pressed={action === k} onClick={() => setAction(k)}>
                  <span className="mr-radio" />
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 3 }}><b>{a.label}</b><span>{a.desc}</span></span>
                </button>
              ))}
            </div>
            <div className="mr-sign">
              <div style={{ flex: '1 1 220px' }}><label className="lbl2" htmlFor="mv-name">Reviewed by</label><input id="mv-name" className="fi2" autoComplete="name" placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} /></div>
              <div style={{ flex: '1 1 300px' }}><label className="lbl2" htmlFor="mv-firm">Firm and title</label><input id="mv-firm" className="fi2" autoComplete="organization-title" placeholder="e.g. Kessler Architects, Project architect" value={firm} onChange={(e) => setFirm(e.target.value)} /></div>
              <button type="button" className={`pbtn${ready && !busy ? ' solid' : ''}`} style={{ minHeight: 44, padding: '0 28px', opacity: ready ? 1 : 0.55 }} disabled={!ready || busy} onClick={submit}>Submit review</button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '6px 16px', fontSize: 12 }}>
              <span style={{ color: hintColor, fontSize: 13 }}>{hint}</span>
              <span style={{ color: 'var(--mute2)' }}>This model shows design intent. Final dimensions and connections are confirmed in the shop drawings.</span>
            </div>
          </>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '16px 28px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start', padding: '14px 16px', border: `3px double ${stampCol}`, color: stampCol, transform: 'rotate(-1.5deg)' }}>
              <span style={{ fontSize: 11, letterSpacing: '.2em' }}>ARCANA · {r.code} · Design model V{r.version}</span>
              <span style={{ fontSize: 22, fontWeight: 500, letterSpacing: '.08em', textTransform: 'uppercase' }}>{actions[done.status]?.label}</span>
              <span style={{ fontSize: 12, letterSpacing: '.06em' }}>{[done.name, done.firm].filter(Boolean).join(' · ')} · {day(done.at)}</span>
            </div>
            <div style={{ flex: '1 1 320px', fontSize: 15, lineHeight: 1.6 }}>{done.next}</div>
            <button type="button" className="pbtn" onClick={() => window.print()}>Print this review</button>
          </div>
        )}
        {err && <div className="pmsg err" role="alert" style={{ margin: 0 }}>{err}</div>}
      </section>

      <div className="mr-sheet">
        <ModelStage ref={stage} src={`/api/m?token=${token}`} onView={setView} />
        <div className="noprint mr-tl">
          {VIEWS.map(([k, l]) => <button key={k} type="button" className={`vb${view === k ? ' on' : ''}`} onClick={() => { stage.current?.preset(k); setView(k); }}>{l}</button>)}
        </div>
        <div className="noprint mr-tr">
          <button type="button" className="vb" aria-label="Zoom in" onClick={() => stage.current?.zoom(0.8)}>+</button>
          <button type="button" className="vb" aria-label="Zoom out" onClick={() => stage.current?.zoom(1.25)}>−</button>
          <button type="button" className="vb" aria-label="Rotate left" onClick={() => { stage.current?.rotate(-15); setView('free'); }}>⟲</button>
          <button type="button" className="vb" aria-label="Rotate right" onClick={() => { stage.current?.rotate(15); setView('free'); }}>⟳</button>
        </div>
        <div className="noprint mr-bl">Drag to orbit · scroll or pinch to zoom · right-drag to pan · {VNAME[view]}</div>
      </div>

      <aside className="pnl" aria-label="Comments on this model">
        <div className="ph"><h2 style={{ fontSize: 20 }}>Comments</h2><span style={{ fontSize: 12, color: 'var(--mute2)' }}>Each comment saves the view you were looking at. Click &quot;View&quot; to jump back to it.</span></div>
        {comments.map((c) => (
          <div key={c.n} className="mr-c">
            <button type="button" className="vb noprint" style={{ flex: 'none', minHeight: 30, fontSize: 11 }} onClick={() => { stage.current?.go(c.view); setView('free'); }} aria-label={`Show the view saved with comment ${c.n}`}>View {c.n}</button>
            <span className="printonly" style={{ flex: 'none' }}>{c.n}.</span>
            <span style={{ flex: 1 }}>{c.text}{c.by ? <span style={{ color: 'var(--mute2)', fontSize: 12 }}> · {c.by}</span> : null}</span>
            {open && <button type="button" className="noprint mr-x" onClick={() => remove(c.n)} aria-label={`Remove comment ${c.n}`} disabled={busy}>×</button>}
          </div>
        ))}
        {!comments.length && <div style={{ fontSize: 14, color: 'var(--mute2)' }}>No comments yet.</div>}
        {open && (
          <div className="noprint" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <textarea className="fi2" style={{ flex: '1 1 360px', minHeight: 60, resize: 'vertical' }} aria-label="Comment on the model" placeholder="Turn the model to what you mean, then describe it, e.g. 'the front edge feels thick from the street'" value={draft} onChange={(e) => setDraft(e.target.value)} />
            <button type="button" className={`pbtn${draft.trim() && !busy ? ' solid' : ''}`} style={{ minHeight: 44 }} disabled={!draft.trim() || busy} onClick={addNote}>Add comment with this view</button>
          </div>
        )}
      </aside>
    </>
  );
}
