/**
 * Nhãn GIẢ của Shopee (SPX / VNPost / GHN) và Viettel Post, đặt chữ đúng toạ độ
 * đo trên nhãn thật (fixtures/private). Không chứa dữ liệu khách thật.
 * Chỉ dùng cho test.
 */
import type { HLine, PageLayout, TextItem } from './types.ts';

export const SHOPEE_W = 297.12;
export const SHOPEE_H = 419.04;
export const A4_W = 594.96;
export const A4_H = 841.92;

/** toạ độ đo từ MÉP TRÊN (như khi nhìn nhãn) → toạ độ PDF */
const at = (H: number) => (str: string, x: number, top: number, fs = 7.5, w = str.length * fs * 0.5): TextItem =>
  ({ str, x, y: H - top, w, fs });
const hl = (H: number, x0: number, x1: number, top: number): HLine => ({ x0, x1, y0: H - top - 0.4, y1: H - top + 0.4 });

export type ShopeeKind = 'spx' | 'vnpost' | 'ghn';

export interface FakeShopeeProduct { name: string; variant: string; qty: number }

export interface FakeShopeeOrder {
  kind: ShopeeKind;
  orderId: string;
  tracking?: string;
  recipient?: string;
  address?: string[];
  products: FakeShopeeProduct[];
  /** Tổng SL in trên nhãn (mặc định = tổng SL các dòng) — khác đi để giả lập SP bị ẩn */
  declaredQty?: number;
}

/** SPX ngắt dòng giữa chữ (theo số ký tự); VNPost/GHN ngắt theo từ. */
function wrapProduct(text: string, kind: ShopeeKind, width = 54): string[] {
  if (kind === 'spx') {
    const out: string[] = [];
    for (let i = 0; i < text.length; i += width) out.push(text.slice(i, i + width).trim());
    return out.filter(Boolean);
  }
  const out: string[] = [];
  let cur = '';
  for (const w of text.split(' ')) {
    if (cur && (cur + ' ' + w).length > width) { out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) out.push(cur);
  return out;
}

export function fakeShopeePage(o: FakeShopeeOrder, fileIndex = 0, pageIndex = 0): PageLayout {
  const T = at(SHOPEE_H);
  const x = o.kind === 'spx' ? 11.3 : o.kind === 'ghn' ? 9.9 : 5.6;
  const tracking = o.tracking ?? (o.kind === 'spx' ? 'SPXVN05' + o.orderId.slice(-10) : o.kind === 'vnpost' ? 'CX' + o.orderId.slice(-9) + 'VN' : 'GR' + o.orderId.slice(-6));
  const declared = o.declaredQty ?? o.products.reduce((s, p) => s + p.qty, 0);
  const items: TextItem[] = [
    T('Mã vận đơn:', 141.4, 47.1), T(tracking, 190.9, 47.1),
    T('Mã đơn hàng:', 140.4, 59.8), T(o.orderId, 190.9, 59.8),
    T('Từ:', 11.3, 74.8), T('Đến:', 151.3, 74.8),
    T('Cửa Hàng Mẫu', 11.3, 85.3), T(o.recipient ?? 'Khách Hàng Mẫu', 151.3, 85.3),
    T('Số 1 Đường Mẫu, Xã Mẫu, Huyện', 11.3, 92.8),
    ...(o.address ?? ['Số 9 Ngõ Mẫu, Phường Mẫu,', 'Quận Mẫu, Hà Nội']).map((a, i) => T(a, 151.3, 92.8 + i * 7.5)),
    T('SĐT: 84000000000', 11.3, 107.7),
    T('HN-20-24-TH04', 50.5, 159.3, 17.2),
    T(`Nội dung hàng (Tổng SL sản phẩm: ${declared})`, x, 176.6),
  ];
  let top = 188.5;
  o.products.forEach((p, i) => {
    for (const line of wrapProduct(`${i + 1}. ${p.name}, ${p.variant}, SL: ${p.qty}`, o.kind)) {
      items.push(T(line, x, top));
      top += 7.5;
    }
  });
  items.push(
    T('HN-21-18-01', 215.6, 259.6, 12),
    T('Ngày đặt hàng:', 214.7, 281.3),
    T('Người gửi phải cam kết hàng hóa có đầy đủ các hóa đơn', 11.3, 296.3, 6),
    T('Tiền thu Người nhận:', 12.7, 325.4), T('Khối lượng tối đa: 600 g', 168.2, 325.4),
    T('0 VND', 52.4, 360.6, 17.2),
  );
  if (o.kind === 'spx') items.push(T('SPX tuyển dụng NV giao hàng/NV bưu cục', 9.9, 398.7, 7.1));
  if (o.kind === 'vnpost') items.push(T('Đơn vị vận chuyển: VNPost Tiết Kiệm', 96.1, 65.1, 8.2));
  const hLines = [hl(SHOPEE_H, 9.7, 287.3, 120), hl(SHOPEE_H, 9.7, 287.3, 170), hl(SHOPEE_H, 9.7, 287.3, 318)];
  return { fileIndex, pageIndex, width: SHOPEE_W, height: SHOPEE_H, items, hLines };
}

export interface FakeViettelOrder {
  seq: number;
  tracking: string;
  ref?: string;
  recipient?: string;
  phone?: string;
  address?: string;
  /** mỗi SP: các dòng in (dòng đầu dạng "n x TÊN") */
  products: string[][];
}

export function fakeViettelPage(o: FakeViettelOrder, fileIndex = 0, pageIndex = 0): PageLayout {
  const T = at(A4_H);
  const items: TextItem[] = [
    T(String(o.seq), 420.1, 6.4, 6.4),
    T('HÀ NỘI', 207, 12.1, 7.8),
    T('TTKT1 - TÂY HỒ - PUT - 018', 222.5, 69.1, 11.4),
    T('4.9 / 4.9 KG / 20 X 15 X 30 (CM) / TIẾT KIỆM', 223.2, 84.1, 6.4),
    T('CÔNG TY TNHH … | 11/12/2026 14:14:04', 179.2, 97.6, 6.4), T(o.ref ?? o.tracking, 340, 97.6, 6.4),
    T(o.tracking, 277.1, 151.8, 8.5),
    T('CỬA HÀNG MẪU / 084****000', 194.9, 167.4, 7.8),
    T('Xóm Mẫu, X.Mẫu,…', 192.8, 178.1, 7.8),
    T(`${o.recipient ?? 'Khách Mẫu'} / ${o.phone ?? '090****000'}`, 198.5, 193.8, 7.8),
    T(o.address ?? 'Số 1 Ngõ Mẫu, P.Mẫu,…', 195.6, 203.8, 7.8),
    T('Thu tiền xem hàng: 30.000đ;', 180, 220.9, 7.8),
    T('CHO XEM HÀNG', 352.4, 238, 7.8),
    T('189.000 đ', 229.1, 239.4, 12.8),
    T('11-12-2026', 357, 321.3, 8.5),
    T('14:13', 367.7, 330.6, 8.5),
    T('Ghi chú: Gọi điện cho khách trước khi giao;', 180.7, 341.3, 7.1),
  ];
  let top = 269.3;
  for (const prod of o.products) for (const line of prod) { items.push(T(line, 180.7, top, 7.8)); top += 9.3; }
  const hLines = [
    hl(A4_H, 180, 415, 52), hl(A4_H, 180, 415, 155), hl(A4_H, 180, 415, 207),
    hl(A4_H, 180, 415, 245), hl(A4_H, 179, 414, 377),
  ];
  return { fileIndex, pageIndex, width: A4_W, height: A4_H, items, hLines };
}
