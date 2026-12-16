import { currentUser } from '../../../lib/auth.js';
import { UserError } from '../../../lib/leads.js';
import { approveProposal, retryDeposit, undoSignature, saveChecks, saveDraft, sendProposal } from '../../../lib/proposals.js';

export const maxDuration = 60;

// The Proposal Generator saves here (op=save) and sends from here (op=send). JSON in, JSON out.
export async function POST(req) {
  const who = await currentUser();
  if (!who) return Response.json({ ok: false, error: 'Your sign-in expired. Sign in again in another tab; nothing here was lost.' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const ref = String(body?.ref || '');
  try {
    if (body?.op === 'save') { await saveDraft(ref, body.data, who); return Response.json({ ok: true }); }
    if (body?.op === 'checks') { await saveChecks(ref, body.checks, who); return Response.json({ ok: true }); }
    if (body?.op === 'approve') return Response.json({ ok: true, ...(await approveProposal(ref, body.data, who)) });
    if (body?.op === 'send') {
      // Live site: client links always use app.arcana.work, whatever address the sender is on. Preview: its own address.
      const live = process.env.VERCEL_ENV === 'production' && (process.env.APP_URL || 'https://app.arcana.work');
      const origin = (process.env.APP_ORIGIN || live || new URL(req.url).origin).replace(/\/$/, '');
      const r = await sendProposal(ref, body.data, origin, who, { to: body.to, cc: body.cc });
      return Response.json({ ok: true, ...r });
    }
    if (body?.op === 'unsign') return Response.json({ ok: true, ...(await undoSignature(ref, who, body.reason)) });
    if (body?.op === 'deposit') return Response.json({ ok: true, ...(await retryDeposit(ref, who)) });
    throw new UserError('Unknown request.');
  } catch (e) {
    if (e instanceof UserError) return Response.json({ ok: false, error: e.message }, { status: 400 });
    console.error(e);
    return Response.json({ ok: false, error: `Something went wrong: ${e.message || 'unknown error'}.` }, { status: 500 });
  }
}
