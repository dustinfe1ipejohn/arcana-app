import { cookies } from 'next/headers';
import { currentUser } from '../../../../lib/auth.js';
import { qboFinishConnect } from '../../../../lib/qbo.js';

export async function GET(req) {
  const url = new URL(req.url);
  if (!(await currentUser())) return Response.redirect(new URL('/login?next=/settings', req.url), 303);
  const back = (k, v) => Response.redirect(new URL(`/settings?${k}=${encodeURIComponent(v)}`, req.url), 303);
  const jar = await cookies();
  const state = jar.get('qbo_state')?.value;
  jar.delete('qbo_state');
  if (url.searchParams.get('error')) return back('err', `QuickBooks not connected: ${url.searchParams.get('error')}`);
  if (!state || state !== url.searchParams.get('state')) return back('err', 'QuickBooks not connected: the sign-in link expired. Try again.');
  try {
    await qboFinishConnect(url.searchParams.get('code'), url.searchParams.get('realmId'), url.origin);
    return back('ok', 'QuickBooks connected. Signed proposals will create the deposit invoice.');
  } catch (e) {
    return back('err', `QuickBooks not connected: ${e.message}`);
  }
}
