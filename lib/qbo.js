// QuickBooks Online: creates the deposit invoice when a client signs. One-time setup: Settings → Connect QuickBooks.
// Keys live in Vercel (QBO_CLIENT_ID / QBO_CLIENT_SECRET); the database keeps only the refresh token and company id.
// QuickBooks hands out a new refresh token on every refresh, so each one is saved straight back.
import { query } from './db.js';

const SCOPE = 'com.intuit.quickbooks.accounting';
const TOKEN_URL = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';
const sandbox = () => process.env.QBO_ENV === 'sandbox';
const apiBase = () => `https://${sandbox() ? 'sandbox-' : ''}quickbooks.api.intuit.com/v3/company`;
// What Arcana's own invoices use (read from invoice 881): NYC combined tax code, [CUSTOM WORK] item, P.O. Number field.
const TAX_CODE = () => process.env.QBO_TAX_CODE || '2';
const ITEM_NAME = () => process.env.QBO_ITEM || '[CUSTOM WORK]';

async function getSetting(k) { const { rows } = await query(`select value from settings where key = $1`, [k]); return rows[0]?.value ?? null; }
async function setSetting(k, v) { await query(`insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [k, v]); }

export const qboConfigured = () => !!(process.env.QBO_CLIENT_ID && process.env.QBO_CLIENT_SECRET);
const redirectUri = (origin) => `${process.env.APP_URL || origin}/api/qbo/callback`;
const basic = () => 'Basic ' + Buffer.from(`${process.env.QBO_CLIENT_ID}:${process.env.QBO_CLIENT_SECRET}`).toString('base64');

export function qboAuthUrl(origin, state) {
  const p = new URLSearchParams({ client_id: process.env.QBO_CLIENT_ID, redirect_uri: redirectUri(origin), response_type: 'code', scope: SCOPE, state });
  return `https://appcenter.intuit.com/connect/oauth2?${p}`;
}

async function tokenCall(body) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { Authorization: basic(), Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
  });
  const t = await res.json().catch(() => ({}));
  if (!t.access_token) throw new Error(t.error_description || t.error || `QuickBooks sign-in failed (${res.status})`);
  if (t.refresh_token) await setSetting('qbo_refresh_token', t.refresh_token);
  return t.access_token;
}

export async function qboFinishConnect(code, realmId, origin) {
  if (!realmId) throw new Error('QuickBooks did not say which company was picked');
  await setSetting('qbo_realm', String(realmId));
  const token = await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(origin) });
  const info = await api(token, `/companyinfo/${realmId}`).catch(() => null);
  await setSetting('qbo_company', info?.CompanyInfo?.CompanyName || 'connected');
}

export async function qboCompany() { return getSetting('qbo_company'); }
export async function qboReady() { return qboConfigured() && !!(await getSetting('qbo_refresh_token')) && !!(await getSetting('qbo_realm')); }

async function accessToken() {
  const refresh = await getSetting('qbo_refresh_token');
  if (!refresh) throw new Error('QuickBooks is not connected (Settings → Connect QuickBooks).');
  try { return await tokenCall({ grant_type: 'refresh_token', refresh_token: refresh }); }
  catch (e) { throw new Error(`QuickBooks sign-in expired — reconnect it in Settings (${e.message})`); }
}

