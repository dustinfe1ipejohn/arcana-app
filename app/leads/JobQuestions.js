'use client';
import { useEffect, useRef, useState } from 'react';
import { CHECKS, normalizeChecks } from '../../lib/proposalModel.js';
import QuestionGrid from './QuestionGrid.js';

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
  const shown = CHECKS.filter((c) => !c.show || c.show(k));
  const asked = shown.filter((c) => !c.optional);
  const answered = asked.filter((c) => k[c.key]).length;
  return (
    <section className="box pg-qbox jq" aria-label="Job questions">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <button type="button" className="jq-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
          <span aria-hidden="true">{open ? '▾' : '▸'}</span> <h2 style={{ fontSize: 16, display: 'inline' }}>Job questions</h2>
        </button>
        <span className="sub" style={{ fontSize: 12 }}>{answered} of {asked.length} required{state ? ` · ${state}` : ''}</span>
      </div>
      {open && (
        <>
          <QuestionGrid k={k} onChange={setK} disabled={locked} />
          {locked && <div className="sub" style={{ fontSize: 12 }}>The proposal is signed, so these can no longer change.</div>}
        </>
      )}
    </section>
  );
}
