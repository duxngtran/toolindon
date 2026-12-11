/**
 * Đọc PDF → PageLayout[] (chữ + đường kẻ ngang).
 * pdfjs được truyền vào để dùng được cả trên trình duyệt (bản thường + worker)
 * lẫn Node (bản legacy) trong test.
 */
import { PDFDocument } from 'pdf-lib';
import { IDENTITY, interpret, type FormResolver } from './contentStream.ts';
import { formResolver, getPageContent } from './pdfStreams.ts';
import type { HLine, PageLayout, Rect, TextItem } from './types.ts';

export interface PdfjsLike {
  getDocument(src: { data: Uint8Array; verbosity?: number; isEvalSupported?: boolean }): {
    promise: Promise<{
      numPages: number;
      getPage(n: number): Promise<{
        view: number[];
        getTextContent(): Promise<{ items: unknown[] }>;
        cleanup?: () => void;
      }>;
    }>;
    destroy(): Promise<void>;
  };
}

interface RawItem { str?: string; transform?: number[]; width?: number }

/** Mẩu chữ pdfjs → TextItem (toạ độ PDF). */
export function textItemsOf(raw: unknown[]): TextItem[] {
  const items: TextItem[] = [];
  for (const r of raw as RawItem[]) {
    if (!r.str || !r.transform) continue;
    const t = r.transform;
    items.push({
      str: r.str, x: t[4], y: t[5], w: r.width ?? 0, fs: Math.hypot(t[2], t[3]),
      rotated: Math.abs(t[1]) > 1e-3 || Math.abs(t[2]) > 1e-3,
    });
  }
  return items;
}

/** Đọc nhanh chỉ phần chữ (không phân tích nét vẽ) — để nhận sàn khi vừa thả file. */
export async function extractTextLayouts(bytes: Uint8Array, fileIndex: number, pdfjs: PdfjsLike): Promise<PageLayout[]> {
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0, isEvalSupported: false });
  const pdf = await task.promise;
  const out: PageLayout[] = [];
  try {
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const [vx0, vy0, vx1, vy1] = page.view;
      out.push({ fileIndex, pageIndex: p - 1, width: vx1 - vx0, height: vy1 - vy0, items: textItemsOf((await page.getTextContent()).items), hLines: [] });
      page.cleanup?.();
    }
  } finally {
    await task.destroy();
  }
  return out;
}

type Paths = ReturnType<typeof interpret>['paths'];

export function thinHorizontalLines(content: Uint8Array, resolve?: FormResolver, paths?: Paths): HLine[] {
  return (paths ?? interpret(content, IDENTITY, resolve).paths)
    .filter((p) => p.op !== 'Do' && p.op !== 'BI' && p.y1 - p.y0 < 1.5 && p.x1 - p.x0 > 3)
    .map((p) => ({ x0: p.x0, x1: p.x1, y0: p.y0, y1: p.y1 }));
}

/** Khung bao mọi nét vẽ/ảnh, bỏ các hình phủ gần hết trang (nền trắng). */
export function contentBoxOf(paths: Paths, w: number, h: number): Rect | undefined {
  let box: Rect | undefined;
  for (const p of paths) {
    if ((p.x1 - p.x0) * (p.y1 - p.y0) > w * h * 0.85) continue;
    const x0 = Math.max(0, p.x0), y0 = Math.max(0, p.y0), x1 = Math.min(w, p.x1), y1 = Math.min(h, p.y1);
    if (x1 <= x0 && y1 <= y0) continue;
    box = box
      ? { x0: Math.min(box.x0, x0), y0: Math.min(box.y0, y0), x1: Math.max(box.x1, x1), y1: Math.max(box.y1, y1) }
      : { x0, y0, x1, y1 };
  }
  return box;
}

export async function extractLayouts(bytes: Uint8Array, fileIndex: number, pdfjs: PdfjsLike): Promise<PageLayout[]> {
  // pdfjs có thể "chiếm" buffer → truyền bản sao
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0, isEvalSupported: false });
  const pdf = await task.promise;
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const libPages = doc.getPages();
  const out: PageLayout[] = [];
  try {
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const [vx0, vy0, vx1, vy1] = page.view;
      const items = textItemsOf(tc.items);
      const libPage = libPages[p - 1];
      const paths = libPage ? interpret(getPageContent(doc, libPage), IDENTITY, formResolver(doc, libPage.node.Resources())).paths : [];
      out.push({
        fileIndex,
        pageIndex: p - 1,
        width: vx1 - vx0,
        height: vy1 - vy0,
        items,
        hLines: thinHorizontalLines(new Uint8Array(), undefined, paths),
        contentBox: contentBoxOf(paths, vx1 - vx0, vy1 - vy0),
      });
      page.cleanup?.();
    }
  } finally {
    await task.destroy();
  }
  return out;
}
