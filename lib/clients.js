// Clients: the list Jack picks from on "+ New inquiry", seeded once from QuickBooks and Monday.
// The import reads both exports, drops junk and Arcana's own entries, merges obvious duplicates,
// matches Monday rows to QuickBooks rows, and flags anything a person should look at.
import ExcelJS from 'exceljs';
import { query, tx } from './db.js';
import { CLIENT_TYPES, UserError } from './leads.js';

// ---------- Reading the exports ----------
function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

async function readGrid(buf, filename) {
  if (/\.csv$/i.test(filename)) return parseCsv(buf.toString('utf8').replace(/^﻿/, ''));
  if (/\.xls$/i.test(filename)) {
    // QuickBooks exports the older .xls format. Only signed-in staff can upload here.
    const XLSX = await import('xlsx');
    const wb = XLSX.read(buf, { type: 'buffer' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    if (!ws) throw new UserError(`"${filename}" has no sheets.`);
    return XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: true }).map((r) => r.map((c) => String(c ?? '').trim()));
  }
  if (!/\.xlsx$/i.test(filename)) throw new UserError(`"${filename}" isn't a .xls, .xlsx or .csv file. In QuickBooks and Monday, use Export to Excel.`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.worksheets[0];
  if (!ws) throw new UserError(`"${filename}" has no sheets.`);
  const grid = [];
  ws.eachRow({ includeEmpty: true }, (r, n) => {
    const out = [];
    for (let c = 1; c <= ws.columnCount; c++) out.push(String(r.getCell(c).text ?? '').trim());
    grid[n - 1] = out;
  });
  return grid.map((r) => r || []);
}

// Finds the header row (the first row with a "Name"/"Customer" column) and returns objects keyed by lowercased header.
function toRecords(grid) {
  const isName = (h) => /^(name|customer|customer name|customer full name|display name)$/i.test(String(h).trim());
  const hi = grid.slice(0, 15).findIndex((r) => r.some(isName));
  if (hi < 0) throw new UserError('Couldn\'t find a "Name" or "Customer" column in that file.');
  const head = grid[hi].map((h) => String(h).trim().toLowerCase());
  const nameCol = head.findIndex(isName);
  const out = [];
  for (const r of grid.slice(hi + 1)) {
    const name = String(r[nameCol] || '').trim();
    if (!name || /^(subitems|name)$/i.test(name)) continue;
    if (r.filter((x) => String(x || '').trim()).length === 1 && /^customers?$/i.test(name)) continue; // a Monday group title row
    const o = {};
    head.forEach((h, i) => { if (h) o[h] = String(r[i] ?? '').trim(); });
    o.__name = name;
    out.push(o);
  }
  return out;
}

const pick = (o, ...tests) => {
  for (const t of tests) {
    const k = Object.keys(o).find((h) => (t instanceof RegExp ? t.test(h) : h === t));
    if (k && o[k]) return o[k];
  }
  return '';
};
const cleanPhone = (s) => String(s || '').split(/\n/)[0].replace(/^(phone|mobile|fax|other)\s*:\s*/i, '').trim();
const digits10 = (s) => { const d = String(s || '').replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : ''; };
const emailsOf = (s) => String(s || '').toLowerCase().split(/[,;\s]+/).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
const nameKey = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const oneLine = (s) => String(s || '').replace(/\r?\n/g, ', ').replace(/\s+/g, ' ').replace(/^,\s*|,\s*$/g, '').trim();

function fromQuickBooks(o) {
  let name = o.__name.replace(/\s+/g, ' ').trim();
  let company = pick(o, /company/);
  let parent = null;
  if (name.includes(':')) { const parts = name.split(':'); parent = parts[0].trim(); name = parts[parts.length - 1].trim(); company = company || parent; }
  const phones = String(pick(o, 'phone numbers', 'phone', /phone/, 'mobile', /mobile/) || '').split('\n').filter((l) => !/^fax/i.test(l.trim()));
  const street = [pick(o, 'street address', 'billing street', /street/), pick(o, 'city', 'billing city'), pick(o, 'state', 'billing state'), pick(o, 'zip', 'billing zip', /zip|postal/)].filter(Boolean).join(' ');
  return {
    source: 'quickbooks', qbo_id: pick(o, 'id') || null, name, company: company || null, parent,
    contact: pick(o, 'full name', 'contact', /full name/) || [pick(o, 'first name'), pick(o, 'last name')].filter(Boolean).join(' ') || null,
    emails: emailsOf(pick(o, 'email', /email/)), phone: cleanPhone(phones[0] || ''),
    address: oneLine(pick(o, 'billing address', /billing address/) || street) || null,
    client_type: null, tax_exempt: false, frequent: false, monday_id: null, st120: null,
  };
}

function fromMonday(o) {
  const type = pick(o, 'type', /^type$/);
  const t = CLIENT_TYPES.find((x) => x.toLowerCase() === type.toLowerCase()) || (type ? (/developer|property/i.test(type) ? 'Commercial/Retail' : 'Other') : null);
  return {
    source: 'monday', monday_id: pick(o, 'item id', /item id/) || null, name: o.__name.replace(/\s+/g, ' ').trim(),
    company: pick(o, /company/) || null,
    contact: pick(o, 'full name') || [pick(o, 'first name'), pick(o, 'last name')].filter(Boolean).join(' ') || null,
    emails: emailsOf(pick(o, /email/)), phone: cleanPhone(pick(o, /phone/)), address: oneLine(pick(o, 'address', /address/)) || null,
    client_type: t, tax_exempt: /^yes/i.test(pick(o, /tax exempt/)), frequent: /^(v|true|yes|1)$/i.test(pick(o, 'frequent')),
    st120: pick(o, /st-?\s?120/) || null,
    qbo_id: null,
  };
}

// ---------- Rules ----------
const JUNK = [
  [/^(atm withdrawal|buffer_item|new item|lalaj|zz|test company|sba|pnc bank.*|transfer from .*|brc \d+|invoice \d+)$/i, 'Not a client (bookkeeping or test entry)'],
  [/\(copy\)/i, 'A copy of another entry'],
  [/^arcana\b/i, "Arcana's own entry"],
];
const ARCANA_EMAIL = /@(arcana\.work|arcanametals\.com)$/i;

// Words that show up in job names, not client names ("Brass Trim and Handle for Room Divider", "Alta Change Order").
const PROJECT_WORDS = /\b(frames?|trims?|handles?|dividers?|change orders?|hedges?|podiums?|railings?|handrails?|tables?|stairs?|canop(y|ies)|install(ation)?s?|bench(es)?|shel(f|ves|ving)|cabinets?|doors?|gates?|fences?|signage|lamps?|mirrors?|chairs?|desks?|bases?|plinths?|vitrines?|displays?|fixtures?|brackets?|panels?|counters?|kitchens?|windows?|screens?|planters?|sculptures?|pedestals?|stands?|racks?|enclosures?|covers?|repairs?|deposit|for room|bistro|boxwood)\b/i;
// Words that mean a real business even when a project word appears ("SD stairs & handrail corp.").
const BUSINESS_WORDS = /\b(inc|llc|ltd|corp|co|company|group|studios?|gallery|galerie|design|architects?|architecture|foundation|institute|museum|realty|gmbh|pllc|associates|partners|hotel)\b\.?/i;
const looksLikeProject = (name) => PROJECT_WORDS.test(name) && !BUSINESS_WORDS.test(name);

function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
// "Sondra Perry" ~ "Sondra R Perry", "Michael Skiba" ~ "Michal Skiba"
function similarNames(a, b) {
  const x = nameKey(a), y = nameKey(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const tx = x.split(' '), ty = y.split(' ');
  if (tx.length > 1 && ty.length > 1 && tx[0] === ty[0] && tx[tx.length - 1] === ty[ty.length - 1]) return true;
  return x.length > 7 && lev(x, y) <= 2;
}
const richness = (r) => [r.emails.length, r.phone, r.address, r.company, r.contact].filter((v) => v && v !== 0).length;

function absorb(keep, other) {
  for (const k of ['company', 'contact', 'phone', 'address', 'client_type', 'st120']) if (!keep[k] && other[k]) keep[k] = other[k];
  keep.emails = [...new Set([...keep.emails, ...other.emails])];
  keep.tax_exempt = keep.tax_exempt || other.tax_exempt;
  keep.frequent = keep.frequent || other.frequent;
  keep.qbo_id = keep.qbo_id || other.qbo_id;
  keep.monday_id = keep.monday_id || other.monday_id;
}

// Within one source: same email and a similar name → one record. Similar names alone → flag both.
function dedupe(list, merged) {
  const out = [];
  for (const r of list) {
    const twin = out.find((o) => o.emails.some((e) => r.emails.includes(e)) && similarNames(o.name, r.name));
    if (twin) {
      const [keep, drop] = richness(r) > richness(twin) ? [r, twin] : [twin, r];
      absorb(keep, drop);
      if (keep !== twin) out[out.indexOf(twin)] = keep;
      merged.push({ kept: keep.name, dropped: drop.name, source: r.source, why: 'same email, same person' });
    } else out.push(r);
  }
  return out;
}

export async function buildImport(qboFile, mondayFile) {
  const excluded = [], merged = [];
  const read = async (f, conv) => (f ? toRecords(await readGrid(Buffer.from(await f.arrayBuffer()), f.name)).map(conv) : []);
  let qbo = await read(qboFile, fromQuickBooks);
  let mon = await read(mondayFile, fromMonday);
  if (!qbo.length && !mon.length) throw new UserError('Add at least one export file.');
  const counts = { qbo: qbo.length, monday: mon.length };

  // Emails that belong to a parent customer, so a QuickBooks sub-job that only repeats them is a project, not a person.
  const parentEmails = {};
  for (const r of qbo) if (!r.parent) parentEmails[nameKey(r.name)] = r.emails;
  const keepReal = (list) => list.filter((r) => {
    const out = (why) => { excluded.push({ name: r.parent ? `${r.parent}: ${r.name}` : r.name, source: r.source, why }); return false; };
    const j = JUNK.find(([re]) => re.test(r.name));
    if (j) return out(j[1]);
    if (/^jack$/i.test(r.name) && r.emails.some((e) => ARCANA_EMAIL.test(e))) return out("Arcana's own entry");
    if (r.parent) {
      const own = r.emails.filter((e) => !(parentEmails[nameKey(r.parent)] || []).includes(e));
      if (!own.length || looksLikeProject(r.name)) return out(`A job under ${r.parent}, not a separate client`);
    }
    if (looksLikeProject(r.name)) return out('Sounds like a project name');
    if (!r.emails.length && !digits10(r.phone)) return out('No email or phone (usually a project or placeholder)');
    return true;
  });
  qbo = dedupe(keepReal(qbo), merged);
  // People listed under a company in QuickBooks ("Arsenal New York:Alex Perfido") become contacts of that company.
  const tops = new Map(qbo.filter((r) => !r.parent).map((r) => [nameKey(r.name), r]));
  qbo = qbo.filter((r) => {
    const top = r.parent && tops.get(nameKey(r.parent));
    if (!top) return true;
    (top.__people = top.__people || []).push({ name: r.contact || r.name, email: r.emails[0] || null, phone: r.phone || null });
    return false;
  });
  mon = dedupe(keepReal(mon), merged);

  // Match each Monday row to a QuickBooks row: email, then phone (only if one QuickBooks row has it), then name.
  const phoneCount = {};
  for (const r of qbo) { const p = digits10(r.phone); if (p) phoneCount[p] = (phoneCount[p] || 0) + 1; }
  let matched = 0, nameOnly = 0;
  const mondayOnly = [];
  for (const m of mon) {
    let hit = qbo.find((q) => !q.__matched && q.emails.some((e) => m.emails.includes(e)));
    let how = 'email';
    if (!hit) { const p = digits10(m.phone); hit = p && phoneCount[p] === 1 ? qbo.find((q) => !q.__matched && digits10(q.phone) === p) : null; how = 'phone'; }
    if (!hit) { hit = qbo.find((q) => !q.__matched && (nameKey(q.name) === nameKey(m.name) || (q.company && m.company && nameKey(q.company) === nameKey(m.company) && similarNames(q.contact || q.name, m.contact || m.name)))); how = 'name'; }
    if (hit) {
      hit.__matched = true; matched++;
      absorb(hit, m);
      if (m.client_type) hit.client_type = m.client_type; // Monday knows the type; QuickBooks doesn't
      hit.source = 'both';
      if (how === 'name') { nameOnly++; hit.__flags = [...(hit.__flags || []), 'Matched to Monday by name only — check it\'s the same client']; }
    } else {
      // A Monday row for someone who is a person under a QuickBooks company: fold it into that company.
      const co = qbo.find((q2) => (q2.__people || []).some((p) => p.email && m.emails.includes(p.email)));
      if (co) {
        matched++;
        if (!co.client_type && m.client_type) co.client_type = m.client_type;
        co.tax_exempt = co.tax_exempt || m.tax_exempt;
        co.st120 = co.st120 || m.st120;
        co.monday_id = co.monday_id || m.monday_id;
        co.source = 'both';
      } else mondayOnly.push(m);
    }
  }
  const all = [...qbo, ...mondayOnly];

  // Flags: things a person should look at. Nothing here is dropped.
  for (const r of all) {
    const f = r.__flags || (r.__flags = []);
    if (r.emails.some((e) => ARCANA_EMAIL.test(e))) f.push('Has an Arcana email address');
  }
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      const sameEmail = a.emails.find((e) => b.emails.includes(e));
      if (sameEmail && !(a.company && a.company === b.company)) {
        a.__flags.push(`Same email as "${b.name}"`); b.__flags.push(`Same email as "${a.name}"`);
      } else if (similarNames(a.name, b.name)) {
        a.__flags.push(`Possible duplicate of "${b.name}"`); b.__flags.push(`Possible duplicate of "${a.name}"`);
      }
    }
  }
  const clients = all.map((r) => ({
    name: r.name, company: r.company, contact: r.contact && nameKey(r.contact) !== nameKey(r.name) ? r.contact : null,
    email: r.emails[0] || null, phone: r.phone || null, address: r.address, client_type: r.client_type,
    tax_exempt: !!r.tax_exempt || !!r.st120, frequent: !!r.frequent, qbo_id: r.qbo_id, monday_id: r.monday_id, st120: r.st120 || null,
    source: r.source, review: [...new Set(r.__flags)].join(' · ') || null, people: r.__people || [],
  })).sort((a, b) => a.name.localeCompare(b.name));
  return { counts: { ...counts, clients: clients.length, matched, nameOnly, mondayOnly: mondayOnly.length, flagged: clients.filter((c) => c.review).length }, excluded, merged, clients };
}

