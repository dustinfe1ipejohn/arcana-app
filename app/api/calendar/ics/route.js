import crypto from 'node:crypto';
import { feedKey, icsFeed } from '../../../../lib/calendar.js';

export const dynamic = 'force-dynamic';

// Read-only calendar feed for phones (Settings → Calendar → Add subscription). The key is the only lock,
// so the address is shown only to signed-in partners on the dashboard.
export async function GET(req) {
  const k = new URL(req.url).searchParams.get('k') || '';
  const want = feedKey();
  if (k.length !== want.length || !crypto.timingSafeEqual(Buffer.from(k), Buffer.from(want))) return new Response('Not found', { status: 404 });
  const origin = (process.env.APP_URL || new URL(req.url).origin).replace(/\/$/, '');
  return new Response(await icsFeed(origin), { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store' } });
}
