import { currentUser } from '../../../../lib/auth.js';
import { ModelError, shareModel } from '../../../../lib/models.js';

export const runtime = 'nodejs';

// Project card → 3D model review → Share: a client link for one .glb, emailed when an address is given.
export async function POST(req) {
  const who = await currentUser();
  if (!who) return Response.json({ ok: false, error: 'Signed out. Reload the page.' }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  try {
    return Response.json({ ok: true, ...(await shareModel(Number(b.id), b.file, b.to, who, b.kind === 'drawings' ? 'drawings' : 'model')) });
  } catch (e) {
    if (e instanceof ModelError) return Response.json({ ok: false, error: e.message }, { status: 400 });
    console.error('share model', e);
    return Response.json({ ok: false, error: `Could not share it: ${e.message}` }, { status: 500 });
  }
}
