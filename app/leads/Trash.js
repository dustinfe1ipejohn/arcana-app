'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

const del = (ref) => fetch('/api/leads/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref }) })
  .then((r) => r.json()).catch(() => ({ ok: false, error: 'No connection. Try again.' }));
const ask = (ref, title) => confirm(`Delete ${ref}${title ? ` (${title})` : ''}?\n\nIts history is deleted for good. Files in Dropbox are kept.`);

// Drag a card onto the bin to delete it. The bin sits at the bottom of the board and lights up while you drag.
export function Bin({ selected }) {
  const router = useRouter();
  const [dragging, setDragging] = useState(false);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    const cards = [...document.querySelectorAll('.cols .card[data-ref]')];
    const start = (e) => { e.dataTransfer.setData('text/x-inq', e.currentTarget.dataset.ref); e.dataTransfer.setData('text/x-title', e.currentTarget.dataset.title || ''); e.dataTransfer.effectAllowed = 'move'; setDragging(true); };
    const end = () => { setDragging(false); setOver(false); };
    cards.forEach((c) => { c.draggable = true; c.addEventListener('dragstart', start); c.addEventListener('dragend', end); });
    return () => cards.forEach((c) => { c.removeEventListener('dragstart', start); c.removeEventListener('dragend', end); });
  });
  async function drop(e) {
    e.preventDefault(); setOver(false); setDragging(false);
    const ref = e.dataTransfer.getData('text/x-inq');
    if (!ref || !ask(ref, e.dataTransfer.getData('text/x-title'))) return;
    const r = await del(ref);
    if (!r.ok) { setErr(r.error); return; }
    setErr('');
    router.replace(ref === selected ? '/leads?ok=' + encodeURIComponent(`${ref} deleted.`) : `/leads${selected ? `?sel=${selected}&` : '?'}ok=${encodeURIComponent(`${ref} deleted.`)}`);
    router.refresh();
  }
  return (
    <>
      <div className={`bin ${dragging ? 'live' : ''} ${over ? 'over' : ''}`}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('text/x-inq')) { e.preventDefault(); setOver(true); } }}
        onDragLeave={() => setOver(false)} onDrop={drop} aria-label="Drop a card here to delete it">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" /></svg>
        {dragging ? (over ? 'Let go to delete' : 'Drop here to delete') : 'Drag a card here to delete it'}
      </div>
      {err && <div className="msg err" style={{ margin: 0 }}>{err}</div>}
    </>
  );
}

// Plain Delete button at the bottom of the ticket pane.
export function DeleteLead({ refId, title }) {
  const router = useRouter();
  const [err, setErr] = useState('');
  return (
    <div className="stack" style={{ gap: 6 }}>
      <button type="button" className="btn tight ct-del" style={{ alignSelf: 'flex-start' }} onClick={async () => {
        if (!ask(refId, title)) return;
        const r = await del(refId);
        if (!r.ok) { setErr(r.error); return; }
        router.replace('/leads?ok=' + encodeURIComponent(`${refId} deleted.`)); router.refresh();
      }}>Delete inquiry</button>
      {err && <div className="msg err" style={{ margin: 0 }}>{err}</div>}
    </div>
  );
}
