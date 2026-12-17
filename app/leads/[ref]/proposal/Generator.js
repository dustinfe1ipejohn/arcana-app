'use client';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { billToOf, checkCert, CHECKS, CUSTOM_FINISH, FINISHES, ITEM_CHECKS, SECTIONS, qtyN, dimsLine, dimsTag, itemTitle, approvalKey, derive, money, normalizeChecks, titleCase, titleLines, deadlinePlan, deadlineOn, fmtDate } from '../../../../lib/proposalModel.js';
import IntakePane from './IntakePane.js';

// Timeline choices for Payments and terms (shown on the client's proposal as "Estimated … from signing").
const TIMELINES = ['3 to 4 weeks', '4 to 6 weeks', '6 to 8 weeks', '8+ weeks'];
const when = (d) => (d ? new Date(d).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

// The Proposal Generator: items (a title, qty, price and bullet lines), the job questions and payment terms.
// Left: the files. Middle: the proposal. Right: totals, job questions, deposit link and Send. Changes save on their own.
import QuestionGrid from '../../QuestionGrid.js';
import CertBox from './CertBox.js';

export default function Generator({ refId, lead, files = [], filesNote = '', initial, status: initialStatus, preview, dropbox = false, me, partners = ['Dustin', 'Jack'], sender = null }) {
  const [d, setD] = useState(() => ({ ...initial, checks: normalizeChecks(initial.checks || {}) }));
  const [status, setStatus] = useState(initialStatus);
  const [save, setSave] = useState('saved'); // saved | dirty | saving | error
  const [msg, setMsg] = useState(null); // { kind: ok|err, text, link }
  const [confirmSend, setConfirmSend] = useState(false); // kept for the inputs that reset it
  const [submitOpen, setSubmitOpen] = useState(false);
  // Who gets it: the client record's email wins over the one on the inquiry (it's the one you'd have corrected).
  const [sendTo, setSendTo] = useState(lead.clientEmail || lead.email || '');
  const [sendCc, setSendCc] = useState(status.sentCc || '');
  const [busy, setBusy] = useState(false);
  const first = useRef(true);
  const locked = status.status === 'signed';
  // Bill to changed so the accepted certificate no longer matches: tax goes back on until it's sorted out.
  useEffect(() => {
    if (locked || !d.taxExempt) return;
    if (!d.cert?.acceptedAt || checkCert(d.cert, billToOf(d)).some((c) => c.block)) {
      setD((x) => ({ ...x, taxExempt: false, cert: x.cert ? { ...x.cert, acceptedAt: '', acceptedBy: '' } : null }));
      setMsg({ kind: 'err', text: 'Tax is back on: the tax certificate does not match Bill to any more.' });
    }
  }, [d.billTo, d.preparedFor, d.taxExempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const v = useMemo(() => derive(d), [d]);
  const totalHrs = Math.round((d.hours || []).reduce((t, h) => t + (Number(String(h.hrs || '').replace(/[^\d.]/g, '')) || 0), 0) * 10) / 10;
  const setHours = (id, patch) => set({ hours: d.hours.map((h) => (h.id === id ? { ...h, ...patch } : h)) });
  // Items start folded (title, qty, price on one line) except ones with no title yet; click to open and edit.
  const [openItems, setOpenItems] = useState(() => new Set((initial.items || []).filter((it) => !it.title).map((it) => it.id)));
  const set = (patch) => setD((x) => ({ ...x, ...patch }));
  const setItem = (id, fn) => setD((x) => ({ ...x, items: x.items.map((it) => (it.id === id ? fn(it) : it)) }));

  // Save a second after the last change.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setSave('dirty');
    const t = setTimeout(() => post('save').catch(() => {}), 1000);
    return () => clearTimeout(t);
  }, [d]); // eslint-disable-line react-hooks/exhaustive-deps

  async function post(op, extra = {}) {
    setSave('saving');
    const res = await fetch('/api/proposals', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: refId, op, data: d, ...extra }) });
    const j = await res.json().catch(() => ({ ok: false, error: 'Something went wrong.' }));
    if (!j.ok) { setSave('error'); setMsg({ kind: 'err', text: j.error }); throw new Error(j.error); }
    setSave('saved');
    return j;
  }

  // Save right now (changes also save on their own a second after you stop typing).
  const [justSaved, setJustSaved] = useState(false);
  async function saveNow() {
    try { await post('save'); setMsg(null); setJustSaved(true); setTimeout(() => setJustSaved(false), 1800); } catch { /* message already shown */ }
  }

  async function send() {
    setBusy(true); setConfirmSend(false); setMsg(null);
    try {
      const j = await post('send', { to: sendTo, cc: sendCc });
      setSubmitOpen(false);
      setStatus((s) => ({ ...s, status: 'sent', version: j.version, sentAt: new Date().toISOString(), sentTo: j.to }));
      setMsg({ kind: 'ok', text: j.emailed ? `Proposal V${j.version} emailed${j.from ? ` from ${j.from}` : ''} to ${j.to}${j.cc ? ` (cc ${j.cc})` : ''}. The card moved to Proposal sent.` : `Proposal V${j.version} is ready. ${j.reason} Copy the link below and send it yourself.`, link: j.link });
    } catch { /* message already shown */ }
    setBusy(false);
  }

  // ---------- Items ----------
  const addItem = () => {
    const id = d.nextId;
    setD((x) => ({ ...x, nextId: id + 1, items: [...x.items, { id, title: '', qty: '1', price: '', bullets: '' }] }));
    setOpenItems((o) => new Set([...o, id]));
    setTimeout(() => document.getElementById(`it-${id}`)?.focus(), 50);
  };
  const removeItem = (id) => setD((x) => ({ ...x, items: x.items.filter((it) => it.id !== id) }));
  const moveItem = (id, dir) => setD((x) => {
    const a = x.items.slice(); const i = a.findIndex((it) => it.id === id); const j = i + dir;
    if (i < 0 || j < 0 || j >= a.length) return x;
    [a[i], a[j]] = [a[j], a[i]];
    return { ...x, items: a };
  });

  // ---------- Job questions ----------
  const k = d.checks || {};
  const setCheck = (key, val) => set({ checks: { ...k, [key]: k[key] === val ? '' : val } });
  const setHw = (id, patch) => set({ hw: d.hw.map((h) => (h.id === id ? { ...h, ...patch } : h)) });

  const ready = v.missing.length === 0;
  // Second sign-off: the partner who didn't prepare it approves this exact version.
  const others = partners.filter((n) => n !== d.preparedBy);
  const other = others.length === 1 ? others[0] : 'Another partner';
  const approvedNow = !!status.approvedKey && status.approvedKey === approvalKey(d);
  const changedSince = !!status.approvedKey && !approvedNow && !!status.approvedBy;
  const canApprove = ready && !!d.preparedBy && me !== d.preparedBy && !approvedNow && !locked;
  async function approve() {
    setBusy(true); setMsg(null);
    try {
      await post('save');
      const res = await fetch('/api/proposals', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: refId, op: 'approve', data: d }) });
      const j = await res.json().catch(() => ({ ok: false, error: 'Something went wrong.' }));
      if (!j.ok) setMsg({ kind: 'err', text: j.error });
      else { setStatus((x) => ({ ...x, approvedBy: j.approvedBy, approvedAt: j.approvedAt, approvedKey: j.approvedKey })); setMsg({ kind: 'ok', text: `Approved. ${d.preparedBy} can send it now.` }); }
    } catch { /* shown */ }
    setBusy(false);
  }
  useEffect(() => {
    if (!submitOpen) return;
    const esc = (e) => { if (e.key === 'Escape') setSubmitOpen(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [submitOpen]);
  const saveText = { saved: 'All changes saved', dirty: 'Saving…', saving: 'Saving…', error: 'Not saved' }[save];
  const [origin, setOrigin] = useState('');
  // Same address the client was emailed: app.arcana.work on the live site, whatever host this is otherwise.
  useEffect(() => setOrigin(/\.vercel\.app$/.test(window.location.hostname) && !/-git-/.test(window.location.hostname) ? 'https://app.arcana.work' : window.location.origin), []);
  const clientLink = `${origin}/p/${status.token}`;

  return (
    <>
      <header className="pg-head pad">
        <div className="t">
          <div className="sub" style={{ fontSize: 12 }}><a href={`/leads?sel=${refId}`}>{refId}</a> · {lead.company || lead.name} · {lead.stage} · Proposal generator</div>
          <h1 style={{ fontSize: 20 }}>Proposal Builder</h1>
        </div>
      </header>

      {preview && <div className="pad"><div className="msg err">Preview site: this uses the live database. Sending here creates the client link but doesn't email anyone or move the card.</div></div>}
      {locked && <div className="pad"><div className="msg ok">Signed by {status.signedName} on {when(status.signedAt)}. This proposal can no longer change.</div></div>}

      <div className="pg-grid pad">
        <IntakePane refId={refId} lead={lead} files={files} filesNote={filesNote} />
        <main className="pg-main" style={locked ? { pointerEvents: 'none', opacity: 0.6 } : undefined}>
          <div className="pg-colh">Proposal builder</div>
          <section className="pg-box" aria-label="Proposal heading">
            <div className="pg-fields" style={{ gridTemplateColumns: 'minmax(0,2fr) minmax(0,1.4fr) minmax(0,1.6fr)' }}>
              <div><label htmlFor="g-title">Proposal title</label><input id="g-title" className="fi" value={d.title} onChange={(e) => set({ title: e.target.value })} /></div>
              <div><label htmlFor="g-for">Prepared for</label><input id="g-for" className="fi" value={d.preparedFor} onChange={(e) => set({ preparedFor: e.target.value })} /></div>
              <div><label htmlFor="g-bill" title="The QuickBooks invoice and any tax certificate must be in this name">Bill to</label><input id="g-bill" className="fi" value={d.billTo || ''} placeholder={d.preparedFor || 'Same as Prepared for'} onChange={(e) => set({ billTo: e.target.value })} /></div>
              <div>
                <label className="pg-addr-on"><input type="checkbox" checked={d.showAddress !== false} onChange={(e) => set({ showAddress: e.target.checked })} /> Site address</label>
                {d.showAddress !== false
                  ? <input id="g-addr" className="fi" aria-label="Site address" value={d.address} onChange={(e) => set({ address: e.target.value })} />
                  : <div className="sub" style={{ fontSize: 12, paddingTop: 10 }}>Not shown on the proposal</div>}
              </div>
              <div style={{ gridColumn: 'span 2' }}>
                <label className="pg-addr-on pg-dl-on"><input type="checkbox" checked={!!d.useDeadline} onChange={(e) => set({ useDeadline: e.target.checked, ...(e.target.checked && !d.deadline && lead.neededBy ? { deadline: lead.neededBy } : {}) })} /> Deadline</label>
                {d.useDeadline
                  ? <input id="g-dl" className="fi" type="date" aria-label="Deadline" style={{ width: 190 }} value={d.deadline || ''} onChange={(e) => set({ deadline: e.target.value })} />
                  : <div className="sub" style={{ fontSize: 12, paddingTop: 10 }}>Off: the proposal gives {d.timeline ? `the ${d.timeline} window` : 'the timeline'}{lead.neededBy ? ` (client asked for ${fmtDate(lead.neededBy, { month: 'short', day: 'numeric' })})` : ''}</div>}
              </div>
            </div>
            {d.useDeadline && (() => {
              const todayNY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
              const dp = deadlinePlan(d.deadline, d.timeline, todayNY);
              const tight = dp?.weeks && dp.lateDays > 0;
              const soon = dp?.weeks && !tight && dp.daysLeft <= 7;
              return (
                <div className={`pg-dl${tight ? ' bad' : soon ? ' soon' : ''}`}>
                  {!d.deadline ? <span>Pick the date. The proposal will promise it instead of the timeline window.</span>
                    : !dp?.weeks ? <span>Pick our lead time under Payments and terms to check this date.</span>
                    : tight ? <span><b>Tight: {fmtDate(d.deadline)} is inside our {d.timeline} lead time.</b> Signed with the deposit today, the long end lands {fmtDate(dp.ifToday)}, {dp.lateDays} day{dp.lateDays === 1 ? '' : 's'} late. The proposal still promises {fmtDate(d.deadline)}, so only send it if this is a rush you can make.</span>
                    : <span><b>Delivery by {fmtDate(d.deadline)}</b> replaces the {d.timeline} window on the proposal. It holds if the proposal is <b>signed and the deposit paid by {fmtDate(dp.startBy)}</b>{soon ? ` (${dp.daysLeft <= 0 ? 'today' : `${dp.daysLeft} day${dp.daysLeft === 1 ? '' : 's'} from now`})` : ''}; the proposal says so.</span>}
                  {lead.neededBy && d.deadline && lead.neededBy !== d.deadline && <button type="button" className="pg-dl-from" onClick={() => set({ deadline: lead.neededBy })}>Client asked for {fmtDate(lead.neededBy)} on the inquiry: use it</button>}
                </div>
              );
            })()}
            <div className="pg-prep">
              <span className="pg-lbl" style={{ margin: 0 }}>Prepared by</span>
              {partners.map((n) => <button key={n} type="button" className={`gopt${d.preparedBy === n ? ' on' : ''}`} onClick={() => set({ preparedBy: d.preparedBy === n ? '' : n })}>{n}</button>)}
              {d.preparedBy && <span className="sub" style={{ fontSize: 12 }}>{other} approves before it can be sent</span>}
            </div>
          </section>

          {k.drawings === 'By ARCANA' && (
            <section className="pg-box" aria-label="Shop drawings">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                <h2 style={{ fontSize: 16, whiteSpace: 'nowrap' }}>Shop Drawings</h2>
                <span className="sub" style={{ fontSize: 12 }}>From Job questions: shop dwgs by ARCANA · first line of the scope</span>
              </div>
              <div className="pg-fields" style={{ gridTemplateColumns: '160px minmax(0,1fr)' }}>
                <div><label htmlFor="g-dwgfee">Flat fee</label><input id="g-dwgfee" className="fi" inputMode="decimal" placeholder="$" value={d.drawingFee || ''} onChange={(e) => set({ drawingFee: e.target.value })} /></div>
                <div><label htmlFor="g-dwgnote">Notes · one per line (optional)</label><textarea id="g-dwgnote" className="fi" rows={2} placeholder={'Full set for review\nOne round of revisions included'} value={d.drawingNote || ''} onChange={(e) => set({ drawingNote: e.target.value })} onBlur={() => set({ drawingNote: titleLines(d.drawingNote || '') })} /></div>
              </div>
            </section>
          )}

          <section className="pg-box" aria-label="Scope of work">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
              <h2 style={{ fontSize: 16 }}>Scope of work</h2>
              <span className="sub" style={{ fontSize: 13 }}>{d.items.length ? `${d.items.length} item${d.items.length === 1 ? '' : 's'} · ${money(v.subtotal)}` : 'Add the first item'}</span>
            </div>
            {d.items.map((it, n) => {
              const isOpen = openItems.has(it.id);
              const toggle = () => setOpenItems((o) => { const x = new Set(o); x.has(it.id) ? x.delete(it.id) : x.add(it.id); return x; });
              return (
                <div key={it.id} className={`pg-item${isOpen ? ' open' : ''}`}>
                  <button type="button" className="pg-item-head" onClick={toggle} aria-expanded={isOpen}>
                    <span className="chev" aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
                    <span className="n">Item {n + 1}</span>
                    <span className="p">{it.price ? money((Number(String(it.price).replace(/[^\d.]/g, '')) || 0) * qtyN(it.qty)) : '—'}</span>
                  </button>
                  {/* Exactly how this line reads under Scope of work on the client's proposal. */}
                  {(() => {
                    const ln = v.lines.find((x) => x.id === it.id);
                    return (
                      <div className="pg-line" onClick={toggle}>
                        <span className="pq">{ln ? ln.qty : '1@'}</span>
                        <div style={{ minWidth: 0 }}>
                          <div className="pt">{it.title ? ln?.title : <i>Untitled item</i>}</div>
                          {ln && ln.bullets.length > 0 && <ul className="pb">{ln.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>}
                        </div>
                        <span className="pu">{qtyN(it.qty) > 1 && ln?.unit ? `${qtyN(it.qty)} × ${money(ln.unit)}` : ''}</span>
                      </div>
                    );
                  })()}
                  {isOpen && (
                    <div className="pg-item-body">
                      <div className="pg-fields" style={{ gridTemplateColumns: 'minmax(0,1fr) 90px 130px' }}>
                        <div><label htmlFor={`it-${it.id}`}>Item</label><input id={`it-${it.id}`} className="fi" placeholder="e.g. Floating shelves" value={it.title} onChange={(e) => setItem(it.id, (x) => ({ ...x, title: e.target.value }))} onBlur={() => setItem(it.id, (x) => ({ ...x, title: titleCase(x.title) }))} /></div>
                        <div><label htmlFor={`q-${it.id}`}>Qty</label><input id={`q-${it.id}`} className="fi" placeholder="1" title="A number multiplies the unit price; words like lot or set count as one" value={it.qty} onChange={(e) => setItem(it.id, (x) => ({ ...x, qty: e.target.value }))} /></div>
                        <div><label htmlFor={`p-${it.id}`}>Unit price</label><input id={`p-${it.id}`} className="fi" inputMode="decimal" placeholder="$" value={it.price} onChange={(e) => setItem(it.id, (x) => ({ ...x, price: e.target.value }))} /></div>
                      </div>
                      <div className="pg-dims">
                        <div className="pg-dims-ons">
                          <label className="pg-dims-on"><input type="checkbox" checked={!!(it.flags || {}).dims} onChange={(e) => setItem(it.id, (x) => ({ ...x, flags: { ...(x.flags || {}), dims: e.target.checked } }))} /> Dimensions</label>
                          <label className="pg-dims-on"><input type="checkbox" checked={!!(it.flags || {}).finish} onChange={(e) => setItem(it.id, (x) => ({ ...x, flags: { ...(x.flags || {}), finish: e.target.checked } }))} /> Finish</label>
                          {ITEM_CHECKS.map((c) => (
                            <label key={c.key} className="pg-dims-on"><input type="checkbox" checked={!!(it.flags || {})[c.key]} onChange={(e) => setItem(it.id, (x) => ({ ...x, flags: { ...(x.flags || {}), [c.key]: e.target.checked, ...(c.not && e.target.checked ? { [c.not]: false } : {}) } }))} /> {c.label}</label>
                          ))}
                        </div>
                        {(it.flags || {}).dims && (
                          <div className="pg-dims-row">
                            {[['dimL', 'Length'], ['dimW', 'Width'], ['dimH', 'Height']].map(([k2, lab]) => (
                              <div key={k2}><label htmlFor={`${k2}-${it.id}`}>{lab}</label>
                                <input id={`${k2}-${it.id}`} className="fi" inputMode="decimal" placeholder='in.' value={(it.flags || {})[k2] || ''}
                                  onChange={(e) => setItem(it.id, (x) => ({ ...x, flags: { ...(x.flags || {}), [k2]: e.target.value } }))} /></div>
                            ))}
                            <span className="sub pg-dims-prev">{dimsTag(it) || 'Numbers are read as inches'}</span>
                          </div>
                        )}
                        {(it.flags || {}).finish && (
                          <div className="pg-fin">
                            <label htmlFor={`fin-${it.id}`}>Finish</label>
                            <select id={`fin-${it.id}`} className="fi" value={(it.flags || {}).finishName || ''}
                              onChange={(e) => setItem(it.id, (x) => ({ ...x, flags: { ...(x.flags || {}), finishName: e.target.value } }))}>
                              <option value="">Choose a finish…</option>
                              {Object.entries(FINISHES).map(([g, list]) => <optgroup key={g} label={g}>{list.map((x) => <option key={x} value={x}>{x}</option>)}</optgroup>)}
                              <optgroup label="Other"><option value={CUSTOM_FINISH}>Custom finish…</option></optgroup>
                            </select>
                            {(it.flags || {}).finishName === CUSTOM_FINISH && (
                              <textarea className="fi" rows={2} autoFocus placeholder="Spec as known now, e.g. Powder coat RAL 9005, matte, 2-coat" value={(it.flags || {}).finishCustom || ''}
                                onChange={(e) => setItem(it.id, (x) => ({ ...x, flags: { ...(x.flags || {}), finishCustom: e.target.value } }))} />
                            )}
                          </div>
                        )}
                      </div>
                      <div>
                        <label className="pg-lbl" htmlFor={`bl-${it.id}`}>Additional notes</label>
                        <textarea id={`bl-${it.id}`} className="fi" rows={Math.max(3, (it.bullets || '').split('\n').length + 1)} placeholder={'Baltic birch, hardwood edgebanding\nWelded and ground smooth'} value={it.bullets || ''} onChange={(e) => setItem(it.id, (x) => ({ ...x, bullets: e.target.value }))} onBlur={() => setItem(it.id, (x) => ({ ...x, bullets: titleLines(x.bullets) }))} />
                      </div>
                      <div className="pg-row" style={{ gap: 6 }}>
                        {n > 0 && <button type="button" className="btn tight" onClick={() => moveItem(it.id, -1)}>Move up</button>}
                        {n < d.items.length - 1 && <button type="button" className="btn tight" onClick={() => moveItem(it.id, 1)}>Move down</button>}
                        <button type="button" className="btn tight" onClick={toggle}>Done</button>
                        <button type="button" className="btn tight ct-del" style={{ marginLeft: 'auto' }} onClick={() => removeItem(it.id)}>Remove item</button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            <div><button type="button" className="gadd" onClick={addItem}>+ Add item</button></div>
          </section>


          <section className="pg-box" aria-label="Payments and terms">
            <h2 style={{ fontSize: 16 }}>Payments and terms</h2>
            <div className="pg-fields" style={{ gridTemplateColumns: '120px minmax(0,1fr) minmax(0,1.4fr)' }}>
              <div><label htmlFor="g-dep">Deposit %</label><input id="g-dep" className="fi" type="number" min="0" max="100" value={d.depositPct} onChange={(e) => set({ depositPct: e.target.value })} /></div>
              <div><label htmlFor="g-tl" title={deadlineOn(d) ? 'Not shown to the client while the deadline is on; used to work out the sign-and-deposit-by date' : ''}>{deadlineOn(d) ? 'Our lead time · internal' : 'Timeline after signing'}</label>
                <select id="g-tl" className="fi" value={d.timeline || ''} onChange={(e) => set({ timeline: e.target.value })}>
                  <option value="">Choose…</option>
                  {[...new Set([...TIMELINES, ...(d.timeline && !TIMELINES.includes(d.timeline) ? [d.timeline] : [])])].map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div><label>Sales tax</label>
                <div className="pg-row" style={{ gap: 6 }}>
                  <button type="button" className={`gopt${!d.taxExempt ? ' on' : ''}`} onClick={() => set({ taxExempt: false })}>NYC 8.875%</button>
                  <button type="button" className={`gopt${d.taxExempt ? ' on' : ''}`} onClick={() => {
                    if (d.cert?.acceptedAt && !checkCert(d.cert, billToOf(d)).some((c) => c.block)) set({ taxExempt: true });
                    else setMsg({ kind: 'err', text: 'Exempt needs an accepted tax certificate from whoever is billed. Upload it below.' });
                  }}>Exempt · certificate</button>
                </div>
              </div>
            </div>
            <div className="pg-cert">
            <CertBox refId={refId} cert={d.cert} billTo={billToOf(d)} onFile={lead.st120} locked={locked} dropbox={dropbox}
              onChange={(patch) => { set(patch); if (patch.taxExempt) setMsg({ kind: 'ok', text: 'Certificate accepted. Tax is off and the deposit is recalculated.' }); }} />
            {locked && !d.cert?.acceptedAt && <span className="sub" style={{ fontSize: 12.5 }}>Signed. To take the tax off now: Undo signature, add the certificate, and send V2.</span>}
            </div>
            <div className="pg-ms" aria-label="Project milestones">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                <span className="pg-lbl" style={{ margin: 0 }}>Project milestones</span>
                <span className="sub" style={{ fontSize: 12 }}>{deadlineOn(d) ? `Delivery by ${fmtDate(d.deadline)} (deadline)` : d.timeline ? `Estimated ${d.timeline} from signing` : 'Pick a timeline'} · follows the job questions</span>
              </div>
              <div className="pg-msrow">
                {v.milestones.map((m, i) => (
                  <div key={i} className="pg-msi">
                    <span className={`l${m.who === 'a' ? ' arc' : ''}`}>{m.label}</span>
                    <span className={`d ${m.who}`} />
                    <span className="s">{m.sub}</span>
                    {m.pay && <span className="pay"><b>{m.pay.pct}%</b> {m.pay.key === 'A' ? 'deposit' : 'balance'}</span>}
                  </div>
                ))}
              </div>
              <div className="pg-msleg"><span><i className="c" />Client approval</span><span><i className="a" />ARCANA milestone</span></div>
            </div>
            <div>
              <label className="pg-lbl" htmlFor="g-msg">Note in the email to the client (optional)</label>
              <textarea id="g-msg" className="fi" rows={3} placeholder="Thanks for the chance to quote… Your proposal is ready to review." value={d.message} onChange={(e) => set({ message: e.target.value })} />
            </div>
          </section>

          <section className="pg-box pg-total" aria-label="Total">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
              <div className="meta">Total</div>
              <a href={`/leads/${refId}/proposal/preview`} target="_blank" rel="noreferrer" style={{ fontSize: 13 }}>Preview client page ↗</a>
            </div>
            <div className="tot">
              <span>Subtotal{v.lines.length ? ` · ${v.lines.length} item${v.lines.length === 1 ? '' : 's'}` : ''}</span><span>{money(v.subtotal)}</span>
              <span>{d.taxExempt ? 'Tax (exempt)' : 'NYC sales tax'}</span><span>{money(v.tax)}</span>
              <b>Contract total</b><b>{money(v.total)}</b>
              {v.payments.map((p) => <Fragment key={p.key}><span className="sub" style={{ fontSize: 13 }}>{p.label}</span><span className="sub" style={{ fontSize: 13 }}>{money(p.amount)}</span></Fragment>)}
            </div>
          </section>
        </main>

        <aside className="pg-side">
          <div className="pg-colh">Internal notes <span>· never shown to the client</span></div>

          <section className="pg-box pg-qbox" aria-label="Job questions">
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
              <h2 style={{ fontSize: 15 }}>Job questions</h2>
            </div>
            <QuestionGrid k={k} onChange={(next) => set({ checks: next })} />
          </section>

          <section className="pg-box pg-hours" aria-label="Hours estimate">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
              <h2 style={{ fontSize: 15 }}>Hours estimate</h2>
              <span className="sub" style={{ fontSize: 13 }}>{totalHrs ? `${totalHrs} hrs total` : 'Shop only'}</span>
            </div>
            {(d.hours || []).map((h) => (
              <div key={h.id} className="pg-hrow">
                <input className="fi tight" aria-label="Task" placeholder="Task" list="pg-tasks" value={h.label} onChange={(e) => setHours(h.id, { label: e.target.value })} />
                <input className="fi tight" aria-label="Hours" inputMode="decimal" placeholder="hrs" value={h.hrs} onChange={(e) => setHours(h.id, { hrs: e.target.value })} />
                <button type="button" className="gx" aria-label="Remove" onClick={() => set({ hours: d.hours.filter((x) => x.id !== h.id) })}>×</button>
              </div>
            ))}
            <datalist id="pg-tasks">{['Design / drawings', 'Programming / CAM', 'Fabrication', 'Welding', 'Finishing', 'Assembly', 'Install', 'Site measure', 'Project management'].map((t) => <option key={t} value={t} />)}</datalist>
            <div><button type="button" className="gadd" onClick={() => set({ hours: [...(d.hours || []), { id: d.hoursNext || 1, label: '', hrs: '' }], hoursNext: (d.hoursNext || 1) + 1 })}>+ Task</button></div>
            <textarea className="fi" rows={3} aria-label="Internal notes" placeholder="Internal notes: materials to order, who's on it, risks…" value={d.internalNotes || ''} onChange={(e) => set({ internalNotes: e.target.value })} />
          </section>

          <section className="pg-box">
            <div className="meta">Deposit payment (QuickBooks)</div>
            <input className="fi" type="url" placeholder="Optional: your own QuickBooks payment link" value={d.depositLink || ''} onChange={(e) => set({ depositLink: e.target.value })} />
            <span className="sub" style={{ fontSize: 13 }}>{d.depositLink && !/^https:\/\//.test(d.depositLink.trim()) ? 'The link should start with https://' : `Leave this empty and the ${money(v.payments[0].amount)} deposit invoice is created in QuickBooks when the client signs (once QuickBooks is connected in Settings), with the signed PDF attached and its pay link emailed to them. Paste a link only to use an invoice you made yourself.`}</span>
          </section>

          <section className="pg-box">
            {!locked && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                  <div className="meta">Submit</div>
                  <span className="sub" style={{ fontSize: 13 }}>{v.missing.length ? `${v.missing.length} open item${v.missing.length === 1 ? '' : 's'}` : !d.preparedBy ? 'Choose who prepared it' : approvedNow ? 'Approved · ready to send' : `Needs ${other}'s approval`}</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 8 }}>
                  <button type="button" className="btn" style={{ justifyContent: 'center' }} disabled={save === 'saving'} onClick={saveNow}>{save === 'saving' ? 'Saving…' : justSaved ? 'Saved ✓' : 'Save'}</button>
                  <button type="button" className="btn solid" style={{ justifyContent: 'center' }} onClick={() => { setMsg(null); setSubmitOpen(true); }}>Submit</button>
                </div>
              </>
            )}
            {submitOpen && !locked && createPortal(
              <div className="ic-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) setSubmitOpen(false); }}>
                <div className="ic-box sb-box" role="dialog" aria-modal="true" aria-label="Before it can be sent">
                  <div className="ic-head">
                    <b>Before it can be sent</b>
                    <button type="button" className="ic-x" aria-label="Close" onClick={() => setSubmitOpen(false)}>×</button>
                  </div>
                  <div className="sb-step">
                    <div className="sb-n">{ready ? '✓' : '1'}</div>
                    <div className="sb-body">
                      <div className="sb-t">{ready ? 'Nothing open' : `${v.missing.length} open item${v.missing.length === 1 ? '' : 's'}`}</div>
                      {v.missing.map((m) => <div key={m} style={{ fontSize: 14, display: 'flex', gap: 8, alignItems: 'center' }}><span aria-hidden="true" className="dot" />{m}</div>)}
                      {!ready && <span className="sub" style={{ fontSize: 12 }}>Close this, answer them in the builder, then Submit again.</span>}
                    </div>
                  </div>
                  <div className={`sb-step${ready ? '' : ' off'}`}>
                    <div className="sb-n">{approvedNow ? '✓' : '2'}</div>
                    <div className="sb-body">
                      <div className="sb-t">{d.preparedBy ? `${other} approves` : 'Prepared by'}</div>
                      {!d.preparedBy ? <span style={{ fontSize: 14 }}>Choose who prepared it at the top of the builder.</span>
                        : !ready ? <span className="sub" style={{ fontSize: 13 }}>After the open items.</span>
                        : <div className={`pg-approve${approvedNow ? ' ok' : ''}`} style={{ margin: 0 }}>
                            {approvedNow ? <>✓ Approved by {status.approvedBy} · {when(status.approvedAt)}</>
                              : canApprove ? <>
                                  <span>{changedSince ? `Changed since ${status.approvedBy} approved. ` : ''}{d.preparedBy} prepared this. Check it, then approve.</span>
                                  <button type="button" className="btn tight solid" disabled={busy} onClick={approve}>Approve as {me}</button>
                                </>
                              : <span>{changedSince ? `Changed since ${status.approvedBy} approved, so it needs approving again. ` : ''}Waiting for {other}. {other} opens this proposal, presses Submit and approves.</span>}
                          </div>}
                    </div>
                  </div>
                  <div className={`sb-step${ready && approvedNow ? '' : ' off'}`}>
                    <div className="sb-n">3</div>
                    <div className="sb-body">
                      <div className="sb-t">Send</div>
                      <div className="pg-send" style={{ margin: 0 }}>
                        <div className="sub" style={{ fontSize: 12.5 }}>
                          {sender?.account
                            ? <>Sends from <b style={{ fontWeight: 500, color: 'var(--ink, #231F20)' }}>{sender.account}</b>{sender.personal ? '' : <> (the shared account). <a href="/settings">Connect your own Gmail</a> to send as you.</>}</>
                            : <>Gmail isn't connected, so you'll get a link to send yourself.</>}
                        </div>
                        <label className="pg-lbl" htmlFor="g-to">Send to</label>
                        <input id="g-to" className="fi" type="email" list="g-known" value={sendTo} onChange={(e) => setSendTo(e.target.value)} placeholder="client@email.com" autoComplete="off" />
                        {lead.clientEmail && lead.email && lead.clientEmail.toLowerCase() !== lead.email.toLowerCase() && (
                          <span className="sub" style={{ fontSize: 12 }}>From the client record. The inquiry had {lead.email}; sending updates it.</span>
                        )}
                        <label className="pg-lbl" htmlFor="g-cc">CC <span className="sub" style={{ textTransform: 'none', letterSpacing: 0 }}>(optional, separate with commas)</span></label>
                        <input id="g-cc" className="fi" list="g-known" value={sendCc} onChange={(e) => setSendCc(e.target.value)} placeholder="pm@company.com, owner@company.com" autoComplete="off" />
                        <datalist id="g-known">{(lead.knownEmails || []).map((k) => <option key={k.email} value={k.email}>{k.name}</option>)}</datalist>
                        <span className="sub" style={{ fontSize: 12 }}>CC'd people also get the deposit invoice and any payment details.</span>
                      </div>
                    </div>
                  </div>
                  {msg && <div className={`msg ${msg.kind}`} style={{ margin: 0 }} role="status">{msg.text}</div>}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 8 }}>
                    <button type="button" className="btn" style={{ justifyContent: 'center' }} onClick={() => setSubmitOpen(false)}>Cancel</button>
                    <button type="button" className={`btn ${ready && approvedNow && sendTo.trim() && !busy ? 'solid' : 'off'}`} disabled={!ready || !approvedNow || !sendTo.trim() || busy} onClick={send} style={{ justifyContent: 'center' }}>
                      {busy ? 'Sending…' : `Send ${status.version ? `V${status.version + 1} ` : ''}to ${sendTo.trim() || 'the client'}${sendCc.trim() ? ' + cc' : ''}`}
                    </button>
                  </div>
                </div>
              </div>,
              document.body,
            )}
            <span className="saveflag">{locked ? `Signed · only the deposit link can change · ${saveText.toLowerCase()}` : saveText}</span>
            {locked && <UndoSign refId={refId} />}
            {locked && !d.depositLink && (
              <button type="button" className="btn solid full" style={{ justifyContent: 'center' }} disabled={busy}
                onClick={async () => {
                  setBusy(true); setMsg(null);
                  const r = await fetch('/api/proposals', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: refId, op: 'deposit' }) }).catch(() => null);
                  const j = r ? await r.json().catch(() => ({})) : {};
                  setBusy(false);
                  if (!j.ok) { setMsg({ kind: 'err', text: j.error || 'It did not go through. Try again.' }); return; }
                  setD((x) => ({ ...x, depositLink: j.link }));
                  setMsg({ kind: j.warning ? 'err' : 'ok', text: j.warning || 'Deposit invoice created in QuickBooks and emailed to the client with the signed PDF.' });
                }}>
                {busy ? 'Creating…' : 'Create deposit invoice in QuickBooks'}
              </button>
            )}
            {msg && <div className={`msg ${msg.kind}`} style={{ marginTop: 0 }}>{msg.text}</div>}
            {status.version > 0 && (
              <div className="sub" style={{ fontSize: 13, lineHeight: 1.6 }}>
                V{status.version} sent {when(status.sentAt)}{status.sentTo ? ` to ${status.sentTo}` : ''}
                {status.viewedAt ? ` · opened ${when(status.viewedAt)}` : ' · not opened yet'}
                <br />Client link: <a href={clientLink} target="_blank" rel="noreferrer" style={{ overflowWrap: 'anywhere' }}>{clientLink}</a>
              </div>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}

// Signed by mistake: two presses and a reason. Voids the unpaid deposit invoice and reopens the proposal.
function UndoSign({ refId }) {
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!open) return <button type="button" className="btn tight" onClick={() => setOpen(true)}>Undo signature…</button>;
  return (
    <div className="stack" style={{ gap: 8, border: '1px solid #C8423B', padding: 12, borderRadius: 4 }}>
      <div style={{ fontSize: 13 }}>This voids the unpaid QuickBooks deposit invoice, removes the project number this signature created, moves the card back to Proposal sent, and reopens the proposal so you can edit and send it again as the next version. The client is not emailed.</div>
      <input className="fi" value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Why? e.g. signed by mistake while testing" />
      {err && <div className="msg err" style={{ margin: 0 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="btn tight" style={{ background: '#C8423B', color: '#fff', borderColor: '#C8423B' }} disabled={busy || !why.trim()}
          onClick={async () => {
            setBusy(true); setErr('');
            const r = await fetch('/api/proposals', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: refId, op: 'unsign', reason: why }) }).catch(() => null);
            const j = r ? await r.json().catch(() => ({})) : {};
            setBusy(false);
            if (!j.ok) { setErr(j.error || 'It did not go through. Try again.'); return; }
            window.location.reload();
          }}>{busy ? 'Undoing…' : 'Undo the signature'}</button>
        <button type="button" className="btn tight" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
      </div>
    </div>
  );
}
