/**
 * Tạo file mẫu GIẢ (không có dữ liệu khách thật) cho các sàn ngoài TikTok:
 *   fixtures/sample-shopee.pdf  — 6 nhãn: SPX ×3, VNPost ×1, GHN ×2 (có quà "tặng kèm")
 *   fixtures/sample-viettel.pdf — 4 nhãn Viettel Post khổ A4 (đơn số 3 có quà)
 *   node scripts/make-fixture-platforms.ts
 */
import fs from 'node:fs';
import { renderFakePdf } from '../src/core/fakePdf.ts';
import { fakeShopeePage, fakeViettelPage } from '../src/core/testkitPlatforms.ts';

const font = new Uint8Array(fs.readFileSync('src/assets/BeVietnamPro_400Regular.ttf'));
const HYG = 'Nước giặt Hygiene 1800ml Thái Lan';

const shopee = [
  fakeShopeePage({ kind: 'spx', orderId: '250421MAU00001', recipient: 'Khách Mẫu A', products: [{ name: 'Sữa Tắm Mẫu Hương Hoa 500ml', variant: 'Nâu hoa sen', qty: 1 }] }, 0, 0),
  fakeShopeePage({ kind: 'spx', orderId: '250421MAU00002', recipient: 'Khách Mẫu B', products: [{ name: HYG, variant: 'Đen', qty: 1 }, { name: 'Túi lưới giặt đồ tặng kèm', variant: '', qty: 1 }] }, 0, 1),
  fakeShopeePage({ kind: 'spx', orderId: '250421MAU00003', recipient: 'Khách Mẫu B', products: [{ name: '[ MUA 1 TẶNG 1 ]Nước giặt Mẫu túi 1800ml', variant: 'Đen', qty: 1 }] }, 0, 2),
  fakeShopeePage({ kind: 'vnpost', orderId: '2503119MAU0004', recipient: 'Khách Mẫu C', products: [{ name: HYG, variant: 'Đen', qty: 4 }] }, 0, 3),
  fakeShopeePage({ kind: 'ghn', orderId: '261210MAU00005', recipient: 'Khách Mẫu D', products: [{ name: 'Áo Khoác Gió Mẫu', variant: '', qty: 200 }] }, 0, 4),
  fakeShopeePage({ kind: 'ghn', orderId: '261210MAU00006', recipient: 'Khách Mẫu D', products: [{ name: 'Áo Khoác Gió Mẫu', variant: '', qty: 200 }] }, 0, 5),
];
const viettel = [
  fakeViettelPage({ seq: 1, tracking: 'PKE1000000001', recipient: 'Khách Mẫu E', products: [['1 x TẨY MỐC TƯỜNG MẪU DUNG', 'TÍCH:5L']] }, 0, 0),
  fakeViettelPage({ seq: 2, tracking: 'PKE1000000002', recipient: 'Khách Mẫu F', products: [['2 x TẨY MỐC TƯỜNG MẪU DUNG', 'TÍCH:5L']] }, 0, 1),
  fakeViettelPage({ seq: 3, tracking: 'PKE1000000003', recipient: 'Khách Mẫu G', products: [['1 x TẨY MỐC TƯỜNG MẪU DUNG', 'TÍCH:5L'], ['1 x Miếng chà xanh tặng kèm']] }, 0, 2),
  fakeViettelPage({ seq: 4, tracking: 'PKE1000000004', recipient: 'Khách Mẫu H', products: [['1 x TẨY MỐC TƯỜNG MẪU DUNG', 'TÍCH:5L'], ['3 x SIÊU TẨY ĐA NĂNG MẪU']] }, 0, 3),
];
for (const [name, pages] of [['sample-shopee', shopee], ['sample-viettel', viettel]] as const) {
  const bytes = await renderFakePdf([...pages], font);
  fs.writeFileSync(`fixtures/${name}.pdf`, bytes);
  console.log(`fixtures/${name}.pdf: ${pages.length} trang, ${(bytes.length / 1024).toFixed(0)} KB`);
}
