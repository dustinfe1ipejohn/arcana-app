import { requireUser } from '../../lib/auth.js';
import { activeProjects } from '../../lib/leads.js';
import { derive, money } from '../../lib/proposalModel.js';
import { folderUrl } from '../../lib/dropbox.js';
import Nav from '../Nav.js';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Active projects · ARCANA' };

const day = (d) => (d ? new Date(d).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' }) : '');
// "4 to 6 weeks" → the later end, counted from signing.
function dueBy(signedAt, timeline) {
  const m = String(timeline || '').match(/(\d+)\s*(?:to|-|–)?\s*(\d+)?\s*weeks?/i);
  if (!signedAt || !m) return '';
  return day(new Date(new Date(signedAt).getTime() + Number(m[2] || m[1]) * 7 * 86400000));
}

// First version of the projects board: every job whose deposit is paid. Production stages come later.
export default async function Projects() {
  const who = await requireUser('/projects');
  const rows = await activeProjects();
  return (
    <>
      <Nav who={who} active="projects" />
      <div className="bar pad"><div className="title"><h1>Active projects</h1><div className="sub" style={{ fontSize: 13 }}>{rows.length} job{rows.length === 1 ? '' : 's'} with the deposit paid</div></div></div>
      <div className="pad" style={{ paddingTop: 20, paddingBottom: 40, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12, alignItems: 'start' }}>
        {rows.map((r) => {
          let d = null; let v = null;
          try { d = r.sent_data ? JSON.parse(r.sent_data) : null; v = d ? derive(d) : null; } catch {}
          const due = dueBy(r.signed_at, d?.timeline);
          return (
            <div key={r.ref} className="card">
              <div className="top"><span className="id">{r.ref}</span><span className="badge">Deposit paid · {day(r.deposit_paid_at)}</span></div>
              <a href={`/leads/${r.ref}`} className="nm" style={{ color: 'var(--ink)', textDecoration: 'none' }}>{r.project_name}</a>
              <div className="rq">{r.company || r.name}{r.company ? ` · ${r.name}` : ''}</div>
              <div className="ft">
                <span>{v ? money(v.total) : ''}{r.qbo_invoice_no ? ` · QB #${r.qbo_invoice_no}` : ''}</span>
                <span>{due ? `Due ~${due}` : d?.timeline || ''}</span>
              </div>
              <div className="st" style={{ display: 'flex', gap: 14 }}>
                <a href={`/leads/${r.ref}`}>Ticket</a>
                {d && <a href={`/leads/${r.ref}/proposal`}>Proposal</a>}
                {r.dropbox_folder && <a href={folderUrl(r.dropbox_folder)} target="_blank" rel="noreferrer">Dropbox ↗</a>}
              </div>
            </div>
          );
        })}
        {!rows.length && <div className="sub" style={{ fontSize: 14 }}>No active projects yet. A job lands here when its deposit is paid.</div>}
      </div>
    </>
  );
}
