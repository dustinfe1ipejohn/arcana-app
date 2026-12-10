import { redirect } from 'next/navigation';

// Tickets open in the board's right-hand pane now. Old links (emails, Clients) land there.
export default async function Ticket({ params, searchParams }) {
  const { ref } = await params;
  const sp = await searchParams;
  const q = new URLSearchParams({ sel: ref });
  for (const k of ['ok', 'err']) if (sp[k]) q.set(k, sp[k]);
  redirect(`/leads?${q}`);
}
