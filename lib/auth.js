// Sign-in: one password per person, set in Vercel as PASSWORD_DUSTIN, PASSWORD_JACK, ...
// The people list is PEOPLE (default "Dustin,Jack"). A signed cookie remembers who you are for 30 days,
// so every change in the app is logged under the right name.
import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { query } from './db.js';

export const COOKIE = 'arcana_user';
const DAYS = 30;

export const people = () => (process.env.PEOPLE || 'Dustin,Jack').split(',').map((s) => s.trim()).filter(Boolean);
const secret = () => {
  const s = process.env.SESSION_SECRET;
  if (!s && process.env.VERCEL_ENV === 'production') throw new Error('SESSION_SECRET is not set');
  return s || 'dev-secret-change-me';
};
const passwordFor = (name) => process.env[`PASSWORD_${name.toUpperCase()}`] || (process.env.VERCEL_ENV ? '' : 'changeme');
const sig = (v) => crypto.createHmac('sha256', secret()).update(v).digest('hex');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

export function ipHash(req) {
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'local';
  return sig('ip:' + ip).slice(0, 32);
}

// Returns the cookie value to set, or throws a message for the sign-in page.
export async function signIn(req, name, password) {
  const hash = ipHash(req);
  const { rows } = await query(`select count(*)::int as n from login_fails where ip_hash = $1 and at > now() - interval '15 minutes'`, [hash]);
  if (rows[0].n >= 8) throw new Error('Too many wrong tries. Wait 15 minutes and try again.');
  const who = people().find((p) => p.toLowerCase() === String(name || '').toLowerCase());
  const want = who && passwordFor(who);
  if (!who || !want || !same(password, want)) {
    await query(`insert into login_fails (ip_hash) values ($1)`, [hash]);
    await query(`delete from login_fails where at < now() - interval '1 day'`);
    throw new Error(who && !want ? `No password is set for ${who} yet (PASSWORD_${who.toUpperCase()} in Vercel).` : 'Wrong name or password.');
  }
  return session(who, want);
}

// The cookie also carries a short fingerprint of the password, so changing a password signs that person out everywhere.
function session(who, want) {
  const exp = Math.floor(Date.now() / 1000) + DAYS * 86400;
  const pw = sig('pw:' + want).slice(0, 12);
  const v = `${who}.${exp}.${pw}`;
  return { value: `${v}.${sig(v)}`, maxAge: DAYS * 86400 };
}

// Personal one-tap link for the quick log (log.arcana.work/in/<name>/<key>): opening it signs that phone in as that
// person. The key can't be guessed and is tied to the person's password, so changing the password cancels the link.
export function linkKey(who) {
  const want = passwordFor(who);
  return want ? sig(`link:${who}:${sig('pw:' + want).slice(0, 12)}`).slice(0, 32) : '';
}
export async function signInByLink(req, name, key) {
  const hash = ipHash(req);
  const { rows } = await query(`select count(*)::int as n from login_fails where ip_hash = $1 and at > now() - interval '15 minutes'`, [hash]);
  if (rows[0].n >= 8) throw new Error('Too many wrong tries. Wait 15 minutes and try again.');
  const who = people().find((p) => p.toLowerCase() === String(name || '').toLowerCase());
  const want = who && linkKey(who);
  if (!want || !same(String(key || ''), want)) {
    await query(`insert into login_fails (ip_hash) values ($1)`, [hash]);
    throw new Error('That sign-in link no longer works. Sign in with your password, then copy your new link from the bottom of the log.');
  }
  return session(who, passwordFor(who));
}

// Contract amounts stay hidden until a partner types their password again; then they show for 10 minutes.
export const MONEY_COOKIE = 'arcana_money';
export const MONEY_MINUTES = 10;
export function checkPassword(who, password) {
  const want = who && passwordFor(who);
  return !!want && same(sig('pw:' + String(password || '')), sig('pw:' + want));
}
export function moneyToken(who) {
  const exp = Math.floor(Date.now() / 1000) + MONEY_MINUTES * 60;
  return `${who}.${exp}.${sig(`money:${who}.${exp}`)}`;
}
// Seconds left on this partner's unlock (0 when hidden).
export async function moneyLeft(who) {
  const [w, exp, s] = String((await cookies()).get(MONEY_COOKIE)?.value || '').split('.');
  if (!who || w !== who || !s || !same(s, sig(`money:${w}.${exp}`))) return 0;
  return Math.max(0, Number(exp) - Math.floor(Date.now() / 1000));
}

export async function currentUser() {
  const raw = (await cookies()).get(COOKIE)?.value || '';
  const parts = raw.split('.');
  if (parts.length !== 4) return null;
  const [who, exp, pw, s] = parts;
  const v = `${who}.${exp}.${pw}`;
  if (!same(s, sig(v)) || Number(exp) < Date.now() / 1000) return null;
  if (!people().includes(who)) return null;
  const want = passwordFor(who);
  if (!want || !same(pw, sig('pw:' + want).slice(0, 12))) return null;
  return who;
}

export async function requireUser(next = '/leads') {
  const who = await currentUser();
  if (!who) redirect(`/login?next=${encodeURIComponent(next)}`);
  return who;
}
