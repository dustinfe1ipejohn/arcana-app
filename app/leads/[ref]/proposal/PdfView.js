'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

// Draws a PDF inside the app (pdf.js), so zoom works the same in every browser, Safari included.
// Only the part of the page you can see is drawn, at full sharpness, so big drawings stay crisp at 400%.
// zoom: 0 = fit the width; otherwise a percent of fit. Pinch on a trackpad (or Ctrl + scroll) zooms too.
const WORKER = '/pdfjs/pdf.worker-4.10.38.min.mjs';
let lib = null;
async function pdfjs() {
  if (!lib) {
    lib = await import('pdfjs-dist/legacy/build/pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc = WORKER;
  }
  return lib;
}

export default function PdfView({ src, zoom, setZoom, className }) {
  const box = useRef(null);
  const canvas = useRef(null);
  const task = useRef(null);
  const [doc, setDoc] = useState(null);
  const [pageNo, setPageNo] = useState(1);
  const [page, setPage] = useState(null);
  const [err, setErr] = useState('');
  const [boxW, setBoxW] = useState(0);

  useEffect(() => {
    let off = false; setDoc(null); setPage(null); setPageNo(1); setErr('');
    (async () => {
      try {
        const p = await pdfjs();
        const d = await p.getDocument({ url: src, isEvalSupported: false }).promise;
        if (!off) setDoc(d);
      } catch (e) { if (!off) setErr(`Couldn't open this PDF here (${e.message}). Use New tab.`); }
    })();
    return () => { off = true; };
  }, [src]);
  useEffect(() => {
    if (!doc) return undefined;
    let off = false;
    doc.getPage(pageNo).then((pg) => { if (!off) setPage(pg); });
    return () => { off = true; };
  }, [doc, pageNo]);
  useEffect(() => {
    const el = box.current; if (!el) return undefined;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el); setBoxW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const base = page ? page.getViewport({ scale: 1 }) : null;
  const fit = base && boxW ? (boxW - 2) / base.width : 1;
  const scale = fit * ((zoom || 100) / 100);
  const W = base ? Math.round(base.width * scale) : 0;
  const H = base ? Math.round(base.height * scale) : 0;

  // Draw just the visible area.
  const draw = useCallback(() => {
    const el = box.current, cv = canvas.current;
    if (!el || !cv || !page) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.min(el.clientWidth, W), ch = Math.min(el.clientHeight, H);
    const x = el.scrollLeft, y = el.scrollTop;
    cv.width = Math.max(1, Math.floor(cw * dpr)); cv.height = Math.max(1, Math.floor(ch * dpr));
    cv.style.width = `${cw}px`; cv.style.height = `${ch}px`; cv.style.left = `${x}px`; cv.style.top = `${y}px`;
    const vp = page.getViewport({ scale: scale * dpr, offsetX: -x * dpr, offsetY: -y * dpr });
    task.current?.cancel();
    const t = page.render({ canvasContext: cv.getContext('2d'), viewport: vp, background: '#fff' });
    task.current = t;
    t.promise.catch(() => {});
  }, [page, scale, W, H]);
  useEffect(() => { draw(); }, [draw]);

  // Keep the same spot centred when zooming.
  const prev = useRef(scale);
  useEffect(() => {
    const el = box.current; if (!el || !prev.current || prev.current === scale) { prev.current = scale; return; }
    const r = scale / prev.current;
    const cx = el.scrollLeft + el.clientWidth / 2, cy = el.scrollTop + el.clientHeight / 2;
    el.scrollLeft = cx * r - el.clientWidth / 2; el.scrollTop = cy * r - el.clientHeight / 2;
    prev.current = scale;
  }, [scale]);

  // Click and drag to pan (like the hand tool). Two-finger scroll pans too.
  const drag = useRef(null);
  const down = (e) => {
    const el = box.current; if (!el || e.button !== 0) return;
    if (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight) return;
    drag.current = { x: e.clientX, y: e.clientY, l: el.scrollLeft, t: el.scrollTop };
    el.setPointerCapture?.(e.pointerId); el.classList.add('panning'); e.preventDefault();
  };
  const move = (e) => { const d = drag.current, el = box.current; if (!d || !el) return; el.scrollLeft = d.l - (e.clientX - d.x); el.scrollTop = d.t - (e.clientY - d.y); };
  const up = (e) => { drag.current = null; box.current?.classList.remove('panning'); box.current?.releasePointerCapture?.(e.pointerId); };

  // Trackpad pinch / Ctrl + scroll zooms.
  useEffect(() => {
    const el = box.current; if (!el || !setZoom) return undefined;
    const wheel = (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const cur = zoom || 100;
      setZoom(Math.max(50, Math.min(1000, Math.round(cur * Math.exp(-e.deltaY / 200)))));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [zoom, setZoom]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minHeight: 0, flex: 1 }}>
      {doc && doc.numPages > 1 && (
        <div className="pg-vbar">
          <button type="button" disabled={pageNo <= 1} onClick={() => setPageNo(pageNo - 1)} aria-label="Previous page">‹</button>
          <span className="z" style={{ minWidth: 70 }}>Page {pageNo} / {doc.numPages}</span>
          <button type="button" disabled={pageNo >= doc.numPages} onClick={() => setPageNo(pageNo + 1)} aria-label="Next page">›</button>
        </div>
      )}
      <div ref={box} className={`${className} pannable`} style={{ position: 'relative', overflow: 'auto', background: '#fff', touchAction: 'pan-x pan-y' }}
        onScroll={draw} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {err ? <div className="sub" style={{ padding: 16, fontSize: 13 }}>{err}</div>
          : !page ? <div className="sub" style={{ padding: 16, fontSize: 13 }}>Opening…</div>
          : (
            <div style={{ position: 'relative', width: W, height: H, margin: '0 auto' }}>
              <canvas ref={canvas} style={{ position: 'absolute', display: 'block' }} />
            </div>
          )}
      </div>
    </div>
  );
}
