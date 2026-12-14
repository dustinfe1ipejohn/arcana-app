import { currentUser } from '../../../lib/auth.js';
import { createProjectManual, projectAct, ProjectError } from '../../../lib/projects.js';

// Every form on the projects board posts here, then goes back to the board with the card still open.
export async function POST(req) {
  const f = await req.formData();
  const id = Number(f.get('id'));
  const dest = Number.isInteger(id) && id > 0 ? `/projects?sel=${id}` : '/projects';
  const who = await currentUser();
  if (!who && req.headers.get('x-ajax') === '1') return Response.json({ error: 'Signed out. Reload the page.' }, { status: 401 });
  if (!who) return Response.redirect(new URL(`/login?next=${encodeURIComponent(dest)}`, req.url), 303);
  const go = (k, v) => { const u = new URL(dest, req.url); u.searchParams.set(k, v); return Response.redirect(u, 303); };
  const ajax = req.headers.get('x-ajax') === '1';
  if (f.get('op') === 'create') {
    try {
      const nid = await createProjectManual(f, who);
      return Response.redirect(new URL(`/projects?sel=${nid}&ok=${encodeURIComponent('Project added.')}`, req.url), 303);
    } catch (e) {
      const u = new URL('/projects?new=1', req.url);
      u.searchParams.set('err', e instanceof ProjectError ? e.message : 'Something went wrong; nothing was added.');
      if (!(e instanceof ProjectError)) console.error(e);
      return Response.redirect(u, 303);
    }
  }
  try {
    await projectAct(id, String(f.get('op') || ''), f, who);
    return ajax ? Response.json({ ok: true }) : go('ok', 'Saved.');
  } catch (e) {
    if (ajax) return Response.json({ error: e instanceof ProjectError ? e.message : 'Something went wrong; nothing was changed.' }, { status: 400 });
    if (e instanceof ProjectError) return go('err', e.message);
    console.error(e);
    return go('err', 'Something went wrong; nothing was changed.');
  }
}
