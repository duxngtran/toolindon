import fs from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { analyzeFiles, buildOutput, DEFAULT_BUILD_OPTIONS, type Analysis, type BuildResult } from './pipeline.ts';
import { extractLayouts, type PdfjsLike } from './extract.ts';
import { parseOrders } from './parser.ts';
import { productQty } from './types.ts';
import { renderPageRgba } from './testRender.ts';

const PDFJS = pdfjs as unknown as PdfjsLike;
const fonts = {
  regular: new Uint8Array(fs.readFileSync('src/assets/BeVietnamPro_400Regular.ttf')),
  bold: new Uint8Array(fs.readFileSync('src/assets/BeVietnamPro_700Bold.ttf')),
};
const SAMPLE = 'fixtures/sample-34-orders.pdf';

async function textOf(pdf: Uint8Array) {
  const layouts = await extractLayouts(pdf, 0, PDFJS);
  return { layouts, pages: layouts.map((l) => l.items.map((i) => i.str).join(' ')) };
}

describe('file mẫu 34 đơn / 65 trang', () => {
  let analysis: Analysis;
  let plain: BuildResult;

  beforeAll(async () => {
    analysis = await analyzeFiles([{ name: 'sample.pdf', bytes: new Uint8Array(fs.readFileSync(SAMPLE)) }], PDFJS);
    plain = await buildOutput(analysis, { ...DEFAULT_BUILD_OPTIONS, summaryPage: false, separatorPages: false }, fonts);
  });

  it('đọc đúng 34 đơn, 65 trang, 30 dòng quà', () => {
    expect(analysis.orders).toHaveLength(34);
    expect(analysis.totalPages).toBe(65);
    expect(analysis.orders.flatMap((o) => o.rows).filter((r) => r.isGift)).toHaveLength(30);
  });

  it('thống kê tóm tắt', () => {
    expect(plain.stats).toMatchObject({ orders: 34, giftRowsRemoved: 30, pagesIn: 65, pagesOut: 34 });
  });

  it('không còn chữ "QUÀ TẶNG KHÔNG BÁN" trong PDF kết quả', async () => {
    const { pages } = await textOf(plain.pdf);
    for (const t of pages) expect(t.normalize('NFC')).not.toMatch(/QUÀ TẶNG KHÔNG BÁN/i);
  });

  it('không còn trang tràn rỗng: mỗi trang đúng 1 nhãn có barcode + Order ID', async () => {
    const { layouts } = await textOf(plain.pdf);
    const orders = parseOrders(layouts);
    expect(orders).toHaveLength(34);
    for (const o of orders) expect(o.pages).toHaveLength(1);
  });

  it('Qty Total được sửa khớp số lượng thật', async () => {
    const { layouts } = await textOf(plain.pdf);
    const orders = parseOrders(layouts);
    for (const o of orders) {
      expect(o.rows.some((r) => r.isGift)).toBe(false);
      expect(o.printedQtyTotal).toBe(productQty(o));
    }
  });

  it('thứ tự sắp xếp đúng quy tắc', async () => {
    const { layouts } = await textOf(plain.pdf);
    const ids = parseOrders(layouts).map((o) => o.orderId);
    expect(ids).toEqual(plain.placed.map((p) => p.order.orderId));
    // mỗi tên SP chỉ có 1 nhóm; trong nhóm: cùng phân loại liền nhau, SL tăng dần
    const names = plain.groups.filter((g) => !g.isMixed).map((g) => g.name);
    expect(new Set(names).size).toBe(names.length);
    for (const g of plain.groups) {
      const seen: string[] = [];
      g.orders.forEach((p, i) => {
        const prev = g.orders[i - 1];
        if (prev && prev.variant === p.variant) expect(p.qty).toBeGreaterThanOrEqual(prev.qty);
        else { expect(seen).not.toContain(p.variant); seen.push(p.variant); }
      });
    }
    expect(plain.groups.at(-1)!.isMixed).toBe(true);
  });

  it('giữ nguyên khổ trang của file gốc', async () => {
    const { layouts } = await textOf(plain.pdf);
    for (const l of layouts) expect([l.width, l.height]).toEqual([298, 420]);
  });

  it('dải nhóm ghi tên SP, phân loại, SL của SKU (không còn số thứ tự i/n); có xN, trùng khách', async () => {
    const { pages } = await textOf(plain.pdf);
    plain.placed.forEach((p, i) => {
      const t = pages[i];
      expect(t).toContain(`SL ${p.qty}`);
      if (!p.isMixed) expect(t.normalize('NFC')).toContain(p.variant.split(' + ')[0].toLocaleUpperCase('vi'));
      expect(t).not.toMatch(new RegExp(`· ${p.indexInGroup}/${p.groupSize}\\b`));
    });
    const x2 = plain.placed.filter((p) => p.qty === 2).length;
    expect(pages.filter((t) => /\bx2\b/.test(t))).toHaveLength(x2);
    expect(pages.filter((t) => t.includes('CÙNG KHÁCH'))).toHaveLength(2);
  });

  it('trang tổng kết + trang ngăn cách khi bật', async () => {
    const full = await buildOutput(analysis, { ...DEFAULT_BUILD_OPTIONS, summaryPage: true, separatorPages: true }, fonts);
    const { pages } = await textOf(full.pdf);
    expect(pages[0]).toContain('DANH SÁCH NHẶT HÀNG');
    expect(pages.length).toBe(34 + full.groups.length + full.stats.summaryPages);
    expect(full.stats.pagesOut).toBe(pages.length);
    // pageMap trỏ đúng trang của từng đơn (sau trang tổng kết + trang ngăn cách)
    for (const p of full.placed.slice(0, 5)) {
      const [idx] = full.pageMap[p.order.orderId];
      expect(pages[idx]).toContain(p.order.orderId);
    }
  });

  it('bỏ chọn đơn thì đơn đó không có trong kết quả', async () => {
    const skip = analysis.orders[3].orderId;
    const r = await buildOutput(analysis, { ...DEFAULT_BUILD_OPTIONS, summaryPage: false, excluded: new Set([skip]) }, fonts);
    expect(r.stats.orders).toBe(33);
    const { pages } = await textOf(r.pdf);
    expect(pages.join(' ')).not.toContain(skip);
  });

  it('barcode + phần vận chuyển không bị đè (so ảnh từng điểm)', async () => {
    const src = new Uint8Array(fs.readFileSync(SAMPLE));
    const first = plain.placed[0].order;
    const srcIdx = first.pages[0].pageIndex;
    const cut = first.pages[0].topBand!.bottom;
    const a = await renderPageRgba(src, srcIdx, 2);
    const b = await renderPageRgba(plain.pdf, 0, 2);
    expect([b.width, b.height]).toEqual([a.width, a.height]);
    // so vùng phía trên "In transit by" (dải nhóm được vẽ ở ngang dòng đó)
    const transitTop = first.pages[0].inTransit!.y + 20;
    const rows = Math.floor((420 - transitTop) * 2);
    const barcodeRows: [number, number] = [Math.floor((420 - 395) * 2), Math.ceil((420 - 360) * 2)];
    let diff = 0;
    let barcodeDiff = 0;
    for (let i = 0; i < rows * a.width * 4; i++) {
      if (Math.abs(a.data[i] - b.data[i]) <= 8) continue;
      diff++;
      const row = Math.floor(i / 4 / a.width);
      if (row >= barcodeRows[0] && row <= barcodeRows[1]) barcodeDiff++;
    }
    expect(barcodeDiff).toBe(0); // barcode khớp tuyệt đối
    expect(diff).toBeLessThan(a.width * rows * 0.0001); // chữ: chỉ chênh khử răng cưa
    expect(cut).toBeGreaterThan(100);
  });

  it('bỏ tích "Loại bỏ [QUÀ TẶNG KHÔNG BÁN]": giữ dòng quà, Qty Total như gốc, nhóm không đổi', async () => {
    const r = await buildOutput(analysis, { ...DEFAULT_BUILD_OPTIONS, summaryPage: false, removeGifts: false }, fonts);
    expect(r.stats.giftRowsRemoved).toBe(0);
    const { layouts, pages } = await textOf(r.pdf);
    expect(pages.join(' ').normalize('NFC')).toMatch(/QUÀ TẶNG KHÔNG BÁN/);
    const out = parseOrders(layouts);
    for (const o of out) expect(o.printedQtyTotal).toBe(o.rows.reduce((s, x) => s + x.qty, 0));
    // quà không làm đơn thành "hỗn hợp"
    expect(r.groups.map((g) => g.key)).toEqual(plain.groups.map((g) => g.key));
  });

  it('loại trừ thêm sản phẩm theo đoạn chữ', async () => {
    const r = await buildOutput(analysis, { ...DEFAULT_BUILD_OPTIONS, summaryPage: false, extraExclusions: ['Combo Ráp Sẵn'] }, fonts);
    expect(r.stats.giftRowsRemoved).toBe(30);
    expect(r.stats.extraRowsRemoved).toBeGreaterThan(0);
    const { layouts, pages } = await textOf(r.pdf);
    expect(pages.join(' ')).not.toContain('Combo Ráp Sẵn');
    for (const o of parseOrders(layouts)) expect(o.printedQtyTotal).toBe(productQty(o));
  });

  it('dữ liệu CSV đối soát', () => {
    expect(plain.csv.split('\n')[0]).toContain('Order ID');
    expect(plain.csv.trim().split('\n')).toHaveLength(35);
  });
});
