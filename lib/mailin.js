// Email inquiries: anything sent or forwarded to inquire@arcana.work (an alias that lands in the connected
// Gmail) becomes an inquiry in New. Runs every 5 minutes (Vercel cron) and from Settings → Check now.
//
// For each new email:
//  - finds the original sender in the "Forwarded message" block (or the sender, if they wrote in directly)
//  - asks Claude to read the signature (name, company, phone, title) and name the project; simple rules if that fails
//  - saves the inquiry (client linked by email, 24-hour callback clock), the email's attachments to Dropbox,
//    the intake PDF, then emails you both and sends the client the usual confirmation
//  - labels the email "Arcana Added" in Gmail so it is never added twice
import { query } from './db.js';
import { gmailGet, labelId, addLabel, gmailCanRead } from './gmail.js';
import { saveInquiry, intakePdf, sendInquiryEmails, CLIENT_TYPES, defaultOwner } from './inquiry.js';
import { dropboxReady, expandZips, isZip, moveUploads, putFile, thumbnails } from './dropbox.js';

export const mailAddress = () => (process.env.MAILIN_ADDRESS || 'inquire@arcana.work').toLowerCase();
const STAFF = () => (process.env.STAFF_DOMAINS || 'arcana.work,arcanametals.com').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const FREEMAIL = /^(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|me|mac|aol|proton|protonmail|pm|hey|fastmail|comcast|verizon|optonline|att)\./i;
const LABEL = 'Arcana Added';
const MAX_PER_RUN = 5;

async function getSetting(k) { const { rows } = await query(`select value from settings where key = $1`, [k]); return rows[0]?.value ?? null; }
async function setSetting(k, v) { await query(`insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [k, v]); }
export async function lastMailRun() { try { return JSON.parse((await getSetting('mailin_last')) || 'null'); } catch { return null; } }

// ---------- Reading a Gmail message ----------
const b64url = (s) => Buffer.from(String(s || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const header = (m, name) => (m.payload?.headers || []).find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';
const parseAddr = (s) => {
  const t = String(s || '').replace(/[*_]/g, '').trim();
  const m = t.match(/[^\s<>"'[\]():,;]+@[^\s<>"'[\]():,;]+\.[a-z]{2,}/i);
  if (!m) return { name: t.replace(/["']/g, '').trim(), email: '' };
  const name = t.slice(0, m.index).replace(/mailto:/i, '').replace(/[<>[\]"']/g, '').trim();
  return { name, email: m[0].toLowerCase() };
};
const htmlText = (h) => String(h)
  .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
  .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h\d|blockquote)>/gi, '\n')
  .replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');

function walk(part, out) {
  const disp = (part.headers || []).find((h) => h.name.toLowerCase() === 'content-disposition')?.value || '';
  const cid = (part.headers || []).some((h) => h.name.toLowerCase() === 'content-id');
  if (part.filename && part.body?.attachmentId) {
    out.files.push({ filename: part.filename, type: part.mimeType, id: part.body.attachmentId, size: part.body.size || 0, inline: cid || /^inline/i.test(disp) });
  } else if (part.mimeType === 'text/plain' && part.body?.data && !out.plain) out.plain = b64url(part.body.data).toString('utf8');
  else if (part.mimeType === 'text/html' && part.body?.data && !out.html) out.html = b64url(part.body.data).toString('utf8');
  (part.parts || []).forEach((p) => walk(p, out));
  return out;
}

// Splits a forward into the forwarder's own note, the original sender and the original message.
const FWD = /^\s*(?:-{2,}\s*Forwarded message\s*-{2,}|Begin forwarded message:|-{2,}\s*Original Message\s*-{2,})\s*$/im;
function splitForward(text) {
  const t = text.replace(/\r\n/g, '\n');
  let at = t.search(FWD);
  let start = at >= 0 ? t.indexOf('\n', at) + 1 : -1;
  if (at < 0) { // Outlook: a "From: … / Sent: …" block with no marker line
    const m = t.match(/^\s*\**From:\**\s.+\n\s*\**(?:Sent|Date):\**/im);
    if (!m) return null;
    at = m.index; start = m.index;
  }
  const note = t.slice(0, at).trim();
  const rest = t.slice(start).replace(/^\s*\n/, '');
  const lines = rest.split('\n');
  const head = {};
  let i = 0;
  for (; i < lines.length && i < 14; i++) {
    const l = lines[i].replace(/^[>\s]+/, '').replace(/\*/g, '').trim();
    if (!l) { if (Object.keys(head).length) { i++; break; } continue; }
    const m = l.match(/^(From|Date|Sent|Subject|To|Cc|Reply-To):\s*(.*)$/i);
    if (!m) { if (Object.keys(head).length) break; continue; }
    head[m[1].toLowerCase()] = m[2];
  }
  if (!head.from) return null;
  return { note, from: parseAddr(head.from), subject: head.subject || '', body: lines.slice(i).join('\n').trim() };
}

// ---------- Reading the signature ----------
const cleanSubject = (s) => String(s || '').replace(/^\s*((re|fw|fwd|aw|wg)\s*:\s*)+/i, '').trim();
const PHONE = /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/;
function byRules(from, subject, body) {
  const tail = body.split('\n').slice(-25).join('\n');
  const phone = (tail.match(PHONE) || body.match(PHONE) || [''])[0].trim();
  const domain = (from.email.split('@')[1] || '').toLowerCase();
  const company = domain && !FREEMAIL.test(domain) && !STAFF().includes(domain)
    ? domain.split('.').slice(-2, -1)[0].replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : '';
  return { name: from.name, company, phone, title: '', projectName: cleanSubject(subject), address: '', neededBy: '', clientType: '' };
}

async function byClaude(from, subject, body) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const prompt = `This is a project inquiry email sent to ARCANA, a custom metal and wood fabrication shop in Brooklyn.
Read it and return ONLY a JSON object with these keys (empty string when unknown, never guess wildly):
"name": the sender's full name, from the signature or the From line
"company": the sender's company or studio, from the signature or email domain (not ARCANA)
"phone": the sender's phone number as written
"title": the sender's job title
"project_name": a short name for the project, 2 to 6 words (e.g. "Steel stair railing")
"address": the project site address if one is given
"needed_by": a deadline if one is stated, as YYYY-MM-DD
"client_type": one of ${CLIENT_TYPES.map((t) => `"${t}"`).join(', ')}, or "" if unclear

From: ${from.name} <${from.email}>
Subject: ${subject}

${body.slice(0, 6000)}`;
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5', max_tokens: 400, messages: [{ role: 'user', content: prompt }] }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Claude: ${j.error?.message || res.status}`);
  const text = (j.content || []).map((c) => c.text || '').join('');
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Claude did not return JSON');
  const o = JSON.parse(m[0]);
  const s = (v, n = 200) => String(v ?? '').trim().slice(0, n);
  return {
    name: s(o.name), company: s(o.company), phone: s(o.phone, 40), title: s(o.title, 80), projectName: s(o.project_name, 80),
    address: s(o.address, 300), neededBy: /^\d{4}-\d{2}-\d{2}$/.test(s(o.needed_by)) ? s(o.needed_by) : '',
    clientType: CLIENT_TYPES.includes(o.client_type) ? o.client_type : '',
  };
}

