import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { extractLayouts, type PdfjsLike } from './extract.ts';
import { detectPlatform, parseAllPages, PLATFORM_LABEL } from './platforms.ts';
import { joinCharWrapped } from './parsers/shopee.ts';
import { fakeFile, CAGE, GIFT_CARD } from './testkit.ts';
import { fakeShopeePage, fakeViettelPage } from './testkitPlatforms.ts';
import { productQty, productRows } from './types.ts';

const HYGIENE = 'Nước Giặt Xả 2in1 Hygiene Nhập Khẩu Thái Lan 1800ml - Làm Sạch Vết Bẩn';

describe('nhận diện sàn theo từng trang', () => {
  it('TikTok / SPX / VNPost / GHN / Viettel Post', () => {
    expect(detectPlatform(fakeFile([{ orderId: '587000000000000001', rows: [CAGE()] }])[0])).toBe('tiktok');
    const sp = (kind: 'spx' | 'vnpost' | 'ghn') => fakeShopeePage({ kind, orderId: '250421TR5HJR27', products: [{ name: 'A', variant: 'B', qty: 1 }] });
    expect(detectPlatform(sp('spx'))).toBe('spx');
    expect(detectPlatform(sp('vnpost'))).toBe('vnpost');
    expect(detectPlatform(sp('ghn'))).toBe('ghn');
    expect(detectPlatform(fakeViettelPage({ seq: 1, tracking: 'PKE1596722564', products: [['1 x TẨY MỐC']] }))).toBe('viettel');
    expect(PLATFORM_LABEL.viettel).toBe('Viettel Post');
  });

  it('trang lạ → null (không nhận ra mẫu đơn)', () => {
    expect(detectPlatform({ fileIndex: 0, pageIndex: 0, width: 595, height: 842, hLines: [], items: [
      { str: 'Hóa đơn bán lẻ', x: 50, y: 800, w: 80, fs: 12 },
    ] })).toBeNull();
  });
});

describe('SPX: ghép dòng bị ngắt theo số ký tự', () => {
  it('giữa chữ → ghép liền; đúng chỗ dấu cách → thêm dấu cách', () => {
    expect(joinCharWrapped('D’Oriente Nước H', 'oa Ý 500ml')).toBe('D’Oriente Nước Hoa Ý 500ml');
    expect(joinCharWrapped('Nâu hoa se', 'n, SL: 1')).toBe('Nâu hoa sen, SL: 1');
    expect(joinCharWrapped('Thái Lan 1800m', 'l - Làm Sạch')).toBe('Thái Lan 1800ml - Làm Sạch');
    expect(joinCharWrapped('Khử Mùi Hôi Nách - Ngă', 'n Mồ Hôi')).toBe('Khử Mùi Hôi Nách - Ngăn Mồ Hôi');
    expect(joinCharWrapped('hàng chính hãng, Đ', 'en, SL: 1')).toBe('hàng chính hãng, Đen, SL: 1');
    expect(joinCharWrapped('Thơm Ngát hàng chính', 'hãng, Đen')).toBe('Thơm Ngát hàng chính hãng, Đen');
    expect(joinCharWrapped('Nước Giặt Xả', 'Quần Áo')).toBe('Nước Giặt Xả Quần Áo');
    expect(joinCharWrapped('chính hãng,', 'Đen')).toBe('chính hãng, Đen');
  });
});

