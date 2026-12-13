import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { currentUser } from '../../../../lib/auth.js';
import { qboAuthUrl, qboConfigured } from '../../../../lib/qbo.js';

export async function GET(req) {
  if (!(await currentUser())) return Response.redirect(new URL('/login?next=/settings', req.url), 303);
  if (!qboConfigured()) return Response.redirect(new URL('/settings?err=Add+QBO_CLIENT_ID+and+QBO_CLIENT_SECRET+in+Vercel+first', req.url), 303);
  const state = crypto.randomBytes(16).toString('hex');
  (await cookies()).set('qbo_state', state, { httpOnly: true, secure: true, sameSite: 'lax', maxAge: 600, path: '/' });
  return Response.redirect(qboAuthUrl(new URL(req.url).origin, state), 303);
}
