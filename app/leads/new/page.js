import { requireUser } from '../../../lib/auth.js';
import { CLIENT_TYPES, SOURCES, defaultOwner } from '../../../lib/leads.js';
import Nav from '../../Nav.js';
import Msg from '../../Msg.js';
import NewForm from './NewForm.js';
import ClientPicker from './ClientPicker.js';
import { getClient } from '../../../lib/clients.js';
import { dropboxReady } from '../../../lib/dropbox.js';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'New inquiry · ARCANA' };

// For inquiries that don't come through the web form: a call, an email, a referral, a walk-in.
export default async function NewLead({ searchParams }) {
  const sp = await searchParams;
  const who = await requireUser('/leads/new');
  const pre = Number(sp.client) ? await getClient(Number(sp.client)) : null;
  const initial = pre ? { id: pre.id, name: pre.name, company: pre.company, contact: pre.contact, email: pre.email, phone: pre.phone, address: pre.address, client_type: pre.client_type } : null;
  return (
    <>
      <Nav who={who} />
      <div className="bar pad">
        <div className="title"><div className="sub"><a href="/leads">← Board</a></div><h1>New inquiry</h1></div>
      </div>
      <div className="pad"><Msg sp={sp} /></div>
      <NewForm canUpload={await dropboxReady()} owner={defaultOwner()}>
        <input type="hidden" name="op" value="create" /><input type="hidden" name="back" value="new" />
        <ClientPicker initial={initial} />
        <div>
          <span className="meta" style={{ display: 'block', marginBottom: 6 }}>Came in by *</span>
          <div className="pills">
            {SOURCES.filter((s) => s !== 'Web form').map((s, i) => <label className="pill" key={s}><input type="radio" name="source" value={s} defaultChecked={i === 0} required /><span>{s}</span></label>)}
          </div>
        </div>
        <div className="grid2">
          <div><label className="meta" htmlFor="n">Name *</label><input id="n" className="fi" name="name" required autoComplete="off" /></div>
          <div><label className="meta" htmlFor="co">Company</label><input id="co" className="fi" name="company" autoComplete="off" /></div>
          <div><label className="meta" htmlFor="ph">Phone</label><input id="ph" className="fi" name="phone" type="tel" autoComplete="off" /></div>
          <div><label className="meta" htmlFor="em">Email</label><input id="em" className="fi" name="email" type="email" autoComplete="off" /></div>
        </div>
        <div>
          <span className="meta" style={{ display: 'block', marginBottom: 6 }}>Client type</span>
          <div className="pills">
            {CLIENT_TYPES.map((t) => <label className="pill" key={t}><input type="radio" name="client_type" value={t} /><span>{t}</span></label>)}
          </div>
        </div>
        <div className="grid2">
          <div><label className="meta" htmlFor="pj">What they want, in one line *</label><input id="pj" className="fi" name="project_name" required placeholder="e.g. Steel stair railing, two flights" /></div>
          <div><label className="meta" htmlFor="nb">Needed by</label><input id="nb" className="fi" name="needed_by" type="date" /></div>
        </div>
        <div><label className="meta" htmlFor="ad">Project address</label><input id="ad" className="fi" name="address" autoComplete="off" /></div>
        <div><label className="meta" htmlFor="sc">Details</label><textarea id="sc" className="fi" name="scope" placeholder="Anything they said that matters" /></div>
      </NewForm>
    </>
  );
}