export async function saveImport(data, who) {
  const { rows } = await query(`insert into client_imports (created_by, data) values ($1, $2) returning id`, [who, JSON.stringify(data)]);
  return rows[0].id;
}
export async function getImport(id) {
  const { rows } = await query(`select * from client_imports where id = $1`, [id]);
  return rows[0] ? { ...rows[0], data: JSON.parse(rows[0].data) } : null;
}

// Loads the reviewed list. Replaces earlier imported clients, except ones already linked to inquiries.
export async function commitImport(id, who) {
  const imp = await getImport(id);
  if (!imp) throw new UserError('That import no longer exists. Upload the files again.');
  if (imp.done_at) throw new UserError('That import was already loaded.');
  return tx(async (q) => {
    const kept = (await q(`select qbo_id, monday_id, lower(name) as n from clients where source <> 'app' and id in (select client_id from inquiries where client_id is not null)`)).rows;
    await q(`delete from clients where source <> 'app' and id not in (select client_id from inquiries where client_id is not null)`);
    let n = 0;
    for (const c of imp.data.clients) {
      if (kept.some((k) => (c.qbo_id && k.qbo_id === c.qbo_id) || (c.monday_id && k.monday_id === c.monday_id) || k.n === c.name.toLowerCase())) continue;
      const ins = await q(`insert into clients (name, company, contact, email, phone, address, client_type, tax_exempt, frequent, qbo_id, monday_id, review, source, created_by, st120)
               values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning id`,
      [c.name, c.company, c.contact, c.email, c.phone, c.address, c.client_type, c.tax_exempt, c.frequent, c.qbo_id, c.monday_id, c.review, c.source, who, c.st120 || null]);
      const id = ins.rows[0].id;
      for (const p of c.people || []) {
        await q(`insert into client_contacts (client_id, name, email, phone, created_by) values ($1,$2,$3,$4,$5)`, [id, p.name, p.email, p.phone, who]);
      }
      n++;
    }
    await q(`update client_imports set done_at = now() where id = $1`, [id]);
    return n;
  });
}

