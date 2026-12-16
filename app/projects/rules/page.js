import { requireUser } from '../../../lib/auth.js';
import { rules, windows, PHASES } from '../../../lib/gantt.js';
import { CHECKS } from '../../../lib/proposalModel.js';
import Nav from '../../Nav.js';
import RulesEditor from './RulesEditor.js';
import '../gantt.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Schedule rules · ARCANA' };

// The rules that turn a job's answered questions into its first schedule.
export default async function Rules() {
  const who = await requireUser('/projects/rules');
  const [r, w] = await Promise.all([rules(), windows()]);
  const questions = CHECKS.map((c) => ({ key: c.key, label: c.label, opts: c.opts.map((o) => o[0]) }));
  return (
    <>
      <Nav who={who} active="projects" />
      <div className="bar pad">
        <div className="title"><h1>Schedule rules</h1><div className="sub">How a job’s answered questions become its schedule. Changes apply the next time a schedule is built or rebuilt; schedules already made don’t change.</div></div>
        <a className="btn" href="/projects">Back to projects</a>
      </div>
      <div className="pad" style={{ paddingTop: 16, paddingBottom: 40 }}>
        <RulesEditor initialRules={r} initialWindows={w} questions={questions} phases={PHASES} />
      </div>
    </>
  );
}
