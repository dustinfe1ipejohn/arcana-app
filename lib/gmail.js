// Sends the inquiry emails (intake to Dustin + Jack, the client's confirmation). One-time setup: Settings → Connect Gmail.
// Uses Google's OAuth with the narrow "gmail.compose" permission (create drafts / send), and keeps
// only a refresh token in the database.
import { query } from './db.js';

// compose: send the inquiry emails. modify: read forwarded inquiries sent to inquire@ and label them once added.
const SCOPE = 'https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/userinfo.email';
// A partner's own Gmail: only sending (proposals go out from them, replies come back to them).
const PERSONAL_SCOPE = 'https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/userinfo.email';
const key = (k, user) => (user ? `${k}:${user}` : k);

async function getSetting(k) { const { rows } = await query(`select value from settings where key = $1`, [k]); return rows[0]?.value ?? null; }
async function setSetting(k, v) { await query(`insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [k, v]); }

export const gmailConfigured = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const redirectUri = (origin) => `${process.env.APP_URL || origin}/api/gmail/callback`;

// personal: the signed-in partner's own Gmail. Otherwise the shared company connection.
export function authUrl(origin, personal = false) {
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri(origin), response_type: 'code',
    scope: personal ? PERSONAL_SCOPE : SCOPE, access_type: 'offline', prompt: 'consent', state: personal ? 'me' : 'shared',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

export async function finishConnect(code, origin, user = null) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri(origin), grant_type: 'authorization_code',
    }),
  });
  const t = await res.json();
  if (!t.refresh_token) throw new Error(t.error_description || t.error || 'Google did not return a refresh token');
  // Google lets people untick permissions on the consent screen; without this one nothing can send.
  if (t.scope && !String(t.scope).includes('gmail.compose')) throw new Error('the "send email" permission was left unticked on Google\'s screen. Click Connect Gmail again and tick every box.');
  if (!user && t.scope && !String(t.scope).includes('gmail.modify')) throw new Error('the "read, compose and send" permission was left unticked on Google\'s screen. Click Connect Gmail again and tick every box.');
  if (!user) await setSetting('gmail_scope', String(t.scope || ''));
  await setSetting(key('gmail_refresh_token', user), t.refresh_token);
  const who = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', { headers: { Authorization: `Bearer ${t.access_token}` } }).then((r) => r.json()).catch(() => ({}));
  await setSetting(key('gmail_account', user), who.email || 'connected');
  return who.email || '';
}

export async function gmailAccount() { return getSetting('gmail_account'); }
// The partner's own Gmail address, or null if they haven't connected one.
export async function personalGmail(user) { return user ? getSetting(key('gmail_account', user)) : null; }
export async function disconnectPersonal(user) {
  await query(`delete from settings where key in ($1, $2)`, [key('gmail_refresh_token', user), key('gmail_account', user)]);
}
// Who an email from this person goes out as: their own Gmail if connected, else the shared one.
export async function senderFor(user) {
  const own = await personalGmail(user).catch(() => null);
  if (own) return { account: own, personal: true };
  return { account: await gmailAccount(), personal: false };
}

async function accessToken(user = null) {
  const refresh = (user && (await getSetting(key('gmail_refresh_token', user)))) || (await getSetting('gmail_refresh_token'));
  if (!refresh) throw new Error('Gmail is not connected yet (Settings → Connect Gmail).');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ refresh_token: refresh, client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, grant_type: 'refresh_token' }),
  });
  const t = await res.json();
  if (!t.access_token) throw new Error(`Gmail sign-in expired — reconnect Gmail (${t.error || 'no token'})`);
  return t.access_token;
}

const b64 = (buf) => Buffer.from(buf).toString('base64');
const wrap76 = (s) => s.replace(/.{1,76}/g, '$&\r\n').trimEnd();
const encodeHeader = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(Buffer.from(s, 'utf8'))}?=`);

function buildRaw({ to, cc, subject, text, html, attachments = [] }) {
  const boundary = 'arcana_' + Math.random().toString(36).slice(2);
  const alt = 'alt_' + Math.random().toString(36).slice(2);
  const parts = [
    `To: ${to}`,
    ...(cc ? [`Cc: ${cc}`] : []),
    `Subject: ${encodeHeader(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    '',
    `--${alt}`, 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', wrap76(b64(Buffer.from(text, 'utf8'))),
    `--${alt}`, 'Content-Type: text/html; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', wrap76(b64(Buffer.from(html, 'utf8'))),
    `--${alt}--`,
  ];
  for (const a of attachments) {
    parts.push(`--${boundary}`, `Content-Type: ${a.type || 'application/pdf'}; name="${a.filename}"`,
      `Content-Disposition: attachment; filename="${a.filename}"`, 'Content-Transfer-Encoding: base64', '', wrap76(b64(a.content)));
  }
  parts.push(`--${boundary}--`, '');
  return Buffer.from(parts.join('\r\n')).toString('base64url');
}

async function gmailPost(path, body, user = null) {
  const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, {
    method: 'POST', headers: { Authorization: `Bearer ${await accessToken(user)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error?.message || `Gmail error ${res.status}`);
  return j.id;
}

// Save an email as a draft (timesheets). Returns the draft id.
export async function createDraft(mail) { return gmailPost('drafts', { message: { raw: buildRaw(mail) } }); }

// Send an email right away: alerts to you, and the "you forgot to clock out" note to the crew.
// Timesheets are never sent this way — they stay drafts.
// as: send from that partner's own Gmail when they've connected one (falls back to the shared account).
export async function sendEmail(mail, { as = null } = {}) { return gmailPost('messages/send', { raw: buildRaw(mail) }, as); }

// ---------- Reading (forwarded inquiries) ----------
export async function gmailCanRead() { return String((await getSetting('gmail_scope')) || '').includes('gmail.modify'); }
export async function gmailGet(path) {
  const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, { headers: { Authorization: `Bearer ${await accessToken()}` } });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error?.message || `Gmail error ${res.status}`);
  return j;
}
async function gmailSend(path, body) {
  const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, {
    method: 'POST', headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error?.message || `Gmail error ${res.status}`);
  return j;
}
// Finds (or makes) a Gmail label by name and returns its id.
export async function labelId(name) {
  const { labels = [] } = await gmailGet('labels');
  const hit = labels.find((l) => l.name === name);
  if (hit) return hit.id;
  return (await gmailSend('labels', { name, labelListVisibility: 'labelShow', messageListVisibility: 'show' })).id;
}
export async function addLabel(msgId, id) { await gmailSend(`messages/${msgId}/modify`, { addLabelIds: [id] }); }
