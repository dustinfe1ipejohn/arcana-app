import { UserError } from '../../../lib/leads.js';
import { ipHash, rateLimit, verifyTurnstile, readInquiry, saveInquiry, intakePdf, sendInquiryEmails, readTicket } from '../../../lib/inquiry.js';
import { dropboxReady, expandZips, isZip, moveUploads, putFile, thumbnails } from '../../../lib/dropbox.js';
import { query } from '../../../lib/db.js';

export const runtime = 'nodejs';
export const maxDuration = 60;

// POST /api/inquire: the public inquiry form. Saves first, then emails, so an email
// problem never loses an inquiry.
export async function POST(req) {
  try {
    const form = await req.formData();
    if (form.get('website')) return Response.json({ ok: true, ref: 'INQ' }); // honeypot: bots fill this, people never see it
    const hash = ipHash(req);
    await rateLimit(hash, 'submit');
    // A valid upload ticket means the spam check already passed when the files were uploaded.
    const batch = readTicket(form.get('ticket'));
    if (batch) {
      // One inquiry per ticket.
      const used = await query(`select 1 from form_hits where ip_hash = $1 and kind = 'ticket'`, ['t:' + batch]);
      if (used.rows.length) throw new UserError('This inquiry was already sent. Refresh the page to send another.');
      await query(`insert into form_hits (ip_hash, kind) values ($1, 'ticket')`, ['t:' + batch]);
    } else await verifyTurnstile(form.get('cf-turnstile-response'), req);
    const useDropbox = await dropboxReady();
    const { d, files } = await readInquiry(form, { skipFiles: useDropbox });
    const meta = await saveInquiry(d, files, hash);
    const full = {
      ...meta, fileNames: files.map((f) => f.filename), certName: files.find((f) => f.filename.startsWith('Tax certificate - '))?.filename,
      // Without Dropbox the files are in memory: JPEG and PNG photos go straight into the PDF.
      images: files.filter((f) => /\.(jpe?g|png)$/i.test(f.filename) && !f.filename.startsWith('Tax certificate - '))
        .slice(0, 12).map((f) => ({ name: f.filename, type: /\.png$/i.test(f.filename) ? 'png' : 'jpg', data: f.content })),
    };
    let pdf = null;
    if (useDropbox) {
      // Files went straight to Dropbox; file them under the inquiry number. A Dropbox hiccup
      // must not lose the inquiry, so it is logged and the email goes out without the link.
      try {
        const box = await moveUploads(batch, meta.ref, d.company || d.name);
        full.folderUrl = box.url;
        full.fileNames = box.files.map((f) => f.name);
        if (full.fileNames.some(isZip)) {
          const z = await expandZips(box.intake, full.fileNames, { deadline: Date.now() + 30000 });
          full.fileNames = z.names;
          box.files = z.names.map((name) => ({ name }));
          for (const n of z.notes) await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1, 'App', 'note', $2)`, [meta.id, n]);
        }
        full.certName = full.fileNames.find((n) => n.startsWith('Tax certificate - '));
        await query(`update inquiries set file_names = $1, cert_name = $2, dropbox_folder = $3, dropbox_url = $4 where id = $5`,
          [full.fileNames, full.certName || null, box.folder, box.url, meta.id]);
        full.images = await thumbnails(box.intake, box.files).catch(() => []);
        pdf = await intakePdf(d, full);
        await putFile(box.intake, `${meta.ref}_ticket_v1.pdf`, pdf);
      } catch (e) {
        console.error('Inquiry saved but Dropbox filing failed', meta.ref, e);
      }
    }
    try {
      pdf = pdf || await intakePdf(d, full);
      await sendInquiryEmails(d, full, pdf, files);
      await query(`update inquiries set emailed = true where id = $1`, [meta.id]);
    } catch (e) {
      console.error('Inquiry saved but email failed', meta.ref, e);
      // Put the reason on the ticket so it shows in the app, not just in Vercel's logs.
      await query(`insert into inquiry_events (inquiry_id, who, kind, body) values ($1, 'App', 'note', $2)`,
        [meta.id, `Emails did not send: ${String(e.message || e).slice(0, 300)}`]).catch(() => {});
    }
    return Response.json({ ok: true, ref: meta.ref });
  } catch (e) {
    if (e instanceof UserError) return Response.json({ ok: false, error: e.message }, { status: 400 });
    console.error(e);
    return Response.json({ ok: false, error: 'Something went wrong and nothing was sent. Please try again, or email info@arcana.work.' }, { status: 500 });
  }
}
