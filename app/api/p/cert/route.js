import { proposalByToken, clientCert, UserError } from '../../../../lib/proposals.js';
import { dropboxReady, st120Name, st120UploadLink, st120Saved, st120Folder } from '../../../../lib/dropbox.js';
import { billToOf } from '../../../../lib/proposalModel.js';

export const maxDuration = 60;

// The client's tax certificate upload on their proposal page (no sign-in: the proposal token is the key).
// POST { token, op: 'link', name, size } → upload link   ·   POST { token, op: 'read', path } → read + checks
export async function POST(req) {
  const b = await req.json().catch(() => ({}));
  try {
    const p = await proposalByToken(String(b.token || ''));
    if (!p || p.status !== 'sent') return Response.json({ ok: false, error: 'This proposal can no longer take a certificate. Email it to info@arcana.work.' }, { status: 400 });
    if (!(await dropboxReady())) return Response.json({ ok: false, error: 'Uploads are not available right now. Email the certificate to info@arcana.work.' }, { status: 503 });
    if (b.op === 'link') {
      if (!/\.(pdf|jpe?g|png|webp)$/i.test(String(b.name || ''))) return Response.json({ ok: false, error: 'Upload the form as a PDF, JPG or PNG.' }, { status: 400 });
      if (Number(b.size) > 20 * 1024 * 1024) return Response.json({ ok: false, error: 'That file is over 20 MB.' }, { status: 400 });
      return Response.json({ ok: true, ...(await st120UploadLink(st120Name(billToOf(p.data) || p.name || 'Client', b.name))) });
    }
    if (b.op === 'read') {
      const path = String(b.path || '');
      if (!path.startsWith(st120Folder() + '/')) return Response.json({ ok: false, error: 'Upload the file first.' }, { status: 400 });
      let saved = await st120Saved(path);
      if (!saved) { await new Promise((z) => setTimeout(z, 1500)); saved = await st120Saved(path); }
      if (!saved) return Response.json({ ok: false, error: 'The upload has not arrived yet. Try again in a moment.' }, { status: 409 });
      return Response.json({ ok: true, ...(await clientCert(p.token, `${st120Folder()}/${saved.name}`)) });
    }
    return Response.json({ ok: false, error: 'Unknown action.' }, { status: 400 });
  } catch (e) {
    if (e instanceof UserError) return Response.json({ ok: false, error: e.message }, { status: 400 });
    console.error('client cert', e);
    return Response.json({ ok: false, error: 'We could not read that file. Try a clearer PDF, or email it to info@arcana.work.' }, { status: 500 });
  }
}
