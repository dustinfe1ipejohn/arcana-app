import { requireUser } from '../../lib/auth.js';
import { dropboxAccount, dropboxConfigured, inquiryRoot } from '../../lib/dropbox.js';
import Nav from '../Nav.js';
import Msg from '../Msg.js';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Settings · ARCANA' };

export default async function Settings({ searchParams }) {
  const sp = await searchParams;
  const who = await requireUser('/settings');
  const account = await dropboxAccount();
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
      </div>
    </>
  );
}
