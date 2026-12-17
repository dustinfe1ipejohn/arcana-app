// Proposals: saved from the Proposal Generator, sent to the client as a private link, signed on the client page.
// Every send and signature is logged in the inquiry's history.
import crypto from 'node:crypto';
import { query } from './db.js';
import { getLead, act, proposalSent, proposalSigned, UserError } from './leads.js';
import { approvalKey, checkCert, billToOf, sameName, defaultData, derive, money } from './proposalModel.js';
import { people } from './auth.js';
import { gmailAccount, gmailConfigured, sendEmail, senderFor } from './gmail.js';
import { proposalPdf } from './proposalPdf.js';
import { dropboxReady, putFile, folderUrl } from './dropbox.js';
import { qboReady, createDepositInvoice, voidUnpaidInvoice } from './qbo.js';
import { readCert } from './certs.js';
import { createProjectFromInquiry } from './projects.js';

const REF = /^INQ-\d{2}-\d{4,}$/;
const TOKEN = /^[A-Za-z0-9_-]{20,40}$/;
const newToken = () => crypto.randomBytes(18).toString('base64url');

// A Vercel preview shares the live database for now, so it never emails clients or moves cards.
export const isPreview = () => process.env.VERCEL_ENV === 'preview';

const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
// "a@x.com, b@y.com; c@z.com" → ['a@x.com', ...]; throws on anything that isn't an email address.
const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i;
export function emailList(v, label, max = 6) {
  const list = [...new Set(String(v || '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
  const bad = list.find((x) => !EMAIL.test(x));
  if (bad) throw new UserError(`${label}: "${bad}" isn't an email address.`);
  if (list.length > max) throw new UserError(`${label}: ${max} addresses at most.`);
  return list;
}

// The lead and its proposal, creating an empty draft the first time the generator opens.
export async function proposalFor(ref) {
  if (!REF.test(ref)) return null;
  const lead = await getLead(ref);
  if (!lead) return null;
  let { rows } = await query(`select * from proposals where inquiry_id = $1`, [lead.id]);
  if (!rows[0]) {
    ({ rows } = await query(
      `insert into proposals (inquiry_id, token, data) values ($1,$2,$3) on conflict (inquiry_id) do nothing returning *`,
      [lead.id, newToken(), JSON.stringify(withFormCert(defaultData(lead), lead))],
    ));
    if (!rows[0]) ({ rows } = await query(`select * from proposals where inquiry_id = $1`, [lead.id]));
  }
  const p = rows[0];
  return { lead, p: { ...p, data: parse(p.data) || defaultData(lead), sent_data: parse(p.sent_data) } };
}

// Only the parts of the draft we know about are kept, with limits, so a bad save can't break the page.
const s = (v, max = 300) => String(v ?? '').slice(0, max);
function cleanData(d) {
  if (!d || typeof d !== 'object') throw new UserError('Nothing to save.');
  const parts = (a) => (Array.isArray(a) ? a.slice(0, 20) : []).filter((p) => p && ['material', 'finish'].includes(p.cat) && Array.isArray(p.path))
    .map((p) => ({ cat: p.cat, path: p.path.slice(0, 4).map((x) => s(x, 80)), note: s(p.note, 600) }));
  return {
    title: s(d.title, 160), preparedFor: s(d.preparedFor, 200), preparedBy: people().includes(d.preparedBy) ? d.preparedBy : '', address: s(d.address, 300), showAddress: d.showAddress !== false, message: s(d.message, 2000),
    drawingFee: s(d.drawingFee, 20), drawingNote: s(d.drawingNote, 1000),
    hours: (Array.isArray(d.hours) ? d.hours.slice(0, 30) : []).map((h) => ({ id: Number(h.id) || 0, label: s(h.label, 80), hrs: s(h.hrs, 10) })), hoursNext: Number(d.hoursNext) || 0, internalNotes: s(d.internalNotes, 4000),
    items: (Array.isArray(d.items) ? d.items.slice(0, 80) : []).map((it) => ({
      id: Number(it.id) || 0, kind: s(it.kind, 60), title: s(it.title, 160), area: s(it.area, 80), qty: s(it.qty, 20), size: s(it.size, 120),
      note: s(it.note, 1200), price: s(it.price, 20), parts: parts(it.parts), bullets: s(it.bullets, 4000),
      flags: Object.fromEntries(Object.entries(it.flags || {}).slice(0, 20).map(([k, v]) => [s(k, 30), typeof v === 'boolean' ? v : s(v, 120)])),
    })),
    nextId: Number(d.nextId) || 1,
    checks: Object.fromEntries(Object.entries(d.checks || {}).slice(0, 40).map(([k, v]) => [s(k, 30), Array.isArray(v) ? v.slice(0, 30).map((x) => s(x, 60)).filter(Boolean) : s(v, 200)])),
    hw: (Array.isArray(d.hw) ? d.hw.slice(0, 40) : []).map((h) => ({ id: Number(h.id) || 0, label: s(h.label, 120), url: s(h.url, 600), qty: s(h.qty, 10) })),
    hwNext: Number(d.hwNext) || 1,
    exclusions: (Array.isArray(d.exclusions) ? d.exclusions.slice(0, 30) : []).map((x) => s(x, 400)),
    depositPct: Math.min(100, Math.max(0, Number(d.depositPct) || 0)),
    timeline: s(d.timeline, 60),
    deadline: /^\d{4}-\d{2}-\d{2}$/.test(String(d.deadline || '')) ? d.deadline : '',
    useDeadline: !!(d.useDeadline ?? (d.deadline && d.showDeadline !== false)),
    taxExempt: !!d.taxExempt,
    billTo: s(d.billTo, 160),
    certRemovedAt: s(d.certRemovedAt, 40),
    cert: d.cert && typeof d.cert === 'object' ? Object.fromEntries(['type', 'purchaser', 'address', 'coa', 'seller', 'date', 'path', 'url', 'name', 'readAt', 'acceptedBy', 'acceptedAt', 'uploadedBy']
      .map((k) => [k, s(d.cert[k], 300)]).concat([['signed', d.cert.signed === false ? false : d.cert.signed === true ? true : null]])) : null,
    depositLink: /^https:\/\//.test(String(d.depositLink || '').trim()) ? s(String(d.depositLink).trim(), 600) : '',
  };
}

// The certificate attached to the inquiry form (already read by Claude) starts out in the proposal, waiting
// for a partner to accept it, with Bill to set to the company or name they entered.
function withFormCert(d, lead) {
  let c = null; try { c = JSON.parse(lead.cert_read || 'null'); } catch {}
  if (!c || !lead.cert_name || !lead.dropbox_folder) return d;
  const folder = `${lead.dropbox_folder}/01_Intake`;
  return { ...d, billTo: d.billTo || lead.company || lead.name || '', cert: { ...c, uploadedBy: 'client', path: `${folder}/${lead.cert_name}`, name: lead.cert_name, url: `${folderUrl(folder)}?preview=${encodeURIComponent(lead.cert_name)}` } };
}

export async function saveDraft(ref, data, who) {
  const x = await proposalFor(ref);
  if (!x) throw new UserError('That inquiry no longer exists.');
  if (x.p.status === 'signed') {
    // After signing only the QuickBooks deposit link can change; it goes straight onto the client's page.
    const link = cleanData({ ...x.p.data, depositLink: data?.depositLink }).depositLink;
    const sent = { ...(x.p.sent_data || x.p.data), depositLink: link };
    await query(`update proposals set data = $1, sent_data = $2, updated_by = $3, updated_at = now() where id = $4`, [JSON.stringify({ ...x.p.data, depositLink: link }), JSON.stringify(sent), who, x.p.id]);
    return;
  }
  const clean = cleanData(data);
  // A certificate the client uploaded while this builder was open isn't in the builder's copy yet: keep it,
  // unless someone pressed Remove after it arrived.
  const old = x.p.data?.cert;
  if (!clean.cert && old?.uploadedBy === 'client' && !(clean.certRemovedAt && clean.certRemovedAt > (old.readAt || ''))) clean.cert = old;
  await query(`update proposals set data = $1, updated_by = $2, updated_at = now() where id = $3`, [JSON.stringify(clean), who, x.p.id]);
}

// The client uploads their tax certificate on their proposal page. Claude reads it; it waits in the builder
// for a partner to accept (then send V2 without tax). Signing is paused while it's under review.
export async function clientCert(token, path) {
  const p = await proposalByToken(token);
  if (!p) throw new UserError('This proposal link is no longer valid.');
  if (p.status !== 'sent') throw new UserError('This proposal is already signed. Email us the certificate instead.');
  const cert = { ...(await readCert(path)), uploadedBy: 'client' };
  const draft = parse(p.draft) || {};
  const sent = p.data || {};
  const issues = checkCert(cert, billToOf(sent)).filter((x) => x.block).map((x) => x.text);
  await query(`update proposals set data = $1, updated_at = now() where id = $2`, [JSON.stringify({ ...draft, cert, taxExempt: false }), p.id]);
  const line = `Client uploaded a tax certificate: ${cert.type || 'unknown form'} from ${cert.purchaser || 'unreadable name'}${issues.length ? ` · problem: ${issues[0]}` : ' · looks valid'}. Review and accept it in the proposal builder, then send V${p.version + 1} without tax.`;
  await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,'Client','note',$2)`, [p.inquiry_id, line]);
  const team = (process.env.INTAKE_EMAILS || process.env.NOTIFY_EMAIL || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (team.length && !isPreview() && gmailConfigured() && (await gmailAccount())) {
    const origin = (process.env.APP_URL || 'https://app.arcana.work').replace(/\/$/, '');
    await sendEmail({ to: team.join(', '), subject: `TAX CERTIFICATE ${p.ref}: ${sent.title || ''}`,
      text: `${line}\n\n${origin}/leads/${p.ref}/proposal`,
      html: `<p>${esc(line)}</p><p><a href="${origin}/leads/${p.ref}/proposal">Open the proposal</a></p>` }).catch((e) => console.error('cert email', e.message));
  }
  return { cert: { type: cert.type, purchaser: cert.purchaser }, issues };
}

// Freezes the draft as the client's copy, emails the link, and moves the card to Proposal sent.
export async function sendProposal(ref, data, origin, who, addr = {}) {
  await saveDraft(ref, data, who);
  const { lead, p } = await proposalFor(ref);
  const d = p.data;
  const v = derive(d);
  if (v.missing.length) throw new UserError(`Answer the open items first: ${v.missing.slice(0, 3).join('; ')}${v.missing.length > 3 ? '…' : ''}`);
  if (d.taxExempt) {
    if (!d.cert?.acceptedAt) throw new UserError('This proposal is tax exempt but no tax certificate has been accepted. Upload and accept it under Sales tax, or switch back to NYC tax.');
    const bad = checkCert(d.cert, billToOf(d)).find((x) => x.block);
    if (bad) throw new UserError(`The tax certificate no longer fits: ${bad.text}`);
  }
  if (!p.approved_key || p.approved_key !== approvalKey(d)) throw new UserError(`${approverFor(d.preparedBy)} needs to approve this version before it can be sent.`);
  const toList = addr.to !== undefined ? emailList(addr.to, 'Send to', 1) : emailList(lead.email, 'Send to', 1);
  const to = toList[0] || '';
  const ccList = emailList(addr.cc, 'CC').filter((x) => x !== to);
  const cc = ccList.join(', ');
  const link = `${origin}/p/${p.token}`;
  const version = p.version + 1;
  const preview = isPreview();
  const sender = gmailConfigured() ? await senderFor(who).catch(() => ({ account: null, personal: false })) : { account: null, personal: false };
  const canEmail = !preview && to && gmailConfigured() && sender.account;
  const sign = sender.personal ? `${who}\nARCANA Metals Inc.` : 'ARCANA Metals Inc.';
  await query(
    `update proposals set sent_data = data, version = $1, status = 'sent', sent_at = now(), sent_to = $2, sent_cc = $5, updated_by = $3, updated_at = now() where id = $4`,
    [version, to || null, who, p.id, cc || null],
  );
  // Sending to a new address makes it the inquiry's email from now on.
  if (to && to !== String(lead.email || '').trim().toLowerCase()) {
    await query(`update inquiries set email = $1 where id = $2`, [to, lead.id]);
    await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,$2,'note',$3)`, [lead.id, who, `Email changed: ${lead.email || '(none)'} → ${to}`]);
  }
  let emailed = false;
  if (canEmail) {
    const first = (lead.name || '').split(' ')[0] || 'there';
    const greet = d.message?.trim() || `Thanks for the chance to quote ${d.title}. Your proposal is ready to review.`;
    await sendEmail({
      to, cc,
      subject: `${version > 1 ? 'Revised proposal' : 'Your proposal'} from ARCANA: ${d.title}`,
      text: `Hi ${first},\n\n${greet}\n\nView, download and sign it here:\n${link}\n\nTotal: ${money(v.total)}\n\nQuestions? Reply to this email.\n\n${sign}\n143 Frost St, Brooklyn NY 11211`,
      html: `<p>Hi ${esc(first)},</p><p>${esc(greet).replace(/\n/g, '<br>')}</p><p><a href="${link}" style="display:inline-block;background:#231F20;color:#fff;padding:12px 20px;text-decoration:none">View your proposal</a></p><p>Total: ${money(v.total)}</p><p>Questions? Reply to this email.</p><p>${sender.personal ? `${esc(who)}<br>` : ''}ARCANA Metals Inc.<br>143 Frost St, Brooklyn NY 11211</p>`,
    }, { as: who });
    emailed = true;
  }
  if (!preview) {
    const f = new FormData();
    if (['new', 'talk', 'quote'].includes(lead.stage)) await proposalSent(ref, who);
    else if (lead.stage === 'sent') await act(ref, 'revised', f, who);
  }
  await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,$2,'note',$3)`,
    [lead.id, who, `Proposal V${version} ${emailed ? `emailed from ${sender.account} to ${to}${cc ? `, cc ${cc}` : ''}` : 'link created (not emailed)'} · ${money(v.total)}`]);
  return { link, emailed, preview, to, cc, version, from: emailed ? sender.account : '', reason: emailed ? '' : preview ? 'This is the preview site, so nothing was emailed and the card did not move.' : !to ? 'This inquiry has no email address.' : 'Gmail is not connected (Settings).' };
}

// The job questions, answered from the inquiry ticket while it's in discussion. Same answers the builder uses.
export async function checksFor(inquiryId) {
  const { rows } = await query(`select data, status from proposals where inquiry_id = $1`, [inquiryId]);
  const d = rows[0] ? parse(rows[0].data) : null;
  // "Saved" once it has an item or has been sent; answering job questions alone doesn't count.
  const started = !!rows[0] && ((d?.items || []).length > 0 || rows[0].status !== 'draft');
  return { checks: d?.checks || {}, locked: rows[0]?.status === 'signed', started, status: rows[0]?.status || null };
}
export async function saveChecks(ref, checks, who) {
  const x = await proposalFor(ref);
  if (!x) throw new UserError('That inquiry no longer exists.');
  if (x.p.status === 'signed') throw new UserError('The proposal is signed, so the job answers can no longer change.');
  const data = cleanData({ ...x.p.data, checks });
  await query(`update proposals set data = $1, updated_by = $2, updated_at = now() where id = $3`, [JSON.stringify(data), who, x.p.id]);
}

// Whoever didn't prepare the proposal approves it.
export const approverFor = (preparedBy) => { const o = people().filter((x) => x !== preparedBy); return o.length === 1 ? o[0] : 'Another partner'; };

// The second sign-off. Saves first, then records who approved this exact content.
export async function approveProposal(ref, data, who) {
  await saveDraft(ref, data, who);
  const { lead, p } = await proposalFor(ref);
  const d = p.data;
  if (p.status === 'signed') throw new UserError('This proposal is already signed.');
  if (!d.preparedBy) throw new UserError('Choose who prepared it first.');
  if (d.preparedBy === who) throw new UserError(`You prepared this one, so ${approverFor(who)} needs to approve it.`);
  const v = derive(d);
  if (v.missing.length) throw new UserError(`Finish the open items before approving: ${v.missing.slice(0, 3).join('; ')}`);
  const key = approvalKey(d);
  await query(`update proposals set approved_by = $1, approved_at = now(), approved_key = $2 where id = $3`, [who, key, p.id]);
  await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,$2,'note',$3)`, [lead.id, who, `Approved the proposal (prepared by ${d.preparedBy}) · ${money(v.total)}`]);
  return { approvedBy: who, approvedAt: new Date().toISOString(), approvedKey: key };
}

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- Client side (no sign-in; the token is the key) ----------
export async function proposalByToken(token) {
  if (!TOKEN.test(token)) return null;
  const { rows } = await query(
    `select p.*, i.ref, i.name, i.email, i.stage, i.deposit_paid_at from proposals p join inquiries i on i.id = p.inquiry_id where p.token = $1`, [token],
  );
  const p = rows[0];
  if (!p || !p.sent_data) return null;
  if (!p.viewed_at && !isPreview()) {
    await query(`update proposals set viewed_at = now() where id = $1`, [p.id]);
    await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,'Client','note',$2)`, [p.inquiry_id, `Client opened proposal V${p.version}`]);
  }
  return { ...p, draft: p.data, data: parse(p.sent_data) };
}

export async function signProposal(token, name, agree, ipHash) {
  const p = await proposalByToken(token);
  if (!p) throw new UserError('This proposal link is no longer valid.');
  if (p.status === 'signed') throw new UserError('This proposal is already signed.');
  const pending = parse(p.draft)?.cert;
  if (pending && pending.uploadedBy === 'client' && !pending.acceptedAt && !p.data.taxExempt && !checkCert(pending, billToOf(p.data)).some((x) => x.block)) throw new UserError('Your tax certificate is being reviewed. We will send an updated proposal without tax shortly; you can sign that one.');
  const n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (n.length < 2) throw new UserError('Type your full name to sign.');
  if (!agree) throw new UserError('Tick the box to accept the proposal and the terms.');
  const done = await query(`update proposals set status = 'signed', signed_at = now(), signed_name = $1, signed_ip = $2 where id = $3 and status = 'sent' returning signed_at`, [n, ipHash, p.id]);
  if (!done.rows.length) throw new UserError('This proposal is already signed.');
  await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,'Client','note',$2)`, [p.inquiry_id, `Client signed proposal V${p.version} as "${n}"`]);
  // Everything after this is best effort: the signature is already recorded.
  await afterSign({ ...p, status: 'signed', signed_name: n, signed_at: done.rows[0].signed_at }).catch(async (e) => {
    console.error('afterSign', p.ref, e);
    await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,'App','note',$2)`, [p.inquiry_id, `After signing, the app stopped partway: ${String(e.message).slice(0, 200)}. Use "Create deposit invoice" on the proposal.`]).catch(() => {});
  });
}

// After the client signs: the signed PDF goes to Dropbox, the client gets their copy, you both get told,
// and the card moves to Won. On the preview site nothing is emailed and the card doesn't move.
// The deposit invoice: made in QuickBooks unless a link was pasted. Always leaves a line in the ticket
// history saying what happened, including why it was skipped. Returns that line.
async function depositStep({ p, d, v, dep, to, lead, pdf, file, note }) {
  let line = '';
  if (d.depositLink) return '';
  if (!(dep.amount > 0)) line = 'No deposit on this proposal, so no deposit invoice was made';
  else if (!(await qboReady())) line = 'QuickBooks is not connected (Settings → Connect QuickBooks), so no deposit invoice was made';
  else {
    try {
      const pr = await createProjectFromInquiry(p.inquiry_id, 'App').catch((e) => { console.error('createProject', e); return null; });
      const inv = await createDepositInvoice({
        ref: p.ref, code: pr?.code, version: p.version, title: d.title, pct: dep.pct,
        base: Math.round(v.subtotal * dep.pct) / 100, exempt: !!d.taxExempt, email: to,
        // The QuickBooks customer is whoever is billed: the linked client, unless Bill to names someone else.
        client: !billToOf(d) || sameName(billToOf(d), lead.company || lead.name) || sameName(billToOf(d), lead.name)
          ? { clientId: lead.client_id, name: lead.name, company: lead.company, email: to }
          : { clientId: null, name: '', company: billToOf(d), email: to },
        pdf, pdfName: file,
      });
      if (inv.link) {
        d.depositLink = inv.link;
        await query(`update proposals set data = jsonb_set(data::jsonb, '{depositLink}', to_jsonb($1::text))::text, sent_data = jsonb_set(sent_data::jsonb, '{depositLink}', to_jsonb($1::text))::text where id = $2`, [inv.link, p.id]);
      }
      await query(`update proposals set qbo_invoice_id = $1, qbo_invoice_no = $2, qbo_balance = $3 where id = $4`, [inv.id, inv.number || null, Number.isFinite(inv.total) ? inv.total : null, p.id]);
      if (Number.isFinite(inv.total)) dep.amount = inv.total;
      line = `QuickBooks deposit invoice #${inv.number} created (${money(inv.total)})${inv.link ? '' : ', but QuickBooks gave no pay link: is online payment on?'}`;
    } catch (e) {
      line = `QuickBooks deposit invoice was NOT created: ${String(e.message).slice(0, 240)}`;
    }
  }
  await note(line);
  return line;
}

