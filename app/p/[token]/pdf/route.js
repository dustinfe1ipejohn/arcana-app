import { proposalByToken } from '../../../../lib/proposals.js';
import { proposalPdf } from '../../../../lib/proposalPdf.js';

export const runtime = 'nodejs';

// GET /p/<token>/pdf: the proposal (or the signed proposal) as a real PDF, for the client's records.
export async function GET(req, { params }) {
  const { token } = await params;
  const p = await proposalByToken(token);
  if (!p) return new Response('Not found', { status: 404 });
  const pdf = await proposalPdf(p);
  const name = `${p.ref}_proposal_V${p.version}${p.status === 'signed' ? '_signed' : ''}.pdf`;
  return new Response(pdf, { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${name}"`, 'Cache-Control': 'private, no-store' } });
}
