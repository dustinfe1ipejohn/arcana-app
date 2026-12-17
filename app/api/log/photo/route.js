import { currentUser } from '../../../../lib/auth.js';
import { savePhoto, photoFile, LogError, MAX_PHOTO } from '../../../../lib/log.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// GET ?id=12 (preview) or ?id=12&full=1: a photo from the log.
export async function GET(req) {
  if (!(await currentUser())) return new Response('Signed out', { status: 401 });
  const u = new URL(req.url);
  try {
    const buf = await photoFile(Number(u.searchParams.get('id')), u.searchParams.get('full') === '1');
    if (!buf) return new Response('Not found', { status: 404 });
    return new Response(buf, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' } });
  } catch (e) { console.error(e); return new Response('Could not load the photo', { status: 502 }); }
}

// POST multipart: image (JPEG, shrunk on the phone), thumb, kind, id, cid, noteCid, at, photoKind, w, h.
export async function POST(req) {
  const who = await currentUser();
  if (!who) return Response.json({ error: 'Signed out. Reload the page to sign in again.' }, { status: 401 });
  try {
    const f = await req.formData();
    const img = f.get('image'), th = f.get('thumb');
    if (!img || typeof img === 'string') throw new LogError('No photo came through.');
    if (img.size > MAX_PHOTO) throw new LogError('That photo is too big.');
    const r = await savePhoto({
      who, kind: String(f.get('kind')), id: Number(f.get('id')), cid: String(f.get('cid') || '') || null, noteCid: String(f.get('noteCid') || '') || null,
      at: String(f.get('at') || ''), photoKind: String(f.get('photoKind') || ''), w: f.get('w'), h: f.get('h'),
      shared: f.get('shared') === '1' ? true : f.get('shared') === '0' ? false : undefined,
      buf: Buffer.from(await img.arrayBuffer()), thumb: th && typeof th !== 'string' ? Buffer.from(await th.arrayBuffer()) : null,
    });
    return Response.json({ photo: r });
  } catch (e) {
    if (e instanceof LogError) return Response.json({ error: e.message }, { status: 400 });
    console.error(e);
    return Response.json({ error: 'The photo could not be saved. It is still on this phone and will be sent again.' }, { status: 500 });
  }
}
