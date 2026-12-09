import { currentUser } from '../../../../lib/auth.js';
import { buildImport, saveImport } from '../../../../lib/clients.js';
import { UserError } from '../../../../lib/leads.js';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Reads the two exports, builds the merged list, and opens it for review. Nothing is loaded yet.
export async function POST(req) {
  const who = await currentUser();
  if (!who) return Response.redirect(new URL('/login?next=/clients/import', req.url), 303);
  const f = await req.formData();
  const file = (k) => { const x = f.get(k); return x && typeof x !== 'string' && x.size ? x : null; };
  try {
    const data = await buildImport(file('qbo'), file('monday'));
    const id = await saveImport(data, who);
    return Response.redirect(new URL(`/clients/import/${id}`, req.url), 303);
  } catch (e) {
    console.error(e);
    const u = new URL('/clients/import', req.url);
    u.searchParams.set('err', e instanceof UserError ? e.message : `Couldn't read those files (${e.message}). Make sure they're the Excel exports.`);
    return Response.redirect(u, 303);
  }
}
