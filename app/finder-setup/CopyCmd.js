'use client';
import { useState } from 'react';

export default function CopyCmd({ cmd }) {
  const [ok, setOk] = useState(false);
  return (
    <span style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6, flexWrap: 'wrap' }}>
      <code style={{ background: '#231F20', color: '#fff', padding: '10px 12px', fontSize: 13, userSelect: 'all', flex: '1 1 360px', overflowX: 'auto', whiteSpace: 'nowrap' }}>{cmd}</code>
      <button type="button" className="btn tight" onClick={async () => { try { await navigator.clipboard.writeText(cmd); setOk(true); setTimeout(() => setOk(false), 2000); } catch {} }}>{ok ? 'Copied ✓' : 'Copy'}</button>
    </span>
  );
}
