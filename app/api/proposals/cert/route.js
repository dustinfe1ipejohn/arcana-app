import { currentUser } from '../../../../lib/auth.js';
import { dropboxReady, st120Name, st120UploadLink, st120Saved, st120Folder, inquiryRoot } from '../../../../lib/dropbox.js';
import { readCert, certPathFromUrl, logCertAccepted } from '../../../../lib/certs.js';
import { checkCert } from '../../../../lib/proposalModel.js';

export const maxDuration = 60;

// POST { op: 'link', name, size, billTo }   → upload link in the certificate folder
// POST { op: 'read', path | url, billTo }    → what Claude read, plus the checks
// POST { op: 'accept', ref, cert, billTo }   → accepted (only with no blocking problems), logged on the ticket
export async function POST(req) {
  const who = await currentUser();
  if (!who) return Response.json({ ok: false, error: 'Your sign-in expired. Refresh and sign in again.' }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  const billTo = String(b.billTo || '').trim();
  try {
    if (b.op === 'accept') {
      const c = b.cert || {};
      if (!String(c.path || '').startsWith(st120Folder() + '/') && !String(c.path || '').startsWith(inquiryRoot() + '/')) return Response.json({ ok: false, error: 'Read the certificate first.' }, { status: 400 });
      const block = checkCert(c, billTo).find((x) => x.block);
      if (block) return Response.json({ ok: false, error: block.text }, { status: 400 });
      const acceptedAt = new Date().toISOString();
      await logCertAccepted(String(b.ref || ''), who, c);
      return Response.json({ ok: true, acceptedBy: who, acceptedAt });
    }
    if (!(await dropboxReady())) return Response.json({ ok: false, error: "Dropbox isn't connected (Settings)." }, { status: 503 });
    if (b.op === 'link') {
      if (!/\.(pdf|jpe?g|png|webp)$/i.test(String(b.name || ''))) return Response.json({ ok: false, error: 'Upload the form as a PDF, JPG or PNG.' }, { status: 400 });
      if (Number(b.size) > 20 * 1024 * 1024) return Response.json({ ok: false, error: 'That file is over 20 MB.' }, { status: 400 });
      return Response.json({ ok: true, ...(await st120UploadLink(st120Name(billTo || 'Client', b.name))) });
    }
    if (b.op === 'read') {
      let path = b.url ? certPathFromUrl(b.url) : String(b.path || '');
      if (!path) return Response.json({ ok: false, error: "Can't find that file in Dropbox." }, { status: 400 });
      if (!b.url) {
        let saved = await st120Saved(path);
        if (!saved) { await new Promise((z) => setTimeout(z, 1500)); saved = await st120Saved(path); }
        if (!saved) return Response.json({ ok: false, error: "Dropbox doesn't show the file yet. Try again in a moment." }, { status: 409 });
        path = `${st120Folder()}/${saved.name}`;
      }
      const cert = await readCert(path);
      return Response.json({ ok: true, cert, checks: checkCert(cert, billTo) });
    }
    return Response.json({ ok: false, error: 'Unknown action.' }, { status: 400 });
  } catch (e) {
    console.error('cert', e);
    return Response.json({ ok: false, error: String(e.message || e).slice(0, 300) }, { status: 500 });
  }
}
