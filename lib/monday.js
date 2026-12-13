// One-time move of the ST-120 forms on Monday's Customers board into the ST-120 folder in Dropbox.
// Needs MONDAY_API_TOKEN (the same token arcana-clock uses). Safe to run again: clients whose
// ST-120 is already in Dropbox are skipped.
import { query } from './db.js';
import { st120Name, st120Folder, putFile, folderUrl } from './dropbox.js';

const BOARD = () => process.env.MONDAY_CUSTOMERS_BOARD || '6360845878';
const FILE_COL = () => process.env.MONDAY_ST120_COLUMN || 'upload_file8';
const EMAIL_COL = 'email_1';

export const mondayConfigured = () => !!process.env.MONDAY_API_TOKEN;

export async function gql(q, variables = {}) {
  const res = await fetch('https://api.monday.com/v2', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: process.env.MONDAY_API_TOKEN, 'API-Version': '2024-10' },
    body: JSON.stringify({ query: q, variables }),
  });
  const j = await res.json();
  if (j.errors || j.error_message) throw new Error(JSON.stringify(j.errors || j.error_message).slice(0, 300));
  return j.data;
}

const nameKey = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export async function moveMondayST120s() {
  const data = await gql(`query ($b: [ID!]) { boards(ids: $b) { items_page(limit: 500) { items { id name column_values(ids: ["${FILE_COL()}", "${EMAIL_COL}"]) { id text value } } } } }`, { b: [BOARD()] });
  const items = (data.boards[0]?.items_page.items || []).map((it) => {
    const fileCol = it.column_values.find((c) => c.id === FILE_COL());
    let files = [];
    try { files = JSON.parse(fileCol?.value || '{}').files || []; } catch { files = []; }
    return { id: String(it.id), name: it.name, email: (it.column_values.find((c) => c.id === EMAIL_COL)?.text || '').toLowerCase().trim(), assetIds: files.map((f) => String(f.assetId)).filter(Boolean) };
  }).filter((it) => it.assetIds.length);

  const report = [];
  for (const it of items) {
    try { await moveOne(it, report); } catch (e) { console.error('monday st120', it.name, e); report.push({ name: it.name, result: `Failed: ${String(e.message).slice(0, 120)}` }); }
  }
  const out = { at: new Date().toISOString(), found: items.length, report };
  await query(`insert into settings (key, value) values ('monday_st120_report', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify(out)]);
  return out;
}

export async function lastST120Report() {
  const { rows } = await query(`select value from settings where key = 'monday_st120_report'`);
  return rows[0] ? JSON.parse(rows[0].value) : null;
}

async function moveOne(it, report) {
  {
    // Find the client: by Monday id, then email, then name.
    const c = (await query(
      `select id, name, company, st120 from clients
        where monday_id = $1 or ($2 <> '' and lower(email) = $2) or lower(name) = $3 or lower(coalesce(company,'')) = $3
        order by (monday_id = $1) desc, (lower(email) = $2) desc limit 1`,
      [it.id, it.email, it.name.toLowerCase()],
    )).rows[0] || (await query(`select id, name, company, st120 from clients`)).rows.find((x) => nameKey(x.name) === nameKey(it.name));
    if (!c) { report.push({ name: it.name, result: 'No matching client in the app — import clients first, or add them' }); return; }
    if (String(c.st120 || '').includes('dropbox.com')) { report.push({ name: it.name, result: 'Already in Dropbox — skipped' }); return; }

    const a = await gql(`query ($ids: [ID!]!) { assets(ids: $ids) { id name public_url created_at } }`, { ids: it.assetIds });
    const saved = [];
    for (const asset of a.assets) {
      const res = await fetch(asset.public_url);
      if (!res.ok) { report.push({ name: it.name, result: `Couldn't download "${asset.name}" from Monday` }); continue; }
      const buf = Buffer.from(await res.arrayBuffer());
      // Keep the date Monday got the form, so older forms read as older.
      const day = String(asset.created_at || '').slice(0, 10);
      let fname = st120Name(c.company && c.company !== c.name ? `${c.company} (${c.name})` : c.name, asset.name);
      if (/^\d{4}-\d{2}-\d{2}$/.test(day)) fname = fname.replace(/\d{4}-\d{2}-\d{2}(?=\.[a-z0-9]+$)/i, day);
      if (a.assets.length > 1 && !/st.?1(19|20)|resale|exempt|certificate/i.test(asset.name)) fname = fname.replace(/^ST-120/, 'Tax doc');
      await putFile(st120Folder(), fname, buf);
      saved.push(fname);
    }
    if (saved.length) {
      const main = saved.find((n) => n.startsWith('ST-120')) || saved[0];
      await query(`update clients set st120 = $1, tax_exempt = true where id = $2`, [`${folderUrl(st120Folder())}?preview=${encodeURIComponent(main)}`, c.id]);
      report.push({ name: it.name, result: `Saved ${saved.map((n) => `"${n}"`).join(', ')} → ${c.name}` });
    }
  }
}
