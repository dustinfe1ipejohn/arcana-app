export default function manifest() {
  return {
    name: 'ARCANA',
    short_name: 'ARCANA',
    description: 'ARCANA project app',
    start_url: '/leads',
    scope: '/',
    display: 'standalone',
    background_color: '#231F20',
    theme_color: '#231F20',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
