import { COOKIE } from '../../../lib/auth.js';

export async function POST() {
  return new Response(null, { status: 303, headers: { Location: '/login', 'Set-Cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax` } });
}
