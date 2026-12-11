import fs from 'node:fs';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { extractLayouts, type PdfjsLike } from './extract.ts';
import { renderFakePdf } from './fakePdf.ts';
import { buildLines } from './lines.ts';
import { analyzeFiles, buildOutput, DEFAULT_BUILD_OPTIONS, PAPER_SIZES, type Analysis, type SourceFile } from './pipeline.ts';
import { renderPageRgba } from './testRender.ts';
import { fakeShopeePage, fakeViettelPage } from './testkitPlatforms.ts';

const PJ = pdfjs as unknown as PdfjsLike;
const fonts = {
  regular: new Uint8Array(fs.readFileSync('src/assets/BeVietnamPro_400Regular.ttf')),
  bold: new Uint8Array(fs.readFileSync('src/assets/BeVietnamPro_700Bold.ttf')),
};
const pageText = (items: { str: string }[]) => items.map((i) => i.str).join(' ').normalize('NFC');

async function unknownPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([297, 419]).drawText('Hoa don ban le - khong phai nhan', { x: 20, y: 380, size: 12, font });
  return doc.save();
}

const HYG = 'Nước giặt Hygiene 1800ml Thái Lan';

async function sampleFiles(): Promise<SourceFile[]> {
  const spx = await renderFakePdf([
    fakeShopeePage({ kind: 'spx', orderId: '250421A00000V4', products: [{ name: 'Sữa tắm mẫu hương hoa', variant: 'Nâu', qty: 1 }, { name: 'Túi lưới giặt đồ tặng kèm', variant: '', qty: 1 }] }, 0, 0),
    fakeShopeePage({ kind: 'spx', orderId: '250421A00000X1', products: [{ name: HYG, variant: 'Đen', qty: 1 }] }, 0, 1),
    fakeShopeePage({ kind: 'spx', orderId: '250421A00000Z9', declaredQty: 3, products: [{ name: 'Nước rửa chén mẫu', variant: '', qty: 1 }] }, 0, 2),
  ], fonts.regular);
  const vnp = await renderFakePdf([
    fakeShopeePage({ kind: 'vnpost', orderId: '2503119FN2QFEY', products: [{ name: HYG, variant: 'Đen', qty: 4 }] }),
  ], fonts.regular);
  const vtp = await renderFakePdf([
    fakeViettelPage({ seq: 1, tracking: 'PKE1596722564', products: [['1 x TẨY MỐC TƯỜNG BT01/ DUNG', 'TÍCH:5L']] }),
    fakeViettelPage({ seq: 2, tracking: 'PKE1596735362', products: [['1 x TẨY MỐC TƯỜNG BT01/ DUNG', 'TÍCH:5L'], ['1 x Miếng chà xanh tặng kèm']] }, 0, 1),
  ], fonts.regular);
  return [
    { name: 'spx.pdf', bytes: spx },
    { name: 'vnpost.pdf', bytes: vnp },
    { name: 'viettel.pdf', bytes: vtp },
    { name: 'la.pdf', bytes: await unknownPdf() },
  ];
}

