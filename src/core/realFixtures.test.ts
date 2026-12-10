/**
 * Test trên nhãn THẬT (fixtures/private/, không commit vì có thông tin khách).
 * Tự bỏ qua khi máy không có file.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { extractLayouts, type PdfjsLike } from './extract.ts';
import { parseOrders } from './parser.ts';
import { giftRows, productQty } from './types.ts';

const F36 = 'fixtures/private/sample-36p.pdf';
const F3 = 'fixtures/private/sample-3p.pdf';
const has = fs.existsSync(F36) && fs.existsSync(F3);

describe.skipIf(!has)('nhãn thật', () => {
  it('file 36 trang: 18 đơn, mỗi đơn 2 trang, mỗi đơn 1 quà', async () => {
    const pages = await extractLayouts(new Uint8Array(fs.readFileSync(F36)), 0, pdfjs as unknown as PdfjsLike);
    const orders = parseOrders(pages);
    expect(pages).toHaveLength(36);
    expect(orders).toHaveLength(18);
    for (const o of orders) {
      expect(o.pages).toHaveLength(2);
      expect(giftRows(o)).toHaveLength(1);
      expect(o.printedQtyTotal).toBe(2);
      expect(productQty(o)).toBe(1);
      expect(o.composable).toBe(true);
      expect(o.trackingNo).toMatch(/^\d{12}$/);
      expect(o.orderId).toMatch(/^\d{18}$/);
    }
    expect(orders[0].rows[1].name).toBe(
      '[Tự Ráp] Khung Lồng Chim Chào Mào Tre Già Cửa Lá Đề, Vuông Đấu, Thái Đấu - Tặng Kèm Dầu Ủ Lồng',
    );
    expect(orders[0].rows[1].variant).toBe('Vuông Đấu, Khung Nậm Móc');
  });

  it('file 3 trang: đơn quà dầu ủ 1 trang + đơn tràn', async () => {
    const pages = await extractLayouts(new Uint8Array(fs.readFileSync(F3)), 0, pdfjs as unknown as PdfjsLike);
    const orders = parseOrders(pages);
    expect(orders).toHaveLength(2);
    expect(orders[0].pages).toHaveLength(1);
    expect(orders[0].rows.map((r) => r.isGift)).toEqual([false, true]);
    expect(orders[0].rows[0].name).toMatch(/^Combo Ráp Sẵn Lồng Full Phụ Kiện/);
    expect(orders[0].rows[0].variant).toBe('COMBO 2 Con');
    expect(orders[0].printedQtyTotal).toBe(2);
    expect(orders[0].pages[0].qtyTotalBand).toBeDefined();
    expect(orders[1].pages).toHaveLength(2);
  });
});

describe.skipIf(!has)('nhãn thật — dựng PDF', () => {
  it('36 → 18 trang, không còn quà, Qty Total đúng, phần vận chuyển khớp từng điểm ảnh', async () => {
    const { analyzeFiles, buildOutput, DEFAULT_BUILD_OPTIONS } = await import('./pipeline.ts');
    const { renderPageRgba } = await import('./testRender.ts');
    const fonts = {
      regular: new Uint8Array(fs.readFileSync('src/assets/BeVietnamPro_400Regular.ttf')),
      bold: new Uint8Array(fs.readFileSync('src/assets/BeVietnamPro_700Bold.ttf')),
    };
    const src = new Uint8Array(fs.readFileSync(F36));
    const an = await analyzeFiles([{ name: 'a', bytes: src }, { name: 'b', bytes: new Uint8Array(fs.readFileSync(F3)) }], pdfjs as unknown as PdfjsLike);
    expect(an.orders).toHaveLength(20);
    const r = await buildOutput(an, { ...DEFAULT_BUILD_OPTIONS, summaryPage: false }, fonts);
    expect(r.stats).toMatchObject({ orders: 20, giftRowsRemoved: 20, pagesIn: 39, pagesOut: 20 });
    const out = parseOrders(await extractLayouts(r.pdf, 0, pdfjs as unknown as PdfjsLike));
    expect(out.map((o) => o.orderId)).toEqual(r.placed.map((p) => p.order.orderId));
    for (const o of out) {
      expect(o.pages).toHaveLength(1);
      expect(o.rows.some((x) => x.isGift)).toBe(false);
      expect(o.printedQtyTotal).toBe(productQty(o));
    }
    // so phần vận chuyển của nhãn đầu tiên đến từ file 36 trang
    const idx = r.placed.findIndex((p) => p.order.pages[0].fileIndex === 0);
    const o = r.placed[idx].order;
    const a = await renderPageRgba(src, o.pages[0].pageIndex, 2);
    const b = await renderPageRgba(r.pdf, idx, 2);
    const rows = Math.floor((420 - (o.pages[0].inTransit!.y + 20)) * 2);
    let diff = 0;
    for (let i = 0; i < rows * a.width * 4; i++) if (Math.abs(a.data[i] - b.data[i]) > 8) diff++;
    expect(diff).toBe(0);
  });
});
