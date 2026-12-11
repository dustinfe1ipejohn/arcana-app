import { currentUser } from '../../../../../lib/auth.js';
import { getLead } from '../../../../../lib/leads.js';
import { dropboxReady, downloadFile, listIntake } from '../../../../../lib/dropbox.js';

const TYPES = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', txt: 'text/plain' };

// Streams one file from an inquiry's Dropbox 01_Intake folder so it opens inside the app.
// Signed-in team only, and only a file that is really in that folder.
export async function GET(req, { params }) {
  if (!(await currentUser())) return new Response('Sign in first.', { status: 401 });
  const { ref } = await params;
  const name = new URL(req.url).searchParams.get('name') || '';
  if (!/^INQ-\d{2}-\d{4,}$/.test(ref) || !name || /[\\/]|\.\./.test(name)) return new Response('Bad request.', { status: 400 });
  const lead = await getLead(ref);
  if (!lead?.dropbox_folder) return new Response('This inquiry has no Dropbox folder.', { status: 404 });
  if (!(await dropboxReady())) return new Response('Dropbox is not connected on this site.', { status: 503 });
  const intake = `${lead.dropbox_folder}/01_Intake`;
  const files = await listIntake(intake);
  if (!files.some((f) => f.name === name)) return new Response('File not found.', { status: 404 });
  const buf = await downloadFile(`${intake}/${name}`);
  const ext = (name.split('.').pop() || '').toLowerCase();
  const type = TYPES[ext] || 'application/octet-stream';
  const inline = !!TYPES[ext] && ext !== 'svg';
  return new Response(buf, {
    headers: {
      'Content-Type': type,
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
