import { ipHash } from '../../../../lib/auth.js';
import { UserError } from '../../../../lib/leads.js';
import { signProposal } from '../../../../lib/proposals.js';

// Signing also makes the QuickBooks invoice, saves to Dropbox and sends two emails: give it time.
export const maxDuration = 60;

// The client signs their proposal on /p/<token>. No sign-in: the private link is the key.
export async function POST(req) {
  const f = await req.formData();
  const token = String(f.get('token') || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  const back = (k, v) => { const u = new URL(`/p/${token}`, req.url); u.searchParams.set(k, v); return Response.redirect(u, 303); };
  try {
    await signProposal(token, f.get('name'), f.get('agree') === 'on', ipHash(req));
    return back('ok', 'Signed. Thank you. Your signature and the time are recorded; the deposit payment is in the Payments section.');
  } catch (e) {
    if (e instanceof UserError) return back('err', e.message);
    console.error(e);
    return back('err', 'Something went wrong and it was not signed. Please try again or email info@arcana.work.');
  }
}
