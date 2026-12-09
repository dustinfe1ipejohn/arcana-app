import { currentUser } from '../../../../lib/auth.js';
import { query } from '../../../../lib/db.js';
import { dropboxReady, st120Name, st120UploadLink, st120Saved, st120Folder } from '../../../../lib/dropbox.js';

export const runtime = 'nodejs';

// POST { op: 'link', client_id, name, size } → an upload link into the ST-120 folder, already renamed
// POST { op: 'done', client_id, path }      → saves the link on the client and marks them tax exempt
export async function POST(req) {
  const who = await currentUser();
  if (!who) return Response.json({ ok: false, error: 'Your sign-in expired. Refresh and sign in again.' }, { status: 401 });
  if (!(await dropboxReady())) return Response.json({ ok: false, error: "Dropbox isn't connected. Go to Settings → Connect Dropbox." }, { status: 503 });
  const b = await req.json().catch(() => ({}));
  const c = (await query(`select id, name, company from clients where id = $1`, [Number(b.client_id)])).rows[0];
  if (!c) return Response.json({ ok: false, error: 'Unknown client.' }, { status: 400 });
  try {
    if (b.op === 'link') {
      if (!/\.(pdf|jpe?g|png|heic|webp)$/i.test(String(b.name || ''))) return Response.json({ ok: false, error: 'Upload a PDF or a photo of the form.' }, { status: 400 });
      if (Number(b.size) > 50 * 1024 * 1024) return Response.json({ ok: false, error: 'That file is over 50 MB.' }, { status: 400 });
      return Response.json({ ok: true, ...(await st120UploadLink(st120Name(c.company && c.company !== c.name ? `${c.company} (${c.name})` : c.name, b.name))) });
    }
    if (b.op === 'done') {
      const path = String(b.path || '');
      if (!path.startsWith(st120Folder() + '/')) return Response.json({ ok: false, error: 'Bad path.' }, { status: 400 });
      const saved = await st120Saved(path);
      if (!saved) return Response.json({ ok: false, error: "Dropbox doesn't show the file yet. Try again in a moment." }, { status: 409 });
      await query(`update clients set st120 = $1, tax_exempt = true where id = $2`, [saved.url, c.id]);
      return Response.json({ ok: true, name: saved.name });
    }
    return Response.json({ ok: false, error: 'Unknown action.' }, { status: 400 });
  } catch (e) {
    console.error('st120', e);
    return Response.json({ ok: false, error: "Dropbox didn't accept that. Try again, or reconnect Dropbox in Settings." }, { status: 500 });
  }
}
