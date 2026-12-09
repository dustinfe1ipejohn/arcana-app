import { currentUser } from '../../../lib/auth.js';
import { act, createLead, UserError } from '../../../lib/leads.js';

// Every form on the board and the ticket page posts here, then goes back with ?ok= or ?err=.
const REF = /^INQ-\d{2}-\d{4,}$/;

export async function POST(req) {
  const f = await req.formData();
  const ref = String(f.get('ref') || '');
  const back = String(f.get('back') || '');
  const dest = back === 'ticket' && REF.test(ref) ? `/leads/${ref}` : back === 'new' ? '/leads/new' : REF.test(ref) ? `/leads?sel=${ref}` : '/leads';
  const who = await currentUser();
  if (!who) return Response.redirect(new URL(`/login?next=${encodeURIComponent(dest)}`, req.url), 303);
  const go = (path, k, v) => { const u = new URL(path, req.url); u.searchParams.set(k, v); return Response.redirect(u, 303); };
  const op = String(f.get('op') || '');
  try {
    if (op === 'create') {
      const newRef = await createLead(f, who);
      return go(`/leads?sel=${newRef}`, 'ok', `${newRef} created. The 24-hour callback clock is running.`);
    }
    if (!REF.test(ref)) throw new UserError('Unknown inquiry.');
    await act(ref, op, f, who);
    return go(dest, 'ok', 'Saved.');
  } catch (e) {
    if (e instanceof UserError) return go(dest, 'err', e.message);
    console.error(e);
    return go(dest, 'err', 'Something went wrong; nothing was changed.');
  }
}
