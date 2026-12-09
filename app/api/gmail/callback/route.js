import { currentUser } from '../../../../lib/auth.js';
import { finishConnect } from '../../../../lib/gmail.js';

export async function GET(req) {
  const url = new URL(req.url);
  if (!(await currentUser())) return Response.redirect(new URL('/login?next=/settings', req.url), 303);
  const back = (k, v) => Response.redirect(new URL(`/settings?${k}=${encodeURIComponent(v)}`, req.url), 303);
  if (url.searchParams.get('error')) return back('err', `Gmail not connected: ${url.searchParams.get('error')}`);
  try {
    await finishConnect(url.searchParams.get('code'), url.origin);
    return back('ok', 'Gmail connected. Inquiry emails will be sent from this account.');
  } catch (e) {
    return back('err', `Gmail not connected: ${e.message}`);
  }
}
