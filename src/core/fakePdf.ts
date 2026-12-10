/**
 * Sinh PDF nhãn GIẢ (không có dữ liệu khách thật) theo đúng bố cục nhãn
 * TikTok, từ PageLayout của testkit. Dùng làm fixture commit được.
 */
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb } from 'pdf-lib';
import type { PageLayout } from './types.ts';

export async function renderFakePdf(pages: PageLayout[], fontBytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fontBytes, { subset: true });
  for (const p of pages) {
    const page = doc.addPage([p.width, p.height]);
    for (const l of p.hLines) {
      page.drawRectangle({ x: l.x0, y: l.y0, width: l.x1 - l.x0, height: l.y1 - l.y0, color: rgb(0, 0, 0) });
    }
    const tracking = p.items.find((i) => /^\d{10,}$/.test(i.str) && i.fs > 15);
    if (tracking) {
      // "barcode" giả: vạch đen dày mỏng xen kẽ, sinh từ chính mã vận đơn
      const digits = tracking.str;
      let x = 46.6;
      for (let k = 0; x < 253; k++) {
        const w = 0.8 + (+digits[k % digits.length] % 3) * 0.9;
        if (k % 2 === 0) page.drawRectangle({ x, y: 362.5, width: w, height: 30, color: rgb(0, 0, 0) });
        x += w;
      }
    }
    for (const it of p.items) {
      // co chữ cho vừa bề rộng của nhãn thật (font giả rộng hơn Arial)
      const natural = font.widthOfTextAtSize(it.str, it.fs);
      const size = it.w > 0 && natural > it.w ? (it.fs * it.w) / natural : it.fs;
      page.drawText(it.str, { x: it.x, y: it.y, size, font, color: rgb(0, 0, 0) });
    }
  }
  return doc.save();
}
