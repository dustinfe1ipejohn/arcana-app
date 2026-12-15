'use client';
import { useEffect, useRef, useState } from 'react';
import { checkCert } from '../../lib/proposalModel.js';

const TYPES = ['Individual', 'Artist/Studio', 'Gallery/Art Institution', 'Architect', 'Designer', 'Contractor/Fabricator', 'Commercial/Retail', 'Homeowner', 'Other'];
// Anyone can be exempt with the right form (homeowners: ST-124 for installed work), so the question shows for every type.
const taxable = (t) => !!t;
const MAX = 4 * 1024 * 1024; // without Dropbox: Vercel's request limit
const MAX_ONE = 150 * 1024 * 1024; // with Dropbox: per file
const MAX_COUNT = 15;
const EMPTY = { name: '', company: '', phone: '', email: '', client_type: '', tax_exempt: false, project_name: '', needed_by: '', address: '', scope: '' };
const mb = (n) => (n / 1024 / 1024).toFixed(1) + ' MB';

export default function Inquire({ siteKey, bigFiles = false }) {
  const [step, setStep] = useState(1);
  const [v, setV] = useState(EMPTY);
  const [files, setFiles] = useState([]);
  const [cert, setCert] = useState(null);
  const [read, setRead] = useState(null); // { busy } | { cert } | { skipped } | { error }
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState(null); // { i, n, pct } while uploading
  const [ref, setRef] = useState('');
  const [look, setLook] = useState({ open: false, q: '', res: '', name: '' });
  const hp = useRef(null);
  const root = useRef(null);
  const first = useRef(true);

  const set = (k) => (e) => setV((o) => ({ ...o, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const total = files.reduce((a, f) => a + f.size, 0) + (cert && v.tax_exempt ? cert.size : 0);
  const tooBig = bigFiles ? files.find((f) => f.size > MAX_ONE) : null;
  const sizeErr = bigFiles
    ? (tooBig ? `"${tooBig.name}" is over 150 MB. Remove it here and email us a link to it at info@arcana.work.`
      : files.length > MAX_COUNT ? `Please attach ${MAX_COUNT} files or fewer. Zip the rest together.` : '')
    : (total > MAX ? 'Attachments are over 4 MB in total. Remove some here and email them to info@arcana.work after you send this.' : '');

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    root.current?.scrollTo({ top: 0 });
  }, [step]);
  useEffect(() => {
    if (!siteKey || step !== 3 || document.getElementById('cf-ts')) return;
    const s = document.createElement('script');
    s.id = 'cf-ts'; s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js'; s.async = true;
    document.head.appendChild(s);
  }, [siteKey, step]);

  function check(n) {
    const miss = [];
    if (n === 1) {
      if (!v.name.trim()) miss.push('your name');
      if (v.phone.replace(/\D/g, '').length < 10) miss.push('a phone number');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email.trim())) miss.push('an email address');
      if (!v.client_type) miss.push('what kind of client you are');
    }
    if (n === 2) {
      if (!v.project_name.trim()) miss.push('a project name');
      if (!v.scope.trim()) miss.push('what you need');
      if (sizeErr) return sizeErr;
    }
    return miss.length ? 'Please add ' + miss.join(', ') + '.' : '';
  }
  function next() {
    const e = check(step);
    if (e) { setErr(e); return; }
    setErr('');
    if (step < 3) setStep(step + 1); else send();
  }
  function go(n) {
    if (step === 4 || busy) return;
    if (n > step) { for (let i = step; i < n; i++) { const e = check(i); if (e) { setErr(e); setStep(i); return; } } }
    setErr(''); setStep(n);
  }

  async function find() {
    const q = look.q.trim();
    if (!q) return;
    try {
      const r = await fetch('/api/inquire/lookup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q }) }).then((x) => x.json());
      if (!r.ok) { setLook((l) => ({ ...l, res: 'err', msg: r.error })); return; }
      if (!r.hit) { setLook((l) => ({ ...l, res: 'miss' })); return; }
      const h = r.hit;
      setV((o) => ({ ...o, name: h.name || '', company: h.company || '', phone: h.phone || '', email: h.email || '', client_type: h.client_type || '' }));
      setLook((l) => ({ ...l, res: 'hit', name: (h.name || '').split(' ')[0] }));
    } catch { setLook((l) => ({ ...l, res: 'err', msg: 'Lookup is unavailable right now. Just fill in the form.' })); }
  }

  // Upload one file straight to its Dropbox link, reporting progress.
  function put(url, file, onPct) {
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open('POST', url);
      x.setRequestHeader('Content-Type', 'application/octet-stream');
      x.upload.onprogress = (e) => { if (e.lengthComputable) onPct(Math.round((e.loaded / e.total) * 100)); };
      x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error('upload ' + x.status)));
      x.onerror = () => reject(new Error('network'));
      x.send(file);
    });
  }

  // Reads the certificate as soon as it's attached, so problems show before sending.
  async function checkFile(f) {
    setCert(f); setRead(null);
    if (!f) return;
    setRead({ busy: true });
    const fd = new FormData();
    fd.append('file', f); fd.append('company', v.company); fd.append('name', v.name);
    const r = await fetch('/api/inquire/cert', { method: 'POST', body: fd }).then((x) => x.json()).catch(() => ({ ok: true, skipped: 'We could not check it automatically. Send it anyway and we will review it.' }));
    setRead(r.ok ? (r.cert ? { cert: r.cert } : { skipped: r.skipped }) : { error: r.error });
  }

  async function send() {
    setBusy(true); setErr('');
    const withCert = !!(cert && v.tax_exempt && taxable(v.client_type));
    const fd = new FormData();
    for (const [k, val] of Object.entries(v)) fd.append(k, k === 'tax_exempt' ? (val && taxable(v.client_type) ? 'yes' : '') : val);
    fd.append('website', hp.current?.value || '');
    if (withCert && read?.cert) fd.append('cert_read', JSON.stringify(read.cert));
    const ts = document.querySelector('[name="cf-turnstile-response"]');
    try {
      const all = [...(withCert ? [{ f: cert, kind: 'cert' }] : []), ...files.map((f) => ({ f, kind: 'file' }))];
      if (bigFiles && all.length && !hp.current?.value) {
        // 1. Ask for upload links (this is where the spam check runs). 2. Upload each file to Dropbox.
        const r = await fetch('/api/inquire/upload', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: ts?.value || '', files: all.map(({ f, kind }) => ({ name: f.name, size: f.size, kind })) }),
        }).then((x) => x.json()).catch(() => ({ ok: false, error: 'No connection. Check your internet and try again; nothing was sent.' }));
        if (!r.ok) { setErr(r.error); setBusy(false); return; }
        for (let i = 0; i < all.length; i++) {
          setProg({ i: i + 1, n: all.length, pct: 0 });
          try { await put(r.links[i], all[i].f, (pct) => setProg({ i: i + 1, n: all.length, pct })); } catch {
            setProg(null);
            setErr(`"${all[i].f.name}" didn't upload. Check your connection and press Send again, or remove it and email it to info@arcana.work.`);
            setBusy(false); return;
          }
        }
        setProg(null);
        fd.append('ticket', r.ticket);
      } else {
        if (withCert) fd.append('certificate', cert);
        files.forEach((f) => fd.append('files', f));
        if (ts) fd.append('cf-turnstile-response', ts.value);
      }
      const r = await fetch('/api/inquire', { method: 'POST', body: fd });
      const j = await r.json().catch(() => ({ ok: false, error: 'Something went wrong. Please try again.' }));
      if (!j.ok) { setErr(j.error); setBusy(false); return; }
      setRef(j.ref); setStep(4);
    } catch { setErr('No connection. Check your internet and try again; nothing was sent.'); }
    setProg(null);
    setBusy(false);
  }

  const rows = [
    ['Full name', v.name], ['Company', v.company], ['Phone', v.phone], ['Email', v.email],
    ['Client type', v.client_type + (taxable(v.client_type) && v.tax_exempt ? ' · tax exempt · ' + (cert ? 'certificate attached' : 'certificate to follow') : '')],
    ['Project', v.project_name], ['Address', v.address], ['Needed by', v.needed_by], ['Request', v.scope],
    ['Files', files.length ? files.map((f) => f.name).join('\n') : ''],
  ];
  const titles = ['', 'Contact', 'Project', 'Review and send', 'Thank you'];

  return (
    <div className="iq" ref={root}>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Antonio:wght@300;400&family=DM+Sans:opsz,wght@9..40,300;9..40,400;9..40,500&display=swap" />
      <aside className="iq-side">
        <div className="iq-logo"><img src="/inquire/logo.svg" alt="ARCANA Design & Fabrication" /></div>
        <div className="iq-blurb" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="iq-kicker">Project inquiry</span>
          <span style={{ fontSize: 14, lineHeight: 1.5, color: 'var(--mute)' }}>Three short steps. We'll reach out within 24 to 48 hours.</span>
        </div>
        <nav className="iq-steps" aria-label="Inquiry steps">
          {['Contact', 'Project', 'Review'].map((l, i) => (
            <button key={l} type="button" disabled={step === 4}
              className={'iq-step' + (step === i + 1 ? ' on' : step > i + 1 ? ' done' : '')}
              aria-current={step === i + 1 ? 'step' : undefined} onClick={() => go(i + 1)}>
              <span className="n">0{i + 1}</span><span>{l}</span>
            </button>
          ))}
        </nav>
        <div className="iq-q" style={{ marginTop: 'auto', fontSize: 13, lineHeight: 1.6, color: 'var(--mute)' }}>
          Questions? <a href="mailto:info@arcana.work">info@arcana.work</a>
        </div>
      </aside>

      <main className="iq-main">
        <div className="iq-body">
          <div className="iq-head">
            <h1>{titles[step]}</h1>
            {step < 4 && <span className="iq-count">Step {step} of 3</span>}
          </div>

          {step === 1 && (
            <>
              <div className="iq-box">
                {!look.open && look.res !== 'hit' && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                    <span>Worked with us before?</span>
                    <button type="button" className="btn ghost" onClick={() => setLook((l) => ({ ...l, open: true }))}>Look yourself up</button>
                  </div>
                )}
                {look.open && look.res !== 'hit' && (
                  <div>
                    <label className="iq-lbl" htmlFor="iq-look">Email or phone we have on file</label>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <input id="iq-look" className="iq-fi" style={{ flex: '1 1 240px', width: 'auto' }} type="text" autoComplete="email"
                        placeholder="you@example.com or (917) 555-0142" value={look.q}
                        onChange={(e) => setLook((l) => ({ ...l, q: e.target.value, res: l.res === 'miss' ? '' : l.res }))}
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); find(); } }} />
                      <button type="button" className="btn solid" onClick={find}>Find me</button>
                    </div>
                  </div>
                )}
                {look.res === 'miss' && <div className="iq-hint" style={{ color: 'var(--accent)' }}>We couldn't find that one. No problem, just fill in the form below.</div>}
                {look.res === 'err' && <div className="iq-hint" style={{ color: 'var(--accent)' }}>{look.msg}</div>}
                {look.res === 'hit' && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                    <span className="iq-ok">Welcome back, {look.name}. We filled in your details below; update anything that's changed.</span>
                    <button type="button" className="btn ghost" onClick={() => { setV(EMPTY); setLook({ open: false, q: '', res: '', name: '' }); }}>Not you?</button>
                  </div>
                )}
              </div>
              <div className="iq-grid">
                <div><label className="iq-lbl" htmlFor="f-name">Full name <span className="iq-req">*</span></label><input id="f-name" className="iq-fi" autoComplete="name" value={v.name} onChange={set('name')} /></div>
                <div><label className="iq-lbl" htmlFor="f-co">Company</label><input id="f-co" className="iq-fi" autoComplete="organization" placeholder="Optional" value={v.company} onChange={set('company')} /></div>
                <div><label className="iq-lbl" htmlFor="f-phone">Phone <span className="iq-req">*</span></label><input id="f-phone" className="iq-fi" type="tel" autoComplete="tel" value={v.phone} onChange={set('phone')} /></div>
                <div><label className="iq-lbl" htmlFor="f-email">Email <span className="iq-req">*</span></label><input id="f-email" className="iq-fi" type="email" autoComplete="email" value={v.email} onChange={set('email')} /></div>
              </div>
              <div>
                <span className="iq-lbl">I am a… <span className="iq-req">*</span></span>
                <div className="iq-pills" role="radiogroup" aria-label="Client type">
                  {TYPES.map((t) => (
                    <button key={t} type="button" role="radio" aria-checked={v.client_type === t}
                      className={'iq-pill' + (v.client_type === t ? ' on' : '')}
                      onClick={() => setV((o) => ({ ...o, client_type: t }))}>{t}</button>
                  ))}
                </div>
              </div>
              {taxable(v.client_type) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <label className="iq-check"><input type="checkbox" checked={v.tax_exempt} onChange={set('tax_exempt')} /><span>This project is sales-tax exempt</span></label>
                  {v.tax_exempt && (
                    <>
                      <label className="iq-drop" htmlFor="f-cert">
                        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M12 16V4M7 9l5-5 5 5M4 20h16" /></svg>
                        <span>{cert ? 'Attached: ' + cert.name : 'Upload your exemption certificate · PDF or photo'}</span>
                      </label>
                      <input id="f-cert" className="iq-sr" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={(e) => checkFile(e.target.files?.[0] || null)} />
                      <CertResult read={read} billTo={v.company || v.name} />
                      <span className="iq-hint">The certificate has to be from whoever we bill. ST-120 if you're reselling to your client (with your Certificate of Authority number), ST-124 if you own the property and we're installing permanent work, ST-119.1 for exempt organizations. Optional now, but we need it before we invoice.</span>
                    </>
                  )}
                </div>
              )}
            </>
          )}

          {step === 2 && (
            <>
              <div className="iq-grid">
                <div><label className="iq-lbl" htmlFor="f-title">Project name <span className="iq-req">*</span></label><input id="f-title" className="iq-fi" placeholder="e.g. Stair railing" value={v.project_name} onChange={set('project_name')} /></div>
                <div><label className="iq-lbl" htmlFor="f-date">Needed by</label><input id="f-date" className="iq-fi" type="date" value={v.needed_by} onChange={set('needed_by')} /></div>
              </div>
              <div><label className="iq-lbl" htmlFor="f-addr">Project address <span style={{ color: 'var(--mute2)', fontWeight: 400 }}>· if there is one</span></label><input id="f-addr" className="iq-fi" autoComplete="street-address" placeholder="Street, city, state" value={v.address} onChange={set('address')} /></div>
              <div><label className="iq-lbl" htmlFor="f-scope">What do you need? <span className="iq-req">*</span></label><textarea id="f-scope" className="iq-fi" placeholder="A few sentences is enough. We'll cover details on the call." value={v.scope} onChange={set('scope')} /></div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span className="iq-lbl" style={{ margin: 0 }}>Drawings or photos</span>
                <label className="iq-drop" htmlFor="f-files">
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M12 16V4M7 9l5-5 5 5M4 20h16" /></svg>
                  <span>Attach files <span style={{ color: 'var(--mute2)' }}>· optional · {bigFiles ? 'up to 150 MB each' : 'up to 4 MB in total'}</span></span>
                </label>
                <span style={{ fontSize: 13, color: 'var(--mute)', lineHeight: 1.5 }}>PDFs and photos (JPG, PNG, HEIC) work best. 3D models and CAD are welcome too (STEP, 3DM, SKP, STL, OBJ, DWG, DXF). Please don't send ZIP files: attach the files themselves.</span>
                <input id="f-files" className="iq-sr" type="file" multiple accept=".pdf,image/*,.heic,.zip,.dwg,.dxf,.3dm,.step,.stp,.skp,.stl,.obj,.iges,.igs,.f3d,.sldprt,.x_t"
                  onChange={(e) => { const add = [...(e.target.files || [])]; setFiles((fs) => [...fs, ...add]); e.target.value = ''; }} />
                {files.length > 0 && (
                  <div className="iq-files">
                    {files.map((f, i) => (
                      <div key={f.name + i} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ flex: 1, overflowWrap: 'anywhere' }}>{f.name} · {mb(f.size)}</span>
                        <button type="button" aria-label={'Remove ' + f.name} onClick={() => setFiles((fs) => fs.filter((_, j) => j !== i))}>×</button>
                      </div>
                    ))}
                    {bigFiles
                      ? <span style={{ color: sizeErr ? 'var(--bad)' : 'var(--mute2)' }}>{sizeErr || `${files.length} file${files.length === 1 ? '' : 's'} · ${mb(total)}`}</span>
                      : <span style={{ color: total > MAX ? 'var(--bad)' : 'var(--mute2)' }}>{mb(total)} of 4 MB{total > MAX ? '. Too large: email the big ones to info@arcana.work.' : ''}</span>}
                  </div>
                )}
              </div>
            </>
          )}

          {step === 3 && (
            <div>
              {rows.map(([k, val]) => (
                <div className="iq-row" key={k}><span>{k}</span><span>{val || '—'}</span></div>
              ))}
              <div style={{ borderTop: '1px solid var(--line)' }} />
              {siteKey && <div className="cf-turnstile" data-sitekey={siteKey} data-theme="dark" style={{ marginTop: 18 }} />}
            </div>
          )}

          {step === 4 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <p style={{ fontSize: 18, lineHeight: 1.6, maxWidth: 540, margin: 0 }}>
                Thank you for your inquiry. We'll reach out in the next 24 to 48 hours to go over the details.
                A confirmation is on its way to {v.email}.
              </p>
              <span className="iq-hint">Your reference: {ref}</span>
            </div>
          )}

          <input ref={hp} className="iq-hp" type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" />
          {err && <div className="iq-msg" role="alert">{err}</div>}

          {step < 4 && (
            <div className="iq-nav">
              {step > 1
                ? <button type="button" className="btn ghost" onClick={() => { setErr(''); setStep(step - 1); }} disabled={busy}>Back</button>
                : <span className="iq-hint">* Required</span>}
              <button type="button" className="btn solid" onClick={next} disabled={busy}>
                {prog ? `Uploading ${prog.i} of ${prog.n} · ${prog.pct}%` : busy ? 'Sending…' : step === 3 ? 'Send inquiry' : 'Continue'}
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

// What the certificate check found, worded for the visitor. Re-checks as they edit their name or company.
function CertResult({ read, billTo }) {
  if (!read) return null;
  if (read.busy) return <span className="iq-hint">Checking your certificate…</span>;
  if (read.error) return <span className="iq-hint" style={{ color: '#B3261E' }}>{read.error}</span>;
  if (read.skipped) return <span className="iq-hint">{read.skipped}</span>;
  const c = read.cert;
  const issues = checkCert(c, String(billTo || '').trim()).map((x) => ({ ...x, text: x.text.replace('this proposal bills', 'you entered').replace('Fill in Bill to first.', 'Enter your name or company above.').split(' Bill the purchaser')[0] }));
  const block = issues.filter((x) => x.block);
  return (
    <div className="iq-hint" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span>Reads as {c.type || 'an unknown form'}{c.purchaser ? ` from ${c.purchaser}` : ''}.</span>
      {block.length === 0
        ? <span style={{ color: '#2E6B2E' }}>Looks complete. We'll confirm it when we prepare your proposal.</span>
        : block.map((x, i) => <span key={i} style={{ color: '#B3261E' }}>{x.text}</span>)}
      {block.length > 0 && <span>You can still send this inquiry; we'll sort out the certificate with you. Without a valid one, the proposal will include sales tax.</span>}
    </div>
  );
}
