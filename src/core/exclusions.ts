/**
 * Luật loại trừ dòng sản phẩm khỏi nhãn:
 *  - removeGifts: bỏ dòng quà theo từ khóa (gifts.ts; mặc định bật)
 *  - extraExclusions: bỏ thêm dòng có tên SP CHỨA một trong các đoạn chữ này
 * Dòng bị loại được đánh dấu `isGift = true` (= "không in, không tính SL").
 */
import { DEFAULT_GIFT_KEYWORDS, isGiftName } from './gifts.ts';
import type { Order } from './types.ts';

export interface ExclusionOptions {
  removeGifts: boolean;
  extraExclusions: string[];
  /** Từ khóa quà (người dùng sửa được); bỏ trống = bộ mặc định */
  giftKeywords?: readonly string[];
}

const norm = (s: string) => s.normalize('NFC').toLocaleLowerCase('vi').replace(/\s+/g, ' ').trim();

export function matchesExtra(name: string, extras: string[]): boolean {
  const n = norm(name);
  return extras.some((t) => {
    const k = norm(t);
    return k.length > 0 && n.includes(k);
  });
}

/** Trả về bản sao đơn với cờ loại trừ tính lại; không sửa dữ liệu gốc. */
export function applyExclusions(orders: Order[], opts: ExclusionOptions): Order[] {
  const kw = opts.giftKeywords ?? DEFAULT_GIFT_KEYWORDS;
  return orders.map((o) => ({
    ...o,
    rows: o.rows.map((r) => {
      const giftLike = isGiftName(r.name, kw);
      return { ...r, giftLike, isGift: (opts.removeGifts && giftLike) || matchesExtra(r.name, opts.extraExclusions) };
    }),
  }));
}

/** Số dòng SP (không tính dòng quà) khớp một đoạn chữ — để xem trước khi xoá. */
export function countExclusionMatches(orders: Order[], text: string, giftKeywords: readonly string[] = DEFAULT_GIFT_KEYWORDS): number {
  return orders.reduce((s, o) => s + o.rows.filter((r) => !isGiftName(r.name, giftKeywords) && matchesExtra(r.name, [text])).length, 0);
}
