'use client';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';

// One drawing sheet at a time from the PDF (pdf.js), sharp at any zoom, with numbered markers laid over it.
// Markers sit in % of the sheet, so they stay on the same spot at every zoom and on every screen.
const WORKER = '/pdfjs/pdf.worker-4.10.38.min.mjs';
let lib = null;
async function pdfjs() {
  if (!lib) { lib = await import('pdfjs-dist/legacy/build/pdf.min.mjs'); lib.GlobalWorkerOptions.workerSrc = WORKER; }
  return lib;
}

const SheetView = forwardRef(function SheetView({ src, page, zoom, onPages, marking, onPlace, pins, pending, hl, onPin }, ref) {
  const box = useRef(null);
  const canvas = useRef(null);
  const [doc, setDoc] = useState(null);
  const [err, setErr] = useState('');
  const [boxW, setBoxW] = useState(0);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useImperativeHandle(ref, () => ({ box: box.current }), []);

  useEffect(() => {
    let off = false; setDoc(null); setErr('');
    (async () => {
      try {
        const p = await pdfjs();
        const d = await p.getDocument({ url: src, isEvalSupported: false }).promise;
        if (!off) { setDoc(d); onPages?.(d.numPages); }
      } catch (e) { if (!off) setErr(`The drawings could not be opened here. Use Download PDF. (${e.message})`); }
    })();
    return () => { off = true; };
  }, [src]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = box.current; if (!el) return undefined;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth)); ro.observe(el); setBoxW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!doc || !boxW) return undefined;
    let off = false, task = null;
    (async () => {
      const pg = await doc.getPage(Math.min(page, doc.numPages));
      if (off) return;
      const base = pg.getViewport({ scale: 1 });
      const scale = ((boxW - 2) / base.width) * (zoom / 100);
      const vp = pg.getViewport({ scale });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      // Very large sheets at high zoom: cap the canvas so phones don't run out of memory.
      const k = Math.min(dpr, 8000 / Math.max(vp.width, vp.height));
      const cv = canvas.current;
      cv.width = Math.floor(vp.width * k); cv.height = Math.floor(vp.height * k);
      setSize({ w: Math.round(vp.width), h: Math.round(vp.height) });
      task = pg.render({ canvasContext: cv.getContext('2d'), viewport: pg.getViewport({ scale: scale * k }) });
      await task.promise.catch(() => {});
    })();
    return () => { off = true; task?.cancel?.(); };
  }, [doc, page, zoom, boxW]);

  const place = (e) => {
    if (!marking) return;
    const r = e.currentTarget.getBoundingClientRect();
    onPlace?.({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 });
  };
  const pinStyle = (p, on) => ({
    position: 'absolute', left: `${p.x}%`, top: `${p.y}%`, transform: `translate(-50%, -50%)${on ? ' scale(1.25)' : ''}`, zIndex: 2,
    width: 26, height: 26, borderRadius: '50%', border: '2px solid #fff', background: on ? '#F0B93A' : '#CF7B4E', color: '#0E1218',
    font: "500 12px/1 'DM Sans', sans-serif", display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', padding: 0,
    boxShadow: '0 1px 4px rgba(35,31,32,.45)',
  });

  return (
    <div ref={box} className="ds-box">
      {err ? <div className="ds-msg err">{err}</div> : !doc ? <div className="ds-msg">Loading the drawings…</div> : null}
      <div className="ds-page" style={{ width: size.w || '100%', height: size.h || 'auto', display: doc && !err ? 'block' : 'none' }}>
        <canvas ref={canvas} style={{ width: size.w, height: size.h, display: 'block' }} />
        <div className={`ds-over${marking ? ' marking' : ''}`} onClick={place} role={marking ? 'button' : undefined} aria-label={marking ? 'Click the spot on the drawing to mark it' : undefined} />
        {pins.map((p) => (
          <button key={p.n} type="button" style={pinStyle(p, hl === p.n)} title={p.text} aria-label={`Marker ${p.n}: ${p.text}`} onClick={(e) => { e.stopPropagation(); onPin?.(p.n); }}>{p.n}</button>
        ))}
        {pending && <span style={{ ...pinStyle(pending, true), pointerEvents: 'none' }}>{pending.n}</span>}
      </div>
    </div>
  );
});
export default SheetView;
