// 3D model review (design canvas page 3): a .glb from the job's Dropbox folder (03_Design/3D model) is shared
// with the client on a private link, /m/<token>. They orbit it, leave comments that each remember the camera
// view, then sign a review action: Approved · Approved as noted · Revise and resubmit. The team gets an email,
// and every step lands in the project log.
import crypto from 'node:crypto';
import { query } from './db.js';
import { tempLink } from './dropbox.js';
import { gmailAccount, gmailConfigured, sendEmail } from './gmail.js';
import { ensureProjectFolder } from './projects.js';

export class ModelError extends Error {}
export const ACTIONS = {
  ok: { label: 'Approved', desc: 'Design is approved. ARCANA proceeds to shop drawings.', next: 'Thank you. We will start the shop drawings from this model and send them to you for review.' },
  mcn: { label: 'Approved as noted', desc: 'Proceed to shop drawings with the changes in the comments.', next: 'Thank you. We will make your changes in the shop drawings and send them to you for review.' },
  rr: { label: 'Revise and resubmit', desc: 'Update the model and share it again before shop drawings start.', next: 'Thank you. We will update the model per your comments and share the next version for review.' },
};
const DIR = '03_Design/3D model';
const preview = () => process.env.VERCEL_ENV === 'preview';
const origin = () => (process.env.APP_URL || 'https://app.arcana.work').replace(/\/$/, '');
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const log = (id, who, body) => query(`insert into project_events (project_id, who, body) values ($1,$2,$3)`, [id, who, body]);
const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i;

export async function reviewsFor(projectId) {
  const { rows } = await query(`select id, token, version, file_name, sent_to, shared_by, shared_at, viewed_at, status, reviewer_name, reviewed_at, jsonb_array_length(comments) as n
    from model_reviews where project_id = $1 order by version desc`, [projectId]);
  return rows;
}

// Team: share one of the job's .glb files. Makes the next version's link; emails it when an address is given.
export async function shareModel(projectId, fileName, to, who) {
  const p = (await query(`select id, code, name, client_name, company, email, dropbox_folder from projects where id = $1`, [projectId])).rows[0];
  if (!p) throw new ModelError('That project no longer exists.');
  if (!p.dropbox_folder) {
    try { p.dropbox_folder = await ensureProjectFolder(p.id, who); } catch (e) { throw new ModelError(e.message); }
  }
  const name = String(fileName || '').split('/').pop();
  if (!/\.(glb|gltf)$/i.test(name)) throw new ModelError('Share a .glb file (Rhino: File → Export → glTF Binary).');
  const addr = String(to || '').trim().toLowerCase();
  if (addr && !EMAIL.test(addr)) throw new ModelError(`"${addr}" isn't an email address.`);
  const version = Number((await query(`select coalesce(max(version), 0) + 1 as v from model_reviews where project_id = $1`, [p.id])).rows[0].v);
  const token = crypto.randomBytes(18).toString('base64url');
  await query(`insert into model_reviews (project_id, token, version, file_path, file_name, sent_to, shared_by) values ($1,$2,$3,$4,$5,$6,$7)`,
    [p.id, token, version, `${DIR}/${name}`, name, addr || null, who]);
  const link = `${preview() ? '' : origin()}/m/${token}`;
  let emailed = false;
  if (addr && !preview() && gmailConfigured() && (await gmailAccount())) {
    const first = String(p.client_name || '').split(' ')[0] || 'there';
    const url = `${origin()}/m/${token}`;
    await sendEmail({
      to: addr,
      subject: `3D model for review: ${p.name} (ARCANA)`,
      text: `Hi ${first},\n\nThe design model for ${p.name} is ready for you to look at. Turn it around, zoom in, and leave comments right on the view you're looking at:\n${url}\n\nWhen you're done, choose Approved, Approved as noted, or Revise and resubmit, and sign it there.\n\nARCANA Metals Inc.\n143 Frost St, Brooklyn NY 11211`,
      html: `<p>Hi ${esc(first)},</p><p>The design model for <b>${esc(p.name)}</b> is ready for you to look at. Turn it around, zoom in, and leave comments right on the view you're looking at.</p><p><a href="${url}" style="display:inline-block;background:#231F20;color:#fff;padding:12px 20px;text-decoration:none">Open the 3D model</a></p><p>When you're done, choose Approved, Approved as noted, or Revise and resubmit, and sign it there.</p><p>ARCANA Metals Inc.<br>143 Frost St, Brooklyn NY 11211</p>`,
    }, { as: who });
    emailed = true;
  }
  await log(p.id, who, `3D model V${version} shared for review (${name})${emailed ? ` · emailed to ${addr}` : ' · link only'}`);
  return { link, version, emailed };
}

