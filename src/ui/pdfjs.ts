import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PdfjsLike } from '../core/extract.ts';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export const browserPdfjs = pdfjs as unknown as PdfjsLike;

/** Vẽ các trang (0-based) của một PDF vào container dưới dạng canvas. */
export async function renderPagesInto(bytes: Uint8Array, pageIndices: number[], container: HTMLElement, cssWidth = 480) {
  container.replaceChildren();
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 });
  const doc = await task.promise;
  try {
    for (const i of pageIndices) {
      const page = await doc.getPage(i + 1);
      const base = page.getViewport({ scale: 1 });
      const scale = (cssWidth / base.width) * Math.min(2, window.devicePixelRatio || 1);
      const vp = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      container.append(canvas);
      await page.render({ canvas, viewport: vp }).promise;
    }
  } finally {
    await task.destroy();
  }
}
