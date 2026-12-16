import { signInByLink, COOKIE } from '../../../../../lib/auth.js';

export const dynamic = 'force-dynamic';

// A personal one-tap link (log.arcana.work/in/<name>/<key>): signs this phone in and opens the log.
export async function GET(req, { params }) {
  const { who, key } = await params;
  const url = new URL(req.url);
  const home = new URL('/log', req.url);
  try {
    const c = await signInByLink(req, who, key);
    const secure = url.protocol === 'https:' ? '; Secure' : '';
    return new Response(null, { status: 303, headers: { Location: home.pathname, 'Set-Cookie': `${COOKIE}=${c.value}; Path=/; Max-Age=${c.maxAge}; HttpOnly; SameSite=Lax${secure}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  } catch (e) {
    const u = new URL('/login', req.url);
    u.searchParams.set('next', '/log');
    u.searchParams.set('err', e.message);
    return Response.redirect(u, 303);
  }
}
