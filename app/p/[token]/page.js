import { notFound } from 'next/navigation';
import { proposalByToken } from '../../../lib/proposals.js';
import Portal from '../Portal.js';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Your proposal · ARCANA', robots: { index: false, follow: false } };

// The client's private proposal link. No sign-in: the long random token in the address is the key.
export default async function ClientProposal({ params, searchParams }) {
  const { token } = await params;
  const sp = await searchParams;
  const p = await proposalByToken(token);
  if (!p) notFound();
  const meta = { ref: p.ref, version: p.version, issued: p.sent_at, status: p.status, signedName: p.signed_name, signedAt: p.signed_at, token: p.token, email: p.sent_to };
  const msg = { ok: typeof sp.ok === 'string' ? sp.ok.slice(0, 200) : '', err: typeof sp.err === 'string' ? sp.err.slice(0, 200) : '' };
  return <Portal data={p.data} meta={meta} mode="client" msg={msg} />;
}
