import { actionsFor } from '../../lib/leads.js';

// The stage's other next steps (Called, Waiting on client, Signed, …) as a slim row under the title.
// The proposal and Reject buttons sit beside the title instead (TicketPane).
export default function Actions({ r, back }) {
  const a = actionsFor(r);
  if (!a.list.length) return null;
  const buttons = a.list.map((x) => (
    <button key={x.op} name="op" value={x.op} className={`btn tight ${x.main ? 'solid' : ''}`}>{x.label}</button>
  ));
  return (
    <form method="post" action="/api/leads" className="tp-actions">
      <input type="hidden" name="ref" value={r.ref} />
      <input type="hidden" name="back" value={back} />
      <div className="tp-row">
        {a.prompt ? (
          <details className="pick tp-pick">
            <summary className="btn tight solid">{a.prompt}</summary>
            <div className="tp-row" style={{ marginTop: 8 }}>{buttons}</div>
          </details>
        ) : buttons}
      </div>
    </form>
  );
}
