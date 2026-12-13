import { currentUser } from '../../../../lib/auth.js';
import { mondayConfigured } from '../../../../lib/monday.js';
import { importMondayProjects } from '../../../../lib/mondayProjects.js';

export const maxDuration = 60;

export async function POST(req) {
  const who = await currentUser();
  if (!who) return Response.redirect(new URL('/login?next=/projects', req.url), 303);
  const back = (k, v) => Response.redirect(new URL(`/projects?${k}=${encodeURIComponent(v)}`, req.url), 303);
  if (!mondayConfigured()) return back('err', 'Add MONDAY_API_TOKEN in Vercel first.');
  try {
    const r = await importMondayProjects(who);
    return back('ok', `Monday: ${r.added} added, ${r.updated} updated, ${r.skipped} not in the Active group (left in Monday).`);
  } catch (e) {
    console.error(e);
    return back('err', `Monday import failed: ${String(e.message).slice(0, 200)}`);
  }
}
