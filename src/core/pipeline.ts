/**
 * Luồng xử lý: file PDF → phân tích đơn → sắp xếp → dựng PDF kết quả.
 * Chạy 100% trên trình duyệt, không gửi dữ liệu đi đâu.
 */
import { arrangeOrders, type MixedMode, type OrderGroup, type PlacedOrder } from './arrange.ts';
import { Composer, type Fonts, type RawPageRef } from './compose.ts';
import { extractLayouts, extractTextLayouts, type PdfjsLike } from './extract.ts';
import { isGiftName } from './parser.ts';
import { detectPlatform, parseAllPages } from './platforms.ts';
import { applyExclusions, type ExclusionOptions } from './exclusions.ts';
import { ordersCsv, pickingList, type PickLine } from './summary.ts';
import { giftRows, type Order, type Platform } from './types.ts';

export interface SourceFile { name: string; bytes: Uint8Array }

export interface FileInfo extends SourceFile {
  pages: number;
  /** Các sàn nhận ra trong file (theo thứ tự xuất hiện); rỗng = không nhận ra mẫu đơn */
  platforms: Platform[];
}

/** Quét nhanh 1 file vừa thả: số trang + các sàn nhận ra (chưa xử lý gì). */
export async function scanFile(bytes: Uint8Array, pdfjs: PdfjsLike): Promise<{ pages: number; platforms: Platform[]; unknownPages: number }> {
  const layouts = await extractTextLayouts(bytes, 0, pdfjs);
  const found = layouts.map(detectPlatform);
  return {
    pages: layouts.length,
    platforms: [...new Set(found.filter((p): p is Platform => !!p))],
    unknownPages: found.filter((p) => !p).length,
  };
}

/** Khổ giấy in (pt). "auto" = khổ của nhãn lớn nhất trong lần in. */
export const PAPER_SIZES = {
  a6: { w: 297.64, h: 419.53, label: 'A6 · 105×148 mm' },
  '100x150': { w: 283.46, h: 425.2, label: '100×150 mm' },
  '100x100': { w: 283.46, h: 283.46, label: '100×100 mm' },
  a5: { w: 419.53, h: 595.28, label: 'A5 · 148×210 mm' },
  a4: { w: 595.28, h: 841.89, label: 'A4 · 210×297 mm' },
} as const;
export type PaperSize = 'auto' | keyof typeof PAPER_SIZES;

export interface Analysis {
  files: FileInfo[];
  orders: Order[];
  totalPages: number;
  /** Order ID xuất hiện nhiều lần (vd. thả cùng 1 file 2 lần) — chỉ giữ bản đầu */
  duplicateOrderIds: string[];
  /** Đơn không dựng gọn được → giữ nguyên trang gốc */
  fallbackOrderIds: string[];
  /** Trang không nhận ra mẫu đơn → in nguyên bản ở cuối, không sắp xếp */
  unknownPages: RawPageRef[];
  /** Nhãn Shopee có "Tổng SL sản phẩm" lớn hơn số SP đọc được (nhãn ẩn bớt SP) */
  suspectOrderIds: string[];
}

export interface BuildOptions extends ExclusionOptions {
  mixedMode: MixedMode;
  summaryPage: boolean;
  separatorPages: boolean;
  groupBand: boolean;
  qtyMarker: boolean;
  excluded: Set<string>;
  aliases: Record<string, string>;
  paper: PaperSize;
}

export const DEFAULT_BUILD_OPTIONS: BuildOptions = {
  paper: 'auto',
  removeGifts: true,
  extraExclusions: [],
  mixedMode: 'separate',
  summaryPage: true,
  separatorPages: false,
  groupBand: true,
  qtyMarker: true,
  excluded: new Set(),
  aliases: {},
};

export interface BuildStats {
  orders: number;
  /** Dòng [QUÀ TẶNG KHÔNG BÁN] đã bỏ */
  giftRowsRemoved: number;
  /** Dòng bị bỏ do luật loại trừ thêm */
  extraRowsRemoved: number;
  pagesIn: number;
  pagesOut: number;
  summaryPages: number;
  separatorPages: number;
  /** Trang không nhận ra mẫu đơn (in nguyên bản ở cuối) */
  unknownPages: number;
  /** Trang phải thu nhỏ vì nhãn lớn hơn khổ giấy */
  scaledPages: number;
  paperW: number;
  paperH: number;
}

export interface BuildResult {
  pdf: Uint8Array;
  placed: PlacedOrder[];
  groups: OrderGroup[];
  picking: PickLine[];
  stats: BuildStats;
  csv: string;
  /** orderId → các trang (0-based) của đơn trong PDF kết quả */
  pageMap: Record<string, number[]>;
  /** Đơn bị thu nhỏ cho vừa khổ giấy — nên kiểm tra barcode còn quét được */
  scaledOrderIds: string[];
}

export async function analyzeFiles(files: SourceFile[], pdfjs: PdfjsLike, onProgress?: (msg: string) => void): Promise<Analysis> {
  const orders: Order[] = [];
  const seen = new Set<string>();
  const duplicateOrderIds: string[] = [];
  const unknownPages: RawPageRef[] = [];
  const infos: FileInfo[] = [];
  let totalPages = 0;
  for (let i = 0; i < files.length; i++) {
    onProgress?.(`Đang đọc ${files[i].name}…`);
    const layouts = await extractLayouts(files[i].bytes, i, pdfjs);
    totalPages += layouts.length;
    const parsed = parseAllPages(layouts);
    infos.push({ ...files[i], pages: layouts.length, platforms: [...new Set(parsed.pagePlatforms.filter((p): p is Platform => !!p))] });
    unknownPages.push(...parsed.unknownPages.map((l) => ({ fileIndex: l.fileIndex, pageIndex: l.pageIndex, width: l.width, height: l.height })));
    for (const o of parsed.orders) {
      if (seen.has(o.orderId)) { duplicateOrderIds.push(o.orderId); continue; }
      seen.add(o.orderId);
      orders.push(o);
    }
  }
  return {
    files: infos, orders, totalPages, duplicateOrderIds, unknownPages,
    fallbackOrderIds: orders.filter((o) => !o.composable).map((o) => o.orderId),
    suspectOrderIds: orders
      .filter((o) => o.generic?.totalLine && o.printedQtyTotal != null && o.rows.reduce((s, r) => s + r.qty, 0) < o.printedQtyTotal)
      .map((o) => o.orderId),
  };
}

