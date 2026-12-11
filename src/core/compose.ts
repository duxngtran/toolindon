/**
 * Dựng PDF kết quả.
 *
 * Mỗi nhãn được ghép lại từ các "lát cắt ngang" của trang gốc:
 *   [phần vận chuyển + header bảng] [các dòng SP thật] [Qty Total] [footer]
 * Mỗi lát là một Form XObject vector (BBox = dải đó) → barcode, QR, mã vận
 * đơn được giữ nguyên từng nét, không rasterize. Dòng quà tặng và con số
 * Qty Total cũ bị XOÁ THẬT khỏi content stream, không chỉ che trắng.
 */
import fontkit from '@pdf-lib/fontkit';
import {
  PDFArray, PDFDocument, PDFName, PDFRef, StandardFonts, clip, closePath, concatTransformationMatrix, drawObject,
  endPath, lineTo, moveTo, popGraphicsState, pushGraphicsState, rgb, type PDFFont, type PDFPage,
} from 'pdf-lib';
import { MIXED_KEY, distinctProducts, type OrderGroup, type PlacedOrder } from './arrange.ts';
import { removeTextInRegions, type Rect } from './contentStream.ts';
import { getPageContent } from './pdfStreams.ts';
import { pickingList, sourcesText } from './summary.ts';
import { productQty, type Band, type Order, type OrderPageInfo } from './types.ts';

/** Trang nguồn giữ nguyên (không nhận ra mẫu đơn) */
export interface RawPageRef { fileIndex: number; pageIndex: number; width: number; height: number }

export interface Fonts { regular: Uint8Array; bold: Uint8Array }

export interface ComposeOptions {
  summaryPage: boolean;
  separatorPages: boolean;
  groupBand: boolean;
  qtyMarker: boolean;
  /** Tên ngắn tự đặt cho từng SP: aliasKey(name) → tên ngắn */
  aliases: Record<string, string>;
  /** Khổ giấy in chung (pt). null = giữ khổ gốc của từng nhãn */
  paper?: { w: number; h: number } | null;
}

export interface ComposeStats {
  labelPages: number;
  summaryPages: number;
  separatorPages: number;
  rawPages: number;
  /** Trang phải thu nhỏ vì nhãn lớn hơn khổ giấy */
  scaledPages: number;
}

/** Nhãn lớn hơn khổ giấy không quá chừng này (pt) thì vẫn in 100%, chỉ căn giữa */
const FIT_TOL = 1.5;

const BIG = 1e5;
const pageKey = (p: { fileIndex: number; pageIndex: number }) => `${p.fileIndex}:${p.pageIndex}`;
export const aliasKey = (name: string) => name.normalize('NFC').toLocaleLowerCase('vi').replace(/\s+/g, ' ').trim();
const BLACK = rgb(0, 0, 0);
const WHITE = rgb(1, 1, 1);
const DEFAULT_QTY_ROW_H = 13.4;

/** Vùng chữ cần xoá trên từng trang nguồn (dòng quà + số Qty Total cũ). */
function removalRegions(order: Order): Map<string, Rect[]> {
  const map = new Map<string, Rect[]>();
  const add = (p: OrderPageInfo, r: Rect) => map.set(pageKey(p), [...(map.get(pageKey(p)) ?? []), r]);
  for (const row of order.rows) {
    if (row.isGift) add(order.pages[row.pageRef], { x0: row.x0 ?? -BIG, x1: row.x1 ?? BIG, y0: row.band.bottom, y1: row.band.top });
  }
  const g = order.generic;
  if (g) {
    const p0 = order.pages[0];
    const t = g.totalLine;
    if (t && order.rows.some((r) => r.isGift)) add(p0, { x0: t.x - 1, x1: t.x1 + 1, y0: t.band.bottom, y1: t.band.top });
    const s = g.seqNo;
    if (s) add(p0, { x0: s.x0, x1: s.x1, y0: s.band.bottom, y1: s.band.top });
    return map;
  }
  for (const p of order.pages) {
    if (!p.qtyTotalBand) continue;
    const x0 = p.qtyTotalNumber ? p.qtyTotalNumber.x - 0.5 : -BIG;
    add(p, { x0, x1: BIG, y0: p.qtyTotalBand.bottom, y1: p.qtyTotalBand.top });
  }
  return map;
}

