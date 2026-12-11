/**
 * Nhãn Shopee in từ Kênh Người Bán — dùng chung khuôn cho SPX, VNPost, GHN
 * (và các đơn vị khác của Shopee). Khổ ~297×419pt, 1 trang = 1 đơn.
 *
 *   Mã vận đơn: …        Mã đơn hàng: …
 *   Từ: (người gửi)       Đến: (người nhận — cột phải)
 *   Nội dung hàng (Tổng SL sản phẩm: N)
 *   1. Tên SP, Phân loại, SL: n      ← có thể xuống nhiều dòng
 *   2. …
 *
 * SPX ngắt dòng giữa chữ ("Nước H" / "oa Ý") → ghép liền; VNPost/GHN ngắt theo
 * từ → ghép bằng dấu cách. Mỗi SP kéo dài từ "k." đến "SL: n".
 */
import { isGiftName } from '../gifts.ts';
import { buildLines, cleanText, xAtChar, type Line } from '../lines.ts';
import type { Order, OrderRow, PageLayout, Platform } from '../types.ts';

const HEADER_RE = /Nội dung hàng\s*\(\s*Tổng SL sản phẩm:\s*(\d+)\s*\)/i;
const ITEM_END_RE = /SL:\s*\d+\s*$/;
const ITEM_START_RE = /^\d+\.\s*/;
const ROW_RE = /^\d+\.\s*([\s\S]*?),\s*SL:\s*(\d+)\s*$/;

export const isShopeeLabel = (text: string) => HEADER_RE.test(text);

export function shopeeKind(text: string, tracking: string): Platform {
  if (/^SPXVN/i.test(tracking) || /SPX tuyển dụng/i.test(text)) return 'spx';
  if (/VNPost/i.test(text) || /^[A-Z]{2}\d{9}VN$/.test(tracking)) return 'vnpost';
  if (/^[A-Z0-9]{8}$/.test(tracking)) return 'ghn';
  return 'shopee';
}

const VOWELS = /[aeiouy]+/g;
const base = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

/**
 * SPX ngắt dòng theo SỐ KÝ TỰ và bỏ dấu cách ở chỗ ngắt, nên "Nước H" + "oa Ý"
 * phải ghép liền, còn "hàng chính" + "hãng" phải có dấu cách. Phân biệt bằng âm
 * tiết tiếng Việt: chỗ nối tạo thành 1 cụm nguyên âm → cùng 1 chữ → ghép liền.
 */
