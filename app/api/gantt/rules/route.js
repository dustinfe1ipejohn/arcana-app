import { currentUser } from '../../../../lib/auth.js';
import { saveRules, resetRules, rules, windows, GanttError } from '../../../../lib/gantt.js';

export async function POST(req) {
  const who = await currentUser();
  if (!who) return Response.json({ error: 'Signed out. Reload the page.' }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  try {
    if (b.op === 'reset') await resetRules(); else await saveRules(b.rules, b.windows);
    return Response.json({ ok: true, rules: await rules(), windows: await windows() });
  } catch (e) {
    if (!(e instanceof GanttError)) console.error(e);
    return Response.json({ error: e instanceof GanttError ? e.message : 'Something went wrong; nothing was saved.' }, { status: 400 });
  }
}
