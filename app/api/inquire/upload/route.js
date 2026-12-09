import { UserError } from '../../../../lib/leads.js';
import { ipHash, rateLimit, verifyTurnstile, checkUploadList, newTicket } from '../../../../lib/inquiry.js';
import { dropboxReady, uploadLinks } from '../../../../lib/dropbox.js';

export const runtime = 'nodejs';
export const maxDuration = 30;

// POST /api/inquire/upload { files: [{ name, size, kind }], token }
// Runs the spam check, then hands back one Dropbox upload link per file and a signed ticket
// the form sends with the inquiry. The files themselves never pass through this server.
export async function POST(req) {
  try {
    if (!(await dropboxReady())) return Response.json({ ok: false, error: 'Large uploads are not available right now. Email your files to info@arcana.work.' }, { status: 503 });
    const body = await req.json().catch(() => ({}));
    const names = checkUploadList(body.files);
    const hash = ipHash(req);
    await rateLimit(hash, 'upload');
    await verifyTurnstile(body.token, req);
    const { batch, ticket } = newTicket();
    const links = await uploadLinks(batch, names);
    return Response.json({ ok: true, ticket, links });
  } catch (e) {
    if (e instanceof UserError) return Response.json({ ok: false, error: e.message }, { status: 400 });
    console.error(e);
    return Response.json({ ok: false, error: 'Uploads are not working right now. Send the form without files and email them to info@arcana.work.' }, { status: 500 });
  }
}
