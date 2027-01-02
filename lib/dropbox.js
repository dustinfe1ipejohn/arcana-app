// Dropbox: files upload straight from the browser into the inquiry's folder, skipping Vercel's 4.5 MB
// request limit. One-time setup: Settings → Connect Dropbox. Only a refresh token is kept, in the settings table.
import { query } from './db.js';

const API = 'https://api.dropboxapi.com/2';
const CONTENT = 'https://content.dropboxapi.com/2';

async function getSetting(k) { const { rows } = await query(`select value from settings where key = $1`, [k]); return rows[0]?.value ?? null; }
async function setSetting(k, v) { await query(`insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [k, v]); }

export const dropboxConfigured = () => !!(process.env.DROPBOX_APP_KEY && process.env.DROPBOX_APP_SECRET);
// Pre-deposit inquiries live in the pipeline folder (see the Dropbox project folder template):
// Arcana Projects/_Pipeline/INQ-26-0012_ClientName/01_Intake
// Where everything lives in Dropbox (changed 1/2027 from "Arcana Projects"):
//   Family Room/1_Projects/<year>/<job folders>     every job, by year
//   Family Room/2_APP ASSETS/_Pipeline, ST-120 Certificates, _Log Photos, _Log Audio   what the app keeps for itself
export const OLD_BASE = '/Arcana Projects';
export const projectsRoot = () => '/Family Room/1_Projects';
export const assetsRoot = () => '/Family Room/2_APP ASSETS';
export const inquiryRoot = () => `${assetsRoot()}/_Pipeline`;
export const clientSlug = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join('').slice(0, 40) || 'Client';
export const folderUrl = (path) => 'https://www.dropbox.com/home' + path.split('/').map(encodeURIComponent).join('/');
const redirectUri = (origin) => `${process.env.APP_URL || origin}/api/dropbox/callback`;

export function dropboxAuthUrl(origin) {
  const p = new URLSearchParams({
    client_id: process.env.DROPBOX_APP_KEY, redirect_uri: redirectUri(origin), response_type: 'code',
    token_access_type: 'offline', force_reapprove: 'true',
  });
  return `https://www.dropbox.com/oauth2/authorize?${p}`;
}

async function token(body) {
  const res = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...body, client_id: process.env.DROPBOX_APP_KEY, client_secret: process.env.DROPBOX_APP_SECRET }),
  });
  return res.json();
}

export async function finishDropboxConnect(code, origin) {
  const t = await token({ code, grant_type: 'authorization_code', redirect_uri: redirectUri(origin) });
  if (!t.refresh_token) throw new Error(t.error_description || t.error || 'Dropbox did not return a refresh token');
  await setSetting('dropbox_refresh_token', t.refresh_token);
  // Team accounts: work from the team space root, so folders land beside the shared project folders.
  const me = await call('users/get_current_account', null, t.access_token, null);
  const ri = me.root_info || {};
  await setSetting('dropbox_root_ns', ri.root_namespace_id && ri.root_namespace_id !== ri.home_namespace_id ? ri.root_namespace_id : '');
  await setSetting('dropbox_account', me.email || 'connected');
}

export async function dropboxAccount() { return getSetting('dropbox_account'); }
export async function dropboxReady() {
  if (!dropboxConfigured()) return false;
  try { return !!(await getSetting('dropbox_refresh_token')); } catch { return false; }
}

const g = globalThis;
async function accessToken() {
  if (g.__dbxTok && g.__dbxTok.exp > Date.now() + 60_000) return g.__dbxTok.v;
  const refresh = await getSetting('dropbox_refresh_token');
  if (!refresh) throw new Error('Dropbox is not connected yet (Settings → Connect Dropbox).');
  const t = await token({ grant_type: 'refresh_token', refresh_token: refresh });
  if (!t.access_token) throw new Error(`Dropbox sign-in expired — reconnect Dropbox (${t.error || 'no token'})`);
  g.__dbxTok = { v: t.access_token, exp: Date.now() + (t.expires_in || 3600) * 1000 };
  return t.access_token;
}

