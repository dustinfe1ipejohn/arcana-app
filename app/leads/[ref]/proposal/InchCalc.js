'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { parseFtIn, fmtInches, wholeInches } from '../../../../lib/feetInches.js';

// Conversion calculator beside the drawings: feet and inches per line → whole inches for the proposal.
// Each line shows (and copies) its own whole inches, for the separate W / D / H fields; the total adds the lines up.
// Pasting a full dimension (12'-6 1/2") into the feet box splits it into feet and inches.
const blank = () => ({ ft: '', inch: '', neg: false });

function lineValue(r) {
  const ft = r.ft.trim(), inch = r.inch.trim();
  if (!ft && !inch) return { empty: true };
  const f = ft ? parseFtIn(`${ft.replace(/['′’]\s*$/, '')}'`) : 0;
  const i = inch ? parseFtIn(inch.replace(/["″”]\s*$/, '')) : 0;
  if (f == null || i == null || f < 0 || i < 0) return { bad: true };
  return { v: (r.neg ? -1 : 1) * (f + i) };
}

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); } catch {
    const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove();
  }
}

export default function InchCalc({ onClose }) {
  const [rows, setRows] = useState([blank(), blank(), blank()]);
  const [copied, setCopied] = useState(null);
  const refs = useRef([]);

  useEffect(() => {
    refs.current[0]?.focus();
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  const vals = rows.map(lineValue);
  const used = vals.filter((x) => !x.empty);
  const bad = used.some((x) => x.bad);
  const total = used.reduce((a, x) => a + (x.v || 0), 0);
  const totalOut = used.length && !bad ? `${wholeInches(total)}"` : '';

  const setRow = (i, ch) => { setCopied(null); setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...ch } : r))); };
  const focusNext = (i) => {
    if (i === rows.length - 1) { setRows((rs) => [...rs, blank()]); setTimeout(() => refs.current[(i + 1) * 2]?.focus(), 0); } else refs.current[(i + 1) * 2]?.focus();
  };
  // Paste or type a whole dimension in the feet box (anything with " or a space after the feet): split it.
  const onFeet = (i, raw) => {
    const m = raw.match(/^\s*(\d+(?:\.\d+)?)\s*(?:'|′|’|ft)\s*-?\s*(.+)$/i);
    if (m && m[2].trim()) { setRow(i, { ft: m[1], inch: m[2].replace(/["″”]|in(ches)?\.?/gi, '').trim() }); setTimeout(() => refs.current[i * 2 + 1]?.focus(), 0); return; }
    if (/^\s*\d+(?:\s+\d+\/\d+|\.\d+)?\s*(?:"|″|in)\s*$/i.test(raw)) { setRow(i, { ft: '', inch: raw.replace(/["″]|in/gi, '').trim() }); setTimeout(() => refs.current[i * 2 + 1]?.focus(), 0); return; }
    setRow(i, { ft: raw });
  };
  const copy = async (key, text) => { if (!text) return; await copyText(text); setCopied(key); };

  return createPortal(
    <div className="ic-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="ic-box" role="dialog" aria-modal="true" aria-label="Conversion calculator">
        <div className="ic-head">
          <b>Conversion calculator</b>
          <button type="button" className="ic-x" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="sub" style={{ fontSize: 12.5 }}>Feet and inches to whole inches. Fractions are fine (6 1/2). Halves round up.</div>
        <div className="ic-rows">
          <div className="ic-row ic-hd"><span /><span>Feet</span><span>Inches</span><span>Inches</span><span /></div>
          {rows.map((r, i) => {
            const x = vals[i];
            const out = x.v != null ? `${wholeInches(x.v)}"` : '';
            return (
              <div key={i} className={`ic-row${x.bad ? ' bad' : ''}`}>
                <button type="button" className={`ic-sign${r.neg ? ' neg' : ''}`} onClick={() => setRow(i, { neg: !r.neg })} aria-label={r.neg ? 'Subtracting: tap to add' : 'Adding: tap to subtract'} title={r.neg ? 'Subtract this line' : 'Add this line'}>{r.neg ? '−' : '+'}</button>
                <label className="ic-f"><input ref={(el) => { refs.current[i * 2] = el; }} className="fi" value={r.ft} inputMode="decimal" placeholder="0" aria-label={`Line ${i + 1} feet`} onChange={(e) => onFeet(i, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); refs.current[i * 2 + 1]?.focus(); } }} /><span>′</span></label>
                <label className="ic-f"><input ref={(el) => { refs.current[i * 2 + 1] = el; }} className="fi" value={r.inch} inputMode="text" placeholder="0" aria-label={`Line ${i + 1} inches`} onChange={(e) => setRow(i, { inch: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); focusNext(i); } }} /><span>″</span></label>
                <span className="ic-val" title={x.v != null && wholeInches(x.v) !== x.v ? `exactly ${fmtInches(x.v)}` : ''}>{x.bad ? "can't read" : out || ''}</span>
                {out ? <button type="button" className="ic-cp" onClick={() => copy(i, String(Math.abs(wholeInches(x.v))))}>{copied === i ? '✓' : 'Copy'}</button>
                  : rows.length > 1 ? <button type="button" className="ic-del" aria-label={`Remove line ${i + 1}`} onClick={() => setRows((rs) => rs.filter((_, k) => k !== i))}>×</button> : <span />}
              </div>
            );
          })}
          <button type="button" className="ic-add" onClick={() => { setRows((rs) => [...rs, blank()]); setTimeout(() => refs.current[rows.length * 2]?.focus(), 0); }}>+ Line</button>
        </div>
        <div className="ic-out">
          <div>
            <div className="sub" style={{ fontSize: 12 }}>Total of the lines</div>
            <div className="ic-total">{totalOut || '—'}</div>
            <div className="sub" style={{ fontSize: 12 }}>{bad ? 'Fix the line marked red.' : used.length && wholeInches(total) !== total ? `exactly ${fmtInches(total)}` : ''}</div>
          </div>
          <button type="button" className="btn solid" onClick={() => copy('t', String(wholeInches(total)))} disabled={!totalOut}>{copied === 't' ? 'Copied ✓' : 'Copy total'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
