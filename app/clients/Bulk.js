'use client';
import { useEffect, useState } from 'react';

// Select-all box and a Delete button that asks first. The button shows how many are ticked.
const ticked = () => document.querySelectorAll('input[name="ids"]:checked').length;
const changed = () => document.dispatchEvent(new Event('ct-ticks'));

export function SelectAll() {
  return <input type="checkbox" aria-label="Select all" onChange={(e) => { document.querySelectorAll('input[name="ids"]').forEach((b) => { b.checked = e.target.checked; }); changed(); }} />;
}

export function DeleteButton() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const sync = () => setN(ticked());
    const onChange = (e) => { if (e.target?.name === 'ids') sync(); };
    document.addEventListener('change', onChange);
    document.addEventListener('ct-ticks', sync);
    return () => { document.removeEventListener('change', onChange); document.removeEventListener('ct-ticks', sync); };
  }, []);
  return (
    <button className={`btn tight ${n ? 'solid' : ''}`} name="op" value="delete_many" disabled={!n} onClick={(e) => {
      const k = ticked();
      if (!confirm(`Delete ${k} client${k === 1 ? '' : 's'}? This can't be undone. Clients with inquiries are kept.`)) e.preventDefault();
    }}>{n ? `Delete ${n} selected` : 'Delete selected'}</button>
  );
}
