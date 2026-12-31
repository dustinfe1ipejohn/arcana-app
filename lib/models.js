// 3D model review (design canvas page 3): a .glb from the job's Dropbox folder (03_Design/3D model) is shared
// with the client on a private link, /m/<token>. They orbit it, leave comments that each remember the camera
// view, then sign a review action: Approved · Approved as noted · Revise and resubmit. The team gets an email,
// and every step lands in the project log.
import crypto from 'node:crypto';
import { query } from './db.js';
import { tempLink, uploadLinksTo } from './dropbox.js';
import { gmailAccount, gmailConfigured, sendEmail } from './gmail.js';
import { ensureProjectFolder } from './projects.js';

export class ModelError extends Error {}
// Shop drawings use the same review: a PDF from 03_Design/Shop drawings on /d/<token>, with numbered
// markers on the sheets and the client's marked-up files uploaded to the job's Dropbox.
export const ACTIONS = {
  ok: { label: 'Approved', desc: 'Design is approved. ARCANA proceeds to shop drawings.', next: 'Thank you. We will start the shop drawings from this model and send them to you for review.' },
  mcn: { label: 'Approved as noted', desc: 'Proceed to shop drawings with the changes in the comments.', next: 'Thank you. We will make your changes in the shop drawings and send them to you for review.' },
  rr: { label: 'Revise and resubmit', desc: 'Update the model and share it again before shop drawings start.', next: 'Thank you. We will update the model per your comments and share the next version for review.' },
};
export const DRAW_ACTIONS = {
  net: { label: 'No exceptions taken', desc: 'Approved. Fabricate as drawn.', next: 'Thank you. Fabrication can go ahead as drawn. We will let you know when the job is on the floor.' },
  mcn: { label: 'Approved as noted', desc: 'Fabricate with the corrections in the comments. No resubmittal needed.', next: 'Thank you. We will fold your comments into the fabrication set and send you a copy for your records.' },
  rr: { label: 'Revise and resubmit', desc: 'Make the corrections and send a new set for review before fabrication.', next: 'Thank you. We will revise the drawings per your comments and send the next set for review.' },
};
export const KINDS = {
  model: { dir: '03_Design/3D model', ext: /\.(glb|gltf)$/i, path: 'm', what: '3D model', actions: ACTIONS, extHint: 'Share a .glb file (Rhino: File → Export → glTF Binary).' },
  drawings: { dir: '03_Design/Shop drawings', ext: /\.pdf$/i, path: 'd', what: 'shop drawings', actions: DRAW_ACTIONS, extHint: 'Share the shop drawing set as a PDF.' },
};
const kindOf = (k) => KINDS[k] || KINDS.model;
export const actionsFor = (k) => kindOf(k).actions;
export const reviewPath = (r) => `/${kindOf(r.kind).path}/${r.token}`;
const preview = () => process.env.VERCEL_ENV === 'preview';
const origin = () => (process.env.APP_URL || 'https://app.arcana.work').replace(/\/$/, '');
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const log = (id, who, body) => query(`insert into project_events (project_id, who, body) values ($1,$2,$3)`, [id, who, body]);
const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i;

export async function reviewsFor(projectId, kind = 'model') {
  const { rows } = await query(`select id, kind, token, version, file_name, sent_to, shared_by, shared_at, viewed_at, status, reviewer_name, reviewed_at, jsonb_array_length(comments) as n
    from model_reviews where project_id = $1 and kind = $2 order by version desc`, [projectId, kind]);
  return rows;
}