describe('gộp nhiều sàn — mẫu giả', () => {
  let an: Analysis;
  beforeAll(async () => { an = await analyzeFiles(await sampleFiles(), PJ); }, 120_000);
  const opts = { ...DEFAULT_BUILD_OPTIONS, summaryPage: false };

  it('đọc đủ đơn của mọi sàn; trang lạ để riêng; nhận ra đơn có thể bị ẩn SP', () => {
    expect(an.orders.map((o) => o.platform)).toEqual(['spx', 'spx', 'spx', 'vnpost', 'viettel', 'viettel']);
    expect(an.files.map((f) => f.platforms)).toEqual([['spx'], ['vnpost'], ['viettel'], []]);
    expect(an.unknownPages.map((p) => `${p.fileIndex}:${p.pageIndex}`)).toEqual(['3:0']);
    expect(an.suspectOrderIds).toEqual(['250421A00000Z9']);
  });

  it('sắp xếp theo SP trước, không quan tâm sàn: Hygiene SPX x1 rồi VNPost x4 liền nhau', async () => {
    const r = await buildOutput(an, opts, fonts);
    const ids = r.placed.map((p) => p.order.orderId);
    const a = ids.indexOf('250421A00000X1');
    const b = ids.indexOf('2503119FN2QFEY');
    expect(b - a).toBe(1);
    const line = r.picking.find((l) => l.name === HYG)!;
    expect(line).toMatchObject({ orders: 2, qty: 5, sources: { spx: 1, vnpost: 1 } });
    expect(r.csv.split('\n')[0]).toContain('Sàn');
  });

  it('xóa quà ở mọi sàn, sửa "Tổng SL sản phẩm", in số thứ tự mới cho Viettel, trang lạ ở cuối', async () => {
    const r = await buildOutput(an, opts, fonts);
    expect(r.stats).toMatchObject({ orders: 6, giftRowsRemoved: 2, unknownPages: 1, pagesOut: 7, scaledPages: 0 });
    const layouts = await extractLayouts(r.pdf, 0, PJ);
    expect(layouts).toHaveLength(7);
    const all = layouts.map((l) => pageText(l.items));
    expect(all.join(' ')).not.toMatch(/tặng kèm/i);
    const giftOrder = r.pageMap['250421A00000V4'][0];
    expect(all[giftOrder]).toContain('Tổng SL sản phẩm: 1)');
    expect(all[giftOrder]).not.toContain('Tổng SL sản phẩm: 2)');
    // Viettel: số thứ tự in sẵn được thay bằng vị trí mới của đơn trong file kết quả
    r.placed.forEach((p, i) => {
      if (p.order.platform !== 'viettel') return;
      const l = layouts[r.pageMap[p.order.orderId][0]];
      const top = buildLines(l.items)[0];
      expect(top.text, p.order.orderId).toBe(String(i + 1));
    });
    expect(all[6]).toContain('Hoa don ban le');
  });

  it('khổ giấy: mặc định mọi trang cùng khổ (nhãn lớn nhất), không co nhãn', async () => {
    const r = await buildOutput(an, opts, fonts);
    const layouts = await extractLayouts(r.pdf, 0, PJ);
    const sizes = new Set(layouts.map((l) => `${l.width.toFixed(1)}x${l.height.toFixed(1)}`));
    expect(sizes.size).toBe(1);
    expect(r.stats.scaledPages).toBe(0);
  });

  it('khổ giấy chọn tay: A6 cho mọi trang; khổ nhỏ hơn nhãn thì thu nhỏ + báo', async () => {
    const a6 = await buildOutput(an, { ...opts, paper: 'a6' }, fonts);
    for (const l of await extractLayouts(a6.pdf, 0, PJ)) {
      expect(l.width).toBeCloseTo(PAPER_SIZES.a6.w, 1);
      expect(l.height).toBeCloseTo(PAPER_SIZES.a6.h, 1);
    }
    expect(a6.stats.scaledPages).toBe(0);
    const small = await buildOutput(an, { ...opts, paper: '100x150' }, fonts);
    expect(small.scaledOrderIds).toEqual(expect.arrayContaining(['250421A00000V4', '2503119FN2QFEY']));
    expect(small.scaledOrderIds).not.toContain('PKE1596722564');
  });
});

/* ---------------- 4 file thật (fixtures/private) ---------------- */

const P = (n: string) => `fixtures/private/${n}`;
const REAL = ['spx order.pdf', 'vietnam post order.pdf', 'giao hang nhanh order.pdf', 'Viettel Post order.pdf'].map(P);
const hasReal = REAL.every((f) => fs.existsSync(f));

describe.skipIf(!hasReal)('gộp 4 file thật', () => {
  it('26 đơn; Hygiene SPX x1 liền VNPost x4; cùng khổ; không co nhãn; phần vận chuyển Shopee nguyên vẹn', async () => {
    const files = REAL.map((f) => ({ name: f, bytes: new Uint8Array(fs.readFileSync(f)) }));
    const an = await analyzeFiles(files, PJ);
    expect(an.orders).toHaveLength(26);
    const r = await buildOutput(an, { ...DEFAULT_BUILD_OPTIONS, summaryPage: false }, fonts);
    expect(r.stats.pagesOut).toBe(26);
    expect(r.stats.scaledPages).toBe(0);

    const names = r.placed.map((p) => `${p.order.platform}:${p.order.rows[0].name}`);
    const a = names.findIndex((n) => n.startsWith('spx:Nước Giặt Xả 2in1 Hygiene'));
    const b = names.findIndex((n) => n.startsWith('vnpost:'));
    expect(b - a).toBe(1);

    const layouts = await extractLayouts(r.pdf, 0, PJ);
    expect(new Set(layouts.map((l) => `${l.width}x${l.height}`)).size).toBe(1);
    const text = layouts.map((l) => pageText(l.items)).join(' ');
    expect(text).not.toMatch(/Miếng chà xanh/);
    expect(r.placed.filter((p) => p.sameCustomer).length).toBe(7); // GHN 5 + SPX 2

    // nhãn SPX đầu tiên: phần trên danh sách SP khớp bản gốc từng điểm ảnh
    const o = r.placed.find((p) => p.order.platform === 'spx')!.order;
    const src = await renderPageRgba(files[0].bytes, o.pages[0].pageIndex, 1.5);
    const out = await renderPageRgba(r.pdf, r.pageMap[o.orderId][0], 1.5);
    expect([out.width, out.height]).toEqual([src.width, src.height]);
    const rows = Math.floor((o.pages[0].height - o.generic!.totalLine!.band.top) * 1.5);
    let diff = 0;
    for (let i = 0; i < rows * src.width * 4; i++) if (Math.abs(src.data[i] - out.data[i]) > 8) diff++;
    expect(diff).toBe(0);
  }, 300_000);
});
