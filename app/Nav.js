import { openCount } from '../lib/leads.js';

// The shared app header from the design canvas. Only Leads works so far; the rest are marked as coming.
export default async function Nav({ who, active = 'leads' }) {
  const n = await openCount();
  const today = new Date().toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'numeric', day: 'numeric' });
  return (
    <header className="nav pad">
      <a className="logo" href="/leads" aria-label="ARCANA, go to leads"><img src="/logo.svg" alt="" /></a>
      <nav aria-label="Main">
        <span title="Coming later">Dashboard</span>
        <a href="/leads" className={active === 'leads' ? 'on' : ''} aria-current={active === 'leads' ? 'page' : undefined}>Leads{n ? <span className="count">{n}</span> : null}</a>
        <a href="/projects" className={active === 'projects' ? 'on' : ''} aria-current={active === 'projects' ? 'page' : undefined}>Projects</a>
        <a href="/clients" className={active === 'clients' ? 'on' : ''} aria-current={active === 'clients' ? 'page' : undefined}>Clients</a>
      </nav>
      <div className="me">
        <span>{today}</span>
        <a href="/settings" style={{ color: active === 'settings' ? '#fff' : '#CFCCC7', fontSize: 13 }}>Settings</a>
        <span className="av" aria-label={`Signed in as ${who}`}>{who.slice(0, 2).toUpperCase()}</span>
        <form method="post" action="/api/logout"><button>Sign out</button></form>
      </div>
    </header>
  );
}
