import { NextResponse } from 'next/server';

// inquire.arcana.work only ever shows the public inquiry form. Every other page of this app
// (leads, clients, settings) stays unreachable on that address.
export function middleware(req) {
  const host = (req.headers.get('host') || '').toLowerCase();
  if (!host.startsWith('inquire.')) return NextResponse.next();
  const p = req.nextUrl.pathname;
  if (p === '/inquire' || p.startsWith('/api/inquire') || p.startsWith('/_next/') || p.startsWith('/inquire/')) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = '/inquire';
  url.search = '';
  return NextResponse.rewrite(url);
}

export const config = { matcher: '/((?!favicon.ico).*)' };
