import { notFound, redirect } from 'next/navigation';
import { ACTIONS, reviewByToken } from '../../../lib/models.js';
import ModelReview from '../ModelReview.js';
import '../../p/portal.css';
import '../model.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: '3D model review · ARCANA', robots: { index: false } };

const day = (d) => new Date(d).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'numeric', day: 'numeric', year: '2-digit' });
const mask = (e) => String(e || '').replace(/^(.{1,2})[^@]*(@.*)$/, (_, a, b) => `${a}•••${b}`);

// /m/<token>: the client's private 3D model review. No sign-in; the link is the key.
export default async function ModelPage({ params }) {
  const { token } = await params;
  const r = await reviewByToken(token);
  if (!r) notFound();
  if (r.kind === 'drawings') redirect(`/d/${r.token}`);
  const status = r.status === 'open' ? 'Awaiting your review' : ACTIONS[r.status]?.label;
  const forWho = [r.client_name, r.company].filter(Boolean).join(', ');
  const actions = Object.fromEntries(Object.entries(ACTIONS).map(([k, a]) => [k, a]));
  return (
    <div className="portal">
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Antonio:wght@300;400&display=swap" />
      <main className="pp-wrap">
        <header className="pp-tb mr-tb">
          <div className="pp-logo"><img src="/logo.svg" alt="ARCANA Design & Fabrication, 143 Frost St, Brooklyn NY 11211" /></div>
          <div className="pp-title">
            <span className="kick">Design model review</span>
            <h1>{r.name}</h1>
            <span style={{ fontSize: 14, color: 'var(--mute)' }}>{[r.code, forWho && `Prepared for ${forWho}`].filter(Boolean).join(' · ')}</span>
            <div className="pp-set">
              <div className="pp-f"><span className="l">Set</span><span className="v">Design model V{r.version}</span></div>
              <div className="pp-f"><span className="l">File</span><span className="v">{r.file_name}</span></div>
              <div className="pp-f"><span className="l">Status</span><span><span className="chip2">{status}</span></span></div>
              <div className="pp-f"><span className="l">Shared</span><span className="v">{day(r.shared_at)}</span></div>
            </div>
          </div>
        </header>
        {r.latest > r.version && <div className="pmsg err">A newer version (V{r.latest}) has been shared. This one is kept for the record; check your email for the new link.</div>}
        <ModelReview
          token={r.token}
          actions={actions}
          r={{ code: r.code || '', version: r.version, status: r.status, comments: r.comments || [], reviewerName: r.reviewer_name, reviewerFirm: r.reviewer_firm, reviewedAt: r.reviewed_at && new Date(r.reviewed_at).toISOString() }}
        />
        <footer className="noprint" style={{ fontSize: 13, color: 'var(--mute2)', display: 'flex', flexWrap: 'wrap', gap: '8px 24px' }}>
          {r.sent_to && <span>This private link was sent to {mask(r.sent_to)}</span>}
          <span>Questions? <a href="mailto:info@arcana.work">info@arcana.work</a></span>
        </footer>
      </main>
    </div>
  );
}
