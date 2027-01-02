import crypto from 'node:crypto';
import { query } from '../../../../lib/db.js';

export const dynamic = 'force-dynamic';

// The time clock's job list: every project on the Projects page (everything not yet paid in full).
// Read by arcana-clock every few minutes. Protected by PROJECTS_FEED_SECRET (the same value in both apps).
export async function GET(req) {
  const secret = process.env.PROJECTS_FEED_SECRET || '';
  const got = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const ok = secret && got.length === secret.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(secret));
  if (!ok) return Response.json({ error: 'Not allowed.' }, { status: 401 });
  const { rows } = await query(
    `select id, code, name, coalesce(nullif(company, ''), client_name) as client, stage, hold
       from projects where stage <> 'paid' and parent_id is null order by code nulls last, name`,
  );
  return Response.json({ at: new Date().toISOString(), projects: rows.map((r) => ({ id: String(r.id), code: r.code || null, name: r.name, client: r.client || null, stage: r.stage, hold: !!r.hold })) });
}
