import { currentUser } from '../../../../lib/auth.js';
import { taskAct, schedule, GanttError } from '../../../../lib/gantt.js';

// Project schedule edits from the Gantt chart on the project card. JSON in, the job's task list out.
export async function POST(req) {
  const who = await currentUser();
  if (!who) return Response.json({ error: 'Signed out. Reload the page.' }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  try {
    const tasks = await taskAct(b.project, b, who);
    return Response.json({ ok: true, tasks, ...(b.op === 'build' ? { schedule: await schedule(Number(b.project)) } : {}) });
  } catch (e) {
    if (!(e instanceof GanttError)) console.error(e);
    return Response.json({ error: e instanceof GanttError ? e.message : 'Something went wrong; nothing was changed.' }, { status: 400 });
  }
}
