import { ModelError, addComment, markupLinks, markupsDone, modelUrl, removeComment, removeMarkup, submitReview } from '../../../lib/models.js';

export const runtime = 'nodejs';

// The client's 3D model (/m/<token>) and shop drawing (/d/<token>) review pages: no sign-in, the private link is the key.
// GET ?token=…  → redirect to a short-lived Dropbox link for the .glb (the browser downloads it straight from Dropbox).
export async function GET(req) {
  try {
    const url = await modelUrl(new URL(req.url).searchParams.get('token'));
    return Response.redirect(new URL(url, req.url), 302);
  } catch (e) {
    if (!(e instanceof ModelError)) console.error('model file', e);
    return new Response(e instanceof ModelError ? e.message : 'The model could not be loaded from Dropbox.', { status: 404 });
  }
}

// POST { token, op: 'comment' | 'remove' | 'submit', … }
export async function POST(req) {
  const b = await req.json().catch(() => ({}));
  try {
    if (b.op === 'comment') return Response.json({ ok: true, comments: await addComment(b.token, b.text, b.view, b.by, b.mark) });
    if (b.op === 'markup') return Response.json({ ok: true, ...(await markupLinks(b.token, b.names)) });
    if (b.op === 'markupDone') return Response.json({ ok: true, markups: await markupsDone(b.token, b.names) });
    if (b.op === 'markupRemove') return Response.json({ ok: true, markups: await removeMarkup(b.token, b.name) });
    if (b.op === 'remove') return Response.json({ ok: true, comments: await removeComment(b.token, b.n) });
    if (b.op === 'submit') return Response.json({ ok: true, ...(await submitReview(b.token, b.action, b.name, b.firm)) });
    return Response.json({ ok: false, error: 'Something was missing. Please try again.' }, { status: 400 });
  } catch (e) {
    if (e instanceof ModelError) return Response.json({ ok: false, error: e.message }, { status: 400 });
    console.error('model review', e);
    return Response.json({ ok: false, error: 'Something went wrong. Please try again or email info@arcana.work.' }, { status: 500 });
  }
}
