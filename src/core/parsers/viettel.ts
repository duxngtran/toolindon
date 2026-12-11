/**
 * Nhãn Viettel Post (in A4, nhãn ~95×140mm nằm giữa phía trên trang).
 *
 *   (số thứ tự in sẵn, góc phải trên)
 *   … | ngày giờ          Mã đơn (PKE…)
 *   [barcode] Mã vận đơn: PKE… hoặc 12 số
 *   NGƯỜI GỬI / 084****191
 *   NGƯỜI NHẬN / 033****670
 *   địa chỉ người nhận
 *   CHO XEM HÀNG · Tiền thu hộ
 *   1 x TÊN SẢN PHẨM      ← có thể xuống dòng; SP mới bắt đầu bằng "n x"
 *   Ghi chú: …
 */
import { isGiftName } from '../gifts.ts';
import { buildLines, cleanText, type Line } from '../lines.ts';
import type { Order, OrderRow, PageLayout, Rect } from '../types.ts';

const TRACK_RE = /^(PKE\d{6,}|\d{11,13})$/;
const ITEM_RE = /^(\d+)\s*x\s+(.+)$/i;
const CONTACT_RE = /^(?:(?:Từ|Đến):\s*)?(.+?)\s*\/\s*([0-9*]{6,})$/;

export const isViettelLabel = (text: string, items: { str: string }[]) =>
  items.some((i) => /^PKE\d{6,}$/.test(i.str.trim())) || /(CHO XEM HÀNG|Thu tiền xem hàng)/i.test(text);

/** Khung nhãn = bao các nét vẽ + chữ (gồm cả chữ dọc 2 bên), nới 4pt. */
function labelBoxOf(layout: PageLayout): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (a: number, b: number, c: number, d: number) => {
    x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, c); y1 = Math.max(y1, d);
  };
  for (const i of layout.items) {
    if (!i.str.trim()) continue;
    if (i.rotated) add(i.x - i.fs * 1.3, i.y - i.w, i.x + i.fs * 1.3, i.y + i.w);
    else add(i.x, i.y - i.fs * 0.3, i.x + i.w, i.y + i.fs);
  }
  for (const l of layout.hLines) add(l.x0, l.y0, l.x1, l.y1);
  if (layout.contentBox) add(layout.contentBox.x0, layout.contentBox.y0, layout.contentBox.x1, layout.contentBox.y1);
  const pad = 4;
  return {
    x0: Math.max(0, x0 - pad), y0: Math.max(0, y0 - pad),
    x1: Math.min(layout.width, x1 + pad), y1: Math.min(layout.height, y1 + pad),
  };
}

