import { currentUser } from '../../../lib/auth.js';
import { projectAct, ProjectError } from '../../../lib/projects.js';

// Every form on the projects board posts here, then goes back to the board with the card still open.
export async function POST(req) {
  const f = await req.formData();
  const id = Number(f.get('id'));
  const dest = Number.isInteger(id) && id > 0 ? `/projects?sel=${id}` : '/projects';
  const who = await currentUser();
  if (!who) return Response.redirect(new URL(`/login?next=${encodeURIComponent(dest)}`, req.url), 303);
  const go = (k, v) => { const u = new URL(dest, req.url); u.searchParams.set(k, v); return Response.redirect(u, 303); };
  try {
    await projectAct(id, String(f.get('op') || ''), f, who);
    return go('ok', 'Saved.');
  } catch (e) {
    if (e instanceof ProjectError) return go('err', e.message);
    console.error(e);
    return go('err', 'Something went wrong; nothing was changed.');
  }
}
