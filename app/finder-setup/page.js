import CopyCmd from './CopyCmd.js';

export const metadata = { title: 'Open in Finder · ARCANA' };
const CMD = 'curl -fsSL https://app.arcana.work/tools/arcana-opener-install.sh | bash';

// One-time setup per Mac so the project card's "Open in Finder" button can open the job's Dropbox folder.
export default function FinderSetup() {
  return (
    <main className="pad" style={{ maxWidth: 720, margin: '40px auto', display: 'flex', flexDirection: 'column', gap: 16, lineHeight: 1.6 }}>
      <h1 style={{ margin: 0 }}>Open job folders in Finder</h1>
      <p style={{ margin: 0 }}>Browsers aren&apos;t allowed to open folders on your Mac, so a small helper, ARCANA Opener, does it. Set it up once on each Mac that has Dropbox.</p>
      <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <li>Open <b>Terminal</b> (press Cmd + Space, type Terminal, press Return).</li>
        <li>Paste this line and press Return:<CopyCmd cmd={CMD} /></li>
        <li>Back on a project, click <b>Open in Finder</b>. The first time, your browser asks to open <b>ARCANA Opener</b>: tick &quot;Always allow&quot; and click Open.</li>
      </ol>
      <p className="sub" style={{ margin: 0, fontSize: 13 }}>What it installs: one app, <code>~/Applications/ARCANA Opener.app</code>. It only opens folders inside your Dropbox, in Finder, and never opens files or apps. To remove it, drag that app to the Trash. The job folder has to be synced to this Mac by Dropbox.</p>
      <p style={{ margin: 0 }}><a href="/projects">← Back to Projects</a></p>
    </main>
  );
}
