import { currentUser } from '../../../../lib/auth.js';
import { finishDropboxConnect } from '../../../../lib/dropbox.js';

export async function GET(req) {
  const url = new URL(req.url);
  if (!(await currentUser())) return Response.redirect(new URL('/login?next=/settings', req.url), 303);
  const back = (k, v) => Response.redirect(new URL(`/settings?${k}=${encodeURIComponent(v)}`, req.url), 303);
  if (url.searchParams.get('error')) return back('err', `Dropbox not connected: ${url.searchParams.get('error_description') || url.searchParams.get('error')}`);
  try {
    await finishDropboxConnect(url.searchParams.get('code'), url.origin);
    return back('ok', 'Dropbox connected.');
  } catch (e) {
    return back('err', `Dropbox not connected: ${e.message}`);
  }
}