async function emailDeposit({ to, cc, name, d, dep, att }) {
  const first = String(name || '').split(' ')[0] || 'there';
  await sendEmail({
    to, cc: cc || undefined,
    subject: `Deposit invoice: ${d.title} (ARCANA)`,
    text: `Hi ${first},\n\nThank you for signing. The ${money(dep.amount)} deposit starts the job and the schedule:\n${d.depositLink}\n\nYour signed proposal is attached for your records.\n\nARCANA Metals Inc.\n143 Frost St, Brooklyn NY 11211`,
    html: `<p>Hi ${esc(first)},</p><p>Thank you for signing. The ${money(dep.amount)} deposit starts the job and the schedule.</p><p><a href="${esc(d.depositLink)}" style="display:inline-block;background:#231F20;color:#fff;padding:12px 20px;text-decoration:none">Pay the deposit · ${money(dep.amount)}</a></p><p>Your signed proposal is attached for your records.</p><p>ARCANA Metals Inc.<br>143 Frost St, Brooklyn NY 11211</p>`,
    attachments: att,
  });
}

// "Create deposit invoice" on a signed proposal that has none (QuickBooks wasn't connected, or it failed):
// makes the invoice and emails the client its pay link with the signed PDF, the same as at signing.
export async function retryDeposit(ref, who) {
  const row = (await query(
    `select p.*, i.ref, i.name, i.email from proposals p join inquiries i on i.id = p.inquiry_id where i.ref = $1`, [ref],
  )).rows[0];
  if (!row || row.status !== 'signed') throw new UserError('Only a signed proposal gets a deposit invoice.');
  if (row.qbo_invoice_id) throw new UserError(`The deposit invoice already exists (QuickBooks #${row.qbo_invoice_no || row.qbo_invoice_id}).`);
  if (isPreview()) throw new UserError('The preview site does not create invoices. Do this on app.arcana.work.');
  const p = { ...row, data: parse(row.sent_data) };
  const d = p.data; const v = derive(d); const dep = v.payments[0];
  if (d.depositLink) throw new UserError('This proposal already has a deposit link.');
  const lead = (await query(`select ref, name, company, email, client_id from inquiries where id = $1`, [p.inquiry_id])).rows[0] || {};
  const to = String(p.sent_to || lead.email || '').trim();
  const pdf = await proposalPdf(p);
  const file = `${p.ref}_proposal_V${p.version}_signed.pdf`;
  const note = async (body) => query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,$2,'note',$3)`, [p.inquiry_id, who, body]);
  const line = await depositStep({ p, d, v, dep, to, lead, pdf, file, note });
  if (!d.depositLink) throw new UserError(line || 'No deposit invoice was made.');
  if (to && gmailConfigured() && (await gmailAccount())) {
    try { await emailDeposit({ to, cc: p.sent_cc, name: p.signed_name || lead.name, d, dep, att: [{ filename: file, type: 'application/pdf', content: pdf }] }); await note(`Deposit invoice and signed PDF emailed to ${to}`); }
    catch (e) { await note(`The deposit email did not send: ${String(e.message).slice(0, 200)}`); return { link: d.depositLink, warning: 'Invoice made, but the email to the client did not send. Send them the link.' }; }
  }
  return { link: d.depositLink };
}

// Undo signature (signed by mistake): voids the unpaid QuickBooks deposit invoice, removes the project the
// signature created (if no deposit came in), puts the card back in Proposal sent and reopens the proposal for
// editing. Sending it again makes the next version (V2) with a new signature. The undo is logged with the reason.
export async function undoSignature(ref, who, reason) {
  const why = String(reason || '').trim().slice(0, 300);
  if (!why) throw new UserError('Say why the signature is being undone.');
  const p = (await query(`select p.*, i.ref, i.id as iid, i.deposit_paid_at from proposals p join inquiries i on i.id = p.inquiry_id where i.ref = $1`, [ref])).rows[0];
  if (!p || p.status !== 'signed') throw new UserError('This proposal is not signed.');
  if (p.deposit_paid_at) throw new UserError('The deposit is already marked paid. Refund it in QuickBooks first, then ask to undo.');
  const note = (body) => query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,$2,'stage',$3)`, [p.iid, who, body]);
  if (p.qbo_invoice_id) {
    if (isPreview()) throw new UserError('Do this on app.arcana.work: the preview does not touch QuickBooks.');
    try { const v = await voidUnpaidInvoice(p.qbo_invoice_id); await note(`QuickBooks deposit invoice #${v.number} voided`); }
    catch (e) {
      // Already deleted in QuickBooks: nothing to void, carry on.
      if (/not found|inactive|deleted/i.test(String(e.message))) await note(`QuickBooks deposit invoice #${p.qbo_invoice_no || p.qbo_invoice_id} no longer exists in QuickBooks (deleted there), so there was nothing to void`);
      else throw new UserError(e.paid ? e.message : `QuickBooks did not void the deposit invoice, so nothing was undone: ${String(e.message).slice(0, 200)}`);
    }
  }
  await query(
    `update proposals set status = 'draft', signed_at = null, signed_name = null, signed_ip = null,
       qbo_invoice_id = null, qbo_invoice_no = null, qbo_balance = null, deposit_check_until = null,
       data = jsonb_set(data::jsonb, '{depositLink}', '""')::text, updated_by = $1, updated_at = now() where id = $2`,
    [who, p.id],
  );
  const pr = (await query(`delete from projects where inquiry_id = $1 and deposit_at is null returning code, dropbox_folder`, [p.iid])).rows[0];
  await query(`update inquiries set stage = 'sent', substatus = 'Signature undone', due_at = now(), stage_at = now(), deposit_paid_at = null where id = $1`, [p.iid]);
  await note(`Signature on V${p.version} by ${p.signed_name} undone: ${why}${pr ? ` · project ${pr.code} removed` : ''}. Edit and send again for a new signature.`);
  return { project: pr?.code || null, folder: pr?.dropbox_folder || null };
}

