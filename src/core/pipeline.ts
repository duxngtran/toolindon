/**
 * Luồng xử lý: file PDF → phân tích đơn → sắp xếp → dựng PDF kết quả.
 * Chạy 100% trên trình duyệt, không gửi dữ liệu đi đâu.
 */
import { arrangeOrders, type MixedMode, type OrderGroup, type PlacedOrder } from './arrange.ts';
import { Composer, type Fonts } from './compose.ts';
import { extractLayouts, type PdfjsLike } from './extract.ts';
import { isGiftName, parseOrders } from './parser.ts';
import { applyExclusions, type ExclusionOptions } from './exclusions.ts';
import { ordersCsv, pickingList, type PickLine } from './summary.ts';
import { giftRows, type Order } from './types.ts';

export interface SourceFile { name: string; bytes: Uint8Array }

export interface Analysis {
  files: SourceFile[];
  orders: Order[];
  totalPages: number;
  /** Order ID xuất hiện nhiều lần (vd. thả cùng 1 file 2 lần) — chỉ giữ bản đầu */
  duplicateOrderIds: string[];
  /** Đơn không dựng gọn được → giữ nguyên trang gốc */
  fallbackOrderIds: string[];
}

export interface BuildOptions extends ExclusionOptions {
  mixedMode: MixedMode;
  summaryPage: boolean;
  separatorPages: boolean;
  groupBand: boolean;
  qtyMarker: boolean;
  excluded: Set<string>;
  aliases: Record<string, string>;
}

export const DEFAULT_BUILD_OPTIONS: BuildOptions = {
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
}

export async function analyzeFiles(files: SourceFile[], pdfjs: PdfjsLike, onProgress?: (msg: string) => void): Promise<Analysis> {
  const orders: Order[] = [];
  const seen = new Set<string>();
  const duplicateOrderIds: string[] = [];
  let totalPages = 0;
  for (let i = 0; i < files.length; i++) {
    onProgress?.(`Đang đọc ${files[i].name}…`);
    const layouts = await extractLayouts(files[i].bytes, i, pdfjs);
    totalPages += layouts.length;
    for (const o of parseOrders(layouts)) {
      if (seen.has(o.orderId)) { duplicateOrderIds.push(o.orderId); continue; }
      seen.add(o.orderId);
      orders.push(o);
    }
  }
  return {
    files, orders, totalPages, duplicateOrderIds,
    fallbackOrderIds: orders.filter((o) => !o.composable).map((o) => o.orderId),
  };
}

/** "34 đơn · bỏ 30 dòng quà · 65 → 36 trang". `forPdf`: font nhúng không có ký tự "→". */
export const statsLine = (
  s: Pick<BuildStats, 'orders' | 'giftRowsRemoved' | 'pagesIn' | 'pagesOut'> & { extraRowsRemoved?: number },
  forPdf = false,
) =>
  `${s.orders} đơn · bỏ ${s.giftRowsRemoved} dòng quà${s.extraRowsRemoved ? ` + ${s.extraRowsRemoved} dòng loại trừ` : ''}` +
  ` · ${s.pagesIn} ${forPdf ? 'còn' : '→'} ${s.pagesOut} trang`;

export async function buildOutput(analysis: Analysis, opts: BuildOptions, fonts: Fonts): Promise<BuildResult> {
  const chosen = applyExclusions(analysis.orders.filter((o) => !opts.excluded.has(o.orderId)), opts);
  const { groups, placed } = arrangeOrders(chosen, { mixedMode: opts.mixedMode });
  const composer = await Composer.create(analysis.files.map((f) => f.bytes), chosen, fonts, opts);

  const W = chosen[0]?.pages[0].width ?? 298;
  const H = chosen[0]?.pages[0].height ?? 420;
  const pageMap: Record<string, number[]> = {};
  for (const g of groups) {
    if (opts.separatorPages) composer.addSeparator(g, W, H);
    for (const p of g.orders) {
      const start = composer.out.getPageCount();
      const n = composer.composeOrder(p).length;
      pageMap[p.order.orderId] = Array.from({ length: n }, (_, i) => start + i);
    }
  }

  const removed = chosen.flatMap((o) => giftRows(o));
  const giftRowsRemoved = removed.filter((r) => r.giftLike ?? isGiftName(r.name)).length;
  const extraRowsRemoved = removed.length - giftRowsRemoved;
  const base = composer.stats.labelPages + composer.stats.separatorPages;
  if (opts.summaryPage && chosen.length) {
    // số trang tổng kết phụ thuộc độ dài danh sách → dựng thử để đếm rồi ghi số cuối cùng
    const probe = await Composer.create([], [], fonts, opts);
    probe.addSummary(placed, '', W, H);
    const pagesOut = base + probe.stats.summaryPages;
    composer.addSummary(placed, statsLine({ orders: chosen.length, giftRowsRemoved, extraRowsRemoved, pagesIn: analysis.totalPages, pagesOut }, true), W, H);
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
  };
  return { pdf, placed, groups, picking: pickingList(placed), stats, csv: ordersCsv(placed), pageMap };
}
