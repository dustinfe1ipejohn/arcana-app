import { signIn, COOKIE } from '../../../lib/auth.js';

const safeNext = (n) => (/^\/(leads|log|dashboard)(\/[\w-]*)*(\?[\w=&%.-]*)?$/.test(String(n || '')) ? String(n) : '/dashboard');

export async function POST(req) {
  const f = await req.formData();
  const next = safeNext(f.get('next'));
  try {
    const c = await signIn(req, f.get('name'), String(f.get('password') || ''));
    const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
    return new Response(null, { status: 303, headers: { Location: next, 'Set-Cookie': `${COOKIE}=${c.value}; Path=/; Max-Age=${c.maxAge}; HttpOnly; SameSite=Lax${secure}` } });
  } catch (e) {
    const u = new URL('/login', req.url);
    u.searchParams.set('next', next);
    u.searchParams.set('err', e.message);
    return Response.redirect(u, 303);
  }
}
