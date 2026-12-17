import { currentUser } from '../../../../lib/auth.js';
import { saveVoice, LogError, MAX_AUDIO } from '../../../../lib/log.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// POST multipart: audio, kind, id, cid, at, ms, [tags as JSON]. Saves the note, then transcribes it and saves the
// audio to Dropbox side by side, and answers with the finished note (or the note still waiting, if that failed).
export async function POST(req) {
  const who = await currentUser();
  if (!who) return Response.json({ error: 'Signed out. Reload the page to sign in again.' }, { status: 401 });
  try {
    const f = await req.formData();
    const file = f.get('audio');
    if (!file || typeof file === 'string') throw new LogError('No audio came through.');
    if (file.size > MAX_AUDIO) throw new LogError('That recording is too long. Keep voice notes under a minute.');
    let tags = null;
    try { tags = f.get('tags') ? JSON.parse(String(f.get('tags'))) : null; } catch {}
    const note = await saveVoice({
      who, kind: String(f.get('kind')), id: Number(f.get('id')), cid: String(f.get('cid') || '') || null, at: String(f.get('at') || ''),
      mime: file.type || 'audio/mp4', buf: Buffer.from(await file.arrayBuffer()), durationMs: Number(f.get('ms')) || null, tags, photoKind: String(f.get('photoKind') || ''),
    });
    return Response.json({ note });
  } catch (e) {
    if (e instanceof LogError) return Response.json({ error: e.message }, { status: 400 });
    console.error(e);
    return Response.json({ error: 'The recording could not be saved. It is still on this phone and will be sent again.' }, { status: 500 });
  }
}
