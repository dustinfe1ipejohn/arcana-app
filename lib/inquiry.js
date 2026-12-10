// Project inquiries from the public form at inquire.arcana.work.
// Everything here runs on the server: validation, rate limits, the client lookup,
// the intake PDF and the two emails.
import crypto from 'node:crypto';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { query, tx } from './db.js';
import { UserError, defaultOwner as leadOwner } from './leads.js';
import { sendEmail } from './gmail.js';

// Client types: still to be reconciled with the Monday client list before launch.
export const CLIENT_TYPES = [
  'Individual', 'Artist/Studio', 'Gallery/Art Institution', 'Architect', 'Designer',
  'Contractor/Fabricator', 'Commercial/Retail', 'Homeowner', 'Other',
];
export const TAX_TYPES = (t) => !!t && t !== 'Individual' && t !== 'Homeowner';

export const MAX_FILES_BYTES = 4 * 1024 * 1024; // Vercel's request limit is 4.5 MB (used only when Dropbox isn't connected)
export const MAX_FILE_BYTES_DBX = 150 * 1024 * 1024; // Dropbox's limit for one upload link
export const MAX_FILES_DBX = 15;
const OK_EXT = /\.(pdf|jpe?g|png|heic|heif|webp|gif|tiff?|dwg|dxf|3dm|step|stp|skp|stl|obj|iges|igs|f3d|sldprt|x_t)$/i;

const LIMITS = { submit: { n: 5, mins: 60 }, lookup: { n: 10, mins: 15 }, upload: { n: 6, mins: 60 } };

// Who calls new inquiries back. First name is the default owner.
export const defaultOwner = () => leadOwner();
export const recordUrl = (ref) => `${(process.env.APP_URL || 'https://app.arcana.work').replace(/\/$/, '')}/leads/${ref}`;

// ---------- Big files through Dropbox ----------
// The browser asks for upload links (spam check happens here), uploads straight to Dropbox,
// then sends the form with a signed ticket naming its upload batch.
const secret = () => process.env.SESSION_SECRET || 'dev-secret-change-me';
const sig = (s) => crypto.createHmac('sha256', secret()).update('inq-batch:' + s).digest('hex').slice(0, 32);

export function checkUploadList(list) {
  if (!Array.isArray(list) || !list.length) throw new UserError('No files to upload.');
  if (list.length > MAX_FILES_DBX) throw new UserError(`Please attach ${MAX_FILES_DBX} files or fewer. Zip the rest together.`);
  return list.map((f) => {
    const name = String(f?.name || '').slice(-120);
    const size = Number(f?.size) || 0;
    if (!OK_EXT.test(name)) throw new UserError(`"${name}" isn't a file type we can take here. Send PDFs, photos, drawings or 3D models${/\.zip$/i.test(name) ? ' (not ZIP files: attach the files themselves)' : ''}.`);
    if (size > MAX_FILE_BYTES_DBX) throw new UserError(`"${name}" is over 150 MB. Email us a link to it at info@arcana.work instead.`);
    return (f.kind === 'cert' ? 'Tax certificate - ' : '') + name;
  });
}

export function newTicket() {
  const batch = crypto.randomBytes(12).toString('hex');
  const exp = Math.floor(Date.now() / 1000) + 6 * 3600;
  return { batch, ticket: `${batch}.${exp}.${sig(batch + '.' + exp)}` };
}

export function readTicket(t) {
  const [batch, exp, s] = String(t || '').split('.');
  if (!batch || !/^[0-9a-f]{24}$/.test(batch) || !exp || !s) return null;
  if (Number(exp) < Date.now() / 1000) throw new UserError('This form sat open too long. Refresh the page and send it again.');
  const want = sig(batch + '.' + exp);
  if (s.length !== want.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(want))) return null;
  return batch;
}

export function ipHash(req) {
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'local';
  return crypto.createHmac('sha256', process.env.SESSION_SECRET || 'dev-secret-change-me').update(ip).digest('hex').slice(0, 32);
}

