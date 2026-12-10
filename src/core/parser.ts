/**
 * tiktok-label-parser — đọc nhãn "Shipping label + Packing slip" của
 * TikTok Shop (khổ A6 298×420pt) thành danh sách đơn.
 *
 * Bố cục 1 nhãn (toạ độ PDF, gốc dưới-trái):
 *   - Phần vận chuyển (barcode, mã vận đơn, người nhận…) ở trên.
 *   - "In transit by: …", rồi header bảng: Product Name | SKU | Seller SKU | Qty
 *   - Mỗi dòng sản phẩm nằm giữa 2 đường kẻ ngang chạy suốt bảng.
 *   - Dòng "Qty Total: N" (có thể bị đẩy sang trang tràn).
 *   - Footer: logo TikTok Shop + "Order ID: …" cỡ chữ nhỏ.
 * Trang tràn: chỉ có header bảng + Qty Total + footer, cùng Order ID.
 * Xem thêm .claude/skills/tiktok-label-parser/SKILL.md
 */
import type { Band, HLine, Order, OrderPageInfo, OrderRow, PageLayout, TextItem } from './types.ts';

const GIFT_RE = /^\s*\[\s*QUÀ TẶNG KHÔNG BÁN\s*\]/iu;
export const isGiftName = (name: string) => GIFT_RE.test(name.normalize('NFC'));

const FOOTER_ID_RE = /^Order ID:\s*(\d{6,})\s*$/;
const EPS = 0.3;

const clean = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();
const joinLines = (items: TextItem[]) =>
  clean(
    [...items]
      .sort((a, b) => b.y - a.y || a.x - b.x)
      .map((i) => i.str)
      .join(' '),
  );
const inBand = (y: number, b: Band) => y > b.bottom && y < b.top;

interface PageScan {
  layout: PageLayout;
  footerId: string | null;
  footerItem?: TextItem;
  hasShipping: boolean;
  info: OrderPageInfo;
  rows: Omit<OrderRow, 'pageRef'>[];
  qtyTotal: number | null;
}

/** Gộp các đoạn kẻ ngang cùng độ cao, giữ đường chạy gần hết bề ngang bảng. */
export function tableLines(lines: HLine[], x0: number, x1: number): HLine[] {
  const sorted = [...lines].sort((a, b) => b.y0 - a.y0 || a.x0 - b.x0);
  const merged: HLine[] = [];
  for (const l of sorted) {
    const m = merged.find((g) => Math.abs(g.y0 - l.y0) < 0.4);
    if (m) {
      m.x0 = Math.min(m.x0, l.x0); m.x1 = Math.max(m.x1, l.x1);
      m.y0 = Math.min(m.y0, l.y0); m.y1 = Math.max(m.y1, l.y1);
    } else merged.push({ ...l });
  }
  const span = x1 - x0;
  return merged.filter((m) => m.x1 - m.x0 > span * 0.9).sort((a, b) => b.y0 - a.y0);
}

function scanPage(layout: PageLayout): PageScan {
  const items = layout.items.filter((i) => i.str.trim());
  const find = (pred: (i: TextItem) => boolean) => items.find(pred);

  const footerItem = items.find((i) => FOOTER_ID_RE.test(i.str.trim()) && !i.rotated);
  const footerId = footerItem ? FOOTER_ID_RE.exec(footerItem.str.trim())![1] : null;
  const hasShipping = !!find((i) => clean(i.str) === 'Người nhận') || !!find((i) => /^\d{10,}$/.test(i.str) && i.fs > 15);

  const header = find((i) => i.str.trim() === 'Product Name');
  const skuH = header && find((i) => i.str.trim() === 'SKU' && Math.abs(i.y - header.y) < 1);
  const sellerH = header && find((i) => i.str.trim() === 'Seller SKU' && Math.abs(i.y - header.y) < 1);
  const qtyH = header && find((i) => i.str.trim() === 'Qty' && Math.abs(i.y - header.y) < 1);
  const inTransitItem = find((i) => i.str.startsWith('In transit by'));

  const info: OrderPageInfo = {
    fileIndex: layout.fileIndex,
    pageIndex: layout.pageIndex,
    width: layout.width,
    height: layout.height,
    hasShipping,
    tableX0: 5.8,
    tableX1: layout.width - 5.7,
    inTransit: inTransitItem && { x: inTransitItem.x, y: inTransitItem.y, w: inTransitItem.w, fs: inTransitItem.fs },
  };
  const scan: PageScan = { layout, footerId, footerItem, hasShipping, info, rows: [], qtyTotal: null };
  if (!header) return scan;

  const below = layout.hLines.filter((l) => l.y1 < header.y);
  const xs = below.flatMap((l) => [l.x0, l.x1]);
  if (xs.length) { info.tableX0 = Math.min(...xs); info.tableX1 = Math.max(...xs); }
  const lines = tableLines(below, info.tableX0, info.tableX1);
  if (!lines.length) return scan;

  const headerLine = lines[0];
  info.topBand = { top: layout.height, bottom: headerLine.y0 - EPS };
  const transitTop = inTransitItem ? inTransitItem.y + inTransitItem.fs * 1.05 : header.y + header.fs * 2.5;
  info.tableHeaderBand = { top: transitTop, bottom: headerLine.y0 - EPS };

  const skuX = (skuH?.x ?? 129.6) - 2;
  const sellerX = (sellerH?.x ?? 172.2) - 2;
  const qtyX = (qtyH?.x ?? 264.6) - 10;

  for (let i = 0; i < lines.length; i++) {
    const top = lines[i].y0 - EPS;
    const bottom = i + 1 < lines.length ? lines[i + 1].y0 - EPS : null;
    const band: Band = { top, bottom: bottom ?? 0 };
    const inside = items.filter((it) => !it.rotated && inBand(it.y, band));
    if (!inside.length) continue;

    if (footerItem && inside.includes(footerItem)) {
      // Footer không có kẻ dưới → lấy tới dưới logo
      info.footerBand = bottom === null ? { top, bottom: Math.max(0, footerItem.y - 12) } : band;
      break;
    }
    if (bottom === null) break;

    const totalLabel = inside.find((it) => it.str.trim().startsWith('Qty Total'));
    if (totalLabel) {
      info.qtyTotalBand = band;
      const m = /Qty Total:\s*(\d+)/.exec(inside.map((it) => it.str).join(' '));
      const numItem = inside.find((it) => it !== totalLabel && /^\d+$/.test(it.str.trim()) && it.x > totalLabel.x);
      const num = m ? +m[1] : +(numItem?.str ?? NaN);
      const pick = (i: TextItem) => ({ x: i.x, y: i.y, w: i.w, fs: i.fs });
      info.qtyTotalLabel = pick(totalLabel);
      if (numItem) info.qtyTotalNumber = pick(numItem);
      scan.qtyTotal = Number.isFinite(num) ? num : null;
      continue;
    }

    const nameItems = inside.filter((it) => it.x < skuX);
    if (!nameItems.length) continue;
    const variantItems = inside.filter((it) => it.x >= skuX && it.x < sellerX);
    const sellerItems = inside.filter((it) => it.x >= sellerX && it.x < qtyX);
    const qtyItem = inside.filter((it) => it.x >= qtyX).sort((a, b) => b.y - a.y)[0];
    const name = joinLines(nameItems);
    scan.rows.push({
      name,
      variant: joinLines(variantItems),
      sellerSku: joinLines(sellerItems),
      qty: qtyItem ? parseInt(qtyItem.str, 10) || 1 : 1,
      isGift: isGiftName(name),
      band,
    });
  }
  return scan;
}

