import { currentUser } from '../../../../lib/auth.js';
import { query } from '../../../../lib/db.js';
import { SLOTS, ensureProjectFolder } from '../../../../lib/projects.js';
import { downloadFile, uploadLinksTo } from '../../../../lib/dropbox.js';

const TYPES = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', glb: 'model/gltf-binary', txt: 'text/plain' };
const folderOf = async (id) => (await query(`select dropbox_folder from projects where id = $1`, [id])).rows[0]?.dropbox_folder || null;

// Opens one file from the job's Dropbox folder in the browser (PDFs and pictures show inline).
export async function GET(req) {
  if (!(await currentUser())) return new Response('Signed out', { status: 401 });
  const u = new URL(req.url);
  const id = Number(u.searchParams.get('id'));
  const rel = String(u.searchParams.get('path') || '');
  const root = Number.isInteger(id) ? await folderOf(id) : null;
  // Only files inside this job's folder; no climbing out of it.
  if (!root || !rel || rel.includes('..') || rel.startsWith('/')) return new Response('Not found', { status: 404 });
  try {
    const buf = await downloadFile(`${root}/${rel}`);
    const name = rel.split('/').pop();
    const ext = (name.split('.').pop() || '').toLowerCase();
    return new Response(buf, { headers: {
      'Content-Type': TYPES[ext] || 'application/octet-stream',
      'Content-Disposition': `${TYPES[ext] && ext !== 'glb' ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Cache-Control': 'private, no-store',
    } });
  } catch (e) {
    console.error(e);
    return new Response('That file could not be opened from Dropbox.', { status: 404 });
  }
}

// Upload links for a milestone's folder: the browser sends the files straight to Dropbox.
export async function POST(req) {
  if (!(await currentUser())) return Response.json({ error: 'Signed out. Reload the page.' }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  const slot = SLOTS[b.slot];
  const names = Array.isArray(b.names) ? b.names.map(String).filter(Boolean).slice(0, 20) : [];
  if (!slot?.upload || !names.length) return Response.json({ error: 'Nothing to upload.' }, { status: 400 });
  let root = null;
  try { root = Number.isInteger(Number(b.id)) ? await ensureProjectFolder(Number(b.id), await currentUser()) : null; }
  catch (e) { return Response.json({ error: e.message }, { status: 400 }); }
  if (!root) return Response.json({ error: 'That project no longer exists.' }, { status: 400 });
  try {
    return Response.json({ links: await uploadLinksTo(`${root}/${slot.dir}`, names) });
  } catch (e) {
    console.error(e);
    return Response.json({ error: 'Dropbox would not take the upload. Check the Dropbox connection in Settings.' }, { status: 502 });
  }
}
