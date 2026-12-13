// One-time (safe to re-run) import of Monday's "Open Project Tracker" into Active Projects.
// Matches on the Monday item id, so running it again updates instead of duplicating. Jobs still waiting
// for a deposit are skipped: they aren't projects yet.
import { query } from './db.js';
import { gql } from './monday.js';

const BOARD = () => process.env.MONDAY_PROJECTS_BOARD || '18416053672';
const COLS = { status: 'color_mm4egn0s', client: 'text_mm3ymb3g', company: 'text_mm4ewrfw', email: 'email_mm3ysnrb', phone: 'phone_mm3yzqy3',
  kickoff: 'date_mm3yyq8n', deadline: 'date_mm3yxsss', measure: 'color_mm3yww35', dwgs: 'color_mm3yhnsn', materials: 'color_mm3yeb0',
  fab: 'color_mm3y8t4e', finish: 'color_mm3ytdkc', pack: 'color_mm3ytmeh', total: 'numeric_mm3yh95v', deposit: 'date_mm3yvvyf',
  paid: 'date_mm3ydg36', exit: 'color_mm452h23', priority: 'color_mm3yb0pt', address: 'location_mm4kssk3' };
const EXIT = { Delivery: 'Delivery', Pickup: 'Client Pickup', 'Delivery/Install': 'Installation' };

// Where an active Monday job sits, from its phase columns: the furthest phase that's started.
function stageOf(group, v) {
  if (/paid in full/i.test(group)) return 'paid';
  if (/completed/i.test(group) || v.status === 'COMPLETE') return 'done';
  const on = (x) => x === 'Working on it' || x === 'Stuck' || x === 'Done';
  if (on(v.pack)) return 'ready';
  if (on(v.finish)) return 'finish';
  if (on(v.fab) || v.materials === 'Done') return 'fab';
  if (on(v.dwgs) || on(v.measure)) return 'drawings';
  return 'kickoff';
}

// "26786 - B Miller | Power Station Rail Milling" → code 26786, name "Power Station Rail Milling", client "B Miller".
function parseName(n) {
  const code = (String(n).match(/^\s*(\d{5})/) || [])[1] || null;
  const rest = String(n).replace(/^\s*(\d{5}|\d{2}x+)\s*[A-Z]?\s*-?\s*/i, '');
  const [who, ...what] = rest.split('|');
  return { code, client: what.length ? who.trim() : '', name: (what.length ? what.join('|') : rest).trim() || n };
}

export async function importMondayProjects(who) {
  const data = await gql(`query ($b: [ID!]) { boards(ids: $b) { items_page(limit: 500) { items { id name group { title } column_values(ids: ${JSON.stringify(Object.values(COLS))}) { id text } } } } }`, { b: [BOARD()] });
  const items = data.boards[0]?.items_page.items || [];
  let added = 0; let updated = 0; let skipped = 0;
  for (const it of items) {
    const v = Object.fromEntries(Object.entries(COLS).map(([k, id]) => [k, it.column_values.find((c) => c.id === id)?.text || null]));
    const group = it.group?.title || '';
    // Only the jobs in Monday's "ACTIVE — In Production" group. Completed, on-hold-group and waiting-for-deposit jobs stay in Monday.
    if (!/^active/i.test(group) || v.status === 'WAITING FOR DEPOSIT') { skipped++; continue; }
    const n = parseName(it.name);
    const stage = stageOf(group, v);
    const hold = /on hold/i.test(group) || v.status === 'ON HOLD';
    const vals = [n.code, n.name, v.client || n.client || null, v.company, v.email, v.phone, v.address, stage, hold, v.priority,
      v.kickoff || null, v.deadline || null, v.total ? Number(v.total) : null, EXIT[v.exit] || null, v.deposit || null, v.paid || (stage === 'paid' ? new Date().toISOString() : null), String(it.id)];
    const have = (await query(`select id from projects where monday_id = $1`, [String(it.id)])).rows[0];
    if (have) {
      // Re-import refreshes the details but never moves the card: the stage is managed in the app now.
      await query(`update projects set name=$1, client_name=$2, company=$3, email=$4, phone=$5, address=$6, priority=$7, kickoff=$8, deadline=$9, total=$10, exit=$11 where monday_id=$12`,
        [vals[1], vals[2], vals[3], vals[4], vals[5], vals[6], vals[9], vals[10], vals[11], vals[12], vals[13], vals[16]]);
      updated++;
    } else {
      // A number already used in the app (two Monday rows with one number) is dropped rather than refused.
      const clash = n.code && (await query(`select 1 from projects where code = $1`, [n.code])).rows.length;
      if (clash) vals[0] = null;
      const r = await query(
        `insert into projects (code, name, client_name, company, email, phone, address, stage, hold, priority, kickoff, deadline, total, exit, deposit_at, final_paid_at, monday_id, hold_note)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) returning id`, [...vals, hold ? 'On hold in Monday' : null]);
      await query(`insert into project_events (project_id, who, body) values ($1,$2,$3)`, [r.rows[0].id, who, `Imported from Monday (${group || 'no group'})`]);
      added++;
    }
  }
  return { found: items.length, added, updated, skipped };
}
