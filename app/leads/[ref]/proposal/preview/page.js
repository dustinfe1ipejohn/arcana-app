import { notFound } from 'next/navigation';
import { requireUser } from '../../../../../lib/auth.js';
import { proposalFor } from '../../../../../lib/proposals.js';
import Portal from '../../../../p/Portal.js';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Proposal preview · ARCANA', robots: { index: false, follow: false } };

// The team's preview of the current draft, exactly as the client page will show it.
export default async function ProposalPreview({ params }) {
  const { ref } = await params;
  await requireUser(`/leads/${ref}/proposal/preview`);
  const x = await proposalFor(ref);
  if (!x) notFound();
  const { lead, p } = x;
  const meta = { ref: lead.ref, version: p.version + (p.status === 'signed' ? 0 : 1), issued: null, status: p.status, signedName: p.signed_name, signedAt: p.signed_at, token: p.token, email: lead.email };
  return <Portal data={p.data} meta={meta} mode="preview" />;
}
