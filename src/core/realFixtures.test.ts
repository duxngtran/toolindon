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

/** Mọi file PDF thả vào fixtures/private/ đều được kiểm tra tự động. */
const PRIVATE_DIR = 'fixtures/private';
const privateFiles = fs.existsSync(PRIVATE_DIR)
  ? fs.readdirSync(PRIVATE_DIR).filter((f) => f.toLowerCase().endsWith('.pdf'))
  : [];

describe.skipIf(!privateFiles.length)('mọi nhãn thật trong fixtures/private', () => {
  it.each(privateFiles)('%s: sạch quà, 1 trang/đơn, Qty Total đúng, đúng thứ tự, phần vận chuyển nguyên vẹn', async (name) => {
    const { analyzeFiles, buildOutput, DEFAULT_BUILD_OPTIONS } = await import('./pipeline.ts');
    const { renderPageRgba } = await import('./testRender.ts');
    const fonts = {
      regular: new Uint8Array(fs.readFileSync('src/assets/BeVietnamPro_400Regular.ttf')),
      bold: new Uint8Array(fs.readFileSync('src/assets/BeVietnamPro_700Bold.ttf')),
    };
    const src = new Uint8Array(fs.readFileSync(`${PRIVATE_DIR}/${name}`));
    const PJ = pdfjs as unknown as PdfjsLike;
    const an = await analyzeFiles([{ name, bytes: src }], PJ);
    expect(an.orders.length).toBeGreaterThan(0);
    expect(an.fallbackOrderIds).toEqual([]);
    expect(an.unknownPages).toEqual([]);
    const r = await buildOutput(an, { ...DEFAULT_BUILD_OPTIONS, summaryPage: false }, fonts);
    expect(r.stats.pagesOut).toBe(an.orders.length);

    if (an.orders.some((o) => o.platform !== 'tiktok')) {
      // sàn khác: đọc lại PDF kết quả → đủ đơn, đúng thứ tự, sạch quà, cùng khổ, không co nhãn
      const { parseAllPages } = await import('./platforms.ts');
      const outLayouts = await extractLayouts(r.pdf, 0, PJ);
      expect(new Set(outLayouts.map((l) => `${l.width}x${l.height}`)).size).toBe(1);
      expect(r.stats.scaledPages).toBe(0);
      const again = parseAllPages(outLayouts);
      expect(again.orders.map((o) => o.orderId)).toEqual(r.placed.map((p) => p.order.orderId));
      for (const o of again.orders) expect(o.rows.filter((x) => x.giftLike ?? x.isGift), o.orderId).toEqual([]);
      return;
    }

    const layouts = await extractLayouts(r.pdf, 0, PJ);
    for (const l of layouts) {
      expect([l.width, l.height]).toEqual([an.orders[0].pages[0].width, an.orders[0].pages[0].height]);
      expect(l.items.map((i) => i.str).join(' ').normalize('NFC')).not.toMatch(/QUÀ TẶNG KHÔNG BÁN/i);
    }
    const out = parseOrders(layouts);
    expect(out.map((o) => o.orderId)).toEqual(r.placed.map((p) => p.order.orderId));
    for (const o of out) {
      expect(o.pages).toHaveLength(1);
      expect(o.printedQtyTotal).toBe(productQty(o));
    }

    // so phần vận chuyển (trên "In transit by") với bản gốc cho tối đa 8 nhãn
    for (const p of r.placed.slice(0, 8)) {
      const pg = p.order.pages[0];
      const a = await renderPageRgba(src, pg.pageIndex, 1.5);
      const b = await renderPageRgba(r.pdf, r.pageMap[p.order.orderId][0], 1.5);
      const rows = Math.floor((pg.height - (pg.inTransit!.y + 20)) * 1.5);
      let diff = 0;
      for (let i = 0; i < rows * a.width * 4; i++) if (Math.abs(a.data[i] - b.data[i]) > 8) diff++;
      expect(diff, p.order.orderId).toBe(0);
    }
  }, 300_000);
});