// HTTP headers must be ASCII: escape anything else in the JSON argument.
const headerJson = (o) => JSON.stringify(o).replace(/[\u007f-￿]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

export async function call(path, body, tok, rootNs) {
  const ns = rootNs === undefined ? await getSetting('dropbox_root_ns') : rootNs;
  const headers = { Authorization: `Bearer ${tok || (await accessToken())}` };
  if (ns) headers['Dropbox-API-Path-Root'] = headerJson({ '.tag': 'root', root: ns });
  if (body !== null) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API}/${path}`, { method: 'POST', headers, body: body === null ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let j; try { j = JSON.parse(text); } catch { j = { error_summary: text }; }
  if (!res.ok) { const e = new Error(`Dropbox ${path}: ${j.error_summary || res.status}`); e.dropbox = j; throw e; }
  return j;
}

const safeName = (s) => String(s).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120) || 'file';

// One link per file, valid 4 hours, each up to 150 MB. The browser POSTs the file to it.
export async function uploadLinks(batch, names) {
  const dir = `${inquiryRoot()}/_incoming/${batch}`;
  const out = [];
  for (const n of names) {
    const j = await call('files/get_temporary_upload_link', {
      commit_info: { path: `${dir}/${safeName(n)}`, mode: 'add', autorename: true, mute: true }, duration: 14400,
    });
    out.push(j.link);
  }
  return out;
}

// After the inquiry is saved: move the uploads into
// "Arcana Projects/_Pipeline/INQ-26-0012_ClientName/01_Intake" and return the paths, file list and link.
export async function moveUploads(batch, ref, client) {
  const root = inquiryRoot();
  const folder = `${root}/${ref}_${clientSlug(client)}`;
  const intake = `${folder}/01_Intake`;
  await call('files/create_folder_v2', { path: folder, autorename: false }).catch(() => {});
  let files = [];
  if (batch) {
    const from = `${root}/_incoming/${batch}`;
    try {
      const list = await call('files/list_folder', { path: from });
      files = list.entries.filter((e) => e['.tag'] === 'file').map((e) => ({ name: e.name, size: e.size }));
      await call('files/move_v2', { from_path: from, to_path: intake, autorename: false });
    } catch (e) {
      if (!String(e.message).includes('not_found')) throw e;
      files = [];
    }
  }
  if (!files.length) await call('files/create_folder_v2', { path: intake, autorename: false }).catch(() => {});
  return { folder, intake, files, url: folderUrl(folder) };
}

// Small server-side upload (the intake PDF), under Dropbox's 150 MB single-call limit.
export async function putFile(folder, filename, buf, { keepBoth = false } = {}) {
  const headers = {
    Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/octet-stream',
    'Dropbox-API-Arg': headerJson({ path: `${folder}/${safeName(filename)}`, mode: keepBoth ? 'add' : 'overwrite', autorename: keepBoth, mute: true }),
  };
  const ns = await getSetting('dropbox_root_ns');
  if (ns) headers['Dropbox-API-Path-Root'] = headerJson({ '.tag': 'root', root: ns });
  const res = await fetch(`${CONTENT}/files/upload`, { method: 'POST', headers, body: buf });
  if (!res.ok) throw new Error(`Dropbox upload: ${await res.text()}`);
}

// Delete one file; a file that is already gone counts as deleted.
export async function deleteFile(path) {
  try { await call('files/delete_v2', { path }); }
  catch (e) { if (!/not_found/.test(e.message)) throw e; }
}

// ---------- Zip attachments: unpacked into the same folder, zip deleted ----------
// Files come out flat in 01_Intake (so the file list, thumbnails and intake PDF see them). Same name twice →
// "parent folder - name". Mac junk (__MACOSX, .DS_Store) is skipped. A zip that can't be unpacked
// (password, damaged, too big, ran out of time) stays as it is and is reported back.
const ZIP_MAX = 250 * 1024 * 1024;        // the zip itself
const UNZIP_MAX = 600 * 1024 * 1024;      // everything inside, unpacked
const UNZIP_FILES = 500;
export const isZip = (n) => /\.zip$/i.test(String(n));

export async function expandZips(folder, names, { deadline = Date.now() + 40000 } = {}) {
  const { unzipSync } = await import('fflate');
  const out = [];
  const notes = [];
  for (const name of names) {
    if (!isZip(name)) { out.push(name); continue; }
    try {
      const buf = await downloadFile(`${folder}/${name}`);
      if (buf.length > ZIP_MAX) throw new Error('over 250 MB');
      let count = 0, total = 0;
      const files = unzipSync(new Uint8Array(buf), {
        filter: (f) => {
          const parts = f.name.split('/');
          if (f.name.endsWith('/') || parts.includes('__MACOSX') || /^\._|^\.DS_Store$|^Thumbs\.db$/i.test(parts.at(-1))) return false;
          count += 1; total += f.originalSize;
          if (count > UNZIP_FILES) throw new Error(`more than ${UNZIP_FILES} files`);
          if (total > UNZIP_MAX) throw new Error('over 600 MB unpacked');
          return true;
        },
      });
      const entries = Object.entries(files);
      if (!entries.length) throw new Error('it was empty');
      const base = (p) => p.split('/').filter(Boolean).at(-1);
      const seen = new Map();
      for (const [p] of entries) seen.set(base(p), (seen.get(base(p)) || 0) + 1);
      const made = [];
      for (let i = 0; i < entries.length; i += 4) {
        if (Date.now() > deadline) throw new Error(`ran out of time after ${made.length} of ${entries.length} files`);
        await Promise.all(entries.slice(i, i + 4).map(async ([p, data]) => {
          const segs = p.split('/').filter((x) => x && x !== '..' && x !== '.');
          const fname = seen.get(base(p)) > 1 && segs.length > 1 ? `${segs.at(-2)} - ${segs.at(-1)}` : segs.at(-1);
          await putFile(folder, fname, Buffer.from(data), { keepBoth: true });
          made.push(safeName(fname));
        }));
      }
      await call('files/delete_v2', { path: `${folder}/${name}` });
      out.push(...made);
      notes.push(`Unzipped ${name}: ${made.length} file${made.length === 1 ? '' : 's'} added, zip deleted.`);
    } catch (e) {
      out.push(name);
      const why = /encrypt|password/i.test(e.message) ? 'it is password-protected' : String(e.message).slice(0, 120);
      notes.push(`Couldn't unzip ${name} (${why}). The zip is still in the folder.`);
    }
  }
  return { names: out, notes };
}

