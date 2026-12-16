'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { parseFtIn, fmtInches, wholeInches } from '../../../../lib/feetInches.js';

// Pop-up calculator beside the drawings: type dimensions the way architects write them (12'-6 1/2") and get
// whole inches for the proposal. "Add up" totals the lines; "W × D × H" converts each line on its own.
export default function InchCalc({ onClose }) {
  const [mode, setMode] = useState('sum');
  const [rows, setRows] = useState(['', '', '']);
  const [copied, setCopied] = useState(false);
  const refs = useRef([]);

  useEffect(() => {
    refs.current[0]?.focus();
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  const vals = rows.map(parseFtIn);
  const filled = rows.map((r, i) => ({ r, v: vals[i] })).filter((x) => x.r.trim());
  const bad = filled.some((x) => x.v == null);
  const total = filled.reduce((a, x) => a + (x.v || 0), 0);
  const out = mode === 'sum'
    ? (filled.length && !bad ? `${wholeInches(total)}"` : '')
    : (filled.length && !bad ? filled.map((x) => `${wholeInches(x.v)}"`).join(' x ') : '');
  const exact = mode === 'sum' && filled.length && !bad && wholeInches(total) !== total ? `exactly ${fmtInches(total)}` : '';

  const setRow = (i, v) => { setCopied(false); setRows((rs) => rs.map((r, k) => (k === i ? v : r))); };
  const onKey = (i, e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (i === rows.length - 1) { setRows((rs) => [...rs, '']); setTimeout(() => refs.current[i + 1]?.focus(), 0); } else refs.current[i + 1]?.focus();
  };
  const copy = async () => {
    if (!out) return;
    try { await navigator.clipboard.writeText(out); } catch {
      const t = document.createElement('textarea'); t.value = out; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove();
    }
    setCopied(true);
  };

  return createPortal(
    <div className="ic-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="ic-box" role="dialog" aria-modal="true" aria-label="Feet and inches to inches">
        <div className="ic-head">
          <b>Ft-in → inches</b>
          <button type="button" className="ic-x" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="ic-mode" role="radiogroup" aria-label="What to do with the lines">
          {[['sum', 'Add up'], ['list', 'W × D × H']].map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={mode === k} className={mode === k ? 'on' : ''} onClick={() => { setMode(k); setCopied(false); }}>{l}</button>
          ))}
        </div>
        <div className="ic-rows">
          {rows.map((r, i) => (
            <div key={i} className={`ic-row${r.trim() && vals[i] == null ? ' bad' : ''}`}>
              <input ref={(el) => { refs.current[i] = el; }} className="fi" value={r} placeholder={i === 0 ? `12'-6 1/2"` : i === 1 ? `3' 4"` : `-2"`}
                onChange={(e) => setRow(i, e.target.value)} onKeyDown={(e) => onKey(i, e)} aria-label={`Dimension ${i + 1}`} inputMode="text" autoComplete="off" />
              <span className="ic-val">{!r.trim() ? '' : vals[i] == null ? "can't read" : fmtInches(vals[i])}</span>
              {rows.length > 1 && <button type="button" className="ic-del" aria-label={`Remove line ${i + 1}`} onClick={() => setRows((rs) => rs.filter((_, k) => k !== i))}>×</button>}
            </div>
          ))}
          <button type="button" className="ic-add" onClick={() => { setRows((rs) => [...rs, '']); setTimeout(() => refs.current[rows.length]?.focus(), 0); }}>+ Line</button>
        </div>
        <div className="sub">Start a line with − to subtract. Enter goes to the next line. Halves round up.</div>
        <div className="ic-out">
          <div>
            <div className="ic-total">{out || '—'}</div>
            <div className="sub">{bad ? 'Fix the line marked red.' : exact || (out ? 'whole inches' : 'Type a dimension')}</div>
          </div>
          <button type="button" className="btn solid" onClick={copy} disabled={!out}>{copied ? 'Copied ✓' : 'Copy'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