async function api(token, path, { method = 'GET', body } = {}) {
  const realm = await getSetting('qbo_realm');
  const sep = path.includes('?') ? '&' : '?';
  const res = await fetch(`${apiBase()}/${realm}${path}${sep}minorversion=75`, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await res.json().catch(() => ({}));
  // intuit_tid identifies the request for Intuit support: it goes into every error the app logs or shows.
  const tid = res.headers.get('intuit_tid');
  if (!res.ok || j.Fault) {
    const err = j.Fault?.Error?.[0];
    const msg = err ? `${err.Message}${err.Detail ? `: ${err.Detail}` : ''}` : `QuickBooks error ${res.status}`;
    console.error('QuickBooks', path.split('?')[0], res.status, msg, tid ? `intuit_tid=${tid}` : '');
    throw new Error(`${msg}${tid ? ` (intuit_tid ${tid})` : ''}`);
  }
  return j;
}

const q = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
async function select(token, sql) { return (await api(token, `/query?query=${encodeURIComponent(sql)}`)).QueryResponse || {}; }

// The QuickBooks customer for this job: the client card's QuickBooks id if it has one, else a customer with the
// same name, else a new one. A new id is written back to the client card so the next job finds it directly.
async function customerFor(token, { clientId, name, company, email }) {
  if (clientId) {
    const c = (await query(`select qbo_id from clients where id = $1`, [clientId])).rows[0];
    if (c?.qbo_id) {
      const hit = (await select(token, `select Id from Customer where Id = '${q(c.qbo_id)}'`)).Customer?.[0];
      if (hit) return hit.Id;
    }
  }
  const display = (company || name || email || 'Client').trim().slice(0, 100);
  for (const n of [...new Set([company, name].filter(Boolean).map((x) => x.trim()))]) {
    const hit = (await select(token, `select Id from Customer where DisplayName = '${q(n)}'`)).Customer?.[0];
    if (hit) { if (clientId) await query(`update clients set qbo_id = $1 where id = $2 and qbo_id is null`, [hit.Id, clientId]); return hit.Id; }
  }
  const [first, ...rest] = String(name || '').trim().split(/\s+/);
  const made = (await api(token, '/customer', {
    method: 'POST',
    body: {
      DisplayName: display,
      ...(company ? { CompanyName: company.slice(0, 100) } : {}),
      ...(first ? { GivenName: first.slice(0, 100) } : {}), ...(rest.length ? { FamilyName: rest.join(' ').slice(0, 100) } : {}),
      ...(email ? { PrimaryEmailAddr: { Address: email } } : {}),
    },
  })).Customer;
  if (clientId) await query(`update clients set qbo_id = $1 where id = $2 and qbo_id is null`, [made.Id, clientId]);
  return made.Id;
}

async function itemId(token) {
  const hit = (await select(token, `select Id from Item where Name = '${q(ITEM_NAME())}'`)).Item?.[0];
  if (!hit) throw new Error(`no "${ITEM_NAME()}" product/service in QuickBooks`);
  return hit.Id;
}

// Creates the deposit invoice (only invoice A: the balance and change orders are invoiced by hand later),
// attaches the signed PDF to it, and returns { id, number, total, link }. QuickBooks works out the tax.
export async function createDepositInvoice({ ref, code, version, title, pct, base, exempt, email, client, pdf, pdfName }) {
  const token = await accessToken();
  const customer = await customerFor(token, client);
  const item = await itemId(token);
  const amount = Math.round(base * 100) / 100;
  const inv = (await api(token, '/invoice', {
    method: 'POST',
    body: {
      CustomerRef: { value: customer },
      ...(email ? { BillEmail: { Address: email } } : {}),
      // Invoice number = project number + A (the balance invoice is B). P.O. Number = the proposal title.
      ...(code ? { DocNumber: `${code}-A` } : {}),
      CustomField: [{ DefinitionId: '1', Name: 'P.O. Number', Type: 'StringType', StringValue: String(title || ref).slice(0, 31) }],
      Line: [{
        DetailType: 'SalesItemLineDetail', Amount: amount,
        Description: `Deposit ${pct}%: ${title}\n${code ? `Project ${code} · ` : ''}per signed proposal ${ref} V${version}. Balance invoiced on completion.`,
        SalesItemLineDetail: { ItemRef: { value: item }, Qty: 1, UnitPrice: amount, TaxCodeRef: { value: exempt ? 'NON' : 'TAX' } },
      }],
      ...(exempt ? {} : { TxnTaxDetail: { TxnTaxCodeRef: { value: TAX_CODE() } } }),
      AllowOnlineCreditCardPayment: true, AllowOnlineACHPayment: true,
      PrivateNote: `Created by app.arcana.work when ${ref} V${version} was signed.`,
    },
  })).Invoice;
  if (pdf) await attachPdf(token, inv.Id, pdfName, pdf).catch((e) => console.error('qbo attach', e.message));
  const full = (await api(token, `/invoice/${inv.Id}?include=invoiceLink`)).Invoice || inv;
  return { id: inv.Id, number: full.DocNumber || inv.DocNumber, total: Number(full.TotalAmt ?? inv.TotalAmt), link: full.InvoiceLink || '' };
}

// The final invoice body (pure, so it can be tested): the balance line, then one line per change order.
// Taxed like the deposit invoice; QuickBooks works out the tax.
export function finalInvoiceBody({ customer, email, code, ref, version, title, pct, base, exempt, changes, item, taxCode, depositNo }) {
  const tc = { value: exempt ? 'NON' : 'TAX' };
  const r2 = (n) => Math.round(Number(n) * 100) / 100;
  const Line = [];
  if (base > 0) Line.push({
    DetailType: 'SalesItemLineDetail', Amount: r2(base),
    Description: `Balance ${pct}%: ${title}\n${code ? `Project ${code} · ` : ''}per signed proposal ${ref} V${version}.${depositNo ? ` Deposit on invoice ${depositNo}.` : ''}`,
    SalesItemLineDetail: { ItemRef: { value: item }, Qty: 1, UnitPrice: r2(base), TaxCodeRef: tc },
  });
  for (const c of changes) Line.push({
    DetailType: 'SalesItemLineDetail', Amount: r2(c.qty * c.rate),
    Description: `Change order: ${c.description}`.slice(0, 4000),
    SalesItemLineDetail: { ItemRef: { value: item }, Qty: Number(c.qty), UnitPrice: r2(c.rate), TaxCodeRef: tc },
  });
  return {
    CustomerRef: { value: customer },
    ...(email ? { BillEmail: { Address: email } } : {}),
    ...(code ? { DocNumber: `${code}-B` } : {}),
    CustomField: [{ DefinitionId: '1', Name: 'P.O. Number', Type: 'StringType', StringValue: String(title || ref).slice(0, 31) }],
    Line,
    ...(exempt ? {} : { TxnTaxDetail: { TxnTaxCodeRef: { value: taxCode } } }),
    AllowOnlineCreditCardPayment: true, AllowOnlineACHPayment: true,
    PrivateNote: `Final invoice created by app.arcana.work for project ${code || ref}${changes.length ? ` with ${changes.length} change order${changes.length === 1 ? '' : 's'}` : ''}.`,
  };
}

// Creates invoice B (balance + change orders) for the same customer and email as the deposit invoice.
// Refuses if a B invoice for this project number already exists. Not emailed: send it from QuickBooks.
export async function createFinalInvoice({ depositInvoiceId, code, ref, version, title, pct, base, exempt, changes }) {
  const token = await accessToken();
  if (code) {
    const dup = (await select(token, `select Id, DocNumber from Invoice where DocNumber = '${q(`${code}-B`)}'`)).Invoice?.[0];
    if (dup) throw new Error(`invoice ${code}-B already exists in QuickBooks`);
  }
  const dep = (await api(token, `/invoice/${encodeURIComponent(depositInvoiceId)}`)).Invoice;
  const item = await itemId(token);
  const body = finalInvoiceBody({ customer: dep.CustomerRef.value, email: dep.BillEmail?.Address || '', code, ref, version, title, pct, base, exempt, changes, item, taxCode: TAX_CODE(), depositNo: dep.DocNumber });
  if (!body.Line.length) throw new Error('nothing to invoice');
  const inv = (await api(token, '/invoice', { method: 'POST', body })).Invoice;
  const full = (await api(token, `/invoice/${inv.Id}?include=invoiceLink`)).Invoice || inv;
  return { id: inv.Id, number: full.DocNumber || inv.DocNumber, total: Number(full.TotalAmt ?? inv.TotalAmt), link: full.InvoiceLink || '' };
}

async function attachPdf(token, invoiceId, name, pdf) {
  const realm = await getSetting('qbo_realm');
  const boundary = 'arcana' + Math.random().toString(36).slice(2);
  const meta = JSON.stringify({ AttachableRef: [{ EntityRef: { type: 'Invoice', value: invoiceId }, IncludeOnSend: true }], FileName: name, ContentType: 'application/pdf' });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file_metadata_01"\r\nContent-Type: application/json\r\n\r\n${meta}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file_content_01"; filename="${name}"\r\nContent-Type: application/pdf\r\n\r\n`),
    Buffer.from(pdf), Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const res = await fetch(`${apiBase()}/${realm}/upload?minorversion=75`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': `multipart/form-data; boundary=${boundary}` }, body,
  });
  if (!res.ok) throw new Error(`upload ${res.status}${res.headers.get('intuit_tid') ? ` (intuit_tid ${res.headers.get('intuit_tid')})` : ''}`);
}

// Where a deposit invoice stands: { balance, total, number } (balance 0 = paid).
export async function invoiceStatus(id) {
  const token = await accessToken();
  const inv = (await api(token, `/invoice/${encodeURIComponent(id)}`)).Invoice;
  const out = { balance: Number(inv.Balance), total: Number(inv.TotalAmt), number: inv.DocNumber, paidOn: null };
  // The day the money came in: the latest payment's own date (an ACH matched days later still counts from when it landed).
  if (out.balance <= 0.004) {
    const pays = (inv.LinkedTxn || []).filter((l) => l.TxnType === 'Payment').map((l) => l.TxnId);
    for (const pid of pays) {
      try {
        const d = (await api(token, `/payment/${encodeURIComponent(pid)}`)).Payment?.TxnDate;
        if (d && (!out.paidOn || d > out.paidOn)) out.paidOn = d;
      } catch (e) { console.error('payment date', pid, e.message); }
    }
  }
  return out;
}

// Voids an unpaid deposit invoice (Undo signature). Refuses one that has money on it: refund that in QuickBooks.
export async function voidUnpaidInvoice(id) {
  const token = await accessToken();
  const inv = (await api(token, `/invoice/${encodeURIComponent(id)}`)).Invoice;
  if (Number(inv.Balance) < Number(inv.TotalAmt) - 0.004) {
    const e = new Error(`QuickBooks invoice #${inv.DocNumber || id} already has a payment on it. Refund or void it in QuickBooks first.`);
    e.paid = true; throw e;
  }
  await api(token, '/invoice?operation=void', { method: 'POST', body: { Id: inv.Id, SyncToken: inv.SyncToken } });
  return { number: inv.DocNumber || id };
}