// Deletes the picked clients, skipping any that already have inquiries. Returns { deleted, kept }.
export async function deleteClients(ids) {
  const list = [...new Set(ids.map(Number).filter(Boolean))].slice(0, 500);
  if (!list.length) throw new UserError('Tick at least one client first.');
  const kept = (await query(`select distinct c.name from clients c join inquiries i on i.client_id = c.id where c.id = any($1::int[])`, [list])).rows.map((r) => r.name);
  const del = await query(`delete from clients where id = any($1::int[]) and id not in (select client_id from inquiries where client_id is not null)`, [list]);
  return { deleted: del.rowCount ?? del.affectedRows ?? 0, kept };
}

// ---------- Reads and edits ----------
// Finds clients by their own details or by any of their people. A hit on a person carries contact_id/contact_name.
export async function searchClients(q, limit = 8) {
  const s = String(q || '').trim().toLowerCase();
  if (s.length < 2) return [];
  const d = s.replace(/\D/g, '');
  const args = [`%${s}%`, d.length >= 3 ? d : '', `%${d}%`, `${s}%`, limit];
  const { rows } = await query(
    `select * from (
       select c.id, c.name, c.company, c.contact, c.email, c.phone, c.address, c.client_type, c.tax_exempt, c.frequent,
              null::int as contact_id, null::text as contact_name, (lower(c.name) like $4) as starts
         from clients c
        where lower(c.name) like $1 or lower(coalesce(c.company,'')) like $1 or lower(coalesce(c.contact,'')) like $1 or lower(coalesce(c.email,'')) like $1
           or ($2 <> '' and regexp_replace(coalesce(c.phone,''), '\\D', '', 'g') like $3)
       union all
       select c.id, c.name, c.company, c.contact, p.email, p.phone, c.address, c.client_type, c.tax_exempt, c.frequent,
              p.id, p.name, (lower(p.name) like $4)
         from client_contacts p join clients c on c.id = p.client_id
        where lower(p.name) like $1 or lower(coalesce(p.email,'')) like $1
           or ($2 <> '' and regexp_replace(coalesce(p.phone,''), '\\D', '', 'g') like $3)
     ) x order by starts desc, frequent desc, coalesce(contact_name, name) limit $5`,
    args,
  );
  return rows;
}

