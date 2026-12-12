import { actionsFor } from '../../lib/leads.js';

// The "next step" buttons for one inquiry, as a compact row. `lead` (optional) goes first in the row,
// e.g. the Build the proposal link. The note travels with whichever button is pressed.
export default function Actions({ r, back, lead = null }) {
  const a = actionsFor(r);
  const buttons = (
    <>
      {a.list.map((x) => (
        <button key={x.op} name="op" value={x.op} className={`btn tight ${x.main && !lead ? 'solid' : ''}`}>{x.label}</button>
      ))}
    </>
  );
  return (
    <form method="post" action="/api/leads" className="tp-actions">
      <input type="hidden" name="ref" value={r.ref} />
      <input type="hidden" name="back" value={back} />
      <div className="tp-row">
        {lead}
        {a.prompt ? (
          <details className="pick tp-pick">
            <summary className="btn tight solid">{a.prompt}</summary>
            <div className="tp-row" style={{ marginTop: 8 }}>{buttons}</div>
          </details>
        ) : buttons}
      </div>
      <input className="fi tight tp-note" name="note" aria-label="Note with this step (needed for Not a fit)" placeholder="Note with this step · needed for Not a fit" />
    </form>
  );
}
