import { currentUser, linkKey } from '../../../lib/auth.js';
import { logData, saveText, updateNote, deleteNote, addShopThread, finishShopThread, addInquiry, sharePhotos, LogError } from '../../../lib/log.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const signedOut = () => Response.json({ error: 'Signed out. Reload the page to sign in again.' }, { status: 401 });

// GET: threads for the three tabs, plus the last three weeks of notes (for the log and the week report).
export async function GET() {
  const who = await currentUser();
  if (!who) return signedOut();
  return Response.json({ who, myLink: `/in/${who.toLowerCase()}/${linkKey(who)}`, ...(await logData()) });
}

// POST JSON { op, ... }: note | update | delete | shop | shopDone | inquiry
export async function POST(req) {
  const who = await currentUser();
  if (!who) return signedOut();
  let b;
  try { b = await req.json(); } catch { return Response.json({ error: 'Bad request.' }, { status: 400 }); }
  try {
    switch (b.op) {
      case 'note': return Response.json({ note: await saveText({ who, kind: b.kind, id: Number(b.id), cid: b.cid, at: b.at, text: b.text, tags: b.tags, photoKind: b.photoKind }) });
      case 'update': return Response.json({ note: await updateNote(Number(b.id), who, { tags: b.tags, date: b.date }) });
      case 'delete': await deleteNote(Number(b.id)); return Response.json({ ok: true });
      case 'share': await sharePhotos(b.noteCid, !!b.shared); return Response.json({ ok: true });
      case 'shop': return Response.json({ thread: await addShopThread(b.title, who) });
      case 'shopDone': await finishShopThread(Number(b.id)); return Response.json({ ok: true });
      case 'inquiry': {
        const r = await addInquiry({ name: b.name, phone: b.phone, what: b.what, force: !!b.force }, who);
        return Response.json(r.dup ? { dup: r.dup } : { thread: r });
      }
      default: return Response.json({ error: 'Unknown request.' }, { status: 400 });
    }
  } catch (e) {
    if (e instanceof LogError || e?.constructor?.name === 'UserError') return Response.json({ error: e.message }, { status: 400 });
    console.error(e);
    return Response.json({ error: 'Something went wrong; nothing was saved.' }, { status: 500 });
  }
}
