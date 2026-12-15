import crypto from 'node:crypto';
import { query } from '../../../../lib/db.js';
import { readCertBuffer, certMedia } from '../../../../lib/certs.js';
import { checkCert } from '../../../../lib/proposalModel.js';

export const maxDuration = 60;
const PER_HOUR = 8;

// The public inquiry form checks a tax certificate as soon as it's attached: Claude reads it, and the visitor
// sees any problem before they send. Capped per visitor so the form can't be used to run up reads.
export async function POST(req) {
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  const hash = crypto.createHash('sha256').update(ip + (process.env.SESSION_SECRET || '')).digest('hex').slice(0, 32);
  try {
    const n = (await query(`select count(*)::int as n from cert_reads where ip = $1 and at > now() - interval '1 hour'`, [hash])).rows[0].n;
    if (n >= PER_HOUR) return Response.json({ ok: false, error: 'Too many certificates checked from here. Attach it and send; we will check it ourselves.' }, { status: 429 });
    const form = await req.formData();
    const f = form.get('file');
    if (!f || typeof f === 'string') return Response.json({ ok: false, error: 'No file.' }, { status: 400 });
    if (f.size > 4 * 1024 * 1024) return Response.json({ ok: true, skipped: 'This file is too big to check here (over 4 MB). Send it anyway and we will check it.' });
    const media = certMedia(f.name);
    if (!media) return Response.json({ ok: false, error: 'Please attach the certificate as a PDF, JPG or PNG.' }, { status: 400 });
    await query(`insert into cert_reads (ip) values ($1)`, [hash]);
    await query(`delete from cert_reads where at < now() - interval '1 day'`).catch(() => {});
    const cert = await readCertBuffer(Buffer.from(await f.arrayBuffer()), media);
    const billTo = String(form.get('company') || '').trim() || String(form.get('name') || '').trim();
    const issues = checkCert(cert, billTo).map((x) => ({ block: x.block, text: x.text.replace(/this proposal bills/, 'you entered').split(' Bill the purchaser')[0] }));
    return Response.json({ ok: true, cert, issues });
  } catch (e) {
    console.error('inquire cert', e);
    return Response.json({ ok: true, skipped: 'We could not check it automatically. Send it anyway and we will review it.' });
  }
}
