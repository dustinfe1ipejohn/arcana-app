// Tax certificates on proposals. The form is uploaded to the ST-120 folder in Dropbox; Claude reads it
// (form type, purchaser, Certificate of Authority number, seller, date, signature); checkCert compares it with
// the proposal's Bill to; a partner accepts it. Acceptance is logged on the ticket and on the client card.
import { query } from './db.js';
import { downloadFile, st120Folder, folderUrl, inquiryRoot } from './dropbox.js';

const MEDIA = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };

export const certPathFromUrl = (url) => {
  const name = decodeURIComponent((String(url).match(/[?&]preview=([^&]+)/) || [])[1] || '');
  return name ? `${st120Folder()}/${name}` : null;
};

export const certMedia = (name) => MEDIA[(String(name).match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase()] || null;

export async function readCert(path) {
  if (!path.startsWith(st120Folder() + '/') && !path.startsWith(inquiryRoot() + '/')) throw new Error('That file is not in a tax certificate or inquiry folder.');
  const media = certMedia(path);
  if (!media) throw new Error('Upload the form as a PDF, JPG or PNG (iPhone HEIC photos cannot be read: set the camera to "Most Compatible" or screenshot it).');
  const buf = await downloadFile(path);
  const name = path.slice(path.lastIndexOf('/') + 1);
  const url = path.startsWith(st120Folder() + '/') ? `${folderUrl(st120Folder())}?preview=${encodeURIComponent(name)}` : `${folderUrl(path.slice(0, path.lastIndexOf('/')))}?preview=${encodeURIComponent(name)}`;
  return { ...(await readCertBuffer(buf, media)), path, name, url };
}

// Reads a certificate from its bytes (used by the inquiry form before the file reaches Dropbox).
export async function readCertBuffer(buf, media) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY is not set in Vercel, so the form cannot be read.');
  if (!media) throw new Error('Upload the form as a PDF, JPG or PNG.');
  if (buf.length > 20 * 1024 * 1024) throw new Error('That file is too big to read (over 20 MB).');
  const block = media === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: media, data: buf.toString('base64') } }
    : { type: 'image', source: { type: 'base64', media_type: media, data: buf.toString('base64') } };
  const prompt = `This should be a New York State sales tax exemption certificate given to a seller. Read it and reply with JSON only, no other text:
{"type": "ST-120" | "ST-124" | "ST-119.1" | "other", "purchaser": "purchaser's name exactly as written (for ST-124: the customer / property owner)", "address": "purchaser's address", "coa": "purchaser's sales tax Certificate of Authority / identification number, or empty", "seller": "seller or contractor name as written", "date": "date prepared as YYYY-MM-DD, or empty", "signed": true | false, "blanket": true | false}
Use empty strings for anything you cannot read. Do not guess.`;
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: process.env.ANTHROPIC_CERT_MODEL || 'claude-sonnet-5-5', max_tokens: 500, messages: [{ role: 'user', content: [block, { type: 'text', text: prompt }] }] }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Claude could not read the form: ${j.error?.message || res.status}`);
  const text = (j.content || []).map((c) => c.text || '').join('');
  const m = text.match(/\{[\s\S]*\}/);
  let o = {};
  try { o = JSON.parse(m ? m[0] : '{}'); } catch { throw new Error('Claude could not make sense of the form. Try a clearer scan.'); }
  const str = (v) => String(v ?? '').trim().slice(0, 200);
  return {
    type: str(o.type).toUpperCase().replace(/^ST(\d)/, 'ST-$1'), purchaser: str(o.purchaser), address: str(o.address), coa: str(o.coa),
    seller: str(o.seller), date: /^\d{4}-\d{2}-\d{2}$/.test(str(o.date)) ? str(o.date) : '', signed: o.signed === true ? true : o.signed === false ? false : null,
    readAt: new Date().toISOString(),
  };
}

export async function logCertAccepted(ref, who, c) {
  const lead = (await query(`select id, client_id from inquiries where ref = $1`, [ref])).rows[0];
  if (!lead) return;
  await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,$2,'note',$3)`,
    [lead.id, who, `Tax certificate accepted: ${c.type} from ${c.purchaser}${c.coa ? ` (Certificate of Authority ${c.coa})` : ''}${c.date ? `, dated ${c.date}` : ''} · ${c.name}`]);
  if (lead.client_id) await query(`update clients set st120 = coalesce(st120, $1), tax_exempt = true where id = $2`, [c.url, lead.client_id]);
}
