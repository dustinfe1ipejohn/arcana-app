import { requireUser } from '../../../lib/auth.js';
import Nav from '../../Nav.js';
import Msg from '../../Msg.js';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Import clients · ARCANA' };

export default async function ImportClients({ searchParams }) {
  const sp = await searchParams;
  const who = await requireUser('/clients/import');
  return (
    <>
      <Nav who={who} active="clients" />
      <div className="bar pad"><div className="title"><div className="sub"><a href="/clients">← Clients</a></div><h1>Import clients</h1></div></div>
      <div className="pad"><Msg sp={sp} /></div>
      <form className="form pad" method="post" action="/api/clients/import" encType="multipart/form-data">
        <div className="box">
          <div className="meta">1 · QuickBooks customers</div>
          <div className="sub" style={{ fontSize: 14 }}>QuickBooks → <b style={{ fontWeight: 500 }}>Sales → Customers</b> → the export icon above the list (<b style={{ fontWeight: 500 }}>Export to Excel</b>). Saves a .xls file.</div>
          <input className="fi" type="file" name="qbo" accept=".xls,.xlsx,.csv" />
        </div>
        <div className="box">
          <div className="meta">2 · Monday "Customers" board</div>
          <div className="sub" style={{ fontSize: 14 }}>Monday → the <b style={{ fontWeight: 500 }}>Customers</b> board in Arcana NEW → <b style={{ fontWeight: 500 }}>⋯</b> next to the board name → <b style={{ fontWeight: 500 }}>Export board to Excel</b>.</div>
          <input className="fi" type="file" name="monday" accept=".xls,.xlsx,.csv" />
        </div>
        <div className="sub" style={{ fontSize: 14 }}>Next you'll see what will be loaded, what was merged, what was left out, and what needs a look. Nothing changes until you press Load.</div>
        <div><button className="btn solid">Read the files</button></div>
      </form>
    </>
  );
}
