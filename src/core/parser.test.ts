import { describe, expect, it } from 'vitest';
import { parseOrders, isGiftName } from './parser.ts';
import { CAGE, GIFT_CARD, GIFT_OIL, fakeFile } from './testkit.ts';
import { productQty } from './types.ts';

describe('isGiftName', () => {
  it('nhận diện theo TIỀN TỐ, không theo tên quà', () => {
    expect(isGiftName('[QUÀ TẶNG KHÔNG BÁN] Thẻ Bảo Hành')).toBe(true);
    expect(isGiftName('[QUÀ TẶNG KHÔNG BÁN] Dầu Ủ Lồng 1 Lọ')).toBe(true);
    expect(isGiftName('[QUÀ TẶNG KHÔNG BÁN] Một món quà mới chưa từng thấy')).toBe(true);
    expect(isGiftName('  [quà tặng không bán]  Móc khoá')).toBe(true);
    // chữ tổ hợp (NFD) vẫn nhận ra
    expect(isGiftName('[QUÀ TẶNG KHÔNG BÁN] x'.normalize('NFD'))).toBe(true);
    expect(isGiftName('[Tự Ráp] Khung Lồng - Tặng Kèm Dầu Ủ Lồng')).toBe(false);
    expect(isGiftName('Combo QUÀ TẶNG KHÔNG BÁN')).toBe(false);
  });
});

describe('parseOrders', () => {
  const pages = fakeFile([
    { orderId: '587025124672440156', rows: [GIFT_CARD, CAGE()], overflow: true },
    { orderId: '587025232170615899', rows: [CAGE(['Vuông', 'Cao,', 'Khung', 'Nậm Móc'], 1, '[Cáp Nâu]'), GIFT_CARD], overflow: true },
    { orderId: '587031999774689275', rows: [CAGE(['COMBO 2', 'Con'], 2), GIFT_OIL] },
  ]);
  const orders = parseOrders(pages);

  it('gom trang theo đơn (trang tràn thuộc đơn trước)', () => {
    expect(pages).toHaveLength(5);
    expect(orders.map((o) => o.orderId)).toEqual(['587025124672440156', '587025232170615899', '587031999774689275']);
    expect(orders.map((o) => o.pages.length)).toEqual([2, 2, 1]);
  });

  it('đọc từng dòng sản phẩm: tên, phân loại, SL, quà', () => {
    const o = orders[0];
    expect(o.rows).toHaveLength(2);
    expect(o.rows[0].isGift).toBe(true);
    expect(o.rows[1]).toMatchObject({
      name: '[Tự Ráp] Khung Lồng Chim Chào Mào Tre Già Cửa Lá Đề, Vuông Đấu, Thái Đấu - Tặng Kèm Dầu Ủ Lồng',
      variant: 'Vuông Đấu, Khung Nậm Móc',
      sellerSku: '17298587708287571 76_1',
      qty: 1,
      isGift: false,
    });
    expect(orders[2].rows.map((r) => r.isGift)).toEqual([false, true]);
    expect(orders[2].rows[0].variant).toBe('COMBO 2 Con');
  });

  it('đọc Qty Total gốc (có tính quà) và tính lại SL thật', () => {
    expect(orders[0].printedQtyTotal).toBe(2);
    expect(productQty(orders[0])).toBe(1);
    expect(orders[2].printedQtyTotal).toBe(3);
    expect(productQty(orders[2])).toBe(2);
  });

  it('đọc thông tin vận chuyển', () => {
    expect(orders[0]).toMatchObject({
      recipientName: 'Khách 156',
      phone: '(+84)94*****59',
      sortCode: 'A263B03',
      weight: '3.400 KG',
      cod: true,
      orderTime: '2026-11-07 06:33',
    });
    expect(orders[0].trackingNo).toMatch(/^\d{12}$/);
    expect(orders[0].address).toBe('Phường Xuân Hương Đà Lạt, Lâm Đồng');
  });

  it('xác định các dải để dựng lại nhãn', () => {
    const [p1, p2] = orders[0].pages;
    expect(p1.hasShipping).toBe(true);
    expect(p1.topBand!.bottom).toBeLessThan(105.5);
    expect(p1.topBand!.bottom).toBeGreaterThan(104);
    expect(p1.topBand!.top).toBe(420);
    expect(p1.footerBand).toBeDefined();
    expect(p2.hasShipping).toBe(false);
    expect(p2.qtyTotalBand).toBeDefined();
    // dải của dòng SP không đè lên đường kẻ của dòng trên
    const row = orders[0].rows[1];
    expect(row.band.top).toBeLessThan(orders[0].rows[0].band.bottom + 0.01);
    expect(orders.every((o) => o.composable)).toBe(true);
  });
});
