import crypto from 'node:crypto';
import { requestTimeOff, timeOffFor, cancelTimeOff, CalError } from '../../../lib/calendar.js';

export const dynamic = 'force-dynamic';

// For the time clock (arcana-clock /off), which checks the person's PIN first. Protected by PROJECTS_FEED_SECRET,
// the same shared secret as the projects feed and the who's-in badges.
// POST { op: 'request', id, name, start, end, part, reason, note } · { op: 'list', name } · { op: 'cancel', name, id }
export async function POST(req) {
  const secret = process.env.PROJECTS_FEED_SECRET || '';
  const got = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!secret || got.length !== secret.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(secret))) return Response.json({ error: 'Not allowed.' }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  try {
    if (b.op === 'request') { const r = await requestTimeOff(b); return Response.json({ ok: true, id: r.id, list: await timeOffFor(b.name) }); }
    if (b.op === 'cancel') { await cancelTimeOff(Number(b.id), String(b.name || '')); return Response.json({ ok: true, list: await timeOffFor(b.name) }); }
    if (b.op === 'list') return Response.json({ ok: true, list: await timeOffFor(String(b.name || '')) });
    throw new CalError('Unknown step.');
  } catch (e) {
    if (!(e instanceof CalError)) console.error(e);
    return Response.json({ ok: false, error: e instanceof CalError ? e.message : 'Something went wrong; nothing was saved.' }, { status: 400 });
  }
}
