import { currentUser } from '../../../../lib/auth.js';
import { searchClients } from '../../../../lib/clients.js';

export async function GET(req) {
  if (!(await currentUser())) return Response.json({ ok: false, error: 'Signed out' }, { status: 401 });
  const q = new URL(req.url).searchParams.get('q') || '';
  return Response.json({ ok: true, hits: await searchClients(q) });
}
