import { currentUser } from '../../../../lib/auth.js';
import { UserError } from '../../../../lib/leads.js';
import { payInfoPdf, savePayInfo } from '../../../../lib/payments.js';

export const runtime = 'nodejs';

const back = (req, k, v) => { const u = new URL('/settings', req.url); u.searchParams.set(k, v); return Response.redirect(u, 303); };

// Settings → Payment info: upload the PDF clients get when they pick bank transfer or Zelle.
export async function POST(req) {
  const who = await currentUser();
  if (!who) return back(req, 'err', 'Your sign-in expired. Sign in again.');
  try {
    const file = (await req.formData()).get('file');
    if (!file || typeof file === 'string') throw new UserError('Pick the PDF to upload.');
    await savePayInfo(Buffer.from(await file.arrayBuffer()), file.name, who);
    return back(req, 'ok', 'Payment info PDF saved. Clients who pick bank transfer or Zelle get this file.');
  } catch (e) {
    if (e instanceof UserError) return back(req, 'err', e.message);
    console.error('payinfo', e);
    return back(req, 'err', 'The upload did not save. Try again.');
  }
}

// Open the current PDF (signed-in team only).
export async function GET() {
  if (!(await currentUser())) return new Response('Sign in first.', { status: 401 });
  const pdf = await payInfoPdf();
  if (!pdf) return new Response('No payment info PDF uploaded yet.', { status: 404 });
  return new Response(pdf, { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="ARCANA Payment Information.pdf"', 'Cache-Control': 'no-store' } });
}
