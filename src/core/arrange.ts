/**
 * Sắp xếp & nhóm đơn để đóng gói:
 *  - Nhóm theo Tên SP + Phân loại; nhóm cùng tên SP đứng liền nhau.
 *  - Trong nhóm: số lượng tăng dần (giữ thứ tự gốc khi bằng nhau).
 *  - Đơn nhiều SP khác nhau: 'separate' → nhóm "Đơn hỗn hợp" ở cuối;
 *    'primary' → xếp theo SP chính (SL lớn nhất) và ghi "+ SP khác".
 *  - Đánh dấu đơn trùng khách/địa chỉ.
 */
import { productRows, type Order, type OrderRow } from './types.ts';

export type MixedMode = 'separate' | 'primary';

export interface ArrangeOptions {
  mixedMode: MixedMode;
}

export interface PlacedOrder {
  order: Order;
  groupKey: string;
  /** SP dùng để xếp (SP chính) */
  name: string;
  variant: string;
  /** Tổng SL thật (không tính quà) */
  qty: number;
  isMixed: boolean;
  indexInGroup: number;
  groupSize: number;
  sameCustomer?: { index: number; count: number };
}

export interface OrderGroup {
  key: string;
  name: string;
  variant: string;
  isMixed: boolean;
  orders: PlacedOrder[];
  totalQty: number;
}

export const MIXED_KEY = '__mixed__';
const collator = new Intl.Collator('vi', { sensitivity: 'base', numeric: true });

const norm = (s: string) => s.normalize('NFC').toLocaleLowerCase('vi').replace(/\s+/g, ' ').trim();
export const productKey = (name: string, variant: string) => `${norm(name)}\u0000${norm(variant)}`;

export function customerKey(o: Order): string {
  return [o.recipientName, o.address, o.phone].map(norm).join('|');
}

/** Gộp các dòng cùng SP+phân loại (hiếm, nhưng có thể có) */
export function distinctProducts(o: Order): { name: string; variant: string; qty: number }[] {
  const map = new Map<string, { name: string; variant: string; qty: number }>();
  for (const r of productRows(o) as OrderRow[]) {
    const k = productKey(r.name, r.variant);
    const e = map.get(k);
    if (e) e.qty += r.qty;
    else map.set(k, { name: r.name, variant: r.variant, qty: r.qty });
  }
  return [...map.values()];
}

export function arrangeOrders(orders: Order[], opts: ArrangeOptions): { groups: OrderGroup[]; placed: PlacedOrder[] } {
  const groups = new Map<string, OrderGroup>();
  const sortKey = new Map<PlacedOrder, [number, number, number]>();

  orders.forEach((order, idx) => {
    const prods = distinctProducts(order);
    const totalQty = prods.reduce((s, p) => s + p.qty, 0);
    const isMixed = prods.length !== 1;
    let key: string; let name = ''; let variant = ''; let mainQty = totalQty;
    if (isMixed && (opts.mixedMode === 'separate' || prods.length === 0)) {
      key = MIXED_KEY;
    } else {
      const main = prods.reduce((a, b) => (b.qty > a.qty ? b : a));
      name = main.name; variant = main.variant; mainQty = main.qty;
      key = productKey(name, variant);
    }
    let g = groups.get(key);
    if (!g) {
      g = { key, name, variant, isMixed: key === MIXED_KEY, orders: [], totalQty: 0 };
      groups.set(key, g);
    }
    const p: PlacedOrder = { order, groupKey: key, name, variant, qty: totalQty, isMixed, indexInGroup: 0, groupSize: 0 };
    g.orders.push(p);
    g.totalQty += totalQty;
    // xếp theo SL của SP chính (đơn thuần: = tổng SL)
    sortKey.set(p, [mainQty, isMixed ? 1 : 0, idx]);
  });

  const sorted = [...groups.values()].sort((a, b) => {
    if (a.isMixed !== b.isMixed) return a.isMixed ? 1 : -1;
    return collator.compare(a.name, b.name) || collator.compare(a.variant, b.variant);
  });

  const placed: PlacedOrder[] = [];
  for (const g of sorted) {
    g.orders.sort((a, b) => {
      const ka = sortKey.get(a)!; const kb = sortKey.get(b)!;
      return ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2];
    });
    g.orders.forEach((p, i) => { p.indexInGroup = i + 1; p.groupSize = g.orders.length; });
    placed.push(...g.orders);
  }

  // trùng khách: đánh số theo thứ tự xuất hiện trong file kết quả
  const byCustomer = new Map<string, PlacedOrder[]>();
  for (const p of placed) {
    const k = customerKey(p.order);
    if (!p.order.recipientName) continue;
    byCustomer.set(k, [...(byCustomer.get(k) ?? []), p]);
  }
  for (const list of byCustomer.values()) {
    if (list.length < 2) continue;
    list.forEach((p, i) => { p.sameCustomer = { index: i + 1, count: list.length }; });
  }

  return { groups: sorted, placed };
}
