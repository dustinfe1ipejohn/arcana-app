import { currentUser } from '../../../lib/auth.js';
import { moveItem, addShopEvent, deleteShopEvent, decideTimeOff, CalError } from '../../../lib/calendar.js';

// Dashboard calendar. Drag-and-drop sends JSON { op: 'move', move, to }; the forms (shop events, time-off decisions)
// post form data and come back to the dashboard on the same view.
export async function POST(req) {
  const who = await currentUser();
  const json = (req.headers.get('content-type') || '').includes('application/json');
  if (json) {
    if (!who) return Response.json({ error: 'Signed out. Reload the page.' }, { status: 401 });
    const b = await req.json().catch(() => ({}));
    try {
      if (b.op !== 'move') throw new CalError('Unknown step.');
      await moveItem(b.move, b.to, who);
      return Response.json({ ok: true });
    } catch (e) {
      if (!(e instanceof CalError)) console.error(e);
      return Response.json({ error: e instanceof CalError || e?.name === 'LogError' ? e.message : 'Something went wrong; nothing was changed.' }, { status: 400 });
    }
  }
  const f = await req.formData();
  const back = String(f.get('back') || '/dashboard');
  const dest = back.startsWith('/dashboard') ? back : '/dashboard';
  if (!who) return Response.redirect(new URL(`/login?next=${encodeURIComponent(dest)}`, req.url), 303);
  const go = (k, v) => { const u = new URL(dest, req.url); u.searchParams.delete('add'); u.searchParams.set(k, v); return Response.redirect(u, 303); };
  try {
    const op = String(f.get('op') || '');
    if (op === 'shop-add') { await addShopEvent(f, who); return go('ok', 'Added to the calendar.'); }
    if (op === 'shop-del') { await deleteShopEvent(Number(f.get('id'))); return go('ok', 'Removed.'); }
    if (op === 'off-approve' || op === 'off-deny') {
      await decideTimeOff(Number(f.get('id')), op === 'off-approve', who, f.get('note'));
      return go('ok', op === 'off-approve' ? 'Time off approved.' : 'Time off denied.');
    }
    throw new CalError('Unknown step.');
  } catch (e) {
    if (!(e instanceof CalError)) console.error(e);
    return go('err', e instanceof CalError ? e.message : 'Something went wrong; nothing was changed.');
  }
}
