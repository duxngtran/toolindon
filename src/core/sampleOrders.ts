/**
 * 34 đơn GIẢ mô phỏng đợt in mẫu: 65 trang (31 đơn bị tràn trang),
 * 30 dòng quà (2 loại), nhiều phân loại, SL 1–3, 2 đơn hỗn hợp,
 * 1 cặp đơn trùng khách. Tên/địa chỉ đều bịa.
 */
import { CAGE, GIFT_CARD, GIFT_OIL, type FakeOrder, type FakeRow } from './testkit.ts';

const VD = ['Vuông', 'Đấu,', 'Khung', 'Nậm Móc'];
const VC = ['Vuông', 'Cao,', 'Khung', 'Nậm Móc'];
const COMBO = (variant: string[], qty = 1): FakeRow => ({
  name: ['Combo Ráp Sẵn Lồng Full Phụ', 'Kiện Hút Mật, Khuyên, Ốc Mít Tre', 'Già - Vào Dầu Ủ Sẵn'],
  variant,
  seller: ['COMBO-TG'],
  qty,
});

const NAMES = ['An', 'Bình', 'Chi', 'Dũng', 'Giang', 'Hà', 'Hùng', 'Khoa', 'Lan', 'Minh', 'Nam', 'Ngọc', 'Phúc', 'Quân', 'Sơn', 'Thảo', 'Trang'];

export function sample34Orders(): FakeOrder[] {
  const specs: { rows: FakeRow[]; overflow: boolean; recipient?: string; address?: string[] }[] = [];
  const product = (i: number): FakeRow => {
    const qty = [1, 1, 2, 1, 3, 1, 2][i % 7];
    switch (i % 5) {
      case 0: return CAGE(VD, qty);
      case 1: return CAGE(VC, qty, '[Cáp Nâu]');
      case 2: return COMBO(['COMBO 2', 'Con'], qty);
      case 3: return CAGE(VC, qty);
      default: return COMBO(['COMBO 1', 'Con'], qty);
    }
  };
  for (let i = 0; i < 34; i++) {
    const gift = i < 30 ? (i % 6 === 5 ? GIFT_OIL : GIFT_CARD) : null;
    const rows: FakeRow[] = [product(i)];
    if (i === 7 || i === 21) rows.push(product(i + 1)); // đơn hỗn hợp
    if (gift) { if (i % 3 === 0) rows.push(gift); else rows.unshift(gift); }
    specs.push({ rows, overflow: i < 31 });
  }
  // cặp trùng khách: đơn 4 và đơn 19
  specs[4].recipient = specs[19].recipient = 'Khách Trùng Tên';
  specs[4].address = specs[19].address = ['Số 9 Đường Mẫu,', 'Hà Nội'];
  return specs.map((s, i) => ({
    orderId: String(587100000000000000n + BigInt(i * 7919)),
    tracking: String(862700000000 + i * 104729),
    recipient: s.recipient ?? `Khách ${NAMES[i % NAMES.length]} ${i + 1}`,
    address: s.address ?? [`Số ${i + 1} Phố Giả,`, i % 2 ? 'Đà Lạt' : 'Hà Nội'],
    rows: s.rows,
    overflow: s.overflow,
  }));
}
