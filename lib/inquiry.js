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
    certRead: (() => { try { const c = JSON.parse(String(form.get('cert_read') || 'null')); return c && typeof c === 'object' ? Object.fromEntries(['type', 'purchaser', 'address', 'coa', 'seller', 'date', 'readAt'].map((k) => [k, String(c[k] ?? '').slice(0, 200)]).concat([['signed', c.signed === true ? true : c.signed === false ? false : null]])) : null; } catch { return null; } })(),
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
      `insert into inquiries (ref, stage, due_at, owner, source, name, company, phone, email, client_type, tax_exempt, cert_name, project_name, needed_by, address, scope, file_names, ip_hash, created_by, client_id, contact_id, cert_read)
       values ($1,'new', now() + interval '24 hours', $2, $18, $3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$19,$16,$17,$20) returning id, created_at`,
      [ref, owner, d.name, d.company || null, d.phone || null, email, d.clientType || null, !!d.taxExempt, certName, d.projectName,
        d.neededBy || null, d.address || null, d.scope, files.map((f) => f.filename), hash, clientId, contactId, source, createdBy, d.taxExempt && certName && d.certRead ? JSON.stringify(d.certRead) : null],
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

// Phone numbers read as (202) 236-8036; anything that isn't a US number stays as typed.
export function fmtPhone(p) {
  const t = String(p || '').trim(); const d = t.replace(/\D/g, '');
  if (d.length === 10) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length === 11 && d[0] === '1') return `+1 (${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  return t;
}

// The intake ticket PDF, black and white: a title-block letterhead like the proposal's (logo tile on a light grid),
// the contact and project details small in two columns, and most of the page for what they need and their files.
export async function intakePdf(d, meta) {
  const doc = await PDFDocument.create();
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await doc.embedPng(Buffer.from((await import('./logoPng.js')).LOGO_PNG, 'base64'));
  const hex = (h) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
  // Black and white only (prints cleanly on any printer).
  const ink = hex('#111111'), mute = hex('#555555'), faint = hex('#8A8A8A'), ember = ink, rule = hex('#CCCCCC');
  const navy = hex('#FFFFFF'), gridc = hex('#E4E4E4'), steel = ink, cream = hex('#FFFFFF'), tan = ink, paper = hex('#FFFFFF'), field = hex('#FFFFFF'), light = ink, lmute = mute;
  const W = 612, H = 792, L = 40, R = W - 40;
  const when = meta.createdAt.toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' }) + ' ET';
  let page, y, pageNo = 0;
  const pages = [];

  const fit = (t, f, s, w) => { let x = latin(t || ''); if (f.widthOfTextAtSize(x, s) <= w) return x; while (x.length > 1 && f.widthOfTextAtSize(x + '...', s) > w) x = x.slice(0, -1); return x + '...'; };
  const rightText = (pg, t, x, yy, f, s, c) => pg.drawText(t, { x: x - f.widthOfTextAtSize(t, s), y: yy, size: s, font: f, color: c });

  // ---- Letterhead (title block on the blueprint grid) ----
  const letterhead = () => {
    page = doc.addPage([W, H]); pages.push(page); pageNo += 1;
    const top = H - 36, bh = pageNo === 1 ? 104 : 46, by = top - bh;
    page.drawRectangle({ x: L, y: by, width: R - L, height: bh, color: navy, borderColor: steel, borderWidth: 1.2 });
    for (let gx = L + 12; gx < R; gx += 12) page.drawLine({ start: { x: gx, y: by + 0.6 }, end: { x: gx, y: by + bh - 0.6 }, thickness: 0.5, color: gridc });
    for (let gy = by + 12; gy < by + bh; gy += 12) page.drawLine({ start: { x: L + 0.6, y: gy }, end: { x: R - 0.6, y: gy }, thickness: 0.5, color: gridc });
    if (pageNo === 1) {
      // Logo tile: cream card with the offset paper shadow, as on the proposal.
      const tw = 132, th = 56, tx = L + 18, ty = by + (bh - th) / 2 + 3;
      page.drawRectangle({ x: tx + 5, y: ty - 5, width: tw, height: th, color: paper, borderColor: tan, borderWidth: 1 });
      page.drawRectangle({ x: tx, y: ty, width: tw, height: th, color: cream, borderColor: tan, borderWidth: 1 });
      const lw = tw - 22, lh = lw * logo.height / logo.width;
      page.drawImage(logo, { x: tx + 11, y: ty + (th - lh) / 2, width: lw, height: lh });
      // Title, right-aligned
      const rx = R - 16;
      rightText(page, 'P R O J E C T   I N Q U I R Y', rx, by + bh - 24, reg, 7, ember);
      const title = fit(d.projectName || 'Project inquiry', bold, 18, R - L - 200);
      rightText(page, title, rx, by + bh - 46, bold, 18, light);
      const sub = fit([d.company || d.name, d.address].filter(Boolean).join('  ·  '), reg, 8.5, R - L - 200);
      rightText(page, sub, rx, by + bh - 60, reg, 8.5, lmute);
      // Field boxes: Inquiry · Received
      const boxes = [['Inquiry', meta.ref], ['Received', when]];
      let bx = rx;
      for (const [k, v] of boxes.reverse()) {
        const vw = Math.max(reg.widthOfTextAtSize(latin(v), 8), bold.widthOfTextAtSize(k.toUpperCase(), 5.5)) + 14;
        bx -= vw;
        page.drawRectangle({ x: bx, y: by + 10, width: vw, height: 24, color: field, borderColor: ink, borderWidth: 0.6 });
        page.drawText(k.toUpperCase(), { x: bx + 7, y: by + 25, size: 5.5, font: bold, color: lmute });
        page.drawText(latin(v), { x: bx + 7, y: by + 15, size: 8, font: reg, color: light });
        bx -= 5;
      }
    } else {
      page.drawText('ARCANA', { x: L + 14, y: by + 17, size: 12, font: bold, color: light });
      rightText(page, `${meta.ref}  ·  ${latin(d.projectName || '')}`.slice(0, 90), R - 14, by + 18, reg, 8.5, lmute);
    }
    y = by - 22;
  };
  const footer = () => {
    pages.forEach((pg, i) => {
      pg.drawLine({ start: { x: L, y: 42 }, end: { x: R, y: 42 }, thickness: 0.5, color: rule });
      pg.drawText('ARCANA Design & Fabrication  ·  143 Frost St, Brooklyn NY 11211  ·  Submitted at inquire.arcana.work', { x: L, y: 30, size: 6.5, font: reg, color: faint });
      rightText(pg, `${meta.ref}  ·  ${i + 1} / ${pages.length}`, R, 30, reg, 6.5, faint);
    });
  };
  const need = (h) => { if (y - h < 58) letterhead(); };
  const heading = (t, x = L, w = R - L) => {
    page.drawText(t, { x, y, size: 7, font: bold, color: ember });
    page.drawLine({ start: { x: x + bold.widthOfTextAtSize(t, 7) + 6, y: y + 2.5 }, end: { x: x + w, y: y + 2.5 }, thickness: 0.5, color: rule });
    y -= 13;
  };

  letterhead();

  // ---- Contact | Project, small, two columns ----
  const colW = (R - L - 24) / 2, cx2 = L + colW + 24;
  const tax = d.taxExempt ? `Tax exempt${meta.certName ? ` · ${d.certRead?.type || 'certificate'} attached${d.certRead?.purchaser ? ` (from ${d.certRead.purchaser})` : ''}` : ' · certificate to follow'}` : '';
  const contact = [['Name', d.name], ['Company', d.company], ['Phone', fmtPhone(d.phone)], ['Email', d.email], ['Client type', [d.clientType, tax].filter(Boolean).join(' · ')]];
  const project = [['Project', d.projectName], ['Site address', d.address], ['Needed by', d.neededBy], ['Files', `${meta.fileNames.length} attached`]];
  const startY = y;
  const kvCol = (x, title, rows) => {
    y = startY;
    page.drawText(title, { x, y, size: 7, font: bold, color: ember });
    page.drawLine({ start: { x: x + bold.widthOfTextAtSize(title, 7) + 6, y: y + 2.5 }, end: { x: x + colW, y: y + 2.5 }, thickness: 0.5, color: rule });
    y -= 14;
    for (const [k, v] of rows) {
      page.drawText(k.toUpperCase(), { x, y, size: 5.8, font: bold, color: faint });
      page.drawText(fit(v || '-', reg, 9, colW - 64), { x: x + 64, y, size: 9, font: reg, color: ink });
      y -= 13.5;
    }
    return y;
  };
  const yA = kvCol(L, 'CONTACT', contact), yB = kvCol(cx2, 'PROJECT', project);
  y = Math.min(yA, yB) - 12;

  // ---- What they need: the main body of the page ----
  heading('WHAT THEY NEED');
  const body = wrapText(d.scope || '-', reg, 10.5, R - L - 20);
  const boxTop = y + 6;
  let first = true;
  for (const ln of body) {
    if (y < 70) { letterhead(); heading('WHAT THEY NEED (CONTINUED)'); first = false; }
    page.drawText(ln, { x: L + 10, y: y - 6, size: 10.5, font: reg, color: ink });
    y -= 15;
  }
  // Leave room to write notes on the printed sheet: the box runs at least a third of a page.
  const minBottom = boxTop - 230;
  if (first && y > minBottom) y = Math.max(minBottom, 120);
  if (first) page.drawRectangle({ x: L, y: y - 8, width: R - L, height: boxTop - y + 8, borderColor: rule, borderWidth: 0.8 });
  y -= 26;

  // ---- Files: names, then thumbnails of the images ----
  need(40);
  heading(`FILES (${meta.fileNames.length})`);
  if (!meta.fileNames.length) { page.drawText('No files attached.', { x: L, y, size: 9, font: reg, color: mute }); y -= 14; }
  meta.fileNames.forEach((n, i) => {
    need(14);
    page.drawText(`${String(i + 1).padStart(2, '0')}`, { x: L, y, size: 8, font: bold, color: faint });
    page.drawText(fit(n, reg, 9, R - L - 24), { x: L + 18, y, size: 9, font: reg, color: ink });
    y -= 13;
  });

  const imgs = [];
  for (const im of meta.images || []) {
    try { imgs.push({ name: im.name, img: im.type === 'png' ? await doc.embedPng(im.data) : await doc.embedJpg(im.data) }); }
    catch (e) { console.error('Skipped thumbnail', im.name, e.message); }
  }
  if (imgs.length) {
    y -= 8;
    const gap = 10, cols = 4, cw = (R - L - gap * (cols - 1)) / cols, ch = cw * 0.75, cap = 12;
    imgs.forEach((t, i) => {
      const c = i % cols;
      if (c === 0) { if (i > 0) y -= ch + cap + gap; if (y - ch - cap < 58) letterhead(); }
      const x = L + c * (cw + gap);
      page.drawRectangle({ x, y: y - ch, width: cw, height: ch, color: hex('#F4F4F4'), borderColor: rule, borderWidth: 0.5 });
      const sc = Math.min(cw / t.img.width, ch / t.img.height), w = t.img.width * sc, h = t.img.height * sc;
      page.drawImage(t.img, { x: x + (cw - w) / 2, y: y - ch + (ch - h) / 2, width: w, height: h });
      page.drawText(fit(t.name, reg, 6.5, cw), { x, y: y - ch - 9, size: 6.5, font: reg, color: mute });
    });
  }

  footer();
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
