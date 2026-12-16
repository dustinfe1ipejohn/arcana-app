import { requireUser } from '../../lib/auth.js';
import LogApp from './LogApp.js';
import './log.css';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Log · ARCANA',
  manifest: '/log.webmanifest',
  appleWebApp: { capable: true, title: 'ARCANA Log', statusBarStyle: 'black-translucent' },
};
export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#0b0524' };

// The quick log: app.arcana.work/log, or log.arcana.work (middleware sends every path there to this page).
export default async function Page() {
  const who = await requireUser('/log');
  return <LogApp who={who} />;
}