// Team: share one of the job's .glb files. Makes the next version's link; emails it when an address is given.
export async function shareModel(projectId, fileName, to, who, kindKey = 'model') {
  const K = kindOf(kindKey); const kind = KINDS[kindKey] ? kindKey : 'model';
  const p = (await query(`select id, code, name, client_name, company, email, dropbox_folder from projects where id = $1`, [projectId])).rows[0];
  if (!p) throw new ModelError('That project no longer exists.');
  if (!p.dropbox_folder) {
    try { p.dropbox_folder = await ensureProjectFolder(p.id, who); } catch (e) { throw new ModelError(e.message); }
  }
  const name = String(fileName || '').split('/').pop();
  if (!K.ext.test(name)) throw new ModelError(K.extHint);
  const addr = String(to || '').trim().toLowerCase();
  if (addr && !EMAIL.test(addr)) throw new ModelError(`"${addr}" isn't an email address.`);
  const version = Number((await query(`select coalesce(max(version), 0) + 1 as v from model_reviews where project_id = $1 and kind = $2`, [p.id, kind])).rows[0].v);
  const token = crypto.randomBytes(18).toString('base64url');
  await query(`insert into model_reviews (project_id, kind, token, version, file_path, file_name, sent_to, shared_by) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [p.id, kind, token, version, `${K.dir}/${name}`, name, addr || null, who]);
  const link = `${preview() ? '' : origin()}/${K.path}/${token}`;
  let emailed = false;
  if (addr && !preview() && gmailConfigured() && (await gmailAccount())) {
    const first = String(p.client_name || '').split(' ')[0] || 'there';
    const url = `${origin()}/${K.path}/${token}`;
    const what = kind === 'drawings' ? `The shop drawings (set V${version})` : 'The design model';
    const how = kind === 'drawings' ? 'Page through the sheets, drop numbered markers where something should change, or upload your own marked-up set' : "Turn it around, zoom in, and leave comments right on the view you're looking at";
    const acts = Object.values(K.actions).map((a) => a.label);
    const choose = `${acts.slice(0, -1).join(', ')}, or ${acts.at(-1)}`;
    await sendEmail({
      to: addr,
      subject: `${kind === 'drawings' ? 'Shop drawings' : '3D model'} for review: ${p.name} (ARCANA)`,
      text: `Hi ${first},\n\n${what} for ${p.name} ${kind === 'drawings' ? 'are' : 'is'} ready for your review. ${how}:\n${url}\n\nWhen you're done, choose ${choose}, and sign it there.\n\nARCANA Metals Inc.\n143 Frost St, Brooklyn NY 11211`,
      html: `<p>Hi ${esc(first)},</p><p>${esc(what)} for <b>${esc(p.name)}</b> ${kind === 'drawings' ? 'are' : 'is'} ready for your review. ${esc(how)}.</p><p><a href="${url}" style="display:inline-block;background:#231F20;color:#fff;padding:12px 20px;text-decoration:none">${kind === 'drawings' ? 'Open the shop drawings' : 'Open the 3D model'}</a></p><p>When you're done, choose ${esc(choose)}, and sign it there.</p><p>ARCANA Metals Inc.<br>143 Frost St, Brooklyn NY 11211</p>`,
    }, { as: who });
    emailed = true;
  }
  await log(p.id, who, `${kind === 'drawings' ? 'Shop drawings' : '3D model'} V${version} shared for review (${name})${emailed ? ` · emailed to ${addr}` : ' · link only'}`);
  return { link, version, emailed };
}

