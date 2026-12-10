/**
 * Dựng PageLayout giả theo đúng toạ độ đo được trên nhãn TikTok thật
 * (khổ 298×420pt). Chỉ dùng cho test.
 */
import type { HLine, PageLayout, TextItem } from './types.ts';

const T = (str: string, x: number, y: number, fs = 7.3, w = str.length * fs * 0.5): TextItem => ({ str, x, y, w, fs });
const full = (y: number): HLine => ({ y0: y, y1: y + 0.6, x0: 5.8, x1: 292.3 });

export interface FakeRow { name: string[]; variant?: string[]; seller?: string[]; qty: number }

export interface FakeOrder {
  orderId: string;
  tracking?: string;
  recipient?: string;
  address?: string[];
  rows: FakeRow[];
  /** true: Qty Total bị đẩy sang trang 2 (trang tràn) */
  overflow?: boolean;
}

const LINE_H = 8.2;

function shippingItems(o: FakeOrder): TextItem[] {
  const trk = o.tracking ?? '8626' + o.orderId.slice(-8);
  return [
    T('V', 8.6, 408, 6.9),
    T(trk, 74.8, 341.2, 22.7, 151.2),
    T('COD', 17.9, 388.9, 8.6),
    T('Người gửi', 17.4, 328.4, 5.7),
    T('Long Chim Tran Gia 102', 46.3, 327.2, 9),
    T('Người nhận', 17.1, 311.8, 5.7),
    T(o.recipient ?? 'Khách ' + o.orderId.slice(-3), 50.6, 307.2, 12.8),
    T('(+84)94*****59', 114.3, 284.3, 9.9),
    T('A263B03', 191.6, 282.4, 19.9),
    ...(o.address ?? ['Phường Xuân Hương Đà Lạt,', 'Lâm Đồng']).map((a, i) => T(a, 19.1, 215.4 - i * 18.8, 9.4)),
    T('ĐƯỢC ĐỒNG KIÊM', 114.1, 190.8, 8),
    T('Trọng lượng:', 147.3, 180.3, 5.7),
    T('3.400 KG', 245.2, 179.8, 7.1),
    T('Order ID:', 147.7, 170.9, 5.7),
    T(o.orderId, 204.6, 169.4, 7.1),
    T('Thời gian đặt hàng:', 147.3, 156.5, 5.7),
    T('2026-11-07 06:33', 220.3, 156.1, 6.9),
  ];
}

function header(yTransit: number): TextItem[] {
  const yh = yTransit - 10.5;
  return [
    T('In transit by: 07/11/2026 23:59', 6.3, yTransit, 7.3, 98.8),
    T('Product Name', 5.8, yh), T('SKU', 129.6, yh), T('Seller SKU', 172.2, yh), T('Qty', 264.6, yh),
  ];
}

/** Trả về các trang của một đơn. */
export function fakeOrderPages(o: FakeOrder, fileIndex = 0, startPage = 0): PageLayout[] {
  const pages: PageLayout[] = [];
  let items: TextItem[] = [...shippingItems(o), ...header(120.6)];
  let lines: HLine[] = [full(105.5)];
  let lineY = 105.5;
  for (const r of o.rows) {
    const top = lineY - 8.8;
    r.name.forEach((s, i) => items.push(T(s, 5.8, top - i * LINE_H)));
    (r.variant ?? ['Mặc định']).forEach((s, i) => items.push(T(s, 129.6, top - i * LINE_H)));
    (r.seller ?? []).forEach((s, i) => items.push(T(s, 172.2, top - i * LINE_H)));
    items.push(T(String(r.qty), 268.6, top));
    const nLines = Math.max(r.name.length, r.variant?.length ?? 1);
    lineY = top - (nLines - 1) * LINE_H - 4.6;
    lines.push(full(lineY));
  }
  const total = o.rows.reduce((s, r) => s + r.qty, 0);
  const pushTotalAndFooter = (yLine: number) => {
    items.push(T('Qty Total:', 252.2, yLine - 8.8), T(String(total), 288.3, yLine - 8.8));
    const yt = yLine - 13.4;
    lines.push(full(yt));
    items.push(T(`Order ID: ${o.orderId}`, 208.1, yt - 10.9, 5.9, 84.3));
    lines.push(full(yt - 22.5));
  };
  if (o.overflow) {
    items.push(T(`Order ID: ${o.orderId}`, 208.1, lineY - 10.9, 5.9, 84.3));
    lines.push(full(lineY - 22.5));
    pages.push({ fileIndex, pageIndex: startPage, width: 298, height: 420, items, hLines: lines });
    items = header(410.4);
    lines = [full(395.3)];
    pushTotalAndFooter(395.3);
    pages.push({ fileIndex, pageIndex: startPage + 1, width: 298, height: 420, items, hLines: lines });
  } else {
    pushTotalAndFooter(lineY);
    pages.push({ fileIndex, pageIndex: startPage, width: 298, height: 420, items, hLines: lines });
  }
  return pages;
}

export function fakeFile(orders: FakeOrder[], fileIndex = 0): PageLayout[] {
  const out: PageLayout[] = [];
  for (const o of orders) out.push(...fakeOrderPages(o, fileIndex, out.length));
  return out;
}

export const GIFT_CARD: FakeRow = {
  name: ['[QUÀ TẶNG KHÔNG BÁN] Thẻ Bảo', 'Hành Sản Phẩm Và Thư Cảm Ơn', 'Lồng Chim Trần Gia'],
  qty: 1,
};
export const GIFT_OIL: FakeRow = {
  name: ['[QUÀ TẶNG KHÔNG BÁN] Dầu Ủ', 'Lồng 1 Lọ Lên Màu Lồng, Bóng'],
  qty: 1,
};
export const CAGE = (variant = ['Vuông', 'Đấu,', 'Khung', 'Nậm Móc'], qty = 1, tag = '[Tự Ráp]'): FakeRow => ({
  name: [`${tag} Khung Lồng Chim Chào`, 'Mào Tre Già Cửa Lá Đề, Vuông', 'Đấu, Thái Đấu - Tặng Kèm Dầu Ủ', 'Lồng'],
  variant,
  seller: ['17298587708287571', '76_1'],
  qty,
});
