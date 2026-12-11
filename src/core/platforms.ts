/**
 * Nhận diện sàn của từng trang và gọi đúng parser. Mọi parser trả về cùng
 * một dạng `Order` (sàn, mã vận đơn, mã đơn, người nhận, địa chỉ, các dòng SP).
 */
import { buildLines } from './lines.ts';
import { isShopeeLabel, parseShopeePage, shopeeKind } from './parsers/shopee.ts';
import { isTiktokPage, parseTiktokPages } from './parsers/tiktok.ts';
import { isViettelLabel, parseViettelPage } from './parsers/viettel.ts';
import type { Order, PageLayout, Platform } from './types.ts';

export const PLATFORM_LABEL: Record<Platform, string> = {
  tiktok: 'TikTok',
  spx: 'SPX',
  vnpost: 'VNPost',
  ghn: 'GHN',
  shopee: 'Shopee',
  viettel: 'Viettel Post',
};

/** Thứ tự sàn khi 2 đơn giống hệt nhau (cùng SP, phân loại, SL) */
export const PLATFORM_ORDER: Platform[] = ['tiktok', 'spx', 'vnpost', 'ghn', 'shopee', 'viettel'];

export function detectPlatform(layout: PageLayout): Platform | null {
  if (isTiktokPage(layout)) return 'tiktok';
  const text = buildLines(layout.items).map((l) => l.text).join('\n');
  if (isShopeeLabel(text)) return shopeeKind(text, /Mã vận đơn:\s*([A-Z0-9]+)/i.exec(text)?.[1] ?? '');
  if (isViettelLabel(text, layout.items)) return 'viettel';
  return null;
}

export interface ParsedPages {
  orders: Order[];
  /** Trang không nhận ra mẫu đơn → in nguyên bản, không sắp xếp */
  unknownPages: PageLayout[];
  /** Sàn của từng trang (cùng thứ tự đầu vào) */
  pagePlatforms: (Platform | null)[];
}

export function parseAllPages(layouts: PageLayout[]): ParsedPages {
  const orders: Order[] = [];
  const unknownPages: PageLayout[] = [];
  const pagePlatforms = layouts.map(detectPlatform);
  let tiktokRun: PageLayout[] = [];
  const flush = () => {
    if (tiktokRun.length) orders.push(...parseTiktokPages(tiktokRun));
    tiktokRun = [];
  };
  layouts.forEach((l, i) => {
    const p = pagePlatforms[i];
    if (p === 'tiktok') { tiktokRun.push(l); return; }
    flush();
    const o = p === 'viettel' ? parseViettelPage(l) : p ? parseShopeePage(l) : null;
    if (o) orders.push(o);
    else { unknownPages.push(l); pagePlatforms[i] = null; }
  });
  flush();
  return { orders, unknownPages, pagePlatforms };
}
