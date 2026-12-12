'use client';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { CHECKS, CUSTOM_FINISH, FINISHES, ITEM_CHECKS, SECTIONS, dimsLine, approvalKey, derive, money, normalizeChecks, titleCase, titleLines } from '../../../../lib/proposalModel.js';
import IntakePane from './IntakePane.js';

// Timeline choices for Payments and terms (shown on the client's proposal as "Estimated … from signing").
const TIMELINES = ['3 to 4 weeks', '4 to 6 weeks', '6 to 8 weeks', '8+ weeks'];
const when = (d) => (d ? new Date(d).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

// The Proposal Generator: items (a title, qty, price and bullet lines), the job questions and payment terms.
// Left: the files. Middle: the proposal. Right: totals, job questions, deposit link and Send. Changes save on their own.
export default function Generator({ refId, lead, files = [], filesNote = '', initial, status: initialStatus, preview, me, partners = ['Dustin', 'Jack'] }) {
  const [d, setD] = useState(() => ({ ...initial, checks: normalizeChecks(initial.checks || {}) }));
  const [status, setStatus] = useState(initialStatus);
  const [save, setSave] = useState('saved'); // saved | dirty | saving | error
  const [msg, setMsg] = useState(null); // { kind: ok|err, text, link }
  const [confirmSend, setConfirmSend] = useState(false);
  const [busy, setBusy] = useState(false);
  const first = useRef(true);
  const locked = status.status === 'signed';

  const v = useMemo(() => derive(d), [d]);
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

  async function post(op) {
    setSave('saving');
    const res = await fetch('/api/proposals', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: refId, op, data: d }) });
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
    if (!confirmSend) { setConfirmSend(true); return; }
    setBusy(true); setConfirmSend(false); setMsg(null);
    try {
      const j = await post('send');
      setStatus((s) => ({ ...s, status: 'sent', version: j.version, sentAt: new Date().toISOString(), sentTo: j.to }));
      setMsg({ kind: 'ok', text: j.emailed ? `Proposal V${j.version} emailed to ${j.to}. The card moved to Proposal sent.` : `Proposal V${j.version} is ready. ${j.reason} Copy the link below and send it yourself.`, link: j.link });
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
  const showHw = k.hardware === 'ARCANA supplies' || k.hardware === 'Client supplies';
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
  const saveText = { saved: 'All changes saved', dirty: 'Saving…', saving: 'Saving…', error: 'Not saved' }[save];
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);
  const clientLink = `${origin}/p/${status.token}`;

  return (
    <>
      <header className="pg-head pad">
        <div className="t">
          <div className="sub" style={{ fontSize: 12 }}><a href={`/leads?sel=${refId}`}>{refId}</a> · {lead.company || lead.name} · {lead.stage} · Proposal generator</div>
          <h1 style={{ fontSize: 20 }}>What are we making?</h1>
        </div>
      </header>

      {preview && <div className="pad"><div className="msg err">Preview site: this uses the live database. Sending here creates the client link but doesn't email anyone or move the card.</div></div>}
      {locked && <div className="pad"><div className="msg ok">Signed by {status.signedName} on {when(status.signedAt)}. This proposal can no longer change.</div></div>}

      <div className="pg-grid pad">
        <IntakePane refId={refId} lead={lead} files={files} filesNote={filesNote} />
        <main className="pg-main" style={locked ? { pointerEvents: 'none', opacity: 0.6 } : undefined}>
          <section className="pg-box" aria-label="Proposal heading">
            <div className="pg-fields" style={{ gridTemplateColumns: 'minmax(0,2fr) minmax(0,1.4fr) minmax(0,1.6fr)' }}>
              <div><label htmlFor="g-title">Proposal title</label><input id="g-title" className="fi" value={d.title} onChange={(e) => set({ title: e.target.value })} /></div>
              <div><label htmlFor="g-for">Prepared for</label><input id="g-for" className="fi" value={d.preparedFor} onChange={(e) => set({ preparedFor: e.target.value })} /></div>
              <div><label htmlFor="g-addr">Site address</label><input id="g-addr" className="fi" value={d.address} onChange={(e) => set({ address: e.target.value })} /></div>
            </div>
            <div className="pg-prep">
              <span className="pg-lbl" style={{ margin: 0 }}>Prepared by</span>
              {partners.map((n) => <button key={n} type="button" className={`gopt${d.preparedBy === n ? ' on' : ''}`} onClick={() => set({ preparedBy: d.preparedBy === n ? '' : n })}>{n}</button>)}
              {d.preparedBy && <span className="sub" style={{ fontSize: 12 }}>{other} approves before it can be sent</span>}
            </div>
          </section>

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
                    <span className="t">{it.title ? titleCase(it.title) : <i>Untitled</i>}</span>
                    <span className="q">{it.qty ? `× ${it.qty}` : ''}</span>
                    <span className="p">{it.price ? money(Number(String(it.price).replace(/[^\d.]/g, '')) || 0) : '—'}</span>
                  </button>
                  {isOpen && (
                    <div className="pg-item-body">
                      <div className="pg-fields" style={{ gridTemplateColumns: 'minmax(0,1fr) 90px 130px' }}>
                        <div><label htmlFor={`it-${it.id}`}>Item</label><input id={`it-${it.id}`} className="fi" placeholder="e.g. Floating shelves" value={it.title} onChange={(e) => setItem(it.id, (x) => ({ ...x, title: e.target.value }))} onBlur={() => setItem(it.id, (x) => ({ ...x, title: titleCase(x.title) }))} /></div>
                        <div><label htmlFor={`q-${it.id}`}>Qty</label><input id={`q-${it.id}`} className="fi" placeholder="1 or lot" value={it.qty} onChange={(e) => setItem(it.id, (x) => ({ ...x, qty: e.target.value }))} /></div>
                        <div><label htmlFor={`p-${it.id}`}>Price</label><input id={`p-${it.id}`} className="fi" inputMode="decimal" placeholder="$" value={it.price} onChange={(e) => setItem(it.id, (x) => ({ ...x, price: e.target.value }))} /></div>
                      </div>
                      <div className="pg-dims">
                        <div className="pg-dims-ons">
                          <label className="pg-dims-on"><input type="checkbox" checked={!!(it.flags || {}).dims} onChange={(e) => setItem(it.id, (x) => ({ ...x, flags: { ...(x.flags || {}), dims: e.target.checked } }))} /> Dimensions</label>
                          <label className="pg-dims-on"><input type="checkbox" checked={!!(it.flags || {}).finish} onChange={(e) => setItem(it.id, (x) => ({ ...x, flags: { ...(x.flags || {}), finish: e.target.checked } }))} /> Finish</label>
                        </div>
                        {(it.flags || {}).dims && (
                          <div className="pg-dims-row">
                            {[['dimL', 'Length'], ['dimW', 'Width'], ['dimH', 'Height']].map(([k2, lab]) => (
                              <div key={k2}><label htmlFor={`${k2}-${it.id}`}>{lab}</label>
                                <input id={`${k2}-${it.id}`} className="fi" inputMode="decimal" placeholder='in.' value={(it.flags || {})[k2] || ''}
                                  onChange={(e) => setItem(it.id, (x) => ({ ...x, flags: { ...(x.flags || {}), [k2]: e.target.value } }))} /></div>
                            ))}
                            <span className="sub pg-dims-prev">{dimsLine(it) || 'Numbers are read as inches'}</span>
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
                      <div className="pg-ichecks" role="group" aria-label="Include on this item">
                        <span className="pg-lbl" style={{ margin: 0 }}>Include on this item</span>
                        {ITEM_CHECKS.map((c) => {
                          const f = it.flags || {};
                          const flip = (val) => setItem(it.id, (x) => ({ ...x, flags: { ...(x.flags || {}), [c.key]: val } }));
                          return (
                            <div key={c.key} className="pg-icheck">
                              <label><input type="checkbox" checked={!!f[c.key]} onChange={(e) => flip(e.target.checked)} /> {c.label}</label>
                            </div>
                          );
                        })}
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
              <div><label htmlFor="g-tl">Timeline after signing</label>
                <select id="g-tl" className="fi" value={d.timeline || ''} onChange={(e) => set({ timeline: e.target.value })}>
                  <option value="">Choose…</option>
                  {[...new Set([...TIMELINES, ...(d.timeline && !TIMELINES.includes(d.timeline) ? [d.timeline] : [])])].map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div><label>Sales tax</label>
                <div className="pg-row" style={{ gap: 6 }}>
                  <button type="button" className={`gopt${!d.taxExempt ? ' on' : ''}`} onClick={() => set({ taxExempt: false })}>NYC 8.875%</button>
                  <button type="button" className={`gopt${d.taxExempt ? ' on' : ''}`} onClick={() => set({ taxExempt: true })}>Exempt · ST-120</button>
                </div>
              </div>
            </div>
            <div className="pg-ms" aria-label="Project milestones">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                <span className="pg-lbl" style={{ margin: 0 }}>Project milestones</span>
                <span className="sub" style={{ fontSize: 12 }}>{d.timeline ? `Estimated ${d.timeline} from signing` : 'Pick a timeline'} · follows the job questions</span>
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
              <span className="pg-lbl">Exclusions and assumptions</span>
              <div className="stack" style={{ gap: 6 }}>
                {d.exclusions.map((x, i) => (
                  <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 44px', gap: 8 }}>
                    <input className="fi" value={x} onChange={(e) => set({ exclusions: d.exclusions.map((y, j) => (j === i ? e.target.value : y)) })} />
                    <button type="button" className="gx" aria-label="Remove" onClick={() => set({ exclusions: d.exclusions.filter((_, j) => j !== i) })}>×</button>
                  </div>
                ))}
                <div><button type="button" className="gadd" onClick={() => set({ exclusions: [...d.exclusions, ''] })}>+ Exclusion</button></div>
              </div>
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

          <section className="pg-box pg-qbox" aria-label="Job questions">
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
              <h2 style={{ fontSize: 16 }}>Job questions</h2>
              <span className="sub" style={{ fontSize: 12 }}>Whole job · ones that don't apply stay hidden</span>
            </div>
            <div className="pg-qcols">
            {SECTIONS.map(([key, title, note]) => {
              const rows = CHECKS.filter((c) => c.sec === key && (!c.show || c.show(k)));
              if (!rows.length) return null;
              return (
                <div key={key} className="pg-qsec">
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, paddingBottom: 8 }}>
                    <h3 className="sec-h">{title}</h3><span className="sub">{note}</span>
                  </div>
                  {rows.map((c) => (
                    <div key={c.key} className={`qrow${c.parent ? ' qsub' : ''}`}>
                      <span style={{ fontSize: 14, fontWeight: 400 }}>{c.parent && <span className="qfrom">{k[c.parent]} → </span>}{c.label}</span>
                      <div className="pg-row" style={{ gap: 6 }}>
                        {c.opts.map((o) => <button key={o[0]} type="button" className={`gopt${k[c.key] === o[0] ? ' on' : ''}`} onClick={() => setCheck(c.key, o[0])}>{o[0]}</button>)}
                      </div>
                      {c.key === 'samples' && k.samples === 'Standard finish' && (
                        <select className="fi tight pg-stdfin" aria-label="ARCANA standard finish" value={k.stdFinish || ''} onChange={(e) => set({ checks: { ...k, stdFinish: e.target.value } })}>
                          <option value="">Choose the standard finish…</option>
                          {Object.entries(FINISHES).map(([group, list]) => <optgroup key={group} label={group}>{list.map((f) => <option key={f} value={f}>{f}</option>)}</optgroup>)}
                        </select>
                      )}
                    </div>
                  ))}
                </div>
              );
            })}
            </div>
            {showHw && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '10px 0', borderTop: '1px solid var(--line)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 14, fontWeight: 400 }}>Hardware links</span>
                  <span className="sub">{k.hardware === 'Client supplies' ? 'Client buys these · we build to them' : 'ARCANA orders these'}</span>
                </div>
                {d.hw.map((h) => (
                  <div key={h.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.4fr) 72px 44px', gap: 8, alignItems: 'center' }}>
                    <input className="fi" aria-label="Hardware item" placeholder="e.g. drawer slides" value={h.label} onChange={(e) => setHw(h.id, { label: e.target.value })} />
                    <input className="fi" type="url" aria-label="Link" placeholder="Paste link" value={h.url} onChange={(e) => setHw(h.id, { url: e.target.value })} />
                    <input className="fi" type="number" min="1" aria-label="Quantity" value={h.qty} onChange={(e) => setHw(h.id, { qty: e.target.value })} />
                    <button type="button" className="gx" aria-label="Remove line" onClick={() => set({ hw: d.hw.filter((x) => x.id !== h.id) })}>×</button>
                  </div>
                ))}
                <div><button type="button" className="gadd" onClick={() => set({ hw: [...d.hw, { id: d.hwNext, label: '', url: '', qty: '1' }], hwNext: d.hwNext + 1 })}>+ Link</button></div>
              </div>
            )}
          </section>

          <section className="pg-box">
            <div className="meta">Deposit payment (QuickBooks)</div>
            <input className="fi" type="url" placeholder="Paste the QuickBooks invoice payment link" value={d.depositLink || ''} onChange={(e) => set({ depositLink: e.target.value })} />
            <span className="sub" style={{ fontSize: 13 }}>{d.depositLink && !/^https:\/\//.test(d.depositLink.trim()) ? 'The link should start with https://' : `In QuickBooks, make invoice ${refId.replace(/^INQ-/, '')}-A for the deposit (${money(v.payments[0].amount)}), attach the proposal PDF, and paste its payment link here. The balance invoice is ${refId.replace(/^INQ-/, '')}-B. The client gets a Pay deposit button after signing.`}</span>
          </section>

          <section className="pg-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
              <div className="meta">Before it can be sent</div>
              <span className="sub" style={{ fontSize: 13 }}>{v.missing.length ? `${v.missing.length} open` : approvedNow ? 'All set' : 'Needs approval'}</span>
            </div>
            {v.missing.slice(0, 8).map((m) => <div key={m} style={{ fontSize: 14, display: 'flex', gap: 8, alignItems: 'center' }}><span aria-hidden="true" className="dot" />{m}</div>)}
            {v.missing.length > 8 && <div className="sub">and {v.missing.length - 8} more</div>}
            {!locked && ready && d.preparedBy && (
              <div className={`pg-approve${approvedNow ? ' ok' : ''}`}>
                {approvedNow ? <>✓ Approved by {status.approvedBy} · {when(status.approvedAt)}</>
                  : canApprove ? <>
                      <span>{changedSince ? `Changed since ${status.approvedBy} approved. ` : ''}{d.preparedBy} prepared this. Check it, then approve.</span>
                      <button type="button" className="btn tight solid" disabled={busy} onClick={approve}>Approve as {me}</button>
                    </>
                  : <span>{changedSince ? `Changed since ${status.approvedBy} approved, so it needs approving again. ` : ''}Waiting for {other} to approve. {other} opens this page and presses Approve.</span>}
              </div>
            )}
            {!locked && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 8 }}>
                  <button type="button" className="btn" style={{ justifyContent: 'center' }} disabled={save === 'saving'} onClick={saveNow}>{save === 'saving' ? 'Saving…' : justSaved ? 'Saved ✓' : 'Save'}</button>
                  <button type="button" className={`btn ${ready && approvedNow && !busy ? 'solid' : 'off'}`} disabled={!ready || !approvedNow || busy} onClick={send} style={{ justifyContent: 'center' }}
                    title={!ready ? 'Answer the open items first' : !approvedNow ? `Needs ${other}'s approval` : ''}>
                    {busy ? 'Sending…' : confirmSend ? `Press again to send to ${lead.email || 'the client'}` : status.version ? `Send V${status.version + 1}` : 'Send'}
                  </button>
                </div>
                {(!ready || !approvedNow) && <span className="sub" style={{ fontSize: 12 }}>{!ready ? 'Send unlocks once the open items above are answered' : `Send unlocks once ${other} approves`}.</span>}
                {confirmSend && <button type="button" className="btn full" style={{ justifyContent: 'center' }} onClick={() => setConfirmSend(false)}>Cancel</button>}
              </>
            )}
            <span className="saveflag">{locked ? `Signed · only the deposit link can change · ${saveText.toLowerCase()}` : saveText}</span>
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
