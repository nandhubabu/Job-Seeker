import PDFDocument from 'pdfkit';

export interface PdfSection {
  heading: string;
  lines: Array<{ text: string; bold?: boolean }>;
}

export interface PdfResumeInput {
  name: string;
  subtitle: string;
  contactLine: string;
  sections: PdfSection[];
}

export function generateResumePdfBuffer(input: PdfResumeInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header
    doc.font('Helvetica-Bold').fontSize(20).fillColor('#0f172a').text(input.name || 'Candidate Resume');
    if (input.subtitle) {
      doc.moveDown(0.15).font('Helvetica-Bold').fontSize(11).fillColor('#4338ca').text(input.subtitle);
    }
    if (input.contactLine) {
      doc.moveDown(0.2).font('Helvetica').fontSize(9.5).fillColor('#475569').text(input.contactLine);
    }

    doc.moveDown(0.5);
    const ruleY = doc.y;
    doc.moveTo(48, ruleY).lineTo(doc.page.width - 48, ruleY).lineWidth(1.2).strokeColor('#4338ca').stroke();
    doc.moveDown(0.6);

    for (const sec of input.sections) {
      if (!sec.lines.length) continue;
      if (doc.y > doc.page.height - 90) {
        doc.addPage();
      }
      doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#312e81').text(sec.heading.toUpperCase());
      const secLineY = doc.y + 2;
      doc.moveTo(48, secLineY).lineTo(doc.page.width - 48, secLineY).lineWidth(0.6).strokeColor('#cbd5e1').stroke();
      doc.moveDown(0.4);

      for (const item of sec.lines) {
        doc
          .font(item.bold ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(item.bold ? 9.8 : 9.4)
          .fillColor('#1e293b')
          .text(item.text, { lineGap: 1.5 });
        doc.moveDown(0.15);
      }
      doc.moveDown(0.45);
    }

    doc.end();
  });
}
