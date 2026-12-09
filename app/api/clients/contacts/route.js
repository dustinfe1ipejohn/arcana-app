import { currentUser } from '../../../../lib/auth.js';
import { addContact, removeContact } from '../../../../lib/clients.js';
import { UserError } from '../../../../lib/leads.js';

// POST { op: 'add', client_id, name, role?, email?, phone? } → the new person
// POST { op: 'remove', id }
export async function POST(req) {
  const who = await currentUser();
  if (!who) return Response.json({ ok: false, error: 'Your sign-in expired. Refresh and sign in again.' }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  try {
    if (b.op === 'add') return Response.json({ ok: true, contact: await addContact(Number(b.client_id), b, who) });
    if (b.op === 'remove') { await removeContact(Number(b.id)); return Response.json({ ok: true }); }
    return Response.json({ ok: false, error: 'Unknown action.' }, { status: 400 });
  } catch (e) {
    if (!(e instanceof UserError)) console.error(e);
    return Response.json({ ok: false, error: e instanceof UserError ? e.message : 'Something went wrong.' }, { status: 400 });
  }
}