// Small JPEG previews of the photos in an inquiry folder, for the intake PDF.
// Dropbox renders them, so iPhone HEIC photos work too. Up to 12, fetched in parallel.
const THUMB_EXT = /\.(jpe?g|png|heic|heif|webp|gif|tiff?|bmp)$/i;
export async function thumbnails(folder, files, size = 'w640h480') {
  const pics = files.filter((f) => THUMB_EXT.test(f.name) && !f.name.startsWith('Tax certificate - ')).slice(0, 12);
  if (!pics.length) return [];
  const tok = await accessToken();
  const ns = await getSetting('dropbox_root_ns');
  const out = await Promise.all(pics.map(async (f) => {
    const headers = {
      Authorization: `Bearer ${tok}`,
      'Dropbox-API-Arg': headerJson({ resource: { '.tag': 'path', path: `${folder}/${f.name}` }, format: 'jpeg', size, mode: 'fitone_bestfit' }),
    };
    if (ns) headers['Dropbox-API-Path-Root'] = headerJson({ '.tag': 'root', root: ns });
    try {
      const res = await fetch(`${CONTENT}/files/get_thumbnail_v2`, { method: 'POST', headers });
      if (!res.ok) { console.error('Thumbnail failed', f.name, await res.text()); return null; }
      return { name: f.name, type: 'jpg', data: Buffer.from(await res.arrayBuffer()) };
    } catch (e) { console.error('Thumbnail failed', f.name, e.message); return null; }
  }));
  return out.filter(Boolean);
}

// ---------- Used by the app (signed-in people) ----------
export const intakePath = (ref, client) => `${inquiryRoot()}/${ref}_${clientSlug(client)}/01_Intake`;

// Upload links straight into an inquiry's 01_Intake folder (made if missing).
export async function intakeUploadLinks(intake, names) {
  const folder = intake.replace(/\/01_Intake$/, '');
  await call('files/create_folder_v2', { path: folder, autorename: false }).catch(() => {});
  await call('files/create_folder_v2', { path: intake, autorename: false }).catch(() => {});
  const out = [];
  for (const n of names) {
    const j = await call('files/get_temporary_upload_link', {
      commit_info: { path: `${intake}/${safeName(n)}`, mode: 'add', autorename: true, mute: true }, duration: 14400,
    });
    out.push(j.link);
  }
  return out;
}

export async function listIntake(intake) {
  try {
    const j = await call('files/list_folder', { path: intake });
    return j.entries.filter((e) => e['.tag'] === 'file').map((e) => ({ name: e.name, size: e.size, at: e.server_modified }))
      .sort((a, b) => a.at.localeCompare(b.at));
  } catch (e) {
    if (String(e.message).includes('not_found')) return [];
    throw e;
  }
}

