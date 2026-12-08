export interface PdfSectionLine {
  text: string;
  bold?: boolean;
}

export interface PdfSection {
  heading: string;
  lines: PdfSectionLine[];
}

export interface PdfResumeInput {
  name: string;
  subtitle?: string;
  contactLine?: string;
  sections: PdfSection[];
}

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN = 48;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const BOTTOM_LIMIT = 56;

function sanitizePdfText(input: string): string {
  return String(input || '')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2022/g, '*')
    .replace(/\s+/g, ' ')
    .replace(/[^\x20-\x7e]/g, ' ')
    .trim();
}

function escapePdfLiteral(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapLine(text: string, fontSize: number, maxWidth: number, bold?: boolean): string[] {
  const cleaned = sanitizePdfText(text);
  if (!cleaned) return [];
  const avgCharWidth = fontSize * (bold ? 0.56 : 0.52);
  const maxChars = Math.max(20, Math.floor(maxWidth / avgCharWidth));
  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (word.length > maxChars) {
        for (let i = 0; i < word.length; i += maxChars) {
          lines.push(word.slice(i, i + maxChars));
        }
        current = '';
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function textCommand(
  fontRef: 'F1' | 'F2',
  fontSize: number,
  x: number,
  y: number,
  rgb: string,
  text: string
): string {
  return `${rgb} rg\nBT\n/${fontRef} ${fontSize.toFixed(1)} Tf\n1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm\n(${escapePdfLiteral(text)}) Tj\nET`;
}

function ruleCommand(x1: number, x2: number, y: number, width: number, rgb: string): string {
  return `${rgb} RG\n${width.toFixed(2)} w\n${x1.toFixed(2)} ${y.toFixed(2)} m\n${x2.toFixed(2)} ${y.toFixed(2)} l\nS`;
}

/**
 * Generates a standards-compliant uncompressed PDF 1.4 buffer with sequential
 * xref offsets so both viewers and legacy pdf.js parsers (pdf-parse) read it cleanly.
 */
export function generateResumePdfBuffer(input: PdfResumeInput): Promise<Buffer> {
  const pages: string[][] = [[]];
  let pageOps = pages[0];
  let y = PAGE_HEIGHT - MARGIN;

  const ensureSpace = (needed: number) => {
    if (y - needed < BOTTOM_LIMIT) {
      pageOps = [];
      pages.push(pageOps);
      y = PAGE_HEIGHT - MARGIN;
    }
  };

  const pushWrapped = (
    text: string,
    opts: { fontSize: number; bold?: boolean; rgb: string; lineHeight: number }
  ) => {
    const wrapped = wrapLine(text, opts.fontSize, CONTENT_WIDTH, opts.bold);
    for (const line of wrapped) {
      ensureSpace(opts.lineHeight);
      pageOps.push(
        textCommand(opts.bold ? 'F2' : 'F1', opts.fontSize, MARGIN, y, opts.rgb, line)
      );
      y -= opts.lineHeight;
    }
  };

  // Header
  pushWrapped(input.name || 'Candidate Resume', {
    fontSize: 20,
    bold: true,
    rgb: '0.059 0.090 0.165',
    lineHeight: 24,
  });

  if (input.subtitle) {
    y -= 2;
    pushWrapped(input.subtitle, {
      fontSize: 11,
      bold: true,
      rgb: '0.263 0.220 0.792',
      lineHeight: 15,
    });
  }

  if (input.contactLine) {
    y -= 2;
    pushWrapped(input.contactLine, {
      fontSize: 9.5,
      bold: false,
      rgb: '0.278 0.333 0.412',
      lineHeight: 13,
    });
  }

  y -= 6;
  ensureSpace(12);
  pageOps.push(ruleCommand(MARGIN, PAGE_WIDTH - MARGIN, y, 1.2, '0.263 0.220 0.792'));
  y -= 16;

  // Sections
  for (const sec of input.sections) {
    if (!sec.lines.length) continue;
    ensureSpace(34);
    pushWrapped(sec.heading.toUpperCase(), {
      fontSize: 10.5,
      bold: true,
      rgb: '0.192 0.180 0.506',
      lineHeight: 13,
    });
    pageOps.push(ruleCommand(MARGIN, PAGE_WIDTH - MARGIN, y + 8, 0.6, '0.796 0.835 0.882'));
    y -= 6;

    for (const item of sec.lines) {
      const size = item.bold ? 9.8 : 9.4;
      pushWrapped(item.text, {
        fontSize: size,
        bold: item.bold,
        rgb: '0.118 0.161 0.231',
        lineHeight: 13.5,
      });
      y -= 2;
    }

    y -= 8;
  }

  const pageRefs: string[] = [];
  const pageAndStreamObjects: string[] = [];

  for (let i = 0; i < pages.length; i++) {
    const pageObjId = 5 + i * 2;
    const streamObjId = 6 + i * 2;
    pageRefs.push(`${pageObjId} 0 R`);

    const content = pages[i].join('\n');
    const contentLen = Buffer.byteLength(content, 'latin1');

    pageAndStreamObjects.push(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${streamObjId} 0 R >>\nendobj\n`
    );
    pageAndStreamObjects.push(
      `${streamObjId} 0 obj\n<< /Length ${contentLen} >>\nstream\n${content}\nendstream\nendobj\n`
    );
  }

  const objects: string[] = [
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`,
    `2 0 obj\n<< /Type /Pages /Kids [${pageRefs.join(' ')}] /Count ${pages.length} >>\nendobj\n`,
    `3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n`,
    `4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n`,
    ...pageAndStreamObjects,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Promise.resolve(Buffer.from(pdf, 'latin1'));
}
