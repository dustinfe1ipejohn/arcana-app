import { notFound } from 'next/navigation';
import { proposalByToken } from '../../../lib/proposals.js';
import Portal from '../Portal.js';
import { billToOf, checkCert } from '../../../lib/proposalModel.js';
import { maskEmail } from '../../../lib/payments.js';
import { clientPhotos } from '../../../lib/log.js';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Your proposal · ARCANA', robots: { index: false, follow: false } };

// The client's private proposal link. No sign-in: the long random token in the address is the key.
export default async function ClientProposal({ params, searchParams }) {
  const { token } = await params;
  const sp = await searchParams;
  const p = await proposalByToken(token);
  if (!p) notFound();
  // A certificate the client uploaded that isn't accepted yet (it lives in the draft until a partner accepts it).
  let draft = null; try { draft = JSON.parse(p.draft || 'null'); } catch {}
  const c = draft?.cert && !draft.cert.acceptedAt && draft.cert.uploadedBy === 'client' ? draft.cert : null;
  const certPending = c ? { type: c.type, purchaser: c.purchaser, issues: checkCert(c, billToOf(p.data)).filter((x) => x.block).map((x) => x.text.split(' Bill the purchaser')[0]) } : null;
  const meta = { certPending, billTo: billToOf(p.data), ref: p.ref, version: p.version, issued: p.sent_at, status: p.status, signedName: p.signed_name, signedAt: p.signed_at, token: p.token, email: p.sent_to,
    depositPaid: !!p.deposit_paid_at, payMethod: p.pay_method, payinfoSentAt: p.payinfo_sent_at, emailMasked: maskEmail(p.sent_to || p.email),
    paidClaim: p.paid_claim_at ? { amount: Number(p.paid_claim_amount), on: p.paid_claim_on instanceof Date ? p.paid_claim_on.toISOString().slice(0, 10) : String(p.paid_claim_on).slice(0, 10), method: p.paid_claim_method } : null };
  meta.photos = await clientPhotos(p.inquiry_id).catch(() => []);
  const msg = { ok: typeof sp.ok === 'string' ? sp.ok.slice(0, 200) : '', err: typeof sp.err === 'string' ? sp.err.slice(0, 200) : '' };
  return <Portal data={p.data} meta={meta} mode="client" msg={msg} />;
}