export async function listContacts(clientId) {
  const { rows } = await query(`select id, name, role, email, phone from client_contacts where client_id = $1 order by id`, [clientId]);
  return rows;
}

export async function addContact(clientId, p, who) {
  const v = (x, max) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || null;
  const name = v(p.name, 120);
  if (!name) throw new UserError('Add the person\'s name.');
  const email = v(p.email, 160)?.toLowerCase() || null;
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new UserError("That email doesn't look right.");
  const c = (await query(`select id from clients where id = $1`, [clientId])).rows[0];
  if (!c) throw new UserError('That client no longer exists.');
  const { rows } = await query(
    `insert into client_contacts (client_id, name, role, email, phone, created_by) values ($1,$2,$3,$4,$5,$6) returning id, name, role, email, phone`,
    [clientId, name, v(p.role, 60), email, v(p.phone, 40), who],
  );
  return rows[0];
}

export async function removeContact(id) {
  await query(`update inquiries set contact_id = null where contact_id = $1`, [id]);
  await query(`delete from client_contacts where id = $1`, [id]);
}

export async function listClients({ q = '', review = false } = {}) {
  const s = String(q).trim().toLowerCase();
  // Active = has an open inquiry (later: an open project too). Active clients come first, most recent first.
  const { rows } = await query(
    `select c.*, coalesce(i.n_inq, 0) as n_inq, coalesce(i.n_open, 0) as n_open, i.last_at,
            (select count(*)::int from client_contacts p where p.client_id = c.id) as n_people
       from clients c
       left join (select client_id, count(*)::int as n_inq,
                         count(*) filter (where stage in ('new','talk','quote','sent'))::int as n_open,
                         max(created_at) as last_at
                    from inquiries where client_id is not null group by client_id) i on i.client_id = c.id
      where ($1 = '' or lower(c.name) like $2 or lower(coalesce(c.company,'')) like $2 or lower(coalesce(c.email,'')) like $2 or lower(coalesce(c.contact,'')) like $2
             or lower(coalesce(c.notes,'')) like $2 or exists (select 1 from unnest(c.tags) t where lower(t) like $2)
             or exists (select 1 from client_contacts p where p.client_id = c.id and (lower(p.name) like $2 or lower(coalesce(p.email,'')) like $2)))
        and ($3 = false or c.review is not null)
      order by (coalesce(i.n_open, 0) > 0) desc, i.last_at desc nulls last, lower(c.name)
      limit 500`,
    [s, `%${s}%`, review],
  );
  const total = (await query(`select count(*)::int as n, count(review)::int as r from clients`)).rows[0];
  const ids = rows.map((r) => r.id);
  const contacts = ids.length ? (await query(`select id, client_id, name, role, email, phone from client_contacts where client_id = any($1::int[]) order by name`, [ids])).rows : [];
  return { rows, contacts, total: total.n, needReview: total.r };
}

