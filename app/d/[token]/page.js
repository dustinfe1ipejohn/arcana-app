import { notFound, redirect } from 'next/navigation';
import { query } from '../../../lib/db.js';
import { DRAW_ACTIONS, reviewByToken } from '../../../lib/models.js';
import DrawingReview from '../DrawingReview.js';
import '../../p/portal.css';
import '../../m/model.css';
import '../drawings.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Shop drawing review · ARCANA', robots: { index: false } };

const day = (d) => new Date(d).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'numeric', day: 'numeric', year: '2-digit' });
const mask = (e) => String(e || '').replace(/^(.{1,2})[^@]*(@.*)$/, (_, a, b) => `${a}•••${b}`);

// /d/<token>: the client's private shop drawing review. No sign-in; the link is the key.
export default async function DrawingPage({ params }) {
  const { token } = await params;
  const r = await reviewByToken(token);
  if (!r) notFound();
  if (r.kind !== 'drawings') redirect(`/m/${r.token}`);
  const prev = r.version > 1 ? (await query(`select version, status, reviewed_at from model_reviews where project_id = $1 and kind = 'drawings' and version = $2`, [r.project_id, r.version - 1])).rows[0] : null;
  const status = r.status === 'open' ? 'Awaiting your review' : DRAW_ACTIONS[r.status]?.label;
  const forWho = [r.client_name, r.company].filter(Boolean).join(', ');
  return (
    <div className="portal">
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Antonio:wght@300;400&display=swap" />
      <main className="pp-wrap">
        <header className="pp-tb mr-tb">
          <div className="pp-logo"><img src="/logo.svg" alt="ARCANA Design & Fabrication, 143 Frost St, Brooklyn NY 11211" /></div>
          <div className="pp-title">
            <span className="kick">Shop drawing review</span>
            <h1>{r.name}</h1>
            <span style={{ fontSize: 14, color: 'var(--mute)' }}>{[r.code, forWho && `Prepared for ${forWho}`].filter(Boolean).join(' · ')}</span>
            <div className="pp-set">
              <div className="pp-f"><span className="l">Set</span><span className="v">Shop drawings V{r.version}</span></div>
              <div className="pp-f"><span className="l">Issued</span><span className="v">{day(r.shared_at)}</span></div>
              <div className="pp-f"><span className="l">Status</span><span><span className="chip2">{status}</span></span></div>
              {prev && <div className="pp-f"><span className="l">Previous</span><span className="v">V{prev.version} · {prev.status === 'open' ? 'not signed' : DRAW_ACTIONS[prev.status]?.label.toLowerCase()}</span></div>}
            </div>
          </div>
        </header>
        {r.latest > r.version && <div className="pmsg err">A newer set (V{r.latest}) has been issued. This one is kept for the record; check your email for the new link.</div>}
        <DrawingReview
          token={r.token}
          actions={DRAW_ACTIONS}
          r={{ code: r.code || '', version: r.version, status: r.status, comments: r.comments || [], markups: r.markups || [], reviewerName: r.reviewer_name, reviewerFirm: r.reviewer_firm, reviewedAt: r.reviewed_at && new Date(r.reviewed_at).toISOString() }}
        />
        <footer className="noprint" style={{ fontSize: 13, color: 'var(--mute2)', display: 'flex', flexWrap: 'wrap', gap: '8px 24px' }}>
          {r.sent_to && <span>This private link was sent to {mask(r.sent_to)}</span>}
          <span>Questions? <a href="mailto:info@arcana.work">info@arcana.work</a></span>
        </footer>
      </main>
    </div>
  );
}
