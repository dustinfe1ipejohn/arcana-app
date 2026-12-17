import { Fragment } from 'react';
import { derive, money, deadlinePlan, deadlineOn, fmtDate } from '../../lib/proposalModel.js';
import { TERMS } from '../../lib/terms.js';
import PrintButton from './PrintButton.js';
import ClientCert from './ClientCert.js';
import PayDeposit from './PayDeposit.js';
import './portal.css';

const day = (d) => (d ? new Date(d).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: '2-digit', day: '2-digit', year: '2-digit' }) : '');

// The client's proposal: scope of work, how we review together, payments, milestones,
// terms and conditions, and the signature. Used for the real client link and for the team's preview.
export default function Portal({ data, meta, mode = 'client', msg }) {
  const v = derive(data);
  const signed = meta.status === 'signed';
  const areas = [];
  for (const l of v.lines) {
    const a = l.area || '';
    let g = areas.find((x) => x.area === a);
    if (!g) areas.push((g = { area: a, lines: [] }));
    g.lines.push(l);
  }
  // The deadline shows only if the proposal says so, and only while it can still be met on the timeline.
  const todayNY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(meta.issued ? new Date(meta.issued) : new Date());
  // Deadline on: the proposal promises the date instead of the timeline window. The sign-and-deposit-by date
  // (deadline minus our lead time) is printed with it while it's still ahead.
  const dl = deadlineOn(data) ? deadlinePlan(data.deadline, data.timeline, todayNY) : null;
  const by = dl?.weeks && !(dl.lateDays > 0) ? dl.startBy : null;
  const statusChip = signed ? 'Signed · deposit due' : 'Awaiting signature';
  const num = meta.ref.replace(/^INQ-/, '');
  const vLabel = `${num} · V${meta.version || 1}`;

  return (
    <div className="portal">
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Antonio:wght@300;400&display=swap" />
      {mode === 'preview' && <div className="prevbar noprint">Preview of your current draft. This is what the client will see once you send it. Signing is turned off here.</div>}
      <div className="pp-wrap">
        <header className="pp-tb">
          <div className="pp-logo"><img src="/logo.svg" alt="ARCANA Design & Fabrication, 143 Frost St, Brooklyn NY 11211" /></div>
          <div className="pp-title">
            <span className="kick">Proposal</span>
            <h1>{data.title}</h1>
            <span style={{ fontSize: 14, color: 'var(--mute)' }}>{[num, data.showAddress !== false && data.address, data.preparedFor && `Prepared for ${data.preparedFor}`, data.billTo && data.billTo !== data.preparedFor && `Bill to ${data.billTo}`].filter(Boolean).join(' · ')}</span>
            <div className="pp-set">
              <div className="pp-f"><span className="l">Proposal</span><span className="v">{vLabel}</span></div>
              <div className="pp-f"><span className="l">Issued</span><span className="v">{day(meta.issued) || 'Draft'}</span></div>
              <div className="pp-f"><span className="l">Status</span><span><span className="chip2">{statusChip}</span></span></div>
              <div className="pp-f"><span className="l">Contract</span><span className="v">{money(v.total)}</span></div>
              {dl && <div className="pp-f pp-need"><span className="l">Deadline</span><span className="v">{fmtDate(dl.deadline, { month: 'short', day: 'numeric', year: 'numeric' })}</span></div>}
            </div>
          </div>
          <div className="pp-act noprint">
            {mode === 'client' ? <a className="pbtn" href={`/p/${meta.token}/pdf`} target="_blank" rel="noreferrer">Download PDF</a> : <PrintButton />}
            <a className="pbtn" href="#terms">Terms</a>
            {!signed && <a className="pbtn solid" href="#sign">Sign</a>}
          </div>
        </header>

        {msg?.ok && <div className="pmsg">{msg.ok}</div>}
        {msg?.err && <div className="pmsg err">{msg.err}</div>}

        <nav className="pager noprint" aria-label="Proposal pages">
          <a className="on" href="#scope"><span className="pgn">01</span>Proposal</a>
          <a href="#terms"><span className="pgn">02</span>Terms and conditions</a>
          <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--mute2)' }}>Proposal {vLabel} · 2 pages</span>
        </nav>

        <div className="cols" id="scope">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 22, minWidth: 0 }}>
            <section className="pnl" aria-label="Scope of work">
              <div className="ph"><h2>Scope of work</h2></div>
              <div className="si" style={{ borderTop: 0, padding: 0, font: "400 10px/1 'DM Sans', sans-serif", letterSpacing: '.16em', textTransform: 'uppercase', color: 'var(--faint)' }}><span>Qty</span><span>Description</span><span style={{ textAlign: 'right' }}>Amount</span></div>
              {areas.map((g) => (
                <Fragment key={g.area || '_'}>
                  {g.area && <div className="sg">{g.area}</div>}
                  {g.lines.map((l) => (
                    <div key={l.id} className="si">
                      <span className="siq">{l.qty}</span>
                      <div>
                        <div className="sit">{l.title}</div>
                        {l.size && <div className="sis">{l.size}</div>}
                        {l.bullets.length > 0 && <ul className="sib">{l.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>}
                      </div>
                      <div className="sia">
                        <span>{money(l.price)}</span>
                        {l.price !== l.unit && l.unit > 0 && <span className="siu">{money(l.unit)} each</span>}
                      </div>
                    </div>
                  ))}
                </Fragment>
              ))}
              <div className="sitot"><span>Subtotal</span><span>{money(v.subtotal)}</span></div>
              {v.included.length > 0 && (
                <>
                  <div className="sg">Also included</div>
                  <ul className="ex">{v.included.map((x, i) => <li key={i}>{x}</li>)}</ul>
                </>
              )}
            </section>


          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 22, minWidth: 0 }}>
              {v.reviews.length > 0 && (
                <section className="pnl" aria-label="How we review together">
                  <div className="ph"><h2>How we review together</h2></div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 14, fontSize: 14, lineHeight: 1.6, color: 'var(--mute)' }}>
                    {v.reviews.map(([t, body]) => <div key={t}><span className="lbl2">{t}</span>{body}</div>)}
                  </div>
                </section>
              )}
            <section className="pnl" aria-label="Payments">
              <div className="ph"><h2>Payments</h2><span style={{ fontSize: 12, color: 'var(--mute2)' }}>{v.taxLine}</span></div>
              {v.payments.map((p, i) => (
                <div key={p.key} className="bill" style={i === 0 ? { borderTop: 0 } : undefined}>
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span className="lbl2" style={{ margin: 0, color: 'var(--mute)' }}>{p.label}</span>
                    <span className={`tag${i === 0 && signed ? ' due' : ''}`}>{i === 0 ? (signed ? 'Due now' : 'Due on signing') : 'Not yet due'}</span>
                  </span>
                  <span className="amt">{money(p.amount)}</span>
                  <span className="sub2">{p.due}</span>
                  {i === 0 && signed && data.depositLink && <a className="pbtn solid noprint" href={data.depositLink} target="_blank" rel="noreferrer" style={{ gridColumn: '1 / -1', marginTop: 6 }}>Pay {money(p.amount)} · QuickBooks</a>}
                </div>
              ))}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '8px 12px', borderTop: '1.5px solid var(--field)', paddingTop: 12, fontSize: 14 }}>
                <span style={{ color: 'var(--mute)' }}>Subtotal</span><span style={{ textAlign: 'right' }}>{money(v.subtotal)}</span>
                {v.tax > 0 && <><span style={{ color: 'var(--mute)' }}>NYC sales tax</span><span style={{ textAlign: 'right' }}>{money(v.tax)}</span></>}
                <span style={{ fontWeight: 400 }}>Contract total</span><span style={{ textAlign: 'right', fontWeight: 400 }}>{money(v.total)}</span>
              </div>
              {mode === 'client' && !signed && !data.taxExempt && <ClientCert inline token={meta.token} billTo={meta.billTo} pending={meta.certPending} />}
              <span style={{ fontSize: 12, color: 'var(--mute2)', lineHeight: 1.5 }}>{signed ? 'Choose how you\'ll pay in the section below.' : 'After you sign, choose how to pay: bank transfer, Zelle, online through QuickBooks, or check.'}</span>
            </section>
          </div>
        </div>

        <section className="tl" aria-label="Project milestones">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
            <h2>Project milestones</h2>
            <span style={{ fontSize: 13, color: 'var(--mute2)' }}>{dl ? `Delivery by ${fmtDate(dl.deadline, { month: 'short', day: 'numeric', year: 'numeric' })}${by ? ` · sign and pay the deposit by ${fmtDate(by, { month: 'short', day: 'numeric' })}` : ''}` : data.timeline ? `Estimated ${data.timeline} from signing` : ''}</span>
          </div>
          <div className="tlrow">
            {v.milestones.map((m, i) => (
              <div key={i} className="ms">
                <span className={`msl${m.who === 'a' ? ' arc' : ''}`}>{m.label}</span>
                <span className={`msd ${m.who}${i === 0 && signed ? ' done' : ''}`} />
                <span className="mss">{i === 0 && signed ? 'Done' : m.sub}</span>
                {m.pay && <span className="pay"><b>{m.pay.pct}%</b><span>{m.pay.key === 'A' ? 'Deposit' : 'Balance'}</span></span>}
              </div>
            ))}
          </div>
          <div className="tlleg">
            <span><i style={{ background: '#8C99AD' }} />Your approval needed</span>
            <span><i style={{ border: '2px solid #8C99AD', boxSizing: 'border-box' }} />ARCANA milestone</span>
            <span><i style={{ background: 'var(--accent)' }} />Done</span>
          </div>
        </section>

        {meta?.photos?.length > 0 && <Progress photos={meta.photos} token={meta.token} />}

        <section className="pnl terms" id="terms" aria-label="Terms and conditions">
          <div className="ph"><h2>Terms and conditions</h2><span style={{ fontSize: 12, color: 'var(--mute2)' }}>Page 2 of 2 · part of the agreement you sign below</span></div>
          <div className="tc">{TERMS.map((t) => <p key={t.h}><b>{t.h}</b> {t.t}</p>)}</div>
        </section>

        <section className="pnl" id="sign" aria-label="Authorization">
          {signed ? (
            <div className="abrow">
              <div className="stamp">
                <span style={{ fontSize: 10, letterSpacing: '.2em' }}>ARCANA · {vLabel}</span>
                <span className="disp" style={{ fontSize: 26 }}>Signed</span>
                <span style={{ fontSize: 12, letterSpacing: '.06em' }}>{meta.signedName} · {day(meta.signedAt)}</span>
              </div>
              <div style={{ flex: '1 1 300px', fontSize: 14, lineHeight: 1.55, color: 'var(--mute)' }}>
                Accepted. {data.depositLink ? `The next step is the ${money(v.payments[0].amount)} deposit; paying it starts the job and the schedule.` : 'ARCANA will email the deposit invoice shortly; paying it starts the job and the schedule.'}
              </div>
              <div className="noprint" style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'stretch' }}>
                {data.depositLink && <a className="pbtn solid" href={data.depositLink} target="_blank" rel="noreferrer" style={{ minHeight: 48, padding: '0 28px' }}>Pay deposit · {money(v.payments[0].amount)}</a>}
                {mode === 'client' ? <a className="pbtn" href={`/p/${meta.token}/pdf`} target="_blank" rel="noreferrer" style={{ minHeight: 48 }}>Download signed PDF</a> : <PrintButton label="Download signed PDF" />}
              </div>
            </div>
          ) : (
            <form className="abrow" method="post" action={mode === 'client' ? '/api/p/sign' : undefined}>
              <input type="hidden" name="token" value={meta.token} />
              <div style={{ flex: '1 1 300px', fontSize: 14, lineHeight: 1.55, color: 'var(--mute)' }}>
                <h2 style={{ margin: '0 0 6px' }}>Authorization</h2>
                Signing accepts the scope, the payment schedule and the Terms and Conditions above. The signing date is Day 0.{!dl && data.timeline ? ` Estimated completion is ${data.timeline} from that date.` : ''}
                {dl && <> Completion by <b style={{ fontWeight: 500 }}>{fmtDate(dl.deadline, { month: 'long', day: 'numeric', year: 'numeric' })}</b>{by ? <>, provided we have the signed proposal and the deposit by <b style={{ fontWeight: 500 }}>{fmtDate(by, { weekday: 'long', month: 'long', day: 'numeric' })}</b>. After that, completion is {data.timeline} from the deposit</> : ''}.</>}
              </div>
              <div style={{ flex: '0 1 240px' }}><label className="lbl2" htmlFor="pp-name" style={{ color: 'var(--mute)' }}>Your name</label><input id="pp-name" name="name" className="fi2" autoComplete="name" placeholder="Full name" required /></div>
              <label className="chk"><input type="checkbox" name="agree" required /><span>I've read the proposal and the <a href="#terms" style={{ color: 'var(--accent)' }}>Terms and Conditions</a>, and I accept them.</span></label>
              <div className="noprint" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
                <button type="submit" className="pbtn solid" style={{ padding: '0 32px', minHeight: 48 }} disabled={mode !== 'client' || !!(meta.certPending && !meta.certPending.issues.length)}>Sign proposal</button>
                {meta.certPending && !meta.certPending.issues.length && <span style={{ fontSize: 12, color: 'var(--mute2)', maxWidth: 220, textAlign: 'center' }}>Waiting on our review of your tax certificate</span>}
              </div>
            </form>
          )}
        </section>
        {signed && !meta.depositPaid && <PayDeposit data={data} meta={meta} mode={mode} amount={v.payments[0].amount} />}
      </div>
      <footer className="pp-foot noprint">
        {meta.email && <span>This private link was sent to {meta.email}. Please don't forward it.</span>}
        <span>Questions? <a href="mailto:info@arcana.work">info@arcana.work</a></span>
      </footer>
    </div>
  );
}

// Photos the shop marked "show to client" in the quick log, newest day first.
function Progress({ photos, token }) {
  const days = [];
  for (const p of photos) {
    const d = new Date(p.at).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric' });
    let g = days.find((x) => x.d === d); if (!g) days.push(g = { d, list: [] }); g.list.push(p);
  }
  const src = (p, full) => `/p/${token}/photo/${p.id}${full ? '?full=1' : ''}`;
  return (
    <section className="pnl" id="progress" aria-label="Progress photos">
      <div className="ph"><h2>Progress</h2><span style={{ fontSize: 12, color: 'var(--mute2)' }}>{photos.length} photo{photos.length === 1 ? '' : 's'} from the shop · tap one to see it full size</span></div>
      {days.map((g) => (
        <div key={g.d} style={{ marginTop: 12 }}>
          <div style={{ fontSize: 13, color: 'var(--mute2)', marginBottom: 6 }}>{g.d}</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 8 }}>
            {g.list.map((p) => (
              <a key={p.id} href={src(p, true)} target="_blank" rel="noreferrer" style={{ display: 'block', aspectRatio: '1', overflow: 'hidden', borderRadius: 6, background: '#eee' }}>
                <img src={src(p)} alt={`${p.kind} photo`} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
              </a>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
