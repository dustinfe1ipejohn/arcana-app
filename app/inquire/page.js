import Inquire from './Inquire.js';
import './inquire.css';
import { dropboxReady } from '../../lib/dropbox.js';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Project inquiry · ARCANA',
  description: 'Tell ARCANA about your project. Custom metal and wood fabrication in Brooklyn.',
};
export const viewport = { width: 'device-width', initialScale: 1, themeColor: '#0E1218' };

export default async function Page() {
  // With Dropbox connected, files upload straight there (up to 150 MB each); otherwise 4 MB in total.
  return <Inquire siteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || ''} bigFiles={await dropboxReady()} />;
}
