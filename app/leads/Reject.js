'use client';
import { useState } from 'react';

// Reject: asks for the reason first. The reason box only appears once the button is pressed.
export default function Reject({ refId }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rej">
      <button type="button" className={`btn tight rej-btn${open ? ' on' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>Reject</button>
      {open && (
        <form method="post" action="/api/leads" className="rej-pop">
          <input type="hidden" name="ref" value={refId} /><input type="hidden" name="back" value="board" /><input type="hidden" name="op" value="lost" />
          <label className="meta" htmlFor={`rej-${refId}`} style={{ margin: 0 }}>Why it's not a fit</label>
          <input id={`rej-${refId}`} className="fi tight" name="note" required autoFocus placeholder="e.g. Budget too low · went with another shop" />
          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
            <button type="button" className="btn tight" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn tight rej-go">Reject inquiry</button>
          </div>
        </form>
      )}
    </div>
  );
}