// ---------- One email → one inquiry ----------
async function addOne(m, label) {
  const sender = parseAddr(header(m, 'From'));
  const subject = header(m, 'Subject');
  if (/^(New inquiry INQ-|We got your inquiry)/i.test(subject)) return { status: 'skipped', why: 'one of the app\'s own emails' };
  const parts = walk(m.payload || {}, { files: [] });
  const text = (parts.plain || htmlText(parts.html || '')).trim();
  const fwd = splitForward(text);
  const staff = STAFF().includes((sender.email.split('@')[1] || '').toLowerCase());
  // A forward from one of you: the client is the original sender. Otherwise the sender wrote in directly.
  const from = fwd && fwd.from.email ? fwd.from : sender;
  const body = (fwd ? fwd.body : text) || '(no message)';
  const subj = cleanSubject(fwd?.subject || subject);
  if (staff && !fwd) return { status: 'skipped', why: 'from your own address with no forwarded message in it' };

  let info, how = 'rules';
  try { info = await byClaude(from, subj, body); if (info) how = 'Claude'; } catch (e) { console.error('mailin: Claude failed, using rules', e.message); }
  const rules = byRules(from, subj, body);
  info = info || rules;
  const d = {
    name: info.name || from.name || from.email.split('@')[0],
    company: info.company || '',
    phone: info.phone || rules.phone || '',
    email: from.email,
    clientType: info.clientType || '',
    taxExempt: false,
    projectName: info.projectName || subj || 'Email inquiry',
    neededBy: info.neededBy || '',
    address: info.address || '',
    scope: body.slice(0, 4000),
  };
  const by = staff ? sender.name.split(' ')[0] || sender.email.split('@')[0] : 'Client';
  const owner = defaultOwner();
  const meta = await saveInquiry(d, [], null, {
    source: 'Email', createdBy: staff ? `Email (${by})` : 'Email',
    event: `${staff ? `Forwarded by ${by}` : 'Emailed inquire@ directly'}. Contact details read by ${how}${info.title ? ` (title: ${info.title})` : ''}. Callback: ${owner}.`,
  });
  const extra = [];
  if (fwd?.note) extra.push(`${by}'s note when forwarding: ${fwd.note.slice(0, 1000)}`);
  extra.push(`Original email in Gmail: https://mail.google.com/mail/u/0/#all/${m.threadId}`);
  for (const body2 of extra) await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1, 'App', 'note', $2)`, [meta.id, body2]);

  // Attachments: everything except signature logos and other small inline images.
  const files = parts.files.filter((f) => !(f.inline && /^image\//.test(f.type) && f.size < 60000) && f.size > 0).slice(0, 15);
  const full = { ...meta, fileNames: [], images: [] };
  const mailFiles = [];
  let pdf = null;
  try {
    if (await dropboxReady()) {
      const box = await moveUploads(null, meta.ref, d.company || d.name);
      for (const f of files) {
        const a = await gmailGet(`messages/${m.id}/attachments/${f.id}`);
        await putFile(box.intake, f.filename, b64url(a.data));
        full.fileNames.push(f.filename);
      }
      if (full.fileNames.some(isZip)) {
        const z = await expandZips(box.intake, full.fileNames);
        full.fileNames = z.names;
        for (const n of z.notes) await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1, 'App', 'note', $2)`, [meta.id, n]);
      }
      full.folderUrl = box.url;
      await query(`update inquiries set file_names = $1, dropbox_folder = $2, dropbox_url = $3 where id = $4`, [full.fileNames, box.folder, box.url, meta.id]);
      full.images = await thumbnails(box.intake, full.fileNames.map((name) => ({ name }))).catch(() => []);
      pdf = await intakePdf(d, full);
      await putFile(box.intake, `${meta.ref}_ticket_v1.pdf`, pdf);
    } else {
      let total = 0;
      for (const f of files) {
        if (total + f.size > 15e6) break;
        const a = await gmailGet(`messages/${m.id}/attachments/${f.id}`);
        const content = b64url(a.data);
        total += content.length;
        mailFiles.push({ filename: f.filename, type: f.type, content });
        full.fileNames.push(f.filename);
      }
      await query(`update inquiries set file_names = $1 where id = $2`, [full.fileNames, meta.id]);
    }
  } catch (e) {
    console.error('mailin: inquiry saved but attachments failed', meta.ref, e);
    await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1, 'App', 'note', $2)`, [meta.id, `Attachments did not copy over: ${String(e.message).slice(0, 200)}. They are still in the original email.`]);
  }
  try {
    pdf = pdf || await intakePdf(d, full);
    await sendInquiryEmails(d, full, pdf, mailFiles);
    await query(`update inquiries set emailed = true where id = $1`, [meta.id]);
  } catch (e) {
    await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1, 'App', 'note', $2)`, [meta.id, `Emails did not send: ${String(e.message).slice(0, 300)}`]);
  }
  await addLabel(m.id, label).catch((e) => console.error('mailin: could not label', m.id, e.message));
  return { status: 'added', ref: meta.ref, who: d.company || d.name };
}

