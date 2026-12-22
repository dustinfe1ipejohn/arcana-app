// Quick log (log.arcana.work): hold a thread to talk, tap it to type. Every note lands on one thread
// (a project, an open inquiry or a shop & admin item) and, for projects and inquiries, in that job's history too.
// A voice note is saved to Dropbox and sent to OpenAI for its transcript at the same time; if either fails,
// the audio waits in log_audio and the 5-minute cron tries again.
import { query } from './db.js';
import { todosFromNote } from './todos.js';
import { dropboxReady, putFile, deleteFile, downloadFile } from './dropbox.js';
import { createLead } from './leads.js';

export class LogError extends Error {}

// Photos tab: what kind of photos, and the Dropbox subfolder of the project's 05_Photos they go in.
export const PHOTO_KINDS = { site: 'Site', sample: 'Samples', progress: 'Progress' };
const PHOTO_WORD = { site: 'Site photos', sample: 'Sample photos', progress: 'Progress photos' };

const TZ = 'America/New_York';
const KINDS = ['project', 'inquiry', 'shop'];
const clean = (v, max = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const digits = (s) => String(s || '').replace(/\D/g, '');

// ---------- Tags: picked from the words in the note, changeable on the tag screen ----------
export const TAGS = [
  { n: 'Drawings', d: 'sent, revised, approved', k: ['drawing', 'dwg', 'revision', 'sketch', 'cad', 'shop drawing'] },
  { n: 'Quote', d: 'prices, bids, proposals', k: ['quote', 'price', 'pricing', 'estimate', 'bid', 'proposal'] },
  { n: 'Material', d: 'ordered, cut, in stock', k: ['material', 'steel', 'aluminum', 'plywood', 'oak', 'walnut', 'tube', 'order', 'lead time', 'in stock'] },
  { n: 'Delivery', d: 'pickups, drop-offs', k: ['deliver', 'pickup', 'pick up', 'shipped', 'arrived', 'drop off', 'install'] },
  { n: 'Client', d: 'calls, decisions', k: ['client', 'called', 'emailed', 'meeting', 'approved', 'wants'] },
  { n: 'Issue', d: 'problems, redos', k: ['problem', 'issue', 'wrong', 'broke', 'redo', 'mistake', 'late', 'blocked', 'stuck'] },
  { n: 'Cash out', d: 'job or office spend', k: ['cash', 'paid', 'dollars', 'withdraw', 'bucks'] },
  { n: 'Supplies', d: 'shop reorder', k: ['screws', 'supplies', 'blades', 'gas', 'wire', 'consumable', 'discs'] },
  { n: 'Repair', d: 'shop fixes, machines', k: ['fix', 'repair', 'broke', 'service', 'leak', 'replace'] },
  { n: 'Office', d: 'admin, bookkeeping', k: ['invoice', 'insurance', 'permit', 'office', 'bookkeep', 'tax'] },
  { n: 'To do', d: 'follow up later', k: ['need to', 'to do', 'remember', 'tomorrow', 'follow up'] },
  // Picked by hand only (no words pick it): a project note tagged Delivered marks the job delivered.
  { n: 'Delivered', d: 'job left the shop', k: [] },
];
const SHOP_TAGS = ['Repair', 'Supplies', 'Cash out', 'Office', 'Issue', 'To do'];
export const tagsFor = (kind) => TAGS.filter((t) => (kind === 'shop' ? SHOP_TAGS.includes(t.n) : t.n !== 'Repair' && (kind === 'project' || t.n !== 'Delivered')));
export const autoTags = (text, kind) => { const x = String(text || '').toLowerCase(); return tagsFor(kind).filter((t) => t.k.some((k) => x.includes(k))).map((t) => t.n); };

// ---------- Dates heard in a note ----------
// "Monday" said on a Friday could mean this coming one or the week after, so it is asked on the tag screen;
// a clear one ("Thursday", "tomorrow", "Dec 21") is filled in, with a Change button.
const ymdNY = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const addDays = (ymd, n) => { const t = new Date(ymd + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const DAYS = ['sun', 'mon', 'tues', 'wednes', 'thurs', 'fri', 'satur'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const cap = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());
export function heardDate(text, at = new Date()) {
  const x = String(text || '').toLowerCase();
  const today = ymdNY(at);
  const dow = new Date(today + 'T12:00:00Z').getUTCDay();
  if (/\btomorrow\b/.test(x)) return { options: [addDays(today, 1)], heard: 'Tomorrow' };
  if (/\btoday\b/.test(x)) return { options: [today], heard: 'Today' };
  const m = x.match(/\b(?:(this|next)\s+)?(sun|mon|tues|wednes|thurs|fri|satur)day\b/);
  if (m) {
    const n = (DAYS.indexOf(m[2]) - dow + 7) % 7;
    const heard = cap(m[0]);
    if (n === 0) return { options: [today, addDays(today, 7)], heard, ask: true };
    if (m[1] === 'this') return { options: [addDays(today, n)], heard };
    if (n <= 3) return { options: [addDays(today, n), addDays(today, n + 7)], heard, ask: true };
    return { options: [addDays(today, n)], heard };
  }
  const md = x.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/) || null;
  const sl = !md && x.match(/\b(\d{1,2})\/(\d{1,2})\b/);
  if (md || sl) {
    const mo = md ? MONTHS.indexOf(md[1].slice(0, 3)) + 1 : Number(sl[1]);
    const dd = Number(md ? md[2] : sl[2]);
    if (mo >= 1 && mo <= 12 && dd >= 1 && dd <= 31) {
      let y = Number(today.slice(0, 4));
      let ymd = `${y}-${String(mo).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
      if (ymd < addDays(today, -60)) ymd = `${y + 1}${ymd.slice(4)}`; // "Jan 5" said in December is next year
      return { options: [ymd], heard: md ? cap(md[0]) : sl[0] };
    }
  }
  return null;
}

// ---------- Transcription vocabulary: a Google Sheet published as CSV (column A word, column B what it gets misheard as) ----------
const SHOP_WORDS = ['ARCANA', 'powder coat', 'plasma table', 'laser welder', 'mild steel', 'stainless', 'aluminum', 'plywood', 'MDF',
  'walnut', 'white oak', 'CNC', 'MultiCam', 'bandsaw', 'TIG', 'MIG', 'shop drawings', 'deposit', 'install', 'blackened steel'];
function csvRows(t) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
const g = globalThis;
async function vocab() {
  const url = process.env.LOG_VOCAB_CSV_URL;
  if (!url) return { words: [], fix: [] };
  if (g.__logVocab && g.__logVocab.exp > Date.now()) return g.__logVocab.v;
  let v = { words: [], fix: [] };
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: 'follow' });
    if (r.ok) {
      const rows = csvRows(await r.text()).filter((r) => clean(r[0]));
      if (rows[0] && /^(word|term|name)s?$/i.test(clean(rows[0][0]))) rows.shift();
      const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      v = {
        words: rows.map((r) => clean(r[0], 60)).slice(0, 100),
        fix: rows.flatMap((r) => String(r[1] || '').split(/[;,|]/).map((m) => clean(m, 60)).filter(Boolean)
          .map((m) => ({ re: new RegExp(`\\b${esc(m)}\\b`, 'gi'), to: clean(r[0], 60) }))),
      };
    }
  } catch (e) { console.error('log vocab', e.message); }
  g.__logVocab = { v, exp: Date.now() + 3600e3 };
  return v;
}

// ---------- Threads ----------
async function thread(kind, id) {
  if (kind === 'project') return (await query(`select id, code, name, coalesce(company, client_name) as client from projects where id = $1`, [id])).rows[0];
  if (kind === 'inquiry') return (await query(`select id, ref as code, project_name as name, coalesce(company, name) as client from inquiries where id = $1`, [id])).rows[0];
  if (kind === 'shop') return (await query(`select id, code, title as name, null as client from shop_threads where id = $1`, [id])).rows[0];
  return null;
}

export async function logData() {
  const [projects, inquiries, shop, stats, notes, photos] = await Promise.all([
    query(`select id, code, name, coalesce(company, client_name) as client, phone, stage from projects where stage <> 'paid' order by code desc`),
    query(`select id, ref as code, project_name as name, coalesce(company, name) as client, phone, stage from inquiries where stage in ('new','talk','quote','sent') order by created_at desc`),
    query(`select id, code, title as name from shop_threads where done_at is null order by code`),
    query(`select thread_kind as kind, thread_id as id, count(*)::int as n, max(at) as last from log_notes group by 1, 2`),
    query(`select n.id, n.cid, n.at, n.who, n.thread_kind as kind, n.thread_id as tid, n.source, n.status, n.body, n.duration_ms, n.audio_path,
              n.tags, to_char(n.due_date, 'YYYY-MM-DD') as due_date, n.date_heard, n.date_options, n.date_state, n.photo_kind,
              coalesce(p.name, i.project_name, s.title) as t_name, coalesce(p.code, i.ref, s.code) as t_code
         from log_notes n
         left join projects p on n.thread_kind = 'project' and p.id = n.thread_id
         left join inquiries i on n.thread_kind = 'inquiry' and i.id = n.thread_id
         left join shop_threads s on n.thread_kind = 'shop' and s.id = n.thread_id
        where n.at > now() - interval '21 days' order by n.at desc limit 600`),
    query(`select id, note_cid, photo_kind, shared, (path is not null) as saved from log_photos where at > now() - interval '21 days' order by id`),
  ]);
  const st = new Map(stats.rows.map((r) => [`${r.kind}:${r.id}`, r]));
  const add = (kind) => (r) => ({ ...r, kind, n: st.get(`${kind}:${r.id}`)?.n || 0, last: st.get(`${kind}:${r.id}`)?.last || null });
  return {
    threads: [...projects.rows.map(add('project')), ...inquiries.rows.map(add('inquiry')), ...shop.rows.map(add('shop'))],
    notes: notes.rows.map(shape),
    photos: photos.rows,
    tags: TAGS.map(({ n, d }) => ({ n, d })),
    shopTags: SHOP_TAGS,
  };
}

const shape = (n) => ({ ...n, date_options: n.date_options ? JSON.parse(n.date_options) : null });

async function getNote(id) {
  const { rows } = await query(
    `select n.*, to_char(n.due_date, 'YYYY-MM-DD') as due_date, n.thread_kind as kind, n.thread_id as tid,
            coalesce(p.name, i.project_name, s.title) as t_name, coalesce(p.code, i.ref, s.code) as t_code
       from log_notes n
       left join projects p on n.thread_kind = 'project' and p.id = n.thread_id
       left join inquiries i on n.thread_kind = 'inquiry' and i.id = n.thread_id
       left join shop_threads s on n.thread_kind = 'shop' and s.id = n.thread_id
      where n.id = $1`, [id]);
  return rows[0] ? shape(rows[0]) : null;
}

// ---------- The job's own history (project_events / inquiry_events) ----------
// Off on Vercel preview builds unless LOG_WRITE_EVENTS=1, so test notes don't land in real job histories.
const eventsOn = () => (process.env.LOG_WRITE_EVENTS ? process.env.LOG_WRITE_EVENTS === '1' : process.env.VERCEL_ENV !== 'preview');
const fmtDay = (ymd) => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
function eventBody(n) {
  let s = `Log${n.source === 'voice' ? ' (voice)' : ''}${n.photo_kind ? ` · ${PHOTO_WORD[n.photo_kind] || 'Photos'}` : ''}: ${n.body || ''}`;
  if (n.tags?.length) s += ` · ${n.tags.join(', ')}`;
  if (n.due_date) s += ` · date ${fmtDay(n.due_date)}`;
  return s.slice(0, 2000);
}
async function syncEvent(n) {
  if (n.thread_kind === 'project' && n.status === 'ready' && (n.tags || []).includes('Delivered')) await deliveredByNote(n.thread_id, n.who);
  // "Next steps …" in a project note becomes the project's to-do list (once per note; not from preview test notes).
  if (n.thread_kind === 'project' && n.status === 'ready' && eventsOn()) await todosFromNote({ projectId: n.thread_id, noteId: n.id, body: n.body, who: n.who }).catch((e) => console.error('todos', e.message));
  if (n.thread_kind === 'shop' || n.status !== 'ready' || !eventsOn()) return;
  const body = eventBody(n);
  const table = n.thread_kind === 'project' ? 'project_events' : 'inquiry_events';
  if (n.event_id) { await query(`update ${table} set body = $1 where id = $2`, [body, n.event_id]); return; }
  const r = n.thread_kind === 'project'
    ? await query(`insert into project_events (project_id, at, who, body) values ($1,$2,$3,$4) returning id`, [n.thread_id, n.at, n.who, body])
    : await query(`insert into inquiry_events (inquiry_id, at, who, kind, body) values ($1,$2,$3,'note',$4) returning id`, [n.thread_id, n.at, n.who, body]);
  await query(`update log_notes set event_id = $1 where id = $2`, [r.rows[0].id, n.id]);
}

// A note tagged Delivered moves the job to "Delivered, awaiting final payment" (once; later notes change nothing).
export async function deliveredByNote(projectId, who) {
  const r = await query(`update projects set stage = 'done', stage_at = now() where id = $1 and stage not in ('done','paid') returning id`, [projectId]);
  if (r.rows[0]) await query(`insert into project_events (project_id, who, body) values ($1,$2,$3)`, [projectId, who, 'Marked delivered by a log note tagged Delivered']);
}

function dateFields(text, at) {
  const h = heardDate(text, at);
  if (!h) return { due_date: null, date_heard: null, date_options: null, date_state: 'none' };
  return { due_date: h.ask ? null : h.options[0], date_heard: h.heard, date_options: JSON.stringify(h.options), date_state: h.ask ? 'ask' : 'set' };
}

function checkThreadArgs(kind, id) {
  if (!KINDS.includes(kind) || !Number.isInteger(id) || id < 1) throw new LogError('Pick a thread first.');
}
const whenRecorded = (v) => { const d = new Date(v); return Number.isFinite(d.getTime()) && Math.abs(Date.now() - d) < 30 * 86400e3 ? d : new Date(); };

// ---------- Typed note ----------
export async function saveText({ who, kind, id, cid, at, text, tags, photoKind }) {
  checkThreadArgs(kind, id);
  const pk = PHOTO_KINDS[photoKind] ? photoKind : null;
  const body = String(text || '').replace(/\r\n/g, '\n').trim().slice(0, 4000);
  if (!body && !pk) throw new LogError('The note is empty.');
  if (!(await thread(kind, id))) throw new LogError('That thread is gone. Pull down to refresh.');
  if (cid) { const have = (await query(`select id from log_notes where cid = $1`, [cid])).rows[0]; if (have) return getNote(have.id); }
  const t = whenRecorded(at);
  const userTags = Array.isArray(tags) ? cleanTags(tags, kind) : null;
  const d = dateFields(body, t);
  const { rows } = await query(
    `insert into log_notes (cid, at, who, thread_kind, thread_id, source, status, body, tags, tags_user, due_date, date_heard, date_options, date_state, photo_kind)
     values ($1,$2,$3,$4,$5,'text','ready',$6,$7,$8,$9,$10,$11,$12,$13) returning id`,
    [cid || null, t, who, kind, id, body, userTags || autoTags(body, kind), !!userTags, d.due_date, d.date_heard, d.date_options, d.date_state, pk],
  );
  const n = await getNote(rows[0].id);
  await syncEvent(n);
  return getNote(n.id);
}

const cleanTags = (tags, kind) => { const ok = tagsFor(kind).map((t) => t.n); return [...new Set(tags.map(String))].filter((t) => ok.includes(t)); };

// ---------- Voice note ----------
const extFor = (mime) => (/mp4|m4a|aac/.test(mime) ? 'm4a' : /webm/.test(mime) ? 'webm' : /ogg/.test(mime) ? 'ogg' : /wav/.test(mime) ? 'wav' : /mpeg|mp3/.test(mime) ? 'mp3' : 'm4a');
export const MAX_AUDIO = 4 * 1024 * 1024; // under Vercel's 4.5 MB request limit; a minute of phone audio is ~0.5 MB

export async function saveVoice({ who, kind, id, cid, at, mime, buf, durationMs, tags, photoKind }) {
  checkThreadArgs(kind, id);
  if (!buf?.length) throw new LogError('No audio came through.');
  if (buf.length > MAX_AUDIO) throw new LogError('That recording is too long. Keep voice notes under a minute.');
  if (!(await thread(kind, id))) throw new LogError('That thread is gone. Pull down to refresh.');
  if (cid) { const have = (await query(`select id from log_notes where cid = $1`, [cid])).rows[0]; if (have) return getNote(have.id); }
  const userTags = Array.isArray(tags) ? cleanTags(tags, kind) : null;
  const { rows } = await query(
    `insert into log_notes (cid, at, who, thread_kind, thread_id, source, status, duration_ms, tags, tags_user, photo_kind)
     values ($1,$2,$3,$4,$5,'voice','pending',$6,$7,$8,$9) returning id`,
    [cid || null, whenRecorded(at), who, kind, id, Number(durationMs) || null, userTags || [], !!userTags, PHOTO_KINDS[photoKind] ? photoKind : null],
  );
  const noteId = rows[0].id;
  await query(`insert into log_audio (note_id, mime, data) values ($1,$2,$3)`, [noteId, String(mime || 'audio/mp4').slice(0, 60), buf]);
  await processNote(noteId);
  return getNote(noteId);
}

async function transcribe(buf, mime, prompt) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('OPENAI_API_KEY is not set in Vercel yet');
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: mime || 'audio/mp4' }), `note.${extFor(mime || '')}`);
  fd.append('model', process.env.OPENAI_TRANSCRIBE_MODEL || 'gpt-4o-mini-transcribe');
  fd.append('language', 'en');
  if (prompt) fd.append('prompt', prompt.slice(0, 900));
  const r = await fetch(`${(process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '')}/audio/transcriptions`, {
    method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: fd, signal: AbortSignal.timeout(40000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.message || `OpenAI said ${r.status}`);
  return String(j.text || '').trim();
}

const audioFolder = (d) => '/' + (process.env.LOG_DROPBOX_ROOT || 'Arcana Projects/_Log Audio').replace(/^\/+|\/+$/g, '') + '/' + ymdNY(d).slice(0, 7);
const audioName = (n, t, mime) => {
  const hm = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(n.at).replace(':', '');
  return `${ymdNY(n.at)}_${hm}_${(t?.code || n.thread_kind).replace(/[^\w-]+/g, '')}_${n.who || 'someone'}_n${n.id}.${extFor(mime || '')}`;
};

// Transcribe and save to Dropbox side by side. Whatever is still missing is retried by the cron.
export async function processNote(noteId) {
  const n = await getNote(noteId);
  if (!n) return null;
  const a = (await query(`select mime, data from log_audio where note_id = $1`, [noteId])).rows[0];
  if (!a) return n;
  const buf = Buffer.from(a.data);
  const t = await thread(n.thread_kind, n.thread_id);
  const needText = n.status === 'pending';
  const needBox = !n.audio_path && (await dropboxReady());
  const v = needText ? await vocab() : null;
  const prompt = v && `Voice note from ARCANA, a metal and wood fabrication shop in Brooklyn. It is about "${t?.name || ''}"${t?.code ? ` (${t.code})` : ''}${t?.client ? ` for ${t.client}` : ''}. Words that may come up: ${[...v.words, ...SHOP_WORDS].join(', ')}.`;
  const [text, box] = await Promise.allSettled([
    needText ? transcribe(buf, a.mime, prompt) : Promise.resolve(null),
    needBox ? (async () => { const f = audioFolder(n.at); const name = audioName(n, t, a.mime); await putFile(f, name, buf, { keepBoth: true }); return `${f}/${name}`; })() : Promise.resolve(null),
  ]);
  if (needBox) {
    if (box.status === 'fulfilled') await query(`update log_notes set audio_path = $1 where id = $2`, [box.value, noteId]);
    else console.error('log dropbox', box.reason?.message);
  }
  if (needText) {
    if (text.status === 'fulfilled') {
      let body = text.value || '';
      for (const f of v.fix) body = body.replace(f.re, f.to);
      body = body || '(nothing heard in the recording)';
      const d = n.date_state === 'none' ? dateFields(body, n.at) : {};
      await query(
        `update log_notes set status = 'ready', body = $1, error = null,
           tags = case when tags_user then tags else $2 end,
           due_date = case when $3 then $4::date else due_date end, date_heard = case when $3 then $5 else date_heard end,
           date_options = case when $3 then $6 else date_options end, date_state = case when $3 then $7 else date_state end
         where id = $8`,
        [body, autoTags(body, n.thread_kind), n.date_state === 'none', d.due_date || null, d.date_heard || null, d.date_options || null, d.date_state || 'none', noteId],
      );
      await syncEvent(await getNote(noteId));
    } else {
      const msg = String(text.reason?.message || text.reason).slice(0, 300);
      console.error('log transcribe', msg);
      await query(`update log_notes set attempts = attempts + 1, error = $1, status = case when attempts + 1 >= 6 then 'failed' else 'pending' end where id = $2`, [msg, noteId]);
    }
  }
  const after = await getNote(noteId);
  // The audio is kept in the database until it is safely in Dropbox and transcribed. With Dropbox not connected
  // it stays here, and the cron moves it once Dropbox is connected.
  if (after.audio_path && after.status !== 'pending') await query(`delete from log_audio where note_id = $1`, [noteId]);
  return after;
}

// Cron: finish notes that are waiting for a transcript or for Dropbox.
export async function retryLog({ deadline = Date.now() + 40000 } = {}) {
  const box = await dropboxReady();
  const { rows } = await query(
    `select n.id from log_notes n join log_audio a on a.note_id = n.id
      where n.status = 'pending' or ($1 and n.audio_path is null) order by n.at limit 20`, [box]);
  let done = 0;
  for (const r of rows) {
    if (Date.now() > deadline) break;
    try { await processNote(r.id); done++; } catch (e) { console.error('log retry', e.message); }
  }
  let photos = 0;
  if (box) {
    const ph = await query(`select id from log_photos where path is null and data is not null and attempts < 20 order by id limit 20`);
    for (const r of ph.rows) { if (Date.now() > deadline) break; if (await storePhoto(r.id)) photos++; }
  }
  return { checked: rows.length, done, photos };
}

// Cron: voice recordings are only kept for a while. Once a note has its transcript, its audio is deleted from
// Dropbox after LOG_AUDIO_KEEP_DAYS (default 30; 0 keeps it forever). The transcript itself stays.
// A note whose transcript failed keeps its audio.
export async function pruneLogAudio({ deadline = Date.now() + 10000 } = {}) {
  const days = Number(process.env.LOG_AUDIO_KEEP_DAYS ?? 30);
  if (!(days > 0) || !(await dropboxReady())) return { deleted: 0 };
  const { rows } = await query(
    `select id, audio_path from log_notes where audio_path is not null and status = 'ready' and at < now() - make_interval(days => $1::int)
      order by at limit 50`, [Math.floor(days)]);
  let deleted = 0;
  for (const r of rows) {
    if (Date.now() > deadline) break;
    try { await deleteFile(r.audio_path); await query(`update log_notes set audio_path = null where id = $1`, [r.id]); deleted++; }
    catch (e) { console.error('log prune', e.message); }
  }
  return { deleted };
}

// ---------- Changes from the tag screen ----------
export async function updateNote(id, who, { tags, date }) {
  const n = await getNote(id);
  if (!n) throw new LogError('That note is gone.');
  if (Array.isArray(tags)) await query(`update log_notes set tags = $1, tags_user = true where id = $2`, [cleanTags(tags, n.thread_kind), id]);
  if (date === null || date === '') await query(`update log_notes set due_date = null, date_state = 'cleared' where id = $1`, [id]);
  else if (typeof date === 'string') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new LogError('Pick a date.');
    await query(`update log_notes set due_date = $1, date_state = 'set' where id = $2`, [date, id]);
  }
  const out = await getNote(id);
  await syncEvent(out);
  return out;
}

export async function deleteNote(id) {
  const n = await getNote(id);
  if (!n) return;
  if (n.event_id) await query(`delete from ${n.thread_kind === 'project' ? 'project_events' : 'inquiry_events'} where id = $1`, [n.event_id]);
  if (n.cid) await query(`delete from log_photos where note_cid = $1`, [n.cid]);
  await query(`delete from log_notes where id = $1`, [id]);
}

// ---------- New threads from the phone ----------
export async function addShopThread(title, who) {
  const t = clean(title, 120);
  if (!t) throw new LogError('Give it a name.');
  const m = (await query(`select max(substring(code from 6)::int) as m from shop_threads where code ~ '^SHOP-[0-9]+$'`)).rows[0].m || 0;
  const code = `SHOP-${String(m + 1).padStart(2, '0')}`;
  const { rows } = await query(`insert into shop_threads (code, title, created_by) values ($1,$2,$3) returning id`, [code, t, who]);
  return { kind: 'shop', id: rows[0].id, code };
}

export async function finishShopThread(id) {
  await query(`update shop_threads set done_at = now() where id = $1`, [id]);
}

// A new inquiry from the phone goes on the Leads board like a phone call would. Same name or phone as an
// existing client or inquiry? It says so first, so the board doesn't fill up with doubles.
export async function addInquiry({ name, phone, what, force }, who) {
  const d = { name: clean(name), phone: clean(phone, 40), project_name: clean(what) };
  if (!d.name || digits(d.phone).length < 7) throw new LogError('A client name and a phone number are both needed.');
  if (!force) {
    const ph = digits(d.phone).slice(-7);
    const hit = (await query(
      `select 'inquiry' as kind, ref as code, project_name as what, coalesce(company, name) as who, stage from inquiries
        where lower(name) = lower($1) or lower(coalesce(company,'')) = lower($1) or right(regexp_replace(coalesce(phone,''), '\\D', '', 'g'), 7) = $2
       union all
       select 'client', null, null, name, null from clients
        where lower(name) = lower($1) or lower(coalesce(contact,'')) = lower($1) or right(regexp_replace(coalesce(phone,''), '\\D', '', 'g'), 7) = $2
       limit 1`, [d.name, ph])).rows[0];
    if (hit) return { dup: hit };
  }
  const f = { name: d.name, phone: d.phone, project_name: d.project_name || 'New inquiry', source: 'Phone' };
  const ref = await createLead({ get: (k) => f[k] ?? '' }, who);
  const id = (await query(`select id from inquiries where ref = $1`, [ref])).rows[0].id;
  return { kind: 'inquiry', id, code: ref };
}

// ---------- Photos (site, sample, progress) ----------
// Into the job's own Dropbox folder: a project's 05_Photos/<Site|Samples|Progress>, an inquiry's 01_Intake.
// A job with no folder yet gets "Arcana Projects/_Log Photos/<code>".
export const MAX_PHOTO = 4 * 1024 * 1024;
async function photoFolder(kind, id, pk) {
  if (kind === 'project') {
    const r = (await query(`select code, dropbox_folder from projects where id = $1`, [id])).rows[0];
    if (r?.dropbox_folder) return `${r.dropbox_folder.replace(/\/+$/, '')}/05_Photos/${PHOTO_KINDS[pk]}`;
    return `/${(process.env.LOG_PHOTO_ROOT || 'Arcana Projects/_Log Photos').replace(/^\/+|\/+$/g, '')}/${r?.code || 'project-' + id}`;
  }
  const r = (await query(`select ref, dropbox_folder from inquiries where id = $1`, [id])).rows[0];
  if (r?.dropbox_folder) return `${r.dropbox_folder.replace(/\/+$/, '')}/01_Intake`;
  return `/${(process.env.LOG_PHOTO_ROOT || 'Arcana Projects/_Log Photos').replace(/^\/+|\/+$/g, '')}/${r?.ref || 'inquiry-' + id}`;
}

export async function savePhoto({ who, kind, id, cid, noteCid, at, photoKind, buf, thumb, w, h, shared }) {
  if (!['project', 'inquiry'].includes(kind) || !Number.isInteger(id) || id < 1) throw new LogError('Pick a project first.');
  if (!PHOTO_KINDS[photoKind]) throw new LogError('Pick site, sample or progress.');
  if (!buf?.length) throw new LogError('No photo came through.');
  if (buf.length > MAX_PHOTO) throw new LogError('That photo is too big.');
  if (!(await thread(kind, id))) throw new LogError('That job is gone. Pull down to refresh.');
  if (cid) { const have = (await query(`select id from log_photos where cid = $1`, [cid])).rows[0]; if (have) return { id: have.id }; }
  const { rows } = await query(
    `insert into log_photos (cid, note_cid, at, who, thread_kind, thread_id, photo_kind, w, h, thumb, data, shared)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id`,
    [cid || null, noteCid || null, whenRecorded(at), who, kind, id, photoKind, Number(w) || null, Number(h) || null, thumb || null, buf,
      typeof shared === 'boolean' ? shared : photoKind === 'progress'],
  );
  await storePhoto(rows[0].id);
  return { id: rows[0].id };
}

async function storePhoto(photoId) {
  const p = (await query(`select * from log_photos where id = $1`, [photoId])).rows[0];
  if (!p || p.path || !p.data || !(await dropboxReady())) return false;
  try {
    const folder = await photoFolder(p.thread_kind, p.thread_id, p.photo_kind);
    const hm = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(p.at).replace(':', '');
    const name = `${ymdNY(p.at)}_${hm} ${PHOTO_WORD[p.photo_kind]} ${p.who || ''} ${p.id}.jpg`.replace(/\s+/g, ' ');
    await putFile(folder, name, Buffer.from(p.data), { keepBoth: true });
    await query(`update log_photos set path = $1, data = null, error = null where id = $2`, [`${folder}/${name}`, photoId]);
    return true;
  } catch (e) {
    console.error('log photo', e.message);
    await query(`update log_photos set attempts = attempts + 1, error = $1 where id = $2`, [String(e.message).slice(0, 300), photoId]);
    return false;
  }
}

// The small preview, or the full picture (from the database while it waits, else from Dropbox).
export async function photoFile(id, full) {
  const p = (await query(`select thumb, data, path from log_photos where id = $1`, [id])).rows[0];
  if (!p) return null;
  if (!full && p.thumb) return Buffer.from(p.thumb);
  if (p.data) return Buffer.from(p.data);
  if (p.path) return downloadFile(p.path);
  return p.thumb ? Buffer.from(p.thumb) : null;
}

// Show or hide a note's photos on the client's portal page.
export async function sharePhotos(noteCid, shared) {
  if (!noteCid) throw new LogError('Nothing to change.');
  await query(`update log_photos set shared = $1 where note_cid = $2`, [!!shared, String(noteCid)]);
}

// The client's portal: photos marked "show to client" for the job this proposal became (and the inquiry itself).
// Only the pictures and their dates go to the client, never the notes, which are written for the shop.
export async function clientPhotos(inquiryId) {
  const { rows } = await query(
    `select ph.id, ph.at, ph.photo_kind, ph.w, ph.h from log_photos ph
      where ph.shared and ((ph.thread_kind = 'inquiry' and ph.thread_id = $1)
         or (ph.thread_kind = 'project' and ph.thread_id = (select id from projects where inquiry_id = $1)))
      order by ph.at desc limit 120`, [inquiryId]);
  return rows.map((r) => ({ id: r.id, at: r.at instanceof Date ? r.at.toISOString() : r.at, kind: r.photo_kind, w: r.w, h: r.h }));
}
export async function clientPhoto(token, id, full) {
  const pr = (await query(`select inquiry_id from proposals where token = $1 and sent_data is not null`, [token])).rows[0];
  if (!pr) return null;
  const ok = (await clientPhotos(pr.inquiry_id)).some((p) => p.id === id);
  return ok ? photoFile(id, full) : null;
}