export async function rateLimit(hash, kind) {
  const { n, mins } = LIMITS[kind];
  const { rows } = await query(
    `select count(*)::int as c from form_hits where ip_hash = $1 and kind = $2 and at > now() - ($3 || ' minutes')::interval`,
    [hash, kind, String(mins)],
  );
  if (rows[0].c >= n) throw new UserError('Too many tries from this connection. Please wait a little and try again, or email info@arcana.work.');
  await query(`insert into form_hits (ip_hash, kind) values ($1, $2)`, [hash, kind]);
  await query(`delete from form_hits where at < now() - interval '1 day'`);
}

const digits = (s) => String(s || '').replace(/\D/g, '').slice(-10);
const clean = (v, max = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanLong = (v, max = 4000) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);

// "Worked with us before?" Exact match only, never a list. Looks in Clients (and the people
// under a company), then past inquiries.
export async function lookup(q) {
  const s = clean(q, 120).toLowerCase();
  if (!s) return null;
  const d = digits(s);
  const p = [s, d.length === 10 ? d : ''];
  const phone = (col) => `($2 <> '' and right(regexp_replace(coalesce(${col}, ''), '\\D', '', 'g'), 10) = $2)`;
  const tries = [
    `select name, company, phone, email, client_type from clients where lower(email) = $1 or ${phone('phone')} order by id limit 1`,
    `select p.name, c.name as company, coalesce(p.phone, c.phone) as phone, p.email, c.client_type
       from client_contacts p join clients c on c.id = p.client_id
      where lower(p.email) = $1 or ${phone('p.phone')} order by p.id limit 1`,
    `select name, company, phone, email, client_type from inquiries where lower(email) = $1 or ${phone('phone')} order by created_at desc limit 1`,
  ];
  for (const sql of tries) {
    const { rows } = await query(sql, p);
    if (rows[0]) return rows[0];
  }
  return null;
}

export async function verifyTurnstile(token, req) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return; // not set up yet: the honeypot and rate limit still apply
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: new URLSearchParams({ secret, response: String(token || ''), ...(ip ? { remoteip: ip } : {}) }),
  });
  const j = await res.json().catch(() => ({}));
  if (!j.success) throw new UserError('The spam check did not go through. Refresh the page and try again.');
}

export async function readInquiry(form, { skipFiles = false } = {}) {
  const d = {
    name: clean(form.get('name')), company: clean(form.get('company')),
    phone: clean(form.get('phone'), 40), email: clean(form.get('email'), 160).toLowerCase(),
    clientType: clean(form.get('client_type'), 60),
    taxExempt: form.get('tax_exempt') === 'yes',
    projectName: clean(form.get('project_name')), neededBy: clean(form.get('needed_by'), 10),
    address: clean(form.get('address'), 300), scope: cleanLong(form.get('scope')),
  };
  const missing = [];
  if (!d.name) missing.push('your name');
  if (digits(d.phone).length < 10) missing.push('a phone number');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) missing.push('an email address');
  if (!CLIENT_TYPES.includes(d.clientType)) missing.push('what kind of client you are');
  if (!d.projectName) missing.push('a project name');
  if (!d.scope) missing.push('what you need');
  if (missing.length) throw new UserError('Please add ' + missing.join(', ') + '.');
  if (d.neededBy && !/^\d{4}-\d{2}-\d{2}$/.test(d.neededBy)) d.neededBy = '';
  if (!TAX_TYPES(d.clientType)) d.taxExempt = false;

  const files = [];
  let total = 0;
  const take = async (f, label) => {
    if (!f || typeof f === 'string' || !f.size) return;
    if (!OK_EXT.test(f.name)) throw new UserError(`"${f.name}" isn't a file type we can take here. Send PDFs, photos, drawings or 3D models${/\.zip$/i.test(f.name) ? ' (not ZIP files: attach the files themselves)' : ''}.`);
    total += f.size;
    if (total > MAX_FILES_BYTES) throw new UserError('Attachments are over 4 MB in total. Send the smaller ones here and email the rest to info@arcana.work.');
    files.push({ filename: (label ? label + ' - ' : '') + f.name.slice(-120), type: f.type || 'application/octet-stream', content: Buffer.from(await f.arrayBuffer()) });
  };
  if (!skipFiles) {
    if (d.taxExempt) await take(form.get('certificate'), 'Tax certificate');
    for (const f of form.getAll('files')) await take(f);
  }
  return { d, files };
}