// Checks the inbox once. Returns a short report and remembers it for Settings.
export async function checkMail() {
  if (!(await gmailCanRead())) {
    const r = { at: new Date().toISOString(), error: 'Gmail needs one more permission to read forwarded inquiries. Settings → Reconnect Gmail and tick every box.' };
    await setSetting('mailin_last', JSON.stringify(r));
    return r;
  }
  const addr = mailAddress();
  const label = await labelId(LABEL);
  const q = `(to:${addr} OR deliveredto:${addr} OR cc:${addr}) newer_than:14d -label:${LABEL.toLowerCase().replace(/\s+/g, '-')}`;
  const list = (await gmailGet(`messages?maxResults=20&q=${encodeURIComponent(q)}`)).messages || [];
  const out = [];
  for (const { id } of list) {
    if (out.length >= MAX_PER_RUN) break;
    // Claim it first, so two checks running at once never add the same email twice.
    const claim = await query(
      `insert into mail_in (msg_id, status) values ($1, 'working')
       on conflict (msg_id) do update set status = 'working', attempts = mail_in.attempts + 1, at = now()
         where (mail_in.status = 'failed' and mail_in.attempts < 3) or (mail_in.status = 'working' and mail_in.at < now() - interval '10 minutes')
       returning msg_id`, [id]);
    if (!claim.rows.length) continue;
    try {
      const m = await gmailGet(`messages/${id}?format=full`);
      const r = await addOne(m, label);
      await query(`update mail_in set status = $2, ref = $3, error = $4 where msg_id = $1`, [id, r.status, r.ref || null, r.why || null]);
      if (r.status === 'skipped') await addLabel(id, label).catch(() => {});
      out.push(r);
    } catch (e) {
      console.error('mailin: failed on', id, e);
      await query(`update mail_in set status = 'failed', error = $2 where msg_id = $1`, [id, String(e.message).slice(0, 300)]);
      out.push({ status: 'failed', why: e.message });
    }
  }
  const r = { at: new Date().toISOString(), added: out.filter((x) => x.status === 'added'), failed: out.filter((x) => x.status === 'failed').length, skipped: out.filter((x) => x.status === 'skipped').length };
  await setSetting('mailin_last', JSON.stringify(r));
  return r;
}
