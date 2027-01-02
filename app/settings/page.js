import Relocate from './Relocate.js';
import { requireUser } from '../../lib/auth.js';
import { dropboxAccount, dropboxConfigured, inquiryRoot } from '../../lib/dropbox.js';
import Nav from '../Nav.js';
import Msg from '../Msg.js';
import { mondayConfigured, lastST120Report } from '../../lib/monday.js';
import { st120Folder } from '../../lib/dropbox.js';
import { gmailAccount, gmailConfigured, gmailCanRead, personalGmail } from '../../lib/gmail.js';
import { mailAddress, lastMailRun } from '../../lib/mailin.js';
import { qboCompany, qboConfigured, qboReady } from '../../lib/qbo.js';
import { payInfoMeta } from '../../lib/payments.js';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Settings · ARCANA' };

export default async function Settings({ searchParams }) {
  const sp = await searchParams;
  const who = await requireUser('/settings');
  const account = await dropboxAccount();
  const rep = await lastST120Report();
  const gmail = await gmailAccount().catch(() => null);
  const mine = await personalGmail(who).catch(() => null);
  const canRead = await gmailCanRead().catch(() => false);
  const mail = await lastMailRun().catch(() => null);
  // "Connected" only when an invoice can actually be made (keys here and a saved QuickBooks sign-in).
  const qbo = (await qboReady().catch(() => false)) ? await qboCompany().catch(() => null) : null;
  const payinfo = await payInfoMeta().catch(() => null);
  const failed = (await (await import('../../lib/db.js')).query(`select msg_id, error, attempts, at from mail_in where status = 'failed' order by at desc limit 5`).catch(() => ({ rows: [] }))).rows;
  return (
    <>
      <Nav who={who} active="settings" />
      <div className="bar pad"><div className="title"><h1>Settings</h1></div></div>
      <div className="pad"><Msg sp={sp} /></div>
      <div className="pad stack" style={{ paddingTop: 20, maxWidth: 720, gap: 20 }}>
        <section className="box">
          <div className="meta">Dropbox</div>
          {!dropboxConfigured() ? (
            <div className="sub" style={{ fontSize: 14 }}>Add <code>DROPBOX_APP_KEY</code> and <code>DROPBOX_APP_SECRET</code> in Vercel, redeploy, then come back here.</div>
          ) : (
            <>
              <div style={{ fontSize: 14 }}>
                {account
                  ? <>Connected to <b style={{ fontWeight: 500 }}>{account}</b>. New jobs go to <b style={{ fontWeight: 500 }}>Family Room/1_Projects/&lt;year&gt;</b>; inquiry files, certificates and log photos to <b style={{ fontWeight: 500 }}>Family Room/2_APP ASSETS</b>.</>
                  : <>Not connected yet. Connect once so files can be added to inquiries (up to 150 MB each).</>}
              </div>
              <div><a className={`btn ${account ? '' : 'solid'}`} href="/api/dropbox/connect">{account ? 'Reconnect Dropbox' : 'Connect Dropbox'}</a></div>
              {account && <Relocate />}
            </>
          )}
        </section>
        <section className="box">
          <div className="meta">Gmail</div>
          {!gmailConfigured() ? (
            <div className="sub" style={{ fontSize: 14 }}>Add <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> in Vercel (same values as arcana-clock), redeploy, then come back here.</div>
          ) : (
            <>
              <div style={{ fontSize: 14 }}>
                {gmail
                  ? <>Connected to <b style={{ fontWeight: 500 }}>{gmail}</b>. Web-form inquiries email you both, and the client gets a confirmation.</>
                  : <>Not connected yet. Until it is, web inquiries still land on the board, but nobody gets an email.</>}
              </div>
              <div><a className={`btn ${gmail ? '' : 'solid'}`} href="/api/gmail/connect">{gmail ? 'Reconnect Gmail' : 'Connect Gmail'}</a></div>
            </>
          )}
        </section>
        {gmailConfigured() && (
          <section className="box">
            <div className="meta">Your Gmail · {who}</div>
            <div style={{ fontSize: 14 }}>
              {mine
                ? <>Proposals you send go out from <b style={{ fontWeight: 500 }}>{mine}</b>, signed with your name, and the client's replies come back to you. Inquiry alerts still use the shared account.</>
                : <>Not connected. Proposals you send go out from the shared account{gmail ? <> (<b style={{ fontWeight: 500 }}>{gmail}</b>)</> : ''}. Connect your own Gmail to send them as you.</>}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <a className={`btn ${mine ? '' : 'solid'}`} href="/api/gmail/connect?me=1">{mine ? 'Reconnect your Gmail' : 'Connect your Gmail'}</a>
              {mine && <form action="/api/gmail/disconnect" method="post"><button className="btn">Disconnect</button></form>}
            </div>
          </section>
        )}
        <section className="box">
          <div className="meta">QuickBooks</div>
          {!qboConfigured() ? (
            <div className="sub" style={{ fontSize: 14 }}>Add <code>QBO_CLIENT_ID</code> and <code>QBO_CLIENT_SECRET</code> (from your app at developer.intuit.com) in Vercel, redeploy, then come back here.</div>
          ) : (
            <>
              <div style={{ fontSize: 14 }}>
                {qbo
                  ? <>Connected to <b style={{ fontWeight: 500 }}>{qbo}</b>. When a client signs, the deposit invoice is created on [CUSTOM WORK] with the signed PDF attached, and the client is emailed its pay link.</>
                  : <>Not connected yet. Until it is, paste the deposit payment link into each proposal by hand.</>}
              </div>
              <div><a className={`btn ${qbo ? '' : 'solid'}`} href="/api/qbo/connect">{qbo ? 'Reconnect QuickBooks' : 'Connect QuickBooks'}</a></div>
            </>
          )}
        </section>
        <section className="box">
          <div className="meta">Payment info</div>
          <div style={{ fontSize: 14 }}>
            The PDF a client gets by email when they choose <b style={{ fontWeight: 500 }}>Bank transfer</b> or <b style={{ fontWeight: 500 }}>Zelle</b> on their signed proposal. It only goes to the email the proposal was sent to, and you both get an alert each time.
          </div>
          {payinfo
            ? <div className="sub" style={{ fontSize: 13 }}>Current file: <a href="/api/settings/payinfo" target="_blank" rel="noreferrer">{payinfo.name}</a> · {Math.round(payinfo.size / 1024)} KB · uploaded {new Date(payinfo.at).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' })} by {payinfo.by}</div>
            : <div className="msg err" style={{ margin: 0, fontSize: 13 }}>No file yet. Until you upload one, clients who pick bank transfer or Zelle are told to email info@arcana.work.</div>}
          <form method="post" action="/api/settings/payinfo" encType="multipart/form-data" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <input type="file" name="file" accept="application/pdf,.pdf" required />
            <button className={`btn ${payinfo ? '' : 'solid'}`}>{payinfo ? 'Replace PDF' : 'Upload PDF'}</button>
          </form>
        </section>
        <section className="box">
          <div className="meta">Email inquiries</div>
          <div style={{ fontSize: 14 }}>Forward any inquiry email to <b style={{ fontWeight: 500 }}>{mailAddress()}</b>. Within about 5 minutes it shows up in New: the sender's details read from their signature, their message as the description, attachments saved to Dropbox, and the client gets the usual confirmation.</div>
          {!gmail ? <div className="sub" style={{ fontSize: 14 }}>Connect Gmail above first.</div>
            : !canRead ? <div className="msg err" style={{ margin: 0, fontSize: 13 }}>Gmail needs one more permission to read forwarded emails. Click <b>Reconnect Gmail</b> above and tick every box.</div>
            : <form method="post" action="/api/cron/mail"><button className="btn">Check now</button></form>}
          <div className="sub" style={{ fontSize: 13 }}>
            {process.env.ANTHROPIC_API_KEY ? 'Signatures read by Claude.' : <>Add <code>ANTHROPIC_API_KEY</code> in Vercel to have Claude read signatures; until then simple rules are used.</>}
            {!process.env.CRON_SECRET && <> Add <code>CRON_SECRET</code> in Vercel so the inbox is checked every 5 minutes; until then use Check now.</>}
          </div>
          {mail && <div className="sub" style={{ fontSize: 13 }}>Last check {new Date(mail.at).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}{mail.error ? ` · ${mail.error}` : ` · ${mail.added?.length || 0} added`}</div>}
          {failed.length > 0 && <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>{failed.map((f) => <li key={f.msg_id}>Could not add an email ({f.attempts} tries): {f.error}</li>)}</ul>}
        </section>
        <section className="box">
          <div className="meta">ST-120s from Monday</div>
          <div style={{ fontSize: 14 }}>Copies every form in the ST-120 column of Monday's Customers board into <b style={{ fontWeight: 500 }}>{st120Folder().slice(1)}</b>, renamed "ST-120 - Client - date", and links each one to its client. Safe to run again.</div>
          {!mondayConfigured()
            ? <div className="sub" style={{ fontSize: 14 }}>Add <code>MONDAY_API_TOKEN</code> in Vercel (copy it from arcana-clock), redeploy, then come back.</div>
            : <form method="post" action="/api/monday/st120"><button className="btn solid">Move ST-120s from Monday</button></form>}
          {rep && (
            <div className="stack" style={{ gap: 4 }}>
              <div className="sub">Last run {new Date(rep.at).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · {rep.found} customers with forms</div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>{rep.report.map((x, i) => <li key={i}><b style={{ fontWeight: 500 }}>{x.name}</b>: {x.result}</li>)}</ul>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
