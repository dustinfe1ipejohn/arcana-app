import { openCount } from '../lib/leads.js';
import { pendingApprovals } from '../lib/proposals.js';
import { teamStatus } from '../lib/team.js';

const since = (d) => new Date(d).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });

// The shared app header: sections, proposals waiting on approval, who's clocked in, and the signed-in partner.
export default async function Nav({ who, active = 'leads' }) {
  const [n, approvals, team] = await Promise.all([
    openCount(),
    pendingApprovals().catch(() => []),
    teamStatus(),
  ]);
  const mine = approvals.filter((a) => a.approver === who || (a.approver === 'Another partner' && a.preparedBy !== who));
  const theirs = approvals.filter((a) => !mine.includes(a));
  const today = new Date().toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'numeric', day: 'numeric' });
  const inNow = team.filter((t) => t.in).length;
  return (
    <header className="nav pad">
      <a className="logo" href="/dashboard" aria-label="ARCANA, go to the dashboard"><img src="/wordmark-white.svg" alt="ARCANA" /></a>
      <nav aria-label="Main">
        <a href="/dashboard" className={active === 'dashboard' ? 'on' : ''} aria-current={active === 'dashboard' ? 'page' : undefined}>Dashboard</a>
        <a href="/leads" className={active === 'leads' ? 'on' : ''} aria-current={active === 'leads' ? 'page' : undefined}>Leads{n ? <span className="count">{n}</span> : null}</a>
        <a href="/projects" className={active === 'projects' ? 'on' : ''} aria-current={active === 'projects' ? 'page' : undefined}>Projects</a>
        <a href="/clients" className={active === 'clients' ? 'on' : ''} aria-current={active === 'clients' ? 'page' : undefined}>Clients</a>
      </nav>
      {approvals.length > 0 && (
        <details className={`appr${mine.length ? ' mine' : ''}`}>
          <summary>{mine.length ? `${mine.length} to approve` : `${theirs.length} awaiting approval`}</summary>
          <div className="appr-list">
            {mine.length > 0 && <div className="appr-h">Needs your approval</div>}
            {mine.map((a) => <a key={a.ref} href={`/leads/${a.ref}/proposal`}><b>{a.title}</b><span>{a.ref} · prepared by {a.preparedBy}</span></a>)}
            {theirs.length > 0 && <div className="appr-h">Waiting on your partner</div>}
            {theirs.map((a) => <a key={a.ref} href={`/leads/${a.ref}/proposal`}><b>{a.title}</b><span>{a.ref} · {a.approver} to approve</span></a>)}
          </div>
        </details>
      )}
      <div className="me">
        {team.length > 0 && (
          <a className="team" href="https://arcana-clock.vercel.app/admin" aria-label={`${inNow} of ${team.length} clocked in`} title={`${inNow} clocked in`}>
            {team.map((t) => (
              <span key={t.name} className={`tb${t.in ? ' in' : ''}`} title={t.in ? `${t.name} · in since ${since(t.since)}` : `${t.name} · out`}>{t.initials}</span>
            ))}
          </a>
        )}
        <span>{today}</span>
        <a href="/settings" style={{ color: active === 'settings' ? '#fff' : '#CFCCC7', fontSize: 13 }}>Settings</a>
        <span className="av" aria-label={`Signed in as ${who}`}>{who.slice(0, 2).toUpperCase()}</span>
        <form method="post" action="/api/logout"><button>Sign out</button></form>
      </div>
    </header>
  );
}
