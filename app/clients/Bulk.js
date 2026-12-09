'use client';
// Select-all box and a Delete button that asks first.
export function SelectAll() {
  return <input type="checkbox" aria-label="Select all" onChange={(e) => document.querySelectorAll('input[name="ids"]').forEach((b) => { b.checked = e.target.checked; })} />;
}
export function DeleteButton() {
  return (
    <button className="btn tight" name="op" value="delete_many" onClick={(e) => {
      const n = document.querySelectorAll('input[name="ids"]:checked').length;
      if (!n) { e.preventDefault(); alert('Tick the clients to delete first.'); return; }
      if (!confirm(`Delete ${n} client${n === 1 ? '' : 's'}? This can't be undone. Clients with inquiries are kept.`)) e.preventDefault();
    }}>Delete selected</button>
  );
}
