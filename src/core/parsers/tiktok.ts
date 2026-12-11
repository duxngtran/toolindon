/** TikTok Shop — parser đầy đủ nằm ở ../parser.ts (xem skill tiktok-label-parser). */
import type { PageLayout } from '../types.ts';

export { parseOrders as parseTiktokPages } from '../parser.ts';

export const isTiktokPage = (layout: PageLayout) => {
  const s = new Set(layout.items.map((i) => i.str.trim()));
  return (s.has('Product Name') && s.has('Seller SKU')) || layout.items.some((i) => /^Order ID:\s*\d{6,}\s*$/.test(i.str.trim()));
};
