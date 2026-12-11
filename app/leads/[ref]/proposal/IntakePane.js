'use client';
import { useState } from 'react';

const VIEW = /\.(pdf|jpe?g|png|gif|webp)$/i;
const isPdf = (n) => /\.pdf$/i.test(n);
const kb = (b) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
const day = (d) => (d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' }) : '');

// Left column of the Proposal Generator: the inquiry as it came in, and its files open right here.
export default function IntakePane({ refId, lead, files, filesNote }) {
  const first = files.find((f) => /_ticket_v\d+\.pdf$/i.test(f.name)) || files.find((f) => isPdf(f.name)) || files.find((f) => VIEW.test(f.name));
  const [open, setOpen] = useState(first?.name || '');
  const [details, setDetails] = useState(true);
  const src = (name) => `/api/leads/${refId}/file?name=${encodeURIComponent(name)}`;

  const rows = [
    ['Client', [lead.name, lead.company].filter(Boolean).join(' · ')],
    ['Contact', [lead.email, lead.phone].filter(Boolean).join(' · ')],
    ['Client type', (lead.clientType || '') + (lead.taxExempt ? ' · tax exempt' : '')],
    ['Project', lead.project],
    ['Address', lead.address],
    ['Needed by', day(lead.neededBy)],
    ['Came in', [lead.source, day(lead.createdAt)].filter(Boolean).join(' · ')],
  ].filter(([, v]) => v);

  return (
    <aside className="pg-intake" aria-label="The inquiry">
      <section className="pg-box">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
          <div className="meta">The inquiry</div>
          <button type="button" className="crumb" style={{ minHeight: 0, fontSize: 12 }} onClick={() => setDetails(!details)}>{details ? 'Hide details' : 'Show details'}</button>
        </div>
        {details && (
          <>
            <dl className="pg-kv">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            {lead.scope && <div><div className="pg-lbl">What they need, in their words</div><div style={{ fontSize: 14, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{lead.scope}</div></div>}
          </>
        )}
      </section>

      <section className="pg-box" style={{ gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
          <div className="meta">Files ({files.length})</div>
          {lead.dropboxUrl && <a href={lead.dropboxUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>Dropbox folder ↗</a>}
        </div>
        {filesNote && <div className="sub" style={{ fontSize: 13 }}>{filesNote}</div>}
        {!filesNote && !files.length && <div className="sub" style={{ fontSize: 13 }}>No files in the intake folder.</div>}
        {files.length > 0 && (
          <div className="pg-files">
            {files.map((f) => (
              VIEW.test(f.name)
                ? <button key={f.name} type="button" className={`pg-file${open === f.name ? ' on' : ''}`} onClick={() => setOpen(f.name)} title={f.name}>{f.name}<small>{kb(f.size)}</small></button>
                : <a key={f.name} className="pg-file" href={src(f.name)} title={`Download ${f.name}`}>{f.name}<small>{kb(f.size)} · download</small></a>
            ))}
          </div>
        )}
        {open && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12 }}>
              <span className="sub" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{open}</span>
              <a href={src(open)} target="_blank" rel="noreferrer" style={{ flex: 'none' }}>Open in new tab ↗</a>
            </div>
            {isPdf(open)
              ? <iframe key={open} className="pg-view" src={src(open)} title={open} />
              : <img key={open} className="pg-view img" src={src(open)} alt={open} />}
          </>
        )}
      </section>
    </aside>
  );
}
