'use client';
import { useState } from 'react';

const PLACE = { start: 'At the start of the job', after: 'After task', after_phase: 'After phase', before: 'Right before task' };

export default function RulesEditor({ initialRules, initialWindows, questions, phases }) {
  const [rules, setRules] = useState(initialRules.map((r) => ({ ...r })));
  const [wins, setWins] = useState(initialWindows.map((w) => ({ ...w })));
  const [msg, setMsg] = useState(null);
  const [dirty, setDirty] = useState(false);
  const set = (i, ch) => { setDirty(true); setMsg(null); setRules((rs) => rs.map((r, k) => (k === i ? { ...r, ...ch } : r))); };
  const titles = [...new Set(rules.map((r) => r.title).filter(Boolean))];
  const q = (key) => questions.find((x) => x.key === key);

  async function send(body) {
    const res = await fetch('/api/gantt/rules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { setMsg({ err: true, t: j.error || 'Couldn’t save.' }); return; }
    setRules(j.rules); setWins(j.windows); setDirty(false); setMsg({ t: 'Saved. New and rebuilt schedules use these rules.' });
  }
  const move = (i, d) => { const j = i + d; if (j < 0 || j >= rules.length) return; setDirty(true); setRules((rs) => { const c = [...rs]; [c[i], c[j]] = [c[j], c[i]]; return c; }); };

  return (
    <div className="stack" style={{ gap: 20 }}>
      <section className="box" style={{ gap: 10 }}>
        <h2 style={{ fontSize: 16 }}>Windows</h2>
        <div className="sub" style={{ fontSize: 13 }}>What each proposal timeline means. The task marked “fills fabrication” stretches so fabrication plus the finish and exit tasks after it take the fabrication weeks.</div>
        <div className="rw-grid">
          <span className="sub">Proposal says</span><span className="sub">Drawings / PM weeks</span><span className="sub">Fabrication weeks</span>
          {wins.map((w, i) => [
            <span key={`t${i}`} style={{ fontSize: 14 }}>{w.timeline}</span>,
            <input key={`d${i}`} className="fi" type="number" min={0} max={20} value={w.design_weeks} onChange={(e) => { setDirty(true); setWins((ws) => ws.map((x, k) => (k === i ? { ...x, design_weeks: e.target.value } : x))); }} aria-label={`${w.timeline} drawings weeks`} />,
            <input key={`f${i}`} className="fi" type="number" min={1} max={40} value={w.fab_weeks} onChange={(e) => { setDirty(true); setWins((ws) => ws.map((x, k) => (k === i ? { ...x, fab_weeks: e.target.value } : x))); }} aria-label={`${w.timeline} fabrication weeks`} />,
          ])}
        </div>
      </section>

      <section className="box" style={{ gap: 10 }}>
        <h2 style={{ fontSize: 16 }}>Rules</h2>
        <div className="sub" style={{ fontSize: 13 }}>Read each row as: when the job has this answer, add this task, this many work days, placed like this. Rows run top to bottom, so a task has to come after the one it follows. If the task it follows isn’t on a job, it follows that task’s phase instead.</div>
        <div className="rr-head"><span>On</span><span>When the answer is</span><span>Add task</span><span>Phase</span><span>Work days</span><span>Placed</span><span /></div>
        {rules.map((r, i) => {
          const qq = q(r.when_key);
          return (
            <div key={r.id ?? `n${i}`} className={`rr${r.active ? '' : ' off'}`}>
              <input type="checkbox" checked={r.active} onChange={(e) => set(i, { active: e.target.checked })} aria-label="Rule on" />
              <div style={{ display: 'flex', gap: 4 }}>
                <select className="fi" value={r.when_key} onChange={(e) => set(i, { when_key: e.target.value, when_val: q(e.target.value)?.opts[0] || '' })} aria-label="Question">
                  <option value="">Every job</option>
                  {questions.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
                </select>
                {qq && <select className="fi" value={r.when_val} onChange={(e) => set(i, { when_val: e.target.value })} aria-label="Answer">{qq.opts.map((o) => <option key={o}>{o}</option>)}</select>}
              </div>
              <input className="fi" value={r.title} onChange={(e) => set(i, { title: e.target.value })} aria-label="Task name" />
              <select className="fi" value={r.phase} onChange={(e) => set(i, { phase: e.target.value })} aria-label="Phase">{Object.entries(phases).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              {r.fill ? <span className="sub" style={{ fontSize: 12 }}>fills fabrication</span>
                : <input className="fi" type="number" min={1} max={120} value={r.days} onChange={(e) => set(i, { days: e.target.value })} aria-label="Work days" />}
              <div style={{ display: 'flex', gap: 4 }}>
                <select className="fi" value={r.place} onChange={(e) => set(i, { place: e.target.value, ref: e.target.value === 'after_phase' ? 'design' : e.target.value === 'start' ? '' : titles[0] || '' })} aria-label="Placed">
                  {Object.entries(PLACE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
                {(r.place === 'after' || r.place === 'before') && <select className="fi" value={r.ref} onChange={(e) => set(i, { ref: e.target.value })} aria-label="Task">{titles.filter((t) => t !== r.title).map((t) => <option key={t}>{t}</option>)}</select>}
                {r.place === 'after_phase' && <select className="fi" value={r.ref} onChange={(e) => set(i, { ref: e.target.value })} aria-label="Phase">{Object.entries(phases).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
              </div>
              <div style={{ display: 'flex', gap: 2 }}>
                <button type="button" className="gt-x" aria-label="Move up" onClick={() => move(i, -1)}>↑</button>
                <button type="button" className="gt-x" aria-label="Move down" onClick={() => move(i, 1)}>↓</button>
                <button type="button" className="gt-x" aria-label="Delete rule" onClick={() => { if (confirm(`Delete the rule "${r.title}"?`)) { setDirty(true); setRules((rs) => rs.filter((_, k) => k !== i)); } }}>×</button>
              </div>
            </div>
          );
        })}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" className="btn" onClick={() => { setDirty(true); setRules((rs) => [...rs, { when_key: '', when_val: '', title: 'New task', phase: 'fab', days: 2, place: 'after_phase', ref: 'fab', fill: false, active: true }]); }}>+ Rule</button>
          <button type="button" className="btn solid" disabled={!dirty} onClick={() => send({ rules, windows: wins })}>Save rules</button>
          <button type="button" className="btn" onClick={() => { if (confirm('Put back the starting rules and windows? Your changes to the rules are lost (schedules already built stay as they are).')) send({ op: 'reset' }); }}>Reset to starting rules</button>
          {msg && <span className={msg.err ? 'gt-late' : 'sub'} style={{ fontSize: 13 }} role="status">{msg.t}</span>}
        </div>
      </section>
    </div>
  );
}