function fitText(font: PDFFont, text: string, maxW: number, size: number, minSize: number) {
  let s = size;
  while (s > minSize && font.widthOfTextAtSize(text, s) > maxW) s -= 0.25;
  if (font.widthOfTextAtSize(text, s) <= maxW) return { text, size: s };
  let t = text;
  while (t.length > 1 && font.widthOfTextAtSize(t + '…', s) > maxW) t = t.slice(0, -1);
  return { text: t.trimEnd() + '…', size: s };
}

function wrap(font: PDFFont, text: string, size: number, maxW: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (font.widthOfTextAtSize(t, size) <= maxW || !cur) cur = t;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

export class Composer {
  private resRefs = new Map<string, PDFRef>();
  private cleaned = new Map<string, Uint8Array>();
  private forms = new Map<string, PDFRef>();
  private removals = new Map<string, Rect[]>();
  stats: ComposeStats = { labelPages: 0, summaryPages: 0, separatorPages: 0, rawPages: 0, scaledPages: 0 };
  /** Đơn vừa dựng có bị thu nhỏ cho vừa khổ giấy không */
  lastScaled = false;

  readonly out: PDFDocument;
  private srcDocs: PDFDocument[];
  private font: PDFFont;
  private bold: PDFFont;
  private helv: PDFFont;
  private helvBold: PDFFont;
  private opts: ComposeOptions;

  private constructor(
    out: PDFDocument, srcDocs: PDFDocument[], font: PDFFont, bold: PDFFont,
    helv: PDFFont, helvBold: PDFFont, opts: ComposeOptions,
  ) {
    this.out = out; this.srcDocs = srcDocs; this.font = font; this.bold = bold;
    this.helv = helv; this.helvBold = helvBold; this.opts = opts;
  }

  static async create(srcBytes: Uint8Array[], orders: Order[], fonts: Fonts, opts: ComposeOptions, rawPages: RawPageRef[] = []) {
    const out = await PDFDocument.create();
    out.registerFontkit(fontkit);
    out.setTitle('Nhãn đơn hàng đã làm sạch');
    out.setCreator('Làm sạch & sắp xếp nhãn đơn hàng — Lồng Chim Trần Gia');
    const srcDocs = await Promise.all(srcBytes.map((b) => PDFDocument.load(b, { ignoreEncryption: true, updateMetadata: false })));
    const c = new Composer(
      out, srcDocs,
      await out.embedFont(fonts.regular, { subset: true }),
      await out.embedFont(fonts.bold, { subset: true }),
      await out.embedFont(StandardFonts.Helvetica),
      await out.embedFont(StandardFonts.HelveticaBold),
      opts,
    );
    for (const o of orders) for (const [k, r] of removalRegions(o)) c.removals.set(k, [...(c.removals.get(k) ?? []), ...r]);
    await c.copyResources([...orders.flatMap((o) => o.pages), ...rawPages]);
    return c;
  }

  /** Chép Resources của mọi trang cần dùng — mỗi file 1 lần để font/ảnh không bị nhân bản. */
  private async copyResources(pages: { fileIndex: number; pageIndex: number }[]) {
    const need = new Map<number, Set<number>>();
    for (const p of pages) {
      if (!need.has(p.fileIndex)) need.set(p.fileIndex, new Set());
      need.get(p.fileIndex)!.add(p.pageIndex);
    }
    const ctx = this.out.context;
    for (const [fi, set] of need) {
      const idx = [...set].sort((a, b) => a - b);
      const copied = await this.out.copyPages(this.srcDocs[fi], idx);
      copied.forEach((cp, i) => {
        const res = cp.node.get(PDFName.of('Resources'));
        const ref = res instanceof PDFRef ? res : ctx.register(res ?? ctx.obj({}));
        this.resRefs.set(`${fi}:${idx[i]}`, ref);
        // bỏ trang tạm + content đã chép (không dùng tới)
        const contents = cp.node.get(PDFName.of('Contents'));
        if (contents instanceof PDFRef) ctx.delete(contents);
        else if (contents instanceof PDFArray) contents.asArray().forEach((r) => r instanceof PDFRef && ctx.delete(r));
        ctx.delete(cp.ref);
      });
    }
  }

  private cleanedContent(p: { fileIndex: number; pageIndex: number }): Uint8Array {
    const k = pageKey(p);
    let c = this.cleaned.get(k);
    if (!c) {
      const doc = this.srcDocs[p.fileIndex];
      c = removeTextInRegions(getPageContent(doc, doc.getPage(p.pageIndex)), this.removals.get(k) ?? []);
      this.cleaned.set(k, c);
    }
    return c;
  }

  /** Form XObject chỉ gồm dải `band` của trang (chữ ngoài dải cũng bị bỏ). */
  private sliceForm(p: { fileIndex: number; pageIndex: number; width: number; height: number }, band: Band): PDFRef {
    const k = `${pageKey(p)}:${band.bottom.toFixed(2)}:${band.top.toFixed(2)}`;
    let ref = this.forms.get(k);
    if (!ref) {
      const bytes = removeTextInRegions(this.cleanedContent(p), [
        { x0: -BIG, x1: BIG, y0: band.top, y1: BIG },
        { x0: -BIG, x1: BIG, y0: -BIG, y1: band.bottom },
      ]);
      const stream = this.out.context.flateStream(bytes, {
        Type: 'XObject', Subtype: 'Form', FormType: 1,
        BBox: [-BIG, band.bottom, BIG, band.top],
        Resources: this.resRefs.get(pageKey(p))!,
      });
      ref = this.out.context.register(stream);
      this.forms.set(k, ref);
    }
    return ref;
  }

  /** Đặt dải `band` của trang nguồn sao cho mép trên của dải nằm ở `destTop`. */
  private place(page: PDFPage, src: OrderPageInfo, band: Band, destTop: number) {
    this.placeAt(page, src, band, 0, destTop - band.top);
  }

  private placeAt(page: PDFPage, src: { fileIndex: number; pageIndex: number; width: number; height: number }, band: Band, dx: number, dy: number) {
    const name = page.node.newXObject('Sl', this.sliceForm(src, band));
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(1, 0, 0, 1, dx, dy),
      drawObject(name),
      popGraphicsState(),
    );
  }

  /**
   * Trang mới cho 1 nhãn khổ w×h. Có khổ giấy chung → đặt nhãn vào giữa ở tỉ lệ
   * 100%; nhãn lớn hơn khổ giấy thì thu nhỏ vừa đủ (và ghi nhận để cảnh báo).
   * Mọi lệnh vẽ sau đó dùng toạ độ của nhãn, bị cắt trong khung nhãn.
   */
  private newPage(w: number, h: number) {
    const paper = this.opts.paper;
    if (!paper) return this.out.addPage([w, h]);
    const page = this.out.addPage([paper.w, paper.h]);
    const fits = w <= paper.w + FIT_TOL && h <= paper.h + FIT_TOL;
    const s = fits ? 1 : Math.min(paper.w / w, paper.h / h);
    const dx = (paper.w - w * s) / 2;
    const dy = (paper.h - h * s) / 2;
    if (!fits) { this.lastScaled = true; this.stats.scaledPages++; }
    if (s !== 1 || Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) page.pushOperators(concatTransformationMatrix(s, 0, 0, s, dx, dy));
    page.pushOperators(moveTo(0, 0), lineTo(w, 0), lineTo(w, h), lineTo(0, h), closePath(), clip(), endPath());
    return page;
  }

  /** Vẽ lại số Qty Total, căn phải đúng chỗ số cũ. */
  private drawQtyNumber(page: PDFPage, src: OrderPageInfo, qty: number, dy: number) {
    const num = src.qtyTotalNumber;
    const label = src.qtyTotalLabel!;
    const txt = String(qty);
    if (num) {
      const size = num.fs;
      const right = num.x + num.w;
      page.drawText(txt, { x: right - this.helv.widthOfTextAtSize(txt, size), y: num.y + dy, size, font: this.helv, color: BLACK });
    } else {
      // không tách được số → vẽ lại cả nhãn
      const t = `Qty Total: ${txt}`;
      const size = label.fs;
      page.drawText(t, { x: src.tableX1 - this.helvBold.widthOfTextAtSize(t, size), y: label.y + dy, size, font: this.helvBold, color: BLACK });
    }
  }

  /** Dựng nhãn cho 1 đơn; `seq` = số thứ tự của đơn trong file kết quả. */
  composeOrder(p: PlacedOrder, seq?: number): PDFPage[] {
    const o = p.order;
    this.lastScaled = false;
    let pages: PDFPage[];
    if (o.generic) pages = [this.composeGeneric(p, seq)];
    else {
      pages = o.composable ? this.composeCompact(o) : this.composeFallback(o);
      if (pages[0] && o.pages[0].inTransit) this.drawStrip(pages[0], o.pages[0], p);
    }
    this.stats.labelPages += pages.length;
    return pages;
  }

  /**
   * Nhãn Shopee / Viettel: giữ nguyên cả nhãn (vector), dòng quà đã bị xoá khỏi
   * content stream; vẽ lại "Tổng SL sản phẩm" và số thứ tự; cắt đúng vùng nhãn.
   */
  private composeGeneric(p: PlacedOrder, seq?: number): PDFPage {
    const o = p.order;
    const g = o.generic!;
    const src = o.pages[0];
    const b = g.labelBox;
    const page = this.newPage(b.x1 - b.x0, b.y1 - b.y0);
    this.placeAt(page, src, { top: src.height + 1, bottom: -1 }, -b.x0, -b.y0);

    const removed = o.rows.filter((r) => r.isGift);
    if (g.totalLine && removed.length && o.printedQtyTotal != null) {
      const n = Math.max(0, o.printedQtyTotal - removed.reduce((s, r) => s + r.qty, 0));
      const t = g.totalLine;
      page.drawText(t.template.replace('{n}', String(n)), { x: t.x - b.x0, y: t.y - b.y0, size: t.fs, font: this.bold, color: BLACK });
    }
    if (g.seqNo && seq != null) {
      const s = g.seqNo;
      const txt = String(seq);
      const tw = this.bold.widthOfTextAtSize(txt, s.fs);
      page.drawText(txt, { x: s.x + s.w / 2 - tw / 2 - b.x0, y: s.y - b.y0, size: s.fs, font: this.bold, color: BLACK });
    }
    // dải nhóm: ngay dưới dòng SP cuối cùng còn giữ, trong cột SP
    const kept = o.rows.filter((r) => !r.isGift);
    const lowest = kept.length ? Math.min(...kept.map((r) => r.band.bottom)) : g.bandSlot.top;
    const top = Math.min(lowest - 1.5, g.bandSlot.top);
    const avail = top - g.bandSlot.floor;
    if (avail >= 13) {
      const h = Math.min(17, avail - 1);
      this.drawBand(page, { x0: g.bandSlot.x0 - b.x0, x1: g.bandSlot.x1 - b.x0, y0: top - h - b.y0, h }, p);
    }
    return page;
  }

  /** Trang không nhận ra mẫu đơn: in nguyên bản. */
  composeRaw(src: RawPageRef): PDFPage {
    this.lastScaled = false;
    const page = this.newPage(src.width, src.height);
    this.placeAt(page, src, { top: src.height + 1, bottom: -1 }, 0, 0);
    this.stats.rawPages++;
    return page;
  }

  private composeCompact(o: Order): PDFPage[] {
    const p0 = o.pages[0];
    const W = p0.width; const H = p0.height;
    const qty = productQty(o);
    const qtySrc = o.pages.find((pg) => pg.qtyTotalBand);
    const footerSrc = o.pages.find((pg) => pg.footerBand)!;
    const qtyH = qtySrc ? qtySrc.qtyTotalBand!.top - qtySrc.qtyTotalBand!.bottom : DEFAULT_QTY_ROW_H;
    const footerH = footerSrc.footerBand!.top - footerSrc.footerBand!.bottom;
    const pages: PDFPage[] = [];

    let page = this.newPage(W, H);
    pages.push(page);
    this.place(page, p0, p0.topBand!, H);
    let cursor = p0.topBand!.bottom;
    let rowsOnPage = 0;

    const continuation = () => {
      page = this.newPage(W, H);
      pages.push(page);
      const hb = p0.tableHeaderBand!;
      this.place(page, p0, hb, H - 6);
      cursor = H - 6 - (hb.top - hb.bottom);
      rowsOnPage = 0;
    };

    const rows = o.rows.filter((r) => !r.isGift);
    rows.forEach((row, i) => {
      const h = row.band.top - row.band.bottom;
      const reserve = i === rows.length - 1 ? qtyH + footerH : 0;
      if (rowsOnPage > 0 && cursor - h - reserve < 0) continuation();
      this.place(page, o.pages[row.pageRef], row.band, cursor);
      cursor -= h;
      rowsOnPage++;
    });
    if (cursor - qtyH - footerH < 0) continuation();

    if (qtySrc) {
      const band = qtySrc.qtyTotalBand!;
      this.place(page, qtySrc, band, cursor);
      this.drawQtyNumber(page, qtySrc, qty, cursor - band.top);
    } else {
      const size = 7.3;
      const t = String(qty);
      const nx = p0.tableX1 - this.helv.widthOfTextAtSize(t, size);
      page.drawText(t, { x: nx, y: cursor - 8.7, size, font: this.helv, color: BLACK });
      const label = 'Qty Total: ';
      page.drawText(label, { x: nx - this.helvBold.widthOfTextAtSize(label, size), y: cursor - 8.7, size, font: this.helvBold, color: BLACK });
      page.drawRectangle({ x: p0.tableX0, y: cursor - qtyH + 0.3, width: p0.tableX1 - p0.tableX0, height: 0.5, color: BLACK });
    }
    cursor -= qtyH;
    this.place(page, footerSrc, footerSrc.footerBand!, cursor);
    return pages;
  }

  /** Không đủ thông tin bố cục → giữ nguyên từng trang (vẫn xoá chữ quà, sửa Qty Total). */
  private composeFallback(o: Order): PDFPage[] {
    const qty = productQty(o);
    return o.pages.map((src) => {
      const page = this.newPage(src.width, src.height);
      this.place(page, src, { top: src.height + 1, bottom: -1 }, src.height + 1);
      if (src.qtyTotalBand && src.qtyTotalLabel) this.drawQtyNumber(page, src, qty, 0);
      return page;
    });
  }

  private aliasOf(name: string) {
    return (this.opts.aliases[aliasKey(name)] || name).toLocaleUpperCase('vi');
  }

  /** TikTok: dải nhóm + dấu xN bên phải dòng "In transit by" (vùng trống sẵn có trên nhãn). */
  private drawStrip(page: PDFPage, info: OrderPageInfo, p: PlacedOrder) {
    const it = info.inTransit!;
    this.drawBand(page, { x0: Math.max(it.x + it.w + 6, info.width * 0.37), x1: info.tableX1, y0: it.y - 2.2, h: 17 }, p);
  }

  /** Dải nhóm (tên SP · phân loại · SL) + ô xN ở mép phải, trong khung cho trước. */
  private drawBand(page: PDFPage, r: { x0: number; x1: number; y0: number; h: number }, p: PlacedOrder) {
    const { x1, y0, h } = r;
    const k = h / 17;
    let right = x1;
    if (this.opts.qtyMarker && p.qty > 1) {
      const t = `x${p.qty}`;
      const size = 15 * k;
      const w = Math.max(30 * k, this.bold.widthOfTextAtSize(t, size) + 8);
      page.drawRectangle({ x: x1 - w, y: y0, width: w, height: h, color: BLACK });
      page.drawText(t, { x: x1 - w / 2 - this.bold.widthOfTextAtSize(t, size) / 2, y: y0 + 3.6 * k, size, font: this.bold, color: WHITE });
      right = x1 - w - 2;
    }
    if (!this.opts.groupBand) return;
    const x0 = r.x0;
    const boxW = right - x0;
    if (boxW < 40) return;
    page.drawRectangle({ x: x0, y: y0, width: boxW, height: h, color: BLACK });
    const pad = 3;
    const maxW = boxW - pad * 2;
    const mixedGroup = p.groupKey === MIXED_KEY;
    const line1 = mixedGroup ? 'ĐƠN HỖN HỢP' : this.aliasOf(p.name);
    // dòng 2: phân loại · SL của SKU (thay cho số thứ tự trong nhóm)
    const suffixParts = [`SL ${p.qty}`];
    if (p.sameCustomer) suffixParts.push(`CÙNG KHÁCH ${p.sameCustomer.index}/${p.sameCustomer.count}`);
    let suffix = ' · ' + suffixParts.join(' · ');
    const mainVariants = distinctProducts(p.order).filter((d) => aliasKey(d.name) === aliasKey(p.name));
    const head = mixedGroup
      ? `${distinctProducts(p.order).length} SẢN PHẨM`
      : mainVariants.length > 1
        // nhiều phân loại của cùng SP: ghi SL riêng từng phân loại
        ? mainVariants.map((d) => `${d.variant.toLocaleUpperCase('vi')} (${d.qty})`).join(' + ')
        : p.variant.toLocaleUpperCase('vi') + (p.isMixed ? ' + SP KHÁC' : '');
    if (!head) suffix = suffix.slice(3); // SP không có phân loại: "SL 1", không phải "· SL 1"
    const l1 = fitText(this.bold, line1, maxW, 8 * k, 5.5 * k);
    page.drawText(l1.text, { x: x0 + pad, y: y0 + h - 7.6 * k, size: l1.size, font: this.bold, color: WHITE });
    const size2 = 6.6 * k;
    const sufW = this.bold.widthOfTextAtSize(suffix, size2);
    const l2 = fitText(this.font, head, Math.max(10, maxW - sufW), size2, 5 * k);
    page.drawText(l2.text, { x: x0 + pad, y: y0 + 2.6 * k, size: l2.size, font: this.font, color: WHITE });
    page.drawText(suffix, { x: x0 + pad + this.font.widthOfTextAtSize(l2.text, l2.size), y: y0 + 2.6 * k, size: size2, font: this.bold, color: WHITE });
  }

  addSeparator(g: OrderGroup, w: number, h: number) {
    const page = this.newPage(w, h);
    const m = 18;
    const maxW = w - m * 2;
    page.drawRectangle({ x: m, y: h - m - 26, width: maxW, height: 26, color: BLACK });
    page.drawText('NHÓM TIẾP THEO', { x: m + 8, y: h - m - 17.5, size: 11, font: this.bold, color: WHITE });
    const title = g.isMixed ? 'ĐƠN HỖN HỢP' : this.aliasOf(g.name);
    // chọn cỡ chữ lớn nhất mà vẫn chứa đủ tên + MỌI phân loại (không bao giờ cắt bớt)
    const layout = (ts: number, vs: number) => {
      const titleLines = wrap(this.bold, title, ts, maxW);
      const rows = g.variants.map((v) => {
        const q = `${v.qty}`;
        const meta = `${v.orders} đơn`;
        const qW = this.bold.widthOfTextAtSize(q, vs * 1.25);
        const metaW = this.font.widthOfTextAtSize(meta, vs * 0.9);
        return { q, meta, qW, metaW, lines: wrap(this.bold, (v.variant || '—').toLocaleUpperCase('vi'), vs, maxW - qW - metaW - 16) };
      });
      const lh = vs * 1.2;
      const height = titleLines.length * ts * 1.25 + 10 + 26 + rows.reduce((s2, r) => s2 + r.lines.length * lh + 8, 0);
      return { ts, vs, lh, titleLines, rows, height };
    };
    const avail = h - m - 60 - m;
    let L = layout(20, 11);
    for (const [ts, vs] of [[17, 10], [14, 9], [12, 8], [10, 7], [8, 6], [7, 5]]) {
      if (L.height <= avail) break;
      L = layout(ts, vs);
    }
    let y = h - m - 40 - L.ts;
    for (const line of L.titleLines) {
      page.drawText(line, { x: m, y, size: L.ts, font: this.bold, color: BLACK });
      y -= L.ts * 1.25;
    }
    y -= 10;
    page.drawText(`${g.orders.length} đơn · ${g.totalQty} sản phẩm`, { x: m, y, size: 16, font: this.bold, color: BLACK });
    y -= 26;
    // từng phân loại trong nhóm: tên · số đơn · SL
    for (const r of L.rows) {
      r.lines.forEach((t, i) => page.drawText(t, { x: m, y: y - i * L.lh, size: L.vs, font: this.bold, color: BLACK }));
      page.drawText(r.meta, { x: w - m - r.qW - 10 - r.metaW, y, size: L.vs * 0.9, font: this.font, color: rgb(0.3, 0.3, 0.3) });
      page.drawText(r.q, { x: w - m - r.qW, y: y - 1, size: L.vs * 1.25, font: this.bold, color: BLACK });
      y -= r.lines.length * L.lh + 4;
      page.drawRectangle({ x: m, y: y + L.vs * 0.7, width: maxW, height: 0.4, color: rgb(0.7, 0.7, 0.7) });
      y -= 4;
    }
    this.stats.separatorPages++;
    return page;
  }

  /** Trang picking list — chèn vào đầu file. */
  addSummary(placed: PlacedOrder[], statsLine: string, w: number, h: number, showSources = false) {
    const list = pickingList(placed);
    const m = 12;
    const cols = { orders: w - m - 52, qty: w - m - 22 };
    const nameW = cols.orders - m - 10;
    const varX = m + 12;
    const varW = cols.orders - varX - 6;
    const size = 7;
    const lh = 8.6;
    const pages: PDFPage[] = [];
    let page!: PDFPage;
    let y = 0;
    const start = (first: boolean) => {
      page = this.out.insertPage(pages.length, [w, h]);
      pages.push(page);
      y = h - m;
      if (first) {
        page.drawText('DANH SÁCH NHẶT HÀNG', { x: m, y: y - 14, size: 14, font: this.bold, color: BLACK });
        y -= 28;
        page.drawText(statsLine, { x: m, y, size: 8, font: this.font, color: BLACK });
        y -= 11;
        const now = new Date();
        page.drawText(`Tạo lúc ${now.toLocaleString('vi-VN')} · In ở tỉ lệ 100% / Kích thước thực`, { x: m, y, size: 6.5, font: this.font, color: rgb(0.3, 0.3, 0.3) });
        y -= 14;
      } else {
        page.drawText('DANH SÁCH NHẶT HÀNG (tiếp)', { x: m, y: y - 10, size: 10, font: this.bold, color: BLACK });
        y -= 22;
      }
      page.drawRectangle({ x: m, y: y - 3, width: w - m * 2, height: 12, color: BLACK });
      page.drawText('Sản phẩm / Phân loại', { x: m + 2, y, size, font: this.bold, color: WHITE });
      page.drawText('Đơn', { x: cols.orders, y, size, font: this.bold, color: WHITE });
      page.drawText('SL', { x: cols.qty + 4, y, size, font: this.bold, color: WHITE });
      y -= 13;
    };
    const qtyRight = (t: string, yy: number, sz: number) =>
      page.drawText(t, { x: w - m - 4 - this.bold.widthOfTextAtSize(t, sz), y: yy, size: sz, font: this.bold, color: BLACK });

    // gom theo tên SP: tên in 1 lần làm tiêu đề, các phân loại bên dưới
    const byName: { name: string; lines: typeof list }[] = [];
    for (const line of list) {
      const last = byName.at(-1);
      if (last && aliasKey(last.name) === aliasKey(line.name)) last.lines.push(line);
      else byName.push({ name: line.name, lines: [line] });
    }

    start(true);
    let totalQty = 0;
    for (const prod of byName) {
      const alias = this.opts.aliases[aliasKey(prod.name)];
      const title = alias
        ? [...wrap(this.bold, alias.toLocaleUpperCase('vi'), size, nameW), ...wrap(this.font, prod.name, 5.5, nameW).slice(0, 2)]
        : wrap(this.bold, prod.name, size, nameW);
      const titleH = title.length * lh + 4;
      const firstVarH = wrap(this.bold, prod.lines[0].variant || '—', size, varW).length * lh + 3;
      if (y - titleH - firstVarH < m + 20) start(false);
      const sub = prod.lines.reduce((s, l) => s + l.qty, 0);
      page.drawRectangle({ x: m, y: y - titleH + lh - 1.5, width: w - m * 2, height: titleH, color: rgb(0.92, 0.91, 0.88) });
      title.forEach((t, i) => page.drawText(t, {
        x: m + 2, y: y - i * lh, size: alias && i > 0 ? 5.5 : size,
        font: alias && i > 0 ? this.font : this.bold, color: BLACK,
      }));
      if (prod.lines.length > 1) {
        const t = `= ${sub}`;
        page.drawText(t, { x: w - m - 4 - this.font.widthOfTextAtSize(t, 7), y, size: 7, font: this.font, color: rgb(0.3, 0.3, 0.3) });
      }
      y -= titleH;
      for (const line of prod.lines) {
        const varLines = wrap(this.bold, line.variant || '—', size, varW);
        const src = showSources ? sourcesText(line.sources) : '';
        const rowH = varLines.length * lh + 3 + (src ? lh * 0.8 : 0);
        if (y - rowH < m + 20) start(false);
        varLines.forEach((t, i) => page.drawText(t, { x: varX, y: y - i * lh, size, font: this.bold, color: BLACK }));
        // nguồn đơn khi gộp nhiều sàn, vd "SPX 2 · TikTok 3"
        if (src) page.drawText(src, { x: varX, y: y - varLines.length * lh + 1, size: 5.6, font: this.font, color: rgb(0.35, 0.35, 0.35) });
        page.drawText(String(line.orders), { x: cols.orders + 2, y, size, font: this.font, color: BLACK });
        qtyRight(String(line.qty), y - 1, 10);
        y -= rowH;
        page.drawRectangle({ x: varX, y: y + lh - 3.5, width: w - m - varX, height: 0.4, color: rgb(0.7, 0.7, 0.7) });
        totalQty += line.qty;
      }
      y -= 3;
    }
    y -= 4;
    page.drawText(`Tổng: ${totalQty} sản phẩm`, { x: w - m - this.bold.widthOfTextAtSize(`Tổng: ${totalQty} sản phẩm`, 9), y, size: 9, font: this.bold, color: BLACK });
    y -= 16;

    // đơn trùng khách
    const dupes = new Map<string, PlacedOrder[]>();
    for (const p of placed) if (p.sameCustomer) {
      const k = p.order.recipientName + '|' + p.order.address;
      dupes.set(k, [...(dupes.get(k) ?? []), p]);
    }
    if (dupes.size) {
      if (y < m + 40) start(false);
      page.drawText('Đơn trùng khách — nên gói chung:', { x: m, y, size: 8, font: this.bold, color: BLACK });
      y -= 11;
      for (const list2 of dupes.values()) {
        const t = `• ${list2[0].order.recipientName}: ${list2.length} đơn (…${list2.map((p) => p.order.orderId.slice(-6)).join(', …')})`;
        for (const l of wrap(this.font, t, 7, w - m * 2)) {
          if (y < m) start(false);
          page.drawText(l, { x: m, y, size: 7, font: this.font, color: BLACK });
          y -= 9;
        }
      }
    }
    this.stats.summaryPages = pages.length;
    return pages;
  }

  async save(): Promise<Uint8Array> {
    return this.out.save({ useObjectStreams: true });
  }
}
