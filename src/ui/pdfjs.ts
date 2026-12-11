import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PdfjsLike } from '../core/extract.ts';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export const browserPdfjs = pdfjs as unknown as PdfjsLike;

export interface MarkRect { x0: number; y0: number; x1: number; y1: number }

/**
 * Vẽ các trang (0-based) của một PDF vào container dưới dạng canvas.
 * `marks`: vùng (toạ độ PDF) cần tô đỏ + gạch ngang trên từng trang — dòng bị xoá.
 */
export async function renderPagesInto(bytes: Uint8Array, pageIndices: number[], container: HTMLElement, cssWidth = 480, marks?: Map<number, MarkRect[]>) {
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
      const ctx = canvas.getContext('2d');
      for (const m of marks?.get(i) ?? []) {
        if (!ctx) break;
        const [ax, ay] = vp.convertToViewportPoint(m.x0, m.y0) as number[];
        const [bx, by] = vp.convertToViewportPoint(m.x1, m.y1) as number[];
        const x = Math.min(ax, bx), y = Math.min(ay, by), w = Math.abs(bx - ax), h = Math.abs(by - ay);
        ctx.fillStyle = 'rgba(220, 38, 38, 0.18)';
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = 'rgb(220, 38, 38)';
        ctx.lineWidth = Math.max(1.5, scale * 0.8);
        ctx.strokeRect(x, y, w, h);
        ctx.beginPath();
        ctx.moveTo(x, y + h / 2);
        ctx.lineTo(x + w, y + h / 2);
        ctx.stroke();
      }
    }
  } finally {
    await task.destroy();
  }
}
