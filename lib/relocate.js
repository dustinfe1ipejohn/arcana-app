// One-time move (1/2027): everything the app made under "Arcana Projects" goes into "Family Room".
//   Arcana Projects/<year>/…   → Family Room/1_Projects/<year>/…
//   Arcana Projects/<other>    → Family Room/2_APP ASSETS/<other>   (_Pipeline, ST-120 Certificates, _Log Photos, _Log Audio, …)
// Then every path and Dropbox link saved in the database is rewritten to match. Preview first, then move.
import { query } from './db.js';
import { OLD_BASE, assetsRoot, call, projectsRoot } from './dropbox.js';

const enc = (p) => p.split('/').map(encodeURIComponent).join('/');
const exists = async (path) => { try { return (await call('files/get_metadata', { path }))['.tag']; } catch { return null; } };
async function list(path) {
  const out = [];
  let r = await call('files/list_folder', { path, limit: 2000 });
  out.push(...r.entries);
  while (r.has_more) { r = await call('files/list_folder/continue', { cursor: r.cursor }); out.push(...r.entries); }
  return out;
}

// What would move, and where. A year folder that already exists in Family Room gets its job folders moved
// into it one by one; anything already at the destination is reported, not overwritten.
export async function plan() {
  const top = await list(OLD_BASE).catch((e) => { if (/not_found/.test(e.message)) return []; throw e; });
  const moves = [], clash = [];
  for (const e of top) {
    const from = e.path_display;
    const year = e['.tag'] === 'folder' && /^\d{4}$/.test(e.name);
    const to = year ? `${projectsRoot()}/${e.name}` : `${assetsRoot()}/${e.name}`;
    const there = await exists(to);
    if (!there) { moves.push({ from, to, what: year ? 'job folders' : 'app folder' }); continue; }
    if (year && there === 'folder') {
      for (const c of await list(from)) {
        const to2 = `${to}/${c.name}`;
        if (await exists(to2)) clash.push({ from: c.path_display, to: to2 }); else moves.push({ from: c.path_display, to: to2, what: 'job folder' });
      }
    } else clash.push({ from, to });
  }
  return { moves, clash, rows: await countRows(moves) };
}

// Text columns that hold Dropbox paths or links.
async function columns() {
  const { rows } = await query(`select table_name, column_name, data_type from information_schema.columns
    where table_schema = current_schema() and data_type in ('text', 'character varying', 'jsonb', 'json')`);
  return rows;
}
const pairs = (moves) => moves.flatMap((m) => [[m.from, m.to], [enc(m.from), enc(m.to)]]);
async function countRows(moves) {
  if (!moves.length) return 0;
  let n = 0;
  for (const c of await columns()) {
    for (const [a] of pairs(moves)) {
      n += Number((await query(`select count(*)::int as n from "${c.table_name}" where "${c.column_name}"::text like $1`, [`%${a.replace(/[%_\\]/g, '\\$&')}%`])).rows[0].n);
    }
  }
  return n;
}

// Start the move in Dropbox (one batch). Returns the job to check on.
export async function start(moves) {
  if (!moves.length) return { done: true, results: [] };
  const r = await call('files/move_batch_v2', { entries: moves.map((m) => ({ from_path: m.from, to_path: m.to })), autorename: false });
  if (r['.tag'] === 'complete') return { done: true, results: r.entries };
  return { done: false, job: r.async_job_id };
}
export async function check(job) {
  const r = await call('files/move_batch/check_v2', { async_job_id: job });
  if (r['.tag'] === 'in_progress') return { done: false, job };
  if (r['.tag'] === 'failed') throw new Error(`Dropbox could not move the folders: ${JSON.stringify(r.failed || r).slice(0, 200)}`);
  return { done: true, results: r.entries };
}

// After Dropbox finishes: rewrite the saved paths and links for the folders that moved.
export async function rewrite(moves, results) {
  const ok = moves.filter((m, i) => !results || results[i]?.['.tag'] === 'success');
  let n = 0;
  for (const c of await columns()) {
    const col = `"${c.column_name}"`, json = c.data_type.startsWith('json');
    for (const [a, b] of pairs(ok)) {
      const like = `%${a.replace(/[%_\\]/g, '\\$&')}%`;
      const set = json ? `replace(${col}::text, $1, $2)::${c.data_type}` : `replace(${col}, $1, $2)`;
      const r = await query(`update "${c.table_name}" set ${col} = ${set} where ${col}::text like $3`, [a, b, like]);
      n += r.rowCount || 0;
    }
  }
  return { moved: ok.length, failed: moves.length - ok.length, rows: n };
}
