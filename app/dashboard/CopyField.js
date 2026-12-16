'use client';
import { useState } from 'react';

export default function CopyField({ value }) {
  const [done, setDone] = useState(false);
  return (
    <div style={{ display: 'flex', gap: 6 }}>
      <input className="fi" readOnly value={value} onFocus={(e) => e.target.select()} style={{ fontSize: 12, minHeight: 36 }} aria-label="Calendar feed address" />
      <button type="button" className="btn" style={{ minHeight: 36 }} onClick={async () => { try { await navigator.clipboard.writeText(value); setDone(true); } catch {} }}>{done ? 'Copied ✓' : 'Copy'}</button>
    </div>
  );
}
