'use client';
// The projects board. Drag a card to another column to move it; click it to open it in the floating panel.
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function Kanban({ stages, cols, selId }) {
  const router = useRouter();
  const [over, setOver] = useState(null);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState('');

  async function move(id, from, to) {
    if (from === to) return;
    setBusy(id); setErr('');
    const f = new FormData();
    f.set('id', id); f.set('op', 'stage'); f.set('to', to);
    const res = await fetch('/api/projects', { method: 'POST', body: f, headers: { 'x-ajax': '1' } }).catch(() => null);
    const j = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok || j.error) setErr(j.error || 'The card did not move. Try again.');
    setBusy(null);
    router.refresh();
  }

  return (
    <>
      {err && <div className="msg err" style={{ marginBottom: 10 }}>{err}</div>}
      <div className="cols-wrap">
        <div className="cols pcols">
          {stages.map((s, si) => (
            <section
              key={s.key}
              className={`col pcol-${si} ${over === s.key ? 'drop' : ''}`}
              aria-label={s.title}
              onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (over !== s.key) setOver(s.key); }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(null); }}
              onDrop={(e) => {
                e.preventDefault(); setOver(null);
                const [id, from] = (e.dataTransfer.getData('text/x-project') || '').split('|');
                if (id) move(id, from, s.key);
              }}
            >
              <div className="col-h"><h2>{s.title}</h2><span>{cols[s.key].length}</span></div>
              <div className="rule">{s.rule}</div>
              {cols[s.key].map((p) => (
                <a
                  key={p.id}
                  href={`/projects?sel=${p.id}`}
                  draggable
                  onDragStart={(e) => { e.dataTransfer.setData('text/x-project', `${p.id}|${s.key}`); e.dataTransfer.effectAllowed = 'move'; }}
                  className={`card ${p.dueLevel === 'flag' ? 'flag' : ''} ${selId === p.id ? 'sel' : ''} ${busy === String(p.id) ? 'moving' : ''}`}
                >
                  <div className="top">
                    <span className="id">{p.code || '—'}</span>
                    {p.hold ? <span className="badge nudge">On hold</span> : p.dueText && <span className={`badge ${p.dueLevel}`}>{p.dueText}</span>}
                  </div>
                  <div className="nm">{p.name}</div>
                  <div className="rq">{p.who}</div>
                  {(p.total || p.exit) && <div className="ft"><span>{p.total}</span><span>{p.exit}</span></div>}
                </a>
              ))}
              {!cols[s.key].length && <div className="empty">Drop a card here.</div>}
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
