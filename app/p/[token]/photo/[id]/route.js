import { clientPhoto } from '../../../../../lib/log.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// A photo on the client's portal page. Only photos marked "show to client" for this proposal's job are served.
export async function GET(req, { params }) {
  const { token, id } = await params;
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token) || !/^\d+$/.test(id)) return new Response('Not found', { status: 404 });
  try {
    const buf = await clientPhoto(token, Number(id), new URL(req.url).searchParams.get('full') === '1');
    if (!buf) return new Response('Not found', { status: 404 });
    return new Response(buf, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600', 'X-Robots-Tag': 'noindex' } });
  } catch (e) { console.error(e); return new Response('Could not load the photo', { status: 502 }); }
}