describe('Shopee (SPX / VNPost / GHN) — mẫu giả', () => {
  it('SPX: ghép dòng ngắt giữa chữ, tách tên / phân loại / SL, người nhận', () => {
    const page = fakeShopeePage({
      kind: 'spx', orderId: '250421TR5HJR27', recipient: 'Trần Mẫu', address: ['Số 9 Ngõ Mẫu, Phường Mẫu,', 'Quận Mẫu, Hà Nội'],
      products: [
        { name: 'Sữa Tắm Trắng Da Lưu Hương Tesori D’Oriente Nước Hoa Ý 500ml Đủ 16 Mùi Hương', variant: 'Nâu hoa sen', qty: 1 },
        { name: 'Lăn Nách Khử Mùi Scion 75ml', variant: '1 lọ MẪU MỚI', qty: 2 },
      ],
    });
    const { orders } = parseAllPages([page]);
    expect(orders).toHaveLength(1);
    const o = orders[0];
    expect(o.platform).toBe('spx');
    expect(o.orderId).toBe('250421TR5HJR27');
    expect(o.trackingNo).toMatch(/^SPXVN/);
    expect(o.recipientName).toBe('Trần Mẫu');
    expect(o.address).toBe('Số 9 Ngõ Mẫu, Phường Mẫu, Quận Mẫu, Hà Nội');
    expect(o.rows.map((r) => [r.name, r.variant, r.qty])).toEqual([
      ['Sữa Tắm Trắng Da Lưu Hương Tesori D’Oriente Nước Hoa Ý 500ml Đủ 16 Mùi Hương', 'Nâu hoa sen', 1],
      ['Lăn Nách Khử Mùi Scion 75ml', '1 lọ MẪU MỚI', 2],
    ]);
    expect(o.printedQtyTotal).toBe(3);
  });

  it('GHN/VNPost: ngắt theo từ, phân loại rỗng ", ," được', () => {
    const o = parseAllPages([fakeShopeePage({
      kind: 'ghn', orderId: '261210FPCSW24F',
      products: [{ name: 'HOT_ÁO KHOÁC GIÓ NAM NỮ MÙA HÈ CẬU BÉ ĐÊ_CQ IN FULL LƯNG PHONG CÁCH BOY PHỐ', variant: '', qty: 200 }],
    })]).orders[0];
    expect(o.platform).toBe('ghn');
    expect(o.rows).toHaveLength(1);
    expect(o.rows[0]).toMatchObject({ name: 'HOT_ÁO KHOÁC GIÓ NAM NỮ MÙA HÈ CẬU BÉ ĐÊ_CQ IN FULL LƯNG PHONG CÁCH BOY PHỐ', variant: '', qty: 200 });
  });

  it('quà "tặng kèm" bị bỏ; "[ MUA 1 TẶNG 1 ]" vẫn giữ', () => {
    const o = parseAllPages([fakeShopeePage({
      kind: 'spx', orderId: '250422UNYDVXXU',
      products: [
        { name: '[ MUA 1 TẶNG 1 ]Nước giặt Thái Lan Hygiene túi 1800ml', variant: 'Đen', qty: 1 },
        { name: 'Túi lưới giặt đồ tặng kèm', variant: '', qty: 1 },
      ],
    })]).orders[0];
    expect(o.rows.map((r) => r.isGift)).toEqual([false, true]);
    expect(productQty(o)).toBe(1);
  });

  it('nhãn ẩn bớt SP: Tổng SL in trên nhãn lớn hơn tổng SL đọc được', () => {
    const o = parseAllPages([fakeShopeePage({ kind: 'spx', orderId: '250422X', declaredQty: 5, products: [{ name: 'A B C', variant: 'D', qty: 1 }] })]).orders[0];
    expect(o.printedQtyTotal).toBe(5);
    expect(o.rows.reduce((s, r) => s + r.qty, 0)).toBe(1);
  });
});

describe('Viettel Post — mẫu giả', () => {
  const page = fakeViettelPage({
    seq: 8, tracking: 'PKE1596735362', ref: 'PKE540445110628729', recipient: 'An Mẫu', phone: '091****317',
    products: [['1 x TẨY MỐC TƯỜNG BT01/ DUNG', 'TÍCH:5L'], ['1 x Miếng chà xanh tặng kèm']],
  });
  const o = parseAllPages([page]).orders[0];

  it('đọc mã vận đơn, mã đơn, người nhận, "n x TÊN" (ghép dòng đến "n x" tiếp theo)', () => {
    expect(o.platform).toBe('viettel');
    expect(o.trackingNo).toBe('PKE1596735362');
    expect(o.orderId).toBe('PKE540445110628729');
    expect(o.recipientName).toBe('An Mẫu');
    expect(o.phone).toBe('091****317');
    expect(o.rows.map((r) => [r.name, r.variant, r.qty])).toEqual([
      ['TẨY MỐC TƯỜNG BT01/ DUNG TÍCH:5L', '', 1],
      ['Miếng chà xanh tặng kèm', '', 1],
    ]);
  });

  it('quà "tặng kèm" bị bỏ → còn 1 dòng SP', () => {
    expect(productRows(o)).toHaveLength(1);
  });

  it('nhớ vị trí số thứ tự in sẵn để in đè số mới; vùng nhãn nằm trong trang A4', () => {
    expect(o.generic?.seqNo).toBeDefined();
    const box = o.generic!.labelBox;
    expect(box.x0).toBeGreaterThan(150);
    expect(box.x1).toBeLessThan(450);
    expect(box.y0).toBeGreaterThan(400);
  });
});

