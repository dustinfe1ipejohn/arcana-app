import { actionsFor } from '../../lib/leads.js';

// The "next step" buttons for one inquiry. One form, one button per outcome; the note travels with whichever is pressed.
export default function Actions({ r, back }) {
  const a = actionsFor(r);
  const form = (
    <form method="post" action="/api/leads" className="stack">
      <input type="hidden" name="ref" value={r.ref} />
      <input type="hidden" name="back" value={back} />
      {a.list.map((x) => (
        <button key={x.op} name="op" value={x.op} className={`btn full ${x.main ? 'solid' : ''}`}>{x.label}</button>
      ))}
      <label className="meta" htmlFor={`n-${back}`} style={{ marginTop: 6, marginBottom: 0 }}>Note with this step <span style={{ textTransform: 'none', letterSpacing: 0 }}>(needed for Not a fit)</span></label>
      <input id={`n-${back}`} className="fi" name="note" placeholder="e.g. Site visit Thu 10am · went with another shop" />
    </form>
  );
  if (!a.prompt) return form;
  return (
    <details className="pick">
      <summary className="btn solid full">{a.prompt}</summary>
      {form}
    </details>
  );
}
