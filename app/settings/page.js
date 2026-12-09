import { requireUser } from '../../lib/auth.js';
import { dropboxAccount, dropboxConfigured, inquiryRoot } from '../../lib/dropbox.js';
import Nav from '../Nav.js';
import Msg from '../Msg.js';
import { mondayConfigured, lastST120Report } from '../../lib/monday.js';
import { st120Folder } from '../../lib/dropbox.js';
import { gmailAccount, gmailConfigured } from '../../lib/gmail.js';
import { clockConfigured } from '../../lib/migrate.js';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Settings · ARCANA' };

export default async function Settings({ searchParams }) {
  const sp = await searchParams;
  const who = await requireUser('/settings');
  const account = await dropboxAccount();
  const rep = await lastST120Report();
  const gmail = await gmailAccount().catch(() => null);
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
                  ? <>Connected to <b style={{ fontWeight: 500 }}>{account}</b>. Inquiry files go to <b style={{ fontWeight: 500 }}>{inquiryRoot().slice(1)}/INQ-…_Client/01_Intake</b>.</>
                  : <>Not connected yet. Connect once so files can be added to inquiries (up to 150 MB each).</>}
              </div>
              <div><a className={`btn ${account ? '' : 'solid'}`} href="/api/dropbox/connect">{account ? 'Reconnect Dropbox' : 'Connect Dropbox'}</a></div>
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
        <section className="box">
          <div className="meta">Old inquiries (arcana-clock)</div>
          <div style={{ fontSize: 14 }}>Copies the inquiries that came in through the old form onto this board, keeping their numbers, stages and history, and links each to a client. Safe to run again.</div>
          {!clockConfigured()
            ? <div className="sub" style={{ fontSize: 14 }}>Add <code>CLOCK_DATABASE_URL</code> in Vercel (arcana-clock's <code>DATABASE_URL</code>), redeploy, then come back.</div>
            : <form method="post" action="/api/migrate/clock"><button className="btn solid">Copy old inquiries</button></form>}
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
