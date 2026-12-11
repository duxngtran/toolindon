/**
 * Sắp xếp & nhóm đơn để đóng gói:
 *  - Nhóm theo TÊN SP (mọi phân loại của cùng 1 SP chung 1 nhóm).
 *  - Trong nhóm: cùng phân loại đứng liền nhau, rồi số lượng tăng dần
 *    (giữ thứ tự gốc khi bằng nhau).
 *  - Đơn mua nhiều phân loại của CÙNG 1 SP vẫn thuộc nhóm SP đó (không phải hỗn hợp).
 *  - Đơn nhiều SP khác nhau: 'separate' → nhóm "Đơn hỗn hợp" ở cuối;
 *    'primary' → xếp theo SP chính (SL lớn nhất) và ghi "+ SP khác".
 *  - Đánh dấu đơn trùng khách/địa chỉ.
 */
import { isGiftName } from './parser.ts';
import { PLATFORM_ORDER } from './platforms.ts';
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
  /** Phân loại của SP chính; nhiều phân loại thì nối bằng " + " */
  variant: string;
  /** Tổng SL thật (không tính quà) */
  qty: number;
  isMixed: boolean;
  indexInGroup: number;
  groupSize: number;
  sameCustomer?: { index: number; count: number };
}

export interface VariantCount { variant: string; orders: number; qty: number }

export interface OrderGroup {
  key: string;
  name: string;
  /** Các phân loại trong nhóm, theo thứ tự xuất hiện trong file kết quả */
  variants: VariantCount[];
  isMixed: boolean;
  orders: PlacedOrder[];
  totalQty: number;
}

export const MIXED_KEY = '__mixed__';
const collator = new Intl.Collator('vi', { sensitivity: 'base', numeric: true });

const norm = (s: string) => s.normalize('NFC').toLocaleLowerCase('vi').replace(/\s+/g, ' ').trim();
export const productKey = (name: string, variant: string) => `${norm(name)}\u0000${norm(variant)}`;

export const nameKey = (name: string) => norm(name);

/** Tên dùng để XẾP: bỏ các nhãn trong ngoặc ở đầu ("[Tự Ráp]", "[ MUA 1 TẶNG 1 ]"…) */
export const sortName = (name: string) => name.replace(/^(\s*\[[^\]]*\]\s*)+/, '').trim() || name;

export function customerKey(o: Order): string {
  return [o.recipientName, o.address, o.phone].map(norm).join('|');
}

/**
 * Các SP thật của đơn (gộp dòng cùng SP+phân loại). Dòng quà [QUÀ TẶNG KHÔNG BÁN]
 * luôn bị bỏ qua khi nhóm/nhặt hàng — kể cả khi người dùng chọn giữ quà trên nhãn.
 */
export function distinctProducts(o: Order): { name: string; variant: string; qty: number }[] {
  const map = new Map<string, { name: string; variant: string; qty: number }>();
  for (const r of productRows(o) as OrderRow[]) {
    if (r.giftLike ?? isGiftName(r.name)) continue;
    const k = productKey(r.name, r.variant);
    const e = map.get(k);
    if (e) e.qty += r.qty;
    else map.set(k, { name: r.name, variant: r.variant, qty: r.qty });
  }
  return [...map.values()];
}

/** Gom các dòng SP theo tên: mỗi tên SP → các phân loại + tổng SL */
function productsByName(o: Order) {
  const map = new Map<string, { name: string; variants: { variant: string; qty: number }[]; qty: number }>();
  for (const p of distinctProducts(o)) {
    const k = nameKey(p.name);
    const e = map.get(k) ?? { name: p.name, variants: [], qty: 0 };
    e.variants.push({ variant: p.variant, qty: p.qty });
    e.qty += p.qty;
    map.set(k, e);
  }
  return [...map.values()];
}

export function arrangeOrders(orders: Order[], opts: ArrangeOptions): { groups: OrderGroup[]; placed: PlacedOrder[] } {
  const groups = new Map<string, OrderGroup>();
  const sortKey = new Map<PlacedOrder, { variant: string; qty: number; mixed: number; platform: number; idx: number }>();

  orders.forEach((order, idx) => {
    const prods = productsByName(order);
    const totalQty = prods.reduce((s, p) => s + p.qty, 0);
    const isMixed = prods.length !== 1;
    let key: string; let name = ''; let variant = ''; let mainQty = totalQty;
    if (isMixed && (opts.mixedMode === 'separate' || prods.length === 0)) {
      key = MIXED_KEY;
    } else {
      const main = prods.reduce((a, b) => (b.qty > a.qty ? b : a));
      name = main.name;
      variant = [...main.variants].sort((a, b) => collator.compare(a.variant, b.variant)).map((v) => v.variant).join(' + ');
      mainQty = main.qty;
      key = nameKey(name);
    }
    let g = groups.get(key);
    if (!g) {
      g = { key, name, variants: [], isMixed: key === MIXED_KEY, orders: [], totalQty: 0 };
      groups.set(key, g);
    }
    const p: PlacedOrder = { order, groupKey: key, name, variant, qty: totalQty, isMixed, indexInGroup: 0, groupSize: 0 };
    g.orders.push(p);
    g.totalQty += totalQty;
    // xếp theo phân loại, rồi SL của SP chính (đơn thuần: = tổng SL)
    sortKey.set(p, { variant, qty: mainQty, mixed: isMixed ? 1 : 0, platform: PLATFORM_ORDER.indexOf(order.platform), idx });
  });

  const sorted = [...groups.values()].sort((a, b) => {
    if (a.isMixed !== b.isMixed) return a.isMixed ? 1 : -1;
    return collator.compare(sortName(a.name), sortName(b.name)) || collator.compare(a.name, b.name);
  });

  const placed: PlacedOrder[] = [];
  for (const g of sorted) {
    g.orders.sort((a, b) => {
      const ka = sortKey.get(a)!; const kb = sortKey.get(b)!;
      // Tên SP + phân loại → SL tăng dần → sàn (chỉ để xếp các đơn giống hệt nhau)
      return collator.compare(ka.variant, kb.variant) || ka.qty - kb.qty || ka.mixed - kb.mixed || ka.platform - kb.platform || ka.idx - kb.idx;
    });
    g.orders.forEach((p, i) => { p.indexInGroup = i + 1; p.groupSize = g.orders.length; });
    if (!g.isMixed) {
      for (const p of g.orders) {
        const v = g.variants.find((x) => x.variant === p.variant);
        if (v) { v.orders++; v.qty += p.qty; } else g.variants.push({ variant: p.variant, orders: 1, qty: p.qty });
      }
    }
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
