'use client';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const COLORS = ['#3D6FD8', '#C8321E', '#0F7C72', '#B7791F', '#6A5ACD', '#2F6B45', '#C2477E', '#6B6560'];
const T = (ymd) => new Date(ymd + 'T12:00:00Z');
const fmt = (ymd) => T(ymd).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const read = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

// The calendar grid. Each job's schedule runs through it as a line (toggle per job above the grid).
// Items that belong to a record can be dragged to another day: the record's own date changes and the move is logged.
export default function CalendarGrid({ days, items: initial, lines = [], view, back }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [drag, setDrag] = useState(null);
  const [over, setOver] = useState(null);
  const [open, setOpen] = useState({});
  const [err, setErr] = useState('');
  const [showLines, setShowLines] = useState(true);
  const [hidden, setHidden] = useState([]);
  useEffect(() => { setItems(initial); }, [initial]);
  useEffect(() => { setShowLines(read('cal-lines', true)); setHidden(read('cal-lines-hidden', [])); }, []);
  const toggleAll = () => { const v = !showLines; setShowLines(v); write('cal-lines', v); };
  const toggle = (id) => { const h = hidden.includes(id) ? hidden.filter((x) => x !== id) : [...hidden, id]; setHidden(h); write('cal-lines-hidden', h); };
  const color = (id) => COLORS[id % COLORS.length];

  const byDay = {};
  for (const it of items) (byDay[it.day] ||= []).push(it);
  const weeks = useMemo(() => { const w = []; for (let i = 0; i < days.length; i += 7) w.push(days.slice(i, i + 7)); return w; }, [days]);
  const shownLines = showLines ? lines.filter((l) => !hidden.includes(l.id)) : [];

  async function drop(day) {
    const it = drag; setDrag(null); setOver(null);
    if (!it || !it.move || it.day === day) return;
    setErr('');
    setItems((xs) => xs.map((x) => (x.key === it.key ? { ...x, day } : x)));
    const res = await fetch('/api/calendar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'move', move: it.move, to: day }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(j.error || 'Couldn’t move it.'); setItems(initial); return; }
    router.refresh();
  }
  async function removeShop(it) {
    if (!confirm(`Remove "${it.title}" from the calendar?${it.sub === 'Every week' ? ' (every week)' : ''}`)) return;
    const f = new FormData(); f.set('op', 'shop-del'); f.set('id', String(it.shopId)); f.set('back', back);
    await fetch('/api/calendar', { method: 'POST', body: f });
    router.refresh();
  }

  // The part of a job's line inside one week, with what's going on then.
  const segment = (l, wk) => {
    const a = l.start > wk[0].ymd ? l.start : wk[0].ymd;
    const b = l.end < wk[6].ymd ? l.end : wk[6].ymd;
    if (a > b) return null;
    const c0 = wk.findIndex((d) => d.ymd === a), c1 = wk.findIndex((d) => d.ymd === b);
    const now = l.tasks.filter((t) => t.end >= a && t.start <= b && !t.done).map((t) => t.title);
    const label = l.planned ? (now.length ? now.slice(0, 2).join(' → ') + (now.length > 2 ? ` +${now.length - 2}` : '') : 'done this week') : 'no schedule yet';
    return { c0, c1, label, first: l.start >= wk[0].ymd, last: l.end <= wk[6].ymd };
  };

  const cap = view === 'month' ? 4 : 99;
  return (
    <div className={`cal ${view === 'month' ? 'month' : 'weeks'}`}>
      {lines.length > 0 && (
        <div className="cal-lt" role="group" aria-label="Job timelines">
          <button type="button" className={`cal-lt-all${showLines ? ' on' : ''}`} aria-pressed={showLines} onClick={toggleAll}>Job timelines {showLines ? 'on' : 'off'}</button>
          {showLines && lines.map((l) => (
            <button key={l.id} type="button" className={`cal-lt-chip${hidden.includes(l.id) ? '' : ' on'}`} aria-pressed={!hidden.includes(l.id)} onClick={() => toggle(l.id)} title={`${l.name}\n${fmt(l.start)} – ${fmt(l.end)}${l.planned ? '' : ' (deposit to deadline, no schedule yet)'}`}>
              <i style={{ background: color(l.id) }} />{l.code || l.name.slice(0, 18)}{l.late ? ' · late' : ''}
            </button>
          ))}
        </div>
      )}
      {err && <div className="msg err" role="alert" style={{ marginTop: 0, marginBottom: 8 }}>{err}</div>}
      <div className="cal-head" aria-hidden="true">{WEEK.map((w) => <div key={w}>{w}</div>)}</div>
      <div className="cal-weeks">
        {weeks.map((wk) => {
          const segs = shownLines.map((l) => ({ l, s: segment(l, wk) })).filter((x) => x.s);
          const rows = ['24px', ...segs.map(() => '22px'), 'auto'];
          const lastRow = rows.length;
          return (
            <div key={wk[0].ymd} className="cal-week" style={{ gridTemplateRows: rows.join(' ') }}>
              {wk.map((d, i) => (
                <div key={`bg${d.ymd}`} style={{ gridColumn: i + 1, gridRow: `1 / ${lastRow + 1}` }}
                  className={`cal-day${d.today ? ' today' : ''}${d.past ? ' past' : ''}${d.out ? ' out' : ''}${d.weekend ? ' wknd' : ''}${over === d.ymd ? ' over' : ''}`}
                  onDragOver={(e) => { if (drag?.move) { e.preventDefault(); if (over !== d.ymd) setOver(d.ymd); } }}
                  onDragLeave={() => setOver((o) => (o === d.ymd ? null : o))}
                  onDrop={(e) => { e.preventDefault(); drop(d.ymd); }} />
              ))}
              {wk.map((d, i) => <div key={`dn${d.ymd}`} className={`cal-dn${d.out ? ' out' : ''}${d.today ? ' today' : ''}`} style={{ gridColumn: i + 1, gridRow: 1 }}><span className="cal-wd">{d.wd}</span> {d.label}</div>)}
              {segs.map(({ l, s }, k) => (
                <a key={`ln${l.id}`} href={`/projects?sel=${l.id}`} className={`cal-line${l.planned ? '' : ' unplanned'}${s.first ? ' first' : ''}${s.last ? ' last' : ''}${l.late && s.last ? ' late' : ''}`}
                  style={{ gridColumn: `${s.c0 + 1} / ${s.c1 + 2}`, gridRow: k + 2, '--lc': color(l.id) }}
                  title={`${l.code} ${l.name}\n${fmt(l.start)} – ${fmt(l.end)}${l.deadline ? ` · deadline ${fmt(l.deadline)}` : ''}\nThis week: ${s.label}`}>
                  <b>{l.code || l.name}</b> {s.label}
                </a>
              ))}
              {wk.map((d, i) => {
                const list = byDay[d.ymd] || [];
                const shown = open[d.ymd] ? list : list.slice(0, cap);
                return (
                  <div key={`it${d.ymd}`} className={`cal-items${d.past ? ' past' : ''}${d.out ? ' out' : ''}`} style={{ gridColumn: i + 1, gridRow: lastRow }}
                    onDragOver={(e) => { if (drag?.move) { e.preventDefault(); if (over !== d.ymd) setOver(d.ymd); } }}
                    onDrop={(e) => { e.preventDefault(); drop(d.ymd); }}>
                    {shown.map((it) => {
                      const cls = `ci k-${it.kind}${it.pending ? ' pending' : ''}${it.move ? ' movable' : ''}`;
                      const body = <><span className="ci-t">{it.title}</span>{it.sub ? <span className="ci-s">{it.sub}</span> : null}</>;
                      const dragProps = it.move ? { draggable: true, onDragStart: (e) => { e.dataTransfer.setData('text/plain', it.move); e.dataTransfer.effectAllowed = 'move'; setDrag(it); }, onDragEnd: () => { setDrag(null); setOver(null); } } : {};
                      if (it.href) return <a key={it.key} href={it.href} className={cls} title={`${it.title}${it.sub ? `\n${it.sub}` : ''}${it.move ? '\nDrag to another day to change the date' : ''}`} {...dragProps}>{body}</a>;
                      if (it.kind === 'shop') return <button key={it.key} type="button" className={cls} onClick={() => removeShop(it)} title={`${it.title}\nClick to remove${it.move ? ' · drag to move' : ''}`} {...dragProps}>{body}</button>;
                      return <a key={it.key} href="#timeoff" className={cls} title={it.title}>{body}</a>;
                    })}
                    {list.length > shown.length && <button type="button" className="ci-more" onClick={() => setOpen((o) => ({ ...o, [d.ymd]: true }))}>+{list.length - shown.length} more</button>}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
