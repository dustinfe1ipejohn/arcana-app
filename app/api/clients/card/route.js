import { currentUser } from '../../../../lib/auth.js';
import { query } from '../../../../lib/db.js';

// GET ?id= → the client's inquiries, for the contact card on Clients.
export async function GET(req) {
  if (!(await currentUser())) return Response.json({ ok: false }, { status: 401 });
  const id = Number(new URL(req.url).searchParams.get('id'));
  const { rows } = await query(`select ref, stage, project_name, created_at from inquiries where client_id = $1 order by created_at desc limit 20`, [id]);
  const people = await query(`select id, name, role, email, phone from client_contacts where client_id = $1 order by id`, [id]);
  return Response.json({ ok: true, inquiries: rows, people: people.rows });
}
