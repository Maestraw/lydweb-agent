// Draws invoices and receipts. Only their words are stored; the file is made when it is sent, so it takes no storage.
import PDFDocument from 'pdfkit';

const INK = '#18212B', MUTED = '#5B6675', LINE = '#D9DFE6', GREEN = '#1F7A4D', RED = '#B3261E';
/** p: { title, from, where, to: [words], facts: [{ a, b }], items: [{ a, b }], sums: [{ a, b, strong }], stamp: { text, ok }, foot: [words] } */
export function drawPdf(p) {
  return new Promise((done, failed) => {
    const d = new PDFDocument({ size: 'A5', margin: 36, info: { Title: p.title, Author: p.from } }), parts = [], L = 36, W = d.page.width - 72;
    d.on('data', (x) => parts.push(x)); d.on('end', () => done(Buffer.concat(parts))); d.on('error', failed);
    const row = ({ a, b, strong }, muted = true) => {
      d.fontSize(strong ? 12 : 10).font(strong ? 'Helvetica-Bold' : 'Helvetica'); const left = W * 0.56, right = W * 0.42, h = Math.max(d.heightOfString(a, { width: left }), d.heightOfString(b, { width: right }));
      if (d.y + h > d.page.height - 40) d.addPage();
      const y = d.y; d.fillColor(muted && !strong ? MUTED : INK).text(a, L, y, { width: left }); d.fillColor(INK).text(b, L + W - right, y, { width: right, align: 'right' }); d.x = L; d.y = y + h + 6;
    };
    const line = () => { d.moveTo(L, d.y + 2).lineTo(L + W, d.y + 2).lineWidth(0.7).strokeColor(LINE).stroke(); d.y += 12; };
    d.font('Helvetica-Bold').fontSize(17).fillColor(INK).text(p.from, { width: W }); if (p.where) d.font('Helvetica').fontSize(9).fillColor(MUTED).text(p.where, { width: W });
    d.moveDown(1).font('Helvetica-Bold').fontSize(13).fillColor(INK).text(p.title);
    if (p.stamp) d.fontSize(12).fillColor(p.stamp.ok ? GREEN : RED).text(p.stamp.text);
    if (p.to?.length) { d.moveDown(0.6).font('Helvetica').fontSize(10).fillColor(INK); for (const t of p.to) d.text(t, { width: W }); }
    d.moveDown(0.8); (p.facts ?? []).forEach((r) => row(r)); line(); if (p.items?.length) { p.items.forEach((r) => row(r, false)); line(); } (p.sums ?? []).forEach((r) => row(r));
    d.moveDown(1).font('Helvetica').fontSize(9).fillColor(MUTED); for (const t of p.foot ?? []) d.text(t, L, undefined, { width: W, align: 'center' });
    d.end();
  });
}
