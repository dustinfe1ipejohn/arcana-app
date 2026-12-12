'use client';
import { useEffect, useRef, useState } from 'react';
import { CHECKS, FINISHES, SECTIONS, normalizeChecks } from '../../lib/proposalModel.js';

// The job questions on the inquiry ticket: settle them while it's in discussion.
// They are the proposal's own answers, so the builder opens with them filled in (and vice versa).
export default function JobQuestions({ refId, initial, locked }) {
  const [k, setK] = useState(() => normalizeChecks(initial || {}));
  const [state, setState] = useState('');
  const [open, setOpen] = useState(true);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return undefined; }
    setState('Saving…');
    const t = setTimeout(async () => {
      const res = await fetch('/api/proposals', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: refId, op: 'checks', checks: k }) })
        .then((r) => r.json()).catch(() => ({ ok: false, error: 'No connection. Try again.' }));
      setState(res.ok ? 'Saved' : res.error);
    }, 600);
    return () => clearTimeout(t);
  }, [k, refId]);
  const pick = (key, val) => setK((x) => ({ ...x, [key]: x[key] === val ? '' : val }));
  const shown = CHECKS.filter((c) => !c.show || c.show(k));
  const answered = shown.filter((c) => k[c.key]).length;
  return (
    <section className="box pg-qbox jq" aria-label="Job questions">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <button type="button" className="jq-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
          <span aria-hidden="true">{open ? '▾' : '▸'}</span> <h2 style={{ fontSize: 16, display: 'inline' }}>Job questions</h2>
        </button>
        <span className="sub" style={{ fontSize: 12 }}>{answered} of {shown.length} answered{state ? ` · ${state}` : ''}</span>
      </div>
      {open && (
        <>
          <div className="sub" style={{ fontSize: 12 }}>Settle these in discussion. They carry into the proposal.</div>
          <div className="pg-qcols" style={locked ? { pointerEvents: 'none', opacity: 0.6 } : undefined}>
            {SECTIONS.map(([key, title]) => {
              const rows = shown.filter((c) => c.sec === key);
              if (!rows.length) return null;
              return (
                <div key={key} className="pg-qsec">
                  <div style={{ paddingBottom: 2 }}><h3 className="sec-h">{title}</h3></div>
                  {rows.map((c) => (
                    <div key={c.key} className={`qrow${c.parent ? ' qsub' : ''}`}>
                      <span style={{ fontSize: 14, fontWeight: 400 }}>{c.parent && <span className="qfrom">{k[c.parent]} → </span>}{c.label}</span>
                      <div className="pg-row" style={{ gap: 6 }}>
                        {c.opts.map((o) => <button key={o[0]} type="button" className={`gopt${k[c.key] === o[0] ? ' on' : ''}`} onClick={() => pick(c.key, o[0])}>{o[0]}</button>)}
                      </div>
                      {c.key === 'samples' && k.samples === 'Standard finish' && (
                        <select className="fi tight pg-stdfin" aria-label="ARCANA standard finish" value={k.stdFinish || ''} onChange={(e) => setK((x) => ({ ...x, stdFinish: e.target.value }))}>
                          <option value="">Choose the standard finish…</option>
                          {Object.entries(FINISHES).map(([g, list]) => <optgroup key={g} label={g}>{list.map((f) => <option key={f} value={f}>{f}</option>)}</optgroup>)}
                        </select>
                      )}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
          {locked && <div className="sub" style={{ fontSize: 12 }}>The proposal is signed, so these can no longer change.</div>}
        </>
      )}
    </section>
  );
}