async function afterSign(p) {
  const d = p.data;
  const v = derive(d);
  const pdf = await proposalPdf(p);
  const file = `${p.ref}_proposal_V${p.version}_signed.pdf`;
  const note = async (body) => query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,'App','note',$2)`, [p.inquiry_id, body]);
  const lead = (await query(`select ref, dropbox_folder, project_name, name, company, email, client_id from inquiries where id = $1`, [p.inquiry_id])).rows[0] || {};
  if (lead.dropbox_folder && (await dropboxReady())) {
    try { await putFile(lead.dropbox_folder, file, pdf); await note(`Signed proposal saved to Dropbox: ${file}`); } catch (e) { await note(`Signed PDF did not save to Dropbox: ${String(e.message).slice(0, 160)}`); }
  }
  if (isPreview()) return;
  await proposalSigned(p.ref).catch((e) => console.error('proposalSigned', e));
  // Signed = a real job: it gets its project number now (used on the deposit invoice) and shows on Projects.
  const proj = await createProjectFromInquiry(p.inquiry_id, 'App').catch((e) => { console.error('createProject', e); return null; });
  if (proj?.code) await note(`Now project ${proj.code} on Active Projects (deposit due)`);
  const dep = v.payments[0];
  const to = String(p.sent_to || lead.email || '').trim();
  const qboNote = await depositStep({ p, d, v, dep, to, lead, pdf, file, note });
  if (!(gmailConfigured() && (await gmailAccount()))) { await note('Signed, but Gmail is not connected, so nobody was emailed.'); return; }
  const att = [{ filename: file, type: 'application/pdf', content: pdf }];
  const origin = (process.env.APP_URL || 'https://app.arcana.work').replace(/\/$/, '');
  try {
    // The client's email is the deposit invoice, with the signed proposal attached. No separate "here's your PDF"
    // email: without a payment link there's nothing to send them yet (the team email says to send the invoice).
    if (to && d.depositLink) await emailDeposit({ to, cc: p.sent_cc, name: p.signed_name || lead.name, d, dep, att });
    const team = (process.env.INTAKE_EMAILS || process.env.NOTIFY_EMAIL || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (team.length) {
      await sendEmail({
        to: team.join(', '),
        subject: `SIGNED ${p.ref}: ${d.title} · ${money(v.total)}`,
        text: `${p.signed_name} signed proposal V${p.version} for ${d.title} (${money(v.total)}).\nDeposit due: ${money(dep.amount)}${qboNote ? ` · ${qboNote}` : d.depositLink ? ' (QuickBooks link was on the proposal)' : ' (no QuickBooks link: send the deposit invoice)'}.\n\nOpen the ticket: ${origin}/leads/${p.ref}\nThe card has moved to Won. Signed PDF attached.`,
        html: `<p><b>${esc(p.signed_name)}</b> signed proposal V${p.version} for <b>${esc(d.title)}</b> (${money(v.total)}).</p><p>Deposit due: ${money(dep.amount)}${qboNote ? ` · ${esc(qboNote)}` : d.depositLink ? ' (QuickBooks link was on the proposal)' : ' <b>(no QuickBooks link: send the deposit invoice)</b>'}.</p><p><a href="${origin}/leads/${p.ref}">Open the ticket</a> · the card has moved to Won. Signed PDF attached.</p>`,
        attachments: att,
      });
    }
    await note(`${to && d.depositLink ? `Deposit invoice and signed PDF emailed to ${to}` : 'No deposit link, so the client was not emailed'}${team.length ? '; the team was told' : ''}.`);
  } catch (e) {
    await note(`Signed, but the emails did not send: ${String(e.message).slice(0, 200)}`);
  }
}
export { UserError };

// For the header: proposals waiting on a partner's approval. A proposal needs approving when someone has
// prepared it, nothing is missing, and the other partner hasn't approved this exact content yet
// (a sent proposal only counts once it's been edited into a new version).
export async function pendingApprovals() {
  const { rows } = await query(
    `select p.data, p.sent_data, p.status, p.approved_key, i.ref, i.company, i.name, i.project_name
       from proposals p join inquiries i on i.id = p.inquiry_id
      where p.status in ('draft', 'sent') and i.stage in ('new', 'talk', 'quote', 'sent')`,
  );
  const out = [];
  for (const r of rows) {
    const d = parse(r.data);
    if (!d?.preparedBy) continue;
    const key = approvalKey(d);
    if (r.approved_key === key) continue;
    if (r.status === 'sent' && r.sent_data && approvalKey(parse(r.sent_data)) === key) continue;
    if (derive(d).missing.length) continue;
    out.push({ ref: r.ref, title: d.title || r.project_name || r.company || r.name, preparedBy: d.preparedBy, approver: approverFor(d.preparedBy) });
  }
  return out;
}