// Client page data. Marks the first visit.
export async function reviewByToken(token) {
  const t = String(token || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  if (!t) return null;
  const r = (await query(`select m.*, p.code, p.name, p.client_name, p.company, p.dropbox_folder,
      (select max(version) from model_reviews x where x.project_id = m.project_id and x.kind = m.kind) as latest
    from model_reviews m join projects p on p.id = m.project_id where m.token = $1`, [t])).rows[0];
  if (!r) return null;
  if (!r.viewed_at && !preview()) {
    await query(`update model_reviews set viewed_at = now() where id = $1`, [r.id]);
    await log(r.project_id, 'Client', `Client opened ${r.kind === 'drawings' ? 'shop drawings' : '3D model'} V${r.version}`);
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
export async function addComment(token, text, view, by, mark) {
  const r = await openReview(token);
  const t = String(text || '').trim().slice(0, 1000);
  if (!t) throw new ModelError('Write the comment first.');
  if (r.comments.length >= 100) throw new ModelError('That is a lot of comments. Please call us instead.');
  const n = r.comments.reduce((m, c) => Math.max(m, c.n), 0) + 1;
  const pin = mark && Number.isFinite(Number(mark.x)) && Number.isFinite(Number(mark.y))
    ? { x: Math.max(0, Math.min(100, Math.round(Number(mark.x) * 10) / 10)), y: Math.max(0, Math.min(100, Math.round(Number(mark.y) * 10) / 10)) } : null;
  const page = mark && Number.isInteger(Number(mark.page)) ? Math.max(1, Math.min(999, Number(mark.page))) : null;
  const c = { n, text: t, view: r.kind === 'drawings' ? null : cleanView(view), page, pin, by: String(by || '').trim().slice(0, 80) || null, at: new Date().toISOString() };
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
  const a = actionsFor(r.kind)[action];
  if (!a) throw new ModelError('Choose a review action.');
  const draw = r.kind === 'drawings';
  const what = draw ? 'Shop drawings' : '3D model';
  const who = String(name || '').trim().slice(0, 80);
  if (!who) throw new ModelError('Enter your name to sign the review.');
  if ((action === 'mcn' || action === 'rr') && !r.comments.length && !(r.markups || []).length) throw new ModelError(draw ? 'Add a comment or upload your marked-up set so we know what to change.' : 'Add at least one comment so we know what to change.');
  const f = String(firm || '').trim().slice(0, 120);
  await query(`update model_reviews set status = $1, reviewer_name = $2, reviewer_firm = $3, reviewed_at = now() where id = $4`, [action, who, f || null, r.id]);
  const lines = r.comments.map((c) => `${c.n}. ${c.page ? `(sheet ${c.page}) ` : ''}${c.text}`);
  const mk = (r.markups || []).map((m) => m.name);
  await log(r.project_id, 'Client', `${draw && action !== 'rr' ? 'Approval: shop drawings' : what} V${r.version}: ${a.label} by ${who}${f ? `, ${f}` : ''}${lines.length ? ` · ${lines.length} comment${lines.length === 1 ? '' : 's'}` : ''}${mk.length ? ` · markups: ${mk.join(', ')}` : ''}`);
  const team = (process.env.INTAKE_EMAILS || process.env.NOTIFY_EMAIL || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (team.length && !preview() && gmailConfigured() && (await gmailAccount().catch(() => null))) {
    const url = `${origin()}/projects?sel=${r.project_id}`;
    await sendEmail({
      to: team.join(', '),
      subject: `${draw ? 'SHOP DRAWINGS' : 'MODEL'} ${a.label.toUpperCase()} ${r.code || ''}: ${r.name} V${r.version}`,
      text: `${who}${f ? ` (${f})` : ''} signed ${what.toLowerCase()} V${r.version} for ${r.name}: ${a.label}.\n\n${lines.length ? `Comments:\n${lines.join('\n')}\n\n` : ''}${mk.length ? `Marked-up files (in the job's Dropbox, ${KINDS.drawings.dir}/Client markups): ${mk.join(', ')}\n\n` : ''}Their page: ${origin()}${reviewPath(r)}\nProject: ${url}`,
      html: `<p><b>${esc(who)}</b>${f ? ` (${esc(f)})` : ''} signed ${esc(what.toLowerCase())} V${r.version} for <b>${esc(r.name)}</b>: <b>${esc(a.label)}</b>.</p>${lines.length ? `<ol>${lines.map((l) => `<li>${esc(l.replace(/^\d+\. /, ''))}</li>`).join('')}</ol>` : ''}${mk.length ? `<p>Marked-up files in the job's Dropbox (${esc(KINDS.drawings.dir)}/Client markups): ${esc(mk.join(', '))}</p>` : ''}<p><a href="${origin()}${reviewPath(r)}">Open their review</a> · <a href="${url}">Project</a></p>`,
    }).catch((e) => console.error('model review email', e.message));
  }
  return { status: action, next: a.next };
}

// Client (shop drawings): upload links for their marked-up set, straight to the job's Dropbox
// (03_Design/Shop drawings/Client markups). Up to 5 files per review.
export async function markupLinks(token, names) {
  const r = await openReview(token);
  if (r.kind !== 'drawings') throw new ModelError('Markups go with shop drawings.');
  const list = (Array.isArray(names) ? names : []).map((n) => String(n).replace(/[\\/:*?"<>|]/g, '_').slice(0, 120)).filter((n) => /\.(pdf|png|jpe?g|heic)$/i.test(n));
  if (!list.length) throw new ModelError('Upload a PDF or a photo of your marked-up set.');
  if ((r.markups || []).length + list.length > 5) throw new ModelError('Five marked-up files at most. Email the rest to info@arcana.work.');
  const stamp = new Date().toISOString().slice(0, 10);
  const named = list.map((n) => `V${r.version} ${stamp} ${n}`);
  const links = await uploadLinksTo(`${r.dropbox_folder}/${KINDS.drawings.dir}/Client markups`, named);
  return { links, names: named };
}
export async function markupsDone(token, names) {
  const r = await openReview(token);
  const add = (Array.isArray(names) ? names : []).map((n) => ({ name: String(n).slice(0, 160), at: new Date().toISOString() })).slice(0, 5);
  const all = [...(r.markups || []), ...add].slice(0, 5);
  await query(`update model_reviews set markups = $1::jsonb where id = $2`, [JSON.stringify(all), r.id]);
  await log(r.project_id, 'Client', `Client uploaded a marked-up set for shop drawings V${r.version}: ${add.map((m) => m.name).join(', ')}`);
  return all;
}
export async function removeMarkup(token, name) {
  const r = await openReview(token);
  const left = (r.markups || []).filter((m) => m.name !== name);
  await query(`update model_reviews set markups = $1::jsonb where id = $2`, [JSON.stringify(left), r.id]);
  return left;
}
