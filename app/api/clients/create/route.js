import { currentUser } from '../../../../lib/auth.js';
import { query } from '../../../../lib/db.js';
import { CLIENT_TYPES } from '../../../../lib/leads.js';

// POST { name, company, email, phone, address, client_type, kind, tax_exempt, force } → the new client.
// Stops if a client with that email already exists (force: true adds it anyway).
export async function POST(req) {
  const who = await currentUser();
  if (!who) return Response.json({ ok: false, error: 'Your sign-in expired. Refresh and sign in again.' }, { status: 401 });
  const p = await req.json().catch(() => ({}));
  const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || null;
  const kind = p.kind === 'company' ? 'company' : 'individual';
  const company = clean(p.company, 200);
  const name = clean(p.name, 200) || (kind === 'company' ? company : null);
  if (!name) return Response.json({ ok: false, error: kind === 'company' ? 'Add the company name.' : 'Add a name.' }, { status: 400 });
  const email = clean(p.email, 160)?.toLowerCase() || null;
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return Response.json({ ok: false, error: "That email doesn't look right." }, { status: 400 });
  const type = CLIENT_TYPES.includes(p.client_type) ? p.client_type : null;
  if (email && !p.force) {
    const dup = (await query(`select id, case when kind = 'company' and company is not null then company else name end as name from clients where lower(email) = $1
                              union all select c.id, c.name from client_contacts x join clients c on c.id = x.client_id where lower(x.email) = $1 limit 1`, [email])).rows[0];
    if (dup) return Response.json({ ok: false, dup, error: `${dup.name} already has that email.` }, { status: 409 });
  }
  const { rows } = await query(
    `insert into clients (name, company, email, phone, address, client_type, tax_exempt, kind, source, created_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,'app',$9)
     returning *, 0 as n_inq, 0 as n_open, null::timestamptz as last_at, 0 as n_people`,
    [name, company, email, clean(p.phone, 40), clean(p.address, 300), type, !!p.tax_exempt, kind, who],
  );
  return Response.json({ ok: true, client: rows[0] });
}
