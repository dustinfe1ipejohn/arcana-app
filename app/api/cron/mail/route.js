import { currentUser } from '../../../../lib/auth.js';
import { checkMail } from '../../../../lib/mailin.js';

export const runtime = 'nodejs';
export const maxDuration = 60;

// GET: Vercel's cron, every 5 minutes (Authorization: Bearer CRON_SECRET).
export async function GET(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return new Response('Unauthorized', { status: 401 });
  try { return Response.json(await checkMail()); } catch (e) { console.error(e); return Response.json({ error: e.message }, { status: 500 }); }
}

// POST: Settings → Check now.
export async function POST(req) {
  if (!(await currentUser())) return Response.redirect(new URL('/login?next=/settings', req.url), 303);
  const back = (k, v) => Response.redirect(new URL(`/settings?${k}=${encodeURIComponent(v)}`, req.url), 303);
  try {
    const r = await checkMail();
    if (r.error) return back('err', r.error);
    const n = r.added.length;
    return back('ok', n ? `Added ${n} email inquir${n === 1 ? 'y' : 'ies'}: ${r.added.map((a) => `${a.ref} (${a.who})`).join(', ')}.` : `No new emails${r.failed ? `; ${r.failed} could not be added (see below)` : ''}.`);
  } catch (e) {
    console.error(e);
    return back('err', `Email check failed: ${e.message}`);
  }
}
