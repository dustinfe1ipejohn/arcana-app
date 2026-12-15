// The proposal as a real PDF (black and white, same letterhead as the intake ticket): scope, totals,
// payments, milestones, terms, and the signature block. Used for the client's "Download PDF" and the
// signed copy emailed to both sides and saved to Dropbox.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { derive, money } from './proposalModel.js';
import { TERMS } from './terms.js';
import { LOGO_PNG } from './logoPng.js';

const latin = (s) => String(s ?? '')
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[…]/g, '...')
  .replace(/×/g, 'x').replace(/·/g, '-').replace(/½/g, '1/2').replace(/¼/g, '1/4').replace(/¾/g, '3/4')
  .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
function wrap(text, font, size, width) {
  const out = [];
  for (const para of latin(text).split('\n')) {
    let line = '';
    for (const w of para.split(/\s+/)) {
      const t = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(t, size) > width && line) { out.push(line); line = w; } else line = t;
    }
    out.push(line);
  }
  return out;
}
const day = (d) => (d ? new Date(d).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' }) : '');
const stamp = (d) => (d ? new Date(d).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' }) + ' ET' : '');

// p: { ref, version, sent_at, status, signed_name, signed_at, data } (data = the version the client was sent)
export async function proposalPdf(p) {
  const d = p.data || {};
  const v = derive(d);
  const doc = await PDFDocument.create();
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await doc.embedPng(Buffer.from(LOGO_PNG, 'base64'));
  const g = (n) => rgb(n, n, n);
  const ink = g(0.067), mute = g(0.33), faint = g(0.54), rule = g(0.8), gridc = g(0.89);
  const W = 612, H = 792, L = 40, R = W - 40;
  const signed = p.status === 'signed';
  const pages = [];
  let page, y;
  const right = (t, x, yy, f, s, c) => page.drawText(t, { x: x - f.widthOfTextAtSize(t, s), y: yy, size: s, font: f, color: c });
  const fit = (t, f, s, w) => { let x = latin(t); if (f.widthOfTextAtSize(x, s) <= w) return x; while (x.length > 1 && f.widthOfTextAtSize(x + '...', s) > w) x = x.slice(0, -1); return x + '...'; };

  const letterhead = (first) => {
    page = doc.addPage([W, H]); pages.push(page);
    const top = H - 36, bh = first ? 104 : 46, by = top - bh;
    page.drawRectangle({ x: L, y: by, width: R - L, height: bh, color: g(1), borderColor: ink, borderWidth: 1.2 });
    for (let gx = L + 12; gx < R; gx += 12) page.drawLine({ start: { x: gx, y: by + 0.6 }, end: { x: gx, y: by + bh - 0.6 }, thickness: 0.5, color: gridc });
    for (let gy = by + 12; gy < by + bh; gy += 12) page.drawLine({ start: { x: L + 0.6, y: gy }, end: { x: R - 0.6, y: gy }, thickness: 0.5, color: gridc });
    if (first) {
      const tw = 132, th = 56, tx = L + 18, ty = by + (bh - th) / 2 + 3;
      page.drawRectangle({ x: tx + 5, y: ty - 5, width: tw, height: th, color: g(1), borderColor: ink, borderWidth: 1 });
      page.drawRectangle({ x: tx, y: ty, width: tw, height: th, color: g(1), borderColor: ink, borderWidth: 1 });
      const lw = tw - 22, lh = lw * logo.height / logo.width;
      page.drawImage(logo, { x: tx + 11, y: ty + (th - lh) / 2, width: lw, height: lh });
      const rx = R - 16;
      right('P R O P O S A L', rx, by + bh - 24, reg, 7, ink);
      right(fit(d.title || 'Proposal', bold, 18, R - L - 200), rx, by + bh - 46, bold, 18, ink);
      const sub = [d.preparedFor && `Prepared for ${d.preparedFor}`, d.billTo && d.billTo !== d.preparedFor && `Bill to ${d.billTo}`, d.showAddress !== false && d.address].filter(Boolean).join('  -  ');
      right(fit(sub, reg, 8.5, R - L - 200), rx, by + bh - 60, reg, 8.5, mute);
      let bx = rx;
      for (const [k, val] of [['Contract', money(v.total)], ['Issued', day(p.sent_at) || 'Draft'], ['Proposal', `${p.ref} - V${p.version || 1}`]]) {
        const vw = Math.max(reg.widthOfTextAtSize(latin(val), 8), bold.widthOfTextAtSize(k.toUpperCase(), 5.5)) + 14;
        bx -= vw;
        page.drawRectangle({ x: bx, y: by + 10, width: vw, height: 24, color: g(1), borderColor: ink, borderWidth: 0.6 });
        page.drawText(k.toUpperCase(), { x: bx + 7, y: by + 25, size: 5.5, font: bold, color: mute });
        page.drawText(latin(val), { x: bx + 7, y: by + 15, size: 8, font: reg, color: ink });
        bx -= 5;
      }
    } else {
      page.drawText('ARCANA', { x: L + 14, y: by + 17, size: 12, font: bold, color: ink });
      right(fit(`${p.ref} - V${p.version || 1}  -  ${d.title || ''}`, reg, 8.5, 380), R - 14, by + 18, reg, 8.5, mute);
    }
    y = by - 24;
  };
  const need = (h) => { if (y - h < 64) letterhead(false); };
  const heading = (t) => {
    need(30);
    page.drawText(t, { x: L, y, size: 7.5, font: bold, color: ink });
    page.drawLine({ start: { x: L + bold.widthOfTextAtSize(t, 7.5) + 6, y: y + 2.5 }, end: { x: R, y: y + 2.5 }, thickness: 0.5, color: rule });
    y -= 16;
  };

  letterhead(true);

  // ---- Scope of work ----
  heading('SCOPE OF WORK');
  for (const ln of v.lines) {
    const tl = wrap(ln.title, bold, 10.5, R - L - 160);
    const bl = ln.bullets.flatMap((b) => wrap(b, reg, 9, R - L - 176).map((x, i) => [x, i === 0]));
    need(tl.length * 14 + bl.length * 12 + 10);
    page.drawText(latin(ln.qty), { x: L, y: y - 1, size: 13, font: reg, color: ink });
    right(money(ln.price), R, y, bold, 10.5, ink);
    const each = ln.price !== ln.unit && ln.unit > 0;
    if (each) right(`${money(ln.unit)} each`, R, y - 13, reg, 8, mute);
    tl.forEach((t, i) => page.drawText(t, { x: L + 52, y: y - i * 14, size: 10.5, font: bold, color: ink }));
    y -= Math.max(tl.length * 14, each && !bl.length ? 18 : 0);
    bl.forEach(([t, first]) => {
      if (first) page.drawCircle({ x: L + 58, y: y + 3, size: 1.4, color: ink });
      page.drawText(t, { x: L + 64, y, size: 9, font: reg, color: mute });
      y -= 12;
    });
    y -= 6;
    page.drawLine({ start: { x: L, y: y + 4 }, end: { x: R, y: y + 4 }, thickness: 0.4, color: rule });
    y -= 8;
  }

  // ---- Totals ----
  need(70);
  const tx = R - 220;
  const tot = (k, val, b = false) => { page.drawText(k, { x: tx, y, size: b ? 10 : 9, font: b ? bold : reg, color: b ? ink : mute }); right(val, R, y, b ? bold : reg, b ? 10 : 9, ink); y -= b ? 16 : 13; };
  tot('Subtotal', money(v.subtotal));
  tot(d.taxExempt ? 'Sales tax (exempt, ST-120)' : 'NYC sales tax (8.875%)', money(v.tax));
  page.drawLine({ start: { x: tx, y: y + 9 }, end: { x: R, y: y + 9 }, thickness: 0.6, color: ink });
  y -= 2;
  tot('Contract total', money(v.total), true);
  y -= 10;

  // ---- Payments and milestones ----
  heading('PAYMENTS');
  v.payments.forEach((pm, i) => {
    need(14);
    page.drawText(latin(pm.label), { x: L, y, size: 9, font: reg, color: ink });
    page.drawText(i === 0 ? (signed ? 'Due now' : 'Due on signing') : 'Due on completion, within 10 days', { x: L + 220, y, size: 8.5, font: reg, color: mute });
    right(money(pm.amount), R, y, bold, 9, ink);
    y -= 14;
  });
  y -= 8;
  heading(`MILESTONES${d.timeline ? `  -  ESTIMATED ${latin(d.timeline).toUpperCase()} FROM SIGNING` : ''}`);
  need(48);
  const n = v.milestones.length, step = (R - L - 40) / Math.max(1, n - 1), my = y - 22;
  page.drawLine({ start: { x: L + 20, y: my }, end: { x: R - 20, y: my }, thickness: 1, color: ink });
  v.milestones.forEach((m, i) => {
    const x = L + 20 + i * step;
    page.drawCircle({ x, y: my, size: 4, color: m.who === 'c' ? ink : g(1), borderColor: ink, borderWidth: 1 });
    const lab = wrap(m.label, bold, 6.5, step - 6);
    lab.forEach((t, j) => page.drawText(t, { x: x - bold.widthOfTextAtSize(t, 6.5) / 2, y: my + 9 + (lab.length - 1 - j) * 8, size: 6.5, font: bold, color: ink }));
    if (m.sub) { const s2 = fit(m.sub, reg, 6.5, step - 4); page.drawText(s2, { x: x - reg.widthOfTextAtSize(s2, 6.5) / 2, y: my - 13, size: 6.5, font: reg, color: mute }); }
  });
  y = my - 30;
  page.drawCircle({ x: L + 4, y: y + 2.5, size: 2.5, color: ink }); page.drawText('Client approval', { x: L + 11, y, size: 6.5, font: reg, color: mute });
  page.drawCircle({ x: L + 80, y: y + 2.5, size: 2.5, color: g(1), borderColor: ink, borderWidth: 0.8 }); page.drawText('ARCANA milestone', { x: L + 87, y, size: 6.5, font: reg, color: mute });
  y -= 22;

  // ---- Acceptance ----
  heading('ACCEPTANCE');
  need(60);
  if (signed) {
    page.drawText(latin(`Accepted and signed electronically by ${p.signed_name}`), { x: L, y, size: 10, font: bold, color: ink }); y -= 14;
    page.drawText(latin(`${stamp(p.signed_at)}  -  Proposal ${p.ref} V${p.version || 1}  -  Contract total ${money(v.total)}`), { x: L, y, size: 8.5, font: reg, color: mute }); y -= 12;
    page.drawText('By signing, the client accepted this proposal and the ARCANA Terms and Conditions that follow.', { x: L, y, size: 8, font: reg, color: mute }); y -= 14;
  } else {
    page.drawText('Not yet signed. Sign at your private proposal link to accept this proposal and the Terms and Conditions.', { x: L, y, size: 8.5, font: reg, color: mute }); y -= 14;
  }

  // ---- Terms (new page, two columns, small) ----
  letterhead(false);
  page.drawText('TERMS AND CONDITIONS', { x: L, y, size: 7.5, font: bold, color: ink });
  y -= 14;
  const colW = (R - L - 18) / 2;
  let col = 0, top = y;
  const tsz = 6.6, lh = 8.2;
  for (const t of TERMS) {
    const lines = wrap(`${t.h} ${t.t}`, reg, tsz, colW);
    for (let i = 0; i < lines.length; i++) {
      if (y < 64) { if (col === 0) { col = 1; y = top; } else { letterhead(false); col = 0; top = y; } }
      const x = L + col * (colW + 18);
      if (i === 0) {
        const h = latin(t.h);
        page.drawText(h, { x, y, size: tsz, font: bold, color: ink });
        page.drawText(lines[0].slice(h.length), { x: x + bold.widthOfTextAtSize(h, tsz), y, size: tsz, font: reg, color: ink });
      } else page.drawText(lines[i], { x, y, size: tsz, font: reg, color: ink });
      y -= lh;
    }
    y -= 3;
  }

  pages.forEach((pg, i) => {
    pg.drawLine({ start: { x: L, y: 42 }, end: { x: R, y: 42 }, thickness: 0.5, color: rule });
    pg.drawText('ARCANA Metals Inc.  -  143 Frost St, Brooklyn NY 11211', { x: L, y: 30, size: 6.5, font: reg, color: faint });
    const t = `${p.ref} V${p.version || 1}${signed ? '  -  SIGNED' : ''}  -  ${i + 1} / ${pages.length}`;
    pg.drawText(t, { x: R - reg.widthOfTextAtSize(t, 6.5), y: 30, size: 6.5, font: reg, color: faint });
  });
  return Buffer.from(await doc.save());
}
