// Every 5 minutes (with the email check): asks QuickBooks how each open deposit invoice stands.
// Paid → the card reads "Won · Deposit paid", the job moves to Active Projects, and you both get an email.
// For a week after that it keeps looking, because a bank transfer can bounce and reopen the invoice.
import { query } from './db.js';
import { qboReady, invoiceStatus } from './qbo.js';
import { markDepositPaid, unmarkDepositPaid } from './leads.js';
import { gmailAccount, gmailConfigured, sendEmail } from './gmail.js';
import { money } from './proposalModel.js';

const WATCH_DAYS = 7;
const isPreview = () => process.env.VERCEL_ENV === 'preview';

async function tell(subject, line, ref) {
  const team = (process.env.INTAKE_EMAILS || process.env.NOTIFY_EMAIL || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!team.length || !(gmailConfigured() && (await gmailAccount()))) return;
  const origin = (process.env.APP_URL || 'https://app.arcana.work').replace(/\/$/, '');
  await sendEmail({ to: team.join(', '), subject, text: `${line}\n\n${origin}/leads/${ref}`, html: `<p>${line}</p><p><a href="${origin}/leads/${ref}">Open the ticket</a></p>` }).catch((e) => console.error('deposit email', e.message));
}

export async function checkDeposits() {
  if (isPreview() || !(await qboReady())) return { checked: 0, skipped: true };
  const { rows } = await query(
    `select p.id, p.inquiry_id, p.qbo_invoice_id, p.qbo_invoice_no, p.qbo_balance, i.ref, i.project_name, i.deposit_paid_at
       from proposals p join inquiries i on i.id = p.inquiry_id
      where p.status = 'signed' and p.qbo_invoice_id is not null and i.stage = 'won'
        and (i.deposit_paid_at is null or p.deposit_check_until > now())`,
  );
  const out = { checked: 0, paid: [], partial: [], reopened: [], errors: 0 };
  for (const r of rows) {
    let st;
    try { st = await invoiceStatus(r.qbo_invoice_id); } catch (e) { out.errors++; console.error('invoiceStatus', r.ref, e.message); continue; }
    out.checked++;
    const was = r.qbo_balance == null ? null : Number(r.qbo_balance);
    const inv = `QuickBooks #${st.number || r.qbo_invoice_no || r.qbo_invoice_id}`;
    if (st.balance <= 0.004 && !r.deposit_paid_at) {
      if (await markDepositPaid(r.inquiry_id, 'QuickBooks', `Deposit paid${st.paidOn ? ` ${st.paidOn}` : ''} · ${money(st.total)} (${inv}) · now an active project`, st.paidOn)) {
        await query(`update proposals set deposit_check_until = now() + interval '${WATCH_DAYS} days' where id = $1`, [r.id]);
        await tell(`PAID ${r.ref}: ${r.project_name} · ${money(st.total)}`, `The ${money(st.total)} deposit for <b>${r.project_name}</b> (${r.ref}) is paid in QuickBooks (${inv}). The job is now on Active Projects.`, r.ref);
        out.paid.push(r.ref);
      }
    } else if (st.balance > 0.004 && r.deposit_paid_at) {
      await unmarkDepositPaid(r.inquiry_id, `QuickBooks shows ${money(st.balance)} owing again on ${inv} (a payment bounced or was removed) · back to Won`);
      await tell(`DEPOSIT REOPENED ${r.ref}: ${r.project_name}`, `QuickBooks shows ${money(st.balance)} owing again on the deposit for <b>${r.project_name}</b> (${inv}). A payment probably bounced. The job is off Active Projects until it's paid.`, r.ref);
      out.reopened.push(r.ref);
    } else if (st.balance > 0.004 && was != null && st.balance < was - 0.004) {
      await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,'QuickBooks','note',$2)`, [r.inquiry_id, `Part of the deposit paid: ${money(st.balance)} still owing on ${inv}`]);
      await tell(`PART PAID ${r.ref}: ${r.project_name}`, `Part of the deposit for <b>${r.project_name}</b> came in. ${money(st.balance)} is still owing on ${inv}.`, r.ref);
      out.partial.push(r.ref);
    }
    if (was == null || Math.abs(st.balance - was) > 0.004) await query(`update proposals set qbo_balance = $1 where id = $2`, [st.balance, r.id]);
  }
  return out;
}
