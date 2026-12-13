export const metadata = { title: 'Privacy · ARCANA' };

// Public privacy notice. Google's OAuth consent screen links here.
export default function Privacy() {
  return (
    <main style={{ maxWidth: 680, margin: '48px auto', padding: '0 20px', font: '15px/1.6 system-ui, sans-serif', color: '#222' }}>
      <h1 style={{ fontWeight: 500 }}>Privacy</h1>
      <p>Arcana Metals Inc. (143 Frost St, Brooklyn, NY 11211) runs this app for its own business. It is used only by Arcana staff.</p>
      <h2 style={{ fontWeight: 500, fontSize: 18 }}>What we collect</h2>
      <p>When you send a project inquiry we keep what you enter (name, company, phone, email, project details) and any files you upload. Files are stored in Arcana's Dropbox. We use this only to respond to you and to quote and run your project.</p>
      <h2 style={{ fontWeight: 500, fontSize: 18 }}>Google account access</h2>
      <p>Arcana connects its own Gmail account so the app can send inquiry notices, proposals and confirmations, and read inquiries that Arcana staff forward to the app's inquiry address. It reads only those forwarded messages, in Arcana's own mailbox. Google user data is not shared with or sold to anyone, and is not used for advertising or to train AI models. Its use complies with the Google API Services User Data Policy, including the Limited Use requirements.</p>
      <h2 style={{ fontWeight: 500, fontSize: 18 }}>QuickBooks and Dropbox</h2>
      <p>Arcana connects its own QuickBooks Online company to create deposit invoices for signed proposals and check whether they are paid, and its own Dropbox to store project files. These connections are used only for Arcana's own records and are not shared with anyone.</p>
      <h2 style={{ fontWeight: 500, fontSize: 18 }}>Sharing and removal</h2>
      <p>We do not sell or share your information. To see or delete what we hold about you, email <a href="mailto:info@arcana.work">info@arcana.work</a>.</p>
    </main>
  );
}
