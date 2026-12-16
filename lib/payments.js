// How the client pays the deposit, chosen on their proposal page after signing:
//   bank or zelle → the payment info PDF (uploaded in Settings) is emailed to the address the proposal was sent to
//   online        → the QuickBooks pay link
//   check         → the mailing address
// Then "I've sent the payment" tells the team which bank deposit or Zelle to match in QuickBooks.
// Account numbers never appear on the page: the PDF only goes to the client's email on file.
import { query } from './db.js';
import { UserError } from './leads.js';
import { gmailAccount, gmailConfigured, sendEmail } from './gmail.js';
import { derive, money } from './proposalModel.js';
import { proposalByToken, isPreview } from './proposals.js';

export const METHODS = {
  bank: 'Bank transfer (ACH or wire)',
  zelle: 'Zelle',
  online: 'Pay online (QuickBooks)',
  check: 'Check',
};
const RESEND_MIN = 10;          // the PDF goes out at most once every 10 minutes per proposal
const PDF_MAX = 5 * 1024 * 1024;

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const getSetting = async (k) => (await query(`select value from settings where key = $1`, [k])).rows[0]?.value ?? null;
const setSetting = (k, v) => query(`insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [k, v]);
const note = (iid, who, body) => query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,$2,'note',$3)`, [iid, who, body]);
// "jane.doe@gmail.com" → "ja•••@gmail.com" for the page, so a forwarded link doesn't show the whole address.
export const maskEmail = (e) => String(e || '').replace(/^(.{1,2})[^@]*(@.*)$/, (_, a, b) => `${a}•••${b}`);

// ---------- Settings: the payment info PDF ----------
export async function savePayInfo(buf, name, who) {
  if (!buf?.length) throw new UserError('Pick the PDF to upload.');
  if (buf.length > PDF_MAX) throw new UserError('That PDF is over 5 MB. Export a smaller one.');
  if (buf.subarray(0, 5).toString() !== '%PDF-') throw new UserError('That file is not a PDF.');
  await setSetting('payinfo_pdf', buf.toString('base64'));
  await setSetting('payinfo_meta', JSON.stringify({ name: String(name || 'Payment information.pdf').slice(0, 120), size: buf.length, at: new Date().toISOString(), by: who }));
}
export async function payInfoMeta() {
  try { return JSON.parse((await getSetting('payinfo_meta')) || 'null'); } catch { return null; }
}
export async function payInfoPdf() {
  const b = await getSetting('payinfo_pdf');
  return b ? Buffer.from(b, 'base64') : null;
}

async function tellTeam(subject, line, ref) {
  const team = (process.env.INTAKE_EMAILS || process.env.NOTIFY_EMAIL || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!team.length || isPreview() || !(gmailConfigured() && (await gmailAccount()))) return;
  const origin = (process.env.APP_URL || 'https://app.arcana.work').replace(/\/$/, '');
  await sendEmail({ to: team.join(', '), subject, text: `${line}\n\n${origin}/leads/${ref}`, html: `<p>${esc(line)}</p><p><a href="${origin}/leads/${ref}">Open the ticket</a></p>` })
    .catch((e) => console.error('payment alert', e.message));
}

async function signedProposal(token) {
  const p = await proposalByToken(token);
  if (!p) throw new UserError('This link is not valid.');
  if (p.status !== 'signed') throw new UserError('Sign the proposal first.');
  if (p.deposit_paid_at) throw new UserError('The deposit is already marked paid. Thank you!');
  return p;
}

