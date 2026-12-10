import { currentUser } from '../../../../lib/auth.js';
import { deleteLead, UserError } from '../../../../lib/leads.js';

// POST { ref } → deletes one inquiry (board bin or the ticket's Delete button).
export async function POST(req) {
  const who = await currentUser();
  if (!who) return Response.json({ ok: false, error: 'Your sign-in expired. Refresh and sign in again.' }, { status: 401 });
  const { ref } = await req.json().catch(() => ({}));
  if (!/^INQ-\d{2}-\d{4,}$/.test(String(ref || ''))) return Response.json({ ok: false, error: 'Unknown inquiry.' }, { status: 400 });
  try {
    const r = await deleteLead(ref);
    console.log(`Inquiry ${r.ref} deleted by ${who}`);
    return Response.json({ ok: true, ref: r.ref });
  } catch (e) {
    if (e instanceof UserError) return Response.json({ ok: false, error: e.message }, { status: 400 });
    console.error(e);
    return Response.json({ ok: false, error: 'Could not delete. Try again.' }, { status: 500 });
  }
}
