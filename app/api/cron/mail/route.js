import { currentUser } from '../../../../lib/auth.js';
import { checkMail } from '../../../../lib/mailin.js';
import { checkDeposits } from '../../../../lib/deposits.js';
import { retryLog, pruneLogAudio } from '../../../../lib/log.js';

export const runtime = 'nodejs';
export const maxDuration = 60;

// GET: Vercel's cron, every 5 minutes (Authorization: Bearer CRON_SECRET).
export async function GET(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return new Response('Unauthorized', { status: 401 });
  // Deposits are checked even if the mail check fails, and the other way round.
  const deposits = await checkDeposits().catch((e) => { console.error('deposits', e); return { error: e.message }; });
  // Quick-log voice notes still waiting for a transcript or for Dropbox.
  const log = await retryLog({ deadline: Date.now() + 15000 }).catch((e) => { console.error('log', e); return { error: e.message }; });
  log.pruned = (await pruneLogAudio().catch((e) => { console.error('log prune', e); return { error: e.message }; })).deleted;
  try { return Response.json({ ...(await checkMail()), deposits, log }); } catch (e) { console.error(e); return Response.json({ error: e.message, deposits, log }, { status: 500 }); }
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
