'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// The calendar grid. Items that belong to a record can be dragged to another day: the record's own date changes
// (project deadline or next step, lead's needed-by, log note's date) and the move is written in its history.
export default function CalendarGrid({ days, items: initial, view, back }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [drag, setDrag] = useState(null);
  const [over, setOver] = useState(null);
  const [open, setOpen] = useState({});
  const [err, setErr] = useState('');
  useEffect(() => { setItems(initial); }, [initial]);

  const byDay = {};
  for (const it of items) (byDay[it.day] ||= []).push(it);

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

  const cap = view === 'month' ? 4 : 99;
  return (
    <div className={`cal ${view === 'month' ? 'month' : 'weeks'}`}>
      {err && <div className="msg err" role="alert" style={{ marginTop: 0, marginBottom: 8 }}>{err}</div>}
      <div className="cal-head" aria-hidden="true">{WEEK.map((w) => <div key={w}>{w}</div>)}</div>
      <div className="cal-grid">
        {days.map((d) => {
          const list = byDay[d.ymd] || [];
          const shown = open[d.ymd] ? list : list.slice(0, cap);
          return (
            <div key={d.ymd} className={`cal-day${d.today ? ' today' : ''}${d.past ? ' past' : ''}${d.out ? ' out' : ''}${d.weekend ? ' wknd' : ''}${over === d.ymd ? ' over' : ''}`}
              onDragOver={(e) => { if (drag?.move) { e.preventDefault(); if (over !== d.ymd) setOver(d.ymd); } }}
              onDragLeave={() => setOver((o) => (o === d.ymd ? null : o))}
              onDrop={(e) => { e.preventDefault(); drop(d.ymd); }}>
              <div className="cal-dn"><span className="cal-wd">{d.wd}</span> {d.label}</div>
              <div className="cal-items">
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
            </div>
          );
        })}
      </div>
    </div>
  );
}
