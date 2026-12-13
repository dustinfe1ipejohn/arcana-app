'use client';
import { Fragment } from 'react';
import { CHECKS, FINISHES, SECTIONS } from '../../lib/proposalModel.js';

// The job questions, laid out as tight as possible: section heading, small sub-heading, then a wrap of
// small toggle chips. Click a chip to choose it, click it again to clear. Follow-ups (e.g. after
// Installation) open nested under the exit choice. Used on the inquiry ticket and in the proposal builder.
export default function QuestionGrid({ k, onChange, disabled = false }) {
  const pick = (key, val) => onChange({ ...k, [key]: k[key] === val ? '' : val });
  // Pick-several questions (processes, vendors) keep a list.
  const toggle = (key, val) => { const cur = Array.isArray(k[key]) ? k[key] : []; onChange({ ...k, [key]: cur.includes(val) ? cur.filter((x) => x !== val) : [...cur, val] }); };
  const isOn = (c, val) => (c.multi ? (Array.isArray(k[c.key]) && k[c.key].includes(val)) : k[c.key] === val);
  const shown = CHECKS.filter((c) => !c.show || c.show(k));
  const chips = (c) => c.opts.map((o) => (
    <button key={o[0]} type="button" disabled={disabled} className={`qc${isOn(c, o[0]) ? ' on' : ''}${c.multi ? ' multi' : ''}`} onClick={() => (c.multi ? toggle(c.key, o[0]) : pick(c.key, o[0]))}>{o[0]}</button>
  ));
  return (
    <div className="qg">
      {SECTIONS.map(([sec, title]) => {
        const rows = shown.filter((c) => c.sec === sec);
        if (!rows.length) return null;
        // Group consecutive questions that share a sub-heading (Fabrication approvals is three questions on one line).
        const groups = [];
        rows.forEach((c) => {
          const last = groups[groups.length - 1];
          if (c.sub && last && last.sub === c.sub) last.items.push(c); else groups.push({ sub: c.sub, parent: c.parent, items: [c] });
        });
        return (
          <section key={sec} className="qg-sec">
            <h4 className="qg-h">{title}</h4>
            {groups.map((g, i) => (
              g.parent ? (
                g.items.map((c) => (
                  <div key={c.key} className="qg-follow">
                    <span className="qg-fl">{c.label}</span>
                    <div className="qg-opts">{chips(c)}</div>
                  </div>
                ))
              ) : (
                <div key={i} className="qg-grp">
                  {g.sub && <div className="qg-sub">{g.sub}{g.items.some((c) => c.internal) && <span className="qg-int"> · shop only, pick any</span>}</div>}
                  <div className="qg-opts">
                    {g.items.map((c, j) => <Fragment key={c.key}>{j > 0 && <span className="qg-sep" aria-hidden="true" />}{chips(c)}</Fragment>)}
                  </div>
                  {g.items.some((c) => c.key === 'finish') && k.finish === 'Standard Finish' && (
                    <select className="qg-in" disabled={disabled} aria-label="ARCANA standard finish" value={k.stdFinish || ''} onChange={(e) => onChange({ ...k, stdFinish: e.target.value })}>
                      <option value="">Choose the standard finish…</option>
                      {Object.entries(FINISHES).map(([grp, list]) => <optgroup key={grp} label={grp}>{list.map((f) => <option key={f} value={f}>{f}</option>)}</optgroup>)}
                    </select>
                  )}
                  {g.items.some((c) => c.key === 'finish') && k.finish === 'Custom Finish' && (
                    <input className="qg-in" disabled={disabled} aria-label="Custom finish" placeholder="Custom finish spec, as known now" value={k.customFinish || ''} onChange={(e) => onChange({ ...k, customFinish: e.target.value })} />
                  )}
                </div>
              )
            ))}
          </section>
        );
      })}
    </div>
  );
}
