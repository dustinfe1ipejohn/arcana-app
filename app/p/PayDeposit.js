import { money } from '../../lib/proposalModel.js';

// After signing: the client says how they'll pay the deposit, then tells us once it's sent.
// Bank and Zelle details are emailed to the address on file, never shown here.
const OPTS = [
  { k: 'bank', t: 'Bank transfer', s: 'ACH or wire · no fees · details emailed to you' },
  { k: 'zelle', t: 'Zelle', s: 'No fees · details emailed to you' },
  { k: 'online', t: 'Pay online', s: 'Card or bank, through QuickBooks' },
  { k: 'check', t: 'Check', s: 'Mail it to our shop' },
];
const LABEL = { bank: 'bank transfer', zelle: 'Zelle', online: 'online payment', check: 'check' };
const when = (d) => new Date(d).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const dayOf = (d) => new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });

export default function PayDeposit({ data, meta, mode, amount }) {
  const live = mode === 'client';
  const m = meta.payMethod;
  const opts = OPTS.filter((o) => o.k !== 'online' || data.depositLink);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const Hidden = ({ op }) => <><input type="hidden" name="token" value={meta.token} /><input type="hidden" name="op" value={op} /></>;
  return (
    <section className="pnl noprint" id="pay" aria-label="Pay the deposit">
      <div className="ph"><h2>How will you pay the deposit?</h2><span style={{ fontSize: 13, color: 'var(--mute2)' }}>{money(amount)} due now</span></div>
      <div className="paygrid">
        {opts.map((o) => (
          <form key={o.k} method="post" action={live ? '/api/p/pay' : undefined}>
            <Hidden op="method" /><input type="hidden" name="method" value={o.k} />
            <button type="submit" className={`paychoice${m === o.k ? ' on' : ''}`} disabled={!live} aria-pressed={m === o.k}>
              <b>{o.t}</b><span>{o.s}</span>
            </button>
          </form>
        ))}
      </div>

      {(m === 'bank' || m === 'zelle') && (
        <div className="paydetail">
          {meta.payinfoSentAt
            ? <span>Our {m === 'zelle' ? 'Zelle' : 'bank transfer'} details were emailed to <b>{meta.emailMasked}</b> on {when(meta.payinfoSentAt)}. Not there? Check spam, or tap {m === 'zelle' ? 'Zelle' : 'Bank transfer'} again to resend.</span>
            : <span>Tap {m === 'zelle' ? 'Zelle' : 'Bank transfer'} above and we'll email our details to <b>{meta.emailMasked}</b>.</span>}
          <span className="paywarn">ARCANA will never change our bank or Zelle details by email. If you get different instructions, call us before sending.</span>
        </div>
      )}
      {m === 'online' && data.depositLink && (
        <div className="paydetail">
          <a className="pbtn solid" href={data.depositLink} target="_blank" rel="noreferrer" style={{ minHeight: 48, alignSelf: 'flex-start', padding: '0 28px' }}>Pay {money(amount)} · QuickBooks</a>
          <span>Paid online, it is applied to your invoice automatically. Nothing else to do.</span>
        </div>
      )}
      {m === 'check' && (
        <div className="paydetail">
          <span>Payable to <b className="payaddr">Arcana Metals Inc.</b></span>
          <span>Mail to <b className="payaddr">143 Frost Street, Brooklyn, NY 11211</b></span>
          <span>Write <b>{meta.ref}</b> on the memo line.</span>
        </div>
      )}

      {m && m !== 'online' && (meta.paidClaim ? (
        <div className="paydetail done">
          <span>You told us you sent <b>{money(meta.paidClaim.amount)}</b> by {LABEL[meta.paidClaim.method] || 'payment'} on {dayOf(meta.paidClaim.on)}. We'll confirm as soon as it arrives.</span>
        </div>
      ) : (
        <form className="paysent" method="post" action={live ? '/api/p/pay' : undefined}>
          <Hidden op="sent" /><input type="hidden" name="method" value={m} />
          <div><label className="lbl2" htmlFor="ps-amt" style={{ color: 'var(--mute)' }}>Amount sent</label><input id="ps-amt" name="amount" className="fi2" inputMode="decimal" defaultValue={amount.toFixed(2)} required /></div>
          <div><label className="lbl2" htmlFor="ps-on" style={{ color: 'var(--mute)' }}>Date sent</label><input id="ps-on" name="on" type="date" className="fi2" defaultValue={today} max={today} required /></div>
          <button type="submit" className="pbtn solid" style={{ minHeight: 44, padding: '0 24px' }} disabled={!live}>I&apos;ve sent the payment</button>
        </form>
      ))}
    </section>
  );
}
