import PDFDocument from "pdfkit";

/**
 * The one layout of every downloadable document (order invoice, sales and purchase order, receipt and refund voucher,
 * plan invoice): logo and title, seller beside the document's details, the parties, a ruled item table, totals, the
 * total in its own band with the amount in words, notes, and the signatory block.
 */

export interface PdfColumn {
  title: string;
  x: number;
  w: number;
  align?: "left" | "right";
}

export interface PdfParty {
  heading: string;
  name: string;
  lines: Array<string | { text: string; bold: boolean }>;
}

export interface PdfDocumentSpec {
  infoTitle: string;
  author: string;
  title: string;
  /** Small lines under the title. */
  notices?: Array<{ text: string; bold?: boolean; size?: number; color?: string }>;
  logo?: Buffer | null | undefined;
  seller: { name: string; lines: string[]; boldLines?: string[] };
  meta: Array<[string, string]>;
  /** One or two blocks: the first on the left, the second on the right. */
  parties: PdfParty[];
  columns: PdfColumn[];
  rows: Array<{ cells: string[]; details?: Record<number, string> }>;
  totals: Array<[string, string]>;
  grand: { label: string; value: string; words?: string | null };
  notes?: Array<{ heading: string; text: string }>;
  signatory?: { declaration: string; name: string; signature?: Buffer | null | undefined } | null;
  footer: string;
}

export const PDF_LEFT = 40;
export const PDF_RIGHT = 555;

