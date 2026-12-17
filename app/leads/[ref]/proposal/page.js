import { notFound } from 'next/navigation';
import { requireUser, people } from '../../../../lib/auth.js';
import { stageName } from '../../../../lib/leads.js';
import { proposalFor, isPreview } from '../../../../lib/proposals.js';
import { dropboxReady, listIntake } from '../../../../lib/dropbox.js';
import { senderFor, gmailConfigured } from '../../../../lib/gmail.js';
import { query } from '../../../../lib/db.js';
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
  // The client's ST-120, if one is on file: uploading one here marks the client exempt and takes the tax off.
  const client = lead.client_id ? (await query(`select id, st120, tax_exempt, email from clients where id = $1`, [lead.client_id])).rows[0] : null;
  // Addresses to offer in Send to / CC: the inquiry's, the client record's and the client's other contacts.
  const contacts = lead.client_id ? (await query(`select name, email from client_contacts where client_id = $1 and email is not null and email <> '' order by name`, [lead.client_id])).rows : [];
  const knownEmails = [...new Map([[lead.email, lead.name], [client?.email, 'Client record'], ...contacts.map((c) => [c.email, c.name])]
    .filter(([e]) => e).map(([e, n]) => [String(e).trim().toLowerCase(), n])).entries()].map(([email, name]) => ({ email, name }));
  const st120 = client?.st120 && /^https?:\/\//.test(client.st120) ? client.st120.split(/[\s,]+/)[0] : null;
  // Everything in the inquiry's Dropbox intake folder (their uploads plus the intake PDF), to open beside the proposal.
  let files = [], filesNote = '';
  if (!lead.dropbox_folder) filesNote = 'This inquiry has no Dropbox folder.';
  else if (!(await dropboxReady())) filesNote = isPreview() ? 'Dropbox is not connected on the preview site.' : 'Dropbox is not connected (Settings).';
  else {
    try { files = (await listIntake(`${lead.dropbox_folder}/01_Intake`)).map((f) => ({ name: f.name, size: f.size })); }
    catch (e) { filesNote = `Couldn't list the Dropbox files: ${e.message}`; }
  }
  const status = {
    status: p.status, version: p.version, sentAt: p.sent_at && new Date(p.sent_at).toISOString(), sentTo: p.sent_to, sentCc: p.sent_cc || '', viewedAt: p.viewed_at && new Date(p.viewed_at).toISOString(),
    signedAt: p.signed_at && new Date(p.signed_at).toISOString(), signedName: p.signed_name, token: p.token,
    approvedBy: p.approved_by, approvedAt: p.approved_at && new Date(p.approved_at).toISOString(), approvedKey: p.approved_key || '',
  };
  return (
    <>
      <Nav who={who} />
      <Generator
        refId={lead.ref}
        lead={{
          name: lead.name, company: lead.company, email: lead.email, phone: lead.phone, stage: stageName(lead.stage), scope: lead.scope,
          project: lead.project_name, address: lead.address, neededBy: lead.needed_by ? (lead.needed_by instanceof Date ? lead.needed_by.toISOString() : String(lead.needed_by)).slice(0, 10) : '',
          clientType: lead.client_type, taxExempt: lead.tax_exempt, source: lead.source, createdAt: lead.created_at ? new Date(lead.created_at).toISOString() : '', owner: lead.owner,
          dropboxUrl: lead.dropbox_url, clientId: client?.id || null, st120, clientEmail: client?.email || '', knownEmails,
        }}
        files={files}
        filesNote={filesNote}
        initial={p.data.deadline === undefined ? { ...p.data, deadline: lead.needed_by ? new Date(lead.needed_by).toISOString().slice(0, 10) : '', useDeadline: !!lead.needed_by } : p.data}
        status={status}
        preview={isPreview()}
        dropbox={await dropboxReady()}
        me={who}
        partners={people()}
        sender={gmailConfigured() ? await senderFor(who).catch(() => null) : null}
      />
    </>
  );
}
