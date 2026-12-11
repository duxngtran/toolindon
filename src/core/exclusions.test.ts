import { describe, expect, it } from 'vitest';
import { applyExclusions, countExclusionMatches, matchesExtra } from './exclusions.ts';
import { parseOrders } from './parser.ts';
import { CAGE, GIFT_CARD, GIFT_OIL, fakeFile } from './testkit.ts';
import { productQty } from './types.ts';

const orders = parseOrders(fakeFile([
  { orderId: '587000000000000001', rows: [GIFT_CARD, CAGE(['Vuông', 'Đấu'], 2)] },
  { orderId: '587000000000000002', rows: [CAGE(['Vuông', 'Cao'], 1), GIFT_OIL] },
]));

describe('matchesExtra', () => {
  it('khớp khi tên SP CHỨA đoạn chữ, không phân biệt hoa thường / dấu cách / NFD', () => {
    const name = '[QUÀ TẶNG KHÔNG BÁN] Dầu Ủ Lồng 1 Lọ Lên Màu';
    expect(matchesExtra(name, ['dầu ủ  lồng'])).toBe(true);
    expect(matchesExtra(name, ['DẦU Ủ LỒNG'.normalize('NFD')])).toBe(true);
    expect(matchesExtra(name, ['Thẻ Bảo Hành'])).toBe(false);
    expect(matchesExtra(name, ['', '   '])).toBe(false); // ô trống không xoá gì
  });
});

describe('applyExclusions', () => {
  it('mặc định: chỉ bỏ dòng có tiền tố [QUÀ TẶNG KHÔNG BÁN]', () => {
    const out = applyExclusions(orders, { removeGifts: true, extraExclusions: [] });
    expect(out.map((o) => o.rows.map((r) => r.isGift))).toEqual([[true, false], [false, true]]);
    expect(productQty(out[0])).toBe(2);
  });

  it('tắt loại bỏ quà: giữ dòng quà, Qty Total = tổng gốc', () => {
    const out = applyExclusions(orders, { removeGifts: false, extraExclusions: [] });
    expect(out.flatMap((o) => o.rows).every((r) => !r.isGift)).toBe(true);
    expect(productQty(out[0])).toBe(3);
  });

  it('loại trừ thêm theo đoạn chữ người dùng nhập', () => {
    const out = applyExclusions(orders, { removeGifts: false, extraExclusions: ['Thẻ Bảo Hành'] });
    expect(out[0].rows.map((r) => r.isGift)).toEqual([true, false]);
    expect(out[1].rows.map((r) => r.isGift)).toEqual([false, false]);
  });

  it('không sửa dữ liệu gốc (để đổi tuỳ chọn qua lại)', () => {
    applyExclusions(orders, { removeGifts: false, extraExclusions: ['Khung'] });
    expect(orders[0].rows.map((r) => r.isGift)).toEqual([true, false]);
  });

  it('đếm số dòng khớp từng luật (hiện cho người dùng xem trước khi xoá)', () => {
    expect(countExclusionMatches(orders, 'Khung Lồng')).toBe(2);
    expect(countExclusionMatches(orders, 'không có')).toBe(0);
  });
});

describe('applyExclusions — từ khóa quà tùy chỉnh', () => {
  it('giftKeywords thay cho bộ mặc định; dòng khớp được đánh dấu giftLike', () => {
    const out = applyExclusions(orders, { removeGifts: true, extraExclusions: [], giftKeywords: ['Dầu Ủ Lồng 1 Lọ'] });
    expect(out.map((o) => o.rows.map((r) => r.isGift))).toEqual([[false, false], [false, false]]);
    const out2 = applyExclusions(orders, { removeGifts: false, extraExclusions: [] });
    expect(out2[0].rows.map((r) => r.giftLike)).toEqual([true, false]);
  });
});