export function joinCharWrapped(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  if (/[,;:)\]]$/.test(a)) return `${a} ${b}`;
  if (/^[,.;:)\]]/.test(b)) return a + b;
  const tail = /[\p{L}\p{N}’'_]+$/u.exec(a)?.[0] ?? '';
  const head = /^[\p{L}\p{N}’'_]+/u.exec(b)?.[0] ?? '';
  if (!tail || !head) return `${a} ${b}`;
  // chữ thường liền chữ HOA ("XảQuần") → 2 chữ
  if (/\p{Ll}$/u.test(tail) && /^\p{Lu}/u.test(head)) return `${a} ${b}`;
  const groups = base(tail + head).match(VOWELS)?.length ?? 0;
  const sep = (base(tail).match(VOWELS)?.length ?? 0) > 0 && (base(head).match(VOWELS)?.length ?? 0) > 0 && groups > 1;
  return sep ? `${a} ${b}` : a + b;
}

/** Tách "Tên, Phân loại" — phân loại là đoạn sau dấu phẩy cuối cùng (có thể rỗng). */
function splitNameVariant(body: string): { name: string; variant: string } {
  const b = body.trim();
  const i = b.lastIndexOf(',');
  if (i < 0) return { name: cleanText(b), variant: '' };
  return { name: cleanText(b.slice(0, i)), variant: cleanText(b.slice(i + 1)) };
}

export function parseShopeePage(layout: PageLayout): Order | null {
  const W = layout.width;
  const lines = buildLines(layout.items);
  const text = lines.map((l) => l.text).join('\n');
  const header = lines.find((l) => HEADER_RE.test(l.text));
  if (!header) return null;
  const declared = +HEADER_RE.exec(header.text)![1];
  const tracking = /Mã vận đơn:\s*([A-Z0-9]+)/i.exec(text)?.[1] ?? '';
  const orderId = /Mã đơn hàng:\s*([A-Z0-9]+)/i.exec(text)?.[1] ?? '';
  if (!orderId && !tracking) return null;
  const platform = shopeeKind(text, tracking);

  // ---- người nhận: cột bên phải chữ "Đến:"
  let recipientName = '';
  let address = '';
  const denLine = lines.find((l) => /Đến:/.test(l.text));
  if (denLine) {
    const denX = xAtChar(denLine, denLine.text.indexOf('Đến:'));
    const right = buildLines(layout.items.filter((i) => i.x >= denX - 1 && i.y < denLine.y - 1 && i.y > header.y + header.fs));
    const block: Line[] = [];
    for (const l of right) {
      if (block.length && block.at(-1)!.y - l.y > l.fs * 1.8) break;
      block.push(l);
    }
    recipientName = block[0]?.text ?? '';
    address = cleanText(block.slice(1).map((l) => l.text).join(' '));
  }

  // ---- danh sách SP: các dòng liền nhau ngay dưới header, cột trái (trước QR)
  const colX1 = W * 0.69;
  const below = buildLines(layout.items.filter((i) => i.x < colX1 && i.y < header.y - 1));
  const prodLines: Line[] = [];
  let floorLine: Line | undefined;
  for (const l of below) {
    const prevY = prodLines.at(-1)?.y ?? header.y;
    const close = prevY - l.y <= Math.max(l.fs, header.fs) * 1.7 && Math.abs(l.x0 - header.x0) < 4;
    if (close) prodLines.push(l);
    else { floorLine = l; break; }
  }
  const charWrap = platform === 'spx';
  const groups: { lines: Line[]; text: string }[] = [];
  for (const l of prodLines) {
    const cur = groups.at(-1);
    if (!cur || (ITEM_END_RE.test(cur.text) && ITEM_START_RE.test(l.text))) groups.push({ lines: [l], text: l.text });
    else { cur.lines.push(l); cur.text = charWrap ? joinCharWrapped(cur.text, l.text) : `${cur.text} ${l.text}`; }
  }
  const rows: OrderRow[] = groups.map((g) => {
    const m = ROW_RE.exec(g.text);
    const { name, variant } = m ? splitNameVariant(m[1]) : { name: cleanText(g.text.replace(ITEM_START_RE, '')), variant: '' };
    const first = g.lines[0];
    const last = g.lines.at(-1)!;
    return {
      name, variant, sellerSku: '', qty: m ? +m[2] : 1, isGift: isGiftName(name), pageRef: 0,
      band: { top: first.y + first.fs * 0.95, bottom: last.y - last.fs * 0.35 },
      x0: header.x0 - 2, x1: colX1,
    };
  });
  if (!rows.length) return null;

  const weight = /Khối lượng tối đa:\s*([\d.,]+\s*g)/i.exec(text)?.[1] ?? '';
  const amount = lines.find((l) => /^[\d.,]+\s*VND$/i.test(l.text));
  const date = /(\d{2}-\d{2}-\d{4})/.exec(text)?.[1] ?? '';
  const time = lines.find((l) => /^\d{2}:\d{2}$/.test(l.text))?.text ?? '';

  return {
    platform,
    orderId: orderId || tracking,
    trackingNo: tracking,
    recipientName,
    phone: '',
    address,
    sortCode: '',
    weight,
    orderTime: cleanText(`${date} ${time}`),
    cod: !!amount && !/^0\s*VND$/i.test(amount.text),
    rows,
    printedQtyTotal: declared,
    pages: [{
      fileIndex: layout.fileIndex, pageIndex: layout.pageIndex, width: W, height: layout.height,
      hasShipping: true, tableX0: header.x0, tableX1: colX1,
    }],
    composable: true,
    generic: {
      labelBox: { x0: 0, y0: 0, x1: W, y1: layout.height },
      totalLine: {
        x: header.x0, y: header.y, fs: header.fs, x1: header.x1,
        band: { top: header.y + header.fs, bottom: header.y - header.fs * 0.35 },
        template: header.text.replace(/(\d+)(\s*\)\s*)$/, '{n}$2'),
      },
      bandSlot: {
        x0: header.x0, x1: colX1 - 3,
        top: header.y - header.fs * 0.6,
        floor: floorLine ? floorLine.y + floorLine.fs + 1 : 8,
      },
    },
  };
}
