// One-time copy of the inquiries that came in while the form still lived in arcana-clock.
// Reads the old database (CLOCK_DATABASE_URL), keeps each inquiry's number, maps its stage onto
// the board, links it to a client, and copies its change log. Safe to run again: anything
// already here (same ref) is skipped.
import { tx } from './db.js';
import { linkClient } from './inquiry.js';

const STAGE = { new: 'new', call_scheduled: 'talk', brief_done: 'quote', proposal_sent: 'sent', won: 'won', lost: 'lost' };
const H = 3600e3;

export const clockConfigured = () => !!process.env.CLOCK_DATABASE_URL;

function due(stage, createdAt, stageAt) {
  if (stage === 'new') return new Date(new Date(createdAt).getTime() + 24 * H);
  if (stage === 'quote') return new Date(new Date(stageAt).getTime() + 72 * H);
  if (stage === 'sent') return new Date(new Date(stageAt).getTime() + 7 * 24 * H);
  return null; // talk: clock paused until someone sets it; won/lost: closed
}

export async function copyClockInquiries() {
  const { Pool } = await import('pg');
  const url = process.env.CLOCK_DATABASE_URL;
  const old = new Pool({ connectionString: url, ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false }, max: 1 });
  try {
    const inq = (await old.query(`select * from inquiries where ref is not null order by id`)).rows;
    const ev = (await old.query(`select inquiry_id, at, who, kind, body from inquiry_events order by at, id`)).rows;
    let copied = 0, skipped = 0;
    for (const r of inq) {
      const done = await tx(async (q) => {
        if ((await q(`select 1 from inquiries where ref = $1`, [r.ref])).rows.length) return false;
        const stage = STAGE[r.status] || 'new';
        const stageAt = r.status_at || r.created_at;
        const { clientId, contactId } = await linkClient(q, { name: r.name, company: r.company, email: r.email, phone: r.phone, address: r.address, clientType: r.client_type, taxExempt: r.tax_exempt }, 'Web form');
        const id = (await q(
          `insert into inquiries (ref, stage, due_at, stage_at, owner, source, name, company, phone, email, client_type, tax_exempt, cert_name, project_name, needed_by, address, scope, file_names, dropbox_folder, dropbox_url, ip_hash, emailed, created_by, created_at, client_id, contact_id)
           values ($1,$2,$3,$4,$5,'Web form',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,'Web form',$22,$23,$24) returning id`,
          [r.ref, stage, due(stage, r.created_at, stageAt), stageAt, r.owner || null, r.name, r.company, r.phone, r.email, r.client_type, r.tax_exempt, r.cert_name,
            r.project_name, r.needed_by, r.address, r.scope, r.file_names || [], r.dropbox_folder || null, r.dropbox_url || null, r.ip_hash, r.emailed, r.created_at, clientId, contactId],
        )).rows[0].id;
        for (const e of ev.filter((e) => e.inquiry_id === r.id)) {
          await q(`insert into inquiry_events (inquiry_id, at, who, kind, body) values ($1,$2,$3,$4,$5)`, [id, e.at, e.who, e.kind, e.body]);
        }
        await q(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1, 'App', 'note', 'Copied over from the old inquiry list (arcana-clock).')`, [id]);
        return true;
      });
      if (done) copied++; else skipped++;
    }
    return { copied, skipped, total: inq.length };
  } finally {
    await old.end();
  }
}
