import { requireUser } from '../../../lib/auth.js';
import { paidProjects } from '../../../lib/projects.js';
import { money } from '../../../lib/proposalModel.js';
import Nav from '../../Nav.js';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Paid in full · ARCANA' };

export default async function Paid() {
  const who = await requireUser('/projects/paid');
  const rows = await paidProjects();
  return (
    <>
      <Nav who={who} active="projects" />
      <div className="bar pad"><div className="title"><div className="sub"><a href="/projects">← Active projects</a></div><h1>Paid in full</h1></div></div>
      <div className="pad stack" style={{ paddingTop: 20, paddingBottom: 40, maxWidth: 900 }}>
        {rows.map((p) => (
          <a key={p.id} href={`/projects?sel=${p.id}`} className="card" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <span><span className="id">{p.code || '—'}</span> · <b style={{ fontWeight: 500 }}>{p.company || p.client_name || ''}</b> · {p.name}</span>
            <span className="badge">{p.total ? money(Number(p.total)) : 'Paid'}</span>
          </a>
        ))}
        {!rows.length && <div className="sub" style={{ fontSize: 14 }}>Nothing paid in full yet.</div>}
      </div>
    </>
  );
}
