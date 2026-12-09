import { currentUser } from '../../../../lib/auth.js';
import { commitImport, updateClient, deleteClients } from '../../../../lib/clients.js';
import { UserError } from '../../../../lib/leads.js';

// Two kinds of posts: load a reviewed import, or change one client (save, mark reviewed, delete).
export async function POST(req) {
  const who = await currentUser();
  if (!who) return Response.redirect(new URL('/login?next=/clients', req.url), 303);
  const f = await req.formData();
  const go = (path, k, v) => { const u = new URL(path, req.url); u.searchParams.set(k, v); return Response.redirect(u, 303); };
  const importId = Number(f.get('import_id'));
  const clientId = Number(f.get('client_id'));
  try {
    if (importId) {
      const n = await commitImport(importId, who);
      return go('/clients', 'ok', `${n} clients loaded. The ones marked "Check" need a look.`);
    }
    if (f.get('op') === 'delete_many') {
      const r = await deleteClients(f.getAll('ids'));
      const back = String(f.get('back') || '/clients');
      const safe = /^\/clients(\?[\w=&%.+-]*)?$/.test(back) ? back : '/clients';
      return go(safe, 'ok', `${r.deleted} deleted.${r.kept.length ? ` Kept ${r.kept.join(', ')} (they have inquiries).` : ''}`);
    }
    if (clientId) {
      await updateClient(clientId, f);
      if (f.get('op') === 'delete') return go('/clients?review=1', 'ok', 'Client deleted.');
      return go(f.get('back') === 'list' ? '/clients?review=1' : `/clients/${clientId}`, 'ok', 'Saved.');
    }
    throw new UserError('Nothing to do.');
  } catch (e) {
    if (!(e instanceof UserError)) console.error(e);
    const back = importId ? `/clients/import/${importId}` : clientId ? `/clients/${clientId}` : '/clients';
    return go(back, 'err', e instanceof UserError ? e.message : 'Something went wrong; nothing was changed.');
  }
}