// The client picks how they'll pay. Bank transfer and Zelle email them the payment info PDF.
// Returns the message shown on the page.
export async function choosePayMethod(token, method) {
  if (!METHODS[method]) throw new UserError('Pick one of the payment options.');
  const p = await signedProposal(token);
  const d = p.data; const dep = derive(d).payments[0];
  if (method === 'online' && !d.depositLink) throw new UserError('The online payment link is not ready yet. Pick another option, or ARCANA will email it shortly.');
  const to = String(p.sent_to || p.email || '').trim();
  let sent = false;
  if (method === 'bank' || method === 'zelle') {
    const recent = p.payinfo_sent_at && Date.now() - new Date(p.payinfo_sent_at).getTime() < RESEND_MIN * 60000;
    if (!recent) {
      const pdf = await payInfoPdf();
      if (!pdf) throw new UserError('Our payment details are not set up online yet. Email info@arcana.work and we will send them.');
      if (!to) throw new UserError('We have no email on file for you. Email info@arcana.work and we will send the details.');
      if (!isPreview()) {
        if (!(gmailConfigured() && (await gmailAccount()))) throw new UserError('Email is not working on our side right now. Please try again later or email info@arcana.work.');
        const first = String(p.signed_name || p.name || '').split(' ')[0] || 'there';
        const how = method === 'zelle' ? 'Zelle' : 'bank transfer';
        await sendEmail({
          to, cc: p.sent_cc || undefined,
          subject: `Payment details: ${d.title} (ARCANA)`,
          text: `Hi ${first},\n\nAttached are ARCANA's payment details for the ${money(dep.amount)} deposit by ${how}. Please put ${p.ref} and the project name in the memo.\n\nARCANA will never change our bank or Zelle details by email. If you get different instructions, don't send payment: call us first.\n\nOnce you've sent it, tap "I've sent the payment" on your proposal page so we can match it.\n\nARCANA Metals Inc.\n143 Frost St, Brooklyn NY 11211`,
          html: `<p>Hi ${esc(first)},</p><p>Attached are ARCANA's payment details for the ${money(dep.amount)} deposit by ${how}. Please put <b>${esc(p.ref)}</b> and the project name in the memo.</p><p style="border-left:3px solid #231F20;padding-left:10px"><b>ARCANA will never change our bank or Zelle details by email.</b> If you get different instructions, don't send payment: call us first.</p><p>Once you've sent it, tap <b>I've sent the payment</b> on your proposal page so we can match it.</p><p>ARCANA Metals Inc.<br>143 Frost St, Brooklyn NY 11211</p>`,
          attachments: [{ filename: 'ARCANA Payment Information.pdf', type: 'application/pdf', content: pdf }],
        });
      }
      await query(`update proposals set payinfo_sent_at = now() where id = $1`, [p.id]);
      sent = true;
    }
  }
  const changed = p.pay_method !== method;
  await query(`update proposals set pay_method = $1, pay_method_at = now() where id = $2`, [method, p.id]);
  if (changed || sent) {
    await note(p.inquiry_id, 'Client', `Client plans to pay the deposit by ${METHODS[method]}${sent ? ` · payment details emailed to ${to}${p.sent_cc ? `, cc ${p.sent_cc}` : ''}` : ''}`);
    await query(`update inquiries set substatus = $1 where id = $2 and deposit_paid_at is null and coalesce(substatus, '') <> 'Payment sent · match in QuickBooks'`, [`Deposit · paying by ${METHODS[method].split(' (')[0]}`, p.inquiry_id]);
  }
  if (sent) await tellTeam(`BANK DETAILS SENT ${p.ref}: ${d.title}`, `${p.signed_name || p.name} asked for ARCANA's ${method === 'zelle' ? 'Zelle' : 'bank transfer'} details for the ${money(dep.amount)} deposit on ${d.title} (${p.ref}). The payment info PDF went to ${to}. If you didn't expect this, call the client.`, p.ref);
  if (method === 'bank' || method === 'zelle') {
    return sent ? `Our payment details are on their way to ${maskEmail(to)}. When you've sent the payment, tap "I've sent the payment" below.`
      : `We emailed our payment details to ${maskEmail(to)} a few minutes ago. Check your spam folder if it isn't there.`;
  }
  return method === 'online' ? 'Use the Pay button below. It is applied to your invoice automatically.' : 'Mail the check to the address below.';
}

// "I've sent the payment": amount, date and method, so the team knows what to match.
export async function claimPaid(token, { amount, on, method }) {
  const p = await signedProposal(token);
  const d = p.data; const dep = derive(d).payments[0];
  const amt = Math.round(Number(String(amount || '').replace(/[$,\s]/g, '')) * 100) / 100;
  if (!(amt > 0) || amt > dep.amount * 10) throw new UserError('Enter the amount you sent.');
  const day = String(on || '').slice(0, 10);
  const t = Date.parse(`${day}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(t) || t > Date.now() + 3 * 86400000 || t < Date.now() - 60 * 86400000) throw new UserError('Enter the date you sent it.');
  const m = METHODS[method] ? method : (p.pay_method || 'bank');
  if (p.paid_claim_at && Date.now() - new Date(p.paid_claim_at).getTime() < 60000) throw new UserError('Got it already. Thank you!');
  await query(`update proposals set paid_claim_at = now(), paid_claim_amount = $1, paid_claim_on = $2, paid_claim_method = $3, pay_method = coalesce(pay_method, $3) where id = $4`, [amt, day, m, p.id]);
  const label = METHODS[m].split(' (')[0];
  const when = new Date(t).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
  await note(p.inquiry_id, 'Client', `Client says they sent ${money(amt)} by ${label} on ${when}. Match it in QuickBooks to the deposit invoice${p.qbo_invoice_no ? ` #${p.qbo_invoice_no}` : ''}.`);
  await query(`update inquiries set substatus = 'Payment sent · match in QuickBooks' where id = $1 and deposit_paid_at is null`, [p.inquiry_id]);
  await tellTeam(`PAYMENT SENT ${p.ref}: ${d.title} · ${money(amt)}`, `${p.signed_name || p.name} says they sent ${money(amt)} by ${label} on ${when} for ${d.title} (${p.ref}). When it lands, match it in QuickBooks to the deposit invoice${p.qbo_invoice_no ? ` #${p.qbo_invoice_no}` : ''}; the job moves to Active Projects within 5 minutes.`, p.ref);
  return `Thank you. We'll confirm as soon as ${money(amt)} arrives.`;
}
