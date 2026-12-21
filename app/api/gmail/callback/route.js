import { currentUser } from '../../../../lib/auth.js';
import { finishConnect } from '../../../../lib/gmail.js';

export async function GET(req) {
  const url = new URL(req.url);
  const who = await currentUser();
  if (!who) return Response.redirect(new URL('/login?next=/settings', req.url), 303);
  const back = (k, v) => Response.redirect(new URL(`/settings?${k}=${encodeURIComponent(v)}`, req.url), 303);
  if (url.searchParams.get('error')) return back('err', `Gmail not connected: ${url.searchParams.get('error')}`);
  try {
    // state=me: the signed-in partner's own Gmail (the user comes from the session, never from the URL).
    if (url.searchParams.get('state') === 'me') {
      const email = await finishConnect(url.searchParams.get('code'), url.origin, who);
      return back('ok', `Your Gmail is connected. Proposals you send now go out from ${email || 'your account'}.`);
    }
    await finishConnect(url.searchParams.get('code'), url.origin);
    return back('ok', 'Gmail connected. Inquiry emails will be sent from this account.');
  } catch (e) {
    return back('err', `Gmail not connected: ${e.message}`);
  }
}
