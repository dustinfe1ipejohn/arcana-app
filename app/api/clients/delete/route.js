import { currentUser } from '../../../../lib/auth.js';
import { deleteClients } from '../../../../lib/clients.js';
import { UserError } from '../../../../lib/leads.js';

// POST { id } → deletes one client from the contact card. Clients with inquiries are kept.
export async function POST(req) {
  if (!(await currentUser())) return Response.json({ ok: false, error: 'Your sign-in expired. Refresh and sign in again.' }, { status: 401 });
  const { id } = await req.json().catch(() => ({}));
  try {
    const r = await deleteClients([id]);
    if (!r.deleted) return Response.json({ ok: false, error: 'This client has inquiries, so it is kept. Close or move the inquiries first.' }, { status: 400 });
    return Response.json({ ok: true });
  } catch (e) {
    if (e instanceof UserError) return Response.json({ ok: false, error: e.message }, { status: 400 });
    console.error(e);
    return Response.json({ ok: false, error: 'Could not delete. Try again.' }, { status: 500 });
  }
}
