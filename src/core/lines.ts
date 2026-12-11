/**
 * Gộp các mẩu chữ pdfjs thành DÒNG (theo baseline). pdfjs hay cắt chữ tiếng
 * Việt thành nhiều mảnh ("Ng","ườ","i nh"…) và đôi khi bỏ mất dấu cách —
 * dấu cách được thêm lại khi khoảng hở giữa 2 mảnh đủ lớn.
 */
import type { TextItem } from './types.ts';

export interface Line {
  /** baseline (toạ độ PDF, gốc dưới-trái) */
  y: number;
  fs: number;
  x0: number;
  x1: number;
  text: string;
  items: TextItem[];
}

export const cleanText = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();

export function buildLines(items: TextItem[]): Line[] {
  const sorted = items.filter((i) => !i.rotated && i.str.length > 0).sort((a, b) => b.y - a.y || a.x - b.x);
  const groups: TextItem[][] = [];
  for (const it of sorted) {
    const g = groups.find((g2) => Math.abs(g2[0].y - it.y) < Math.max(1.2, Math.min(g2[0].fs, it.fs) * 0.2));
    if (g) g.push(it); else groups.push([it]);
  }
  const lines: Line[] = [];
  for (const g of groups) {
    g.sort((a, b) => a.x - b.x);
    let text = '';
    let prevEnd: number | null = null;
    for (const it of g) {
      if (prevEnd !== null && it.x - prevEnd > it.fs * 0.15 && !/\s$/.test(text) && !/^\s/.test(it.str)) text += ' ';
      text += it.str;
      prevEnd = Math.max(prevEnd ?? -Infinity, it.x + it.w);
    }
    const t = cleanText(text);
    if (!t) continue;
    const solid = g.filter((i) => i.str.trim());
    lines.push({
      y: g[0].y,
      fs: Math.max(...solid.map((i) => i.fs)),
      x0: Math.min(...solid.map((i) => i.x)),
      x1: Math.max(...solid.map((i) => i.x + i.w)),
      text: t,
      items: g,
    });
  }
  return lines.sort((a, b) => b.y - a.y);
}

/** Toạ độ x của ký tự thứ `idx` trong `line.text` (gần đúng, theo mảnh chứa nó). */
export function xAtChar(line: Line, idx: number): number {
  let pos = 0;
  for (const it of line.items) {
    const t = cleanText(it.str);
    if (!t) continue;
    const found = line.text.indexOf(t, pos);
    if (found < 0) continue;
    if (idx < found + t.length) {
      const frac = Math.max(0, idx - found) / Math.max(1, t.length);
      return it.x + it.w * frac;
    }
    pos = found + t.length;
  }
  return line.x1;
}
