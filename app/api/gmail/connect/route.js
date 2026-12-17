import { currentUser } from '../../../../lib/auth.js';
import { authUrl, gmailConfigured } from '../../../../lib/gmail.js';

export async function GET(req) {
  if (!(await currentUser())) return Response.redirect(new URL('/login?next=/settings', req.url), 303);
  if (!gmailConfigured()) return Response.redirect(new URL('/settings?err=Add+GOOGLE_CLIENT_ID+and+GOOGLE_CLIENT_SECRET+in+Vercel+first', req.url), 303);
  const me = new URL(req.url).searchParams.get('me') === '1';
  return Response.redirect(authUrl(new URL(req.url).origin, me), 303);
}
