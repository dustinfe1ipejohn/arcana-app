import { currentUser } from '../../../../lib/auth.js';
import { clockConfigured, copyClockInquiries } from '../../../../lib/migrate.js';

export const runtime = 'nodejs';
export const maxDuration = 60;

// POST /api/migrate/clock (Settings button): copies the old form's inquiries onto the board.
export async function POST(req) {
  const back = (k, v) => Response.redirect(new URL(`/settings?${k}=${encodeURIComponent(v)}`, req.url), 303);
  if (!(await currentUser())) return Response.redirect(new URL('/login?next=/settings', req.url), 303);
  if (!clockConfigured()) return back('err', 'Add CLOCK_DATABASE_URL in Vercel first.');
  try {
    const r = await copyClockInquiries();
    return back('ok', `Copied ${r.copied} inquiries onto the board${r.skipped ? ` (${r.skipped} were already here)` : ''}.`);
  } catch (e) {
    console.error(e);
    return back('err', `Copy failed: ${e.message}`);
  }
}
