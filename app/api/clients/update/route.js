import { currentUser } from '../../../../lib/auth.js';
import { query } from '../../../../lib/db.js';
import { CLIENT_TYPES } from '../../../../lib/leads.js';

// POST { id, patch: { name?, company?, phone?, email?, client_type? } } → the saved row. Used by the contact card on Clients.
export async function POST(req) {
  if (!(await currentUser())) return Response.json({ ok: false, error: 'Your sign-in expired. Refresh and sign in again.' }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  const id = Number(b.id);
  const p = b.patch || {};
  const sets = [], vals = [];
  const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || null;
  if ('name' in p) { const v = clean(p.name, 200); if (!v) return Response.json({ ok: false, error: 'A client needs a name.' }, { status: 400 }); sets.push('name'); vals.push(v); }
  if ('company' in p) { sets.push('company'); vals.push(clean(p.company, 200)); }
  if ('address' in p) { sets.push('address'); vals.push(clean(p.address, 300)); }
  if ('phone' in p) { sets.push('phone'); vals.push(clean(p.phone, 40)); }
  if ('email' in p) {
    const v = clean(p.email, 160)?.toLowerCase() || null;
    if (v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) return Response.json({ ok: false, error: "That email doesn't look right." }, { status: 400 });
    sets.push('email'); vals.push(v);
  }
  if ('notes' in p) { sets.push('notes'); vals.push(String(p.notes ?? '').replace(/\r\n/g, '\n').trim().slice(0, 4000) || null); }
  if ('tags' in p) {
    const t = [...new Set((Array.isArray(p.tags) ? p.tags : []).map((x) => clean(x, 40)).filter(Boolean))].slice(0, 20);
    sets.push('tags'); vals.push(t);
  }
  if ('tax_exempt' in p) { sets.push('tax_exempt'); vals.push(!!p.tax_exempt); }
  if ('kind' in p) { sets.push('kind'); vals.push(['company', 'individual'].includes(p.kind) ? p.kind : null); }
  if ('client_type' in p) { sets.push('client_type'); vals.push(CLIENT_TYPES.includes(p.client_type) ? p.client_type : null); }
  if (!id || !sets.length) return Response.json({ ok: false, error: 'Nothing to save.' }, { status: 400 });
  const { rows } = await query(
    `update clients set ${sets.map((s, i) => `${s} = $${i + 1}`).join(', ')} where id = $${sets.length + 1} returning *`,
    [...vals, id],
  );
  if (!rows[0]) return Response.json({ ok: false, error: 'That client no longer exists.' }, { status: 404 });
  return Response.json({ ok: true, client: rows[0] });
}
