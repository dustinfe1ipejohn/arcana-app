import { requireUser, people, moneyLeft } from '../../lib/auth.js';
import { projectBoard, getProject, SLOTS, LOG_TAGS, CO_KINDS, changeOrders } from '../../lib/projects.js';
import { dropboxReady, listIntake } from '../../lib/dropbox.js';
import { money, CHECKS, NYC_TAX } from '../../lib/proposalModel.js';
import Nav from '../Nav.js';
import Msg from '../Msg.js';
import { GmailButton, FinderButton, SubX, JobStatsEdit, UploadDrop, ProjectLog, MoneyTimer, NextSteps, ModelShare } from './CardClient.js';
import { actionsFor, reviewsFor } from '../../lib/models.js';
import { projectTodos } from '../../lib/todos.js';
import { listStatus, statusFor } from '../../lib/progress.js';
import { teamStatus } from '../../lib/team.js';
import ProjectGantt from './ProjectGantt.js';
import { schedule } from '../../lib/gantt.js';
import { query } from '../../lib/db.js';
import './gantt.css';
import './card.css';
import '../leads/[ref]/proposal/gen.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Active projects · ARCANA' };

const day = (d) => (d ? new Date(typeof d === 'string' && d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' }) : '');
const when = (d) => new Date(d).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const iso = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
// Date-only columns (deadline, kickoff, next step) come back as midnight UTC: read them as that calendar day.
const dday = (d) => (d ? new Date(`${iso(d)}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }) : '');
const EXIT = { 'Client Pickup': 'Pickup', Delivery: 'Delivery', Installation: 'Install', 'Crated Shipment': 'Ship' };
const WAITING = { us: 'Waiting on us', client: 'Waiting on client', vendor: 'Waiting on vendor' };
const daysTo = (d, today) => (d ? Math.round((new Date(`${iso(d)}T12:00:00`) - today) / 86400000) : null);

// The badges on a row, most urgent first. Each is { level: flag | nudge | ok | info, text }.
function badges(p, today) {
  const out = [];
  if (p.hold) out.push({ level: 'flag', text: 'On hold' });
  if (p.stage === 'done') out.push({ level: 'nudge', text: 'Delivered · balance owed' });
  if (!p.deposit_at && !p.monday_id) out.push({ level: 'nudge', text: 'Deposit due' });
  const nd = daysTo(p.next_due, today);
  if (p.stage !== 'done') {
    if (nd != null && nd < 0) out.push({ level: 'flag', text: `Next step ${-nd}d late` });
    else if (nd != null && nd <= 2) out.push({ level: 'nudge', text: nd === 0 ? 'Next step due today' : `Next step in ${nd}d` });
    if (p.waiting_on) out.push({ level: 'info', text: WAITING[p.waiting_on] });
    const dd = daysTo(p.deadline, today);
    if (dd != null && dd < 0) out.push({ level: 'flag', text: `${-dd}d past deadline` });
    else if (dd != null && dd <= 7) out.push({ level: 'nudge', text: `Deadline in ${dd}d` });
    else if (dd != null) out.push({ level: 'ok', text: `Deadline ${dday(p.deadline)}` });
  }
  const quiet = p.last_at ? Math.floor((today - new Date(p.last_at)) / 86400000) : null;
  if (quiet != null && quiet >= 14) out.push({ level: 'nudge', text: `Quiet ${quiet}d` });
  return out;
}
const RANK = { flag: 0, nudge: 1, info: 2, ok: 3 };
// The wallpaper behind the list: soft diagonal ribbons, lime → red → lilac → blue.
const RIBBONS = 'linear-gradient(115deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0) 40%, rgba(178,86,214,.55) 47%, rgba(0,0,0,0) 54%), linear-gradient(115deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0) 58%, rgba(132,68,206,.45) 64%, rgba(0,0,0,0) 70%), linear-gradient(115deg, #D6EA5C 0%, #E6E25A 11%, #EFA64A 20%, #E8573A 29%, #E6443A 33%, #F0C9BE 41%, #ECD6EA 47%, #C77BE0 53%, #ECD9F0 59%, #B9A3EE 68%, #7E9DEA 77%, #4C74E2 86%, #2C4BD6 95%, #22389F 100%)';

// One list of active jobs. Each row says what happens next, who it's waiting on, and flags what needs attention.
export default async function Projects({ searchParams }) {
  const sp = await searchParams;
  const who = await requireUser('/projects');
  const board = await projectBoard();
  // The next step on each row is the first unfinished task on the job's schedule.
  const nextTask = Object.fromEntries((await query(`select distinct on (project_id) project_id, title, phase, to_char(end_day, 'YYYY-MM-DD') as due
      from project_tasks where not done order by project_id, start_day, sort, id`)).rows.map((r) => [r.project_id, r]));
  const rows = board.rows.map((p) => (nextTask[p.id] ? { ...p, next_step: nextTask[p.id].title, next_due: nextTask[p.id].due, waiting_on: nextTask[p.id].phase === 'approval' ? 'client' : nextTask[p.id].phase === 'material' ? 'vendor' : 'us' } : p));
  const { paid } = board;
  const unlocked = await moneyLeft(who);
  const today = new Date();
  const sel = /^\d+$/.test(sp.sel || '') ? await getProject(Number(sp.sel)) : null;
  const cos = sel ? await changeOrders(sel) : [];
  const todos = sel ? await projectTodos(sel.id) : [];
  const team = sel ? [...new Set([...people(), ...(await teamStatus()).map((t) => t.name)])] : [];
  const sched = sel ? await schedule(sel.id) : null;
  // The phone log (quick log on log.arcana.work and the Log page) for this job, newest first.
  const notes = sel ? (await query(`select id, cid, event_id, at, who, source, status, body, tags, photo_kind, to_char(due_date, 'YYYY-MM-DD') as due from log_notes where thread_kind = 'project' and thread_id = $1 order by at desc limit 60`, [sel.id])).rows : [];
  // Photos posted from the phone's Photos tab, shown as previews on their note in the project log.
  const photos = sel ? (await query(`select id, note_cid, at, who, photo_kind from log_photos where thread_kind = 'project' and thread_id = $1 order by at desc limit 120`, [sel.id])).rows : [];
  // Opens at half width; the maximize button in the card's header switches to full width.
  const wide = sp.wide === '1';
  // Activity over the last 14 days (notes, photos, changes) decides the order of the list.
  const act = Object.fromEntries((await query(`select project_id, count(*)::int as n, max(at) as last from (
      select thread_id as project_id, at from log_notes where thread_kind = 'project' and at > now() - interval '14 days'
      union all select thread_id, at from log_photos where thread_kind = 'project' and at > now() - interval '14 days'
      union all select project_id, at from project_events e where at > now() - interval '14 days'
        and not exists (select 1 from log_notes n where n.event_id = e.id)
    ) a group by project_id`)).rows.map((r) => [r.project_id, r]));
  // Files behind each milestone, from the job's Dropbox folder.
  const files = {};
  // 3D model reviews shared with the client (links, status).
  const revLabel = (r) => ({ ...r, label: r.status === 'open' ? (r.viewed_at ? 'opened, not signed' : 'not opened yet') : actionsFor(r.kind)[r.status]?.label });
  if (sel) {
    files.reviews = (await reviewsFor(sel.id, 'model').catch(() => [])).map(revLabel);
    files.dreviews = (await reviewsFor(sel.id, 'drawings').catch(() => [])).map(revLabel);
  }
  if (sel?.dropbox_folder && (await dropboxReady().catch(() => false))) {
    await Promise.all(Object.entries(SLOTS).map(async ([k, v]) => {
      files[k] = (await listIntake(`${sel.dropbox_folder}/${v.dir}`).catch(() => [])).map((f) => ({ ...f, dir: v.dir }));
    }));
    // The signed proposal PDF is saved at the top of the job's folder.
    files.signed = (await listIntake(sel.dropbox_folder).catch(() => [])).filter((f) => /_signed\.pdf$/i.test(f.name))
      .map((f) => ({ name: f.name, href: `/api/projects/files?id=${sel.id}&path=${encodeURIComponent(f.name)}`, meta: 'PDF' }));
  }
  // Busiest jobs first; jobs on hold always at the bottom.
  const all = rows.map((p) => ({ ...p, b: badges(p, today), act: act[p.id]?.n || 0, actLast: act[p.id]?.last ? new Date(act[p.id].last).getTime() : 0 }));
  // Sub-projects sit right under their job, indented, in number order; a sub-project whose job is already
  // paid shows on its own.
  const ids = new Set(all.map((p) => p.id));
  const kids = {};
  for (const p of all) if (p.parent_id && ids.has(p.parent_id)) (kids[p.parent_id] ||= []).push(p);
  const top = all.filter((p) => !(p.parent_id && ids.has(p.parent_id)))
    .sort((x, y) => Number(!!x.hold) - Number(!!y.hold) || y.act - x.act || y.actLast - x.actLast || String(x.deadline || '9').localeCompare(String(y.deadline || '9')));
  const list = top.flatMap((p) => [p, ...(kids[p.id] || []).sort((a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true })).map((k) => ({ ...k, sub: true }))]);
  // Each tile peels back its slice of one wallpaper as far as the job has come; paid jobs (90 days) sit faded below.
  const paidList = board.paidRows || [];
  const ctx = await listStatus([...list, ...paidList].map((p) => p.id));
  const TH = 84; const SH = 58; const GAP = 8;
  const tops = []; let y = 0;
  for (const p of list) { tops.push(y); y += (p.sub ? SH : TH) + GAP; }
  const total = Math.max(1, y - GAP);
  const tileBg = (prog, i, h = total) => {
    const e = Math.round(prog * 1000) / 10;
    return { backgroundImage: `linear-gradient(90deg, rgba(255,255,255,0) ${Math.max(0, e - 9)}%, #fff ${Math.min(100, e + 9)}%), ${RIBBONS}`,
      backgroundSize: `100% ${h}px`, backgroundPosition: `0 -${h === total ? tops[i] ?? i * (TH + GAP) : i * (TH + GAP)}px`, backgroundRepeat: 'no-repeat' };
  };
  return (
    <>
      <Nav who={who} active="projects" />
      <div className="bar pad">
        <div className="title"><h1>Active projects</h1><div className="sub">{top.length} jobs{list.length > top.length ? ` · ${list.length - top.length} sub-projects` : ''}</div></div>
        <a className="btn solid" href="/projects?new=1">+ New project</a>
      </div>
      <div className="pad"><Msg sp={sp} /></div>
      <div className="pad rb-list">
        {list.map((p, i) => {
          const st = statusFor(p, ctx);
          return (
            <div key={p.id} className={p.sub ? 'rb-subwrap' : 'rb-wrap'}>
              <a href={`/projects?sel=${p.id}`} className={`rb-tile${sel?.id === p.id ? ' sel' : ''}${p.hold ? ' hold' : ''}${p.sub ? ' sub' : ''}`} style={{ height: p.sub ? SH : TH, ...tileBg(st.progress, i) }}
                aria-label={`${p.code || ''} ${p.name}: ${st.happened || 'no updates yet'}${st.next ? `. Next: ${st.next}` : ''}`}>
                <span className="rb-id">
                  <span className="rb-code">{p.code || '—'}{p.repair ? <span className="rb-tag">Repair</span> : null}</span>
                  <span className="rb-nm">{p.name}</span>
                  {!p.sub && <span className="rb-cl">{[p.company, p.client_name].filter(Boolean).join(' · ')}</span>}
                </span>
                <span className="rb-st">
                  {st.happened && <span className="rb-hap">{st.happened}</span>}
                  {st.next && <><span aria-hidden="true">→</span><span className="rb-q">{st.next}</span></>}
                </span>
              </a>
              {p.sub && <SubX id={p.id} code={p.code} name={p.name} />}
            </div>
          );
        })}
        {!list.length && <div className="sub" style={{ fontSize: 14 }}>No active projects yet.</div>}
        {paidList.length > 0 && <div className="rb-div"><span>Paid in full</span><i /></div>}
        {paidList.map((p, i) => (
          <details key={p.id} className="rb-paid">
            <summary className="rb-tile" style={{ height: TH, ...tileBg(1, i % Math.max(1, list.length)) }} aria-label={`${p.code} ${p.name}, paid in full. Open to reopen as a repair`}>
              <span className="rb-id"><span className="rb-code">{p.code || '—'}</span><span className="rb-nm">{p.name}</span><span className="rb-cl">{[p.company, p.client_name].filter(Boolean).join(' · ')}</span></span>
              <span className="rb-st"><span className="rb-q">Paid {p.final_paid_at ? new Date(p.final_paid_at).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' }) : ''}</span></span>
            </summary>
            <form method="post" action="/api/projects" className="rb-pop">
              <input type="hidden" name="id" value={p.id} /><input type="hidden" name="op" value="reopen" />
              <span>Move {p.code} back to active as a <b style={{ fontWeight: 500 }}>Repair</b>?</span>
              <span style={{ display: 'flex', gap: 8 }}><button className="btn tight solid">Yes, reopen</button><a className="btn tight" href="/projects">Cancel</a></span>
            </form>
          </details>
        ))}
        <div className="sub" style={{ fontSize: 13 }}><a href="/projects/paid">All {paid} paid in full</a></div>
      </div>
      {(sel || sp.new) && (
        <>
          <a href="/projects" className="pb-scrim" aria-label="Close" />
          <aside className={`side pb-pane${wide && sel ? ' wide' : ''}`}>{sel ? <Pane p={sel} sched={sched} notes={notes} photos={photos} wide={wide} files={files} unlocked={unlocked} who={who} cos={cos} todos={todos} team={team} /> : <NewProject />}</aside>
        </>
      )}
    </>
  );
}

// Tag and person colors, shared by the log on the card. Blue and orange belong to the partners only.
const TAG_COLORS = {
  Client: ['#5B3FB8', '#EEE9FB'], Material: ['#1F7A4D', '#E4F4EA'], Drawings: ['#0F6E80', '#E1F2F5'], Delivery: ['#B23A15', '#FBE7E0'],
  Quote: ['#8A5A00', '#FBF0D9'], Delivered: ['#14213D', '#E3E7F0'], Issue: ['#A3122B', '#FBE4E8'], 'Cash out': ['#4A5B12', '#EEF3DC'], Supplies: ['#5E5A55', '#EEEBE7'], Office: ['#5E5A55', '#EEEBE7'], 'To do': ['#7A3E8F', '#F4E7F8'],
};
const PERSON_COLORS = [['#2F5FC4', '#E8EEFB'], ['#C2582B', '#FCEDE5'], ['#0F7C72', '#E0F2EF'], ['#7A3E8F', '#F4E7F8']];
const SRC = { voice: 'Voice', text: 'Phone', web: 'Computer', photo: 'Photo' };
const MASK = '$ ••••';

// The milestone line: what's done, what's waiting on the client (diamonds), and the files behind each step.
function milestones(p, sched, files) {
  const k = p.proposal?.checks || {};
  const tasks = sched?.tasks || [];
  const t = (re) => tasks.find((x) => re.test(x.title));
  const doneT = (re) => tasks.some((x) => re.test(x.title) && x.done);
  const ms = [
    { key: 'intake', name: 'Intake ticket', sub: p.ref || '', done: !!p.ref, slot: 'intake', links: p.ref ? [{ name: `Ticket ${p.ref}`, href: `/leads/${p.ref}`, meta: 'opens the ticket' }] : [] },
    { key: 'proposal', name: 'Proposal signed', sub: p.proposal?.signedName || '', done: !!p.proposal?.signedAt, slot: 'proposal',
      links: [...(files.signed || []), ...(p.ref ? [{ name: 'Proposal', href: `/leads/${p.ref}/proposal`, meta: p.proposal ? `V${p.proposal.version}` : '' }] : [])] },
    { key: 'deposit', name: 'Deposit paid', sub: p.deposit_at ? day(p.deposit_at) : 'not yet', done: !!p.deposit_at },
  ];
  const revs = files.reviews || [];
  if (k.drawings === 'By ARCANA' || revs.length || (files.model || []).length) {
    const last = revs[0];
    ms.push({ key: 'model', name: '3D model review', sub: last ? `V${last.version} · ${last.label}` : 'for approval', appr: true,
      done: doneT(/model/i) || revs.some((r) => r.status === 'ok' || r.status === 'mcn'), slot: 'model', upload: 'the .glb model', reviews: revs });
  }
  if (k.samples === 'Samples Needed') ms.push({ key: 'samples', name: 'Samples submitted', sub: 'for approval', appr: true, done: doneT(/approval: samples/i), slot: 'samples', upload: 'sample photos' });
  const drevs = files.dreviews || [];
  if (k.drawings === 'By ARCANA' || drevs.length || (files.drawings || []).length) {
    const last = drevs[0];
    ms.push({ key: 'drawings', name: 'Shop drawings submitted', sub: last ? `V${last.version} · ${last.label}` : 'for approval', appr: true,
      done: doneT(/approval: shop drawings/i) || drevs.some((r) => r.status === 'net' || r.status === 'mcn'), slot: 'drawings', upload: 'shop drawings (PDF, DWG, 3DM)', reviews: drevs });
  }
  if (k.mockup === 'In shop Mockup') ms.push({ key: 'mockup', name: 'Mockup', sub: 'for approval', appr: true, done: doneT(/approval: mockup/i) });
  const fab = t(/^Fabrication$/);
  ms.push({ key: 'fab', name: 'Fabrication', sub: fab ? `starts ${dday(fab.start)}` : '', done: !!fab?.done });
  const ex = tasks.filter((x) => x.phase === 'exit').pop();
  ms.push({ key: 'exit', name: p.exit || 'Goes out', sub: ex ? dday(ex.end) : '', done: p.stage === 'done' });
  return ms.map((m) => ({ ...m, files: m.slot ? files[m.slot] || [] : [] }));
}

function Pane({ p, sched, notes, photos, wide, files, unlocked, who, cos, todos, team }) {
  const pr = p.proposal;
  const hidden = (op) => <><input type="hidden" name="id" value={p.id} /><input type="hidden" name="op" value={op} /></>;
  const shown = (v) => (unlocked > 0 ? v : MASK);
  const days = p.deposit_at ? Math.max(0, Math.floor((Date.now() - new Date(p.deposit_at)) / 86400000)) : null;
  const ms = milestones(p, sched, files);
  const current = ms.findIndex((m) => !m.done);
  const k = pr?.checks || {};
  const stats = CHECKS.filter((c) => !c.internal && (!c.show || c.show(k)) && k[c.key] && (!Array.isArray(k[c.key]) || k[c.key].length))
    .map((c) => [c.label, Array.isArray(k[c.key]) ? k[c.key].join(', ') : k[c.key]]);
  const internal = CHECKS.filter((c) => c.internal && Array.isArray(k[c.key]) && k[c.key].length).map((c) => [c.label, k[c.key].join(', ')]);
  // People get a color in the order they show up (the partners first).
  const names = [...new Set([...people(), ...notes.map((n) => n.who), ...p.events.map((e) => e.who)].filter(Boolean))];
  const colors = Object.fromEntries(names.map((n, i) => [n, { fg: PERSON_COLORS[i % PERSON_COLORS.length][0], bg: PERSON_COLORS[i % PERSON_COLORS.length][1] }]));
  const redact = (body) => (unlocked > 0 ? body : String(body).replace(/(Contract(?: total)?:?\s*)\$?[\d,.]+(\s*→\s*\$?[\d,.]+)?/gi, '$1(hidden)'));
  const KIND = { site: 'Site photos', sample: 'Sample photos', progress: 'Progress photos' };
  const pic = (ph) => ({ id: ph.id, when: when(ph.at) });
  const byNote = {};
  for (const ph of photos) if (ph.note_cid) (byNote[ph.note_cid] ||= []).push(ph);
  const noteCids = new Set(notes.map((n) => n.cid).filter(Boolean));
  // Phone notes are also copied into the job's history; show each once.
  const mirrored = new Set(notes.map((n) => n.event_id).filter(Boolean));
  const entries = [
    ...notes.map((n) => ({ key: `n${n.id}`, at: new Date(n.at), who: n.who, src: n.photo_kind ? KIND[n.photo_kind] || 'Photos' : SRC[n.source] || 'Phone', when: when(n.at), due: n.due ? dday(n.due) : '',
      photos: (byNote[n.cid] || []).slice().reverse().map(pic),
      tags: (n.tags || []).map((t) => ({ n: t, fg: (TAG_COLORS[t] || TAG_COLORS.Supplies)[0], bg: (TAG_COLORS[t] || TAG_COLORS.Supplies)[1] })),
      body: n.status === 'ready' ? n.body : n.status === 'pending' ? 'Voice note, transcribing…' : 'Voice note (transcript failed)' })),
    // Photos whose note isn't in the list (or that came without one) still show, grouped by note.
    ...Object.values(photos.filter((ph) => !ph.note_cid || !noteCids.has(ph.note_cid)).reduce((g, ph) => { const k = ph.note_cid || `p${ph.id}`; (g[k] ||= []).push(ph); return g; }, {}))
      .map((g) => ({ key: `ph${g[0].id}`, at: new Date(g[0].at), who: g[0].who, src: KIND[g[0].photo_kind] || 'Photos', when: when(g[0].at), due: '', tags: [], body: '', photos: g.slice().reverse().map(pic) })),
    ...p.events.filter((e) => !mirrored.has(e.id)).map((e) => ({ key: `e${e.id}`, at: new Date(e.at), who: e.who, src: 'App', when: when(e.at), due: '', tags: [], body: redact(e.body) })),
  ].sort((a, b) => b.at - a.at).map(({ at: _a, ...e }) => e);
  const mailQ = [p.code, p.code ? `label:arcana-${p.code}` : '', p.email ? `from:${p.email}` : ''].filter(Boolean).join(' OR ');
  const lines = pr?.v.lines || [];
  // Final invoice = the proposal's balance payment + every change order (taxed like the job).
  const balance = pr?.v.payments.find((x) => x.key === 'B') || null;
  const coSub = cos.reduce((a, c) => a + c.amount, 0);
  const coTax = pr && !pr.d.taxExempt ? Math.round(coSub * NYC_TAX * 100) / 100 : 0;
  const canQbo = !!(pr?.qboInvoiceId && p.code && balance);
  const finalTotal = Math.round(((balance?.amount || 0) + coSub + coTax) * 100) / 100;

  return (
    <div className="pc stack" style={{ gap: 18 }}>
      <header className={`pc-head${p.hold ? ' hold' : ''}`}>
        <div className="pc-title">
          <span className="pc-code">{p.code || 'No number'}</span>
          <span className="pc-name">{p.name}</span>
          <span className="pc-client">{p.parent ? <>Sub-project of <a href={`/projects?sel=${p.parent.id}`} style={{ color: 'inherit' }}>{p.parent.code} · {p.parent.name}</a></> : [p.company, p.client_name].filter(Boolean).join(' · ')}</span>
        </div>
        <div className="pc-acts">
          {days != null && <span className="pc-days" title={`Deposit paid ${day(p.deposit_at)}`}><b>{days}</b> day{days === 1 ? '' : 's'} since deposit</span>}
          {p.stage === 'done' && (
            <form method="post" action="/api/projects" style={{ display: 'flex', gap: 6 }}>{hidden('stage')}
              <button name="to" value="paid" className="btn tight pc-hbtn solid">Final payment received</button>
              <button name="to" value="fab" className="btn tight pc-hbtn">Not delivered yet</button>
            </form>
          )}
          <details className="pc-pop pc-menu">
            <summary className="btn tight pc-hbtn" aria-label="Project actions">Actions <span aria-hidden="true">▾</span></summary>
            <div className="pc-popc pc-mlist">
              {p.dropbox_folder ? <FinderButton path={p.dropbox_folder} menu /> : null}
              {!p.parent_id && (
                <form method="post" action="/api/projects">{hidden('folder')}
                  <button className="pc-mi" title={p.dropbox_folder ? 'Adds 01_Intake … 05_Photos and the Design folders if any are missing' : 'Makes Family Room/1_Projects/<year>/<job> with all the phase folders'}>
                    {p.dropbox_folder ? 'Fill in Dropbox folders' : 'Make Dropbox folder'}
                  </button>
                </form>
              )}
              <GmailButton q={mailQ || p.name} menu />
              {p.parent_id && (
                <details className="pc-sub">
                  <summary className="pc-mi">Delete sub-project</summary>
                  <form method="post" action="/api/projects" className="pc-subc">{hidden('sub_delete')}
                    <span className="sub" style={{ fontSize: 13 }}>Removes {p.code} · {p.name} and its next steps and log. The job and its other sub-projects stay.</span>
                    <button className="btn tight" style={{ borderColor: '#A8322C', color: '#A8322C' }}>Delete {p.code}</button>
                  </form>
                </details>
              )}
              {!p.parent_id && p.code && (
                <details className="pc-sub">
                  <summary className="pc-mi">Add sub-project</summary>
                  <form method="post" action="/api/projects" className="pc-subc">{hidden('sub_add')}
                    <span className="sub" style={{ fontSize: 12 }}>Each part gets its own row under this job ({p.code}.1, {p.code}.2…).</span>
                    {(p.proposal?.d?.items || []).filter((it) => it.title).map((it, k) => (
                      <label key={k} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
                        <input type="checkbox" name="name" value={it.title} disabled={(p.subs || []).some((x) => x.name === it.title)} />
                        {it.title}{(p.subs || []).some((x) => x.name === it.title) ? <span className="sub" style={{ fontSize: 12 }}> · added</span> : null}
                      </label>
                    ))}
                    <textarea name="name" className="fi" rows={4} placeholder={'One sub-project per line, e.g.\nA - Cellar Level Laundry Room\nB - Ground Floor Entry Hall'} />
                    <span className="sub" style={{ fontSize: 12 }}>Paste a whole list: every line becomes a sub-project, numbered in that order.</span>
                    <button className="btn tight solid">Add</button>
                  </form>
                </details>
              )}
            {!p.final_invoiced_at && p.stage !== 'paid' && (
              <details className="pc-sub">
                <summary className="pc-mi">Change Order</summary>
                <div className="pc-subc">
                  <span className="sub" style={{ fontSize: 12 }}>Change order · adds a line to the final invoice</span>
                  {unlocked > 0 ? Object.entries(CO_KINDS).map(([k, c]) => (
                    <details key={k} className="co-item">
                      <summary>{c.label}</summary>
                      <form method="post" action="/api/projects" className="stack" style={{ gap: 6 }}>{hidden('co_add')}<input type="hidden" name="kind" value={k} />
                        <label className="stack" style={{ gap: 3, fontSize: 12 }}><span className="sub">Line description</span><input name="description" className="fi" defaultValue={c.description} required placeholder="What it's for" /></label>
                        <div style={{ display: 'flex', gap: 6 }}>
                          {k === 'storage'
                            ? <label className="stack" style={{ gap: 3, fontSize: 12, flex: 1 }}><span className="sub">Starts</span><input type="date" name="start_on" className="fi" defaultValue={new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date())} required /></label>
                            : <label className="stack" style={{ gap: 3, fontSize: 12, flex: 1 }}><span className="sub">Qty{c.unit ? ` (${c.unit})` : ''}</span><input name="qty" className="fi" inputMode="decimal" defaultValue={c.qty} required /></label>}
                          <label className="stack" style={{ gap: 3, fontSize: 12, flex: 1 }}><span className="sub">Rate{k === 'storage' ? ' / week' : k === 'drawings' ? ' / hr' : ''}</span><input name="rate" className="fi" inputMode="decimal" defaultValue={c.rate} required /></label>
                        </div>
                        {k === 'storage' && <span className="sub" style={{ fontSize: 12 }}>Counts every started week until the final invoice is issued.</span>}
                        <button className="btn tight solid">Add to final invoice</button>
                      </form>
                    </details>
                  )) : (
                    <form method="post" action="/api/projects" className="stack" style={{ gap: 6 }}>{hidden('unlock')}
                      <span className="sub" style={{ fontSize: 13 }}>Change orders change what the client owes. Type your password to add one.</span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input type="password" name="password" className="fi" required autoComplete="current-password" aria-label={`Password for ${who}`} placeholder="Your password" style={{ flex: 1 }} />
                        <button className="btn tight solid">Unlock 10 min</button>
                      </div>
                    </form>
                  )}
                </div>
              </details>
            )}
            {p.stage === 'done' ? null : (
              <>
                {p.hold ? (
                  <form method="post" action="/api/projects">{hidden('hold')}<button className="pc-mi">Take off hold</button></form>
                ) : (
                  <details className="pc-sub">
                    <summary className="pc-mi">Put on Hold</summary>
                    <form method="post" action="/api/projects" className="pc-subc">{hidden('hold')}
                      <textarea name="note" className="fi" rows={3} required placeholder="Reason it's on hold, e.g. waiting on the client's finish choice" />
                      <button className="btn tight solid">Put on hold</button>
                    </form>
                  </details>
                )}
              </>
            )}
            </div>
          </details>
          <a href={`/projects?sel=${p.id}${wide ? '' : '&wide=1'}`} className="pc-max" aria-label={wide ? 'Half width' : 'Full width'} title={wide ? 'Half width' : 'Full width'}>
            {wide
              ? <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" /></svg>
              : <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" /></svg>}
          </a>
          <a href="/projects" aria-label="Close" className="pc-close">×</a>
        </div>
        {p.hold && <div className="pc-holdline">On hold: {p.hold_note}</div>}
        {p.stage === 'done' && <div className="pc-holdline">Delivered · awaiting final payment</div>}
      </header>

      {lines.length > 0 && (
        <section aria-labelledby="h-scope">
          <h2 id="h-scope" className="pc-h">Scope of work</h2>
          <div className="pc-strip">
            {lines.map((l) => <span key={l.id}><span className="sub">{String(l.qty).replace(/@$/, '')}@</span> <b style={{ fontWeight: 500 }}>{l.title}</b>{l.bullets[0] ? <span className="sub"> · {l.bullets[0]}</span> : null}</span>)}
          </div>
        </section>
      )}

      {pr && (
        <section aria-labelledby="h-stats">
          <div className="pc-hrow"><h2 id="h-stats" className="pc-h">Job statistics{pr.edited ? <span className="sub" style={{ textTransform: 'none', letterSpacing: 0 }}> · changed since signing</span> : null}</h2><JobStatsEdit id={p.id} initial={pr.checks} /></div>
          <div className="pc-strip">
            {stats.map(([l, v]) => <span key={l} className="pc-stat"><span className="sub">{l}</span> {v}</span>)}
            {internal.map(([l, v]) => <span key={l} className="pc-stat"><span className="sub">{l}</span> {v}</span>)}
            {!stats.length && <span className="sub">No answers yet. Use Edit.</span>}
          </div>
        </section>
      )}

      <section aria-labelledby="h-mil">
        <h2 id="h-mil" className="pc-h">Milestones</h2>
        <div className="pc-box">
          <div className="pc-mtop">
            <span className="sub" style={{ fontSize: 12 }}>Hover a milestone for its files · <i className="pc-dk" aria-hidden="true" /> needs client approval{p.deadline ? ` · deadline ${dday(p.deadline)}` : ''}</span>
            
          </div>
          <ol className="ms-row" style={{ gridTemplateColumns: `repeat(${ms.length}, minmax(0, 1fr))`, '--n': ms.length, '--done': Math.max(0, current < 0 ? ms.length - 1 : current - 1) }} aria-label="Job milestones">
            {ms.map((m, i) => {
              const has = m.slot || m.links?.length;
              const sym = m.done ? 'done' : m.appr ? (i === current ? 'appr now' : 'appr') : i === current ? 'now' : '';
              return (
                <li key={m.key} className={`ms${has ? ' has' : ''}${i === 0 ? ' edge-l' : ''}${i === ms.length - 1 ? ' edge-r' : ''}`} tabIndex={has ? 0 : undefined}>
                  <span className={`ms-sym ${sym}`} aria-hidden="true" />
                  <span className="ms-name">{m.appr && <span className="vh">client approval, </span>}{m.name}</span>
                  <span className="ms-sub">{m.sub}</span>
                  {has ? <span className="ms-clip">{m.files.length + (m.links?.length || 0) ? `📎 ${m.files.length + (m.links?.length || 0)}` : m.upload ? '+ upload' : ''}</span> : null}
                  {has ? (
                    <div className="ms-pop" role="group" aria-label={`${m.name} files`}>
                      <div className="ms-card">
                        <h3>{m.name}</h3>
                        {(m.links || []).map((l) => <a key={l.href} className="ms-file" href={l.href} target={l.href.startsWith('/api/') ? '_blank' : undefined} rel="noopener"><span>{l.name}</span><span className="m">{l.meta}</span></a>)}
                        {m.files.map((f) => <a key={f.name} className="ms-file" href={`/api/projects/files?id=${p.id}&path=${encodeURIComponent(`${f.dir}/${f.name}`)}`} target="_blank" rel="noopener"><span>{f.name}</span><span className="m">{day(f.at)}</span></a>)}
                        {!m.files.length && !(m.links || []).length && !m.upload && <span className="sub" style={{ fontSize: 12.5 }}>Nothing here yet.</span>}
                        {m.upload && <UploadDrop id={p.id} slot={m.slot} what={m.upload} can={!!p.dropbox_folder} />}
                        {(m.key === 'model' || m.key === 'drawings') && <ModelShare id={p.id} kind={m.key} email={p.email || ''}
                          files={m.files.filter((f) => (m.key === 'model' ? /\.(glb|gltf)$/i : /\.pdf$/i).test(f.name)).map((f) => f.name)}
                          reviews={(m.reviews || []).map((r) => ({ version: r.version, token: r.token, label: r.label, who: r.reviewer_name, n: Number(r.n), file: r.file_name }))} />}
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      <section className="box" style={{ gap: 10 }} aria-labelledby="h-next">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          <h2 id="h-next" style={{ fontSize: 16 }}>Next steps</h2>
          <span className="sub" style={{ fontSize: 12 }}>Say "next steps" in a voice note to add them</span>
        </div>
        <NextSteps key={p.id} id={p.id} initial={todos} team={team} />
      </section>

      <section className="box" style={{ gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
          <h2 style={{ fontSize: 16 }}>Schedule</h2>
        </div>
        <ProjectGantt key={p.id} initial={sched} />
      </section>

      <div className="pb-grid">
        <section className="box" aria-labelledby="h-plog" style={{ minWidth: 0 }}>
          <h2 id="h-plog" style={{ fontSize: 16 }}>Project log</h2>
          <div className="sub" style={{ fontSize: 12 }}>Everything on this job in one list: notes from the phone (Action Button, voice) and notes typed here.</div>
          <form method="post" action="/api/projects" className="stack" style={{ gap: 8 }}>{hidden('note')}
            <textarea name="note" className="fi" rows={3} placeholder="What happened?" required style={{ resize: 'vertical' }} />
            <div className="pl-tags">
              <span className="sub" style={{ fontSize: 12 }}>Tags</span>
              {LOG_TAGS.map((t) => { const [fg, bg] = TAG_COLORS[t] || TAG_COLORS.Supplies; return <label key={t} className="pl-pick" style={{ color: fg, background: bg }}><input type="checkbox" name="tag" value={t} style={{ accentColor: fg }} />{t}</label>; })}
              <button className="btn tight solid" style={{ marginLeft: 'auto' }}>Log it</button>
            </div>
          </form>
          <ProjectLog entries={entries} colors={colors} />
        </section>

        <div className="stack" style={{ gap: 16, minWidth: 0 }}>
          <section className="box">
            <h2 style={{ fontSize: 16 }}>Job</h2>
            <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '6px 12px', fontSize: 14 }}>
              <span className="sub">Contract</span>
              <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                {p.total ? shown(money(Number(p.total))) : '—'}
                {unlocked > 0 ? <MoneyTimer seconds={unlocked} /> : p.total ? <span className="pc-pill">🔒 Hidden · unlock in Edit details</span> : null}
              </span>
              {pr && <><span className="sub">With tax</span><span>{shown(money(pr.v.total))}</span>
                <span className="sub">Payments</span><span style={{ fontSize: 13 }}>{pr.v.payments.map((x) => `${x.label} ${shown(money(x.amount))}`).join(' · ')}</span></>}
              {(cos.length > 0 || p.final_invoiced_at || canQbo) && <><span className="sub">Final invoice</span>
                <div className="stack" style={{ gap: 4, fontSize: 13 }}>
                  {balance && <div className="co-line"><span>Balance per proposal</span><span>{shown(money(balance.amount))}</span></div>}
                  {cos.map((c) => (
                    <details key={c.id} className="co-line-d">
                      <summary className="co-line"><span>{c.description} <span className="sub">· {c.kind === 'storage' ? `${c.qty} wk${c.qty === 1 ? '' : 's'} from ${dday(c.start_on)}${c.running ? ', counting' : ''}` : `${c.qty}${CO_KINDS[c.kind]?.unit ? ` ${CO_KINDS[c.kind].unit}` : ''}`} @ {shown(money(c.rate))}</span></span><span>{shown(money(c.amount))}</span></summary>
                      {unlocked > 0 && !p.final_invoiced_at && (
                        <form method="post" action="/api/projects" className="stack" style={{ gap: 6, padding: '6px 0 8px' }}>{hidden('co_edit')}<input type="hidden" name="co" value={c.id} />
                          <input name="description" className="fi" defaultValue={c.description} required aria-label="Line description" />
                          <div style={{ display: 'flex', gap: 6 }}>
                            {c.kind === 'storage'
                              ? <input type="date" name="start_on" className="fi" defaultValue={c.start_on} aria-label="Storage starts" style={{ flex: 1 }} />
                              : <input name="qty" className="fi" inputMode="decimal" defaultValue={c.qty} aria-label="Quantity" style={{ flex: 1 }} />}
                            <input name="rate" className="fi" inputMode="decimal" defaultValue={c.rate} aria-label="Rate" style={{ flex: 1 }} />
                          </div>
                          <div style={{ display: 'flex', gap: 6 }}><button className="btn tight solid">Save line</button><button name="remove" value="1" className="btn tight">Remove</button></div>
                        </form>
                      )}
                    </details>
                  ))}
                  {coTax > 0 && <div className="co-line"><span className="sub">Tax on change orders</span><span>{shown(money(coTax))}</span></div>}
                  <div className="co-line" style={{ fontWeight: 500, borderTop: '1px solid var(--line)', paddingTop: 4 }}><span>{balance ? 'Final invoice total' : 'Change orders total'}</span><span>{shown(money(finalTotal))}</span></div>
                  {p.final_qbo_id ? (
                    <div className="sub" style={{ fontSize: 12 }}>
                      Invoice {p.final_qbo_no} made in QuickBooks {day(p.final_invoiced_at)}{p.final_qbo_total != null ? ` · ${shown(money(Number(p.final_qbo_total)))} with tax` : ''} · not emailed by the app ·{' '}
                      <a href={`https://app.qbo.intuit.com/app/invoice?txnId=${encodeURIComponent(p.final_qbo_id)}`} target="_blank" rel="noreferrer">Open in QuickBooks ↗</a>
                    </div>
                  ) : unlocked > 0 && (p.final_invoiced_at ? (
                    <form method="post" action="/api/projects" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>{hidden('final_invoiced')}
                      <span className="sub">Issued by hand {day(p.final_invoiced_at)}</span><button name="undo" value="1" className="btn tight">Not sent yet</button>
                    </form>
                  ) : canQbo ? (
                    <div className="stack" style={{ gap: 6 }}>
                      <details className="co-line-d">
                        <summary className="btn tight solid" style={{ display: 'inline-flex' }}>Create invoice B in QuickBooks</summary>
                        <form method="post" action="/api/projects" className="stack" style={{ gap: 6, padding: '8px 0' }}>{hidden('final_create')}
                          <span style={{ fontSize: 13 }}>Creates <b>{p.code}-B</b> for the balance{cos.length ? ` + ${cos.length} change order${cos.length === 1 ? '' : 's'}` : ''}, about {shown(money(finalTotal))} (QuickBooks works out the tax), billed to the same customer as the deposit invoice. It is <b>not emailed</b>: send it from QuickBooks. Storage stops counting and no more change orders can be added.</span>
                          <div><button className="btn tight solid">Yes, create {p.code}-B</button></div>
                        </form>
                      </details>
                      <form method="post" action="/api/projects">{hidden('final_invoiced')}<button className="btn tight" style={{ fontSize: 12 }}>Made it by hand? Mark issued</button></form>
                    </div>
                  ) : (
                    <form method="post" action="/api/projects" style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>{hidden('final_invoiced')}
                      <button className="btn tight">Final invoice issued</button><span className="sub" style={{ fontSize: 12 }}>This job's deposit wasn't invoiced by the app: make B by hand in QuickBooks with these lines, then mark it here (stops storage).</span>
                    </form>
                  ))}
                </div></>}
              <span className="sub">Deposit</span><span>{p.deposit_at ? day(p.deposit_at) : '—'}</span>
              <span className="sub">Kickoff</span><span>{p.kickoff ? dday(p.kickoff) : '—'}</span>
              <span className="sub">Timeline</span><span>{pr?.d.timeline || '—'}</span>
              <span className="sub">Deadline</span>
              <form method="post" action="/api/projects" style={{ display: 'flex', gap: 6 }}>{hidden('deadline')}<input type="date" name="deadline" defaultValue={iso(p.deadline)} className="fi" style={{ padding: '2px 6px', width: 'auto', minHeight: 32 }} /><button className="btn tight">Set</button></form>
              <span className="sub">Goes out by</span><span>{p.exit || '—'}</span>
              <span className="sub">Address</span><span>{p.address || pr?.d.address || '—'}</span>
              {pr && <><span className="sub">Signed</span><span>{pr.signedName} · {day(pr.signedAt)} · V{pr.version}</span></>}
            </div>
            <details className="pedit">
              <summary className="btn tight" style={{ display: 'inline-flex' }}>Edit details</summary>
              {unlocked > 0 ? (
                <form method="post" action="/api/projects" className="stack" style={{ gap: 10, marginTop: 10 }}>
                  {hidden('edit')}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    {[['code', 'Project number', p.code], ['name', 'Job name', p.name], ['company', 'Company', p.company], ['client_name', 'Contact name', p.client_name],
                      ['email', 'Email', p.email], ['phone', 'Phone', p.phone], ['total', 'Contract total', p.total != null ? String(Number(p.total)) : '']].map(([key, l, v]) => (
                      <label key={key} className="stack" style={{ gap: 4, fontSize: 13 }}><span className="sub">{l}</span><input name={key} className="fi" defaultValue={v || ''} required={key === 'name'} /></label>
                    ))}
                    <label className="stack" style={{ gap: 4, fontSize: 13 }}><span className="sub">Goes out by</span>
                      <select name="exit" className="fi" defaultValue={p.exit || ''}><option value="">—</option><option>Client Pickup</option><option>Delivery</option><option>Installation</option><option>Crated Shipment</option></select>
                    </label>
                    <label className="stack" style={{ gap: 4, fontSize: 13 }}><span className="sub">Deposit paid</span><input type="date" name="deposit_at" className="fi" defaultValue={p.deposit_at ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(p.deposit_at)) : ''} /></label>
                    <label className="stack" style={{ gap: 4, fontSize: 13 }}><span className="sub">Kickoff</span><input type="date" name="kickoff" className="fi" defaultValue={iso(p.kickoff)} /></label>
                    <label className="stack" style={{ gap: 4, fontSize: 13 }}><span className="sub">Deadline</span><input type="date" name="deadline" className="fi" defaultValue={iso(p.deadline)} /></label>
                  </div>
                  <label className="stack" style={{ gap: 4, fontSize: 13 }}><span className="sub">Project address</span><input name="address" className="fi" defaultValue={p.address || ''} /></label>
                  <div className="sub" style={{ fontSize: 12 }}>The time clock shows this job as "{p.code || 'number'} - {p.company || p.client_name || 'Company'} | {p.name}" and updates within 5 minutes. Changes are logged.</div>
                  <div style={{ display: 'flex', gap: 8 }}><button className="btn tight solid">Save changes</button></div>
                </form>
              ) : (
                <form method="post" action="/api/projects" className="stack" style={{ gap: 8, marginTop: 10 }}>{hidden('unlock')}
                  <span className="sub" style={{ fontSize: 13 }}>Type your password to show the contract amounts and edit the details for {10} minutes.</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input type="password" name="password" className="fi" required autoComplete="current-password" aria-label={`Password for ${who}`} placeholder="Your password" style={{ flex: 1 }} />
                    <button className="btn tight solid">Unlock 10 min</button>
                  </div>
                </form>
              )}
            </details>
          </section>
          {pr && (pr.hours.length > 0 || pr.internalNotes) && (
            <section className="box">
              <h2 style={{ fontSize: 16 }}>Hours estimate and internal notes</h2>
              {pr.hours.filter((h) => h.label || h.hrs).map((h) => <div key={h.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5 }}><span>{h.label}</span><span>{h.hrs} h</span></div>)}
              {pr.internalNotes && <div style={{ whiteSpace: 'pre-wrap', fontSize: 13.5 }}>{pr.internalNotes}</div>}
            </section>
          )}
          {!pr && <div className="sub" style={{ fontSize: 13 }}>No proposal in the app for this job{p.monday_id ? ' (imported from Monday).' : '.'}</div>}
        </div>
      </div>
    </div>
  );
}

function NewProject() {
  const row = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 };
  const f = (name, label, props = {}) => (
    <label className="stack" style={{ gap: 4, fontSize: 13 }}><span className="sub">{label}</span><input name={name} className="fi" {...props} /></label>
  );
  return (
    <form method="post" action="/api/projects" className="stack" style={{ gap: 16 }}>
      <input type="hidden" name="op" value="create" />
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <div className="stack" style={{ gap: 4 }}><span className="sub">Add a job by hand</span><div style={{ fontSize: 22, fontWeight: 500 }}>New project</div></div>
        <a href="/projects" aria-label="Close" style={{ fontSize: 18, textDecoration: 'none', color: 'var(--ink)' }}>×</a>
      </div>
      <section className="box">
        <h2 style={{ fontSize: 16 }}>Job</h2>
        <div style={row}>
          {f('code', 'Project number (leave empty for the next one)', { inputMode: 'numeric', placeholder: 'e.g. 26786', pattern: '\\d{5}' })}
          {f('name', 'Job name', { required: true, placeholder: 'e.g. Power Station Rail Milling' })}
          {f('total', 'Contract total', { inputMode: 'decimal', placeholder: '$' })}
          <label className="stack" style={{ gap: 4, fontSize: 13 }}><span className="sub">Goes out by</span>
            <select name="exit" className="fi" defaultValue=""><option value="">—</option><option>Client Pickup</option><option>Delivery</option><option>Installation</option><option>Crated Shipment</option></select>
          </label>
          {f('kickoff', 'Kickoff', { type: 'date' })}
          {f('deadline', 'Deadline', { type: 'date' })}
        </div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}><input type="checkbox" name="deposit_paid" defaultChecked /> Deposit already paid</label>
      </section>
      <section className="box">
        <h2 style={{ fontSize: 16 }}>Client</h2>
        <div style={row}>
          {f('company', 'Company')}
          {f('client_name', 'Contact name')}
          {f('email', 'Email', { type: 'email' })}
          {f('phone', 'Phone', { type: 'tel' })}
        </div>
        {f('address', 'Project address')}
      </section>
      <section className="box">
        <h2 style={{ fontSize: 16 }}>Next step</h2>
        <input name="next_step" className="fi" placeholder="What has to happen next to keep this moving?" />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="sub" style={{ fontSize: 13 }}>Waiting on</span>
          {[['us', 'Us'], ['client', 'Client'], ['vendor', 'Vendor']].map(([v, l]) => (
            <label key={v} className="pill"><input type="radio" name="waiting_on" value={v} /><span style={{ minHeight: 30 }}>{l}</span></label>
          ))}
          <span className="sub" style={{ fontSize: 13, marginLeft: 8 }}>By</span>
          <input type="date" name="next_due" className="fi" style={{ padding: '2px 6px', width: 'auto' }} />
        </div>
      </section>
      <div><button className="btn solid">Add project</button></div>
    </form>
  );
}
