'use client';
import { useMemo, useRef, useState } from 'react';

const PHASES = { pm: 'PM / setup', design: 'Drawings / design', approval: 'Client approval', material: 'Material / outside', fab: 'Fabrication', finish: 'Finish', exit: 'Exit', admin: 'Admin' };
const T = (ymd) => new Date(ymd + 'T12:00:00Z');
const Y = (d) => d.toISOString().slice(0, 10);
const plus = (ymd, n) => { const d = T(ymd); d.setUTCDate(d.getUTCDate() + n); return Y(d); };
const diff = (a, b) => Math.round((T(b) - T(a)) / 86400000);
const dow = (ymd) => T(ymd).getUTCDay();
const fmt = (ymd) => T(ymd).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const work = (a, b) => { let n = 0; for (let d = a; d <= b; d = plus(d, 1)) if (dow(d) % 6) n++; return n; };
const todayNY = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());

// The job's schedule. Bars drag to move; the edges drag to change start or end. Every change is saved and logged.
export default function ProjectGantt({ initial }) {
  const [s, setS] = useState(initial);
  const [err, setErr] = useState('');
  // Rebuild asks on the page itself (a browser pop-up is easy to miss on a phone, and some browsers block it).
  const [askRebuild, setAskRebuild] = useState(false);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(null); // { id, mode, x0, start, end, dx }
  const W = 24;
  const today = todayNY();
  const { project: p, window: win } = s;
  const rows = s.tasks.length ? s.tasks : (s.suggested?.tasks || []).map((t, i) => ({ ...t, id: `s${i}`, ghost: true }));

  const [from, to] = useMemo(() => {
    const ds = [p.start, today, ...rows.flatMap((t) => [t.start, t.end]), s.target, p.deadline].filter(Boolean).sort();
    let a = plus(ds[0], -2); a = plus(a, -((dow(a) + 6) % 7));
    let b = plus(ds.at(-1), 4); b = plus(b, (7 - dow(b)) % 7);
    return [a, b];
  }, [rows, p.start, p.deadline, s.target, today]);
  const days = useMemo(() => { const o = []; for (let d = from; d <= to; d = plus(d, 1)) o.push(d); return o; }, [from, to]);
  const x = (ymd) => diff(from, ymd) * W;

  async function call(body) {
    setErr(''); setBusy(true);
    const res = await fetch('/api/projects/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project: p.id, ...body }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setErr(j.error || 'Couldn’t save that.'); return false; }
    setS((cur) => (j.schedule ? j.schedule : { ...cur, tasks: j.tasks, suggested: j.tasks.length ? null : cur.suggested }));
    return true;
  }
  const update = (t, ch) => { setS((cur) => ({ ...cur, tasks: cur.tasks.map((r) => (r.id === t.id ? { ...r, ...ch } : r)) })); return call({ op: 'update', id: t.id, ...ch }); };

  const startDrag = (e, t, mode) => {
    if (t.ghost) return;
    e.preventDefault(); e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDrag({ id: t.id, mode, x0: e.clientX, start: t.start, end: t.end, dx: 0 });
  };
  const onMove = (e) => { if (drag) setDrag({ ...drag, dx: Math.round((e.clientX - drag.x0) / W) }); };
  const onUp = () => {
    if (!drag) return;
    const d = drag; setDrag(null);
    if (!d.dx) return;
    let { start, end } = d;
    if (d.mode === 'move') { start = plus(start, d.dx); end = plus(end, d.dx); }
    if (d.mode === 'end') end = plus(end, d.dx) < start ? start : plus(end, d.dx);
    if (d.mode === 'start') start = plus(start, d.dx) > end ? end : plus(start, d.dx);
    const t = s.tasks.find((r) => r.id === d.id);
    if (t) update(t, { start, end });
  };
  const live = (t) => {
    if (!drag || drag.id !== t.id || !drag.dx) return t;
    if (drag.mode === 'move') return { ...t, start: plus(t.start, drag.dx), end: plus(t.end, drag.dx) };
    if (drag.mode === 'end') { const e = plus(t.end, drag.dx); return { ...t, end: e < t.start ? t.start : e }; }
    const st = plus(t.start, drag.dx); return { ...t, start: st > t.end ? t.end : st };
  };

  const last = rows.map((t) => t.end).sort().pop();
  const late = p.deadline && last && last > p.deadline ? work(plus(p.deadline, 1), last) : 0;

  return (
    <div className="gt-wrap">
      <div className="gt-top">
        <div className="sub" style={{ fontSize: 13 }}>
          {p.timeline ? `${p.timeline} on the proposal` : 'No timeline on the proposal, using 4 to 6 weeks'} · {win.design_weeks} wk drawings / PM + {win.fab_weeks} wk fabrication · from {fmt(p.start)}
          {last && <> · ends <b style={{ fontWeight: 500 }}>{fmt(last)}</b></>}
          {p.deadline && <> · deadline {fmt(p.deadline)}{late ? <b className="gt-late"> · {late} work day{late === 1 ? '' : 's'} late</b> : ' ✓'}</>}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {s.tasks.length > 0 && <button type="button" className="btn tight" disabled={busy} onClick={() => call({ op: 'add', start: today, phase: 'fab' })}>+ Task</button>}
          {s.tasks.length > 0 && !askRebuild && <button type="button" className="btn tight" disabled={busy} onClick={() => setAskRebuild(true)}>Rebuild from questions</button>}
          {s.tasks.length > 0 && askRebuild && (
            <span role="group" aria-label="Confirm rebuild" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span className="sub" style={{ fontSize: 12.5 }}>Replace the schedule? Finished tasks stay; your edits go.</span>
              <button type="button" className="btn tight solid" disabled={busy} onClick={async () => { setAskRebuild(false); await call({ op: 'build' }); }}>Yes, rebuild</button>
              <button type="button" className="btn tight" onClick={() => setAskRebuild(false)}>Cancel</button>
            </span>
          )}
          <a className="btn tight" href="/projects/rules">Rules</a>
        </div>
      </div>
      {!s.tasks.length && (
        <div className="gt-suggest">
          <span>{rows.length ? 'Suggested from the job questions. Nothing is saved until you use it.' : 'No rules matched this job.'}</span>
          <button type="button" className="btn tight solid" disabled={busy} onClick={() => call({ op: 'build' })}>{rows.length ? 'Use this plan' : 'Start a schedule'}</button>
          {!rows.length && <button type="button" className="btn tight" disabled={busy} onClick={() => call({ op: 'add', start: today, phase: 'fab' })}>+ Task</button>}
        </div>
      )}
      {err && <div className="msg err" role="alert" style={{ margin: 0 }}>{err}</div>}
      <div className="gt" onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => setDrag(null)}>
        <div className="gt-grid" style={{ gridTemplateColumns: `240px ${days.length * W}px` }}>
          <div className="gt-corner">Task</div>
          <div className="gt-days" style={{ width: days.length * W }}>
            {days.map((d) => (
              <div key={d} className={`gt-dh${dow(d) % 6 ? '' : ' wk'}${d === today ? ' now' : ''}`} style={{ left: x(d), width: W }}>
                {dow(d) === 1 && <span className="gt-mon">{fmt(d)}</span>}
                <span className="gt-dl">{'SMTWTFS'[dow(d)]}</span>
              </div>
            ))}
          </div>
          {rows.map((t0) => {
            const t = live(t0);
            return [
              <div key={`l${t.id}`} className={`gt-l${t.done ? ' done' : ''}${t.ghost ? ' ghost' : ''}`}>
                {!t.ghost && <input type="checkbox" checked={!!t.done} aria-label={`Done: ${t.title}`} onChange={(e) => update(t0, { done: e.target.checked })} />}
                {t.ghost ? <span className="gt-tt">{t.title}</span>
                  : <input className="gt-ti" defaultValue={t.title} aria-label="Task name" onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== t0.title) update(t0, { title: v }); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />}
                {!t.ghost && (
                  <select className={`gt-ph ph-${t.phase}`} value={t.phase} aria-label="Phase" onChange={(e) => update(t0, { phase: e.target.value })}>
                    {Object.entries(PHASES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                )}
                {!t.ghost && <button type="button" className="gt-x" aria-label={`Remove ${t.title}`} onClick={() => { if (confirm(`Remove "${t0.title}"?`)) call({ op: 'delete', id: t0.id }); }}>×</button>}
              </div>,
              <div key={`b${t.id}`} className="gt-row" style={{ width: days.length * W }}>
                {days.map((d) => (dow(d) % 6 ? null : <span key={d} className="gt-wkbg" style={{ left: x(d), width: W }} />))}
                <div className={`gt-bar ph-${t.phase}${t.done ? ' done' : ''}${t.ghost ? ' ghost' : ''}${drag?.id === t.id ? ' dragging' : ''}${(t.title.length + 5) * 6.3 > (diff(t.start, t.end) + 1) * W - 14 ? ' out' : ''}`}
                  style={{ left: x(t.start), width: (diff(t.start, t.end) + 1) * W - 2 }}
                  title={`${t.title}\n${fmt(t.start)} – ${fmt(t.end)} · ${work(t.start, t.end)} work days${t.ghost ? '' : '\nDrag to move · drag an edge to change the dates (later tasks move with it)'}`}
                  onPointerDown={(e) => startDrag(e, t0, 'move')}>
                  {!t.ghost && <span className="gt-h l" onPointerDown={(e) => startDrag(e, t0, 'start')} />}
                  {t.phase === 'approval' && <span className="gt-dia" aria-hidden="true" />}
                  <span className="gt-bt">{t.title} · {work(t.start, t.end)}d</span>
                  {!t.ghost && <span className="gt-h r" onPointerDown={(e) => startDrag(e, t0, 'end')} />}
                </div>
              </div>,
            ];
          })}
          <div className="gt-lines" style={{ left: 240, width: days.length * W }} aria-hidden="true">
            {s.target && <span className="gt-due" style={{ left: x(plus(s.target, -13)), width: 14 * W }} title="Due window: the last two weeks of the proposal's timeline" />}
            {p.deposit && p.deposit >= from && p.deposit <= to && <span className="gt-line dep" style={{ left: x(p.deposit) + W / 2 }} title="Deposit paid" />}
            {today >= from && today <= to && <span className="gt-line now" style={{ left: x(today) + W / 2 }} />}
            {s.target && <span className="gt-line target" style={{ left: x(s.target) + W }} title="End of the proposal window" />}
            {p.deadline && p.deadline >= from && p.deadline <= to && <span className="gt-line dl" style={{ left: x(p.deadline) + W }} title="Deadline" />}
          </div>
        </div>
      </div>
      <div className="gt-key">
        <span><i className="gt-line-k now" /> today</span>
        {p.deposit && <span><i className="gt-line-k dep" /> deposit paid {fmt(p.deposit)}</span>}
        {s.target && <span><i className="gt-due-k" /> due window</span>}
        <span><i className="gt-dia-k" /> client approval</span>
        <span><i className="gt-line-k target" /> end of the {p.timeline || '4 to 6 weeks'} window</span>
        {p.deadline && <span><i className="gt-line-k dl" /> deadline</span>}
      </div>
    </div>
  );
}