/** "34 đơn · bỏ 30 dòng quà · 65 → 36 trang". `forPdf`: font nhúng không có ký tự "→". */
export const statsLine = (
  s: Pick<BuildStats, 'orders' | 'giftRowsRemoved' | 'pagesIn' | 'pagesOut'> & { extraRowsRemoved?: number },
  forPdf = false,
) =>
  `${s.orders} đơn · bỏ ${s.giftRowsRemoved} dòng quà${s.extraRowsRemoved ? ` + ${s.extraRowsRemoved} dòng loại trừ` : ''}` +
  ` · ${s.pagesIn} ${forPdf ? 'còn' : '→'} ${s.pagesOut} trang`;

/** Khổ của 1 nhãn sau khi dựng (Viettel: chỉ vùng nhãn, không phải cả trang A4) */
const labelSize = (o: Order) => o.generic
  ? { w: o.generic.labelBox.x1 - o.generic.labelBox.x0, h: o.generic.labelBox.y1 - o.generic.labelBox.y0 }
  : { w: o.pages[0].width, h: o.pages[0].height };

/** Khổ giấy chung; null = mọi nhãn cùng khổ và để tự động → giữ nguyên khổ gốc. */
export function choosePaper(sizes: { w: number; h: number }[], paper: PaperSize): { w: number; h: number } | null {
  if (paper !== 'auto') return { w: PAPER_SIZES[paper].w, h: PAPER_SIZES[paper].h };
  if (!sizes.length) return null;
  const w = Math.max(...sizes.map((s) => s.w));
  const h = Math.max(...sizes.map((s) => s.h));
  return sizes.every((s) => Math.abs(s.w - w) < 0.5 && Math.abs(s.h - h) < 0.5) ? null : { w, h };
}

export async function buildOutput(analysis: Analysis, opts: BuildOptions, fonts: Fonts): Promise<BuildResult> {
  const chosen = applyExclusions(analysis.orders.filter((o) => !opts.excluded.has(o.orderId)), opts);
  const { groups, placed } = arrangeOrders(chosen, { mixedMode: opts.mixedMode });
  const unknown = analysis.unknownPages ?? [];
  const sizes = [...chosen.map(labelSize), ...unknown.map((u) => ({ w: u.width, h: u.height }))];
  const paper = choosePaper(sizes, opts.paper ?? 'auto');
  const composer = await Composer.create(analysis.files.map((f) => f.bytes), chosen, fonts, { ...opts, paper }, unknown);

  const W = paper?.w ?? sizes[0]?.w ?? 298;
  const H = paper?.h ?? sizes[0]?.h ?? 420;
  const pageMap: Record<string, number[]> = {};
  const scaledOrderIds: string[] = [];
  let seq = 0;
  for (const g of groups) {
    if (opts.separatorPages) composer.addSeparator(g, W, H);
    for (const p of g.orders) {
      const start = composer.out.getPageCount();
      const n = composer.composeOrder(p, ++seq).length;
      if (composer.lastScaled) scaledOrderIds.push(p.order.orderId);
      pageMap[p.order.orderId] = Array.from({ length: n }, (_, i) => start + i);
    }
  }
  for (const u of unknown) composer.composeRaw(u);

  const removed = chosen.flatMap((o) => giftRows(o));
  const giftRowsRemoved = removed.filter((r) => r.giftLike ?? isGiftName(r.name)).length;
  const extraRowsRemoved = removed.length - giftRowsRemoved;
  const base = composer.stats.labelPages + composer.stats.separatorPages + composer.stats.rawPages;
  const showSources = new Set(chosen.map((o) => o.platform)).size > 1;
  if (opts.summaryPage && chosen.length) {
    // số trang tổng kết phụ thuộc độ dài danh sách → dựng thử để đếm rồi ghi số cuối cùng
    const probe = await Composer.create([], [], fonts, { ...opts, paper: null });
    probe.addSummary(placed, '', W, H, showSources);
    const pagesOut = base + probe.stats.summaryPages;
    composer.addSummary(placed, statsLine({ orders: chosen.length, giftRowsRemoved, extraRowsRemoved, pagesIn: analysis.totalPages, pagesOut }, true), W, H, showSources);
  }

  if (composer.stats.summaryPages) {
    for (const k of Object.keys(pageMap)) pageMap[k] = pageMap[k].map((i) => i + composer.stats.summaryPages);
  }
  const pdf = await composer.save();
  const stats: BuildStats = {
    orders: chosen.length,
    giftRowsRemoved,
    extraRowsRemoved,
    pagesIn: analysis.totalPages,
    pagesOut: composer.out.getPageCount(),
    summaryPages: composer.stats.summaryPages,
    separatorPages: composer.stats.separatorPages,
    unknownPages: composer.stats.rawPages,
    scaledPages: composer.stats.scaledPages,
    paperW: W,
    paperH: H,
  };
  return { pdf, placed, groups, picking: pickingList(placed), stats, csv: ordersCsv(placed), pageMap, scaledOrderIds };
}