// Client page data. Marks the first visit.
export async function reviewByToken(token) {
  const t = String(token || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  if (!t) return null;
  const r = (await query(`select m.*, p.code, p.name, p.client_name, p.company, p.dropbox_folder,
      (select max(version) from model_reviews x where x.project_id = m.project_id) as latest
    from model_reviews m join projects p on p.id = m.project_id where m.token = $1`, [t])).rows[0];
  if (!r) return null;
  if (!r.viewed_at && !preview()) {
    await query(`update model_reviews set viewed_at = now() where id = $1`, [r.id]);
    await log(r.project_id, 'Client', `Client opened 3D model V${r.version}`);
  }
  return r;
}

// A short-lived direct Dropbox link to the model, so the browser downloads it straight from Dropbox.
export async function modelUrl(token) {
  const r = await reviewByToken(token);
  if (!r) throw new ModelError('This link is not valid.');
  // Local testing only (never on Vercel): a stand-in model instead of Dropbox.
  if (!process.env.VERCEL && process.env.MODEL_TEST_URL) return process.env.MODEL_TEST_URL;
  return tempLink(`${r.dropbox_folder}/${r.file_path}`);
}

const cleanView = (v) => {
  const n = (x) => (Number.isFinite(Number(x)) ? Math.round(Number(x) * 1000) / 1000 : 0);
  const vec = (a) => (Array.isArray(a) && a.length === 3 ? a.map(n) : [0, 0, 0]);
  return v && typeof v === 'object' ? { pos: vec(v.pos), target: vec(v.target) } : null;
};
async function openReview(token) {
  const r = await reviewByToken(token);
  if (!r) throw new ModelError('This link is not valid.');
  if (r.status !== 'open') throw new ModelError('This review is already signed. Thank you!');
  return r;
}

// Client: add or remove a comment. Each one keeps the camera view it was written on.
export async function addComment(token, text, view, by) {
  const r = await openReview(token);
  const t = String(text || '').trim().slice(0, 1000);
  if (!t) throw new ModelError('Write the comment first.');
  if (r.comments.length >= 100) throw new ModelError('That is a lot of comments. Please call us instead.');
  const n = r.comments.reduce((m, c) => Math.max(m, c.n), 0) + 1;
  const c = { n, text: t, view: cleanView(view), by: String(by || '').trim().slice(0, 80) || null, at: new Date().toISOString() };
  await query(`update model_reviews set comments = comments || $1::jsonb where id = $2`, [JSON.stringify([c]), r.id]);
  return [...r.comments, c];
}
export async function removeComment(token, n) {
  const r = await openReview(token);
  const left = r.comments.filter((c) => c.n !== Number(n));
  await query(`update model_reviews set comments = $1::jsonb where id = $2`, [JSON.stringify(left), r.id]);
  return left;
}

// Client: sign the review. Approved as noted and Revise need at least one comment.
export async function submitReview(token, action, name, firm) {
  const r = await openReview(token);
  const a = ACTIONS[action];
  if (!a) throw new ModelError('Choose a review action.');
  const who = String(name || '').trim().slice(0, 80);
  if (!who) throw new ModelError('Enter your name to sign the review.');
  if (action !== 'ok' && !r.comments.length) throw new ModelError('Add at least one comment so we know what to change.');
  const f = String(firm || '').trim().slice(0, 120);
  await query(`update model_reviews set status = $1, reviewer_name = $2, reviewer_firm = $3, reviewed_at = now() where id = $4`, [action, who, f || null, r.id]);
  const lines = r.comments.map((c) => `${c.n}. ${c.text}`);
  await log(r.project_id, 'Client', `3D model V${r.version}: ${a.label} by ${who}${f ? `, ${f}` : ''}${lines.length ? ` · ${lines.length} comment${lines.length === 1 ? '' : 's'}` : ''}`);
  const team = (process.env.INTAKE_EMAILS || process.env.NOTIFY_EMAIL || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (team.length && !preview() && gmailConfigured() && (await gmailAccount().catch(() => null))) {
    const url = `${origin()}/projects?sel=${r.project_id}`;
    await sendEmail({
      to: team.join(', '),
      subject: `MODEL ${a.label.toUpperCase()} ${r.code || ''}: ${r.name} V${r.version}`,
      text: `${who}${f ? ` (${f})` : ''} signed 3D model V${r.version} for ${r.name}: ${a.label}.\n\n${lines.length ? `Comments:\n${lines.join('\n')}\n\n` : ''}Their page, with each comment's view: ${origin()}/m/${r.token}\nProject: ${url}`,
      html: `<p><b>${esc(who)}</b>${f ? ` (${esc(f)})` : ''} signed 3D model V${r.version} for <b>${esc(r.name)}</b>: <b>${esc(a.label)}</b>.</p>${lines.length ? `<ol>${r.comments.map((c) => `<li>${esc(c.text)}</li>`).join('')}</ol>` : ''}<p><a href="${origin()}/m/${r.token}">Open their review</a> (each comment's view) · <a href="${url}">Project</a></p>`,
    }).catch((e) => console.error('model review email', e.message));
  }
  return { status: action, next: a.next };
}
