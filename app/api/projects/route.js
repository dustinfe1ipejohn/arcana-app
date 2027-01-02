import { currentUser, checkPassword, moneyToken, moneyLeft, MONEY_COOKIE, MONEY_MINUTES } from '../../../lib/auth.js';
import { createProjectManual, deleteSubProject, projectAct, ProjectError } from '../../../lib/projects.js';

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
  // A redirect back to the card that also sets a cookie (Response.redirect's headers can't be changed).
  const withCookie = (cookie) => new Response(null, { status: 303, headers: { Location: new URL(dest, req.url).toString(), 'Set-Cookie': cookie } });
  // Show the contract amounts for 10 minutes after the partner types their password again.
  if (f.get('op') === 'unlock') {
    if (!checkPassword(who, f.get('password'))) return go('err', 'That password is not right. The amounts stay hidden.');
    return withCookie(`${MONEY_COOKIE}=${moneyToken(who)}; Path=/; Max-Age=${MONEY_MINUTES * 60}; HttpOnly; Secure; SameSite=Lax`);
  }
  if (f.get('op') === 'lock') {
    return withCookie(`${MONEY_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
  }
  // Change orders change what the client owes: they need the same 10-minute password unlock as the contract amounts.
  if (['co_add', 'co_edit', 'final_invoiced', 'final_create'].includes(String(f.get('op'))) && !(await moneyLeft(who))) {
    return ajax ? Response.json({ error: 'Unlock the amounts first (Edit details → password).' }, { status: 403 }) : go('err', 'Unlock the amounts first: Edit details → your password.');
  }
  if (f.get('op') === 'sub_delete') {
    try {
      const parent = await deleteSubProject(id, who);
      const u = new URL(`/projects?sel=${parent}`, req.url); u.searchParams.set('ok', 'Sub-project deleted.');
      return Response.redirect(u, 303);
    } catch (e) { return go('err', e instanceof ProjectError ? e.message : 'Something went wrong; nothing was changed.'); }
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
