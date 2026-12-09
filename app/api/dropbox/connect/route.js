import { currentUser } from '../../../../lib/auth.js';
import { dropboxAuthUrl, dropboxConfigured } from '../../../../lib/dropbox.js';

export async function GET(req) {
  if (!(await currentUser())) return Response.redirect(new URL('/login?next=/settings', req.url), 303);
  if (!dropboxConfigured()) return Response.redirect(new URL('/settings?err=Add+DROPBOX_APP_KEY+and+DROPBOX_APP_SECRET+in+Vercel+first', req.url), 303);
  return Response.redirect(dropboxAuthUrl(new URL(req.url).origin), 303);
}
