import { currentUser } from '../../../../lib/auth.js';
import { disconnectPersonal } from '../../../../lib/gmail.js';

// Removes the signed-in partner's own Gmail. Their proposals go back to the shared account.
export async function POST(req) {
  const who = await currentUser();
  if (!who) return Response.redirect(new URL('/login?next=/settings', req.url), 303);
  await disconnectPersonal(who);
  return Response.redirect(new URL('/settings?ok=' + encodeURIComponent('Your Gmail is disconnected. Your proposals go out from the shared account again.'), req.url), 303);
}
