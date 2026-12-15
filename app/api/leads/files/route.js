import { currentUser } from '../../../../lib/auth.js';
import { getLead } from '../../../../lib/leads.js';
import { query } from '../../../../lib/db.js';
import { dropboxReady, expandZips, intakePath, intakeUploadLinks, isZip, listIntake, folderUrl } from '../../../../lib/dropbox.js';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MAX = 150 * 1024 * 1024;
const bad = (error, status = 400) => Response.json({ ok: false, error }, { status });

// POST { op: 'links', ref, files: [{ name, size }] } → one Dropbox upload link per file
// POST { op: 'done', ref, names }                    → unzip any .zip, record the files on the inquiry and log who added them
// POST { op: 'unzip', ref }                           → unzip any .zip already in 01_Intake (zip deleted)
export async function POST(req) {
  const who = await currentUser();
  if (!who) return bad('Your sign-in expired. Refresh the page and sign in again.', 401);
  if (!(await dropboxReady())) return bad('Dropbox isn\'t connected yet. Go to Settings → Connect Dropbox.', 503);
  const body = await req.json().catch(() => ({}));
  const r = /^INQ-\d{2}-\d{4,}$/.test(String(body.ref || '')) ? await getLead(body.ref) : null;
  if (!r) return bad('Unknown inquiry.');
  const folder = r.dropbox_folder || intakePath(r.ref, r.company || r.name).replace(/\/01_Intake$/, '');
  const intake = `${folder}/01_Intake`;
  try {
    if (body.op === 'links') {
      const files = Array.isArray(body.files) ? body.files.slice(0, 30) : [];
      if (!files.length) return bad('No files.');
      const big = files.find((f) => Number(f.size) > MAX);
      if (big) return bad(`"${big.name}" is over 150 MB. Put it in the Dropbox folder directly.`);
      const links = await intakeUploadLinks(intake, files.map((f) => String(f.name || 'file').slice(-120)));
      if (!r.dropbox_folder) await query(`update inquiries set dropbox_folder = $1, dropbox_url = $2 where id = $3`, [folder, folderUrl(folder), r.id]);
      return Response.json({ ok: true, links });
    }
    if (body.op === 'done' || body.op === 'unzip') {
      let notes = [];
      const before = await listIntake(intake);
      if (before.some((f) => isZip(f.name))) {
        notes = (await expandZips(intake, before.map((f) => f.name))).notes;
        for (const n of notes) await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,$2,'note',$3)`, [r.id, who, n]);
      }
      if (body.op === 'unzip') {
        const list = await listIntake(intake);
        await query(`update inquiries set file_names = $1 where id = $2`, [list.map((f) => f.name), r.id]);
        return Response.json({ ok: true, notes: notes.length ? notes : ['No .zip files in the intake folder.'] });
      }
      const list = await listIntake(intake);
      await query(`update inquiries set file_names = $1 where id = $2`, [list.map((f) => f.name), r.id]);
      const names = (Array.isArray(body.names) ? body.names : []).map((n) => String(n).slice(-120)).slice(0, 30);
      if (names.length) {
        await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1,$2,'files',$3)`,
          [r.id, who, `Added ${names.length} file${names.length === 1 ? '' : 's'}: ${names.join(', ')}`]);
      }
      return Response.json({ ok: true });
    }
    return bad('Unknown action.');
  } catch (e) {
    console.error('files', r.ref, e);
    return bad('Dropbox didn\'t accept that. Try again, or reconnect Dropbox in Settings.', 500);
  }
}