describe('gộp nhiều sàn', () => {
  it('trang không nhận ra → để riêng, không làm hỏng các đơn khác', () => {
    const weird = { fileIndex: 0, pageIndex: 1, width: 595, height: 842, hLines: [], items: [{ str: 'Hóa đơn', x: 50, y: 800, w: 40, fs: 12 }] };
    const r = parseAllPages([
      fakeShopeePage({ kind: 'spx', orderId: '250421A', products: [{ name: HYGIENE, variant: 'Đen', qty: 1 }] }, 0, 0),
      weird,
      ...fakeFile([{ orderId: '587000000000000009', rows: [CAGE(), GIFT_CARD] }], 1),
    ]);
    expect(r.orders.map((o) => o.platform)).toEqual(['spx', 'tiktok']);
    expect(r.unknownPages.map((p) => p.pageIndex)).toEqual([1]);
  });
});

/* ---------------- nhãn thật (chỉ chạy khi có file trong fixtures/private) ---------------- */

const P = (n: string) => `fixtures/private/${n}`;
const REAL = {
  spx: P('spx order.pdf'),
  vnpost: P('vietnam post order.pdf'),
  ghn: P('giao hang nhanh order.pdf'),
  viettel: P('Viettel Post order.pdf'),
};
const hasReal = Object.values(REAL).every((f) => fs.existsSync(f));
const load = async (f: string, i = 0) => extractLayouts(new Uint8Array(fs.readFileSync(f)), i, pdfjs as unknown as PdfjsLike);

describe.skipIf(!hasReal)('nhãn thật — parser từng sàn', () => {
  it('nhận đúng sàn của từng file', async () => {
    for (const [kind, f] of Object.entries(REAL)) {
      const pages = await load(f);
      expect(new Set(pages.map(detectPlatform)), f).toEqual(new Set([kind]));
    }
  });

  it('SPX: 7 đơn; "[ MUA 1 TẶNG 1 ]" giữ nguyên; "Nước H / oa Ý" ghép thành "Nước Hoa Ý"', async () => {
    const { orders } = parseAllPages(await load(REAL.spx));
    expect(orders).toHaveLength(7);
    const mua = orders.find((o) => o.rows.some((r) => r.name.includes('MUA 1 TẶNG 1')))!;
    expect(productRows(mua)).toHaveLength(1);
    expect(orders[0].rows[0].name).toContain('Nước Hoa Ý 500ml');
    expect(orders[0].rows[0].variant).toBe('Nâu hoa sen');
    const names = orders.flatMap((o) => o.rows.map((r) => r.name)).join(' | ');
    expect(names).toContain('hàng chính hãng');
    expect(names).toContain('Nước Giặt Xả Quần Áo');
    expect(names).toContain('Ngăn Mồ Hôi');
    expect(orders.filter((o) => o.recipientName === 'Nguyễn Tiến Trung')).toHaveLength(2);
    for (const o of orders) expect(o.rows.reduce((s, r) => s + r.qty, 0), o.orderId).toBe(o.printedQtyTotal);
  });

  it('VNPost: 1 đơn, SL 4', async () => {
    const { orders } = parseAllPages(await load(REAL.vnpost));
    expect(orders).toHaveLength(1);
    expect(productQty(orders[0])).toBe(4);
    expect(orders[0].rows[0].variant).toBe('1 Đen');
  });

  it('GHN: 5 đơn, mỗi đơn SL 200, cùng 1 người nhận', async () => {
    const { orders } = parseAllPages(await load(REAL.ghn));
    expect(orders).toHaveLength(5);
    expect(orders.map(productQty)).toEqual([200, 200, 200, 200, 200]);
    expect(new Set(orders.map((o) => o.recipientName)).size).toBe(1);
    expect(orders[0].rows[0].variant).toBe('');
  });

  it('Viettel: 13 đơn; đơn số 13 có 2 dòng SP; đơn số 8 chỉ còn 1 dòng (bỏ "Miếng chà xanh tặng kèm")', async () => {
    const { orders } = parseAllPages(await load(REAL.viettel));
    expect(orders).toHaveLength(13);
    expect(orders[12].rows.map((r) => [r.name, r.qty])).toEqual([
      ['TẨY MỐC TƯỜNG BT01/ DUNG TÍCH:5L', 1],
      ["SIÊU TẨY ĐA NĂNG PHÒNG TẮM BOO'I", 3],
    ]);
    expect(orders[7].rows).toHaveLength(2);
    expect(productRows(orders[7]).map((r) => r.name)).toEqual(['TẨY MỐC TƯỜNG BT01/ DUNG TÍCH:5L']);
    for (const o of orders) expect(o.generic?.seqNo, o.orderId).toBeDefined();
  });
});
