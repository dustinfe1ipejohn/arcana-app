import { notFound } from 'next/navigation';
import { requireUser } from '../../../../lib/auth.js';
import { stageName } from '../../../../lib/leads.js';
import { proposalFor, isPreview } from '../../../../lib/proposals.js';
import Nav from '../../../Nav.js';
import Generator from './Generator.js';
import './gen.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Proposal generator · ARCANA' };

// Between "Ready to quote" and "Proposal sent": build what the client will see, then send them the link.
export default async function ProposalPage({ params }) {
  const { ref } = await params;
  const who = await requireUser(`/leads/${ref}/proposal`);
  const x = await proposalFor(ref);
  if (!x) notFound();
  const { lead, p } = x;
  const status = {
    status: p.status, version: p.version, sentAt: p.sent_at, sentTo: p.sent_to, viewedAt: p.viewed_at,
    signedAt: p.signed_at, signedName: p.signed_name, token: p.token,
  };
  return (
    <>
      <Nav who={who} />
      <Generator
        refId={lead.ref}
        lead={{ name: lead.name, company: lead.company, email: lead.email, stage: stageName(lead.stage), scope: lead.scope, project: lead.project_name }}
        initial={p.data}
        status={status}
        preview={isPreview()}
      />
    </>
  );
}
