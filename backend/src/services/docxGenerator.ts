import fs from 'node:fs/promises';
import path from 'node:path';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { getEnv } from '../config/env';
import { safeJoinPath, sanitizeFilename } from '../core/security';

export async function saveMarkdownAsDocx(filenameBase: string, markdownContent: string): Promise<string> {
  const env = getEnv();
  const docsDir = path.join(env.storagePath, 'documents');
  const safeName = `${sanitizeFilename(filenameBase)}_${Date.now()}.docx`;
  const targetPath = safeJoinPath(docsDir, safeName);

  const paragraphs: Paragraph[] = [];
  const lines = markdownContent.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      paragraphs.push(new Paragraph({ text: '' }));
      continue;
    }
    if (line.startsWith('# ')) {
      paragraphs.push(
        new Paragraph({
          text: line.slice(2).trim(),
          heading: HeadingLevel.HEADING_1,
        })
      );
    } else if (line.startsWith('## ')) {
      paragraphs.push(
        new Paragraph({
          text: line.slice(3).trim(),
          heading: HeadingLevel.HEADING_2,
        })
      );
    } else if (line.startsWith('### ')) {
      paragraphs.push(
        new Paragraph({
          text: line.slice(4).trim(),
          heading: HeadingLevel.HEADING_3,
        })
      );
    } else if (line.startsWith('- ')) {
      paragraphs.push(
        new Paragraph({
          text: line.slice(2).replace(/\*\*/g, ''),
          bullet: { level: 0 },
        })
      );
    } else {
      paragraphs.push(
        new Paragraph({
          children: [new TextRun(line.replace(/\*\*/g, ''))],
        })
      );
    }
  }

  const doc = new Document({
    sections: [{ children: paragraphs }],
  });

  const buffer = await Packer.toBuffer(doc);
  await fs.writeFile(targetPath, buffer);
  return targetPath;
}
