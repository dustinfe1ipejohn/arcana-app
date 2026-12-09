import { currentUser } from '../../../../lib/auth.js';
import { dropboxReady } from '../../../../lib/dropbox.js';
import { mondayConfigured, moveMondayST120s } from '../../../../lib/monday.js';

export const runtime = 'nodejs';
export const maxDuration = 120;

export async function POST(req) {
  const go = (k, v) => { const u = new URL('/settings', req.url); u.searchParams.set(k, v); return Response.redirect(u, 303); };
  if (!(await currentUser())) return Response.redirect(new URL('/login?next=/settings', req.url), 303);
  if (!mondayConfigured()) return go('err', 'Add MONDAY_API_TOKEN in Vercel first (same value as in arcana-clock), then redeploy.');
  if (!(await dropboxReady())) return go('err', 'Connect Dropbox first.');
  try {
    const r = await moveMondayST120s();
    return go('ok', `Checked ${r.found} Monday customers with forms. Results below.`);
  } catch (e) {
    console.error(e);
    return go('err', `Monday didn't answer: ${String(e.message).slice(0, 160)}`);
  }
}