// Finds the client an inquiry belongs to by email (a client, or a person under a company);
// otherwise adds them to Clients. d uses the form's field names.
export async function linkClient(q, d, who) {
  const email = String(d.email || '').toLowerCase();
  if (email) {
    const c = (await q(`select id from clients where lower(email) = $1 order by id limit 1`, [email])).rows[0];
    if (c) return { clientId: c.id, contactId: null };
    const p = (await q(`select id, client_id from client_contacts where lower(email) = $1 order by id limit 1`, [email])).rows[0];
    if (p) return { clientId: p.client_id, contactId: p.id };
  }
  const id = (await q(
    `insert into clients (name, company, email, phone, address, client_type, tax_exempt, source, created_by) values ($1,$2,$3,$4,$5,$6,$7,'app',$8) returning id`,
    [d.name, d.company || null, email || null, d.phone || null, d.address || null, d.clientType || null, !!d.taxExempt, who],
  )).rows[0].id;
  return { clientId: id, contactId: null };
}

// Saves a web-form inquiry straight onto the board: stage New, 24-hour callback clock, linked to the
// client with the same email (or a person at a company), or added to Clients as a new one.
export async function saveInquiry(d, files, hash, { source = 'Web form', createdBy = 'Web form', event } = {}) {
  const certName = files.find((f) => f.filename.startsWith('Tax certificate - '))?.filename || null;
  const owner = defaultOwner();
  return tx(async (q) => {
    const { clientId, contactId } = await linkClient(q, d, createdBy);
    const email = String(d.email || '').toLowerCase();
    const n = (await q(`select nextval('inquiry_no') as n`)).rows[0].n;
    const ref = `INQ-${String(new Date().getFullYear()).slice(2)}-${String(n).padStart(4, '0')}`;
    const { rows } = await q(
      `insert into inquiries (ref, stage, due_at, owner, source, name, company, phone, email, client_type, tax_exempt, cert_name, project_name, needed_by, address, scope, file_names, ip_hash, created_by, client_id, contact_id)
       values ($1,'new', now() + interval '24 hours', $2, $18, $3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$19,$16,$17) returning id, created_at`,
      [ref, owner, d.name, d.company || null, d.phone || null, email, d.clientType || null, !!d.taxExempt, certName, d.projectName,
        d.neededBy || null, d.address || null, d.scope, files.map((f) => f.filename), hash, clientId, contactId, source, createdBy],
    );
    await q(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1, 'Client', 'created', $2)`, [rows[0].id, event || `Sent the web inquiry form. Callback: ${owner}.`]);
    return { id: rows[0].id, ref, createdAt: new Date(rows[0].created_at), owner };
  });
}

// ---------- Intake PDF ----------
// Helvetica can only draw Latin-1 characters; swap the common others so nothing throws.
const latin = (s) => String(s ?? '')
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...')
  .replace(/″/g, '"').replace(/′/g, "'").replace(/[^\x09\x0a\x0d\x20-\x7e\xa0-\xff]/g, '?');

function wrapText(text, font, size, width) {
  const out = [];
  for (const para of latin(text).split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const t = line ? line + ' ' + word : word;
      if (font.widthOfTextAtSize(t, size) <= width) line = t;
      else { if (line) out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

export async function intakePdf(d, meta) {
  const doc = await PDFDocument.create();
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.137, 0.122, 0.125), mute = rgb(0.42, 0.41, 0.39), ember = rgb(0.81, 0.48, 0.31), rule = rgb(0.85, 0.84, 0.82);
  const W = 612, H = 792, L = 54, R = W - 54;
  let page = doc.addPage([W, H]);
  let y = H - 60;

  page.drawText('ARCANA', { x: L, y, size: 26, font: bold, color: ink });
  page.drawText('PROJECT INQUIRY', { x: L, y: y - 18, size: 8, font: reg, color: ember });
  const right = (t, yy, f = reg, s = 9, c = mute) => page.drawText(latin(t), { x: R - f.widthOfTextAtSize(latin(t), s), y: yy, size: s, font: f, color: c });
  right(meta.ref, y + 6, bold, 12, ink);
  right(meta.createdAt.toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' }) + ' ET', y - 10);
  y -= 40;
  page.drawLine({ start: { x: L, y }, end: { x: R, y }, thickness: 1.2, color: ink });
  y -= 26;

  const row = (k, v) => {
    const lines = wrapText(v || '-', reg, 10.5, R - L - 130);
    if (y - lines.length * 15 < 70) { page = doc.addPage([W, H]); y = H - 60; }
    page.drawText(latin(k.toUpperCase()), { x: L, y, size: 7.5, font: bold, color: mute });
    lines.forEach((ln, i) => page.drawText(ln, { x: L + 130, y: y - i * 15, size: 10.5, font: reg, color: ink }));
    y -= lines.length * 15 + 9;
    page.drawLine({ start: { x: L, y: y + 4 }, end: { x: R, y: y + 4 }, thickness: 0.5, color: rule });
    y -= 8;
  };
  const head = (t) => {
    if (y < 110) { page = doc.addPage([W, H]); y = H - 60; }
    page.drawText(t, { x: L, y, size: 9, font: bold, color: ember });
    y -= 20;
  };

  head('CONTACT');
  row('Name', d.name);
  row('Company', d.company);
  row('Phone', d.phone);
  row('Email', d.email);
  row('Client type', d.clientType + (d.taxExempt ? ' - sales-tax exempt' + (meta.certName ? ' (certificate attached)' : ' (certificate to follow)') : ''));
  y -= 8;
  head('PROJECT');
  row('Project', d.projectName);
  row('Address', d.address);
  row('Needed by', d.neededBy);
  row('What they need', d.scope);
  row('Files', meta.fileNames.length ? meta.fileNames.join('\n') : 'None');

  // Thumbnails of the photos they sent, three across, so the PDF alone shows what they want.
  const imgs = [];
  for (const im of meta.images || []) {
    try { imgs.push({ name: im.name, img: im.type === 'png' ? await doc.embedPng(im.data) : await doc.embedJpg(im.data) }); }
    catch (e) { console.error('Skipped thumbnail', im.name, e.message); }
  }
  if (imgs.length) {
    const gap = 12, cols = 3, cw = (R - L - gap * (cols - 1)) / cols, ch = cw * 0.75, cap = 14;
    y -= 8;
    head('PHOTOS');
    imgs.forEach((t, i) => {
      const c = i % cols;
      if (c === 0) {
        if (i > 0) y -= ch + cap + gap;
        if (y - ch - cap < 60) { page = doc.addPage([W, H]); y = H - 60; }
      }
      const x = L + c * (cw + gap);
      page.drawRectangle({ x, y: y - ch, width: cw, height: ch, color: rgb(0.95, 0.94, 0.93) });
      const s = Math.min(cw / t.img.width, ch / t.img.height);
      const w = t.img.width * s, h = t.img.height * s;
      page.drawImage(t.img, { x: x + (cw - w) / 2, y: y - ch + (ch - h) / 2, width: w, height: h });
      let label = latin(t.name);
      while (label.length > 4 && reg.widthOfTextAtSize(label, 7.5) > cw) label = label.slice(0, -2);
      if (label !== latin(t.name)) label = label.slice(0, -1) + '...';
      page.drawText(label, { x, y: y - ch - 10, size: 7.5, font: reg, color: mute });
    });
    y -= ch + cap + gap;
  }

  page.drawText('Submitted at inquire.arcana.work. Follow up within 24 to 48 hours.', { x: L, y: 40, size: 7.5, font: reg, color: mute });
  return Buffer.from(await doc.save());
}

// ---------- Emails ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function sendInquiryEmails(d, meta, pdf, files) {
  const to = (process.env.INTAKE_EMAILS || process.env.NOTIFY_EMAIL || '').split(',').map((s) => s.trim()).filter(Boolean);
  const pdfName = `${meta.ref} ${d.projectName}`.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 90) + '.pdf';
  const lines = [
    ['Name', d.name], ['Company', d.company], ['Phone', d.phone], ['Email', d.email], ['Client type', d.clientType + (d.taxExempt ? ' (tax exempt)' : '')],
    ['Project', d.projectName], ['Address', d.address], ['Needed by', d.neededBy], ['What they need', d.scope],
  ];
  if (to.length) {
    await sendEmail({
      to: to.join(', '),
      subject: `New inquiry ${meta.ref}: ${d.projectName} (${d.name}) · callback ${meta.owner || defaultOwner()}`,
      text: `Callback: ${meta.owner || defaultOwner()}, within 24 hours.\nOpen in the app: ${recordUrl(meta.ref)}\n\n` + lines.map(([k, v]) => `${k}: ${v || '-'}`).join('\n') + (meta.folderUrl
        ? `\n\nFiles (${meta.fileNames.length}) and the intake PDF are in Dropbox: ${meta.folderUrl}\n${meta.fileNames.join('\n')}`
        : `\n\nIntake PDF and ${files.length} file(s) attached.`),
      html: `<p style="font:14px Arial">New project inquiry <b>${esc(meta.ref)}</b> · callback <b>${esc(meta.owner || defaultOwner())}</b> within 24 hours<br><a href="${esc(recordUrl(meta.ref))}">Open it in the app</a></p><table style="font:14px Arial;border-collapse:collapse">${lines.map(([k, v]) => `<tr><td style="padding:4px 14px 4px 0;color:#6b6864;vertical-align:top">${esc(k)}</td><td style="padding:4px 0;white-space:pre-wrap">${esc(v || '-')}</td></tr>`).join('')}</table>`
        + (meta.folderUrl ? `<p style="font:14px Arial;margin-top:16px"><a href="${esc(meta.folderUrl)}">Open the Dropbox folder</a> · ${meta.fileNames.length} file(s) plus the intake PDF<br><span style="color:#6b6864;white-space:pre-wrap">${esc(meta.fileNames.join('\n'))}</span></p>` : ''),
      attachments: [{ filename: pdfName, type: 'application/pdf', content: pdf }, ...files],
    });
  }
  await sendEmail({
    to: d.email,
    subject: `We got your inquiry: ${d.projectName}`,
    text: `Hi ${d.name.split(' ')[0]},\n\nThanks for reaching out to ARCANA. We've received your inquiry for "${d.projectName}" (reference ${meta.ref}) and will be in touch within 24 to 48 hours to go over the details.\n\nIf you have more drawings or photos, just reply to this email with them.\n\nARCANA Design & Fabrication\n143 Frost St, Brooklyn NY 11211\ninfo@arcana.work`,
    html: `<div style="font:15px/1.55 Arial;color:#231F20;max-width:520px"><p>Hi ${esc(d.name.split(' ')[0])},</p><p>Thanks for reaching out to ARCANA. We've received your inquiry for <b>${esc(d.projectName)}</b> (reference ${esc(meta.ref)}) and will be in touch within 24 to 48 hours to go over the details.</p><p>If you have more drawings or photos, just reply to this email with them.</p><p style="color:#6b6864;font-size:13px">ARCANA Design &amp; Fabrication<br>143 Frost St, Brooklyn NY 11211<br>info@arcana.work</p></div>`,
  });
}
