import { currentUser } from '../../../../lib/auth.js';
import { query } from '../../../../lib/db.js';
import { check, plan, rewrite, start } from '../../../../lib/relocate.js';

const save = (v) => query(`insert into settings (key, value) values ('relocate_moves', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify(v)]);
const saved = async () => { try { return JSON.parse((await query(`select value from settings where key = 'relocate_moves'`)).rows[0]?.value || '[]'); } catch { return []; } };

export const runtime = 'nodejs';
export const maxDuration = 60;

// Settings → Dropbox → Move to Family Room. GET = preview; POST { op: 'start' | 'check' | 'rewrite' }.
export async function GET() {
  if (!(await currentUser())) return Response.json({ ok: false, error: 'Signed out. Reload the page.' }, { status: 401 });
  try { return Response.json({ ok: true, ...(await plan()) }); }
  catch (e) { return Response.json({ ok: false, error: e.message }, { status: 500 }); }
}
export async function POST(req) {
  const who = await currentUser();
  if (!who) return Response.json({ ok: false, error: 'Signed out. Reload the page.' }, { status: 401 });
  if (process.env.VERCEL_ENV === 'preview') return Response.json({ ok: false, error: 'Run this on app.arcana.work, not the preview site.' }, { status: 400 });
  const b = await req.json().catch(() => ({}));
  try {
    if (b.op === 'start') { const p = await plan(); await save(p.moves); return Response.json({ ok: true, count: p.moves.length, ...(await start(p.moves)) }); }
    if (b.op === 'check') return Response.json({ ok: true, ...(await check(String(b.job || ''))) });
    if (b.op === 'rewrite') { const r = await rewrite(await saved(), Array.isArray(b.results) ? b.results : null); await save([]); return Response.json({ ok: true, ...r }); }
    return Response.json({ ok: false, error: 'Unknown step.' }, { status: 400 });
  } catch (e) { console.error('relocate', e); return Response.json({ ok: false, error: e.message }, { status: 500 }); }
}