function shippingFields(items: TextItem[]) {
  const it = items.filter((i) => i.str.trim() && !i.rotated);
  const big = it.filter((i) => i.fs > 15);
  const trackingNo = big.filter((i) => /^\d{10,}$/.test(i.str.trim())).sort((a, b) => b.fs - a.fs)[0]?.str.trim()
    ?? items.find((i) => /^\d{10,}$/.test(i.str.trim()))?.str.trim() ?? '';
  const recvLabel = it.find((i) => clean(i.str) === 'Người nhận');
  const recipient = recvLabel
    ? it.filter((i) => Math.abs(i.y - recvLabel.y) < 8 && i.x > recvLabel.x + recvLabel.w - 1).sort((a, b) => b.fs - a.fs)[0]
    : undefined;
  const phone = it.find((i) => /^\(\+\d+\)/.test(i.str.trim()));
  const sortCode = big.find((i) => /[A-Z]/i.test(i.str) && /\d/.test(i.str) && i !== recipient);
  const weight = it.find((i) => /\bKG$/i.test(i.str.trim()));
  const weightLabel = it.find((i) => clean(i.str).startsWith('Trọng lượng'));
  const orderTime = it.find((i) => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(i.str.trim()));
  const boxId = it.find((i) => /^\d{15,}$/.test(i.str.trim()) && i.fs < 10);
  const lowY = (weightLabel?.y ?? 140) + 5;
  const highY = (recipient?.y ?? recvLabel?.y ?? 320) - 10;
  const address = joinLines(
    it.filter((i) => i.x < 110 && i.fs >= 7.5 && i.y > lowY && i.y < highY && i !== phone && i !== recipient),
  );
  return {
    trackingNo,
    recipientName: recipient ? clean(recipient.str) : '',
    phone: phone ? phone.str.trim() : '',
    sortCode: sortCode ? sortCode.str.trim() : '',
    weight: weight ? weight.str.trim() : '',
    orderTime: orderTime ? orderTime.str.trim() : '',
    cod: it.some((i) => i.str.trim() === 'COD') || items.some((i) => i.str.trim() === 'COD'),
    address,
    boxOrderId: boxId?.str.trim(),
  };
}

export function parseOrders(pages: PageLayout[]): Order[] {
  const orders: Order[] = [];
  let cur: { order: Order; scans: PageScan[] } | null = null;

  const finish = () => {
    if (!cur) return;
    const { order, scans } = cur;
    const p0 = order.pages[0];
    order.composable =
      p0.hasShipping && !!p0.topBand && order.rows.length > 0 && scans.some((s) => s.info.footerBand) &&
      order.pages.every((p) => p.width === p0.width && p0.height === p.height);
    orders.push(order);
    cur = null;
  };

  for (const layout of pages) {
    const scan = scanPage(layout);
    const sameOrder = cur && !scan.hasShipping && (!scan.footerId || scan.footerId === cur.order.orderId);
    if (!sameOrder) {
      finish();
      const f = shippingFields(layout.items);
      cur = {
        scans: [],
        order: {
          orderId: scan.footerId ?? f.boxOrderId ?? `p${layout.fileIndex}-${layout.pageIndex}`,
          trackingNo: f.trackingNo,
          recipientName: f.recipientName,
          phone: f.phone,
          address: f.address,
          sortCode: f.sortCode,
          weight: f.weight,
          orderTime: f.orderTime,
          cod: f.cod,
          rows: [],
          printedQtyTotal: null,
          pages: [],
          composable: false,
        },
      };
    }
    const c = cur!;
    const pageRef = c.order.pages.length;
    c.order.pages.push(scan.info);
    c.scans.push(scan);
    c.order.rows.push(...scan.rows.map((r) => ({ ...r, pageRef })));
    if (scan.qtyTotal !== null) c.order.printedQtyTotal = scan.qtyTotal;
  }
  finish();
  return orders;
}
