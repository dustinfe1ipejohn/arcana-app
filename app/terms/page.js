export const metadata = { title: 'Terms · ARCANA' };

// Public terms of use for this app. Intuit's app settings link here (as the end-user license agreement).
export default function Terms() {
  return (
    <main style={{ maxWidth: 680, margin: '48px auto', padding: '0 20px', font: '15px/1.6 system-ui, sans-serif', color: '#222' }}>
      <h1 style={{ fontWeight: 500 }}>Terms of use</h1>
      <p>This app is built and run by Arcana Metals Inc. (143 Frost St, Brooklyn, NY 11211) for its own business. Only Arcana staff can sign in. It is not offered, sold or licensed to anyone else.</p>
      <h2 style={{ fontWeight: 500, fontSize: 18 }}>Clients</h2>
      <p>Clients use it only to send an inquiry and to view, download and sign the proposals Arcana sends them. A signed proposal is governed by the terms printed in that proposal.</p>
      <h2 style={{ fontWeight: 500, fontSize: 18 }}>Connected services</h2>
      <p>The app connects to Arcana's own Google, QuickBooks Online and Dropbox accounts, as described in the <a href="/privacy">privacy notice</a>. Arcana can disconnect any of them at any time.</p>
      <h2 style={{ fontWeight: 500, fontSize: 18 }}>Contact</h2>
      <p><a href="mailto:info@arcana.work">info@arcana.work</a></p>
    </main>
  );
}