export async function getClient(id) {
  const { rows } = await query(`select * from clients where id = $1`, [id]);
  if (!rows[0]) return null;
  const inq = await query(`select ref, stage, project_name, created_at from inquiries where client_id = $1 order by created_at desc`, [id]);
  return { ...rows[0], inquiries: inq.rows };
}

export async function updateClient(id, f) {
  const c = await getClient(id);
  if (!c) throw new UserError('That client no longer exists.');
  const op = String(f.get('op') || '');
  if (op === 'reviewed') return query(`update clients set review = null where id = $1`, [id]);
  if (op === 'delete') {
    if (c.inquiries.length) throw new UserError('This client has inquiries, so it can\'t be deleted.');
    return query(`delete from clients where id = $1`, [id]);
  }
  if (op === 'save') {
    const v = (k, max = 200) => String(f.get(k) ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || null;
    if (!v('name')) throw new UserError('A client needs a name.');
    const type = CLIENT_TYPES.includes(f.get('client_type')) ? f.get('client_type') : null;
    return query(`update clients set name=$1, company=$2, email=$3, phone=$4, client_type=$5, tax_exempt=$6 where id=$7`,
      [v('name'), v('company'), (v('email', 160) || '').toLowerCase() || null, v('phone', 40), type, f.get('tax_exempt') === 'on', id]);
  }
  throw new UserError('Unknown action.');
}