// ---------- ST-120 certificates: one folder for all of them ----------
export const st120Folder = () => `${assetsRoot()}/ST-120 Certificates`;
// "ST-120 - Big Gallery - 2026-12-09.pdf"
export function st120Name(client, original) {
  const ext = (String(original).match(/\.([a-z0-9]{2,5})$/i)?.[1] || 'pdf').toLowerCase();
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  return safeName(`ST-120 - ${String(client).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)} - ${day}.${ext}`);
}
export async function st120UploadLink(filename) {
  await call('files/create_folder_v2', { path: st120Folder(), autorename: false }).catch(() => {});
  const path = `${st120Folder()}/${filename}`;
  const j = await call('files/get_temporary_upload_link', { commit_info: { path, mode: 'add', autorename: true, mute: true }, duration: 3600 });
  return { link: j.link, path };
}
// After upload: the real name Dropbox gave it (autorename may add " (1)"), and a link that opens it in Dropbox.
export async function st120Saved(path) {
  const folder = st120Folder();
  const want = path.slice(folder.length + 1).replace(/\.[^.]+$/, '');
  const j = await call('files/list_folder', { path: folder });
  const hit = j.entries.filter((e) => e['.tag'] === 'file' && e.name.startsWith(want)).sort((a, b) => b.server_modified.localeCompare(a.server_modified))[0];
  if (!hit) return null;
  return { name: hit.name, url: `${folderUrl(folder)}?preview=${encodeURIComponent(hit.name)}` };
}

// One file's bytes, to show an intake PDF or photo inside the app (Proposal Generator).
// A 4-hour direct link to one file, for the browser to fetch itself (big 3D models skip our server).
export async function tempLink(path) { return (await call('files/get_temporary_link', { path })).link; }

export async function downloadFile(path) {
  const tok = await accessToken();
  const ns = await getSetting('dropbox_root_ns');
  const headers = { Authorization: `Bearer ${tok}`, 'Dropbox-API-Arg': headerJson({ path }) };
  if (ns) headers['Dropbox-API-Path-Root'] = headerJson({ '.tag': 'root', root: ns });
  const res = await fetch(`${CONTENT}/files/download`, { method: 'POST', headers });
  if (!res.ok) throw new Error(`Dropbox download: ${(await res.text()).slice(0, 200)}`);
  return Buffer.from(await res.arrayBuffer());
}

// Signed: "2_APP ASSETS/_Pipeline/INQ-26-0012_Client" → "1_Projects/2026/26877_Client_ShortDesc" with the rest of the phase folders.
// (Project folder template: 01_Intake, 02_Proposal, 03_Design, 04_Fabrication, 05_Photos.)
// Every job folder: the phases, with Design split into what the client reviews.
export const PHASES = ['01_Intake', '02_Proposal', '03_Design', '03_Design/3D model', '03_Design/Samples', '03_Design/Shop drawings', '04_Fabrication', '05_Photos'];
// Adds whichever phase folders a job folder is missing (jobs from Monday, or made before the layout grew).
export async function fillJobFolder(folder) {
  let made = 0;
  for (const f of PHASES) {
    try { await call('files/create_folder_v2', { path: `${folder}/${f}`, autorename: false }); made += 1; }
    catch (e) { if (!/conflict/.test(String(e.message))) throw e; }
  }
  return made;
}
export async function promoteFolder(from, code, client, desc) {
  const root = projectsRoot();
  const short = desc ? clientSlug(desc).slice(0, 24) : '';
  const to = `${root}/20${String(code).slice(0, 2)}/${code}_${clientSlug(client)}${short ? `_${short}` : ''}`;
  // Move the inquiry's folder into the job's spot, unless it already is that folder or one holds the other
  // (Dropbox refuses those as duplicated_or_nested_paths): then the job folder is simply made where it belongs.
  const a = String(from || '').replace(/\/+$/, '').toLowerCase(), b = to.toLowerCase();
  const nested = a && (a === b || b.startsWith(`${a}/`) || a.startsWith(`${b}/`));
  if (from && !nested) {
    try { await call('files/move_v2', { from_path: from, to_path: to, autorename: true }); }
    catch (e) { if (!/not_found|duplicated_or_nested_paths/.test(String(e.message))) throw e; }
  }
  for (const f of PHASES) await call('files/create_folder_v2', { path: `${to}/${f}`, autorename: false }).catch(() => {});
  return { folder: to, url: folderUrl(to) };
}

// ---------- Project card: files per milestone ----------
// Upload links into a folder inside a job's folder (the folder and its parents are made if missing).
export async function uploadLinksTo(folder, names) {
  const parts = folder.split('/').filter(Boolean);
  for (let i = 1; i <= parts.length; i++) await call('files/create_folder_v2', { path: '/' + parts.slice(0, i).join('/'), autorename: false }).catch(() => {});
  const out = [];
  for (const n of names) {
    const j = await call('files/get_temporary_upload_link', {
      commit_info: { path: `${folder}/${safeName(n)}`, mode: 'add', autorename: true, mute: true }, duration: 14400,
    });
    out.push(j.link);
  }
  return out;
}