export function parseViettelPage(layout: PageLayout): Order | null {
  const lines = buildLines(layout.items);
  const text = lines.map((l) => l.text).join('\n');

  // mã vận đơn: chuỗi PKE…/12 số xuất hiện nhiều lần nhất (barcode + chữ dọc 2 bên)
  // (hoà thì lấy chuỗi in cỡ chữ lớn nhất — mã tham chiếu in nhỏ ở dòng ngày giờ)
  const counts = new Map<string, { n: number; fs: number }>();
  for (const i of layout.items) {
    const s = i.str.trim();
    if (!TRACK_RE.test(s)) continue;
    const e = counts.get(s) ?? { n: 0, fs: 0 };
    e.n++;
    if (!i.rotated) e.fs = Math.max(e.fs, i.fs);
    counts.set(s, e);
  }
  const tracking = [...counts].sort((a, b) => b[1].n - a[1].n || b[1].fs - a[1].fs)[0]?.[0] ?? '';
  if (!tracking) return null;
  const refLine = lines.find((l) => l.text.includes('|') && /\d{2}\/\d{2}\/\d{4}/.test(l.text));
  const ref = refLine ? /([A-Z]*\d{8,})$/.exec(refLine.text)?.[1] : undefined;

  const contacts = lines.filter((l) => CONTACT_RE.test(l.text));
  const recv = contacts[1] ?? contacts[0];
  const m = recv ? CONTACT_RE.exec(recv.text)! : null;
  const addrLine = recv ? lines[lines.indexOf(recv) + 1] : undefined;

  const box = labelBoxOf(layout);
  const dateItem = layout.items.find((i) => !i.rotated && /^\d{2}-\d{2}-\d{4}$/.test(i.str.trim()));
  const colX1 = dateItem ? dateItem.x - 3 : box.x0 + (box.x1 - box.x0) * 0.65;

  // ---- SP: cột trái, bắt đầu từ dòng "n x …", ghép dòng đến "n x" tiếp theo
  const left = buildLines(layout.items.filter((i) => i.x < colX1));
  const startIdx = left.findIndex((l) => ITEM_RE.test(l.text));
  if (startIdx < 0) return null;
  const prodLines: Line[] = [];
  let floorLine: Line | undefined;
  for (const l of left.slice(startIdx)) {
    const prev = prodLines.at(-1);
    if (prev && (prev.y - l.y > l.fs * 1.7 || /^Ghi chú/i.test(l.text))) { floorLine = l; break; }
    prodLines.push(l);
  }
  const groups: Line[][] = [];
  for (const l of prodLines) {
    if (!groups.length || ITEM_RE.test(l.text)) groups.push([l]); else groups.at(-1)!.push(l);
  }
  const x0 = prodLines[0].x0;
  const rows: OrderRow[] = groups.map((g) => {
    const mm = ITEM_RE.exec(cleanText(g.map((l) => l.text).join(' ')))!;
    const name = cleanText(mm[2]);
    return {
      name, variant: '', sellerSku: '', qty: +mm[1], isGift: isGiftName(name), pageRef: 0,
      band: { top: g[0].y + g[0].fs * 0.95, bottom: g.at(-1)!.y - g.at(-1)!.fs * 0.35 },
      x0: x0 - 2, x1: colX1,
    };
  });

  // ---- số thứ tự in sẵn: chữ số nằm cao nhất trang
  const topY = Math.max(...lines.map((l) => l.y));
  const seq = layout.items.find((i) => !i.rotated && /^\d{1,4}$/.test(i.str.trim()) && i.y >= topY - 0.5);

  const weight = /([\d.,]+)\s*\/\s*([\d.,]+)\s*KG/i.exec(text);
  const amount = lines.find((l) => /^[\d.,]+\s*đ$/.test(l.text));
  const time = lines.find((l) => /^\d{2}:\d{2}$/.test(l.text))?.text ?? '';

  return {
    platform: 'viettel',
    orderId: ref ?? tracking,
    trackingNo: tracking,
    recipientName: m ? cleanText(m[1]) : '',
    phone: m ? m[2] : '',
    address: addrLine && !ITEM_RE.test(addrLine.text) ? addrLine.text : '',
    sortCode: '',
    weight: weight ? `${weight[2]} KG` : '',
    orderTime: cleanText(`${dateItem?.str.trim() ?? ''} ${time}`),
    cod: !!amount && !/^0\s*đ$/.test(amount.text),
    rows,
    printedQtyTotal: null,
    pages: [{
      fileIndex: layout.fileIndex, pageIndex: layout.pageIndex, width: layout.width, height: layout.height,
      hasShipping: true, tableX0: x0, tableX1: colX1,
    }],
    composable: true,
    generic: {
      labelBox: box,
      seqNo: seq && {
        x: seq.x, y: seq.y, w: seq.w, fs: seq.fs,
        band: { top: seq.y + seq.fs * 1.1, bottom: seq.y - seq.fs * 0.4 },
        x0: seq.x - 1, x1: seq.x + seq.w + 1,
      },
      bandSlot: {
        x0, x1: colX1 - 3,
        top: prodLines[0].y + prodLines[0].fs,
        floor: floorLine ? floorLine.y + floorLine.fs + 1 : box.y0 + 4,
      },
    },
  };
}
