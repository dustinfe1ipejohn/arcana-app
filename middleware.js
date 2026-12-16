import { NextResponse } from 'next/server';

// inquire.arcana.work only ever shows the public inquiry form. Every other page of this app
// (leads, clients, settings) stays unreachable on that address.
// log.arcana.work only shows the quick log (and its sign-in page).
export function middleware(req) {
  const host = (req.headers.get('host') || '').toLowerCase();
  const p = req.nextUrl.pathname;
  if (host.startsWith('log.')) {
    if (p.startsWith('/in/')) { const url = req.nextUrl.clone(); url.pathname = '/log' + p; return NextResponse.rewrite(url); }
    if (p === '/log' || p.startsWith('/log/in/') || p.startsWith('/api/log') || p === '/login' || p === '/api/login' || p.startsWith('/_next/')
      || p === '/log.webmanifest' || /^\/(icon|apple-icon|logo)[\w.-]*$/.test(p)) return NextResponse.next();
    const url = req.nextUrl.clone();
    url.pathname = '/log';
    url.search = '';
    return NextResponse.rewrite(url);
  }
  if (!host.startsWith('inquire.')) return NextResponse.next();
  if (p === '/inquire' || p.startsWith('/api/inquire') || p.startsWith('/_next/') || p.startsWith('/inquire/')) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = '/inquire';
  url.search = '';
  return NextResponse.rewrite(url);
}

export const config = { matcher: '/((?!favicon.ico).*)' };
