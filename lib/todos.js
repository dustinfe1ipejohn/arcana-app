// Next steps: a project's to-do list. Saying or typing "next steps …" in a project note adds one to-do per step,
// in the order spoken. On the card they can be reordered, ticked off, and assigned to someone on the team.
import { query } from './db.js';

// Everything after the words "next step(s)" in a note, or null if the note has none.
export function nextStepsText(body) {
  const m = String(body || '').match(/\bnext\s+steps?\b\s*(?:are|is|will be)?\s*[:,.\-–—]?\s*([\s\S]+)/i);
  const rest = m ? m[1].trim() : '';
  return rest.length >= 3 ? rest : null;
}

// Split by hand when Claude can't be reached: numbered items, lines, semicolons, commas, "then", "and then", "also".
export function splitSteps(text) {
  return String(text)
    .replace(/\b(?:first|second|third|fourth|fifth|then|and then|after that|also|finally|lastly|number \w+)\b[,:]?/gi, '|')
    .split(/\||\n|;|,|\.\s+|(?:^|\s)\d+[.)]\s+/)
    .map((s) => s.trim().replace(/^\s*(?:and|to|we need to|need to|we have to|have to)\s+/i, '').replace(/[.\s]+$/, '').replace(/\s+(?:and|then|so)$/i, '').trim())
    .filter((s) => s.length >= 3)
    .map((s) => s[0].toUpperCase() + s.slice(1))
    .slice(0, 20);
}

// Claude turns a run-on voice transcript into short, separate steps, keeping their order. Falls back to splitSteps.
async function claudeSteps(text) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_STEPS_MODEL || 'claude-haiku-5-5', max_tokens: 600,
        messages: [{ role: 'user', content: `A metal and wood fabrication shop owner dictated the next steps for a project. Split them into separate to-do items, in the order spoken. Each item is a short imperative phrase (under 12 words), keeping names, materials and dimensions exactly as said. Don't add steps that weren't said. Reply with a JSON array of strings only.\n\n${text.slice(0, 3000)}` }],
      }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return null;
    const out = (j.content || []).map((c) => c.text || '').join('').match(/\[[\s\S]*\]/);
    const arr = out ? JSON.parse(out[0]) : null;
    return Array.isArray(arr) ? arr.map((s) => String(s).trim().slice(0, 200)).filter(Boolean).slice(0, 20) : null;
  } catch (e) { console.error('next steps', e.message); return null; }
}

// Adds the note's next steps to the project once (a note edited later adds nothing twice). Returns how many.
export async function todosFromNote({ projectId, noteId, body, who }) {
  const text = nextStepsText(body);
  if (!text || !projectId) return 0;
  if (noteId && (await query(`select 1 from project_todos where source_note_id = $1 limit 1`, [noteId])).rows.length) return 0;
  const steps = (await claudeSteps(text)) || splitSteps(text);
  if (!steps.length) return 0;
  const { rows } = await query(`select coalesce(max(sort), 0) as m from project_todos where project_id = $1`, [projectId]);
  let s = Number(rows[0].m);
  for (const step of steps) await query(`insert into project_todos (project_id, body, sort, source_note_id, who) values ($1,$2,$3,$4,$5)`, [projectId, step, ++s, noteId || null, who || null]);
  await query(`insert into project_events (project_id, who, body) values ($1,$2,$3)`, [projectId, who || 'App', `${steps.length} next step${steps.length === 1 ? '' : 's'} added from a note: ${steps.join(' · ')}`.slice(0, 900)]);
  return steps.length;
}

export async function projectTodos(projectId) {
  return (await query(`select id, body, assignee, done, sort from project_todos where project_id = $1 order by done, sort, id`, [projectId])).rows;
}
