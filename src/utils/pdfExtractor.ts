import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

let workerConfigured = false;

export function ensurePdfWorker(): void {
  if (!workerConfigured) {
    GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    workerConfigured = true;
  }
}

interface PositionedTextItem {
  str: string;
  x: number;
  y: number;
}

/**
 * Extracts text lines page-by-page from a PDF File or ArrayBuffer in the browser.
 * Preserves table row grouping by clustering text items with similar Y coordinates.
 */
export async function extractPdfPagesText(
  source: File | ArrayBuffer | Uint8Array,
): Promise<string[]> {
  ensurePdfWorker();

  let bytes: Uint8Array;
  if (source instanceof Uint8Array) {
    bytes = source;
  } else if (source instanceof ArrayBuffer) {
    bytes = new Uint8Array(source);
  } else {
    bytes = new Uint8Array(await source.arrayBuffer());
  }

  const loadingTask = getDocument({ data: bytes });
  const doc = await loadingTask.promise;
  const pages: string[] = [];

  try {
    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      const page = await doc.getPage(pageNum);
      const textContent = await page.getTextContent();

      const items: PositionedTextItem[] = [];
      for (const raw of textContent.items) {
        if (!('str' in raw)) {
          continue;
        }
        const trimmed = raw.str.trim();
        if (!trimmed) {
          continue;
        }
        const transform = raw.transform as number[];
        items.push({
          str: raw.str,
          x: transform[4] ?? 0,
          y: transform[5] ?? 0,
        });
      }

      // Group items into lines by Y coordinate (within 3pt tolerance)
      const lines: string[] = [];
      let currentY: number | null = null;
      let currentItems: PositionedTextItem[] = [];

      const flushLine = () => {
        if (currentItems.length === 0) {
          return;
        }
        // Sort left-to-right within the same visual row
        currentItems.sort((a, b) => a.x - b.x);
        const lineText = currentItems
          .map((item) => item.str.trim())
          .filter(Boolean)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (lineText) {
          lines.push(lineText);
        }
        currentItems = [];
      };

      for (const item of items) {
        if (currentY !== null && Math.abs(item.y - currentY) > 3) {
          flushLine();
        }
        if (currentItems.length === 0) {
          currentY = item.y;
        }
        currentItems.push(item);
      }
      flushLine();

      pages.push(lines.join('\n'));
    }
  } finally {
    await loadingTask.destroy();
  }

  return pages;
}
