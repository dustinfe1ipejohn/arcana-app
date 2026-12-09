// One query() function for the whole app.
// - DATABASE_URL set  -> real Postgres (Supabase, Neon, etc.) via node-postgres
// - DATABASE_URL unset -> PGlite, a real Postgres running inside Node, stored in ./.data
//   (zero-setup local testing; not for production)
import { SCHEMA } from './schema.js';

// Vercel's Neon integration sets DATABASE_URL (and POSTGRES_URL); either works.
const DB_URL = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';

const g = globalThis;

async function init() {
  if (DB_URL) {
    const { Pool } = await import('pg');
    const url = DB_URL;
    const pool = new Pool({
      connectionString: url,
      ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false },
      max: 3,
    });
    await pool.query(SCHEMA);
    return {
      query: (text, params) => pool.query(text, params),
      tx: async (fn) => {
        const client = await pool.connect();
        try {
          await client.query('begin');
          const out = await fn((t, p) => client.query(t, p));
          await client.query('commit');
          return out;
        } catch (e) {
          await client.query('rollback');
          throw e;
        } finally {
          client.release();
        }
      },
    };
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = process.env.PGLITE_DIR || './.data/pglite';
  if (dir !== 'memory') {
    const { mkdirSync } = await import('node:fs');
    const { dirname } = await import('node:path');
    mkdirSync(dirname(dir), { recursive: true }); // make sure .data/ exists; PGlite creates the rest
  }
  const db = dir === 'memory' ? new PGlite() : new PGlite(dir);
  await db.exec(SCHEMA);
  return {
    query: (text, params) => db.query(text, params),
    tx: (fn) => db.transaction((t) => fn((text, params) => t.query(text, params))),
  };
}

function conn() {
  if (!g.__arcanaAppDb) g.__arcanaAppDb = init();
  return g.__arcanaAppDb;
}

export async function query(text, params = []) {
  return (await conn()).query(text, params);
}

// Run several statements atomically: tx(async (q) => { await q(...); ... })
export async function tx(fn) {
  return (await conn()).tx(fn);
}
