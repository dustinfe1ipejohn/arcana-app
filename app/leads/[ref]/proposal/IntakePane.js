'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import PdfView from './PdfView.js';
import InchCalc from './InchCalc.js';

const VIEW = /\.(pdf|jpe?g|png|gif|webp)$/i;
const isPdf = (n) => /\.pdf$/i.test(n);
const kb = (b) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
const day = (d) => (d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' }) : '');

// The open file, with zoom. PDFs are drawn in the app (pdf.js) and images scale here, so zoom works in every browser. Full screen gives a drawing the whole window.
const STEPS = [50, 75, 100, 125, 150, 200, 300, 400, 600, 800, 1000];
function Viewer({ name, src }) {
  const [z, setZ] = useState(0); // 0 = fit
  const setZoom = (n) => setZ(n === 100 ? 100 : n);
  const [full, setFull] = useState(false);
  const [nat, setNat] = useState(null);
  const wrap = useRef(null);
  const img = useRef(null);
  const pan = useRef(null);
  const readSize = () => { const i = img.current; if (i && i.naturalWidth) setNat({ w: i.naturalWidth, h: i.naturalHeight }); };
  useEffect(() => { if (!nat) readSize(); });
  useEffect(() => {
    const w = wrap.current; if (!w) return undefined;
    const wheel = (e) => { if (!e.ctrlKey) return; e.preventDefault(); setZ((cur) => Math.max(25, Math.min(1000, Math.round((cur || 100) * Math.exp(-e.deltaY / 200))))); };
    w.addEventListener('wheel', wheel, { passive: false });
    return () => w.removeEventListener('wheel', wheel);
  });
  useEffect(() => { setZ(0); setNat(null); }, [name]);
  useEffect(() => {
    if (!full) return undefined;
    const esc = (e) => { if (e.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [full]);
  const pdf = isPdf(name);
  const cur = z || 100;
  const step = (dir) => {
    const i = STEPS.findIndex((x) => x >= cur);
    const next = dir > 0 ? STEPS.find((x) => x > cur) : [...STEPS].reverse().find((x) => x < cur);
    setZ(next || STEPS[Math.max(0, Math.min(STEPS.length - 1, i))]);
  };
  // Images: fit = scale to the box width; otherwise a % of the image's real size.
  const imgStyle = z && nat ? { width: Math.round(nat.w * z / 100) } : { width: '100%', height: '100%', objectFit: 'contain' };
  const bar = (
    <div className="pg-vbar">
      <span className="sub" style={{ flex: 1, minWidth: 80, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
      <button type="button" aria-label="Zoom out" onClick={() => step(-1)}>−</button>
      <span className="z">{z ? `${z}%` : 'Fit'}</span>
      <button type="button" aria-label="Zoom in" onClick={() => step(1)}>+</button>
      <button type="button" onClick={() => setZ(0)}>Fit</button>
      <button type="button" onClick={() => setFull(!full)}>{full ? 'Close ✕' : 'Full screen ⤢'}</button>
      <a href={src} target="_blank" rel="noreferrer" style={{ marginLeft: 4 }}>New tab ↗</a>
    </div>
  );
  const body = pdf
    ? <PdfView key={name} src={src} zoom={z} setZoom={setZoom} className="pg-view" />
    : (
      <div ref={wrap} className={`pg-imgwrap pannable${z ? ' zoomed' : ''}`}
        onPointerDown={(e) => {
          const w = wrap.current; if (!w || e.button !== 0) return;
          pan.current = { x: e.clientX, y: e.clientY, l: w.scrollLeft, t: w.scrollTop, moved: false };
          w.setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          const p = pan.current, w = wrap.current; if (!p || !w) return;
          if (Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y) > 4) { p.moved = true; w.classList.add('panning'); }
          w.scrollLeft = p.l - (e.clientX - p.x); w.scrollTop = p.t - (e.clientY - p.y);
        }}
        onPointerUp={(e) => {
          const p = pan.current, w = wrap.current; pan.current = null; if (!w) return;
          w.classList.remove('panning'); w.releasePointerCapture?.(e.pointerId);
          if (!p || p.moved || z) return;
          // A click (not a drag) on a fitted image zooms in on that spot.
          const box = w.getBoundingClientRect(); const fx = (e.clientX - box.left) / box.width; const fy = (e.clientY - box.top) / box.height;
          setZ(200);
          requestAnimationFrame(() => { const ww = wrap.current; if (ww) { ww.scrollLeft = fx * ww.scrollWidth - box.width / 2; ww.scrollTop = fy * ww.scrollHeight - box.height / 2; } });
        }}
        onPointerCancel={() => { pan.current = null; wrap.current?.classList.remove('panning'); }}>
        <img ref={img} key={name} src={src} alt={name} style={imgStyle} onLoad={readSize} />
      </div>
    );
  // Full screen sits on top of the whole page (outside the sticky columns).
  if (full) return createPortal(<div className="pg-full" role="dialog" aria-label={name}><div className="pg-fbox">{bar}{body}</div></div>, document.body);
  return <>{bar}{body}</>;
}

// Left column of the Proposal Generator: the inquiry's files (the intake ticket PDF first), open right here.
export default function IntakePane({ refId, lead, files, filesNote }) {
  const first = files.find((f) => /_ticket_v\d+\.pdf$/i.test(f.name)) || files.find((f) => isPdf(f.name)) || files.find((f) => VIEW.test(f.name));
  const [open, setOpen] = useState(first?.name || '');
  const src = (name) => `/api/leads/${refId}/file?name=${encodeURIComponent(name)}`;
  const [calc, setCalc] = useState(false);

  return (
    <aside className="pg-intake" aria-label="File gallery">
      <div className="pg-colh" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 8 }}>
        File gallery
        <button type="button" className="ic-open" onClick={() => setCalc(true)} title="Feet and inches to whole inches">Conversion Calculator</button>
      </div>
      {calc && <InchCalc onClose={() => setCalc(false)} />}
      <section className="pg-box" style={{ gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
          <div className="meta">Files ({files.length})</div>
          {lead.dropboxUrl && <a href={lead.dropboxUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>Dropbox folder ↗</a>}
        </div>
        {filesNote && <div className="sub" style={{ fontSize: 13 }}>{filesNote}</div>}
        {!filesNote && !files.length && <div className="sub" style={{ fontSize: 13 }}>No files in the intake folder.</div>}
        {files.length > 0 && (
          <div className="pg-files">
            {files.map((f) => (
              VIEW.test(f.name)
                ? <button key={f.name} type="button" className={`pg-file${open === f.name ? ' on' : ''}`} onClick={() => setOpen(f.name)} title={f.name}>{f.name}<small>{kb(f.size)}</small></button>
                : <a key={f.name} className="pg-file" href={src(f.name)} title={`Download ${f.name}`}>{f.name}<small>{kb(f.size)} · download</small></a>
            ))}
          </div>
        )}
        {open && <Viewer name={open} src={src(open)} />}
      </section>
    </aside>
  );
}
