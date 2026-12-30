/**
 * PDF text extraction.
 *
 * pdf.js used to be pulled from a CDN by an inline <script> in index.html, which
 * meant PDF imports threw "pdfjsLib is not defined" whenever the CDN was slow,
 * blocked, or the app was running offline as an installed PWA. It is now a local
 * dependency loaded on demand, so it works offline and never blocks first paint.
 *
 * Preserves line breaks and paragraph spacing using PDF text coordinates
 * (`transform[5]` / `hasEOL`) instead of flattening each page into a single line,
 * so exported chats, speaker headings, HUD blocks and Markdown lists survive intact.
 */
interface PdfTextItemLike {
  str?: string;
  hasEOL?: boolean;
  height?: number;
  transform?: number[];
}

export function reconstructPdfPageLines(items: PdfTextItemLike[]): string {
  const lines: string[] = [];
  let currentLine = '';
  let lastY: number | null = null;
  let lastLineHeight = 12;

  const flushLine = () => {
    const trimmed = currentLine.replace(/[ \t]+/g, ' ').trim();
    if (trimmed) {
      lines.push(trimmed);
    }
    currentLine = '';
  };

  for (const item of items) {
    if (typeof item.str !== 'string') continue;
    const rawStr = item.str;
    const y = Array.isArray(item.transform) && typeof item.transform[5] === 'number'
      ? item.transform[5]
      : null;
    const itemHeight =
      typeof item.height === 'number' && item.height > 2
        ? item.height
        : Array.isArray(item.transform) && typeof item.transform[0] === 'number' && Math.abs(item.transform[0]) > 2
        ? Math.abs(item.transform[0])
        : lastLineHeight;

    if (y !== null && lastY !== null) {
      const dy = Math.abs(y - lastY);
      const lineBreakThreshold = Math.max(4, lastLineHeight * 0.55);
      const paragraphThreshold = Math.max(10, lastLineHeight * 1.65);

      if (dy > lineBreakThreshold) {
        flushLine();
        if (dy > paragraphThreshold && lines.length > 0 && lines[lines.length - 1] !== '') {
          lines.push('');
        }
        lastY = y;
        lastLineHeight = itemHeight;
      }
    } else if (y !== null) {
      lastY = y;
      lastLineHeight = itemHeight;
    }

    if (rawStr) {
      if (
        currentLine &&
        !currentLine.endsWith(' ') &&
        !rawStr.startsWith(' ') &&
        !/^[,.;:!?)\]}»”’]/.test(rawStr)
      ) {
        currentLine += ' ';
      }
      currentLine += rawStr;
    }

    if (item.hasEOL) {
      flushLine();
      lastY = null;
    }
  }

  flushLine();
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export async function extractPdfText(data: ArrayBuffer): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  const workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

  const pdf = await pdfjs.getDocument({ data }).promise;
  const pages: string[] = [];
  try {
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      const pageText = reconstructPdfPageLines(content.items as PdfTextItemLike[]);
      if (pageText) {
        pages.push(pageText);
      }
    }
  } finally {
    await pdf.cleanup();
  }
  return pages.join('\n\n');
}
