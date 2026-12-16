// Who's clocked in, from the time clock (arcana-clock /api/whos-in), for the header badges.
// Never slows or breaks a page: 1.5 s limit, cached 60 s, and an empty list if the clock can't be reached.
const CLOCK = () => (process.env.CLOCK_URL || 'https://arcana-clock.vercel.app').replace(/\/$/, '');

export const initialsOf = (name, all = []) => {
  const parts = String(name).trim().split(/\s+/);
  const two = (parts[0][0] + (parts.length > 1 ? parts.at(-1)[0] : parts[0][1] || '')).toUpperCase();
  const clash = all.filter((n) => n !== name).some((n) => initialsOf(n) === two);
  return clash ? (parts[0].slice(0, 2) + (parts.length > 1 ? parts.at(-1)[0] : '')).replace(/^./, (c) => c.toUpperCase()) : two;
};

export async function teamStatus() {
  const secret = process.env.PROJECTS_FEED_SECRET;
  if (!secret) return [];
  try {
    const res = await fetch(`${CLOCK()}/api/whos-in`, { headers: { Authorization: `Bearer ${secret}` }, next: { revalidate: 60 }, signal: AbortSignal.timeout(1500) });
    if (!res.ok) return [];
    const { team = [] } = await res.json();
    const names = team.map((t) => t.name);
    return team.map((t) => ({ ...t, initials: initialsOf(t.name, names) }));
  } catch { return []; }
}
