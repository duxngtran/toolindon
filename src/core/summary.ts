/** Picking list (tổng SL theo mẫu/phân loại) và CSV đối soát. */
import { distinctProducts, productKey, type PlacedOrder } from './arrange.ts';
import { giftRows } from './types.ts';

export interface PickLine {
  name: string;
  variant: string;
  orders: number;
  qty: number;
}

const collator = new Intl.Collator('vi', { sensitivity: 'base', numeric: true });

export function pickingList(placed: PlacedOrder[]): PickLine[] {
  const map = new Map<string, PickLine>();
  for (const p of placed) {
    for (const prod of distinctProducts(p.order)) {
      const k = productKey(prod.name, prod.variant);
      const e = map.get(k) ?? { name: prod.name, variant: prod.variant, orders: 0, qty: 0 };
      e.orders += 1;
      e.qty += prod.qty;
      map.set(k, e);
    }
  }
  return [...map.values()].sort((a, b) => collator.compare(a.name, b.name) || collator.compare(a.variant, b.variant));
}

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV UTF-8 (thêm BOM khi tải về để Excel hiển thị đúng tiếng Việt). */
export function ordersCsv(placed: PlacedOrder[]): string {
  const head = [
    'STT', 'Order ID', 'Mã vận đơn', 'COD', 'Người nhận', 'SĐT', 'Địa chỉ', 'Sản phẩm', 'Phân loại',
    'Tổng SL', 'Số dòng quà đã bỏ', 'Khối lượng', 'Thời gian đặt', 'Nhóm', 'Trùng khách',
  ];
  const lines = [head.map(csvCell).join(',')];
  placed.forEach((p, i) => {
    const o = p.order;
    const prods = distinctProducts(o);
    lines.push([
      i + 1,
      `'${o.orderId}`, // giữ nguyên chuỗi số dài khi mở bằng Excel
      `'${o.trackingNo}`,
      o.cod ? 'COD' : '',
      o.recipientName,
      o.phone,
      o.address,
      prods.map((x) => `${x.name} x${x.qty}`).join(' | '),
      prods.map((x) => x.variant).join(' | '),
      p.qty,
      giftRows(o).length,
      o.weight,
      o.orderTime,
      p.isMixed && !p.name ? 'Đơn hỗn hợp' : `${p.indexInGroup}/${p.groupSize}`,
      p.sameCustomer ? `${p.sameCustomer.index}/${p.sameCustomer.count}` : '',
    ].map(csvCell).join(','));
  });
  return lines.join('\n') + '\n';
}
