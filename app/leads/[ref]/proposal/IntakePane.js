'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const VIEW = /\.(pdf|jpe?g|png|gif|webp)$/i;
const isPdf = (n) => /\.pdf$/i.test(n);
const kb = (b) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
const day = (d) => (d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' }) : '');

// The open file, with zoom. PDFs use the browser's own viewer at the chosen zoom (Chrome, Edge, Firefox);
// images scale here. Full screen gives a drawing the whole window.
const STEPS = [50, 75, 100, 125, 150, 200, 300, 400];
function Viewer({ name, src }) {
  const [z, setZ] = useState(0); // 0 = fit
  const [full, setFull] = useState(false);
  const [nat, setNat] = useState(null);
  const wrap = useRef(null);
  const img = useRef(null);
  const readSize = () => { const i = img.current; if (i && i.naturalWidth) setNat({ w: i.naturalWidth, h: i.naturalHeight }); };
  useEffect(() => { if (!nat) readSize(); });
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
  const pdfSrc = `${src}#${z ? `zoom=${z}` : 'view=FitH'}`;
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
    ? <iframe key={pdfSrc} className="pg-view" src={pdfSrc} title={name} />
    : (
      <div ref={wrap} className={`pg-imgwrap${z ? ' zoomed' : ''}`} onClick={(e) => {
        if (z) return;
        // Click a spot to zoom in on it.
        const box = wrap.current.getBoundingClientRect(); const fx = (e.clientX - box.left) / box.width; const fy = (e.clientY - box.top) / box.height;
        setZ(200);
        requestAnimationFrame(() => { const w = wrap.current; if (w) { w.scrollLeft = fx * w.scrollWidth - box.width / 2; w.scrollTop = fy * w.scrollHeight - box.height / 2; } });
      }}>
        <img ref={img} key={name} src={src} alt={name} style={imgStyle} onLoad={readSize} />
      </div>
    );
  // Full screen sits on top of the whole page (outside the sticky columns).
  if (full) return createPortal(<div className="pg-full" role="dialog" aria-label={name}><div className="pg-fbox">{bar}{body}</div></div>, document.body);
  return <>{bar}{body}</>;
}

// Left column of the Proposal Generator: the inquiry as it came in, and its files open right here.
export default function IntakePane({ refId, lead, files, filesNote }) {
  const first = files.find((f) => /_ticket_v\d+\.pdf$/i.test(f.name)) || files.find((f) => isPdf(f.name)) || files.find((f) => VIEW.test(f.name));
  const [open, setOpen] = useState(first?.name || '');
  const [details, setDetails] = useState(true);
  const src = (name) => `/api/leads/${refId}/file?name=${encodeURIComponent(name)}`;

  const rows = [
    ['Client', [lead.name, lead.company].filter(Boolean).join(' · ')],
    ['Contact', [lead.email, lead.phone].filter(Boolean).join(' · ')],
    ['Client type', (lead.clientType || '') + (lead.taxExempt ? ' · tax exempt' : '')],
    ['Project', lead.project],
    ['Address', lead.address],
    ['Needed by', day(lead.neededBy)],
    ['Came in', [lead.source, day(lead.createdAt)].filter(Boolean).join(' · ')],
  ].filter(([, v]) => v);

  return (
    <aside className="pg-intake" aria-label="The inquiry">
      <section className="pg-box">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
          <div className="meta">The inquiry</div>
          <button type="button" className="crumb" style={{ minHeight: 0, fontSize: 12 }} onClick={() => setDetails(!details)}>{details ? 'Hide details' : 'Show details'}</button>
        </div>
        {details && (
          <>
            <dl className="pg-kv">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            {lead.scope && <div><div className="pg-lbl">What they need, in their words</div><div style={{ fontSize: 14, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{lead.scope}</div></div>}
          </>
        )}
      </section>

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
