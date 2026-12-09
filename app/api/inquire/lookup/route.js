import { UserError } from '../../../../lib/leads.js';
import { ipHash, rateLimit, lookup } from '../../../../lib/inquiry.js';

export const runtime = 'nodejs';

// POST /api/inquire/lookup  { q: email or phone }. Exact match only; returns one contact or nothing.
export async function POST(req) {
  try {
    const { q } = await req.json().catch(() => ({}));
    await rateLimit(ipHash(req), 'lookup');
    const hit = await lookup(q);
    return Response.json({ ok: true, hit });
  } catch (e) {
    if (e instanceof UserError) return Response.json({ ok: false, error: e.message }, { status: 429 });
    console.error(e);
    return Response.json({ ok: false, error: 'Lookup is unavailable right now. Just fill in the form.' }, { status: 500 });
  }
}
