'use client';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { CHECKS, COLORS, SECTIONS, derive, money, treeFor } from '../../../../lib/proposalModel.js';

const leaf = (p) => p.path[p.path.length - 1];
const when = (d) => (d ? new Date(d).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

// The Proposal Generator: items → materials → finishes, the job questions, prices and payment terms.
// The right column shows how it reads on the client's proposal. Changes save on their own.
export default function Generator({ refId, lead, initial, status: initialStatus, preview }) {
  const [d, setD] = useState(initial);
  const [status, setStatus] = useState(initialStatus);
  const [picker, setPicker] = useState(null); // { itemId, cat, path }
  const [sel, setSel] = useState(null); // { itemId, part } (part -1 = the item itself)
  const [save, setSave] = useState('saved'); // saved | dirty | saving | error
  const [msg, setMsg] = useState(null); // { kind: ok|err, text, link }
  const [confirmSend, setConfirmSend] = useState(false);
  const [busy, setBusy] = useState(false);
  const first = useRef(true);
  const locked = status.status === 'signed';

  const v = useMemo(() => derive(d), [d]);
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
  const addItem = (kind) => {
    const id = d.nextId;
    setD((x) => ({ ...x, nextId: id + 1, items: [...x.items, { id, kind, title: kind, area: '', qty: '1', size: '', price: '', note: '', parts: [] }] }));
    setSel(null);
    setPicker({ itemId: id, cat: 'material', path: [] });
  };
  const addPart = (itemId, cat, path) => {
    const it = d.items.find((x) => x.id === itemId);
    setItem(itemId, (x) => ({ ...x, parts: [...x.parts, { cat, path, note: '' }] }));
    setPicker(null);
    setSel({ itemId, part: it ? it.parts.length : 0 });
  };
  const sItem = sel ? d.items.find((x) => x.id === sel.itemId) : null;
  const sPart = sItem && sel.part >= 0 ? sItem.parts[sel.part] : null;
  const selLabel = sItem ? (sPart ? leaf(sPart) : sItem.title || sItem.kind) : '';
  const selColor = sPart ? COLORS[sPart.cat] : COLORS.item;
  const selNote = sItem ? (sPart ? sPart.note : sItem.note) : '';
  const onSelNote = (val) => setItem(sItem.id, (it) => (sel.part === -1 ? { ...it, note: val } : { ...it, parts: it.parts.map((p, j) => (j === sel.part ? { ...p, note: val } : p)) }));
  const removeSel = () => {
    if (!sItem) return;
    if (sel.part === -1) setD((x) => ({ ...x, items: x.items.filter((it) => it.id !== sItem.id) }));
    else setItem(sItem.id, (it) => ({ ...it, parts: it.parts.filter((_, j) => j !== sel.part) }));
    setSel(null);
  };

  // ---------- Picker ----------
  let pk = null;
  if (picker) {
    let n = treeFor(picker.cat);
    for (const k of picker.path) n = Array.isArray(n) ? null : n?.[k];
    n = n || [];
    const isLeaf = Array.isArray(n);
    const catName = picker.cat === 'item' ? 'Item' : picker.cat === 'finish' ? 'Finish' : 'Material';
    const target = d.items.find((x) => x.id === picker.itemId);
    pk = {
      catName, isLeaf,
      title: picker.cat === 'item' ? 'Add an item' : `Add ${catName.toLowerCase()}${target ? ` to ${target.title || target.kind}` : ''}`,
      keys: isLeaf ? n : Object.keys(n),
      sub: (k) => (isLeaf ? null : n[k]),
    };
  }
  const pick = (k) => {
    if (picker.cat === 'item') return addItem(k);
    if (pk.isLeaf) return addPart(picker.itemId, picker.cat, [...picker.path, k]);
    setPicker({ ...picker, path: [...picker.path, k] });
  };

  // ---------- Job questions ----------
  const k = d.checks || {};
  const setCheck = (key, val) => set({ checks: { ...k, [key]: k[key] === val ? '' : val } });
  const showHw = k.hardware === 'ARCANA supplies' || k.hardware === 'Client supplies';
  const setHw = (id, patch) => set({ hw: d.hw.map((h) => (h.id === id ? { ...h, ...patch } : h)) });

  const ready = v.missing.length === 0;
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
        <div className="pg-legend">
          <span><span className="sw" style={{ background: COLORS.item }} />Item</span>
          <span><span className="sw" style={{ background: COLORS.material }} />Material</span>
          <span><span className="sw" style={{ background: COLORS.finish }} />Finish</span>
          <span><span className="sw" style={{ background: '#5B3A8C' }} />Job questions</span>
        </div>
      </header>

      {preview && <div className="pad"><div className="msg err">Preview site: this uses the live database. Sending here creates the client link but doesn't email anyone or move the card.</div></div>}
      {locked && <div className="pad"><div className="msg ok">Signed by {status.signedName} on {when(status.signedAt)}. This proposal can no longer change.</div></div>}

      <div className="pg-body pad">
        <main className="pg-main" style={locked ? { pointerEvents: 'none', opacity: 0.6 } : undefined}>
          <section className="pg-box" aria-label="Proposal heading">
            <div className="pg-fields" style={{ gridTemplateColumns: 'minmax(0,2fr) minmax(0,1.4fr) minmax(0,1.6fr)' }}>
              <div><label htmlFor="g-title">Proposal title</label><input id="g-title" className="fi" value={d.title} onChange={(e) => set({ title: e.target.value })} /></div>
              <div><label htmlFor="g-for">Prepared for</label><input id="g-for" className="fi" value={d.preparedFor} onChange={(e) => set({ preparedFor: e.target.value })} /></div>
              <div><label htmlFor="g-addr">Site address</label><input id="g-addr" className="fi" value={d.address} onChange={(e) => set({ address: e.target.value })} /></div>
            </div>
            {lead.scope && <div className="sub" style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}><b style={{ fontWeight: 500 }}>In their words:</b> {lead.scope}</div>}
          </section>

          {d.items.map((it) => (
            <section key={it.id} className="pg-box" aria-label={it.title || it.kind}>
              <div className="pg-row">
                <button type="button" className={`gchip item${sel && sel.itemId === it.id && sel.part === -1 ? ' sel' : ''}`} onClick={() => { setSel({ itemId: it.id, part: -1 }); setPicker(null); }}>{it.kind}<small>Item</small></button>
                <span aria-hidden="true" style={{ alignSelf: 'center', color: '#8A8783' }}>→</span>
                {it.parts.map((p, j) => (
                  <button key={j} type="button" className={`gchip ${p.cat}${sel && sel.itemId === it.id && sel.part === j ? ' sel' : ''}`} onClick={() => { setSel({ itemId: it.id, part: j }); setPicker(null); }}>
                    {leaf(p)}<small>{p.path.length > 1 ? p.path.slice(0, -1).join(' › ') : p.cat === 'finish' ? 'Finish' : 'Material'}</small>
                  </button>
                ))}
                <button type="button" className="gadd" onClick={() => { setPicker({ itemId: it.id, cat: 'material', path: [] }); setSel(null); }}>+ Material</button>
                <button type="button" className="gadd" onClick={() => { setPicker({ itemId: it.id, cat: 'finish', path: [] }); setSel(null); }}>+ Finish</button>
              </div>
              <div className="pg-fields">
                <div><label>Name on proposal</label><input className="fi" value={it.title} onChange={(e) => setItem(it.id, (x) => ({ ...x, title: e.target.value }))} /></div>
                <div><label>Room / area</label><input className="fi" placeholder="e.g. Kitchen" value={it.area} onChange={(e) => setItem(it.id, (x) => ({ ...x, area: e.target.value }))} /></div>
                <div><label>Qty</label><input className="fi" placeholder="1 or lot" value={it.qty} onChange={(e) => setItem(it.id, (x) => ({ ...x, qty: e.target.value }))} /></div>
                <div><label>Size</label><input className="fi" placeholder={'48" W × 10" D'} value={it.size} onChange={(e) => setItem(it.id, (x) => ({ ...x, size: e.target.value }))} /></div>
                <div><label>Price (line)</label><input className="fi" inputMode="decimal" placeholder="$" value={it.price} onChange={(e) => setItem(it.id, (x) => ({ ...x, price: e.target.value }))} /></div>
              </div>
              {(it.note || it.parts.some((p) => p.note)) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
                  {it.note && <div style={{ fontSize: 13 }}><span style={{ fontWeight: 500, color: COLORS.item }}>{it.title || it.kind}</span> — {it.note}</div>}
                  {it.parts.filter((p) => p.note).map((p, j) => <div key={j} style={{ fontSize: 13 }}><span style={{ fontWeight: 500, color: COLORS[p.cat] }}>{leaf(p)}</span> — {p.note}</div>)}
                </div>
              )}
            </section>
          ))}

          {pk && (
            <section className="pg-box dark" aria-label="Picker">
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div style={{ fontSize: 15, fontWeight: 500 }}>{pk.title}</div>
                <button type="button" className="btn" onClick={() => setPicker(null)}>Close</button>
              </div>
              <nav aria-label="Category path" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2, fontSize: 13, color: 'var(--mute)' }}>
                <button type="button" className="crumb" onClick={() => setPicker({ ...picker, path: [] })}>{pk.catName}</button>
                {picker.path.map((c, i) => <span key={i} style={{ display: 'inline-flex', alignItems: 'center' }}><span aria-hidden="true">›</span><button type="button" className="crumb" onClick={() => setPicker({ ...picker, path: picker.path.slice(0, i + 1) })}>{c}</button></span>)}
              </nav>
              <div className="pg-row">
                {pk.keys.map((o) => {
                  const sub = pk.sub(o);
                  const count = sub ? (Array.isArray(sub) ? sub.length : Object.keys(sub).length) : 0;
                  return <button key={o} type="button" className={`gchip ${picker.cat}`} onClick={() => pick(o)}>{o}<small>{pk.isLeaf ? 'Choose' : `${count} types ›`}</small></button>;
                })}
              </div>
              {picker.cat !== 'item' && picker.path.length > 0 && <div><button type="button" className="gadd" onClick={() => addPart(picker.itemId, picker.cat, picker.path.slice())}>Just say “{picker.path[picker.path.length - 1]}” for now</button></div>}
              {picker.cat !== 'item' && <CustomPart onAdd={(label) => addPart(picker.itemId, picker.cat, [...picker.path, label])} />}
            </section>
          )}

          <div className="pg-row" style={{ alignItems: 'center' }}>
            <span className="meta" style={{ marginRight: 4 }}>Add an item</span>
            <button type="button" className="gadd" onClick={() => { setPicker({ itemId: null, cat: 'item', path: [] }); setSel(null); }}>+ Item</button>
          </div>

          <section className="pg-box" aria-label="Job questions">
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
              <h2 style={{ fontSize: 16 }}>Job questions</h2>
              <span className="sub" style={{ fontSize: 13 }}>Apply to the whole job · questions that don't apply stay hidden</span>
            </div>
            {SECTIONS.map(([key, title, note]) => {
              const rows = CHECKS.filter((c) => c.sec === key && (!c.show || c.show(k)));
              return (
                <div key={key} style={{ display: 'flex', flexDirection: 'column', paddingTop: 12 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, paddingBottom: 8 }}>
                    <h3 className="sec-h">{title}</h3><span className="sub">{note}</span>
                  </div>
                  {rows.map((c) => (
                    <div key={c.key} className="qrow">
                      <span style={{ fontSize: 14, fontWeight: 400 }}>{c.label}</span>
                      <div className="pg-row" style={{ gap: 6 }}>
                        {c.opts.map((o) => <button key={o[0]} type="button" className={`gopt${k[c.key] === o[0] ? ' on' : ''}`} onClick={() => setCheck(c.key, o[0])}>{o[0]}</button>)}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })}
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

          <section className="pg-box" aria-label="Payments and terms">
            <h2 style={{ fontSize: 16 }}>Payments and terms</h2>
            <div className="pg-fields" style={{ gridTemplateColumns: '120px minmax(0,1fr) minmax(0,1.4fr)' }}>
              <div><label htmlFor="g-dep">Deposit %</label><input id="g-dep" className="fi" type="number" min="0" max="100" value={d.depositPct} onChange={(e) => set({ depositPct: e.target.value })} /></div>
              <div><label htmlFor="g-tl">Timeline after signing</label><input id="g-tl" className="fi" value={d.timeline} onChange={(e) => set({ timeline: e.target.value })} /></div>
              <div><label>Sales tax</label>
                <div className="pg-row" style={{ gap: 6 }}>
                  <button type="button" className={`gopt${!d.taxExempt ? ' on' : ''}`} onClick={() => set({ taxExempt: false })}>NYC 8.875%</button>
                  <button type="button" className={`gopt${d.taxExempt ? ' on' : ''}`} onClick={() => set({ taxExempt: true })}>Exempt · ST-120</button>
                </div>
              </div>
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
        </main>

        <aside className="pg-side">
          {sItem && !picker && (
            <section className="pg-box">
              <label className="meta" htmlFor="s-note">Detail for <span style={{ color: selColor }}>{selLabel}</span></label>
              <textarea id="s-note" className="fi" rows={3} placeholder="Thickness, grain, sheen, hardware, quantities…" value={selNote} onChange={(e) => onSelNote(e.target.value)} />
              <div className="pg-row"><button type="button" className="btn solid" onClick={() => setSel(null)}>Done</button><button type="button" className="btn" onClick={removeSel}>Remove</button></div>
            </section>
          )}

          <section className="pg-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
              <div className="meta">How it reads on the proposal</div>
              <a href={`/leads/${refId}/proposal/preview`} target="_blank" rel="noreferrer" style={{ fontSize: 13 }}>Preview client page ↗</a>
            </div>
            {v.lines.length === 0 && <div className="sub" style={{ fontSize: 13 }}>Add an item to start.</div>}
            {v.lines.map((l) => (
              <div key={l.id} className="rd">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 14 }}>
                  <span><span style={{ fontWeight: 500 }}>{l.qty} {l.title}</span>{l.area ? <span className="sub"> · {l.area}</span> : null}</span>
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>{l.price ? money(l.price) : '—'}</span>
                </div>
                {l.size && <div className="li">{l.size}</div>}
                {l.bullets.map((b, i) => <div key={i} className="li">· {b}</div>)}
              </div>
            ))}
            <div className="rd"><div style={{ fontSize: 14, fontWeight: 500 }}>Included</div>{v.included.length ? v.included.map((x, i) => <div key={i} className="li">· {x}</div>) : <div className="li">—</div>}</div>
            <div className="rd"><div style={{ fontSize: 14, fontWeight: 500 }}>Exclusions</div>{v.excluded.map((x, i) => <div key={i} className="li">· {x}</div>)}</div>
            <div className="rd">
              <div style={{ fontSize: 14, fontWeight: 500 }}>Client sign-offs</div>
              <div className="pg-row" style={{ gap: 6, alignItems: 'center' }}>{v.gates.map((g, i) => <span key={g} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><span className="gate">{g}</span>{i < v.gates.length - 1 && <span aria-hidden="true" style={{ color: '#8A8783' }}>→</span>}</span>)}</div>
            </div>
            <div className="rd">
              <div className="tot">
                <span>Subtotal</span><span>{money(v.subtotal)}</span>
                <span>{d.taxExempt ? 'Tax (exempt)' : 'NYC sales tax'}</span><span>{money(v.tax)}</span>
                <b>Contract total</b><b>{money(v.total)}</b>
                {v.payments.map((p) => <Fragment key={p.key}><span className="sub" style={{ fontSize: 13 }}>{p.label}</span><span className="sub" style={{ fontSize: 13 }}>{money(p.amount)}</span></Fragment>)}
              </div>
            </div>
          </section>

          <section className="pg-box">
            <div className="meta">Deposit payment (QuickBooks)</div>
            <input className="fi" type="url" placeholder="Paste the QuickBooks invoice payment link" value={d.depositLink || ''} onChange={(e) => set({ depositLink: e.target.value })} />
            <span className="sub" style={{ fontSize: 13 }}>{d.depositLink && !/^https:\/\//.test(d.depositLink.trim()) ? 'The link should start with https://' : `In QuickBooks, make invoice ${refId.replace(/^INQ-/, '')}-A for the deposit (${money(v.payments[0].amount)}), attach the proposal PDF, and paste its payment link here. The balance invoice is ${refId.replace(/^INQ-/, '')}-B. The client gets a Pay deposit button after signing.`}</span>
          </section>

          <section className="pg-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
              <div className="meta">Before it can be sent</div>
              <span className="sub" style={{ fontSize: 13 }}>{v.missing.length ? `${v.missing.length} open` : 'All set'}</span>
            </div>
            {v.missing.slice(0, 8).map((m) => <div key={m} style={{ fontSize: 14, display: 'flex', gap: 8, alignItems: 'center' }}><span aria-hidden="true" className="dot" />{m}</div>)}
            {v.missing.length > 8 && <div className="sub">and {v.missing.length - 8} more</div>}
            {!locked && (
              <>
                <button type="button" className={`btn full ${ready && !busy ? 'solid' : 'off'}`} disabled={!ready || busy} onClick={send} style={{ justifyContent: 'center' }}>
                  {busy ? 'Sending…' : !ready ? 'Answer the open items first' : confirmSend ? `Press again to send to ${lead.email || 'the client'}` : status.version ? `Send revised proposal (V${status.version + 1})` : 'Send proposal to client'}
                </button>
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

// Type a material or finish that isn't on the list.
function CustomPart({ onAdd }) {
  const [t, setT] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (t.trim()) { onAdd(t.trim()); setT(''); } }} style={{ display: 'flex', gap: 8, maxWidth: 420 }}>
      <input className="fi" placeholder="Not listed? Type it" value={t} onChange={(e) => setT(e.target.value)} />
      <button className="btn" type="submit">Add</button>
    </form>
  );
}
