import { UserError } from '../../../../lib/leads.js';
import { choosePayMethod, claimPaid } from '../../../../lib/payments.js';

export const runtime = 'nodejs';
export const maxDuration = 30;

// The client's payment choice and "I've sent the payment", from /p/<token>. No sign-in: the private link is the key.
export async function POST(req) {
  const f = await req.formData();
  const token = String(f.get('token') || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  const origin = process.env.VERCEL_ENV === 'production' ? 'https://app.arcana.work' : new URL(req.url).origin;
  const back = (k, v) => { const u = new URL(`/p/${token}`, origin); u.searchParams.set(k, v); u.hash = 'pay'; return Response.redirect(u, 303); };
  try {
    const op = String(f.get('op') || '');
    if (op === 'method') return back('ok', await choosePayMethod(token, String(f.get('method') || '')));
    if (op === 'sent') return back('ok', await claimPaid(token, { amount: f.get('amount'), on: f.get('on'), method: String(f.get('method') || '') }));
    return back('err', 'Something was missing. Please try again.');
  } catch (e) {
    if (e instanceof UserError) return back('err', e.message);
    console.error('pay', e);
    return back('err', 'Something went wrong. Please try again or email info@arcana.work.');
  }
}