export function renderDocument(d: PdfDocumentSpec): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 40, bufferPages: true, info: { Title: d.infoTitle, Author: d.author } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const left = PDF_LEFT;
    const right = PDF_RIGHT;
    const width = right - left;
    const bottom = 790;
    const ink = "#111111";
    const muted = "#5f6368";
    const rule = "#d9dcdf";
    const band = "#f2f4f3";
    let y = 40;

    const line = (value: string, x: number, w: number, o: { bold?: boolean; size?: number; color?: string; align?: "left" | "right" } = {}) => {
      doc.font(o.bold ? "Helvetica-Bold" : "Helvetica").fontSize(o.size ?? 9).fillColor(o.color ?? ink);
      doc.text(value, x, y, { width: w, align: o.align ?? "left" });
      y = doc.y + 1;
    };
    const divider = () => {
      doc.moveTo(left, y).lineTo(right, y).lineWidth(0.7).strokeColor(rule).stroke();
    };
    const ensure = (height: number, onNewPage?: () => void) => {
      if (y + height <= bottom) return;
      doc.addPage();
      y = 40;
      onNewPage?.();
    };
    const image = (buffer: Buffer, x: number, at: number, fit: [number, number]) => {
      try {
        doc.image(buffer, x, at, { fit, valign: "center" });
      } catch {
        // an image pdfkit cannot read is left out
      }
    };

    // Row 1: logo (left), title (right)
    line(d.title, 260, right - 260, { bold: true, size: 20, align: "right" });
    for (const n of d.notices ?? []) line(n.text, 300, right - 300, { align: "right", size: n.size ?? 9, bold: n.bold ?? false, color: n.color ?? ink });
    // The logo takes the same height as the title block beside it, for every store.
    const logoHeight = 32;
    if (d.logo) image(d.logo, left, 41, [200, logoHeight]);
    const headEnd = Math.max(y, 40 + logoHeight);

    // Row 2: seller (left), document details (right)
    const rowTop = headEnd + 16;
    y = rowTop;
    line(d.seller.name, left, 270, { bold: true, size: 12 });
    for (const a of d.seller.lines) line(a, left, 270);
    for (const a of d.seller.boldLines ?? []) line(a, left, 270, { bold: true });
    const sellerEnd = y;

    // Labels, colons and values in three aligned columns, the block ending at the right margin.
    const labelWidth = Math.max(0, ...d.meta.map(([label]) => doc.font("Helvetica").fontSize(9).widthOfString(label)));
    const valueWidth = Math.min(160, Math.ceil(Math.max(0, ...d.meta.map(([, value]) => doc.font("Helvetica-Bold").fontSize(9).widthOfString(value)))) + 1);
    const valueX = right - valueWidth;
    const labelX = valueX - labelWidth - 14;
    y = rowTop;
    for (const [label, value] of d.meta) {
      const at = y;
      line(label, labelX, labelWidth + 2, { color: muted });
      y = at;
      line(":", valueX - 9, 6, { color: muted });
      y = at;
      line(value, valueX, valueWidth, { bold: true });
      y += 2;
    }

    // The parties
    y = Math.max(sellerEnd, y) + 10;
    divider();
    const top = y + 10;
    const block = (p: PdfParty, x: number, align: "left" | "right"): number => {
      y = top;
      line(p.heading, x, 245, { bold: true, size: 8, color: muted, align });
      y += 2;
      line(p.name, x, 245, { bold: true, size: 10, align });
      for (const l of p.lines) line(typeof l === "string" ? l : l.text, x, 245, { align, bold: typeof l !== "string" && l.bold });
      return y;
    };
    const ends = d.parties.slice(0, 2).map((p, i) => block(p, i === 0 ? left : right - 245, i === 0 ? "left" : "right"));
    y = Math.max(top, ...ends) + 12;

    // Items
    const header = () => {
      doc.rect(left, y, width, 26).fill(band);
      doc.font("Helvetica-Bold").fontSize(8).fillColor(ink);
      for (const c of d.columns) doc.text(c.title, c.x, y + 9, { width: c.w, align: c.align ?? "left" });
      y += 26 + 9;
    };
    header();
    for (const { cells, details = {} } of d.rows) {
      const heights = d.columns.map((c, i) => {
        const main = doc.font("Helvetica").fontSize(8.5).heightOfString(cells[i] ?? "", { width: c.w });
        const extra = details[i] ? doc.fontSize(7.5).heightOfString(details[i], { width: c.w }) + 3 : 0;
        return main + extra;
      });
      const height = Math.max(...heights);
      ensure(height + 18, header);
      d.columns.forEach((c, i) => {
        doc.font("Helvetica").fontSize(8.5).fillColor(ink).text(cells[i] ?? "", c.x, y, { width: c.w, align: c.align ?? "left" });
        const detail = details[i];
        if (detail) doc.fontSize(7.5).fillColor(muted).text(detail, c.x, doc.y + 3, { width: c.w, align: c.align ?? "left" });
      });
      y += height + 9;
      divider();
      y += 9;
    }

    // Totals (right)
    ensure(90 + d.totals.length * 17);
    for (const [label, value] of d.totals) {
      const at = y;
      line(label, 330, 130);
      y = at;
      line(value, 450, right - 458, { align: "right" });
      y += 5;
    }
    y += 3;

    // The total in its own band between two rules, the amount in words opposite it
    const words = d.grand.words ?? null;
    const wordsHeight = words ? doc.font("Helvetica").fontSize(9).heightOfString(words, { width: 270 }) : 0;
    const bandHeight = Math.max(34, wordsHeight + 24);
    ensure(bandHeight + 2);
    divider();
    const bandTop = y + 1;
    doc.rect(left, bandTop, width, bandHeight).fill(band);
    if (words) {
      // Label and words are centred together: the label's line, the 1pt gap after it, then the words.
      const labelHeight = doc.font("Helvetica-Bold").fontSize(7.5).heightOfString("AMOUNT IN WORDS", { width: 270 });
      y = bandTop + (bandHeight - labelHeight - 1 - wordsHeight) / 2 + 1.5;
      line("AMOUNT IN WORDS", left + 8, 270, { bold: true, size: 7.5, color: muted });
      line(words, left + 8, 270);
    }
    const totalAt = bandTop + (bandHeight - 9) / 2;
    doc.font("Helvetica-Bold").fontSize(11).fillColor(ink);
    doc.text(d.grand.label, 320, totalAt, { width: 130 });
    doc.text(d.grand.value, 450, totalAt, { width: right - 458, align: "right" });
    y = bandTop + bandHeight + 1;
    divider();

    for (const note of d.notes ?? []) {
      ensure(30 + doc.font("Helvetica").fontSize(8.5).heightOfString(note.text, { width }));
      y += 14;
      line(note.heading, left, width, { bold: true, size: 8, color: muted });
      line(note.text, left, width, { size: 8.5 });
    }

    // Declaration, with the signatory block under it
    if (d.signatory) {
      ensure(130);
      y += 28;
      line("DECLARATION", left, 300, { bold: true, size: 8, color: muted });
      line(d.signatory.declaration, left, 300, { size: 8 });
      y += 8;
      line(`For ${d.signatory.name}`, left, 300, { bold: true });
      if (d.signatory.signature) image(d.signatory.signature, left, y + 2, [140, 34]);
      y += d.signatory.signature ? 39 : 32;
      line("Authorised signatory", left, 300, { size: 8, color: muted });
    }

    // Pinned to the foot of the last page; page numbers on every page of a longer document.
    ensure(14);
    y = bottom - 2;
    line(d.footer, left, width, { size: 7.5, color: muted });
    const pages = doc.bufferedPageRange().count;
    for (let i = 0; pages > 1 && i < pages; i++) {
      doc.switchToPage(i);
      // Below the text area: lift the bottom margin so writing there does not start a new page.
      doc.page.margins.bottom = 0;
      doc.font("Helvetica").fontSize(7.5).fillColor(muted).text(`Page ${i + 1} of ${pages}`, left, 815, { width, align: "right", lineBreak: false });
    }
    doc.end();
  });
}
